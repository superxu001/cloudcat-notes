import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9091;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9735;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r91e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 480) : '')); };

// T1 图片光标 pointer（非放大镜）+ 悬停浅蓝框规则 + 气泡图标 22px/按钮 38px
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');
ed.innerHTML='<div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody><tr><td contenteditable="true"><img class="cell-img" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="></td></tr></tbody></table></div></div>';
initAllBlocks(ed);await w(220);renderBubble();await w(120);})()`);
const t1 = await ev(`(()=>{
const im=document.querySelector('.cell-img');const cur=im?getComputedStyle(im).cursor:'';
const btn=document.querySelector('#bubble button[data-b="link"]');const svg=btn?btn.querySelector('svg'):null;
let cellHover=false,blkHover=false;
for(const sh of document.styleSheets){let rs;try{rs=sh.cssRules}catch(e){continue}
 for(const r of rs){if(!r.selectorText||!r.style)continue;
  if(/\\.cell-img:hover/.test(r.selectorText)&&/rgba\\(47,\\s*107,\\s*255/.test(r.style.outline||r.style.boxShadow||''))cellHover=true;
  if(/\\.img-blk:hover img/.test(r.selectorText)&&/rgba\\(47,\\s*107,\\s*255/.test(r.style.boxShadow||''))blkHover=true;
 }}
return{cursor:cur,btnH:btn?parseFloat(getComputedStyle(btn).height):0,svgW:svg?parseFloat(getComputedStyle(svg).width):0,cellHover,blkHover};})()`);
ok('T1 图片手型光标/浅蓝悬停框/气泡放大', t1 && t1.cursor === 'pointer' && t1.btnH === 32 && t1.svgW === 16 && t1.cellHover && t1.blkHover, JSON.stringify(t1));

// T2 飞书 @ 提及多种形态 → 人员胶囊；纯文本 @已知联系人；非名单不转
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.people=Array.isArray(state.people)&&state.people.length?state.people:['顾清和','张三'];if(!state.people.includes('顾清和'))state.people.push('顾清和');if(!state.people.includes('张三'))state.people.push('张三');
const html='<p><span class="mention">顾清和</span> 和 <span class="docx-mention" data-user-id="u1">@顾清和</span> 以及 <span class="mention"><span>@</span><span>张三</span></span></p>'+
'<p>与 @顾清和 一起评审，另 @路人甲 不是名单。</p>';
const tpl=document.createElement('div');tpl.innerHTML=sanitizeHTML(html);
const chips=[...tpl.querySelectorAll('.cc-person')].map(c=>c.dataset.person+':'+(c.querySelector('.cc-avatar')?'av':'')+':'+c.textContent.trim());
const leftText=tpl.textContent;
return{chips,hasPasser:leftText.includes('@路人甲'),leftNames:leftText.replace(/\\s+/g,' ').trim()};})()`);
ok('T2 飞书 @ 提及转人员胶囊', t2 && t2.chips && t2.chips.filter(c => c.startsWith('顾清和:av')).length === 3
  && t2.chips.filter(c => c.startsWith('张三:av')).length === 1 && t2.hasPasser && t2.chips.length === 4, JSON.stringify(t2));

// T3 文档内查找「下一个」滚到匹配位置（长文档）
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');let html='';for(let i=0;i<120;i++)html+='<p>第 '+i+' 段：项目进度与项目风险，项目验收。</p>';ed.innerHTML=html;initAllBlocks(ed);await w(260);
openNoteFind();await w(180);const inp=document.querySelector('#docFindInput');inp.value='项目';inp.dispatchEvent(new Event('input',{bubbles:true}));await w(260);
const wrap=document.querySelector('#docWrap');
noteFindState.idx=99;noteFindPaint(true);await w(900);
const r=noteFindState.ranges[noteFindState.idx];const el=r.startContainer.nodeType===3?r.startContainer.parentElement:r.startContainer;
const rr=el.getBoundingClientRect(),wr=wrap.getBoundingClientRect();
const res={cnt:document.querySelector('#docFindCount').textContent,wTop:Math.round(wrap.scrollTop),inView:rr.top>=wr.top-20&&rr.bottom<=wr.bottom+20,scrollable:wrap.scrollHeight>wrap.clientHeight+100};
closeNoteFind();return res;})()`);
ok('T3 查找下一个滚动到匹配项', t3 && t3.scrollable && t3.wTop > 300 && t3.inView && /100\/360/.test(t3.cnt), JSON.stringify(t3));

// T4 版本 V4.5.30
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T4 版本 V4.5.30', t4 && t4.v === 'V4.5.30', JSON.stringify(t4));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
