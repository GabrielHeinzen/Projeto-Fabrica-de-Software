const { test } = require("node:test");
const assert = require("node:assert/strict");
const { criarGmail } = require("../services/gmail");
const env = {
  GMAIL_CLIENT_ID: "id", GMAIL_CLIENT_SECRET: "secret",
  GMAIL_REFRESH_TOKEN: "refresh", GMAIL_FROM: "teste@example.org",
};
const msg = { para: "ana+teste@example.org", assunto: "Confirmação do Docorys", texto: "Olá, Ana!" };
const token = () => Response.json({ access_token: "access", expires_in: 3600, scope: "https://www.googleapis.com/auth/gmail.send" });

test("não reutiliza segredos do Drive", () => {
  assert.throws(() => criarGmail({ DRIVE_REFRESH_TOKEN: "secret" }), /incompleta/);
});

test("envios simultâneos compartilham renovação, usam HTTPS e preservam UTF-8", async () => {
  let renovacoes = 0;
  const gmail = criarGmail(env, async (url, op) => {
    if (url === "https://oauth2.googleapis.com/token") {
      renovacoes++;
      assert.equal(op.body.get("refresh_token"), "refresh");
      return token();
    }
    assert.equal(url, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    assert.equal(op.headers.Authorization, "Bearer access");
    const raw = JSON.parse(op.body).raw;
    assert.match(raw, /^[a-zA-Z0-9_-]+$/);
    const [cab, corpo] = Buffer.from(raw, "base64url").toString().split("\r\n\r\n");
    assert.ok(cab.includes("To: " + msg.para));
    assert.ok(cab.includes("From: Docorys <" + env.GMAIL_FROM + ">"));
    assert.equal([...cab.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map(m => Buffer.from(m[1],"base64").toString()).join(""),msg.assunto);
    assert.equal(Buffer.from(corpo,"base64").toString(),msg.texto);
    return Response.json({ id:"enviado" });
  });
  assert.deepEqual(await Promise.all([gmail.enviar(msg), gmail.enviar(msg)]), ["enviado","enviado"]);
  assert.equal(renovacoes,1);
});

test("recusa destinatários múltiplos e quebras de linha antes de conectar", async () => {
  const gmail = criarGmail(env, async () => assert.fail("rede"));
  await assert.rejects(gmail.enviar({...msg, para:"a@example.org,b@example.org"}), /inválido/);
  await assert.rejects(gmail.enviar({...msg, assunto:"Teste\r\nCc: a@example.org"}), /inválida/);
});

test("escopo divergente interrompe a operação",async () => {
  const gmail = criarGmail(env, async () => Response.json({ access_token:"abc", scope:"outro" }));
  await assert.rejects(gmail.enviar(msg), /permissão/);
});

test("não repete envio nem expõe a resposta em caso de erro", async () => {
  let envios = 0;
  const gmail = criarGmail(env, async url => {
    if (url.includes("oauth2")) return token();
    envios++;
    return new Response("dados confidenciais", {status:503});
  });
  await assert.rejects(gmail.enviar(msg), {message:"Gmail não confirmou o envio (HTTP 503)."});
  assert.equal(envios,1);
});
