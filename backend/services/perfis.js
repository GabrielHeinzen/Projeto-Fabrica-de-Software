const { conferir, codificar } = require("./senhas");
const perfis = ["ADMIN", "FUNCIONARIO"];

async function validarAlteracao(proprio, dados, atual) {
  if (dados.lembretes !== undefined && (!proprio || typeof dados.lembretes?.semanal !== "boolean" ||
      typeof dados.lembretes?.prazo !== "boolean")) return "Preferências de e-mail inválidas.";
  if (proprio && dados.perfil !== undefined) return "Você não pode alterar o próprio nível de acesso.";
  if (dados.perfil !== undefined && !perfis.includes(dados.perfil)) return "Perfil inválido.";
  if (!proprio && dados.senha !== undefined) return "A senha é pessoal. Use Meu perfil.";
  if (proprio && (dados.email !== atual.email || dados.senha !== undefined) &&
      !(await conferir(dados.senhaAtual, atual.senha_login)))
    return "Confirme a senha atual para alterar o e-mail ou a senha.";
  return null;
}

// Trava o administrador e o alvo na mesma ordem. Duas alterações simultâneas
// não podem retirar o acesso dos últimos administradores entre si.
async function alterar(pool, ator, alvo, dados) {
  const proprio = String(ator) === String(alvo);
  if (proprio && !dados) return [403, "Você não pode excluir a própria conta."];
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      "SELECT id_contador, email, perfil, senha_login, cadastro_ativo FROM contador WHERE id_contador IN (?, ?) ORDER BY id_contador FOR UPDATE",
      [ator, alvo]);
    const origem = rows.find(r => String(r.id_contador) === String(ator));
    const atual = rows.find(r => String(r.id_contador) === String(alvo));
    let erro;
    if (!origem || origem.cadastro_ativo === 0 || (!proprio && origem.perfil !== "ADMIN")) erro = [403, "Operação não permitida."];
    else if (!atual) erro = [404, "Usuário não encontrado."];
    else if (dados && atual.cadastro_ativo === 0) erro = [409, "Reative a conta antes de editar."];
    else if (dados) {
      const mensagem = await validarAlteracao(proprio, dados, atual);
      if (mensagem) erro = [403, mensagem];
      else {
        const [repetido] = await conn.query("SELECT id_contador FROM contador WHERE email = ? AND id_contador <> ? LIMIT 1", [dados.email, alvo]);
        if (repetido.length) erro = [409, "E-mail já cadastrado."];
      }
    }
    if (erro) {
      await conn.rollback();
      return erro;
    }
    if (!dados) {
      const [[uso]] = await conn.query(`SELECT 1 FROM historico_documentos WHERE id_contador=?
        UNION ALL SELECT 1 FROM reenvio_drive WHERE id_contador=?
        UNION ALL SELECT 1 FROM anexo_drive_auditoria WHERE id_contador=?
        UNION ALL SELECT 1 FROM lembrete_email WHERE id_contador=? LIMIT 1`,[alvo,alvo,alvo,alvo]);
      if (uso) {
        await conn.rollback();
        return [409,"Este usuário possui histórico. Use a inativação para preservá-lo."];
      }
      await conn.query("DELETE FROM recuperacao_senha WHERE id_contador = ?", [alvo]);
      await conn.query("DELETE FROM preferencias_email WHERE id_contador = ?", [alvo]);
      await conn.query("DELETE FROM contador WHERE id_contador = ?", [alvo]);
    }
    else {
      const params = [dados.nome, dados.email, dados.telefone, dados.perfil ?? atual.perfil];
      const senha = dados.senha !== undefined;
      if (senha) params.push(await codificar(dados.senha));
      await conn.query("UPDATE contador SET Nome = ?, email = ?, telefone = ?, perfil = ?" +
        (senha ? ", senha_login = ?" : "") + " WHERE id_contador = ?", [...params, alvo]);
      if (dados.lembretes) {
        await conn.query(`INSERT INTO preferencias_email (id_contador,semanal,prazo) VALUES (?,?,?)
          ON DUPLICATE KEY UPDATE semanal=VALUES(semanal), prazo=VALUES(prazo)`,
          [alvo, Number(dados.lembretes.semanal), Number(dados.lembretes.prazo)]);
      } else if (atual.email !== dados.email) {
        await conn.query("DELETE FROM preferencias_email WHERE id_contador = ?", [alvo]);
      }
    }
    await conn.commit();
    return [200, dados ? "Usuário atualizado." : "Usuário excluído."];
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { alterar, perfis };
