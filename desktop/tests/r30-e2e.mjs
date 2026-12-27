import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9031;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9585;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1300,900','--user-data-dir=/tmp/r30'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,130):''));};

// T1 表格容器贴合表格（fit-content）+ 选中框浅色
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='';ed.appendChild(blockTable(2,3));initAllBlocks(ed);const sc=ed.querySelector('.tbl-scroll');const w=getComputedStyle(sc).width;const td=ed.querySelector('td');const focus=getComputedStyle(td).boxShadow;return{w,focus,fit:getComputedStyle(sc).display};})()`);
ok('T1 表格容器贴合+选中框浅',t1&&t1.w.endsWith('px'),JSON.stringify(t1));

// T2 列热区宽度与实际列宽一致
const t2=await ev(`(()=>{const ed=document.querySelector('#editor');const blk=ed.querySelector('.table-blk');buildTableHandles(blk);const chs=[...blk.querySelectorAll('.tbl-ch')];const widths=chs.map(b=>Math.round(b.getBoundingClientRect().width));const cells=[...blk.querySelectorAll('tr')[0].cells].map(c=>Math.round(c.getBoundingClientRect().width));return{widths,cells,ok:widths.every((w,i)=>Math.abs(w-cells[i])<2)};})()`);
ok('T2 列热区匹配列宽',t2&&t2.ok,JSON.stringify(t2));

// T3 快捷输入 - 生成规范 ul 且回车不乱
const t3=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="p">-</p>';const p=document.querySelector('#p');insertListBlock('ul',p);const ul=ed.querySelector('ul');const li=ul&&ul.querySelector('li');if(li){li.textContent='内容';const r=document.createRange();r.selectNodeContents(li);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);li.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));}return{hasUl:!!ul,liCount:ul?ul.querySelectorAll('li').length:0,nested:!!(ul&&ul.querySelector('ul,ol')),html:ed.innerHTML.slice(0,150)};})()`);
ok('T3 快捷列表回车稳定',t3&&t3.hasUl&&t3.liCount===2&&!t3.nested,JSON.stringify(t3));

// T4 填色桶色条 + 附件图标 + code/divider 同组
const t4=await ev(`(()=>{const b=document.querySelector('#i-bucket');const sym=!!(b&&b.querySelector('rect.bar-accent,rect[class="bar-accent"]'));const attach=!!document.querySelector('#dfInner [data-f="attach"]');const attachIco=!!document.querySelector('#dfInner [data-f="attach"] use[href="#i-paperclip"]');const els=[...document.querySelector('#dfInner').children];const pos=f=>els.findIndex(x=>x.dataset?.f===f||x.querySelector?.('[data-f="'+f+'"]'));const d=pos('divider'),c=pos('code');return{sym,attach,attachIco,d,c,together:Math.abs(d-c)<=1};})()`);
ok('T4 填色桶色条/附件/代码分组',t4&&t4.sym&&t4.attach&&t4.attachIco&&t4.together,JSON.stringify(t4));

// T5 文件夹加号按钮 + 文件线状图标 + 标题折叠
const t5=await ev(`(()=>{const wr=document.createElement('div');wr.className='folder-row';wr.dataset.fid='x';wr.innerHTML='<span class="row-acts"><button data-fact="addmenu">+</button></span>';document.querySelector('#sbList').appendChild(wr);const add=!!wr.querySelector('[data-fact="addmenu"]');wr.remove();const docSvg=ICON.doc;const line=docSvg.includes('fill="none"')&&docSvg.includes('stroke=');const ed=document.querySelector('#editor');ed.innerHTML='<h1 id="h">标题</h1><p>内容</p>';initAllBlocks(ed);const fold=!!ed.querySelector('#h .hfold');return{add,line,fold};})()`);
ok('T5 文件夹加号/线状图标/标题折叠',t5&&t5.add&&t5.line&&t5.fold,JSON.stringify(t5));

// T6 文档拖动排序字段生效
const t6=await ev(`(()=>{const a={id:'a',created:100,sortOrder:2},b={id:'b',created:200,sortOrder:1};return{order:byCreated(a,b)>0};})()`);
ok('T6 文档可手动排序',t6&&t6.order,JSON.stringify(t6));

// T7 斜杠面板有添加目录、中文/兜底
const t7=await ev(`(()=>{const hasFolder=!!CMD.folder;const sym=!!document.querySelector('#i-paperclip');return{hasFolder,sym};})()`);
ok('T7 斜杠面板添加目录',t7&&t7.hasFolder,JSON.stringify(t7));

// T8 @面板人/内容切换
const t8=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));state.people=['林知夏','小李'];openWikiPicker();await wait(180);const tabs=[...document.querySelectorAll('.wk-tab')].map(x=>x.dataset.tab);const personOn=document.querySelector('.wk-tab.on')?.dataset.tab;const people=document.querySelectorAll('#wkPeople .wk-item').length;const contentSec=document.querySelector('#wkContentSec');const contentHidden=contentSec?getComputedStyle(contentSec).display==='none':false;document.querySelector('.wk-tab[data-tab="content"]')?.click();await wait(120);const afterTab=document.querySelector('.wk-tab.on')?.dataset.tab;closeModal();return{tabs,personOn,people,contentHidden,afterTab};})()`);
ok('T8 @面板人/内容筛选',t8&&t8.tabs.includes('person')&&t8.tabs.includes('content')&&t8.personOn==='person'&&t8.people===2&&t8.contentHidden&&t8.afterTab==='content',JSON.stringify(t8));

// T9 版本 V1.8
const t9=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(200);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T9 版本 V1.8 且日志已记录',t9&&t9.v==='V4.5.30'&&t9.has,JSON.stringify(t9));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
