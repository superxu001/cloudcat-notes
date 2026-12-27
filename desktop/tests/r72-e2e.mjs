import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9072;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9697;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r72e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 420) : '')); };
const reset = html => `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
const ed=document.querySelector('#editor');ed.innerHTML=${JSON.stringify(html)};initAllBlocks(ed);await w(220);
const p=ed.querySelector('p,h1,h2,h3');const r=document.createRange();r.selectNodeContents(p);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);ed.focus();await w(80);})()`;

// T1 纯文本转 H2：字号回到标题样式 + 折叠按钮存在
await ev(reset('<p>示例项目端：</p>'));
await ev(`formatBlock('h2')`);
await sleep(320);
const t1 = await ev(`(()=>{const ed=document.querySelector('#editor');const h=ed.querySelector('h2');
return{tag:h?h.tagName:'',html:ed.innerHTML,fs:h?getComputedStyle(h).fontSize:'',
titleFs:h?parseFloat(getComputedStyle(h).fontSize):0,
bodyFs:parseFloat(getComputedStyle(ed).fontSize),
hfold:h?!!h.querySelector(':scope > .hfold'):false,
tip:h?h.querySelector('.hfold')?.getAttribute('data-tip'):''};})()`);
ok('T1 转标题字号还原且可折叠', t1 && t1.tag === 'H2' && t1.titleFs > t1.bodyFs + 3 && t1.hfold && t1.tip === '收起', JSON.stringify(t1));

// T2 带内联字号转 H2：内联 16px 被清掉
await ev(reset('<p><span style="font-size:16px">示例项目端：</span></p>'));
await ev(`formatBlock('h2')`);
await sleep(320);
const t2 = await ev(`(()=>{const ed=document.querySelector('#editor');const h=ed.querySelector('h2');const sp=h&&h.querySelector('span');
return{html:ed.innerHTML,spanFs:sp?getComputedStyle(sp).fontSize:'',hFs:h?getComputedStyle(h).fontSize:'',hfold:h?!!h.querySelector('.hfold'):false};})()`);
ok('T2 内联字号不覆盖标题', t2 && t2.hfold && (!t2.spanFs || Math.abs(parseFloat(t2.spanFs) - parseFloat(t2.hFs)) < 0.6), JSON.stringify(t2));

// T3 点击折叠：后续块隐藏、按钮转为「展开」
await ev(reset('<h2>一、需求背景</h2><p>正文第一段</p><p>正文第二段</p>'));
await sleep(260);
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const h=document.querySelector('#editor h2');const btn=h.querySelector('.hfold');
btn.click();await w(220);const hid=[...document.querySelectorAll('#editor > p')].map(p=>p.classList.contains('fold-hidden'));
const tip=h.querySelector('.hfold').getAttribute('data-tip');const rot=getComputedStyle(h.querySelector('.hfold svg')).transform;
h.querySelector('.hfold').click();await w(200);
const back=[...document.querySelectorAll('#editor > p')].map(p=>p.classList.contains('fold-hidden'));
return{hid,tip,rot,back,tip2:h.querySelector('.hfold').getAttribute('data-tip')};})()`);
ok('T3 点击展开收起生效', t3 && t3.hid.every(Boolean) && t3.tip === '展开' && t3.back.every(x => !x) && t3.tip2 === '收起', JSON.stringify(t3));

// T4 三角图标：实心、蓝色、12 视框
const t4 = await ev(`(()=>{const svg=document.querySelector('#editor h2 .hfold svg');const path=svg&&svg.querySelector('path');
const cs=svg?getComputedStyle(svg):null;const btn=document.querySelector('#editor h2 .hfold');
return{viewBox:svg?svg.getAttribute('viewBox'):'',fill:path?path.getAttribute('fill'):'',
color:btn?getComputedStyle(btn).color:'',w:svg?svg.getBoundingClientRect().width:0,
d:path?path.getAttribute('d'):'',stroke:path?path.getAttribute('stroke'):''};})()`);
ok('T4 实心蓝三角图标', t4 && t4.viewBox === '0 0 12 12' && t4.fill === 'currentColor' && /rgb\(51, 112, 255\)/.test(t4.color) && t4.w >= 10, JSON.stringify(t4));

// T5 H2 转回正文：折叠按钮被清掉
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const h=document.querySelector('#editor h2');
const r=document.createRange();r.selectNodeContents(h);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);
formatBlock('p');await w(220);const ed=document.querySelector('#editor');
return{html:ed.innerHTML,hfold:ed.querySelectorAll('.hfold').length,pFs:(()=>{const p=ed.querySelector('p');return p?getComputedStyle(p).fontSize:''})()};})()`);
ok('T5 转回正文清掉折叠按钮', t5 && t5.hfold === 0 && t5.html.startsWith('<p>'), JSON.stringify(t5));

// T6 版本
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T6 版本 V4.5.30', t6 && t6.v === 'V4.5.30', JSON.stringify(t6));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
