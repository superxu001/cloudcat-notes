import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9037;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9603;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r36'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,150):''));};

// 准备数据
await ev(`(()=>{const d=n=>{const x=new Date();x.setDate(x.getDate()+n);return isoOf(x);};
state.settings.scheduleBoard=true;
state.events=[
 {id:'a',title:'周会',start:d(0)+' 10:00',end:d(0)+' 11:00',place:'3F',color:'#3370ff'},
 {id:'b',title:'评审',start:d(0)+' 14:00',end:d(0)+' 15:30',place:'',color:'#00b96b'},
 {id:'c',title:'拜访',start:d(1)+' 09:30',end:d(1)+' 11:00',place:'客户',color:'#ff8800'},
 {id:'d',title:'总结',start:d(0),end:d(0),allDay:true,color:'#8f959e'}
];
schedMode='day';schedDate=isoOf(new Date());state.view='schedule';renderSidebar();})()`);
await sleep(400);

// T1 日视图：时间轴 + 日程块按时间定位 + 全天条
const t1=await ev(`(()=>{const p=document.getElementById('schedulePane');const hrs=p.querySelectorAll('.sc-hr').length;
const blocks=[...p.querySelectorAll('.sc-ev')];const tops=blocks.map(b=>parseInt(b.style.top));const allday=p.querySelectorAll('.sc-ad').length;
const nowLine=p.querySelectorAll('.sc-nowline').length;return{hrs,blocks:blocks.length,tops,allday,nowLine};})()`);
ok('T1 日视图时间轴+日程定位',t1&&t1.hrs===24&&t1.blocks===2&&t1.allday===1&&t1.nowLine===1&&t1.tops.some(v=>v>0),JSON.stringify(t1));

// T2 周视图：7 列 + 周起始为周一
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));schedMode='week';showSchedulePane(true);await wait(250);
const p=document.getElementById('schedulePane');const cols=p.querySelectorAll('.sc-wcol').length;
const days=[...p.querySelectorAll('.sc-wday b')].map(x=>+x.textContent);
const ws=weekStart(schedToday());const pp=ws.split('-');
const wd=new Date(+pp[0],+pp[1]-1,+pp[2]).getDay();
return{cols,firstDay:days[0],wsDay:wd,monday:wd===1,todayIdx:days.indexOf(+schedToday().slice(8))};})()`);
ok('T2 周视图7列且从周一开始',t2&&t2.cols===7&&t2.monday&&t2.todayIdx>=0,JSON.stringify(t2));

// T3 月视图：42 格 + 格子内列日程
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));schedMode='month';showSchedulePane(true);await wait(250);
const p=document.getElementById('schedulePane');const cells=p.querySelectorAll('.sc-mcell').length;const evs=p.querySelectorAll('.sc-mev').length;
const todayCell=p.querySelector('.sc-mcell.today');return{cells,evs,today:!!todayCell};})()`);
ok('T3 月视图42格且列日程',t3&&t3.cells===42&&t3.evs>=3&&t3.today,JSON.stringify(t3));

// T4 视图切换按钮
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const p=document.getElementById('schedulePane');
const btns=[...p.querySelectorAll('[data-smode]')].map(b=>b.dataset.smode);p.querySelector('[data-smode="day"]').click();await wait(200);
return{btns,mode:schedMode};})()`);
ok('T4 日/周/月切换',t4&&t4.btns.join()==='day,week,month'&&t4.mode==='day',JSON.stringify(t4));

// T5 日程可编辑并保存
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const e=state.events.find(x=>x.id==='a');
openEventEditor(e);await wait(250);document.querySelector('#evTitle').value='改名成功';
document.querySelector('#evStart').value='11:30';document.querySelector('#evSave').click();await wait(200);
const a=state.events.find(x=>x.id==='a');return{title:a.title,start:a.start};})()`);
ok('T5 日程可编辑保存',t5&&t5.title==='改名成功'&&t5.start.includes('11:30'),JSON.stringify(t5));

// T6 日期字段改为直接输入（按用户要求去掉日历组件）
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const e=state.events.find(x=>x.id==='b');openEventEditor(e);await wait(220);
const di=document.querySelector('#evDate');const r={ro:di.readOnly,type:di.type,val:di.value};
di.value='12-28';di.dispatchEvent(new Event('input',{bubbles:true}));
document.querySelector('#evSave').click();await wait(150);
const b=state.events.find(x=>x.id==='b');return{...r,newStart:b.start};})()`);
ok('T6 日期可直接输入(无日历组件)',t6&&!t6.ro&&t6.type==='text'&&t6.newStart.includes('12-28'),JSON.stringify(t6));

// T7 关闭开关后侧栏入口隐藏
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));state.settings.scheduleBoard=false;state.view='all';renderSidebar();await wait(200);
const nav=document.getElementById('navSchedule');const disp=getComputedStyle(nav).display;
const pane=document.getElementById('schedulePane');return{hidden:nav.hidden,disp,paneHidden:pane.hidden};})()`);
ok('T7 关闭后侧栏入口隐藏',t7&&t7.hidden&&t7.disp==='none'&&t7.paneHidden,JSON.stringify(t7));

// T8 启用后入口显示
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));state.settings.scheduleBoard=true;state.view='all';renderSidebar();await wait(200);
const nav=document.getElementById('navSchedule');return{hidden:nav.hidden,disp:getComputedStyle(nav).display};})()`);
ok('T8 启用后入口显示',t8&&!t8.hidden&&t8.disp!=='none',JSON.stringify(t8));

// T9 版本 V2.01
const t9=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T9 版本 V2.01 且日志已记录',t9&&t9.v==='V4.5.30'&&t9.has,JSON.stringify(t9));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
