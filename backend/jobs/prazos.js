const cron = require("node-cron");
const db = require("../config/database");
const { preparar, executar, zona } = require("../services/lembretes");

module.exports = async function iniciarPrazos() {
  const pool = db.promise();
  await preparar(pool);
  let ocupado = false;
  async function verificar() {
    if (ocupado) return;
    ocupado = true;
    try { await executar(pool); }
    catch { console.error("Falha na rotina de lembretes. Confira o banco, DOCORYS_URL e Gmail."); }
    finally { ocupado = false; }
  }
  cron.schedule("0 8-23 * * *", verificar, { timezone: zona });
  return verificar;
};
