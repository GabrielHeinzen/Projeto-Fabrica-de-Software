const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { createRecovery } = require("../services/uploadRecovery");
const { createSync } = require("../services/driveSync");
const driveApi = require("../services/drive");

const input = {
  key: "12345678-1234-1234-1234-123456789012",
  company:"15", type:"1", month:"2026-12", day:"2026-12-28",
  file:{originalname:"DAS.pdf",buffer:Buffer.from("%PDF-"),mimetype:"application/pdf"},
};

function fixture(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  sql.exec(`
    CREATE TABLE envio_drive_operacao (operacao TEXT PRIMARY KEY, drive_id TEXT UNIQUE,
      id_cliente INTEGER, id_tipo_documento INTEGER, competencia TEXT, dia TEXT,
      nome_original TEXT, resumo TEXT, id_envio INTEGER);
    CREATE TABLE envio_documento (id_envio INTEGER PRIMARY KEY, id_cliente INTEGER,
      id_tipo_documento INTEGER, mes_referencia TEXT, data_envio TEXT, status TEXT,
      nome_arquivo TEXT, url_arquivo TEXT);
    CREATE TABLE anexo_drive_estado (id_envio INTEGER, referencia TEXT, lixeira INTEGER, indisponivel INTEGER);
  `);
  const fault = {};
  const db = {
    async query(query,args=[]) {
      if (fault.reserve && query.includes("INSERT INTO envio_drive_operacao")) throw Error("offline");
      const stmt = sql.prepare(query.replace(" FOR UPDATE",""));
      if (/^SELECT/.test(query)) return [stmt.all(...args)];
      const result = stmt.run(...args);
      if (fault.write && query.startsWith("UPDATE envio_drive_operacao")) throw Error("rollback");
      return [{insertId:result.lastInsertRowid}];
    },
    async getConnection(){ return this; },
    async beginTransaction(){ sql.exec("BEGIN"); },
    async rollback(){ sql.exec("ROLLBACK"); },
    async commit(){ sql.exec("COMMIT"); if (fault.commit) throw Error("timeout"); },
    release(){},
  };
  const items = new Map();
  const drive = {
    state:driveApi.state,
    reserveId:async () => "file1",
    inventory:async () => items,
    inspect:async id => fault.offline ? null : items.get(id),
    async upload(file,company,month,type,names,op) {
      assert.equal(op.drive_id,"file1");
      if (items.has(op.drive_id)) throw Error("409");
      items.set(op.drive_id,{id:op.drive_id,mimeType:file.mimetype,trashed:false,
        appProperties:{empresa:company,competencia:month,tipo:type,operacao:op.operacao}});
      if (fault.upload) throw Error("timeout");
      return op.drive_id;
    },
  };
  const recovery = createRecovery(db,drive);
  return {db,drive,recovery,items,fault,docs:()=>sql.prepare("SELECT * FROM envio_documento").all()};
}

test("reserva indisponível impede upload",async t=>{
  const f=fixture(t);
  f.fault.reserve=true;
  await assert.rejects(f.recovery.send(input));
  assert.equal(f.items.size,0);
});

test("rollback após INSERT e recuperação depois de reiniciar com zero envios",async t=>{
  const f=fixture(t);
  f.fault.write=true;
  await assert.rejects(f.recovery.send(input),{stored:true});
  assert.equal(f.docs().length,0);
  f.fault.write=false;
  const next=createRecovery(f.db,f.drive);
  const job=createSync(f.db,f.drive,next);
  const jobs=await next.listPending();
  await job.run();
  await next.recover(jobs,f.items);
  assert.equal(f.docs().length,1);
  assert.equal(f.docs()[0].url_arquivo,"drive:file1");
  assert.equal(f.docs()[0].mes_referencia,"2026-12-01");
  assert.equal(f.docs()[0].nome_arquivo,"DAS.pdf");
  assert.equal((await next.listPending()).length,0);
});

test("commit com resposta perdida e repetição não duplicam o registro",async t=>{
  const f=fixture(t);
  f.fault.commit=true;
  assert.equal(await f.recovery.send(input),1);
  assert.equal(await f.recovery.send(input),1);
  await assert.rejects(f.recovery.send({...input,company:"16"}),{invalid:true});
  assert.equal(f.docs().length,1);
});

test("resposta perdida do Drive com consulta imediata",async t=>{
  const f=fixture(t);
  f.fault.upload=true;
  assert.equal(await f.recovery.send(input),1);
  assert.equal(f.items.size,1);
});

test("não vincula item ausente, na lixeira, de outra empresa ou sem operação correspondente",async t=>{
  const f=fixture(t);
  f.fault.upload=f.fault.offline=true;
  await assert.rejects(f.recovery.send(input));
  const jobs=await f.recovery.listPending();
  const item=f.items.get("file1");
  for (const candidate of [null,{...item,trashed:true},...[
    {empresa:"17"},{competencia:"2025-01"},{tipo:"9"},{operacao:"outra"},
  ].map(p=>({...item,appProperties:{...item.appProperties,...p}}))]) {
    await f.recovery.recover(jobs,new Map([["file1",candidate]]));
    assert.equal(f.docs().length,0);
  }
  f.fault.offline=false;
  assert.equal(await f.recovery.send(input),1);
  assert.equal(f.items.size,1);
});

test("registro opcional sem arquivo não exige o Drive",async t=>{
  const f=fixture(t);
  await f.recovery.send({...input,file:null});
  assert.equal(f.docs()[0].url_arquivo,null);
  assert.equal(f.items.size,0);
});
