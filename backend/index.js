// IMPORTAÇÃO DAS DEPENDÊNCIAS UTILIZADAS PELA APLICAÇÃO
// Bibliotecas responsáveis pelo servidor, banco de dados,
// autenticação, upload de arquivos, envio de e-mails e agendamentos.
const express = require("express");
const cors = require("cors");
const mysql = require("mysql2");
const history = require("./services/history");
const sync = require("./services/driveSync");
const { createTrashHandler } = require("./services/driveTrash");
const drive = require("./services/drive");
const { pipeline } = require("node:stream/promises");
const multer = require("multer");
const path = require("path");
const jwt = require("jsonwebtoken");
const cron = require("node-cron");
const nodemailer = require("nodemailer");
require("dotenv").config();

// Inicializa a aplicação Express e configura os middlewares globais,
// permitindo requisições entre aplicações e o recebimento de JSON.
const app = express();

app.use(
  cors({
    origin: "*",
  }),
);
app.use(express.json());

// Middleware responsável por validar o token JWT enviado nas
// requisições protegidas, garantindo que apenas usuários
// autenticados possam acessar determinadas funcionalidades.
function autenticarToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({
      sucesso: false,
      mensagem: "Token não informado",
    });
  }

  const token = authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({
      sucesso: false,
      mensagem: "Token inválido",
    });
  }

  try {
    const usuario = jwt.verify(token, process.env.JWT_SECRET);
    req.usuario = usuario;
    next();
  } catch (erro) {
    return res.status(401).json({
      sucesso: false,
      mensagem: "Token expirado ou inválido",
    });
  }
}

// O escritório compartilha todas as empresas. Uma conta removida perde
// acesso mesmo que seu JWT ainda não tenha expirado.
function contadorAtivo(req, res, next) {
  if (!req.usuario?.id) return res.status(401).json({ mensagem: "Sessão inválida" });
  db.query("SELECT 1 FROM contador WHERE id_contador = ? LIMIT 1", [req.usuario.id], (err, rows) => {
    if (err) return res.status(500).json({ mensagem: "Erro ao validar a conta" });
    if (!rows.length) return res.status(401).json({ mensagem: "Conta não encontrada" });
    next();
  });
}

const receber = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 25 * 1024 * 1024, fields: 4, fieldSize: 1024 },
}).single("documento");

function validarUpload(req, res, next) {
  receber(req, res, (err) => {
    if (err) return res.status(400).json({ mensagem: "Envie um arquivo de até 25 MB." });
    const f = req.file;
    if (f) {
      const pdf = f.mimetype === "application/pdf" && /\.pdf$/i.test(f.originalname) &&
        f.buffer.subarray(0, 5).equals(Buffer.from("%PDF-"));
      const jpg = f.mimetype === "image/jpeg" && /\.jpe?g$/i.test(f.originalname) &&
        f.buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
      if (!pdf && !jpg) return res.status(400).json({ mensagem: "Envie um PDF ou JPG válido." });
    }
    next();
  });
}

// Realiza a conexão com o banco de dados ao iniciar a API,
// exibindo uma mensagem de sucesso ou erro no console.
const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: Number(process.env.DB_PORT),

  ssl: {
    ca: process.env.DB_CA_CERT
      ? process.env.DB_CA_CERT.replace(/\\n/g, "\n")
      : undefined,
    rejectUnauthorized: true,
  },

  waitForConnections: true,
  connectionLimit: 10,
  maxIdle: 5,
  idleTimeout: 60000,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  connectTimeout: 20000,
});

// Testa a conexão com o banco ao iniciar o servidor
db.getConnection((erro, conexao) => {
  if (erro) {
    console.error("Erro ao conectar no banco:", erro);
    return;
  }

  console.log("Banco conectado 🚀");
  conexao.release();
});

// Configuração do serviço responsável pelo envio automático
// de notificações por e-mail aos usuários do sistema.
const { createRecovery } = require("./services/uploadRecovery");
const { createReplacement, schema: replacementSchema } = require("./services/replacement");
const replacement = createReplacement(db.promise(), drive, {
  save: (doc, status) => driveSync.save(doc, status, false, true),
}, sync.joinState);
const recovery = createRecovery(db.promise(), drive, replacement, history);
const driveSync = sync.createSync(db.promise(), drive, recovery, history);
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// Endpoint utilizado apenas para verificar se a API
// está em funcionamento.
app.get("/", (req, res) => {
  res.send("API rodando 🚀");
});

// Realiza a autenticação dos usuários cadastrados,
// validando as credenciais e retornando um token JWT.
app.post("/login", (req, res) => {
  const { email, senha } = req.body || {};
  if (typeof email !== "string" || typeof senha !== "string" || !email.trim() || !senha) {
    return res.status(400).json({ sucesso: false, mensagem: "Informe e-mail e senha" });
  }

  const sql = `
    SELECT * FROM contador
    WHERE email = ? AND senha_login = ?
  `;

  db.query(sql, [email, senha], (erro, resultado) => {
    if (erro) {
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro no servidor",
      });
    }

    if (resultado.length > 0) {
      const token = jwt.sign(
        {
          id: resultado[0].id_contador,
          nome: resultado[0].Nome,
          email: resultado[0].email,
        },
        process.env.JWT_SECRET,
        { expiresIn: "1d" },
      );

      res.json({
        sucesso: true,
        usuario: resultado[0].Nome,
        token,
      });
    } else {
      res.status(401).json({
        sucesso: false,
        mensagem: "Email ou senha inválidos",
      });
    }
  });
});

// Efetua o cadastro de novos contadores,
// verificando previamente se o e-mail já existe.
app.post("/register", autenticarToken, contadorAtivo, (req, res) => {
  const { nome, email, senha, telefone } = req.body;

  if (!nome || !email || !senha) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Preencha os campos obrigatorios",
    });
  }

  const emailNormalizado = email.trim().toLowerCase();

  const checkSql = "SELECT id_contador FROM contador WHERE email = ? LIMIT 1";

  db.query(checkSql, [emailNormalizado], (checkErr, checkResult) => {
    if (checkErr) {
      console.error(checkErr);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro no servidor",
      });
    }

    if (checkResult.length > 0) {
      return res.status(409).json({
        sucesso: false,
        mensagem: "Email ja cadastrado",
      });
    }

    const insertSql = `
      INSERT INTO contador (Nome, email, senha_login, telefone)
      VALUES (?, ?, ?, ?)
    `;

    db.query(
      insertSql,
      [nome.trim(), emailNormalizado, senha, telefone || null],
      (err, result) => {
        if (err) {
          console.error(err);
          return res.status(500).json({
            sucesso: false,
            mensagem: "Erro ao cadastrar usuario",
          });
        }

        res.status(201).json({
          sucesso: true,
          mensagem: "Cadastro realizado com sucesso",
          id_contador: result.insertId,
        });
      },
    );
  });
});

// Rotas responsáveis pelo gerenciamento dos contadores,
// permitindo consultar, editar e remover usuários.
app.get("/contador", autenticarToken, contadorAtivo, (req, res) => {
  const sql = `
    SELECT id_contador, Nome AS nome, email, telefone
    FROM contador
    ORDER BY Nome
  `;

  db.query(sql, (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar contadores",
      });
    }

    res.json(result);
  });
});

app.get("/contador/:id", autenticarToken, contadorAtivo, (req, res) => {
  const { id } = req.params;

  const sql = `
    SELECT id_contador, Nome AS nome, email, telefone
    FROM contador
    WHERE id_contador = ?
    LIMIT 1
  `;

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar contador",
      });
    }

    if (result.length === 0) {
      return res.status(404).json({
        sucesso: false,
        mensagem: "Contador nao encontrado",
      });
    }

    return res.json({
      sucesso: true,
      contador: result[0],
    });
  });
});

app.delete("/contador/:id", autenticarToken, contadorAtivo, (req, res) => {
  const { id } = req.params;

  const sql = "DELETE FROM contador WHERE id_contador = ?";

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao deletar contador",
      });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({
        sucesso: false,
        mensagem: "Contador nao encontrado",
      });
    }

    return res.json({
      sucesso: true,
      mensagem: "Contador excluido com sucesso",
    });
  });
});

app.put("/contador/:id", autenticarToken, contadorAtivo, (req, res) => {
  const { id } = req.params;
  const { nome, email, telefone, senha } = req.body;

  if (!nome || !email) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Preencha os campos obrigatorios",
    });
  }

  const emailNormalizado = email.trim().toLowerCase();
  const senhaNormalizada = typeof senha === "string" ? senha.trim() : "";

  const checkSql = `
    SELECT id_contador
    FROM contador
    WHERE email = ? AND id_contador <> ?
    LIMIT 1
  `;

  db.query(checkSql, [emailNormalizado, id], (checkErr, checkResult) => {
    if (checkErr) {
      console.error(checkErr);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro no servidor",
      });
    }

    if (checkResult.length > 0) {
      return res.status(409).json({
        sucesso: false,
        mensagem: "Email ja cadastrado",
      });
    }

    let updateSql = `
      UPDATE contador
      SET Nome = ?,
          email = ?,
          telefone = ?
    `;
    const params = [nome.trim(), emailNormalizado, telefone || null];

    if (senhaNormalizada) {
      updateSql += ", senha_login = ?";
      params.push(senhaNormalizada);
    }

    updateSql += " WHERE id_contador = ?";
    params.push(id);

    db.query(updateSql, params, (err, result) => {
      if (err) {
        console.error(err);
        return res.status(500).json({
          sucesso: false,
          mensagem: "Erro ao atualizar contador",
        });
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({
          sucesso: false,
          mensagem: "Contador nao encontrado",
        });
      }

      return res.json({
        sucesso: true,
        mensagem: "Contador atualizado com sucesso",
      });
    });
  });
});

// Rotas responsáveis pelo gerenciamento das empresas,
// contemplando cadastro, consulta, edição e exclusão.
app.post("/empresa", (req, res) => {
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

app.get("/empresa", (req, res) => {
  const sql = "SELECT * FROM empresa_cliente";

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

app.delete("/empresa/:id", (req, res) => {
  const { id } = req.params;

  const sql = "DELETE FROM empresa_cliente WHERE id_cliente = ?";

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao deletar empresa",
      });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({
        sucesso: false,
        mensagem: "Empresa não encontrada",
      });
    }

    res.json({
      sucesso: true,
      mensagem: "Empresa deletada com sucesso",
    });
  });
});


app.put("/empresa/:id", (req, res) => {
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
        WHERE id_cliente = ?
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


// Importa a função responsável pelo cálculo das datas
// de vencimento conforme a periodicidade definida.
const { calcularProximoVencimento } = require("./utils/periodicidade");

// Recebe o upload do documento enviado pela empresa,
// registra as informações do arquivo e grava o envio
// na base de dados.
app.post("/empresa/:id/documentos", autenticarToken, contadorAtivo, validarUpload, (req, res) => {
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
      WHERE td.id_tipo_documento = ? AND c.id_cliente = ? AND c.ativo = 1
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
          mensagem: "Tipo de documento não encontrado",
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

// Rotas responsáveis por fornecer os indicadores
// utilizados no dashboard da aplicação.
let consultaCota;
app.get("/dashboard/armazenamento", autenticarToken, contadorAtivo, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    // Compartilha somente consultas simultâneas da mesma conta do escritório.
    consultaCota ??= drive.storageQuota().finally(() => { consultaCota = null; });
    res.json(await consultaCota);
  } catch {
    res.status(502).json({ mensagem: "Não foi possível consultar o armazenamento do Google." });
  }
});

app.get("/dashboard", autenticarToken, (req, res) => {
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

app.get("/dashboard/empresas", autenticarToken, (req, res) => {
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
      ON ctd.id_cliente = e.id_cliente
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

app.get("/dashboard/empresa/:id/documentos", autenticarToken, (req, res) => {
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
      WHERE id_cliente = ?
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
app.get("/dashboard/obrigacao/:id/empresas", autenticarToken, (req, res) => {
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
          ON ec.id_cliente = ctd.id_cliente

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

app.get("/dashboard/empresas-sem-vinculo", autenticarToken, (req, res) => {
  const sql = `
      SELECT
        e.id_cliente,
        e.razao_social
      FROM empresa_cliente e
      LEFT JOIN cliente_tipo_documento ctd
        ON e.id_cliente = ctd.id_cliente
        AND ctd.ativo = 1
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

app.get("/dashboard/obrigacoes", autenticarToken, (req, res) => {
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

app.get("/dashboard/competencias", autenticarToken, (req, res) => {
  const sql = `
    SELECT DISTINCT
      DATE_FORMAT(mes_referencia, '%Y-%m') AS competencia
    FROM envio_documento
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

const PORT = process.env.PORT || 3001;

// Lista todos os documentos enviados pelas empresas,
// permitindo a consulta dos anexos registrados.
app.get("/documentos-recebidos/:envio/historico", autenticarToken, contadorAtivo,
  history.handler(db.promise()));

app.post("/documentos-recebidos/:envio/lixeira", autenticarToken, contadorAtivo,
  createTrashHandler(db.promise(), drive, driveSync));

app.get("/documentos-recebidos/:envio/arquivo", autenticarToken, contadorAtivo, async (req, res) => {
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

app.get("/documentos-recebidos", autenticarToken, contadorAtivo, (req, res) => {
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

// Rotas responsáveis pelo gerenciamento dos documentos
// obrigatórios cadastrados no sistema.
app.get("/documentos", autenticarToken, (req, res) => {
  const sql = `
    SELECT 
      id_tipo_documento AS id,
      nome,
      dia_limite_envio,
      periodicidade,
      permite_sem_anexo
    FROM tipo_documento
    ORDER BY nome
  `;

  db.query(sql, (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar documentos",
      });
    }

    res.json(result);
  });
});

app.post("/documentos", autenticarToken, (req, res) => {
  const { nome, data_limite, periodicidade, permite_sem_anexo } = req.body;

  if (!nome || !data_limite || !periodicidade) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Preencha todos os campos obrigatórios",
    });
  }

  const permiteSemAnexoNormalizado =
    permite_sem_anexo === true ||
    permite_sem_anexo === 1 ||
    permite_sem_anexo === "1";

  const sql = `
    INSERT INTO tipo_documento
    (
      nome,
      dia_limite_envio,
      periodicidade,
      permite_sem_anexo
    )
    VALUES (?, ?, ?, ?)
  `;

  db.query(
    sql,
    [nome, data_limite, periodicidade, permiteSemAnexoNormalizado ? 1 : 0],
    (err, result) => {
      if (err) {
        console.error(err);

        return res.status(500).json({
          sucesso: false,
          mensagem: "Erro ao cadastrar documento",
        });
      }

      res.status(201).json({
        sucesso: true,
        mensagem: "Documento cadastrado com sucesso",
        id: result.insertId,
      });
    },
  );
});

app.delete("/documentos/:id", autenticarToken, (req, res) => {
  const { id } = req.params;

  const sql = "DELETE FROM tipo_documento WHERE id_tipo_documento = ?";

  db.query(sql, [id], (err, result) => {
    if (err) {
      if (err.code === "ER_ROW_IS_REFERENCED_2") {
        return res.status(409).json({
          sucesso: false,
          mensagem:
            "Este documento possui envios vinculados e não pode ser excluído.",
        });
      }

      console.error(err);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao excluir documento",
      });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({
        sucesso: false,
        mensagem: "Documento não encontrado",
      });
    }

    res.json({
      sucesso: true,
      mensagem: "Documento excluído com sucesso",
    });
  });
});

// Atualiza as informações de um documento cadastrado
app.put("/documentos/:id", autenticarToken, (req, res) => {
  const { id } = req.params;

  const { nome, data_limite, periodicidade, permite_sem_anexo } = req.body;

  if (!nome || !data_limite || !periodicidade) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Preencha todos os campos obrigatórios",
    });
  }

  const permiteSemAnexoNormalizado =
    permite_sem_anexo === true ||
    permite_sem_anexo === 1 ||
    permite_sem_anexo === "1";

  const sql = `
    UPDATE tipo_documento
    SET nome = ?,
        dia_limite_envio = ?,
        periodicidade = ?,
        permite_sem_anexo = ?
    WHERE id_tipo_documento = ?
  `;

  db.query(
    sql,
    [nome, data_limite, periodicidade, permiteSemAnexoNormalizado ? 1 : 0, id],
    (err, result) => {
      if (err) {
        console.error(err);

        return res.status(500).json({
          sucesso: false,
          mensagem: "Erro ao atualizar documento",
        });
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({
          sucesso: false,
          mensagem: "Documento não encontrado",
        });
      }

      res.json({
        sucesso: true,
        mensagem: "Documento atualizado com sucesso",
      });
    },
  );
});

// Verifica diariamente os documentos pendentes,
// identificando aqueles próximos ao vencimento e
// enviando notificações por e-mail aos contadores.
async function verificarPrazosDocumentos() {
  console.log("Verificando documentos próximos do vencimento...");

  const sql = `
    SELECT
      ec.razao_social,
      td.nome,
      td.dia_limite_envio
    FROM envio_documento ed
    INNER JOIN empresa_cliente ec
      ON ec.id_cliente = ed.id_cliente
    INNER JOIN tipo_documento td
      ON td.id_tipo_documento = ed.id_tipo_documento
    WHERE ed.status = 'PENDENTE'
  `;

  db.query(sql, async (err, documentos) => {
    if (err) {
      console.error("Erro ao verificar documentos:", err);
      return;
    }

    console.log("Documentos encontrados:", documentos.length);
    console.log(documentos);

    const hoje = new Date();

    for (const documento of documentos) {
      const vencimento = new Date(documento.dia_limite_envio);

      const diferencaDias = Math.ceil(
        (vencimento - hoje) / (1000 * 60 * 60 * 24),
      );

      console.log("Dias restantes:", diferencaDias);

      db.query("SELECT email FROM contador", async (erroEmails, contadores) => {
        if (erroEmails) {
          console.error(erroEmails);
          return;
        }

        const destinatarios = contadores.map((c) => c.email);

        if (destinatarios.length === 0) return;

        try {
          await transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: destinatarios.join(","),
            subject:
              diferencaDias === 7
                ? "⚠ Documento vence em 7 dias"
                : "🚨 Documento vence amanhã",
            text: `
Empresa: ${documento.razao_social}

Documento: ${documento.nome}

Prazo final:
${vencimento.toLocaleDateString("pt-BR")}

Dias restantes:
${diferencaDias}

Acesse o sistema para verificar os documentos pendentes.
            `,
          });

          console.log(`Email enviado para documento ${documento.nome}`);
        } catch (erroEnvio) {
          console.error("Erro ao enviar email:", erroEnvio);
        }
      });
    }
  });
}

cron.schedule("0 0 * * *", () => {
  console.log("Executando rotina automática de notificações");
  verificarPrazosDocumentos();
});

verificarPrazosDocumentos();

// Consulta o status dos documentos enviados por empresa,
// considerando a competência informada na requisição.
app.get("/empresa/:id/documentos/status", (req, res) => {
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

//Traz uma consulta que mostra empresas que
//não possuem nenhum vínculo com algum documento
app.get(
  "/dashboard/empresas-sem-vinculo",
  autenticarToken,
  async (req, res) => {
    try {
      const [empresas] = await pool.query(
        `
          SELECT
            ec.id_cliente,
            ec.razao_social
          FROM empresa_cliente ec
          LEFT JOIN cliente_tipo_documento ctd
            ON ctd.id_cliente = ec.id_cliente
           AND ctd.ativo = 1
          WHERE ec.id_contador = ?
          GROUP BY
            ec.id_cliente,
            ec.razao_social
          HAVING COUNT(ctd.id_cliente_tipo_documento) = 0
          ORDER BY ec.razao_social
        `,
        [idContador],
      );

      return res.json({
        quantidade: empresas.length,
        empresas,
      });
    } catch (erro) {
      console.error("Erro ao buscar empresas sem vínculo:", erro);

      return res.status(500).json({
        erro: "Erro ao buscar empresas sem documentos vinculados.",
      });
    }
  },
);

// Consulta os documentos obrigatórios vinculados a uma empresa
app.get("/empresa/:id/documentos-vinculados", autenticarToken, (req, res) => {
  const { id } = req.params;

  const sql = `
    SELECT
      ctd.id_tipo_documento,
      td.nome,
      td.periodicidade
    FROM cliente_tipo_documento AS ctd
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

// Inicializa o servidor da API na porta configurada,
// permitindo o acesso às rotas da aplicação.
async function iniciar() {
  const pool = db.promise();
  try {
    await pool.query("SELECT id_envio FROM anexo_drive_estado LIMIT 0");
  } catch (err) {
    if (err.errno !== 1146) throw err;
    await pool.query(sync.schema);
  }
  try {
    await pool.query("SELECT operacao FROM reenvio_drive LIMIT 0");
  } catch (err) {
    if (err.errno !== 1146) throw err;
    await pool.query(replacementSchema);
  }
  for (const [table, ddl] of [
    ["historico_documentos", history.schema],
    ["envio_drive_operacao", require("./services/uploadRecovery").schema],
    ["anexo_drive_auditoria", require("./services/driveTrash").schema],
  ]) {
    try {
      await pool.query("SELECT 1 FROM " + table + " LIMIT 0");
    } catch (err) {
      if (err.errno !== 1146) throw err;
      await pool.query(ddl);
    }
  }
  app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
    cron.schedule("*/30 * * * *", driveSync.run);
    void driveSync.run();
  });
}

iniciar().catch(err => {
  console.error("Falha ao preparar tabelas do Drive. Verifique o banco e a permissão CREATE.", err.code);
  process.exit(1);
});
