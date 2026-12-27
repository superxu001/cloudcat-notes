import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9099;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9746;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r99e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 新建代码块带收起按钮：点击收起 / 展开
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
const blk=blockCode('javascript','const a = 1;\\nconsole.log(a);');
ed.innerHTML='';ed.appendChild(blk);initBlock(blk);await w(150);
const btn=blk.querySelector('[data-codefold]');
const init={hasBtn:!!btn,collapsed:blk.classList.contains('code-collapsed'),preDisplay:getComputedStyle(blk.querySelector('pre')).display,title:btn?btn.title:'',aria:btn?btn.getAttribute('aria-expanded'):''};
btn.click();await w(80);
const c1={collapsed:blk.classList.contains('code-collapsed'),preDisplay:getComputedStyle(blk.querySelector('pre')).display,title:btn.title,aria:btn.getAttribute('aria-expanded'),rot:getComputedStyle(btn.querySelector('svg')).transform};
btn.click();await w(80);
const c2={collapsed:blk.classList.contains('code-collapsed'),preDisplay:getComputedStyle(blk.querySelector('pre')).display,title:btn.title,aria:btn.getAttribute('aria-expanded')};
return{init,c1,c2};})()`);
ok('T1 代码块收起按钮：收起隐藏正文 / 再次点击展开', t1 && t1.init.hasBtn && !t1.init.collapsed && t1.init.preDisplay !== 'none' && t1.init.title === '收起代码' && t1.init.aria === 'true'
  && t1.c1.collapsed && t1.c1.preDisplay === 'none' && t1.c1.title === '展开代码' && t1.c1.aria === 'false'
  && !t1.c2.collapsed && t1.c2.preDisplay !== 'none' && t1.c2.title === '收起代码' && t1.c2.aria === 'true', JSON.stringify(t1));

// T2 旧文档 / 粘贴来的代码块（无折叠按钮）自动补齐并可收起；收起状态持久化 + 重新打开保持
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(350);
const ed=document.querySelector('#editor');
ed.innerHTML='<div class="blk code-blk" contenteditable="false" data-lang="python"><div class="code-head" contenteditable="false"><select contenteditable="false"><option>python</option></select><button class="cbtn" data-copy contenteditable="false">复制</button></div><pre contenteditable="true"><code>print("hello")</code></pre></div>';
initAllBlocks(ed);await w(180);
const blk=ed.querySelector('.code-blk');const btn=blk.querySelector('[data-codefold]');
const retro=!!btn;
btn.click();await w(100);
const collapsed=blk.classList.contains('code-collapsed')&&getComputedStyle(blk.querySelector('pre')).display==='none';
flushEditor();await w(100);
const doc=getDoc(activeDocId);const saved=!!(doc&&/code-collapsed/.test(doc.content||''));
openDoc(activeDocId,{force:true});await w(400);
const blk2=document.querySelector('#editor .code-blk');
const reopened=!!(blk2&&blk2.classList.contains('code-collapsed')&&getComputedStyle(blk2.querySelector('pre')).display==='none'&&blk2.querySelector('[data-codefold]'));
return{retro,collapsed,saved,reopened};})()`);
ok('T2 旧代码块自动补齐折叠按钮 + 收起状态持久化重开保持', t2 && t2.retro && t2.collapsed && t2.saved && t2.reopened, JSON.stringify(t2));

// T3 收起状态复制 / 导出 Markdown 仍包含完整代码
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
let copied='';
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(t)=>{copied=t;}}});
const blk=document.querySelector('#editor .code-blk');
const md=blockToMd(blk);
const copyBtn=blk.querySelector('[data-copy]');copyBtn.click();await w(80);
return{collapsed:blk.classList.contains('code-collapsed'),copied,md};})()`);
ok('T3 收起时复制与 Markdown 导出仍含完整代码', t3 && t3.collapsed && /print\("hello"\)/.test(t3.copied || '') && /```python/.test(t3.md || '') && /print\("hello"\)/.test(t3.md || ''), JSON.stringify(t3));

// T4 版本 V4.5.30 + 更新日志含代码块收起
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,topHas:!!(log&&log.textContent.includes('代码块支持收起')),hasLog:!!(log&&log.textContent.includes('V4.5.30'))};})()`);
ok('T4 版本 V4.5.30 + 更新日志记录代码块收起', t4 && t4.v === 'V4.5.30' && t4.appVer === 'V4.5.30' && t4.hasLog && t4.topHas, JSON.stringify(t4));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
