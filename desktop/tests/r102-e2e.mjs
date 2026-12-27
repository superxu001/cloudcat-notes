import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9102;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9749;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r102e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 带序号标题：序号连续编号、与标题同字号、独立可点击热区（不压折叠三角）
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(350);
const ed=document.querySelector('#editor');
ed.innerHTML='<ol><li><h1>变更记录</h1></li></ol><table><tr><td>版本</td></tr></table><ol><li><h1>相关文档</h1></li></ol><ol><li><h1>业务背景与现状</h1></li></ol><ol><li><h2>业务背景</h2></li></ol><ol><li><h2>技术现状</h2></li></ol><ol><li><h3>接口说明</h3></li></ol><ol><li><h1>下一步</h1></li></ol><p>正文</p>';
initAllBlocks(ed);await w(180);
const hs=[...ed.querySelectorAll('ol > li > h1, ol > li > h2, ol > li > h3')];
const nums=hs.map(h=>h.querySelector(':scope > .hnum'));
const h=hs[0], num=nums[0], btn=h.querySelector('.hfold');
const cs=btn?getComputedStyle(btn):null;
const hr=btn.getBoundingClientRect(), nr=num.getBoundingClientRect();
const numCs=getComputedStyle(num);
const li=num.closest('li');
const afterDisp=getComputedStyle(li,'::after').display;
const cssText=[...document.querySelectorAll('style')].map(x=>x.textContent).join('');
const hoverRule=cssText.indexOf('.hnum:hover{background:rgba(var(--brand-rgb),.12)}')>=0;
// 点击序号弹出设置编号菜单
num.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,clientX:Math.round(nr.left+6),clientY:Math.round(nr.top+nr.height/2)}));
await w(160);
const menu=document.querySelector('.ctx-menu');
const menuTxt=menu?menu.textContent:'';
const menuOk=/重新编号/.test(menuTxt)&&/继续编号/.test(menuTxt)&&/修改编号/.test(menuTxt);
if(menu)menu.remove();
// 点击折叠三角只触发收起，不弹编号菜单
btn.click();await w(120);
const collapsed=h.classList.contains('fold-collapsed');
const noMenuAfterFold=!document.querySelector('.ctx-menu');
const tipBtn=btn.getAttribute('data-tip');
const numsBefore=nums.map(n=>n.textContent);
// 修改 3.2 为 5.1，后续 H3 自动顺延为 5.1.1
const h2=hs[4];const okEdit=renumberHeadingFrom(h2,'set','5.1');
const numsAfter=hs.map(h=>h.querySelector(':scope > .hnum').textContent);
return{nums:numsBefore,numsAfter,okEdit,hfs:getComputedStyle(h).fontSize,numFs:numCs.fontSize,numColor:numCs.color,cursor:numCs.cursor,
  hoverRule,afterDisp,hfoldPos:cs?cs.position:'',hfoldRight:Math.round(hr.right),numLeft:Math.round(nr.left),
  menuOk,collapsed,noMenuAfterFold,tipBtn,hasTip:num.getAttribute('data-tip')};})()`);
ok('T1 带序号标题层级连续编号 + 同字号 + 序号热区点击菜单/折叠三角分离', t1 && t1.nums.join(',') === '1.,2.,3.,3.1,3.2,3.2.1,4.' && t1.okEdit && t1.numsAfter.join(',') === '1.,2.,3.,3.1,5.1,5.1.1,6.'
  && t1.numFs === t1.hfs && t1.cursor === 'pointer' && t1.hoverRule && t1.afterDisp === 'none'
  && t1.hfoldPos === 'absolute' && t1.hfoldRight <= t1.numLeft + 1 && t1.menuOk && t1.collapsed && t1.noMenuAfterFold
  && t1.hasTip === '设置编号' && t1.tipBtn === '展开', JSON.stringify(t1));

// T2 笔记正文与大纲各层级标题文字统一黑色
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
ed.innerHTML='<h1>一级标题</h1><h2>二级标题</h2><h3>三级标题</h3><h4>四级标题</h4><h5>五级标题</h5><h6>六级标题</h6><p>正文</p>';
initAllBlocks(ed);buildOutline();await w(160);
const colors=[...ed.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(h=>getComputedStyle(h).color);
const allSame=new Set(colors).size===1;
const pColor=getComputedStyle(ed.querySelector('p')).color;
const links=[...document.querySelectorAll('#outlineList a')];
const oc={};links.forEach(a=>{if(a.classList.contains('active'))return;const cls=[...a.classList].find(c=>/^h[1-6]$/.test(c));if(cls&&!oc[cls])oc[cls]=getComputedStyle(a).color;});
const oColors=Object.values(oc);const oSame=oColors.length>=5&&new Set(oColors).size===1;
const oBlack=oColors[0]===colors[0];
return{colors,allSame,pColor,sameAsP:colors[0]===pColor,oc,oSame,oBlack};})()`);
ok('T2 笔记与大纲各层级标题统一黑色', t2 && t2.allSame && t2.sameAsP && t2.oSame && t2.oBlack, JSON.stringify(t2));

// T3 飞书行内代码粘贴保留格式（code.inline 灰底圆角）
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const html='<p>字段 <code class="docx-inline-code" style="background-color:rgb(245,246,247)">lgi-trans-user</code>，'+
'<span class="inline-code">lgi-trans-support</span> 与 <span data-text-type="code">lgi-trans-cost</span> 以及 <code>plain-code</code></p>'+
'<pre><code class="language-js">const a = 1;</code></pre>';
const tpl=document.createElement('div');tpl.innerHTML=sanitizeHTML(html);
const inl=[...tpl.querySelectorAll('code.inline')].map(c=>c.textContent);
const codeBlk=tpl.querySelector('.code-blk');const blkCode=codeBlk?codeBlk.querySelector('pre code'):null;
const notInline=!!(blkCode&&!blkCode.classList.contains('inline'));
const ed=document.querySelector('#editor');ed.innerHTML=sanitizeHTML(html);initAllBlocks(ed);await w(160);
const c1=ed.querySelector('code.inline');const cs=c1?getComputedStyle(c1):null;
const styleOk=!!cs&&parseFloat(cs.borderRadius)>=3&&/mono|Menlo|Consolas/i.test(cs.fontFamily||'')&&cs.color!==getComputedStyle(ed.querySelector('p')).color;
return{inl,codeBlk:!!codeBlk,notInline,style:{radius:cs?cs.borderRadius:'',ff:cs?cs.fontFamily.slice(0,30):'',color:cs?cs.color:'',pColor:getComputedStyle(ed.querySelector('p')).color}};})()`);
ok('T3 飞书行内代码粘贴保留 code.inline 格式', t3 && t3.inl.length===4 && t3.inl.includes('lgi-trans-user') && t3.inl.includes('lgi-trans-support') && t3.inl.includes('lgi-trans-cost') && t3.inl.includes('plain-code')
  && t3.codeBlk && t3.notInline && t3.style.radius && parseFloat(t3.style.radius)>=3, JSON.stringify(t3));

// T4 版本 V4.5.30 + 更新日志
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasInline:!!(log&&log.textContent.includes('行内代码'))};})()`);
ok('T4 版本 V4.5.30 + 更新日志', t4 && t4.v === 'V4.5.30' && t4.appVer === 'V4.5.30' && t4.hasLog && t4.hasInline, JSON.stringify(t4));

// T5 默认头像使用 yunmao-logo-W2-bare-600.png 且高度与名称文字对齐
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.avatar='';state.settings.userName='云猫笔记';renderAccount();await w(80);
const av=document.querySelector('#userAvatar');const img=av?av.querySelector('img'):null;
const cs=img?getComputedStyle(img):null;const acs=av?getComputedStyle(av):null;const ir=img?img.getBoundingClientRect():null;
const name=document.querySelector('#userName');const ncs=name?getComputedStyle(name):null;
openSettings();await w(240);const prev=document.querySelector('#setAvatarPreview');const pimg=prev?prev.querySelector('img'):null;
closeModal();
return{src:img?img.getAttribute('src'):'',imgH:ir?Math.round(ir.height)+'px':'',fit:cs?cs.getPropertyValue('object-fit'):'',avatarH:acs?acs.getPropertyValue('height'):'',font:ncs?ncs.getPropertyValue('font-size'):'',
 bg:acs?acs.backgroundImage:'',prevSrc:pimg?pimg.getAttribute('src'):''};})()`);
ok('T5 默认头像使用裸色云猫 logo 并对齐文字高度', t5 && /yunmao-logo-W2-bare-600\.png/.test(t5.src||'') && t5.imgH === '28px'
  && t5.avatarH === '32px' && t5.font === '17px' && (!t5.bg || t5.bg === 'none') && /yunmao-logo-W2-bare-600\.png/.test(t5.prevSrc||''), JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
