export const tipos = { geral: 'Geral', empresa: 'Por empresa', obrigacao: 'Por obrigação' };
export const situacoes = { todas: 'Todas', enviadas: 'Enviadas', pendentes: 'Pendentes' };
export const dataBR = data => data ? data.split('-').reverse().join('/') : '—';
export const colunas = ['Empresa','Obrigação','Enviado em','Situação'];
export const valores = l => [l.empresa,l.obrigacao,dataBR(l.data),l.enviada ? 'Enviada' : 'Pendente'];

export function totais(linhas) {
  const total = linhas.length;
  const enviadas = linhas.filter(l => l.enviada).length;
  return [total,enviadas,total-enviadas,(total ? 100*enviadas/total : 0).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%'];
}

export const indicadores = ['Obrigações','Enviadas','Pendentes','Taxa de envio'];

export function montar(linhas, params, usuario, agora = new Date()) {
  const tipo = params.get('tipo') || 'geral';
  const situacao = params.get('situacao') || 'todas';
  if (!Object.hasOwn(tipos,tipo) || !Object.hasOwn(situacoes,situacao)) throw Error('Filtros inválidos.');
  const competencia = params.get('competencia');
  const mapa = new Map();
  const campo = tipo === 'empresa' ? 'id_cliente' : 'id_tipo_documento';
  for (const l of linhas) {
    const chave = tipo === 'geral' ? 'geral' : l[campo];
    if (!mapa.has(chave)) mapa.set(chave,{nome: tipo === 'geral' ? '' : l[tipo],linhas:[]});
    mapa.get(chave).linhas.push(l);
  }
  const grupos = Array.from(mapa.values()).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
  const filtros = [
    params.has('empresa') ? linhas[0]?.empresa : 'Todas as empresas ativas',
    params.has('obrigacao') ? linhas[0]?.obrigacao : 'Todas as obrigações',
    'Situação: '+situacoes[situacao],
  ].join('   /   ');
  return {
    tipo, titulo:tipo==='geral'?'Relatório geral de documentos':'Documentos '+tipos[tipo].toLowerCase(), competencia:dataBR(competencia),
    nome:'Docorys-'+tipo+'-'+competencia, filtros, grupos,
    linhas:grupos.flatMap(g=>g.linhas), resumo:totais(linhas),
    emissao:agora.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'})+' (Brasília) · '+usuario,
  };
}
