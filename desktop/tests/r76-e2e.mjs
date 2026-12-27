import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9076;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9705;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r76e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 440) : '')); };

// T1 日期弹窗：时间可输入（type=time）、默认当前时刻、未勾选也可编辑
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
const ed=document.querySelector('#editor');ed.innerHTML='<p><span class="cc-chip cc-date" contenteditable="false" data-date="2026-12-20">12月20日</span></p>';initAllBlocks(ed);await w(200);
openDatePicker(ed.querySelector('.cc-date'));await w(320);})()`);
const t1 = await ev(`(()=>{const tm=document.querySelector('#dpRemindTime');const on=document.querySelector('#dpRemind');
const n=new Date();const hh=String(n.getHours()).padStart(2,'0')+':'+String(n.getMinutes()).padStart(2,'0');
return{type:tm?tm.type:'',value:tm?tm.value:'',disabled:tm?tm.disabled:null,checked:on?on.checked:null,now:hh,
menuOpts:document.querySelectorAll('#dpTimeMenu button').length,
rowLabel:document.querySelector('.dp-set-lbl')?.textContent.trim()||''};})()`);
ok('T1 时间与提醒解耦且默认当前时间',
  t1 && t1.type === 'text' && t1.menuOpts >= 48 && /^\d{2}:\d{2}$/.test(t1.value) && t1.disabled === false && t1.checked === false &&
  (t1.value === t1.now || Math.abs((+t1.value.slice(0,2)*60 + +t1.value.slice(3)) - (+t1.now.slice(0,2)*60 + +t1.now.slice(3))) <= 2) &&
  /设置时间|提醒/.test(t1.rowLabel),
  JSON.stringify(t1));

// T2 勾选时间/提醒分别写入；取消提醒清除
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const st=document.querySelector('#dpSetTime'),rm=document.querySelector('#dpRemind'),tm=document.querySelector('#dpRemindTime');
st.checked=true;st.dispatchEvent(new Event('change',{bubbles:true}));await w(180);
const chip=document.querySelector('#editor .cc-date');
const afterOn={time:chip.dataset.time||'',txt:chip.textContent.trim()};
tm.value='17:30';tm.dispatchEvent(new Event('change',{bubbles:true}));await w(200);
const afterTime={time:chip.dataset.time||'',txt:chip.textContent.trim()};
rm.checked=true;rm.dispatchEvent(new Event('change',{bubbles:true}));await w(180);
const remindOn=chip.dataset.remind||'';
rm.checked=false;rm.dispatchEvent(new Event('change',{bubbles:true}));await w(180);
const afterOff={remind:chip.dataset.remind||'',hasRemind:chip.classList.contains('has-remind')};
return{afterOn,afterTime,remindOn,afterOff};})()`);
ok('T2 勾选/改时间/取消解耦生效',
  t2 && /^\d{2}:\d{2}$/.test(t2.afterOn.time) && t2.afterTime.time === '17:30' && /17:30/.test(t2.afterTime.txt)
  && t2.remindOn === 'at' && t2.afterOff.remind === '' && !t2.afterOff.hasRemind,
  JSON.stringify(t2));
await ev(`closeChipPop&&closeChipPop()`);

// T3 日视图默认滚到 9:00
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.scheduleOn=true;state.settings.schedMode='day';schedMode='day';state.view='schedule';renderSidebar();await w(900);
const wrap=document.querySelector('.sc-timewrap');
return{scrollTop:wrap?Math.round(wrap.scrollTop):-1,has:!!wrap,
hourH:SCHED_H_H,start:SCHED_START_H};})()`);
ok('T3 日视图默认定位 9:00', t3 && t3.has && Math.abs(t3.scrollTop - ((9 - t3.start) * t3.hourH - 6)) <= 2, JSON.stringify(t3));

// T4 周视图同样
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
schedMode='week';renderSchedule&&(document.querySelector('#schedulePane').innerHTML=renderSchedule(),scrollSchedTo9(document.querySelector('#schedulePane')));
await w(600);const wrap=document.querySelector('.sc-timewrap');
return{scrollTop:wrap?Math.round(wrap.scrollTop):-1,has:!!wrap};})()`);
ok('T4 周视图默认定位 9:00', t4 && t4.has && Math.abs(t4.scrollTop - 390) <= 2, JSON.stringify(t4));

// T5 月视图不强制滚动
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
schedMode='month';document.querySelector('#schedulePane').innerHTML=renderSchedule();scrollSchedTo9(document.querySelector('#schedulePane'));await w(300);
const pane=document.querySelector('#schedulePane');
return{hasTimewrap:!!pane.querySelector('.sc-timewrap'),scroll:pane.querySelector('.sc-timewrap')?Math.round(pane.querySelector('.sc-timewrap').scrollTop):0,
monthCell:!!pane.querySelector('.sc-cell')};})()`);
ok('T5 月视图不受影响', t5 && t5.monthCell && (!t5.hasTimewrap || t5.scroll === 0), JSON.stringify(t5));

// T6 版本
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='all';renderSidebar();openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T6 版本 V4.5.30', t6 && t6.v === 'V4.5.30', JSON.stringify(t6));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
