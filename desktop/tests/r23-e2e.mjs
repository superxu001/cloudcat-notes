import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9024;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9574;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r23'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,120):''));};

// T1 三栏目存在且顺序正确
const t1=await ev(`(()=>({g:[...document.querySelectorAll('.nav-group')].map(x=>x.dataset.group),hd:[...document.querySelectorAll('.nav-group-hd')].map(x=>x.textContent.trim().replace(/\\s+/g,''))}))()`);
ok('T1 侧栏三栏目 工作区/标签/工具',t1&&t1.g.join(',')==='workspace,tags,tools'&&t1.hd[0].startsWith('工作区')&&t1.hd[1].startsWith('标签')&&t1.hd[2].startsWith('工具'),JSON.stringify(t1));

// T2 工作区三项入口保留（id / data-view）
const t2=await ev(`(()=>({views:[...document.querySelectorAll('.nav-group[data-group="workspace"] .nav-item')].map(x=>x.dataset.view),cnt:!!document.querySelector('#cntAll')}))()`);
ok('T2 工作区入口 all/recent/star 保留',t2&&t2.views.join(',')==='all,recent,star'&&t2.cnt,JSON.stringify(t2));

// T3 侧栏标签列表：带色点 + 计数（先给文档构造标签，模拟真实数据）
const t3=await ev(`(()=>{const d=getDoc(activeDocId)||state.docs[0];d.tags=['工作','周报复盘'];renderSidebar();const els=[...document.querySelectorAll('#sideTagList .side-tag')];return{n:els.length,dots:els.filter(x=>x.querySelector('.tdot')).length,counts:els.every(x=>x.querySelector('.tcount')),txt:els.map(x=>x.textContent.trim())}})()`);
ok('T3 侧栏标签色点列表+计数',t3&&t3.n>=2&&t3.dots===t3.n&&t3.counts,JSON.stringify(t3));

// T4 点侧栏标签可筛选（tagFilter + tags 视图）
const t4=await ev(`(()=>{const el=document.querySelector('#sideTagList .side-tag');if(!el)return{none:true};const tag=el.dataset.sideTag;el.click();const on=[...document.querySelectorAll('#sideTagList .side-tag')].some(x=>x.dataset.sideTag===tag&&x.classList.contains('on'));const tf=state.tagFilter;const v=state.view;state.tagFilter='';state.view='all';renderSidebar();return{on,tf,v};})()`);
ok('T4 侧栏标签点击筛选',t4&&!t4.none&&t4.on&&t4.v==='tags'&&!!t4.tf,JSON.stringify(t4));

// T5 栏目默认常驻展开（无折叠箭头、无 collapsed 类）
const t5=await ev(`(()=>{const arrow=getComputedStyle(document.querySelector('.nav-group-hd .ng-arrow')).display;const anyCollapsed=$$('.nav-group').some(g=>g.classList.contains('collapsed'));return{arrow,anyCollapsed}})()`);
ok('T5 栏目默认常驻展开无折叠',t5&&t5.arrow==='none'&&!t5.anyCollapsed,JSON.stringify(t5));

// T6 工具栏目无「更多」按钮，主题/帮助在设置面板
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const moreGone=!document.querySelector('#btnMoreTools');openSettings();await wait(250);const hasTheme=document.querySelectorAll('[data-theme-set]').length===3;const hasHelp=!!document.querySelector('#setHelp');closeModal();return{moreGone,hasTheme,hasHelp};})()`);
ok('T6 更多已移除、主题/帮助在设置',t6&&t6.moreGone&&t6.hasTheme&&t6.hasHelp,JSON.stringify(t6));

// T7 面包屑三级、无图标、字号一致、末级加粗（构造两级文件夹路径）
const t7=await ev(`(()=>{let f1=state.folders.find(x=>x.name==='工作'&&!x.parentId);if(!f1){f1={id:'tf_'+Date.now(),name:'工作',parentId:null};state.folders.push(f1)}let f2=state.folders.find(x=>x.name==='周报'&&x.parentId===f1.id);if(!f2){f2={id:'tf_'+Date.now()+'b',name:'周报',parentId:f1.id};state.folders.push(f2)}const d=getDoc(activeDocId)||state.docs[0];d.folderId=f2.id;renderCrumbs();const c=[...document.querySelectorAll('#crumbs .crumb')];const sep=[...document.querySelectorAll('#crumbs .sep')];return{n:c.length,sep:sep.length,svg:document.querySelectorAll('#crumbs svg').length,fs:c.map(x=>getComputedStyle(x).fontSize),fw:c.map(x=>getComputedStyle(x).fontWeight),txt:c.map(x=>x.textContent.trim())}})()`);
ok('T7 面包屑三级/无图标/同字号/末级加粗',t7&&t7.n===3&&t7.sep===2&&t7.svg===0&&new Set(t7.fs.map(parseFloat)).size===1&&parseFloat(t7.fs[0])<=14&&parseInt(t7.fw[2])>=700,JSON.stringify(t7));

// T8 搜索框无 ⌘K 提示、蓝色按钮与输入框等高
const t8=await ev(`(()=>{const kbd=!!document.querySelector('.sb-search .kbd');const inp=document.querySelector('#searchInput');const add=document.querySelector('#btnNewDoc');return{kbd,inpH:Math.round(inp.getBoundingClientRect().height),addH:Math.round(add.getBoundingClientRect().height)}})()`);
ok('T8 无⌘K且按钮输入框等高',t8&&!t8.kbd&&Math.abs(t8.inpH-t8.addH)<=1,JSON.stringify(t8));

// T9 版本 V1.4 + 更新日志
const t9=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(250);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T9 版本 V1.4 且日志已记录',t9&&t9.v==='V4.5.30'&&t9.has,JSON.stringify(t9));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
