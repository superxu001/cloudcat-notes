import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9103;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9754;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r103e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 表格内待办框与首行文字居中对齐（多行时只对齐第一行）
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(350);
const ed=document.querySelector('#editor');
const chip='<span class="cc-chip cc-event" contenteditable="false"><span class="cc-ico"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.2v3.4M16 3.2v3.4"/></svg></span><span class="cc-txt">周汇报会议</span></span>';
ed.innerHTML='<div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody><tr><td contenteditable="true"><div class="todo-item"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">1、周汇报，'+chip+' 这是一段很长的待办文字用于换行测试第二行以及第三行内容继续加长继续加长继续加长</div></div></td></tr></tbody></table></div></div>';
initAllBlocks(ed);await w(220);
const box=ed.querySelector('.todo-box'), txt=ed.querySelector('.todo-text'), chipEl=ed.querySelector('.cc-chip');
const R=el=>{const r=el.getBoundingClientRect();return{cy:+(r.top+r.height/2).toFixed(1),h:+r.height.toFixed(1),top:+r.top.toFixed(1)}};
const tn=[...txt.childNodes].find(n=>n.nodeType===3&&n.nodeValue.trim());
const rg=document.createRange();rg.setStart(tn,0);rg.setEnd(tn,tn.nodeValue.length);
const tr=rg.getBoundingClientRect();const firstCy=+(tr.top+tr.height/2).toFixed(1);
const br=R(box), cr=R(chipEl), tr2=R(txt);
return{box:br,firstLineCy:firstCy,chip:cr,txtBox:tr2,delta:+(Math.abs(br.cy-firstCy)).toFixed(1),chipDelta:+(Math.abs(cr.cy-firstCy)).toFixed(1),
  multiline:tr2.h>40};})()`);
ok('T1 表格内待办框对齐首行文字 + 胶囊居中对齐', t1 && t1.multiline && t1.delta <= 1.5 && t1.chipDelta <= 1.5, JSON.stringify(t1));

// T2 表格内文字 + 日期 / 日程胶囊 + 图标中心对齐
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
const chip=(cls,txt)=>'<span class="cc-chip '+cls+'" contenteditable="false"><span class="cc-ico"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17"/></svg></span><span class="cc-txt">'+txt+'</span></span>';
ed.innerHTML='<div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody><tr><td contenteditable="true">1、周汇报，'+chip('cc-event','周汇报会议')+' '+chip('cc-date','12月20日')+' 结束</td></tr></tbody></table></div></div>';
initAllBlocks(ed);await w(220);
const td=ed.querySelector('td');const chips=[...td.querySelectorAll('.cc-chip')];
const R=el=>{const r=el.getBoundingClientRect();return{cy:+(r.top+r.height/2).toFixed(1),h:+r.height.toFixed(1)}};
const tn=[...td.childNodes].find(n=>n.nodeType===3&&n.nodeValue.trim());
const rg=document.createRange();rg.setStart(tn,0);rg.setEnd(tn,tn.nodeValue.length);const tr=rg.getBoundingClientRect();const lineCy=+(tr.top+tr.height/2).toFixed(1);
const res=chips.map(c=>({chip:R(c).cy,ico:R(c.querySelector('.cc-ico')).cy,txt:R(c.querySelector('.cc-txt')).cy,va:getComputedStyle(c).verticalAlign}));
return{lineCy,res};})()`);
ok('T2 表格内日期/日程胶囊与文字及内部图标居中对齐', t2 && t2.res.length === 2 && t2.res.every(x => Math.abs(x.chip - t2.lineCy) <= 1.5 && Math.abs(x.ico - x.chip) <= 1 && Math.abs(x.txt - x.chip) <= 1 && x.va === 'middle'), JSON.stringify(t2));

// T3 思维笔记模式：顶栏隐藏，已保存移入工具条按钮区之前
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const ids=['btnFmtBar','btnOutline','btnHistory','btnStar','btnFind'];
const vis=id=>{const el=document.querySelector('#'+id);return el?getComputedStyle(el).display:'';};
const now=Date.now();
const doc={id:'mn_toolbar_test',title:'思维测试',content:'',folderId:null,star:false,tags:[],created:now,updated:now,mode:'mindnote',mindData:{title:'思维测试',root:{id:'n1',text:'中心主题',children:[],collapsed:false},view:'outline'}};
state.docs.unshift(doc);state.view='all';
openDoc(doc.id,{force:true});await w(300);
const top=document.querySelector('.topbar');
const dfSave=document.querySelector('#dfSaveState'),studio=document.querySelector('#dfInner [data-mf="studio"]');
const mn={cls:document.querySelector('#docWrap').classList.contains('mn-mode'),hidden:ids.map(vis),top:getComputedStyle(top).display,moreHidden:document.querySelector('#btnMore').offsetParent===null,saveHidden:document.querySelector('#saveState').offsetParent===null,
  dfSave:!!dfSave&&getComputedStyle(dfSave).display!=='none'&&dfSave.textContent.includes('已保存'),saveBeforeStudio:!!(dfSave&&studio&&dfSave.getBoundingClientRect().right<=studio.getBoundingClientRect().left+1)};
const normalDoc=state.docs.find(d=>d.id!=='mn_toolbar_test'&&!d.deleted&&d.mode!=='mindnote'&&d.mode!=='board');
openDoc(normalDoc.id,{force:true});await w(250);
const back={hidden:ids.map(vis),top:getComputedStyle(top).display};
state.docs=state.docs.filter(d=>d.id!=='mn_toolbar_test');renderSidebar();
return{mn,back};})()`);
ok('T3 思维笔记隐藏顶栏并把已保存移入工具条', t3 && t3.mn.cls && t3.mn.hidden.every(d=>d==='none') && t3.mn.top==='none' && t3.mn.moreHidden && t3.mn.saveHidden && t3.mn.dfSave && t3.mn.saveBeforeStudio && t3.back.hidden.every(d=>d!=='none') && t3.back.top!=='none', JSON.stringify(t3));

// T4 版本 V4.5.30 + 更新日志
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasAlign:!!(log&&log.textContent.includes('待办框'))};})()`);
ok('T4 版本 V4.5.30 + 更新日志', t4 && t4.v === 'V4.5.30' && t4.appVer === 'V4.5.30' && t4.hasLog && t4.hasAlign, JSON.stringify(t4));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
