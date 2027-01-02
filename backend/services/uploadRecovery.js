const { createHash, randomUUID } = require("node:crypto");

// A operação é gravada ANTES do upload. O conteúdo binário nunca vai para o banco.
const schema = `CREATE TABLE IF NOT EXISTS envio_drive_operacao (
  operacao CHAR(36) PRIMARY KEY,
  drive_id VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  id_cliente BIGINT NOT NULL,
  id_tipo_documento BIGINT NOT NULL,
  competencia CHAR(7) NOT NULL,
  dia CHAR(10) NOT NULL,
  nome_original VARCHAR(255) NOT NULL,
  resumo CHAR(64) NOT NULL,
  id_envio BIGINT NULL,
  criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX pendencias (id_envio)
)`;

const insert = `INSERT INTO envio_documento
  (mes_referencia, data_envio, status, id_cliente, id_tipo_documento, nome_arquivo, url_arquivo)
  VALUES (?, ?, 'ENVIADO', ?, ?, ?, ?)`;
const find = "SELECT * FROM envio_drive_operacao WHERE operacao = ?";
const pending = "SELECT * FROM envio_drive_operacao WHERE id_envio IS NULL";

function matches(op, item, drive) {
  return item?.id === op.drive_id && drive.state(item, op.id_cliente) === "DISPONIVEL" &&
    item.appProperties.operacao === op.operacao &&
    item.appProperties.competencia === op.competencia &&
    item.appProperties.tipo === String(op.id_tipo_documento);
}

function createRecovery(pool, drive, replacement, history) {
  let ready = false;
  async function ensure() {
    if (ready) return;
    try {
      await pool.query("SELECT operacao FROM envio_drive_operacao LIMIT 0");
    } catch (err) {
      if (err.errno !== 1146) throw err;
      await pool.query(schema);
    }
    ready = true;
  }

  // Bloqueio curto, sem chamadas ao Google dentro da transação.
  async function finish(key, notify) {
    let op, id, fresh;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      [[op]] = await conn.query(find + " FOR UPDATE", [key]);
      if (!op) throw new Error("Operação ausente");
      id = op.id_envio;
      fresh = !id;
      if (!id) {
        const [result] = await conn.query(insert, [
          op.competencia + "-01", op.dia, op.id_cliente, op.id_tipo_documento,
          op.nome_original, "drive:" + op.drive_id,
        ]);
        id = result.insertId;
        await history?.finish(conn, key, id);
        await conn.query("UPDATE envio_drive_operacao SET id_envio = ? WHERE operacao = ?", [id, key]);
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
    await checkReplacement(op, fresh, notify);
    return id;
  }

  async function checkReplacement(op, fresh, notify) {
    const warning = await replacement?.complete(op, fresh);
    if (warning) {
      if (notify) notify(warning);
      else console.warn("Reenvio exige conferência", op.operacao);
    }
  }

  // Serializa o início de um envio com a inativação e a exclusão.
  // Os recibos já reservados continuam recuperáveis pelo sincronizador.
  async function validarCadastro(conn,user,company) {
    const [[conta]] = await conn.query("SELECT id_contador FROM contador WHERE id_contador=? AND cadastro_ativo=1 FOR UPDATE",[user]);
    const [[empresa]] = await conn.query("SELECT id_cliente FROM empresa_cliente WHERE id_cliente=? AND cadastro_ativo=1 FOR UPDATE",[company]);
    if (!conta || !empresa) throw Object.assign(new Error("Conta ou empresa inativa. Atualize a tela."),{invalid:true});
  }

  async function send({ file, company, type, month, day, names, key = randomUUID(), previous, user, notify }) {
    if (!file && previous !== undefined)
      throw Object.assign(new Error("Selecione um novo anexo."), { invalid: true });
    if (!file) {
      const register = async conn => {
        if (history) await validarCadastro(conn,user,company);
        const [result] = await conn.query(insert, [month + "-01", day, company, type, null, null]);
        await history?.author(conn, user, null, result.insertId);
        return result.insertId;
      };
      return history ? history.transaction(pool, register) : register(pool);
    }
    if (typeof key !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(key))
      throw Object.assign(new Error("Identificador inválido"), { invalid: true });
    if (file.originalname.length > 255)
      throw Object.assign(new Error("Nome de arquivo muito longo"), { invalid: true });
    await ensure();
    const digest = createHash("sha256").update(file.buffer).digest("hex");
    let [[op]] = await pool.query(find, [key]);
    if (!op) {
      const bind = await replacement?.prepare({company, type, month, previous, user});
      const id = await drive.reserveId();
      const transactional = bind || history;
      const conn = transactional ? await pool.getConnection() : pool;
      try {
        if (transactional) await conn.beginTransaction();
        if (history) await validarCadastro(conn,user,company);
        await conn.query(`INSERT INTO envio_drive_operacao
          (operacao,drive_id,id_cliente,id_tipo_documento,competencia,dia,nome_original,resumo)
          VALUES (?,?,?,?,?,?,?,?)`, [key,id,company,type,month,day,file.originalname,digest]);
        await history?.author(conn, user, key, null);
        if (bind) await bind(conn, key);
        if (transactional) await conn.commit();
      } catch (err) {
        if (transactional) await conn.rollback().catch(() => {});
        if (err.errno !== 1062) throw err;
      } finally {
        if (transactional) conn.release();
      }
      [[op]] = await pool.query(find, [key]);
    }
    if (!op || op.resumo !== digest || op.competencia !== month || op.nome_original !== file.originalname ||
        String(op.id_cliente) !== company || String(op.id_tipo_documento) !== type)
      throw Object.assign(new Error("A seleção mudou. Selecione o arquivo novamente."), { invalid: true });
    if (op.id_envio) {
      await checkReplacement(op, false, notify);
      return op.id_envio;
    }
    try {
      const id = await drive.upload(file, company, month, type, names, op);
      if (id !== op.drive_id) throw new Error("ID inesperado");
    } catch (err) {
      // Resposta perdida ou repetição: verificar a identidade antes de concluir.
      const item = await drive.inspect(op.drive_id).catch(() => null);
      if (!matches(op, item, drive)) throw err;
    }
    try {
      return await finish(key, notify);
    } catch (err) {
      // Se o COMMIT chegou ao TiDB mas a resposta se perdeu, basta reler o recibo.
      const [[receipt]] = await pool.query(find, [key]).catch(() => [[]]);
      if (receipt?.id_envio) {
        await checkReplacement(receipt, false, notify);
        return receipt.id_envio;
      }
      throw Object.assign(err, { stored: true });
    }
  }

  async function listPending() {
    await ensure();
    const [rows] = await pool.query(pending);
    return rows;
  }

  async function recover(rows, inventory) {
    for (const op of rows) {
      if (!matches(op, inventory.get(op.drive_id), drive)) continue;
      try {
        await finish(op.operacao);
      } catch (err) {
        console.error("Registro de anexo pendente", op.operacao, err.code);
      }
    }
  }
  return { send, listPending, recover };
}

module.exports = { createRecovery, schema };
