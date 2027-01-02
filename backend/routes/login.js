const router = require("express").Router();
const db = require("../config/database");
const jwt = require("jsonwebtoken");

const { criarRecuperacao } = require("../services/recuperacao");
const recuperacao = criarRecuperacao(db.promise());
router.post("/senha/solicitar", recuperacao.solicitar);
router.post("/senha/redefinir", recuperacao.redefinir);

const { conferir } = require("../services/senhas");

router.post("/login", async (req, res) => {
  const { email, senha } = req.body || {};
  if (typeof email !== "string" || typeof senha !== "string" || !email.trim() || !senha)
    return res.status(400).json({ sucesso: false, mensagem: "Informe e-mail e senha" });

  const [[conta]] = await db.promise().query(
    `SELECT c.id_contador, c.Nome, c.email, c.perfil, c.senha_login, COALESCE(r.versao,0) AS versao
     FROM contador c LEFT JOIN recuperacao_senha r ON r.id_contador=c.id_contador WHERE c.cadastro_ativo=1 AND c.email = ? LIMIT 1`,
    [email.trim().toLowerCase()]);
  if (!conta || !await conferir(senha, conta.senha_login))
    return res.status(401).json({ sucesso: false, mensagem: "E-mail ou senha inválidos" });

  const token = jwt.sign({ id: conta.id_contador, versao: Number(conta.versao), nome: conta.Nome, email: conta.email },
    process.env.JWT_SECRET, { expiresIn: "1d" });
  res.json({ sucesso: true, usuario: conta.Nome, id: conta.id_contador, perfil: conta.perfil, token });
});

module.exports = router;
