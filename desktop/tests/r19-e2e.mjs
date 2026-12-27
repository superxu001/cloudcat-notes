import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const PORT = 9015;
const server = spawn('python3', ['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9565;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r19'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[]; const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,105):''));};

// T1 链接序列化重开后仍绑定（核心回归）
const t1=await ev(`(async()=>{
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const ed=document.querySelector('#editor');
  ed.innerHTML='<p>链接：<a class="wiki-link" href="#b=btest001" data-bid="btest001">跳转</a></p><p id="tg">目标</p>';
  initAllBlocks(ed); await wait(150);
  document.querySelector('#tg').dataset.bid='btest001';
  // 模拟保存→重开：HTML 序列化后重新写入（内联事件丢失）
  const html=ed.innerHTML;
  ed.innerHTML=html; initAllBlocks(ed); refreshWikiLinks(); await wait(150);
  const a=ed.querySelector('a.wiki-link');
  return { bound:typeof a.onclick==='function'&&typeof a.onmousedown==='function', ce:a.getAttribute('contenteditable') };
})()`);
ok('T1 文档重开后链接重新绑定', t1&&t1.bound&&t1.ce==='false', JSON.stringify(t1));

// T2 高亮更强（1.6s）
const t2=await ev(`(()=>{const el=document.createElement('div');el.className='anchor-flash';document.body.appendChild(el);const cs=getComputedStyle(el);const d=cs.animationDuration;el.remove();return {d};})()`);
ok('T2 跳转高亮动画加强', t2&&parseFloat(t2.d)>=1.5, JSON.stringify(t2));

// T3 操作栏点击外部消失
const t3=await ev(`(async()=>{
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const ed=document.querySelector('#editor'); const tbl=blockTable(4,3); ed.innerHTML=''; ed.appendChild(tbl); initAllBlocks(ed); await wait(500);
  const rh=ed.querySelector('.tbl-rh'); rh.click(); await wait(100);
  const shown=document.querySelector('#tblBar').classList.contains('show');
  document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); await wait(100);
  return { shown, hidden:!document.querySelector('#tblBar').classList.contains('show') };
})()`);
ok('T3 操作栏点外部消失', t3&&t3.shown&&t3.hidden, JSON.stringify(t3));

// T4 手柄半可见 + 按表格位置对齐
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const ed=document.querySelector('#editor'); const tbl=blockTable(3,3); ed.innerHTML=''; ed.appendChild(tbl); initAllBlocks(ed); await wait(500);
  const rh=ed.querySelector('.tbl-rh'), rail=ed.querySelector('.tbl-rail'), sc=ed.querySelector('.tbl-scroll');
  return {op:parseFloat(getComputedStyle(rh).opacity), railTop:Math.round(rail.getBoundingClientRect().top), scrollTop:Math.round(sc.getBoundingClientRect().top)};
})()`);
ok('T4 手柄半可见且对齐表格', t4&&t4.op>=0.3&&Math.abs(t4.railTop-t4.scrollTop)<3, JSON.stringify(t4));

// T5 填色按钮位置在颜色按钮之后
const t5=await ev(`(()=>{const bs=[...document.querySelectorAll('#dfInner button')].map(b=>b.dataset.f);return {iColor:bs.indexOf('color'),iFill:bs.indexOf('cellcolor'),n:bs.length};})()`);
ok('T5 填色按钮位于颜色按钮之后', t5&&t5.iFill>t5.iColor&&t5.n>=20, JSON.stringify(t5));

// T6 头像圆形 + 上传控件
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const r=getComputedStyle(document.querySelector('.account .avatar')).borderRadius;
  openSettings(); await wait(250);
  const has=!!document.querySelector('#setAvatarUpload')&&!!document.querySelector('#setAvatarFile');
  closeModal(); return {r,has};})()`);
ok('T6 头像圆形且支持上传', t6&&parseFloat(t6.r)>=12&&t6.has, JSON.stringify(t6));

// T7 嵌套表格有删除入口
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const ed=document.querySelector('#editor');
  const outer=blockTable(3,3); ed.innerHTML=''; ed.appendChild(outer); initAllBlocks(ed); await wait(400);
  const td=outer.querySelector('td'); const inner=blockTable(2,2); td.appendChild(inner); initAllBlocks(outer); await wait(400);
  const del=inner.querySelector('.nested-del');
  const before=ed.querySelectorAll('.table-blk').length;
  if(del) del.click(); await wait(150);
  return {has:!!del, before, after:ed.querySelectorAll('.table-blk').length};})()`);
ok('T7 嵌套表格可删除', t7&&t7.has&&t7.after===t7.before-1, JSON.stringify(t7));

console.log('\n页面错误:', errs.length?errs.slice(0,3):'none');
console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
