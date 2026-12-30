// A situação do Drive é independente do status contábil do envio.
// Só uma lixeira confirmada retira o envio da apuração.
const schema = `CREATE TABLE IF NOT EXISTS anexo_drive_estado (
  id_envio BIGINT NOT NULL PRIMARY KEY,
  referencia VARBINARY(255) NOT NULL,
  lixeira TINYINT NOT NULL DEFAULT 0,
  indisponivel TINYINT NOT NULL DEFAULT 0,
  atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`;

function joinState(alias, stateAlias = "ad") {
  return `LEFT JOIN anexo_drive_estado ${stateAlias}
    ON ${stateAlias}.id_envio = ${alias}.id_envio AND ${stateAlias}.referencia = ${alias}.url_arquivo`;
}

// Um único resultado por empresa, competência e obrigação, inclusive quando
// há anexos repetidos ou um registro válido sem arquivo.
const sent = `(
  SELECT e.id_cliente, e.id_tipo_documento, MAX(e.id_envio) AS id_envio
  FROM envio_documento e
  ${joinState("e")}
  WHERE e.mes_referencia = ? AND e.status = 'ENVIADO' AND COALESCE(ad.lixeira, 0) = 0
  GROUP BY e.id_cliente, e.id_tipo_documento
)`;

function flags(previous, state) {
  if (state === "INDISPONIVEL") return [Number(previous.lixeira || 0), 1];
  if (state === "LIXEIRA") return [1, 0];
  if (state === "DISPONIVEL") return [0, 0];
  throw new Error("Estado desconhecido");
}

const select = `SELECT ed.id_envio, ed.id_cliente, ed.url_arquivo, ad.lixeira, ad.indisponivel
  FROM envio_documento ed ${joinState("ed")}`;

function createSync(db, drive, recovery, history) {
  let running = false;
  const touched = new Set();

  async function save(doc, status, scheduled = false, internal = false) {
    const key = String(doc.id_envio);
    if (scheduled && touched.has(key)) return;
    if (running && !scheduled) touched.add(key);
    const [trash, unavailable] = flags(doc, status);
    if (scheduled && Number(doc.lixeira || 0) === trash &&
        Number(doc.indisponivel || 0) === unavailable) return;
    const write = async (conn, previous) => {
      const [nextTrash, nextUnavailable] = flags(previous, status);
      await conn.query(
        `INSERT INTO anexo_drive_estado (id_envio, referencia, lixeira, indisponivel)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE referencia = VALUES(referencia),
           lixeira = VALUES(lixeira), indisponivel = VALUES(indisponivel)`,
        [doc.id_envio, doc.url_arquivo, nextTrash, nextUnavailable],
      );
    };
    if (history) return history.observe(db, doc, status, internal, write);
    await write(db, doc);
  }

  async function run() {
    if (running) return;
    running = true;
    try {
      const [docs] = await db.query(select + " WHERE ed.url_arquivo LIKE 'drive:%'");
      // Uma fila indisponível não impede conferir os anexos já existentes.
      const jobs = recovery ? await recovery.listPending().catch(err => {
        console.error("Falha ao consultar envio_drive_operacao", err.code);
        return [];
      }) : [];
      if (!docs.length && !jobs.length) return;
      const items = await drive.inventory();
      if (jobs.length) await recovery.recover(jobs, items);
      let unavailable = 0;
      for (const doc of docs) {
        const item = items.get(doc.url_arquivo.slice(6));
        const status = drive.state(item, doc.id_cliente);
        if (status === "INDISPONIVEL") unavailable++;
        await save(doc, status, true);
      }
      console.log("Drive: anexos consultados / indisponíveis", docs.length, unavailable);
    } catch (err) {
      console.error("Sincronização do Drive interrompida", err.code || err.status || "verifique a conexão e o OAuth");
    } finally {
      touched.clear();
      running = false;
    }
  }
  return { run, save };
}

module.exports = { schema, joinState, sent, select, flags, createSync };
