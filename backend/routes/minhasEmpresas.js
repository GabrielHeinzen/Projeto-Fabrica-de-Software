const router = require("express").Router();
const db = require("../config/database");
const { autenticarToken, contadorAtivo, administrador } = require("../middlewares/auth");

// Rotas responsáveis pelo gerenciamento das empresas,
// contemplando cadastro, consulta, edição e exclusão.
router.post("/empresa", autenticarToken, contadorAtivo, (req, res) => {
  const {
    cnpj,
    razao_social,
    regime_tributario,
    possui_funcionarios,
    possui_notas_venda,
    presta_servicos,
    documentos,
  } = req.body;

  if (!cnpj || !razao_social || !regime_tributario) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Preencha os campos obrigatórios",
    });
  }

  const sql = `
    INSERT INTO empresa_cliente
    (cnpj, razao_social, regime_tributario,
     possui_funcionarios, possui_notas_venda,
     presta_servicos)
    VALUES (?, ?, ?, ?, ?, ?)
  `;

  db.query(
    sql,
    [
      cnpj,
      razao_social,
      regime_tributario,
      possui_funcionarios,
      possui_notas_venda,
      presta_servicos,
    ],
    (err, result) => {
      if (err) {
        console.error(err);

        return res.status(500).json({
          sucesso: false,
          mensagem: "Erro ao cadastrar empresa",
        });
      }

      const idCliente = result.insertId;

      const documentosNormalizados = Array.isArray(documentos)
        ? [...new Set(documentos.map(Number))]
          .filter((idDocumento) => Number.isInteger(idDocumento))
          .filter((idDocumento) => idDocumento > 0)
        : [];

      if (documentosNormalizados.length === 0) {
        return res.status(201).json({
          sucesso: true,
          mensagem: "Empresa cadastrada sem documentos vinculados",
          id_empresa: idCliente,
          documentos_vinculados: 0,
        });
      }

      const valoresVinculos = documentosNormalizados.map((idDocumento) => [
        idCliente,
        idDocumento,
        1,
      ]);

      const sqlVinculos = `
    INSERT INTO cliente_tipo_documento
    (
      id_cliente,
      id_tipo_documento,
      ativo
    )
    VALUES ?
  `;

      db.query(sqlVinculos, [valoresVinculos], (erroVinculos) => {
        if (erroVinculos) {
          console.error("Erro ao vincular documentos à empresa:", erroVinculos);

          return res.status(500).json({
            sucesso: false,
            mensagem:
              "A empresa foi cadastrada, mas ocorreu um erro ao vincular os documentos",
            id_empresa: idCliente,
          });
        }

        return res.status(201).json({
          sucesso: true,
          mensagem: "Empresa e documentos cadastrados com sucesso",
          id_empresa: idCliente,
          documentos_vinculados: documentosNormalizados.length,
        });
      });
    },
  );
});

router.get("/empresa", autenticarToken, contadorAtivo, (req, res) => {
  const sql = "SELECT * FROM empresa_cliente" + (req.query.situacao === "todas" ? "" : " WHERE cadastro_ativo=1");

  db.query(sql, (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar empresas",
      });
    }

    res.json(result);
  });
});

const { statusHandler, excluirEmpresa } = require("../services/atividade");
router.put("/empresa/:id/atividade", autenticarToken, contadorAtivo, administrador, statusHandler(db.promise(),"empresa"));

router.delete("/empresa/:id", autenticarToken, contadorAtivo, administrador, async (req,res) => {
  try {
    const [status,mensagem] = await excluirEmpresa(db.promise(),req.params.id);
    res.status(status).json({ sucesso:status===200, mensagem });
  } catch (err) {
    if (err.errno === 1451) return res.status(409).json({mensagem:"Há registros vinculados. Use a inativação."});
    res.status(500).json({mensagem:"Não foi possível excluir a empresa."});
  }
});

router.put("/empresa/:id", autenticarToken, contadorAtivo, (req, res) => {
  const { id } = req.params;

  const {
    cnpj,
    razao_social,
    regime_tributario,
    possui_funcionarios,
    possui_notas_venda,
    presta_servicos,
    documentos,
  } = req.body;

  if (!cnpj || !razao_social || !regime_tributario) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Preencha os campos obrigatórios",
    });
  }

  if (documentos !== undefined &&
    (!Array.isArray(documentos) ||
      documentos.some((valor) =>
        !Number.isSafeInteger(valor) || valor <= 0
      ))) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Lista de documentos inválida",
    });
  }

  const idsDocumentos = documentos === undefined
    ? undefined
    : [...new Set(documentos)];

  db.getConnection((erroConexao, connection) => {
    if (erroConexao) {
      console.error(erroConexao);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao conectar ao banco",
      });
    }

    const falhar = (erro) => {
      console.error("Erro ao atualizar empresa:", erro);

      connection.rollback(() => {
        connection.release();
        res.status(500).json({
          sucesso: false,
          mensagem: "Erro ao atualizar empresa e documentos",
        });
      });
    };

    connection.beginTransaction((erroTransacao) => {
      if (erroTransacao) {
        connection.release();
        return res.status(500).json({
          sucesso: false,
          mensagem: "Erro ao iniciar atualização",
        });
      }

      const sqlEmpresa = `
        UPDATE empresa_cliente
        SET
          cnpj = ?,
          razao_social = ?,
          regime_tributario = ?,
          possui_funcionarios = ?,
          possui_notas_venda = ?,
          presta_servicos = ?
        WHERE id_cliente = ? AND cadastro_ativo=1
      `;

      connection.query(
        sqlEmpresa,
        [
          cnpj,
          razao_social,
          regime_tributario,
          possui_funcionarios,
          possui_notas_venda,
          presta_servicos,
          id,
        ],
        (erroEmpresa, resultado) => {
          if (erroEmpresa) return falhar(erroEmpresa);

          if (resultado.affectedRows === 0) {
            return connection.rollback(() => {
              connection.release();
              res.status(404).json({
                sucesso: false,
                mensagem: "Empresa não encontrada",
              });
            });
          }

          const confirmar = () => {
            connection.commit((erroCommit) => {
              if (erroCommit) return falhar(erroCommit);

              connection.release();

              res.json({
                sucesso: true,
                mensagem: "Empresa atualizada com sucesso",
              });
            });
          };

          // Se o campo não foi enviado, mantém os vínculos atuais.
          if (idsDocumentos === undefined) {
            return confirmar();
          }

          // Desativa os vínculos anteriores.
          connection.query(
            `UPDATE cliente_tipo_documento
             SET ativo = 0
             WHERE id_cliente = ?`,
            [id],
            (erroDesativacao) => {
              if (erroDesativacao) return falhar(erroDesativacao);

              // Array vazio significa remover todos os vínculos.
              if (idsDocumentos.length === 0) {
                return confirmar();
              }

              // Reativa os existentes e insere os novos.
              const sqlVinculo = `
                INSERT INTO cliente_tipo_documento
                  (id_cliente, id_tipo_documento, ativo)
                VALUES (?, ?, 1)
                ON DUPLICATE KEY UPDATE ativo = 1
              `;

              const inserirProximo = (indice) => {
                if (indice >= idsDocumentos.length) {
                  return confirmar();
                }

                connection.query(
                  sqlVinculo,
                  [id, idsDocumentos[indice]],
                  (erroVinculo) => {
                    if (erroVinculo) return falhar(erroVinculo);
                    inserirProximo(indice + 1);
                  }
                );
              };

              inserirProximo(0);
            }
          );
        }
      );
    });
  });
});

// Consulta os documentos obrigatórios vinculados a uma empresa
router.get("/empresa/:id/documentos-vinculados", autenticarToken, contadorAtivo, (req, res) => {
  const { id } = req.params;

  const sql = `
    SELECT
      ctd.id_tipo_documento,
      td.nome,
      td.periodicidade
    FROM cliente_tipo_documento AS ctd
    JOIN empresa_cliente ec ON ec.id_cliente=ctd.id_cliente AND ec.cadastro_ativo=1
    INNER JOIN tipo_documento AS td
      ON td.id_tipo_documento = ctd.id_tipo_documento
    WHERE ctd.id_cliente = ?
      AND ctd.ativo = 1
    ORDER BY td.nome ASC
  `;

  db.query(sql, [id], (erro, resultados) => {
    if (erro) {
      console.error("Erro ao consultar documentos vinculados:", erro);

      return res.status(500).json({
        erro: "Erro ao consultar documentos vinculados."
      });
    }

    return res.json(resultados);
  });
});

module.exports = router;
