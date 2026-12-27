import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9045;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9626;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r44e'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,170):''));};

// T1 标签与更新信息同一行
const t1=await ev(`(()=>{const doc=getDoc(activeDocId);doc.tags=['多级审批'];renderMeta&&renderMeta();
if(typeof renderDocMeta==='function')renderDocMeta();
const meta=document.getElementById('docMeta');const row=meta.querySelector('.meta-row');
const tag=meta.querySelector('.tag-row'),info=meta.querySelector('.meta-info-row');
if(!row)return{noRow:1};
const rr=row.getBoundingClientRect(),tr=tag.getBoundingClientRect(),ir=info.getBoundingClientRect();
return{sameRow:Math.abs((tr.top+tr.height/2)-(ir.top+ir.height/2))<8,tagLeft:tr.left<ir.left,hasTag:tag.textContent.includes('多级审批')};})()`);
ok('T1 标签与更新信息同一行',t1&&t1.sameRow&&t1.hasTag&&t1.tagLeft,JSON.stringify(t1));

// T2 日期/日程/提醒均为胶囊
const t2=await ev(`(()=>{const ed=document.querySelector('#editor');
const tm=new Date(Date.now()+86400000).toISOString().slice(0,10);
ed.innerHTML='<p><span class="cc-chip cc-date" contenteditable="false" data-date="2026-12-20"><span class="cc-ico"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/></svg></span><span class="cc-txt">12月20日</span></span> <span class="cc-chip cc-event" contenteditable="false" data-eid="x"><span class="cc-ico"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/></svg></span><span class="cc-txt">评审</span></span> <span class="cc-chip cc-date has-remind" contenteditable="false" data-date="'+tm+'" data-remind="'+tm+' 09:00"><span class="cc-ico"><svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/></svg></span><span class="cc-txt">明天 09:00</span></span></p>';
const get=sel=>{const el=ed.querySelector(sel);return el?parseInt(getComputedStyle(el).borderRadius):0;};
return{date:get('.cc-date:not(.has-remind)'),event:get('.cc-event'),remind:get('.has-remind')};})()`);
ok('T2 日期/日程/提醒都是胶囊',t2&&t2.date>=100&&t2.event>=100&&t2.remind>=100,JSON.stringify(t2));

// T3 表格字号与正文一致
const t3=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(2,2));initAllBlocks(ed);
const td=ed.querySelector('td');const th=ed.querySelector('th');
const fs=parseFloat(getComputedStyle(td).fontSize),hfs=parseFloat(getComputedStyle(th).fontSize);
const body=parseFloat(getComputedStyle(ed).fontSize);
return{td:fs,th:hfs,body};})()`);
ok('T3 表格字号跟随正文',t3&&Math.abs(t3.td-t3.body)<0.6&&Math.abs(t3.th-t3.body)<0.6,JSON.stringify(t3));

// T4 列宽把手与列边界对齐（含合并表头）
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(3,2));initAllBlocks(ed);
const blk=ed.querySelector('.table-blk');const tb=blk.querySelector('table');
// 制造合并表头
const r0=tb.rows[0];r0.cells[0].colSpan=2;
syncColHandles(blk);await wait(200);
const scroller=blk.querySelector('.tbl-scroll');
const handles=[...scroller.querySelectorAll('.col-handle')];
const sRect=scroller.getBoundingClientRect();
// 用「cells 最多的一行」校验每个把手是否压在列线上
let row=tb.rows[0];for(const r of Array.from(tb.rows)){if(r.cells.length>row.cells.length)row=r;}
const errs=[];handles.forEach((h,i)=>{const c=row.cells[i];if(!c)return;
const cr=c.getBoundingClientRect();const hr=h.getBoundingClientRect();
// 最后一列把手为避开滚动条故意内收 5.5px（见 .col-handle.is-last），单独放宽
const isLast=i===row.cells.length-1;const tol=isLast?7:2;errs.push(Math.abs((hr.left+hr.width/2)-cr.right)>tol?Math.round(Math.abs((hr.left+hr.width/2)-cr.right)):0);});
return{count:handles.length,cells:row.cells.length,maxErr:Math.max(...errs)};})()`);
ok('T4 列宽把手与列边界对齐',t4&&t4.count===t4.cells&&t4.maxErr<=2,JSON.stringify(t4));

// T5 优先级右侧可落光标
const t5=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="pp">设定</p>';
const p=document.querySelector('#pp');const r=document.createRange();r.selectNodeContents(p);r.collapse(false);
const s=getSelection();s.removeAllRanges();s.addRange(r);
insertPriority(PRIORITIES[0]);
const chip=p.querySelector('.prio-chip');
// 模拟点右半边
const cr=chip.getBoundingClientRect();
chip.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,clientX:Math.round(cr.right-3),clientY:Math.round(cr.top+6)}));
const sel=getSelection();const range=sel.rangeCount?sel.getRangeAt(0):null;
const afterChip=range?(()=>{const n=range.startContainer;if(n.nodeType===3)return chip.nextSibling===n||(n.previousSibling===chip);return false;})():false;
const menu=document.querySelector('.ctx-menu');if(menu)menu.remove();
return{afterChip,menuOpened:!!menu};})()`);
ok('T5 优先级右侧可落光标',t5&&t5.afterChip&&!t5.menuOpened,JSON.stringify(t5));

// T6 转待办保留优先级样式
const t6=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="pt">设</p>';
const p=document.querySelector('#pt');const r=document.createRange();r.selectNodeContents(p);r.collapse(false);
const s=getSelection();s.removeAllRanges();s.addRange(r);
insertPriority(PRIORITIES[0]);
makeTodo();
const item=ed.querySelector('.todo-item');const chip=item?item.querySelector('.prio-chip'):null;
return{hasTodo:!!item,hasPrio:!!chip,prioText:chip?chip.textContent.trim():'',raw:item?item.querySelector('.todo-text').innerHTML.slice(0,80):''};})()`);
ok('T6 转待办保留优先级样式',t6&&t6.hasTodo&&t6.hasPrio,JSON.stringify(t6));

// T7 版本 V2.9
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T7 版本 V2.9 且日志已记录',t7&&t7.v==='V4.5.30'&&t7.has,JSON.stringify(t7));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
