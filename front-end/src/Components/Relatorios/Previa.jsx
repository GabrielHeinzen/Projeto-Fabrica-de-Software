import { useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { FaFilePdf, FaFileExcel, FaPrint, FaTimes } from 'react-icons/fa';
import { cabecalhoSessao } from '../MeuPerfil/sessao';
import { montar } from './dados';
import { paginar, pdf } from './pdf';
import { excel } from './excel';
import './relatorios.css';

function Folha({ pagina, numero }) {
  return <article className="rel-pagina" aria-label={'Página '+numero}>
    <svg viewBox="0 0 595 842" width="100%" xmlns="http://www.w3.org/2000/svg">
      {pagina.map((o,i)=>o.w ?
        <rect key={i} x={o.x} y={o.y} width={o.w} height={o.h} fill={o.cor} /> :
        <text key={i} x={o.x} y={o.y} fontSize={o.size} fontWeight={o.bold?700:400} fill={o.cor}>{o.s}</text>
      )}
    </svg>
  </article>;
}

export default function Previa({ usuario }) {
  const {search} = useLocation();
  const [resultado,setResultado]=useState(null);
  const [erro,setErro]=useState('');
  const [aviso,setAviso]=useState('');

  useEffect(()=>{
    const controle=new AbortController();
    async function consultar() {
      const filtros=new URLSearchParams(search);
      const query=new URLSearchParams(filtros);
      query.delete('tipo');
      const api=(import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/$/,'');
      const res=await fetch(api+'/dashboard/relatorio?'+query,{
        headers:cabecalhoSessao(), signal:controle.signal, cache:'no-store',
      });
      if (!res.ok) throw Error('Falha na consulta');
      const linhas=await res.json();
      if (controle.signal.aborted) return;
      if (!linhas.length) return setErro('Nenhuma obrigação encontrada. Confira a competência e os filtros na dashboard.');
      const relatorio=montar(linhas,filtros,usuario);
      const ctx=document.createElement('canvas').getContext('2d');
      const medidas=new Map();
      const paginas=paginar(relatorio,(s,tamanho)=>{
        const chave=tamanho+':'+s;
        if (!medidas.has(chave)) {
          ctx.font='bold '+tamanho+'px Arial, sans-serif';
          medidas.set(chave,ctx.measureText(s).width);
        }
        return medidas.get(chave);
      });
      document.title='Docorys | '+relatorio.titulo+' · '+relatorio.competencia;
      setResultado({relatorio,paginas});
    }
    consultar().catch(()=>{if (!controle.signal.aborted) setErro('Não foi possível abrir o relatório. Confira sua sessão e tente novamente.');});
    return ()=>controle.abort();
  },[search,usuario]);

  function baixar(formato) {
    try {
      setAviso('');
      const arquivo=formato==='pdf'?pdf(resultado.paginas):excel(resultado.relatorio);
      const link=document.createElement('a');
      link.href=URL.createObjectURL(arquivo);
      link.download=resultado.relatorio.nome+'.'+formato;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    } catch { setAviso('Falha ao gerar o arquivo. Tente novamente.'); }
  }

  return <main className="rel-previa">
    <nav aria-label="Ações do relatório">
      <strong>Docorys</strong>
      {resultado && <>
        <button className="rel-btn principal" onClick={()=>baixar('pdf')}><FaFilePdf />Baixar PDF</button>
        <button className="rel-btn" onClick={()=>baixar('xlsx')}><FaFileExcel />Exportar Excel</button>
        <button className="rel-btn" onClick={()=>window.print()}><FaPrint />Imprimir</button>
      </>}
      <button className="rel-btn" onClick={()=>window.close()}><FaTimes />Fechar</button>
    </nav>
    {aviso && <p role="alert">{aviso}</p>}
    {erro ? <p role="alert">{erro} <Link to="/Dashboard">Voltar à dashboard</Link></p> :
      !resultado ? <p role="status">Consultando obrigações…</p> :
      resultado.paginas.map((p,i)=><Folha key={i} pagina={p} numero={i+1} />)}
  </main>;
}
