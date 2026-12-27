import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9040;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9613;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r39e'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,150):''));};

// T1 列表菜单：重新/继续/修改编号，无修改样式
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li>甲</li><li>乙</li></ol>';const li=ed.querySelector('ol li');
li.getBoundingClientRect=()=>({left:100,top:100,width:60,height:20,bottom:120});
openListNumberMenu(li);const menu=document.querySelector('.ctx-menu');const txt=menu?menu.textContent:'';if(menu)menu.remove();
return{重新:txt.includes('重新编号'),继续:txt.includes('继续编号'),修改编号:txt.includes('修改编号'),无样式:!txt.includes('修改样式'),行数:(txt.match(/修改编号/g)||[]).length};})()`);
ok('T1 菜单含修改编号且无修改样式',t1&&t1.重新&&t1.继续&&t1.修改编号&&t1.无样式,JSON.stringify(t1));

// T2 修改编号生效（把第2项改成 10）
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<ol><li>一</li><li>二</li><li>三</li></ol>';
const ol=ed.querySelector('ol');const li=ol.children[1];
li.getBoundingClientRect=()=>({left:100,top:100,width:60,height:20,bottom:120});
openListNumberMenu(li);const items=[...document.querySelectorAll('.ctx-menu .ctx-item, .ctx-menu [class*=item]')];
const target=items.find(x=>x.textContent.includes('修改编号'));target&&target.click();
await wait(250);const inp=document.querySelector('#mInput');const hasModal=!!inp;
if(inp){inp.value='10';document.querySelector('[data-ok]').click();await wait(200);}
const sv=(ol.style.getPropertyValue('--ol-start')||'1');const start=Number(sv);
return{hasModal,start,olStyle:ol.getAttribute('style')||''};})()`);
ok('T2 修改编号可设置起始值',t2&&t2.hasModal&&t2.start===9,JSON.stringify(t2));

// T3 粘贴图片：alt 为空、无图注、左对齐
const t3=await ev(`(()=>{const d=document.createElement('div');d.setAttribute('id','t3box');document.body.appendChild(d);
d.innerHTML='<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="image"></p>';
normalizePastedImages(d);
const fig=d.querySelector('.img-blk');const img=fig?fig.querySelector('img'):null;
const align=fig?getComputedStyle(fig).textAlign:'';
d.remove();
return{hasFig:!!fig,alt:img?img.getAttribute('alt'):null,caps:fig?fig.querySelectorAll('figcaption').length:-1,align};})()`);
ok('T3 图片左对齐且无image图注',t3&&t3.hasFig&&t3.alt===''&&t3.caps===0&&t3.align==='left',JSON.stringify(t3));

// T4 连续回车序号连续、不重叠
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<ol><li>行1</li></ol>';
for(let i=0;i<5;i++){const cur=[...ed.querySelectorAll('ol > li')].pop();
const r=document.createRange();r.selectNodeContents(cur);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);
cur.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await wait(90);}
const lis=[...ed.querySelectorAll('ol > li')];const hs=lis.map(x=>Math.round(x.getBoundingClientRect().height));
const tops=lis.map(x=>Math.round(x.getBoundingClientRect().top));
const mono=tops.every((v,i)=>i===0||v>tops[i-1]);
return{n:lis.length,heights:hs,mono,minH:Math.min(...hs)};})()`);
ok('T4 连续回车序号连续不重叠',t4&&t4.n>=4&&t4.mono&&t4.minH>=20,JSON.stringify(t4));

// T5 Shift+Enter 列表内软换行不新增序号
const t5=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li id="l1">第一项</li></ol>';
const li=document.querySelector('#l1');const r=document.createRange();r.selectNodeContents(li);r.collapse(false);
const s=getSelection();s.removeAllRanges();s.addRange(r);
li.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true}));
return{liCount:ed.querySelectorAll('ol > li').length,hasBr:!!li.querySelector('br')};})()`);
ok('T5 Shift+Enter 软换行不新增序号',t5&&t5.liCount===1&&t5.hasBr,JSON.stringify(t5));

// T6 空列表项 Backspace 退出列表
const t6=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li>有内容</li><li id="e1"><br></li></ol>';
const li=document.querySelector('#e1');const r=document.createRange();r.selectNodeContents(li);r.collapse(false);
const s=getSelection();s.removeAllRanges();s.addRange(r);
li.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true,cancelable:true}));
return{liCount:ed.querySelectorAll('ol > li').length,pCount:ed.querySelectorAll(':scope > p').length};})()`);
ok('T6 空项Backspace退出列表',t6&&t6.liCount===1&&t6.pCount>=1,JSON.stringify(t6));

// T7 点击编辑区即聚焦
const t7=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p>内容</p>';
document.body.focus&&document.body.focus();
ed.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0}));
return{active:document.activeElement===ed};})()`);
ok('T7 点击即聚焦编辑器',t7&&t7.active,JSON.stringify(t7));

// T8 版本 V2.4
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T8 版本 V2.4 且日志已记录',t8&&t8.v==='V4.5.30'&&t8.has,JSON.stringify(t8));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
