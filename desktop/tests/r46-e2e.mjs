import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9047;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9633;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r46e'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,170):''));};

// T1 数据表图标 symbol 存在且手柄能显示
const t1=await ev(`(()=>{const sym=document.getElementById('i-database');
const ed=document.querySelector('#editor');ed.innerHTML='<div class="blk db-blk" contenteditable="false"></div>';initAllBlocks(ed);
const d=ed.querySelector('.db-blk');const b=blockTypeBadge(d);
return{symbol:!!sym,hasRect:sym?!!sym.querySelector('rect'):false,hasDots:sym?sym.querySelectorAll('circle').length:0,useRef:/i-database/.test(b.html)};})()`);
ok('T1 数据表图标已补齐',t1&&t1.symbol&&t1.hasRect&&t1.hasDots>=2&&t1.useRef,JSON.stringify(t1));

// T2 从面板添加人员，落在表格单元格内
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(2,2));initAllBlocks(ed);
const td=ed.querySelector('tbody tr td');
// 光标放进单元格
const r=document.createRange();r.selectNodeContents(td);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);
// 模拟「/ 面板 -> 人员」入口：openSlash 会保存选区
openSlash();await wait(120);closeSlash();
openPersonPicker();await wait(220);
const item=document.querySelector('.cc-person-item');if(!item)return{noItem:1};
const name=item.dataset.name;item.click();await wait(220);
const chip=td.querySelector('.cc-person');const outside=ed.querySelector(':scope > .cc-person');
const allChips=[...ed.querySelectorAll('.cc-person')];
return{name,inCell:!!chip,outside:!!outside,count:allChips.length};})()`);
ok('T2 面板添加人员落在表格内',t2&&t2.inCell&&!t2.outside&&t2.count===1,JSON.stringify(t2));

// T3 智能助手在「功能」分区
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(200);
const sw=document.querySelector('#aiSw');const sec=sw?sw.closest('.set-sec'):null;const h=sec?sec.querySelector('h4'):null;
closeModal();return{hasSw:!!sw,section:h?h.textContent.trim():''};})()`);
ok('T3 智能助手在功能分区',t3&&t3.hasSw&&t3.section==='功能',JSON.stringify(t3));

// T4 plainLen 不再解析 DOM（innerHTML/innerText spy）
const t4=await ev(`(()=>{let innerHTML=0,innerText=0;
const dh=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'innerHTML');
const dt=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'innerText');
if(dh&&dh.get)Object.defineProperty(HTMLElement.prototype,'innerHTML',{configurable:true,get(){innerHTML++;return dh.get.call(this);},set(v){dh.set.call(this,v);}});
if(dt&&dt.get)Object.defineProperty(HTMLElement.prototype,'innerText',{configurable:true,get(){innerText++;return dt.get.call(this);},set(v){dt.set.call(this,v);}});
let n=0;try{n=plainLen('<p>你好 <b>世界</b> abc</p>');}catch(e){n=-1;}
if(dh)Object.defineProperty(HTMLElement.prototype,'innerHTML',dh);
if(dt)Object.defineProperty(HTMLElement.prototype,'innerText',dt);
return{n,innerHTML,innerText};})()`);
ok('T4 快照字数不解析DOM',t4&&t4.innerHTML===0&&t4.innerText===0&&t4.n===7,JSON.stringify(t4));

// T5 版本 V2.11
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T5 版本 V2.11 且日志已记录',t5&&t5.v==='V4.5.30'&&t5.has,JSON.stringify(t5));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
