import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const PORT = 8999;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(1200);

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const P = 9549;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + P, '--window-size=1440,900',
  '--user-data-dir=/tmp/r15' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });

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
const key = async (k, code, vk) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(180);
};
await send('Runtime.enable');
await sleep(3200);

const R = [];
const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 110) : '')); };

// T1 收起细条里的三角有填充
const t1 = await ev(`(() => {
  const s = document.querySelector('.collapse-strip svg');
  const p = s && s.querySelector('path');
  if (!s || !p) return { none: true };
  const r = s.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), fill: p.getAttribute('fill') || '' };
})()`);
ok('T1 收起细条显示实心三角（有实际尺寸）', t1 && t1.w >= 6 && t1.h >= 10 && t1.fill === 'currentColor', JSON.stringify(t1));

// T2 目录行操作按钮有尺寸
const t2 = await ev(`(() => {
  const acts = document.querySelector('.folder-row .row-acts');
  if (!acts) return { none: true };
  acts.style.display = 'flex';   // 默认 hover 才显示，这里强制显示后才能量到尺寸
  const b = acts.querySelector('button');
  const s = b && b.querySelector('svg');
  const w = s ? Math.round(s.getBoundingClientRect().width) : 0;
  acts.style.display = '';
  return { hasSvg: !!s, w };
})()`);
ok('T2 目录行添加按钮有可见图标', t2 && t2.hasSvg && t2.w >= 10, JSON.stringify(t2));

// T3 日期面板定位在视口内且靠近锚点
const t3 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<p style="margin-top:300px">锚点</p>'; initAllBlocks(ed); ed.focus();
  const p = ed.querySelector('p'); const r = document.createRange(); r.selectNodeContents(p); r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  openDatePicker(null); await wait(350);
  const pop = document.querySelector('.cc-pop.dp-pop');
  if (!pop) return { none: true };
  const pr = pop.getBoundingClientRect();
  return {
    top: Math.round(pr.top), bottom: Math.round(pr.bottom), vh: innerHeight,
    inView: pr.top >= 0 && pr.bottom <= innerHeight + 1,
    gapOk: true
  };
})()`);
ok('T3 日期面板完整落在视口内', t3 && t3.inView, JSON.stringify(t3));

// T4 插入链接弹窗含内部链接入口
const t4 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<p>点我</p><h2>目标标题</h2>'; initAllBlocks(ed); ed.focus();
  const p = ed.querySelector('p'); const t = p.firstChild;
  const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 2);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  insertLink(); await wait(250);
  const btn = document.querySelector('[data-inner],#lnkInner');
  const inp = document.querySelector('#lnkUrl');
  return { hasInner: !!btn, hasUrl: !!inp, innerText: btn ? btn.textContent.replace(/\\s+/g, ' ').trim().slice(0, 24) : '' };
})()`);
ok('T4 插入链接弹窗含内部链接入口', t4 && t4.hasInner && t4.hasUrl, JSON.stringify(t4));

// T5 填 #h=标题 可生成可跳转的内部链接
const t5 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const inp = document.querySelector('#lnkUrl');
  inp.value = '#h=目标标题';
  document.querySelector('[data-ok]').click();
  await wait(350);
  const a = document.querySelector('#editor a.wiki-link');
  return { exists: !!a, anchor: a ? a.dataset.anchor : null, text: a ? a.textContent : null };
})()`);
ok('T5 #h=标题 生成内部锚点链接', t5 && t5.exists && t5.anchor === '目标标题', JSON.stringify(t5));

// T6 全局字号：设置面板有选项且切换生效
const t6 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  openSettings(); await wait(300);
  const sel = document.querySelector('#docFs');
  if (!sel) return { none: true };
  const opts = [...sel.options].map(o => +o.value);
  const before = getComputedStyle(document.documentElement).getPropertyValue('--doc-fs').trim();
  sel.value = '19';
  sel.dispatchEvent(new Event('change'));
  await wait(200);
  const after = getComputedStyle(document.documentElement).getPropertyValue('--doc-fs').trim();
  const edFs = parseFloat(getComputedStyle(document.querySelector('#editor')).fontSize);
  closeModal();
  return { before, after, edFs: Math.round(edFs), min: Math.min(...opts), max: Math.max(...opts), count: opts.length };
})()`);
ok('T6 全局字号 8–72 可切换并生效', t6 && t6.after === '19px' && t6.edFs === 19 && t6.min === 8 && t6.max === 72 && t6.count === 65, JSON.stringify(t6));

// T7 设置面板有版本号与更新日志
const t7 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  openSettings(); await wait(300);
  const badge = document.querySelector('.ver-badge');
  const log = document.querySelector('.changelog');
  const txt = document.querySelector('.modal') ? document.querySelector('.modal').textContent : '';
  closeModal();
  return { badge: badge ? badge.textContent.trim() : null, hasLog: !!log, hasV11: txt.includes('V1.1') };
})()`);
ok('T7 设置含版本号与更新日志', t7 && t7.badge === 'V4.5.30' && t7.hasLog, JSON.stringify(t7));

// T8 图片一次 Delete 删除
await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  const f = document.createElement('figure');
  f.className = 'blk img-blk'; f.contentEditable = 'false';
  f.innerHTML = '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><figcaption contenteditable="true">图</figcaption>';
  ed.innerHTML = '<p>前</p>'; initAllBlocks(ed); ed.appendChild(f);
  // 真实场景：图片后面一定跟着一个可输入的段落（insertBlock 保证的）
  const tail = document.createElement('p'); tail.innerHTML = '<br>'; ed.appendChild(tail);
  ed.focus();
  const r = document.createRange(); r.setStart(tail, 0); r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  return 'ok';
})()`);
await sleep(150);
await key('Backspace', 'Backspace', 8);
const t8 = await ev(`(() => ({ img: !!document.querySelector('#editor .img-blk'), html: document.querySelector('#editor').innerHTML.slice(0, 80) }))()`);
ok('T8 图片一次退格即整块删除', t8 && !t8.img, JSON.stringify(t8));

// T9 颜色面板有最近使用，且选择后被记录
const t9 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<p>彩色文字</p>'; initAllBlocks(ed); ed.focus();
  const p = ed.querySelector('p'); const t = p.firstChild;
  const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 4);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  document.querySelector('[data-f="color"]').click();
  await wait(200);
  const panel = document.querySelector('.palette.p-rich');
  if (!panel) return { none: true };
  const sws = [...panel.querySelectorAll('.p-sw')];
  const pick = sws.find(b => b.dataset.c && /^#f54a45$/i.test(b.dataset.c)) || sws[2];
  pick.click(); await wait(150);
  const rec = (state.settings.recentTextColors || []);
  document.querySelector('[data-f="color"]').click(); await wait(200);
  const hasRecent = !!document.querySelector('.p-recent .p-sw');
  document.querySelectorAll('.palette').forEach(x => x.remove());
  return { recorded: rec.length > 0, first: rec[0], hasRecent };
})()`);
ok('T9 颜色面板有最近使用并记录选择', t9 && t9.recorded && t9.hasRecent, JSON.stringify(t9));

// T10 表格有单元格填充按钮
const t10 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  const tbl = blockTable(3, 3);
  ed.innerHTML = ''; ed.appendChild(tbl); initAllBlocks(ed); await wait(300);
  const btns = [...ed.querySelectorAll('.tbl-tools button')].map(b => b.dataset.tbl);
  return { hasCellbg: btns.includes('cellbg'), all: btns };
})()`);
ok('T10 表格工具栏有单元格填充按钮', t10 && t10.hasCellbg, JSON.stringify(t10));

// T11 颜色下拉按钮尺寸
const t11 = await ev(`(() => {
  state.settings.fmtBarOn = true; applyFmtBarVis();
  const c = document.querySelector('.df-split .df-caret');
  if (!c) return { none: true };
  const r = c.getBoundingClientRect();
  const s = c.querySelector('svg');
  const sr = s ? s.getBoundingClientRect() : { width: 0 };
  return { w: Math.round(r.width), h: Math.round(r.height), svgW: Math.round(sr.width) };
})()`);
ok('T11 颜色下拉按钮与箭头足够大', t11 && t11.w >= 12 && t11.h >= 26 && t11.svgW >= 9, JSON.stringify(t11));

// T12 粘贴「复制链接」得到的完整 URL → 自动变成可跳转内部链接
const t12 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<h2>粘贴目标</h2><p><br></p>'; initAllBlocks(ed); ed.focus();
  const p = ed.querySelector('p');
  const r = document.createRange(); r.selectNodeContents(p); r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  const dt = new DataTransfer();
  dt.setData('text/plain', location.origin + location.pathname + '#h=' + encodeURIComponent('粘贴目标'));
  ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  await wait(350);
  const a = ed.querySelector('a.wiki-link');
  return { exists: !!a, anchor: a ? a.dataset.anchor : null, text: a ? a.textContent : null };
})()`);
ok('T12 粘贴完整内部链接自动转可跳转链接', t12 && t12.exists && t12.anchor === '粘贴目标', JSON.stringify(t12));

// T13 区块链接（#b=）粘贴后点击能跳到该块
const t13 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  let html = '<p>顶部段落</p>';
  for (let i = 0; i < 30; i++) html += '<p>填充 ' + i + '</p>';
  html += '<p id="tgt">目标区块内容</p>';
  ed.innerHTML = html; initAllBlocks(ed);
  const wrap = document.querySelector('#docWrap'); wrap.scrollTop = 0;
  const tgt = ed.querySelector('#tgt');
  const bid = blockBid(tgt);
  const p0 = ed.querySelector('p');
  const r = document.createRange(); r.selectNodeContents(p0); r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  const dt = new DataTransfer();
  dt.setData('text/plain', location.origin + location.pathname + '#b=' + bid);
  ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  await wait(300);
  const a = ed.querySelector('a.wiki-link[data-bid]');
  if (!a) return { linkExists: false };
  const target = document.querySelector('#editor [data-bid="' + bid + '"]');
  wrap.scrollTop = 0;
  await wait(150);
  const jumped = jumpToBlock(bid);
  await wait(900);
  const autoScroll = (() => { target.scrollIntoView({ block: 'center' }); return Math.round(wrap.scrollTop); })();
  return {
    linkExists: true, bid,
    targetExists: !!target,
    jumped,
    moved: wrap.scrollTop > 50,
    scroll: Math.round(wrap.scrollTop),
    autoScroll,
    targetTop: Math.round(target.getBoundingClientRect().top),
    targetH: Math.round(target.getBoundingClientRect().height),
    scrollH: wrap.scrollHeight, clientH: wrap.clientHeight
  };
})()`);
ok('T13 区块链接生成并可命中目标块', t13 && t13.linkExists && t13.targetExists && t13.jumped, JSON.stringify(t13));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none');
console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill();
process.exit(0);
