import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { FaLock } from 'react-icons/fa';
import { useToast } from '../Toast/ToastProvider';
import './Login.css';

export default function RedefinirSenha({ aoConcluir }) {
  const { showToast } = useToast();
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token'));
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const valido = /^[A-Za-z0-9_-]{43}$/.test(token || '');

  useEffect(() => {
    // O fragmento não é enviado à Vercel e permanece apenas na memória da tela.
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  async function salvar(event) {
    event.preventDefault();
    if (salvando || !valido) return;
    const campos = new FormData(event.currentTarget);
    const senha = campos.get('senha');
    const confirmacao = campos.get('confirmacao');
    if (senha.trim().length < 12) return setErro('Use pelo menos 12 caracteres.');
    if (senha !== confirmacao) return setErro('As senhas precisam ser iguais.');
    setSalvando(true);
    setErro('');
    try {
      const base = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/$/, '');
      const res = await fetch(base + '/senha/redefinir', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, senha, confirmacao }),
      });
      const dados = await res.json();
      if (!res.ok || !dados.sucesso) return setErro(dados.mensagem || 'Não foi possível alterar a senha.');
      aoConcluir();
      showToast('Senha alterada. Entre com a nova senha.', 'success');
    } catch {
      setErro('Não foi possível confirmar a alteração. Confira sua conexão e tente entrar.');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <main className="recuperacao-card">
      <span>DOCORYS</span>
      <h1>Redefinir senha</h1>
      {valido ? <form onSubmit={salvar}>
        <p>Use de 12 a 128 caracteres. Ao salvar, as sessões anteriores serão encerradas.</p>
        <label>Nova senha
          <input name="senha" type="password" required minLength={12} maxLength={128} autoComplete="new-password" />
        </label>
        <label>Confirme a nova senha
          <input name="confirmacao" type="password" required minLength={12} maxLength={128} autoComplete="new-password" />
        </label>
        {erro && <p role="alert">{erro}</p>}
        <button disabled={salvando}><FaLock aria-hidden="true" /> {salvando ? 'Salvando…' : 'Salvar nova senha'}</button>
      </form> : <p role="alert">Abra o link mais recente do e-mail ou solicite outro pelo login.</p>}
      <Link to="/Login" replace>Voltar ao login</Link>
    </main>
  );
}
