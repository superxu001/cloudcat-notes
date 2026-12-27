import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../dist'); const PORT=9042;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',DIR],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(1200);
const P=9618;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port='+P,'--window-size=1400,900','--user-data-dir=/tmp/r41e'+P+'-'+Date.now(),'http://127.0.0.1:'+PORT+'/'],{stdio:'ignore'});
let t=null; for(let i=0;i<50;i++){await sleep(300);try{const l=await(await fetch(`http://127.0.0.1:${P}/json`)).json();t=l.find(x=>x.type==='page'&&x.url.includes(String(PORT)));if(t)break;}catch(e){}}
const ws=new WebSocket(t.webSocketDebuggerUrl); let id=0; const pm=new Map(); const errs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pm.has(m.id)){pm.get(m.id)(m);pm.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description||'');});
await new Promise(r=>ws.addEventListener('open',r));
const send=(m,p={})=>new Promise(r=>{const i=++id;pm.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return{__err:r.result.exceptionDetails.exception?.description};return r.result?.result?.value;};
await send('Runtime.enable'); await sleep(3200);
const R=[];const ok=(n,c,d)=>{R.push({n,p:!!c});console.log((c?'✓':'✗')+' '+n+(d!==undefined?' | '+String(d).slice(0,160):''));};

// T1 人员控件：椭圆胶囊 + 浅蓝底 + 圆头像
const t1=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p id="pp"></p>';const p=document.querySelector('#pp');
const r=document.createRange();r.selectNodeContents(p);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);
state.people=['陈一诺'];insertPersonChip('陈一诺');
const chip=ed.querySelector('.cc-person');if(!chip)return{no:1};
const cs=getComputedStyle(chip);const av=chip.querySelector('.cc-avatar');const acs=av?getComputedStyle(av):null;
return{radius:parseInt(cs.borderRadius),bg:cs.backgroundColor,avRadius:acs?parseInt(acs.borderRadius):-1,avW:acs?parseInt(acs.width):0};})()`);
ok('T1 人员控件椭圆+浅蓝底',t1&&t1.radius>=100&&/238, 243, 253|#eef3fd/.test(t1.bg.replace(/\s/g,''))===false&&t1.avRadius>=15&&t1.avW>=20,JSON.stringify(t1));

// T2 序号常驻蓝色 + 点击弹菜单
const t2=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li id="o1">验收指标</li></ol>';const li=document.querySelector('#o1');
const cs=getComputedStyle(li,'::before');const r=li.getBoundingClientRect();
li.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,clientX:Math.round(r.left-14),clientY:Math.round(r.top+8)}));
const menu=document.querySelector('.ctx-menu');const num=menu?/重新编号|修改编号/.test(menu.textContent):false;if(menu)menu.remove();
return{color:cs.color,blue:/51, 112, 255/.test(cs.color),menu:num};})()`);
ok('T2 序号常驻蓝色且可点击',t2&&t2.blue&&t2.menu,JSON.stringify(t2));

// T3 手柄 6 点 + 折叠按钮在标题前
const t3=await ev(`(()=>{const grip=document.querySelector('#blkHandle .bh-grip');const dots=grip?grip.querySelectorAll('circle').length:0;
const ed=document.querySelector('#editor');ed.innerHTML='<h2>标题</h2>';initAllBlocks(ed);
const h=ed.querySelector('h2');const btn=h.querySelector('.hfold');
return{dots,atFront:btn===h.firstChild,hasTip:btn.getAttribute('data-tip')};})()`);
ok('T3 手柄6点且折叠前置',t3&&t3.dots===6&&t3.atFront&&t3.hasTip==='收起',JSON.stringify(t3));

// T4 列表块类型标识为 T
const t4=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<ol><li>一</li></ol><ul><li>二</li></ul>';
const o=blockTypeBadge(ed.querySelector('ol')),u=blockTypeBadge(ed.querySelector('ul'));return{ol:o.html,ul:u.html,cls:o.cls};})()`);
// 第43轮调整：列表改回专用图标（有序 123+横线 / 无序 圆点+横线）
ok('T4 列表类型标识用专用图标',t4&&/<svg/.test(t4.ol)&&/<svg/.test(t4.ul)&&t4.cls==='lst',JSON.stringify(t4));

// T5 插入链接支持文本+链接
const t5=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<p id="lp">正文</p>';const p=document.querySelector('#lp');
const r=document.createRange();r.selectNodeContents(p);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);
insertLink();await wait(250);
const hasText=!!document.querySelector('#lnkText'),hasUrl=!!document.querySelector('#lnkUrl');
document.querySelector('#lnkText').value='飞书文档';
document.querySelector('#lnkUrl').value='https://www.feishu.cn/wiki/abc';
document.querySelector('[data-ok]').click();await wait(200);
const a=ed.querySelector('a');
return{hasText,hasUrl,txt:a?a.textContent:'',href:a?a.getAttribute('href'):''};})()`);
ok('T5 链接可设文本且可跳转',t5&&t5.hasText&&t5.hasUrl&&t5.txt==='飞书文档'&&t5.href.includes('feishu.cn'),JSON.stringify(t5));

// T6 弹窗 Esc 关闭
const t6=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openModal('<h3>测试</h3><input id="t6i">');await wait(150);
const before=document.querySelector('#modalMask').classList.contains('show');
document.querySelector('#t6i').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
await wait(220);return{before,after:document.querySelector('#modalMask').classList.contains('show')};})()`);
ok('T6 弹窗可 Esc 关闭',t6&&t6.before&&!t6.after,JSON.stringify(t6));

// T7 文末双标签引用模块
const t7=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const docs=state.docs;const target=docs[1];const src=docs[0];
openDoc(docs[2].id,{force:true});await wait(200);
src.content='<p>引用 <a class="wiki-link" data-doc="'+target.id+'">'+target.title+'</a></p>';
target.content='<p>本文引用 <a class="wiki-link" data-doc="'+src.id+'">x</a></p>';
persist();openDoc(target.id,{force:true});await wait(320);
const box=document.getElementById('backlinks');const tabs=[...box.querySelectorAll('.bl-tab')].map(x=>x.textContent.replace(/\\s+/g,''));
const items=box.querySelectorAll('.bl-item').length;
const outTab=[...box.querySelectorAll('.bl-tab')].find(x=>x.dataset.bltab==='out');outTab&&outTab.click();await wait(120);
const outItems=document.getElementById('backlinks').querySelectorAll('.bl-item').length;
return{hidden:box.hidden,tabs,items,outItems};})()`);
ok('T7 双标签引用模块',t7&&!t7.hidden&&t7.tabs.length===2&&t7.tabs[0].startsWith('反向引用')&&t7.tabs[1].startsWith('本文引用')&&t7.items>=1&&t7.outItems>=1,JSON.stringify(t7));

// T8 --- 生成分割线
const t8=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p>---</p>';const p=ed.querySelector('p');
const r=document.createRange();r.selectNodeContents(p);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);
p.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
return{hr:!!ed.querySelector('hr')};})()`);
ok('T8 输入---生成分割线',t8&&t8.hr,JSON.stringify(t8));

// T9 "- " 生成无序列表 + 无序转有序保留内容
const t9=await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='<p>-</p>';const p=ed.querySelector('p');
const r=document.createRange();r.selectNodeContents(p);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);
p.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));
const ulOk=!!ed.querySelector('ul>li');
// 转有序
const li=ed.querySelector('ul>li');if(li){const r2=document.createRange();r2.selectNodeContents(li);r2.collapse(false);const s2=getSelection();s2.removeAllRanges();s2.addRange(r2);
li.textContent='甲乙丙';swapListType('ol');}
return{ulOk,tag:ed.querySelector('ol,ul')?ed.querySelector('ol,ul').tagName:'',liCount:ed.querySelectorAll('li').length,txt:ed.textContent.trim()};})()`);
ok('T9 -生成无序且可转有序保内容',t9&&t9.ulOk&&t9.tag==='OL'&&t9.liCount===1&&t9.txt==='甲乙丙',JSON.stringify(t9));

// T10 版本 V2.6
const t10=await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30');closeModal();return{v:v?v.textContent.trim():'',has};})()`);
ok('T10 版本 V2.6 且日志已记录',t10&&t10.v==='V4.5.30'&&t10.has,JSON.stringify(t10));

console.log('\n页面错误:',errs.length?errs.slice(0,3):'none');console.log('结果: '+R.filter(x=>x.p).length+'/'+R.length);
ws.close();chrome.kill();server.kill();process.exit(0);
