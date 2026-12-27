import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9117;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9768;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r117e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 760) : '')); };

// T1 笔记插入画板：默认预览模式（无编辑组件），hover 全屏入口
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.boardScheme='legacy';persist();
newDoc(null);await wait(450);
renderSlash('huaban');await wait(120);
const slash=document.querySelector('#slash');const hit=[...slash.querySelectorAll('[data-cmd]')].some(x=>x.dataset.cmd==='canvas');
closeSlash();
CMD.canvas.run();await wait(1900);
const ed=document.querySelector('#editor'),blk=ed.querySelector('.cv-blk'),f=blk&&blk.querySelector('iframe.cv-inline-frame');
let studio=null,embedded=null,preview=null,ui={};
if(f){try{const w=f.contentWindow,d=f.contentDocument;studio=w.DB.studio;embedded=w.DB.embedded;preview=w.DB.preview;
 const vis=sel=>{const e=d.querySelector(sel);return e?getComputedStyle(e).display:'missing';};
 ui={toolbar:vis('#toolbar'),zoom:vis('#zoomBar'),minimap:vis('#minimap'),right:vis('#rightPanel'),hint:vis('#hintBar'),empty:vis('#emptyState'),stagePE:getComputedStyle(d.querySelector('#stage')).pointerEvents};}catch(e){}}
const sub=blk?blk.querySelector('.cv-sub').textContent:'';
const inline=blk?blk.querySelector('.cv-inline'):null;
return{cmdShown:!!CMD.canvas&&!CMD.canvas.hidden&&CMD.canvas.name==='画板',hit,hasBlk:!!blk,
 src:f?f.getAttribute('src'):'',studio,embedded,preview,ui,
 hitLayer:!!blk.querySelector('.cv-preview-hit[data-cvopen]'),open:!!blk.querySelector('.cv-body [data-cvopen]'),
 hasResize:!!blk.querySelector('.cv-resize'),sub,h:inline?Math.round(inline.getBoundingClientRect().height):0};})()`);
ok('T1 笔记插入画板默认预览模式（隐藏编辑组件）+ 全屏编辑入口',
  t1 && t1.cmdShown && t1.hit && t1.hasBlk && t1.src === 'board/index.html?embed=1&preview=1' && t1.studio && t1.embedded && t1.preview
  && t1.ui.toolbar === 'none' && t1.ui.zoom === 'none' && t1.ui.minimap === 'none' && t1.ui.right === 'none' && t1.ui.hint === 'none' && t1.ui.empty === 'none'
  && t1.ui.stagePE === 'none' && t1.hitLayer && t1.open && t1.hasResize && t1.h === 360 && t1.sub.includes('0 个图元'), JSON.stringify(t1));

// 准备独立 studio 画板 iframe（非 preview），用于图形库/对齐参考线测试
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const fr=document.createElement('iframe');fr.id='__bt';fr.style.cssText='position:fixed;left:-2000px;top:0;width:1120px;height:760px;border:0';fr.src='board/index.html?embed=1';document.body.appendChild(fr);await wait(1800);window.__bt={f:fr,w:fr.contentWindow,d:fr.contentDocument};return !!fr.contentWindow.DB;})()`);

// T2 预览同步：保存数据后预览 iframe 内容 + 标题/计数更新
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const blk=document.querySelector('#editor .cv-blk'),f=blk.querySelector('iframe.cv-inline-frame');
const data={title:'内嵌测试画布',nodes:[{id:'a1',kind:'shape',shape:'rect',x:80,y:80,w:160,h:64,text:'开始'},{id:'a2',kind:'shape',shape:'star',x:340,y:80,w:120,h:120,text:'星形'}],edges:[],settings:{},view:{x:0,y:0,scale:1}};
blk.dataset.board=JSON.stringify(data);syncCanvasBlockMeta(blk,data);syncCanvasPreview(blk,data);await wait(500);
const w=f.contentWindow,out=w.DB.exportData();
const title=blk.querySelector('.cv-title').textContent,sub=blk.querySelector('.cv-sub').textContent;
return{title,sub,previewTitle:out.title,nodes:out.nodes.length,scale:w.DB.state.view&&w.DB.state.view.scale,preview:w.DB.preview,
 toolbar:d0(f).querySelector('#toolbar')?getComputedStyle(d0(f).querySelector('#toolbar')).display:'missing'};function d0(fr){return fr.contentDocument;}})()`);
ok('T2 预览同步显示数据与计数，且仍保持只读预览',
  t2 && t2.title === '内嵌测试画布' && t2.sub === '2 个图元 · 0 条连线' && t2.previewTitle === '内嵌测试画布' && t2.nodes === 2
  && t2.scale > 0.1 && t2.preview && t2.toolbar === 'none', JSON.stringify(t2));

// T3 图形库：37 种图形分组 + 图标实际可见 + 搜索 + 全部可渲染 + 默认宽度对齐
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const w=window.__bt.w,d=window.__bt.d;
const shapes=w.DB.SHAPES;
const cats=[...new Set(shapes.map(s=>s.cat))];
const bad=shapes.filter(s=>{const n=w.DB.model.createNode({shape:s.id,x:0,y:0,text:'A'});try{const html=w.DB.render.shapeMarkup(n,w.DB.colors());return !html||html.length<12;}catch(e){return true;}}).map(s=>s.id);
const aligned=['rect','roundRect','ellipse','parallelogram','trapezoid','pentagon','hexagon','octagon','cylinder','doc','start','arrowRight','delay','manualInput','predefined','process','dataIO','directData','manualOperation','preparation','offPage','internalStorage','display'].every(id=>w.DB.model.shapeDefaults(id).w===160);
const ids=shapes.map(s=>s.id);const flowN=shapes.filter(s=>s.cat==='流程图').length,swimN=shapes.filter(s=>s.cat==='泳道').length;
const needFlow=['process','start','dataIO','doc','cylinder','directData','delay','predefined','manualInput','manualOperation','preparation','offPage','onPage','or','merge','summing','internalStorage','display','extract'].every(id=>ids.includes(id));
const needSwim=['swimlane','swimlaneV','swimlaneGrid'].every(id=>ids.includes(id));
d.querySelector('#shapeBtn').click();await wait(220);
const pop=d.querySelector('#shapePopover');
const catsDom=pop.querySelectorAll('.shape-cat').length;
const items=pop.querySelectorAll('.shape-item').length;
const rectBtn=pop.querySelector('[data-shape="rect"]');
const pv=rectBtn.querySelector('.shape-preview'),svg=rectBtn.querySelector('.shape-preview svg');
const pvStyle=getComputedStyle(pv).display,svgr=svg?svg.getBoundingClientRect():{width:0,height:0};
const iconsOk=[...pop.querySelectorAll('.shape-item')].slice(0,12).every(b=>{const r=b.querySelector('svg').getBoundingClientRect();return r.width>8&&r.height>6;});
const search=pop.querySelector('#shapeSearch');
search.value='星';search.dispatchEvent(new w.Event('input',{bubbles:true}));
const visible=[...pop.querySelectorAll('.shape-item')].filter(b=>!b.hidden).map(b=>b.dataset.shape);
const star=pop.querySelector('[data-shape="star"]');star.click();await wait(120);
const active=w.DB.state.activeShape,tool=w.DB.state.tool,popHidden=pop.hidden;
return{count:shapes.length,cats,catsDom,items,hasSearch:!!search,visible,bad,aligned,active,tool,popHidden,pvStyle,svgr:[Math.round(svgr.width),Math.round(svgr.height)],iconsOk,flowN,swimN,needFlow,needSwim};})()`);
ok('T3 图形库图标全部可见、分组/搜索、全量图形可渲染、泳道 3 种 + 完整流程图图形',
  t3 && t3.count >= 50 && t3.needFlow && t3.needSwim && t3.flowN >= 19 && t3.swimN === 3 && t3.cats.includes('基础') && t3.cats.includes('直线') && t3.cats.includes('泳道') && t3.cats.includes('流程图') && t3.cats.includes('类图')
  && t3.catsDom === 5 && t3.items === t3.count && t3.hasSearch && t3.visible.length === 1 && t3.visible[0] === 'star'
  && t3.bad.length === 0 && t3.aligned && t3.active === 'star' && t3.tool === 'shape' && t3.popHidden
  && t3.pvStyle !== 'none' && t3.svgr[0] > 8 && t3.svgr[1] > 6 && t3.iconsOk, JSON.stringify(t3));

// T4 对齐虚线与吸附：等宽组件错位 3px 自动对齐，左右两条蓝色虚线同时出现
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const w=window.__bt.w,d=window.__bt.d;
const mk=(id,y)=>({id,kind:'shape',shape:'roundRect',x:id==='a'?100:103,y,w:160,h:60,text:id,fill:'#EAF1FF',stroke:'#3370FF',strokeWidth:1.5,textColor:'#1F2329',align:'center',fontSize:14,fontWeight:400,radius:14,dashed:false,shadow:false,opacity:1});
w.DB.importData({title:'对齐测试',nodes:[mk('a',60),mk('b',210)],edges:[],settings:{grid:'none',snap:true},view:{x:0,y:0,scale:1}});
w.DB.ui.setTool('select');await wait(140);
const hit=d.querySelector('[data-node-hit="b"]'),stage=d.querySelector('#stage'),hr=hit.getBoundingClientRect();
const cx=hr.left+hr.width/2,cy=hr.top+hr.height/2;
pe(hit,'pointerdown',cx,cy);
stage.dispatchEvent(new w.PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:cx-3,clientY:cy+2,button:0,buttons:1,pointerId:1,pointerType:'mouse'}));
await wait(80);
const guides=w.DB.state.guides||[];const nodeB=w.DB.getNode('b');
const gx=guides.filter(g=>g.axis==='x').map(g=>Math.round(g.value)).sort((p,q)=>p-q);
const guideLines=[...d.querySelectorAll('#overlay line.align-guide')].map(l=>({x1:+l.getAttribute('x1'),x2:+l.getAttribute('x2'),dash:l.getAttribute('stroke-dasharray'),stroke:l.getAttribute('stroke')}));
const bx=nodeB.x,bw=nodeB.w;
w.dispatchEvent(new w.PointerEvent('pointerup',{bubbles:true,clientX:cx-3,clientY:cy+2,button:0,pointerId:1,pointerType:'mouse'}));await wait(80);
function pe(target,type,x,y){return target.dispatchEvent(new w.PointerEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:1,pointerId:1,pointerType:'mouse'}));}
return{gx,bx,bw,guideLines:guideLines.length,dashed:guideLines.every(l=>l.dash==='5 4'&&l.stroke==='#3370FF'),
 vertical:guideLines.some(l=>l.x1===l.x2),spans:guides.filter(g=>g.axis==='x').every(g=>g.from<=60&&g.to>=270),
 cleared:w.DB.state.guides.length===0};})()`);
ok('T4 等宽组件移动吸附 + 蓝色对齐虚线（限定区间）',
  t4 && t4.gx.includes(100) && t4.gx.includes(260) && t4.bx === 100 && t4.bw === 160 && t4.vertical && t4.dashed && t4.spans && t4.cleared, JSON.stringify(t4));

// T5 全屏编辑：铺满窗口，可编辑并保存，保存后同步预览但不重载笔记
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const blk=document.querySelector('#editor .cv-blk');
blk.querySelector('.cv-body [data-cvopen]').click();await wait(1700);
const modal=document.querySelector('#modal'),mask=document.querySelector('#modalMask');
const mr=modal.getBoundingClientRect();
const mf=modal.querySelector('iframe.cv-board-frame');const w=mf?mf.contentWindow:null;
let studio=null,embedded=null,toolbar='',nodes0=0,themeInjected=false,shapeIconsOk=false;
if(w&&w.DB){studio=w.DB.studio;embedded=w.DB.embedded;toolbar=getComputedStyle(mf.contentDocument.querySelector('#toolbar')).display;nodes0=w.DB.state.doc.nodes.length;
 themeInjected=!!mf.contentDocument.getElementById('theme-board-modal');
 try{const sb=mf.contentDocument.querySelector('#shapeBtn');sb.click();const pop=mf.contentDocument.querySelector('#shapePopover');const pv=pop&&pop.querySelector('.shape-item .shape-preview');shapeIconsOk=!!pv&&getComputedStyle(pv).display!=='none'&&pv.querySelector('svg').getBoundingClientRect().width>8;sb.click();}catch(e){}
 const n=w.DB.model.createNode({shape:'diamond',x:560,y:200,text:'判断'});w.DB.addNode(n,{select:false});w.DB.saveNow();}
const isFull=Math.abs(mr.width-innerWidth)<2&&Math.abs(mr.height-innerHeight)<2&&mr.left<1&&mr.top<1;
const hasHead=!!modal.querySelector('.cv-ed-head h3')&&modal.querySelector('.cv-ed-head h3').textContent.includes('编辑画板');
modal.querySelector('[data-ok]').click();await wait(700);
const data=JSON.parse(blk.dataset.board||'{}');
const pv=blk.querySelector('iframe.cv-inline-frame').contentWindow;
const out=pv.DB?pv.DB.exportData():{nodes:[]};
return{studio,embedded,toolbar,nodes0,themeInjected,shapeIconsOk,isFull,hasHead,closed:!mask.classList.contains('show'),nodes:(data.nodes||[]).length,
 shapes:(data.nodes||[]).map(x=>x.shape).join(','),previewNodes:(out.nodes||[]).length,sub:blk.querySelector('.cv-sub').textContent,
 previewMode:pv.DB?pv.DB.preview:null};})()`);
ok('T5 全屏编辑铺满窗口且与新建画板一致的 studio 界面，可编辑保存并同步预览',
  t5 && t5.studio === true && t5.embedded === true && t5.toolbar !== 'none' && t5.themeInjected && t5.shapeIconsOk && t5.nodes0 === 2 && t5.isFull && t5.hasHead && t5.closed
  && t5.nodes === 3 && t5.shapes.includes('diamond') && t5.previewNodes === 3 && t5.sub === '3 个图元 · 0 条连线' && t5.previewMode, JSON.stringify(t5));


// T7 笔记画板块手柄类型图标为画板（不再误显 T 正文）
const t7 = await ev(`(()=>{const blk=document.querySelector('#editor .cv-blk');const b=blockTypeBadge(blk);return{label:b&&b.label,hasSvg:!!(b&&b.html&&b.html.includes('<svg')),inlineSvg:!!(b&&b.html&&b.html.includes('<rect')&&!b.html.includes('#i-board'))};})()`);
ok('T7 画板块手柄类型图标为画板图标', t7 && t7.label === '画板' && t7.hasSvg && t7.inlineSvg, JSON.stringify(t7));

// T8 对齐提示线不产生多余中线；连接线对侧端口近似对齐时直连不弯折
const t8 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const w=window.__bt.w,d=window.__bt.d;
const mk=(id,x,y,h)=>({id,kind:'shape',shape:'roundRect',x,y,w:160,h,text:id,fill:'#EAF1FF',stroke:'#3370FF',strokeWidth:1.5,textColor:'#1F2329',align:'center',fontSize:14,fontWeight:400,radius:14,dashed:false,shadow:false,opacity:1});
w.DB.importData({title:'连线测试',nodes:[mk('a',100,60,60),mk('b',103,210,60),mk('c',420,70,52)],edges:[],settings:{grid:'none',snap:true},view:{x:0,y:0,scale:1}});
w.DB.ui.setTool('select');await wait(120);
const hit=d.querySelector('[data-node-hit="b"]'),stage=d.querySelector('#stage'),hr=hit.getBoundingClientRect();const cx=hr.left+hr.width/2,cy=hr.top+hr.height/2;
hit.dispatchEvent(new w.PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:cx,clientY:cy,button:0,buttons:1,pointerId:1,pointerType:'mouse'}));
stage.dispatchEvent(new w.PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:cx-3,clientY:cy+2,button:0,buttons:1,pointerId:1,pointerType:'mouse'}));
await wait(60);
const gx=(w.DB.state.guides||[]).filter(g=>g.axis==='x').map(g=>Math.round(g.value));
w.dispatchEvent(new w.PointerEvent('pointerup',{bubbles:true,clientX:cx-3,clientY:cy+2,button:0,pointerId:1,pointerType:'mouse'}));await wait(60);
// 连接线：a 高 52 / c 高 60 中心差 6px，r→l 应对侧直连不出现 Z 弯折
const a=w.DB.getNode('a'),c=w.DB.getNode('c');a.y=60;c.y=70;c.h=48;
const e=w.DB.model.createEdge(a,c,{fromAnchor:'r',toAnchor:'l',type:'ortho',color:'#3370FF'});w.DB.addEdge(e);await wait(60);
const r=w.DB.router.routeEdge(e);
// 右侧端口拖向下方目标：目标自动连接对侧端口，不被强行换成顶边
const sides=w.DB.router.resolveSides(a,c,'r','auto');
const sidesT=w.DB.router.resolveSides(a,c,'r','t');
return{gx,guides:(w.DB.state.guides||[]).length,pts:r.points.length,start:r.start,end:r.end,sides,sidesT};})()`);
ok('T8 对齐提示线无多余中线 + 连接线对侧近似对齐直连',
  t8 && t8.gx.includes(100) && t8.gx.includes(260) && !t8.gx.includes(180) && t8.pts === 2 && t8.sides[1] === 'l' && t8.sidesT[1] === 't', JSON.stringify(t8));


// T9 输入 /rq 的日期提醒结果项：图标与文字垂直居中对齐
const t9 = await ev(`(async()=>{const sl=document.querySelector('#slash');renderSlash('rq');sl.classList.add('show');await new Promise(r=>setTimeout(r,60));
const item=sl.querySelector('[data-cmd="date"]');const ic=item.querySelector('.licon').getBoundingClientRect(),lt=item.querySelector('.lt').getBoundingClientRect();const c=document.querySelector('.litem').getBoundingClientRect();
sl.classList.remove('show');return{text:item.querySelector('.lt').textContent,dy:Math.abs((ic.top+ic.height/2)-(lt.top+lt.height/2))};})()`);
ok('T9 /rq 日期提醒结果项图标与文字垂直居中', t9 && t9.text.includes('日期提醒') && t9.dy <= 2, JSON.stringify(t9));


// T10 连续多次 pointermove 拖动不累计漂移：最终左侧与上方组件精确对齐
const t10 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const w=window.__bt.w,d=window.__bt.d;
const mk=(id,x,y)=>({id,kind:'shape',shape:'roundRect',x,y,w:160,h:60,text:id,fill:'#EAF1FF',stroke:'#3370FF',strokeWidth:1.5,textColor:'#1F2329',align:'center',fontSize:14,fontWeight:400,radius:14,dashed:false,shadow:false,opacity:1});
w.DB.importData({title:'连续拖动对齐',nodes:[mk('upper',100,60),mk('lower',200,220)],edges:[],settings:{grid:'none',snap:true},view:{x:0,y:0,scale:1}});
w.DB.ui.setTool('select');await wait(120);
const hit=d.querySelector('[data-node-hit="lower"]'),stage=d.querySelector('#stage'),hr=hit.getBoundingClientRect();const cx=hr.left+hr.width/2,cy=hr.top+hr.height/2;
hit.dispatchEvent(new w.PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:cx,clientY:cy,button:0,buttons:1,pointerId:1,pointerType:'mouse'}));
[-30,-60,-90,-100].forEach(dx=>stage.dispatchEvent(new w.PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:cx+dx,clientY:cy,button:0,buttons:1,pointerId:1,pointerType:'mouse'})));
await wait(80);
const nb=w.DB.getNode('lower');const gx=(w.DB.state.guides||[]).filter(g=>g.axis==='x').map(g=>Math.round(g.value));
w.dispatchEvent(new w.PointerEvent('pointerup',{bubbles:true,clientX:cx-100,clientY:cy,button:0,pointerId:1,pointerType:'mouse'}));await wait(60);
return{x:Math.round(nb.x),y:Math.round(nb.y),w:nb.w,gx,guidesAfter:(w.DB.state.guides||[]).length};})()`);
ok('T10 连续多次拖动节点对齐不漂移（下方与上方左/右精确对齐）',
  t10 && t10.x === 100 && t10.w === 160 && t10.gx.includes(100) && t10.gx.includes(260) && t10.guidesAfter === 0, JSON.stringify(t10));

// T6 版本 V4.5.30 + 更新日志
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasItem:!!(log&&log.textContent.includes('预览模式'))};})()`);
ok('T6 版本 V4.5.30 + 更新日志', t6 && t6.v === 'V4.5.30' && t6.appVer === 'V4.5.30' && t6.hasLog && t6.hasItem, JSON.stringify(t6));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
