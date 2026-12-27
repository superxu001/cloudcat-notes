import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9084;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9721;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r84e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 450) : '')); };

// T1 表格单元格内选中文字，浮动文字工具栏弹出
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody>'+
'<tr><th>日期</th><th>工作</th></tr>'+
'<tr><td>20261215</td><td contenteditable="true">同步多级审批的需求预计需要延期到1.12号上线，需要同步业务侧；</td></tr>'+
'</tbody></table></div></div>';
initAllBlocks(ed);await w(300);
const td=ed.querySelector('td[contenteditable="true"]');const tn=td.firstChild;
ed.focus();
const r=document.createRange();r.setStart(tn,0);r.setEnd(tn,8);
const s=getSelection();s.removeAllRanges();s.addRange(r);
document.dispatchEvent(new Event('selectionchange'));await w(800);})()`);
const t1 = await ev(`(()=>{const b=document.querySelector('#selBubble,#bubble,.sel-bubble,.fmt-bubble');
const cand=[...document.querySelectorAll('body *')].filter(x=>x.id&&/bub|bubble/i.test(x.id));
const el=(cand[0]||b);if(!el)return{err:'no bubble'};
const cs=getComputedStyle(el);return{id:el.id,show:el.classList.contains('show')||cs.display!=='none'&&cs.visibility!=='hidden',op:cs.opacity};})()`);
ok('T1 表格内选区弹出浮动工具栏', t1 && t1.show && parseFloat(t1.op || '1') > 0.5, JSON.stringify(t1));

// T2 收起态三角常显；展开态默认隐藏
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');ed.innerHTML='<h2>标题一</h2><p>内容一</p><h2>标题二</h2><p>内容二</p>';initAllBlocks(ed);await w(240);})()`);
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const hs=document.querySelectorAll('#editor h2');
const h1=hs[0],h2=hs[1];const b1=h1.querySelector('.hfold'),b2=h2.querySelector('.hfold');
const before={expanded:getComputedStyle(b2).opacity};
h1.querySelector('.hfold').click();await w(250);
document.querySelector('#editor p').focus();await w(250);
return{before,collapsed:getComputedStyle(b1).opacity,cls:h1.className};})()`);
ok('T2 收起态三角常显/展开态隐藏', t2 && parseFloat(t2.before.expanded) === 0 && parseFloat(t2.collapsed) > 0.9 && /fold-collapsed/.test(t2.cls), JSON.stringify(t2));

// T3 版本
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T3 版本 V4.5.30', t3 && t3.v === 'V4.5.30', JSON.stringify(t3));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
