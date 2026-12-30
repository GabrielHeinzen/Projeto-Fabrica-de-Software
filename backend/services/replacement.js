// A intenção é registrada na mesma transação da reserva do novo arquivo.
// Uma confirmação pendente não comprova que o arquivo foi movido.
const schema = `CREATE TABLE IF NOT EXISTS reenvio_drive (
  operacao CHAR(36) PRIMARY KEY,
  id_envio BIGINT NOT NULL,
  referencia VARBINARY(255) NOT NULL,
  id_contador BIGINT NOT NULL,
  solicitado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  confirmado_em TIMESTAMP NULL DEFAULT NULL,
  INDEX anterior (id_envio)
)`;

function createReplacement(db, drive, sync, joinState) {
  const warning = "Novo anexo salvo. Confira o anterior em Documentos recebidos e na lixeira do Drive antes de repetir a operação.";
  async function prepare({company, type, month, previous, user}) {
    const [rows] = await db.query(`SELECT ed.id_envio, ed.nome_arquivo, ed.url_arquivo,
        DATE_FORMAT(ed.data_envio, '%d/%m/%Y') AS enviado
      FROM envio_documento ed ${joinState("ed")}
      WHERE ed.id_cliente = ? AND ed.id_tipo_documento = ? AND ed.mes_referencia = ?
        AND ed.status = 'ENVIADO' AND ed.url_arquivo LIKE 'drive:%'
        AND COALESCE(ad.lixeira, 0) = 0
      ORDER BY ed.id_envio DESC`, [company, type, month + "-01"]);
    const active = rows.filter(row => /^drive:[A-Za-z0-9_-]+$/.test(row.url_arquivo));
    if (previous === undefined) {
      if (!active.length) return;
      const choices = active.map(({id_envio, nome_arquivo, enviado}) =>
        ({id: String(id_envio), nome: nome_arquivo, enviado}));
      throw Object.assign(new Error("Confirme a substituição do anexo."), {choices});
    }
    const target = active.find(row => String(row.id_envio) === previous);
    if (!target) throw Object.assign(new Error("O anexo anterior mudou. Confira os documentos e tente novamente."), {invalid:true});
    return (conn, key) => conn.query(
      "INSERT INTO reenvio_drive (operacao,id_envio,referencia,id_contador) VALUES (?,?,?,?)",
      [key, target.id_envio, target.url_arquivo, user]);
  }

  // Só quem acabou de confirmar o novo registro pode executar a troca.
  // Repetir a requisição não manda de volta à lixeira um arquivo restaurado.
  async function complete(op, fresh) {
    try {
      const [[intent]] = await db.query("SELECT * FROM reenvio_drive WHERE operacao = ?", [op.operacao]);
      if (!intent || intent.confirmado_em) return;
      if (!fresh) return warning;
      const [[doc]] = await db.query(`SELECT id_envio,id_cliente,url_arquivo FROM envio_documento
        WHERE id_envio = ? AND url_arquivo = ? AND id_cliente = ? AND id_tipo_documento = ?
          AND mes_referencia = ? AND status = 'ENVIADO'`,
        [intent.id_envio, intent.referencia, op.id_cliente, op.id_tipo_documento, op.competencia + "-01"]);
      if (!doc || doc.url_arquivo === "drive:" + op.drive_id) return warning;
      const item = await drive.inspect(op.drive_id);
      if (item.id !== op.drive_id || item.appProperties?.operacao !== op.operacao ||
          drive.state(item, op.id_cliente) !== "DISPONIVEL") return warning;
      await drive.trash(doc.url_arquivo.slice(6), doc.id_cliente, async () => {});
      await sync.save(doc, "LIXEIRA");
      await db.query("UPDATE reenvio_drive SET confirmado_em = CURRENT_TIMESTAMP WHERE operacao = ?", [op.operacao]);
    } catch (err) {
      console.error("Erro ao concluir reenvio", op.operacao, err.code || err.status);
      return warning;
    }
  }
  return { prepare, complete };
}

module.exports = { schema, createReplacement };
