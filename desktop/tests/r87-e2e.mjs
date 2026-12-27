import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9087;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9727;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r87e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 440) : '')); };

// T1 飞书 HTML：代码块 / 高亮块 / @提及 / 字体清洗 / 待办 / 表格
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const html='<div data-block-type="callout"><p>高亮提示内容</p></div>'+
'<pre><code class="language-python">print("hi")</code></pre>'+
'<p><span class="mention">@张三</span> 负责，<span style="font-family:PingFang SC;font-size:40px;color:#f00">大字</span></p>'+
'<ul><li data-checked="false">待办一</li></ul>'+
'<table><tbody><tr><th>列</th><th>值</th></tr><tr><td colspan="2">跨列</td></tr></tbody></table>';
const tpl=document.createElement('div');tpl.innerHTML=sanitizeHTML(html);
const code=tpl.querySelector('.code-blk');const call=tpl.querySelector('.callout');const chip=tpl.querySelector('.cc-person');
const span=[...tpl.querySelectorAll('span')].find(x=>x.textContent==='大字');
const td=tpl.querySelector('td');
return{code:!!code,lang:code?code.dataset.lang:'',codeText:code?code.textContent.trim():'',codeBtn:code?!!code.querySelector('[data-copy]'):false,
callout:!!call,calloutType:call?call.dataset.callout:'',calloutText:call?call.textContent.trim():'',
chip:!!chip,chipName:chip?chip.dataset.person:'',chipAvatar:chip?!!chip.querySelector('.cc-avatar'):false,
font:span?span.getAttribute('style')||'':(tpl.querySelector('[style]')||{}).getAttribute?tpl.querySelector('[style]').getAttribute('style'):'',
colspan:td?td.getAttribute('colspan'):null};})()`);
ok('T1 飞书 HTML 块级兼容', t1 && t1.code && t1.lang === 'python' && t1.codeText.includes('print') && t1.codeBtn
  && t1.callout && t1.calloutType === 'tip' && t1.calloutText.includes('高亮提示')
  && t1.chip && t1.chipName === '张三' && t1.chipAvatar
  && !/font-family/i.test(t1.font) && /color/.test(t1.font) && t1.colspan === '2', JSON.stringify(t1));

// T2 粘贴 Html：待办转 todo-item、表格转 table-blk、图片转 img-blk 并请求本地转存
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(420);
window.__calls=[];
window.__TAURI__={core:{invoke:async(cmd,args)=>{window.__calls.push({cmd,args});
  if(cmd==='fetch_image')return 'asset://localhost/Users/x/assets/img_1.png';
  if(cmd==='save_asset')return 'asset://localhost/Users/x/assets/a.png';
  if(cmd==='get_status')return {bytes:1,docs:1};return null;}}};
const ed=document.querySelector('#editor');ed.focus();
const dt=new DataTransfer();
dt.setData('text/html','<div data-block-type="callout"><p>注意</p></div><ul><li data-checked="false">待办一</li></ul><img src="https://feishu.example.com/img.png">');
const evn=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt});
ed.dispatchEvent(evn);await w(900);
const img=ed.querySelector('.img-blk img');
const calls=window.__calls.map(c=>c.cmd);
return{callout:!!ed.querySelector('.callout'),todo:ed.querySelectorAll('.todo-item').length,imgBlk:!!img,
imgSrc:img?img.getAttribute('src'):'',fetchUrl:(window.__calls.find(c=>c.cmd==='fetch_image')||{}).args?.url||'',calls};})()`);
ok('T2 粘贴后图片转存本地', t2 && t2.callout && t2.todo === 1 && t2.imgBlk
  && /^asset:\/\//.test(t2.imgSrc || '') && t2.fetchUrl === 'https://feishu.example.com/img.png',
  JSON.stringify(t2));

// T3 表格单元格内图片也转存
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
window.__calls=[];
const ed=document.querySelector('#editor');ed.focus();
const sel= getSelection(); const rg=document.createRange(); rg.selectNodeContents(ed); rg.collapse(false); sel.removeAllRanges(); sel.addRange(rg);
const dt=new DataTransfer();
dt.setData('text/html','<table><tbody><tr><td>文字<img src="https://feishu.example.com/cell.png"></td></tr></tbody></table>');
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(900);
const cellImg=ed.querySelector('td img');
const tbl=ed.querySelector('.table-blk');
return{hasTable:!!tbl,cellImg:!!cellImg,src:cellImg?cellImg.getAttribute('src'):'',stageMarked:cellImg?cellImg.hasAttribute('data-paste-img'):null};})()`);
ok('T3 表格内图片转存本地', t3 && t3.hasTable && t3.cellImg && /^asset:\/\//.test(t3.src || ''), JSON.stringify(t3));
await ev(`try{delete window.__TAURI__}catch(e){};try{window.__TAURI__=undefined}catch(e){}`);

// T4 版本
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T4 版本 V4.5.30', t4 && t4.v === 'V4.5.30', JSON.stringify(t4));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
