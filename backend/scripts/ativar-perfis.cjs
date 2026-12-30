// Execute em backend/ antes do primeiro deploy, com o banco correto no .env.
require("dotenv").config();
const db = require("../config/database");
const pool = db.promise();

async function ativar() {
  const [id,email] = process.argv.slice(2);
  if (!/^[1-9]\d*$/.test(id) || !email) throw new Error("Informe o ID e o e-mail do primeiro administrador.");
  const [[alvo]] = await pool.query("SELECT email FROM contador WHERE id_contador = ?", [id]);
  if (!alvo || alvo.email.toLowerCase() !== email.trim().toLowerCase())
    throw new Error("ID e e-mail não correspondem. Nenhuma conta foi escolhida.");
  const [colunas] = await pool.query("SHOW COLUMNS FROM contador");
  const tipo = colunas.find(c => c.Field === "senha_login")?.Type || "";
  if (!/text$/i.test(tipo) && !(Number(tipo.match(/^(?:var)?char\((\d+)\)/i)?.[1]) >= 73))
    throw new Error("Confira a coluna senha_login. Os novos hashes precisam de pelo menos 73 caracteres.");
  if (!colunas.some(c => c.Field === "perfil"))
    await pool.query("ALTER TABLE contador ADD COLUMN perfil ENUM('ADMIN','FUNCIONARIO') NOT NULL DEFAULT 'FUNCIONARIO'");
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [contas] = await conn.query("SELECT id_contador, perfil, email FROM contador ORDER BY id_contador FOR UPDATE");
    if (contas.some(c => c.perfil === "ADMIN")) throw new Error("Já existe administrador. Use a aba Usuários.");
    if (!contas.some(c => String(c.id_contador) === id && c.email === alvo.email))
      throw new Error("A conta mudou. Confira o cadastro.");
    const [result] = await conn.query("UPDATE contador SET perfil = 'ADMIN' WHERE id_contador = ?", [id]);
    if (result.affectedRows !== 1) throw new Error("Nenhuma conta alterada.");
    await conn.commit();
    console.log("Administrador inicial configurado. ID", id);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

ativar().catch(err => {
  console.error(err.code || err.message);
  process.exitCode = 1;
}).finally(() => pool.end());
