import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9054;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9647;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r54e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 240) : '')); };

// T1 block-icons sprite 内联 + 扩展名映射
const t1 = await ev(`(()=>{
const syms=['b-sheet','b-pdf','b-image','b-video','b-audio','b-zip','b-doc','b-slides','b-code','b-attachment'];
const hasSyms=syms.map(x=>!!document.getElementById(x));
const groups=Object.keys(BTILE_GROUPS);
const cases=[['报表.xlsx','b-sheet','file'],['合同.pdf','b-pdf','file'],['截图.png','b-image','media'],
 ['录屏.mp4','b-video','media'],['录音.amr','b-audio','media'],['包.zip','b-zip','media'],
 ['说明.md','b-doc','file'],['演示.pptx','b-slides','file'],['代码.ts','b-code','data'],['未知.xyz','b-attachment','ext']];
const map=cases.map(([n,s,g])=>{const k=fileKind(n);return n+':'+k.sym+'/'+k.group===n+':'+s+'/'+g});
return{hasSyms,groups,mapOK:map.every(Boolean),count:document.querySelectorAll('symbol[id^="b-"]').length};})()`);
ok('T1 block-icons 图标与映射', t1 && t1.hasSyms.every(Boolean) && t1.groups.length === 6 && t1.mapOK && t1.count >= 25, JSON.stringify(t1));

// T2 附件卡片：语义色底板 + 下载/预览按钮
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='';
const blk=document.createElement('div');blk.className='blk file-blk';blk.dataset.href='data:text/plain;base64,aGk=';
const fk=fileKind('角色功能管理-菜单与权限点梳理 副本.xlsx');
blk.innerHTML=btileHTML(fk.sym,fk.group)+'<div class="f-meta"><div class="f-name">角色功能管理-菜单与权限点梳理 副本.xlsx</div><div class="f-size">电子表格 · 54.6 KB · 已存于本机</div></div><button class="f-act f-preview" data-fpreview data-no-preview>预览</button><a class="f-act" href="data:text/plain;base64,aGk=" download="x.xlsx" data-no-preview>下载</a>';
ed.appendChild(blk);await wait(120);
const tile=blk.querySelector('.btile');const cs=getComputedStyle(tile);const svg=tile.querySelector('use');
const prev=blk.querySelector('[data-fpreview]'),dl=blk.querySelector('a[download]');
const w=parseFloat(cs.width),r=parseFloat(cs.borderRadius),iw=parseFloat(getComputedStyle(tile.querySelector('svg')).width);
return{sym:svg.getAttribute('href'),icon:cs.color,tile:cs.backgroundColor,w,r,iw,prev:!!prev,dl:!!dl,
hasOpen:typeof openWithSystemApp==='function',label:blk.querySelector('.f-size').textContent};})()`);
ok('T2 附件卡片按规范渲染', t2 && t2.sym === '#b-sheet' && t2.w === 40 && t2.r === 10 && t2.iw === 20 && t2.prev && t2.dl && t2.hasOpen && t2.label.includes('电子表格'), JSON.stringify(t2));

// T3 预览弹窗使用系统默认应用打开
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const blk=document.createElement('div');blk.className='blk file-blk';blk.dataset.href='data:text/plain;base64,aGk=';
blk.innerHTML='<div class="f-name">说明.md</div>';document.body.appendChild(blk);
openFilePreview(blk);await wait(200);
const b=document.querySelector('#modal');const btn=b.querySelector('[data-fp-open]');
const txt=btn?btn.textContent.trim():'';const hasBig=!!b.querySelector('.btile.btile-lg');
btn.click();await wait(160);closeModal();blk.remove();
return{hasBtn:!!btn,txt,hasBig,closed:!document.querySelector('#modalMask').classList.contains('show')};})()`);
ok('T3 预览弹窗系统打开按钮', t3 && t3.hasBtn && t3.txt === '用系统默认应用打开' && t3.hasBig && t3.closed, JSON.stringify(t3));

// T4 日历入口与设置开关均已移除
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.calendarOn=true;renderSidebar();await wait(150);
const navCal=document.querySelector('[data-view="calendar"]');
const mrCal=document.querySelector('#miniRail [data-mr="calendar"]');
openSettings();await wait(220);
const sw=document.getElementById('calendarSw');
const rowHidden=sw?sw.closest('.set-row').hidden:true;
closeModal();
return{navGone:!navCal,mrGone:!mrCal,rowHidden};})()`);
ok('T4 日历入口与开关已移除', t4 && t4.navGone && t4.mrGone && t4.rowHidden, JSON.stringify(t4));

// T5 日程默认开启 + 窄栏按开关显隐
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.scheduleBoard=undefined;state.settings.quickNotesOn=true;state.settings.todoBoardOn=true;
state.settings.calendarOn=false;renderSidebar();await wait(180);
const schedDefault=scheduleEnabled(),navSc=document.getElementById('navSchedule').hidden;
const mrSc=document.querySelector('#miniRail [data-mr="schedule"]').hidden;
const mrNotes=document.querySelector('#miniRail [data-mr="notes"]').hidden;
const mrTodo=document.querySelector('#miniRail [data-mr="todo"]').hidden;
const mrAll=document.querySelector('#miniRail [data-mr="all"]').hidden;
// 关掉小记/待办
state.settings.quickNotesOn=false;state.settings.todoBoardOn=false;renderSidebar();await wait(150);
const hiddenNotes=document.querySelector('#miniRail [data-mr="notes"]').hidden;
const hiddenTodo=document.querySelector('#miniRail [data-mr="todo"]').hidden;
state.settings.quickNotesOn=true;state.settings.todoBoardOn=true;renderSidebar();
return{schedDefault,navSc,mrSc,mrNotes,mrTodo,mrAll,hiddenNotes,hiddenTodo};})()`);
ok('T5 日程默认开/窄栏随开关显隐', t5 && t5.schedDefault === true && !t5.navSc && !t5.mrSc && !t5.mrNotes && !t5.mrTodo && !t5.mrAll && t5.hiddenNotes && t5.hiddenTodo, JSON.stringify(t5));

// T6 版本
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);
const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',has:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T6 版本 V4.5.30 且日志已记录', t6 && t6.v === 'V4.5.30' && t6.has, JSON.stringify(t6));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
