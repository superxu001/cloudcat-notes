import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9078;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9709;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r78e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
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

// T1 附件块图标统一回形针
await ev(`(${reset('<div class="blk file-blk" contenteditable="false" data-kind="sheet" data-href="#"><span class="btile"><svg viewBox="0 0 24 24"><use href="#b-attachment"/></svg></span><div class="f-meta"><div class="f-name">角色功能管理.xlsx</div><div class="f-size">电子表格 · 54.6 KB</div></div></div>')})`);
const t1 = await ev(`(()=>{const use=document.querySelector('#editor .file-blk .btile use');
const d=document.querySelector('#editor .file-blk');return{href:use?use.getAttribute('href'):'',has:!!d};})()`);
ok('T1 附件图标为回形针', t1 && t1.has && t1.href === '#b-attachment', JSON.stringify(t1));

// T2 日期弹窗：设置时间 + 提醒 双开关，提醒时机 8 项
await ev(`(${reset('<p><span class="cc-chip cc-date" contenteditable="false" data-date="2026-12-20">12月20日</span></p>')})`);
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openDatePicker(document.querySelector('#editor .cc-date'));await w(320);})()`);
const t2 = await ev(`(()=>{const st=document.querySelector('#dpSetTime'),rm=document.querySelector('#dpRemind');
const tm=document.querySelector('#dpRemindTime'),btn=document.querySelector('#dpWhenBtn'),menu=document.querySelector('#dpWhenMenu');
const n=new Date(),now=String(n.getHours()).padStart(2,'0')+':'+String(n.getMinutes()).padStart(2,'0');
return{set:!!st,remind:!!rm,timeVal:tm?tm.value:'',now,when:btn?btn.textContent.trim():'',opts:menu?menu.querySelectorAll('[data-wv]').length:0,
labels:[...document.querySelectorAll('.dp-set-lbl')].map(x=>x.textContent.trim())};})()`);
ok('T2 时间/提醒双开关与时机列表', t2 && t2.set && t2.remind && /^\d{2}:\d{2}$/.test(t2.timeVal)
  && t2.opts === 8 && /事件发生时/.test(t2.when) && t2.labels.join('/') === '设置时间/提醒', JSON.stringify(t2));

// T3 勾选时间后回显、提醒时机写入
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const chip=document.querySelector('#editor .cc-date');
const st=document.querySelector('#dpSetTime'),rm=document.querySelector('#dpRemind'),tm=document.querySelector('#dpRemindTime');
st.checked=true;st.dispatchEvent(new Event('change',{bubbles:true}));await w(160);
const afterTime={data:chip.dataset.time||'',txt:chip.textContent.trim()};
tm.value='16:45';tm.dispatchEvent(new Event('change',{bubbles:true}));await w(180);
const typed={data:chip.dataset.time||'',txt:chip.textContent.trim()};
rm.checked=true;rm.dispatchEvent(new Event('change',{bubbles:true}));await w(160);
const remindOn=chip.dataset.remind||'';
document.querySelector('#dpWhenBtn').click();await w(100);
const opt=[...document.querySelectorAll('#dpWhenMenu [data-wv]')].find(x=>x.dataset.wv==='15m');opt.click();await w(180);
return{afterTime,typed,remindOn,remindFinal:chip.dataset.remind||'',txt:chip.textContent.trim()};})()`);
ok('T3 时间回显与提醒时机写入', t3 && /16:45/.test(t3.typed.data) && /16:45/.test(t3.typed.txt)
  && t3.remindOn === 'at' && t3.remindFinal === '15m', JSON.stringify(t3));
await ev(`closeChipPop&&closeChipPop()`);

// T4 @ 面板新交互：3 tab、成员标识、计数、无确定按钮
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.people=['云猫','hello','顾清和'];openWikiPicker();await w(320);})()`);
const t4 = await ev(`(()=>{const b=document.querySelector('#wikiBox');
return{tabs:[...b.querySelectorAll('.wk-tab')].map(x=>x.textContent.trim()).join('/'),
ph:b.querySelector('#wkSearch')?.placeholder,roles:b.querySelectorAll('#wkPeople .wk-role').length,
count:b.querySelector('#wkCount')?.textContent.trim(),hint:b.querySelector('.wk-foot-hint')?.textContent.replace(/\\s+/g,' ').trim(),
confirm:!!b.querySelector('#wkMention')};})()`);
ok('T4 @面板新交互', t4 && t4.tabs === '人员/文档/日程' && t4.ph === '搜索姓名，回车选择'
  && t4.roles >= 3 && /项/.test(t4.count || '') && /Esc/.test(t4.hint || '') && !t4.confirm, JSON.stringify(t4));
await ev(`closeModal()`);

// T5 联系人管理：开关 + 导航入口 + 弹窗 + 新增/删除
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='all';renderSidebar();await w(300);
openSettings();await w(280);})()`);
const t5a = await ev(`(()=>{const sw=document.querySelector('#contactsSw'),row=sw&&sw.closest('.set-row');
openSettingsCloseHack=()=>{};return{has:!!sw,checked:sw?sw.checked:null,label:row?row.textContent.trim().slice(0,20):''};})()`);
await ev(`closeModal()`);
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const nav=document.querySelector('#navContacts');
if(nav)nav.click();await w(1600);})()`);
const t5b = await ev(`(()=>{const f=document.querySelector('#contactsFrame');
let inner=false,people=0;
try{inner=!!f.contentWindow.document.querySelector('.board');people=f.contentWindow.contactsApp.getData().contacts.length}catch(e){}
return{page:!document.querySelector('#contactsPage').hidden,inner,people};})()`);
ok('T5 联系人模块可用', t5a && t5a.has && t5a.checked && t5b.page && t5b.inner && t5b.people >= 5, JSON.stringify({ t5a, t5b }));
await ev(`state.view='all';renderSidebar()`);

// T6 版本
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T6 版本 V4.5.30', t6 && t6.v === 'V4.5.30', JSON.stringify(t6));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
