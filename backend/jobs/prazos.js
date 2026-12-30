const cron = require("node-cron");
const nodemailer = require("nodemailer");
const db = require("../config/database");

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// Verifica diariamente os documentos pendentes,
// identificando aqueles próximos ao vencimento e
// enviando notificações por e-mail aos contadores.
async function verificarPrazosDocumentos() {
  console.log("Verificando documentos próximos do vencimento...");

  const sql = `
    SELECT
      ec.razao_social,
      td.nome,
      td.dia_limite_envio
    FROM envio_documento ed
    INNER JOIN empresa_cliente ec
      ON ec.id_cliente = ed.id_cliente
    INNER JOIN tipo_documento td
      ON td.id_tipo_documento = ed.id_tipo_documento
    WHERE ed.status = 'PENDENTE'
  `;

  db.query(sql, async (err, documentos) => {
    if (err) {
      console.error("Erro ao verificar documentos:", err);
      return;
    }

    console.log("Documentos encontrados:", documentos.length);
    console.log(documentos);

    const hoje = new Date();

    for (const documento of documentos) {
      const vencimento = new Date(documento.dia_limite_envio);

      const diferencaDias = Math.ceil(
        (vencimento - hoje) / (1000 * 60 * 60 * 24),
      );

      console.log("Dias restantes:", diferencaDias);

      db.query("SELECT email FROM contador", async (erroEmails, contadores) => {
        if (erroEmails) {
          console.error(erroEmails);
          return;
        }

        const destinatarios = contadores.map((c) => c.email);

        if (destinatarios.length === 0) return;

        try {
          await transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: destinatarios.join(","),
            subject:
              diferencaDias === 7
                ? "⚠ Documento vence em 7 dias"
                : "🚨 Documento vence amanhã",
            text: `
Empresa: ${documento.razao_social}

Documento: ${documento.nome}

Prazo final:
${vencimento.toLocaleDateString("pt-BR")}

Dias restantes:
${diferencaDias}

Acesse o sistema para verificar os documentos pendentes.
            `,
          });

          console.log(`Email enviado para documento ${documento.nome}`);
        } catch (erroEnvio) {
          console.error("Erro ao enviar email:", erroEnvio);
        }
      });
    }
  });
}

function iniciarPrazos() {
  cron.schedule("0 0 * * *", () => {
    console.log("Executando rotina automática de notificações");
    verificarPrazosDocumentos();
  });
  verificarPrazosDocumentos();
}

module.exports = iniciarPrazos;
