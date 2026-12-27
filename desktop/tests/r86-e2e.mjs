import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9086;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9725;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r86e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 440) : '')); };

// T1 飞书式待办（ul/li + data-checked）转成 todo-item
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
const ed=document.querySelector('#editor');
ed.innerHTML='<ul><li data-checked="false"><p>对接彤彤沟通内容事项</p></li><li data-checked="true">细化业务流程图</li></ul>';
const changed=normalizeTodos(ed);await w(160);
const items=[...ed.querySelectorAll('.todo-item')];
return{changed,n:items.length,done:items.map(x=>x.classList.contains('done')),texts:items.map(x=>x.textContent.trim()),ulLeft:ed.querySelectorAll('ul li').length};})()`);
ok('T1 飞书待办转 todo-item', t1 && t1.changed && t1.n === 2 && t1.done.join() === 'false,true'
  && t1.texts[0].includes('对接彤彤') && t1.ulLeft === 0, JSON.stringify(t1));

// T1b 飞书纯文本待办（每行 [] 开头）粘贴 → 待办块
const t1b = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
const ed=document.querySelector('#editor');ed.focus();
const txt=['[] 对接彤彤沟通内容事项：后续与彤彤那边沟通相关内容事宜','[ ] 细化业务流程图：按讨论逻辑调整细化流程图','[x] 完善需求文档：细化需求文档内容','[] 调研集采价优势：调研油站集采价明细情况'].join(String.fromCharCode(10));
const dt=new DataTransfer();dt.setData('text/plain',txt);
const evn=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt});
ed.dispatchEvent(evn);await w(300);
const items=[...ed.querySelectorAll('.todo-item')];
return{prevented:evn.defaultPrevented,n:items.length,done:items.map(x=>x.classList.contains('done')),
texts:items.map(x=>x.textContent.trim().slice(0,10)),ul:ed.querySelectorAll('ul,li').length};})()`);
ok('T1b 纯文本 [] 待办还原', t1b && t1b.n === 4 && t1b.done.join() === 'false,false,true,false'
  && !t1b.texts[0].includes('[]') && t1b.ul === 0, JSON.stringify(t1b));

// T2 图片双击大图预览
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
const ed=document.querySelector('#editor');
ed.innerHTML='<figure class="blk img-blk"><div class="img-holder"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="></div></figure>';
initAllBlocks(ed);await w(260);
const fig=ed.querySelector('.img-blk');const img=fig.querySelector('img');
img.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));await w(200);
const ov=document.querySelector('#imgViewer');const shown=ov&&ov.classList.contains('show');
document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));await w(150);
return{shown,closed:ov&&!ov.classList.contains('show')};})()`);
ok('T2 图片双击预览', t2 && t2.shown && t2.closed, JSON.stringify(t2));

// T3 图片复制/剪切
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
const ed=document.querySelector('#editor');
ed.innerHTML='<figure class="blk img-blk"><div class="img-holder"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="></div></figure>';
initAllBlocks(ed);await w(260);
const fig=ed.querySelector('.img-blk');fig.querySelector('img').click();await w(150);
const dt=new DataTransfer();const ce=new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:dt});
ed.dispatchEvent(ce);const copied=dt.getData('text/html').includes('img-blk')||dt.getData('text/plain').includes('data:image');
const dt2=new DataTransfer();const xe=new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:dt2});
ed.dispatchEvent(xe);await w(150);
return{copied,preventedC:ce.defaultPrevented,cutPrevented:xe.defaultPrevented,imgsLeft:ed.querySelectorAll('.img-blk').length,html:dt2.getData('text/html').slice(0,40)};})()`);
ok('T3 图片复制与剪切', t3 && t3.copied && t3.preventedC && t3.cutPrevented && t3.imgsLeft === 0, JSON.stringify(t3));

// T4 版本
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T4 版本 V4.5.30', t4 && t4.v === 'V4.5.30', JSON.stringify(t4));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
