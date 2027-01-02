require("dotenv").config();

const cron = require("node-cron");
const app = require("./app");
const db = require("./config/database");
const iniciarPrazos = require("./jobs/prazos");
const { prepararTabelas, driveSync } = require("./services/anexos");

const { prepararRecuperacao } = require("./services/recuperacao");

const PORT = process.env.PORT || 3001;

async function iniciar() {
  // Testa a conexão com o banco ao iniciar o servidor
  db.getConnection((erro, conexao) => {
    if (erro) {
      console.error("Erro ao conectar no banco:", erro);
      return;
    }

    console.log("Banco conectado 🚀");
    conexao.release();
  });
  await require("./services/atividade").prepararAtividade(db.promise());
  await prepararTabelas();
  await prepararRecuperacao(db.promise());

  const verificar = await iniciarPrazos();
  app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
    cron.schedule("*/30 * * * *", driveSync.run);
    void driveSync.run().then(verificar);
  });
}

iniciar().catch(err => {
  console.error("Falha ao preparar tabelas do backend. Verifique o banco e a permissão CREATE/ALTER.", err.code);
  process.exit(1);
});
