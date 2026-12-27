import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9083;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9719;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r83e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 450) : '')); };
const reset = html => `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');ed.innerHTML=${JSON.stringify(html)};initAllBlocks(ed);await w(230);})()`;

// T1 表格里 data-person 人员 chip 的笔记能出现在模块相关笔记
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='all';renderSidebar();await w(300);
newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<h2>示例周报</h2><p>示例需求</p><div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody>'+
  '<tr><th>日期</th><th>工作</th></tr>'+
  '<tr><td>20261214</td><td>多级审批站内信模板和埋点，fr <span class="cc-chip cc-person" contenteditable="false" data-person="苏明远">苏明远</span></td></tr>'+
  '</tbody></table></div></div>';
initAllBlocks(ed);await w(220);
state.people = state.people || []; if (!state.people.includes('苏明远')) state.people.push('苏明远');
markDirty();await w(1800);
state.view='contacts';renderSidebar();await w(2800);
const f=document.querySelector('#contactsFrame');const fw=f.contentWindow;
const list=fw.contactsApp.getData().contacts;
const zj=list.find(c=>c.name==='苏明远');
const notes=zj?fw.contactsApp.getData().notes.filter(n=>n.segments.some(s=>s.type==='mention'&&s.id===zj.id)):[];
fw.contactsApp.openContact(zj?zj.id:'');await w(400);
const all=fw.contactsApp.getData().notes.map(n=>({t:n.title,m:n.segments.filter(s=>s.type==='mention').map(s=>s.name),c:n.segments.length}));
return{hasZj:!!zj,notes:notes.length,cards:fw.document.querySelectorAll('.note-card').length,all,docTitle:($('#docTitle')||{}).value,active:activeDocId};})()`);
ok('T1 表格内 data-person 提及进入相关笔记', t1 && t1.hasZj && t1.notes >= 1 && t1.cards >= 1, JSON.stringify(t1));

// T2 收起状态三角不再常显（无 .hfold:focus 规则）
await ev(`(${reset('<p>前言</p><h2>标题一</h2><p>内容</p><h2>标题二</h2><p>内容二</p>')})`);
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const h=document.querySelector('#editor h2');
const b=h.querySelector('.hfold');h.querySelector('.hfold').click();await w(200);
const afterCollapse={cls:h.className,op:getComputedStyle(b).opacity,focus:h===document.activeElement,caret:h.classList.contains('caret-here')};
// 点正文移开
document.querySelector('#editor p').focus();await w(220);
const afterBlur={op:getComputedStyle(b).opacity,caret:h.classList.contains('caret-here')};
let focusRule=false;
for(const sh of document.styleSheets){let rs;try{rs=sh.cssRules}catch(e){continue}
 for(const r of rs){if(r.selectorText&&/\\.hfold:focus/.test(r.selectorText)&&r.style.opacity==='1')focusRule=true;}}
return{afterCollapse,afterBlur,focusRule};})()`);
ok('T2 收起态三角常显/展开态隐藏', t2 && t2.afterCollapse.cls.includes('fold-collapsed') && !t2.focusRule
  && parseFloat(t2.afterCollapse.op) > 0.9 && parseFloat(t2.afterBlur.op) > 0.9, JSON.stringify(t2));

// T3 版本
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='all';renderSidebar();openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T3 版本 V4.5.30', t3 && t3.v === 'V4.5.30', JSON.stringify(t3));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
