const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const derivar = require("node:util").promisify(scrypt);
const opcoes = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

async function codificar(senha) {
  const sal = randomBytes(16).toString("base64url");
  const hash = await derivar(senha, sal, 32, opcoes);
  return "scrypt$" + sal + "$" + hash.toString("base64url");
}

async function conferir(senha, salvo) {
  if (typeof senha !== "string" || !senha || typeof salvo !== "string") return false;
  // Compatibilidade até a próxima alteração de senha das contas antigas.
  if (!/^scrypt\$[\w-]{22}\$[\w-]{43}$/.test(salvo)) return senha === salvo;
  const [, sal, hash] = salvo.split("$");
  return timingSafeEqual(await derivar(senha, sal, 32, opcoes), Buffer.from(hash, "base64url"));
}

module.exports = { codificar, conferir };
