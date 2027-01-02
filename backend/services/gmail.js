// Gmail API via HTTPS. Este módulo não usa credenciais ou escopos do Drive.
const { randomUUID } = require("node:crypto");
const scope = "https://www.googleapis.com/auth/gmail.send";
const tokenURL = "https://oauth2.googleapis.com/token";
const sendURL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

function endereco(value) {
  if (typeof value !== "string" || value.length > 254 ||
      !/^[A-Za-z0-9_+.%'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value) ||
      /[\r\n]/.test(value)) throw Error("Endereço de e-mail inválido.");
  return value;
}

function mensagem(from, { para, assunto, texto, html }) {
  const to = endereco(para);
  if (typeof assunto !== "string" || !assunto.trim() || /[\r\n]/.test(assunto) ||
      typeof texto !== "string" || !texto.trim()) throw Error("Mensagem inválida.");
  // Cada palavra MIME codificada precisa caber em 75 caracteres.
  const partes = assunto.match(/.{1,11}/gu);
  const titulo = partes.map(p => "=?UTF-8?B?" + Buffer.from(p).toString("base64") + "?=").join("\r\n ");
  const codificar = valor => Buffer.from(valor.replace(/\r?\n/g, "\r\n")).toString("base64").match(/.{1,76}/g);
  const parte = (tipo, valor) => [
    "Content-Type: text/" + tipo + "; charset=UTF-8",
    "Content-Transfer-Encoding: base64", "", ...codificar(valor),
  ];
  const limite = "docorys-" + randomUUID();
  const corpo = html ? [
    'Content-Type: multipart/alternative; boundary="' + limite + '"', "",
    "--" + limite, ...parte("plain", texto),
    "--" + limite, ...parte("html", html),
    "--" + limite + "--",
  ] : parte("plain", texto);
  const mime = [
    "From: Docorys <" + from + ">",
    "To: " + to,
    "Date: " + new Date().toUTCString(),
    "Message-ID: <" + randomUUID() + "@" + from.split("@")[1] + ">",
    "Subject: " + titulo,
    "MIME-Version: 1.0",
    ...corpo, "",
  ].join("\r\n");
  return Buffer.from(mime).toString("base64url");
}

function criarGmail(env = process.env, request = fetch) {
  const { GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_FROM } = env;
  if (![GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_FROM].every(x => x?.trim()))
    throw Error("Configuração do Gmail incompleta.");
  const from = endereco(GMAIL_FROM);
  let credencial;
  let renovando;
  async function renovar() {
    const resposta = await request(tokenURL, {
      method: "POST", signal: AbortSignal.timeout(20000),
      body: new URLSearchParams({
        client_id: GMAIL_CLIENT_ID, client_secret: GMAIL_CLIENT_SECRET,
        refresh_token: GMAIL_REFRESH_TOKEN, grant_type: "refresh_token",
      }),
    });
    if (!resposta.ok) throw Error("Gmail não autorizado. Confira as credenciais.");
    const dados = await resposta.json();
    if (!dados.access_token || (dados.scope && dados.scope !== scope))
      throw Error("Confira a permissão gmail.send.");
    credencial = { token: dados.access_token, ate: Date.now() + (Number(dados.expires_in) - 60) * 1000 };
    return credencial;
  }

  async function enviar(dados) {
    const raw = mensagem(from, dados);
    if (!credencial || !(credencial.ate > Date.now())) {
      renovando ??= renovar().finally(() => { renovando = null; });
      await renovando;
    }
    const resposta = await request(sendURL, {
      method: "POST", signal: AbortSignal.timeout(20000),
      headers: { Authorization: "Bearer " + credencial.token, "Content-Type": "application/json" },
      body: JSON.stringify({ raw }),
    });
    if (resposta.status === 401) credencial = null;
    // Não repetir automaticamente após uma resposta ambígua.
    if (!resposta.ok) throw Error("Gmail não confirmou o envio (HTTP " + resposta.status + ").");
    const { id } = await resposta.json();
    if (!id) throw Error("Envio sem confirmação do Gmail.");
    return id;
  }
  return { enviar };
}

module.exports = { criarGmail };
