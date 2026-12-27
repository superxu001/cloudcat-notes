import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9063;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9678;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r62e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 430) : '')); };

// T1 表格内待办与文字垂直居中
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(400);
const ed=document.querySelector('#editor');
ed.innerHTML='<table><tbody><tr><td><p>20261214</p></td><td><div class="todo-item"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">1、周报汇报，10:00，明天 10:00</div></div></td></tr></tbody></table>';
initAllBlocks(ed);await wait(400);
const ti=ed.querySelector('td .todo-item'),box=ti.querySelector('.todo-box'),text=ti.querySelector('.todo-text');
const br=box.getBoundingClientRect(),tr=text.getBoundingClientRect(),ir=ti.getBoundingClientRect();
return{alignCenter:Math.round(Math.abs((br.top+br.height/2)-(tr.top+tr.height/2))*10)/10,
 boxInRow:br.top>=ir.top-1&&br.bottom<=ir.bottom+1};})()`);
ok('T1 表格待办垂直居中', t1 && t1.alignCenter <= 3 && t1.boxInRow, JSON.stringify(t1));

// T2 标题折叠按钮不占内容流、标题与正文左对齐
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
ed.innerHTML='<h1>20261214</h1><p>货主端：</p>';initAllBlocks(ed);await wait(400);
const h1=ed.querySelector('h1'),p=ed.querySelector('p');
const fold=h1.querySelector('.hfold');
const hr=h1.getBoundingClientRect(),pr=p.getBoundingClientRect();
const fr=fold?fold.getBoundingClientRect():null;
return{hasFold:!!fold,titleLeft:Math.round(hr.left),paraLeft:Math.round(pr.left),
 foldLeft:fr?Math.round(fr.left-hr.left):null,foldOutside:fr?fr.right<=hr.left+1:null,
 textLeft:(()=>{const tn=[...h1.childNodes].find(n=>n.nodeType===3&&n.nodeValue.trim());const r=document.createRange();r.selectNodeContents(tn||h1);return Math.round(r.getBoundingClientRect().left)})()};})()`);
ok('T2 标题折叠按钮在左侧留白', t2 && t2.hasFold && t2.titleLeft === t2.paraLeft && t2.foldLeft <= -18 && t2.foldOutside && Math.abs(t2.textLeft - t2.titleLeft) <= 2, JSON.stringify(t2));

// T3 日期弹层提醒：勾选变大 + 确定按钮生效
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
ed.innerHTML='<p>日期：<span class="cc-chip cc-date" data-date="2026-12-14">12月14日</span> 结束</p>';
initAllBlocks(ed);await wait(300);
const chip=ed.querySelector('.cc-chip.cc-date');
chip.click();await wait(400);
const pop=document.querySelector('.cc-pop');
if(!pop)return{pop:false};
const cb=pop.querySelector('#dpRemindOn');
const cbSize=cb?Math.round(cb.getBoundingClientRect().width):0;
const hasOk=!!pop.querySelector('.dp-remind-ok');
if(cb&&!cb.checked)cb.click();
await wait(200);
const tm=pop.querySelector('#dpRemindTime');
if(tm){tm.disabled=false;tm.value='10:30';tm.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));}
await wait(500);
return{pop:true,cbSize,hasOk,closed:!document.querySelector('.cc-pop'),
 hasRemind:chip.classList.contains('has-remind'),remind:chip.dataset.remind||'',
 chipText:chip.textContent.trim()};})()`);
ok('T3 日期提醒（无确认按钮）', t3 && t3.pop && t3.cbSize >= 16 && t3.hasOk === false && t3.closed && t3.hasRemind && /10:30$/.test(t3.remind), JSON.stringify(t3));

// T4 日历入口已移除（侧栏 + 窄栏）
const t4 = await ev(`(()=>{state.settings.calendarOn=true;renderSidebar();
return{nav:!!document.querySelector('[data-view="calendar"]'),mr:!!document.querySelector('#miniRail [data-mr="calendar"]')};})()`);
ok('T4 日历入口已移除', t4 && !t4.nav && !t4.mr, JSON.stringify(t4));

// T5 版本
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',v38:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T5 版本 V4.5.30', t5 && t5.v === 'V4.5.30' && t5.v38, JSON.stringify(t5));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
