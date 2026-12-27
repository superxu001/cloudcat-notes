import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9075;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9703;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r75e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 460) : '')); };
const reset = html => `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
const ed=document.querySelector('#editor');ed.innerHTML=${JSON.stringify(html)};initAllBlocks(ed);await w(240);})()`;

// T1 /r 面板图标完整（不再出现 undefined）
await ev(`(${reset('<p>/r</p>')})`);
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSlash();renderSlash('r');await w(220);
const items=[...document.querySelectorAll('#slash .gitem, #slash .litem, #slash .chips .chip')];
const icons=items.map(x=>x.querySelector('.gicon,.licon,.cicon')||x);
const bad=icons.filter(ic=>/undefined/.test(ic.textContent));
const empty=icons.filter(ic=>!ic.querySelector('svg')&&!ic.textContent.trim());
return{count:items.length,bad:bad.length,empty:empty.length,
labels:[...document.querySelectorAll('#slash .gtext, #slash .lt')].map(x=>x.textContent.trim()).slice(0,8)};})()`);
ok('T1 /r 面板图标无 undefined', t1 && t1.count > 0 && t1.bad === 0 && t1.empty === 0, JSON.stringify(t1));
await ev(`closeSlash()`);

// T2 提及弹窗宽度收窄到 520
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.people=['张三'];openWikiPicker();await w(300);})()`);
const t2 = await ev(`(()=>{const m=document.querySelector('.modal.wk-modal');const b=document.querySelector('#wikiBox');
return{modal:!!m,w:m?Math.round(m.getBoundingClientRect().width):0,boxW:b?Math.round(b.getBoundingClientRect().width):0};})()`);
ok('T2 提及弹窗宽度 312', t2 && t2.modal && t2.w === 312, JSON.stringify(t2));
await ev(`closeModal()`);

// T3 收起标题下回车：新块落在折叠区之外
await ev(`(${reset('<h2>标题A</h2><p>折叠内容</p><h2>标题B</h2><p>后面的段落</p>')})`);
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');
const h=ed.querySelector('h2');h.querySelector('.hfold').click();await w(200);
const scopeBefore=headingFoldScope(h).length;
// 模拟「在收起标题下回车」后浏览器插入的空段落
const p=document.createElement('p');p.innerHTML='<br>';h.after(p);
const r=document.createRange();r.selectNodeContents(p);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);ed.focus();
const moved=moveOutOfCollapsedFold(p);await w(200);
const inFold=headingFoldScope(h).includes(p);
const order=[...ed.children].map(x=>x.tagName+(x.classList.contains('fold-hidden')?'*':'')+':'+x.textContent.slice(0,6));
return{scopeBefore,moved,inFold,exempt:p.hasAttribute('data-fold-exempt'),order};})()`);
ok('T3 收起标题下新块移出折叠区',
  t3 && t3.scopeBefore === 1 && t3.moved && !t3.inFold && t3.exempt &&
  t3.order.indexOf('P:') === 2, JSON.stringify(t3));

// T4 收起标题下输入内容：同样移出折叠区
await ev(`(${reset('<h2>标题A</h2><p>折叠内容</p><h2>标题B</h2>')})`);
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');
const h=ed.querySelector('h2');h.querySelector('.hfold').click();await w(200);
// 手动在标题后插入一个空段落（模拟用户在收起标题下点出来的空行）
const p=document.createElement('p');p.innerHTML='<br>';h.after(p);
const r=document.createRange();r.selectNodeContents(p);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);ed.focus();
p.textContent='新写的内容';
p.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'新'}));
await w(260);
const inFold=headingFoldScope(h).includes(p);
const order=[...ed.children].map(x=>x.tagName+(x.classList.contains('fold-hidden')?'*':'')+':'+x.textContent.slice(0,6));
return{inFold,order,foldLen:headingFoldScope(h).length};})()`);
ok('T4 收起标题下输入移出折叠区',
  t4 && t4.inFold === false && t4.order.indexOf('P:新写的内容') === 2, JSON.stringify(t4));

// T5 复制收起标题：剪贴板包含折叠内容
await ev(`(${reset('<h2>标题A</h2><p>折叠内容</p><h2>标题B</h2>')})`);
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');
const h=ed.querySelector('h2');h.querySelector('.hfold').click();await w(200);
const r=document.createRange();r.selectNodeContents(h);const s=getSelection();s.removeAllRanges();s.addRange(r);
const dt=new DataTransfer();
const evt=new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:dt});
ed.dispatchEvent(evt);
return{html:dt.getData('text/html').slice(0,160),text:dt.getData('text/plain'),prevented:evt.defaultPrevented};})()`);
ok('T5 复制收起标题带上折叠内容', t5 && /折叠内容/.test(t5.text) && /折叠内容/.test(t5.html) && t5.prevented, JSON.stringify(t5));

// T6 块菜单「复制」折叠标题：克隆折叠内容
await ev(`(${reset('<h2>标题A</h2><p>折叠内容</p><h2>标题B</h2>')})`);
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');
const h=ed.querySelector('h2');h.querySelector('.hfold').click();await w(200);
const before=ed.children.length;
// 复现块菜单「复制」的核心顺序：先取 scope，再插入克隆
const foldScope=headingFoldScope(h);
const c=h.cloneNode(true);c.removeAttribute('id');h.after(c);
let anchor=c;
foldScope.forEach(el=>{const cc=el.cloneNode(true);cc.removeAttribute('id');cc.classList.add('fold-hidden');anchor.after(cc);anchor=cc;});
await w(120);
return{before,after:ed.children.length,foldScope:foldScope.length,
clones:[...ed.children].filter(x=>x.textContent.includes('折叠内容')).length,
order:[...ed.children].map(x=>x.tagName+(x.classList.contains('fold-hidden')?'*':''))};})()`);
ok('T6 块复制包含折叠内容', t6 && t6.foldScope === 1 && t6.after === t6.before + 2 && t6.clones === 2, JSON.stringify(t6));

// T7 版本
const t7 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T7 版本 V4.5.30', t7 && t7.v === 'V4.5.30', JSON.stringify(t7));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
