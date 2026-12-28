const test = require("node:test");
const assert = require("node:assert/strict");
const drive = require("../services/drive");

function mockQuota(t, quota, status = 200) {
  for (const key of ["DRIVE_CLIENT_ID", "DRIVE_CLIENT_SECRET", "DRIVE_REFRESH_TOKEN"])
    process.env[key] = "fake";
  t.mock.method(global, "fetch", async (url, opts) => {
    if (url.includes("oauth2.googleapis.com")) return Response.json({ access_token: "mock" });
    assert.equal(new URL(url).pathname, "/drive/v3/about");
    assert.equal(new URL(url).searchParams.get("fields"), "storageQuota(usage,limit)");
    assert.equal(opts.headers.Authorization, "Bearer mock");
    return Response.json({storageQuota: quota}, {status});
  });
}

for (const [uso, nivel] of [[0,"normal"],[799,"normal"],[800,"atencao"],[949,"atencao"],
  [950,"critico"],[1000,"critico"],[1100,"critico"]]) {
  test("uso de " + uso + " em 1000", async t => {
    mockQuota(t, { usage:String(uso), limit:"1000", usageInDrive:"0" });
    assert.deepEqual(await drive.storageQuota(), {
      usado:uso, limite:1000, livre:Math.max(0,1000-uso), percentual:uso/10, nivel,
    });
  });
}

test("limite ausente não simula um plano de 15 GB", async t => {
  mockQuota(t, {usage:"100"});
  assert.deepEqual(await drive.storageQuota(), {
    usado:100, limite:null, livre:null, percentual:null, nivel:null,
  });
});

test("limite zero não gera divisão por zero", async t => {
  mockQuota(t, {usage:"0",limit:"0"});
  assert.equal((await drive.storageQuota()).nivel, "critico");
});

test("sem dados de uso não exibe zero", async t => {
  mockQuota(t, {limit:"1000"});
  await assert.rejects(drive.storageQuota());
});

test("Drive indisponível", async t => {
  mockQuota(t, {}, 503);
  await assert.rejects(drive.storageQuota());
});
