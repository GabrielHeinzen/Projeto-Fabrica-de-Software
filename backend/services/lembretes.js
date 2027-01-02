const { sent } = require("./driveSync");
const { criarGmail } = require("./gmail");

const zona = "America/Sao_Paulo";
const relogio = new Intl.DateTimeFormat("sv-SE", {
  timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});
const tabelas = {
  preferencias_email: `CREATE TABLE IF NOT EXISTS preferencias_email (
    id_contador BIGINT PRIMARY KEY, semanal TINYINT NOT NULL DEFAULT 0, prazo TINYINT NOT NULL DEFAULT 0
  )`,
  lembrete_email: `CREATE TABLE IF NOT EXISTS lembrete_email (
    id_contador BIGINT NOT NULL, dia DATE NOT NULL, estado VARCHAR(16) NOT NULL,
    PRIMARY KEY (id_contador,dia)
  )`,
};

async function preparar(pool) {
  for (const [nome, ddl] of Object.entries(tabelas)) {
    try { await pool.query("SELECT 1 FROM " + nome + " LIMIT 0"); }
    catch (err) {
      if (err.errno !== 1146) throw err;
      await pool.query(ddl);
    }
  }
}

function calendario(instante) {
  const partes = Object.fromEntries(relogio.formatToParts(instante).map(p => [p.type,p.value]));
  if (Number(partes.hour) < 8) return null;
  const hoje = [partes.year,partes.month,partes.day].join("-");
  const data = new Date(hoje + "T00:00:00Z");
  const segunda = data.getUTCDay() === 1;
  data.setUTCDate(data.getUTCDate() + 2);
  return { hoje, segunda, alvo: data.toISOString().slice(0,10) };
}

// A data cadastrada é o primeiro vencimento. Mantém o dia original após meses curtos.
function vencimento(inicio, periodicidade, mes) {
  if (!inicio || inicio.slice(0,7) > mes) return null;
  if (periodicidade === "UNICO") return inicio.startsWith(mes + "-") ? inicio : null;
  const intervalo = { MENSAL: 1, TRIMESTRAL: 3, SEMESTRAL: 6, ANUAL: 12 }[periodicidade];
  const [ano, m] = mes.split("-").map(Number);
  const [a, b, dia] = inicio.split("-").map(Number);
  if (!intervalo || ((ano-a)*12+m-b) % intervalo !== 0 || !dia) return null;
  const ultimo = new Date(Date.UTC(ano,m,0)).getUTCDate();
  return mes + "-" + String(Math.min(ultimo,dia)).padStart(2,"0");
}

async function obrigacoes(pool, mes) {
  const [rows] = await pool.query(`SELECT DISTINCT c.id_cliente,t.id_tipo_documento,
    c.razao_social,t.nome,t.periodicidade,CAST(t.dia_limite_envio AS CHAR) AS inicio,
    e.id_envio
    FROM cliente_tipo_documento v
    JOIN empresa_cliente c ON c.id_cliente=v.id_cliente
    JOIN tipo_documento t ON t.id_tipo_documento=v.id_tipo_documento
    LEFT JOIN ${sent} e ON e.id_cliente=v.id_cliente AND e.id_tipo_documento=v.id_tipo_documento
    WHERE c.cadastro_ativo=1 AND v.ativo=1 ORDER BY c.razao_social,t.nome`, [mes+"-01"]);
  return rows.map(r => ({ ...r, data: vencimento(r.inicio,r.periodicidade,mes) })).filter(r => r.data);
}

const br = data => data.split("-").reverse().join("/");
const escapar = s => String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");

function mensagem(conta, calendario, mes, proximas, url) {
  const { hoje, segunda, alvo } = calendario;
  const semanal = segunda && conta.semanal;
  const pendentes = mes.filter(d => !d.id_envio);
  const itens = semanal ? [...pendentes] : [];
  const aviso = conta.prazo && proximas.length > 0;
  if (aviso) for (const doc of proximas) if (!itens.includes(doc)) itens.push(doc);
  if (!itens.length) return null;
  itens.sort((a,b) => a.data.localeCompare(b.data));
  const titulo = semanal ? "Resumo semanal de pendências" : "Vencimentos em dois dias";
  const resumo = [];
  if (semanal) resumo.push("Competência " + hoje.slice(5,7) + "/" + hoje.slice(0,4) +
    " · Total " + mes.length + " · Enviadas " + (mes.length-pendentes.length) +
    " · Pendentes " + pendentes.length + " · Vencidas " + pendentes.filter(d => d.data < hoje).length);
  if (aviso) resumo.push("Vencem em " + br(alvo) + " — " + proximas.length + " pendência(s).");
  const linhas = itens.map(d => [br(d.data), d.razao_social, d.nome,
    d.data < hoje ? "Vencida" : d.data === hoje ? "Vence hoje" : d.data === alvo ? "Em dois dias" : "Pendente"]);
  const rodape = "Para ajustar os lembretes, acesse Meu perfil no Docorys.";
  return {
    para: conta.email, assunto: "Docorys | " + titulo,
    texto: [titulo,...resumo,...linhas.map(l => l.join(" · ")),url,rodape].join("\n\n"),
    html: `<div style="max-width:640px;margin:auto;font:16px/1.5 Arial;color:#153249">
      <strong style="color:#215d61">DOCORYS</strong><h2>${titulo}</h2>
      ${resumo.map(r => "<p>"+r+"</p>").join("")}
      <table cellpadding="7" style="width:100%;text-align:left;font-size:14px;border-collapse:collapse">
      <tr style="background:#ebf5f3"><th>Prazo</th><th>Empresa</th><th>Obrigação</th><th>Situação</th></tr>
      ${linhas.map(l => '<tr style="border-bottom:1px solid #dae5e7">' + l.map(v => "<td>"+escapar(v)+"</td>").join("") + "</tr>").join("")}
      </table><p><a style="display:inline-block;padding:12px 18px;border-radius:10px;color:white;background:#215d61"
      href="${escapar(url)}">Acessar Docorys</a></p><small>${rodape}</small></div>`,
  };
}

async function executar(pool, instante = new Date(), env = process.env, criar = criarGmail) {
  const dia = calendario(instante);
  if (!dia) return;
  const [contas] = await pool.query(`SELECT c.id_contador,c.email,p.semanal,p.prazo
    FROM preferencias_email p JOIN contador c ON c.id_contador=p.id_contador
    LEFT JOIN lembrete_email l ON l.id_contador=c.id_contador AND l.dia=?
    WHERE c.cadastro_ativo=1 AND l.id_contador IS NULL AND (p.prazo=1 OR (p.semanal=1 AND ?=1))`, [dia.hoje,Number(dia.segunda)]);
  if (!contas.length) return;
  const url = new URL(env.DOCORYS_URL);
  if (url.protocol !== "https:" || url.username || url.password) throw Error("DOCORYS_URL inválida");
  const mes = dia.hoje.slice(0,7);
  const alvo = dia.alvo.slice(0,7);
  const semanal = dia.segunda && contas.some(c => c.semanal);
  const aviso = contas.some(c => c.prazo);
  const atuais = semanal || alvo === mes ? await obrigacoes(pool,mes) : [];
  const futuras = !aviso ? [] : alvo === mes ? atuais : await obrigacoes(pool,alvo);
  const proximas = futuras.filter(d => !d.id_envio && d.data === dia.alvo);
  let gmail;
  for (const c of contas) {
    const email = mensagem(c,dia,atuais,proximas,url.origin);
    if (!email) continue;
    gmail ??= criar(env);
    // Confere novamente destinatário e escolhas. A chave única protege contra duas instâncias.
    const chave = [c.id_contador,dia.hoje];
    try {
      const [r] = await pool.query(`INSERT INTO lembrete_email (id_contador,dia,estado)
        SELECT c.id_contador,?,'RESERVADO' FROM contador c JOIN preferencias_email p ON c.id_contador=p.id_contador
        WHERE c.cadastro_ativo=1 AND c.id_contador=? AND c.email=? AND p.semanal=? AND p.prazo=?`,
        [dia.hoje,c.id_contador,c.email,c.semanal,c.prazo]);
      if (r.affectedRows !== 1) continue;
    } catch (err) {
      if (err.errno === 1062) continue;
      throw err;
    }
    let estado = "ENVIADO";
    try { await gmail.enviar(email); }
    catch {
      estado = "INCERTO";
      console.error("Lembrete sem confirmação do Gmail. Consulte lembrete_email.");
    }
    await pool.query("UPDATE lembrete_email SET estado=? WHERE id_contador=? AND dia=?", [estado,...chave]);
  }
}

module.exports = { executar, preparar, calendario, vencimento, zona };
