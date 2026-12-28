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
      ...options, signal: AbortSignal.timeout(90000),
      headers: { ...options.headers, Authorization: "Bearer " + access_token },
    });
    if (!result.ok) throw new Error("Drive HTTP " + result.status);
    return result;
  };
}

function validId(id) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id || "")) throw new Error("ID inválido");
  return id;
}

// Nomes gerados pelo servidor, nunca derivados do nome original do arquivo.
async function folder(request, parent, name) {
  const key = parent + "/" + name;
  if (!pending.has(key)) {
    pending.set(key, (async () => {
      const q = "trashed = false and '" + parent + "' in parents and name = '" +
        name + "' and mimeType = '" + folderType + "'";
      const result = await request(api + "?" + new URLSearchParams({ q, fields: "files(id)" }));
      const { files } = await result.json();
      if (files.length) return validId(files[0].id);
      const created = await request(api, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, parents: [parent], mimeType: folderType }),
      });
      return validId((await created.json()).id);
    })().finally(() => pending.delete(key)));
  }
  return pending.get(key);
}

async function upload(file, company, month, type) {
  if (!/^\d+$/.test(company) || !/^\d+$/.test(type) || !/^\d{4}-\d{2}$/.test(month))
    throw new Error("Destino inválido");
  const request = await authorize();
  let parent = "root";
  for (const name of ["Sistema Contabil", "Empresa " + company, ...month.split("-")])
    parent = await folder(request, parent, name);
  const boundary = randomUUID();
  const metadata = JSON.stringify({
    name: type + "-" + randomUUID() + (file.mimetype === "application/pdf" ? ".pdf" : ".jpg"),
    parents: [parent], appProperties: { empresa: String(company), competencia: month },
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

async function download(id, company) {
  const request = await authorize();
  const url = api + "/" + validId(id);
  const metadata = await (await request(url + "?fields=mimeType,appProperties,trashed")).json();
  if (metadata.trashed || metadata.appProperties?.empresa !== String(company) ||
      !["application/pdf", "image/jpeg"].includes(metadata.mimeType))
    throw new Error("Documento indisponível");
  return { response: await request(url + "?alt=media"), mime: metadata.mimeType };
}

module.exports = { upload, download };
