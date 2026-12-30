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

const { createReplacement } = require("../services/replacement");

function fixture(t, replace = false) {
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
  sql.exec("CREATE TABLE reenvio_drive (operacao TEXT PRIMARY KEY,id_envio INTEGER,referencia TEXT,id_contador INTEGER,confirmado_em TEXT)");
  sql.function("DATE_FORMAT", (value, format) => value);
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
  const moved = [];
  drive.trash = async id => {
    assert.equal(sql.isTransaction, false);
    assert.ok(sql.prepare("SELECT id_envio FROM envio_documento WHERE url_arquivo='drive:file1'").get());
    if (fault.trash) throw Error("offline");
    moved.push(id);
    return true;
  };
  const replacement = createReplacement(db,drive,{
    save: async doc => db.query("INSERT INTO anexo_drive_estado VALUES (?,?,1,0)",[doc.id_envio,doc.url_arquivo])
  }, () => "LEFT JOIN anexo_drive_estado ad ON ad.id_envio=ed.id_envio");
  const recovery = createRecovery(db,drive,replace ? replacement : undefined);
  return {sql,moved,db,drive,recovery,items,fault,docs:()=>sql.prepare("SELECT * FROM envio_documento").all()};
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

function existing(t) {
  const f = fixture(t,true);
  f.sql.exec(`INSERT INTO envio_documento VALUES
    (1,15,1,'2026-12-01','2026-12-02','ENVIADO','a.pdf','drive:a'),
    (2,15,1,'2026-12-01','2026-12-03','ENVIADO','b.pdf','drive:b'),
    (3,16,1,'2026-12-01','2026-12-02','ENVIADO','c.pdf','drive:c'),
    (4,15,1,'2026-11-01','2026-12-02','ENVIADO','d.pdf','drive:d'),
    (5,15,2,'2026-12-01','2026-12-02','ENVIADO','e.pdf','drive:e'),
    (6,15,1,'2026-12-01','2026-12-02','ENVIADO','f.pdf','drive:f');
    INSERT INTO anexo_drive_estado VALUES(6,'drive:f',1,0);`);
  return f;
}

const confirmed = {...input, previous:"1", user:9};

test("confirmação só lista anexos ativos da mesma empresa, tipo e competência", async t=>{
  const f=existing(t);
  await assert.rejects(f.recovery.send(input), err=>{
    assert.deepEqual(err.choices.map(row=>row.id),["2","1"]);
    return true;
  });
  for (const previous of ["3","4","5","6"])
    await assert.rejects(f.recovery.send({...confirmed,previous}),{invalid:true});
  await assert.rejects(f.recovery.send({...confirmed,file:null}),{invalid:true});
  assert.equal(f.items.size,0);
  assert.deepEqual(f.moved,[]);
});

test("substitui só o escolhido após commit e não repete a lixeira", async t=>{
  const f=existing(t);
  await f.recovery.send(confirmed);
  await f.recovery.send({...confirmed,previous:"2"});
  assert.deepEqual(f.moved,["a"]);
  assert.equal(f.docs().length,7);
  assert.equal(f.sql.prepare("SELECT id_contador FROM reenvio_drive WHERE confirmado_em IS NOT NULL").get().id_contador,9);
});

test("rollback preserva o anterior até recuperar o envio", async t=>{
  const f=existing(t);
  f.fault.write=true;
  await assert.rejects(f.recovery.send(confirmed));
  assert.deepEqual(f.moved,[]);
  f.fault.write=false;
  await f.recovery.recover(await f.recovery.listPending(),f.items);
  assert.deepEqual(f.moved,["a"]);
});

test("falha de lixeira mantém o envio e devolve aviso", async t=>{
  const f=existing(t);
  f.fault.trash=true;
  let warning;
  assert.equal(await f.recovery.send({...confirmed,notify:v=>{warning=v;}}),7);
  assert.match(warning,/Novo anexo salvo/);
  assert.deepEqual(f.moved,[]);
});

test("apenas anexos na lixeira não exigem confirmação", async t=>{
  const f=existing(t);
  f.sql.exec("INSERT INTO anexo_drive_estado VALUES (1,'drive:a',1,0),(2,'drive:b',1,0)");
  assert.equal(await f.recovery.send(input),7);
  assert.deepEqual(f.moved,[]);
});
