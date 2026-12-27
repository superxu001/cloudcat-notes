import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9068;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9692;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r68e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 430) : '')); };

// T1 日视图点击空白时段 → 打开新建日程并预填时间
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.scheduleBoard=true;state.view='schedule';renderSidebar();await wait(700);
document.querySelector('[data-smode="day"]')?.click();await wait(500);})()`);
const pt = await ev(`(()=>{const tr=document.querySelector('#scTrack');const r=tr.getBoundingClientRect();return{x:Math.round(r.left+100),y:Math.round(r.top+32*10+16)};})()`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
await sleep(700);
const t1 = await ev(`(()=>{const title=document.querySelector('#evTitle');const st=document.querySelector('#evStart');const en=document.querySelector('#evEnd');const dt=document.querySelector('#evDate');
return{modal:!!title,start:st?st.value:'',end:en?en.value:'',date:dt?dt.value:'',track:!!document.querySelector('#scTrack')};})()`);
const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
ok('T1 日视图点空白新建日程', t1 && t1.modal && /^\d{2}:(00|30)$/.test(t1.start) && /^\d{2}:(00|30)$/.test(t1.end) && toMin(t1.end) - toMin(t1.start) === 60 && /^\d{4}-\d{2}-\d{2}$/.test(t1.date) && t1.track, JSON.stringify({ ...t1, span: toMin(t1.end) - toMin(t1.start) }));

// T2 表格内待办与首行文字居中
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
document.querySelector('#evSave')||document.querySelector('[data-close]');
const close=document.querySelector('[data-close]');if(close)close.click();
state.view='all';renderSidebar();await wait(400);newDoc(null);await wait(400);
const ed=document.querySelector('#editor');
ed.innerHTML='<table><tbody><tr><td><div class="todo-item"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">第一行文字<br>第二行继续写很长的内容</div></div></td></tr></tbody></table>';
initAllBlocks(ed);await wait(500);})()`);
const t2 = await ev(`(()=>{const ed=document.querySelector('#editor');const box=ed.querySelector('td .todo-box'),text=ed.querySelector('td .todo-text');
const br=box.getBoundingClientRect();const tn=text.childNodes[0];const rg=document.createRange();rg.selectNodeContents(tn);const tr=rg.getBoundingClientRect();
return{boxCenter:Math.round(br.top+br.height/2),lineCenter:Math.round(tr.top+tr.height/2),diff:Math.abs(Math.round(br.top+br.height/2)-Math.round(tr.top+tr.height/2))};})()`);
ok('T2 表格待办与首行居中', t2 && t2.diff <= 3, JSON.stringify(t2));

// T3 表格内日期 chip 勾选提醒 → 闹钟+时间
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
ed.innerHTML='<table><tbody><tr><td><p>1、周报汇报，10:00，<span class="cc-chip cc-date" data-date="2026-12-14">12月14日</span></p></td></tr></tbody></table>';
initAllBlocks(ed);await wait(400);
ed.querySelector('td .cc-chip.cc-date').click();await wait(500);
const pop=document.querySelector('.cc-pop');const cb=pop?pop.querySelector('#dpRemindOn'):null;
if(cb&&!cb.checked)cb.click();await wait(600);
const chip=ed.querySelector('td .cc-chip.cc-date');
return{pop:!!pop,cls:chip.className,text:chip.textContent.trim(),remind:chip.dataset.remind||'',hasClock:chip.innerHTML.indexOf('circle')>=0};})()`);
ok('T3 表格日期提醒立即变闹钟', t3 && t3.pop && t3.cls.indexOf('has-remind') >= 0 && /明天|今天/.test(t3.text) && /\d{2}:\d{2}/.test(t3.text) && t3.hasClock && t3.remind.length > 0, JSON.stringify(t3));

// T4 单元格多行时块手柄与行对齐
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
ed.innerHTML='<table><tbody><tr><td><p>20261214</p><p>20261215</p><p>20261216</p><p>20261217</p></td><td><p>内容一</p><p>内容二</p></td></tr></tbody></table>';
initAllBlocks(ed);await wait(500);})()`);
const pts = await ev(`(()=>{const ed=document.querySelector('#editor');return [...ed.querySelectorAll('td p')].slice(0,3).map(p=>{const r=p.getBoundingClientRect();return{x:Math.round(r.left+8),y:Math.round(r.top+r.height/2),top:Math.round(r.top)};});})()`);
const diffs = [];
for (let i = 0; i < 3; i++) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pts[i].x, y: pts[i].y }); await sleep(420);
  const d = await ev(`(()=>{const hd=document.querySelector('#blkHandle');const r=hd.getBoundingClientRect();return{shown:hd.classList.contains('show'),top:Math.round(r.top)};})()`);
  diffs.push({ shown: d.shown, diff: d.top - pts[i].top });
}
ok('T4 单元格多行手柄对齐', diffs.every(d => d.shown && Math.abs(d.diff) <= 2), JSON.stringify(diffs));

// T5 版本
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',v38:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T5 版本 V4.5.30', t5 && t5.v === 'V4.5.30' && t5.v38, JSON.stringify(t5));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
