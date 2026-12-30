const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors({ origin: "*" }));
app.use(express.json());

// Endpoint utilizado apenas para verificar se a API
// está em funcionamento.
app.get("/", (req, res) => {
  res.send("API rodando 🚀");
});

app.use(require("./routes/login"));
app.use(require("./routes/usuarios"));
app.use(require("./routes/minhasEmpresas"));
app.use(require("./routes/anexoDocumentos"));
app.use(require("./routes/dashboard"));
app.use(require("./routes/documentosRecebidos"));
app.use(require("./routes/documentos"));

module.exports = app;
