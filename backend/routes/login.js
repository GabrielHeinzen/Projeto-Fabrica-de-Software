const router = require("express").Router();
const db = require("../config/database");
const jwt = require("jsonwebtoken");

const { conferir } = require("../services/senhas");

router.post("/login", async (req, res) => {
  const { email, senha } = req.body || {};
  if (typeof email !== "string" || typeof senha !== "string" || !email.trim() || !senha)
    return res.status(400).json({ sucesso: false, mensagem: "Informe e-mail e senha" });

  const [[conta]] = await db.promise().query(
    "SELECT id_contador, Nome, email, perfil, senha_login FROM contador WHERE email = ? LIMIT 1",
    [email.trim().toLowerCase()]);
  if (!conta || !await conferir(senha, conta.senha_login))
    return res.status(401).json({ sucesso: false, mensagem: "E-mail ou senha inválidos" });

  const token = jwt.sign({ id: conta.id_contador, nome: conta.Nome, email: conta.email },
    process.env.JWT_SECRET, { expiresIn: "1d" });
  res.json({ sucesso: true, usuario: conta.Nome, id: conta.id_contador, perfil: conta.perfil, token });
});

module.exports = router;
