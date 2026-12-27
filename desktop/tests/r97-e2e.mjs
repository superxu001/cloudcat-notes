import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9097;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9744;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r97e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 已置顶文档：标题后展示完整图钉图标（与收藏同位置），取消标题前的图钉
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='all';$('#searchInput').value='';
state.folders.push({id:'f_pin2',name:'置顶图标测试',parentId:null});
state.docs.unshift({id:'pi_1',title:'置顶文档A',folderId:'f_pin2',content:'<p>x</p>',created:1000,updated:1000,star:true,tags:[]});
renderSidebar();await w(120);
document.querySelector('#sbList .doc-item[data-id="pi_1"] [data-act="pin"]').click();await w(120);
const row=document.querySelector('#sbList .doc-item[data-id="pi_1"]');
const kids=[...row.children].map(x=>x.className);
const titleIdx=kids.findIndex(c=>c.includes('dtitle'));
const pinIdx=kids.findIndex(c=>c.includes('pin-mark'));
const starIdx=kids.findIndex(c=>c.includes('star'));
const pm=row.querySelector('.pin-mark');
const svg=pm?pm.querySelector('svg'):null;
const paths=svg?[...svg.querySelectorAll('path')].map(p=>p.getAttribute('d')):[];
const hasRect=!!(svg&&svg.querySelector('rect'));
const rowActPin=!!row.querySelector('.row-acts [data-act="pin"]');
const markTag=pm?pm.tagName:'';
const filled=!!(svg&&[...svg.querySelectorAll('path')].some(p=>(p.getAttribute('fill')||'')==='currentColor'));
// 取消置顶后图钉消失，悬停操作区重新出现置顶按钮
row.querySelector('.pin-mark').click();await w(100);
const gone=!document.querySelector('#sbList .doc-item[data-id="pi_1"] .pin-mark');
const afterUnpinActPin=!!document.querySelector('#sbList .doc-item[data-id="pi_1"] .row-acts [data-act="pin"]');
state.docs=state.docs.filter(d=>d.id!=='pi_1');state.folders=state.folders.filter(f=>f.id!=='f_pin2');renderSidebar();
return{kids,titleIdx,pinIdx,starIdx,paths:paths.length,hasViewBox:svg&&svg.getAttribute('viewBox'),rowActPin,markTag,filled,gone,afterUnpinActPin,oldPath:paths.some(d=>d&&d.includes('M9 4h6l-1 5'))};})()`);
ok('T1 已置顶文档在标题后展示实心图钉（收藏同位置，悬停不重复）', t1 && t1.titleIdx >= 0 && t1.pinIdx === t1.titleIdx + 1 && t1.starIdx === t1.pinIdx + 1
  && t1.paths >= 1 && t1.hasViewBox === '0 0 24 24' && !t1.rowActPin && t1.markTag === 'BUTTON' && t1.filled && t1.gone && t1.afterUnpinActPin && !t1.oldPath, JSON.stringify(t1));

// T2 日程中不展示订阅日历入口（仅设置保留入口），保留同步刷新按钮
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='schedule';showSchedulePane(true,'schedule');await w(150);
const pane=document.querySelector('#schedulePane');
const hasLeft=pane.querySelector('#scSub'),hasInfo=pane.querySelector('#scCalInfo'),hasOpen=pane.querySelector('[data-calopen]');
const hasSync=!!pane.querySelector('[data-calsync]');
const txt=pane.textContent||'';
state.view='all';showSchedulePane(false,'all');
openSettings();await w(220);
const mgr=!!document.querySelector('#calSubMgr');
const modalTxt=document.querySelector('#modal').textContent||'';
closeModal();
return{hasLeft:!!hasLeft,hasInfo:!!hasInfo,hasOpen:!!hasOpen,hasSync,txtHasSub:/订阅日历/.test(txt),mgr,modalHasSub:modalTxt.includes('日历订阅')};})()`);
ok('T2 日程不展示订阅日历入口，仅设置保留入口', t2 && !t2.hasLeft && !t2.hasInfo && !t2.hasOpen && t2.hasSync && !t2.txtHasSub && t2.mgr && t2.modalHasSub, JSON.stringify(t2));

// T3 文档大纲 H1–H6 层级徽标变浅（不抢目录文字视觉）
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
ed.innerHTML='<h1>一级标题</h1><h2>二级标题</h2><h3>三级标题</h3><p>正文</p>';
buildOutline();await w(120);
const b=document.querySelector('#outline .oh-badge');
const cs=b?getComputedStyle(b):null;
const rootCs=getComputedStyle(document.documentElement);
return{has:!!b,txt:b?b.textContent:'',opacity:cs?cs.opacity:'',fs:cs?cs.fontSize:'',fw:cs?cs.fontWeight:'',color:cs?cs.color:'',bg:cs?cs.backgroundColor:'',
 brand:rootCs.getPropertyValue('--brand').trim()};})()`);
ok('T3 大纲层级徽标变浅', t3 && t3.has && parseFloat(t3.opacity) <= 0.9 && parseFloat(t3.fs) <= 10 && parseInt(t3.fw, 10) <= 600
  && t3.color !== 'rgb(47, 107, 255)' && t3.color !== 'rgb(0, 185, 107)', JSON.stringify(t3));

// T4 文末反向引用 / 本文引用的文档图标与目录树文档图标一致
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.docs.push({id:'bl_a',title:'引用源文档',content:'<p>见 <a class="wiki-link" data-doc="bl_b">目标文档</a></p>',folderId:null,star:false,tags:[],created:10,updated:10});
state.docs.push({id:'bl_b',title:'目标文档',content:'<p>正文</p>',folderId:null,star:false,tags:[],created:11,updated:11});
openDoc('bl_b',{force:true});await w(300);
renderBacklinks();await w(120);
const ico=document.querySelector('#backlinks .bl-ico');
const svg=ico?ico.querySelector('svg'):null;
const html=svg?svg.outerHTML:'';
const treeHtml=ICON.doc;
const same=html.includes('x=\"4.5\"')&&html.includes('y=\"3.5\"')&&html.includes('width=\"15\"')&&html.includes('height=\"17\"')&&html.includes('M8 8h8M8 12h8M8 16h5');
const okShape=!!(svg&&svg.querySelector('rect')&&[...svg.querySelectorAll('path')].some(p=>(p.getAttribute('d')||'').includes('M8 8h8M8 12h8')));
const rows=document.querySelectorAll('#backlinks .bl-item').length;
state.docs=state.docs.filter(d=>d.id!=='bl_a'&&d.id!=='bl_b');
return{same,okShape,rows,html:html.slice(0,140)};})()`);
ok('T4 引用区文档图标使用目录树同款图标', t4 && t4.same && t4.okShape && t4.rows >= 1, JSON.stringify(t4));

// T6 图片缩放性能：rAF 合帧 / translate3d GPU 合成 / 滚轮无过渡 / will-change
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const img=document.createElement('img');img.src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const fig=document.createElement('div');fig.className='img-blk';fig.appendChild(img);document.body.appendChild(fig);
openImgViewer(fig);await w(120);
const ov=document.querySelector('#imgViewer');const vi=ov.querySelector('img');
const cs=getComputedStyle(vi);
const willChange=cs.willChange||'';
const transBase=cs.transitionDuration;
// 连续滚轮事件：应即时更新（无 is-smooth），transform 使用 translate3d 且走合成层
for(let i=0;i<5;i++){ov.dispatchEvent(new WheelEvent('wheel',{deltaY:-120,bubbles:true,cancelable:true,clientX:600,clientY:400}));}
await w(50);
const tr=vi.style.transform;
const smoothAfterWheel=ov.classList.contains('is-smooth');
const pctAfterWheel=ov.querySelector('.img-viewer-pct').textContent;
// 双击切换有短过渡（is-smooth），结束后自动移除
ov.querySelector('[data-zoom="reset"]').click();await w(40);
vi.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,clientX:600,clientY:400}));
await w(30);
const smoothOnDbl=ov.classList.contains('is-smooth');
await w(230);
const smoothAfterDbl=ov.classList.contains('is-smooth');
document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));await w(60);
fig.remove();
return{willChange,transBase,tr,is3d:tr.indexOf('translate3d(')>=0,smoothAfterWheel,pctAfterWheel,smoothOnDbl,smoothAfterDbl};})()`);
ok('T6 图片缩放性能（rAF + translate3d + 滚轮无过渡 + will-change）', t6 && /transform/.test(t6.willChange) && t6.transBase === '0s'
  && t6.is3d && !t6.smoothAfterWheel && t6.pctAfterWheel !== '100%' && t6.smoothOnDbl && !t6.smoothAfterDbl, JSON.stringify(t6));

// T5 版本 V4.5.30 + 更新日志
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',hasLog:!!(log&&log.textContent.includes('V4.5.30')),appVer:APP_VERSION};})()`);
ok('T5 版本 V4.5.30 + 更新日志', t5 && t5.v === 'V4.5.30' && t5.hasLog && t5.appVer === 'V4.5.30', JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
