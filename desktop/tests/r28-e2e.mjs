import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9029;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9579;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r28'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,130):''));};

// T1 字号按钮无箭头、显示当前 px
const t1=await ev(`(()=>{const b=document.querySelector('#dfInner [data-f="size"]');return{txt:b?.textContent.trim(),caret:!!b?.querySelector('.ic use[href="#i-chev"]'),title:b?.title};})()`);
ok('T1 字号无箭头显示px',t1&&/^[0-9]+px$/.test(t1.txt||'')&&!t1.caret&&t1.title.includes('自定义'),JSON.stringify(t1));

// T2 字号面板含自定义输入
const t2=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));document.querySelector('#dfInner [data-f="size"]').click();await wait(150);const p=document.querySelector('.size-palette');const inp=p&&p.querySelector('#sizeCustom');const ok=p&&p.querySelector('#sizeCustomOk');if(p)p.remove();return{has:!!p,inp:!!inp,ok:!!ok};})()`);
ok('T2 字号面板含自定义输入',t2&&t2.has&&t2.inp&&t2.ok,JSON.stringify(t2));

// T3 自定义字号只作用于选中文字（不改全局）
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');const old=ed.innerHTML;
ed.innerHTML='<p>这段文字会被选中</p>';initAllBlocks(ed);await wait(200);
const p=ed.querySelector('p');const r=document.createRange();r.selectNodeContents(p);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);await wait(150);
document.querySelector('#dfInner [data-f="size"]').click();await wait(150);
const inp=document.querySelector('#sizeCustom');inp.value='40';document.querySelector('#sizeCustomOk').click();await wait(300);
const span=[...ed.querySelectorAll('span[style*="font-size"]')].find(x=>x.textContent.includes('这段文字'));
const b=document.querySelector('#dfInner [data-f="size"]');
const out={txt:b?b.textContent.trim():'',saved:state.settings.docFontSize||'',span:span?span.style.fontSize:'',docFs:getComputedStyle(document.documentElement).getPropertyValue('--doc-fs').trim()};
ed.innerHTML=old;initAllBlocks(ed);return out;})()`);
ok('T3 自定义字号仅作用于选区',t3&&t3.span==='40px'&&t3.saved===''&&t3.txt==='16px'&&t3.docFs==='16px',JSON.stringify(t3));

// T4 恢复默认字号
const t4=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));document.querySelector('#dfInner [data-f="size"]').click();await wait(120);const def=document.querySelector('.size-palette [data-size="0"]');def.click();await wait(200);return{txt:document.querySelector('#dfInner [data-f="size"]').textContent.trim(),saved:state.settings.docFontSize};})()`);
ok('T4 默认字号恢复16px',t4&&t4.txt==='16px'&&!t4.saved,JSON.stringify(t4));

// T5 颜色箭头紧贴主体（split 内 caret 10px、margin-left -2）
const t5=await ev(`(()=>{state.settings.fmtBarOn=true;applyFmtBarVis();const sp=document.querySelector('#dfInner .df-split');const main=sp.querySelector('.df-main'),caret=sp.querySelector('.df-caret');const mr=main.getBoundingClientRect(),cr=caret.getBoundingClientRect();return{gap:Math.round(cr.left-mr.right),caretW:Math.round(cr.width),icW:Math.round(caret.querySelector('.ic').getBoundingClientRect().width)};})()`);
ok('T5 箭头紧贴主体',t5&&t5.gap<=0&&t5.caretW===14&&t5.icW===11,JSON.stringify(t5));

// T6 分组顺序：正文/字号在最前，颜色高亮同组，单元格颜色独立组
const t6=await ev(`(()=>{const els=[...document.querySelector('#dfInner').children];const pos=f=>els.findIndex(x=>{const b=x.querySelector&&x.querySelector('[data-f="'+f+'"]');const y=x.dataset&&x.dataset.f;return y===f||!!b;});const seps=els.map((x,i)=>x.classList?.contains('df-sep')?i:-1).filter(i=>i>=0);return{block:pos('block'),size:pos('size'),color:pos('color-apply'),hi:pos('highlight-apply'),cell:pos('cellcolor-apply'),seps:seps.slice(0,6)};})()`);
ok('T6 分组顺序正确',t6&&t6.block===0&&t6.size===2&&t6.color>2&&t6.hi>t6.color&&t6.cell>t6.hi&&t6.seps.includes(1)&&t6.seps.includes(3),JSON.stringify(t6));

// T7 引号/分隔线图标为语雀风格
const t7=await ev(`(()=>{const q=document.querySelector('#i-quote'),d=document.querySelector('#i-divider');return{quote:q?q.innerHTML:'',divider:d?d.innerHTML:''};})()`);
ok('T7 引号分隔线图标已更新',t7&&t7.quote.includes('c-2 0')&&t7.divider.includes('M4 12h16'),JSON.stringify(t7));

// T8 版本 V1.62
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(200);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T8 版本 V1.62 且日志已记录',t8&&t8.v==='V4.5.30'&&t8.has,JSON.stringify(t8));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
