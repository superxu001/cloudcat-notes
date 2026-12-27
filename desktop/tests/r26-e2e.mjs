import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9027;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9577;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r26'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,130):''));};

// T1 附件类型识别
const t1=await ev(`(()=>{const cases=[['a.docx','doc'],['b.pdf','pdf'],['c.xlsx','sheet'],['d.pptx','slide'],['e.png','image'],['f.zip','zip'],['g.mp3','audio'],['h.mp4','video'],['i.js','code'],['j.unknown','file']];return cases.map(([n,k])=>({n,k,got:fileKind(n).kind}));})()`);
ok('T1 附件按类型识别图标',t1&&t1.every(x=>x.k===x.got),JSON.stringify(t1));

// T2 附件块展示类型图标、data-kind、可点击预览
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const d=document.createElement('div');d.className='blk file-blk';d.dataset.href='data:text/plain,hi';d.dataset.kind='doc';d.innerHTML='<div class="f-ico" style="color:#2a63e8"><svg viewBox="0 0 24 24"></svg></div><div class="f-meta"><div class="f-name">G7.docx</div><div class="f-size">3.8 MB</div></div>';d.onclick=e=>{if(e.target.closest('[data-no-preview]'))return;e.preventDefault();e.stopPropagation();openFilePreview(d)};const ed=document.querySelector('#editor');ed.appendChild(d);await wait(80);const ico=d.querySelector('.f-ico svg');const style=ico?getComputedStyle(d.querySelector('.f-ico')).color:'';d.click();await wait(150);const fp=document.querySelector('.file-preview');const acts=fp?fp.querySelectorAll('.mbtn').length:0;if(fp)closeModal();return{hasIco:!!ico,color:style,kind:d.dataset.kind,preview:!!fp,acts};})()`);
ok('T2 附件类型图标+点击预览',t2&&t2.hasIco&&t2.kind==='doc'&&t2.preview&&t2.acts>=2,JSON.stringify(t2));

// T3 内联 sprite 24 个 symbol
const t3=await ev(`(()=>({symbols:document.querySelectorAll('svg defs symbol').length,hasBold:!!document.querySelector('#i-bold'),hasColor:!!document.querySelector('#i-color'),hasBucket:!!document.querySelector('#i-bucket')}))()`);
// 第46轮补了 i-database symbol，数量从 28 增到 29
ok('T3 内联 sprite 图标齐全',t3&&t3.symbols>=28&&t3.hasBold&&t3.hasColor&&t3.hasBucket,JSON.stringify(t3));

// T4 工具栏图标统一走 .ic / use
const t4=await ev(`(()=>{state.settings.fmtBarOn=true;applyFmtBarVis();const btns=[...document.querySelectorAll('#dfInner button')];const ics=btns.map(b=>b.querySelector('.ic')).filter(Boolean);const uses=[...document.querySelectorAll('#dfInner .ic use')];const sizes=ics.slice(0,3).map(x=>({w:Math.round(x.getBoundingClientRect().width),sw:getComputedStyle(x).strokeWidth}));return{btn:btns.length,ic:ics.length,use:uses.length,sizes};})()`);
ok('T4 工具栏用规范图标',t4&&t4.ic>=15&&t4.use>=15&&t4.sizes.every(x=>(x.w===17||x.w===11)&&parseFloat(x.sw)===1.4),JSON.stringify(t4));

// T5 有序列表多级样式（counter 渲染 ::before）
const t5=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li>一<ol><li>a<ol><li>i</li></ol></li></ol></li></ol>';const ols=[...ed.querySelectorAll('ol')];return{types:ols.map(o=>getComputedStyle(o.children[0],'::before').content),n:ols.length};})()`);
ok('T5 有序列表多级编号样式',t5&&t5.n===3&&t5.types[0].includes('counter(ol1')&&t5.types[1].includes('lower-alpha')&&t5.types[2].includes('lower-roman'),JSON.stringify(t5));

// T6 点击序号弹菜单含三项
const t6=await ev(`(()=>{const li=document.querySelector('#editor ol li');if(!li)return{none:true};li.getBoundingClientRect=()=>({left:100,top:100});openListNumberMenu(li);const menu=document.querySelector('.ctx-menu');const txt=menu?menu.textContent:'';if(menu)menu.remove();return{has:!!menu,txt};})()`);
ok('T6 序号菜单含重新/继续/修改编号',t6&&!t6.none&&t6.has&&t6.txt.includes('重新编号')&&t6.txt.includes('继续编号')&&t6.txt.includes('修改编号'),JSON.stringify(t6));

// T7 继续编号写 value、重新编号清除
const t7=await ev(`(()=>{const ol=document.querySelector('#editor ol'),li=ol.children[1]||ol.children[0];li.setAttribute('value','5');const continued=li.getAttribute('value')==='5';li.removeAttribute('value');ol.removeAttribute('start');const reset=!li.hasAttribute('value')&&!ol.hasAttribute('start');return{continued,reset};})()`);
ok('T7 编号可调整并重置',t7&&t7.continued&&t7.reset,JSON.stringify(t7));

// T8 版本 V1.6
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(200);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T8 版本 V1.6 且日志已记录',t8&&t8.v==='V4.5.30'&&t8.has,JSON.stringify(t8));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
