import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9074;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9701;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r74e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 460) : '')); };

// 准备：一名无部门 / 一名占位部门 / 一名真实部门 + 两条日程
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.people=['无部门同事','有部门同事','占位部门同事'];
state.peopleInfo={'无部门同事':{dept:''},'有部门同事':{dept:'示例产品组'},'占位部门同事':{dept:'未设置部门'}};
state.events=[{id:'e1',title:'需求评审',start:'2026-12-15T10:00'},{id:'e2',title:'周会',start:'2026-12-14T16:30'}];
newDoc(null);await w(420);openWikiPicker();await w(300);})()`);

// T1 人员单行：无副标题行，真实部门内联在姓名后，占位「未设置部门」不展示
const t1 = await ev(`(()=>{const box=document.querySelector('#wikiBox');
const items=[...box.querySelectorAll('#wkPeople .wk-item')];
const by=n=>items.find(x=>x.dataset.name===n);
const a=by('无部门同事'),b=by('有部门同事'),c=by('占位部门同事');
const deptOf=el=>{const d=el&&el.querySelector('.wk-dept');return d?d.textContent.trim():''};
return{count:items.length,
  allOneLine:items.every(x=>x.classList.contains('wk-one-line')),
  anySub:items.some(x=>x.querySelector('.wk-sub')),
  deptB:deptOf(b),deptA:deptOf(a),deptC:deptOf(c),
  deptInName:!!(b&&b.querySelector('.wk-t .wk-dept')),
  heights:items.map(x=>Math.round(x.getBoundingClientRect().height)),
  noPlaceholder:!box.innerText.includes('未设置部门')};})()`);
ok('T1 人员单行/部门内联/隐藏未设置部门',
  t1 && t1.count === 3 && t1.allOneLine && !t1.anySub &&
  t1.deptB === '示例产品组' && t1.deptA === '' && t1.deptC === '' &&
  t1.deptInName && t1.noPlaceholder &&
  t1.heights.every(h => Math.abs(h - 40) <= 1),
  JSON.stringify(t1));

// T2 日程：时钟图标（圆 + 指针），行高与人员一致
await ev(`document.querySelector('.wk-tab[data-tab="event"]').click()`);
await sleep(260);
const t2 = await ev(`(()=>{const it=document.querySelector('#wkEvents .wk-item');
const svg=it&&it.querySelector('.wk-ev-ic svg');
const evH=it?Math.round(it.getBoundingClientRect().height):0;
document.querySelector('.wk-tab[data-tab="person"]').click();
const p=document.querySelector('#wkPeople .wk-item');
return{circle:!!(svg&&svg.querySelector('circle')),rect:!!(svg&&svg.querySelector('rect')),
  evH,personH:p?Math.round(p.getBoundingClientRect().height):0,
  title:it?it.querySelector('.wk-t').textContent.trim():'',
  sub:it&&it.querySelector('.wk-sub')?it.querySelector('.wk-sub').textContent.trim():''};})()`);
ok('T2 日程用时钟图标且行高一致',
  t2 && t2.circle && !t2.rect && t2.evH > 0 && Math.abs(t2.evH - t2.personH) <= 1 &&
  /需求评审/.test(t2.title) && /12-15/.test(t2.sub),
  JSON.stringify(t2));

// T3 页签内容区高度固定，切换不跳动
const t3 = await ev(`(()=>{const h=()=>Math.round(document.querySelector('.wk-scroll').getBoundingClientRect().height);
const before=h();
document.querySelector('.wk-tab[data-tab="event"]').click();const ev1=h();
document.querySelector('.wk-tab[data-tab="content"]').click();const doc=h();
const all=h();
document.querySelector('.wk-tab[data-tab="person"]').click();const person=h();
return{before,ev:ev1,doc,all,person};})()`);
ok('T3 页签切换弹窗高度一致',
  t3 && [t3.ev, t3.doc, t3.all, t3.person].every(h => Math.abs(h - t3.before) <= 1) && t3.before >= 240,
  JSON.stringify(t3));

// T4 顶部页签：下划线式（无胶囊外框/选中无阴影），选中蓝字 + 短下划线
// 先重开面板，避免前面用例的滚动/焦点状态干扰测量
await ev(`closeModal()`);
await ev(`openWikiPicker()`);
await sleep(300);
const t4 = await ev(`(()=>{const box=document.querySelector('#wikiBox');
const tabs=[...box.querySelectorAll('.wk-tab')];
const on=box.querySelector('.wk-tab.on');
const wrap=box.querySelector('.wk-tabs');
const cw=getComputedStyle(wrap), cs=getComputedStyle(on), after=getComputedStyle(on,'::after');
return{cls:on.className,hover:on.matches(':hover'),wkBlue:cs.getPropertyValue('--wk-blue').trim(),labels:tabs.map(x=>x.textContent.trim()).join('/'),
  heights:tabs.map(x=>Math.round(x.getBoundingClientRect().height)),
  wrapBorderTop:cw.borderTopWidth,wrapBorderBottom:cw.borderBottomWidth,wrapBg:cw.backgroundColor,
  onBg:cs.backgroundColor,onShadow:cs.boxShadow,onColor:cs.color,onWeight:cs.fontWeight,
  afterH:after.height,afterBg:after.backgroundColor,afterContent:after.content};})()`);
ok('T4 页签下划线样式',
  t4 && t4.labels === '人员/文档/日程' &&
  t4.heights.every(h => h === t4.heights[0] && h >= 30) &&
  t4.wrapBorderTop === '0px' && parseFloat(t4.wrapBorderBottom) >= 1 &&
  /rgba\(0, 0, 0, 0\)|transparent/.test(t4.wrapBg) &&
  /rgba\(0, 0, 0, 0\)|transparent/.test(t4.onBg) && t4.onShadow === 'none' &&
  t4.onColor === 'rgb(47, 107, 255)' && parseFloat(t4.afterH) >= 2 &&
  t4.afterContent !== 'none',
  JSON.stringify(t4));
await ev(`closeModal()`);

// T5 侧边栏文件夹三角：收起朝右、展开朝下
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.folders=[{id:'fA',name:'工作台',parentId:null,open:true},{id:'fB',name:'读书笔记',parentId:null,open:false}];
state.openFolders={fA:true,fB:false};
state.docs=[{id:'d1',title:'文档一',folderId:'fA',content:'<p>a</p>',star:false,created:Date.now(),updated:Date.now()},
{id:'d2',title:'文档二',folderId:'fB',content:'<p>b</p>',star:false,created:Date.now(),updated:Date.now()}];
state.active='d1';renderSidebar();await w(380);
const map={};
[...document.querySelectorAll('.folder-row')].forEach(r=>{const c=r.querySelector('.caret');
  map[r.dataset.fid]={open:r.classList.contains('open'),t:c?getComputedStyle(c).transform:''}});
return map;})()`);
const right = m => /matrix\(0,\s*-1,\s*1,\s*0/.test(m || '');
const down = m => /matrix\(1,\s*0,\s*0,\s*1/.test(m || '');
ok('T5 文件夹三角方向', t5 && t5.fA && t5.fB && t5.fA.open && down(t5.fA.t) && !t5.fB.open && right(t5.fB.t), JSON.stringify(t5));

// T6 版本
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T6 版本 V4.5.30', t6 && t6.v === 'V4.5.30', JSON.stringify(t6));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
