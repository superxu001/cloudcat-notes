import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9104;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9755;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r104e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 悬停块手柄：当前块浅蓝色背景高亮；移开取消；换块跟随
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(350);
const ed=document.querySelector('#editor');
ed.innerHTML='<p id="p1">需求编号：26113270</p><p id="p2">提出部门：中台&amp;增值服务-示例项目</p>';
initAllBlocks(ed);await w(120);
const p1=ed.querySelector('#p1'),p2=ed.querySelector('#p2');
const handle=document.querySelector('#blkHandle');
const move=el=>{const r=el.getBoundingClientRect();el.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:Math.round(r.left+40),clientY:Math.round(r.top+8)}));};
move(p1);await w(120);
const shown=handle.classList.contains('show');
const beforeBg=getComputedStyle(p1).backgroundColor;
handle.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));await w(120);
const on1={cls:p1.classList.contains('blk-hover'),bg:getComputedStyle(p1).backgroundColor,shadow:getComputedStyle(p1).boxShadow};
handle.dispatchEvent(new MouseEvent('mouseleave',{bubbles:true}));await w(100);
const off1={cls:p1.classList.contains('blk-hover')};
// 移到第二块再悬停手柄
move(p2);await w(120);
handle.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));await w(100);
const on2={cls:p2.classList.contains('blk-hover'),p1:!p1.classList.contains('blk-hover')};
// 滚动清除高亮
window.dispatchEvent(new Event('scroll'));await w(80);
const afterScroll={cls:p2.classList.contains('blk-hover')};
return{shown,beforeBg,on1,off1,on2,afterScroll};})()`);
ok('T1 悬停功能图标当前块浅蓝高亮（移开/滚动取消，换块跟随）', t1 && t1.shown && t1.beforeBg === 'rgba(0, 0, 0, 0)'
  && t1.on1.cls && /^rgba\(/.test(t1.on1.bg || '') && t1.on1.bg !== 'rgba(0, 0, 0, 0)' && t1.on1.shadow !== 'none'
  && !t1.off1.cls && t1.on2.cls && t1.on2.p1 && !t1.afterScroll.cls, JSON.stringify(t1));

// T2 版本 V4.5.30 + 更新日志
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasHover:!!(log&&log.textContent.includes('浅蓝色背景高亮'))};})()`);
ok('T2 版本 V4.5.30 + 更新日志', t2 && t2.v === 'V4.5.30' && t2.appVer === 'V4.5.30' && t2.hasLog && t2.hasHover, JSON.stringify(t2));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
