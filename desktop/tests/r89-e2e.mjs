import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9089;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9731;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r89e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 460) : '')); };

// T1 回收站文档可点击打开
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.docs.push({id:'d_r89_trash',title:'回收站可打开测试',content:'<p>回收站正文内容X</p>',deleted:true,created:Date.now(),updated:Date.now()});
state.view='trash';renderSidebar();await w(300);
const row=document.querySelector('.doc-item[data-id="d_r89_trash"]');
if(!row)return{err:'no row'};
row.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));await w(400);
const opened=activeDocId==='d_r89_trash';
const txt=(document.querySelector('#editor')?.textContent)||'';
const titleVal=(document.querySelector('#docTitle')||{}).value||'';
// 清理测试文档
state.docs=state.docs.filter(d=>d.id!=='d_r89_trash');state.view='all';renderSidebar();await w(200);
return{opened,txt:txt.includes('回收站正文内容X'),titleVal};})()`);
ok('T1 回收站文档可点击打开', t1 && t1.opened && t1.txt && t1.titleVal === '回收站可打开测试', JSON.stringify(t1));

// T2 飞书表格：列宽保留 + 单元格图片识别/选中/双击大图
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const html='<table><colgroup><col width="120"><col width="360"></colgroup><tbody><tr><th>短列</th><th>很长的列标题内容</th></tr><tr><td><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==">文字</td><td>内容B</td></tr></tbody></table>';
const tpl=document.createElement('div');tpl.innerHTML=sanitizeHTML(html);
const cols=Array.from(tpl.querySelectorAll('colgroup col')).map(c=>c.style.width);
const cellImg=tpl.querySelector('td img');
const cls=cellImg?cellImg.className:'';
const ed=document.querySelector('#editor');ed.focus();
const sel=getSelection();const rg=document.createRange();rg.selectNodeContents(ed);rg.collapse(false);sel.removeAllRanges();sel.addRange(rg);
const dt=new DataTransfer();dt.setData('text/html',html);
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(900);
const im=ed.querySelector('td img');
const hasCls=!!(im&&im.classList.contains('cell-img'));
let selected=null,viewer=null;
if(im){ im.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));await w(160);
  const bar=document.querySelector('#imgBar');selected={sel:im.classList.contains('sel'),bar:!!bar&&bar.classList.contains('show'),btns:bar?Array.from(bar.querySelectorAll('button')).map(b=>b.dataset.img).join(','):''};
  im.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}));await w(200);
  const v=document.querySelector('#imgViewer');viewer=!!v&&v.classList.contains('show');
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));await w(120);
}
return{cols,cls,hasCls,selected,viewer};})()`);
// V4.5.30 起粘入表格列宽改为 px（1:3 比例保留、每列 >=72px 保底，按容器等比铺满）
ok('T2 飞书表格列宽+图片选中/双击', t2 && t2.cols && t2.cols.length === 2 && parseFloat(t2.cols[0]) < parseFloat(t2.cols[1])
  && t2.cols[0].endsWith('px') && parseFloat(t2.cols[0]) >= 72
  && Math.abs(parseFloat(t2.cols[0]) / (parseFloat(t2.cols[0]) + parseFloat(t2.cols[1])) - 0.25) < 0.02
  && t2.hasCls && t2.selected && t2.selected.sel && t2.selected.bar && t2.viewer, JSON.stringify(t2));

// T3 性能：非联系人页 markDirty 不触发联系人笔记同步；联系人页才触发
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const orig=pushNotesToContactsModule;let calls=0;
pushNotesToContactsModule=function(){calls++;};
state.view='all';renderSidebar();await w(150);
markDirty();await w(1650);
const allCalls=calls;
state.view='contacts';calls=0;markDirty();await w(1800);
const contactsCalls=calls;
pushNotesToContactsModule=orig;state.view='all';renderSidebar();await w(200);
return{allCalls,contactsCalls};})()`);
ok('T3 联系人同步只在联系人页触发', t3 && t3.allCalls === 0 && t3.contactsCalls >= 1, JSON.stringify(t3));

// T4 版本 V4.5.30
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T4 版本 V4.5.30', t4 && t4.v === 'V4.5.30', JSON.stringify(t4));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
