const test = require("node:test");
const assert = require("node:assert/strict");
const drive = require("../services/drive");
const { createTrashHandler } = require("../services/driveTrash");

function setup(t, options = {}) {
  for (const key of ["DRIVE_CLIENT_ID","DRIVE_CLIENT_SECRET","DRIVE_REFRESH_TOKEN"]) process.env[key] = "fake";
  const log = [];
  t.mock.method(console, "error", () => {});
  t.mock.method(global, "fetch", async (url, opts) => {
    if (url.includes("oauth2.googleapis.com")) return Response.json({access_token:"mock"});
    assert.ok(url.includes("/files/arquivo?"));
    if (opts.method) {
      log.push(opts.method);
      assert.deepEqual(JSON.parse(opts.body), {trashed:true});
      if (options.denied) return new Response(null,{status:403});
      return Response.json({id:"arquivo",trashed:true});
    }
    return Response.json({mimeType:"application/pdf",trashed:!!options.already,
      appProperties:{empresa:options.company || "15"}});
  });
  const db = {async query(sql, args) {
    if (sql.includes("FROM envio_documento")) return [[{id_cliente:15,id_envio:7,url_arquivo: options.path || "drive:arquivo"}]];
    if (sql.startsWith("INSERT")) {
      assert.deepEqual(args.slice(1), [7,3,"drive:arquivo"]);
      if (options.noAudit) throw Error("banco");
      log.push("pedido");
    }
    if (sql.startsWith("UPDATE")) log.push("confirmado");
    return [[]];
  }};
  const handler = createTrashHandler(db,drive,{async save(doc,status){
    if (options.failSync) throw Error("estado");
    log.push(status);
  }});
  const send = async (confirmar=true) => {
    const res={code:200,status(code){this.code=code;return this;},json(data){return {...data, code:this.code}}};
    return handler({params:{envio:"7"},usuario:{id:3},body:{confirmar}},res);
  };
  return {log,send};
}

test("registra o contador antes do PATCH e bloqueia cliques concorrentes",async t=>{
  const {log,send}=setup(t);
  const [a,b]=await Promise.all([send(),send()]);
  assert.equal(a.estado,"LIXEIRA");
  assert.equal(b.code,409);
  assert.deepEqual(log,["pedido","PATCH","confirmado","LIXEIRA"]);
});

test("arquivo já na lixeira só atualiza a situação local",async t=>{
  const {log,send}=setup(t,{already:true});
  assert.equal((await send()).code,200);
  assert.deepEqual(log,["LIXEIRA"]);
});

for (const [nome,options,code] of [
  ["sem confirmação",{cancel:true},400],
  ["arquivo legado",{path:"/uploads/x.pdf"},409],
  ["empresa divergente",{company:"16"},409],
  ["falha na auditoria",{noAudit:true},502],
  ["Drive negou a operação",{denied:true},403],
  ["confirmação remota com falha de sincronização",{failSync:true},202],
]) test(nome,async t=>{
  const {log,send}=setup(t,options);
  assert.equal((await send(!options.cancel)).code,code);
  assert.deepEqual(log,options.denied ? ["pedido","PATCH"] :
    options.failSync ? ["pedido","PATCH","confirmado"] : []);
});
