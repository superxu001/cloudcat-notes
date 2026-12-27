import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9073;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9699;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r73e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 430) : '')); };
const setHtml = html => ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);const ed=document.querySelector('#editor');ed.innerHTML=${JSON.stringify(html)};initAllBlocks(ed);await w(240);})()`);
const caretIn = sel => ev(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);document.querySelector('#editor').focus();return 1;})()`);
const press = k => ev(`(()=>{const ed=document.querySelector('#editor');ed.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(k)},bubbles:true,cancelable:true}));return 1;})()`);

// T1 历史标题的旧图标（折线箭头）会被换成实心三角
await setHtml(`<h2><button class="hfold" contenteditable="false" data-tip="收起"><svg class="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M9 6l6 6-6 6"/></svg></button>历史标题</h2><p>正文</p>`);
const t1 = await ev(`(()=>{const b=document.querySelector('#editor h2 .hfold');
return{html:b.innerHTML,pathFill:b.querySelector('path')?.getAttribute('fill'),viewBox:b.querySelector('svg')?.getAttribute('viewBox'),first:b===document.querySelector('#editor h2').firstChild,tip:b.getAttribute('data-tip')};})()`);
ok('T1 历史标题图标同步为实心三角', t1 && t1.viewBox === '0 0 12 12' && t1.pathFill === 'currentColor' && t1.first, JSON.stringify(t1));

// T2 收起范围：下个同级停止
await setHtml(`<h1>章一</h1><p>a1</p><h2>节1</h2><p>b1</p><h3>子节</h3><p>c1</p><h2>节2</h2><p>b2</p><h1>章二</h1><p>d1</p>`);
const t2a = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');
const h2=ed.querySelectorAll('h2')[0];h2.querySelector('.hfold').click();await w(200);
const snap=()=>[...ed.children].map(x=>x.tagName+(x.classList.contains('fold-hidden')?'*':'')+':'+x.textContent.slice(0,3));
const a=snap();h2.querySelector('.hfold').click();await w(180);return{folded:a,unfolded:snap()};})()`);
const h1Fold = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');
const h1=ed.querySelectorAll('h1')[0];h1.querySelector('.hfold').click();await w(200);
return[...ed.children].map(x=>x.tagName+(x.classList.contains('fold-hidden')?'*':'')+':'+x.textContent.slice(0,3));})()`);
const lastFold = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');
ed.querySelectorAll('h1')[0].querySelector('.hfold').click();await w(120);
const h1s=ed.querySelectorAll('h1');h1s[1].querySelector('.hfold').click();await w(200);
return[...ed.children].map(x=>x.tagName+(x.classList.contains('fold-hidden')?'*':'')+':'+x.textContent.slice(0,3));})()`);
const hid = list => list.filter(x => x.includes('*')).map(x => x.replace('*', ''));
const t2ok = t2a
  // 节1 收起：b1 / 子节 / c1 三个，节2 与章二保留
  && hid(t2a.folded).join(',') === 'P:b1,H3:子节,P:c1'
  && t2a.unfolded.every(x => !x.includes('*'))
  // 章一 收起：到章二之前全部收起（7 个），章二保留
  && hid(h1Fold).join(',') === 'P:a1,H2:节1,P:b1,H3:子节,P:c1,H2:节2,P:b2'
  // 章二 是文档最后一个标题：收起至文档末尾（只剩 d1）
  && hid(lastFold).join(',') === 'P:d1';
ok('T2 收起范围到下个同级/文档末尾', t2ok, JSON.stringify({ t2a, h1Fold, lastFold }));

// T2b 容器内标题也能收起（跨层收集）
await setHtml(`<p>前言</p><div class="col-blk" contenteditable="false"><div class="col-col" contenteditable="true"><h2>栏内标题</h2><p>栏内正文</p></div></div>`);
const t2b = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const ed=document.querySelector('#editor');initColumns&&initColumns(ed.querySelector('.col-blk'));
const h=ed.querySelector('.col-col h2');const b=h.querySelector('.hfold');if(!b)return{nofold:true};
b.click();await w(220);const p=ed.querySelector('.col-col p');
return{hidden:p.classList.contains('fold-hidden'),collapsed:h.classList.contains('fold-collapsed')};})()`);
ok('T2b 分栏内标题可收起', t2b && !t2b.nofold && t2b.hidden && t2b.collapsed, JSON.stringify(t2b));

// T3 全局字号只影响正文，标题固定
await setHtml(`<p>正文一行</p><h2>标题二级</h2>`);
const t3 = await ev(`(()=>{const ed=document.querySelector('#editor');state.settings.docFontSize=20;applyDocFontSize();
const p=ed.querySelector('p'),h=ed.querySelector('h2');
const a={body:parseFloat(getComputedStyle(ed).fontSize),h2:parseFloat(getComputedStyle(h).fontSize)};
state.settings.docFontSize=16;applyDocFontSize();
const b={body:parseFloat(getComputedStyle(ed).fontSize),h2:parseFloat(getComputedStyle(h).fontSize)};
return{a,b,h1:parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--doc-fs'))};})()`);
ok('T3 字号只影响正文', t3 && Math.abs(t3.a.body - 20) < 0.6 && Math.abs(t3.a.h2 - 22.7) < 0.6 && Math.abs(t3.b.body - 16) < 0.6 && Math.abs(t3.b.h2 - 22.7) < 0.6, JSON.stringify(t3));

// T4 退格删除分割线
await setHtml(`<p>上文</p><hr><p><br></p>`);
await caretIn('#editor > p:last-child');
await press('Backspace');
await sleep(220);
const t4 = await ev(`(()=>{const ed=document.querySelector('#editor');return{html:ed.innerHTML,hr:ed.querySelectorAll('hr').length,ps:ed.querySelectorAll('p').length};})()`);
ok('T4 退格删除分割线', t4 && t4.hr === 0 && /上文/.test(t4.html) && t4.ps >= 1, JSON.stringify(t4));

// T5 Delete 向后删除分割线
await setHtml(`<p>上文</p><hr><p>下文</p>`);
await caretIn('#editor > p:first-child');
await press('Delete');
await sleep(220);
const t5 = await ev(`(()=>{const ed=document.querySelector('#editor');return{html:ed.innerHTML,hr:ed.querySelectorAll('hr').length};})()`);
ok('T5 Delete 删除分割线', t5 && t5.hr === 0 && /下文/.test(t5.html), JSON.stringify(t5));

// T6 版本
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T6 版本 V4.5.30', t6 && t6.v === 'V4.5.30', JSON.stringify(t6));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
