import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const PORT = 8991;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(1200);

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const P = 9541;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + P, '--window-size=1440,900',
  '--user-data-dir=/tmp/r13' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });

let t = null;
for (let i = 0; i < 50; i++) {
  await sleep(300);
  try {
    const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json();
    t = l.find(x => x.type === 'page' && x.url.includes(String(PORT)));
    if (t) break;
  } catch (e) { }
}
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || '');
});
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description || 'eval error' };
  return r.result?.result?.value;
};
await send('Runtime.enable');
await sleep(3200);

const R = [];
const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 110) : '')); };

// 图片块构造器（与 readImage 一致的最小结构）
const MKIMG = `(i) => {
  const f = document.createElement('figure');
  f.className = 'blk img-blk'; f.contentEditable = 'false';
  f.innerHTML = '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="i' + i + '"><figcaption contenteditable="true">i' + i + '</figcaption>';
  return f;
}`;

// T1 两张自动并排
const t1 = await ev(`(async () => {
  const mk = ${MKIMG};
  const ed = document.querySelector('#editor');
  ed.innerHTML = ''; initAllBlocks(ed);
  const a = mk(1), b = mk(2);
  ed.appendChild(a); ed.appendChild(b);
  const n = autoLayoutImages(b);
  const w1 = a.getBoundingClientRect().width, w2 = b.getBoundingClientRect().width;
  const edw = ed.getBoundingClientRect().width;
  return { n, dw1: a.dataset.w, dw2: b.dataset.w, w1: Math.round(w1), w2: Math.round(w2), edw: Math.round(edw),
           sameRow: Math.abs(a.getBoundingClientRect().top - b.getBoundingClientRect().top) < 4 };
})()`);
ok('T1 两张图自动并排(50%)', t1 && t1.dw1 === '50' && t1.dw2 === '50' && t1.sameRow, JSON.stringify(t1));

// T2 三张 → 33
const t2 = await ev(`(async () => {
  const mk = ${MKIMG};
  const ed = document.querySelector('#editor');
  ed.innerHTML = ''; initAllBlocks(ed);
  const a = mk(1), b = mk(2), c = mk(3);
  ed.appendChild(a); ed.appendChild(b); ed.appendChild(c);
  const n = autoLayoutImages(c);
  const tops = [a,b,c].map(x => Math.round(x.getBoundingClientRect().top));
  return { n, dw: [a.dataset.w, b.dataset.w, c.dataset.w], tops, sameRow: new Set(tops).size === 1 };
})()`);
ok('T2 三张图并排(33%)', t2 && t2.dw.join() === '33,33,33' && t2.sameRow, JSON.stringify(t2));

// T3 四张 → 25
const t3 = await ev(`(async () => {
  const mk = ${MKIMG};
  const ed = document.querySelector('#editor');
  ed.innerHTML = ''; initAllBlocks(ed);
  const figs = [1,2,3,4].map(mk);
  figs.forEach(f => ed.appendChild(f));
  const n = autoLayoutImages(figs[3]);
  const tops = figs.map(x => Math.round(x.getBoundingClientRect().top));
  return { n, dw: figs.map(f => f.dataset.w), sameRow: new Set(tops).size === 1 };
})()`);
ok('T3 四张图并排(25%)', t3 && t3.dw.join() === '25,25,25,25' && t3.sameRow, JSON.stringify(t3));

// T4 单张保持整行（无 data-w）
const t4 = await ev(`(async () => {
  const mk = ${MKIMG};
  const ed = document.querySelector('#editor');
  ed.innerHTML = ''; initAllBlocks(ed);
  const a = mk(1);
  ed.appendChild(a);
  const n = autoLayoutImages(a);
  return { n, dw: a.dataset.w || null, disp: getComputedStyle(a).display };
})()`);
ok('T4 单张图保持整行', t4 && t4.n === 1 && !t4.dw && t4.disp === 'block', JSON.stringify(t4));

// T5 邻居已有手动宽度时新图跟随
const t5 = await ev(`(async () => {
  const mk = ${MKIMG};
  const ed = document.querySelector('#editor');
  ed.innerHTML = ''; initAllBlocks(ed);
  const a = mk(1); a.dataset.w = '33';
  const b = mk(2);
  ed.appendChild(a); ed.appendChild(b);
  autoLayoutImages(b);
  return { dwA: a.dataset.w, dwB: b.dataset.w };
})()`);
ok('T5 新图跟随邻居手动宽度', t5 && t5.dwA === '33' && t5.dwB === '33', JSON.stringify(t5));

// T6 chip 在段落内不占整行
const t6 = await ev(`(async () => {
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<p>会议定在 <span class="cc-chip cc-date" contenteditable="false" data-date="2026-12-11">2026年12月11日</span> 由 <span class="cc-chip cc-person" contenteditable="false" data-person="沈知夏">沈知夏</span> 负责。</p>';
  initAllBlocks(ed);
  const d = ed.querySelector('.cc-date'), p = ed.querySelector('.cc-person');
  const pw = ed.querySelector('p').getBoundingClientRect().width;
  return { dw: Math.round(d.getBoundingClientRect().width), pw: Math.round(pw), disp: getComputedStyle(d).display,
           dateOk: d.getBoundingClientRect().width < pw * 0.9, personOk: p.getBoundingClientRect().width < pw * 0.9 };
})()`);
ok('T6 chip 在段落内只占自身宽度', t6 && t6.dateOk && t6.personOk, JSON.stringify(t6));

// T7 chip 在 flex 容器里不被拉伸
const t7 = await ev(`(async () => {
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<div style="display:flex;flex-direction:column;width:600px"><span class="cc-chip cc-date" contenteditable="false" data-date="2026-12-11">2026年12月11日</span></div>';
  initAllBlocks(ed);
  const d = ed.querySelector('.cc-date');
  const dw = d.getBoundingClientRect().width;
  return { dw: Math.round(dw), flex: getComputedStyle(d).flex, stretched: dw >= 500 };
})()`);
ok('T7 flex 容器里 chip 不被拉伸', t7 && !t7.stretched && t7.dw < 200, JSON.stringify(t7));

console.log('\n页面错误:', errs.length ? errs : 'none');
console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill();
process.exit(0);
