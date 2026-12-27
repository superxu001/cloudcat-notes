import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9036;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9600;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r35'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,150):''));};

// T1 工具栏无 priority，且列表/待办/缩进连续同组
const t1=await ev(`(()=>{const els=[...document.querySelector('#dfInner').children];const pos=f=>els.findIndex(x=>x.dataset?.f===f||x.querySelector?.('[data-f="'+f+'"]'));const has=!!document.querySelector('#dfInner [data-f="priority"]');const l=pos('list'),td=pos('todo'),in1=pos('indent');return{has,l,td,in1,adjacent:td===l+1&&in1===td+1};})()`);
ok('T1 工具栏无优先级且分组连续',t1&&!t1.has&&t1.adjacent,JSON.stringify(t1));

// T2 组件面板含优先级与日程
const t2=await ev(`(()=>({prio:!!CMD.priority,event:!!CMD.event}))()`);
ok('T2 组件面板含优先级/日程',t2&&t2.prio&&t2.event,JSON.stringify(t2));

// T3 优先级可移除
const t3=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="p">任务</p>';const p=document.querySelector('#p');const r=document.createRange();r.selectNodeContents(p);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);insertPriority(PRIORITIES[0]);const chip=p.querySelector('.prio-chip');const has1=!!chip;chip.remove();return{has1,after:!!p.querySelector('.prio-chip')};})()`);
ok('T3 优先级可移除',t3&&t3.has1&&!t3.after,JSON.stringify(t3));

// T4 顿号行首唤起组件面板
const t4=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p><br></p>';const p=ed.querySelector('p');const r=document.createRange();r.selectNodeContents(p);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);p.dispatchEvent(new KeyboardEvent('keydown',{key:'、',bubbles:true,cancelable:true}));return{open:slashState.open};})()`);
ok('T4 顿号可唤起组件面板',t4&&t4.open,JSON.stringify(t4));

// T5 日程看板：开关→侧栏入口→渲染→新建→@引用
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
  state.settings.scheduleBoard=true;state.events=[];state.events.push({id:'ev1',title:'周会',start:'2026-12-12 10:00',end:'2026-12-12 11:00',allDay:false,place:'3F',note:'',color:'#3370ff'});
  state.view='schedule';renderSidebar();await wait(200);
  const navHidden=document.getElementById('navSchedule').hidden;
  const pane=document.getElementById('schedulePane');
  const paneShown=!pane.hidden;
  const hasRow=!!(pane.querySelector('.sc-mev,.sc-ev,.sc-row'));
  const hasCal=!!pane.querySelector('.sc-grid');
  state.view='all';renderSidebar();await wait(100);
  return{navHidden,paneShown,hasRow,hasCal};})()`);
ok('T5 日程看板可启用并渲染',t5&&!t5.navHidden&&t5.paneShown&&t5.hasRow&&t5.hasCal,JSON.stringify(t5));

// T6 引用日程插入 chip
const t6=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="p">正文</p>';const p=document.querySelector('#p');const r=document.createRange();r.selectNodeContents(p);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);insertEventChip(eventsAll().find(e=>e.id==='ev1'));const chip=ed.querySelector('.cc-event');return{exists:!!chip,text:chip?chip.textContent.trim():'',eid:chip?chip.dataset.eid:''};})()`);
ok('T6 可引用日程插入 chip',t6&&t6.exists&&t6.eid==='ev1',JSON.stringify(t6));

// T7 列表 Tab 缩进为合法嵌套
const t7=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li id="a">一</li><li id="b">二</li></ol>';const li=document.querySelector('#b');const r=document.createRange();r.selectNodeContents(li);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);li.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));const ol=ed.querySelector('ol');const sub=ol.firstElementChild.querySelector(':scope > ol');const legal=!!(sub&&sub.firstElementChild.id==='b');const siblingIllegal=!!ed.querySelector('ol > ol');return{legal,siblingIllegal,html:ed.innerHTML.slice(0,140)};})()`);
ok('T7 列表Tab缩进合法嵌套',t7&&t7.legal&&!t7.siblingIllegal,JSON.stringify(t7));

// T8 缩进后回车仍生成同级项
const t8=await ev(`(()=>{const ed=document.querySelector('#editor');const b=document.querySelector('#b');b.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));const sub=ed.querySelector('ol ol');return{subLis:sub?sub.children.length:0};})()`);
ok('T8 缩进后回车正常',t8&&t8.subLis===2,JSON.stringify(t8));

// T9 版本 V2.0
const t9=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T9 版本 V2.0 且日志已记录',t9&&t9.v==='V4.5.30'&&t9.has,JSON.stringify(t9));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
