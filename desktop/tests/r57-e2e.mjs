import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9057;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9658;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r57e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 900) : '')); };

// T1 思维笔记：左撤销/重做 + 右大纲/分屏/脑图 + 全屏
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newMindNote(null);await wait(1500);
const inner=document.querySelector('#dfInner');
const txt=inner.textContent;
const btns=[...inner.querySelectorAll('button')].filter(b=>!b.closest('.df-mode-seg'));
const left=[btns[0]?.dataset.sel||'',btns[1]?.dataset.sel||''];
const seg=[...inner.querySelectorAll('.df-mode-seg [data-view]')].map(x=>x.dataset.view);
const full=inner.querySelector('[data-mode-full]');
const segRight=inner.querySelector('.df-mode-seg').getBoundingClientRect().right;
const grow=inner.querySelector('.df-mode-grow');
const growW=grow?grow.getBoundingClientRect().width:0;
const label=inner.querySelector('.df-mode-label');
const h=document.querySelector('#mindnote').getBoundingClientRect().height;
full.click();await wait(120);
const on=document.querySelector('#docWrap').classList.contains('mode-full');
const hFull=document.querySelector('#mindnote').getBoundingClientRect().height;
document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await wait(120);
const off=!document.querySelector('#docWrap').classList.contains('mode-full');
return{noLabel:!label,noText:!txt.includes('思维笔记'),left,seg,hasFull:!!full,growW,segRight,h,on,hFull,off};})()`);
ok('T1 思维笔记工具条与全屏', t1 && t1.noLabel && t1.noText && t1.left[0] === '#btnUndo' && t1.left[1] === '#btnRedo' && t1.seg.join(',') === 'outline,split,map' && t1.hasFull && t1.growW > 100 && t1.on && t1.off && t1.hFull > t1.h, JSON.stringify(t1));

// T2 画板：左撤销/重做 + 右导出下拉 + 全屏
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newBoardDoc(null);await wait(2600);
const inner=document.querySelector('#dfInner');
const txt=inner.textContent;
const exp=inner.querySelector('.df-export');
exp.click();await wait(120);
const menu=inner.querySelector('.df-export-menu');
const items=[...menu.querySelectorAll('button')].map(b=>b.dataset.exp);
const openState=!menu.hidden&&getComputedStyle(menu).display!=='none';
const label=inner.querySelector('.df-mode-label');
const full=inner.querySelector('[data-mode-full]');
const h=document.querySelector('#boardDoc').getBoundingClientRect().height;
full.click();await wait(150);
const on=document.querySelector('#docWrap').classList.contains('mode-full');
const hFull=document.querySelector('#boardDoc').getBoundingClientRect().height;
toggleModeFull(false);await wait(120);
const off=!document.querySelector('#docWrap').classList.contains('mode-full');
// 菜单项存在性 + DB 导出 API 暴露
const w=document.querySelector('#boardDoc iframe').contentWindow;
const api=!!(w.DB&&w.DB.ui&&typeof w.DB.ui.exportPNG==='function'&&typeof w.DB.ui.importJSON==='function');
return{noLabel:!label,noText:!txt.includes('画板'),openState,items,api,h,on,hFull,off,
 expWidth:exp.getBoundingClientRect().width};})()`);
ok('T2 画板工具条与导出菜单', t2 && t2.noLabel && t2.noText && t2.openState && t2.items.join(',') === 'png2,png1,svg,jsonout,jsonin,save' && t2.api && t2.on && t2.off && t2.hFull > t2.h && t2.expWidth > 40, JSON.stringify(t2));

// T3 收起态窄栏不再有画板 / 思维笔记按钮
const t3 = await ev(`(()=>{const rail=document.querySelector('#miniRail');
const acts=[...rail.querySelectorAll('[data-mr]')].map(x=>x.dataset.mr);
state.settings.boardOn=true;state.settings.mindnoteOn=true;renderSidebar();
const acts2=[...rail.querySelectorAll('[data-mr]')].map(x=>x.dataset.mr);
return{acts,hasBoard:acts2.includes('board'),hasMind:acts2.includes('mindnote'),hiddenBoard:!!rail.querySelector('[data-mr="board"]')};})()`);
ok('T3 窄栏移除画板/思维笔记', t3 && t3.hasBoard === false && t3.hasMind === false && t3.hiddenBoard === false, JSON.stringify(t3));

// T4 日程：右侧正常加载（编辑区让位 + 滚动归零 + 面板有内容）
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(400);
const ed=document.querySelector('#editor');ed.innerHTML='<p>'+('很长的一段正文<br>'.repeat(60))+'</p>';
document.querySelector('#docWrap').scrollTop=99999;await wait(100);
const scrolled=document.querySelector('#docWrap').scrollTop;
state.view='schedule';renderSidebar();await wait(300);
const wrap=document.querySelector('#docWrap'),pane=document.querySelector('#schedulePane');
const inner=document.querySelector('#docWrap .doc-inner'),fmt=document.querySelector('#docFmt');
return{scrolled,scrollTop:wrap.scrollTop,paneHidden:pane.hidden,
 innerDisplay:getComputedStyle(inner).display,fmtDisplay:getComputedStyle(fmt).display,
 hasMain:!!pane.querySelector('.sc-main'),txt:pane.textContent.slice(0,40),
 paneTop:pane.getBoundingClientRect().top,wrapTop:wrap.getBoundingClientRect().top,
 again:(()=>{renderSidebar();return document.querySelector('#docWrap').scrollTop;})()};})()`);
ok('T4 日程右侧正常加载', t4 && t4.scrolled > 0 && t4.scrollTop === 0 && t4.paneHidden === false && t4.innerDisplay === 'none' && t4.fmtDisplay === 'none' && t4.hasMain && Math.abs(t4.paneTop - t4.wrapTop) < 24, JSON.stringify(t4));

// T5 设置：备份与版本并入数据占用
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(280);
const nav=[...document.querySelectorAll('.set-nav-item')].map(x=>x.textContent.trim());
const secs=[...document.querySelectorAll('.set-body .set-sec')];
const du=secs.find(s=>s.textContent.includes('数据占用'));
const ids=du?[...du.querySelectorAll('[id]')].map(x=>x.id):[];
const order=(()=>{if(!du)return -1;const rows=[...du.querySelectorAll('.set-row')];
 return rows.findIndex(r=>r.querySelector('#wipe'));})();
const bkRow=(()=>{if(!du)return -1;const rows=[...du.querySelectorAll('.set-row')];
 return rows.findIndex(r=>r.querySelector('#bkInterval'));})();
const n=secs.length;closeModal();
return{nav,secs:n,ids,order,bkRow,hasOld:nav.includes('备份与版本'),hasDU:nav.includes('数据占用')};})()`);
ok('T5 备份与版本并入数据占用', t5 && t5.hasDU && !t5.hasOld && t5.ids.includes('bkInterval') && t5.ids.includes('revKeep') && t5.ids.includes('bkNow') && t5.bkRow >= 0 && t5.bkRow < t5.order, JSON.stringify(t5));

// T6 目录树三类文档图标可区分
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.view='all';renderSidebar();await wait(120);
newDoc(null);await wait(260);const id1=activeDocId;
newMindNote(null);await wait(600);const id2=activeDocId;
newBoardDoc(null);await wait(900);const id3=activeDocId;renderSidebar();await wait(200);
const row=id=>document.querySelector('#sbList .doc-item[data-id="'+id+'"]');
const ic=id=>{const el=row(id)?row(id).querySelector('.dicon'):null;return el?{cls:el.className,svg:el.innerHTML,color:getComputedStyle(el).color}:null;};
const a=ic(id1),b=ic(id2),c=ic(id3);
return{plain:a,mind:b,board:c,id1,id2,id3};})()`);
ok('T6 目录树类型图标', t6 && t6.plain && t6.mind && t6.board && t6.plain.cls === 'dicon' && t6.mind.cls === 'dicon mind' && t6.board.cls === 'dicon board' && t6.mind.svg !== t6.plain.svg && t6.board.svg !== t6.plain.svg && t6.mind.svg !== t6.board.svg && t6.mind.color !== t6.plain.color && t6.board.color !== t6.plain.color, JSON.stringify({ cls: [t6.plain && t6.plain.cls, t6.mind && t6.mind.cls, t6.board && t6.board.cls], colors: [t6.plain && t6.plain.color, t6.mind && t6.mind.color, t6.board && t6.board.color] }));

// T7 版本 V4.5.30
const t7 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',has:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T7 版本 V4.5.30', t7 && t7.v === 'V4.5.30' && t7.has, JSON.stringify(t7));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
