const router = require("express").Router();
const pool = require("../config/database").promise();
const { autenticarToken, contadorAtivo, administrador } = require("../middlewares/auth");
const { alterar, perfis } = require("../services/perfis");
const { codificar } = require("../services/senhas");

const campos = "SELECT id_contador, Nome AS nome, email, telefone, perfil, cadastro_ativo FROM contador";
const resposta = (res, status, mensagem) => res.status(status).json({ sucesso: status < 400, mensagem });

function dadosValidos(body) {
  if (!body || typeof body.nome !== "string" || !body.nome.trim() ||
      typeof body.email !== "string" || !body.email.trim() ||
      (body.telefone != null && !["string","number"].includes(typeof body.telefone)) ||
      (body.senha !== undefined && (typeof body.senha !== "string" || !body.senha.trim()))) return null;
  return { nome: body.nome.trim(), email: body.email.trim().toLowerCase(),
    telefone: body.telefone || null, perfil: body.perfil, senha: body.senha, senhaAtual: body.senhaAtual, lembretes: body.lembretes };
}

router.post("/register", autenticarToken, contadorAtivo, administrador, async (req, res) => {
  const dados = dadosValidos(req.body);
  if (!dados?.senha || !perfis.includes(dados.perfil ?? "FUNCIONARIO"))
    return resposta(res, 400, "Confira os dados e o perfil.");
  const [existe] = await pool.query("SELECT id_contador FROM contador WHERE email = ? LIMIT 1", [dados.email]);
  if (existe.length) return resposta(res, 409, "E-mail já cadastrado.");
  const [result] = await pool.query(
    "INSERT INTO contador (Nome, email, senha_login, telefone, perfil) VALUES (?,?,?,?,?)",
    [dados.nome, dados.email, await codificar(dados.senha), dados.telefone, dados.perfil ?? "FUNCIONARIO"]);
  res.status(201).json({ sucesso: true, mensagem: "Cadastro realizado com sucesso", id_contador: result.insertId });
});

router.get("/contador", autenticarToken, contadorAtivo, administrador, async (req, res) => {
  const [rows] = await pool.query(campos + " ORDER BY Nome");
  res.json(rows);
});

async function consultar(req, res) {
  const id = req.params.id ?? req.usuario.id;
  if (!/^[1-9]\d*$/.test(id)) return resposta(res, 400, "Código inválido.");
  const [[contador]] = await pool.query(campos + " WHERE id_contador = ?", [id]);
  if (!contador) return resposta(res, 404, "Usuário não encontrado.");
  if (!req.params.id) {
    const [[prefs]] = await pool.query("SELECT semanal, prazo FROM preferencias_email WHERE id_contador = ?", [id]);
    contador.lembretes = { semanal: !!prefs?.semanal, prazo: !!prefs?.prazo };
  }
  res.json({ sucesso: true, contador });
}

async function salvar(req, res) {
  const id = req.params.id ?? req.usuario.id;
  if (!/^[1-9]\d*$/.test(id)) return resposta(res, 400, "Código inválido.");
  const excluir = req.method === "DELETE";
  const dados = excluir ? null : dadosValidos(req.body);
  if (!excluir && !dados) return resposta(res, 400, "Confira os dados informados.");
  const [status, mensagem] = await alterar(pool, req.usuario.id, id, dados);
  return resposta(res, status, mensagem);
}

router.get("/meu-perfil", autenticarToken, contadorAtivo, consultar);
router.put("/meu-perfil", autenticarToken, contadorAtivo, salvar);
router.get("/contador/:id", autenticarToken, contadorAtivo, administrador, consultar);
router.put("/contador/:id", autenticarToken, contadorAtivo, administrador, salvar);
router.put("/contador/:id/atividade", autenticarToken, contadorAtivo, administrador,
  require("../services/atividade").statusHandler(pool,"contador"));
router.delete("/contador/:id", autenticarToken, contadorAtivo, administrador, salvar);

router.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.errno === 1451) return resposta(res,409,"Há registros vinculados. Use a inativação.");
  if (err.errno === 1062) return resposta(res, 409, "E-mail já cadastrado.");
  return resposta(res, 500, "Não foi possível concluir a operação.");
});

module.exports = router;
