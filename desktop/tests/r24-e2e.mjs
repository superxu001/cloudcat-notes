import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9025;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9575;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r24'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,120):''));};

// T1 蓝色按钮与搜索框等高 + 无 ⌘K
const t1=await ev(`(()=>{const i=document.querySelector('#searchInput'),b=document.querySelector('#btnNewDoc');return{kbd:!!document.querySelector('.sb-search .kbd'),ih:Math.round(i.getBoundingClientRect().height),bh:Math.round(b.getBoundingClientRect().height)}})()`);
ok('T1 按钮输入框等高且无⌘K',t1&&!t1.kbd&&Math.abs(t1.ih-t1.bh)<=1,JSON.stringify(t1));

// T2 工具栏目无「更多」按钮
const t2=await ev(`(()=>({more:!!document.querySelector('#btnMoreTools'),tools:[...document.querySelectorAll('.nav-group[data-group="tools"] .nav-item')].map(x=>x.dataset.view||x.textContent.trim())}))()`);
ok('T2 工具栏目无更多按钮',t2&&!t2.more&&!t2.tools.includes('calendar')&&t2.tools.includes('trash'),JSON.stringify(t2));

// T3 主题/帮助在设置面板
const t3=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const footTheme=!!document.querySelector('#btnTheme'),footHelp=!!document.querySelector('#btnHelp');openSettings();await wait(200);const theme=document.querySelectorAll('[data-theme-set]').length===3,help=!!document.querySelector('#setHelp');closeModal();return{footTheme,footHelp,theme,help};})()`);
ok('T3 主题/帮助收进设置',t3&&!t3.footTheme&&!t3.footHelp&&t3.theme&&t3.help,JSON.stringify(t3));

// T4 面包屑字号收小(<=14)且级间 gap>=10
const t4=await ev(`(()=>{let f1=state.folders.find(x=>x.name==='工作'&&!x.parentId);if(!f1){f1={id:'t24a',name:'工作',parentId:null};state.folders.push(f1)}let f2=state.folders.find(x=>x.name==='周报'&&x.parentId===f1.id);if(!f2){f2={id:'t24b',name:'周报',parentId:f1.id};state.folders.push(f2)}const d=getDoc(activeDocId)||state.docs[0];d.folderId=f2.id;renderCrumbs();const c=[...document.querySelectorAll('#crumbs .crumb')];return{n:c.length,fs:parseFloat(getComputedStyle(c[0]).fontSize),gap:parseFloat(getComputedStyle(document.querySelector('.crumbs')).gap),svg:document.querySelectorAll('#crumbs svg').length}})()`);
ok('T4 面包屑小字号+大间距',t4&&t4.n===3&&t4.fs<=14&&t4.gap>=10&&t4.svg===0,JSON.stringify(t4));

// T5 标题下标签 + 右侧更新于/字数、无创建时间
const t5=await ev(`(()=>{const d=getDoc(activeDocId)||state.docs[0];d.tags=d.tags&&d.tags.length?d.tags:['测试标签'];renderMeta();const m=document.querySelector('#docMeta');const txt=m.textContent;const info=m.querySelector('.meta-info-row');const row=m.querySelector('.tag-row');return{noCreate:!txt.includes('创建于'),hasUpdate:txt.includes('更新于'),hasWord:txt.includes('字'),infoRight:info?getComputedStyle(info).justifyContent:'',tagRow:!!row};})()`);
ok('T5 标题下标签+右侧更新于字数无创建时间',t5&&t5.noCreate&&t5.hasUpdate&&t5.hasWord&&/end$/.test(t5.infoRight)&&t5.tagRow,JSON.stringify(t5));

// T6 侧栏字号加大（nav-item>=14, group-hd>=13）
const t6=await ev(`(()=>{const nav=parseFloat(getComputedStyle(document.querySelector('.nav-item')).fontSize);const hd=parseFloat(getComputedStyle(document.querySelector('.nav-group-hd')).fontSize);const arrow=getComputedStyle(document.querySelector('.ng-arrow')).display;return{nav,hd,arrow}})()`);
ok('T6 字号加大且无折叠箭头',t6&&t6.nav>=14&&t6.hd>=13&&t6.arrow==='none',JSON.stringify(t6));

// T7 标签默认前 3 个 + 更多可展开
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const d=getDoc(activeDocId)||state.docs[0];d.tags=['工作','周报','设计','产品','归档'];renderSidebar();await wait(60);const before=$$('#sideTagList .side-tag').length;const more=document.querySelector('#sideTagMore');const moreTxt=more?more.textContent.trim():'';if(more)more.click();await wait(60);const after=$$('#sideTagList .side-tag').length;const canCollapse=!!document.querySelector('#sideTagMore');return{before,after,moreTxt,canCollapse};})()`);
ok('T7 标签默认前3个其余可展开',t7&&t7.before===3&&t7.after===5&&t7.moreTxt.includes('展开')&&t7.canCollapse,JSON.stringify(t7));

// T8 版本 V1.4
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(200);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T8 版本 V1.4 且日志已记录',t8&&t8.v==='V4.5.30'&&t8.has,JSON.stringify(t8));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
