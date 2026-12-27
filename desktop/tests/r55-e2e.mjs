import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9055;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9649;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r55e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 240) : '')); };

// T1 思维笔记 iframe 方案 + MindNote API
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newMindNote(null);await wait(1400);
const doc=getDoc(activeDocId),box=document.querySelector('#mindnote'),f=box.querySelector('iframe.mn-frame');
let api=false,view='',dataOk=false;
try{const w=f.contentWindow;api=!!(w.MindNote&&typeof w.MindNote.setData==='function'&&typeof w.MindNote.getMarkdown==='function');
if(api){w.MindNote.setData({title:'测试脑图',root:{text:'测试脑图',children:[{text:'分支A',children:[]}]}});w.MindNote.setView('split');
const d=w.MindNote.getData();dataOk=d&&d.title==='测试脑图'&&d.root.children.length===1;view=d?w.MindNote.getMarkdown().slice(0,2):'';}}catch(e){view=e.message}
return{mode:doc.mode,hasFrame:!!f,src:f?f.getAttribute('src'):'',api,dataOk,view,hidden:box.hidden};})()`);
ok('T1 思维笔记 iframe + MindNote API', t1 && t1.mode === 'mindnote' && t1.hasFrame && t1.src === 'mindnote.html?embed=1' && t1.api && t1.dataOk && !t1.hidden, JSON.stringify(t1));

// T2 画板文档 iframe + DB API
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newBoardDoc(null);await wait(1600);
const doc=getDoc(activeDocId),box=document.querySelector('#boardDoc'),f=box.querySelector('iframe.board-frame');
let api=false,dataOk=false;
try{const w=f.contentWindow;api=!!(w.DB&&typeof w.DB.importData==='function'&&typeof w.DB.exportData==='function');
if(api){w.DB.importData({title:'测试画板',nodes:[],edges:[],settings:{},view:{x:0,y:0,zoom:1}});
const d=w.DB.exportData();dataOk=d&&d.title==='测试画板';}}catch(e){}
return{mode:doc.mode,hasFrame:!!f,src:f?f.getAttribute('src'):'',api,dataOk,hidden:box.hidden,boardData:!!doc.boardData};})()`);
ok('T2 画板文档 iframe + DB API', t2 && t2.mode === 'board' && t2.hasFrame && t2.src.indexOf('board/index.html') === 0 && t2.api && t2.dataOk && !t2.hidden && t2.boardData, JSON.stringify(t2));

// T3 插入面板：去掉导图/流程/画板入口，画布块仍可程序化创建
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const cmds=Object.keys(CMD);
const slash=document.querySelector('#slash');renderSlash('');await wait(120);
const ids=[...slash.querySelectorAll('[data-cmd]')].map(x=>x.dataset.cmd);
const hasCanvas=ids.includes('canvas');
const blk=blockCanvas({title:'我的画板',nodes:[{id:'n1',x:10,y:10,w:100,h:40,text:'开始'}],edges:[]});
const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blk);initCanvas(blk);await wait(100);
return{noMM:!cmds.includes('mindmap'),noFC:!cmds.includes('flowchart'),hasCanvas,blk:!!blk.querySelector('.cv-body'),
  open:!!blk.querySelector('[data-cvopen]'),sub:blk.querySelector('.cv-sub').textContent,
  comp:COMPLEX_BLOCKS.includes('cv-blk')};})()`);
ok('T3 思维笔记/流程图入口移除且可插入画布块', t3 && t3.noMM && t3.noFC && t3.hasCanvas && t3.blk && t3.open && t3.sub.includes('1 个图元') && t3.comp, JSON.stringify(t3));

// T4 画布编辑弹窗保存嵌入
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const blk=document.querySelector('#editor .cv-blk');blk.querySelector('[data-cvopen]').click();await wait(1400);
const modal=document.querySelector('#modal');const f=modal.querySelector('iframe.cv-board-frame');
const hasFrame=!!f,hasSave=!!modal.querySelector('[data-ok]');
modal.querySelector('[data-ok]').click();await wait(250);
let saved={};try{saved=JSON.parse(blk.dataset.board)}catch(e){}
return{hasFrame,hasSave,closed:!document.querySelector('#modalMask').classList.contains('show'),title:saved.title||'',nodes:(saved.nodes||[]).length};})()`);
ok('T4 画布编辑保存嵌入', t4 && t4.hasFrame && t4.hasSave && t4.closed && typeof t4.title === 'string' && t4.nodes === 1, JSON.stringify(t4));

// T5 设置开关：思维笔记/画板默认开，流程图开关已移除
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
openSettings();await wait(240);
const has=[!!document.getElementById('mnSw'),!!document.getElementById('boardSw'),!!document.getElementById('fcSw')];
const checked=[document.getElementById('mnSw')?.checked,document.getElementById('boardSw')?.checked];
const labels=[...document.querySelectorAll('.set-nav-item')].map(x=>x.textContent.trim());
closeModal();
state.settings.boardOn=false;state.settings.navGroups={workspace:true,tags:true,tools:true};renderSidebar();await wait(150);
const fb=document.querySelector('.folder-row');fb.querySelector('[data-fact="addmenu"]').click();await wait(150);
const menu=document.querySelector('.ctx-menu')?.textContent||'';
document.querySelector('#modalMask').click();
return{has,checked,has功能:labels.includes('功能'),noBoardInMenu:!menu.includes('新建画板'),hasMindInMenu:menu.includes('新建思维笔记')};})()`);
ok('T5 开关默认开且画板入口受控', t5 && t5.has[0] && t5.has[1] && !t5.has[2] && t5.checked[0] && t5.checked[1] && t5.has功能 && t5.noBoardInMenu && t5.hasMindInMenu, JSON.stringify(t5));

// T6 附件按钮 hover 统一浅蓝
const t6 = await ev(`(()=>{const css=[...document.styleSheets].flatMap(s=>{try{return[...s.cssRules].map(r=>r.cssText)}catch(e){return[]}}).join('\\n');
const key='.file-blk .f-act:hover';
const pos=css.indexOf(key);
const body=pos>=0?css.slice(pos,css.indexOf('}',pos)):'';
return{rule:body,blue:body.indexOf('51, 112, 255')>=0||body.indexOf('51,112,255')>=0,
noUnderline:body.indexOf('text-decoration: none')>=0||body.indexOf('text-decoration:none')>=0,
noHoverBg:css.indexOf(key+'{background:var(--bg-hover)')<0};})()`);
ok('T6 附件按钮 hover 统一', t6 && t6.blue && t6.noUnderline && t6.noHoverBg, JSON.stringify(t6));

// T8 提示块图标选择器
const t8 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='';
const blk=blockCallout('tip');ed.appendChild(blk);initCallout(blk);await wait(100);
const hasSym=!!document.getElementById('i-callout');
const badge=blockTypeBadge(blk);const badgeOk=badge.html.includes('#i-callout');
blk.querySelector('.c-emoji').click();await wait(180);
const modal=document.querySelector('#modal');
const tabs=modal.querySelectorAll('[data-tab]').length;const grid=modal.querySelectorAll('.cip-grid button').length;
const star=modal.querySelector('[data-ico="⭐"]');if(star)star.click();
modal.querySelector('[data-ok]').click();await wait(150);
const emoji=blk.querySelector('.c-emoji').textContent.trim();const saved=blk.dataset.emoji;
blk.querySelector('.c-emoji').click();await wait(180);
const m2=document.querySelector('#modal');m2.querySelector('[data-tab="preset"]').click();await wait(120);
const presets=m2.querySelectorAll('[data-shape],.cip-grid button[data-ico^="b-"]').length;
const tag=m2.querySelector('[data-ico="b-tag"]');if(tag)tag.click();
m2.querySelector('[data-ok]').click();await wait(150);
const svg=blk.querySelector('.c-emoji svg use');
return{hasSym,badgeOk,tabs,grid,emoji,saved,presets,use:svg?svg.getAttribute('href'):''};})()`);
ok('T8 提示块图标选择器', t8 && t8.hasSym && t8.badgeOk && t8.tabs === 2 && t8.grid >= 20 && t8.emoji === '⭐' && t8.saved === '⭐' && t8.presets >= 8 && t8.use === '#b-tag', JSON.stringify(t8));

// T7 版本
const t7 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);
const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',has:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T7 版本 V4.5.30 且日志已记录', t7 && t7.v === 'V4.5.30' && t7.has, JSON.stringify(t7));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
