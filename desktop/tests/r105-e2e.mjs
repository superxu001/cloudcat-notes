import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9105;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9756;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r105e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 容器包裹文档时：悬停 H1 手柄只高亮 H1，不高亮整篇容器
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(350);
const ed=document.querySelector('#editor');
ed.innerHTML='<div id="wrap" class="doc-wrap-inner"><h1 id="h1">一、需求背景</h1><ul><li id="li1">需求编号：26113270</li><li>提出部门：中台&amp;增值服务-示例项目</li></ul><p id="p1">正文段落</p></div>';
initAllBlocks(ed);await w(150);
const wrap=ed.querySelector('#wrap'),h1=ed.querySelector('#h1'),li1=ed.querySelector('#li1'),p1=ed.querySelector('#p1');
const handle=document.querySelector('#blkHandle');
const move=el=>{const r=el.getBoundingClientRect();el.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:Math.round(r.left+40),clientY:Math.round(r.top+8)}));};
move(h1);await w(120);
handle.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));await w(100);
const r1={h1:h1.classList.contains('blk-hover'),wrap:wrap.classList.contains('blk-hover'),ed:ed.classList.contains('blk-hover'),h1Bg:getComputedStyle(h1).backgroundColor,wrapBg:getComputedStyle(wrap).backgroundColor};
handle.dispatchEvent(new MouseEvent('mouseleave',{bubbles:true}));await w(80);
move(li1);await w(120);
handle.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));await w(100);
const r2={li:li1.classList.contains('blk-hover'),h1:h1.classList.contains('blk-hover'),wrap:wrap.classList.contains('blk-hover'),liBg:getComputedStyle(li1).backgroundColor};
handle.dispatchEvent(new MouseEvent('mouseleave',{bubbles:true}));await w(80);
move(p1);await w(120);
handle.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));await w(100);
const r3={p:p1.classList.contains('blk-hover'),wrap:wrap.classList.contains('blk-hover')};
handle.dispatchEvent(new MouseEvent('mouseleave',{bubbles:true}));
return{r1,r2,r3};})()`);
ok('T1 容器内文档：悬停手柄只高亮当前 H1/列表项/段落，不染整篇', t1 && t1.r1.h1 && !t1.r1.wrap && !t1.r1.ed && t1.r1.h1Bg !== 'rgba(0, 0, 0, 0)' && t1.r1.wrapBg === 'rgba(0, 0, 0, 0)'
  && t1.r2.li && !t1.r2.h1 && !t1.r2.wrap && t1.r2.liBg !== 'rgba(0, 0, 0, 0)'
  && t1.r3.p && !t1.r3.wrap, JSON.stringify(t1));

// T2 版本 V4.5.30 + 更新日志
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasFix:!!(log&&log.textContent.includes('精确匹配'))};})()`);
ok('T2 版本 V4.5.30 + 更新日志', t2 && t2.v === 'V4.5.30' && t2.appVer === 'V4.5.30' && t2.hasLog && t2.hasFix, JSON.stringify(t2));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
