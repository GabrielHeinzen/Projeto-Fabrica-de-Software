// Executar no computador do responsável, fora do Codespaces e do Render.
// node autorizar-gmail.cjs "caminho/cliente-desktop.json"
const { createServer } = require("node:http");
const { randomBytes, createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const scope = "https://www.googleapis.com/auth/gmail.send";
let installed;
try {
  installed = JSON.parse(readFileSync(process.argv[2], "utf8").replace(/^\uFEFF/, "")).installed;
  if (!installed?.client_id || !installed.client_secret) throw Error();
} catch {
  console.error('Use node autorizar-gmail.cjs "caminho/cliente.json" com o JSON OAuth de App para computador.');
  process.exit(1);
}
const state = randomBytes(32).toString("base64url");
const verifier = randomBytes(48).toString("base64url");
let redirect;
let used = false;
const server = createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, redirect); } catch { return res.writeHead(400).end(); }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  if (req.method !== "GET" || used || req.headers.host !== new URL(redirect).host || url.pathname !== "/" ||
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
    const { refresh_token, scope: granted } = await result.json();
    if (!result.ok || !refresh_token || granted !== scope) throw Error();
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Autorização concluída. Salve o valor abaixo como GMAIL_REFRESH_TOKEN nos segredos do backend. Não compartilhe o token ou esta tela. Feche esta aba depois.\n\n" + refresh_token);
  } catch {
    process.exitCode = 1;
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
    scope, access_type: "offline",
    include_granted_scopes: "false", prompt: "consent select_account", state, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }));
});
setTimeout(() => {
  if (used) return;
  console.error("Autorização expirada. Execute o comando novamente.");
  process.exitCode = 1;
  server.close();
}, 300000).unref();
