import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9046;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9628;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r45e'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,170):''));};

// T1 待办内优先级与文字同一行
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="t1p">设</p>';
const p=document.querySelector('#t1p');const r=document.createRange();r.selectNodeContents(p);r.collapse(false);
const s=getSelection();s.removeAllRanges();s.addRange(r);
insertPriority(PRIORITIES[0]);makeTodo();
const item=ed.querySelector('.todo-item');const tgt=item.querySelector('.todo-text');const chip=item.querySelector('.prio-chip');
if(!chip)return{noChip:1};
// 关键：chip 必须在 .todo-text 内（不在 todo-item 顶层）
const inText=!!chip.closest('.todo-text');
const lh=parseFloat(getComputedStyle(tgt).lineHeight);
const sameRow=Math.abs(chip.getBoundingClientRect().top-tgt.getBoundingClientRect().top)<lh;
return{inText,sameRow,disp:getComputedStyle(chip).display};})()`);
ok('T1 待办内优先级与文字同行',t1&&t1.inText&&t1.sameRow&&t1.disp==='inline-flex',JSON.stringify(t1));

// T2 新建表格无多余滚动条
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(2,3));initAllBlocks(ed);await wait(250);
const sc=ed.querySelector('.tbl-scroll');
return{scrollH:sc.scrollHeight,clientH:sc.clientHeight,overX:sc.scrollWidth-sc.clientWidth,overY:sc.scrollHeight-sc.clientHeight};})()`);
ok('T2 新建表格无多余滚动',t2&&t2.overX<=1&&t2.overY<=1,JSON.stringify(t2));

// T3 附件图标为回形针（不含文件夹路径）
const t3=await ev(`(()=>{const f=ICONS.file;
return{hasPin:/M20 11.5l-7.6 7.6/.test(f),noFolder:!/a2 2 0 012-2h4l2 2h6/.test(f)};})()`);
ok('T3 附件图标改为回形针',t3&&t3.hasPin&&t3.noFolder,JSON.stringify(t3));

// T4 智能助手默认关闭 + 开关生效
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const def=!!(state.settings&&state.settings.aiPanel);
// 打开面板看智能专区是否存在
const ed=document.querySelector('#editor');ed.innerHTML='<p><br></p>';
const p=ed.querySelector('p');const r=document.createRange();r.selectNodeContents(p);r.collapse(true);
const s=getSelection();s.removeAllRanges();s.addRange(r);openSlash();await wait(200);
const txt=document.querySelector('.slash')?document.querySelector('.slash').textContent:'';
const hidden=!txt.includes('智能专区');closeSlash();
// 打开设置看开关存在
openSettings();await wait(200);
const sw=document.querySelector('#aiSw');const hasSw=!!sw;const checked=sw?sw.checked:null;
// 打开开关后应出现
if(sw){sw.checked=true;sw.dispatchEvent(new Event('change'));}
await wait(150);closeModal();
openSlash();await wait(200);
const txt2=document.querySelector('.slash')?document.querySelector('.slash').textContent:'';
const shown=txt2.includes('智能专区');closeSlash();
state.settings.aiPanel=false;persist();
return{def,hidden,hasSw,checked,shown};})()`);
ok('T4 智能助手默认关闭且可开关',t4&&!t4.def&&t4.hidden&&t4.hasSw&&t4.checked===false&&t4.shown,JSON.stringify(t4));

// T5 无序→有序保留嵌套层级且缩进
const t5=await ev(`(()=>{const ed=document.querySelector('#editor');
ed.innerHTML='<ul><li id="p5">父项<ul id="sub5"><li>子项A</li><li>子项B</li></ul></li></ul>';initAllBlocks(ed);
const li=document.querySelector('#p5');const r=document.createRange();r.setStart(li.firstChild,1);r.collapse(true);
const s=getSelection();s.removeAllRanges();s.addRange(r);
swapListType('ol');
const outer=ed.querySelector('ol');const inner=ed.querySelector('ol ol');
const outerLi=outer.querySelector(':scope > li'),innerLi=inner?inner.querySelector('li'):null;
const indent=inner?parseFloat(getComputedStyle(inner).paddingLeft):0;
const deeper=innerLi&&outerLi?innerLi.getBoundingClientRect().left>outerLi.getBoundingClientRect().left:false;
return{outer:!!outer,inner:!!inner,innerTag:inner?inner.tagName:'',indent,deeper};})()`);
ok('T5 转有序保留嵌套且层级可见',t5&&t5.outer&&t5.inner&&t5.innerTag==='OL'&&t5.indent>=20&&t5.deeper,JSON.stringify(t5));

// T6 列表回车：序号存在且光标可用
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<ol><li>甲</li></ol>';initAllBlocks(ed);
const li=[...ed.querySelectorAll('ol>li')].pop();
const r=document.createRange();r.selectNodeContents(li);r.collapse(false);
const s=getSelection();s.removeAllRanges();s.addRange(r);
li.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await wait(120);
const lis=[...ed.querySelectorAll('ol>li')];const last=lis[lis.length-1];
const cs=getComputedStyle(last,'::before');
const sel=getSelection();
const inNewLi=sel.anchorNode?(sel.anchorNode===last||last.contains(sel.anchorNode)):false;
// 再输入文字，确认能打进去
document.execCommand('insertText',false,'乙');
return{count:lis.length,hasContent:last.textContent.replace(/\\u200B/g,'').trim()==='乙',inNewLi,markerContent:cs.content};})()`);
ok('T6 回车后序号与光标正常',t6&&t6.count===2&&t6.inNewLi&&t6.hasContent,JSON.stringify(t6));

// T7 数据表图标区别于普通表格
const t7=await ev(`(()=>{const d=ICONS.database,t=ICONS.table;
return{dbHasDots:/<circle/.test(d),tableNoDots:!/<circle/.test(t),diff:d!==t};})()`);
ok('T7 数据表图标与表格有差异',t7&&t7.dbHasDots&&t7.tableNoDots&&t7.diff,JSON.stringify(t7));

// T8 版本 V2.10
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T8 版本 V2.10 且日志已记录',t8&&t8.v==='V4.5.30'&&t8.has,JSON.stringify(t8));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
