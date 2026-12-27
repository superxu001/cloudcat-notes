import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9053;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9645;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r53e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 230) : '')); };

// T1 思维导图画布工具栏 + 缩放 + 全屏
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='';const blk=blockMindmap();ed.appendChild(blk);initMindmap(blk);await wait(120);
const tools=blk.querySelectorAll('.cv-tools button').length;
const top=[...blk.querySelectorAll('.cv-top [data-cv]')].map(x=>x.dataset.cv);
const svg=!!blk.querySelector('.mm-canvas svg');
blk.querySelector('[data-cv="in"]').click();await wait(80);
const zoom=blk.dataset.cvZoom,label=blk.querySelector('[data-cvzoom]').textContent,css=blk.querySelector('.mm-canvas').style.zoom;
blk.querySelector('[data-cv="full"]').click();await wait(80);
const full=blk.classList.contains('cv-full'),btn=blk.querySelector('[data-cv="full"]').textContent;
blk.querySelector('[data-cv="full"]').click();await wait(80);
return{tools,top,svg,zoom,label,css,full,btn,exited:!blk.classList.contains('cv-full')};})()`);
ok('T1 思维导图画布工具栏', t1 && t1.tools >= 5 && t1.top.includes('hand') && t1.top.includes('fit') && t1.top.includes('in') && t1.top.includes('full') && t1.svg && t1.zoom === '110' && t1.label === '110%' && t1.css === '1.1' && t1.full && t1.btn === '×' && t1.exited, JSON.stringify(t1));

// T2 流程图画布工具栏 + 图形面板 + 全屏
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='';const blk=blockFlow();ed.appendChild(blk);initFlow(blk);await wait(120);
const tools=blk.querySelectorAll('.cv-tools button').length;
const top=[...blk.querySelectorAll('.cv-top [data-cv]')].map(x=>x.dataset.cv);
const pop=blk.querySelector('.fc-shapes');const beforePop=pop.hidden;
blk.querySelector('[data-fc="shape"]').click();await wait(80);
const shown=!pop.hidden;const shapes=blk.querySelectorAll('[data-shape]').length;
const data=fcData(blk);blk._sel=data.nodes[0].id;
blk.querySelector('[data-shape="diamond"]').click();await wait(100);
const shape=fcData(blk).nodes[0].shape,popClosed=pop.hidden;
blk.querySelector('[data-cv="full"]').click();await wait(80);
const full=blk.classList.contains('cv-full');
blk.querySelector('[data-cv="full"]').click();await wait(80);
return{tools,top,beforePop,shown,shapes,shape,popClosed,full,exited:!blk.classList.contains('cv-full')};})()`);
ok('T2 流程图工具栏/图形面板/全屏', t2 && t2.tools >= 5 && Array.isArray(t2.top) && t2.top.includes('full') && t2.top.includes('hand') && t2.beforePop && t2.shown && t2.shapes >= 5 && t2.shape === 'diamond' && t2.popClosed && t2.full && t2.exited, JSON.stringify(t2));

// T3 画布开关与插入面板入口（V4.5.30 起用 mindnote/board 开关）
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
openSettings();await wait(220);
const has=[!!document.getElementById('mnSw'),!!document.getElementById('boardSw'),!!document.getElementById('fcSw')];
const checked=[document.getElementById('mnSw')?.checked,document.getElementById('boardSw')?.checked];
document.getElementById('boardSw').click();await wait(120);
const off=state.settings.boardOn;closeModal();await wait(100);
const si=document.getElementById('slash');renderSlash('');await wait(100);
const ids=[...si.querySelectorAll('[data-cmd]')].map(x=>x.dataset.cmd);
state.settings.boardOn=true;renderSlash('');await wait(100);
const ids2=[...si.querySelectorAll('[data-cmd]')].map(x=>x.dataset.cmd);
closeModal();return{has,checked,off,hasCanvas:ids.includes('canvas'),hasCanvas2:ids2.includes('canvas')};})()`);
ok('T3 画布开关与插入面板入口', t3 && t3.has[0] && t3.has[1] && !t3.has[2] && t3.checked[0] && t3.checked[1] && t3.off === false && t3.hasCanvas && t3.hasCanvas2, JSON.stringify(t3));

// T4 思维笔记：mindnote.html iframe 方案
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newMindNote(null);await wait(1200);
const doc=getDoc(activeDocId),box=document.querySelector('#mindnote'),f=box.querySelector('iframe.mn-frame');
let api=false,dataOk=false;
try{const w=f.contentWindow;api=!!(w.MindNote&&w.MindNote.setData);
w.MindNote.setData({title:'我的思维笔记',root:{text:'我的思维笔记',children:[{text:'分支',children:[]}]}});
const d=w.MindNote.getData();dataOk=d.root.children.length===1;}catch(e){}
return{mode:doc.mode,hasFrame:!!f,mnMode:document.querySelector('.doc-inner').classList.contains('mn-mode'),
editorHidden:getComputedStyle(document.querySelector('#editor')).display==='none',api,dataOk};})()`);
ok('T4 思维笔记 iframe 方案', t4 && t4.mode === 'mindnote' && t4.hasFrame && t4.mnMode && t4.editorHidden && t4.api && t4.dataOk, JSON.stringify(t4));

// T5 创建入口：目录树 + 号菜单 / 右键菜单，右上角 + 号仍普通文档
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.navGroups={workspace:true,tags:true,tools:true};renderSidebar();await wait(150);
const fb=document.querySelector('.folder-row');const add=fb?fb.querySelector('[data-fact="addmenu"]'):null;
if(add){add.click();await wait(150);}
const menuTxt=document.querySelector('.ctx-menu')?document.querySelector('.ctx-menu').textContent:'';
document.querySelector('#modalMask').click();await wait(100);
const evt=new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200});
fb.dispatchEvent(evt);await wait(150);
const menu2=document.querySelector('.ctx-menu');
const rightTxt=menu2?menu2.textContent:'';
menu2?menu2.remove():null;
const newBtn=document.querySelector('#btnNewDoc');const fn=newBtn.onclick?newBtn.onclick.toString():'';
return{addMenu:menuTxt.includes('新建思维笔记'),rightMenu:rightTxt.includes('新建思维笔记'),rightHasDoc:rightTxt.includes('在此新建文档'),topNewPlain:fn.includes('newDoc')};})()`);
ok('T5 思维笔记创建入口齐全', t5 && t5.addMenu && t5.rightMenu && t5.rightHasDoc && t5.topNewPlain, JSON.stringify(t5));

// T6 版本
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);
const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',has:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T6 版本 V4.5.30 且日志已记录', t6 && t6.v === 'V4.5.30' && t6.has, JSON.stringify(t6));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
