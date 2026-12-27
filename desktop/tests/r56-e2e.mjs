import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9056;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9656;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r56e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 260) : '')); };

// T1 面板布局：分组 / 分隔线 / 两列网格 / 文本格式两行（图标规格不变）
const t1 = await ev(`(()=>{renderSlash('');const s=document.querySelector('#slash');
const txt=s.textContent;const css=[...document.styleSheets].flatMap(x=>{try{return[...x.cssRules].map(r=>r.cssText)}catch(e){return[]}}).join('\\n');
return{groups:['文本格式','基础','数据表','日期与人员','更多'].every(g=>txt.includes(g)),
 divs:s.querySelectorAll('.slash-div').length,fmt:s.querySelectorAll('.fmt-cell').length,
 icons:s.querySelectorAll('.icon-cell').length,grids:s.querySelectorAll('.grid2').length,
 grid2cols:(getComputedStyle(s.querySelector('.grid2')).gridTemplateColumns||'').split(' ').length,
 chips:!!s.querySelector('.chip-ic'),tips:s.querySelectorAll('[data-tip]').length,
 width:parseFloat(getComputedStyle(s).width),iconRule:css.indexOf('.gitem .gicon svg')>=0&&css.indexOf('stroke-width: 1.4')>=0};})()`);
ok('T1 面板紧凑分组布局', t1 && t1.groups && t1.divs >= 3 && t1.fmt === 7 && t1.icons === 5 && t1.grids >= 2 && t1.grid2cols === 2 && t1.tips === 12 && t1.width === 464 && t1.iconRule, JSON.stringify(t1));

// T2 底部呼出向上翻，展示高度足够
const t2 = await ev(`(()=>{const old=caretRect;caretRect=()=>({top:innerHeight-70,bottom:innerHeight-50,left:200,right:200});
openSlash();const el=document.querySelector('#slash');const r={top:parseFloat(el.style.top),cap:parseFloat(el.style.maxHeight),h:innerHeight};
caretRect=old;closeSlash();return r;})()`);
ok('T2 底部呼出向上翻（面板限高 380）', t2 && t2.cap >= 160 && t2.cap <= 380 && t2.top < t2.h - 170 && t2.top >= 12, JSON.stringify(t2));

// T3 面板按钮不再出现双提示（统一 tooltip 跳过，只留 CSS 浮层）
const t3 = await ev(`(()=>{renderSlash('');const cell=document.querySelector('#slash .fmt-cell');
cell.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
const tip=document.querySelector('#tipLayer');const hidden=!tip||!tip.classList.contains('show');
const css=[...document.styleSheets].flatMap(x=>{try{return[...x.cssRules].map(r=>r.cssText)}catch(e){return[]}}).join('\\n');
return{hidden,cssAfter:css.indexOf('.icon-cell[data-tip]:hover::after')>=0||css.indexOf('.fmt-cell[data-tip]:hover::after')>=0};})()`);
ok('T3 面板按钮提示不重复', t3 && t3.hidden && t3.cssAfter, JSON.stringify(t3));

// T4 画板入口移除、「引用日程」改为「提及」（工具栏 @ 能力）
const t4 = await ev(`(()=>{renderSlash('');const s=document.querySelector('#slash');
const ids=[...s.querySelectorAll('[data-cmd]')].map(x=>x.dataset.cmd);
const h=s.innerHTML;renderSlash('huaban');const h2=document.querySelector('#slash').innerHTML;
return{canvasShown:!!CMD.canvas&&!CMD.canvas.hidden&&CMD.canvas.name==='画板',eventHidden:CMD.event&&CMD.event.hidden===true,
 mention:!!CMD.mention&&CMD.mention.name==='提及'&&CMD.mention.kw.indexOf('wiki')>=0,
 hasCanvas:ids.includes('canvas'),noEvent:!ids.includes('event'),hasMention:ids.includes('mention'),
 hasSearchHit:h2.includes('data-cmd="canvas"'),
 wikiBtn:!!document.querySelector('#dfInner [data-f="wiki"]')};})()`);
ok('T4 画板入口恢复且引用日程改提及', t4 && t4.canvasShown && t4.eventHidden && t4.mention && t4.hasCanvas && t4.noEvent && t4.hasMention && t4.hasSearchHit && t4.wikiBtn, JSON.stringify(t4));

// T5 画布笔记：功能按钮区与笔记同位置、宽度跟随设置、标签与更新时间
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.boardScheme='legacy';persist();
newBoardDoc(null);await wait(1700);
const fmt=document.querySelector('#docFmt'),inner=document.querySelector('#dfInner');
const box=document.querySelector('#boardDoc'),meta=document.querySelector('#docMeta'),f=box.querySelector('iframe.board-frame');
const fmtDisplay=getComputedStyle(fmt).display,metaDisplay=getComputedStyle(meta).display;
const w1=box.getBoundingClientRect().width;
const pm1=getComputedStyle(document.documentElement).getPropertyValue('--page-max').trim();
state.settings.pageWidth='wide';applyPageWidth();await wait(120);
const w2=box.getBoundingClientRect().width;
const pm2=getComputedStyle(document.documentElement).getPropertyValue('--page-max').trim();
state.settings.pageWidth='standard';applyPageWidth();
let embed=false,barHidden=false;try{const d=f.contentDocument;embed=!!d&&d.body.classList.contains('embed');
barHidden=!!d&&getComputedStyle(d.querySelector('.appbar')).display==='none';}catch(e){}
return{fmtDisplay,metaDisplay,mode:inner.classList.contains('df-mode'),btns:inner.querySelectorAll('button').length,
 hasExport:!!inner.querySelector('.df-export'),expItems:inner.querySelectorAll('.df-export-menu button').length,src:f.getAttribute('src'),
 w1,w2,pm1,pm2,embed,barHidden,metaTxt:meta.textContent.replace(/\\s+/g,' ').trim(),
 fmtTop:fmt.getBoundingClientRect().top,topbarTop:document.querySelector('.topbar').getBoundingClientRect().top};})()`);
ok('T5 画布笔记功能按钮区/宽度/元信息', t5 && t5.fmtDisplay !== 'none' && t5.metaDisplay !== 'none' && t5.mode && t5.btns >= 6 && t5.hasExport && t5.expItems === 6 && t5.src === 'board/index.html?embed=1' && parseFloat(t5.pm2) > parseFloat(t5.pm1) && t5.w2 > t5.w1 && t5.embed && t5.barHidden && t5.metaTxt.includes('更新于') && t5.metaTxt.includes('标签'), JSON.stringify(t5));

// T6 思维笔记：同位置工具条 + 视图代理 + 标签与更新时间
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newMindNote(null);await wait(1500);
const fmt=document.querySelector('#docFmt'),inner=document.querySelector('#dfInner');
const box=document.querySelector('#mindnote'),meta=document.querySelector('#docMeta'),f=box.querySelector('iframe.mn-frame');
const seg=inner.querySelectorAll('.df-mode-seg [data-view]').length;
const mapBtn=inner.querySelector('[data-view="map"]');if(mapBtn)mapBtn.click();await wait(150);
let view='';try{view=(f.contentDocument.querySelector('.seg-btn.is-on')||{}).dataset?.view||'';}catch(e){}
let embed=false,barHidden=false;try{const d=f.contentDocument;embed=d.body.classList.contains('embed');
barHidden=getComputedStyle(d.querySelector('.topbar')).display==='none';}catch(e){}
state.settings.pageWidth='wide';applyPageWidth();await wait(120);const pm=getComputedStyle(document.documentElement).getPropertyValue('--page-max').trim();
state.settings.pageWidth='standard';applyPageWidth();
return{fmtDisplay:getComputedStyle(fmt).display,metaDisplay:getComputedStyle(meta).display,
 mode:inner.classList.contains('df-mode'),seg,view,btns:inner.querySelectorAll('button').length,
 embed,barHidden,pm,metaTxt:meta.textContent.replace(/\\s+/g,' ').trim(),
 boxW:box.getBoundingClientRect().width};})()`);
ok('T6 思维笔记功能按钮区/宽度/元信息', t6 && t6.fmtDisplay !== 'none' && t6.metaDisplay !== 'none' && t6.mode && t6.seg === 3 && t6.view === 'map' && t6.btns >= 6 && t6.embed && t6.barHidden && parseFloat(t6.pm) === 1040 && t6.metaTxt.includes('更新于') && t6.metaTxt.includes('标签'), JSON.stringify(t6));

// T7 设置文案「日程」+ 版本 V4.5.30
const t7 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const names=[...document.querySelectorAll('.set-row .st b')].map(x=>x.textContent.trim());
const badge=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
return{has日程:names.includes('日程'),no日程看板:!names.includes('日程看板'),v:badge?badge.textContent.trim():'',
 has:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T7 设置文案与版本 V4.5.30', t7 && t7.has日程 && t7.no日程看板 && t7.v === 'V4.5.30' && t7.has, JSON.stringify(t7));

// T8 首行空白块：打开时清理 + Backspace 直接删除
const t8 = await ev(`(()=>{const ed=document.querySelector('#editor');
ed.innerHTML='<p><br></p><p>正文内容</p>';
const n0=ed.children.length,cleaned=dropLeadingBlank(ed);
ed.innerHTML='<p><br></p><p>正文内容</p>';
placeCaretAtStart(ed.firstElementChild);
ed.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true,cancelable:true}));
return{cleaned,n0,afterClean:ed.children.length,afterKey:ed.children.length,
 first:ed.firstElementChild?ed.firstElementChild.textContent.trim():'',text:ed.textContent.trim()};})()`);
ok('T8 首行空白可删除', t8 && t8.cleaned === true && t8.n0 === 2 && t8.afterClean === 1 && t8.afterKey === 1 && t8.first === '正文内容' && t8.text === '正文内容', JSON.stringify(t8));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
