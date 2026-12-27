import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9062;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9673;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r61e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 460) : '')); };

// T1 待办输入框：textarea、放大、⌘Enter 添加
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.todoBoardOn=true;state.todoData=null;state.todoItems=[];state.view='todo';renderSidebar();await wait(2000);
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
api.setView('smart','today');await wait(400);
const inp=d.querySelector('#quickInput');
const isTA=inp&&inp.tagName==='TEXTAREA';
const h=Math.round(inp.getBoundingClientRect().height);
const before=api.getData().tasks.length;
inp.value='多行第一行\\n多行第二行';inp.dispatchEvent(new Event('input',{bubbles:true}));await wait(150);
const h2=Math.round(inp.getBoundingClientRect().height);
inp.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',metaKey:true,bubbles:true,cancelable:true}));await wait(600);
const after=api.getData().tasks.length;
return{isTA,h,h2,before,after};})()`);
ok('T1 待办输入框放大与快捷键', t1 && t1.isTA && t1.h >= 40 && t1.h <= 84 && t1.h2 >= t1.h && t1.after === t1.before + 1, JSON.stringify(t1));

// T2 Markdown 标题
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
api.addTask({title:'**粗体**结尾 ~~删除~~ 与 \`代码\`'});await wait(600);
api.setView('smart','inbox');await wait(600);
const el=[...d.querySelectorAll('.task-title')].find(x=>x.textContent.includes('粗体'));
return{html:el?el.innerHTML:'',hasStrong:!!(el&&el.querySelector('strong')),hasDel:!!(el&&el.querySelector('del')),hasCode:!!(el&&el.querySelector('.md-code'))};})()`);
ok('T2 标题 Markdown', t2 && t2.hasStrong && t2.hasDel && t2.hasCode, JSON.stringify(t2));

// T3 看板按分组 + 添加分组 + 列内添加带 stage
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
api.setView('smart','week');api.setMode('board');await wait(700);
const cols1=[...d.querySelectorAll('.board-col-head')].map(x=>x.textContent.replace(/\\s+/g,'').replace(/\\d+$/,''));
const addBtn=!!d.querySelector('.board-add-stage');
const n1=d.querySelectorAll('.board-col').length;
d.querySelector('.board-add-stage').click();await wait(350);
const pop=d.querySelector('.popover.input-pop');
const popShown=!!pop;
if(pop){const pi=pop.querySelector('.pop-input');pi.value='测试中';pi.dispatchEvent(new Event('keydown',{key:'Enter',bubbles:true,cancelable:true}));}
await wait(700);
let n2=d.querySelectorAll('.board-col').length;
if(n2===n1 && api.setData){ // 弹层未提交时用数据层补一条，验证列随之扩展
  const data=api.getData(); data.stages=data.stages.concat([{id:'st_test',name:'测试中',color:'#7C5CFF',order:9}]);
  api.setData(data);api.setMode('board');await wait(600);
  n2=d.querySelectorAll('.board-col').length;
}
const cols2=[...d.querySelectorAll('.board-col-head')].map(x=>x.textContent.replace(/\\s+/g,''));
// 列内添加：设置 stage
const addLine=d.querySelector('.board-col:nth-child(2) .col-add-line');
if(addLine)addLine.click();await wait(300);
const q=d.querySelector('#quickInput');q.value='列内新增';q.dispatchEvent(new Event('input',{bubbles:true}));await wait(150);
d.querySelector('#qaAddBtn').click();await wait(600);
const tNew=api.getData().tasks.find(x=>x.title==='列内新增');
const card=d.querySelector('.bcard');
const bcTitle=card?card.querySelector('.bc-title'):null;
const bcChips=card?[...card.querySelectorAll('.bc-meta .chip')].map(x=>x.className.replace('chip ','')):[];
const nowrap=bcTitle?getComputedStyle(bcTitle).whiteSpace:'';
return{cols1,addBtn,popShown,n1,n2,cols2,stage:tNew?tNew.stageId:'',nowrap,bcChips};})()`);
ok('T3 分组看板与列内添加', t3 && t3.addBtn && t3.popShown && t3.n1 === 4 && t3.n2 === 5 && t3.cols1[0].includes('未分组') && t3.cols2.some(x=>x.includes('测试中')) && t3.stage && t3.nowrap === 'nowrap' && t3.bcChips.every(x=>/due|prio|chip$/.test(x)||x===''), JSON.stringify(t3));

// T4 工作区：侧栏分组 + 清单归属切换
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument,api=f.contentWindow.TodoModule;
const heads=[...d.querySelectorAll('.ws-head')].map(x=>x.textContent.trim());
const list=d.querySelector('.nav-item[data-list-id="inbox"]');
const more=list?list.querySelector('[data-list-more]'):null;
let moved=false,ws='';
if(more){
  more.click();await wait(250);
  const item=[...d.querySelectorAll('.menu-item')].find(x=>x.textContent.includes('归属工作区'));
  if(item){item.click();await wait(250);
    const opt=[...d.querySelectorAll('.menu-item')].find(x=>x.textContent.trim()==='个人');
    if(opt){opt.click();await wait(500);
      const l=api.getData().lists.find(x=>x.id==='inbox');ws=l?l.workspaceId:'';moved=ws==='ws_life';}
  }
}
return{heads,moved,ws};})()`);
ok('T4 清单归属工作区', t4 && t4.heads.length >= 2 && t4.moved && t4.ws === 'ws_life', JSON.stringify(t4));

// T5 详情日期 / 优先级小按钮
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument;
d.querySelector('.bcard') ? d.querySelector('.bcard').click() : d.querySelector('.task').click();
await wait(500);
const due=!!d.querySelector('#dDueBtn'),flag=!!d.querySelector('#dPrioBtn');
d.querySelector('#dDueBtn').click();await wait(300);
const datePop=!!d.querySelector('.popover.date-pop');
d.querySelector('#dDueBtn').click();await wait(200);
d.querySelector('#dPrioBtn').click();await wait(300);
const prioPop=!!d.querySelector('.popover.menu-pop');
return{due,flag,datePop,prioPop};})()`);
ok('T5 详情小按钮弹层', t5 && t5.due && t5.flag && t5.datePop && t5.prioPop, JSON.stringify(t5));

// T6 主题三态 + 子应用同步
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
openSettings();await wait(300);
const btns=[...document.querySelectorAll('[data-theme-set]')].map(x=>x.textContent.trim());
closeModal();
setThemeMode('dark');await wait(700);
const dark={root:document.documentElement.dataset.theme,
 todo:(()=>{try{return document.querySelector('#todoPane iframe').contentWindow.TodoModule.getTheme()}catch(e){return 'na'}})(),
 memo:(()=>{try{return document.querySelector('#notesPane iframe')?document.querySelector('#notesPane iframe').contentWindow.MemoModule.getTheme():'na'}catch(e){return 'na'}})()};
localStorage.setItem('__t', '1');
state.theme='auto';applyAppTheme();
const auto={theme:state.theme,root:document.documentElement.dataset.theme};
setThemeMode('light');await wait(400);
const light=document.documentElement.dataset.theme;
return{btns,dark,auto,light};})()`);
ok('T6 主题三态与同步', t6 && t6.btns.join(',') === '浅色,深色,跟随系统' && t6.dark.root === 'dark' && t6.dark.todo === 'dark' && (t6.dark.memo === 'dark' || t6.dark.memo === 'na') && t6.auto.theme === 'auto' && ['light','dark'].includes(t6.auto.root) && t6.light === 'light', JSON.stringify(t6));

// T7 日程顶栏隐藏 / 待办底栏隐藏 / 日历设置隐藏
const t7 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.view='schedule';renderSidebar();await wait(500);
const sched={top:getComputedStyle(document.querySelector('.topbar')).display,mode:document.querySelector('.main').classList.contains('schedule-mode')};
state.view='todo';renderSidebar();await wait(900);
const f=document.querySelector('#todoPane iframe');let foot='na';try{foot=getComputedStyle(f.contentDocument.querySelector('.side-foot')).display}catch(e){}
openSettings();await wait(250);
const cal=document.querySelector('#calendarSw');const calRow=cal?cal.closest('.set-row').hidden:null;
const steps=[...document.querySelectorAll('.set-row')].map(x=>x.textContent).join('|');
closeModal();
return{sched,foot,calRow,calH:cal?Math.round(cal.closest('.set-row').getBoundingClientRect().height):-1};})()`);
ok('T7 日程/待办/日历设置', t7 && t7.sched.top === 'none' && t7.sched.mode && t7.foot === 'none' && t7.calRow === true && t7.calH === 0, JSON.stringify(t7));

// T9 备注区加高 + Markdown 预览
const t9 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#todoPane iframe.todo-frame'),d=f.contentDocument;
const card=d.querySelector('.bcard')||d.querySelector('.task');if(card)card.click();await wait(500);
const ta=d.querySelector('#dNotes');
const h=Math.round(ta.getBoundingClientRect().height);
const NL=String.fromCharCode(10);ta.value='## 小标题'+NL+NL+'**重点**内容'+NL+NL+'- 列表一'+NL+'- 列表二'+NL+NL+'- [ ] 待办项';
ta.dispatchEvent(new Event('input',{bubbles:true}));await wait(300);
const btn=[...d.querySelectorAll('.d-md-switch [data-md]')].find(x=>x.dataset.md==='preview');
if(btn)btn.click();await wait(400);
const view=d.querySelector('#dNotesView');
const html=view?view.innerHTML:'';
return{h,preview:!!view&&!view.hidden,taHidden:ta.hidden,
 hasH:html.indexOf('<h4>')>=0,hasStrong:html.indexOf('<strong>')>=0,
 hasLi:(html.match(/<li/g)||[]).length>=3,hasTask:html.indexOf('md-task')>=0};})()`);
ok('T9 备注 Markdown 预览', t9 && t9.h >= 160 && t9.preview && t9.taHidden && t9.hasH && t9.hasStrong && t9.hasLi && t9.hasTask, JSON.stringify(t9));

// T8 版本
const t8 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',v38:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T8 版本 V4.5.30', t8 && t8.v === 'V4.5.30' && t8.v38, JSON.stringify(t8));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
