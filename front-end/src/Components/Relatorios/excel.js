import { indicadores, colunas, totais } from './dados.js';

// Pacote ZIP sem compressão, com caminhos ASCII fixos e conteúdo UTF-8.
function zip(arquivos) {
  const utf8=new TextEncoder();
  const tabela=Array.from({length:256},(_,n)=>{
    for (let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0);
    return n;
  });
  const u16=n=>[n&255,(n>>>8)&255];
  const u32=n=>[...u16(n),...u16(n>>>16)];
  const partes=[],indice=[];
  let pos=0;
  for (const [nome,xml] of Object.entries(arquivos)) {
    const caminho=utf8.encode(nome), dados=utf8.encode(xml);
    let crc=-1;
    for (const b of dados) crc=tabela[(crc^b)&255]^(crc>>>8);
    const campos=[20,0,0,0,0,0,0,0,33,0,...u32(~crc),...u32(dados.length),...u32(dados.length),...u16(caminho.length),0,0];
    const inicio=new Uint8Array([80,75,3,4,...campos,...caminho]);
    partes.push(inicio,dados);
    indice.push(new Uint8Array([80,75,1,2,20,0,...campos,...new Uint8Array(10),...u32(pos),...caminho]));
    pos+=inicio.length+dados.length;
  }
  const n=u16(indice.length), tamanho=indice.reduce((s,a)=>s+a.length,0);
  const fim=new Uint8Array([80,75,5,6,0,0,0,0,...n,...n,...u32(tamanho),...u32(pos),0,0]);
  return new Blob([...partes,...indice,fim],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}

const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pacote='http://schemas.openxmlformats.org/package/2006/relationships';
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.';
const estilos='<styleSheet xmlns="'+ns+'">'+
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>'+
  '<fonts count="3">'+['163349','FFFFFF','17685D'].map((cor,i)=>
    '<font>'+(i?'<b/>':'')+'<sz val="'+(i===2?14:11)+'"/><color rgb="FF'+cor+'"/><name val="Calibri"/></font>').join('')+'</fonts>'+
  '<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+
  ['185E5B','E1F4EC','FFF0DC'].map(cor=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+cor+'"/><bgColor indexed="64"/></patternFill></fill>').join('')+'</fills>'+
  '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
  '<cellXfs count="7">'+[[0,0,0],[1,2,0],[2,0,0],[0,3,0],[0,4,0],[0,0,164],[0,0,10]].map(([font,fill,num])=>
    '<xf xfId="0" fontId="'+font+'" fillId="'+fill+'" borderId="0" numFmtId="'+num+'" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>').join('')+
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function texto(s) {
  return s.toWellFormed().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'')
    .replace(/_x[0-9a-f]{4}_/gi,v=>'_x005F_'+v.slice(1))
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}

function planilha(linhas,larguras,fixar,filtro=false) {
  const mesclas=[];
  const corpo=linhas.map(([dados,styles=[],altura=23],i)=>{
    const n=i+1;
    if (dados.length===1) mesclas.push('<mergeCell ref="A'+n+':'+String.fromCharCode(64+larguras.length)+n+'"/>');
    const celulas=dados.map((v,j)=>{
      const inicio='<c r="'+String.fromCharCode(65+j)+n+'" s="'+(styles[j]||0)+'"';
      if (typeof v==='number') return inicio+'><v>'+v+'</v></c>';
      // Texto literal para nomes, inclusive quando começam com =, +, - ou @.
      return inicio+' t="inlineStr"><is><t xml:space="preserve">'+texto(String(v))+'</t></is></c>';
    });
    return '<row r="'+n+'" ht="'+altura+'" customHeight="1">'+celulas.join('')+'</row>';
  }).join('');
  return '<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="'+fixar+'" topLeftCell="A'+(fixar+1)+'" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+
    larguras.map((l,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+l+'" customWidth="1"/>').join('')+
    '</cols><sheetData>'+corpo+'</sheetData>'+(filtro?'<autoFilter ref="A1:D'+linhas.length+'"/>':'')+
    (mesclas.length?'<mergeCells count="'+mesclas.length+'">'+mesclas.join('')+'</mergeCells>':'')+'</worksheet>';
}

export function excel(r) {
  const cabecalho=valores=>[valores,valores.map(()=>1),26];
  function subtotal(nome,[total,enviadas,pendentes]) {
    return [[nome,total,enviadas,pendentes,total?enviadas/total:0],[3,0,0,0,6],Math.max(24,Math.ceil(nome.length/34)*17)];
  }
  const resumo=[
    [['DOCORYS   /   '+r.titulo+'   /   '+r.competencia],[2],32],
    [[r.filtros],[],Math.max(30,Math.ceil(r.filtros.length/84)*19)],
    [['Emitido em '+r.emissao],[],34],
    cabecalho(['Resumo',...indicadores]),subtotal('Total',r.resumo),
  ];
  if (r.tipo!=='geral') {
    resumo.push(cabecalho([r.tipo==='empresa'?'Empresa':'Obrigação',...indicadores]));
    for (const grupo of r.grupos) resumo.push(subtotal(grupo.nome,totais(grupo.linhas)));
  }
  const detalhes=[cabecalho(colunas)];
  for (const l of r.linhas) {
    const dia=l.data?Date.parse(l.data+'T00:00:00Z')/86400000+25569:'';
    detalhes.push([[l.empresa,l.obrigacao,dia,l.enviada?'Enviada':'Pendente'],[0,0,5,l.enviada?3:4],
      Math.max(23,Math.ceil(l.empresa.length/40)*18,Math.ceil(l.obrigacao.length/28)*18)]);
  }
  const refs=(lista)=>'<Relationships xmlns="'+pacote+'">'+lista.map(([tipo,alvo],i)=>
    '<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+tipo+'" Target="'+alvo+'"/>').join('')+'</Relationships>';
  const tipos={'xl/workbook.xml':'sheet.main','xl/styles.xml':'styles','xl/worksheets/sheet1.xml':'worksheet','xl/worksheets/sheet2.xml':'worksheet'};
  return zip({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
      Object.entries(tipos).map(([nome,tipo])=>'<Override PartName="/'+nome+'" ContentType="'+mime+tipo+'+xml"/>').join('')+'</Types>',
    '_rels/.rels':refs([['officeDocument','xl/workbook.xml']]),
    'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Resumo" sheetId="1" r:id="rId1"/><sheet name="Documentos" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':refs([['worksheet','worksheets/sheet1.xml'],['worksheet','worksheets/sheet2.xml'],['styles','styles.xml']]),
    'xl/styles.xml':estilos,
    'xl/worksheets/sheet1.xml':planilha(resumo,[40,16,16,16,19],4),
    'xl/worksheets/sheet2.xml':planilha(detalhes,[48,36,19,18],1,true),
  });
}
