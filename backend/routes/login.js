const router = require("express").Router();
const db = require("../config/database");
const jwt = require("jsonwebtoken");

// Realiza a autenticação dos usuários cadastrados,
// validando as credenciais e retornando um token JWT.
router.post("/login", (req, res) => {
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

module.exports = router;
