// Os recibos e as auditorias existentes continuam sendo a fonte de reenvios
// e exclusões. A tabela complementar guarda autores e transições observadas.
const schema = `CREATE TABLE IF NOT EXISTS historico_documentos (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  id_envio BIGINT NULL,
  operacao CHAR(36) NULL UNIQUE,
  evento VARCHAR(20) NOT NULL,
  id_contador BIGINT NULL,
  autor VARCHAR(255) NULL,
  instante TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX por_envio (id_envio, evento)
)`;

async function transaction(pool, work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

// A reserva conserva quem iniciou o envio mesmo após reinicialização.
// Só fica visível quando finish vincula o id dentro da transação do envio.
async function author(conn, user, key, id) {
  await conn.query(`INSERT INTO historico_documentos
    (id_envio,operacao,evento,id_contador,autor)
    VALUES (?, ?, 'ENVIO', ?, (SELECT Nome FROM contador WHERE id_contador = ?))`,
    [id, key, user, user]);
}

async function finish(conn, key, id) {
  await conn.query(`UPDATE historico_documentos SET id_envio = ?, instante = CURRENT_TIMESTAMP(3)
    WHERE operacao = ? AND id_envio IS NULL`, [id, key]);
}

// Serializa por envio, inclusive quando o estado ainda não foi gravado.
// Falta de permissão não comprova exclusão nem restauração.
async function observe(pool, doc, status, internal, write) {
  return transaction(pool, async conn => {
    const [[current]] = await conn.query(
      "SELECT url_arquivo FROM envio_documento WHERE id_envio = ? FOR UPDATE", [doc.id_envio]);
    if (current?.url_arquivo !== doc.url_arquivo) return;
    const [[previous]] = await conn.query(
      "SELECT lixeira FROM anexo_drive_estado WHERE id_envio = ? AND referencia = ? FOR UPDATE",
      [doc.id_envio, doc.url_arquivo]);
    const trashed = Boolean(Number(previous?.lixeira || 0));
    await write(conn, previous || {});
    if (internal || status === "INDISPONIVEL" || trashed === (status === "LIXEIRA")) return;
    await conn.query("INSERT INTO historico_documentos (id_envio,evento) VALUES (?,?)",
      [doc.id_envio, trashed ? "RESTAURADO" : "LIXEIRA"]);
  });
}

const query = `WITH grupo AS (
  SELECT e.id_envio, e.nome_arquivo, e.data_envio, e.url_arquivo
  FROM envio_documento base JOIN envio_documento e
    ON e.id_cliente = base.id_cliente AND e.id_tipo_documento = base.id_tipo_documento
    AND (e.mes_referencia = base.mes_referencia OR e.id_envio = base.id_envio)
  WHERE base.id_envio = ? AND (e.status = 'ENVIADO' OR NULLIF(TRIM(e.url_arquivo),'') IS NOT NULL)
)
SELECT g.id_envio,
  CASE WHEN r.operacao IS NOT NULL THEN 'REENVIO'
       WHEN NULLIF(TRIM(g.url_arquivo),'') IS NULL THEN 'SEM_ANEXO' ELSE 'ENVIO' END AS evento,
  g.nome_arquivo AS arquivo, anterior.nome_arquivo AS anterior,
  CASE WHEN r.confirmado_em IS NULL THEN 0 ELSE 1 END AS confirmado,
  COALESCE(h.autor,c.Nome) AS autor, COALESCE(h.id_contador,r.id_contador) AS usuario,
  UNIX_TIMESTAMP(h.instante) AS instante,
  DATE_FORMAT(g.data_envio,'%Y-%m-%d') AS dia
FROM grupo g
LEFT JOIN historico_documentos h ON h.id_envio=g.id_envio AND h.evento='ENVIO'
LEFT JOIN envio_drive_operacao o ON o.id_envio=g.id_envio
LEFT JOIN reenvio_drive r ON r.operacao=o.operacao
LEFT JOIN grupo anterior ON anterior.id_envio=r.id_envio
LEFT JOIN contador c ON c.id_contador=COALESCE(h.id_contador,r.id_contador)
UNION ALL
SELECT g.id_envio, 'EXCLUSAO', g.nome_arquivo, NULL, 1, c.Nome, a.id_contador,
  UNIX_TIMESTAMP(a.confirmado_em), NULL
FROM grupo g JOIN anexo_drive_auditoria a ON a.id_envio=g.id_envio
LEFT JOIN contador c ON c.id_contador=a.id_contador
WHERE a.confirmado_em IS NOT NULL
UNION ALL
SELECT g.id_envio, h.evento, g.nome_arquivo, NULL, 1, NULL, NULL, UNIX_TIMESTAMP(h.instante), NULL
FROM grupo g JOIN historico_documentos h ON h.id_envio=g.id_envio
WHERE h.evento IN ('LIXEIRA','RESTAURADO')`;

function timeline(rows) {
  return rows.map(row => ({
    evento: row.evento,
    arquivo: row.arquivo,
    anterior: row.anterior,
    confirmado: Boolean(Number(row.confirmado)),
    autor: row.autor || (row.usuario ? "Usuário #" + row.usuario : null),
    data: row.instante == null ? row.dia : new Date(Number(row.instante) * 1000).toISOString(),
    envio: row.id_envio,
  })).sort((a,b) => (Date.parse(b.data) || 0) - (Date.parse(a.data) || 0) || b.envio - a.envio);
}

function handler(pool) {
  return async (req,res) => {
    const id = req.params.envio;
    if (!/^[1-9]\d*$/.test(id)) return res.status(400).json({ mensagem: "Envio inválido." });
    try {
      const [rows] = await pool.query(query, [id]);
      if (!rows.length) return res.status(404).json({ mensagem: "Envio não encontrado." });
      res.set("Cache-Control", "no-store");
      return res.json(timeline(rows));
    } catch (err) {
      console.error("Consulta do histórico", err.code);
      return res.status(500).json({ mensagem: "Não foi possível consultar o histórico." });
    }
  };
}

module.exports = { schema, transaction, author, finish, observe, handler, query, timeline };
