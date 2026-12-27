import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9125;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9778;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,950', '--user-data-dir=/tmp/r122e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 800) : '')); };

// 打开新版待办（滴答清单方案）
const boot = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.todoBoardOn=true;state.todoData=null;state.todoItems=[];state.view='todo';renderSidebar();showToolPanes();await wait(2400);
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f&&f.contentDocument,api=f&&f.contentWindow.TodoModule;
return{ok:!!api,title:d?d.title:'',src:f?f.getAttribute('src'):''};})()`);
ok('T0 待办独立模块加载新版 todo.html', boot && boot.ok && boot.src === 'todo.html?host=1' && boot.title.includes('滴答清单'), JSON.stringify(boot));

// T1 新版待办布局嵌入宿主：隐藏左侧轨道、显示清单侧栏/工作区/视图导航，数据升级为 v2（含 workspaces/stages）
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
const rail=d.querySelector('.rail'),side=d.querySelector('.sidebar'),sp=d.querySelector('.side-panel');
const nav=[...d.querySelectorAll('#sideNav .nav-item')].map(x=>x.textContent.replace(/\\s+/g,' ').trim());
const data=api.getData();
const fmt=getComputedStyle(document.querySelector('#docFmt')).display;
const main=document.querySelector('main').classList.contains('todo-mode');
return{rail:rail?getComputedStyle(rail).display:'missing',side:side?getComputedStyle(side).display:'missing',spW:Math.round(sp.getBoundingClientRect().width),nav,version:data.version,workspaces:(data.workspaces||[]).length,stages:(data.stages||[]).length,fmt,main,top:getComputedStyle(d.querySelector('#topbar')).display,quick:!!d.querySelector('#quickInput')};})()`);
ok('T1 新版待办嵌入宿主：轨道隐藏、工作区/清单侧栏与视图导航显示、数据升级 v2',
  t1 && t1.rail === 'none' && t1.side === 'flex' && t1.spW >= 180 && t1.nav.length >= 4 && t1.nav.join('|').includes('今天') && t1.nav.join('|').includes('最近7天') && t1.nav.join('|').includes('收集箱') && t1.nav.join('|').includes('摘要') && t1.version === 2 && t1.workspaces >= 1 && t1.stages >= 1 && t1.fmt === 'none' && t1.main && t1.top !== 'none' && t1.quick, JSON.stringify(t1));

// T2 自然语言快速添加：日期/优先级/标签/清单解析，任务行展示优先级条、日期与元信息
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
const lid=api.createList('工作');api.setView('list',lid);await wait(350);
const ta=d.querySelector('#quickInput');ta.focus();
ta.value='明天下午 3 点 写周报 !高 #工作 @工作';ta.dispatchEvent(new Event('input',{bubbles:true}));await wait(180);
const hint=d.querySelector('#qaHint')?.textContent||'';
ta.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await wait(700);
const data=api.getData();const task=data.tasks.find(x=>x.title==='写周报');
const row=task?d.querySelector('.task[data-id="'+task.id+'"]'):null;
const now=new Date();const tomorrow=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
const dueDate=task&&task.due?new Date(task.due):null;
const isTomorrow=!!dueDate&&dueDate.getDate()===tomorrow.getDate()&&dueDate.getHours()===15&&dueDate.getMinutes()===0;
const noteId=api.addTask({title:'带描述任务',notes:'这是任务描述',listId:lid});await wait(350);
const nrow=d.querySelector('.task[data-id="'+noteId+'"]');
const nchk=nrow&&nrow.querySelector('.tcheck');
const noteCheck={isToggle:!!(nchk&&nchk.dataset.act==='toggle'&&nchk.getAttribute('role')==='checkbox'&&!nchk.classList.contains('is-note')),border:nchk?getComputedStyle(nchk).borderTopWidth:'',notesShown:!!(nrow&&nrow.querySelector('.t-notes')?.textContent.includes('这是任务描述'))};
return{lid,workListId:api.getData().lists.find(l=>l.name==='工作')?.id||'',task:task?{title:task.title,due:task.due,priority:task.priority,tags:task.tags,listId:task.listId}:null,isTomorrow,hint,noteCheck,
 prioBar:row?!!row.querySelector('.prio-bar'):false,dueText:row?.querySelector('.t-due')?.textContent||'',meta:row?.querySelector('.t-meta')?.textContent||'',synced:(state.todoData.tasks||[]).some(x=>x.title==='写周报')};})()`);
ok('T2 自然语言快速添加（日期/优先级/标签/清单）并展示日期、优先级条与元信息，写回宿主数据',
  t2 && t2.task && t2.task.priority === 3 && t2.task.tags.includes('工作') && t2.task.listId === t2.workListId && t2.isTomorrow && t2.prioBar && t2.noteCheck && t2.noteCheck.isToggle && t2.noteCheck.border !== '0px' && t2.noteCheck.notesShown && t2.dueText.includes('明天') && t2.meta.includes('#工作') && t2.synced, JSON.stringify(t2));

// T3 任务详情抽屉：添加子任务、勾选完成，主任务完成状态与完成时间写回宿主
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
const task=api.getData().tasks.find(x=>x.title==='写周报');
api.openTask(task.id);await wait(350);
const dr=d.querySelector('#drawer');const open=dr&&dr.getAttribute('aria-hidden')==='false';
const si=d.querySelector('#subtaskInput');si.value='整理本周进展';si.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await wait(350);
const subRow=d.querySelector('.sub-row');if(subRow){const c=subRow.querySelector('.tcheck');if(c)c.click();}await wait(300);
let t=api.getData().tasks.find(x=>x.id===task.id);
const subInfo=t.subtasks&&t.subtasks.length?{n:t.subtasks.length,done:t.subtasks[0].done,title:t.subtasks[0].title}:null;
const workList=api.getData().lists.find(l=>l.name==='工作');if(workList)api.setView('list',workList.id);await wait(350);
const row=d.querySelector('.task[data-id="'+task.id+'"]');const chk=row&&row.querySelector('.tcheck');if(chk)chk.click();await wait(450);
t=api.getData().tasks.find(x=>x.id===task.id);
const host=state.todoData.tasks.find(x=>x.id===task.id);
const row2=d.querySelector('.task[data-id="'+task.id+'"]');return{open,subInfo,done:t.done,completedAt:!!t.completedAt,hostDone:host&&host.done,rowDone:!!(row2&&row2.classList.contains('is-done')),subDone:!!(row2&&/1\\/1/.test(row2.textContent))};})()`);
ok('T3 新版详情抽屉：添加/完成子任务并勾选主任务，完成状态与进度同步宿主数据',
  t3 && t3.open && t3.subInfo && t3.subInfo.n === 1 && t3.subInfo.title === '整理本周进展' && t3.subInfo.done === true && t3.done === true && t3.completedAt && t3.hostDone === true && t3.rowDone === true && t3.subDone === true, JSON.stringify(t3));

// T4 看板视图：分组列（未分组/待处理/进行中/已完成）、卡片展示与切换回列表
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
api.setView('smart','week');await wait(350);
api.setMode('board');await wait(500);
const cols=[...d.querySelectorAll('.board-col')].map(c=>(c.querySelector('.board-col-head')?.textContent||'').replace(/\\s+/g,' ').trim());
const mode1=api.getMode();const data=api.getData();const stages=(data.stages||[]).map(s=>s.id+':'+s.name);
const addBtn=!!d.querySelector('#boardAddStage');
// 通过列内 + 快速添加任务到「进行中」列
const col=d.querySelector('[data-coladd="st_doing"]')||d.querySelector('.col-add');
if(col)col.click();await wait(250);
const ta=d.querySelector('#quickInput');const pop=ta&&d.querySelector('.add-wrap')&&getComputedStyle(d.querySelector('.add-wrap')).display!=='none';
if(ta){ta.value='看板新任务';ta.dispatchEvent(new Event('input',{bubbles:true}));await wait(120);ta.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));}await wait(450);
const cards=[...d.querySelectorAll('.bcard')].map(c=>c.textContent.trim());
const nt=api.getData().tasks.find(x=>x.title==='看板新任务');
const stageId=nt?nt.stageId:null;
api.setMode('list');await wait(300);
return{cols,mode1,stages,addBtn,pop,cardsHas:cards.some(x=>x.includes('看板新任务')),stageId,mode2:api.getMode()};})()`);
ok('T4 新版看板视图：展示阶段列与卡片，列内快速添加任务落到对应阶段，可切回列表',
  t4 && t4.mode1 === 'board' && t4.cols.length >= 4 && t4.cols.join('|').includes('未分组') && t4.stages.some(x=>x.includes('doing')||x.includes('进行中')) && t4.addBtn && t4.cardsHas && t4.stageId === 'st_doing' && t4.mode2 === 'list', JSON.stringify(t4));

// T5 关闭并重新打开待办：新版数据（任务/子任务/清单/阶段）经宿主持久化后完整恢复
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.todoBoardOn=false;state.view='all';showToolPanes();await wait(250);
state.settings.todoBoardOn=true;state.view='todo';showToolPanes();await wait(2200);
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f&&f.contentDocument,api=f&&f.contentWindow.TodoModule;
const data=api?api.getData():{tasks:[]};
const task=data.tasks.find(x=>x.title==='写周报');
const nt=data.tasks.find(x=>x.title==='看板新任务');
return{api:!!api,found:!!task,done:task&&task.done,subs:task&&task.subtasks?task.subtasks.length:0,stage:nt?nt.stageId:null,tags:task?task.tags.join(','):'',hostHas:(state.todoData.tasks||[]).some(x=>x.title==='写周报')};})()`);
ok('T5 重开待办模块后新版数据经宿主 localStorage 恢复（任务/子任务/标签/阶段保留）',
  t5 && t5.api && t5.found && t5.done === true && t5.subs === 1 && t5.stage === 'st_doing' && t5.tags.includes('工作') && t5.hostHas, JSON.stringify(t5));

// T6 主题同步：宿主深浅色切换传递给新版待办
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
api.setTheme('dark');await wait(120);const dark=d.documentElement.dataset.theme;
api.setTheme('light');await wait(120);const light=d.documentElement.dataset.theme;
return{dark,light,hasDarkCss:!!Array.from(d.querySelectorAll('style')).find(s=>s.textContent.includes('html[data-theme="dark"]'))};})()`);
ok('T6 新版待办主题跟随宿主（浅色/深色）', t6 && t6.dark === 'dark' && t6.light === 'light' && t6.hasDarkCss, JSON.stringify(t6));

console.log('errors:', errs.length, errs.slice(0, 3));
console.log('RESULT', R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill();
process.exit(R.every(x => x.p) && errs.length === 0 ? 0 : 1);
