import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9070;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9695;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r70e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
const key = async (k, code, mods = 0) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: code === 'KeyA' ? 65 : 0, modifiers: mods, text: k.length === 1 ? k : undefined }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, modifiers: mods }); };
const insertText = async s => send('Input.insertText', { text: s });
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 430) : '')); };
const reset = `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));closeSlash&&closeSlash();newDoc(null);await w(400);const ed=document.querySelector('#editor');ed.innerHTML='<p>准备输入</p>';initAllBlocks(ed);const p=ed.querySelector('p');const r=document.createRange();r.selectNodeContents(p);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);ed.focus();await w(120);})()`;

// T1 @ 面板人与云文档样式图标
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.people=['林知夏','周予安'];state.peopleInfo={'林知夏':{dept:'示例产品组'}};await (${reset});openWikiPicker();await w(250);})()`);
const t1 = await ev(`(()=>{const box=document.querySelector('#wikiBox');const tabs=[...box.querySelectorAll('.wk-tab')].map(x=>x.textContent.trim());const it=box.querySelector('#wkPeople .wk-item');
return{tabs,av:!!it&&!!it.querySelector('.wk-av'),name:it?it.querySelector('.wk-t').textContent:'',dept:it?.querySelector('.wk-dept')?.textContent||'',hasSub:!!it?.querySelector('.wk-sub'),blue:getComputedStyle(it.querySelector('.wk-t')).color,ok:box.querySelector('#wkMention')?.textContent.trim(),notify:!!box.querySelector('#wkNotify'),ph:box.querySelector('#wkSearch')?.placeholder};})()`);
const t1b = await ev(`(()=>{const b=document.querySelector('.wk-tab[data-tab="content"]');b.click();const d=document.querySelector('#wkDocs .wk-item');return{ic:!!d&&!!d.querySelector('.wk-doc-ic'),title:d?d.querySelector('.wk-t').textContent:'',sub:d?d.querySelector('.wk-sub').textContent:'',blue:getComputedStyle(d.querySelector('.wk-t')).color};})()`);
ok('T1 @面板人/云文档样式图标', t1 && t1.tabs.join('/') === '人员/文档/日程' && t1.av && t1.dept === '示例产品组' && !t1.hasSub && /林知夏/.test(t1.name) && !t1.ok && !t1.notify && t1.ph === '搜索姓名，回车选择' && t1b.ic && /最近修改/.test(t1b.sub), JSON.stringify({ t1, t1b }));
await ev(`closeModal()`);

// T2 日期提醒：闹钟图标 / 橙蓝 / 时间
await ev(`(${reset})`);
const t2 = await ev(`(()=>{const ed=document.querySelector('#editor');const mk=(iso,rem)=>{const n=document.createElement('span');n.className='cc-chip cc-date';n.setAttribute('contenteditable','false');n.dataset.date=iso;if(rem)n.dataset.remind=rem;refreshDateChip(n);ed.appendChild(n);return n;};
const d=new Date();const iso=x=>{const q=new Date(d);q.setDate(q.getDate()+x);return q.getFullYear()+'-'+String(q.getMonth()+1).padStart(2,'0')+'-'+String(q.getDate()).padStart(2,'0')};
// 与运行日无关：今天必属本周（橙色），+20 天必属「之后的日期」（蓝色）
const near=mk(iso(0),iso(0)+' 21:00'),far=mk(iso(20),iso(20)+' 21:00'),plain=mk(iso(20));
return{near:{cls:near.className,txt:near.textContent,ico:near.querySelector('.cc-ico svg circle')?1:0,solid:getComputedStyle(near.querySelector('.cc-ico svg circle')).fill},far:{cls:far.className,txt:far.textContent},plain:{cls:plain.className,txt:plain.textContent},
nearColor:getComputedStyle(near).color,farColor:getComputedStyle(far).color,allClock:!!near.querySelector('.cc-ico svg circle')&&!!plain.querySelector('.cc-ico svg circle')};})()`);
ok('T2 日期闹钟/橙蓝/时间', t2 && t2.allClock && t2.near.cls.includes('tone-near') && /今天|明天|后天|昨天|周[一二三四五六日]|下周[一二三四五六日]/.test(t2.near.txt) && /21:00/.test(t2.near.txt) && t2.far.cls.includes('tone-far') && /\d+月\d+日/.test(t2.far.txt) && /21:00/.test(t2.far.txt) && !/21:00/.test(t2.plain.txt) && t2.nearColor !== t2.farColor, JSON.stringify(t2));

// T3 全选
await ev(`(${reset})`);
await key('a', 'KeyA', 4);
await sleep(300);
const t3 = await ev(`(()=>{const s=getSelection(),ed=document.querySelector('#editor');return{txt:s.toString(),len:s.toString().length,cls:ed.classList.contains('all-selected'),selBg:getComputedStyle(ed,'::selection').backgroundColor};})()`);
ok('T3 全选与选中效果', t3 && t3.txt.includes('准备输入') && t3.cls, JSON.stringify(t3));

// T4 列表回车
await ev(`(${reset})`);
const t4a = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<ol><li>第一项</li><li>第二项</li></ol>';initAllBlocks(ed);await w(150);
const lis=ed.querySelectorAll('li');const r=document.createRange();r.setStart(lis[0].firstChild,3);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);ed.focus();
ed.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await w(150);
return{html:ed.innerHTML,li:ed.querySelectorAll('li').length};})()`);
const t4b = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<ul><li>父</li><ul><li>子项</li></ul></ul>';initAllBlocks(ed);await w(120);
const sub=ed.querySelector('ul ul li');sub.innerHTML='\\u200B';const r=document.createRange();r.selectNodeContents(sub);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);ed.focus();
ed.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await w(150);
return{html:ed.innerHTML,subCount:ed.querySelectorAll('ul ul li').length};})()`);
const t4c = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<ul><li>甲</li><li>\\u200B</li><li>丙</li></ul>';initAllBlocks(ed);await w(120);
const li=ed.querySelectorAll('li')[1];const r=document.createRange();r.selectNodeContents(li);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);ed.focus();
ed.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await w(150);
return{html:ed.innerHTML,hasP:!!ed.querySelector('p'),li:ed.querySelectorAll('li').length};})()`);
ok('T4 列表回车平级/缩进/退出', t4a && t4a.li === 3 && t4b && t4b.subCount === 0 && t4c && t4c.hasP && t4c.li === 2, JSON.stringify({ t4a, t4b, t4c }));

// T5 插入日期提醒自动弹窗
await ev(`(${reset})`);
await ev(`runCommand('date')`);
await sleep(400);
const t5 = await ev(`(()=>{const pop=document.querySelector('.chip-pop,.dp-pop');return{pop:!!pop,dp:!!document.querySelector('.dp'),remind:!!document.querySelector('#dpRemind'),chip:!!document.querySelector('#editor .cc-date')};})()`);
ok('T5 日期提醒自动弹窗', t5 && t5.dp && t5.remind && t5.chip, JSON.stringify(t5));
await ev(`closeChipPop&&closeChipPop()`);

// T6 高亮块切换图标
await ev(`(${reset})`);
await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='';initAllBlocks(ed);const c=blockCallout('tip');insertBlock(c,{});return 1;})()`);
await sleep(250);
const t6 = await ev(`(()=>{const em=document.querySelector('#editor .callout .c-emoji');if(!em)return{em:false};em.click();const box=document.querySelector('.cip');return{em:true,tabs:[...box.querySelectorAll('.cip-tabs button')].map(x=>x.textContent.trim()),grid:box.querySelectorAll('.cip-grid button').length,remove:!!box.querySelector('[data-remove]'),title:em.title};})()`);
const t6b = await ev(`(()=>{const b=[...document.querySelectorAll('.cip-grid button')].find(x=>x.dataset.ico==='🚀');if(b)b.click();const em=document.querySelector('#editor .callout .c-emoji');return{txt:em?em.textContent:'',val:document.querySelector('#editor .callout')?.dataset.emoji};})()`);
ok('T6 高亮块切换图标', t6 && t6.tabs.join('/') === '推荐/表情符号/图标' && t6.grid >= 40 && t6.remove && t6.title === '切换表情' && t6b.val === '🚀', JSON.stringify({ t6, t6b }));

// T7 分栏
await ev(`(${reset})`);
const t7a = await ev(`(()=>{const ed=document.querySelector('#editor');openSlash();renderSlash('分栏');const items=[...document.querySelectorAll('#slash [data-cmd]')].map(x=>x.dataset.cmd);closeSlash();return{items,hasCmd:!!CMD.columns};})()`);
await ev(`(()=>{openColumnsMenu();return 1;})()`);
await sleep(200);
const t7b = await ev(`(()=>{const p=[...document.querySelectorAll('.col-pick')];return{picks:p.map(x=>x.dataset.n),bars:p[0]?p[0].querySelectorAll('.col-pick-g i.on').length:0};})()`);
await ev(`(()=>{document.querySelector('.col-pick[data-n="3"]').click();return 1;})()`);
await sleep(300);
const t7c = await ev(`(()=>{const el=document.querySelector('#editor .col-blk');if(!el)return{el:false};return{el:true,cols:el.dataset.cols,colCount:el.querySelectorAll('.col-col').length,sep:el.querySelectorAll('.col-sep').length,weights:el.dataset.weights,badges:[...el.querySelectorAll('.col-badge')].map(x=>x.textContent)};})()`);
const t7d = await ev(`(()=>{const el=document.querySelector('#editor .col-blk');const sep=el.querySelector('.col-sep');const r=sep.getBoundingClientRect();
sep.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:r.left+5,clientY:r.top+20,pointerId:1}));
sep.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:r.left+95,clientY:r.top+20,pointerId:1}));
sep.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:r.left+95,clientY:r.top+20,pointerId:1}));
return{weights:el.dataset.weights,badges:[...el.querySelectorAll('.col-badge')].map(x=>x.textContent)};})()`);
const t7e = await ev(`(()=>{const el=document.querySelector('#editor .col-blk');const col=el.querySelector('.col-col');const r=document.createRange();r.selectNodeContents(col.querySelector('p'));r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);col.focus&&col.focus();
const before=col.querySelectorAll('.callout').length;insertBlock(blockCallout('tip'));return{inCol:!!col.querySelector('.callout'),outside:document.querySelectorAll('#editor > .callout').length,before};})()`);
ok('T7 分栏 2-5 栏/拖动/栏内组件', t7a.items.includes('columns') && t7a.hasCmd && t7b.picks.join(',') === '2,3,4,5' && t7b.bars === 2 && t7c.el && t7c.cols === '3' && t7c.colCount === 3 && t7c.sep === 2 && t7d.weights !== t7c.weights && t7e.inCol && t7e.outside === 0, JSON.stringify({ t7a, t7b, t7c, t7d, t7e }));

// T8 斜杠关键字一次性激活
await ev(`(${reset})`);
await insertText('/rq');
await sleep(350);
const t8 = await ev(`(()=>({open:slashState.open,show:document.querySelector('#slash').classList.contains('show'),q:slashState.query,items:[...document.querySelectorAll('#slash [data-cmd]')].map(x=>x.dataset.cmd),txt:document.querySelector('#editor').textContent}))()`);
await ev(`closeSlash()`);
await ev(`(${reset})`);
await insertText('/分栏');
await sleep(350);
const t8b = await ev(`(()=>({open:slashState.open,q:slashState.query,items:[...document.querySelectorAll('#slash [data-cmd]')].map(x=>x.dataset.cmd)}))()`);
ok('T8 /关键字直接激活面板', t8 && t8.open && t8.q === 'rq' && t8.items.join(',') === 'date' && t8b.open && t8b.items.includes('columns'), JSON.stringify({ t8, t8b }));

// T9 浮动工具栏调整
await ev(`(${reset})`);
const t9 = await ev(`(()=>{const b=document.querySelector('#bubble');const bs=[...b.querySelectorAll('button')].map(x=>({k:x.dataset.b,i:x.dataset.b==='size'?1:0}));const keys=bs.map(x=>x.k);
const color=b.querySelector('[data-b="color-apply"] .b-color-a'),hi=b.querySelector('[data-b="highlight-apply"] svg.ic');
const split=b.querySelectorAll('.b-split').length;
return{keys,ci:color?color.textContent:'',hi:hi?(hi.querySelector('path[fill]')?.getAttribute('fill')||''):'',sw:hi?getComputedStyle(hi).strokeWidth:'',split,carets:b.querySelectorAll('.b-split .b-caret').length};})()`);
ok('T9 浮动条去前后退/字号前置/颜色A字形与高亮局部上色', t9 && !t9.keys.includes('undo') && !t9.keys.includes('redo') && t9.keys.indexOf('size') < t9.keys.indexOf('block') && t9.ci === 'A' && /^#[0-9A-Fa-f]{6}$/.test(t9.hi) && parseFloat(t9.sw) === 1.7 && t9.split === 2 && t9.carets === 2, JSON.stringify(t9));

// T10 块手柄 H2 类型识别（嵌套在容器内）
await ev(`(${reset})`);
const pt = await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<div class="col-blk" contenteditable="false"><div class="col-col" contenteditable="true"><h2>嵌套标题二</h2></div></div>';initAllBlocks(ed);const h=ed.querySelector('h2');const r=h.getBoundingClientRect();return{x:Math.round(r.left+30),y:Math.round(r.top+r.height/2)};})()`);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y, button: 'none' });
await sleep(350);
const t10 = await ev(`(()=>{const ty=document.querySelector('#bhType');return{html:ty.innerHTML,title:ty.title};})()`);
ok('T10 嵌套 H2 块手柄类型', t10 && t10.html === 'H2', JSON.stringify(t10));

// T11 版本
const t11 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',v38:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T11 版本 V4.5.30', t11 && t11.v === 'V4.5.30' && t11.v38, JSON.stringify(t11));

// T12 常驻工具栏加大一号并加粗
const t12 = await ev(`(()=>{const b=document.querySelector('#dfInner [data-f="bold"]');const svg=b?b.querySelector('svg'):null;
const cs=b?getComputedStyle(b):null;const ss=svg?getComputedStyle(svg):null;
return{w:cs?Math.round(parseFloat(cs.width)):0,h:cs?Math.round(parseFloat(cs.height)):0,iw:ss?Math.round(parseFloat(ss.width)):0,sw:ss?parseFloat(ss.strokeWidth):0};})()`);
ok('T12 常驻工具栏加大加粗', t12 && t12.w >= 30 && t12.h >= 30 && t12.iw >= 18 && t12.sw >= 1.6, JSON.stringify(t12));

// T13 分栏百分比仅 hover 显示
await ev(`(${reset})`);
await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='';initAllBlocks(ed);const c=blockColumns(2);ed.appendChild(c);initColumns(c);return 1;})()`);
await sleep(250);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4, button: 'none' });
await sleep(260);
const t13a = await ev(`(()=>{const b=document.querySelector('#editor .col-blk .col-badge');return{idle:b?parseFloat(getComputedStyle(b).opacity):-1};})()`);
await ev(`(()=>{document.querySelector('#editor .col-blk').classList.add('col-dragging');return 1;})()`);
await sleep(260);
const t13b = await ev(`(()=>{const b=document.querySelector('#editor .col-blk .col-badge');const v=b?parseFloat(getComputedStyle(b).opacity):-1;document.querySelector('#editor .col-blk').classList.remove('col-dragging');return{act:v};})()`);
ok('T13 分栏百分比仅移入显示', t13a && t13a.idle === 0 && t13b && t13b.act > 0.5, JSON.stringify({ ...t13a, ...t13b }));

// T14 emoji 分类预置
const t14 = await ev(`(()=>{const groups=EMOJI_GROUPS.map(g=>g.name);const total=EMOJI_GROUPS.reduce((a,g)=>a+g.list.length,0);
const em=document.querySelector('#editor .callout .c-emoji');
return{groups:groups.length,total,first:groups[0],hasZh:groups.includes('旗帜'),rec:CALLOUT_EMOJI.length,fam:EMOJI_GROUPS[10].list.includes('🇨🇳')};})()`);
ok('T14 emoji 分类预置', t14 && t14.groups >= 10 && t14.total >= 400 && t14.rec >= 50 && t14.fam, JSON.stringify(t14));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 3).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
