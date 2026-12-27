import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9115;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9766;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r115e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 620) : '')); };

// T1 新增画板使用新版 CloudCat V3.9-R3 画板（?embed=1 → DB.studio / .studio / embedded 宿主模式）
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));state.settings.boardScheme='legacy';persist();newBoardDoc(null);await wait(1800);
const doc=getDoc(activeDocId),box=document.querySelector('#boardDoc'),f=box.querySelector('iframe.board-frame'),w=f.contentWindow,d=f.contentDocument;
const cs=d?getComputedStyle(d.querySelector('.appbar')):null;
return{src:f.getAttribute('src'),mode:doc.mode,studio:!!(w.DB&&w.DB.studio),embedded:!!(w.DB&&w.DB.embedded),htmlStudio:d.documentElement.classList.contains('studio'),
  tbTpl:!!d.querySelector('[data-action="templates"]'),hasLoadTpl:!!(w.DB&&w.DB.ui&&typeof w.DB.ui.loadTemplate==='function'),
  hasNewFromTpl:typeof w.DB.newFromTemplate==='function',scale:w.DB&&w.DB.state.view?w.DB.state.view.scale:null,
  barDisplay:cs?cs.display:'',view:doc.boardData&&doc.boardData.view};})()`);
ok('T1 新增画板加载新版画板（embed 宿主模式 studio/embedded/templates）',
  t1 && t1.mode === 'board' && t1.src === 'board/index.html?embed=1' && t1.studio && t1.embedded && t1.htmlStudio
  && t1.tbTpl && t1.hasLoadTpl && t1.hasNewFromTpl && t1.scale === 1 && t1.barDisplay === 'none'
  && t1.view && t1.view.scale === 1, JSON.stringify(t1));

// T2 旧画板数据兼容：v.view={x,y,zoom} → 导入后 scale 正确，节点/连线不丢
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#boardDoc iframe.board-frame'),w=f.contentWindow;await wait(300);
w.DB.importData({title:'旧画板',nodes:[{id:'n1',x:10,y:20,w:120,h:48,kind:'rect',text:'旧节点'}],edges:[],settings:{},view:{x:12,y:34,zoom:1.5}});
await wait(200);const d=w.DB.exportData();
return{title:d.title,nodes:d.nodes.length,edge:d.edges.length,view:d.view,scale:w.DB.state.view.scale,hasStudioUi:!!f.contentDocument.querySelector('.toolbar [data-action="templates"]')};})()`);
ok('T2 旧画板数据兼容：zoom 归一化为 scale，节点保留',
  t2 && t2.title === '旧画板' && t2.nodes === 1 && t2.edge === 0 && t2.view && t2.view.scale === 1.5 && t2.scale === 1.5 && t2.hasStudioUi, JSON.stringify(t2));

// T3 画板模板（flow）通过宿主 newBoardDoc 新建后由新版画板 loadTemplate 载入并同步回文档
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newBoardDoc(null,'flow');await wait(2200);
const doc=getDoc(activeDocId),f=document.querySelector('#boardDoc iframe.board-frame'),w=f.contentWindow;
return{mode:doc.mode,nodes:(doc.boardData.nodes||[]).length,title:doc.title,boardTitle:w.DB.state.doc.title,studio:!!w.DB.studio,
  templateBtn:!!f.contentDocument.querySelector('[data-action="templates"]')};})()`);
ok('T3 画板模板 flow 正常载入并同步到 boardData',
  t3 && t3.mode === 'board' && t3.nodes > 0 && t3.studio && t3.templateBtn && typeof t3.title === 'string' && t3.boardTitle.length > 0, JSON.stringify(t3));

// T4 笔记内嵌画布（非 embed 弹窗）：旧 zoom view 归一化后正常打开、保存不报错不丢节点
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(420);const ed=document.querySelector('#editor');
const blk=blockCanvas({title:'内嵌旧画布',nodes:[{id:'n1',x:10,y:10,w:100,h:40,text:'开始'}],edges:[],settings:{},view:{x:5,y:6,zoom:1.2}});
blk.dataset.board=JSON.stringify({title:'内嵌旧画布',nodes:[{id:'n1',x:10,y:10,w:100,h:40,text:'开始'}],edges:[],settings:{},view:{x:5,y:6,zoom:1.2}});
ed.innerHTML='';ed.appendChild(blk);initCanvas(blk);await wait(100);blk.querySelector('[data-cvopen]').click();await wait(1600);
const modal=document.querySelector('#modal');const f=modal.querySelector('iframe.cv-board-frame');let studio=null,scale=null,viewMode='';
try{studio=f.contentWindow.DB.studio;scale=f.contentWindow.DB.state.view.scale;viewMode=f.contentDocument.documentElement.classList.contains('studio')?'studio':'normal';}catch(e){}
modal.querySelector('[data-ok]').click();await wait(260);
const saved=JSON.parse(blk.dataset.board);
return{studio,viewMode,scale,closed:!document.querySelector('#modalMask').classList.contains('show'),title:saved.title,nodes:saved.nodes.length,savedScale:saved.view&&saved.view.scale};})()`);
ok('T4 内嵌画布全屏编辑器使用 studio 界面并兼容旧 zoom 视图可保存',
  t4 && t4.studio === true && t4.viewMode === 'studio' && t4.scale > 0.2 && t4.closed && t4.title === '内嵌旧画布'
  && t4.nodes === 1 && t4.savedScale === t4.scale, JSON.stringify(t4));

// T5 版本 V4.5.30 + 更新日志
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasItem:!!(log&&log.textContent.includes('画板方案升级'))};})()`);
ok('T5 版本 V4.5.30 + 更新日志', t5 && t5.v === 'V4.5.30' && t5.appVer === 'V4.5.30' && t5.hasLog && t5.hasItem, JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
