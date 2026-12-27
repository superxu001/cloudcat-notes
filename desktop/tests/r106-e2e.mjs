import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9106;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9757;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r106e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 普通有序列表序号热区悬停：浅蓝背景 + 手型光标，移开恢复
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(350);
const ed=document.querySelector('#editor');
ed.innerHTML='<ol><li id="l1">五类服务商共用一套建档</li><li id="l2">支持列表筛选、详情查看</li><li id="l3">自动生成全平台递增的</li></ol><p id="p1">正文段落</p>';
initAllBlocks(ed);await w(150);
const li=ed.querySelector('#l1');const lr=li.getBoundingClientRect();
const bg=()=>getComputedStyle(li,'::before').backgroundColor;
const cursor=()=>getComputedStyle(li,'::after').cursor;
const before={cls:li.classList.contains('num-hot'),bg:bg(),cursor:cursor()};
// 移到序号热区（li 左侧）
li.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:Math.round(lr.left-14),clientY:Math.round(lr.top+10)}));
await w(180);
const hot={cls:li.classList.contains('num-hot'),bg:bg(),cursor:cursor(),tip:!!document.querySelector('.num-tip.show')};
// 移到正文段落，热区取消
const p=ed.querySelector('#p1');const pr=p.getBoundingClientRect();
p.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:Math.round(pr.left+40),clientY:Math.round(pr.top+8)}));
await w(180);
const off={cls:li.classList.contains('num-hot'),bg:bg()};
return{before,hot,off};})()`);
ok('T1 普通有序列表序号悬停浅蓝背景 + 手型光标，移开恢复', t1 && !t1.before.cls && t1.before.bg === 'rgba(0, 0, 0, 0)'
  && t1.hot.cls && /^rgba\(/.test(t1.hot.bg || '') && t1.hot.bg !== 'rgba(0, 0, 0, 0)' && t1.hot.cursor === 'pointer' && t1.hot.tip
  && !t1.off.cls && t1.off.bg === 'rgba(0, 0, 0, 0)', JSON.stringify(t1));

// T2 版本 V4.5.30 + 更新日志
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasItem:!!(log&&log.textContent.includes('普通有序列表的序号热区'))};})()`);
ok('T2 版本 V4.5.30 + 更新日志', t2 && t2.v === 'V4.5.30' && t2.appVer === 'V4.5.30' && t2.hasLog && t2.hasItem, JSON.stringify(t2));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
