import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9114;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9765;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r114e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 620) : '')); };

// T1 飞书有序列表：内联 list-style-type: decimal 不应再和云猫自绘序号叠加成双序号
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');ed.focus();
const sel=getSelection();const rg=document.createRange();rg.selectNodeContents(ed);rg.collapse(false);sel.removeAllRanges();sel.addRange(rg);
const html='<ol style="color: rgb(0, 0, 0); font-size: medium; list-style-type: decimal;"><li class=""><strong>留存运营按单量分层，不按客户类型分层</strong>：1,000 单以上客户做重点保客。</li><li><strong>优先转化高单量纯示例单据客户的管理功能</strong>：252 家。</li><li><strong>仅管理客户做首单转化</strong>：570 家。</li></ol>';
const dt=new DataTransfer();dt.setData('text/html',html);
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(900);
const ol=ed.querySelector('ol'), li=ol&&ol.querySelector('li');
return{hasOl:!!ol, liCount:ol?ol.children.length:0, html:ol?ol.outerHTML.slice(0,260):'',
  hasListStyleInHtml:/list-style/i.test(ed.innerHTML), olListStyle:ol?getComputedStyle(ol).listStyleType:'', liListStyle:li?getComputedStyle(li).listStyleType:'',
  beforeContent:li?getComputedStyle(li,'::before').content:'', olStyleAttr:ol?ol.getAttribute('style')||'':''};})()`);
ok('T1 飞书有序列表粘贴：清除 inline list-style-type，列表样式 computed 为 none（仅自绘序号）',
  t1 && t1.hasOl && t1.liCount === 3 && !t1.hasListStyleInHtml && t1.olListStyle === 'none' && t1.liListStyle === 'none'
  && t1.beforeContent && t1.beforeContent !== 'none' && !/list-style/i.test(t1.olStyleAttr), JSON.stringify(t1));

// T2 飞书无序列表：内联 list-style-type: disc 不应再和云猫自绘圆点叠加成双圆点
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');ed.focus();
const sel=getSelection();const rg=document.createRange();rg.selectNodeContents(ed);rg.collapse(false);sel.removeAllRanges();sel.addRange(rg);
const html='<ul style="color: rgb(0, 0, 0); font-size: medium; list-style-type: disc;"><li><strong>客户结构</strong>：仅运输 650 家。</li><li><strong>单量集中</strong>：仅运输客户贡献 110.27 万票。</li></ul>';
const dt=new DataTransfer();dt.setData('text/html',html);
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(900);
const ul=ed.querySelector('ul'), li=ul&&ul.querySelector('li');
return{hasUl:!!ul, liCount:ul?ul.children.length:0, hasListStyleInHtml:/list-style/i.test(ed.innerHTML),
  ulListStyle:ul?getComputedStyle(ul).listStyleType:'', liListStyle:li?getComputedStyle(li).listStyleType:'',
  ulStyleAttr:ul?ul.getAttribute('style')||'':''};})()`);
ok('T2 飞书无序列表粘贴：清除 inline list-style-type: disc，computed 为 none（仅自绘圆点）',
  t2 && t2.hasUl && t2.liCount === 2 && !t2.hasListStyleInHtml && t2.ulListStyle === 'none' && t2.liListStyle === 'none', JSON.stringify(t2));

// T3 历史笔记里已经粘好的列表（DB 中带 inline list-style-type）：加载后也被 CSS 兜底压回单一标记
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<ol style="color: rgb(0, 0, 0); font-size: medium; list-style-type: decimal;"><li>旧笔记有序一</li><li>旧笔记有序二</li></ol><ul style="color: rgb(0, 0, 0); font-size: medium; list-style-type: disc;"><li>旧笔记无序一</li></ul>';
initAllBlocks(ed);await w(180);
const ol=ed.querySelector('ol'), olli=ol.querySelector('li'), ul=ed.querySelector('ul'), ulli=ul.querySelector('li');
return{olListStyle:getComputedStyle(ol).listStyleType, olliListStyle:getComputedStyle(olli).listStyleType,
  ulListStyle:getComputedStyle(ul).listStyleType, ulliListStyle:getComputedStyle(ulli).listStyleType,
  beforeOl:getComputedStyle(olli,'::before').content, beforeUl:getComputedStyle(ulli,'::before').content,
  inlineOl:ol.getAttribute('style')||''};})()`);
ok('T3 历史已粘贴列表（仍带 inline list-style-type）：CSS !important 兜底，computed list-style-type 仍为 none',
  t3 && t3.olListStyle === 'none' && t3.olliListStyle === 'none' && t3.ulListStyle === 'none' && t3.ulliListStyle === 'none'
  && t3.beforeOl && t3.beforeOl !== 'none', JSON.stringify(t3));

// T4 内联样式写在 li / 嵌套 ol（lower-alpha）上，以及 li 上的其它颜色样式保留
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');ed.focus();
const sel=getSelection();const rg=document.createRange();rg.selectNodeContents(ed);rg.collapse(false);sel.removeAllRanges();sel.addRange(rg);
const html='<ol style="list-style-type: decimal; color: red;"><li style="list-style-type: square; color: rgb(20, 86, 240);">父项</li><li>第二项<ol style="list-style-type: lower-alpha;"><li>子项</li></ol></li></ol>';
const dt=new DataTransfer();dt.setData('text/html',html);
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(900);
const li=ed.querySelector('li'), nested=ed.querySelector('ol ol li');
return{hasStyle:/list-style/i.test(ed.innerHTML), liStyle:li?li.getAttribute('style')||'':'', liColor:li?getComputedStyle(li).color:'',
  liListStyle:li?getComputedStyle(li).listStyleType:'', nestedListStyle:nested?getComputedStyle(nested).listStyleType:'',
  nestedParentStyle:nested?nested.parentElement.getAttribute('style')||'':'', liCount:ed.querySelectorAll('li').length};})()`);
ok('T4 li 内联 list-style-type / 嵌套 lower-alpha 也一并清除，颜色等其它样式保留',
  t4 && !t4.hasStyle && t4.liListStyle === 'none' && t4.nestedListStyle === 'none' && t4.liCount === 3
  && !/list-style/i.test(t4.nestedParentStyle || '') && /20,\s*86,\s*240|#1456f0/i.test(t4.liColor), JSON.stringify(t4));

// T5 版本 V4.5.30 + 更新日志
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasItem:!!(log&&log.textContent.includes('双序号'))};})()`);
ok('T5 版本 V4.5.30 + 更新日志', t5 && t5.v === 'V4.5.30' && t5.appVer === 'V4.5.30' && t5.hasLog && t5.hasItem, JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
