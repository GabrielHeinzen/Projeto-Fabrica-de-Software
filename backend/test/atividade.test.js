const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { alterarStatus, excluirEmpresa, prepararAtividade } = require("../services/atividade");
const { alterar } = require("../services/perfis");

function base(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE contador(id_contador INTEGER PRIMARY KEY,perfil TEXT,email TEXT,senha_login TEXT,cadastro_ativo INTEGER DEFAULT 1);
    INSERT INTO contador(id_contador,perfil) VALUES (1,'ADMIN'),(2,'FUNCIONARIO'),(3,'ADMIN');
    CREATE TABLE empresa_cliente(id_cliente INTEGER PRIMARY KEY,cadastro_ativo INTEGER DEFAULT 1);
    INSERT INTO empresa_cliente(id_cliente) VALUES (5),(6);
    CREATE TABLE cliente_tipo_documento(id_cliente INTEGER,ativo INTEGER);
    INSERT INTO cliente_tipo_documento VALUES (5,1),(5,0),(6,1);
    CREATE TABLE envio_documento(id_cliente INTEGER);
    INSERT INTO envio_documento VALUES(5);
    CREATE TABLE envio_drive_operacao(id_cliente INTEGER);
    CREATE TABLE recuperacao_senha(id_contador INTEGER PRIMARY KEY,versao INTEGER,resumo TEXT,vinculo TEXT,solicitado INTEGER);
    INSERT INTO recuperacao_senha VALUES (2,4,'pendente','vinculo',123);
    CREATE TABLE historico_documentos(id_contador INTEGER);
    CREATE TABLE reenvio_drive(id_contador INTEGER);
    CREATE TABLE anexo_drive_auditoria(id_contador INTEGER);
    CREATE TABLE lembrete_email(id_contador INTEGER);
    CREATE TABLE preferencias_email(id_contador INTEGER);
  `);
  const pool = {
    getConnection() { return this; }, release() {},
    beginTransaction() { db.exec("BEGIN"); }, commit() { db.exec("COMMIT"); }, async rollback() { db.exec("ROLLBACK"); },
    async query(sql,args=[]) {
      const stmt=db.prepare(sql.replace(" FOR UPDATE","").replace("ON DUPLICATE KEY UPDATE","ON CONFLICT(id_contador) DO UPDATE SET"));
      if (sql.startsWith("SELECT")) return [stmt.all(...args)];
      return [{affectedRows:stmt.run(...args).changes}];
    },
  };
  return {db,pool,valor:sql=>Object.values(db.prepare(sql).get())[0]};
}

test("migração aplica apenas colunas ausentes e preserva cadastros",async()=>{
  const atualizadas=[];
  await prepararAtividade({async query(sql){
    if (sql.startsWith("ALTER")) atualizadas.push(sql);
    else if (sql.includes("empresa_cliente")) throw {errno:1054};
  }});
  assert.equal(atualizadas.length,1);
  assert.match(atualizadas[0],/empresa_cliente.*DEFAULT 1/);
});

test("somente admin ativo altera a situação de terceiros e não pode se inativar",async t=>{
  const {pool}=base(t);
  assert.equal((await alterarStatus(pool,"contador",1,"1",false))[0],403);
  assert.equal((await alterarStatus(pool,"empresa",2,5,false))[0],403);
  assert.equal((await alterarStatus(pool,"contador",2,1,false))[0],403);
  assert.equal((await alterarStatus(pool,"empresa",1,5,"false"))[0],400);
  assert.equal((await alterarStatus(pool,"empresa",1,99,true))[0],404);
  assert.equal((await alterarStatus(pool,"contador",1,3,false))[0],200);
  assert.equal((await alterarStatus(pool,"empresa",3,5,false))[0],403);
});

test("reativar não devolve validade à sessão e ao link de recuperação",async t=>{
  const {pool,valor}=base(t);
  for (const ativo of [false,false,true]) {
    assert.equal((await alterarStatus(pool,"contador",1,2,ativo))[0],200);
    assert.equal(valor("SELECT cadastro_ativo FROM contador WHERE id_contador=2"),Number(ativo));
  }
  assert.equal(valor("SELECT versao FROM recuperacao_senha WHERE id_contador=2"),5);
  assert.equal(valor("SELECT resumo FROM recuperacao_senha WHERE id_contador=2"),null);
});

test("falha ao revogar a sessão desfaz a inativação",async t=>{
  const {pool,db,valor}=base(t);
  db.exec("DROP TABLE recuperacao_senha");
  await assert.rejects(alterarStatus(pool,"contador",1,2,false));
  assert.equal(valor("SELECT cadastro_ativo FROM contador WHERE id_contador=2"),1);
});

test("empresa mantém os vínculos e os envios mesmo inativa, exclusão só sem uso",async t=>{
  const {pool,valor,db}=base(t);
  for (const ativo of [false,true]) {
    await alterarStatus(pool,"empresa",1,5,ativo);
    assert.equal(valor("SELECT cadastro_ativo FROM empresa_cliente WHERE id_cliente=5"),Number(ativo));
    assert.equal((await excluirEmpresa(pool,5))[0],409);
    assert.equal(valor("SELECT COUNT(*) FROM envio_documento"),1);
    assert.equal(valor("SELECT SUM(ativo) FROM cliente_tipo_documento WHERE id_cliente=5"),1);
  }
  db.exec("INSERT INTO envio_drive_operacao VALUES (6)");
  assert.equal((await excluirEmpresa(pool,6))[0],409);
  db.exec("DELETE FROM envio_drive_operacao");
  assert.equal((await excluirEmpresa(pool,6))[0],200);
  assert.equal(valor("SELECT COUNT(*) FROM cliente_tipo_documento WHERE id_cliente=6"),0);
});

test("preserva autores de envios, reenvios, exclusões e destinatários de lembretes",async t=>{
  const {pool,db,valor}=base(t);
  for (const tabela of ["historico_documentos","reenvio_drive","anexo_drive_auditoria","lembrete_email"]) {
    db.exec("INSERT INTO "+tabela+" VALUES(2)");
    assert.equal((await alterar(pool,1,2,null))[0],409);
    db.exec("DELETE FROM "+tabela);
  }
  assert.equal((await alterar(pool,1,2,null))[0],200);
  assert.equal(valor("SELECT COUNT(*) FROM contador WHERE id_contador=2"),0);
});
