import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9094;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9741;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r94e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 480) : '')); };

// T1 历史版本：全局字符预算 + 每篇 keep 上限
const t1 = await ev(`(()=>{
const big='x'.repeat(1000000);
const list=[];for(let i=0;i<15;i++)list.push({id:'r'+i,docId:'d'+(i%3),ts:1000+i,content:big});
const kept=pruneRevList(list,50);const chars=kept.reduce((s,r)=>s+r.content.length,0);
const newest=kept.some(r=>r.id==='r14');const oldest=kept.some(r=>r.id==='r0');
const small=[];for(let i=0;i<20;i++)small.push({id:'s'+i,docId:'dX',ts:i,content:'abc'});
const kept2=pruneRevList(small,5);
return{n:kept.length,chars,budget:REV_BUDGET_CHARS,newest,oldest,n2:kept2.length};})()`);
ok('T1 历史版本字符预算 + keep 上限', t1 && t1.n <= 13 && t1.chars <= t1.budget && t1.newest && !t1.oldest && t1.n2 === 5, JSON.stringify(t1));

// T2 maybeSnapshot 最短 60s 间隔（大改/连续保存不再每次都拍）
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.revisions=[];state.settings=state.settings||{};state.settings.revKeep=50;state.settings.revInterval=3;
state.docs=state.docs||[];const doc={id:'d_snap_test',title:'快照测试',content:'<p>'+'a'.repeat(1200)+'</p>',created:Date.now(),updated:Date.now()};
state.docs.push(doc);
maybeSnapshot(doc);const n1=state.revisions.length;
doc.content='<p>'+'a'.repeat(3000)+'</p>';maybeSnapshot(doc);const n2=state.revisions.length;
doc.content='<p>'+'a'.repeat(5000)+'</p>';maybeSnapshot(doc);const n3=state.revisions.length;
maybeSnapshot(doc,true);const n4=state.revisions.length;
state.revisions=state.revisions.filter(r=>r.docId!=='d_snap_test');state.docs=state.docs.filter(d=>d.id!=='d_snap_test');
return{n1,n2,n3,n4};})()`);
ok('T2 快照 60s 限频（force 例外）', t2 && t2.n1 === 1 && t2.n2 === 1 && t2.n3 === 1 && t2.n4 === 2, JSON.stringify(t2));

// T3 updateEmptyState 快速路径行为
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);const ed=document.querySelector('#editor');
ed.innerHTML='<p>a</p><p>b</p>';updateEmptyState();const multi=!ed.classList.contains('is-empty');
ed.innerHTML='<p><br></p>';updateEmptyState();const oneEmpty=ed.classList.contains('is-empty');
ed.innerHTML='<p>文字</p>';updateEmptyState();const oneText=!ed.classList.contains('is-empty');
ed.innerHTML='<p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mBk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="></p>';updateEmptyState();const oneImg=!ed.classList.contains('is-empty');
return{multi,oneEmpty,oneText,oneImg};})()`);
ok('T3 空态判定快速路径', t3 && t3.multi && t3.oneEmpty && t3.oneText && t3.oneImg, JSON.stringify(t3));

// T4 stateMetaOf 轻量（去掉 content/revisions、不改原对象）
const t4 = await ev(`(()=>{const s={docs:[{id:'a',title:'A',content:'y'.repeat(1000000)},{id:'b',title:'B',content:'z'}],revisions:[{id:'r',docId:'a',ts:1,content:'y'.repeat(100000)}],settings:{revKeep:50},folders:[],view:'all'};
const meta=stateMetaOf(s);const json=JSON.stringify(meta);
return{len:json.length,hasContent:json.includes('"content"'),hasRevs:json.includes('revisions'),origKept:s.docs[0].content.length===1000000,docKeys:Object.keys(meta.docs[0]).join(',')};})()`);
ok('T4 stateMetaOf 轻量且不破坏原 state', t4 && t4.len < 500 && !t4.hasContent && !t4.hasRevs && t4.origKept && !t4.docKeys.includes('content'), JSON.stringify(t4));

// T5 tauri 分支：旧格式 load 迁移 + 增量 write（mock invoke）
const t5 = await ev(`(async()=>{
const calls=[];const legacy={docs:[{id:'d_t1',title:'文档一',content:'<p>hello</p>',created:1,updated:1},{id:'d_t2',title:'文档二',content:'',created:2,updated:2}],
  revisions:[{id:'r_1',docId:'d_t1',ts:1,content:'<p>old</p>',title:'文档一'}],folders:[],settings:{revKeep:50,revInterval:3},view:'all',active:'d_t1'};
window.__TAURI__={core:{invoke:async(cmd,args)=>{calls.push({cmd,args:args||{}});
  if(cmd==='get_state')return JSON.stringify(legacy);
  if(cmd==='get_doc_contents')return {};
  if(cmd==='get_doc_revisions')return {};
  return null;}}};
const prevMode=Store.mode;Store.mode='tauri';
const loaded=await Store.load();
const mig=calls.map(c=>c.cmd);
const putStateCall=calls.filter(c=>c.cmd==='put_state').slice(-1)[0];
let metaOk=false;try{const m=JSON.parse(putStateCall.args.json);metaOk=!m.revisions&&m.docs.every(d=>!('content' in d));}catch(e){}
const loadedDocOk=loaded.docs[0].content==='<p>hello</p>'&&loaded.revisions.length===1;
// 再 write 一次（未变）→ 不应重写 doc content；修改 d_t1 后只写 d_t1
calls.length=0;await Store.write(loaded);const w1=calls.map(c=>c.cmd);
loaded.docs[0].content='<p>hello2</p>';calls.length=0;await Store.write(loaded);const w2=calls.map(c=>c.cmd);
const orderOk=w2.indexOf('put_doc_content')>=0&&w2.indexOf('put_state')>w2.indexOf('put_doc_content');
const w2doc=calls.find(c=>c.cmd==='put_doc_content').args.id;
Store.mode=prevMode;delete window.__TAURI__;try{window.__TAURI__=undefined}catch(e){}
return{mig,metaOk,loadedDocOk,w1,w2,orderOk,w2doc};})()`);
ok('T5 拆分存储 load 迁移 + 增量写', t5 && t5.mig.includes('get_state') && t5.mig.includes('get_doc_contents') && t5.mig.includes('get_doc_revisions')
  && t5.mig.includes('put_doc_content') && t5.mig.includes('put_doc_revisions') && t5.mig.includes('put_state') && t5.metaOk && t5.loadedDocOk
  && t5.w1.join(',') === 'put_state' && t5.w2.includes('put_doc_content') && t5.orderOk && t5.w2doc === 'd_t1', JSON.stringify(t5));

// T6 版本 V4.5.30
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',has:!!(log&&log.textContent.includes('V4.5.30'))};})()`);
ok('T6 版本 V4.5.30', t6 && t6.v === 'V4.5.30' && t6.has, JSON.stringify(t6));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
