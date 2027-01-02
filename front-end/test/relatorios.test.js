import test from 'node:test';
import assert from 'node:assert/strict';
import { montar } from '../src/Components/Relatorios/dados.js';
import { pdf, paginar } from '../src/Components/Relatorios/pdf.js';
import { excel } from '../src/Components/Relatorios/excel.js';

const linhas=[
  {id_cliente:1,empresa:'=Empresa & <Irmãos>',id_tipo_documento:1,obrigacao:'DIME',data:'2027-01-02',enviada:1},
  {id_cliente:1,empresa:'=Empresa & <Irmãos>',id_tipo_documento:2,obrigacao:'DCTF',data:null,enviada:0},
  {id_cliente:2,empresa:'São João',id_tipo_documento:1,obrigacao:'DIME',data:null,enviada:0},
];
const modelo=(tipo,itens=linhas)=>montar(itens,new URLSearchParams({competencia:'2027-01',tipo}),'Usuário');
test('os três agrupamentos mantêm totais e ordenam por obrigação',()=>{
  for(const tipo of ['geral','empresa','obrigacao']) {
    const r=modelo(tipo);
    assert.deepEqual(r.resumo,[3,1,2,'33,3%']);
    assert.equal(r.competencia,'01/2027');
    assert.equal(r.grupos.length,tipo==='geral'?1:2);
  }
  assert.equal(modelo('obrigacao').grupos[1].linhas.length,2);
  assert.equal(modelo('empresa').grupos[0].linhas.length,2);
});

test('paginação mantém cada pendência, repete cabeçalhos e indexa objetos do PDF',async()=>{
  const r=modelo('empresa',Array.from({length:112},(_,i)=>({...linhas[1],obrigacao:'Documento'+i+'x'.repeat(65)})));
  const paginas=paginar(r,(s,n)=>s.length*n*.6);
  assert.ok(paginas.length>2);
  assert.equal(paginas.flat().filter(o=>o.s==='Pendente').length,112);
  for(const p of paginas) {
    assert.ok(p.some(o=>o.s==='Situação'));
    assert.ok(p.every(o=>o.y<842));
  }
  const conteudo=await pdf(paginas).text();
  assert.equal(conteudo.match(/\/Type \/Page /g).length,paginas.length);
  const pos=Number(conteudo.match(/startxref\n(\d+)/)[1]);
  assert.ok(conteudo.slice(pos).startsWith('xref'));
  const refs=[...conteudo.matchAll(/(\d{10}) 00000 n /g)];
  refs.forEach((m,i)=>assert.ok(conteudo.slice(Number(m[1])).startsWith((i+1)+' 0 obj')));
});

test('planilha inclui filtros, data numérica, caracteres escapados e texto literal',async()=>{
  const xml=await excel(modelo('obrigacao')).text();
  assert.match(xml,/name="Documentos"/);
  assert.match(xml,/autoFilter ref="A1:D4"/);
  assert.match(xml,/=Empresa &amp; &lt;Irmãos&gt;/);
  assert.doesNotMatch(xml,/<f>/);
  assert.ok(xml.includes('<v>'+(Date.UTC(2027,0,2)/86400000+25569)+'</v>'));
});
