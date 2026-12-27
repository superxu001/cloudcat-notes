import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const PORT = 8967;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(1200);

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const P = 9518;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + P, '--window-size=1440,900',
  '--user-data-dir=/tmp/cdpV2' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });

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
  await sleep(200);
};
await send('Runtime.enable');
await sleep(3200);

const R = [];
const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 100) : '')); };

const CHIPHTML = '<p>前缀 <span class="cc-chip cc-date" contenteditable="false" data-date="2026-12-11"><span class="cc-ico"><svg viewBox="0 0 24 24"></svg></span><span class="cc-txt">2026年12月11日</span></span>&nbsp;</p>';

// T1 日期 chip 结构 / 样式
const t1 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<p>A</p>'; initAllBlocks(ed); ed.focus();
  const p = ed.querySelector('p'); const r = document.createRange(); r.selectNodeContents(p); r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  insertDateChip('2026-12-11'); await wait(120);
  const chip = ed.querySelector('.cc-date');
  if (!chip) return { none: true };
  const cs = getComputedStyle(chip);
  return { hasIco: !!chip.querySelector('.cc-ico svg'), emoji: chip.textContent.includes('📅'), text: chip.textContent,
           w: chip.offsetWidth, h: chip.offsetHeight, icow: chip.querySelector('.cc-ico').offsetWidth,
           userModify: cs.webkitUserModify, radius: cs.borderRadius };
})()`);
ok('T1 日期 chip 用 SVG 图标', t1 && t1.hasIco, JSON.stringify(t1 && { w: t1.w, h: t1.h, icow: t1.icow }));
ok('T1b 日期 chip 无 emoji、文字完整', t1 && !t1.emoji && t1.text === '12月11日', t1 && t1.text);
ok('T7 chip 内核禁编辑(-webkit-user-modify)', t1 && t1.userModify === 'read-only', t1 && t1.userModify);

// T2 人员 chip 姓名
const t2 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<p>由</p>'; initAllBlocks(ed); ed.focus();
  const p = ed.querySelector('p'); const r = document.createRange(); r.selectNodeContents(p); r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  insertPersonChip('林知夏'); await wait(120);
  const chip = ed.querySelector('.cc-person');
  if (!chip) return { none: true };
  return { text: chip.textContent, hasAvatar: !!chip.querySelector('.cc-avatar'), w: chip.offsetWidth };
})()`);
ok('T2 人员 chip 含姓名与头像', t2 && t2.text === '小林知夏' && t2.hasAvatar, t2 && JSON.stringify(t2));

// T3 光标在 chip 后按 Backspace → 整体删除（真实按键）
await ev(`(async () => {
  const ed = document.querySelector('#editor');
  ed.innerHTML = ${JSON.stringify(CHIPHTML)};
  initAllBlocks(ed); ed.focus();
  const chip = ed.querySelector('.cc-date');
  const r = document.createRange(); r.setStartAfter(chip); r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  return 'ok';
})()`);
await sleep(100);
await key('Backspace', 'Backspace', 8);
const t3 = await ev(`(() => { const ed = document.querySelector('#editor'); return { exists: !!ed.querySelector('.cc-date'), html: ed.innerHTML.slice(0,120) }; })()`);
ok('T3 chip 后 Backspace 整体删除', t3 && !t3.exists, JSON.stringify(t3));

// T4a chip 内文字不可被选中（user-select:none + read-only 生效），因此无法逐字删内部文字
const t4a = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = ${JSON.stringify(CHIPHTML)};
  initAllBlocks(ed); ed.focus();
  const chip = ed.querySelector('.cc-date');
  const tn = chip.querySelector('.cc-txt').firstChild;
  const r = document.createRange(); r.setStart(tn, 1); r.setEnd(tn, 4);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  await wait(60);
  return {
    selText: getSelection().toString(),
    collapsed: getSelection().rangeCount ? getSelection().getRangeAt(0).collapsed : null,
    chipText: chip.textContent,
    userSelect: getComputedStyle(chip).webkitUserSelect
  };
})()`);
ok('T4a chip 内文字不可选中（无法逐字删）', t4a && t4a.selText === '' && t4a.userSelect === 'none' && t4a.chipText === '2026年12月11日', JSON.stringify(t4a));

// T4b 光标落在 chip 内（WKWebView 语义，用合成事件模拟）→ 整块移除
const t4b = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = ${JSON.stringify(CHIPHTML)};
  initAllBlocks(ed); ed.focus();
  const chip = ed.querySelector('.cc-date');
  const tn = chip.querySelector('.cc-txt').firstChild;
  const r = document.createRange(); r.setStart(tn, 4); r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  await wait(30);
  const ke = new KeyboardEvent('keydown', { key:'Backspace', code:'Backspace', keyCode:8, bubbles:true, cancelable:true });
  ed.dispatchEvent(ke);
  await wait(60);
  return { prevented: ke.defaultPrevented, exists: !!ed.querySelector('.cc-date') };
})()`);
ok('T4b 光标在 chip 内部 → 整块移除', t4b && !t4b.exists && t4b.prevented, JSON.stringify(t4b));

// T5 斜杠面板图标
const t5 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  ed.innerHTML = '<p>x</p>'; initAllBlocks(ed); ed.focus();
  openSlash(); await wait(220);
  const d = document.querySelector('[data-cmd="date"]');
  const p = document.querySelector('[data-cmd="person"]');
  const chk = el => el ? { hasSvg: !!el.querySelector('.licon svg'), txt: el.querySelector('.licon').textContent.trim() } : null;
  return { date: chk(d), person: chk(p) };
})()`);
ok('T5 斜杠-日期/人员图标为 SVG 且无 undefined', t5 && t5.date && t5.person && t5.date.hasSvg && t5.person.hasSvg && !/undefined/.test(t5.date.txt + t5.person.txt), JSON.stringify(t5));

// T6 数据表日期单元格
const t6 = await ev(`(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ed = document.querySelector('#editor');
  const node = document.createElement('div');
  node.className = 'blk db-blk'; node.setAttribute('contenteditable','false');
  node.dataset.db = JSON.stringify({ title:'T', fields:[{id:'f1',name:'日期',type:'date',options:[]}], rows:[{id:'r1',cells:{f1:'2026-12-11'}}], view:'table' });
  ed.innerHTML=''; ed.appendChild(node); initAllBlocks(ed); await wait(300);
  const dd = ed.querySelector('.db-date');
  return { exists: !!dd, hasSvg: !!(dd && dd.querySelector('.cc-ico svg')), text: dd ? dd.textContent : null };
})()`);
ok('T6 数据表日期单元格用 SVG', t6 && t6.hasSvg && t6.text === '12月11日', JSON.stringify(t6));

// T8 旧数据迁移：残缺 chip（真实历史数据形态）在加载时被无损重建
const t8 = await ev(`(async () => {
  const ed = document.querySelector('#editor');
  ed.innerHTML =
    '<p>旧日期 <span class="cc-chip cc-date" data-date="2026-12-12">📅 2026年12月1</span></p>' +
    '<p>旧人员 <span class="cc-chip cc-person" data-person="hello"><span class="cc-avatar" style="--c:hsl(322,56%,46%)"><br></span></p>';
  const changed = normalizeChips(ed);
  const d = ed.querySelector('.cc-date');
  const p = ed.querySelector('.cc-person');
  return {
    changed,
    dateText: d ? d.textContent : null,
    dateIco: !!(d && d.querySelector('.cc-ico svg')),
    dateCE: d ? d.getAttribute('contenteditable') : null,
    personText: p ? p.textContent : null,
    personAvatar: p && p.querySelector('.cc-avatar') ? p.querySelector('.cc-avatar').textContent : null,
    personCE: p ? p.getAttribute('contenteditable') : null
  };
})()`);
ok('T8 旧残缺 chip 加载时无损重建', t8 && t8.changed
  && t8.dateText === '12月12日' && t8.dateIco && t8.dateCE === 'false'
  && t8.personText === 'hhello' && t8.personAvatar === 'h' && t8.personCE === 'false', JSON.stringify(t8));

console.log('\n页面错误:', errs.length ? errs : 'none');
console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill();
process.exit(0);
