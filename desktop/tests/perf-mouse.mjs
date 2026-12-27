/* 性能对比：mousemove 处理耗时（旧版 vs 新版） */
import { spawn } from 'node:child_process';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const which = process.argv[2] || 'new';
const P = which === 'old' ? 9621 : 9622;
const file = 'file://' + (which === 'old'
  ? '/tmp/perf-old/index.html'
  : '/path/to/cloudcat/desktop/dist/index.html');
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + P, '--window-size=1400,900',
  '--user-data-dir=/tmp/pf' + P + '-' + Date.now(), file
], { stdio: 'ignore' });
let t = null;
for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page'); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pm = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { err: String(r.result.exceptionDetails.exception?.description).slice(0, 150) }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(1700);
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');
let h='';for(let i=0;i<12;i++){h+='<h2>第'+i+'节 标题</h2><p>这是一段用于测试性能的正文内容，包含若干中文字符，用来衡量布局与选区计算的开销。</p><ol><li>列表项一</li><li>列表项二</li><li>列表项三</li></ol>';}
ed.innerHTML=h;initAllBlocks(ed);await wait(300);})()`);
await sleep(600);
const inputRes = await ev(`(async()=>{const ed=document.querySelector('#editor');
const p=ed.querySelector('p')||ed;const rr=p.getBoundingClientRect();
// 模拟 40 次输入：直接改文本并派发 input 事件（走真实 input 处理链路）
const t0=performance.now();
for(let i=0;i<40;i++){
  const tn=(p.firstChild&&p.firstChild.nodeType===3)?p.firstChild:p.appendChild(document.createTextNode(''));
  tn.nodeValue=(tn.nodeValue||'')+'测';
  p.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'测'}));
}
const dt=performance.now()-t0;
await new Promise(r=>requestAnimationFrame(r));
return{total:Math.round(dt*100)/100,perKey:Math.round(dt/40*1000)/1000};})()`);
const res = await ev(`(async()=>{const ed=document.querySelector('#editor');
const targets=[...ed.querySelectorAll('p,li,h2')];
// 同步阻塞：200 次 mousemove（落在真实块上）派发完，主线程被占用的时间，直接决定「跟不跟手」
const t0=performance.now();
for(let i=0;i<200;i++){const el=targets[i%targets.length];const rr=el.getBoundingClientRect();
el.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:rr.left+80,clientY:rr.top+6}));}
const sync=performance.now()-t0;
// 再等 4 帧，让 rAF 排队的处理跑完，测实际总耗时
const t1=performance.now();
for(let i=0;i<4;i++){await new Promise(r2=>requestAnimationFrame(r2));}
const asyncDone=performance.now()-t1;
return{sync:Math.round(sync*100)/100,perMove:Math.round(sync/200*1000)/1000,asyncDone:Math.round(asyncDone)};})()`);
console.log(which, 'input:', JSON.stringify(inputRes), 'move:', JSON.stringify(res));
ws.close(); chrome.kill(); process.exit(0);
