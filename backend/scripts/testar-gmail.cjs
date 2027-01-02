// Execute manualmente no backend. Envia apenas para o próprio remetente.
if (process.argv[2] !== "--enviar-para-mim") {
  console.log("Para disparar um teste use node scripts/testar-gmail.cjs --enviar-para-mim");
  process.exit(0);
}
require("dotenv").config();
const { criarGmail } = require("../services/gmail");

async function testar() {
  await criarGmail().enviar({
    para: process.env.GMAIL_FROM,
    assunto: "Docorys | Teste de envio",
    texto: "A integração do Docorys com a API do Gmail foi configurada. Este é um teste manual.",
  });
  console.log("Envio aceito pelo Gmail. Confira a conta remetente.");
}

testar().catch(err => {
  console.error("Teste não confirmado.", err.message);
  process.exitCode = 1;
});
