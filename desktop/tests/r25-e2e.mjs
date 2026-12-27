import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9026;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9576;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r25'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,130):''));};

// T1 拖当前表格只影响当前表格，其他表格列宽不变
const t1=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(2,3));const t1=ed.querySelector('table');ed.appendChild(blockTable(2,3));const t2=ed.querySelectorAll('table')[1];initAllBlocks(ed);await wait(350);const cols=t=>[...t.querySelectorAll('col')].map(c=>parseFloat(c.style.width)||0);const b1=[...t1.rows[0].cells].map(c=>c.getBoundingClientRect().width),b2=cols(t2);startColDrag({button:0,clientX:100,pointerId:1,preventDefault(){},stopPropagation(){},target:{setPointerCapture(){},releasePointerCapture(){}}},t1,0);document.dispatchEvent(new PointerEvent('pointermove',{clientX:170,bubbles:true}));document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));await wait(120);const a1=cols(t1),a2=cols(t2);return{b1,a1,b2,a2,px:String(t1.style.width),scroll:getComputedStyle(t1.closest('.tbl-scroll')).overflowX};})()`);
ok('T1 表格宽度独立+超宽可滚动',t1&&t1.px.endsWith('px')&&t1.a1[0]>t1.b1[0]+50&&Math.abs(t1.a1[1]-t1.b1[1])<1&&Math.abs(t1.a1[2]-t1.b1[2])<1&&t1.a2.every((w,i)=>Math.abs(w-t1.b2[i])<1)&&t1.scroll==='auto',JSON.stringify(t1));

// T2 无隐藏手柄线（hover 才显示）
const t2=await ev(`(()=>{const ed=document.querySelector('#editor');const h=ed.querySelector('.col-handle');if(!h)return{none:true};const cs=getComputedStyle(h,'::after');return{bg:cs.backgroundColor};})()`);
ok('T2 手柄线默认透明不残留',t2&&!t2.none&&(t2.bg==='rgba(0, 0, 0, 0)'||t2.bg==='transparent'),JSON.stringify(t2));

// T3 点击单元格不显示 tbl-tools（focus-within 已去掉）
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');const tbl=ed.querySelector('.table-blk')||ed.querySelector('.table-blk');if(!tbl)return{none:true};const td=tbl.querySelector('td');td.click();td.focus();await wait(120);const tools=tbl.querySelector('.tbl-tools');const d=getComputedStyle(tools).display;return{d};})()`);
ok('T3 点单元格不常驻显示tbl工具条',t3&&!t3.none&&t3.d==='none',JSON.stringify(t3));

// T4 工具栏无 insert 按钮
const t4=await ev(`(()=>({insert:!!document.querySelector('#dfInner [data-f="insert"]'),total:document.querySelectorAll('#dfInner button').length}))()`);
ok('T4 工具栏插入按钮已移除',t4&&!t4.insert&&t4.total===25,JSON.stringify(t4));

// T5 填色桶主按钮带当前色 + 三角
const t5=await ev(`(()=>{const main=document.querySelector('#dfInner [data-f="cellcolor-apply"]');const caret=document.querySelector('#dfInner [data-f="cellcolor"]');const bar=main&&(main.querySelector('.cbar')||main.querySelector('.ic use[href="#i-bucket"]'));const accent=main&&main.querySelector('.ic');return{main:!!main,caret:!!caret,bar:!!bar,bg:accent?getComputedStyle(accent).getPropertyValue('--accent').trim():'',caretSVG:caret?!!caret.querySelector('svg'):false};})()`);
ok('T5 填色桶主按钮带色+三角',t5&&t5.main&&t5.caret&&t5.bar&&t5.caretSVG&&t5.bg!=='rgba(0, 0, 0, 0)',JSON.stringify(t5));

// T6 选中一整行后点填色桶主按钮，整行单元格上色
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));state.settings.lastCellBg='#fff7e6';const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(3,3));initAllBlocks(ed);await wait(300);const blk=ed.querySelector('.table-blk');selectTableRow(blk,1);await wait(80);const row=[...blk.querySelectorAll('tbody tr')][1];const before=[...row.cells].map(c=>c.style.backgroundColor);document.querySelector('#dfInner [data-f="cellcolor-apply"]').click();await wait(80);const after=[...row.cells].map(c=>c.style.backgroundColor);const other=[...blk.querySelectorAll('tbody tr')[0].cells].map(c=>c.style.backgroundColor);return{before,after,other};})()`);
ok('T6 选中整行点填色桶整行生效',t6&&t6.after.every(x=>x==='rgb(255, 247, 230)')&&t6.other.every(x=>!x),JSON.stringify(t6));

// T7 选中整列后三角选色也生效
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');const blk=ed.querySelector('.table-blk');selectTableCol(blk,0);await wait(80);const apply=window.__lastCellApply;document.querySelector('#dfInner [data-f="cellcolor"]').click();await wait(120);const p=document.querySelector('.palette.p-rich');const sw=p&&p.querySelector('.p-sw[data-c="#595959"]');if(sw)sw.click();await wait(80);const col=[...blk.querySelectorAll('tbody tr')].map(r=>r.cells[0].style.backgroundColor);return{hasPanel:!!p,hasSw:!!sw,col};})()`);
ok('T7 选中整列三角选色生效',t7&&t7.hasPanel&&t7.hasSw&&t7.col.every(x=>x==='rgb(89, 89, 89)'),JSON.stringify(t7));

// T8 版本 V1.5
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(200);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T8 版本 V1.5 且日志已记录',t8&&t8.v==='V4.5.30'&&t8.has,JSON.stringify(t8));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
