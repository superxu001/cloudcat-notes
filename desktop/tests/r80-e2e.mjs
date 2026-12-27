import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9080;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9713;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r80e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 450) : '')); };
const reset = html => `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');ed.innerHTML=${JSON.stringify(html)};initAllBlocks(ed);await w(240);})()`;

// T1 笔记内查找：⌘F 唤起、计数、循环、Esc 关闭
await ev(`(${reset('<h2>项目进展</h2><p>本周项目完成度 60%，下周继续推进项目验收。</p><p>项目风险：排期紧。</p>')})`);
const t1a = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
document.dispatchEvent(new KeyboardEvent('keydown',{key:'f',metaKey:true,bubbles:true,cancelable:true}));await w(180);
const box=document.querySelector('#docFind');
if(box.hidden){const b=document.querySelector('#btnFind');if(b)b.click();await w(160);}
const inp=document.querySelector('#docFindInput');
inp.value='项目';inp.dispatchEvent(new Event('input',{bubbles:true}));await w(260);
const count=document.querySelector('#docFindCount').textContent;
inp.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await w(160);
const count2=document.querySelector('#docFindCount').textContent;
return{shown:!box.hidden,count,count2,hl:!!(window.CSS&&CSS.highlights&&CSS.highlights.get('note-find'))};})()`);
const t1b = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
document.querySelector('#docFindClose').click();await w(200);
return{hidden:document.querySelector('#docFind').hidden,hl:!!(window.CSS&&CSS.highlights&&CSS.highlights.get('note-find'))};})()`);
ok('T1 笔记内查找可用', t1a && t1a.shown && t1a.count === '1/4' && t1a.count2 === '2/4' && t1a.hl
  && t1b.hidden && !t1b.hl, JSON.stringify({ t1a, t1b }));

// T2 @ 面板窄小面板
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.people=['云猫','hello','顾清和'];openWikiPicker();await w(320);})()`);
const t2 = await ev(`(()=>{const m=document.querySelector('.modal.wk-modal');const it=document.querySelector('#wikiBox .wk-item');
const av=it&&it.querySelector('.wk-av');
return{w:m?Math.round(m.getBoundingClientRect().width):0,h:it?Math.round(it.getBoundingClientRect().height):0,
av:av?Math.round(av.getBoundingClientRect().width):0,tabs:[...document.querySelectorAll('.wk-tab')].map(x=>x.textContent.trim()).join('/')};})()`);
ok('T2 @面板为窄小面板', t2 && t2.w === 312 && t2.h >= 36 && t2.h <= 44 && t2.av <= 30 && t2.tabs === '人员/文档/日程', JSON.stringify(t2));
await ev(`closeModal()`);

// T3 联系人模块：iframe 加载 + 联系人同步到 @ 面板
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='contacts';renderSidebar();await w(1800);})()`);
const t3 = await ev(`(()=>{const f=document.querySelector('#contactsFrame');
let inner=null, people=null, notes=null;
try{
  const w=f.contentWindow;
  inner=!!w.document.querySelector('.board');
  people=w.contactsApp?w.contactsApp.getData().contacts.length:0;
  notes=w.contactsApp?w.contactsApp.getData().notes.length:0;
}catch(e){}
return{frame:!!f,inner,people,notes,statePeople:(state.people||[]).length,
pageShown:!document.querySelector('#contactsPage').hidden};})()`);
ok('T3 联系人模块已替换为单文件版', t3 && t3.frame && t3.inner && t3.people >= 5 && t3.statePeople >= 5 && t3.pageShown, JSON.stringify(t3));

// T4 版本
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='all';renderSidebar();openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T4 版本 V4.5.30', t4 && t4.v === 'V4.5.30', JSON.stringify(t4));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
