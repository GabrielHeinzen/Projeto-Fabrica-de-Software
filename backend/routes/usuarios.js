const router = require("express").Router();
const db = require("../config/database");
const { autenticarToken, contadorAtivo } = require("../middlewares/auth");

// Efetua o cadastro de novos contadores,
// verificando previamente se o e-mail já existe.
router.post("/register", autenticarToken, contadorAtivo, (req, res) => {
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
router.get("/contador", autenticarToken, contadorAtivo, (req, res) => {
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

router.get("/contador/:id", autenticarToken, contadorAtivo, (req, res) => {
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

router.delete("/contador/:id", autenticarToken, contadorAtivo, (req, res) => {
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

router.put("/contador/:id", autenticarToken, contadorAtivo, (req, res) => {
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

module.exports = router;
