import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9111;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9762;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r111e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 飞书宽表（px 列宽，含 60px 超窄列）：列宽转 px + 72px 保底 + 表宽超容器时横向滚动 + 空格不被压扁
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const html='<table style="width:1300px"><colgroup><col width="60"><col width="300"><col width="420"><col width="520"></colgroup><tbody>'+
'<tr><th>序号</th><th>事项</th><th>负责人</th><th>备注说明</th></tr><tr><td>1</td><td>需求背景与目标</td><td>张三</td><td>详细内容描述</td></tr></tbody></table>';
const tpl=document.createElement('div');tpl.innerHTML=sanitizeHTML(html);
const cols=Array.from(tpl.querySelectorAll('colgroup col')).map(c=>c.style.width);
const tw=tpl.querySelector('table').style.width, layout=tpl.querySelector('table').style.tableLayout;
const ed=document.querySelector('#editor');ed.focus();
const sel=getSelection();const rg=document.createRange();rg.selectNodeContents(ed);rg.collapse(false);sel.removeAllRanges();sel.addRange(rg);
const dt=new DataTransfer();dt.setData('text/html',html);
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(900);
const sc=ed.querySelector('.tbl-scroll'),tb=ed.querySelector('table');
const cw=tb?Array.from(tb.rows[0].cells).map(c=>Math.round(c.getBoundingClientRect().width)):[];
const c0h=tb?Math.round(tb.rows[1].cells[0].getBoundingClientRect().height):0;
return{cols,tw,layout,cw,c0h,scrollW:sc?sc.scrollWidth:0,clientW:sc?sc.clientWidth:0,overflowX:sc?getComputedStyle(sc).overflowX:''};})()`);
ok('T1 飞书宽表列宽转 px 保底且可横向滚动', t1 && t1.layout === 'fixed' && t1.cols.length === 4
  && t1.cols.every(x => x.endsWith('px') && parseFloat(x) >= 72)
  && t1.cols[0] === '72px' && parseFloat(t1.tw) === 1312
  && t1.cw.length === 4 && t1.cw.every(x => x >= 72) && t1.overflowX === 'auto'
  && t1.scrollW > t1.clientW && t1.c0h < 90, JSON.stringify(t1));

// T2 百分比列宽 / 无列宽表格：比例保留、无超窄列
const t2 = await ev(`(()=>{
const h1='<table><colgroup><col style="width:10%"><col style="width:90%"></colgroup><tbody><tr><td>A</td><td>B</td></tr></tbody></table>';
const h2='<table><tbody><tr><th>A</th><th>很长的标题内容列说明</th><th>短</th><th>中等长度标题</th></tr><tr><td>1</td><td>2</td><td>3</td><td>4</td></tr></tbody></table>';
const t1=document.createElement('div');t1.innerHTML=sanitizeHTML(h1);
const c1=Array.from(t1.querySelectorAll('col')).map(c=>parseFloat(c.style.width));
const t2=document.createElement('div');t2.innerHTML=sanitizeHTML(h2);
const c2=Array.from(t2.querySelectorAll('col')).map(c=>parseFloat(c.style.width));
return{c1,c2,p1:c1[1]/(c1[0]+c1[1]),w1:t1.querySelector('table').style.width,w2:t2.querySelector('table').style.width};})()`);
ok('T2 百分比与无宽度表格也不出现超窄列', t2 && t2.c1.every(x => x >= 72) && Math.abs(t2.p1 - 0.9) < 0.02
  && t2.c2.length === 4 && t2.c2.every(x => x >= 96) && parseFloat(t2.w2) >= parseFloat(t2.c2.reduce((a, b) => a + b, 0)) - 4, JSON.stringify(t2));

// T3 飞书超链接多种序列化形态 → 可点击 <a href>，保留文字样式；纯文本 <a> 不被误造链接
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const html='<p><a data-href="https://a.feishu.cn/docx/1"><b>飞书a</b></a> '+
'<span class="link" data-url="https://b.feishu.cn/docx/2">飞书b</span> '+
'<span class="hyperlink" data-lark-data=\\'{"href":"https://c.feishu.cn/docx/3?x=1"}\\'>飞书c</span> '+
'<span class="url-text" data-link="www.d.example.com/p">无协议d</span> '+
'<a>纯文字a</a></p>';
const tpl=document.createElement('div');tpl.innerHTML=sanitizeHTML(html);
const links=Array.from(tpl.querySelectorAll('a[href]')).map(a=>({t:a.textContent.trim(),h:a.getAttribute('href'),b:!!a.querySelector('b')}));
const plainA=tpl.querySelector('p > a:not([href])');
newDoc(null);await w(400);const ed=document.querySelector('#editor');ed.focus();
const sel=getSelection();const rg=document.createRange();rg.selectNodeContents(ed);rg.collapse(false);sel.removeAllRanges();sel.addRange(rg);
const dt=new DataTransfer();dt.setData('text/html',html);
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(600);
const pasted=Array.from(ed.querySelectorAll('a[href]')).map(a=>a.getAttribute('href'));
return{links,plainKept:!!plainA,pasted};})()`);
ok('T3 飞书超链接伪链接统一还原为可点击链接', t3 && t3.links.length === 4 && t3.plainKept && t3.pasted.length === 4
  && t3.links.some(x => x.t === '飞书a' && x.h === 'https://a.feishu.cn/docx/1' && x.b)
  && t3.links.some(x => x.t === '飞书b' && x.h === 'https://b.feishu.cn/docx/2')
  && t3.links.some(x => x.t === '飞书c' && x.h.startsWith('https://c.feishu.cn/docx/3'))
  && t3.links.some(x => x.t === '无协议d' && x.h === 'https://www.d.example.com/p'), JSON.stringify(t3));

// T4 飞书画板：带预览图 → 拆壳保留图片块；无图 → 引导占位 + 可选图替换为本地图片块
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const h1='<div class="docx-board-block" data-block-type="board"><img src="'+png+'"></div><p>后文</p>';
const tpl1=document.createElement('div');tpl1.innerHTML=sanitizeHTML(h1);
const withImg={ph:tpl1.querySelectorAll('.feishu-board-ph').length,fig:tpl1.querySelectorAll('.img-blk').length,imgOk:!!tpl1.querySelector('.img-blk img'),raw:tpl1.querySelectorAll('[data-block-type="board"]').length};
const h2='<div class="docx-whiteboard-block" data-block-type="board"><span>画板</span></div><p>后文</p>';
const tpl2=document.createElement('div');tpl2.innerHTML=sanitizeHTML(h2);
const noImg={ph:tpl2.querySelectorAll('.feishu-board-ph').length,btn:!!tpl2.querySelector('.feishu-board-ph [data-board-pick]'),desc:(tpl2.querySelector('.fbp-desc')||{}).textContent||''};
newDoc(null);await w(400);const ed=document.querySelector('#editor');ed.focus();
const sel=getSelection();const rg=document.createRange();rg.selectNodeContents(ed);rg.collapse(false);sel.removeAllRanges();sel.addRange(rg);
const dt=new DataTransfer();dt.setData('text/html',h2);
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(700);
const ph=ed.querySelector('.feishu-board-ph');const bound=!!(ph&&ph._bound);
let replaced=null;
if(ph){ const oldClick=HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click=function(){ window.__inp=this; };
  ph.querySelector('[data-board-pick]').click();
  const inp=window.__inp;
  if(inp){ const bytes=Uint8Array.from(atob(png.split(',')[1]),c=>c.charCodeAt(0));
    const f=new File([bytes],'board.png',{type:'image/png'});
    const dt2=new DataTransfer();dt2.items.add(f);
    Object.defineProperty(inp,'files',{value:dt2.files,configurable:true});
    inp.dispatchEvent(new Event('change',{bubbles:true})); await w(500);
    const fig=ed.querySelector('.img-blk');
    replaced={noPh:!ed.querySelector('.feishu-board-ph'),fig:!!fig,srcOk:!!(fig&&fig.querySelector('img')&&fig.querySelector('img').src.startsWith('data:image/png'))};
  }
  HTMLInputElement.prototype.click=oldClick;
}
return{withImg,noImg,bound,replaced};})()`);
ok('T4 飞书画板：带图拆壳/无图占位可选图替换', t4 && t4.withImg.ph === 0 && t4.withImg.fig === 1 && t4.withImg.imgOk && t4.withImg.raw === 0
  && t4.noImg.ph === 1 && t4.noImg.btn && /导出为图片|复制为图片/.test(t4.noImg.desc)
  && t4.bound && t4.replaced && t4.replaced.noPh && t4.replaced.fig && t4.replaced.srcOk, JSON.stringify(t4));

// T5 版本 V4.5.30 + 更新日志
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();
return{ver:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasTable:!!(log&&log.textContent.includes('表格列宽')),hasBoard:!!(log&&log.textContent.includes('飞书画板'))};})()`);
ok('T5 版本 V4.5.30 + 更新日志', t5 && t5.ver === 'V4.5.30' && t5.appVer === 'V4.5.30' && t5.hasLog && t5.hasTable && t5.hasBoard, JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);