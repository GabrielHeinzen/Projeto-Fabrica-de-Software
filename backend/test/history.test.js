const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const history = require("../services/history");
const { createRecovery } = require("../services/uploadRecovery");

function fixture(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  sql.function("UNIX_TIMESTAMP", x => x == null ? null : Date.parse(x)/1000);
  sql.function("DATE_FORMAT", (x,format) => x);
  sql.exec(`
    CREATE TABLE envio_documento(id_envio INTEGER PRIMARY KEY, id_cliente INTEGER,id_tipo_documento INTEGER,mes_referencia,data_envio,status,nome_arquivo,url_arquivo);
    CREATE TABLE historico_documentos(id_envio,operacao UNIQUE,evento,id_contador,autor,instante DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE contador(id_contador INTEGER,Nome,cadastro_ativo INTEGER);
    CREATE TABLE empresa_cliente(id_cliente INTEGER,cadastro_ativo INTEGER);
    INSERT INTO empresa_cliente VALUES (1,1),(2,1);
    CREATE TABLE envio_drive_operacao(operacao PRIMARY KEY,drive_id,id_cliente,id_tipo_documento,competencia,dia,nome_original,resumo,id_envio);
    CREATE TABLE reenvio_drive(operacao,id_envio,id_contador,confirmado_em);
    CREATE TABLE anexo_drive_auditoria(id_envio,id_contador,confirmado_em);
    CREATE TABLE anexo_drive_estado(id_envio PRIMARY KEY,referencia,lixeira);
    INSERT INTO contador VALUES(8,'Maria',1);
    INSERT INTO envio_documento VALUES
      (1,1,2,'2026-12-01','2026-12-01','ENVIADO','a.pdf','drive:a'),
      (2,1,2,'2026-12-01','2026-12-03','ENVIADO','b.pdf','drive:b'),
      (3,2,2,'2026-12-01','2026-12-03','ENVIADO','c.pdf','drive:c'),
      (4,1,3,'2026-12-01','2026-12-03','ENVIADO','d.pdf','drive:d'),
      (5,1,2,'2026-11-01','2026-11-03','ENVIADO','e.pdf','drive:e');
    INSERT INTO envio_drive_operacao(operacao,id_envio) VALUES('op',2);
    INSERT INTO reenvio_drive VALUES('op',1,8,'2026-12-03');
    INSERT INTO anexo_drive_auditoria VALUES(2,8,'2026-12-04'),(2,8,NULL);
  `);
  const db = {
    async getConnection(){return this;},
    async beginTransaction(){sql.exec("BEGIN");},
    async rollback(){sql.exec("ROLLBACK");},
    async commit(){sql.exec("COMMIT");},
    release(){},
    async query(q,args=[]) {
      const stmt=sql.prepare(q.replace(" FOR UPDATE","").replace("CURRENT_TIMESTAMP(3)","CURRENT_TIMESTAMP"));
      if (/^(WITH|SELECT)/.test(q)) return [stmt.all(...args)];
      return [{insertId:stmt.run(...args).lastInsertRowid}];
    },
  };
  return {sql,db,list:(id=1)=>history.timeline(sql.prepare(history.query).all(id))};
}

test("agrupa versões sem misturar empresa, obrigação ou competência e ignora exclusão não confirmada",t=>{
  const {list}=fixture(t);
  assert.deepEqual(list(1),list(2));
  assert.deepEqual(list().map(x=>x.evento),["EXCLUSAO","REENVIO","ENVIO"]);
  assert.equal(list()[1].anterior,"a.pdf");
  assert.equal(list()[1].autor,"Maria");
  assert.equal(list()[2].autor,null);
  assert.equal(list()[2].data,"2026-12-01");
});

test("a sincronização registra só mudanças reais e preserva a lixeira quando não há acesso",async t=>{
  const {db,list}=fixture(t);
  const doc={id_envio:1,url_arquivo:"drive:a"};
  const save=(status,internal=false)=>history.observe(db,doc,status,internal,async(conn,prev)=>{
    const flag=status==="INDISPONIVEL"?prev.lixeira:Number(status==="LIXEIRA");
    await conn.query("INSERT OR REPLACE INTO anexo_drive_estado VALUES(1,'drive:a',?)",[flag]);
  });
  await save("DISPONIVEL");
  await save("LIXEIRA",true);
  await save("LIXEIRA");
  await save("INDISPONIVEL");
  await save("DISPONIVEL");
  await save("DISPONIVEL");
  await save("LIXEIRA");
  await save("LIXEIRA");
  assert.equal(list().filter(x=>x.evento==="RESTAURADO").length,1);
  assert.equal(list().filter(x=>x.evento==="LIXEIRA").length,1);
});

test("registra autor com e sem arquivo e não duplica em uma repetição",async t=>{
  const {db,sql,list}=fixture(t);
  const service=createRecovery(db,{reserveId:async()=>"z",upload:async()=>"z"},null,history);
  const input={user:8,month:"2026-12",day:"2026-12-12",type:"2",company:"1",
    key:"12345678-1234-1234-1234-123456789012",file:{originalname:"z.pdf",buffer:Buffer.from("abc")}};
  await service.send({...input,file:null});
  await service.send(input);
  await service.send(input);
  sql.exec("DELETE FROM contador");
  const added=list().filter(x=>x.envio>5);
  assert.equal(added.length,2);
  assert.ok(added.every(x=>x.autor==="Maria"));
  assert.ok(added.some(x=>x.evento==="SEM_ANEXO"));
});

test("falha ao gravar autoria desfaz o registro sem anexo",async t=>{
  const {db,sql}=fixture(t);
  sql.exec("DROP TABLE historico_documentos");
  await assert.rejects(createRecovery(db,{},null,history).send({month:"2026-12",day:"2026-12-12",company:1,type:2,user:8}));
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM envio_documento").get().n,5);
});

test("recuperação mantém a autoria da reserva e só revela o evento após o commit",async t=>{
  const {db,list}=fixture(t);
  const drive={reserveId:async()=>"pending",upload:async()=>{throw Error("timeout");},
    inspect:async()=>null,state:()=>"DISPONIVEL"};
  const service=createRecovery(db,drive,null,history);
  const key="12345678-1234-1234-1234-123456789012";
  await assert.rejects(service.send({user:8,company:"1",type:"2",month:"2026-12",day:"2026-12-05",
    key,file:{originalname:"pendente.pdf",buffer:Buffer.from("abc")}}));
  assert.equal(list().length,3);
  const items=new Map([["pending",{id:"pending",appProperties:{operacao:key,tipo:"2",competencia:"2026-12"}}]]);
  await service.recover(await service.listPending(),items);
  const added=list().filter(x=>x.arquivo==="pendente.pdf");
  assert.equal(added.length,1);
  assert.equal(added[0].autor,"Maria");
});

test("a consulta recusa identificadores inválidos antes de acessar o banco",async ()=>{
  let code;
  const res={status(n){code=n;return this;},json(){}};
  await history.handler({})({params:{envio:"-1"}},res);
  assert.equal(code,400);
});

test("empresa inativa continua no histórico e não aceita novos registros",async t=>{
  const {db,sql,list}=fixture(t);
  sql.exec("UPDATE empresa_cliente SET cadastro_ativo=0");
  const service=createRecovery(db,{reserveId:async()=>"z"},null,history);
  const dados={user:8,month:"2026-12",day:"2026-12-12",type:"2",company:"1"};
  await assert.rejects(service.send(dados),{invalid:true});
  await assert.rejects(service.send({...dados,file:{originalname:"z.pdf",buffer:Buffer.from("abc")}}),{invalid:true});
  assert.equal(list().length,3);
});
