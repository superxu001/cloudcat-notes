import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9021;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9571;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r21'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,105):''));};

const t1=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');const tbl=blockTable(4,4);ed.innerHTML='';ed.appendChild(tbl);initAllBlocks(ed);await wait(500);
const sc=ed.querySelector('.tbl-scroll'),rail=ed.querySelector('.tbl-rail'),crail=ed.querySelector('.tbl-crail');
const ch=ed.querySelector('.tbl-ch'),rh=ed.querySelector('.tbl-rh');const cell=ed.querySelector('thead th')||ed.querySelector('th');
return {scrollLeft:sc.offsetLeft,crailLeft:parseFloat(crail.style.left),railLeft:parseFloat(rail.style.left),
chW:parseFloat(ch.style.width),cellW:cell.offsetWidth,rhH:parseFloat(rh.style.height),rowH:ed.querySelector('tr').offsetHeight,
hasTitle:!!(ch.title||rh.title)};})()`);
ok('T1 行/列手柄按表格内部坐标对齐',t1&&Math.abs(t1.scrollLeft-t1.crailLeft)<2&&t1.railLeft<=t1.scrollLeft+1&&t1.railLeft>=t1.scrollLeft-23&&Math.abs(t1.chW-t1.cellW)<3&&Math.abs(t1.rhH-t1.rowH)<3&&!t1.hasTitle,JSON.stringify(t1));

const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');const tbl=blockTable(3,3);ed.innerHTML='';ed.appendChild(tbl);initAllBlocks(ed);await wait(450);
const ch=ed.querySelector('.tbl-ch');ch.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));await wait(80);
const hi=ed.querySelectorAll('td.tbl-hover-line,th.tbl-hover-line').length;
ch.dispatchEvent(new MouseEvent('mouseleave',{bubbles:true}));await wait(80);
const after=ed.querySelectorAll('td.tbl-hover-line,th.tbl-hover-line').length;
return {hi,after};})()`);
ok('T2 hover 列手柄高亮整列并复原',t2&&t2.hi===3&&t2.after===0,JSON.stringify(t2));

const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(250);
const badge=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');
const txt=log?log.textContent:'';closeModal();return {v:badge?badge.textContent.trim():'',hasLog:txt.includes('V4.5.30')};})()`);
ok('T3 版本升到 V1.4 且更新日志已记录',t3&&t3.v==='V4.5.30'&&t3.hasLog,JSON.stringify(t3));

const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');const tbl=blockTable(3,3);ed.innerHTML='';ed.appendChild(tbl);initAllBlocks(ed);await wait(450);
const rh=ed.querySelector('.tbl-rh');rh.click();await wait(100);
const shown=document.querySelector('#tblBar').classList.contains('show');
const br=document.querySelector('#tblBar').getBoundingClientRect();
const tr=ed.querySelector('tr').getBoundingClientRect();
return {shown,barBottom:Math.round(br.bottom),rowTop:Math.round(tr.top),above:br.bottom<=tr.top+2};})()`);
ok('T4 操作栏位于选中行上方不遮挡',t4&&t4.shown&&t4.above,JSON.stringify(t4));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
