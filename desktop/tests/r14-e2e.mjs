import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const PORT = 8997;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(1200);

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const P = 9547;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + P, '--window-size=1440,900',
  '--user-data-dir=/tmp/r14' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });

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
const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 115) : '')); };

// T1 工具栏 @ 按钮
const t1 = await ev(`(() => {
  const b = document.querySelector('#dfInner button[data-f="wiki"]');
  if (!b) return { none: true };
  return { text: (b.textContent || '').trim(), hasAt: (b.textContent || '').trim() === '@' || !!(b.querySelector('.ic use[href="#i-at"]')), title: b.title };
})()`);
ok('T1 工具栏链接按钮显示 @', t1 && t1.hasAt, JSON.stringify(t1));

// T2 @ 面板含「插入本文档目录」
const t2 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<h2>第一章</h2><p>正文</p><h3>小节</h3>'; initAllBlocks(ed); ed.focus();
  openWikiPicker(); await wait(300);
  const toc = document.querySelector('[data-toc]');
  const hd = document.querySelector('.modal h3, .modal h2');
  return { hasToc: !!toc, tocText: toc ? toc.textContent.replace(/\\s+/g, ' ').trim() : '', heading: hd ? hd.textContent : '' };
})()`);
ok('T2 @面板已移除插入目录入口（符合新版）', !t2.hasToc, JSON.stringify(t2));

// T3 插入目录块
const t3 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const toc = document.querySelector('[data-toc]');
  if (!toc) return { none: true };
  toc.click(); await wait(400);
  const blk = document.querySelector('#editor .toc-blk');
  if (!blk) return { none: true };
  const items = [...blk.querySelectorAll('.toc-item')];
  return {
    exists: true, count: items.length,
    texts: items.map(a => a.textContent.trim()),
    hasAnchor: items.every(a => !!a.dataset.anchor),
    lv: items.map(a => a.className.match(/lv\\d/) ? a.className.match(/lv\\d/)[0] : '')
  };
})()`);
ok('T3 插入目录入口已移除（符合新版）', !!t3.none, JSON.stringify(t3));

// T4 品牌区横幅（有背景/边框）
const t4 = await ev(`(() => {
  const b = document.querySelector('.account');
  if (!b) return { none: true };
  const cs = getComputedStyle(b);
  const name = document.querySelector('.account-name');
  return { border: cs.borderTopWidth, radius: cs.borderRadius, name: name ? name.textContent.trim() : '' };
})()`);
ok('T4 账号区为无框头像行（头像+名称）', t4 && parseFloat(t4.border) === 0 && t4.name === '云猫笔记', JSON.stringify(t4));

// T5 收起按钮为贴边细条
const t5 = await ev(`(() => {
  const b = document.querySelector('#btnCollapse');
  if (!b) return { none: true };
  const cs = getComputedStyle(b);
  const sb = document.querySelector('.sidebar');
  const br = b.getBoundingClientRect(), sr = sb.getBoundingClientRect();
  return {
    cls: b.className, w: Math.round(br.width), h: Math.round(br.height),
    pos: cs.position, opacity: cs.opacity,
    nearRight: Math.abs((br.left + br.width / 2) - sr.right) < 14
  };
})()`);
ok('T5 收起按钮为贴边细条', t5 && /collapse-strip/.test(t5.cls) && t5.pos === 'absolute' && t5.nearRight && t5.w <= 20 && t5.h >= 40, JSON.stringify(t5));

// T6 窄图标条有 hover 提示
const t6 = await ev(`(() => {
  const btns = [...document.querySelectorAll('#miniRail .mr-btn')];
  const withTip = btns.filter(b => b.dataset.tip);
  return { total: btns.length, withTip: withTip.length, sample: withTip.slice(0, 3).map(b => b.dataset.tip) };
})()`);
ok('T6 窄图标条有 hover 提示', t6 && t6.withTip >= 8, JSON.stringify(t6));

// T7 收起态点击图标 → 展开侧栏并切视图
const t7 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  document.querySelector('.app').classList.add('collapsed');
  await wait(120);
  const before = { collapsed: document.querySelector('.app').classList.contains('collapsed'), view: state.view };
  const btn = document.querySelector('#miniRail .mr-btn[data-mr="star"]');
  if (!btn) return { none: true };
  btn.click(); await wait(250);
  return {
    before,
    afterCollapsed: document.querySelector('.app').classList.contains('collapsed'),
    afterView: state.view
  };
})()`);
ok('T7 收起态点击图标展开侧栏并切视图', t7 && t7.before.collapsed && !t7.afterCollapsed && t7.afterView === 'star', JSON.stringify(t7));

// T8 日期面板结构
const t8 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<p>x</p>'; initAllBlocks(ed); ed.focus();
  openDatePicker(null); await wait(250);
  const pop = document.querySelector('.cc-pop.dp-pop');
  if (!pop) return { none: true };
  const days = pop.querySelectorAll('.dp-day');
  const hasOn0 = !!pop.querySelector('.dp-day.on');
  const t0 = pop.querySelector('.dp-title').textContent;
  pop.querySelector('[data-nav="1"]').click(); await wait(80);
  const t1 = pop.querySelector('.dp-title').textContent;
  return {
    days: days.length, weeks: pop.querySelectorAll('.dp-week span').length,
    title: t0, next: t1,
    quick: [...pop.querySelectorAll('.dp-q')].map(x => x.textContent),
    hasOn: hasOn0
  };
})()`);
ok('T8 日期面板：42 格 / 7 星期 / 四向翻页 / 快捷项 / 今日高亮', t8 && t8.days === 42 && t8.weeks === 7 && t8.quick.length === 4 && t8.next !== t8.title && t8.hasOn, JSON.stringify(t8));

console.log('\n页面错误:', errs.length ? errs : 'none');
console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill();
process.exit(0);
