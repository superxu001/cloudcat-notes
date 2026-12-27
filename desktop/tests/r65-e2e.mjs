import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9065;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9682;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r65e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
const key = async ch => {
  const p = ch === ' ' ? { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, text: ' ' } : { type: 'keyDown', text: ch, key: ch, unmodifiedText: ch };
  await send('Input.dispatchKeyEvent', p);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code: ch === ' ' ? 'Space' : undefined });
  await sleep(170);
};
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 420) : '')); };

// T1 已有文字前加「- 」→ 转列表且文字保留
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await wait(500);
const ed=document.querySelector('#editor');ed.innerHTML='<p>示例承运：</p>';initAllBlocks(ed);ed.focus();
const p=ed.querySelector('p');const r=document.createRange();r.setStart(p.firstChild,0);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);await wait(250);})()`);
await key('-'); await key(' ');
await sleep(350);
const t1 = await ev(`(()=>{const ed=document.querySelector('#editor');const li=ed.querySelector('ul li');return{html:ed.innerHTML,isList:!!ed.querySelector('ul'),liText:li?li.textContent.trim():'',kept:ed.textContent.includes('示例承运')};})()`);
ok('T1 加「-」转列表不丢文字', t1 && t1.isList && t1.kept && t1.liText === '示例承运：', JSON.stringify(t1));

// T2 已有列表项追加文字，marker 不丢
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<ul><li>已有</li></ul>';initAllBlocks(ed);ed.focus();const li=ed.querySelector('ul li');const r=document.createRange();r.selectNodeContents(li);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);await wait(250);})()`);
await key('输'); await key('入');
await sleep(300);
const t2 = await ev(`(()=>{const ed=document.querySelector('#editor');const li=ed.querySelector('ul li');const cs=li?getComputedStyle(li,'::before'):null;return{html:ed.innerHTML,liText:li?li.textContent.trim():'',marker:cs?cs.content:'',dotW:cs?cs.width:'',hasUl:!!ed.querySelector('ul')};})()`);
ok('T2 列表项追加文字序号不丢', t2 && t2.hasUl && t2.liText.indexOf('已有输入') === 0 && t2.marker === '""' && t2.dotW === '5px', JSON.stringify(t2));

// T3 折叠按钮与块手柄不重叠，默认可见
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<h1>20261214</h1><p>正文</p>';initAllBlocks(ed);await wait(400);})()`);
const pos = await ev(`(()=>{const h=document.querySelector('#editor h1');const r=h.getBoundingClientRect();return{x:Math.round(r.left+30),y:Math.round(r.top+r.height/2)};})()`);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y }); await sleep(500);
const t3 = await ev(`(()=>{const ed=document.querySelector('#editor');const h=ed.querySelector('h1');const fold=h.querySelector('.hfold');const handle=document.querySelector('#blkHandle');const fr=fold.getBoundingClientRect(),hr=handle?handle.getBoundingClientRect():null,hb=h.getBoundingClientRect();const di=document.querySelector('#docWrap .doc-inner').getBoundingClientRect();
return{foldLeft:Math.round(fr.left-hb.left),opacity:getComputedStyle(fold).opacity,handleShown:handle?handle.classList.contains('show'):false,gap:hr?Math.round(fr.left-hr.right):null,handleW:hr?Math.round(hr.width):null,handleLeft:hr?Math.round(hr.left):null,innerLeft:Math.round(di.left)};})()`);
ok('T3 折叠按钮与手柄不重叠', t3 && t3.foldLeft <= -18 && t3.opacity === '1' && t3.handleShown && t3.gap >= 4 && t3.handleLeft >= t3.innerLeft, JSON.stringify(t3));

// T4 提醒勾选后 chip 立即变闹钟 + 时间
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');ed.innerHTML='<p>日期：<span class="cc-chip cc-date" data-date="2026-12-14">12月14日</span> 结束</p>';initAllBlocks(ed);await wait(300);ed.querySelector('.cc-chip.cc-date').click();await wait(400);
const pop=document.querySelector('.cc-pop');const cb=pop.querySelector('#dpRemindOn');if(cb&&!cb.checked)cb.click();await wait(500);
const chip=document.querySelector('#editor .cc-chip.cc-date');
return{hasOk:!!pop.querySelector('.dp-remind-ok'),cls:chip.className,text:chip.textContent.trim(),remind:chip.dataset.remind||'',hasClock:chip.innerHTML.indexOf('circle')>=0};})()`);
ok('T4 勾选提醒即刻变闹钟', t4 && t4.hasOk === false && t4.cls.indexOf('has-remind') >= 0 && /明天|今天/.test(t4.text) && /\d{2}:\d{2}/.test(t4.text) && t4.remind.length > 0, JSON.stringify(t4));

// T5 版本
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);
const v=document.querySelector('.ver-badge'),log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',v38:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T5 版本 V4.5.30', t5 && t5.v === 'V4.5.30' && t5.v38, JSON.stringify(t5));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
