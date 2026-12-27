import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9096;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9743;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r96e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 表格块菜单「复制」写入剪贴板（不重复插入当前文档），可粘贴到其他文档还原块
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
let copied=null;
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write:async(items)=>{copied=items;}}});
window.ClipboardItem=class{constructor(o){this.o=o;}};
const ed=document.querySelector('#editor');
ed.innerHTML='<div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody><tr><th>工作</th><th>备注</th></tr><tr><td contenteditable="true">周汇报</td><td contenteditable="true">测试内容</td></tr></tbody></table></div></div>';
initAllBlocks(ed);
const blk=ed.querySelector('.table-blk');
openBlockMenu(blk,null,{x:120,y:120});
const copyItem=document.querySelector('.bm-item[data-act="copy"]');
copyItem.click();
await w(160);
const stillOne=ed.querySelectorAll('.table-blk').length===1;
let html='',text='';
if(copied&&copied[0]&&copied[0].o){ if(copied[0].o['text/html']) html=await copied[0].o['text/html'].text(); if(copied[0].o['text/plain']) text=await copied[0].o['text/plain'].text(); }
const cleaned=sanitizeHTML(html);
newDoc(null);await w(350);
const ed2=document.querySelector('#editor');
let pasted=false,pastedTxt='';
try{
  ed2.focus();
  const rr=document.createRange(); rr.selectNodeContents(ed2); rr.collapse(false);
  const ss=getSelection(); ss.removeAllRanges(); ss.addRange(rr);
  const pe=new Event('paste',{bubbles:true,cancelable:true});
  Object.defineProperty(pe,'clipboardData',{value:{getData:t=>t==='text/html'?html:(t==='text/plain'?text:''),files:[]}});
  ed2.dispatchEvent(pe); await w(300);
  const pb=ed2.querySelector('.table-blk'); pasted=!!pb; pastedTxt=pb?pb.textContent.trim():'';
}catch(e){ pastedTxt='ERR:'+e.message; }
return{stillOne,htmlLen:html.length,hasTable:/table-blk/.test(html),hasTxt:/周汇报/.test(html),textHas:/周汇报/.test(text),cleanTable:/table-blk/.test(cleaned),pasted,pastedTxt};})()`);
ok('T1 表格块复制到剪贴板且不重复插入 / 跨文档可粘贴', t1 && t1.stillOne && t1.hasTable && t1.hasTxt && t1.textHas && t1.cleanTable && t1.pasted && /周汇报/.test(t1.pastedTxt || ''), JSON.stringify(t1));

// T2 日程移除订阅入口（顶部按钮与左侧入口均不展示，仅保留同步刷新按钮）
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='schedule';showSchedulePane(true,'schedule');await w(150);
const pane=document.querySelector('#schedulePane');
const topCal=pane.querySelector('.sc-top [data-calopen]');
const syncBtn=pane.querySelector('.sc-top [data-calsync]');
const leftSub=pane.querySelector('#scSub');
const topTxt=(pane.querySelector('.sc-top')||{}).textContent||'';
state.view='all';showSchedulePane(false,'all');
return{topCal:!!topCal,syncBtn:!!syncBtn,leftSub:!!leftSub,topHasText:topTxt.includes('订阅日历')};})()`);
ok('T2 日程移除订阅日历入口', t2 && !t2.topCal && t2.syncBtn && !t2.leftSub && !t2.topHasText, JSON.stringify(t2));

// T3 图片大图预览放大缩小
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const img=document.createElement('img');img.src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const fig=document.createElement('div');fig.className='img-blk';fig.appendChild(img);document.body.appendChild(fig);
openImgViewer(fig);await w(120);
const ov=document.querySelector('#imgViewer');const shown=ov.classList.contains('show');
const pct=()=>ov.querySelector('.img-viewer-pct').textContent;
const p0=pct();
ov.querySelector('[data-zoom="in"]').click();await w(40);const p1=pct();
ov.querySelector('[data-zoom="out"]').click();await w(40);const p2=pct();
ov.querySelector('[data-zoom="reset"]').click();await w(40);const p3=pct();
ov.dispatchEvent(new WheelEvent('wheel',{deltaY:-300,bubbles:true,cancelable:true,clientX:500,clientY:400}));await w(40);const p4=pct();
const tr=ov.querySelector('img').style.transform;
ov.querySelector('img').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,clientX:500,clientY:400}));await w(40);const p5=pct();
ov.querySelector('img').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,clientX:500,clientY:400}));await w(40);const p6=pct();
document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));await w(80);const closed=!ov.classList.contains('show');
fig.remove();
return{shown,p0,p1,p2,p3,p4,tr,p5,p6,closed,bar:ov.querySelectorAll('.img-viewer-bar button').length};})()`);
ok('T3 图片预览放大缩小（按钮/滚轮/双击/快捷键）', t3 && t3.shown && t3.p0 === '100%' && t3.p1 === '125%' && t3.p2 === '100%' && t3.p3 === '100%'
  && parseInt(t3.p4) > 100 && /scale\(/.test(t3.tr || '') && t3.p5 === '100%' && t3.p6 === '200%' && t3.closed && t3.bar === 3, JSON.stringify(t3));

// T4 文档目录树置顶（当前文件夹内置顶到最前，可取消）
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='all';$('#searchInput').value='';
state.folders.push({id:'f_pin_t',name:'置顶测试夹',parentId:null});
const mk=(id,t,c)=>({id,title:t,folderId:'f_pin_t',content:'<p>x</p>',created:c,updated:c,star:false,tags:[]});
state.docs.unshift(mk('p_a','A文档',1000),mk('p_b','B文档',2000),mk('p_c','C文档',3000));
renderSidebar();await w(120);
const order=()=>[...document.querySelectorAll('#sbList .doc-item')].filter(x=>['p_a','p_b','p_c'].includes(x.dataset.id)).map(x=>x.dataset.id);
const before=order();
const pinBtn=()=>document.querySelector('#sbList .doc-item[data-id="p_c"] [data-act="pin"]');
pinBtn().click();await w(100);
const afterPin=order();const pinnedFlag=getDoc('p_c').pinned===true;
const hasMark=!!document.querySelector('#sbList .doc-item[data-id="p_c"] .pin-mark');
document.querySelector('#sbList .doc-item[data-id="p_c"] [data-act="pin"]').click();await w(100);
const afterUnpin=order();const unpinned=getDoc('p_c').pinned===false;
state.docs=state.docs.filter(d=>!['p_a','p_b','p_c'].includes(d.id));state.folders=state.folders.filter(x=>x.id!=='f_pin_t');renderSidebar();
return{before,afterPin,pinnedFlag,hasMark,afterUnpin,unpinned};})()`);
ok('T4 目录树点击置顶到当前文件夹顶部 / 取消置顶', t4 && t4.before.join(',') === 'p_a,p_b,p_c' && t4.afterPin.join(',') === 'p_c,p_a,p_b'
  && t4.pinnedFlag && t4.hasMark && t4.afterUnpin.join(',') === 'p_a,p_b,p_c' && t4.unpinned, JSON.stringify(t4));

// T5 设置中文档排序规则（创建/修改时间正反序、名称正反序）
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
openSettings();await w(220);
const sel=document.querySelector('#docSort');
const opts=sel?[...sel.options].map(o=>o.value):[];
closeModal();
state.view='all';$('#searchInput').value='';
state.folders.push({id:'f_sort_t',name:'排序测试夹',parentId:null});
const mk=(id,t,c,u)=>({id,title:t,folderId:'f_sort_t',content:'<p>x</p>',created:c,updated:u,star:false,tags:[]});
state.docs.unshift(mk('s1','C文档',3000,1000),mk('s2','A文档',1000,3000),mk('s3','B文档',2000,2000));
const order=()=>[...document.querySelectorAll('#sbList .doc-item')].filter(x=>['s1','s2','s3'].includes(x.dataset.id)).map(x=>x.dataset.id).join(',');
const setSort=m=>{state.settings.docSort=m;renderSidebar();return order();};
const r={};
r.created_desc=setSort('created_desc');
r.created_asc=setSort('created_asc');
r.updated_desc=setSort('updated_desc');
r.updated_asc=setSort('updated_asc');
r.name_asc=setSort('name_asc');
r.name_desc=setSort('name_desc');
// 通过设置下拉框切换
openSettings();await w(200);
const s2=document.querySelector('#docSort');s2.value='name_asc';s2.dispatchEvent(new Event('change',{bubbles:true}));await w(120);
const settingSaved=state.settings.docSort==='name_asc';
const orderAfterSetting=order();
closeModal();
state.settings.docSort='manual';
state.docs=state.docs.filter(d=>!['s1','s2','s3'].includes(d.id));state.folders=state.folders.filter(x=>x.id!=='f_sort_t');renderSidebar();
return{opts,r,settingSaved,orderAfterSetting};})()`);
ok('T5 设置支持目录树 6 种排序规则并生效', t5 && t5.opts.includes('created_desc') && t5.opts.includes('created_asc') && t5.opts.includes('updated_desc') && t5.opts.includes('updated_asc') && t5.opts.includes('name_asc') && t5.opts.includes('name_desc')
  && t5.r.created_desc === 's1,s3,s2' && t5.r.created_asc === 's2,s3,s1' && t5.r.updated_desc === 's2,s3,s1' && t5.r.updated_asc === 's1,s3,s2'
  && t5.r.name_asc === 's2,s3,s1' && t5.r.name_desc === 's1,s3,s2' && t5.settingSaved && t5.orderAfterSetting === 's2,s3,s1', JSON.stringify(t5));

// T6 小记编辑框复用创建框样式与交互（工具条/发送按钮/计数/标签弹层/Esc 取消）
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const fr=document.createElement('iframe');fr.src='memo.html?embed=1';fr.style.cssText='position:fixed;left:-9999px;top:0;width:860px;height:700px';
document.body.appendChild(fr);
await new Promise(res=>{let done=false;const fin=()=>{if(done)return;done=true;res();};fr.onload=fin;setTimeout(fin,1500);});
await w(450);
const win=fr.contentWindow,doc=fr.contentDocument;
win.MemoModule.setData({memos:[{id:'m_test',content:'原始内容 #标签',images:[],pinned:false,createdAt:Date.now()-1000,updatedAt:Date.now()-1000}]});
await w(180);
doc.querySelector('#feed .memo [data-act="edit"]').click();await w(160);
const card=doc.querySelector('#feed .memo.is-editing');
const hasComposer=!!(card&&card.querySelector('.composer.edit-composer'));
const tools=card?card.querySelectorAll('.composer-bar .tool').length:0;
const hasSend=!!(card&&card.querySelector('.edit-send'));
const hasCounter=!!(card&&card.querySelector('.edit-counter'));
const hasOld=!!(card&&card.querySelector('.edit-bar,.btn-primary,.edit-top'));
const ta=card&&card.querySelector('.edit-editor');
ta.value='修改后的内容 #新标签';ta.dispatchEvent(new win.Event('input',{bubbles:true}));await w(80);
const counter=card.querySelector('.edit-counter').textContent;
card.querySelector('.tool[data-tool="tag"]').click();await w(120);
const pop=doc.querySelector('#popover');
const popInComposer=!!(pop&&!pop.hidden&&pop.closest('.edit-composer'));
doc.body.dispatchEvent(new win.MouseEvent('mousedown',{bubbles:true}));await w(80);
card.querySelector('.edit-send').click();await w(180);
const saved=win.MemoModule.getData().memos[0];
// Esc 取消编辑
doc.querySelector('#feed .memo [data-act="edit"]').click();await w(140);
const ta2=doc.querySelector('#feed .memo.is-editing .edit-editor');ta2.value='不应保存的内容';ta2.dispatchEvent(new win.Event('input',{bubbles:true}));
doc.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await w(140);
const afterEsc=win.MemoModule.getData().memos[0].content;
fr.remove();
return{hasComposer,tools,hasSend,hasCounter,hasOld,counter,popInComposer,saved:saved&&saved.content,afterEsc};})()`);
ok('T6 小记编辑框复用创建框样式与交互', t6 && t6.hasComposer && t6.tools === 5 && t6.hasSend && t6.hasCounter && !t6.hasOld
  && t6.counter === String('修改后的内容 #新标签'.length) && t6.popInComposer && t6.saved === '修改后的内容 #新标签' && t6.afterEsc === '修改后的内容 #新标签', JSON.stringify(t6));

// T7 飞书「引用文档 / @文档」不误转人员胶囊，保留为文档链接
const t7 = await ev(`(()=>{
const html='<p>示例需求 <span class="mention" data-doc-token="doxcn1"><svg viewBox="0 0 24 24"><rect/></svg>301.4【示例专项】能源管理（油/电卡管理）能源卡服务商引用规则更新</span></p>'+
'<p><span class="doc-link" data-doc-token="doxcn2"><span class="doc-icon"></span>易达宝-承运商对账</span></p>'+
'<p><span class="mention" data-user-id="u1">@顾清和</span> 负责，<span class="docx-mention" data-user-id="u2">@李四</span></p>'+
'<table><tr><td><span class="mention" data-doc-token="doxcn3"><img src="x.png">需求评审文档</span></td><td>P0</td></tr></table>';
const tpl=document.createElement('div');tpl.innerHTML=sanitizeHTML(html);
const chips=[...tpl.querySelectorAll('.cc-person')].map(c=>c.dataset.person).sort();
const refs=[...tpl.querySelectorAll('.doc-ref-link')].map(x=>x.textContent.trim());
const tokens=[...tpl.querySelectorAll('.doc-ref-link')].map(x=>x.getAttribute('data-doc-token'));
return{chips,refs,tokens,noDocChip:!chips.some(n=>/易达宝|301\\.4|需求评审/.test(n))};})()`);
ok('T7 飞书引用文档不误转人员胶囊', t7 && t7.chips.join(',') === '李四,顾清和' && t7.noDocChip && t7.refs.length === 3
  && t7.refs.some(x => x.includes('易达宝-承运商对账')) && t7.refs.some(x => x.includes('301.4')) && t7.refs.some(x => x.includes('需求评审文档'))
  && t7.tokens.includes('doxcn1') && t7.tokens.includes('doxcn2'), JSON.stringify(t7));

// T8 版本 V4.5.30 + 更新日志
const t8 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const txt=document.querySelector('#modal').textContent;closeModal();return{v:v?v.textContent.trim():'',hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasSort:txt.includes('文档排序'),appVer:APP_VERSION};})()`);
ok('T8 版本 V4.5.30 + 更新日志 + 排序设置入口', t8 && t8.v === 'V4.5.30' && t8.hasLog && t8.hasSort && t8.appVer === 'V4.5.30', JSON.stringify(t8));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
