import { useRef, useState } from 'react';
import { useToast } from './Toast/ToastProvider';
import { cabecalhoSessao } from './MeuPerfil/sessao';
import './Atividade.css';

export function FiltroAtividade({ valor, mudar, empresa = false, bloqueado }) {
  return <label className="atividade-filtro">Situação
    <select value={valor} onChange={e => mudar(e.target.value)} disabled={bloqueado}>
      <option value="ativos">{empresa ? 'Ativas' : 'Ativos'}</option>
      <option value="inativos">{empresa ? 'Inativas' : 'Inativos'}</option>
      <option value="todos">{empresa ? 'Todas' : 'Todos'}</option>
    </select>
  </label>;
}

export function Atividade({ empresa = false, id, nome, ativo, permitido, bloqueado, atualizar }) {
  const modal = useRef(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const { showToast } = useToast();
  const acao = ativo ? 'Inativar' : 'Reativar';
  const tipo = empresa ? 'empresa' : 'usuário';
  const detalhe = empresa
    ? (ativo ? 'A empresa sairá do dashboard, dos novos envios e dos lembretes. Os documentos recebidos e o histórico continuarão disponíveis.'
      : 'A empresa voltará ao dashboard e aos envios. Os vínculos anteriores voltarão a contar para as pendências e os lembretes.')
    : (ativo ? 'O acesso será encerrado na próxima solicitação. A conta deixará de receber lembretes e de recuperar a senha. O histórico será mantido.'
      : 'O usuário poderá entrar novamente e receber os lembretes que escolheu. As sessões antigas continuarão inválidas.');

  async function confirmar() {
    if (salvando || bloqueado || !permitido) return;
    setSalvando(true);
    setErro('');
    try {
      const base = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/$/, '');
      const res = await fetch(base + '/' + (empresa ? 'empresa' : 'contador') + '/' + id + '/atividade', {
        method: 'PUT',
        headers: { ...cabecalhoSessao(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ativo: !ativo }),
      });
      const dados = await res.json();
      if (!res.ok || !dados.sucesso) return setErro(dados.mensagem || 'Não foi possível alterar a situação.');
      modal.current?.close();
      showToast(dados.mensagem, 'success');
      atualizar();
    } catch {
      setErro('Não foi possível confirmar a alteração. Atualize a lista.');
    } finally {
      setSalvando(false);
    }
  }

  return <>
    <span className={ativo ? 'atividade-tag' : 'atividade-tag inativo'}>
      {empresa ? (ativo ? 'Ativa' : 'Inativa') : (ativo ? 'Ativo' : 'Inativo')}
    </span>
    {permitido && <>
      <button type="button" className="empresa-secondary empresa-action-button"
        disabled={bloqueado || salvando} onClick={() => { setErro(''); modal.current.showModal(); }}>
        {acao}
      </button>
      <dialog className="atividade-modal" ref={modal} aria-label={acao + ' ' + tipo}
        onCancel={e => { if (salvando) e.preventDefault(); }}>
        <h2>{acao} {tipo}?</h2>
        <strong>{nome}</strong>
        <p>{detalhe}</p>
        {erro && <p role="alert">{erro}</p>}
        <div>
          <button className="empresa-secondary" type="button" disabled={salvando} onClick={() => modal.current.close()}>Cancelar</button>
          <button className="empresa-primary" type="button" disabled={salvando} onClick={confirmar}>
            {salvando ? 'Salvando…' : acao}
          </button>
        </div>
      </dialog>
    </>}
  </>;
}
