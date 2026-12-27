import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9085;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9723;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r85e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 450) : '')); };

// T1 表格单元格内粘贴图片 → 图片进入单元格、与文字混排
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody>'+
'<tr><th>日期</th><th>工作</th></tr>'+
'<tr><td>20261215</td><td contenteditable="true">文字前<img class="cell-img" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" style="max-width:100%">文字后</td></tr>'+
'</tbody></table></div></div>';
initAllBlocks(ed);await w(300);
const td=ed.querySelector('td[contenteditable="true"]');
td.innerHTML='文字前文字后';await w(120);
// 光标放到「文字前文字后」中间，模拟粘贴图片
const tn=[...td.childNodes].find(n=>n.nodeType===3)||td.firstChild;
ed.focus();
const r=document.createRange();r.setStart(tn,Math.min(3,(tn.nodeValue||'').length));r.collapse(true);
const s=getSelection();s.removeAllRanges();s.addRange(r);
const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
const dt=new DataTransfer();dt.items.add(new File([bytes],'shot.png',{type:'image/png'}));
const evn=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt});
ed.dispatchEvent(evn);
await w(900);
const imgs=[...td.querySelectorAll('img')];
const topImgs=[...ed.querySelectorAll(':scope > .img-blk')];
const txt=td.textContent||'';
return{prevented:evn.defaultPrevented,inCell:imgs.length,topBlocks:topImgs.length,hasText:txt.includes('文字前')&&txt.includes('文字后'),
cls:imgs[0]?imgs[0].className:''};})()`);
ok('T1 表格内粘贴图片混排', t1 && t1.inCell >= 1 && t1.topBlocks === 0 && t1.hasText && t1.cls === 'cell-img', JSON.stringify(t1));

// T2 版本
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T2 版本 V4.5.30', t2 && t2.v === 'V4.5.30', JSON.stringify(t2));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
