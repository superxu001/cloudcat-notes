import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9023;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9573;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r22'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,105):''));};

// T1 嵌套表格删除按钮在表头上方常驻
const t1=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');const o=blockTable(3,3);ed.innerHTML='';ed.appendChild(o);initAllBlocks(ed);await wait(400);const inner=blockTable(2,2);o.querySelector('td').appendChild(inner);initAllBlocks(o);await wait(400);const nd=inner.querySelector('.nested-del');const cs=getComputedStyle(nd);return{has:!!nd,top:cs.top,op:cs.opacity,txt:nd?nd.textContent:''};})()`);
ok('T1 嵌套删除按钮常驻表头上方',t1&&t1.has&&parseFloat(t1.top)<0&&parseFloat(t1.op)>=0.99,JSON.stringify(t1));

// T2 悬停高亮很淡
const t2=await ev(`(()=>{const d=document.createElement('td');d.className='tbl-hover-line';document.body.appendChild(d);const bg=getComputedStyle(d).backgroundColor;d.remove();return{bg};})()`);
const m=/rgba?\(([^)]+)\)/.exec(t2.bg||''); const alpha=m?parseFloat(m[1].split(',')[3]||1):1;
ok('T2 悬停高亮为淡色',alpha<=0.04,JSON.stringify({...t2,alpha}));

// T3 上移下移不报错
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');const tbl=blockTable(4,3);ed.innerHTML='';ed.appendChild(tbl);initAllBlocks(ed);await wait(450);const rh=ed.querySelectorAll('.tbl-rh');rh[2].click();await wait(100);const before=[...ed.querySelectorAll('tbody tr')].map(r=>r.textContent.trim());const up=document.querySelector('#tblBar [data-op="rowup"]');if(up)up.click();await wait(150);const after=[...ed.querySelectorAll('tbody tr')].map(r=>r.textContent.trim());return{moved:before[1]===after[2]&&before[2]===after[1],has:!!up};})()`);
ok('T3 行上移可用（无 moveRow 报错）',t3&&t3.has&&t3.moved,JSON.stringify(t3));

// T4 点单元格不弹工具条，右键才弹
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');const tbl=blockTable(2,3);ed.innerHTML='';ed.appendChild(tbl);initAllBlocks(ed);await wait(450);const c=ed.querySelector('td');c.focus();await wait(150);const onFocus=document.querySelector('#cellBar').classList.contains('show');c.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));await wait(150);const onRight=document.querySelector('#cellBar').classList.contains('show');document.querySelector('#cellBar').classList.remove('show');return{onFocus,onRight};})()`);
ok('T4 点击输入不弹条、右键才弹',t4&&!t4.onFocus&&t4.onRight,JSON.stringify(t4));

// T5 头像预览 + 更换/删除，无路径 input
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(250);const prev=document.querySelector('#setAvatarPreview');const chg=document.querySelector('#setAvatarUpload');const rm=document.querySelector('#setAvatarRemove');const path=document.querySelector('#setAvatar');const closes=[...document.querySelectorAll('.modal-acts [data-close]')].length;closeModal();return{prev:!!prev,chg:!!chg,rm:!!rm,path:!!path,closes};})()`);
ok('T5 头像预览可换删且设置有关闭按钮',t5&&t5.prev&&t5.chg&&t5.rm&&!t5.path&&t5.closes>=2,JSON.stringify(t5));

// T6 收起态窄条显示头像
const t6=await ev(`(()=>{const a=document.querySelector('#miniAvatar');const b=document.querySelector('[data-mr="settings"]');return{has:!!a,inBtn:!!(b&&b.contains(a)),txt:a?a.textContent.trim():''};})()`);
ok('T6 收起态设置位显示头像',t6&&t6.has&&t6.inBtn,JSON.stringify(t6));

// T7 版本 V1.4
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(250);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T7 版本 V1.4 且日志已记录',t7&&t7.v==='V4.5.30'&&t7.has,JSON.stringify(t7));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
