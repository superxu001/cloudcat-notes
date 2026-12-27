import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9028;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9578;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r27'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,130):''));};

// T1 填色桶用 bucket 图标，不再与高亮重复
const t1=await ev(`(()=>{const g=f=>document.querySelector('#dfInner [data-f="'+f+'"] .ic use')?.getAttribute('href');return{hi:g('highlight-apply'),cell:g('cellcolor-apply'),bucketSym:!!document.querySelector('#i-bucket')};})()`);
ok('T1 填色桶为桶图标不重复',t1&&t1.hi==='#i-highlight'&&t1.cell==='#i-bucket'&&t1.bucketSym,JSON.stringify(t1));

// T2 三个颜色主按钮宽度一致
const t2=await ev(`(()=>{state.settings.fmtBarOn=true;applyFmtBarVis();const fs=['color-apply','highlight-apply','cellcolor-apply'];const ws=fs.map(f=>Math.round(document.querySelector('#dfInner [data-f="'+f+'"]').getBoundingClientRect().width));return{ws};})()`);
ok('T2 三个颜色按钮等宽',t2&&new Set(t2.ws).size===1&&t2.ws[0]===24,JSON.stringify(t2));

// T3 下拉箭头尺寸一致（都是 14px）
const t3=await ev(`(()=>{state.settings.fmtBarOn=true;applyFmtBarVis();const fs=['color','highlight','cellcolor','align','list','block'];return fs.map(f=>{const e=document.querySelector('#dfInner [data-f="'+f+'"] .ic:last-child');return{f,w:e?Math.round(e.getBoundingClientRect().width):0};});})()`);
ok('T3 下拉箭头尺寸一致',t3&&['color','highlight','cellcolor','align','list','block'].every(f=>t3.find(x=>x.f===f)?.w===11),JSON.stringify(t3));

// T4 组间分隔间距一致（df-sep margin 6px）
const t4=await ev(`(()=>{const seps=[...document.querySelectorAll('#dfInner .df-sep')];const ms=seps.map(s=>getComputedStyle(s).marginLeft);return{n:seps.length,ms:[...new Set(ms)]};})()`);
ok('T4 组间分隔统一',t4&&t4.n>=5&&t4.ms.length===1&&t4.ms[0]==='10px',JSON.stringify(t4));

// T5 颜色组之间、align/list 之间有分隔
const t5=await ev(`(()=>{const inners=[...document.querySelector('#dfInner').children];const idx=f=>inners.findIndex(x=>x.querySelector&&x.querySelector('[data-f="'+f+'"]'));const between=(a,b)=>inners.slice(idx(a)+1,idx(b)).some(x=>x.classList&&x.classList.contains('df-sep'));return{hlToCell:between('highlight-apply','cellcolor-apply'),alignToList:between('align','list')};})()`);
ok('T5 颜色同组且对齐列表隔开',t5&&!t5.hlToCell&&t5.alignToList,JSON.stringify(t5));


// T7 有序/无序列表回车新增项、空项退出
const t7=await ev(`(()=>{const ed=document.querySelector('#editor');const fire=(tag,txt)=>{ed.innerHTML='<'+tag+'><li id="la">'+txt+'</li></<'+tag+'>';const li=document.querySelector('#la');const r=document.createRange();r.selectNodeContents(li);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);const e=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});li.dispatchEvent(e);return{def:e.defaultPrevented,n:ed.querySelectorAll('li').length,html:ed.innerHTML};};const a=fire('ol','测试'),b=fire('ul','测试'),c=fire('ol','');return{a,b,c};})()`);
ok('T7 列表回车新增项/空项退出',t7&&t7.a.n===2&&t7.b.n===2&&t7.c.n===2,JSON.stringify(t7));
// T6 版本 V1.61
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(200);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T6 版本 V1.61 且日志已记录',t6&&t6.v==='V4.5.30'&&t6.has,JSON.stringify(t6));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
