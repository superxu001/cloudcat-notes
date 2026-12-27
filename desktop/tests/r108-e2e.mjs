import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9108;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9759;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r108e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 触发 #bubble 显示后执行 BT-3.2 断言脚本（22 条）
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(350);renderBubble();bubble().classList.add('show');await w(450);})()`);
const assertSrc = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'bubble-toolbar-assert.js'), 'utf8');
const res = await ev(assertSrc);
ok('T1 BT-3.2 浮动工具条 22 条规范断言全过', res && res.pass === 22 && res.fail === 0, JSON.stringify(res));
if (res && res.results) { for (const r of res.results) if (!r.pass) console.log('  FAIL', r.id, r.detail); }

// T2 无小笔、单分隔线、顺序与版本
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const b=document.querySelector('#bubble');
const order=[...b.querySelectorAll('button[data-b]')].map(x=>x.dataset.b);
const clear=!!b.querySelector('[data-b="clear"]');const sep=b.querySelectorAll('.bsep').length;
const first=b.querySelector('button');
openSettings();await w(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();
return{order,clear,sep,firstB:first&&first.dataset.b,ver:v?v.textContent.trim():'',hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasNote:!!(log&&log.textContent.includes('BT-3.2'))};})()`);
ok('T2 去掉小笔/单分隔线/顺序/版本 V4.5.30', t2 && !t2.clear && t2.sep === 1 && t2.firstB === 'size'
  && t2.order.join(',') === 'size,block,list,align,bold,strikeThrough,italic,underline,link,code,color-apply,color,highlight-apply,highlight'
  && t2.ver === 'V4.5.30' && t2.hasLog && t2.hasNote, JSON.stringify(t2));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
