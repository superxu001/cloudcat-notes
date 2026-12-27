import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9118;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9770;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r118e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 760) : '')); };

// T1 待办回车新增同级 + Tab 缩进为子任务 + 继续回车保持子任务层级
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(420);const ed=document.querySelector('#editor');
ed.innerHTML='<div class="todo-item" id="t1"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">父任务</div></div>';
bindTodo(document.getElementById('t1'));
const atEnd=el=>{const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);};
const fire=(el,key,shiftKey)=>{const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,shiftKey:!!shiftKey});el.dispatchEvent(e);return e.defaultPrevented;};
const t1=document.getElementById('t1');atEnd(t1.querySelector('.todo-text'));fire(t1.querySelector('.todo-text'),'Enter');await wait(80);
let items=[...ed.querySelectorAll('.todo-item')];const second=items[1],secondTxt=second.querySelector('.todo-text');
secondTxt.textContent='子任务';atEnd(secondTxt);const tabPrevented=fire(secondTxt,'Tab');
const lv1=second.getAttribute('data-level'),ml1=getComputedStyle(second).marginLeft,var1=second.style.getPropertyValue('--todo-lvl');
const pseudo=getComputedStyle(second,'::before').content;
atEnd(secondTxt);fire(secondTxt,'Enter');await wait(80);
items=[...ed.querySelectorAll('.todo-item')];const third=items[2];const thirdLv=third?third.getAttribute('data-level'):null;
if(third){atEnd(third.querySelector('.todo-text'));fire(third.querySelector('.todo-text'),'Tab');}
const lv2=third?third.getAttribute('data-level'):null,ml2=third?getComputedStyle(third).marginLeft:'';
if(third){atEnd(third.querySelector('.todo-text'));fire(third.querySelector('.todo-text'),'Tab',true);}
const lvBack=third?third.getAttribute('data-level'):null;
return{count:items.length,secondLv:lv1,ml1,var1,pseudo,tabPrevented,thirdLv,lv2,ml2,lvBack,order:items.map(x=>x.querySelector('.todo-text').textContent+':'+x.getAttribute('data-level'))};})()`);
ok('T1 待办回车新增 + Tab 缩进子任务(层级1/2) + Shift+Tab 退回',
  t1 && t1.count === 3 && t1.secondLv === '1' && t1.ml1 === '24px' && t1.var1 === '1' && t1.tabPrevented
  && t1.thirdLv === '1' && t1.lv2 === '2' && t1.ml2 === '48px' && t1.lvBack === '1' && t1.pseudo === 'none', JSON.stringify(t1));

// T2 父任务回车新增同级项时插到整个子树之后；原有子任务仍属于父任务
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');const atEnd=el=>{const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);};
const fire=(el,key,shiftKey)=>{const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,shiftKey:!!shiftKey});el.dispatchEvent(e);return e.defaultPrevented;};
ed.innerHTML='<div class="todo-item" id="p"><span class="todo-box"></span><div class="todo-text">父</div></div>'+
 '<div class="todo-item" id="c1"><span class="todo-box"></span><div class="todo-text">子1</div></div>'+
 '<div class="todo-item" id="c2"><span class="todo-box"></span><div class="todo-text">子2</div></div>';
const p=document.getElementById('p'),c1=document.getElementById('c1'),c2=document.getElementById('c2');
setTodoLevel(c1,1);setTodoLevel(c2,1);[p,c1,c2].forEach(bindTodo);
atEnd(p.querySelector('.todo-text'));fire(p.querySelector('.todo-text'),'Enter');await wait(80);
const items=[...ed.querySelectorAll('.todo-item')];
return{order:items.map(x=>(x.querySelector('.todo-text').textContent||'空')+':'+(x.getAttribute('data-level')||'0')),newLv:items[3]&&items[3].getAttribute('data-level'),c1AfterP:!!(p.nextElementSibling===c1),newAfterC2:!!(c2.nextElementSibling===items[3])};})()`);
ok('T2 父任务回车新同级项插在子树之后，子任务顺序保持',
  t2 && t2.order.join(',') === '父:0,子1:1,子2:1,空:0' && t2.newLv === '0' && t2.c1AfterP && t2.newAfterC2, JSON.stringify(t2));

// T3 空子任务回车/退格先退回上一级；顶层空待办回车退出为段落；历史 margin-left 兼容
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(320);const ed=document.querySelector('#editor');
const atEnd=el=>{const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);};
const fire=(el,key,shiftKey)=>{const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,shiftKey:!!shiftKey});el.dispatchEvent(e);return e.defaultPrevented;};
ed.innerHTML='<div class="todo-item" id="a"><span class="todo-box"></span><div class="todo-text">父</div></div><div class="todo-item" id="b" data-level="1"><span class="todo-box"></span><div class="todo-text"><br></div></div>';
const a=document.getElementById('a'),b=document.getElementById('b');bindTodo(a);bindTodo(b);
atEnd(b.querySelector('.todo-text'));fire(b.querySelector('.todo-text'),'Enter');await wait(60);
const afterEnterLv=b.getAttribute('data-level'),stillTwo=ed.querySelectorAll('.todo-item').length;
setTodoLevel(b,1);atEnd(b.querySelector('.todo-text'));fire(b.querySelector('.todo-text'),'Backspace');await wait(60);
const afterBsLv=b.getAttribute('data-level');
// 顶层空待办回车 → 段落
ed.innerHTML='<div class="todo-item" id="z"><span class="todo-box"></span><div class="todo-text"><br></div></div>';const z=document.getElementById('z');bindTodo(z);atEnd(z.querySelector('.todo-text'));fire(z.querySelector('.todo-text'),'Enter');await wait(60);
const zGone=!document.getElementById('z'),hasP=!!ed.querySelector('p');
// 旧格式 margin-left:24px 迁移
ed.innerHTML='<div class="todo-item" id="old" style="margin-left:24px"><span class="todo-box"></span><div class="todo-text">旧</div></div>';const old=document.getElementById('old');bindTodo(old);
return{afterEnterLv,stillTwo,afterBsLv,zGone,hasP,oldLv:old.getAttribute('data-level'),oldMl:getComputedStyle(old).marginLeft,oldInline:old.style.marginLeft};})()`);
ok('T3 空子任务回车/退格退回上一级、顶层空待办退出段落、旧缩进兼容',
  t3 && t3.afterEnterLv === '0' && t3.stillTwo === 2 && t3.afterBsLv === '0' && t3.zGone && t3.hasP
  && t3.oldLv === '1' && t3.oldMl === '24px' && t3.oldInline === '', JSON.stringify(t3));

// T4 表格单元格内待办：Tab/Shift+Tab 形成子任务、无竖向引导线、缩进生效
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(350);const ed=document.querySelector('#editor');
ed.innerHTML='';const tbl=blockTable(2,2);ed.appendChild(tbl);initTable(tbl);
const td=tbl.querySelector('tbody tr:nth-child(2) td');
td.innerHTML='<p id="tp">普通段落</p><div class="todo-item" id="tpa"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">表格父待办</div></div><div class="todo-item" id="tt"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">表格待办</div></div>';
const tt=document.getElementById('tt');bindTodo(document.getElementById('tpa'));bindTodo(tt);
const tx=tt.querySelector('.todo-text');
const atEnd=el=>{const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);};
const fire=(el,key,shiftKey)=>{const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,shiftKey:!!shiftKey});el.dispatchEvent(e);return e.defaultPrevented;};
atEnd(tx);const tabPre=fire(tx,'Tab');await wait(60);
const lv1=tt.getAttribute('data-level'),ml1=getComputedStyle(tt).marginLeft,pseudo=getComputedStyle(tt,'::before').content;
atEnd(tx);const backPre=fire(tx,'Tab',true);await wait(60);
const lv0=tt.getAttribute('data-level'),ml0=getComputedStyle(tt).marginLeft;
return{tabPre,backPre,lv1,ml1,pseudo,lv0,ml0};})()`);
ok('T4 表格内待办 Tab 形成子任务、缩进生效且无竖线',
  t4 && t4.tabPre && t4.lv1 === '1' && t4.ml1 === '20px' && t4.pseudo === 'none' && t4.backPre && t4.lv0 === '0' && t4.ml0 === '0px', JSON.stringify(t4));

// T5 表格内组件悬停：块手柄按组件自身定位并显示对应功能图标（与表格外一致）
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');const tbl=ed.querySelector('.table-blk');const h=document.getElementById('blkHandle');const ty=document.getElementById('bhType');
const tp=document.getElementById('tp'),tt=document.getElementById('tt');
const hover=async el=>{const r=el.getBoundingClientRect();el.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:r.left+6,clientY:r.top+6}));await wait(120);return{title:ty.title,html:ty.innerHTML,cls:ty.className,top:parseFloat(h.style.top),h:h.style.height,show:h.classList.contains('show'),r:{top:r.top,bottom:r.bottom,height:r.height}};};
const a=await hover(tp);const b=await hover(tt);
const tr=tbl.getBoundingClientRect();
const nearTop=(top,rr)=>{const hh=parseFloat(b.h)||24;return Math.abs(top-(rr.top+(rr.height-(rr.height<=30?Math.max(20,Math.min(rr.height,30)):hh))/2))<12;};
return{pTitle:a.title,pHtml:a.html,pShow:a.show,pTop:a.top,pNearTop:nearTop(a.top,a.r),todoTitle:b.title,todoHtml:b.html,todoShow:b.show,todoTop:b.top,tblTop:tr.top,todoNear:nearTop(b.top,b.r),todoBelowTableTop:b.top-tr.top};})()`);
ok('T5 表格内组件悬停显示各自功能图标并跟随组件定位',
  t5 && t5.pShow && t5.pTitle === '正文' && t5.todoShow && t5.todoTitle === '待办' && /i-task/.test(t5.todoHtml) && t5.todoNear && t5.todoTop - t5.tblTop > 18, JSON.stringify(t5));

// T6 表格单元格内待办：回车新增下一条待办后按 Tab 生成子任务（模拟 WKWebView 按键 target 为 td）
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(350);const ed=document.querySelector('#editor');
ed.innerHTML='';const tbl=blockTable(2,2);ed.appendChild(tbl);initTable(tbl);
const td=tbl.querySelector('tbody tr:nth-child(2) td');
td.innerHTML='<div class="todo-item" id="t0"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">第一条待办</div></div>';
const t0=document.getElementById('t0');bindTodo(t0);
const atEnd=el=>{const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);};
const fireOn=(el,key,shiftKey)=>{const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,shiftKey:!!shiftKey});el.dispatchEvent(e);return e.defaultPrevented;};
atEnd(t0.querySelector('.todo-text'));fireOn(td,'Enter');await wait(80);
let items=[...td.querySelectorAll('.todo-item')];const t1=items[1];
const created=items.length===2&&!!t1;
let lv1=null,ml1=null,tabPre=null;
if(t1){t1.querySelector('.todo-text').textContent='第二条待办';atEnd(t1.querySelector('.todo-text'));tabPre=fireOn(td,'Tab');await wait(80);lv1=t1.getAttribute('data-level');ml1=getComputedStyle(t1).marginLeft;}
// 子任务上继续回车新增同级，再 Tab 进入第二级
if(t1){atEnd(t1.querySelector('.todo-text'));fireOn(td,'Enter');await wait(80);items=[...td.querySelectorAll('.todo-item')];const t2=items[2];if(t2){t2.querySelector('.todo-text').textContent='第三条待办';atEnd(t2.querySelector('.todo-text'));fireOn(td,'Tab');await wait(80);}}
const levels=items.map(x=>x.getAttribute('data-level')||'0');
return{count:td.querySelectorAll('.todo-item').length,created,tabPre,lv1,ml1,levels,tableCount:ed.querySelectorAll('.table-blk').length};})()`);
ok('T6 表格内待办回车新增后按 Tab 生成子任务（target=td 也可用）',
  t6 && t6.created && t6.count === 3 && t6.tabPre && t6.lv1 === '1' && t6.ml1 === '20px' && t6.levels.join(',') === '0,1,2' && t6.tableCount === 1, JSON.stringify(t6));

// T7 鼠标从内容块移向左侧功能图标过程中手柄不消失、不跳动且可点击
const t7 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(350);const ed=document.querySelector('#editor');const h=document.getElementById('blkHandle');const ty=document.getElementById('bhType');
ed.innerHTML='<p id="hp">第一段用于悬停测试文字</p><p id="hq">第二段用于切换测试</p>';
const hp=document.getElementById('hp'),hq=document.getElementById('hq');
const move=async(el,x,y)=>{el.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:x,clientY:y}));await wait(120);};
let r=hp.getBoundingClientRect();await move(hp,r.left+30,r.top+r.height/2);
const firstTop=parseFloat(h.style.top),firstShow=h.classList.contains('show'),title1=ty.title;
const hr=h.getBoundingClientRect();
// 一路向左经过空白沟槽移向手柄
await move(ed,r.left-6,r.top+r.height/2);
const gapShow=h.classList.contains('show'),gapTop=parseFloat(h.style.top);
await move(ed,hr.left+hr.width/2,hr.top+hr.height/2);
const nearShow=h.classList.contains('show');
h.dispatchEvent(new MouseEvent('mouseenter',{bubbles:false}));
await wait(40);h.click();await wait(60);
const menu=!!document.querySelector('.blk-menu');
const menuEl=document.querySelector('.blk-menu');if(menuEl)menuEl.remove();
// 正常移动到下一段，手柄仍跟随
r=hq.getBoundingClientRect();await move(hq,r.left+30,r.top+r.height/2);
const secondTop=parseFloat(h.style.top),secondShow=h.classList.contains('show');
// 鼠标离开编辑区后延迟隐藏
ed.dispatchEvent(new MouseEvent('mouseleave',{bubbles:false}));await wait(720);
const hiddenAfterLeave=!h.classList.contains('show');
return{firstShow,title1,gapShow,gapTop,firstTop,nearShow,menu,secondShow,secondTop,secondMoved:Math.abs(secondTop-firstTop)>10,hiddenAfterLeave};})()`);
ok('T7 鼠标移向功能图标时手柄保持显示不跳动且可点击',
  t7 && t7.firstShow && t7.gapShow && t7.nearShow && t7.menu && Math.abs(t7.gapTop - t7.firstTop) < 1 && t7.secondShow && t7.secondMoved && t7.hiddenAfterLeave, JSON.stringify(t7));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
