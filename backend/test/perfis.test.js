const test = require("node:test");
const assert = require("node:assert/strict");
const { alterar } = require("../services/perfis");
const { conferir, codificar } = require("../services/senhas");

const dados = { nome:"Ana", email:"ana@example.org", telefone:null };
function banco() {
  const contas = [
    { id_contador:1, perfil:"ADMIN", email:"admin@example.org", senha_login:"anterior" },
    { id_contador:2, perfil:"FUNCIONARIO", email:dados.email, senha_login:"atual" },
  ];
  return {
    contas,
    async getConnection() { return this; },
    async beginTransaction() {}, async rollback() {}, async commit() {}, release() {},
    async query(sql,args) {
      if (sql.includes("FOR UPDATE")) return [contas];
      if (sql.startsWith("SELECT id_contador FROM")) return [[]];
      if (sql.startsWith("UPDATE")) {
        const alvo = contas.find(x=>String(x.id_contador)===String(args.at(-1)));
        alvo.perfil=args[3];
        if (args.length===6) alvo.senha_login=args[4];
        return [{}];
      }
      if (sql.startsWith("DELETE")) return [{}];
      throw Error("Consulta inesperada");
    },
  };
}

test("funcionário altera dados próprios, sem mudar perfil ou conta de terceiros",async()=>{
  const db=banco();
  assert.equal((await alterar(db,2,"2",dados))[0],200);
  assert.equal((await alterar(db,2,"2",{...dados,perfil:"ADMIN"}))[0],403);
  assert.equal((await alterar(db,2,1,dados))[0],403);
  assert.equal((await alterar(db,2,1,null))[0],403);
});

test("ninguém exclui ou rebaixa a própria conta",async()=>{
  const db=banco();
  assert.equal((await alterar(db,1,"1",null))[0],403);
  assert.equal((await alterar(db,1,"1",{...dados,perfil:"FUNCIONARIO"}))[0],403);
});

test("administradores podem delegar e retirar acesso, mas não escolher senhas de terceiros",async()=>{
  const db=banco();
  assert.equal((await alterar(db,1,2,{...dados,perfil:"ADMIN"}))[0],200);
  assert.equal(db.contas[1].perfil,"ADMIN");
  assert.equal((await alterar(db,1,2,{...dados,senha:"teste"}))[0],403);
  assert.equal((await alterar(db,1,2,{...dados,perfil:"OUTRO"}))[0],403);
  assert.equal((await alterar(db,1,2,{...dados,perfil:"FUNCIONARIO"}))[0],200);
  assert.equal(db.contas[1].perfil,"FUNCIONARIO");
});

test("troca de e-mail e senha exige confirmação e preserva o login de contas antigas",async()=>{
  const db=banco();
  assert.equal((await alterar(db,2,2,{...dados,email:"nova@example.org"}))[0],403);
  assert.equal((await alterar(db,2,2,{...dados,senha:"nova",senhaAtual:"errada"}))[0],403);
  assert.equal((await alterar(db,2,2,{...dados,senha:"nova",senhaAtual:"atual"}))[0],200);
  const salva=db.contas[1].senha_login;
  assert.notEqual(salva,"nova");
  assert.ok(await conferir("nova",salva));
  assert.ok(!await conferir("atual",salva));
  assert.notEqual(await codificar("nova"),salva);
});
