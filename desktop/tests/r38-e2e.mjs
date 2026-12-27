import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9039;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9610;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r38e'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,150):''));};

// T1 优先级图标不再是 undefined 且有 SVG
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p><br></p>';const p=ed.querySelector('p');
const r=document.createRange();r.selectNodeContents(p);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);openSlash();
const g=[...document.querySelectorAll('.gitem')].find(x=>x.dataset.cmd==='priority');
const svg=g&&g.querySelector('svg');const out={hasSvg:!!svg,txt:g?g.textContent.trim():'',iconDef:!!ICONS.priority,undef:(g?g.textContent:'').includes('undefined')};
closeSlash();return out;})()`);
ok('T1 优先级图标正常显示',t1&&t1.hasSvg&&t1.iconDef&&!t1.undef&&t1.txt.includes('优先级'),JSON.stringify(t1));

// T2 表格单元格内引用日程不外溢
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.scheduleBoard=true;state.events=[{id:'e1',title:'日程甲',start:'2026-12-12 10:00',end:'2026-12-12 11:00',color:'#00b96b'}];
const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(2,2));initAllBlocks(ed);
const td=ed.querySelector('tbody tr td');td.textContent='';
const r=document.createRange();r.selectNodeContents(td);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);
openEventPicker();await wait(200);
const it=document.querySelector('#wkEvents .wk-item');it&&it.click();await wait(250);
const chip=ed.querySelector('.cc-event');
return{inTable:!!(chip&&chip.closest('td')),outside:ed.querySelectorAll(':scope > .cc-event').length};})()`);
ok('T2 表格内引用日程不外溢',t2&&t2.inTable&&t2.outside===0,JSON.stringify(t2));

// T3 优先级可插入文字中间（不是只到段首）
const t3=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="pz">前面文字中间这里后面文字</p>';
const p=document.querySelector('#pz');const tn=p.firstChild;
const r=document.createRange();r.setStart(tn,6);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);
insertPriority(PRIORITIES[0]);
const chip=p.querySelector('.prio-chip');
const before=chip?chip.previousSibling:null;
return{exists:!!chip,atStart:(p.firstChild===chip),beforeText:before?before.nodeValue:''};})()`);
ok('T3 优先级可插入任意位置',t3&&t3.exists&&!t3.atStart&&t3.beforeText.includes('前面文字'),JSON.stringify(t3));

// T4 段首插入（光标在段首时仍在段首）
const t4=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="p0">段首位置</p>';
const p=document.querySelector('#p0');const r=document.createRange();r.setStart(p.firstChild,0);r.collapse(true);
const s=getSelection();s.removeAllRanges();s.addRange(r);insertPriority(PRIORITIES[1]);
const chip=p.querySelector('.prio-chip');return{atStart:p.firstElementChild===chip,prio:chip?chip.dataset.prio:''};})()`);
ok('T4 段首插入仍在段首',t4&&t4.atStart&&t4.prio==='p1',JSON.stringify(t4));

// T5 底部「引用本文档」反向链接
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const docs=state.docs;const target=docs[1];const src=docs[0];
openDoc(docs[2].id,{force:true});await wait(200);
src.content='<p>引用 <a class="wiki-link" data-doc="'+target.id+'" href="#doc='+target.id+'">'+target.title+'</a> 结束</p>';
persist();openDoc(target.id,{force:true});await wait(400);
const box=document.getElementById('backlinks');
return{hidden:box.hidden,count:box.querySelectorAll('.bl-item').length,title:box.querySelector('.bl-t')?box.querySelector('.bl-t').textContent:'',ctx:box.querySelector('.bl-ctx')?box.querySelector('.bl-ctx').textContent:''};})()`);
ok('T5 底部展示引用本文档',t5&&!t5.hidden&&t5.count>=1&&t5.title.length>0&&t5.ctx.length>0,JSON.stringify(t5));

// T6 无引用时不显示
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));state.docs.forEach(d=>{if(d.id!==state.docs[2].id)d.content='<p>干净内容</p>';});
openDoc(state.docs[2].id,{force:true});await wait(350);const box=document.getElementById('backlinks');return{hidden:box.hidden};})()`);
ok('T6 无引用时隐藏面板',t6&&t6.hidden,JSON.stringify(t6));

// T7 版本 V2.3
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T7 版本 V2.3 且日志已记录',t7&&t7.v==='V4.5.30'&&t7.has,JSON.stringify(t7));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
