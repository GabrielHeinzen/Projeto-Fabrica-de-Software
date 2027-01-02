import { totais, indicadores, colunas, valores } from './dados.js';

// Prévia, impressão e PDF compartilham a mesma paginação em pontos A4.
const azul='#163349', verde='#18665e', cinza='#526976', ouro='#985313', claro='#e8f3f1';
const limpar = s => String(s).normalize('NFC').replace(/\s+/g,' ').trim();
function quebrar(valor, largura, tamanho, medir) {
  const linhas=[];
  let linha='';
  for (const palavra of limpar(valor).split(' ')) {
    if (linha && medir(linha+' '+palavra,tamanho)>largura) {
      linhas.push(linha);
      linha='';
    }
    if (linha) linha+=' ';
    if (medir(palavra,tamanho)<=largura) {
      linha+=palavra;
      continue;
    }
    for (const letra of palavra) {
      if (medir(linha+letra,tamanho)>largura) {
        linhas.push(linha);
        linha='';
      }
      linha+=letra;
    }
  }
  return [...linhas,linha];
}

export function paginar(r,medir) {
  const paginas=[];
  let p,y;
  const texto=(x,y,s,size=10,cor=azul,bold=false)=>p.push({x,y,s:limpar(s),size,cor,bold});
  const caixa=(x,y,w,h,cor)=>p.push({x,y,w,h,cor});
  const xs=[40,244,392,488];
  function nova() {
    p=[];
    paginas.push(p);
    caixa(32,27,17,17,verde);
    caixa(36,31,9,9,'#ffffff');
    caixa(36,35,5,5,verde);
    texto(56,40,'DOCORYS',12,verde,true);
    texto(443,40,'Competência  '+r.competencia,10,verde,true);
    texto(32,73,r.titulo,21,azul,true);
    y=94;
    for (const l of quebrar(r.filtros,515,10,medir)) { texto(32,y,l,10,cinza); y+=13; }
    if (paginas.length===1) {
      y+=6;
      r.resumo.forEach((v,i)=>{
        const x=32+i*134;
        caixa(x,y,129,51,i===2?'#fdf3e6':claro);
        texto(x+10,y+16,indicadores[i],9,cinza);
        texto(x+10,y+39,v,17,i===2?ouro:verde,true);
      });
      y+=66;
    }
    caixa(32,y,531,23,azul);
    colunas.forEach((v,i)=>texto(xs[i],y+15,v,9,'#ffffff',true));
    y+=23;
  }
  nova();
  for (const grupo of r.grupos) {
    const [total,enviadas,pendentes]=totais(grupo.linhas);
    const nome=quebrar(grupo.nome,475,11,medir);
    const altura=grupo.nome ? 27+nome.length*13 : 0;
    for (const [i,l] of grupo.linhas.entries()) {
      const dados=valores(l);
      const celulas=dados.slice(0,3).map((v,j)=>quebrar(v,xs[j+1]-xs[j]-15,10,medir));
      const h=14+Math.max(...celulas.map(c=>c.length))*13;
      const virar=y+h+(i===0?altura:0)>782;
      if (virar) nova();
      if (grupo.nome && (virar || !i)) {
        caixa(32,y,531,altura,claro);
        nome.forEach((v,k)=>texto(40,y+15+k*13,v,11,verde,true));
        texto(40,y+altura-8,'Total: '+total+'    /    Enviadas: '+enviadas+'    /    Pendentes: '+pendentes+(i?'    (continuação)':''),9,cinza);
        y+=altura;
      }
      if (i%2) caixa(32,y,531,h,'#f6f9fa');
      celulas.forEach((c,j)=>c.forEach((v,k)=>texto(xs[j],y+17+k*13,v)));
      caixa(482,y+5,69,17,l.enviada?'#e4f5ed':'#fff0dc');
      texto(490,y+17,dados[3],9,l.enviada?verde:ouro,true);
      y+=h;
      caixa(32,y-0.5,531,0.5,'#dce6e8');
    }
  }
  paginas.forEach((pagina,i)=>{
    p=pagina;
    caixa(32,793,531,1,'#dce6e8');
    quebrar('Emitido em '+r.emissao,410,9,medir).forEach((v,k)=>texto(32,810+k*11,v,9,cinza));
    texto(478,810,'Página '+(i+1)+' de '+paginas.length,9,verde,true);
  });
  return paginas;
}

// PDF 1.4 com texto vetorial. Codificação hexadecimal mantém comandos e dados separados.
function winAnsi(s) {
  const especiais='€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ';
  return Array.from(s,c=>{
    const n=c.codePointAt(0);
    const i=especiais.indexOf(c);
    return (n<256?n:i<0?63:128+i).toString(16).padStart(2,'0');
  }).join('');
}
function rgb(cor) {
  return cor.slice(1).match(/../g).map(c=>(parseInt(c,16)/255).toFixed(3)).join(' ')+' rg ';
}
export function pdf(paginas) {
  const objetos=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count '+paginas.length+' /Kids ['+paginas.map((_,i)=>(5+i*2)+' 0 R').join(' ')+'] >>',
    ...['Helvetica','Helvetica-Bold'].map(f=>'<< /Type /Font /Subtype /Type1 /BaseFont /'+f+' /Encoding /WinAnsiEncoding >>'),
  ];
  for (const pagina of paginas) {
    const stream=pagina.map(o=>rgb(o.cor)+(o.w ?
      [o.x,842-o.y-o.h,o.w,o.h,'re f'].join(' ') :
      'BT /F'+(o.bold?2:1)+' '+o.size+' Tf '+o.x+' '+(842-o.y)+' Td <'+winAnsi(o.s)+'> Tj ET'
    )).join('\n')+'\n';
    objetos.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(objetos.length+2)+' 0 R >>');
    objetos.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
  }
  let out='%PDF-1.4\n';
  const xref=['0000000000 65535 f '];
  objetos.forEach((v,i)=>{
    xref.push(String(out.length).padStart(10,'0')+' 00000 n ');
    out+=(i+1)+' 0 obj\n'+v+'\nendobj\n';
  });
  const pos=out.length;
  out+='xref\n0 '+xref.length+'\n'+xref.join('\n')+'\ntrailer\n<< /Size '+xref.length+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF';
  return new Blob([out],{type:'application/pdf'});
}
