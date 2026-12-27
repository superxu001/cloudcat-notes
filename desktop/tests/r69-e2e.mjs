import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9069;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9694;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r69e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 430) : '')); };

// 准备一段文字并选中
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await wait(400);
const ed=document.querySelector('#editor');ed.innerHTML='<p>选中这段文字，等半秒看浮动工具栏是否出现。</p>';initAllBlocks(ed);await wait(300);
const p=ed.querySelector('p');const r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r);await wait(100);})()`);

// T1 延迟 0.5s 显示
const at150 = await ev(`(()=>{const b=document.querySelector('#bubble');return{show:b.classList.contains('show'),vis:getComputedStyle(b).visibility};})()`);
await sleep(560);
const at700 = await ev(`(()=>{const b=document.querySelector('#bubble');return{show:b.classList.contains('show'),vis:getComputedStyle(b).visibility,op:parseFloat(getComputedStyle(b).opacity)};})()`);
ok('T1 选中后约 0.5s 弹出', at150 && !at150.show && at150.vis === 'hidden' && at700 && at700.show && at700.vis === 'visible', JSON.stringify({ at150, at700 }));

// T2 功能按钮齐全
const t2 = await ev(`(()=>{const b=document.querySelector('#bubble');const need=['bold','italic','strikeThrough','underline','align','color','highlight','link','code','size'];
const btns=[...b.querySelectorAll('button')].map(x=>x.dataset.b).filter(Boolean);
return{btns,missing:need.filter(k=>!btns.includes(k))};})()`);
ok('T2 工具栏功能齐全', t2 && t2.missing.length === 0, JSON.stringify(t2));

// T3 点击加粗生效
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const b=document.querySelector('#bubble');const bold=b.querySelector('[data-b="bold"]');if(bold)bold.click();await wait(300);
const ed=document.querySelector('#editor');return{hasB:!!ed.querySelector('b,strong'),html:ed.innerHTML.slice(0,90)};})()`);
ok('T3 浮动条可直接改格式', t3 && t3.hasB, JSON.stringify(t3));

// T4 取消选中后自动消失
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const s=getSelection();s.removeAllRanges();document.dispatchEvent(new Event('selectionchange'));await wait(350);
const b=document.querySelector('#bubble');return{show:b.classList.contains('show'),vis:getComputedStyle(b).visibility};})()`);
ok('T4 取消选中自动消失', t4 && !t4.show && t4.vis === 'hidden', JSON.stringify(t4));

// T5 鼠标移走后消失
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');const p=ed.querySelector('p');const r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r);await wait(700);
const b=document.querySelector('#bubble');const before=b.classList.contains('show');
b.dispatchEvent(new MouseEvent('mouseleave',{bubbles:true}));await wait(400);
return{before,after:b.classList.contains('show')};})()`);
ok('T5 鼠标移走消失', t5 && t5.before && !t5.after, JSON.stringify(t5));

// T6 版本
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',v38:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T6 版本 V4.5.30', t6 && t6.v === 'V4.5.30' && t6.v38, JSON.stringify(t6));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
