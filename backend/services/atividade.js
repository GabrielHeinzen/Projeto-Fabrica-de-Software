const { transaction } = require("./history");

async function prepararAtividade(pool) {
  for (const tabela of ["contador", "empresa_cliente"]) {
    try {
      await pool.query("SELECT cadastro_ativo FROM " + tabela + " LIMIT 0");
    } catch (err) {
      if (err.errno !== 1054) throw err;
      try {
        await pool.query("ALTER TABLE " + tabela + " ADD COLUMN cadastro_ativo TINYINT NOT NULL DEFAULT 1");
      } catch (ddl) {
        if (ddl.errno !== 1060) throw ddl; // outra instância migrou primeiro
      }
    }
  }
}

async function alterarStatus(pool, tipo, ator, id, ativo) {
  if (!/^[1-9]\d*$/.test(id) || typeof ativo !== "boolean")
    return [400, "Informe um cadastro e uma situação válidos."];
  const usuario = tipo === "contador";
  if (usuario && String(ator) === String(id)) return [403, "Você não pode alterar a própria situação."];
  return transaction(pool, async conn => {
    const [contas] = await conn.query(
      "SELECT id_contador,perfil,cadastro_ativo FROM contador WHERE id_contador IN (?,?) ORDER BY id_contador FOR UPDATE",
      [ator, usuario ? id : ator]);
    const admin = contas.find(c => String(c.id_contador) === String(ator));
    if (admin?.perfil !== "ADMIN" || !admin.cadastro_ativo) return [403, "Acesso restrito a administradores ativos."];
    const alvo = usuario ? contas.find(c => String(c.id_contador) === String(id)) :
      (await conn.query("SELECT cadastro_ativo FROM empresa_cliente WHERE id_cliente=? FOR UPDATE",[id]))[0][0];
    if (!alvo) return [404, "Cadastro não encontrado."];
    if (Boolean(alvo.cadastro_ativo) === ativo) return [200, "Situação já atualizada."];
    if (usuario) {
      await conn.query("UPDATE contador SET cadastro_ativo=? WHERE id_contador=?", [Number(ativo),id]);
      // Revoga também sessões anteriores à implantação e pedidos de recuperação em aberto.
      if (!ativo) await conn.query(`INSERT INTO recuperacao_senha (id_contador,solicitado,versao)
        VALUES (?,0,1) ON DUPLICATE KEY UPDATE versao=versao+1,resumo=NULL,vinculo=NULL,solicitado=0`,[id]);
    } else {
      await conn.query("UPDATE empresa_cliente SET cadastro_ativo=? WHERE id_cliente=?", [Number(ativo),id]);
    }
    return [200, ativo ? "Cadastro reativado." : "Cadastro inativado."];
  });
}

function statusHandler(pool, tipo) {
  return async (req,res) => {
    try {
      const [status,mensagem] = await alterarStatus(pool,tipo,req.usuario.id,req.params.id,req.body?.ativo);
      res.status(status).json({sucesso: status === 200, mensagem});
    } catch {
      res.status(500).json({sucesso:false,mensagem:"Não foi possível alterar a situação. Atualize a lista."});
    }
  };
}

async function excluirEmpresa(pool,id) {
  if (!/^[1-9]\d*$/.test(id)) return [400,"Código inválido."];
  return transaction(pool, async conn => {
    const [[empresa]] = await conn.query("SELECT id_cliente FROM empresa_cliente WHERE id_cliente=? FOR UPDATE",[id]);
    if (!empresa) return [404,"Empresa não encontrada."];
    const [[uso]] = await conn.query(`SELECT 1 FROM envio_documento WHERE id_cliente=?
      UNION ALL SELECT 1 FROM envio_drive_operacao WHERE id_cliente=? LIMIT 1`,[id,id]);
    if (uso) return [409,"Esta empresa possui histórico de envios. Use a inativação para preservá-lo."];
    await conn.query("DELETE FROM cliente_tipo_documento WHERE id_cliente=?",[id]);
    await conn.query("DELETE FROM empresa_cliente WHERE id_cliente=?",[id]);
    return [200,"Empresa excluída."];
  });
}

module.exports = { prepararAtividade, alterarStatus, statusHandler, excluirEmpresa };
