import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9048;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9635;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r47e'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,170):''));};

// T1 目录项层级徽章
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<h1>大标题</h1><h2>二级标题</h2><p>正文</p>';buildOutline();
const list=document.querySelector('#outlineList');const badges=[...list.querySelectorAll('.oh-badge')].map(x=>x.textContent.trim());
return{badges,hasText:!!list.querySelector('.oh-text')};})()`);
ok('T1 目录项带层级徽章',t1&&t1.badges.length===2&&t1.badges[0]==='H1'&&t1.badges[1]==='H2'&&t1.hasText,JSON.stringify(t1));

// T2 标签胶囊紧凑布局
const t2=await ev(`(()=>{state.docs.slice(0,5).forEach((d,i)=>d.tags=['标签'+(i+1)]);renderSideTags();
const box=document.querySelector('#sideTagList');const tags=[...box.querySelectorAll('.side-tag')];
const cs=tags.length?getComputedStyle(tags[0]):null;
return{count:tags.length,display:cs?cs.display:'',radius:cs?parseInt(cs.borderRadius):0,wrap:cs?getComputedStyle(box).flexWrap:''};})()`);
ok('T2 侧栏标签改胶囊',t2&&t2.count>=3&&(t2.display==='inline-flex'||t2.display==='flex')&&t2.radius>=100&&t2.wrap==='wrap',JSON.stringify(t2));

// T3 小记模块（memo.html 嵌入）：入口/开关/计数
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.quickNotesOn=true;state.quickNotes=[];state.memoData=null;state.view='notes';showToolPanes();await wait(2200);
const nav=document.querySelector('#navNotes');const navOk=nav&&!nav.hidden;
const pane=document.querySelector('#notesPane');const paneShown=!pane.hidden;
const f=pane.querySelector('iframe.memo-frame');
let api=false,d=null;
try{api=!!f.contentWindow.MemoModule;d=f.contentDocument}catch(e){}
const ed=d?d.querySelector('#editor'):null;
if(ed){ed.value='这是一条小记';ed.dispatchEvent(new Event('input',{bubbles:true}));await wait(200);d.querySelector('#sendBtn').click();await wait(700);}
const n=(state.memoData&&state.memoData.memos||[]).length;
const cnt=(document.querySelector('#cntNotes')||{}).textContent||'';
// 关掉开关后入口隐藏
state.settings.quickNotesOn=false;state.view='all';showToolPanes();await wait(200);
return{navOk,paneShown,api,n,cnt,hiddenAfter:document.querySelector('#navNotes').hidden};})()`);
ok('T3 小记可记录与归档',t3&&t3.navOk&&t3.paneShown&&t3.api&&t3.n===1&&t3.cnt==='1'&&t3.hiddenAfter,JSON.stringify(t3));

// T4 待办模块（todo.html 嵌入）：看板/列表切换、添加与勾选
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.todoBoardOn=true;state.todoData=null;state.todoItems=[];state.view='todo';showToolPanes();await wait(1600);
const f=document.querySelector('#todoPane iframe.todo-frame');
const api=f&&f.contentWindow.TodoModule;
if(!api)return{api:false};
const doc=f.contentDocument;
api.setView('smart','week');api.setMode('board');await wait(500);
const ta=doc.querySelector('#taskArea');
// 空看板会显示空状态，用 taskArea 的 is-board-wrap 标记判断（比找 .board 容器稳）
const board=!!ta&&ta.classList.contains('is-board-wrap');
api.addTask({title:'任务甲',due:new Date().toISOString().slice(0,10)+'T10:00:00'});
await wait(600);
const cards1=doc.querySelectorAll('.bcard').length;
// 模块顶栏切列表
const segList=doc.querySelector('.seg button[data-mode="list"]');if(segList)segList.click();await wait(500);
const listView=!doc.querySelector('.board') && doc.querySelectorAll('.task').length>=1;
// 勾选
const chk=doc.querySelector('.task [data-act="toggle"]');if(chk)chk.click();await wait(600);
const done=(api.getData().tasks||[]).some(t=>t.title==='任务甲'&&t.done);
// 开关关闭后隐藏入口
state.settings.todoBoardOn=false;state.view='all';showToolPanes();await wait(200);
return{api:true,board,cards1,listView,done,hiddenAfter:document.querySelector('#navTodo').hidden};})()`);
ok('T4 待办双视图与勾选',t4&&t4.api&&t4.board&&t4.cards1>=1&&t4.listView&&t4.done&&t4.hiddenAfter,JSON.stringify(t4));

// T5 设置里有三个工具开关
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);
const ids=['aiSw','notesSw','todoSw'];const has=ids.map(x=>!!document.getElementById(x));
const sec=document.querySelector('#todoSw')?.closest('.set-sec')?.querySelector('h4')?.textContent.trim();
closeModal();return{has,sec};})()`);
ok('T5 三个功能开关在设置中',t5&&t5.has.every(Boolean)&&t5.sec==='功能',JSON.stringify(t5));

// T6 版本 V4.5.30
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T6 版本 V4.5.30 且日志已记录',t6&&t6.v==='V4.5.30'&&t6.has,JSON.stringify(t6));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
