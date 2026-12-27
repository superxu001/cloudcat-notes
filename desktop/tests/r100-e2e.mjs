import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9100;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9747;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r100e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 设置头像回显：已有头像打开设置即展示；上传后立即更新预览
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
state.settings.avatar=png;renderAccount();
openSettings();await w(260);
const prev=document.querySelector('#setAvatarPreview');const img=prev?prev.querySelector('img'):null;
const initial={hasImg:!!img,srcOk:!!(img&&img.getAttribute('src')===png)};
closeModal();
// 上传流程：模拟 file input change
state.settings.avatar='';renderAccount();openSettings();await w(220);
const inp=document.querySelector('#setAvatarFile');
const bin=atob(png.split(',')[1]);const arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);
const file=new File([arr],'avatar.png',{type:'image/png'});
const dt=new DataTransfer();dt.items.add(file);inp.files=dt.files;
inp.dispatchEvent(new Event('change',{bubbles:true}));
await w(600);
const pv2=document.querySelector('#setAvatarPreview');const im2=pv2?pv2.querySelector('img'):null;
const uploaded={hasImg:!!im2,srcIsData:!!(im2&&(im2.getAttribute('src')||'').indexOf('data:image/png')===0),stateOk:!!(state.settings.avatar&&state.settings.avatar.startsWith('data:image/png'))};
closeModal();
return{initial,uploaded};})()`);
ok('T1 设置页头像回显（已上传 + 上传后即时更新）', t1 && t1.initial.hasImg && t1.initial.srcOk && t1.uploaded.hasImg && t1.uploaded.srcIsData && t1.uploaded.stateOk, JSON.stringify(t1));

// T2 置顶图钉高度与收藏星标对齐 + 两图标间距缩短
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='all';$('#searchInput').value='';
state.folders.push({id:'f_pin3',name:'图钉尺寸测试',parentId:null});
state.docs.unshift({id:'pin_size',title:'图钉测试',folderId:'f_pin3',content:'<p>x</p>',created:1000,updated:1000,star:true,tags:[]});
renderSidebar();await w(120);
document.querySelector('#sbList .doc-item[data-id="pin_size"] [data-act="pin"]').click();await w(120);
const row=document.querySelector('#sbList .doc-item[data-id="pin_size"]');
const pinSvg=row.querySelector('.pin-mark svg');const starSvg=row.querySelector('.star svg');
const pinPath=pinSvg.querySelector('path');const starPath=starSvg.querySelector('path');
const pr=pinPath.getBoundingClientRect(), sr=starPath.getBoundingClientRect();
const pinH=Math.round(pr.height*10)/10, starH=Math.round(sr.height*10)/10;
const gap=getComputedStyle(row.querySelector('.star')).marginLeft;
const csP=getComputedStyle(row.querySelector('.pin-mark')), csS=getComputedStyle(row.querySelector('.star'));
const sameBox=csP.width===csS.width&&csP.height===csS.height;
state.docs=state.docs.filter(d=>d.id!=='pin_size');state.folders=state.folders.filter(f=>f.id!=='f_pin3');renderSidebar();
return{pinH,starH,gap,sameBox,py:Math.round((pr.top+pr.height/2)*10)/10,sy:Math.round((sr.top+sr.height/2)*10)/10};})()`);
ok('T2 置顶图钉高度与收藏对齐 + 间距紧凑', t2 && t2.sameBox && Math.abs(t2.pinH - t2.starH) <= 1 && Math.abs(t2.py - t2.sy) <= 1 && t2.gap === '-9px', JSON.stringify(t2));

// T3 选中文字浮动工具栏立即弹出（mouseup 不再等 500ms）
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(350);
const ed=document.querySelector('#editor');ed.innerHTML='<p>这是一段用来测试选中文字后浮动工具栏弹出速度的文本内容。</p>';initAllBlocks(ed);
const p=ed.querySelector('p');ed.focus();
const r=document.createRange();r.selectNodeContents(p);
const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
ed.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,cancelable:true}));
await w(60);
const bubble=document.querySelector('#bubble');
const shown=!!(bubble&&(bubble.classList.contains('show')||getComputedStyle(bubble).display!=='none'&&getComputedStyle(bubble).visibility!=='hidden'&&getComputedStyle(bubble).opacity!=='0'));
hideBubble();sel.removeAllRanges();
return{shown};})()`);
ok('T3 选中文字后浮动工具栏立即弹出', t3 && t3.shown, JSON.stringify(t3));

// T4 块手柄悬停不自动弹菜单、点击才开、Esc 可关；手柄淡入样式存在
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(350);
const ed=document.querySelector('#editor');ed.innerHTML='<p>块手柄测试段落</p>';initAllBlocks(ed);
ed.focus();
const p=ed.querySelector('p');const rect=p.getBoundingClientRect();
const handle=document.querySelector('#blkHandle');
p.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:rect.left+20,clientY:rect.top+8}));
await w(80);
const shownHandle=handle.classList.contains('show');
const hs=getComputedStyle(handle);
const cssOk=String(hs.transitionProperty).indexOf('opacity')>=0&&String(hs.transitionProperty).indexOf('top')>=0;
handle.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));
await w(520);
const hoverNoMenu=!document.querySelector('.blk-menu');
handle.click();await w(120);
const clickMenu=!!document.querySelector('.blk-menu');
document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
await w(80);
const escClosed=!document.querySelector('.blk-menu')&&!document.querySelector('.bm-sub');
return{cssOk,shownHandle,hoverNoMenu,clickMenu,escClosed};})()`);
ok('T4 块手柄悬停不弹菜单/点击打开/Esc 关闭 + 淡入过渡', t4 && t4.cssOk && t4.shownHandle && t4.hoverNoMenu && t4.clickMenu && t4.escClosed, JSON.stringify(t4));

// T5 常驻格式工具栏默认收起、顶栏按钮切换并记住偏好
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.fmtBarOn=false;renderDocFmt();await w(100);
const bar=document.querySelector('#docFmt');const btn=document.querySelector('#btnFmtBar');
const init={btn:!!btn,off:bar.classList.contains('fmt-off'),display:getComputedStyle(bar).display};
btn.click();await w(80);
const on={off:bar.classList.contains('fmt-off'),pref:state.settings.fmtBarOn===true,pressed:btn.getAttribute('aria-pressed'),display:getComputedStyle(bar).display};
btn.click();await w(80);
const off2={off:bar.classList.contains('fmt-off'),pref:state.settings.fmtBarOn===false,pressed:btn.getAttribute('aria-pressed')};
return{init,on,off2};})()`);
ok('T5 常驻格式工具栏默认收起/顶栏切换/偏好保存', t5 && t5.init.btn && t5.init.off && t5.init.display === 'none'
  && !t5.on.off && t5.on.pref && t5.on.pressed === 'true' && t5.on.display !== 'none'
  && t5.off2.off && t5.off2.pref && t5.off2.pressed === 'false', JSON.stringify(t5));

// T6 斜杠面板紧凑化（≤380px）+ 选中色减淡 + 切换文档淡入
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='<p>/</p>';initAllBlocks(ed);
const p=ed.querySelector('p');const r=document.createRange();r.selectNodeContents(p);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);
openSlash();await w(120);positionSlash();await w(80);
const slash=slashEl();const mh=parseFloat(slash.style.maxHeight)||parseFloat(getComputedStyle(slash).maxHeight)||0;
const slashCss=getComputedStyle(slash).maxHeight;
closeSlash();
const cssText=[...document.querySelectorAll('style')].map(x=>x.textContent).join('\\n');
const selLighter=cssText.includes('rgba(var(--brand-rgb),.15)')&&cssText.includes('rgba(var(--brand-rgb),.22)');
const doc=state.docs.find(d=>!d.deleted);
openDoc(doc.id,{force:true});await w(200);
const di=document.querySelector('.doc-inner');
const enter=di.classList.contains('doc-enter');
const enterAnim=getComputedStyle(di).animationName;
return{mh,slashCss,selLighter,enter,enterAnim};})()`);
ok('T6 斜杠面板≤380 / 选中色减淡 / 切文档淡入', t6 && t6.mh > 0 && t6.mh <= 380 && t6.selLighter && t6.enter && t6.enterAnim === 'docIn', JSON.stringify(t6));

// T7 撤销/重做保持滚动位置
const t7 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
ed.innerHTML=Array.from({length:80},(_,i)=>'<p>段落 '+(i+1)+' 内容用于撑高页面测试滚动位置保持</p>').join('');
initAllBlocks(ed);
UndoStack.reset(ed.innerHTML);
const wrap=document.querySelector('#docWrap');
wrap.style.scrollBehavior='auto';
await w(80);
wrap.scrollTop=400;const before=wrap.scrollTop;
ed.querySelector('p').textContent='修改后的段落';
UndoStack.snap(true);
UndoStack.undo();await w(60);
const afterUndo=wrap.scrollTop;
UndoStack.redo();await w(60);
const afterRedo=wrap.scrollTop;
wrap.scrollTop=0;
return{before,afterUndo,afterRedo};})()`);
ok('T7 撤销/重做保持滚动位置', t7 && t7.before > 100 && Math.abs(t7.afterUndo - t7.before) <= 2 && Math.abs(t7.afterRedo - t7.before) <= 2, JSON.stringify(t7));

// T8 版本 V4.5.30 + 更新日志
const t8 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasItems:!!(log&&log.textContent.includes('块手柄悬停')&&log.textContent.includes('格式工具栏默认收起'))};})()`);
ok('T8 版本 V4.5.30 + 更新日志', t8 && t8.v === 'V4.5.30' && t8.appVer === 'V4.5.30' && t8.hasLog && t8.hasItems, JSON.stringify(t8));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
