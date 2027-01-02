const router = require("express").Router();
const db = require("../config/database");
const { autenticarToken, contadorAtivo } = require("../middlewares/auth");
const sync = require("../services/driveSync");
const drive = require("../services/drive");

// Rotas responsáveis por fornecer os indicadores
// utilizados no dashboard da aplicação.
let consultaCota;
router.get("/dashboard/armazenamento", autenticarToken, contadorAtivo, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    // Compartilha somente consultas simultâneas da mesma conta do escritório.
    consultaCota ??= drive.storageQuota().finally(() => { consultaCota = null; });
    res.json(await consultaCota);
  } catch {
    res.status(502).json({ mensagem: "Não foi possível consultar o armazenamento do Google." });
  }
});

router.get("/dashboard", autenticarToken, contadorAtivo, (req, res) => {
  const { competencia } = req.query;

  if (!competencia || !/^\d{4}-\d{2}$/.test(competencia)) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Competência inválida",
    });
  }

  const mesReferencia = `${competencia}-01`;

  const sql = `
    SELECT
      COUNT(*) AS total_obrigacoes,

      SUM(
        CASE
          WHEN ed.id_envio IS NOT NULL
          THEN 1
          ELSE 0
        END
      ) AS total_enviados,

      SUM(
        CASE
          WHEN ed.id_envio IS NULL
          THEN 1
          ELSE 0
        END
      ) AS total_pendentes

    FROM cliente_tipo_documento ctd
    JOIN empresa_cliente ativa ON ativa.id_cliente=ctd.id_cliente AND ativa.cadastro_ativo=1

    LEFT JOIN ${sync.sent} ed
      ON ed.id_cliente = ctd.id_cliente
      AND ed.id_tipo_documento = ctd.id_tipo_documento

    WHERE ctd.ativo = 1
  `;

  db.query(sql, [mesReferencia], (err, result) => {
    if (err) {
      console.error("Erro ao buscar dashboard:", err);

      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar dashboard",
        erro: err.message,
      });
    }

    const dados = result[0];

    return res.json({
      total_obrigacoes: Number(dados.total_obrigacoes) || 0,
      total_enviados: Number(dados.total_enviados) || 0,
      total_pendentes: Number(dados.total_pendentes) || 0,
    });
  });
});

router.get("/dashboard/empresas", autenticarToken, contadorAtivo, (req, res) => {
  const { competencia } = req.query;

  if (!competencia || !/^\d{4}-\d{2}$/.test(competencia)) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Competência inválida",
    });
  }

  const mesReferencia = `${competencia}-01`;

  const sql = `
    SELECT
      e.id_cliente,
      e.razao_social,

      SUM(
        CASE
          WHEN ed.id_envio IS NOT NULL
          THEN 1
          ELSE 0
        END
      ) AS enviados,

      SUM(
        CASE
          WHEN ed.id_envio IS NULL
          THEN 1
          ELSE 0
        END
      ) AS pendentes

    FROM empresa_cliente e

    INNER JOIN cliente_tipo_documento ctd
      ON ctd.id_cliente = e.id_cliente AND e.cadastro_ativo=1
      AND ctd.ativo = 1

    LEFT JOIN ${sync.sent} ed
      ON ed.id_cliente = e.id_cliente
      AND ed.id_tipo_documento = ctd.id_tipo_documento

    GROUP BY
      e.id_cliente,
      e.razao_social

    ORDER BY
      e.razao_social
  `;

  db.query(sql, [mesReferencia], (err, result) => {
    if (err) {
      console.error("Erro ao buscar dashboard empresas:", err);

      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar dashboard empresas",
        erro: err.message,
      });
    }

    return res.json(result);
  });
});

router.get("/dashboard/empresa/:id/documentos", autenticarToken, contadorAtivo, (req, res) => {
  const { id } = req.params;
  const { competencia } = req.query;

  if (!id || !/^\d+$/.test(id)) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Empresa inválida",
    });
  }

  if (!competencia || !/^\d{4}-\d{2}$/.test(competencia)) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Competência inválida",
    });
  }

  const mesReferencia = `${competencia}-01`;

  const sqlEmpresa = `
      SELECT
        id_cliente,
        razao_social
      FROM empresa_cliente
      WHERE id_cliente = ? AND cadastro_ativo=1
      LIMIT 1
    `;

  db.query(sqlEmpresa, [id], (erroEmpresa, resultadoEmpresa) => {
    if (erroEmpresa) {
      console.error("Erro ao buscar empresa:", erroEmpresa);

      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar empresa",
        erro: erroEmpresa.message,
      });
    }

    if (resultadoEmpresa.length === 0) {
      return res.status(404).json({
        sucesso: false,
        mensagem: "Empresa não encontrada",
      });
    }

    const sqlDocumentos = `
        SELECT
          td.id_tipo_documento,
          td.nome,

          CASE
            WHEN EXISTS (
              SELECT 1
              FROM envio_documento ed
              ${sync.joinState("ed")}
              WHERE COALESCE(ad.lixeira, 0) = 0 AND ed.id_cliente = ctd.id_cliente
                AND ed.id_tipo_documento = ctd.id_tipo_documento
                AND ed.mes_referencia = ?
                AND ed.status = 'ENVIADO'
            )
            THEN 'ENVIADO'
            ELSE 'PENDENTE'
          END AS status,

          (
            SELECT MAX(ed2.data_envio)
            FROM envio_documento ed2
            ${sync.joinState("ed2")}
            WHERE COALESCE(ad.lixeira, 0) = 0 AND ed2.id_cliente = ctd.id_cliente
              AND ed2.id_tipo_documento = ctd.id_tipo_documento
              AND ed2.mes_referencia = ?
              AND ed2.status = 'ENVIADO'
          ) AS data_envio

        FROM cliente_tipo_documento ctd
        JOIN empresa_cliente ativa ON ativa.id_cliente=ctd.id_cliente AND ativa.cadastro_ativo=1
        INNER JOIN tipo_documento td
          ON td.id_tipo_documento = ctd.id_tipo_documento

        WHERE ctd.id_cliente = ?
          AND ctd.ativo = 1

        ORDER BY td.nome
      `;

    db.query(
      sqlDocumentos,
      [mesReferencia, mesReferencia, id],
      (erroDocumentos, documentos) => {
        if (erroDocumentos) {
          console.error(
            "Erro ao buscar documentos da empresa:",
            erroDocumentos,
          );

          return res.status(500).json({
            sucesso: false,
            mensagem: "Erro ao buscar documentos da empresa",
            erro: erroDocumentos.message,
          });
        }

        const enviados = documentos.filter(
          (documento) => documento.status === "ENVIADO",
        ).length;

        const pendentes = documentos.filter(
          (documento) => documento.status === "PENDENTE",
        ).length;

        return res.json({
          sucesso: true,
          empresa: resultadoEmpresa[0],
          resumo: {
            total: documentos.length,
            enviados,
            pendentes,
          },
          documentos,
        });
      },
    );
  });
});

// Lista as empresas vinculadas a uma obrigação
// e informa quais enviaram ou estão pendentes
// na competência selecionada.
router.get("/dashboard/obrigacao/:id/empresas", autenticarToken, contadorAtivo, (req, res) => {
  const { id } = req.params;
  const { competencia } = req.query;

  if (!id || !/^\d+$/.test(id)) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Obrigação inválida",
    });
  }

  if (!competencia || !/^\d{4}-\d{2}$/.test(competencia)) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Competência inválida",
    });
  }

  const mesReferencia = `${competencia}-01`;

  const sqlObrigacao = `
      SELECT
        id_tipo_documento,
        nome
      FROM tipo_documento
      WHERE id_tipo_documento = ?
      LIMIT 1
    `;

  db.query(sqlObrigacao, [id], (erroObrigacao, resultadoObrigacao) => {
    if (erroObrigacao) {
      console.error("Erro ao buscar obrigação:", erroObrigacao);

      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar obrigação",
        erro: erroObrigacao.message,
      });
    }

    if (resultadoObrigacao.length === 0) {
      return res.status(404).json({
        sucesso: false,
        mensagem: "Obrigação não encontrada",
      });
    }

    const sqlEmpresas = `
        SELECT
          ec.id_cliente,
          ec.razao_social,

          CASE
            WHEN EXISTS (
              SELECT 1
              FROM envio_documento ed
              ${sync.joinState("ed")}
              WHERE COALESCE(ad.lixeira, 0) = 0 AND ed.id_cliente = ctd.id_cliente
                AND ed.id_tipo_documento = ctd.id_tipo_documento
                AND ed.mes_referencia = ?
                AND ed.status = 'ENVIADO'
            )
            THEN 'ENVIADO'
            ELSE 'PENDENTE'
          END AS status,

          (
            SELECT MAX(ed2.data_envio)
            FROM envio_documento ed2
            ${sync.joinState("ed2")}
            WHERE COALESCE(ad.lixeira, 0) = 0 AND ed2.id_cliente = ctd.id_cliente
              AND ed2.id_tipo_documento = ctd.id_tipo_documento
              AND ed2.mes_referencia = ?
              AND ed2.status = 'ENVIADO'
          ) AS data_envio

        FROM cliente_tipo_documento ctd

        INNER JOIN empresa_cliente ec
          ON ec.id_cliente = ctd.id_cliente AND ec.cadastro_ativo=1

        WHERE ctd.id_tipo_documento = ?
          AND ctd.ativo = 1

        ORDER BY ec.razao_social
      `;

    db.query(
      sqlEmpresas,
      [mesReferencia, mesReferencia, id],
      (erroEmpresas, empresas) => {
        if (erroEmpresas) {
          console.error("Erro ao buscar empresas da obrigação:", erroEmpresas);

          return res.status(500).json({
            sucesso: false,
            mensagem: "Erro ao buscar empresas da obrigação",
            erro: erroEmpresas.message,
          });
        }

        const enviados = empresas.filter(
          (empresa) => empresa.status === "ENVIADO",
        ).length;

        const pendentes = empresas.filter(
          (empresa) => empresa.status === "PENDENTE",
        ).length;

        return res.json({
          sucesso: true,
          obrigacao: resultadoObrigacao[0],
          resumo: {
            total: empresas.length,
            enviados,
            pendentes,
          },
          empresas,
        });
      },
    );
  });
});

router.get("/dashboard/empresas-sem-vinculo", autenticarToken, contadorAtivo, (req, res) => {
  const sql = `
      SELECT
        e.id_cliente,
        e.razao_social
      FROM empresa_cliente e
      LEFT JOIN cliente_tipo_documento ctd
        ON e.id_cliente = ctd.id_cliente
        AND ctd.ativo = 1
      WHERE e.cadastro_ativo=1
      GROUP BY
        e.id_cliente,
        e.razao_social
      HAVING COUNT(ctd.id_cliente_tipo_documento) = 0
      ORDER BY e.razao_social
    `;

  db.query(sql, (err, result) => {
    if (err) {
      console.error("Erro ao buscar empresas sem vínculo:", err);

      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar empresas sem documentos vinculados",
        erro: err.message,
      });
    }

    return res.json({
      quantidade: result.length,
      empresas: result,
    });
  });
});

router.get("/dashboard/obrigacoes", autenticarToken, contadorAtivo, (req, res) => {
  const { competencia } = req.query;

  if (!competencia || !/^\d{4}-\d{2}$/.test(competencia)) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Competência inválida",
    });
  }

  const mesReferencia = `${competencia}-01`;

  const sql = `
    SELECT
      td.id_tipo_documento,
      td.nome,

      SUM(
        CASE
          WHEN ed.id_envio IS NOT NULL
          THEN 1
          ELSE 0
        END
      ) AS enviados,

      SUM(
        CASE
          WHEN ed.id_envio IS NULL
          THEN 1
          ELSE 0
        END
      ) AS pendentes

    FROM tipo_documento td

    INNER JOIN cliente_tipo_documento ctd
      ON ctd.id_tipo_documento = td.id_tipo_documento
      AND ctd.ativo = 1
    JOIN empresa_cliente ativa ON ativa.id_cliente=ctd.id_cliente AND ativa.cadastro_ativo=1

    LEFT JOIN ${sync.sent} ed
      ON ed.id_cliente = ctd.id_cliente
      AND ed.id_tipo_documento = td.id_tipo_documento

    GROUP BY
      td.id_tipo_documento,
      td.nome

    ORDER BY
      td.nome
  `;

  db.query(sql, [mesReferencia], (err, result) => {
    if (err) {
      console.error("Erro ao buscar dashboard obrigações:", err);

      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar dashboard obrigações",
        erro: err.message,
      });
    }

    return res.json(result);
  });
});

router.get("/dashboard/competencias", autenticarToken, contadorAtivo, (req, res) => {
  const sql = `
    SELECT DISTINCT
      DATE_FORMAT(mes_referencia, '%Y-%m') AS competencia
    FROM envio_documento ed
    JOIN empresa_cliente ec ON ec.id_cliente=ed.id_cliente AND ec.cadastro_ativo=1
    WHERE mes_referencia IS NOT NULL
    ORDER BY competencia DESC
  `;

  db.query(sql, (err, result) => {
    if (err) {
      console.error(err);

      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar competências do dashboard",
      });
    }

    res.json(result);
  });
});

// Uma linha por vínculo ativo. A mesma subconsulta do painel consolida reenvios e lixeira.
router.get("/dashboard/relatorio", autenticarToken, contadorAtivo, async (req,res) => {
  res.set("Cache-Control","private, no-store");
  const { competencia, empresa, obrigacao, situacao = "todas" } = req.query;
  if (typeof competencia !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(competencia) ||
      [empresa,obrigacao].some(id => id !== undefined &&
        (typeof id !== "string" || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) ||
      !["todas","enviadas","pendentes"].includes(situacao))
    return res.status(400).json({ mensagem: "Confira a competência e os filtros." });

  const filtros = ["v.ativo=1"];
  const params = [competencia+"-01"];
  if (empresa) { filtros.push("c.id_cliente=?"); params.push(empresa); }
  if (obrigacao) { filtros.push("t.id_tipo_documento=?"); params.push(obrigacao); }
  if (situacao === "enviadas") filtros.push("s.id_envio IS NOT NULL");
  if (situacao === "pendentes") filtros.push("s.id_envio IS NULL");
  try {
    const [linhas] = await db.promise().query(`
      SELECT c.id_cliente, c.razao_social AS empresa, t.id_tipo_documento, t.nome AS obrigacao,
        CASE WHEN s.id_envio IS NULL THEN 0 ELSE 1 END AS enviada,
        DATE_FORMAT(e.data_envio,'%Y-%m-%d') AS data
      FROM cliente_tipo_documento v
      JOIN empresa_cliente c ON c.id_cliente=v.id_cliente AND c.cadastro_ativo=1
      JOIN tipo_documento t ON t.id_tipo_documento=v.id_tipo_documento
      LEFT JOIN ${sync.sent} s ON s.id_cliente=v.id_cliente AND s.id_tipo_documento=v.id_tipo_documento
      LEFT JOIN envio_documento e ON e.id_envio=s.id_envio
      WHERE ${filtros.join(" AND ")}
      ORDER BY c.razao_social,c.id_cliente,t.nome,t.id_tipo_documento`,params);
    return res.json(linhas);
  } catch {
    return res.status(500).json({ mensagem: "Não foi possível consultar as obrigações." });
  }
});

module.exports = router;
