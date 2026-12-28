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
