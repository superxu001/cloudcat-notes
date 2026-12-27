import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9059;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9664;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r59e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 420) : '')); };

// T1 独立模块：保留模块侧栏/顶栏，隐藏笔记顶栏，内容铺满
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.todoBoardOn=true;state.view='todo';renderSidebar();await wait(2400);
const pane=document.querySelector('#todoPane'),f=pane.querySelector('iframe.todo-frame');
let api=false,view=null,data=null,d=null;
try{d=f.contentDocument;api=!!f.contentWindow.TodoModule;view=f.contentWindow.TodoModule.getView();data=f.contentWindow.TodoModule.getData();}catch(e){}
const cw=document.querySelector('#docWrap'),main=document.querySelector('.main');
const ib=f.getBoundingClientRect(),pb=pane.getBoundingClientRect(),mb=main.getBoundingClientRect();
const content=d?d.querySelector('.content'):null,inner=d?d.querySelector('.content-inner'):null;
const cr=content?content.getBoundingClientRect():null,ir=inner?inner.getBoundingClientRect():null;
return{pane:!pane.hidden,src:f.getAttribute('src'),api,view:view&&view.type,
 tasks:data?data.tasks.length:-1,
 side:d?getComputedStyle(d.querySelector('.sidebar')).display:null,
 sideFixed:d?getComputedStyle(d.querySelector('.sidebar')).position:null,
 sideClose:d?getComputedStyle(d.querySelector('.side-close')).display:null,
 modTop:d?getComputedStyle(d.querySelector('.topbar')).display:null,
 nbTop:getComputedStyle(document.querySelector('.topbar')).display,
 fmt:getComputedStyle(document.querySelector('#docFmt')).display,
 mainTodo:main.classList.contains('todo-mode'),
 iw:Math.round(ib.width),ih:Math.round(ib.height),mw:Math.round(mb.width),mh:Math.round(mb.height),
 gapW:Math.round((cr&&ir)?(cr.right-ir.right):-1),gapL:Math.round((cr&&ir)?(ir.left-cr.left):-1),
 bg:getComputedStyle(document.querySelector('#docWrap')).backgroundColor,
 ibg:d?getComputedStyle(d.querySelector('.main')).backgroundColor:null};})()`);
ok('T1 待办独立模块布局', t1 && t1.pane && t1.src === 'todo.html?host=1' && t1.api && t1.view === 'today' && t1.tasks === 0 && t1.side === 'flex' && t1.sideFixed === 'static' && t1.sideClose === 'none' && t1.modTop === 'block' && t1.nbTop === 'none' && t1.fmt === 'none' && t1.mainTodo && Math.abs(t1.iw - t1.mw) < 4 && Math.abs(t1.ih - t1.mh) < 80 && t1.gapW <= 26 && t1.gapL <= 26 && t1.bg === t1.ibg, JSON.stringify(t1));

// T2 模块侧栏切换视图（保留原方案的导航）
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
const nav=d.querySelector('.nav-item[data-id="week"]');if(nav)nav.click();await wait(600);
const v1=api.getView().type;
const inbox=d.querySelector('.nav-item[data-id="inbox"]');if(inbox)inbox.click();await wait(500);
const v2=api.getView().type;
const done=d.querySelector('.nav-item[data-id="completed"]');if(done)done.click();await wait(500);
const v3=api.getView().type;
const active=d.querySelector('.nav-item.is-active');const actId=active?active.dataset.id:'';
return{v1,v2,v3,actId,count:d.querySelectorAll('.nav-item').length};})()`);
ok('T2 模块侧栏视图切换', t2 && t2.v1 === 'week' && t2.v2 === 'inbox' && t2.v3 === 'completed' && t2.actId === 'completed' && t2.count >= 4, JSON.stringify(t2));

// T3 模块内搜索与新建清单
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
api.setView('smart','today');await wait(400);
api.addTask({title:'周会纪要整理',due:new Date().toISOString().slice(0,10)+'T18:00:00',priority:3});
await wait(600);
const si=d.querySelector('#searchInput');
si.value='周会';si.dispatchEvent(new Event('input',{bubbles:true}));await wait(500);
const hit=d.querySelectorAll('.task').length;
si.value='不存在';si.dispatchEvent(new Event('input',{bubbles:true}));await wait(500);
const none=d.querySelectorAll('.task').length;
si.value='';si.dispatchEvent(new Event('input',{bubbles:true}));await wait(400);
const cleared=d.querySelectorAll('.task').length;
const id=api.createList('测试清单');
api.setView('list', id);await wait(500);
const inNav=[...d.querySelectorAll('.nav-item[data-list-id]')].map(x=>x.dataset.listId).includes(id);
const lists=api.getLists().map(l=>l.name);
return{hit,none,cleared,inNav,lists,view:api.getView().type};})()`);
ok('T3 搜索与清单', t3 && t3.hit === 1 && t3.none === 0 && t3.cleared >= 1 && t3.inNav && t3.lists.includes('测试清单') && t3.view === 'list', JSON.stringify(t3));

// T4 数据写回 notes
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),api=f.contentWindow.TodoModule;
const before=(state.todoData&&state.todoData.tasks||[]).length;
api.addTask({title:'写周报',priority:2,tags:['工作']});
await wait(700);
const after=(state.todoData&&state.todoData.tasks||[]).length;
const saved=(state.todoData.tasks||[]).some(t=>t.title==='写周报');
const d=f.contentDocument;
const sideCount=(d.querySelector('[data-count="inbox"]')||{}).textContent||'';
return{before,after,saved,sideCount};})()`);
ok('T4 变更写回并落盘', t4 && t4.after === t4.before + 1 && t4.saved, JSON.stringify(t4));

// T5 列表 / 看板（模块顶栏）
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
api.setView('smart','week');await wait(500);
const seg=d.querySelector('.seg');const segShown=seg&&getComputedStyle(seg).display!=='none';
const boardBtn=d.querySelector('.seg button[data-mode="board"]');if(boardBtn)boardBtn.click();await wait(600);
const m1=api.getMode(),board=!!d.querySelector('.board')||d.querySelector('#taskArea').classList.contains('is-board-wrap');
const listBtn=d.querySelector('.seg button[data-mode="list"]');if(listBtn)listBtn.click();await wait(500);
const m2=api.getMode();
return{segShown,m1,board,m2,tasks:d.querySelectorAll('.task').length};})()`);
ok('T5 列表看板切换', t5 && t5.segShown && t5.m1 === 'board' && t5.board && t5.m2 === 'list', JSON.stringify(t5));

// T6 旧数据迁移
const t6 = await ev(`(()=>{state.todoData=null;
state.todoItems=[{id:'old1',title:'旧任务',due:'2026-12-20',prio:1,project:'工作',note:'备注'},{id:'old2',title:'已完成旧任务',done:true}];
migrateTodoData();
const d=state.todoData;
return{lists:d.lists.map(l=>l.name),tasks:d.tasks.length,first:d.tasks[0],workList:d.lists.find(l=>l.name==='工作')};})()`);
ok('T6 旧待办数据迁移', t6 && t6.tasks === 2 && t6.lists.includes('收集箱') && t6.lists.includes('工作') && t6.first.priority === 3 && t6.first.listId === t6.workList.id && t6.first.due.indexOf('T') > 0, JSON.stringify(t6));

// T7 版本与日志
const t7 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',has:log&&log.textContent.includes('V4.5.30'),todo:log&&log.textContent.includes('待办')};})()`);
ok('T7 版本 V4.5.30 且日志含待办替换', t7 && t7.v === 'V4.5.30' && t7.has && t7.todo, JSON.stringify(t7));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
