const { randomUUID } = require("node:crypto");

const schema = `CREATE TABLE IF NOT EXISTS anexo_drive_auditoria (
  operacao CHAR(36) PRIMARY KEY,
  id_envio BIGINT NOT NULL,
  id_contador BIGINT NOT NULL,
  referencia VARBINARY(255) NOT NULL,
  solicitado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmado_em TIMESTAMP NULL DEFAULT NULL,
  INDEX por_envio (id_envio)
)`;

// Se o banco não puder registrar a intenção, não pedir a mudança ao Drive.
// Uma solicitação sem confirmação exige conferência, não comprova exclusão.
function createTrashHandler(db, drive, sync) {
  const busy = new Set();
  let ready = false;
  return async function move(req, res) {
    const id = req.params.envio;
    const error = (status, mensagem) => res.status(status).json({ mensagem });
    if (!/^[1-9]\d*$/.test(id) || req.body?.confirmar !== true)
      return error(400, "Confirme o envio do anexo para a lixeira.");
    if (busy.has(id)) return error(409, "Este anexo já está sendo processado.");
    busy.add(id);
    let confirmed = false;
    let requested = false;
    const operation = randomUUID();
    try {
      const [rows] = await db.query(
        "SELECT id_envio, id_cliente, url_arquivo FROM envio_documento WHERE id_envio = ?", [id]);
      const doc = rows[0];
      if (!doc) return error(404, "Envio não encontrado.");
      if (!/^drive:[A-Za-z0-9_-]+$/.test(doc.url_arquivo || ""))
        return error(409, "Somente anexos do Google Drive podem ser movidos para a lixeira.");

      const moved = await drive.trash(doc.url_arquivo.slice(6), doc.id_cliente, async () => {
        if (!ready) {
          try {
            await db.query("SELECT operacao FROM anexo_drive_auditoria LIMIT 0");
          } catch (err) {
            if (err.errno !== 1146) throw err;
            await db.query(schema);
          }
          ready = true;
        }
        await db.query(
          "INSERT INTO anexo_drive_auditoria (operacao,id_envio,id_contador,referencia) VALUES (?,?,?,?)",
          [operation, doc.id_envio, req.usuario.id, doc.url_arquivo]);
        requested = true;
      });
      confirmed = true;
      if (moved) await db.query(
        "UPDATE anexo_drive_auditoria SET confirmado_em = CURRENT_TIMESTAMP WHERE operacao = ?", [operation]);
      await sync.save(doc, "LIXEIRA", false, moved);
      return res.json({ estado: "LIXEIRA", mensagem: moved
        ? "Arquivo movido para a lixeira do Google Drive."
        : "O arquivo já estava na lixeira do Google Drive." });
    } catch (err) {
      console.error("Lixeira do Drive", operation, err.code || err.status || "falha");
      if (confirmed) return res.status(202).json({ estado: "LIXEIRA", aviso: true,
        mensagem: "Arquivo na lixeira. A atualização local ficou incompleta. Confira a sincronização e a auditoria." });
      if (err.status === 403) return error(403, "A conta conectada não tem permissão para mover este arquivo.");
      if ([404, 409].includes(err.status)) return error(409, "Arquivo não localizado ou sem acesso. Verifique o anexo.");
      return error(502, requested
        ? "O Drive não confirmou a operação. Verifique o arquivo antes de tentar novamente."
        : "Não foi possível iniciar a exclusão. Confira o banco e a conexão com o Drive.");
    } finally {
      busy.delete(id);
    }
  };
}

module.exports = { createTrashHandler, schema };
