import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9019;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9569;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r20'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,100):''));};

// T1 文档行尾添加按钮有可见图标
const t1=await ev(`(()=>{const acts=document.querySelector('.doc-item .row-acts');if(!acts)return{none:true};const old=acts.style.display;acts.style.display='flex';const svg=acts.querySelector('button svg');const w=svg?Math.round(svg.getBoundingClientRect().width):0;acts.style.display=old;return{w,has:!!svg};})()`);
ok('T1 目录行尾添加按钮图标可见',t1&&t1.has&&t1.w>=10,JSON.stringify(t1));

// T2 嵌套表格删除按钮常显且 mousedown 可删
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');const outer=blockTable(3,3);ed.innerHTML='';ed.appendChild(outer);initAllBlocks(ed);await wait(400);const inner=blockTable(2,2);outer.querySelector('td').appendChild(inner);initAllBlocks(outer);await wait(400);const nd=inner.querySelector('.nested-del');if(!nd)return{have:false};const op=parseFloat(getComputedStyle(nd).opacity);const before=ed.querySelectorAll('.table-blk').length;nd.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}));await wait(200);return{have:true,op,before,after:ed.querySelectorAll('.table-blk').length,md:typeof nd.onmousedown==='function'};})()`);
ok('T2 嵌套表格按钮常显且可删除',t2&&t2.have&&t2.op>=0.99&&t2.after===t2.before-1,JSON.stringify(t2));

// T3 账号区无深框、无下拉箭头
const t3=await ev(`(()=>{const a=document.querySelector('.account');const cs=getComputedStyle(a);return{border:cs.borderTopWidth,bg:cs.backgroundColor,caret:!!a.querySelector('.caret'),radius:getComputedStyle(a.querySelector('.avatar')).borderRadius};})()`);
ok('T3 账号区去框去箭头、头像圆形',t3&&parseFloat(t3.border)===0&&!t3.caret&&t3.radius==='50%',JSON.stringify(t3));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
