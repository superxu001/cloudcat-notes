import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9067;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9688;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r67e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 430) : '')); };

// T1 无序列表圆点尺寸统一（不受字号影响）
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(400);
const ed=document.querySelector('#editor');
ed.innerHTML='<ul><li style="font-size:16px">列表一</li><li style="font-size:24px">列表二</li></ul><ul><li><ul><li>嵌套</li></ul></li></ul>';
initAllBlocks(ed);await wait(400);
const lis=[...ed.querySelectorAll('#editor > ul > li')];
const sizes=lis.map(li=>{const cs=getComputedStyle(li,'::before');return{w:cs.width,h:cs.height,content:cs.content,bg:cs.backgroundColor}});
const nested=ed.querySelector('ul ul>li');
const ns=nested?getComputedStyle(nested,'::before'):null;
return{sizes,nestedW:ns?ns.width:'',nestedBorder:ns?ns.borderTopWidth:''};})()`);
ok('T1 列表圆点尺寸统一', t1 && t1.sizes.length >= 2 && t1.sizes.every(s => s.w === '5px' && s.h === '5px') && t1.nestedW === '4px' && t1.nestedBorder === '1px', JSON.stringify(t1));

// T2 字号只作用于选中文字，不改全局
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<p>这段文字只改后面<strong>选中部分</strong>的字号</p>';
initAllBlocks(ed);await wait(300);
const strong=ed.querySelector('strong');
const r=document.createRange();r.selectNodeContents(strong);const s=getSelection();s.removeAllRanges();s.addRange(r);await wait(200);
const btn=document.querySelector('#dfInner [data-f="size"]');
const beforeFs=getComputedStyle(document.documentElement).getPropertyValue('--doc-fs').trim();
if(btn)btn.click();await wait(400);
const pal=document.querySelector('.size-palette');
const b24=pal?[...pal.querySelectorAll('[data-size]')].find(x=>x.dataset.size==='24'):null;
if(b24)b24.click();await wait(600);
const span=[...ed.querySelectorAll('span[style*="font-size"]')].find(x=>x.textContent.includes('选中部分'));
const afterFs=getComputedStyle(document.documentElement).getPropertyValue('--doc-fs').trim();
const other=ed.querySelector('p').textContent.trim();
return{pal:!!pal,clicked:!!b24,spanFs:span?span.style.fontSize:'',beforeFs,afterFs,
 globalSetting:state.settings.docFontSize||'',other:other.slice(0,6)};})()`);
ok('T2 字号仅作用于选区', t2 && t2.pal && t2.clicked && t2.spanFs === '24px' && t2.beforeFs === t2.afterFs && !t2.globalSetting, JSON.stringify(t2));

// T3 无选区时字号不落到全局
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const sel=getSelection();sel.removeAllRanges();
const before=getComputedStyle(document.documentElement).getPropertyValue('--doc-fs').trim();
const btn=document.querySelector('#dfInner [data-f="size"]');if(btn)btn.click();await wait(400);
const pal=document.querySelector('.size-palette');
const b20=pal?[...pal.querySelectorAll('[data-size]')].find(x=>x.dataset.size==='20'):null;
if(b20)b20.click();await wait(400);
const after=getComputedStyle(document.documentElement).getPropertyValue('--doc-fs').trim();
return{before,after,globalSetting:state.settings.docFontSize||''};})()`);
ok('T3 无选区不改全局字号', t3 && t3.before === t3.after && !t3.globalSetting, JSON.stringify(t3));

// T4 标题与段落块间距 + 错位 hfold 清理
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
ed.innerHTML='<h2>标题行</h2><p>正文行</p><p><button class="hfold" contenteditable="false"></button>段落里的错位折叠</p>';
initAllBlocks(ed);await wait(400);
const h=ed.querySelector('h2'),p=ed.querySelector('p');
const hb=h.getBoundingClientRect(),pt=p.getBoundingClientRect();
const cs=getComputedStyle(h),ps=getComputedStyle(p);
const stray=ed.querySelectorAll('p .hfold').length;
return{hMb:cs.marginBottom,pMb:ps.marginBottom,gap:Math.round(pt.top-hb.bottom),stray,
 hFold:!!h.querySelector(':scope > .hfold')};})()`);
ok('T4 标题间距与错位折叠清理', t4 && t4.hMb === '14px' && t4.pMb === '10px' && t4.gap >= 14 && t4.stray === 0 && t4.hFold, JSON.stringify(t4));

// T5 版本
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',v38:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T5 版本 V4.5.30', t5 && t5.v === 'V4.5.30' && t5.v38, JSON.stringify(t5));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
