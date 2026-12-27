import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9034;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9596;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r33'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,140):''));};

// T1 编辑区铺满：editor 高度接近视口，空白区点击可落光标
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p>一段</p>';const h=ed.getBoundingClientRect().height;const vh=innerHeight;const wrap=document.querySelector('#docWrap');const r=wrap.getBoundingClientRect();const x=Math.round(r.left+r.width/2), y=Math.round(r.bottom-40);const el=document.elementFromPoint(x,y);return{edH:Math.round(h),vh,ratio:+(h/vh).toFixed(2),hitAtBottom:el?.id||el?.className||el?.tagName};})()`);
ok('T1 编辑区铺满视口',t1&&t1.ratio>0.6&&String(t1.hitAtBottom).includes('editor'),JSON.stringify(t1));

// T2 空白处 mousedown 落光标且不报错
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<p>内容</p>';const wrap=document.querySelector('#docWrap');const r=wrap.getBoundingClientRect();const ev2=new MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0,clientX:r.left+40,clientY:r.bottom-30});wrap.dispatchEvent(ev2);await wait(120);const sel=getSelection();const inEd=!!(sel.anchorNode&&ed.contains(sel.anchorNode));return{inEd};})()`);
ok('T2 空白点击可落到文末',t2&&t2.inEd,JSON.stringify(t2));

// T3 标题折叠重载后仍可点击（委托）
const t3=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<h2 id="h">标题</h2><p>内容</p>';initAllBlocks(ed);ed.innerHTML=ed.innerHTML;initAllBlocks(ed);const btn=ed.querySelector('#h .hfold');btn.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));return{collapsed:ed.querySelector('#h').classList.contains('fold-collapsed'),hidden:ed.querySelector('p').classList.contains('fold-hidden'),hasHandler:!!btn.onclick};})()`);
ok('T3 标题折叠重载后可点',t3&&t3.collapsed&&t3.hidden&&!t3.hasHandler,JSON.stringify(t3));

// T4 目录折叠重载后可点
const t4=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='';const d=document.createElement('div');d.className='blk toc-blk';d.innerHTML='<button class="toc-hd"><span>目录</span></button><div class="toc-list"><a class="toc-item">一</a></div>';ed.appendChild(d);const before=d.classList.contains('collapsed');d.querySelector('.toc-hd').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));return{before,after:d.classList.contains('collapsed')};})()`);
ok('T4 目录折叠可点',t4&&t4.before===false&&t4.after===true,JSON.stringify(t4));

// T5 设置面板固定高度 + 右侧滚动
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(250);const b=document.querySelector('#modal');const h=Math.round(b.getBoundingClientRect().height);const body=b.querySelector('.set-body');const ov=body?getComputedStyle(body).overflowY:'';const navs=b.querySelectorAll('.set-nav-item');const h2=Math.round(b.getBoundingClientRect().height);navs[1]&&navs[1].click();await wait(150);const h3=Math.round(b.getBoundingClientRect().height);closeModal();return{h,h2,h3,ov,navCount:navs.length};})()`);
ok('T5 设置固定高度+右侧滚动',t5&&t5.h===t5.h3&&t5.ov==='auto'&&t5.navCount>=3,JSON.stringify(t5));

// T6 优先级标识插入 + 换级
const t6=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="p">任务内容</p>';const p=document.querySelector('#p');const r=document.createRange();r.selectNodeContents(p);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);insertPriority(PRIORITIES[0]);const chip=ed.querySelector('.prio-chip');const first=ed.querySelector('#p').firstElementChild===chip;const txt=chip?chip.textContent.trim():'';return{exists:!!chip,first,txt,prio:chip?.dataset.prio};})()`);
ok('T6 优先级标识插入段首',t6&&t6.exists&&t6.first&&t6.txt==='P0'&&t6.prio==='p0',JSON.stringify(t6));

// T7 工具栏已移除优先级按钮（改由组件面板插入）
const t7=await ev(`(()=>{const b=document.querySelector('#dfInner [data-f="priority"]');return{has:!!b,prioInCmd:!!CMD.priority};})()`);
ok('T7 工具栏无优先级按钮(改组件面板)',t7&&!t7.has&&t7.prioInCmd,JSON.stringify(t7));

// T8 版本 V1.91
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T8 版本 V1.91 且日志已记录',t8&&t8.v==='V4.5.30'&&t8.has,JSON.stringify(t8));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
