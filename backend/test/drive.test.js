const test = require("node:test");
const assert = require("node:assert/strict");
const drive = require("../services/drive");
test("Drive privado: envia, lê e bloqueia outra empresa", async t => {
  for (const key of ["DRIVE_CLIENT_ID", "DRIVE_CLIENT_SECRET", "DRIVE_REFRESH_TOKEN"])
    process.env[key] = "fake";
  let folders = 0, downloads = 0;
  t.mock.method(global, "fetch", async (url, opts) => {
    if (url.includes("oauth2.googleapis.com")) return Response.json({ access_token: "mock" });
    assert.equal(opts.headers.Authorization, "Bearer mock");
    if (url.includes("/upload/")) {
      const body = await opts.body.text();
      assert.ok(body.includes("application/pdf") && body.includes("%PDF-"));
      assert.ok(body.includes('"parents":["folder4"]'));
      return Response.json({id: "file1"});
    }
    if (url.endsWith("alt=media")) { downloads++; return new Response("%PDF-"); }
    if (url.includes("/file1?")) return Response.json({mimeType:"application/pdf",appProperties:{empresa:"15"}});
    if (opts.method === "POST") return Response.json({id:"folder" + ++folders});
    return Response.json({files:[]});
  });
  const id = await drive.upload({mimetype:"application/pdf",buffer:Buffer.from("%PDF-")}, "15", "2026-11", "1");
  assert.equal(id, "file1");
  await assert.rejects(drive.download(id, 16));
  assert.equal(await (await drive.download(id, 15)).response.text(), "%PDF-");
  assert.equal(downloads, 1);
  await assert.rejects(drive.download("../bad", 15));
  delete process.env.DRIVE_REFRESH_TOKEN;
  await assert.rejects(drive.upload({}, "15", "2026-11", "1"));
});

test("reutiliza pasta antiga e numera PDF e JPEG na mesma competência", async t => {
  for (const key of ["DRIVE_CLIENT_ID", "DRIVE_CLIENT_SECRET", "DRIVE_REFRESH_TOKEN"])
    process.env[key] = "fake";
  const names = [];
  let renamed;
  t.mock.method(global, "fetch", async (url, opts) => {
    if (url.includes("oauth2.googleapis.com")) return Response.json({access_token:"mock"});
    if (url.includes("/upload/")) {
      const metadata = JSON.parse((await opts.body.text()).split("\r\n")[3]);
      assert.deepEqual(metadata.parents, ["month"]);
      names.push(metadata.name);
      return Response.json({id:"id" + names.length});
    }
    if (opts.method === "PATCH") {
      assert.ok(url.endsWith("/legacy"));
      renamed = JSON.parse(opts.body);
      return Response.json({id:"legacy"});
    }
    assert.equal(opts.method, undefined);
    const params = new URL(url).searchParams;
    const q = params.get("q");
    if (q.includes("name contains")) {
      if (params.has("pageToken")) return Response.json({files:[{name:"DCTF_12-2026_003.pdf"}]});
      return Response.json({nextPageToken:"next", files:[{name:"DAS_12-2026_099.pdf"}]});
    }
    if (q.includes("Empresa 15")) return Response.json({files:[{id:"legacy", name:"Empresa 15"}]});
    const id = q.includes("Sistema Contabil") ? "root1" : q.includes("'legacy'") ? "year" : "month";
    return Response.json({files:[{id}]});
  });
  const send = (documento, mimetype) => drive.upload({mimetype, buffer: Buffer.from("mock")},
    "15","2026-12","1",{razao_social:"Comércio / Exemplo LTDA",documento});
  await Promise.all([send("DCTF","application/pdf"),send("DCTF","image/jpeg")]);
  assert.equal(renamed.name,"0015 - Comércio Exemplo LTDA");
  assert.equal(renamed.appProperties.empresa,"15");
  assert.deepEqual(names.map(n=>n.split(".")[0]).sort(),["DCTF_12-2026_004","DCTF_12-2026_005"]);
  assert.ok(names.some(n=>n.endsWith(".jpg")));
  await send("Guia de Arrecadação","application/pdf");
  assert.equal(names.at(-1),"GUIA_DE_ARRECADACAO_12-2026_001.pdf");
});
