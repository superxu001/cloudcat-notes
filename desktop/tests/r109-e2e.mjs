import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9109;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9760;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r109e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// 准备：给当前文档挂 5 个标签（足以触发「展开其余」）
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const d=getDoc(activeDocId)||state.docs[0];d.tags=['春节专项','多级审批','会议纪要','年终总结','示例需求'];renderSidebar();await w(80);})()`);

// T1 选中标签后：标签只出现一份（顶部 #sideTagList），列表区只有结果 + 清除筛选
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='tags';state.tagFilter='春节专项';renderSidebar();await w(120);
const sb=document.querySelector('#sbList'),side=document.querySelector('#sideTagList');
return{cloudAll:document.querySelectorAll('.tag-cloud').length,chipAll:document.querySelectorAll('.tag-chip').length,
  cloudInList:sb.querySelectorAll('.tag-cloud,.tag-chip').length,sideN:side.querySelectorAll('.side-tag').length,
  on:[...side.querySelectorAll('.side-tag.on')].map(x=>x.dataset.sideTag),head:(sb.querySelector('.sec-head')||{}).textContent||'',
  docs:sb.querySelectorAll('.doc-item').length,clear:!!sb.querySelector('.tag-clear'),filter:state.tagFilter,view:state.view};})()`);
ok('T1 标签视图只保留一份标签列表 + 文档结果', t1 && t1.cloudAll === 0 && t1.chipAll === 0 && t1.sideN >= 3 && t1.on.join(',') === '春节专项'
  && t1.head.includes('春节专项 · ') && t1.docs >= 1 && t1.clear, JSON.stringify(t1));

// T2 未选标签的标签视图：不出现第二份标签云，只给引导
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='tags';state.tagFilter='';renderSidebar();await w(120);
const sb=document.querySelector('#sbList');
return{cloud:sb.querySelectorAll('.tag-cloud,.tag-chip').length,side:document.querySelectorAll('#sideTagList .side-tag').length,
  docs:sb.querySelectorAll('.doc-item').length,text:sb.textContent.replace(/\\s+/g,' ').trim().slice(0,120)};})()`);
ok('T2 未选标签时只给引导、无重复列表', t2 && t2.cloud === 0 && t2.side >= 3 && t2.docs === 0 && /上方/.test(t2.text), JSON.stringify(t2));

// T3 选中排在 3 之外（折叠态）的标签会保留在可见列表并高亮
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
sideTagsExpanded=false;const tags=[...new Set(docsLive().flatMap(d=>(d.tags||[]).map(t=>(t||'').trim())).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh'));
const last=tags[tags.length-1];state.view='tags';state.tagFilter=last;renderSidebar();await w(120);
const els=[...document.querySelectorAll('#sideTagList .side-tag')];
const more=document.querySelector('#sideTagMore');
return{last,shown:els.length,on:els.filter(x=>x.classList.contains('on')).map(x=>x.dataset.sideTag),more:more?more.textContent.trim():'',head:(document.querySelector('#sbList .sec-head')||{}).textContent||''};})()`);
ok('T3 折叠态选中第 3 名之外的标签仍可见并高亮', t3 && t3.shown === 3 && t3.on.length === 1 && t3.on[0] === t3.last && /展开其余 2 个/.test(t3.more) && t3.head.includes(t3.last), JSON.stringify(t3));

// T4 清除筛选：回到未筛选引导态，不再高亮任何标签
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const c=document.querySelector('#sbList .tag-clear');if(c)c.click();await w(120);
return{filter:state.tagFilter,view:state.view,on:document.querySelectorAll('#sideTagList .side-tag.on').length,
  cloud:document.querySelectorAll('#sbList .tag-cloud,.tag-chip').length,docs:document.querySelectorAll('#sbList .doc-item').length};})()`);
ok('T4 清除筛选回到引导态', t4 && t4.filter === '' && t4.view === 'tags' && t4.on === 0 && t4.cloud === 0 && t4.docs === 0, JSON.stringify(t4));

// T5 再次从顶部标签点击筛选仍可用 + 版本 V4.5.30 / 更新日志
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const el=[...document.querySelectorAll('#sideTagList .side-tag')].find(x=>x.dataset.sideTag==='春节专项');if(el)el.click();await w(120);
const after={filter:state.tagFilter,view:state.view,docs:document.querySelectorAll('#sbList .doc-item').length};
openSettings();await w(220);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();
return Object.assign(after,{ver:v?v.textContent.trim():'',hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasNote:!!(log&&log.textContent.includes('去重'))});})()`);
ok('T5 顶部标签点击生效 + 版本 V4.5.30', t5 && t5.filter === '春节专项' && t5.view === 'tags' && t5.docs >= 1 && t5.ver === 'V4.5.30' && t5.hasLog && t5.hasNote, JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);