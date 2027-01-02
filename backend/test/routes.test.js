const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

// Carrega os módulos reais da aplicação sem abrir portas ou acessar serviços.
// O coletor registra o método, o caminho e a ordem dos middlewares.
function carregar(t, entry) {
  const rotas = new Map();
  const duplicadas = [];
  const tarefas = [];
  const consultas = [];
  const portas = [];
  let pools = 0;
  const pool = {
    promise() { return this; },
    getConnection(cb) { cb(null, { release() {} }); },
    async query(sql, ...args) {
      consultas.push(sql);
      const cb = args.at(-1);
      if (typeof cb === "function") cb(null, []);
      return [[]];
    },
  };
  const router = () => {
    const api = {
      use(modulo) { if (modulo?.registrar) modulo.registrar(); },
      listen(port, cb) { portas.push(port); cb(); },
    };
    const pendentes = [];
    api.registrar = () => { for (const registrar of pendentes) registrar(); };
    for (const method of ["get","post","put","delete","patch"]) {
      api[method] = (path, ...handlers) => {
        const key = method.toUpperCase() + " " + path;
        const registrar = () => {
          if (rotas.has(key)) duplicadas.push(key);
          else rotas.set(key, handlers);
        };
        if (api.raiz) registrar();
        else pendentes.push(registrar);
      };
    }
    return api;
  };
  const express = () => Object.assign(router(), {raiz:true});
  express.Router = router;
  express.json = () => () => {};
  const deps = {
    express, cors: () => () => {},
    dotenv: { config() {} },
    mysql2: { createPool() { pools++; return pool; } },
    multer: Object.assign(() => ({ single: () => (_req, _res, next) => next() }), {memoryStorage: () => ({})}),
    jsonwebtoken: {},
    "node-cron": { schedule(expr) { tarefas.push(expr); } },
  };
  const original = Module._load;
  const mock = t.mock.method(Module, "_load", function(name, ...args) {
    if (Object.hasOwn(deps, name)) return deps[name];
    return original.call(this, name, ...args);
  });
  // Não reutilizar a instância de app nem o pool simulado entre testes.
  const existentes = new Set(Object.keys(require.cache));
  t.after(() => {
    for (const path of Object.keys(require.cache)) {
      if (!existentes.has(path)) delete require.cache[path];
    }
  });
  try { require(entry); } finally { mock.mock.restore(); }
  return { rotas, duplicadas, tarefas, portas, consultas, pools, pool };
}

test("a montagem da API mantém as rotas e os middlewares sem iniciar jobs", t => {
  const api = carregar(t, "../app");
  assert.deepEqual(api.tarefas, []);
  assert.deepEqual(api.portas, []);
  assert.deepEqual(api.consultas, []);
  assert.deepEqual(api.duplicadas, []);
  assert.equal(api.pools, 1);
  const assinaturas = [];
  for (const [chave, handlers] of api.rotas) {
    assert.ok(handlers.every(fn => typeof fn === "function"), chave);
    assinaturas.push([chave, ...handlers.slice(0, -1).map(fn => fn.name)].join(" "));
  }
  assert.deepEqual(assinaturas.sort(), [
    "DELETE /contador/:id autenticarToken contadorAtivo administrador",
    "DELETE /documentos/:id autenticarToken contadorAtivo",
    "DELETE /empresa/:id autenticarToken contadorAtivo administrador",
    "GET /",
    "GET /contador autenticarToken contadorAtivo administrador",
    "GET /contador/:id autenticarToken contadorAtivo administrador",
    "GET /dashboard autenticarToken contadorAtivo",
    "GET /dashboard/armazenamento autenticarToken contadorAtivo",
    "GET /dashboard/competencias autenticarToken contadorAtivo",
    "GET /dashboard/empresa/:id/documentos autenticarToken contadorAtivo",
    "GET /dashboard/empresas autenticarToken contadorAtivo",
    "GET /dashboard/empresas-sem-vinculo autenticarToken contadorAtivo",
    "GET /dashboard/obrigacao/:id/empresas autenticarToken contadorAtivo",
    "GET /dashboard/obrigacoes autenticarToken contadorAtivo",
    "GET /dashboard/relatorio autenticarToken contadorAtivo",
    "GET /documentos autenticarToken contadorAtivo",
    "GET /documentos-recebidos autenticarToken contadorAtivo",
    "GET /documentos-recebidos/:envio/arquivo autenticarToken contadorAtivo",
    "GET /documentos-recebidos/:envio/historico autenticarToken contadorAtivo",
    "GET /empresa autenticarToken contadorAtivo",
    "GET /empresa/:id/documentos-vinculados autenticarToken contadorAtivo",
    "GET /empresa/:id/documentos/status autenticarToken contadorAtivo",
    "GET /meu-perfil autenticarToken contadorAtivo",
    "POST /documentos autenticarToken contadorAtivo",
    "POST /documentos-recebidos/:envio/lixeira autenticarToken contadorAtivo",
    "POST /empresa autenticarToken contadorAtivo",
    "POST /empresa/:id/documentos autenticarToken contadorAtivo validarUpload",
    "POST /login",
    "POST /register autenticarToken contadorAtivo administrador",
    "POST /senha/redefinir",
    "POST /senha/solicitar",
    "PUT /contador/:id autenticarToken contadorAtivo administrador",
    "PUT /contador/:id/atividade autenticarToken contadorAtivo administrador",
    "PUT /documentos/:id autenticarToken contadorAtivo",
    "PUT /empresa/:id autenticarToken contadorAtivo",
    "PUT /empresa/:id/atividade autenticarToken contadorAtivo administrador",
    "PUT /meu-perfil autenticarToken contadorAtivo",
  ]);
});

test("a inicialização agenda prazos e sincronização uma vez", async t => {
  const api = carregar(t, "../index");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(api.tarefas, ["0 8-23 * * *", "*/30 * * * *"]);
  assert.equal(api.portas.length, 1);
});

test("a recuperação encerra sessões anteriores e aceita a nova versão", t => {
  const api = carregar(t, "../app");
  const validar = api.rotas.get("GET /meu-perfil")[1];
  let versao = 0;
  api.pool.query = (_, params, cb) => cb(null, [{ perfil: "FUNCIONARIO", versao }]);
  function acesso(usuario) {
    let status;
    const res = { status(n) { status = n; return this; }, json() {} };
    validar({ usuario }, res, () => { status = 200; });
    return status;
  }
  assert.equal(acesso({ id: 1 }), 200);
  versao++;
  assert.equal(acesso({ id: 1 }), 401);
  assert.equal(acesso({ id: 1, versao: 0 }), 401);
  assert.equal(acesso({ id: 1, versao: 1 }), 200);
});

test("dashboard e anexos omitem inativas, documentos recebidos preservam os arquivos",async t=>{
  const {DatabaseSync}=require("node:sqlite");
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.function("DATE_FORMAT",(valor,formato)=>valor);
  db.exec(`
    CREATE TABLE empresa_cliente(id_cliente INTEGER,razao_social TEXT,cadastro_ativo INTEGER);
    CREATE TABLE tipo_documento(id_tipo_documento INTEGER,nome TEXT);
    CREATE TABLE cliente_tipo_documento(id_cliente_tipo_documento INTEGER,id_cliente INTEGER,id_tipo_documento INTEGER,ativo INTEGER);
    CREATE TABLE envio_documento(id_envio INTEGER,id_cliente INTEGER,id_tipo_documento INTEGER,mes_referencia TEXT,status TEXT,url_arquivo TEXT,nome_arquivo TEXT,data_envio TEXT);
    CREATE TABLE anexo_drive_estado(id_envio INTEGER,referencia TEXT,lixeira INTEGER,indisponivel INTEGER);
    INSERT INTO empresa_cliente VALUES (1,'Ativa',1),(2,'Inativa',0),(3,'Sem vínculo',0);
    INSERT INTO tipo_documento VALUES(1,'DIME');
    INSERT INTO cliente_tipo_documento VALUES(1,1,1,1),(2,2,1,1);
    INSERT INTO envio_documento VALUES(1,2,1,'2027-01-01','ENVIADO','drive:1','a.pdf','2027-01-02');
  `);
  const api=carregar(t,"../app");
  api.pool.query=(sql,args,cb)=>{
    if (!cb) {cb=args;args=[];}
    cb(null,db.prepare(sql).all(...args));
  };
  function get(path,id=1,situacao) {
    const res={status(code){this.code=code;return this;},json(body){this.body=body;}};
    api.rotas.get("GET "+path).at(-1)({params:{id:String(id)},query:{competencia:"2027-01",situacao}},res);
    return res;
  }
  assert.equal(get("/empresa").body.length,1);
  assert.equal(get("/empresa",1,"todas").body.length,3);
  assert.equal(get("/dashboard").body.total_obrigacoes,1);
  assert.equal(get("/dashboard/empresas").body.length,1);
  assert.equal(get("/dashboard/obrigacoes").body[0].enviados,0);
  assert.equal(get("/dashboard/empresa/:id/documentos",2).code,404);
  assert.equal(get("/dashboard/empresa/:id/documentos").body.resumo.total,1);
  assert.equal(get("/dashboard/obrigacao/:id/empresas").body.resumo.total,1);
  assert.equal(get("/dashboard/empresas-sem-vinculo").body.quantidade,0);
  assert.equal(get("/dashboard/competencias").body.length,0);
  assert.equal(get("/documentos-recebidos").body[0].razao_social,"Inativa");
  api.pool.promise=()=>({query:async(sql,args)=>[db.prepare(sql).all(...args)]});
  async function relatorio(filtros) {
    const res={set(){},status(n){this.code=n;return this;},json(dados){this.body=dados;}};
    await api.rotas.get("GET /dashboard/relatorio").at(-1)({query:{competencia:"2027-01",...filtros}},res);
    return res;
  }
  assert.equal((await relatorio({empresa:"2"})).body.length,0);
  assert.equal((await relatorio({situacao:"pendentes"})).body[0].empresa,"Ativa");
  assert.equal((await relatorio({competencia:"2027-13"})).code,400);
  assert.equal((await relatorio({empresa:["1"]})).code,400);
  db.exec("UPDATE empresa_cliente SET cadastro_ativo=1 WHERE id_cliente=2");
  assert.equal(get("/dashboard").body.total_enviados,1);
  db.exec("INSERT INTO envio_documento VALUES(2,2,1,'2027-01-01','ENVIADO','drive:2','b.pdf','2027-01-03')");
  const enviadas=(await relatorio({empresa:"2",obrigacao:"1",situacao:"enviadas"})).body;
  assert.equal(enviadas.length,1);
  assert.equal(enviadas[0].data,"2027-01-03");
  db.exec("INSERT INTO anexo_drive_estado VALUES(2,'drive:2',1,0)");
  assert.equal((await relatorio({empresa:"2"})).body[0].data,"2027-01-02");
  db.exec("INSERT INTO anexo_drive_estado VALUES(1,'drive:1',1,0)");
  assert.equal((await relatorio({situacao:"pendentes"})).body.length,2);
});

test("conta inativa perde acesso pelo login e pela sessão já emitida",async t=>{
  const {DatabaseSync}=require("node:sqlite");
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(`
    CREATE TABLE contador(id_contador INTEGER,Nome TEXT,email TEXT,perfil TEXT,senha_login TEXT,cadastro_ativo INTEGER);
    CREATE TABLE recuperacao_senha(id_contador INTEGER,versao INTEGER);
    INSERT INTO contador VALUES(1,'Ana','ana@example.org','ADMIN','teste',0);
  `);
  const api=carregar(t,"../app");
  api.pool.query=(sql,args,cb)=>{
    const rows=db.prepare(sql).all(...args);
    if (cb) return cb(null,rows);
    return [rows];
  };
  const res={status(code){this.code=code;return this;},json(){}};
  await api.rotas.get("POST /login").at(-1)({body:{email:"ana@example.org",senha:"teste"}},res);
  assert.equal(res.code,401);
  res.code=null;
  api.rotas.get("GET /meu-perfil")[1]({usuario:{id:1}},res,()=>assert.fail());
  assert.equal(res.code,401);
});
