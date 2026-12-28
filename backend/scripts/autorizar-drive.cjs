// Executar no computador do responsável, fora do Codespaces e do Render.
// node autorizar-drive.cjs "caminho/cliente-desktop.json"
const { createServer } = require("node:http");
const { randomBytes, createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { installed } = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (!installed?.client_id || !installed.client_secret) throw Error("Use o JSON de um cliente OAuth para computador.");
const state = randomBytes(32).toString("base64url");
const verifier = randomBytes(48).toString("base64url");
let redirect;
let used = false;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, redirect);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  if (used || req.headers.host !== new URL(redirect).host || url.pathname !== "/" ||
      url.searchParams.get("state") !== state || !url.searchParams.get("code"))
    return res.writeHead(400).end("Autorizacao ausente ou invalida.");
  used = true;
  try {
    const result = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", signal: AbortSignal.timeout(20000),
      body: new URLSearchParams({
        client_id: installed.client_id, client_secret: installed.client_secret,
        code: url.searchParams.get("code"), code_verifier: verifier,
        redirect_uri: redirect, grant_type: "authorization_code",
      }),
    });
    const { refresh_token } = await result.json();
    if (!result.ok || !refresh_token) throw Error();
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Copie apenas o valor abaixo para DRIVE_REFRESH_TOKEN no Render. Não compartilhe. Feche esta aba depois.\n\n" + refresh_token);
  } catch {
    res.writeHead(502).end("Falha na autorizacao. Reinicie o script.");
  } finally {
    server.close();
  }
});
server.listen(0, "127.0.0.1", () => {
  redirect = "http://127.0.0.1:" + server.address().port + "/";
  console.log("Abra neste computador o endereço abaixo em até 5 minutos:");
  console.log("https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: installed.client_id, redirect_uri: redirect, response_type: "code",
    scope: "https://www.googleapis.com/auth/drive.file", access_type: "offline",
    prompt: "consent select_account", state, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }));
});
setTimeout(() => server.close(), 300000).unref();
