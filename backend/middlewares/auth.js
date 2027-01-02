const jwt = require("jsonwebtoken");
const db = require("../config/database");

// Middleware responsável por validar o token JWT enviado nas
// requisições protegidas, garantindo que apenas usuários
// autenticados possam acessar determinadas funcionalidades.
function autenticarToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({
      sucesso: false,
      mensagem: "Token não informado",
    });
  }

  const token = authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({
      sucesso: false,
      mensagem: "Token inválido",
    });
  }

  try {
    const usuario = jwt.verify(token, process.env.JWT_SECRET);
    req.usuario = usuario;
    next();
  } catch (erro) {
    return res.status(401).json({
      sucesso: false,
      mensagem: "Token expirado ou inválido",
    });
  }
}

// O escritório compartilha todas as empresas. Uma conta removida perde
// acesso mesmo que seu JWT ainda não tenha expirado.
function contadorAtivo(req, res, next) {
  if (!req.usuario?.id) return res.status(401).json({ mensagem: "Sessão inválida" });
  db.query(`SELECT c.perfil, COALESCE(r.versao,0) AS versao FROM contador c
    LEFT JOIN recuperacao_senha r ON r.id_contador=c.id_contador WHERE c.cadastro_ativo=1 AND c.id_contador = ? LIMIT 1`, [req.usuario.id], (err, rows) => {
    if (err) return res.status(500).json({ mensagem: "Erro ao validar a conta" });
    if (!rows.length) return res.status(401).json({ mensagem: "Conta inativa ou não encontrada" });
    if (Number(rows[0].versao) !== (req.usuario.versao ?? 0))
      return res.status(401).json({ mensagem: "Sessão encerrada. Entre novamente." });
    req.usuario.perfil = rows[0].perfil;
    next();
  });
}

function administrador(req, res, next) {
  if (req.usuario?.perfil !== "ADMIN")
    return res.status(403).json({ sucesso: false, mensagem: "Acesso restrito a administradores." });
  next();
}

module.exports = { autenticarToken, contadorAtivo, administrador };
