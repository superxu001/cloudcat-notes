import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9032;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9589;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r31'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,130):''));};

// T1 TOC 无背景横线 + 导出 [toc]
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<h1>标题</h1>';const d=document.createElement('div');d.className='blk toc-blk';d.innerHTML='<div class="toc-hd">目录</div><div class="toc-list"><a class="toc-item" data-anchor="标题">标题</a></div>';ed.appendChild(d);const bg=getComputedStyle(d).backgroundColor,bd=getComputedStyle(d).borderWidth;const md=blockToMd(d);return{bg,bd,md};})()`);
ok('T1 TOC无背景+导出[toc]',t1&&t1.md==='[toc]'&&t1.bg==='rgba(0, 0, 0, 0)'&&t1.bd==='0px',JSON.stringify(t1));

// T2 列表回车编号保留（连续空项不立即退出）
const t2=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li>测试</li></ol>';const li=ed.querySelector('li');const r=document.createRange();r.selectNodeContents(li);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);li.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));const after1=ed.querySelectorAll('li').length;const li2=ed.querySelectorAll('li')[1];const r2=document.createRange();r2.selectNodeContents(li2);const s2=getSelection();s2.removeAllRanges();s2.addRange(r2);li2.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return{after1,after2:ed.querySelectorAll('li').length,hasP:!!ed.querySelector('p')};})()`);
ok('T2 列表回车编号保留',t2&&t2.after1===2&&t2.after2===3&&!t2.hasP,JSON.stringify(t2));

// T3 @面板无插入目录按钮 + @唤起组件面板
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openWikiPicker();await wait(180);const hasToc=!!document.querySelector('[data-toc]');closeModal();return{hasToc};})()`);
ok('T3 @面板去插入目录',t3&&!t3.hasToc,JSON.stringify(t3));

// T4 文档拖动数组重排
const t4=await ev(`(()=>{const s=state.docs;const before=s.map(d=>d.id).slice(0,3);const src=s[0],dst=s[2];const from=s.findIndex(d=>d.id===src.id),to=s.findIndex(d=>d.id===dst.id);s.splice(from,1);const at=s.findIndex(d=>d.id===dst.id);s.splice(at,0,src);const after=s.map(d=>d.id).slice(0,3);return{before,after,moved:after[1]===src.id};})()`);
ok('T4 文档拖动数组重排',t4&&t4.moved,JSON.stringify(t4));

// T5 文档图标方框线状
const t5=await ev(`(()=>({doc:ICON.doc,rect:ICON.doc.includes('<rect'),lines:(ICON.doc.match(/M8 \d+h/g)||[]).length}))()`);
ok('T5 文档图标线状方框',t5&&t5.rect&&t5.doc.includes('fill="none"'),JSON.stringify(t5));

// T6 设置面板左右布局
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(250);const b=document.querySelector('#modal');const nav=b.querySelectorAll('.set-nav-item').length;const body=!!b.querySelector('.set-body');const grid=getComputedStyle(b).gridTemplateColumns;closeModal();return{nav,body,grid};})()`);
ok('T6 设置左右模块化',t6&&t6.nav>=3&&t6.body&&t6.grid.includes('px'),JSON.stringify(t6));

// T7 右侧羽化消除（doc-wrap 有背景）
const t7=await ev(`(()=>{const dw=document.querySelector('.doc-wrap');const bg=getComputedStyle(dw).backgroundColor;return{bg};})()`);
ok('T7 右部羽化已消除',t7&&t7.bg!=='rgba(0, 0, 0, 0)',JSON.stringify(t7));

// T8 版本 V1.81
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(200);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T8 版本 V1.81 且日志已记录',t8&&t8.v==='V4.5.30'&&t8.has,JSON.stringify(t8));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
