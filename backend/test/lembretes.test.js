const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { executar, calendario, vencimento } = require("../services/lembretes");
const { alterar } = require("../services/perfis");

const segunda = "2027-01-04T11:00:00Z";
function base(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE contador(id_contador INTEGER PRIMARY KEY,email TEXT,Nome TEXT,telefone TEXT,perfil TEXT,senha_login TEXT);
    CREATE TABLE preferencias_email(id_contador INTEGER PRIMARY KEY,semanal INTEGER,prazo INTEGER);
    CREATE TABLE lembrete_email(id_contador INTEGER,dia TEXT,estado TEXT,PRIMARY KEY(id_contador,dia));
    CREATE TABLE empresa_cliente(id_cliente INTEGER,razao_social TEXT);
    CREATE TABLE tipo_documento(id_tipo_documento INTEGER,nome TEXT,dia_limite_envio TEXT,periodicidade TEXT);
    CREATE TABLE cliente_tipo_documento(id_cliente INTEGER,id_tipo_documento INTEGER,ativo INTEGER);
    CREATE TABLE envio_documento(id_envio INTEGER,id_cliente INTEGER,id_tipo_documento INTEGER,mes_referencia TEXT,status TEXT,url_arquivo TEXT);
    CREATE TABLE anexo_drive_estado(id_envio INTEGER,referencia TEXT,lixeira INTEGER);
    INSERT INTO contador VALUES (1,'a@example.org','Ana',NULL,'ADMIN','a'),(2,'b@example.org','Bia',NULL,'FUNCIONARIO','b');
    INSERT INTO empresa_cliente VALUES (1,'Empresa <Teste>');
    INSERT INTO tipo_documento VALUES (1,'DCTF','2026-12-06','MENSAL'),(2,'DIME','2027-01-02','UNICO'),
      (3,'Entregue','2027-01-06','MENSAL'),(4,'Inativo','2027-01-06','MENSAL');
    INSERT INTO cliente_tipo_documento VALUES (1,1,1),(1,2,1),(1,3,1),(1,4,0);
    INSERT INTO envio_documento VALUES (1,1,3,'2027-01-01','ENVIADO',NULL);
  `);
  db.exec("ALTER TABLE contador ADD COLUMN cadastro_ativo INTEGER DEFAULT 1; ALTER TABLE empresa_cliente ADD COLUMN cadastro_ativo INTEGER DEFAULT 1");
  const pool = {
    getConnection() { return this; }, release() {},
    beginTransaction() { db.exec("BEGIN"); }, commit() { db.exec("COMMIT"); }, async rollback() { db.exec("ROLLBACK"); },
    async query(sql, args=[]) {
      const s = db.prepare(sql.replace(" FOR UPDATE","").replace(/ON DUPLICATE KEY UPDATE.*/,
        "ON CONFLICT(id_contador) DO UPDATE SET semanal=excluded.semanal,prazo=excluded.prazo"));
      if (sql.startsWith("SELECT")) return [s.all(...args)];
      try { return [{affectedRows:s.run(...args).changes}]; }
      catch (err) { if (err.errcode === 1555) err.errno=1062; throw err; }
    },
  };
  const enviados = [];
  const rodar = (data=segunda, enviar = msg => enviados.push(msg)) =>
    executar(pool,new Date(data),{DOCORYS_URL:"https://docorys.example"},() => ({enviar}));
  return {db,pool,rodar,enviados};
}

test("São Paulo às 8h e virada de ano", () => {
  assert.equal(calendario(new Date("2027-01-04T10:59:59Z")),null);
  assert.deepEqual(calendario(new Date("2026-12-31T11:00:00Z")),{hoje:"2026-12-31",alvo:"2027-01-02",segunda:false});
});

test("periodicidades a partir do cadastro, ano bissexto e meses curtos", () => {
  const prazo = (tipo,mes) => vencimento("2027-01-31",tipo,mes);
  assert.equal(prazo("MENSAL","2026-12"),null);
  assert.equal(prazo("MENSAL","2028-02"),"2028-02-29");
  assert.equal(prazo("TRIMESTRAL","2027-04"),"2027-04-30");
  assert.equal(prazo("SEMESTRAL","2027-04"),null);
  assert.equal(prazo("SEMESTRAL","2027-07"),"2027-07-31");
  assert.equal(prazo("ANUAL","2028-01"),"2028-01-31");
  assert.equal(prazo("UNICO","2028-01"),null);
});

test("opt-in pessoal, desligamento e proteção contra alteração por terceiros", async t => {
  const {pool,rodar,enviados,db}=base(t);
  await rodar();
  assert.equal(enviados.length,0);
  const dados={nome:"Bia",email:"b@example.org",telefone:null,lembretes:{semanal:false,prazo:true}};
  assert.equal((await alterar(pool,1,2,dados))[0],403);
  assert.equal((await alterar(pool,2,2,{...dados,lembretes:{semanal:"0",prazo:true}}))[0],403);
  assert.equal((await alterar(pool,2,2,dados))[0],200);
  await rodar();
  assert.equal(enviados.length,1);
  assert.equal(enviados[0].para,dados.email);
  assert.doesNotMatch(enviados[0].texto,/DIME|Entregue|Inativo/);
  dados.lembretes.prazo=false;
  await alterar(pool,2,2,dados);
  db.exec("DELETE FROM lembrete_email");
  await rodar();
  assert.equal(enviados.length,1);
});

test("segunda reúne os avisos, separa destinatários e impede duplicidade concorrente",async t => {
  const {db,rodar,enviados}=base(t);
  db.exec("INSERT INTO preferencias_email VALUES(1,1,1),(2,1,0)");
  await Promise.all([rodar(),rodar()]);
  await rodar();
  assert.equal(enviados.length,2);
  const msg=enviados.find(m=>m.para==="a@example.org");
  assert.equal(msg.texto.match(/DCTF/g).length,1);
  assert.match(msg.texto,/Vencidas 1/);
  assert.match(msg.texto,/Vencem em 06/);
  assert.match(msg.html,/&lt;Teste&gt;/);
  assert.doesNotMatch(msg.texto,/Entregue|Inativo|b@example/);
  assert.doesNotMatch(enviados.find(m=>m.para==="b@example.org").texto,/Vencem em/);
});

test("aviso consulta a próxima competência e ignora entrega válida até confirmação da lixeira",async t => {
  const {db,rodar,enviados}=base(t);
  db.exec(`INSERT INTO preferencias_email VALUES(1,0,1),(2,1,0);
    INSERT INTO envio_documento VALUES(2,1,2,'2027-01-01','ENVIADO','drive:2')`);
  const data="2026-12-31T11:00:00Z";
  await rodar(data);
  assert.equal(enviados.length,0);
  db.exec("INSERT INTO anexo_drive_estado VALUES(2,'drive:2',1)");
  await rodar(data);
  assert.equal(enviados.length,1);
  assert.match(enviados[0].texto,/DIME/);
});

test("sem pendências não envia e falha ambígua não dispara repetição",async t => {
  const {db,rodar,enviados}=base(t);
  db.exec("INSERT INTO preferencias_email VALUES(1,0,1)");
  await rodar("2027-01-05T11:00:00Z");
  assert.equal(enviados.length,0);
  t.mock.method(console,"error",()=>{});
  await rodar(segunda,()=>{throw Error("falha");});
  await rodar();
  assert.equal(enviados.length,0);
  assert.equal(db.prepare("SELECT estado FROM lembrete_email").get().estado,"INCERTO");
});

test("lembretes ignoram contas e empresas inativas sem apagar preferências",async t=>{
  const {db,rodar,enviados}=base(t);
  db.exec("INSERT INTO preferencias_email VALUES(1,1,1),(2,1,1); UPDATE contador SET cadastro_ativo=0 WHERE id_contador=1; UPDATE empresa_cliente SET cadastro_ativo=0");
  await rodar();
  assert.equal(enviados.length,0);
  db.exec("UPDATE empresa_cliente SET cadastro_ativo=1");
  await rodar();
  assert.deepEqual(enviados.map(m=>m.para),["b@example.org"]);
});
