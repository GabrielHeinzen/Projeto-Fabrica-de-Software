// Node 22+. API REST v3, escopo drive.file. Nenhum link público.
const { randomUUID } = require("node:crypto");
const api = "https://www.googleapis.com/drive/v3/files";
const folderType = "application/vnd.google-apps.folder";
const pending = new Map();

async function authorize() {
  const { DRIVE_CLIENT_ID, DRIVE_CLIENT_SECRET, DRIVE_REFRESH_TOKEN } = process.env;
  if (!DRIVE_CLIENT_ID || !DRIVE_CLIENT_SECRET || !DRIVE_REFRESH_TOKEN)
    throw new Error("Drive não configurado");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: DRIVE_CLIENT_ID, client_secret: DRIVE_CLIENT_SECRET,
      grant_type: "refresh_token", refresh_token: DRIVE_REFRESH_TOKEN,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Falha na autorização do Drive");
  const { access_token } = await response.json();
  if (!access_token) throw new Error("Autorização inválida");
  return async (url, options = {}) => {
    const result = await fetch(url, {
      ...options, signal: options.signal ?? AbortSignal.timeout(90000),
      headers: { ...options.headers, Authorization: "Bearer " + access_token },
    });
    if (!result.ok) throw Object.assign(new Error("Drive HTTP " + result.status), { status: result.status });
    return result;
  };
}

function validId(id) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id || "")) throw new Error("ID inválido");
  return id;
}

async function* list(request, parent, filter) {
  const q = "trashed = false and '" + parent + "' in parents and " + filter;
  const params = new URLSearchParams({ q, fields: "nextPageToken,files(id,name)", pageSize: "1000" });
  while (true) {
    const page = await (await request(api + "?" + params)).json();
    yield* page.files;
    if (!page.nextPageToken) return;
    params.set("pageToken", page.nextPageToken);
  }
}

// A busca usa apenas valores fixos e IDs numéricos, nunca a razão social.
async function folder(request, parent, name, company) {
  const key = parent + "/" + (company ? "id:" + company : name);
  if (!pending.has(key)) {
    pending.set(key, (async () => {
      const match = company
        ? "(appProperties has { key='empresa' and value='" + company + "' } or name = 'Empresa " + company + "')"
        : "name = '" + name + "'";
      const filter = "mimeType = '" + folderType + "' and " + match;
      const metadata = company ? { name, appProperties: { empresa: company } } : { name };
      const headers = { "Content-Type": "application/json" };
      for await (const item of list(request, parent, filter)) {
        const id = validId(item.id);
        if (company && item.name !== name) {
          await request(api + "/" + id, { method: "PATCH", headers, body: JSON.stringify(metadata) });
        }
        return id;
      }
      const created = await request(api, {
        method: "POST", headers,
        body: JSON.stringify({ ...metadata, parents: [parent], mimeType: folderType }),
      });
      return validId((await created.json()).id);
    })().finally(() => pending.delete(key)));
  }
  return pending.get(key);
}

// Reserva local e síncrona após a consulta para envios simultâneos na mesma instância.
// O identificador permanente continua sendo o ID do Drive, não o número do arquivo.
const recent = new Map();
async function nextName(request, parent, prefix, extension) {
  let max = 0;
  for await (const item of list(request, parent, "name contains '" + prefix + "'")) {
    if (!item.name.startsWith(prefix)) continue;
    const match = /^(\d{3,9})\.(pdf|jpe?g)$/i.exec(item.name.slice(prefix.length));
    if (match) max = Math.max(max, Number(match[1]));
  }
  const key = parent + "/" + prefix;
  const number = Math.max(max, recent.get(key) || 0) + 1;
  recent.set(key, number);
  if (recent.size > 2000) recent.delete(recent.keys().next().value);
  return prefix + String(number).padStart(3, "0") + extension;
}

async function reserveId() {
  const request = await authorize();
  const response = await request(api + "/generateIds?count=1&space=drive&type=files");
  return validId((await response.json()).ids[0]);
}

async function inspect(id) {
  const request = await authorize();
  return (await request(api + "/" + validId(id) + "?fields=id,mimeType,appProperties,trashed")).json();
}

async function upload(file, company, month, type, { razao_social, documento } = {}, op) {
  if (!/^\d+$/.test(company) || !/^\d+$/.test(type) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new Error("Destino inválido");
  const request = await authorize();
  const [year, mm] = month.split("-");
  const companyName = String(razao_social || "").normalize("NFC")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Empresa";
  const label = String(documento || "").normalize("NFD").replace(/\p{M}/gu, "")
    .toUpperCase().replace(/[^A-Z0-9]+/g, "_").slice(0, 80).replace(/^_+|_+$/g, "") || "DOC_" + type;
  const root = await folder(request, "root", "Sistema Contabil");
  const client = await folder(request, root, String(company).padStart(4, "0") + " - " + companyName, String(company));
  const parent = await folder(request, await folder(request, client, year), mm);
  const name = await nextName(request, parent, label + "_" + mm + "-" + year + "_",
    file.mimetype === "application/pdf" ? ".pdf" : ".jpg");
  const boundary = randomUUID();
  const metadata = JSON.stringify({
    name,
    ...(op && { id: validId(op.drive_id) }),
    parents: [parent],
    appProperties: {
      empresa: String(company), competencia: month, tipo: String(type),
      ...(op && { operacao: op.operacao }),
    },
  });
  const body = new Blob([
    "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n",
    metadata, "\r\n--" + boundary + "\r\nContent-Type: " + file.mimetype + "\r\n\r\n",
    file.buffer, "\r\n--" + boundary + "--\r\n",
  ]);
  const result = await request("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST", body, headers: { "Content-Type": "multipart/related; boundary=" + boundary },
  });
  return validId((await result.json()).id);
}

// Inclui itens da lixeira. Não baixar conteúdo durante a varredura.
async function inventory() {
  const request = await authorize();
  const items = new Map();
  const params = new URLSearchParams({
    spaces: "drive", pageSize: "1000",
    fields: "nextPageToken,incompleteSearch,files(id,trashed,appProperties,mimeType)",
  });
  do {
    const page = await (await request(api + "?" + params)).json();
    if (page.incompleteSearch || !Array.isArray(page.files)) throw new Error("Inventário incompleto");
    for (const item of page.files) items.set(item.id, item);
    if (!page.nextPageToken) return items;
    params.set("pageToken", page.nextPageToken);
  } while (true);
}

function state(metadata, company) {
  if (!metadata || metadata.appProperties?.empresa !== String(company) ||
      !["application/pdf", "image/jpeg"].includes(metadata.mimeType))
    return "INDISPONIVEL";
  if (metadata.trashed === true) return "LIXEIRA";
  return metadata.trashed === false ? "DISPONIVEL" : "INDISPONIVEL";
}

async function download(id, company, report = async () => {}) {
  const request = await authorize();
  const url = api + "/" + validId(id);
  let result;
  try {
    const metadata = await (await request(url + "?fields=mimeType,appProperties,trashed")).json();
    const status = state(metadata, company);
    if (status !== "DISPONIVEL") {
      await report(status);
      throw Object.assign(new Error("Documento indisponível"), { driveState: status });
    }
    result = { response: await request(url + "?alt=media"), mime: metadata.mimeType };
  } catch (err) {
    if (err.status !== 404) throw err;
    await report("INDISPONIVEL");
    throw Object.assign(new Error("Arquivo sem acesso"), { driveState: "INDISPONIVEL" });
  }
  await report("DISPONIVEL");
  return result;
}

// Somente lixeira. A referência e a empresa vêm do banco, nunca do navegador.
async function trash(id, company, beforeMove) {
  const request = await authorize();
  const url = api + "/" + validId(id);
  const metadata = await (await request(url + "?fields=mimeType,appProperties,trashed")).json();
  const current = state(metadata, company);
  if (current === "LIXEIRA") return false;
  if (current !== "DISPONIVEL") throw Object.assign(new Error("Anexo inválido"), { status: 409 });
  await beforeMove();
  const result = await request(url + "?fields=id,trashed", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trashed: true }),
  });
  const updated = await result.json();
  if (updated.id !== id || updated.trashed !== true) throw new Error("Lixeira não confirmada");
  return true;
}

// A cota é da conta conectada, ou da organização quando o espaço é compartilhado.
function quotaBytes(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value) || !Number.isFinite(Number(value)))
    throw new Error("Cota inválida");
  return Number(value);
}

async function storageQuota() {
  const request = await authorize();
  const response = await request(
    "https://www.googleapis.com/drive/v3/about?fields=storageQuota(usage,limit)",
    { signal: AbortSignal.timeout(10000) },
  );
  const { storageQuota: quota } = await response.json();
  const usado = quotaBytes(quota?.usage);
  const limite = quota.limit == null ? null : quotaBytes(quota.limit);
  if (limite === null) return { usado, limite, livre: null, percentual: null, nivel: null };

  // Truncar evita mostrar 80% ou 95% antes de cruzar o limite do alerta.
  const percentual = limite === 0 ? 100 : Number(BigInt(quota.usage) * 1000n / BigInt(quota.limit)) / 10;
  const nivel = percentual >= 95 ? "critico" : percentual >= 80 ? "atencao" : "normal";
  return { usado, limite, livre: Math.max(0, limite - usado), percentual, nivel };
}

module.exports = { storageQuota, reserveId, inspect, upload, download, inventory, state, trash };
