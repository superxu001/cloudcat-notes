import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9077;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9707;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r77e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 460) : '')); };
const reset = html => `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
const ed=document.querySelector('#editor');ed.innerHTML=${JSON.stringify(html)};initAllBlocks(ed);await w(230);})()`;

// T1 表格：悬停不同单元格，块手柄固定在表格左上角
await ev(`(${reset('<p>上文</p><div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody><tr><th>日期</th><th>工作</th></tr><tr><td>20261214</td><td>任务一</td></tr><tr><td>20261215</td><td>任务二</td></tr></tbody></table></div></div><p>下文</p>')})`);
const p1 = await ev(`(()=>{const c=document.querySelectorAll('#editor .table-blk td')[0];const r=c.getBoundingClientRect();return{x:Math.round(r.left+8),y:Math.round(r.top+8)};})()`);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p1.x, y: p1.y, button: 'none' });
await sleep(300);
const t1a = await ev(`(()=>{const h=document.querySelector('#blkHandle');return{top:h.style.top,left:h.style.left,show:h.classList.contains('show'),type:document.querySelector('#bhType')?.textContent.trim()};})()`);
const p2 = await ev(`(()=>{const c=document.querySelectorAll('#editor .table-blk td')[3];const r=c.getBoundingClientRect();return{x:Math.round(r.left+8),y:Math.round(r.top+8)};})()`);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p2.x, y: p2.y, button: 'none' });
await sleep(300);
const t1b = await ev(`(()=>{const h=document.querySelector('#blkHandle');return{top:h.style.top,left:h.style.left,show:h.classList.contains('show')};})()`);
const t1c = await ev(`(()=>{const rail=document.querySelector('#editor .tbl-rail'),crail=document.querySelector('#editor .tbl-crail');
return{rail:rail?getComputedStyle(rail).opacity:'',crail:crail?getComputedStyle(crail).opacity:''};})()`);
ok('T1 表格手柄固定在左上角且行列手柄隐藏',
  t1a && t1b && t1a.show && t1b.show && t1a.top === t1b.top && t1a.left === t1b.left &&
  t1c.rail === '0' && t1c.crail === '0', JSON.stringify({ t1a, t1b, t1c }));

// T2 新增标题立即带折叠按钮
await ev(`(${reset('<p>正文</p>')})`);
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');
const h=document.createElement('h2');h.textContent='新标题';insertBlock(h);await w(260);
const el=ed.querySelector('h2');return{has:!!el,fold:!!el&&!!el.querySelector(':scope > .hfold'),tip:el?.querySelector('.hfold')?.getAttribute('data-tip')};})()`);
ok('T2 新增标题立即有折叠按钮', t2 && t2.has && t2.fold && t2.tip === '收起', JSON.stringify(t2));

// T3 时间可键入（text）且有下拉菜单
await ev(`(${reset('<p><span class="cc-chip cc-date" contenteditable="false" data-date="2026-12-20">12月20日</span></p>')})`);
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openDatePicker(document.querySelector('#editor .cc-date'));await w(320);})()`);
const t3 = await ev(`(()=>{const tm=document.querySelector('#dpRemindTime');const menu=document.querySelector('#dpTimeMenu');
return{type:tm?tm.type:'',value:tm?tm.value:'',disabled:tm?tm.disabled:null,
menuOpts:menu?menu.querySelectorAll('button[data-tv]').length:0,caret:!!document.querySelector('#dpTimeCaret')};})()`);
ok('T3 时间可键入且有下拉', t3 && t3.type === 'text' && /^\d{2}:\d{2}$/.test(t3.value) && t3.disabled === false && t3.menuOpts >= 48 && t3.caret, JSON.stringify(t3));

// T4 键入时间后失焦写回；下拉点选也写回
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const tm=document.querySelector('#dpRemindTime'),st=document.querySelector('#dpSetTime');
st.checked=true;st.dispatchEvent(new Event('change',{bubbles:true}));await w(160);
tm.value='16:45';tm.dispatchEvent(new Event('blur',{bubbles:true}));await w(220);
const chip=document.querySelector('#editor .cc-date');
const typed=chip.dataset.time||'';
document.querySelector('#dpTimeCaret').click();await w(120);
const shown=document.querySelector('#dpTimeMenu').classList.contains('show');
const btn=[...document.querySelectorAll('#dpTimeMenu button')].find(x=>x.dataset.tv==='09:30');btn.click();await w(220);
return{typed,shown,picked:chip.dataset.time||'',txt:chip.textContent.trim(),menuClosed:!document.querySelector('#dpTimeMenu').classList.contains('show')};})()`);
ok('T4 键入与下拉选择都生效', t4 && t4.typed === '16:45' && t4.shown && t4.picked === '09:30' && t4.menuClosed, JSON.stringify(t4));
await ev(`closeChipPop&&closeChipPop()`);

// T5 提及面板新样式
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.people=['云猫','hello'];openWikiPicker();await w(320);})()`);
const t5 = await ev(`(()=>{const m=document.querySelector('.modal.wk-modal'),b=document.querySelector('#wikiBox');
const hd=b.querySelector('.wk-hd'),it=b.querySelector('#wkPeople .wk-item');
const cs=it?getComputedStyle(it.querySelector('.wk-t')):null;
return{w:m?Math.round(m.getBoundingClientRect().width):0,hd:hd?hd.textContent.replace(/\\s+/g,' ').trim():'',
ph:b.querySelector('#wkSearch')?.placeholder,color:cs?cs.color:'',
tabs:[...b.querySelectorAll('.wk-tab')].map(x=>x.textContent.trim()).join('/')};})()`);
ok('T5 提及面板新交互', t5 && t5.w === 312 && t5.ph === '搜索姓名，回车选择'
  && t5.tabs === '人员/文档/日程', JSON.stringify(t5));
await ev(`closeModal()`);

// T6 版本
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T6 版本 V4.5.30', t6 && t6.v === 'V4.5.30', JSON.stringify(t6));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
