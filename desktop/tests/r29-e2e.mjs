import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9030;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9580;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r29'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,130):''));};

// T1 设置面板三模块已删、数据占用+打开数据目录
const t1=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(250);const b=document.querySelector('#modal');const cl=b.querySelector('.changelog');if(cl)cl.remove();const txt=b.textContent;return{hasImport:txt.includes('导入旧数据'),hasLocal:txt.includes('本地存储'),hasBatch:txt.includes('批量导出 Markdown'),hasUsage:txt.includes('数据占用'),hasOpen:!!b.querySelector('#btnOpenDataDir')||!!b.querySelector('#btnStoreSwitch'),noOld:!txt.includes('数据存在哪里')};})()`);
ok('T1 设置面板精简',t1&&!t1.hasImport&&!t1.hasLocal&&!t1.hasBatch&&t1.hasUsage&&t1.hasOpen&&t1.noOld,JSON.stringify(t1));

// T2 表格工具条不可见
const t2=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(2,3));initAllBlocks(ed);const tools=ed.querySelector('.tbl-tools');const d=tools?getComputedStyle(tools).display:'';return{d};})()`);
ok('T2 表格工具条已隐藏',t2&&t2.d==='none',JSON.stringify(t2));

// T3 点其他单元格清除行选中与工具条
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');const blk=ed.querySelector('.table-blk');selectTableRow(blk,0);await wait(80);const selBefore=blk.querySelectorAll('td.tbl-sel,th.tbl-sel').length;const barBefore=document.querySelector('#tblBar').classList.contains('show');const other=blk.querySelectorAll('tbody tr')[1].cells[1];other.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}));await wait(80);const selAfter=blk.querySelectorAll('td.tbl-sel,th.tbl-sel').length;const barAfter=document.querySelector('#tblBar').classList.contains('show');return{selBefore,selAfter,barBefore,barAfter};})()`);
ok('T3 点其他单元格释放选中',t3&&t3.selBefore===3&&t3.barBefore&&t3.selAfter===0&&!t3.barAfter,JSON.stringify(t3));

// T4 列表回车生成同级项，编号连续不丢失
const t4=await ev(`(()=>{const ed=document.querySelector('#editor');const fire=tag=>{ed.innerHTML='<'+tag+'><li id="la">测试</li></<'+tag+'>';const li=document.querySelector('#la');const r=document.createRange();r.selectNodeContents(li);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);li.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return{sibling:li.parentElement.children.length,html:ed.innerHTML};};return{ol:fire('ol'),ul:fire('ul')};})()`);
ok('T4 列表回车生成同级项且编号保留',t4&&t4.ol.sibling===2&&t4.ul.sibling===2,JSON.stringify(t4));

// T5 三个颜色按钮同组、对齐与列表分隔
const t5=await ev(`(()=>{const els=[...document.querySelector('#dfInner').children];const pos=f=>els.findIndex(x=>{const y=x.dataset&&x.dataset.f;return y===f||(x.querySelector&&x.querySelector('[data-f="'+f+'"]'));});const a=pos('color-apply'),b=pos('highlight-apply'),c=pos('cellcolor-apply'),d=pos('align'),e=pos('list');const between=(i,j)=>els.slice(i+1,j).some(x=>x.classList&&x.classList.contains('df-sep'));return{a,b,c,d,e,sameGroup:!between(a,b)&&!between(b,c),alignSep:between(d,e)};})()`);
ok('T5 颜色同组且列表紧跟对齐',t5&&t5.sameGroup&&t5.a<t5.b&&t5.b<t5.c&&t5.d===t5.e-1,JSON.stringify(t5));

// T6 版本 V1.7
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(200);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T6 版本 V1.7 且日志已记录',t6&&t6.v==='V4.5.30'&&t6.has,JSON.stringify(t6));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
