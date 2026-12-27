import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9041;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9615;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r40e'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,150):''));};

// T1 工具栏带宽按钮图标不重叠
const t1=await ev(`(()=>{state.settings.fmtBarOn=true;applyFmtBarVis();const bs=[...document.querySelectorAll('#dfInner button.df-drop')];
const bad=bs.filter(b=>{const ic=[...b.querySelectorAll('.ic')];if(ic.length<2)return false;const a=ic[0].getBoundingClientRect(),c=ic[1].getBoundingClientRect();return a.right>c.left+0.5;});
return{count:bs.length,overlap:bad.map(b=>b.dataset.f),minW:Math.min(...bs.map(b=>Math.round(b.getBoundingClientRect().width)))};})()`);
ok('T1 工具栏箭头按钮不重叠',t1&&t1.count>=3&&t1.overlap.length===0&&t1.minW>=38,JSON.stringify(t1));

// T2 序号热区 hover 蓝底 + 提示 + 点击出菜单
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<ol><li id="m1">一</li><li id="m2">二</li></ol>';
const li=document.querySelector('#m2');const r=li.getBoundingClientRect();
li.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:Math.round(r.left-12),clientY:Math.round(r.top+8)}));await wait(150);
const tip=document.querySelector('.num-tip');
const res={tip:!!(tip&&tip.classList.contains('show')),tipText:tip?tip.textContent:'',hot:li.classList.contains('num-hot')};
li.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,clientX:Math.round(r.left-12),clientY:Math.round(r.top+8)}));await wait(200);
const menu=document.querySelector('.ctx-menu');res.menu=!!menu;res.numItem=menu?/修改编号|重新编号/.test(menu.textContent):false;
if(menu)menu.remove();return res;})()`);
ok('T2 序号热区可点且带提示',t2&&t2.tip&&t2.tipText==='设置编号'&&t2.hot&&t2.menu&&t2.numItem,JSON.stringify(t2));

// T3 折叠箭头在标题前 + tooltip 随状态变化
const t3=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<h2>标题甲</h2><p>正文</p>';initAllBlocks(ed);
const h=ed.querySelector('h2');const btn=h.querySelector('.hfold');
const atFront=h.firstChild===btn;const tip0=btn.getAttribute('data-tip');
btn.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
return{atFront,tip0,tip1:btn.getAttribute('data-tip'),collapsed:h.classList.contains('fold-collapsed')};})()`);
ok('T3 折叠箭头前置且提示随状态变化',t3&&t3.atFront&&t3.tip0==='收起'&&t3.tip1==='展开'&&t3.collapsed,JSON.stringify(t3));

// T4 块手柄显示类型标识
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');
ed.innerHTML='<h1>大标题</h1><h3>三级</h3><p>正文</p>';initAllBlocks(ed);
const pick=el=>{const r=el.getBoundingClientRect();el.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:Math.round(r.left+40),clientY:Math.round(r.top+8)}));};
const read=()=>{const ty=document.querySelector('#bhType');return ty?(ty.textContent||ty.innerHTML).trim():'';};
pick(ed.querySelector('h1'));await wait(120);const a=read();
pick(ed.querySelector('h3'));await wait(120);const b=read();
pick(ed.querySelector('p'));await wait(120);const c=read();
return{h1:a,h3:b,p:c};})()`);
ok('T4 手柄显示块类型(H1/H3/T)',t4&&t4.h1==='H1'&&t4.h3==='H3'&&t4.p==='T',JSON.stringify(t4));

// T5 悬停手柄不自动弹菜单，点击才打开（V4.5.30 对齐飞书）
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<p>块手柄测试段落</p>';initAllBlocks(ed);
const p=ed.querySelector('p');const r=p.getBoundingClientRect();
p.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:Math.round(r.left+20),clientY:Math.round(r.top+8)}));await wait(150);
const hd=document.querySelector('#blkHandle');hd.classList.add('show');
hd.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));await wait(700);
const hoverOpened=!!document.querySelector('.blk-menu');
hd.click();await wait(150);
const menu=document.querySelector('.blk-menu');
const out={hoverOpened,opened:!!menu,pop:menu?menu.classList.contains('bm-pop'):false};
if(menu)menu.remove();return out;})()`);
ok('T5 悬停手柄不自动弹菜单，点击才打开',t5&&!t5.hoverOpened&&t5.opened&&t5.pop,JSON.stringify(t5));

// T6 版本 V2.5
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T6 版本 V2.5 且日志已记录',t6&&t6.v==='V4.5.30'&&t6.has,JSON.stringify(t6));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
