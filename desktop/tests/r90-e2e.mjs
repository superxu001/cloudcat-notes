import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9090;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9733;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r90e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 460) : '')); };

// T1 表格内图片单击 → 与文档图片一致的完整图片工具条（对齐 / 宽度 / 原始 / 删除），不是两个新图标
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody><tr><th>截图</th></tr><tr><td contenteditable="true"><img class="cell-img" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==">说明</td></tr></tbody></table></div></div>';
initAllBlocks(ed);await w(260);
const img=ed.querySelector('.cell-img');
img.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));await w(200);
const bar=document.querySelector('#imgBar');
const btns=bar?Array.from(bar.querySelectorAll('button')).map(b=>b.dataset.img):[];
const shown=!!bar&&bar.classList.contains('show');
const sel=img.classList.contains('sel');
let widthAfter='',alignAfter='';
if(bar){const b50=bar.querySelector('[data-img="p50"]');if(b50){b50.click();await w(160);widthAfter=img.style.width;}
  const br=bar.querySelector('[data-img="right"]');if(br){br.click();await w(160);alignAfter=img.style.marginLeft+'/'+img.style.marginRight;}}
const noCellBar=!document.querySelector('#cellImgBar');
if(bar){const del=bar.querySelector('[data-img="del"]');if(del)del.click();await w(160);}
return{shown,sel,btns,widthAfter,alignAfter,noCellBar,imgLeft:ed.querySelectorAll('.cell-img').length};})()`);
ok('T1 表格图片复用完整图片工具条', t1 && t1.shown && t1.sel && t1.btns.includes('left') && t1.btns.includes('p50')
  && t1.btns.includes('reset') && t1.btns.includes('del') && !t1.btns.includes('zoom')
  && t1.widthAfter === '50%' && t1.alignAfter === 'auto/0px' && t1.noCellBar && t1.imgLeft === 0, JSON.stringify(t1));

// T2 飞书链接粘贴保留 + 点击用系统浏览器打开
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
window.__calls=[];
window.__TAURI__={core:{invoke:async(cmd,args)=>{window.__calls.push({cmd,args});if(cmd==='get_status')return{bytes:1,docs:1};return null;},convertFileSrc:p=>'asset://localhost/'+encodeURIComponent(p)}};
const clean=sanitizeHTML('<p>看 <a href="https://www.feishu.cn/docx/abc">飞书文档链接</a> 和 <span data-href="https://example.com/x">伪链接</span></p>');
const tpl=document.createElement('div');tpl.innerHTML=clean;
const links=Array.from(tpl.querySelectorAll('a')).map(a=>a.getAttribute('href')+'|'+a.textContent.trim());
const ed=document.querySelector('#editor');ed.focus();
const sel=getSelection();const rg=document.createRange();rg.selectNodeContents(ed);rg.collapse(false);sel.removeAllRanges();sel.addRange(rg);
const dt=new DataTransfer();dt.setData('text/html','<p>入口：<a href="https://www.feishu.cn/docx/xyz">点我打开</a></p>');
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(700);
const a=ed.querySelector('a[href]');
let opened='';
if(a){ getSelection().removeAllRanges(); a.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));await w(260);
  opened=((window.__calls.find(c=>c.cmd==='open_url')||{}).args||{}).url||''; }
return{links,aHref:a?a.getAttribute('href'):'',aText:a?a.textContent.trim():'',opened};})()`);
ok('T2 飞书链接保留并可点击打开', t2 && t2.links.length === 2 && t2.links[0] === 'https://www.feishu.cn/docx/abc|飞书文档链接'
  && t2.links[1] === 'https://example.com/x|伪链接' && t2.aHref === 'https://www.feishu.cn/docx/xyz'
  && t2.opened === 'https://www.feishu.cn/docx/xyz', JSON.stringify(t2));
await ev(`try{window.__TAURI__=undefined}catch(e){}`);

// T3 版本 V4.5.30
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T3 版本 V4.5.30', t3 && t3.v === 'V4.5.30', JSON.stringify(t3));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
