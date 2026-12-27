import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9061;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9669;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r60e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 430) : '')); };

// T1 待办是独立模块：无笔记选中态、大纲热区隐藏、抽屉收起
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.todoBoardOn=true;state.view='todo';renderSidebar();await wait(1500);
const main=document.querySelector('.main');
const active=document.querySelectorAll('#sbList .doc-item.active').length;
// 模拟鼠标移到右侧热区（即使不可见也派发事件）
const peek=document.querySelector('#outlinePeek');
peek.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));await wait(300);
const o=document.querySelector('#outline');
return{active,mainTodo:main.classList.contains('todo-mode'),
 peekDisp:getComputedStyle(peek).display,
 outlineDisp:getComputedStyle(o).display,outlineShow:o.classList.contains('show'),
 drawerShow:document.querySelector('#historyDrawer').classList.contains('show'),
 outlineOpen:main.classList.contains('outline-open'),drawerOpen:main.classList.contains('drawer-open')};})()`);
ok('T1 待办独立：无笔记选中/无右侧唤出', t1 && t1.active === 0 && t1.mainTodo && t1.peekDisp === 'none' && t1.outlineDisp === 'none' && !t1.drawerShow && !t1.outlineOpen && !t1.drawerOpen, JSON.stringify(t1));

// T2 打开历史抽屉后进待办：自动收起
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.view='all';renderSidebar();await wait(300);openDoc(activeDocId,{force:true});await wait(200);
toggleHistory(true);document.querySelector('#btnOutline').click();await wait(300);
const before={drawer:document.querySelector('#historyDrawer').classList.contains('show'),outline:document.querySelector('#outline').classList.contains('show')};
state.view='todo';renderSidebar();await wait(500);
const after={drawer:document.querySelector('#historyDrawer').classList.contains('show'),outline:document.querySelector('#outline').classList.contains('show'),
 outlineOpen:document.querySelector('.main').classList.contains('outline-open')};
return{before,after};})()`);
ok('T2 进待办自动收起笔记抽屉', t2 && t2.before.drawer && t2.before.outline && !t2.after.drawer && !t2.after.outline && !t2.after.outlineOpen, JSON.stringify(t2));

// T3 笔记最右侧无阴影（大纲 / 历史抽屉）
const t3 = await ev(`(()=>{const o=getComputedStyle(document.querySelector('#outline')).boxShadow;
const d=getComputedStyle(document.querySelector('#historyDrawer')).boxShadow;
return{outline:o,drawer:d};})()`);
ok('T3 右侧无阴影', t3 && t3.outline === 'none' && t3.drawer === 'none', JSON.stringify(t3));

// T4 回到文档视图后，文档恢复选中 & 大纲仍可用
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.view='all';renderSidebar();await wait(400);
const active=document.querySelectorAll('#sbList .doc-item.active').length;
const peekDisp=getComputedStyle(document.querySelector('#outlinePeek')).display;
const o=document.querySelector('#outline');
o.classList.add('show');const canShow=getComputedStyle(o).display!=='none';o.classList.remove('show');
return{active,peekDisp,canShow,mainTodo:document.querySelector('.main').classList.contains('todo-mode')};})()`);
ok('T4 文档视图恢复', t4 && t4.active >= 1 && t4.peekDisp !== 'none' && t4.canShow && !t4.mainTodo, JSON.stringify(t4));

// T5 小记同样是独立模块（无右侧唤出）
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.quickNotesOn=true;state.view='notes';renderSidebar();await wait(1200);
const main=document.querySelector('.main');
const active=document.querySelectorAll('#sbList .doc-item.active').length;
return{active,peekDisp:getComputedStyle(document.querySelector('#outlinePeek')).display,
 outlineDisp:getComputedStyle(document.querySelector('#outline')).display,notesMode:main.classList.contains('notes-mode')};})()`);
ok('T5 小记独立模块', t5 && t5.active === 0 && t5.peekDisp === 'none' && t5.outlineDisp === 'none' && t5.notesMode, JSON.stringify(t5));

// T6 版本
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',v38:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T6 版本 V4.5.30', t6 && t6.v === 'V4.5.30' && t6.v38, JSON.stringify(t6));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
