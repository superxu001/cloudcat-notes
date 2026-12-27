import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9088;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9729;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r88e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 460) : '')); };

// T1 表格内图片：单击选中 + 浮层工具条；双击查看大图；删除
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody><tr><th>截图</th><th>说明</th></tr><tr><td contenteditable="true"><img class="cell-img" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" alt=""></td><td contenteditable="true">文字</td></tr></tbody></table></div></div>';
initAllBlocks(ed);await w(260);
const img=ed.querySelector('.cell-img');
img.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0}));await w(80);
img.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,button:0}));await w(160);
const bar=document.querySelector('#imgBar');
const selected={sel:img.classList.contains('sel'),bar:!!bar&&bar.classList.contains('show'),pos:bar?bar.style.top:''};
img.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,button:0}));await w(200);
const viewer=document.querySelector('#imgViewer');const shown=!!viewer&&viewer.classList.contains('show');
document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));await w(140);
// 再选一次并点删除
img.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,button:0}));await w(140);
const del=document.querySelector('#imgBar [data-img="del"]');if(del)del.click();await w(160);
return{selected,shown,closed:!viewer.classList.contains('show'),imgLeft:ed.querySelectorAll('.cell-img').length};})()`);
ok('T1 表格图片可选/浮层/双击大图/删除', t1 && t1.selected.sel && t1.selected.bar && t1.shown && t1.closed && t1.imgLeft === 0, JSON.stringify(t1));

// T2 附件重新打开后点击预览 + 图片预览 URL 规范化（模拟重启：只注入 HTML 后 initAllBlocks）
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
window.__calls=[];
window.__TAURI__={core:{convertFileSrc:p=>'asset://localhost/'+encodeURIComponent(p),invoke:async(cmd,args)=>{window.__calls.push({cmd,args});
  if(cmd==='get_status')return {bytes:1,docs:1}; if(cmd==='put_state')return null; if(cmd==='open_path')return null; return null;}}};
const ed=document.querySelector('#editor');
const href='asset://localhost//Users/user/Library/Application Support/com.cloudcat.notes/assets/a1.png';
ed.innerHTML='<div class="blk file-blk" contenteditable="false" data-href="'+href+'" data-kind="image"><div class="f-meta"><div class="f-name">x.png</div><div class="f-size">PNG · 2 KB · 已存于本机</div></div><button class="f-act f-preview" data-fpreview data-no-preview>预览</button><a class="f-act" href="'+href+'" download="x.png" data-no-preview>下载</a></div>';
initAllBlocks(ed);await w(240);
const blk=ed.querySelector('.file-blk');
blk.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));await w(260);
const modal=document.querySelector('.file-preview');const pimg=modal&&modal.querySelector('.fp-img img');
const preview={open:!!modal,src:pimg?pimg.getAttribute('src'):''};
closeModal();await w(160);
blk.querySelector('.f-preview').click();await w(200);
const openPath=(window.__calls.find(c=>c.cmd==='open_path')||{}).args?.path||'';
const pvBtnOpen=window.__calls.some(c=>c.cmd==='open_path');
blk.querySelector('a.f-act').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));await w(200);
const dlOpen=window.__calls.filter(c=>c.cmd==='open_path').length;
return{preview,openPath,pvBtnOpen,dlOpen};})()`);
ok('T2 重开文档后附件可预览/系统打开', t2 && t2.preview.open && /^asset:\/\/localhost\/%2FUsers/.test(t2.preview.src || '') && t2.pvBtnOpen && t2.openPath === '/Users/user/Library/Application Support/com.cloudcat.notes/assets/a1.png'
  && t2.dlOpen >= 2, JSON.stringify(t2));
await ev(`try{window.__TAURI__=undefined}catch(e){}`);

// T3 版本
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T3 版本 V4.5.30', t3 && t3.v === 'V4.5.30', JSON.stringify(t3));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
