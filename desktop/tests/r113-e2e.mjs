import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9113;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9764;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r113e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 620) : '')); };

// 准备：在正文列表项中输入 9 个中文，光标停在末尾
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');ed.innerHTML='<ul><li>示例需求需求进展</li></ul>';initAllBlocks(ed);ed.focus();
const li=ed.querySelector('li');const rg=document.createRange();rg.selectNodeContents(li);rg.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(rg);return 'ok';})()`);
await sleep(160);

// T1 组合期：编辑器进入 ime-composing（原生光标透明），自绘光标 #imeCaret 出现在选区（预编辑文本）末尾
const comp = await send('Input.imeSetComposition', { text: "yy'xd", selectionStart: 5, selectionEnd: 5 });
await sleep(280);
const t1 = await ev(`(()=>{const ed=document.querySelector('#editor');const li=ed.querySelector('li');const s=getSelection();const rg=s.getRangeAt(0);const rect=rg.getBoundingClientRect();const c=document.querySelector('#imeCaret');const cr=c?c.getBoundingClientRect():null;const cs=c?getComputedStyle(c):null;register=null;return{cls:ed.classList.contains('ime-composing'),caretColor:getComputedStyle(ed).caretColor,text:ed.textContent,caretShown:!!c&&cs.display!=='none'&&cr.width>0&&cr.height>0,caretLeft:cr?cr.left:-1,caretWidth:cr?cr.width:-1,caretHeight:cr?cr.height:-1,caretTop:cr?cr.top:-1,selLeft:rect.left,selHeight:rect.height,caretColorCSS:cs?cs.backgroundColor:'',caretZ:cs?cs.pointerEvents:''};})()`);
ok('T1 组合期：原生光标隐藏，自绘光标位于预编辑文本末尾（与选区重合）',
  comp && !comp.error && t1 && t1.cls && t1.caretShown && t1.caretColor === 'rgba(0, 0, 0, 0)'
  && t1.text.includes("yy'xd") && Math.abs(t1.caretLeft - t1.selLeft) <= 1.5
  && t1.caretWidth === 2 && Math.abs(t1.caretHeight - t1.selHeight) <= 1.5 && t1.caretColorCSS !== 'rgba(0, 0, 0, 0)'
  && t1.caretZ === 'none', JSON.stringify(t1));

// T2 选字上屏（提交）后：清理 ime-composing / 隐藏自绘光标，文字正确写入
await send('Input.insertText', { text: '影响' });
await sleep(320);
const t2 = await ev(`(()=>{const ed=document.querySelector('#editor');const c=document.querySelector('#imeCaret');return{cls:ed.classList.contains('ime-composing'),caretColor:getComputedStyle(ed).caretColor,caretHidden:!c||getComputedStyle(c).display==='none',text:ed.textContent,html:ed.innerHTML};})()`);
ok('T2 上屏后：恢复原生光标，自绘光标隐藏，文字正确',
  t2 && !t2.cls && t2.caretColor !== 'rgba(0, 0, 0, 0)' && t2.caretHidden && t2.text.includes('影响') && !t2.text.includes("yy'xd")
  && t2.text.startsWith('示例需求需求进展'), JSON.stringify(t2));

// T3 富文本结构（飞书粘贴的 pre-wrap div + span）里组合输入：自绘光标仍贴合选区末端
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(380);
const ed=document.querySelector('#editor');ed.innerHTML='<div data-zone-id="z" style="color: rgb(0,0,0); font-size: medium; white-space: pre-wrap;"><span style="font-size: 13px;">示例需求需求进展</span></div>';ed.focus();
const sp=ed.querySelector('span');const rg=document.createRange();rg.selectNodeContents(sp);rg.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(rg);return 'ok';})()`);
await sleep(150);
await send('Input.imeSetComposition', { text: "yy'xd", selectionStart: 5, selectionEnd: 5 });
await sleep(280);
const t3 = await ev(`(()=>{const ed=document.querySelector('#editor');const c=document.querySelector('#imeCaret');const cr=c?c.getBoundingClientRect():null;const rr=getSelection().getRangeAt(0).getBoundingClientRect();return{cls:ed.classList.contains('ime-composing'),shown:!!c&&getComputedStyle(c).display!=='none',left:cr?cr.left:-1,selLeft:rr.left,text:ed.textContent};})()`);
ok('T3 飞书富文本结构内组合输入：自绘光标同样位于选区末端',
  t3 && t3.cls && t3.shown && Math.abs(t3.left - t3.selLeft) <= 1.5 && t3.text.includes("yy'xd"), JSON.stringify(t3));
await send('Input.insertText', { text: '影响' }); await sleep(220);
const t3b = await ev(`(()=>{const ed=document.querySelector('#editor');return{cls:ed.classList.contains('ime-composing'),text:ed.textContent};})()`);
ok('T3b 富文本结构上屏后清理状态且文字正确', t3b && !t3b.cls && t3b.text.includes('影响'), JSON.stringify(t3b));

// T4 版本 V4.5.30 + 更新日志
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasItem:!!(log&&log.textContent.includes('预编辑拼音'))};})()`);
ok('T4 版本 V4.5.30 + 更新日志', t4 && t4.v === 'V4.5.30' && t4.appVer === 'V4.5.30' && t4.hasLog && t4.hasItem, JSON.stringify(t4));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
