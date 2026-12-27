import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9101;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9748;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r101e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 悬停标题区显示「添加云猫」按钮
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(400);
const inner=document.querySelector('#docWrap .doc-inner');const tools=document.querySelector('#docCatTools');
const before={hidden:tools.hidden,open:inner.classList.contains('cat-tools-open'),op:getComputedStyle(tools).opacity};
document.querySelector('#docTitle').dispatchEvent(new MouseEvent('mouseenter',{bubbles:false}));await w(280);
const after={open:inner.classList.contains('cat-tools-open'),op:getComputedStyle(tools).opacity,hidden:tools.hidden,txt:(document.querySelector('#docCatAdd')||{}).textContent.trim()};
return{before,after,docId:activeDocId};})()`);
ok('T1 悬停标题区显示「添加云猫」按钮', t1 && !t1.before.open && t1.before.op === '0'
  && t1.after.open && !t1.after.hidden && t1.after.op === '1' && /添加云猫/.test(t1.after.txt || ''), JSON.stringify(t1));

// T2 点击添加云猫：显示欢迎页同款云猫插画、按钮隐藏、按文档持久化
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
document.querySelector('#docCatAdd').click();await w(160);
const doc=getDoc(activeDocId);const inner=document.querySelector('#docWrap .doc-inner');
const wrap=document.querySelector('#docCatWrap');const tools=document.querySelector('#docCatTools');
const art=wrap.querySelector('svg.doc-cat-art');
const add={cat:doc.cat===true,wrapVisible:!wrap.hidden,hasArt:!!art,artPaths:art?art.querySelectorAll('path').length:0,hasRemove:!!wrap.querySelector('#docCatRemove'),toolsHidden:tools.hidden,hasClass:inner.classList.contains('has-doc-cat')};
openDoc(activeDocId,{force:true});await w(300);
const wrap2=document.querySelector('#docCatWrap');
const reopened={cat:getDoc(activeDocId).cat===true,wrapVisible:!wrap2.hidden,hasArt:!!wrap2.querySelector('svg.doc-cat-art')};
return{add,reopened};})()`);
ok('T2 点击添加云猫（插画展示 + 持久化重开保持）', t2 && t2.add.cat && t2.add.wrapVisible && t2.add.hasArt && t2.add.artPaths > 10
  && t2.add.hasRemove && t2.add.toolsHidden && t2.add.hasClass && t2.reopened.cat && t2.reopened.wrapVisible && t2.reopened.hasArt, JSON.stringify(t2));

// T3 悬停云猫显示移除按钮（CSS）且点击可移除
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const rm=document.querySelector('#docCatRemove');const wrap=document.querySelector('#docCatWrap');
const cs=getComputedStyle(rm);
const cssText=[...document.querySelectorAll('style')].map(x=>x.textContent).join('\\n');
const hoverRule=cssText.indexOf('.doc-cat-wrap:hover .doc-cat-remove')>=0&&cssText.indexOf('.doc-cat-wrap:hover .doc-cat-remove{opacity:1')>=0;
const before={opacity:cs.opacity,pe:cs.pointerEvents};
rm.click();await w(140);
const doc=getDoc(activeDocId);const wrap2=document.querySelector('#docCatWrap');const tools=document.querySelector('#docCatTools');
const after={cat:doc.cat===false,wrapHidden:wrap2.hidden,wrapEmpty:!wrap2.querySelector('svg'),toolsHidden:tools.hidden,hasClass:document.querySelector('#docWrap .doc-inner').classList.contains('has-doc-cat')};
return{before,hoverRule,after};})()`);
ok('T3 悬停显示移除按钮 + 点击移除云猫', t3 && t3.before.opacity === '0' && t3.before.pe === 'none' && t3.hoverRule
  && t3.after.cat && t3.after.wrapHidden && t3.after.wrapEmpty && !t3.after.toolsHidden && !t3.after.hasClass, JSON.stringify(t3));

// T4 欢迎页文档不重复显示添加入口（保留原有插画）
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
openDoc('d_welcome',{force:true});await w(300);
const inner=document.querySelector('#docWrap .doc-inner');const tools=document.querySelector('#docCatTools');const wrap=document.querySelector('#docCatWrap');
const r={welcome:inner.classList.contains('has-welcome'),toolsHidden:tools.hidden,wrapHidden:wrap.hidden,cat:!!getDoc('d_welcome').cat};
document.querySelector('#docTitle').dispatchEvent(new MouseEvent('mouseenter',{bubbles:false}));await w(80);
r.openAfterHover=inner.classList.contains('cat-tools-open');
return r;})()`);
ok('T4 欢迎页保留原插画且不显示添加按钮', t4 && t4.welcome && t4.toolsHidden && t4.wrapHidden && !t4.cat && !t4.openAfterHover, JSON.stringify(t4));

// T5 版本 V4.5.30 + 更新日志
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasCat:!!(log&&log.textContent.includes('添加云猫'))};})()`);
ok('T5 版本 V4.5.30 + 更新日志', t5 && t5.v === 'V4.5.30' && t5.appVer === 'V4.5.30' && t5.hasLog && t5.hasCat, JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
