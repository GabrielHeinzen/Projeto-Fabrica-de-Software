const router = require("express").Router();
const db = require("../config/database");
const { autenticarToken, contadorAtivo } = require("../middlewares/auth");
const sync = require("../services/driveSync");
const drive = require("../services/drive");
const { driveSync } = require("../services/anexos");
const history = require("../services/history");
const { createTrashHandler } = require("../services/driveTrash");
const { pipeline } = require("node:stream/promises");
const path = require("path");

// Lista todos os documentos enviados pelas empresas,
// permitindo a consulta dos anexos registrados.
router.get("/documentos-recebidos/:envio/historico", autenticarToken, contadorAtivo,
  history.handler(db.promise()));

router.post("/documentos-recebidos/:envio/lixeira", autenticarToken, contadorAtivo,
  createTrashHandler(db.promise(), drive, driveSync));

router.get("/documentos-recebidos/:envio/arquivo", autenticarToken, contadorAtivo, async (req, res) => {
  if (!/^[1-9]\d*$/.test(req.params.envio)) return res.sendStatus(400);
  try {
    const [rows] = await db.promise().query(
      sync.select + " WHERE ed.id_envio = ?",
      [req.params.envio],
    );
    const doc = rows[0];
    if (!doc?.url_arquivo) return res.sendStatus(404);
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox" });
    if (doc.url_arquivo.startsWith("drive:")) {
      const { response, mime } = await drive.download(doc.url_arquivo.slice(6), doc.id_cliente,
        status => driveSync.save(doc, status));
      res.type(mime);
      await pipeline(response.body, res);
      return;
    }
    // Compatibilidade com anexos antigos que ainda existam no disco.
    const local = /^\/uploads\/(\d+-[^/\\]+\.(?:pdf|jpe?g))$/i.exec(doc.url_arquivo);
    if (!local) return res.sendStatus(404);
    res.sendFile(local[1], { root: path.resolve("uploads") }, err => {
      if (err && !res.headersSent) res.sendStatus(404);
    });
  } catch (err) {
    if (!res.headersSent && err.driveState) {
      return res.status(err.driveState === "LIXEIRA" ? 410 : 404).json({ estado: err.driveState });
    }
    if (!res.headersSent) res.sendStatus(502);
    else res.destroy();
  }
});

router.get("/documentos-recebidos", autenticarToken, contadorAtivo, (req, res) => {
  const sql = `
    SELECT
      ed.id_envio,
      ec.razao_social,
      td.nome AS documento,
      ed.nome_arquivo,
      DATE_FORMAT(ed.mes_referencia, '%Y-%m-%d') AS mes_referencia,
      ed.id_cliente,
      ed.url_arquivo LIKE 'drive:%' AS no_drive,
      CASE WHEN NULLIF(TRIM(ed.url_arquivo), '') IS NULL THEN 'SEM_ANEXO'
           WHEN ad.indisponivel = 1 THEN 'INDISPONIVEL'
           WHEN ad.lixeira = 1 THEN 'LIXEIRA' ELSE 'RECEBIDO' END AS estado,
      ed.data_envio
    FROM envio_documento ed
    ${sync.joinState("ed")}
    INNER JOIN empresa_cliente ec
      ON ec.id_cliente = ed.id_cliente
    INNER JOIN tipo_documento td
      ON td.id_tipo_documento = ed.id_tipo_documento
    WHERE NULLIF(TRIM(ed.url_arquivo), '') IS NOT NULL OR ed.status = 'ENVIADO'
    ORDER BY ed.data_envio DESC, ed.id_envio DESC
  `;

  db.query(sql, (err, result) => {
    if (err) {
      console.error(err);

      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar documentos recebidos",
      });
    }

    res.json(result);
  });
});

module.exports = router;
