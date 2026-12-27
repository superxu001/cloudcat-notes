import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9044;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9624;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r43e'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,160):''));};

// T1 有序列表专用图标
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li>一</li></ol>';initAllBlocks(ed);
const b=blockTypeBadge(ed.querySelector('ol'));return{cls:b.cls,label:b.label,hasSvg:/<svg/.test(b.html),isT:b.html==='T'};})()`);
ok('T1 有序列表用专用图标',t1&&t1.hasSvg&&!t1.isT&&t1.cls==='lst'&&t1.label==='有序列表',JSON.stringify(t1));

// T2 无序列表专用图标
const t2=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ul><li>一</li></ul>';
const b=blockTypeBadge(ed.querySelector('ul'));return{cls:b.cls,label:b.label,hasSvg:/<svg/.test(b.html),isT:b.html==='T'};})()`);
ok('T2 无序列表用专用图标',t2&&t2.hasSvg&&!t2.isT&&t2.cls==='lst'&&t2.label==='无序列表',JSON.stringify(t2));

// T3 人员弹窗：姓名不重复 + 无底部阴影
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<p><span class="cc-chip cc-person" contenteditable="false" data-person="陈一诺"><span class="cc-avatar" style="--c:hsl(350,60%,45%)">康</span>陈一诺</span></p>';
const chip=ed.querySelector('.cc-person');openPersonCard(chip);await wait(250);
const av=document.querySelector('.pc-avatar');const avText=av?av.textContent.trim():'';
const head=document.querySelector('.pc-head');const headText=head?head.textContent.replace(/\\s+/g,' ').trim():'';
const acts=document.querySelector('.modal-acts');const shadow=acts?getComputedStyle(acts).boxShadow:'';
closeModal();
return{avText,nameCount:(headText.match(/陈一诺/g)||[]).length,shadow:shadow==='none'||shadow===''};})()`);
ok('T3 人员弹窗姓名不重复且无羽化阴影',t3&&t3.avText==='康'&&t3.nameCount===1&&t3.shadow,JSON.stringify(t3));

// T4 日期提醒 → 闹钟 + 相对时间 + 橙色
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<p id="dp">正文</p>';const p=document.querySelector('#dp');
const r=document.createRange();r.selectNodeContents(p);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);
const tm=new Date();tm.setDate(tm.getDate()+1);
const iso=tm.getFullYear()+'-'+String(tm.getMonth()+1).padStart(2,'0')+'-'+String(tm.getDate()).padStart(2,'0');
insertDateChip(iso, iso+' 14:00');await wait(200);
const chip=ed.querySelector('.cc-date');if(!chip)return{no:1};
const cs=getComputedStyle(chip);const txt=chip.textContent.trim();const hasClock=!!chip.querySelector('.cc-ico svg path');
return{hasRemind:chip.classList.contains('has-remind'),txt,hasClock,color:cs.color,bg:cs.backgroundColor};})()`);
ok('T4 提醒显示闹钟与相对时间',t4&&t4.hasRemind&&/明天\s*14:00/.test(t4.txt)&&t4.hasClock&&/232, 115, 12|e8730c/i.test(t4.color),JSON.stringify(t4));

// T4b 普通日期仍是日历图标
const t4b=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="dp2">正文</p>';const p=document.querySelector('#dp2');
const r=document.createRange();r.selectNodeContents(p);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);
insertDateChip('2026-12-20');
const chip=ed.querySelector('.cc-date');return{remind:!!chip.dataset.remind,txt:chip.textContent.trim(),cls:chip.className};})()`);
ok('T4b 普通日期不自带提醒',t4b&&!t4b.remind&&/12月20日/.test(t4b.txt),JSON.stringify(t4b));

// T5 表格单元格内可唤起组件面板
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(2,2));initAllBlocks(ed);
const td=ed.querySelector('tbody tr td');td.innerHTML='';
const r=document.createRange();r.selectNodeContents(td);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);
td.dispatchEvent(new KeyboardEvent('keydown',{key:'/',bubbles:true,cancelable:true}));await wait(250);
const open=slashState.open;const shown=document.querySelector('.slash')?document.querySelector('.slash').classList.contains('show'):false;
if(open)closeSlash();
return{open,shown,cellText:td.textContent};})()`);
ok('T5 表格内可唤起组件面板',t5&&t5.open&&t5.shown&&t5.cellText.includes('/'),JSON.stringify(t5));

// T6 表格内顿号也可唤起
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(2,2));initAllBlocks(ed);
const td=ed.querySelector('tbody tr td');td.innerHTML='、';
const tn=td.firstChild;const r=document.createRange();r.setStart(tn,1);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);
td.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'、'}));await wait(250);
const open=slashState.open;if(open)closeSlash();
return{open,txt:td.textContent};})()`);
ok('T6 表格内顿号可唤起',t6&&t6.open&&t6.txt==='/',JSON.stringify(t6));

// T7 版本 V2.8
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T7 版本 V2.8 且日志已记录',t7&&t7.v==='V4.5.30'&&t7.has,JSON.stringify(t7));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
