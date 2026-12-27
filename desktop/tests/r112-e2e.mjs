import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9112;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9763;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r112e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 620) : '')); };

// T1 飞书带序号 H2 粘贴：单级编号 1. / 2.（不再垫成 1.1 / 1.2）
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const html='<ol><li data-lark-list-idx="1"><h2 data-block-type="heading2">背景说明：</h2></li></ol><p>正文段落</p>'+
'<ol><li data-lark-list-idx="2"><h2 data-block-type="heading2">需求目标</h2></li></ol>'+
'<ol><li data-lark-list-idx="3"><h3 data-block-type="heading3">细节说明</h3></li></ol>';
const ed=document.querySelector('#editor');ed.focus();
const sel=getSelection();const rg=document.createRange();rg.selectNodeContents(ed);rg.collapse(false);sel.removeAllRanges();sel.addRange(rg);
const dt=new DataTransfer();dt.setData('text/html',html);
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(900);
const hs=[...ed.querySelectorAll('ol > li > h1,ol > li > h2,ol > li > h3')];
const nums=hs.map(h=>{const n=h.querySelector(':scope > .hnum');return n?n.textContent:'';});
const flatAttr=hs.map(h=>{const n=h.querySelector(':scope > .hnum');return !!(n&&n.dataset&&n.dataset.flat==='1');});
return{nums,flatAttr,cnt:hs.length};})()`);
ok('T1 飞书带序号 H2/H3 粘贴按单级编号 1./2./1.', t1 && t1.cnt === 3 && t1.nums.join(',') === '1.,2.,1.' && t1.flatAttr.every(Boolean), JSON.stringify(t1));

// T2 历史文档（只有带序号 h2、没有带序号 h1）：加载后自动改为单级编号
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<ol><li><h2>背景说明：</h2></li></ol><p>正文</p><ol><li><h2>现状分析</h2></li></ol><ol><li><h2>方案对比</h2></li></ol>';
initAllBlocks(ed);await w(180);
const nums=[...ed.querySelectorAll('ol > li > h2')].map(h=>h.querySelector(':scope > .hnum').textContent);
return{nums};})()`);
ok('T2 只有带序号 h2 的历史文档自动改回单级编号 1./2./3.', t2 && t2.nums.join(',') === '1.,2.,3.', JSON.stringify(t2));

// T3 已有带序号 h1 的文档里粘入飞书 h2：原生 h1 保持 1. 层级；粘贴来的 h2 仍按单级 1. / 2.；原生层级 h2 仍为 1.1（r102 兼容）
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<ol><li><h1>总览</h1></li></ol>';
initAllBlocks(ed);await w(120);
ed.focus();const sel=getSelection();const rg=document.createRange();rg.selectNodeContents(ed);rg.collapse(false);sel.removeAllRanges();sel.addRange(rg);
const html='<ol><li><h2>背景说明：</h2></li></ol><ol><li><h2>需求目标</h2></li></ol>';
const dt=new DataTransfer();dt.setData('text/html',html);
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(800);
const h1s=[...ed.querySelectorAll('ol > li > h1')].map(h=>h.querySelector(':scope > .hnum').textContent);
const pastedH2=[...ed.querySelectorAll('ol > li > h2')].map(h=>h.querySelector(':scope > .hnum').textContent);
// 原生新建的层级标题（非粘贴）：h2 仍按层级 1.1
const ol=document.createElement('ol');ol.innerHTML='<li><h2>原生二级</h2></li>';ed.appendChild(ol);initAllBlocks(ed);await w(150);
const allH2=[...ed.querySelectorAll('ol > li > h2')].map(h=>h.querySelector(':scope > .hnum').textContent);
return{h1s,pastedH2,allH2};})()`);
ok('T3 混合文档：粘贴 h2 单级 + 原生 h1/层级 h2 保持原规则', t3 && t3.h1s.join(',') === '1.' && t3.pastedH2.join(',') === '1.,2.' && t3.allH2.join(',') === '1.,2.,1.1', JSON.stringify(t3));

// T4 单级编号的 重新编号 / 继续编号 / 修改编号
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<ol><li><h2>甲</h2></li></ol><ol><li><h2>乙</h2></li></ol><ol><li><h2>丙</h2></li></ol>';
initAllBlocks(ed);await w(160);
const hs=[...ed.querySelectorAll('ol > li > h2')];
const before=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
const setOk=renumberHeadingFrom(hs[0],'set','5');
const afterSet=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
const contOk=renumberHeadingFrom(hs[1],'continue');
const afterCont=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
const restartOk=renumberHeadingFrom(hs[2],'restart');
const afterRestart=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
const ed2=document.querySelector('#editor');
ed2.innerHTML='<ol><li><h1>总览</h1></li></ol><ol><li><h2>原生</h2></li></ol>';
initAllBlocks(ed2);await w(120);
const hh=ed2.querySelector('ol > li > h2');
renumberHeadingFrom(hh,'restart');
const nativeAfter=hh.querySelector(':scope > .hnum').textContent;
return{before,afterSet,afterCont,afterRestart,nativeAfter};})()`);
ok('T4 单级编号菜单操作（修改5→乙6→丙重排1.），原生层级 h2 重启仍为 1.1', t4 && t4.before.join(',') === '1.,2.,3.' && t4.afterSet.join(',') === '5.,6.,7.' && t4.afterCont.join(',') === '5.,6.,7.' && t4.afterRestart.join(',') === '5.,6.,1.' && t4.nativeAfter === '1.1', JSON.stringify(t4));

// T6 修改编号支持任意位数（不再被标题层级锁死）：h2 改成 5.1 → 5.2；改成单级 3 → 3. / 4.
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<ol><li><h1>总览</h1></li></ol><ol><li><h2>甲</h2></li></ol><ol><li><h2>乙</h2></li></ol><ol><li><h2>丙</h2></li></ol><ol><li><h2>丁</h2></li></ol>';
initAllBlocks(ed);await w(160);
const hs=[...ed.querySelectorAll('ol > li > h2')];
const before=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
renumberHeadingFrom(hs[0],'set','5.1');
const after51=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
renumberHeadingFrom(hs[2],'set','3');
const after3=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
renumberHeadingFrom(hs[3],'set','一、');
const afterCn=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
return{before,after51,after3,afterCn};})()`);
ok('T6 修改编号任意位数：5.1→5.2/5.3；单级 3 → 3./4.；支持“一、”自定义文本', t6 && t6.before.join(',') === '1.1,1.2,1.3,1.4'
  && t6.after51.join(',') === '5.1,5.2,5.3,5.4' && t6.after3.join(',') === '5.1,5.2,3.,4.' && t6.afterCn.join(',') === '5.1,5.2,3.,一、', JSON.stringify(t6));

// T7 重新编号生效：单级 h2 重排为 1.（不再是原值不变）；层级 h2 前面无带序号上级时重排为 1.
const t7 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<ol><li><h2>甲</h2></li></ol><ol><li><h2>乙</h2></li></ol><ol><li><h2>丙</h2></li></ol>';
initAllBlocks(ed);await w(160);
const hs=[...ed.querySelectorAll('ol > li > h2')];
renumberHeadingFrom(hs[0],'set','5');
const mod=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
const rOk=renumberHeadingFrom(hs[1],'restart');
const restarted=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
newDoc(null);await w(350);
const ed2=document.querySelector('#editor');
ed2.innerHTML='<ol><li><h2>章前二级</h2></li></ol><ol><li><h1>总览</h1></li></ol>';
initAllBlocks(ed2);await w(160);
const h2=ed2.querySelector('ol > li > h2');
const beforeH2=h2.querySelector(':scope > .hnum').textContent;
const okH2=renumberHeadingFrom(h2,'restart');
const afterH2=h2.querySelector(':scope > .hnum').textContent;
return{mod,rOk,restarted,beforeH2,okH2,afterH2};})()`);
ok('T7 重新编号生效：单级 5./6./7. 中乙重排为 1. 且丙变 2.；层级 h2 无带序号上级时重排为 1.', t7 && t7.mod.join(',') === '5.,6.,7.' && t7.rOk && t7.restarted.join(',') === '5.,1.,2.' && t7.beforeH2 === '1.1' && t7.okH2 && t7.afterH2 === '1.', JSON.stringify(t7));

// T5 版本 V4.5.30 + 更新日志
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasItem:!!(log&&log.textContent.includes('飞书带序号标题'))};})()`);
ok('T5 版本 V4.5.30 + 更新日志', t5 && t5.v === 'V4.5.30' && t5.appVer === 'V4.5.30' && t5.hasLog && t5.hasItem, JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);