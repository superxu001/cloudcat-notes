import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9081;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9715;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r81e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 450) : '')); };
const reset = html => `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');ed.innerHTML=${JSON.stringify(html)};initAllBlocks(ed);await w(230);})()`;

// T1 联系人模式隐藏顶栏与格式栏
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='contacts';renderSidebar();await w(1500);})()`);
const t1 = await ev(`(()=>{const tb=document.querySelector('.topbar');const fmt=document.querySelector('#docFmt');
return{topbar:tb?getComputedStyle(tb).display:'',fmt:fmt?getComputedStyle(fmt).display:'',mainCls:document.querySelector('.main').className.includes('contacts-mode')};})()`);
ok('T1 联系人页隐藏顶栏/格式栏', t1 && t1.topbar === 'none' && t1.fmt === 'none' && t1.mainCls, JSON.stringify(t1));

// T2 文档里新增 @ 提及后，联系人模块的相关笔记自动更新
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='all';renderSidebar();await w(300);
newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<p>和 <span class="cc-person" contenteditable="false" data-name="云猫">云猫</span> 一起过需求，<span class="cc-person" contenteditable="false" data-name="顾清和">顾清和</span> 负责前端。</p>';
initAllBlocks(ed);await w(200);markDirty();await w(1600);   // 等防抖同步
state.view='contacts';renderSidebar();await w(1800);
const f=document.querySelector('#contactsFrame');const fw=f.contentWindow;
fw.contactsApp.openContact('c1');await w(300);
const cards=fw.document.querySelectorAll('.note-card').length;
const hasNote=fw.contactsApp.getData().notes.some(n=>n.segments.some(s=>s.type==='mention'&&s.name==='云猫'));
return{cards,hasNote};})()`);
ok('T2 相关笔记自动同步', t2 && t2.hasNote && t2.cards >= 1, JSON.stringify(t2));

// T3 标题折叠按钮默认隐藏，hover/聚焦才显示（headless 无真实 hover，校验样式规则）
await ev(`(${reset('<p>正文</p><h2>标题一</h2><p>内容</p><h2>标题二</h2>')})`);
const t3 = await ev(`(()=>{const h=document.querySelector('#editor h2');const b=h.querySelector('.hfold');
const def=getComputedStyle(b).opacity;
let hoverRule=false, focusRule=false;
for(const sh of document.styleSheets){let rs;try{rs=sh.cssRules}catch(e){continue}
  for(const r of rs){
    if(!r.selectorText||!r.style)continue;
    if(/:hover/.test(r.selectorText)&&/\.hfold/.test(r.selectorText)&&r.style.opacity==='1')hoverRule=true;
    if(/:focus/.test(r.selectorText)&&/\.hfold/.test(r.selectorText)&&r.style.opacity==='1')focusRule=true;
  }}
return{def,hoverRule,focusRule};})()`);
ok('T3 折叠按钮默认隐藏/hover 显示', t3 && t3.def === '0' && t3.hoverRule && t3.focusRule, JSON.stringify(t3));

// T4 查找：多次跳转后搜索条仍在原位；关闭有动画
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');let html='';for(let i=0;i<40;i++)html+='<p>项目进展第 '+i+' 行，项目风险与项目验收。</p>';
ed.innerHTML=html;initAllBlocks(ed);await w(250);
openNoteFind();await w(180);const inp=document.querySelector('#docFindInput');
inp.value='项目';inp.dispatchEvent(new Event('input',{bubbles:true}));await w(260);
noteFindState.idx=59;noteFindPaint(true);await w(900);})()`);
const t4 = await ev(`(()=>{const f=document.querySelector('#docFind');const r=f.getBoundingClientRect();
const wrap=document.querySelector('#docWrap');
return{hidden:f.hidden,y:Math.round(r.y),cnt:document.querySelector('#docFindCount').textContent,scroll:Math.round(wrap.scrollTop),
sh:wrap.scrollHeight,ch:wrap.clientHeight};})()`);
const t4b = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
closeNoteFind();await w(60);const closing=document.querySelector('#docFind').classList.contains('closing');
await w(180);return{closing,hidden:document.querySelector('#docFind').hidden};})()`);
ok('T4 查找跳转后搜索条稳定', t4 && !t4.hidden && t4.y >= 0 && t4.y < 120 && /\/\d+/.test(t4.cnt)
  && t4b && t4b.closing && t4b.hidden, JSON.stringify({ t4, t4b }));

// T5 版本
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='all';renderSidebar();openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T5 版本 V4.5.30', t5 && t5.v === 'V4.5.30', JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
