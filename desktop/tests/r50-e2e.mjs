import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9050;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9640;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r50e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 220) : '')); };

// T1 收起态不再双提示：CSS 浮层保留、统一 tooltip 不再叠加
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
document.querySelector('.app').classList.add('collapsed');await wait(150);
const b=document.querySelector('#miniRail .mr-btn[data-mr="tags"]');
b.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));await wait(120);
const tip=document.querySelector('#tipLayer');
const cssTip=getComputedStyle(b,'::after').content;
return{dataTip:b.dataset.tip,cssTip,tipShown:tip?tip.classList.contains('show'):false,
tipText:tip?tip.textContent:'',railBtns:document.querySelectorAll('#miniRail .mr-btn[data-tip]').length};})()`);
ok('T1 收起态只保留一个提示', t1 && t1.dataTip === '标签' && t1.cssTip.includes('标签') && !t1.tipShown && t1.railBtns >= 8, JSON.stringify(t1));

// T2 栏目点击收起/再点展开、chevron 悬停才出现、+管理已移除
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
document.querySelector('.app').classList.remove('collapsed');await wait(120);
const g=document.querySelector('.nav-group[data-group="workspace"]');const hd=g.querySelector('.nav-group-hd');
const tg=hd.querySelector('.ng-toggle');
const before={collapsed:g.classList.contains('collapsed'),opacity:getComputedStyle(tg).opacity,
  arrow:getComputedStyle(hd.querySelector('.ng-arrow')).display,
  manage:!!document.getElementById('btnTagManage'),toggles:document.querySelectorAll('.ng-toggle').length};
hd.click();await wait(150);
const mid={collapsed:g.classList.contains('collapsed'),body:getComputedStyle(g.querySelector('.nav-group-body')).display,
  saved:state.settings.navGroups&&state.settings.navGroups.workspace,aria:tg.getAttribute('aria-label'),
  rotate:getComputedStyle(tg.querySelector('svg')).transform};
hd.click();await wait(150);
const after={collapsed:g.classList.contains('collapsed'),saved:state.settings.navGroups.workspace};
state.settings.navGroups={};return{before,mid,after};})()`);
ok('T2 栏目收起/展开 + 悬停 chevron', t2 && t2.before.collapsed === false && t2.before.opacity === '0' && t2.before.arrow === 'none' && !t2.before.manage && t2.before.toggles === 3 && t2.mid.collapsed && t2.mid.body === 'none' && t2.mid.saved === false && t2.mid.aria === '展开栏目' && t2.mid.rotate !== 'none' && !t2.after.collapsed && t2.after.saved === true, JSON.stringify(t2));

// T3 清除筛选横向且默认隐藏（不再竖排常驻）
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.view='tags';state.tagFilter='多级审批';renderSidebar();await wait(200);
const c=document.querySelector('.tag-clear');const sh=document.querySelector('#sbList .sec-head');
const cs=c?getComputedStyle(c):null,hs=sh?getComputedStyle(sh):null;
const snap={exists:!!c,opacity:cs?cs.opacity:'',whiteSpace:cs?cs.whiteSpace:'',dir:hs?hs.flexDirection:'',wrap:hs?hs.flexWrap:''};
const hoverRule=[...document.styleSheets].some(s=>{try{return[...s.cssRules].some(r=>r.selectorText&&r.selectorText.includes('.sec-head:hover .tag-clear'))}catch(e){return false}});
state.tagFilter='';state.view='all';renderSidebar();
return Object.assign(snap,{hoverRule});})()`);
ok('T3 清除筛选横向且默认隐藏', t3 && t3.exists && t3.opacity === '0' && t3.whiteSpace === 'nowrap' && t3.dir === 'row' && t3.wrap === 'nowrap' && t3.hoverRule, JSON.stringify(t3));

// T4 设置里删除历史版本
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.revisions=[{id:'r1',docId:state.docs[0].id,ts:Date.now(),content:'<p>x</p>'},{id:'r2',docId:state.docs[0].id,ts:Date.now()-1000,content:'<p>y</p>'}];
openSettings();await wait(220);
const btn=document.getElementById('revDelete');const has=!!btn;
btn.click();await wait(200);
const confirmShown=document.querySelector('#modalMask').classList.contains('show');
const desc=document.querySelector('#modal p')?document.querySelector('#modal p').textContent:'';
document.querySelector('#modal [data-ok]').click();await wait(250);
const left=state.revisions.length,settingsBack=!!document.getElementById('revDelete');
closeModal();return{has,confirmShown,desc,left,settingsBack};})()`);
ok('T4 设置可删除历史版本', t4 && t4.has && t4.confirmShown && t4.desc.includes('自动存档') && t4.left === 0 && t4.settingsBack, JSON.stringify(t4));

// T5 悬停大纲与顶栏融合（无重阴影/左边框）
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.outlinePinned=false;
let fired=0;$('#outlinePeek').addEventListener('mouseenter',()=>fired++);
$('#outlinePeek').dispatchEvent(new MouseEvent('mouseenter',{bubbles:false}));
const immediate=$('#outline').className;
await wait(120);
const o=document.querySelector('#outline');const cs=getComputedStyle(o);
const top=getComputedStyle(document.querySelector('.topbar'));
const snap={show:o.classList.contains('show'),peek:o.classList.contains('peek'),shadow:cs.boxShadow,
  border:cs.borderLeftColor,bg:cs.backgroundColor,topBg:top.backgroundColor,
  pinned:$('.main').classList.contains('outline-open')};
$('#outline').dispatchEvent(new MouseEvent('mouseleave',{bubbles:false}));await wait(350);
return Object.assign(snap,{fired,immediate,hiddenAfter:!o.classList.contains('show')});})()`);
ok('T5 悬停大纲融合顶栏且可自动收起', t5 && t5.show && t5.peek && (t5.shadow === 'none') && (t5.border === 'rgba(0, 0, 0, 0)' || t5.border === 'transparent') && t5.bg === t5.topBg && !t5.pinned && t5.hiddenAfter, JSON.stringify(t5));

// T6 临时展开 / 固定展开状态机
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const app=document.querySelector('.app'),sb=document.querySelector('.sidebar');
app.classList.add('collapsed');await wait(120);
// 点功能图标 -> 临时展开
document.querySelector('#miniRail .mr-btn[data-mr="notes"]').click();await wait(180);
const temp={collapsed:app.classList.contains('collapsed'),view:state.view};
sb.dispatchEvent(new MouseEvent('mouseleave',{bubbles:false}));await wait(180);
const afterLeave=app.classList.contains('collapsed');
// 点展开按钮 -> 固定展开
document.querySelector('#miniRail .mr-btn[data-mr="expand"]').click();await wait(180);
const fixed={collapsed:app.classList.contains('collapsed')};
sb.dispatchEvent(new MouseEvent('mouseleave',{bubbles:false}));await wait(180);
const stillFixed=!app.classList.contains('collapsed');
// 收起按钮仍可用
document.querySelector('#btnCollapse').click();await wait(120);
return{temp,afterLeave,fixed,stillFixed,collapseWorks:app.classList.contains('collapsed')};})()`);
ok('T6 临时展开移走即收起 / 展开按钮固定', t6 && !t6.temp.collapsed && t6.temp.view === 'notes' && t6.afterLeave && !t6.fixed.collapsed && t6.stillFixed && t6.collapseWorks, JSON.stringify(t6));

// T7 版本
const t7 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);
const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',has:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T7 版本 V4.5.30 且日志已记录', t7 && t7.v === 'V4.5.30' && t7.has, JSON.stringify(t7));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
