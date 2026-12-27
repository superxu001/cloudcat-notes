import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9058;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9668;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r58e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 430) : '')); };

// T1 小记换成 memo.html：嵌入、API、隐藏笔记顶栏/格式栏、铺满高度
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.quickNotesOn=true;
state.quickNotes=[{id:'q1',text:'旧的富文本小记 #灵感',ts:Date.now()-7200000},{id:'q2',text:'第二条 #产品',ts:Date.now()-3600000}];
state.memoData=null;state.view='notes';renderSidebar();await wait(2400);
const pane=document.querySelector('#notesPane'),f=pane.querySelector('iframe.memo-frame');
let api=false,d=null,data=null;
try{d=f.contentDocument;api=!!f.contentWindow.MemoModule;data=f.contentWindow.MemoModule.getData();}catch(e){}
const wrap=document.querySelector('#docWrap');
const ib=f.getBoundingClientRect(),pb=pane.getBoundingClientRect();
return{pane:!pane.hidden,src:f.getAttribute('src'),api,memos:data?data.memos.length:-1,
 memoData:state.memoData?(state.memoData.memos||[]).length:-1,
 nbTop:getComputedStyle(document.querySelector('.topbar')).display,
 fmt:getComputedStyle(document.querySelector('#docFmt')).display,
 wrapDisp:getComputedStyle(wrap).display,
 nbPeek:getComputedStyle(document.querySelector('#outlinePeek')).display,
 searchInHead:(()=>{const sw=d&&d.querySelector('.search');const ph=d&&d.querySelector('.page-head');return !!(sw&&ph&&ph.contains(sw))})(),
 cnt:(document.querySelector('#cntNotes')||{}).textContent||'',
 iw:Math.round(ib.width),ih:Math.round(ib.height),ph:Math.round(pb.height)};})()`);
ok('T1 小记 memo 嵌入', t1 && t1.pane && t1.src === 'memo.html?embed=1' && t1.api && t1.memos === 2 && t1.memoData === 2 && t1.nbTop === 'none' && t1.fmt === 'none' && t1.wrapDisp === 'flex' && t1.nbPeek === 'none' && t1.searchInHead && t1.cnt === '2' && t1.ih > 300 && Math.abs(t1.ih - t1.ph) < 40, JSON.stringify(t1));

// T2 旧小记迁移到 memo 数据
const t2 = await ev(`(()=>{state.memoData=null;
state.quickNotes=[{id:'a',text:'迁移一 #灵感',pinned:true,ts:1700000000000,updated:1700000005000},{id:'b',text:'迁移二',ts:1700000100000}];
migrateMemoData();
const m=state.memoData.memos;
return{n:m.length,c0:m[0].content,p0:m[0].pinned,t0:m[0].createdAt,id0:m[0].id,imgs:m[0].images.length};})()`);
ok('T2 旧小记迁移', t2 && t2.n === 2 && t2.c0 === '迁移一 #灵感' && t2.p0 === true && t2.t0 === 1700000000000 && t2.id0 === 'a' && t2.imgs === 0, JSON.stringify(t2));

// T3 功能条位置：输入框在上、工具条在下、5 个工具按钮 + 发送键
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.view='notes';state.memoData=null;state.quickNotes=[];renderNotesPane();await wait(1600);
const f=document.querySelector('#notesPane iframe.memo-frame'),d=f.contentDocument;
const ed=d.querySelector('#editor'),bar=d.querySelector('.composer-bar');
const tools=[...d.querySelectorAll('.composer-bar [data-tool]')].map(x=>x.dataset.tool);
const send=d.querySelector('#sendBtn');
const er=ed.getBoundingClientRect(),br=bar.getBoundingClientRect(),sr=send.getBoundingClientRect();
const comp=d.querySelector('#composer').getBoundingClientRect();
return{tools,edTop:Math.round(er.top),barTop:Math.round(br.top),sameComposer:Math.round(comp.top)<=Math.round(er.top),
 sendRight:sr.left>br.left+br.width/2,hasSearch:!!d.querySelector('#searchInput'),
 barInView:br.bottom<=d.documentElement.clientHeight+2};})()`);
ok('T3 功能条位置与内容', t3 && t3.tools.join(',') === 'tag,image,format,list,doc' && t3.barTop > t3.edTop && t3.sameComposer && t3.sendRight && t3.hasSearch && t3.barInView, JSON.stringify(t3));

// T4 输入保存 → 写回 notes 并更新计数
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#notesPane iframe.memo-frame'),d=f.contentDocument;
const api=f.contentWindow.MemoModule;
const before=api.getData().memos.length;
const ed=d.querySelector('#editor');
ed.value='用 memo 记录的一条 #测试';ed.dispatchEvent(new Event('input',{bubbles:true}));
await wait(250);
d.querySelector('#sendBtn').click();await wait(800);
const after=api.getData().memos.length;
const saved=api.getData().memos.some(m=>m.content.indexOf('#测试')>=0) && (state.memoData.memos||[]).some(m=>m.content.indexOf('#测试')>=0);
const cnt=(document.querySelector('#cntNotes')||{}).textContent||'';
return{before,after,saved,cnt,cards:d.querySelectorAll('#feed .memo').length};})()`);
ok('T4 保存写回与计数', t4 && t4.after === t4.before + 1 && t4.saved && t4.cnt === String(t4.after) && t4.cards >= 1, JSON.stringify(t4));

// T5 搜索过滤（模块内）
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#notesPane iframe.memo-frame'),d=f.contentDocument;
const si=d.querySelector('#searchInput');
si.value='测试';si.dispatchEvent(new Event('input',{bubbles:true}));await wait(500);
const hit=d.querySelectorAll('#feed .memo').length;
si.value='不存在的词';si.dispatchEvent(new Event('input',{bubbles:true}));await wait(500);
const none=d.querySelectorAll('#feed .memo').length;
si.value='';si.dispatchEvent(new Event('input',{bubbles:true}));await wait(400);
const all=d.querySelectorAll('#feed .memo').length;
return{hit,none,all};})()`);
ok('T5 搜索过滤', t5 && t5.hit === 1 && t5.none === 0 && t5.all >= 1, JSON.stringify(t5));

// T6 置顶与删除
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#notesPane iframe.memo-frame'),d=f.contentDocument,api=f.contentWindow.MemoModule;
api.addMemo('要置顶的一条 #重点',{pinned:true});await wait(700);
const first=d.querySelector('#feed .memo');
const pinned=first&&first.classList.contains('is-pinned');
const before=api.getData().memos.length;
const card=[...d.querySelectorAll('#feed .memo')].find(x=>(x.textContent||'').includes('要置顶的一条'));
const del=card?card.querySelector('[data-act="delete"]'):null;
if(del)del.click();await wait(700);
const after=api.getData().memos.length;
return{pinned,before,after,hasDel:!!del};})()`);
ok('T6 置顶与删除', t6 && t6.hasDel && t6.pinned && t6.after === t6.before - 1, JSON.stringify(t6));

// T8 折叠：超过 6 行才出现「展开」，短卡片不出现
const t8 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const f=document.querySelector('#notesPane iframe.memo-frame'),d=f.contentDocument,api=f.contentWindow.MemoModule;
api.setData({memos:[]});await wait(500);
const NL=String.fromCharCode(10);
const long=Array.from({length:8},function(_,i){return '第'+(i+1)+'行内容足够长一些，用来触发折叠';}).join(NL);
api.addMemo(long);await wait(700);
api.addMemo('短的一条，只有一行');await wait(700);
const cards=[...d.querySelectorAll('#feed .memo')];
const longCard=cards.find(x=>x.textContent.includes('第8行'));
const shortCard=cards.find(x=>x.textContent.includes('只有一行'));
const longBtn=longCard?longCard.querySelector('.memo-expand'):null;
const shortBtn=shortCard?shortCard.querySelector('.memo-expand'):null;
return{longVisible:!!longBtn&&!longBtn.hidden,shortHidden:shortBtn?shortBtn.hidden:null,
 longClamped:longCard?longCard.querySelector('.memo-body').classList.contains('is-clamped'):null,
 shortClamped:shortCard?shortCard.querySelector('.memo-body').classList.contains('is-clamped'):null};})()`);
ok('T8 折叠仅在超过 6 行时出现', t8 && t8.longVisible && t8.shortHidden === true && t8.longClamped === true && t8.shortClamped === false, JSON.stringify(t8));

// T9 关联文档点击跳转
const t9 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const doc=docsLive()[0];
const f=document.querySelector('#notesPane iframe.memo-frame'),d=f.contentDocument,api=f.contentWindow.MemoModule;
api.setDocs([{name:doc.title,path:'未分组'}]);
api.addMemo('关联一条 [[' + doc.title + ']] #关联');await wait(800);
const card=[...d.querySelectorAll('#feed .memo')].find(x=>x.querySelector('.doc-ref'));
const ref=card?card.querySelector('.doc-ref'):null;
const hasRef=!!ref;
if(ref)ref.click();await wait(700);
return{hasRef,opened:activeDocId===doc.id,title:doc.title,view:state.view};})()`);
ok('T9 关联文档可跳转', t9 && t9.hasRef && t9.opened, JSON.stringify(t9));

// T7 版本
const t7 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
const txt=log?log.textContent:'';
return{v:v?v.textContent.trim():'',memo:txt.includes('memo.html')||txt.includes('小记改用'),v38:txt.includes('V4.5.30')};})()`);
ok('T7 版本与日志', t7 && t7.v === 'V4.5.30' && t7.v38 && t7.memo, JSON.stringify(t7));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
