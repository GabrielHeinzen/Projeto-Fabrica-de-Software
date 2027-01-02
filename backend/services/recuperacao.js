const { randomBytes, createHash, createHmac } = require("node:crypto");
const { codificar } = require("./senhas");
const { criarGmail } = require("./gmail");

const schema = `CREATE TABLE IF NOT EXISTS recuperacao_senha (
  id_contador BIGINT PRIMARY KEY,
  resumo CHAR(64) NULL UNIQUE,
  vinculo CHAR(64) NULL,
  solicitado BIGINT NOT NULL,
  versao INT NOT NULL DEFAULT 0
)`;

async function prepararRecuperacao(pool) {
  try {
    await pool.query("SELECT versao FROM recuperacao_senha LIMIT 0");
  } catch (err) {
    if (err.errno !== 1146) throw err;
    await pool.query(schema);
  }
}

const validade = 15 * 60 * 1000;
const generica = "Se o e-mail estiver cadastrado, você receberá um link em breve. Confira também o spam.";
const invalido = "Este link expirou ou já foi usado. Solicite um novo pelo login.";
const digest = valor => createHash("sha256").update(valor).digest("hex");
// Mudanças de endereço ou senha após a solicitação invalidam o link.
const vincular = (token, conta) => createHmac("sha256", token)
  .update(JSON.stringify([String(conta.id_contador), conta.email, conta.senha_login])).digest("hex");

function origem(valor) {
  const url = new URL(valor);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost","127.0.0.1"].includes(url.hostname)))
    throw Error("DOCORYS_URL inválida");
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw Error("Use apenas o domínio em DOCORYS_URL");
  return url.origin;
}

function mensagem(para, link) {
  const href = link.replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;");
  return {
    para, assunto: "Redefina sua senha do Docorys",
    texto: "Para criar uma nova senha, abra este link em até 15 minutos:\n\n" + link +
      "\n\nO link só pode ser usado uma vez. Se não foi você, ignore este e-mail.",
    html: `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f1f7f6;padding:24px 12px;color:#153249;font:16px/1.55 Arial,sans-serif">
      <div style="max-width:480px;margin:auto;background:white;border:1px solid #dbe8e5;border-radius:16px;padding:28px">
        <strong style="font: bold 24px Georgia;color:#185e5b">Docorys</strong>
        <h1 style="font:bold 25px Georgia;margin:24px 0 12px">Crie uma nova senha</h1>
        <p>Recebemos uma solicitação para redefinir sua senha. O link vale por <strong>15 minutos</strong> e pode ser usado uma única vez.</p>
        <a href="${href}" style="display:inline-block;background:#215d61;color:white;text-decoration:none;padding:13px 22px;border-radius:10px;font-weight:bold">Redefinir senha</a>
        <p style="font-size:14px;color:#526572;margin-top:24px">Se você não fez essa solicitação, ignore este e-mail. Sua senha continua a mesma.</p>
      </div></body></html>`,
  };
}

async function transacao(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally { conn.release(); }
}

function criarRecuperacao(pool, env = process.env, mailer = criarGmail, agora = Date.now) {
  let gmail;
  const limites = new Map();
  function permitido(chave, max) {
    const t = agora();
    if (limites.size >= 5000) {
      for (const [k,v] of limites) if (v.ate <= t) limites.delete(k);
      if (!limites.has(chave) && limites.size >= 5000) return false;
    }
    let janela = limites.get(chave);
    if (!janela || janela.ate <= t) {
      janela = { ate: t + validade, total: 0 };
      limites.set(chave, janela);
    }
    return ++janela.total <= max;
  }

  async function emitir(email, base, canal) {
    const token = randomBytes(32).toString("base64url");
    const destino = await transacao(pool, async conn => {
      const [[conta]] = await conn.query(
        "SELECT id_contador,email,senha_login FROM contador WHERE cadastro_ativo=1 AND email = ? LIMIT 1 FOR UPDATE", [email]);
      if (!conta || conta.email.toLowerCase() !== email) return;
      const [[ultimo]] = await conn.query(
        "SELECT solicitado FROM recuperacao_senha WHERE id_contador = ? FOR UPDATE", [conta.id_contador]);
      const t = agora();
      if (ultimo && t - Number(ultimo.solicitado) < 60000) return;
      await conn.query(`INSERT INTO recuperacao_senha (id_contador,resumo,vinculo,solicitado)
        VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE resumo=VALUES(resumo),
        vinculo=VALUES(vinculo), solicitado=VALUES(solicitado)`,
        [conta.id_contador, digest(token), vincular(token, conta), t]);
      return conta.email;
    });
    if (destino) await canal.enviar(mensagem(destino, base + "/RedefinirSenha#token=" + token));
  }

  function solicitar(req, res) {
    res.set("Cache-Control", "no-store");
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 100)
      return res.status(400).json({ mensagem: "Informe um e-mail válido." });
    let base;
    try {
      base = origem(env.DOCORYS_URL);
      gmail ??= mailer(env);
    } catch {
      return res.status(503).json({ mensagem: "Recuperação indisponível no momento. Fale com o administrador." });
    }
    // Responde sem aguardar a consulta ou a entrega, inclusive para conta inexistente.
    if (permitido("pedir:" + req.ip, 30) && permitido("email:" + digest(email), 3))
      setImmediate(() => emitir(email, base, gmail).catch(() =>
        console.error("Recuperação de senha: solicitação não concluída. Confira Gmail e banco.")));
    return res.status(202).json({ mensagem: generica });
  }

  async function redefinir(req, res) {
    res.set("Cache-Control", "no-store");
    if (!permitido("trocar:" + req.ip, 60))
      return res.status(429).json({ mensagem: "Muitas tentativas. Aguarde 15 minutos." });
    const { token, senha, confirmacao } = req.body || {};
    const falha = () => res.status(400).json({ mensagem: invalido });
    if (typeof token !== "string" || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return falha();
    if (typeof senha !== "string" || senha.trim().length < 12 || senha.length > 128 || senha !== confirmacao)
      return res.status(400).json({ mensagem: "Use de 12 a 128 caracteres e confirme a nova senha." });
    const resumo = digest(token);
    try {
      const [[pedido]] = await pool.query(
        "SELECT id_contador FROM recuperacao_senha WHERE resumo = ? AND solicitado > ?", [resumo, agora() - validade]);
      if (!pedido) return falha();
      const nova = await codificar(senha);
      const ok = await transacao(pool, async conn => {
        const [[conta]] = await conn.query(
          "SELECT id_contador,email,senha_login FROM contador WHERE cadastro_ativo=1 AND id_contador = ? FOR UPDATE", [pedido.id_contador]);
        if (!conta) return false;
        const [uso] = await conn.query(`UPDATE recuperacao_senha SET resumo=NULL,vinculo=NULL,versao=versao+1
          WHERE id_contador=? AND resumo=? AND vinculo=? AND solicitado > ?`,
          [conta.id_contador, resumo, vincular(token, conta), agora() - validade]);
        if (uso.affectedRows !== 1) return false;
        const [result] = await conn.query("UPDATE contador SET senha_login = ? WHERE id_contador = ?", [nova, conta.id_contador]);
        if (result.affectedRows !== 1) throw Error("Falha na alteração");
        return true;
      });
      if (!ok) return falha();
      return res.json({ sucesso: true, mensagem: "Senha alterada. Entre com sua nova senha." });
    } catch {
      return res.status(503).json({ mensagem: "Não foi possível confirmar a alteração. Tente entrar ou solicite outro link." });
    }
  }
  return { solicitar, redefinir };
}

module.exports = { criarRecuperacao, prepararRecuperacao, schema };
