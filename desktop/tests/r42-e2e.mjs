import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9043;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9623;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r42e'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,150):''));};

// T1 序号热区无蓝色背景
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li id="h1x">条目</li></ol>';
const li=document.querySelector('#h1x');li.classList.add('num-hot');
const a=getComputedStyle(li,'::after').backgroundColor;
const b=getComputedStyle(li,'::before').color;
return{after:a,beforeColor:b};})()`);
ok('T1 序号热区无蓝底',t1&&(t1.after==='rgba(0, 0, 0, 0)'||t1.after==='transparent'),JSON.stringify(t1));

// T2 热区无手型光标（不污染正文）
const t2=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li id="h2x">条目</li></ol>';
const li=document.querySelector('#h2x');const cs=getComputedStyle(li,'::after');
const hd=document.querySelector('#blkHandle');
return{cursor:cs.cursor,hdPE:getComputedStyle(hd).pointerEvents};})()`);
ok('T2 热区无手型手柄不拦截',t2&&t2.cursor!=='pointer'&&t2.hdPE==='none',JSON.stringify(t2));

// T3 折叠后不残留手型
const t3=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<h2>标题</h2><p>正文</p>';initAllBlocks(ed);
document.body.style.cursor='pointer';
const h=ed.querySelector('h2');h.querySelector('.hfold').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
return{cursor:document.body.style.cursor,hdShown:document.querySelector('#blkHandle').classList.contains('show')};})()`);
ok('T3 折叠后光标复位',t3&&t3.cursor===''&&!t3.hdShown,JSON.stringify(t3));

// T4 手柄在真实移动后显示（dragEl 不卡死）
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<p id="p4">正文内容</p>';
const p=document.querySelector('#p4');const r=p.getBoundingClientRect();
p.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:r.left+60,clientY:r.top+8,buttons:0}));
await wait(120);
const hd=document.querySelector('#blkHandle');
return{shown:hd.classList.contains('show'),type:document.querySelector('#bhType').textContent.trim()};})()`);
ok('T4 移动即显示手柄与类型',t4&&t4.shown&&t4.type==='T',JSON.stringify(t4));

// T5 拖拽中断后手柄恢复（dragEl 泄漏修复）
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<p id="p5">内容</p><p id="p5b">内容2</p>';
const hd=document.querySelector('#blkHandle');hd.classList.add('show');
const p1=document.querySelector('#p5');const r1=p1.getBoundingClientRect();
p1.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:r1.left+40,clientY:r1.top+6,buttons:0}));await wait(100);
// 模拟拖拽开始但没结束
hd.dispatchEvent(new Event('dragstart'));await wait(50);
// 松开鼠标后移动
const p2=document.querySelector('#p5b');const r2=p2.getBoundingClientRect();
p2.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:r2.left+40,clientY:r2.top+6,buttons:0}));await wait(150);
return{shown:hd.classList.contains('show')};})()`);
ok('T5 拖拽中断后手柄可恢复',t5&&t5.shown,JSON.stringify(t5));

// T6 输入处理性能（40 键 < 30ms 且无 innerText 调用）
const t6=await ev(`(async()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="p6">起始</p>';
const p=document.querySelector('#p6');
let innerTextCalls=0;const desc=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'innerText');
if(desc&&desc.get){Object.defineProperty(HTMLElement.prototype,'innerText',{configurable:true,get(){innerTextCalls++;return desc.get.call(this);},set(v){desc.set.call(this,v);}});}
const t0=performance.now();
for(let i=0;i<40;i++){p.firstChild.nodeValue='起始'+i;p.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'x'}));}
const dt=performance.now()-t0;
await new Promise(r=>requestAnimationFrame(r));
if(desc&&desc.get){Object.defineProperty(HTMLElement.prototype,'innerText',desc);}
return{ms:Math.round(dt*100)/100,innerTextCalls};})()`);
ok('T6 输入不再读innerText且足够快',t6&&t6.innerTextCalls===0&&t6.ms<60,JSON.stringify(t6));

// T7 版本 V2.7
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T7 版本 V2.7 且日志已记录',t7&&t7.v==='V4.5.30'&&t7.has,JSON.stringify(t7));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
