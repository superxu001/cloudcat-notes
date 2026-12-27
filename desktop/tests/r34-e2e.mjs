import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9035;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9598;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r34'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,140):''));};

// T1 表格单元格内插入人员：留在单元格内，不跑到表格外
const t1=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(2,2));initAllBlocks(ed);const td=ed.querySelector('tbody tr td');td.textContent='';const r=document.createRange();r.selectNodeContents(td);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);state.people=['甲'];openWikiPicker({range:r.cloneRange()});await wait(150);const it=[...document.querySelectorAll('#wkPeople .wk-item')].find(x=>x.dataset.name==='甲');it&&it.click();await wait(200);const chip=ed.querySelector('.cc-person');return{inTable:!!(chip&&chip.closest('td')),outside:ed.querySelectorAll(':scope > .cc-person').length,person:chip?chip.dataset.person:''};})()`);
ok('T1 表格内人员不跑到表外',t1&&t1.inTable&&t1.outside===0&&t1.person==='甲',JSON.stringify(t1));

// T2 人员信息卡字段齐全
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<p><span class="cc-person" contenteditable="false" data-person="乙"><span class="cc-avatar">乙</span>乙</span></p>';openPersonCard(ed.querySelector('.cc-person'));await wait(200);const f=['#pcName','#pcPhone','#pcEmail','#pcDept','#pcNote','#pcChange'].map(s=>!!document.querySelector(s));closeModal();return{f};})()`);
ok('T2 人员信息卡字段齐全',t2&&t2.f.every(Boolean),JSON.stringify(t2));

// T3 保存人员信息
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<p><span class="cc-person" contenteditable="false" data-person="丙">丙</span></p>';openPersonCard(ed.querySelector('.cc-person'));await wait(200);document.querySelector('#pcPhone').value='139';document.querySelector('#pcEmail').value='a@b.c';document.querySelector('#pcSave').click();await wait(150);return{info:(state.peopleInfo||{})['丙']||null};})()`);
ok('T3 保存人员信息(手机/邮箱)',t3&&t3.info&&t3.info.phone==='139'&&t3.info.email==='a@b.c',JSON.stringify(t3));

// T4 信息卡可更换人员（按钮存在并可回到选择器）
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<p><span class="cc-person" contenteditable="false" data-person="丁">丁</span></p>';const chip=ed.querySelector('.cc-person');openPersonCard(chip);await wait(180);document.querySelector('#pcChange').click();await wait(200);const hasPicker=!!document.querySelector('.cc-person-input')||!!document.querySelector('#wikiBox');closeChipPop&&closeChipPop();closeModal&&closeModal();return{hasPicker};})()`);
ok('T4 信息卡可更换人员',t4&&t4.hasPicker,JSON.stringify(t4));

// T5 @面板输入不存在人员可新建
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<p>正文</p>';const p=ed.querySelector('p');const r=document.createRange();r.selectNodeContents(p);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);openWikiPicker({range:r.cloneRange()});await wait(120);const inp=document.querySelector('#wkSearch');inp.value='戊新人';inp.dispatchEvent(new Event('input',{bubbles:true}));await wait(150);const btn=document.querySelector('.wk-create');btn&&btn.click();await wait(200);const chip=ed.querySelector('.cc-person');return{hadCreate:!!btn,chip:chip?chip.dataset.person:'',inList:(state.people||[]).includes('戊新人')};})()`);
ok('T5 @面板可新建不存在人员',t5&&t5.hadCreate&&t5.chip==='戊新人'&&t5.inList,JSON.stringify(t5));

// T6 点人员 chip 打开信息卡（而非直接更换）
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<p><span class="cc-person" contenteditable="false" data-person="己">己</span></p>';const chip=ed.querySelector('.cc-person');chip.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));await wait(220);const isCard=!!document.querySelector('#pcPhone');const title=document.querySelector('#modal h3')?.textContent||'';closeModal();return{isCard,title};})()`);
ok('T6 点人员卡展示信息',t6&&t6.isCard,JSON.stringify(t6));

// T7 版本 V1.92
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T7 版本 V1.92 且日志已记录',t7&&t7.v==='V4.5.30'&&t7.has,JSON.stringify(t7));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
