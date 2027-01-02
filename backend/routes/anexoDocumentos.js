const router = require("express").Router();
const db = require("../config/database");
const { autenticarToken, contadorAtivo } = require("../middlewares/auth");
const validarUpload = require("../middlewares/upload");
const sync = require("../services/driveSync");
const { recovery } = require("../services/anexos");

// Recebe o upload do documento enviado pela empresa,
// registra as informações do arquivo e grava o envio
// na base de dados.
router.post("/empresa/:id/documentos", autenticarToken, contadorAtivo, validarUpload, (req, res) => {
  const { id } = req.params;
  const { id_tipo_documento, competencia } = req.body;

  if (!/^[1-9]\d*$/.test(id) || typeof id_tipo_documento !== "string" || !/^[1-9]\d*$/.test(id_tipo_documento) || typeof competencia !== "string") {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Informe o tipo do documento e a competência",
    });
  }

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(competencia)) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Competência inválida",
    });
  }

  const sqlDocumento = `
      SELECT td.permite_sem_anexo, td.nome AS documento, ec.razao_social
      FROM tipo_documento td
      JOIN cliente_tipo_documento c ON c.id_tipo_documento = td.id_tipo_documento
      JOIN empresa_cliente ec ON ec.id_cliente = c.id_cliente
      WHERE td.id_tipo_documento = ? AND c.id_cliente = ? AND c.ativo = 1 AND ec.cadastro_ativo=1
    `;

  db.query(
    sqlDocumento,
    [id_tipo_documento, id],
    async (erroDocumento, resultadoDocumento) => {
      if (erroDocumento) {
        console.error(erroDocumento);

        return res.status(500).json({
          sucesso: false,
          mensagem: "Erro ao verificar o tipo do documento",
        });
      }

      if (resultadoDocumento.length === 0) {
        return res.status(404).json({
          sucesso: false,
          mensagem: "Empresa inativa ou documento não vinculado",
        });
      }

      const permiteSemAnexo = Boolean(resultadoDocumento[0].permite_sem_anexo);

      if (!req.file && !permiteSemAnexo) {
        return res.status(400).json({
          sucesso: false,
          mensagem: "Este documento exige um arquivo anexo",
        });
      }

      const hoje = new Date().toLocaleDateString("en-CA", {
        timeZone: "America/Sao_Paulo",
      });

      try {
        let aviso;
        const idEnvio = await recovery.send({
          previous: req.body.substituir, user: req.usuario.id,
          notify: message => { aviso = message; },
          file: req.file, company: id, type: id_tipo_documento, month: competencia,
          day: hoje, names: resultadoDocumento[0], key: req.body.operacao,
        });
        return res.json({
          sucesso: true, aviso, id_envio: idEnvio, id_empresa: id, id_tipo_documento,
          mensagem: req.file ? "Documento enviado com sucesso" : "Documento registrado sem anexo",
          status: "ENVIADO", possui_anexo: Boolean(req.file),
        });
      } catch (err) {
        if (err.choices) return res.status(409).json({
          codigo: "CONFIRMAR_REENVIO", anexos: err.choices, mensagem: err.message,
        });
        if (err.invalid) return res.status(400).json({ mensagem: err.message });
        console.error("Falha no registro do envio", err.code || err.status);
        return res.status(503).json({
          sucesso: false,
          mensagem: err.stored
            ? "Arquivo salvo no Drive. O registro será tentado novamente na sincronização. Não selecione outra cópia."
            : "Envio não confirmado. Tente novamente mantendo a mesma seleção.",
        });
      }
    },
  );
});

// Consulta o status dos documentos enviados por empresa,
// considerando a competência informada na requisição.
router.get("/empresa/:id/documentos/status", autenticarToken, contadorAtivo, (req, res) => {
  const { id } = req.params;
  const { competencia } = req.query;

  const mesReferencia = competencia || new Date().toISOString().slice(0, 7);

  const sql = `
    SELECT
      ed.id_tipo_documento,
      ed.status,
      ed.data_envio,
      ed.mes_referencia
    FROM envio_documento ed
      JOIN empresa_cliente ec ON ec.id_cliente=ed.id_cliente AND ec.cadastro_ativo=1
    ${sync.joinState("ed")}
    WHERE COALESCE(ad.lixeira, 0) = 0 AND ed.id_cliente = ?
      AND mes_referencia = CONCAT(?, '-01')
  `;

  db.query(sql, [id, mesReferencia], (err, result) => {
    if (err) {
      console.error(err);

      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar status dos documentos",
      });
    }

    res.json(result);
  });
});

module.exports = router;
