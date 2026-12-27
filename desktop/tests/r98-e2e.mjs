import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9098;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9745;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r98e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 置顶/收藏图标：已置顶实心、尺寸与收藏对齐；悬停只给未置顶/未收藏显示操作图标
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='all';$('#searchInput').value='';
state.folders.push({id:'f_st',name:'置顶收藏测试',parentId:null});
state.docs.unshift({id:'st_1',title:'测试文档',folderId:'f_st',content:'<p>x</p>',created:1000,updated:1000,star:false,tags:[]});
renderSidebar();await w(120);
const row=()=>document.querySelector('#sbList .doc-item[data-id="st_1"]');
const acts=()=>[...row().querySelectorAll('.row-acts [data-act]')].map(b=>b.dataset.act);
const r0={acts:acts(),hasPinMark:!!row().querySelector('.pin-mark'),hasStarMark:!!row().querySelector('.star')};
// 点击悬停置顶按钮 → 置顶
row().querySelector('.row-acts [data-act="pin"]').click();await w(100);
const r1={acts:acts(),hasPinMark:!!row().querySelector('.pin-mark'),hasStarMark:!!row().querySelector('.star'),
  pinned:getDoc('st_1').pinned===true,markBtn:row().querySelector('.pin-mark')&&row().querySelector('.pin-mark').tagName==='BUTTON'};
// 点击悬停收藏按钮 → 收藏
row().querySelector('.row-acts [data-act="star"]').click();await w(100);
const r2={acts:acts(),hasPinMark:!!row().querySelector('.pin-mark'),hasStarMark:!!row().querySelector('.star'),
  starred:getDoc('st_1').star===true,starBtn:row().querySelector('.star')&&row().querySelector('.star').tagName==='BUTTON'};
// 尺寸对齐：图钉与星标 svg 均为 15px，图标盒均 20x20
const ps=row().querySelector('.pin-mark svg'),ss=row().querySelector('.star svg');
const pb=row().querySelector('.pin-mark'),sb=row().querySelector('.star');
const cs=getComputedStyle(ps),cs2=getComputedStyle(ss),cb=getComputedStyle(pb),cb2=getComputedStyle(sb);
const align={pw:cs.width,sw:cs2.width,ph:cs.height,sh:cs2.height,bw:cb.width,bh:cb.height,bw2:cb2.width,bh2:cb2.height};
// 实心判断：图钉主体 path fill=currentColor；星标 fill=currentColor
const pinFilled=[...ps.querySelectorAll('path')].some(p=>(p.getAttribute('fill')||'')==='currentColor');
const starFilled=ss.getAttribute('fill')==='currentColor'||[...ss.querySelectorAll('path')].some(p=>(p.getAttribute('fill')||'')==='currentColor');
// 点击已置顶图钉 → 取消置顶；点击已收藏星标 → 取消收藏
row().querySelector('.pin-mark').click();await w(100);
const un1={pinned:getDoc('st_1').pinned===false,acts:acts(),hasPinMark:!!row().querySelector('.pin-mark')};
row().querySelector('.star').click();await w(100);
const un2={starred:getDoc('st_1').star===false,acts:acts(),hasStarMark:!!row().querySelector('.star')};
// 未置顶时悬停操作区应含线框置顶图标（fill=none）
const actPin=row().querySelector('.row-acts [data-act="pin"]');
const actPinSvg=actPin?actPin.querySelector('svg'):null;
const outline=!!(actPinSvg&&(actPinSvg.getAttribute('fill')||'')==='none');
state.docs=state.docs.filter(d=>d.id!=='st_1');state.folders=state.folders.filter(f=>f.id!=='f_st');renderSidebar();
return{r0,r1,r2,align,pinFilled,starFilled,un1,un2,outline};})()`);
ok('T1 置顶实心/收藏对齐 + 悬停只显示未置顶未收藏的操作按钮', t1 && t1.r0.acts.join(',') === 'pin,star,newunder' && !t1.r0.hasPinMark && !t1.r0.hasStarMark
  && t1.r1.pinned && t1.r1.markBtn && t1.r1.acts.join(',') === 'star,newunder' && !t1.r1.hasStarMark
  && t1.r2.starred && t1.r2.starBtn && t1.r2.acts.join(',') === 'newunder'
  && t1.align.pw === '15px' && t1.align.sw === '15px' && t1.align.ph === '15px' && t1.align.sh === '15px'
  && t1.align.bw === t1.align.bw2 && t1.align.bh === t1.align.bh2
  && t1.pinFilled && t1.starFilled && t1.outline
  && t1.un1.pinned && t1.un1.acts.join(',') === 'pin,newunder' && !t1.un1.hasPinMark
  && t1.un2.starred && t1.un2.acts.join(',') === 'pin,star,newunder' && !t1.un2.hasStarMark, JSON.stringify(t1));

// T2 右键菜单也支持收藏 / 取消收藏
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.docs.unshift({id:'st_2',title:'菜单测试',folderId:null,content:'<p>x</p>',created:1000,updated:1000,star:false,tags:[]});
renderSidebar();await w(100);
const row=document.querySelector('#sbList .doc-item[data-id="st_2"]');
row.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:100,clientY:100}));await w(100);
const items=[...document.querySelectorAll('.ctx-item .ctx-label')].map(x=>x.textContent);
const starItem=[...document.querySelectorAll('.ctx-item')].find(x=>/收藏/.test(x.textContent));
if(starItem) starItem.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}));
if(starItem) starItem.click();await w(120);
const starred=getDoc('st_2').star===true;
state.docs=state.docs.filter(d=>d.id!=='st_2');renderSidebar();
return{items,starred};})()`);
ok('T2 右键菜单支持收藏', t2 && t2.starred && t2.items.includes('收藏'), JSON.stringify(t2));

// T3 版本 V4.5.30 + 更新日志
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',hasLog:!!(log&&log.textContent.includes('V4.5.30')),appVer:APP_VERSION};})()`);
ok('T3 版本 V4.5.30 + 更新日志', t3 && t3.v === 'V4.5.30' && t3.hasLog && t3.appVer === 'V4.5.30', JSON.stringify(t3));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
