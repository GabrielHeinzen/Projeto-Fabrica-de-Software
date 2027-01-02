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
    nodemailer: { createTransport: () => ({}) },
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
    "PUT /documentos/:id autenticarToken contadorAtivo",
    "PUT /empresa/:id autenticarToken contadorAtivo",
    "PUT /meu-perfil autenticarToken contadorAtivo",
  ]);
});

test("a inicialização agenda prazos e sincronização uma vez", async t => {
  const api = carregar(t, "../index");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(api.tarefas, ["0 0 * * *", "*/30 * * * *"]);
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
