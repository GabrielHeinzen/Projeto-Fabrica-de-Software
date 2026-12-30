const db = require("../config/database");
const drive = require("./drive");
const history = require("./history");
const sync = require("./driveSync");
const trash = require("./driveTrash");
const uploads = require("./uploadRecovery");
const replacements = require("./replacement");

const pool = db.promise();
// As abas e o agendamento compartilham a mesma instância de sincronização.
const replacement = replacements.createReplacement(pool, drive, {
  save: (doc, status) => driveSync.save(doc, status, false, true),
}, sync.joinState);
const recovery = uploads.createRecovery(pool, drive, replacement, history);
const driveSync = sync.createSync(pool, drive, recovery, history);

async function prepararTabelas() {
  for (const [consulta, ddl] of [
    ["SELECT id_envio FROM anexo_drive_estado LIMIT 0", sync.schema],
    ["SELECT operacao FROM reenvio_drive LIMIT 0", replacements.schema],
    ["SELECT 1 FROM historico_documentos LIMIT 0", history.schema],
    ["SELECT 1 FROM envio_drive_operacao LIMIT 0", uploads.schema],
    ["SELECT 1 FROM anexo_drive_auditoria LIMIT 0", trash.schema],
  ]) {
    try {
      await pool.query(consulta);
    } catch (err) {
      if (err.errno !== 1146) throw err;
      await pool.query(ddl);
    }
  }
}

module.exports = { prepararTabelas, recovery, driveSync };
