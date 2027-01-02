import { useRef, useState } from 'react';
import { FaFileAlt } from 'react-icons/fa';
import { cabecalhoSessao } from '../MeuPerfil/sessao';
import { tipos, situacoes } from './dados';
import './relatorios.css';

const api = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/$/, '');

export default function Configuracao({ competencia }) {
  const modal = useRef(null);
  const [listas, setListas] = useState(null);
  const [erro, setErro] = useState(false);
  const [mes, setMes] = useState('');
  async function abrir() {
    setMes(competencia || new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7));
    setErro(false);
    setListas(null);
    modal.current.showModal();
    try {
      const [empresas, obrigacoes] = await Promise.all(['/empresa','/documentos'].map(async path => {
        const res = await fetch(api+path,{headers:cabecalhoSessao(),cache:'no-store'});
        if (!res.ok) throw Error();
        return res.json();
      }));
      setListas({ empresas:empresas.sort((a,b)=>a.razao_social.localeCompare(b.razao_social,'pt-BR')), obrigacoes });
    } catch { setErro(true); }
  }
  function visualizar(e) {
    e.preventDefault();
    const filtros = new URLSearchParams();
    for (const [campo,valor] of new FormData(e.currentTarget)) if (valor) filtros.set(campo,valor);
    window.open('/Relatorio?'+filtros,'_blank','noopener,noreferrer');
    modal.current.close();
  }

  return <>
    <button type="button" className="rel-btn principal" onClick={abrir}><FaFileAlt aria-hidden />Gerar relatório</button>
    <dialog ref={modal} className="rel-modal" aria-labelledby="rel-titulo">
      <div className="rel-topo"><div><small>DOCORYS</small><h2 id="rel-titulo">Relatório de documentos</h2></div>
        <button type="button" onClick={()=>modal.current.close()} aria-label="Fechar">×</button>
      </div>
      {erro ? <p role="alert">Não foi possível carregar os filtros. Feche e tente novamente.</p> :
       !listas ? <p role="status">Carregando filtros…</p> :
       <form onSubmit={visualizar}>
         <label>Competência<input type="month" name="competencia" required value={mes} onChange={e=>setMes(e.target.value)} /></label>
         <label>Organização<select name="tipo">{Object.entries(tipos).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
         <label className="rel-largo">Empresa<select name="empresa"><option value="">Todas as empresas ativas</option>
           {listas.empresas.map(e=><option key={e.id_cliente} value={e.id_cliente}>{e.razao_social} ({e.cnpj})</option>)}
         </select></label>
         <label>Obrigação<select name="obrigacao"><option value="">Todas as obrigações</option>
           {listas.obrigacoes.map(o=><option key={o.id} value={o.id}>{o.nome}</option>)}
         </select></label>
         <label>Situação<select name="situacao">{Object.entries(situacoes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
         <footer className="rel-largo"><span>A prévia abre em uma nova aba.</span>
           <button className="rel-btn principal">Visualizar relatório</button>
         </footer>
       </form>}
    </dialog>
  </>;
}
