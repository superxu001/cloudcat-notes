import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9092;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9737;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r92e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 480) : '')); };

// T1 浮动工具栏 BT-3.2：按钮 32 / 图标 16 / BSIU 15·600 / 分隔线 16
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));renderBubble();await w(120);
const btn=document.querySelector('#bubble button[data-b="link"]');const svg=btn.querySelector('svg');const b=document.querySelector('#bubble [data-b="bold"] b');const sep=document.querySelector('#bubble .bsep');
const cs=e=>e?getComputedStyle(e):null;
return{btnH:btn?parseFloat(cs(btn).height):0,svgW:svg?parseFloat(cs(svg).width):0,bSize:b?parseFloat(cs(b).fontSize):0,bWeight:b?cs(b).fontWeight:'',sepH:sep?parseFloat(cs(sep).height):0,bsiu:b?cs(b).fontFamily:''};})()`);
ok('T1 气泡按钮32/图标16/BSIU15·600/分隔16', t1 && t1.btnH === 32 && t1.svgW === 16 && t1.bSize === 15 && t1.bWeight === '600' && t1.sepH === 16, JSON.stringify(t1));

// T2 标题 / 折叠三角 / 块手柄 对齐
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');ed.innerHTML='<h2>7.2 需求排期</h2><p>正文内容。</p>';initAllBlocks(ed);await w(280);
const h=ed.querySelector('h2');const r=h.getBoundingClientRect();
h.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:r.left+80,clientY:r.top+16}));await w(320);
const fold=h.querySelector('.hfold');const fr=fold.getBoundingClientRect();const hd=document.querySelector('#blkHandle');const hr=hd.classList.contains('show')?hd.getBoundingClientRect():null;
const cy=x=>Math.round(x.top+x.height/2);
return{hCy:cy(r),fCy:cy(fr),hTop:Math.round(r.top),foldTopGap:Math.round(fr.left-r.left),handle:hr?{cy:cy(hr),right:Math.round(hr.right),left:Math.round(hr.left)}:null,gap:hr?Math.round(fr.left-hr.right):null};})()`);
ok('T2 标题/三角/手柄中线对齐', t2 && t2.handle && Math.abs(t2.hCy - t2.fCy) <= 1 && Math.abs(t2.hCy - t2.handle.cy) <= 2
  && t2.foldTopGap === -22 && t2.gap >= 5 && t2.gap <= 12, JSON.stringify(t2));

// T3 联系人「相关笔记」点击 → 打开对应文档
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const d=newDoc(null);await w(420);const ed=document.querySelector('#editor');
ed.innerHTML='<p>和 <span class="cc-person" contenteditable="false" data-person="云猫">云猫</span> 一起过需求，<span class="cc-person" contenteditable="false" data-person="顾清和">顾清和</span> 负责前端。</p>';
initAllBlocks(ed);await w(200);markDirty();await w(1700);
state.view='contacts';renderSidebar();await w(2800);
const f=document.querySelector('#contactsFrame');const fw=f.contentWindow;
const notes=(fw.contactsApp&&fw.contactsApp.getData().notes)||[];
const note=notes.find(n=>n.segments.some(s=>s.type==='mention'));
let clickId='',opened=false,txt='';
if(note){const m=note.segments.find(s=>s.type==='mention');
  if(fw.contactsApp.openContact)fw.contactsApp.openContact(m.id);await w(500);
  const card=fw.document.querySelector('.note-card');clickId=note.id;
  if(card){card.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));await w(900);
    opened=state.view==='all'&&activeDocId===note.id&&document.querySelector('#contactsPage').hidden;
    txt=(document.querySelector('#editor').textContent||'').slice(0,20);
  }}
return{hasCard:!!clickId,noteId:clickId,opened,txt,view:state.view,active:activeDocId};})()`);
ok('T3 联系人相关笔记点击打开', t3 && t3.hasCard && t3.opened && t3.active === t3.noteId && /云猫/.test(t3.txt || ''), JSON.stringify(t3));

// T3b 飞书云文档链接标题不被误转人员胶囊；明确 mention 仍能转
const t3b = await ev(`(()=>{
state.people=Array.isArray(state.people)?state.people:['顾清和'];if(!state.people.includes('顾清和'))state.people.push('顾清和');
const html='<p>示例系统历史prd：<span class="link" data-name="【V1.255】示例指标二期优化">📄【V1.255】示例指标二期优化</span></p>'+
'<p><span class="docx-mention" data-user-id="u9">@顾清和</span> 负责</p>';
const tpl=document.createElement('div');tpl.innerHTML=sanitizeHTML(html);
const chips=[...tpl.querySelectorAll('.cc-person')].map(c=>c.dataset.person);
return{chips,linkText:(tpl.querySelector('.link')||tpl).textContent.trim()};})()`);
ok('T3b 飞书链接标题不误转胶囊', t3b && t3b.chips.length === 1 && t3b.chips[0] === '顾清和' && /【V1.255】/.test(t3b.linkText || ''), JSON.stringify(t3b));

// T4 版本 V4.5.30
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T4 版本 V4.5.30', t4 && t4.v === 'V4.5.30', JSON.stringify(t4));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
