import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms)); const P = 9639;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--remote-debugging-port=' + P, '--window-size=1440,900', '--user-data-dir=/tmp/s48' + P + '-' + Date.now(), 'file:///path/to/cloudcat/desktop/dist/index.html'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page'); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(1700);
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.quickNotesOn=true;state.settings.todoBoardOn=true;
state.quickNotes=[
 {id:'n1',text:'示例业务结算的核心是把示例单据、资金流和发票三者对齐 #灵感 #合规',ts:Date.now()-3600000,pinned:true},
 {id:'n2',text:'小记要像 flomo 一样：先记下来，再靠标签慢慢长成知识网络 #产品',ts:Date.now()-7200000},
 {id:'n3',text:'读到一个说法：好的工具应该降低记录的门槛，而不是增加整理的成本 #读书',ts:Date.now()-86400000},
 {id:'n4',text:'示例项目 开放平台先做单据同步，再做计价，最后做结算 #工作',ts:Date.now()-90000000}];
state.noteTag='all';state.noteQuery='';
const D=o=>{const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()+o);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
state.todoProjects=['收集箱','工作','生活'];
state.todoItems=[
 {id:'t1',title:'完成 示例项目 单据同步接口联调',group:'待办',done:false,ts:Date.now()-5000,due:D(0),prio:1,project:'工作',note:'与开放平台联调',star:true},
 {id:'t2',title:'整理示例业务开票合规材料',group:'待办',done:false,ts:Date.now()-4000,due:D(-1),prio:2,project:'工作'},
 {id:'t3',title:'优化编辑器鼠标跟手',group:'进行中',done:false,ts:Date.now()-3000,due:D(1),prio:1,project:'收集箱',note:'合帧 + 去 innerText'},
 {id:'t4',title:'周末带孩子去公园',group:'待办',done:false,ts:Date.now()-2000,due:D(3),prio:3,project:'生活'},
 {id:'t5',title:'替换 APP 图标',group:'已完成',done:true,ts:Date.now()-1000,doneAt:Date.now(),project:'收集箱'}];
state.todoProject='';state.todoFilter='all';state.todoSort='manual';state.todoView='list';
state.view='todo';showToolPanes();renderSidebar();await wait(400);})()`);
await sleep(500); await send('Page.enable');
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('/tmp/ui-v31-todo.png', Buffer.from(shot.result.data, 'base64'));
await ev(`(()=>{state.view='board';})()`); await sleep(150);
await ev(`(()=>{state.todoView='board';state.view='todo';showToolPanes();})()`); await sleep(400);
const shot3 = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('/tmp/ui-v31-todo-board.png', Buffer.from(shot3.result.data, 'base64'));
await ev(`(()=>{state.view='notes';showToolPanes();})()`); await sleep(400);
const shot2 = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('/tmp/ui-v31-notes.png', Buffer.from(shot2.result.data, 'base64'));
console.log('saved 3 shots');
ws.close(); chrome.kill(); process.exit(0);
