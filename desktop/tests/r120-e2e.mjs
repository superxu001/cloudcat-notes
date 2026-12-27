import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9123;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9776;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,950', '--user-data-dir=/tmp/r120e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 800) : '')); };

// T1 设置 → 功能 → 画板方案：默认新版飞书画板，可切换老版并持久化
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const defScheme=boardScheme(), defSetting=state.settings.boardScheme;
openSettings();await wait(260);const root=document.querySelector('#modalMask')||document.body;
const sel=document.querySelector('#boardScheme');const has=!!sel;const val=sel?sel.value:'';
const opts=sel?[...sel.options].map(o=>o.value):[];
if(sel){sel.value='legacy';sel.dispatchEvent(new Event('change',{bubbles:true}));await wait(150);}
const afterLegacy={state:state.settings.boardScheme,saved:JSON.parse(localStorage.getItem('yunmao-v4')||'{}').settings?.boardScheme};
if(sel){sel.value='feishu';sel.dispatchEvent(new Event('change',{bubbles:true}));await wait(150);}
const afterFeishu=state.settings.boardScheme;
closeModal();await wait(80);
return{defScheme,defSetting,has,val,opts,afterLegacy,afterFeishu};})()`);
ok('T1 设置新增「画板方案」：默认新版飞书画板，可切换老版并持久化',
  t1 && t1.defScheme === 'feishu' && t1.defSetting === 'feishu' && t1.has && t1.val === 'feishu'
  && t1.opts.includes('feishu') && t1.opts.includes('legacy') && t1.afterLegacy.state === 'legacy' && t1.afterFeishu === 'feishu', JSON.stringify(t1));

// T2 新建画板文档使用新版飞书画板（embed 隐藏自带标题栏/顶栏），数据保存到 fbData，切老版可兼容转换，切回新版数据保留
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.boardScheme='feishu';persist();
newBoardDoc(null);await wait(1900);
const doc=getDoc(activeDocId),fr=document.querySelector('#boardDoc iframe.board-frame'),w=fr&&fr.contentWindow,d=fr&&fr.contentDocument;
const src=fr?fr.getAttribute('src'):'';const fb=w&&w.FeishuBoard;
const ver=fb?fb.version:null;const hidden={title:d?getComputedStyle(d.querySelector('#titleDock')).display:'?',top:d?getComputedStyle(d.querySelector('#topActions')).display:'?',hint:d?getComputedStyle(d.querySelector('#hintBar')).display:'?'};
const base=fb?fb.getData():null;let seeded=false;
if(fb){base.title=doc.title;base.nodes=[{id:'n1',type:'shape',kind:'rect',x:100,y:100,w:160,h:80,html:'<div style="font-size:14px">新版图形</div>',text:'新版图形',fontSize:14,color:'#1F2329',fill:'#EAF1FF',stroke:'#3370FF',strokeWidth:1.5,dash:'solid',radius:8,align:'center',valign:'middle',bold:false,opacity:1}];fb.loadData(base,{fit:true,pad:60});seeded=true;}
await wait(650);
const savedFb=(doc.fbData&&doc.fbData.nodes||[]).length;const legacyKept=(doc.boardData&&doc.boardData.nodes||[]).length;
// 切老版：自动用 fbData 转成老版图形显示
state.settings.boardScheme='legacy';boardFrameDocId=null;renderBoardDoc();await wait(1800);
const ofr=document.querySelector('#boardDoc iframe.board-frame'),ow=ofr&&ofr.contentWindow;
const oldSrc=ofr?ofr.getAttribute('src'):'';const oldNodes=ow&&ow.DB?ow.DB.state.doc.nodes.length:0;
// 切回新版：fbData 原样还在
state.settings.boardScheme='feishu';boardFrameDocId=null;renderBoardDoc();await wait(1900);
const nfr=document.querySelector('#boardDoc iframe.board-frame'),nw=nfr&&nfr.contentWindow;
const backNodes=nw&&nw.FeishuBoard?nw.FeishuBoard.getData().nodes.length:0;
return{src,ver,hidden,seeded,savedFb,legacyKept,oldSrc,oldNodes,cs:docBoardSchemeCheck(),backNodes};function docBoardSchemeCheck(){return doc?doc.mode:'none';}})()`);
ok('T2 画板文档默认新版飞书画板：embed 隐藏自带栏、改动保存 fbData、切老版兼容显示、切回新版保留',
  t2 && t2.src.startsWith('feishu-board.html?embed=1') && t2.ver && t2.hidden.title === 'none' && t2.hidden.top === 'none' && t2.hidden.hint === 'none'
  && t2.seeded && t2.savedFb === 1 && t2.legacyKept === 0 && t2.oldSrc.startsWith('board/index.html?embed=1') && t2.oldNodes === 1 && t2.backNodes === 1, JSON.stringify(t2));

// T3 老画板数据兼容转换：rect/star/note/text/edge 转成新版 shape/sticky/text/connector，并保留标题与视图
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const old={title:'老画板兼容',nodes:[
 {id:'a',kind:'shape',shape:'roundRect',x:80,y:80,w:160,h:64,text:'开始',fill:'#EAF1FF',stroke:'#3370FF',strokeWidth:1.5,radius:12,fontSize:14,textColor:'#1F2329',fontWeight:600,align:'center'},
 {id:'b',kind:'shape',shape:'diamond',x:340,y:80,w:160,h:90,text:'判断',fill:'#FFF7E6',stroke:'#F5A623',strokeWidth:1.5,radius:8,fontSize:14,textColor:'#1F2329',align:'center'},
 {id:'c',kind:'shape',shape:'star',x:600,y:70,w:110,h:110,text:'',fill:'#FFE9E9',stroke:'#E5484D',strokeWidth:1.5},
 {id:'d',kind:'note',shape:'note',x:80,y:260,w:180,h:150,text:'便签内容',fill:'#FFF6CC',stroke:'#F0D879',strokeWidth:1.5,fontSize:15,textColor:'#5B4A00',align:'left'},
 {id:'e',kind:'text',x:340,y:290,w:180,h:40,text:'独立文字',fontSize:18,textColor:'#333333',align:'left',fontWeight:600}
],edges:[{id:'e1',from:{node:'a',anchor:'r'},to:{node:'b',anchor:'l'},type:'ortho',color:'#3370FF',width:1.5,dashed:false,startArrow:'none',endArrow:'arrow'},{id:'e2',from:{node:'b',anchor:'r'},to:{node:'c',anchor:'l'},type:'straight',color:'#8F959E',width:1.5,dashed:true,startArrow:'none',endArrow:'arrow'}],settings:{grid:'grid',theme:'light',minimap:true},view:{x:10,y:20,scale:1.2}};
const fb=legacyToFeishuBoard(old);
const types=fb.nodes.map(n=>n.type+':'+(n.kind||'')).join(',');
const conn=fb.nodes.filter(n=>n.type==='connector');
// 直接打开一个仅有老数据的画板文档（模拟历史文档），默认新版方案下自动显示老内容
state.settings.boardScheme='feishu';persist();
const now=Date.now();const doc={id:uid('d'),title:'历史画板',mode:'board',boardData:old,content:'<p><br></p>',folderId:null,star:false,tags:[],created:now,updated:now};
state.docs.unshift(doc);persist();openDoc(doc.id,{force:true});await wait(2000);
const fr=document.querySelector('#boardDoc iframe.board-frame'),w=fr&&fr.contentWindow,fbApi=w&&w.FeishuBoard;
const shown=fbApi?fbApi.getData():{nodes:[]};
return{fbFlag:fb.__feishuBoard===1,count:fb.nodes.length,types,conns:conn.length,lineShapes:conn.map(c=>c.lineShape),dash:conn.map(c=>c.lineStyle),
 grid:fb.settings.grid,view:fb.view,title:shown.title,nodes:shown.nodes.length,shownKinds:shown.nodes.filter(n=>n.type==='shape').map(n=>n.kind).join(',')};})()`);
ok('T3 老版画板数据自动兼容转换为新版（图形/便签/文字/连线/视图）并在新版正常显示',
  t3 && t3.fbFlag && t3.count === 7 && t3.types.includes('shape:round') && t3.types.includes('shape:diamond') && t3.types.includes('shape:star')
  && t3.types.includes('sticky:') && t3.types.includes('text:') && t3.conns === 2 && t3.lineShapes.join(',') === 'rightAngle,straight' && t3.dash.join(',') === 'solid,dashed'
  && t3.grid === 'grid' && t3.view.x === 10 && t3.view.y === 20 && t3.title === '历史画板' && t3.nodes === 7 && t3.shownKinds.includes('diamond'), JSON.stringify(t3));

// T4 笔记内嵌画布（新版）：默认预览态隐藏所有编辑组件且不可交互；全屏编辑同新建画板一致，保存后同步预览与摘要
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.boardScheme='feishu';persist();
newDoc(null);await wait(350);CMD.canvas.run();await wait(2000);
const ed=document.querySelector('#editor'),blk=ed.querySelector('.cv-blk'),f=blk.querySelector('iframe.cv-inline-frame');
const src=f?f.getAttribute('src'):'';const w=f&&f.contentWindow,d=f&&f.contentDocument,fb=w&&w.FeishuBoard;
const vis=sel=>{const e=d&&d.querySelector(sel);return e?getComputedStyle(e).display:'missing';};
const previewUi={titleDock:vis('#titleDock'),toolbar:vis('#toolbar'),bottom:vis('#bottomDock'),inspector:vis('#inspector'),top:vis('#topActions'),canvasPE:d?getComputedStyle(d.querySelector('#canvas')).pointerEvents:'?'};
const previewOn=fb?!!w.eval('state.preview'):false;
// 打开全屏编辑
blk.querySelector('.cv-body [data-cvopen]').click();await wait(1900);
const modal=document.querySelector('#modal'),mf=modal.querySelector('iframe.cv-board-frame'),mw=mf&&mf.contentWindow,md=mf&&mf.contentDocument,mfb=mw&&mw.FeishuBoard;
const mSrc=mf?mf.getAttribute('src'):'';const mEmbedded=mfb?!!mw.eval('MODE.embed'):false;const mPreview=mfb?!!mw.eval('MODE.preview'):true;
const mToolbar=md?getComputedStyle(md.querySelector('#toolbar')).display:'missing';const mTop=md?getComputedStyle(md.querySelector('#topActions')).display:'?';
// 在画板里新增一个图形并保存退出
if(mfb){const dd=mfb.getData();dd.nodes.push({id:'x1',type:'shape',kind:'diamond',x:420,y:180,w:160,h:90,html:'判断',text:'判断',fontSize:14,color:'#1F2329',fill:'#FFF7E6',stroke:'#F5A623',strokeWidth:1.5,dash:'solid',radius:8,align:'center',valign:'middle',bold:false,opacity:1});mfb.loadData(dd,{fit:true,pad:70});await wait(150);}
modal.querySelector('[data-ok]').click();await wait(900);
const savedFb=JSON.parse(blk.dataset.fbBoard||'{}'),savedOld=JSON.parse(blk.dataset.board||'{}');
const pfb=blk.querySelector('iframe.cv-inline-frame').contentWindow?.FeishuBoard;
const pOut=pfb?pfb.getData():{nodes:[]};
return{src,previewUi,previewOn,mSrc,mEmbedded,mPreview,mToolbar,mTop,closed:!document.querySelector('#modalMask').classList.contains('show'),
 fbNodes:(savedFb.nodes||[]).length,oldNodes:(savedOld.nodes||[]).length,previewNodes:(pOut.nodes||[]).length,sub:blk.querySelector('.cv-sub').textContent};})()`);
ok('T4 笔记内嵌新版画布：预览态隐藏编辑组件，全屏编辑器能力与新建画板一致，保存同步预览',
  t4 && t4.src === 'feishu-board.html?embed=1&preview=1' && t4.previewOn && Object.values(t4.previewUi).slice(0,5).every(v => v === 'none') && t4.previewUi.canvasPE === 'none'
  && t4.mSrc === 'feishu-board.html?embed=1' && t4.mEmbedded && !t4.mPreview && t4.mToolbar !== 'none' && t4.mTop === 'none'
  && t4.closed && t4.fbNodes === 1 && t4.oldNodes === 1 && t4.previewNodes === 1 && t4.sub === '1 个图元 · 0 条连线', JSON.stringify(t4));

// T5 表格单元格最后一个空待办行：点击后光标进入 .todo-text 并可输入，不跑到 td 或上一行
const t5setup = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.boardScheme='feishu';persist();
newDoc(null);await wait(350);
const ed=document.querySelector('#editor');
ed.innerHTML='<div class="table-blk"><table><tbody><tr><td>'+
 '<div class="todo-item" data-level="0"><input type="checkbox" class="todo-box"><div class="todo-text" contenteditable="true">待办一</div></div>'+
 '<div class="todo-item" data-level="0"><input type="checkbox" class="todo-box"><div class="todo-text" contenteditable="true"><br></div></div>'+
 '</td></tr></tbody></table></div>';
try{initTable(ed.querySelector('.table-blk'));}catch(e){}
$$('.todo-item',ed).forEach(initBlock);
await wait(150);
const items=ed.querySelectorAll('.todo-item'),last=items[items.length-1],tx=last.querySelector('.todo-text');
const r=tx.getBoundingClientRect();const x=r.left+Math.max(8,r.width*0.3),y=r.top+r.height/2;
return{x,y,count:items.length,isEmpty:tx.textContent.trim()==='',h:Math.round(r.height)};})()`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(t5setup.x), y: Math.round(t5setup.y), button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(t5setup.x), y: Math.round(t5setup.y), button: 'left', clickCount: 1 });
await sleep(120);
await send('Input.insertText', { text: '末行内容' });
await sleep(180);
const t5 = await ev(`(()=>{const items=document.querySelectorAll('#editor .todo-item'),last=items[items.length-1],tx=last.querySelector('.todo-text');const sel=getSelection();let n=sel.anchorNode;if(n&&n.nodeType===3)n=n.parentNode;
return{count:items.length,lastText:tx.textContent.trim(),firstText:items[0].querySelector('.todo-text').textContent.trim(),inLast:!!n&&tx.contains(n),tdDirect:sel.anchorNode&&sel.anchorNode.nodeType===1&&sel.anchorNode.tagName==='TD'};})()`);
ok('T5 表格最后一个空待办行可点击插入光标并输入（不落到 td / 上一行）',
  t5setup && t5setup.count === 2 && t5setup.isEmpty && t5setup.h >= 20 && t5 && t5.count === 2 && t5.firstText === '待办一' && t5.lastText === '末行内容' && t5.inLast && !t5.tdDirect, JSON.stringify({ t5setup, t5 }));

// T6 飞书画板粘贴占位提示：一键删除（回到前后内容，不残留空块/不新增脏块）
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(350);const ed=document.querySelector('#editor');
// 模拟历史笔记已保存的旧占位块（没有 × 删除按钮）
ed.innerHTML='<p>前面</p><div class="blk feishu-board-ph" data-board-ph="1" contenteditable="false"><span class="fbp-ico"></span><div class="fbp-main"><div class="fbp-title">飞书画板未随文字一起粘贴</div><div class="fbp-desc">说明</div></div><button class="fbp-btn" data-board-pick="1" type="button">选择图片插入</button></div><p>后面</p>';
const msgCount=ed.querySelectorAll('.feishu-board-ph').length;
initAllBlocks(ed);await wait(120);
const ph=ed.querySelector('.feishu-board-ph');const hasDel=!!(ph&&ph.querySelector('[data-board-del]'));
const hasPick=!!(ph&&ph.querySelector('[data-board-pick]'));
if(ph&&ph.querySelector('[data-board-del]')){ph.querySelector('[data-board-del]').click();}
await wait(120);
const left=[...ed.children].map(x=>x.tagName+':'+x.textContent.trim()).join('|');
return{msgCount,hasDel,hasPick,removed:!ed.querySelector('.feishu-board-ph'),left};})()`);
ok('T6 飞书画板粘贴占位提示支持快速删除（保留前后正文）',
  t6 && t6.msgCount === 1 && t6.hasDel && t6.hasPick && t6.removed && !t6.left.includes('飞书画板') && t6.left.includes('P:前面') && t6.left.includes('P:后面'), JSON.stringify(t6));

// T7 版本与更新日志
const t7 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const log=!!document.querySelector('.changelog')&&[...document.querySelectorAll('.cl-item')].some(x=>x.textContent.includes('V4.5.30'));closeModal();return{v:APP_VERSION==='V4.5.30',ver:APP_VERSION,log};})()`);
ok('T7 版本 V4.5.30 + 更新日志', t7 && t7.v && t7.ver === 'V4.5.30' && t7.log, JSON.stringify(t7));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 3).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
