'use strict';
/* ---------- ponte com o Android (ou navegador, para teste) ---------- */
const N=window.Nativo, $=s=>document.querySelector(s);
const guarda={get:k=>{try{return N?N.ler(k):localStorage.getItem(k)||''}catch(e){return ''}},set:(k,v)=>{try{N?N.gravar(k,v):localStorage.setItem(k,v)}catch(e){}}};
const espera={};let nCh=0;
window.respostaNativa=(id,ok,txt)=>{const f=espera[id];delete espera[id];if(f)ok?f[0](txt):f[1](new Error(txt))};
function http(url,corpo){
  if(N)return new Promise((a,b)=>{const id=String(++nCh);espera[id]=[a,b];N.enviar(id,url,corpo)});
  return fetch(url,{method:'POST',body:corpo}).then(r=>r.text());
}
/* ---------- estado ---------- */
const le=(k,d)=>{try{return JSON.parse(guarda.get(k))||d}catch(e){return d}};
/* a planilha chama o último mês só de "Dezembro"; aqui ele ganha o ano, para não confundir com o primeiro */
const comAno=d=>{for(const x of d.meses)if(x.nome==='Dezembro')x.nome='Dezembro 2027';for(const x of d.lanc)if(x.mes==='Dezembro')x.mes='Dezembro 2027';return d};
let link=guarda.get('link'), dados=(d=>d&&d.versao===2?comAno(d):null)(le('dados',null)), fila=le('fila',[]);
let tela='mes', mes=0, filtro='', F=null, X=null, erro='', ocupado=false, catTudo=false, fatia='', selC='', nova=false;
const salvaFila=()=>guarda.set('fila',JSON.stringify(fila));
/* ---------- utilidades ---------- */
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const brl=v=>(v<-.004?'-':'')+'R$ '+Math.abs(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const curto=v=>Math.abs(v)>=1000?(v/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+' mil':Math.round(v).toLocaleString('pt-BR');
const p2=n=>String(n).padStart(2,'0'), isoD=d=>d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate());
const hoje=()=>isoD(new Date()), dm=s=>/^\d{4}-/.test(s)?s.slice(8,10)+'/'+s.slice(5,7):s;
const dma=s=>/^\d{4}-/.test(s)?dm(s)+'/'+s.slice(0,4):s;
const cor=q=>q===dados.pessoas[0]?'var(--uva)':q===dados.pessoas[1]?'var(--rosa)':'var(--casal)';
const abrev=n=>n.slice(0,3)+(/20\d\d$/.test(n)?'/'+n.slice(-2):'');
const semC=n=>n.replace(/^Cartão /,'');
const novoId=()=>'a'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const cartao=n=>dados.cartoes.find(c=>c.nome===n);
/* mesma regra da planilha: compra a partir do dia do fechamento cai na fatura seguinte */
function pagaEm(i){const c=cartao(i.onde);if(!c||i.tipo!=='Gasto'||i.cat==='Cartão de crédito')return i.data;
  const [a,m,d]=i.data.split('-').map(Number);return isoD(new Date(a,m-1+(d>=c.fecha?1:0)+(c.vence<=c.fecha?1:0),c.vence))}
function mesDe(s){const k=dados.meses.findIndex(m=>s>=m.ini&&s<=m.fim);return k}
function somaMes(s,k){const [a,m,d]=s.split('-').map(Number);return isoD(new Date(a,m-1+k,Math.min(d,new Date(a,m+k,0).getDate())))}
function mesHoje(){const k=mesDe(hoje());return k<0?(hoje()<dados.meses[0].ini?0:dados.meses.length-1):k}
/* lista com o que ainda está na fila já aplicado */
function lista(){let l=dados.lanc.map(x=>({...x}));
  for(const o of fila){
    if(o.op==='add')for(const i of o.itens)if(!l.some(x=>x.id===i.id))l.push({...i,novo:1});
    if(o.op==='editar')l=l.map(x=>x.id===o.item.id?{...x,...o.item,novo:1}:x);
    if(o.op==='apagar')l=l.filter(x=>!o.ids.includes(x.id));
    if(o.op==='status')l.forEach(x=>{if(o.ids.includes(x.id))x.status=o.status});
  }
  l.forEach(x=>{if(x.novo){x.paga=pagaEm(x);const k=mesDe(x.paga);x.mes=k<0?'Fora do período':dados.meses[k].nome}});return l}
function toast(t){const e=$('#toast');e.textContent=t;e.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>e.style.display='none',3200)}
/* ---------- sincronizar ---------- */
function recebe(txt){let r;try{r=JSON.parse(txt)}catch(e){throw Object.assign(new Error('O link respondeu algo que não é da planilha. Confira se ele termina em /exec e se o acesso está como "Qualquer pessoa".'),{link:1})}
  if(r.ok&&r.versao!==2)throw Object.assign(new Error('A planilha ainda está com o código antigo. Cole nela o codigo-da-planilha.txt novo e publique como "Nova versão". O link continua o mesmo.'),{link:1});
  if(!r.ok)throw Object.assign(new Error(r.erro||'A planilha recusou o pedido.'),{recusa:1});return r}
const chama=o=>http(link,JSON.stringify(o)).then(recebe);
async function sinc(){
  if(ocupado||!link)return;ocupado=true;erro='';pinta();
  try{do{ // repete se alguém lançou enquanto os dados chegavam
    let r=null;
    while(fila.length){const o=fila[0];
      try{if(o.troca)await confereTroca(o);r=await chama(o)}catch(e){if(!e.recusa)throw e;
        if(/ocupad|lock|tempo|timeout|senha/i.test(e.message))throw e;
        fila.shift();if(o.par)fila=fila.filter(x=>x.par!==o.par);salvaFila();erro='Não entrou na planilha: '+e.message;continue}
      fila.shift();salvaFila();guardaDados(r)}
    if(!r||erro)guardaDados(await chama({op:'ler'}));
  }while(fila.length)}catch(e){erro=e.link||e.recusa?e.message:fila.length?'':'Sem conexão. Mostrando os últimos dados.'}
  ocupado=false;pinta();
}
/* antes de trocar vários lançamentos: os antigos ainda estão todos na planilha? (se os novos já entraram, é só um reenvio) */
async function confereTroca(o){const ids=new Set((await chama({op:'ler'})).lanc.map(x=>x.id));
  if(!o.itens.every(i=>ids.has(i.id))&&!o.troca.every(i=>ids.has(i)))throw Object.assign(new Error('esse lançamento foi mudado no outro celular. Confira e edite de novo.'),{recusa:1})}
function guardaDados(r){dados=comAno(r);guarda.set('dados',JSON.stringify(r))}
function manda(o){fila.push(o);salvaFila();pinta();sinc()}
/* ---------- desenho ---------- */
const ico={esq:'<path d="M15 5l-7 7 7 7"/>',dir:'<path d="M9 5l7 7-7 7"/>',baixo:'<path d="M6 9l6 6 6-6"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',mais:'<path d="M12 5v14M5 12h14"/>',ok:'<path d="M5 12l5 5 9-10"/>',lapis:'<path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5"/>',mes:'<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8 3v4M16 3v4"/>',cx:'<path d="M4 10h16v10H4zM4 10l3-5h10l3 5M10 14h4"/>',gr:'<circle cx="12" cy="12" r="8.5"/><path d="M12 12V3.5M12 12l7 5"/>',aj:'<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.6"/><circle cx="8" cy="16" r="2.6"/>',sinc:'<path d="M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5"/>'};
const svg=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${ico[n]}</svg>`;
const topo=(t,sub)=>`<header class="top"><span class="ic"></span><div class="meio"><h1>${t}</h1><small>${sub}</small></div><button class="ic" data-a="sinc" aria-label="Atualizar">${svg('sinc')}</button></header>`;
const topoMes=()=>{const m=dados.meses[mes];return `<header class="top"><button class="ic" data-a="mes" data-v="-1" aria-label="Mês anterior" ${mes?'':'disabled'}>${svg('esq')}</button><button class="meio" data-a="sel" data-v="mes" aria-label="Escolher o mês: ${esc(m.nome)}"><h1>${esc(m.nome)}<i class="set">${svg('baixo')}</i></h1><small>${dm(m.ini)} a ${dm(m.fim)}</small></button><button class="ic" data-a="mes" data-v="1" aria-label="Próximo mês" ${mes<dados.meses.length-1?'':'disabled'}>${svg('dir')}</button></header>`};
/* bloco: cada assunto num quadro, com título em faixa */
const bloco=(t,corpo,dir='')=>`<section class="pn"><header><h2>${t}</h2>${dir}</header>${corpo}</section>`;
/* dinheiro que entra é verde, que sai é vermelho; saldos e zeros ficam na cor do texto */
const corV=v=>v>.004?'vd':v<-.004?'rs':'';
const linha=(a,b,c='')=>`<div class="lin ${c}"><span>${a}</span><span class="r">${b}</span></div>`;
const selb=(id,rot,val,cl='')=>`<button type="button" class="cp selb ${cl}" data-a="sel" data-v="${id}"><span>${rot}</span><b class="${val?'':'vz'}">${esc(val||'Escolher')}</b>${svg('baixo')}</button>`;
function aviso(){if(erro)return `<div class="aviso ruim"><span>${esc(erro)}</span><button data-a="sinc">Tentar de novo</button></div>`;
  if(ocupado)return `<div class="aviso">${fila.length?'Enviando para a planilha…':'Atualizando…'}</div>`;
  if(nova&&!fila.length)return `<div class="aviso nova"><span>Chegou uma versão nova do app.</span><button data-a="renova">Usar agora</button></div>`;
  if(fila.length)return `<div class="aviso"><span>Sem conexão. ${fila.length} ${fila.length>1?'mudanças esperando':'mudança esperando'} para entrar na planilha.</span><button data-a="sinc">Enviar</button></div>`;return ''}
function pinta(){
  if(!N&&!window.TESTE){$('#app').innerHTML='<div class="ini"><h1>myHome</h1><p>Estas são as telas do app myHome. Elas funcionam só dentro do app instalado no celular.</p></div>';return}
  if(!link||!dados){$('#app').innerHTML=conectar();return}
  const s=$('main')?.scrollTop||0,t=pinta.t===tela+mes;pinta.t=tela+mes;
  $('#app').innerHTML={mes:vMes,cx:vCx,gr:vGr,aj:vAj}[tela]()+`<nav>${[['mes','Mês'],['cx','Caixinha'],0,['gr','Gráficos'],['aj','Ajustes']].map(b=>b?`<button data-a="tela" data-v="${b[0]}" class="${tela===b[0]?'on':''}">${svg(b[0])}${b[1]}</button>`:`<button class="mais" data-a="novo" aria-label="Lançar">${svg('mais')}</button>`).join('')}</nav>`;
  if(t)$('main').scrollTop=s;
}
function conectar(){return `<div class="ini"><h1>myHome</h1><p>Cole o link do app da Web que o Google mostrou quando você publicou o script da planilha. Ele termina em <b>/exec</b>.</p>
<label class="cp"><span>Link da planilha</span><input id="link" type="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(link)}"></label>
${erro?`<p class="neg">${esc(erro)}</p>`:''}<button class="bt" data-a="ligar" ${ocupado?'disabled':''}>${ocupado?'Conectando… pode levar um minuto':'Conectar'}</button>
<p class="soft peq">O passo a passo está no arquivo LEIA-ME que veio junto com o app.</p></div>`}

const cxNomes=()=>dados.caixinhas.map(c=>c.nome);
/* limites do mês por categoria, como o Mercado: tudo que é lançado na categoria desconta */
function limites(k){const m=dados.meses[k],g={};
  for(const f of dados.fixos)if(f.tipo==='Orçamento'&&f.desde<=m.fim&&f.ate>=m.ini)(g[f.cat]??={desc:f.desc,cat:f.cat,lim:0,usou:0}).lim+=f.valor;
  for(const x of lista())if(x.tipo==='Gasto'&&x.mes===m.nome&&g[x.cat])g[x.cat].usou+=x.valor;
  return Object.values(g)}
const quemE=q=>dados.pessoas.slice(0,2).includes(q)?q:dados.pessoas[2]||'Casal';
function gastar(m,ls){return `<div class="gst">${[0,1].map(i=>{const p=dados.pessoas[i],g=m['gastou'+(i+1)],v=m['pode'+(i+1)],pc=m.cota>0?Math.min(100,g/m.cota*100):g>0?100:0,pas=g-m.cota;
  return `<div><span class="nome"><i style="background:${cor(p)}"></i>${esc(p)}</span><b>${brl(v)}</b><div class="bar"><i style="width:${pc}%;background:${cor(p)}"></i></div><small class="soft">Já usou ${brl(g)}<br>Cota: ${brl(m.cota)}</small>${pas>.004?`<small class="neg">Passou ${brl(pas)}</small>`:''}</div>`}).join('')}${ls.map(o=>{const r=o.lim-o.usou;return `<div class="cheio"><span class="nome"><i style="background:var(--casal)"></i>${esc(o.desc)}</span><b>${brl(Math.max(0,r))}</b><div class="bar"><i style="width:${o.lim>0?Math.min(100,o.usou/o.lim*100):o.usou>0?100:0}%;background:var(--casal)"></i></div><small class="soft">Já usou ${brl(o.usou)}<br>Limite: ${brl(o.lim)}</small>${r<-.004?`<small class="neg">Passou ${brl(-r)}</small>`:''}</div>`}).join('')}</div>`}
const FILT={'':'Tudo',e:'Só entradas',s:'Só saídas',c:'Só caixinha'}, nomeF=v=>FILT[v]||(v.startsWith('q:')?'Gastos: '+v.slice(2):v);
function vMes(){const m=dados.meses[mes],todos=lista().filter(l=>l.mes===m.nome),ent=x=>x.tipo==='Entrada',cxx=x=>/caixinha$/.test(x.tipo);
  const pes=filtro.startsWith('q:')?filtro.slice(2):'',lims=limites(mes),fixM=dados.fixos.filter(f=>f.tipo==='Fixo'&&f.desde<=m.fim&&f.ate>=m.ini).sort((a,b)=>a.dia-b.dia);
  const somaP=p=>[...todos.filter(x=>x.tipo==='Gasto'),...fixM].reduce((s,x)=>quemE(x.quem)===p?s+x.valor:s,0),ps=[...dados.pessoas.slice(0,2),quemE('')];
  const l=todos.filter(x=>!filtro||(pes?x.tipo==='Gasto'&&quemE(x.quem)===pes:filtro==='e'?ent(x):filtro==='s'?x.tipo==='Gasto':filtro==='c'?cxx(x):x.onde===filtro)).sort((a,b)=>a.paga<b.paga?-1:a.paga>b.paga?1:0);
  let d='',h='';for(const x of l){if(x.paga!==d){d=x.paga;h+=`<div class="dia">${x.paga===hoje()?'Hoje, ':''}${dm(x.paga)}</div>`}h+=item(x)}
  const au=!filtro||filtro==='c'?[['Guardado na caixinha',m.plano,'− ','rs'],['Tirado da caixinha',m.auto,'+ ','vd']].filter(a=>a[1]>.004):[];
  if(au.length)h+=`<div class="dia">Automático</div>`+au.map(a=>`<button class="lin ${a[3]}" data-a="tela" data-v="cx"><span>${a[0]}</span><span class="r">${a[2]}${brl(a[1])} <u>Ver</u></span></button>`).join('');
  const linF=(f,s,c)=>`<button class="lin ${c}" data-a="fixo" data-v="${esc(f.desc)}"><span>${esc(f.desc)}<small class="soft">dia ${f.dia}</small></span><span class="r">${s}${brl(f.valor)} <u>Mudar</u></span></button>`,fxP=fixM.filter(f=>quemE(f.quem)===pes);
  if(pes&&fxP.length)h+=`<div class="dia">Gastos fixos</div>`+fxP.map(f=>linF(f,'− ','rs')).join('');
  const fora=lista().filter(x=>!dados.meses.some(k=>k.nome===x.mes));
  const sai=[['Faturas dos cartões',m.cartoes],['Gastos fixos',m.fixos],[(lims.length===1?lims[0].desc:'Limites')+', a gastar',m.orc],['Outros gastos',m.outros],['Gastos pessoais, a gastar',m.pessoais],['Guardado na caixinha',m.pos]].filter(p=>p[1]>.004);
  return topoMes()+aviso()+`<main>
  ${bloco('Ainda dá para gastar',gastar(m,lims))}
  ${bloco('Resumo do mês',`${Math.abs(m.veio)>.004?linha('Veio do mês anterior',(m.veio>0?'+ ':'− ')+brl(Math.abs(m.veio)),corV(m.veio)):''}${linha('Entradas','+ '+brl(m.entrou),'vd')}${m.tirou>.004?linha('Tirado da caixinha','+ '+brl(m.tirou),'vd'):''}${sai.map(p=>linha(p[0],'− '+brl(p[1]),'rs')).join('')}${linha('Fica na conta',`<span class="${m.fica<0?'neg':''}">${brl(m.fica)}</span>`,'tot')}`,'<button class="lk" data-a="irlanc">Editar ou apagar</button>')}
  ${bloco('Gastos de cada um',ps.map(p=>`<button class="lin ${pes===p?'marc':''}" data-a="filtro" data-v="q:${esc(p)}"><span class="nome"><i style="background:${cor(p)}"></i>${esc(p)}</span><span class="r">${brl(somaP(p))} <u>Ver</u></span></button>`).join('')+linha('Total',brl(ps.reduce((t,p)=>t+somaP(p),0)),'tot'))}
  <div id="lancs"></div>${bloco('Lançamentos',`<div class="filt">${selb('filtro','Mostrar',nomeF(filtro))}</div>${h||'<p class="nota">Nada aqui.</p>'}`)}
  ${fixM.length&&!pes?bloco('Gastos fixos do mês',fixM.map(f=>linF(f,'','')).join('')):''}
  ${fora.length?bloco('Fora das contas',`<p class="nota">Data inválida ou fora de dez/26 a dez/27.</p>${fora.map(item).join('')}`):''}</main>`}
function item(x){const e=x.tipo==='Entrada',t=x.tipo==='Tirar da caixinha',c=x.tipo==='Guardar na caixinha',on=x.onde==='Conta'?'':semC(x.onde);
  const sub=[c||t?(c?'Para ':'De ')+(on||dados.caixinhas[0]?.nome||'Caixinha'):x.cat,c||t?'':on,x.parcela,x.novo?'enviando':''].filter(Boolean).map(esc).join(', ');
  return `<div class="it"><span class="q" style="background:${cor(x.quem)}"></span><button class="m" data-a="abre" data-v="${esc(x.id)}"><div><span>${esc(x.desc||x.cat)}</span><small>${sub}</small></div></button>
  <div class="dr"><div class="eb"><button data-a="abre" data-v="${esc(x.id)}" aria-label="Editar: ${esc(x.desc||x.cat)}">${svg('lapis')}</button><button class="ap" data-a="apaga" data-v="${esc(x.id)}" aria-label="Apagar: ${esc(x.desc||x.cat)}">${svg('x')}</button></div><span class="r ${e||t?'vd':'rs'}">${e||t?'+ ':'− '}${brl(x.valor)}</span></div></div>`}

/* ---------- caixinhas ---------- */
const serieCx=n=>dados.fixos.filter(f=>f.tipo==='Caixinha'&&f.desc===n).sort((a,b)=>a.desde<b.desde?-1:1);
const noMes=(s,k)=>s.find(f=>f.desde<=dados.meses[k].fim&&f.ate>=dados.meses[k].ini);
function historia(s){if(!s.length)return '';return s.map(f=>{const a=mesDe(f.desde),b=mesDe(f.ate);return `${brl(f.valor)} de ${abrev(dados.meses[Math.max(a,0)].nome)} a ${b<0?'Dez/27':abrev(dados.meses[b].nome)}`}).join('; ')}
function vCx(){const M=dados.meses,m=M[mes],cs=dados.caixinhas,varias=cs.length>1;if(selC&&!cs.some(c=>c.nome===selC))selC='';
  const cc=cs.find(c=>c.nome===selC),V=M.map((x,i)=>cc?{pos:cc.meses[i].pos,tirou:cc.meses[i].lanc+cc.meses[i].auto,ficou:cc.meses[i].ficou}:x);
  const W=340,H=170,mx=Math.max(1,...V.map(x=>Math.max(x.pos,x.tirou))),b=W/M.length,mei=H/2,es=(H/2-8)/mx,tp=V.reduce((s,x)=>s+x.pos,0),tt=V.reduce((s,x)=>s+x.tirou,0);
  const um=c=>{const k=c.meses[mes],ant=mes?c.meses[mes-1].ficou:c.inicial,f=noMes(serieCx(c.nome),mes);
    return bloco(esc(c.nome),`${linha('Tinha',brl(ant))}${linha('Colocamos','+ '+brl(k.pos),'vd')}${linha('Tiramos'+(k.auto>.004?`<small class="soft">${k.lanc>.004?brl(k.auto)+' ':''}automático</small>`:''),'− '+brl(k.lanc+k.auto),'rs')}${linha('Ficou',brl(k.ficou),'tot')}
    <button class="lin acao" data-a="cxvalor" data-v="${esc(c.nome)}"><span>Guardar todo mês</span><span class="r"><b>${brl(f?.valor||0)}</b> <u>Mudar</u></span></button>
    <div class="dois pad"><button class="bt verde" data-a="cxnovo" data-v="Guardar na caixinha|${esc(c.nome)}">Guardar</button><button class="bt rosa" data-a="cxnovo" data-v="Tirar da caixinha|${esc(c.nome)}">Tirar</button></div>`,`<button class="lk" data-a="cxed" data-v="${esc(c.nome)}">Editar</button>`)};
  return topoMes()+aviso()+`<main>${varias?bloco('Todas as caixinhas',cs.map(c=>linha(esc(c.nome),brl(c.meses[mes].ficou))).join('')+linha('Total',brl(m.ficou),'tot')):''}${cs.map(um).join('')}
  ${cs.length<6?'<button class="bt sec" data-a="cxed" data-v="" style="margin-top:16px">Criar outra caixinha</button>':''}
  ${bloco('Mês a mês',`${varias?`<div class="filt">${selb('cx','Caixinha',selC||'Todas')}</div>`:''}<div class="pad"><div class="leg"><span><i style="background:#15A249"></i>Colocamos (para cima)</span><span><i style="background:var(--erro)"></i>Tiramos (para baixo)</span></div>
  <svg class="g" viewBox="0 0 ${W} ${H+18}" role="img" aria-label="Quanto colocamos e tiramos em cada mês">${V.map((x,i)=>{const X=i*b+3,w=b-6,u=x.pos*es,q=x.tirou*es;return `<g data-a="irmes" data-v="${i}"><rect x="${i*b}" y="0" width="${b}" height="${H+18}" rx="6" fill="${i===mes?'#EADDFB':'transparent'}"/>${u>0?`<path d="M${X} ${mei-1}v${-Math.max(u-4,0)}q0-4 4-4h${w-8}q4 0 4 4v${Math.max(u-4,0)}z" fill="#15A249"/>`:''}${q>0?`<path d="M${X} ${mei+1}v${Math.max(q-4,0)}q0 4 4 4h${w-8}q4 0 4-4v${-Math.max(q-4,0)}z" fill="var(--erro)"/>`:''}<text x="${i*b+b/2}" y="${H+13}" text-anchor="middle">${M[i].nome.slice(0,3)}</text></g>`}).join('')}<path d="M0 ${mei}H${W}" stroke="#B9A6D3"/></svg></div>
  <table><tr><th>Mês</th><th>Colocamos</th><th>Tiramos</th><th>Ficou</th></tr>${V.map((x,i)=>`<tr class="${i===mes?'on':''}" data-a="irmes" data-v="${i}"><td>${abrev(M[i].nome)}</td><td class="${corV(x.pos)}">${n2(x.pos)}</td><td class="${corV(-x.tirou)}">${n2(x.tirou)}</td><td>${n2(x.ficou)}</td></tr>`).join('')}<tr class="tt"><td>Total</td><td class="${corV(tp)}">${n2(tp)}</td><td class="${corV(-tt)}">${n2(tt)}</td><td></td></tr></table>`)}</main>`}
const n2=v=>(v<-.004?'−':'')+brl(Math.abs(v)).slice(3);

/* ---------- gráficos ---------- */
const CORES=['#7D21CE','#1D8FC4','#15A249','#F0A202','#DB2777','#0B6E66','#8B5E3C','#2743B5','#E4572E','#B583EC','#8A93A6','#43285F'];
function vGr(){const M=dados.meses,cs=dados.categorias.map((c,i)=>({n:c.nome,c:CORES[i]||'#C9C2D3',v:catTudo?c.valores.reduce((a,b)=>a+b,0):c.valores[mes]})).filter(c=>c.v>.004).sort((a,b)=>b.v-a.v),t=cs.reduce((s,c)=>s+c.v,0);
  if(!cs.some(c=>c.n===fatia))fatia='';
  let a=-Math.PI/2;const P=(r,g)=>`${(150+r*Math.cos(g)).toFixed(2)} ${(150+r*Math.sin(g)).toFixed(2)}`;
  const fs=cs.map(c=>{const w=c.v/t*2*Math.PI,i=a,f=a+w,mm=i+w/2;a=f;const on=fatia===c.n,R=on?146:136,pc=c.v/t;
    return {p:`<g data-a="fatia" data-v="${esc(c.n)}" role="button" aria-label="${esc(c.n)}: ${brl(c.v)}" ${fatia&&!on?'opacity=".45"':''}>${cs.length===1?`<circle cx="150" cy="150" r="${R}" fill="${c.c}"/>`:`<path d="M150 150L${P(R,i)}A${R} ${R} 0 ${w>Math.PI?1:0} 1 ${P(R,f)}Z" fill="${c.c}" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>`}</g>`,
      l:pc>=.05?`<text x="${150+92*Math.cos(mm)}" y="${150+92*Math.sin(mm)+5}" text-anchor="middle" class="pc" ${c.c==='#F0A202'||c.c==='#B583EC'?'style="fill:#2A1545"':''}>${Math.round(pc*100)}%</text>`:''}});
  const f=cs.find(c=>c.n===fatia);
  return topo('Gráficos','')+aviso()+`<main>
  ${bloco('Tudo o que a gente gasta',`<div class="filt">${selb('pizza','Mês',catTudo?'Período todo':M[mes].nome)}</div>${cs.length?`<div class="pad" style="text-align:center"><b class="gd">${brl(f?f.v:t)}</b><small class="soft">${f?esc(f.n)+', '+(f.v/t*100).toLocaleString('pt-BR',{maximumFractionDigits:1})+'% do total':'Total'}</small>
  <svg class="g pz" viewBox="0 0 300 300" role="img" aria-label="Pizza dos gastos por categoria">${fs.map(x=>x.p).join('')}<g pointer-events="none">${fs.map(x=>x.l).join('')}</g></svg></div>
  ${cs.map(c=>`<button class="lin ${fatia===c.n?'marc':''}" data-a="fatia" data-v="${esc(c.n)}"><span class="nome"><i style="background:${c.c}"></i>${esc(c.n)}</span><span class="r">${brl(c.v)} <small class="soft pct">${c.v/t<.01?'<1':Math.round(c.v/t*100)}%</small></span></button>`).join('')}${linha('Total',brl(t),'tot')}`:'<p class="nota">Sem gastos neste mês.</p>'}`)}
  ${bloco('Entradas e gastos',`<table><tr><th>Mês</th><th>Entradas</th><th>Gastos</th><th>Diferença</th></tr>${M.map((m,i)=>`<tr class="${i===mes&&!catTudo?'on':''}"><td>${abrev(m.nome)}</td><td class="${corV(m.entrou)}">${n2(m.entrou)}</td><td class="${corV(-m.gastos)}">${n2(m.gastos)}</td><td class="${corV(m.entrou-m.gastos)}">${n2(m.entrou-m.gastos)}</td></tr>`).join('')}</table>`)}
  ${bloco('Faturas por cartão',`<div style="overflow-x:auto"><table style="min-width:${90+dados.cartoes.length*92}px"><tr><th>Mês</th>${dados.cartoes.map(c=>`<th>${esc(semC(c.nome))}</th>`).join('')}</tr>${M.map((m,i)=>`<tr class="${i===mes&&!catTudo?'on':''}"><td>${abrev(m.nome)}</td>${dados.cartoes.map(c=>`<td>${n2(c.faturas[i])}</td>`).join('')}</tr>`).join('')}</table></div>`)}</main>`}

/* ---------- ajustes ---------- */
/* o código novo da planilha aceita mudar nomes, cartões, tipos e saldo */
const novoScript=()=>dados.script>=3, LT={pessoa:['Mudar nome'],gasto:['Tipo de gasto','Tipos de gasto'],entrada:['Tipo de entrada','Tipos de entrada']};
const tiposDe=t=>t==='entrada'?dados.entradas:dados.categorias.map(c=>c.nome).filter(c=>c!=='Gastos pessoais'&&c!=='Cartão de crédito');
const emUso=(l,n)=>lista().some(x=>l==='cartao'?x.tipo==='Gasto'&&x.onde===n:x.cat===n&&(x.tipo==='Entrada')===(l==='entrada'))||l==='gasto'&&dados.fixos.some(f=>f.cat===n);
function series(){const g={};dados.fixos.filter(f=>f.tipo!=='Caixinha').forEach(f=>(g[f.desc]??=[]).push(f));Object.values(g).forEach(s=>s.sort((a,b)=>a.desde<b.desde?-1:1));return g}
function vAj(){const gs=Object.entries(series()),k0=mesHoje(),ehL=([,s])=>s.at(-1).tipo==='Orçamento';
  const lin1=([n,s])=>{const a=noMes(s,k0)||s.find(f=>f.desde>dados.meses[k0].fim)||s.at(-1),px=s.filter(f=>f.desde>a.desde);
    return `<button class="lin" data-a="fixo" data-v="${esc(n)}"><span>${esc(n)}<small class="soft">${a.tipo==='Orçamento'?'do casal':`dia ${a.dia}, ${esc(a.cat)}`}</small>${px.map(p=>`<small class="muda">${esc(dados.meses[Math.max(0,mesDe(p.desde))].nome)}: ${brl(p.valor)}</small>`).join('')}</span><span class="r">${brl(a.valor)}</span></button>`};
  return topo('Ajustes',dados.quando?'atualizado '+new Date(dados.quando).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'')+aviso()+`<main>
  ${bloco('Limites do mês',`<button class="lin" data-a="aj" data-v="teto"><span>Gastos pessoais<small class="soft">para cada um</small></span><span class="r">${brl(dados.teto)}</span></button>${gs.filter(ehL).map(lin1).join('')}`)}
  ${bloco('Gastos fixos',`${gs.filter(x=>!ehL(x)).map(lin1).join('')}<button class="lin acao" data-a="fixo" data-v=""><u>Adicionar gasto fixo</u></button>`)}
  ${novoScript()?bloco('Pessoas',dados.pessoas.slice(0,2).map(p=>`<button class="lin" data-a="nome" data-v="pessoa|${esc(p)}"><span class="nome"><i style="background:${cor(p)}"></i>${esc(p)}</span><span class="r"><u>Mudar</u></span></button>`).join('')):''}
  ${bloco('Cartões',dados.cartoes.map((c,i)=>`<button class="lin" data-a="cart" data-v="${i}"><span class="nome"><i style="background:${cor(c.quem)}"></i>${esc(semC(c.nome))}</span><span class="soft">fecha ${c.fecha}, vence ${c.vence}</span></button>`).join('')+(novoScript()?'<button class="lin acao" data-a="cart" data-v=""><u>Adicionar cartão</u></button>':''))}
  ${novoScript()?bloco('Tipos',['gasto','entrada'].map(t=>`<button class="lin" data-a="sel" data-v="t${t}"><span>${LT[t][1]}</span><span class="r">${tiposDe(t).length} <u>Ver</u></span></button>`).join(''))+bloco('Conta',`<button class="lin" data-a="saldo"><span>Saldo em ${dma(dados.meses[0].ini)}</span><span class="r">${brl(dados.saldo)}</span></button>`):bloco('Código da planilha','<p class="nota">Cole o código novo na planilha para mudar nomes, cartões, tipos e saldo por aqui.</p>')}
  ${bloco('Conexão',`<div class="dois pad"><button class="bt sec" data-a="partilha">Enviar link</button><button class="bt sec" data-a="trocar">Trocar link</button></div>`)}<p class="peq soft" style="text-align:center;margin-top:16px">myHome, telas versão ${N&&N.versao?N.versao():'de teste'}</p></main>`}

/* ---------- lançar ---------- */
/* parcelas da mesma compra, em ordem. As do app têm o mesmo começo de ID; as digitadas na planilha, o mesmo nome e total de parcelas */
const rotP=x=>String(x.parcela||'').match(/^(\d+)\/(\d+)$/), numP=x=>+(rotP(x)?.[1]||x.id.match(/-(\d+)$/)?.[1]||1), baseP=x=>x.id.match(/^(a.+)-\d+$/)?.[1];
function grupo(x){const b=baseP(x),r=rotP(x);if(!b&&!r)return [];
  const l=lista().filter(y=>b?baseP(y)===b:!baseP(y)&&rotP(y)?.[2]===r[2]&&['tipo','desc','onde','quem'].every(k=>y[k]===x[k])).sort((a,c)=>numP(a)-numP(c));
  return l.length>1&&new Set(l.map(numP)).size===l.length?l:[]}
/* o mesmo lançamento nos meses seguintes (salário, bolsa): tudo igual menos valor e data, e no máximo um por mês */
function proximos(x){const so=y=>!y.parcela&&!baseP(y),mm=y=>y.data.slice(0,7);if(!so(x))return [];
  const l=lista().filter(y=>y.id!==x.id&&so(y)&&['tipo','desc','cat','quem','onde'].every(k=>y[k]===x[k])&&y.data>x.data),ms=new Set([x,...l].map(mm));
  return ms.size===l.length+1?l:[]}
/* muda x e os próximos: só os campos mexidos; se a data mudou, vai o novo dia em cada mês */
function mudaProximos(x,it,l){const C=['tipo','desc','cat','quem','onde','valor'],m=C.filter(k=>it[k]!==x[k]),[a,b,d]=it.data.split('-').map(Number),[a0,b0]=x.data.split('-').map(Number),dif=(a-a0)*12+b-b0,par=novoId();
  const dia=y=>{if(it.data===x.data)return y.data;const [p,q]=somaMes(y.data.slice(0,8)+'01',dif).split('-').map(Number);return isoD(new Date(p,q-1,Math.min(d,new Date(p,q,0).getDate())))};
  const itens=[it,...l].map((y,i)=>{const n={id:novoId()+i,data:i?dia(y):it.data,status:y.status||'Previsto',parcela:''};for(const k of C)n[k]=m.includes(k)?it[k]:y[k];return n});
  const ids=[x,...l].map(y=>y.id);fila.push({op:'add',par,troca:ids,itens});manda({op:'apagar',par,ids})}
/* como as parcelas ficam com o que está na tela. F.cada: faltam parcelas na planilha, então o valor é de cada uma */
function parcelasF(){const g=F.g,n=F.cada?g.length:+F.n,igual=n===g.length,k0=numP(g[0]),p=F.cada?F.cent:Math.floor(F.cent/n);
  return Array.from({length:n},(_,k)=>({num:igual?numP(g[k]):k+1,parcela:igual?g[k].parcela:n>1?`${k+1}/${n}`:'',status:g[k]?.status||'Previsto',
    data:g[k]&&F.data===g[0].data?g[k].data:somaMes(F.data,igual?numP(g[k])-k0:k),valor:igual&&F.cent===F.c0?g[k].valor:(F.cada||k?p:F.cent-p*(n-1))/100}))}
function abreForm(i,ed,gr){const c=dados.cartoes[0];F=i?{...i,cent:Math.round(i.valor*100),ed}:{tipo:'Gasto',onde:guarda.get('onde')||c?.nome||'Conta',cat:'',desc:'',quem:'',data:hoje(),n:1,cent:0,status:'Previsto'};
  if(gr?.length){const cs=gr.map(x=>Math.round(x.valor*100)),cada=+rotP(gr[0])?.[2]!==gr.length;F={...gr[0],ed,g:gr,n:gr.length,cada,cent:cada?cs[0]:cs.reduce((a,b)=>a+b,0)};F.c0=F.cent}
  F.cx=/caixinha$/.test(F.tipo)&&cxNomes().includes(F.onde)?F.onde:cxNomes()[0];
  if(F.onde!=='Conta'&&!cartao(F.onde))F.onde='Conta';if(!F.quem)F.quem=cartao(F.onde)?.quem||'Casal';F.n=F.n||1;abreForm.f0=JSON.stringify(F);$('#toast').style.display='none';pForm.f=0;pForm()}
const cats=()=>F.tipo==='Gasto'?dados.categorias.map(c=>c.nome).filter(c=>c!=='Cartão de crédito'||F.cat===c):dados.entradas;
const parc=n=>n==1?'À vista':n+'x de '+brl(F.cent/100/n);
function pForm(){const s=$('.folha .corpo')?.scrollTop||0,rl=$('.lanc .cards')?.scrollLeft||0,cx=/caixinha/.test(F.tipo),g=F.tipo==='Gasto';
  const it={...F,onde:g?F.onde:'Conta'},ok0=/^\d{4}-\d\d-\d\d$/.test(F.data),pg=ok0?pagaEm(it):'',k=ok0?mesDe(pg):-1,emC=g&&F.onde!=='Conta',sp=F.g?g&&!F.cada:emC&&!F.ed;
  const falta=!F.cent?'Digite o valor':!cx&&!F.cat?'Escolha a categoria':!ok0?'Escolha a data':sp&&F.cent<+F.n?'Valor baixo para tantas parcelas':'';
  const muda=F.g&&!F.cada&&+F.n!==F.g.length?`De ${F.g.length} para ${F.n} parcela${F.n>1?'s':''}. `:'';
  const onde=muda+(k<0?'Fora de dez/26 a dez/27: não entra nas contas.':emC?`Fatura de ${dm(pg)}, mês de ${dados.meses[k].nome}`:`Mês de ${dados.meses[k].nome}`);
  $('#sobre').innerHTML=`<div class="folha lanc"><header class="top"><button class="ic" data-a="fecha" aria-label="Fechar">${svg('x')}</button><div class="meio"><h1>${F.g?'Editar parcelas':F.ed?'Editar':'Lançar'}</h1></div>${F.ed?'<button class="lk apt" data-a="apaga">Apagar</button>':'<span class="ic"></span>'}</header>
  <div class="corpo">${F.g?'':`<div class="seg">${[['Gasto','Gasto'],['Entrada','Entrada'],['Guardar na caixinha','Caixinha']].map(t=>`<button data-a="ftipo" data-v="${t[0]}" class="${F.tipo===t[0]||cx&&t[1]==='Caixinha'?'on':''}">${t[1]}</button>`).join('')}</div>`}
  ${g?`<p class="rot">Onde foi</p><div class="cards">${dados.cartoes.map(c=>`<button class="cc ${F.onde===c.nome?'sel':''}" data-a="fonde" data-v="${esc(c.nome)}" style="background:${cor(c.quem)}"><span>${esc(c.quem)}</span><b>${esc(semC(c.nome)===c.quem?'Cartão':semC(c.nome))}</b></button>`).join('')}<button class="cc conta ${F.onde==='Conta'?'sel':''}" data-a="fonde" data-v="Conta"><span>Pix, débito</span><b>Conta</b></button></div>`:''}
  <div class="ops">${cx?`<div class="seg larg">${['Guardar na caixinha','Tirar da caixinha'].map(t=>`<button class="${F.tipo===t?'on':''}" data-a="ftipo" data-v="${t}">${t.split(' ')[0]}</button>`).join('')}</div>${dados.caixinhas.length>1?selb('fcx','Caixinha',F.cx,'larg'):''}`:selb('fcat',g?'Tipo do gasto':'Tipo da entrada',F.cat,'larg forte')}
  <label class="cp"><span>${F.g?'Data da primeira':emC?'Data da compra':'Data'}</span><input type="date" data-f="data" value="${esc(F.data)}"></label>
  ${selb('fquem','Quem',F.quem)}${sp?selb('fparc','Parcelas',parc(F.n)):''}
  <label class="cp ${sp?'':'larg'}"><span>Descrição (opcional)</span><input data-f="desc" maxlength="80" value="${esc(F.desc)}"></label></div>
  ${F.g&&ok0?bloco('Parcelas',parcelasF().map(x=>linha(`${esc(x.parcela||'À vista')}<small class="soft">${dma(x.data)}</small>`,brl(x.valor))).join('')):''}</div>
  <div class="pe"><div class="valor"><span class="soft">${F.g?F.cada?'Cada parcela':'Valor total':'Valor'}</span><b aria-live="polite"><small>R$</small> ${(F.cent/100).toLocaleString('pt-BR',{minimumFractionDigits:2})}</b></div>
  <div class="tec">${[1,2,3,4,5,6,7,8,9,'00',0,'⌫'].map(t=>`<button data-a="tec" data-v="${t}" ${t==='⌫'?'aria-label="Apagar dígito"':''}>${t}</button>`).join('')}</div>
  <p class="peq soft" style="margin-bottom:8px;text-align:center">${onde}</p>
  <button class="bt" data-a="fok" ${falta?'disabled':''}>${falta||(F.ed?'Salvar':cx?F.tipo.split(' ')[0]:'Lançar')+' '+brl(F.cent/100)}</button></div></div>`;
  $('.folha .corpo').scrollTop=s;const sel=$('.lanc .cc.sel');if(sel)sel.parentElement.scrollLeft=pForm.f?rl:sel.offsetLeft-16;pForm.f=1}
function salvaForm(){const g=F.tipo==='Gasto',cx=/caixinha/.test(F.tipo),emC=g&&F.onde!=='Conta',n=emC&&!F.ed?+F.n:1,base=F.ed||novoId();
  const it={tipo:F.tipo,desc:F.desc.trim()||(cx?F.tipo:F.cat),cat:cx?'':F.cat,quem:F.quem,onde:g?F.onde:cx?F.cx:'Conta',status:F.status||'Previsto'};
  if(F.g){if(JSON.stringify(F)!==abreForm.f0){const l=parcelasF(),nova=novoId(); // grava as novas e só depois apaga as antigas
    fila.push({op:'add',par:nova,troca:F.g.map(x=>x.id),itens:l.map(({num,...x})=>({...it,...x,id:l.length>1?nova+'-'+num:nova}))});manda({op:'apagar',par:nova,ids:F.g.map(x=>x.id)});toast('Salvo')}}
  else if(F.ed){if(JSON.stringify(F)!==abreForm.f0){const item={...it,id:F.ed,data:F.data,valor:F.cent/100,parcela:F.parcela||''},x=lista().find(l=>l.id===F.ed),l=x?proximos(x):[];
    const so=()=>{manda({op:'editar',item});toast('Salvo');fecha()};
    if(l.length)return pergunta('Mudar também os próximos?',[['Só este',so],[`Este e os próximos ${l.length}`,()=>{mudaProximos(x,item,l);toast('Salvo');fecha()}]]);so()}}
  else{const p=Math.floor(F.cent/n),itens=Array.from({length:n},(_,k)=>({...it,id:n>1?base+'-'+(k+1):base,data:somaMes(F.data,k),valor:(k?p:F.cent-p*(n-1))/100,parcela:n>1?`${k+1}/${n}`:''}));
    if(g)guarda.set('onde',F.onde);const k=mesDe(pagaEm(itens[0]));if(k>=0)mes=k;manda({op:'add',itens});toast((cx?(F.tipo[0]==='G'?'Guardado: ':'Tirado: '):'Lançado: ')+brl(F.cent/100)+(n>1?` em ${n}x`:''))}
  fecha()}
/* X da tela ou voltar do celular: só pergunta se algo foi preenchido ou mudado */
function sai(){if(F&&JSON.stringify(F)!==abreForm.f0)pergunta(F.ed?'Tem certeza que quer sair? As mudanças não foram salvas.':'Tem certeza que quer sair? O lançamento não foi salvo.',[['Sair sem salvar',fecha,'rosa']],F.ed?'Continuar editando':'Continuar lançando');else fecha()}
function fecha(){F=X=null;pForm.f=0;$('#sobre').innerHTML='';pinta()}
function folhaDeBaixo(html,clica){$('#toast').style.display='none';const d=document.createElement('div');d.className='fundo';d.innerHTML=`<div class="perg" role="dialog">${html}</div>`;
  d.onclick=e=>{e.stopPropagation();const p=e.target.closest('[data-p]')?.dataset.p;if(p===undefined&&e.target!==d)return;d.remove();if(p!==undefined&&p!=='x')clica(+p)};document.body.append(d);d.querySelector('.on')?.scrollIntoView({block:'center'})}
function pergunta(t,bs,fica='Voltar'){folhaDeBaixo(`<h1>${esc(t)}</h1>${bs.map((b,i)=>`<button class="bt ${b[2]||'sec'}" data-p="${i}">${esc(b[0])}</button>`).join('')}<button class="bt sec" data-p="x">${esc(fica)}</button>`,i=>bs[i][1]())}
/* ---------- caixas de seleção: abrem uma lista com todas as opções ---------- */
const mesesOp=()=>dados.meses.map((m,i)=>[i,m.nome]);
const SEL={
  mes:()=>['Mês',mesesOp(),mes,v=>A.irmes(v)],
  filtro:()=>['Mostrar',[...Object.entries(FILT),...[...dados.pessoas.slice(0,2),quemE('')].map(p=>['q:'+p,nomeF('q:'+p)]),...dados.cartoes.map(c=>[c.nome,c.nome])],filtro,v=>{filtro=v;pinta()}],
  pizza:()=>['Mês',[['t','Período todo'],...mesesOp()],catTudo?'t':mes,v=>{catTudo=v==='t';if(!catTudo)mes=v;fatia='';pinta()}],
  cx:()=>['Caixinha',[['','Todas'],...cxNomes().map(n=>[n,n])],selC,v=>{selC=v;pinta()}],
  fcat:()=>[F.tipo==='Gasto'?'Tipo do gasto':'Tipo da entrada',cats().map(c=>[c,c]),F.cat,v=>{F.cat=v;pForm()}],
  fquem:()=>['Quem',dados.pessoas.map(p=>[p,p]),F.quem,v=>{F.quem=v;pForm()}],
  fparc:()=>['Parcelas',Array.from({length:24},(_,i)=>[i+1,parc(i+1)]),+F.n,v=>{F.n=v;pForm()}],
  fcx:()=>['Caixinha',cxNomes().map(n=>[n,n]),F.cx,v=>{F.cx=v;pForm()}],
  xcat:()=>['Categoria',dados.categorias.map(c=>c.nome).filter(c=>c!=='Cartão de crédito').map(c=>[c,c]),X.f.cat,v=>{X.f.cat=v;pX()}],
  xquem:()=>['Quem',dados.pessoas.map(p=>[p,p]),X.f.quem,v=>{X.f.quem=v;pX()}],
  xtipo:()=>['Tipo',[['Fixo','Fixo'],['Orçamento','Limite do mês']],X.f.tipo,v=>{X.f.tipo=v;pX()}],
  xcobre:()=>['Cobre o mês quando falta dinheiro?',[[true,'Sim'],[false,'Não']],X.f.cobre,v=>{X.f.cobre=v;pX()}],
  xde:()=>['A partir de',mesesOp(),X.f.de,v=>{X.f.de=v;if(X.f.ate<v)X.f.ate=dados.meses.length-1;pX()}],
  tgasto:()=>selTipo('gasto'),tentrada:()=>selTipo('entrada'),
  xate:()=>['Até',mesesOp().slice(X.f.de),X.f.ate,v=>{X.f.ate=v;pX()}]
};
function selTipo(t){return [LT[t][1],[...tiposDe(t).map(c=>[c,c]),['','+ Adicionar']],null,v=>A.nome(t+'|'+v)]}
function abreSel(id){const [t,o,v,f]=SEL[id]();document.activeElement?.blur();folhaDeBaixo(`<h1>${esc(t)}</h1><div class="opc" role="listbox">${o.map((x,i)=>`<button role="option" aria-selected="${x[0]===v}" class="${x[0]===v?'on':''}" data-p="${i}">${esc(x[1])}${x[0]===v?svg('ok'):''}</button>`).join('')}</div>`,i=>f(o[i][0]))}
/* ---------- formulários de ajustes ---------- */
const campo=(k,r,t='text',x='')=>`<label class="cp"><span>${r}</span><input data-x="${k}" type="${t}" value="${esc(X.f[k])}" ${x}></label>`;
const nv=v=>String(v).replace('.',','), pn=s=>{s=String(s).trim();if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');return s===''?NaN:Number(s)};
const DEC='inputmode="decimal" autocomplete="off"';
function periodo(){const M=dados.meses,f=X.f,s=X.serie;return `<section class="pn"><header><h2>Quando muda</h2></header><div class="pad gr"><div class="dois">${selb('xde','A partir de',M[f.de].nome)}${selb('xate','Até',M[f.ate].nome)}</div>${s.length>1?`<p class="peq soft">Como está: ${historia(s)}.</p>`:''}</div></section>`}
const XT={
  fixo:()=>[X.f.tipo==='Orçamento'?X.antes?'Mudar limite':'Novo limite':X.antes?'Mudar gasto fixo':'Novo gasto fixo',`${campo('valor','Valor por mês','text',DEC)}${periodo()}<section class="pn"><header><h2>Sobre o gasto</h2></header><div class="pad gr">${campo('desc','Nome')}${selb('xcat','Categoria',X.f.cat)}<div class="dois">${selb('xquem','Quem',X.f.quem)}${campo('dia','Dia que vence','number','min="1" max="31"')}</div>${selb('xtipo','Tipo',X.f.tipo==='Orçamento'?'Limite do mês':X.f.tipo)}</div></section>`,X.antes?`Parar de ${dados.meses[X.f.de].nome} em diante`:''],
  cxv:()=>['Guardar todo mês',`<p>Caixinha: <b>${esc(X.antes)}</b></p>${campo('valor','Valor por mês','text',DEC)}${periodo()}`,''],
  cxed:()=>[X.antes?'Editar caixinha':'Nova caixinha',`${campo('nome','Nome','text','maxlength="30" placeholder="Viagem, reserva…"')}${campo('inicial','Quanto já tinha em 11/12/2026','text',DEC)}${selb('xcobre','Cobre o mês quando falta dinheiro?',X.f.cobre?'Sim':'Não')}`,X.antes&&dados.caixinhas[0].nome!==X.antes?'Apagar caixinha':''],
  aj:()=>['Gastos pessoais',campo('v','Limite de cada um por mês','text',DEC),''],
  nome:()=>[X.antes||X.lista==='pessoa'?LT[X.lista][0]:'Novo t'+LT[X.lista][0].slice(1),campo('nome','Nome','text','maxlength="30"'),X.antes&&X.lista!=='pessoa'?'Apagar':''],
  saldo:()=>['Saldo da conta',campo('v','Quanto tinha em '+dma(dados.meses[0].ini),'text','autocomplete="off"'),''],
  cart:()=>[X.nome?esc(semC(X.nome)):'Novo cartão',`${novoScript()?campo('nome','Nome','text','maxlength="30"')+selb('xquem','De quem',X.f.quem):''}<div class="dois">${campo('fecha','Fecha no dia','number')}${campo('vence','Vence no dia','number')}</div>${X.nome?'<p class="peq soft">Também muda as compras já lançadas.</p>':''}`,X.nome&&novoScript()?'Apagar cartão':'']
};
function pX(){$('#toast').style.display='none';const s=$('.folha .corpo')?.scrollTop||0,[t,c,ap]=XT[X.t]();$('#sobre').innerHTML=`<div class="folha"><header class="top"><button class="ic" data-a="fecha" aria-label="Fechar">${svg('x')}</button><div class="meio"><h1>${t}</h1></div><span class="ic"></span></header><div class="corpo gr">${c}${ap?`<button class="bt ruim" data-a="xapaga">${ap}</button>`:''}</div><div class="pe"><p id="xe" class="neg" role="alert"></p><button class="bt" data-a="xok">Salvar</button></div></div>`;$('.folha .corpo').scrollTop=s}
const abreX=x=>{X=x;pX()};
function abreFixo(n){const s=n?series()[n]||[]:[],i0=s.length?mesDe(s[0].desde):1,de=Math.max(mes,i0,0),f=s.length?noMes(s,de)||s.at(-1):{desc:'',cat:'',quem:'Casal',tipo:'Fixo',dia:10,valor:''};
  abreX({t:'fixo',antes:n||null,serie:s,f:{desc:f.desc,cat:f.cat,quem:f.quem,tipo:f.tipo,dia:f.dia,valor:nv(f.valor),de,ate:dados.meses.length-1}})}
function periodoOp(){const M=dados.meses;return{de:M[X.f.de].ini,ate:M[X.f.ate].fim}}
function salvaX(){const f=X.f,e=m=>{$('#xe').textContent=m};
  if(X.t==='fixo'||X.t==='cxv'){const v=pn(f.valor),d=+f.dia,cx=X.t==='cxv';if(!(v>=0))return e('Confira o valor.');if(!cx&&!f.desc.trim())return e('Falta o nome.');if(!cx&&!f.cat)return e('Escolha a categoria.');if(!(d>=1&&d<=31))return e('O dia vai de 1 a 31.');
    if(!cx&&f.desc.trim()!==X.antes&&series()[f.desc.trim()])return e('Já existe um gasto fixo com esse nome.');
    manda({op:'serie',antes:cx&&!X.serie.length?null:X.antes,desc:cx?X.antes:f.desc.trim(),cat:f.cat||'',quem:f.quem,tipo:cx?'Caixinha':f.tipo,dia:d,valor:v,...periodoOp()})}
  if(X.t==='cxed'){const v=pn(f.inicial||'0');if(!f.nome.trim())return e('Falta o nome.');if(!(v>=0))return e('Confira o valor.');if(f.nome.trim()!==X.antes&&cxNomes().includes(f.nome.trim()))return e('Já existe uma caixinha com esse nome.');manda({op:'caixinha',antes:X.antes,nome:f.nome.trim(),inicial:v,cobre:f.cobre})}
  if(X.t==='aj'){const v=pn(f.v);if(!(v>=0))return e('Confira o valor.');manda({op:'ajustes',teto:v})}
  if(X.t==='saldo'){const v=pn(String(f.v).replace('−','-'));if(!isFinite(v))return e('Confira o valor.');manda({op:'ajustes',saldo:v})}
  const igual=(l,n)=>l.some(x=>x.toLowerCase()===n.toLowerCase());
  if(X.t==='nome'){const n=f.nome.trim(),l=X.lista;if(!n)return e('Falta o nome.');if(n===X.antes)return fecha();
    if(igual((l==='pessoa'?dados.pessoas:l==='entrada'?dados.entradas:dados.categorias.map(c=>c.nome)).filter(x=>x!==X.antes),n))return e(`Já existe "${n}".`);manda({op:'lista',lista:l,antes:X.antes,nome:n})}
  if(X.t==='cart'){const a=+f.fecha,b=+f.vence;if(![a,b].every(d=>d>=1&&d<=28&&d%1===0))return e('Use um dia de 1 a 28.');
    if(!novoScript())manda({op:'cartao',nome:X.nome,fecha:a,vence:b});
    else{const n=semC(f.nome.trim()).trim(),n1='Cartão '+n;if(!n)return e('Falta o nome.');if(!f.quem)return e('Escolha de quem é.');if(igual(dados.cartoes.map(c=>c.nome).filter(x=>x!==X.nome),n1))return e(`Já existe "${n}".`);
      if(X.nome&&guarda.get('onde')===X.nome)guarda.set('onde',n1);manda({op:'lista',lista:'cartao',antes:X.nome||null,nome:n1,quem:f.quem,fecha:a,vence:b})}}
  toast('Salvo');fecha()}
/* ---------- toques ---------- */
const topoTela=()=>{pinta();$('main').scrollTop=0};
const A={
  tela(v){tela=v;filtro=fatia='';topoTela()},mes(v){mes=Math.max(0,Math.min(dados.meses.length-1,mes+ +v));filtro='';topoTela()},irmes(v){const s=$('main').scrollTop;mes=+v;filtro='';pinta();$('main').scrollTop=s},
  sinc(){N?.buscarTelas?.();return sinc()},renova(){N&&N.recarregar()},sel:abreSel,novo(){abreForm()},cxnovo(v){const [t,c]=v.split('|');abreForm({tipo:t,onde:c,cat:'',desc:'',quem:'Casal',data:hoje(),valor:0,status:'Previsto'})},
  filtro(v){filtro=filtro===v?'':v;pinta();if(filtro)$('#lancs').scrollIntoView({behavior:'smooth'})},fatia(v){fatia=fatia===v?'':v;pinta()},
  abre(v){const x=lista().find(l=>l.id===v);if(x)abreForm(x,x.id,grupo(x))},
  ftipo(v){const cx=/caixinha/.test(v)&&/caixinha/.test(F.tipo);F.tipo=v;if(!cx){F.cat='';F.quem=v==='Gasto'?cartao(F.onde)?.quem||'Casal':'Casal'}pForm()},fonde(v){F.onde=v;F.quem=cartao(v)?.quem||'Casal';pForm()},
  tec(v){if(v==='⌫')F.cent=Math.floor(F.cent/10);else{const n=Number(String(F.cent)+v);if(n<1e8)F.cent=n}pForm()},fok:salvaForm,fecha:sai,
  irlanc(){$('#lancs').scrollIntoView({behavior:'smooth'})},
  apaga(v){const id=v||F.ed,x=lista().find(l=>l.id===id);if(!x)return;const g=grupo(x).map(l=>l.id),px=g.length>1?[]:proximos(x).map(l=>l.id);const ap=ids=>()=>{manda({op:'apagar',ids});fecha();toast('Apagado')};
    pergunta(`Tem certeza que quer apagar "${x.desc||x.cat}", de ${brl(x.valor)}?`,g.length>1?[['Só esta parcela',ap([id])],[`As ${g.length} parcelas`,ap(g),'rosa']]:px.length?[['Só este',ap([id])],[`Este e os próximos ${px.length}`,ap([id,...px]),'rosa']]:[['Sim, apagar',ap([id]),'rosa']])},
  fixo:abreFixo,xok:salvaX,
  cxvalor(n){const s=serieCx(n),i0=s.length?Math.max(0,mesDe(s[0].desde)):0,de=Math.max(mes,Math.min(i0,mes||i0)),f=noMes(s,de)||s.at(-1);abreX({t:'cxv',antes:n,serie:s,f:{valor:f?nv(f.valor):'',dia:f?.dia||31,quem:'Casal',de,ate:dados.meses.length-1}})},
  cxed(n){const c=dados.caixinhas.find(x=>x.nome===n);abreX({t:'cxed',antes:c?n:null,f:c?{nome:c.nome,inicial:nv(c.inicial),cobre:c.cobre}:{nome:'',inicial:'0',cobre:false}})},
  xapaga(){const x=X;if(x.t==='nome'||x.t==='cart'){const l=x.lista||'cartao',n=x.antes||x.nome;if(emUso(l,n)){$('#xe').textContent='Ainda está em uso. Mude ou apague o que usa antes.';return}
      return pergunta(`Apagar "${semC(n)}"?`,[['Apagar',()=>{manda({op:'lista',lista:l,antes:n,nome:null});fecha();toast('Apagado')},'rosa']])}
    if(x.t==='cxed')return pergunta(`Apagar a caixinha "${x.antes}"?`,[['Apagar',()=>{manda({op:'caixinha',antes:x.antes,nome:null});fecha()},'rosa']]);
    const M=dados.meses,s0=x.serie[0],m0=M[x.f.de].nome;pergunta(`Parar "${x.antes}" de ${m0} em diante?`,[[`Parar em ${m0}`,()=>{manda({op:'serie',antes:x.antes,desc:x.antes,cat:s0.cat,quem:s0.quem,tipo:s0.tipo,dia:s0.dia,valor:null,de:M[x.f.de].ini,ate:M.at(-1).fim});fecha();toast('Salvo')},'rosa']])},
  aj(){abreX({t:'aj',f:{v:nv(dados.teto)}})},cart(i){const c=i===''?{nome:'',quem:'',fecha:'',vence:''}:dados.cartoes[i];abreX({t:'cart',nome:c.nome,f:{nome:semC(c.nome),quem:c.quem,fecha:c.fecha,vence:c.vence}})},
  nome(v){const [l,n]=v.split('|');abreX({t:'nome',lista:l,antes:n||null,f:{nome:n}})},saldo(){abreX({t:'saldo',f:{v:nv(dados.saldo)}})},
  partilha(){N?N.partilhar(link):navigator.clipboard?.writeText(link)},trocar(){pergunta('Trocar o link da planilha?',[['Trocar',()=>{if(fila.length){toast('Envie as mudanças pendentes antes.');return}dados=null;pinta()}]])},
  async ligar(){const v=$('#link').value.trim();if(!/^https:\/\/script\.google\.com\/.+\/exec$/.test(v)&&!window.TESTE){link=v;erro='O link precisa começar com https://script.google.com e terminar em /exec.';dados=null;pinta();return}
    link=v;guarda.set('link',v);await sinc();if(dados){mes=mesHoje();pinta()}else if(!erro||/^Sem conexão/.test(erro)){erro='Não consegui conectar. Confira a internet e o link.';pinta()}}
};
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(b&&!b.disabled)A[b.dataset.a](b.dataset.v)});
document.addEventListener('input',e=>{const d=e.target.dataset;if(d.x)X.f[d.x]=e.target.value;if(d.f){F[d.f]=e.target.value;if(d.f!=='desc')pForm()}});
window.voltar=()=>{const f=$('.fundo');if(f){f.remove();return true}if(F||X){sai();return true}if(link&&dados&&tela!=='mes'){A.tela('mes');return true}return false};
window.telaNova=()=>{nova=true;if(!F&&!X)pinta()};
window.retomar=()=>{if(link&&dados&&!F&&!X)sinc()};
if(dados)mes=mesHoje();pinta();if(link)sinc().then(()=>{if(dados&&!pinta.ini){mes=mesHoje();pinta.ini=1;pinta()}});
if(N&&N.pronto)N.pronto();
