const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { criarRecuperacao } = require("../services/recuperacao");
const { conferir } = require("../services/senhas");
const { criarGmail } = require("../services/gmail");

const email = "teste@example.org";
const senha = "nova senha para teste";
function resposta() {
  return {
    code: 200, set() {}, status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function cenario(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE contador(id_contador INTEGER PRIMARY KEY,email TEXT,senha_login TEXT);" +
    "CREATE TABLE recuperacao_senha(id_contador INTEGER PRIMARY KEY,resumo TEXT UNIQUE,vinculo TEXT,solicitado INTEGER,versao INTEGER DEFAULT 0)");
  db.prepare("INSERT INTO contador VALUES (1,?,?)").run(email,"antiga");
  db.exec("ALTER TABLE contador ADD COLUMN cadastro_ativo INTEGER DEFAULT 1");
  const pool = {
    getConnection() { return this; },
    beginTransaction() { db.exec("BEGIN"); },
    commit() { db.exec("COMMIT"); },
    async rollback() { db.exec("ROLLBACK"); },
    release() {},
    async query(sql, params = []) {
      const stmt = db.prepare(sql.replace(/ FOR UPDATE/g,"").replace(/ON DUPLICATE KEY UPDATE[^]*/,
        "ON CONFLICT(id_contador) DO UPDATE SET resumo=excluded.resumo,vinculo=excluded.vinculo,solicitado=excluded.solicitado"));
      if (sql.startsWith("SELECT")) return [stmt.all(...params)];
      return [{ affectedRows: stmt.run(...params).changes }];
    },
  };
  let time = Date.now();
  const mensagens = [];
  const env = { DOCORYS_URL: "https://docorys.example" };
  const api = criarRecuperacao(pool, env, () => ({ enviar: msg => mensagens.push(msg) }), () => time);
  async function pedir(valor = email) {
    const res = api.solicitar({ ip:"local", body:{ email:valor }, headers:{ host:"outro.example" } }, resposta());
    await new Promise(resolve => setImmediate(resolve));
    return [res.code, res.body];
  }
  const trocar = (token, confirmacao = senha) =>
    api.redefinir({ ip:"local", body:{ token, senha, confirmacao } }, resposta());
  return { pedir, trocar, mensagens, db, env, avancar: ms => time += ms,
    token: () => mensagens.at(-1).texto.match(/#token=([\w-]+)/)[1],
    registro: () => db.prepare("SELECT * FROM recuperacao_senha JOIN contador USING(id_contador)").get() };
}

test("mesma resposta, envio apenas ao cadastro e link do domínio configurado", async t => {
  const c = cenario(t);
  const r = await c.pedir("outro@example.org");
  assert.equal(c.mensagens.length, 0);
  assert.equal(r[0], 202);
  assert.deepEqual(await c.pedir(email.toUpperCase()), r);
  assert.equal(c.mensagens[0].para, email);
  assert.ok(c.mensagens[0].html.includes('href="https://docorys.example/RedefinirSenha#token=' + c.token() + '"'));
  assert.ok(!JSON.stringify(c.registro()).includes(c.token()));
  c.env.DOCORYS_URL = "http://inseguro.example";
  assert.equal((await c.pedir())[0], 503);
});

test("troca a senha uma vez, exige confirmação e incrementa a versão da sessão", async t => {
  const c = cenario(t);
  await c.pedir();
  const token = c.token();
  assert.equal((await c.trocar(token, "diferente")).code, 400);
  assert.equal((await c.trocar(token)).code, 200);
  assert.equal((await c.trocar(token)).code, 400);
  assert.equal(c.registro().versao, 1);
  assert.equal(c.registro().resumo, null);
  assert.match(c.registro().senha_login, /^scrypt\$/);
  assert.ok(await conferir(senha,c.registro().senha_login));
});

test("limita reenvio, substitui o link e expira aos 15 minutos", async t => {
  const c = cenario(t);
  await c.pedir();
  const antigo = c.token();
  await c.pedir();
  assert.equal(c.mensagens.length, 1);
  c.avancar(60000);
  await c.pedir();
  assert.notEqual(antigo,c.token());
  assert.equal((await c.trocar(antigo)).code, 400);
  c.avancar(60000);
  await c.pedir();
  assert.equal(c.mensagens.length, 2);
  c.avancar(14*60000);
  assert.equal((await c.trocar(c.token())).code, 400);
  assert.equal(c.registro().senha_login, "antiga");
});

test("mudança de e-mail invalida o link enviado ao endereço anterior", async t => {
  const c = cenario(t);
  await c.pedir();
  c.db.exec("UPDATE contador SET email='novo@example.org'");
  assert.equal((await c.trocar(c.token())).code, 400);
  assert.equal(c.registro().versao, 0);
});

test("falha de gravação preserva senha, sessão e pedido", async t => {
  const c = cenario(t);
  await c.pedir();
  const antes = c.registro();
  c.db.exec("CREATE TRIGGER falhar BEFORE UPDATE ON contador BEGIN SELECT RAISE(ABORT,'erro'); END");
  assert.equal((await c.trocar(c.token())).code, 503);
  assert.deepEqual(c.registro(), antes);
});

test("Gmail monta mensagem com texto e HTML sem acessar a rede", async t => {
  const c = cenario(t);
  await c.pedir();
  let mime;
  const gmail = criarGmail({GMAIL_FROM:email,GMAIL_CLIENT_ID:"teste",GMAIL_CLIENT_SECRET:"teste",GMAIL_REFRESH_TOKEN:"teste"},
    async (url, opts) => {
      if (url.includes("oauth2")) return Response.json({access_token:"teste",expires_in:3600});
      mime = Buffer.from(JSON.parse(opts.body).raw,"base64url").toString();
      return Response.json({id:"teste"});
    });
  await gmail.enviar(c.mensagens[0]);
  assert.match(mime,/multipart\/alternative/);
  assert.match(mime,/text\/plain/);
  assert.match(mime,/text\/html/);
});

test("conta inativa não recebe link e não usa link existente", async t => {
  const c = cenario(t);
  await c.pedir();
  c.db.exec("UPDATE contador SET cadastro_ativo=0");
  c.avancar(61000);
  assert.equal((await c.pedir())[0],202);
  assert.equal(c.mensagens.length,1);
  assert.equal((await c.trocar(c.token())).code,400);
});
