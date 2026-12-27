import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9095;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9742;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r95e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 iCalendar 解析：折行 / UTC / 全天多天 / TZID / 转义
const t1 = await ev(`(()=>{
const pad=n=>String(n).padStart(2,'0');
const base=new Date();base.setHours(0,0,0,0);
const day=n=>{const d=new Date(base.getTime()+n*86400000);return d;};
const ymd=d=>d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate());
const utc=(d,h,m)=>{const x=new Date(d.getFullYear(),d.getMonth(),d.getDate(),h,m||0,0);return x.toISOString().replace(/[-:]/g,'').replace(/\\.\\d{3}Z$/,'Z');};
const d1=day(1),d2=day(3),d3=day(4),d4=day(5);
const ics=[
'BEGIN:VCALENDAR','VERSION:2.0',
'BEGIN:VEVENT','UID:e1','SUMMARY:飞书会议\\\\, 周会','DTSTART:'+utc(d1,9,0),'DTEND:'+utc(d1,10,30),'LOCATION:会议室\\\\, 3F','DESCRIPTION:第一行\\\\n第二行',
'END:VEVENT',
'BEGIN:VEVENT','UID:e2','SUMMARY:全天','DTSTART;VALUE=DATE:'+ymd(d2),'DTEND;VALUE=DATE:'+ymd(d4),
'END:VEVENT',
'BEGIN:VEVENT','UID:e3','SUMMARY:折',' 行标题','DTSTART;TZID=America/New_York:'+ymd(d4)+'T090000','DURATION:PT45M',
'END:VEVENT',
'END:VCALENDAR'].join('\\r\\n');
const sub={id:'c_t1',name:'测试',color:'#3370ff'};
const evs=parseCalIcsToEvents(ics,sub);
const e1=evs.find(e=>e.uid==='e1'), e2=evs.filter(e=>e.uid==='e2'), e3=evs.find(e=>e.uid==='e3');
const d1s=calLocalDateStr(d1.getTime());
return{total:evs.length,e1s:e1&&e1.start,e1e:e1&&e1.end,e1t:e1&&e1.title,e1p:e1&&e1.place,e1n:e1&&e1.note,
 e2n:e2.length,e2d:e2.map(e=>e.start),e2want:[calLocalDateStr(d2.getTime()),calLocalDateStr(day(4).getTime())],e2al:e2.every(e=>e.allDay),
 e3t:e3&&e3.title,e3s:e3&&e3.start,e3e:e3&&e3.end,
 src:evs.every(e=>e.source==='caldav'&&e.calId==='c_t1'&&e.color==='#3370ff'),d1s};})()`);
const nyOK = t1 && / 22:00$/.test(t1.e3s || '') && / 22:45$/.test(t1.e3e || '');
ok('T1 ICS 解析：折行/UTC/多天全天/TZID/转义', t1 && t1.total === 4 && t1.e1s.endsWith(' 09:00') && t1.e1e.endsWith(' 10:30')
  && t1.e1t === '飞书会议, 周会' && t1.e1p === '会议室, 3F' && t1.e1n === '第一行\n第二行'
  && t1.e2n === 2 && t1.e2d.join(',') === t1.e2want.join(',') && t1.e2al
  && t1.e3t === '折行标题' && nyOK && t1.src, JSON.stringify(t1));

// T2 RRULE 周重复 + COUNT + BYDAY + EXDATE
const t2 = await ev(`(()=>{
const pad=n=>String(n).padStart(2,'0');
const base=new Date();base.setHours(0,0,0,0);
let delta=(1-base.getDay()+7)%7;if(delta===0)delta=7;
const mon=new Date(base.getTime()+delta*86400000);
const ymd=d=>d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate());
const dt=(d,h)=>ymd(d)+'T'+pad(h)+'0000';
const wed=new Date(mon.getTime()+2*86400000);
const ics=['BEGIN:VCALENDAR','BEGIN:VEVENT','UID:r1','SUMMARY:周会','DTSTART;TZID=Asia/Shanghai:'+dt(mon,10),
 'DTEND;TZID=Asia/Shanghai:'+dt(mon,11),'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE,FR;COUNT=5',
 'EXDATE;TZID=Asia/Shanghai:'+dt(wed,10),'END:VEVENT','END:VCALENDAR'].join('\\r\\n');
const evs=parseCalIcsToEvents(ics,{id:'c_t2',name:'R',color:'#00b96b'});
const days=evs.map(e=>new Date(e.start.replace(' ','T')).getDay()).sort();
return{n:evs.length,starts:evs.map(e=>e.start),days,noWed:!evs.some(e=>e.start.startsWith(calLocalDateStr(wed.getTime()))),
 allTimed:evs.every(e=>!e.allDay&&e.start.endsWith(' 10:00')&&e.end.endsWith(' 11:00'))};})()`);
ok('T2 RRULE 周重复 COUNT/BYDAY/EXDATE', t2 && t2.n === 4 && t2.noWed && t2.allTimed && t2.days.join(',') === '1,1,3,5', JSON.stringify(t2));

// T3 mock tauri：PROPFIND 发现 + REPORT 拉取 + 合并（本地事件不受影响）
const t3 = await ev(`(async()=>{
const pad=n=>String(n).padStart(2,'0');
const base=new Date();base.setHours(0,0,0,0);
const day=n=>new Date(base.getTime()+n*86400000);
const ymd=d=>d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate());
const utc=(d,h)=>{const x=new Date(d.getFullYear(),d.getMonth(),d.getDate(),h,0,0);return x.toISOString().replace(/[-:]/g,'').replace(/\\.\\d{3}Z$/,'Z');};
const d1=day(1),d2=day(2);
const ics=['BEGIN:VCALENDAR','BEGIN:VEVENT','UID:f1','SUMMARY:飞书日程一','DTSTART:'+utc(d1,9),'DTEND:'+utc(d1,10),'END:VEVENT',
 'BEGIN:VEVENT','UID:f2','SUMMARY:飞书日程二','DTSTART:'+utc(d2,14),'DTEND:'+utc(d2,15),'END:VEVENT','END:VCALENDAR'].join('\\r\\n');
const calls=[];
window.__TAURI__={core:{invoke:async(cmd,args)=>{calls.push({cmd,args:args||{}});
 if(cmd!=='caldav_request')return null;
 const {method,url}=args;
 if(method==='PROPFIND'&&url==='https://caldav.feishu.cn/')return JSON.stringify({status:207,url,body:'<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:propstat><d:prop><d:current-user-principal><d:href>/principals/u/</d:href></d:current-user-principal></d:prop></d:propstat></d:response></d:multistatus>'});
 if(method==='PROPFIND'&&url==='https://caldav.feishu.cn/principals/u/')return JSON.stringify({status:207,url,body:'<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:propstat><d:prop><c:calendar-home-set><d:href>/calendars/u/</d:href></c:calendar-home-set></d:prop></d:propstat></d:response></d:multistatus>'});
 if(method==='PROPFIND'&&url==='https://caldav.feishu.cn/calendars/u/')return JSON.stringify({status:207,url,body:'<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/calendars/u/feishu/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>飞书日历</d:displayname><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set></d:prop></d:propstat></d:response><d:response><d:href>/calendars/u/tasks/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>待办</d:displayname><c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set></d:prop></d:propstat></d:response></d:multistatus>'});
 if(method==='REPORT'&&url==='https://caldav.feishu.cn/calendars/u/feishu/')return JSON.stringify({status:207,url,body:'<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/calendars/u/feishu/1.ics</d:href><d:propstat><d:prop><c:calendar-data><![CDATA['+ics+']]></c:calendar-data></d:prop></d:propstat></d:response></d:multistatus>'});
 return JSON.stringify({status:404,url,body:''});
}}};
state.events=[{id:'local1',title:'本地日程',start:ymd(d1)+' 08:00',end:ymd(d1)+' 08:30',allDay:false,color:'#00b96b'}];
state.calSubs=[{id:'c_feishu',name:'飞书日历',url:'https://caldav.feishu.cn/',username:'me@corp.com',password:'pw123',color:'#3370ff',enabled:true}];
const sub=state.calSubs[0];
const n=await syncCalendar(sub);
const evs=state.events.filter(e=>e.source==='caldav');
const reqs=calls.filter(c=>c.cmd==='caldav_request').map(c=>c.args.method+' '+c.args.url+' d='+c.args.depth);
const authOK=calls.filter(c=>c.cmd==='caldav_request').every(c=>c.args.username==='me@corp.com'&&c.args.password==='pw123');
const local=state.events.find(e=>e.id==='local1');
delete window.__TAURI__;try{window.__TAURI__=undefined}catch(e){}
return{n,evCount:evs.length,titles:evs.map(e=>e.title).sort(),localOK:!!local,subCount:sub.count,lastSync:sub.lastSync>0,err:sub.lastError||'',
 reqs,authOK};})()`);
ok('T3 CalDAV 发现 + REPORT + 合并（本地保留）', t3 && t3.n === 2 && t3.evCount === 2 && t3.titles.join(',') === '飞书日程一,飞书日程二'
  && t3.localOK && t3.subCount === 2 && t3.lastSync && t3.err === '' && t3.authOK
  && t3.reqs.some(x => x.startsWith('PROPFIND https://caldav.feishu.cn/ d=0'))
  && t3.reqs.some(x => x.startsWith('PROPFIND https://caldav.feishu.cn/principals/u/ d=0'))
  && t3.reqs.some(x => x.startsWith('PROPFIND https://caldav.feishu.cn/calendars/u/ d=1'))
  && t3.reqs.some(x => x.startsWith('REPORT https://caldav.feishu.cn/calendars/u/feishu/ d=1'))
  && !t3.reqs.some(x => x.includes('/tasks/')), JSON.stringify(t3));

// T4 只读详情：订阅事件不进入编辑表单，本地事件仍可编辑
const t4 = await ev(`(()=>{
const cal=state.events.find(e=>e.source==='caldav');
const loc=state.events.find(e=>e.id==='local1');
openEventEditor(cal);const txt=document.querySelector('#modal').textContent;const hasSaveCal=!!document.querySelector('#evSave');const hasReadonly=txt.includes('只读');closeModal();
openEventEditor(loc);const hasSaveLoc=!!document.querySelector('#evSave');const titleLoc=document.querySelector('#modal h3')?.textContent||'';closeModal();
return{hasSaveCal,hasReadonly,hasSaveLoc,titleLoc,calTitle:cal.title};})()`);
ok('T4 订阅日程只读查看 / 本地日程可编辑', t4 && !t4.hasSaveCal && t4.hasReadonly && t4.hasSaveLoc && t4.titleLoc === '编辑日程', JSON.stringify(t4));

// T5 日程视图与订阅管理弹窗 UI
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const cal=state.events.find(e=>e.source==='caldav');
schedDate=cal.start.slice(0,10);schedMonth=+cal.start.slice(5,7)-1;schedMode='month';
state.view='schedule';showSchedulePane(true,'schedule');await w(120);
const pane=document.querySelector('#schedulePane');
const calOpen=!!pane.querySelector('[data-calopen]'),calSync=!!pane.querySelector('[data-calsync]'),scSub=!!pane.querySelector('#scSub');
const mev=pane.querySelector('.sc-mev.cal');const mevTxt=mev?mev.textContent.trim():'';
const info=pane.querySelector('#scCalInfo');const infoTxt=info?info.textContent:'';
openCalSubModal();await w(120);
const rows=document.querySelectorAll('#calList .cal-row');
const rowTxt=rows[0]?rows[0].textContent:'';
const hasForm=!!document.querySelector('#calName')&&!!document.querySelector('#calUrl')&&!!document.querySelector('#calUser')&&!!document.querySelector('#calPass')&&!!document.querySelector('#calSave');
closeModal();state.view='all';
return{calOpen,calSync,scSub,mevTxt,infoTxt,rows:rows.length,rowTxt,hasForm};})()`);
ok('T5 日程视图展示订阅事件 + 订阅管理弹窗（日程内无订阅入口）', t5 && !t5.calOpen && !t5.scSub && !t5.infoTxt && t5.calSync && t5.mevTxt.includes('飞书日程')
  && t5.rows === 1 && t5.rowTxt.includes('飞书日历') && t5.hasForm, JSON.stringify(t5));

// T6 直接 .ics 订阅 GET + 401 认证失败提示
const t6 = await ev(`(async()=>{
const pad=n=>String(n).padStart(2,'0');
const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()+5);
const ymd=d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate());
const ics=['BEGIN:VCALENDAR','BEGIN:VEVENT','UID:g1','SUMMARY:外部 ICS 事件','DTSTART;VALUE=DATE:'+ymd,'END:VEVENT','END:VCALENDAR'].join('\\r\\n');
const calls=[];
window.__TAURI__={core:{invoke:async(cmd,args)=>{calls.push({cmd,args:args||{}});
 if(cmd!=='caldav_request')return null;
 if(args.method==='GET'&&args.url==='https://example.com/feed.ics')return JSON.stringify({status:200,url:args.url,body:ics});
 if(args.method==='GET'&&args.url==='https://example.com/private.ics')return JSON.stringify({status:401,url:args.url,body:'unauthorized'});
 return JSON.stringify({status:404,url:args.url,body:''});
}}};
const subOk={id:'c_ics',name:'ICS 订阅',url:'https://example.com/feed.ics',color:'#ff8800',enabled:true};
state.calSubs.push(subOk);
const n=await syncCalendar(subOk);
const got=state.events.filter(e=>e.calId==='c_ics');
const methods=calls.map(c=>c.args.method).join(',');
const bad={id:'c_bad',name:'坏订阅',url:'https://example.com/private.ics',color:'#f54a45',enabled:true};
state.calSubs.push(bad);
state.calSubs=state.calSubs.filter(s=>s.id==='c_bad');
const res=await syncAllCalendars(true);
const localStill=!!state.events.find(e=>e.id==='local1');
const badErr=bad.lastError||'';
state.calSubs=state.calSubs.filter(s=>s.id!=='c_bad'&&s.id!=='c_ics');state.events=state.events.filter(e=>e.calId!=='c_ics'&&e.calId!=='c_bad');
delete window.__TAURI__;try{window.__TAURI__=undefined}catch(e){}
return{n,gotN:got.length,gotTitle:got[0]&&got[0].title,methods,res,badErr,localStill};})()`);
ok('T6 .ics 直接订阅 + 认证失败提示', t6 && t6.n === 1 && t6.gotN === 1 && t6.gotTitle === '外部 ICS 事件' && t6.methods === 'GET'
  && t6.res && t6.res.fail === 1 && t6.badErr.includes('认证失败') && t6.localStill, JSON.stringify(t6));

// T7 版本 V4.5.30 + 设置入口 + 更新日志
const t7 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);
const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const mgr=document.querySelector('#calSubMgr');
const txt=document.querySelector('#modal').textContent;const hasRow=txt.includes('日历订阅');closeModal();
return{v:v?v.textContent.trim():'',hasLog:!!(log&&log.textContent.includes('V4.5.30')),mgr:!!mgr,hasRow,appVer:APP_VERSION};})()`);
ok('T7 版本 V4.5.30 + 设置入口 + 更新日志', t7 && t7.v === 'V4.5.30' && t7.hasLog && t7.mgr && t7.hasRow && t7.appVer === 'V4.5.30', JSON.stringify(t7));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
