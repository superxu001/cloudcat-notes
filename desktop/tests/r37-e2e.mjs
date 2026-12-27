import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9038;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9607;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r37'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,150):''));};

// T1 顿号（input 兜底）可唤起面板并转成 /
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="pp">、</p>';const p=document.querySelector('#pp');
const tn=p.firstChild;const s=getSelection();const r=document.createRange();r.setStart(tn,1);r.collapse(true);s.removeAllRanges();s.addRange(r);
p.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'、'}));
return{open:slashState.open,txt:document.querySelector('#pp').textContent};})()`);
ok('T1 顿号可唤起组件面板',t1&&t1.open&&t1.txt==='/',JSON.stringify(t1));

// T1b 句中顿号不触发
const t1b=await ev(`(()=>{closeSlash();const ed=document.querySelector('#editor');ed.innerHTML='<p id="pq">讨论、再说</p>';const p=document.querySelector('#pq');
const tn=p.firstChild;const s=getSelection();const r=document.createRange();r.setStart(tn,3);r.collapse(true);s.removeAllRanges();s.addRange(r);
p.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'、'}));
return{open:slashState.open,txt:p.textContent};})()`);
ok('T1b 句中顿号不触发',t1b&&!t1b.open&&t1b.txt.includes('、'),JSON.stringify(t1b));

// T2 面板图标与工具栏同规格（17px/1.4）
const t2=await ev(`(()=>{const g=document.querySelector('.gitem .gicon svg');const cs=g?getComputedStyle(g):null;return{w:cs?.width,sw:cs?.strokeWidth};})()`);
ok('T2 面板图标 17px/1.4',t2&&t2.w==='17px'&&parseFloat(t2.sw)<1.5,JSON.stringify(t2));

// T3 工具栏列表前无分隔线
const t3=await ev(`(()=>{const box=document.querySelector('#dfInner');const kids=[...box.children];const iAlign=kids.findIndex(x=>x.dataset&&x.dataset.f==='align');const iList=kids.findIndex(x=>x.dataset&&x.dataset.f==='list');return{iAlign,iList,gap:iList-iAlign,sepBetween:kids.slice(iAlign+1,iList).some(x=>x.classList.contains('df-sep'))};})()`);
ok('T3 列表前无分隔线',t3&&t3.gap===1&&!t3.sepBetween,JSON.stringify(t3));

// T4 面板含优先级与引用日程
const t4=await ev(`(()=>{const gs=[...document.querySelectorAll('.gitem')].map(x=>x.dataset.cmd);return{home:!!CMD.priority&&!!CMD.event,shown:gs.includes('priority')||gs.includes('event')};})()`);
ok('T4 面板展示优先级/日程',t4&&t4.home&&t4.shown,JSON.stringify(t4));

// T5 日期当前年份不显示年份
const t5=await ev(`(()=>{const y=new Date().getFullYear();return{cur:fmtDateCN(y+'-12-12'),other:fmtDateCN((y-1)+'-12-12')};})()`);
ok('T5 当前年份省略年份',t5&&t5.cur==='12月12日'&&t5.other.includes('年'),JSON.stringify(t5));

// T6 日程表单可填写（自动聚焦 + 字段非只读 + 保存生效）
const t6=await ev(`(()=>{openEventEditor(null);const ti=document.querySelector('#evTitle'),di=document.querySelector('#evDate'),pl=document.querySelector('#evPlace'),no=document.querySelector('#evNote');
const r={title:!ti.readOnly,date:!di.readOnly,dateType:di.type,place:!!pl,note:!!no};
ti.value='表单测试';di.value='12-25';pl.value='A座';no.value='备注内容';
document.querySelector('#evSave').click();
const e=(state.events||[]).slice(-1)[0]||{};
return{...r,savedTitle:e.title,savedStart:e.start,savedPlace:e.place,savedNote:e.note};})()`);
ok('T6 日程表单可填写并保存',t6&&t6.title&&t6.date&&t6.dateType==='text'&&t6.savedTitle==='表单测试'&&t6.savedStart.includes('12-25')&&t6.savedPlace==='A座'&&t6.savedNote==='备注内容',JSON.stringify(t6));

// T7 引用日程自动记录关联笔记
const t7=await ev(`(()=>{state.settings.scheduleBoard=true;state.events=[{id:'z1',title:'测试日程',start:'2026-12-12 10:00',end:'2026-12-12 11:00',color:'#00b96b'}];
const ed=document.querySelector('#editor');ed.innerHTML='<p id="qq">正文</p>';const p=document.querySelector('#qq');
const r=document.createRange();r.selectNodeContents(p);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);
insertEventChip(eventsAll().find(e=>e.id==='z1'));
const e=state.events.find(v=>v.id==='z1');const chip=!!ed.querySelector('.cc-event');
openEventEditor(e);const links=document.querySelectorAll('.ev-doc').length;closeModal();
return{chip,docIds:e.docIds||[],links};})()`);
ok('T7 引用日程记录关联笔记',t7&&t7.chip&&t7.docIds.length>0&&t7.links>0,JSON.stringify(t7));

// T8 版本 V2.2
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T8 版本 V2.2 且日志已记录',t8&&t8.v==='V4.5.30'&&t8.has,JSON.stringify(t8));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
