import { useEffect, useRef, useState } from 'react';
import { useToast } from '../Toast/ToastProvider';
import './MeuPerfil.css';

const url = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/$/, '') + '/meu-perfil';

export default function MeuPerfil({ token, fechar, atualizar }) {
  const dialogo = useRef(null);
  const [conta, setConta] = useState(null);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    const modal = dialogo.current;
    modal.showModal();
    const controller = new AbortController();
    fetch(url, { headers: { Authorization: 'Bearer ' + token }, signal: controller.signal, cache: 'no-store' })
      .then(async res => {
        if (!res.ok) throw new Error();
        const dados = await res.json();
        if (!controller.signal.aborted) setConta(dados.contador);
      })
      .catch(() => { if (!controller.signal.aborted) setErro('Não foi possível carregar o perfil.'); });
    return () => { controller.abort(); modal.close(); };
  }, [token]);

  async function salvar(event) {
    event.preventDefault();
    if (salvando) return;
    const campos = new FormData(event.currentTarget);
    const nome = campos.get('nome').trim();
    const email = campos.get('email').trim().toLowerCase();
    const senha = campos.get('senha');
    const senhaAtual = campos.get('senhaAtual');
    if (senha !== campos.get('confirmacao')) return setErro('As novas senhas precisam ser iguais.');
    if ((senha || email !== conta.email) && !senhaAtual) return setErro('Informe a senha atual.');
    setSalvando(true);
    setErro('');
    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome, email, telefone: campos.get('telefone'), senhaAtual, senha: senha || undefined,
          lembretes: { semanal: campos.has('semanal'), prazo: campos.has('prazo') } }),
      });
      const dados = await res.json();
      if (!res.ok) return setErro(dados.mensagem || 'Confira os dados.');
      atualizar({ name: nome, email });
      fechar();
      showToast('Perfil atualizado.', 'success');
    } catch {
      setErro('Não foi possível confirmar as alterações. Confira seu perfil.');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <dialog ref={dialogo} className="meu-perfil" aria-labelledby="perfil-titulo"
      onCancel={e => { e.preventDefault(); if (!salvando) fechar(); }}>
      <header>
        <h2 id="perfil-titulo">Meu perfil</h2>
        <button type="button" aria-label="Fechar perfil" onClick={fechar} disabled={salvando}>×</button>
      </header>
      {!conta && !erro && <p role="status">Carregando…</p>}
      {erro && <p role="alert">{erro}</p>}
      {conta && <form onSubmit={salvar}>
        <span className="perfil-etiqueta">{conta.perfil === 'ADMIN' ? 'Administrador' : 'Funcionário'}</span>
        <label>Nome<input required name="nome" defaultValue={conta.nome} autoComplete="name" /></label>
        <label>E-mail<input required name="email" type="email" defaultValue={conta.email} autoComplete="email" /></label>
        <label>Telefone<input name="telefone" type="tel" defaultValue={conta.telefone || ''} autoComplete="tel" /></label>
        <details>
          <summary>Alterar senha</summary>
          <label>Nova senha<input name="senha" type="password" autoComplete="new-password" /></label>
          <label>Confirme a nova senha<input name="confirmacao" type="password" autoComplete="new-password" /></label>
        </details>
        <label>Senha atual<input name="senhaAtual" type="password" autoComplete="current-password" /></label>
        <small>Obrigatória para mudar o e-mail ou a senha.</small>
        <fieldset className="perfil-lembretes" disabled={salvando}>
          <legend>Lembretes por e-mail</legend>
          <label>
            <input type="checkbox" name="semanal" defaultChecked={conta.lembretes?.semanal} />
            <span>Resumo semanal<small>Segunda-feira, com as pendências do mês.</small></span>
          </label>
          <label>
            <input type="checkbox" name="prazo" defaultChecked={conta.lembretes?.prazo} />
            <span>Aviso de vencimento<small>Dois dias antes do prazo de envio.</small></span>
          </label>
          <small>Envio a partir das 8h (Brasília), só se houver pendências. Desmarque para deixar de receber.</small>
        </fieldset>
        <footer>
          <button type="button" disabled={salvando} onClick={fechar}>Cancelar</button>
          <button disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar alterações'}</button>
        </footer>
      </form>}
    </dialog>
  );
}
