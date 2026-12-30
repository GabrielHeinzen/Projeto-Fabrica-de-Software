const router = require("express").Router();
const db = require("../config/database");
const { autenticarToken, contadorAtivo } = require("../middlewares/auth");

// Rotas responsáveis pelo gerenciamento dos documentos
// obrigatórios cadastrados no sistema.
router.get("/documentos", autenticarToken, contadorAtivo, (req, res) => {
  const sql = `
    SELECT
      id_tipo_documento AS id,
      nome,
      dia_limite_envio,
      periodicidade,
      permite_sem_anexo
    FROM tipo_documento
    ORDER BY nome
  `;

  db.query(sql, (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao buscar documentos",
      });
    }

    res.json(result);
  });
});

router.post("/documentos", autenticarToken, contadorAtivo, (req, res) => {
  const { nome, data_limite, periodicidade, permite_sem_anexo } = req.body;

  if (!nome || !data_limite || !periodicidade) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Preencha todos os campos obrigatórios",
    });
  }

  const permiteSemAnexoNormalizado =
    permite_sem_anexo === true ||
    permite_sem_anexo === 1 ||
    permite_sem_anexo === "1";

  const sql = `
    INSERT INTO tipo_documento
    (
      nome,
      dia_limite_envio,
      periodicidade,
      permite_sem_anexo
    )
    VALUES (?, ?, ?, ?)
  `;

  db.query(
    sql,
    [nome, data_limite, periodicidade, permiteSemAnexoNormalizado ? 1 : 0],
    (err, result) => {
      if (err) {
        console.error(err);

        return res.status(500).json({
          sucesso: false,
          mensagem: "Erro ao cadastrar documento",
        });
      }

      res.status(201).json({
        sucesso: true,
        mensagem: "Documento cadastrado com sucesso",
        id: result.insertId,
      });
    },
  );
});

router.delete("/documentos/:id", autenticarToken, contadorAtivo, (req, res) => {
  const { id } = req.params;

  const sql = "DELETE FROM tipo_documento WHERE id_tipo_documento = ?";

  db.query(sql, [id], (err, result) => {
    if (err) {
      if (err.code === "ER_ROW_IS_REFERENCED_2") {
        return res.status(409).json({
          sucesso: false,
          mensagem:
            "Este documento possui envios vinculados e não pode ser excluído.",
        });
      }

      console.error(err);
      return res.status(500).json({
        sucesso: false,
        mensagem: "Erro ao excluir documento",
      });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({
        sucesso: false,
        mensagem: "Documento não encontrado",
      });
    }

    res.json({
      sucesso: true,
      mensagem: "Documento excluído com sucesso",
    });
  });
});

// Atualiza as informações de um documento cadastrado
router.put("/documentos/:id", autenticarToken, contadorAtivo, (req, res) => {
  const { id } = req.params;

  const { nome, data_limite, periodicidade, permite_sem_anexo } = req.body;

  if (!nome || !data_limite || !periodicidade) {
    return res.status(400).json({
      sucesso: false,
      mensagem: "Preencha todos os campos obrigatórios",
    });
  }

  const permiteSemAnexoNormalizado =
    permite_sem_anexo === true ||
    permite_sem_anexo === 1 ||
    permite_sem_anexo === "1";

  const sql = `
    UPDATE tipo_documento
    SET nome = ?,
        dia_limite_envio = ?,
        periodicidade = ?,
        permite_sem_anexo = ?
    WHERE id_tipo_documento = ?
  `;

  db.query(
    sql,
    [nome, data_limite, periodicidade, permiteSemAnexoNormalizado ? 1 : 0, id],
    (err, result) => {
      if (err) {
        console.error(err);

        return res.status(500).json({
          sucesso: false,
          mensagem: "Erro ao atualizar documento",
        });
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({
          sucesso: false,
          mensagem: "Documento não encontrado",
        });
      }

      res.json({
        sucesso: true,
        mensagem: "Documento atualizado com sucesso",
      });
    },
  );
});

module.exports = router;
