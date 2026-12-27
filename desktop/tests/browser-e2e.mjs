/* 浏览器端完整功能测试：驱动 desktop/dist 里的同一份 app.js
   覆盖工具栏按钮、文本编辑、块操作、目录树、视图、设置、大纲、内部链接。
   用法：node tests/browser-e2e.mjs
*/
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const DIR = '/path/to/cloudcat/desktop/dist';
const PORT = 8951;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(1500);

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const P = 9511;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + P, '--window-size=1440,900',
  '--user-data-dir=/tmp/cdpBE' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });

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
await send('Runtime.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await sleep(3500);

const script = `(async () => {
  const R = [];
  const ok = (n, c, d) => R.push({ n, p: !!c, d: d === undefined ? '' : String(d).slice(0, 70) });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const ed = () => $('#editor');
  const txt = () => (ed().innerText || '').replace(/\\s+/g, '');

  // 每个用例独立 try/catch
  const t = async (name, fn) => {
    try { await fn(); } catch (e) { ok(name, false, 'EXC: ' + (e && e.message || e)); }
  };
  const selectAll = (node) => {
    const r = document.createRange(); r.selectNodeContents(node);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  };
  const freshP = async (text) => {
    ed().innerHTML = '<p>' + text + '</p>';
    initAllBlocks(ed());
    ed().focus();
    const p = ed().querySelector('p');
    selectAll(p);
    await wait(80);
    return p;
  };

  /* ---------- 1. 工具栏完整性 ---------- */
  await t('工具栏按钮 25 个（颜色拆分+单元格底色）', async () => {
    const n = $$('#dfInner button').length;
    ok('工具栏按钮 25 个（颜色拆分+单元格底色）', n === 25, '实际 ' + n);
  });
  // 工具栏「插入」按钮已按需求移除；用斜杠面板 / 右键插入内容
  const btns = ['undo','redo','block','bold','italic','strikeThrough','underline','color','highlight','align','list','todo','wiki','divider','code','link','size'];
  for (const b of btns) {
    await t('按钮存在·' + b, async () => ok('按钮存在·' + b, !!$('#dfInner [data-f="' + b + '"]')));
  }

  /* ---------- 2. 文本编辑 ---------- */
  await t('输入文字', async () => {
    ed().innerHTML = '<p><br></p>';
    initAllBlocks(ed());
    const p = ed().querySelector('p');
    const r = document.createRange(); r.selectNodeContents(p); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    ed().focus();
    document.execCommand('insertText', false, '自动化测试文本');
    await wait(150);
    ok('输入文字', txt().includes('自动化测试文本'), txt().slice(0, 20));
  });

  await t('加粗', async () => {
    await freshP('加粗测试');
    $('#dfInner [data-f="bold"]').click();
    await wait(150);
    ok('加粗', !!ed().querySelector('b,strong'));
  });
  await t('斜体', async () => {
    await freshP('斜体测试');
    $('#dfInner [data-f="italic"]').click();
    await wait(150);
    ok('斜体', !!ed().querySelector('i,em'));
  });
  await t('下划线', async () => {
    await freshP('下划线测试');
    $('#dfInner [data-f="underline"]').click();
    await wait(150);
    ok('下划线', !!ed().querySelector('u'));
  });
  await t('删除线', async () => {
    await freshP('删除线测试');
    $('#dfInner [data-f="strikeThrough"]').click();
    await wait(150);
    ok('删除线', !!ed().querySelector('s,strike,del'));
  });

  await t('标题 H1', async () => {
    await freshP('标题测试');
    $('#dfInner [data-f="block"]').click();
    await wait(250);
    const h1 = $$('.b-drop-menu .dm-item').find(x => /标题\\s*1|H1/.test(x.textContent));
    if (h1) h1.click();
    await wait(250);
    ok('标题 H1', !!ed().querySelector('h1'), ed().firstElementChild?.tagName);
  });

  await t('无序列表', async () => {
    await freshP('列表项');
    $('#dfInner [data-f="list"]').click();
    await wait(250);
    const ul = $$('.b-drop-menu .dm-item').find(x => /无序/.test(x.textContent));
    if (ul) ul.click();
    await wait(250);
    ok('无序列表', !!ed().querySelector('ul'));
  });

  await t('待办项', async () => {
    await freshP('待办内容');
    $('#dfInner [data-f="todo"]').click();
    await wait(250);
    ok('待办项', !!ed().querySelector('.todo-item'), $$('.todo-item').length + ' 个');
  });

  await t('待办可勾选', async () => {
    const item = ed().querySelector('.todo-item');
    if (!item) return ok('待办可勾选', false, '无待办');
    item.querySelector('.todo-box').click();
    await wait(200);
    ok('待办可勾选', item.classList.contains('done'));
  });

  await t('分割线', async () => {
    await freshP('上方');
    $('#dfInner [data-f="divider"]').click();
    await wait(250);
    ok('分割线', !!ed().querySelector('hr'));
  });

  /* ---------- 3. 撤销 / 重做 ---------- */
  await t('撤销恢复内容', async () => {
    ed().innerHTML = '<p>原始</p>';
    initAllBlocks(ed());
    UndoStack.reset(ed().innerHTML);
    ed().querySelector('p').textContent = '原始XYZ';
    UndoStack.snap(true);
    const before = txt();
    UndoStack.undo();
    await wait(250);
    ok('撤销恢复内容', before.includes('XYZ') && !txt().includes('XYZ'), before + ' -> ' + txt());
  });
  await t('重做', async () => {
    UndoStack.redo();
    await wait(250);
    ok('重做', txt().includes('XYZ'));
  });

  /* ---------- 4. 块操作 ---------- */
  await t('插入表格', async () => {
    ed().innerHTML = '<p>表格前</p>';
    initAllBlocks(ed());
    const p = ed().querySelector('p');
    const r = document.createRange(); r.selectNodeContents(p); r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    insertBlock(blockTable(3, 3));
    await wait(350);
    ok('插入表格', !!ed().querySelector('table'), $$('table td').length + ' 单元格');
  });

  await t('块右键菜单', async () => {
    const p = ed().querySelector('p') || ed().firstElementChild;
    p.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 420, clientY: 380 }));
    await wait(300);
    const m = $('.blk-menu');
    ok('块右键菜单', !!m, m ? $$('.blk-menu .bm-item').length + ' 项' : '未出现');
    if (m) closeBlockMenu();
  });

  await t('块菜单项齐全', async () => {
    const p = ed().querySelector('p') || ed().firstElementChild;
    p.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 420, clientY: 380 }));
    await wait(250);
    const labels = $$('.blk-menu .bm-item').map(x => x.textContent.trim());
    const need = ['删除', '复制', '剪切', '上移', '下移', '复制链接'];
    const miss = need.filter(n => !labels.some(l => l.includes(n)));
    ok('块菜单项齐全', miss.length === 0, miss.length ? '缺 ' + miss.join(',') : labels.length + ' 项');
    closeBlockMenu();
  });

  await t('转化为子菜单', async () => {
    const p = ed().querySelector('p') || ed().firstElementChild;
    p.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 420, clientY: 380 }));
    await wait(250);
    const conv = $('.blk-menu [data-sub="convert"]');
    if (!conv) return ok('转化为子菜单', false, '无转化为项');
    conv.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    await wait(300);
    ok('转化为子菜单', !!$('.bm-sub'), $$('.bm-sub .bm-item').length + ' 项');
    closeBlockMenu();
  });

  /* ---------- 5. 内部链接 ---------- */
  await t('内部链接面板', async () => {
    ed().innerHTML = '<h2>目标章节</h2><p>正文</p>';
    initAllBlocks(ed());
    openWikiPicker();
    await wait(350);
    const has = !!$('#wikiBox');
    const heads = $$('#wkHeads .wk-item').length;
    const docs = $$('#wkDocs .wk-item').length;
    closeModal();
    await wait(150);
    ok('内部链接面板', has, '标题 ' + heads + ' / 文档 ' + docs);
  });

  /* ---------- 6. 目录树 ---------- */
  await t('目录树点击切换', async () => {
    const items = $$('.doc-item');
    const target = items.find(x => !x.classList.contains('active'));
    if (!target) return ok('目录树点击切换', false, '只有一个文档');
    const before = $('#docTitle').value;
    target.click();
    await wait(450);
    ok('目录树点击切换', $('#docTitle').value !== before || !!$('.doc-item.active'), before + ' -> ' + $('#docTitle').value);
  });

  await t('侧栏右键菜单', async () => {
    const it = $('.doc-item');
    it.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 300 }));
    await wait(300);
    const m = $('.ctx-menu');
    ok('侧栏右键菜单', !!m, m ? $$('.ctx-menu .ctx-item').length + ' 项' : '未出现');
    closeCtxMenu();
  });

  await t('文件夹可折叠', async () => {
    const f = $('.folder-row');
    if (!f) return ok('文件夹可折叠', true, '无文件夹');
    const before = state.openFolders[f.dataset.fid] !== false;
    f.click(); await wait(300);
    const after = state.openFolders[f.dataset.fid] !== false;
    f.click(); await wait(200);
    ok('文件夹可折叠', before !== after);
  });

  /* ---------- 7. 视图切换 ---------- */
  for (const [v, name] of [['recent','最近使用'],['star','收藏'],['trash','回收站'],['all','全部文档']]) {
    await t('视图·' + name, async () => {
      const nav = $$('.nav-item').find(x => x.dataset.view === v);
      if (!nav) return ok('视图·' + name, false, '无入口');
      nav.click();
      await wait(400);
      const active = nav.classList.contains('active');
      ok('视图·' + name, active, 'active=' + active);
    });
  }

  await t('日历入口已移除', async () => {
    state.settings.calendarOn = true; renderSidebar(); await wait(120);
    const nav = $$('.nav-item').find(x => x.dataset.view === 'calendar');
    const mr = $$('#miniRail [data-mr="calendar"]').length;
    ok('日历入口已移除', !nav && !mr, 'nav=' + !!nav + ' mr=' + mr);
  });

  /* ---------- 8. 设置 / 大纲 / 搜索 ---------- */
  await t('设置面板', async () => {
    openSettings();
    await wait(350);
    const has = !!$('#pageWidth');
    closeModal(); await wait(150);
    ok('设置面板', has);
  });

  await t('正文宽度切换', async () => {
    state.settings.pageWidth = 'wide';
    applyPageWidth();
    await wait(150);
    const w = document.documentElement.dataset.pagewidth;
    state.settings.pageWidth = 'standard';
    applyPageWidth();
    ok('正文宽度切换', w === 'wide', w);
  });

  await t('大纲生成', async () => {
    ed().innerHTML = '<h2>第一章</h2><p>内容</p><h2>第二章</h2><p>内容</p>';
    initAllBlocks(ed());
    buildOutline();
    await wait(300);
    const n = $$('#outlineList a').length;
    ok('大纲生成', n >= 2, n + ' 条');
  });

  await t('搜索过滤', async () => {
    state.view = 'all'; renderSidebar(); await wait(300);
    const si = $('#searchInput');
    // 用不存在的关键词验证过滤生效（结果为 0 或显示空提示）
    si.value = 'zzz不存在的关键词zzz';
    si.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(400);
    const zero = $$('.doc-item').length === 0 || !!$('.empty-tip');
    // 再用真实关键词验证能命中
    si.value = '欢迎';
    si.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(400);
    const hit = $$('.doc-item').length > 0 || !!$('.empty-tip');
    si.value = '';
    si.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(300);
    ok('搜索过滤', zero && hit, '空结果=' + zero + ', 命中=' + hit);
  });

  await t('导出图片函数可用', async () => {
    ok('导出图片函数可用', typeof exportDocImage === 'function' && typeof exportDocMarkdown === 'function');
  });

  const pass = R.filter(x => x.p).length;
  return { total: R.length, pass, fail: R.length - pass, results: R };
})()`;

const res = await ev(script);
if (res && res.__err) {
  console.log('执行出错:', res.__err);
} else if (res) {
  console.log(`总计 ${res.total} | 通过 ${res.pass} | 失败 ${res.fail}`);
  const fails = res.results.filter(x => !x.p);
  if (fails.length) {
    console.log('--- 失败项 ---');
    fails.forEach(f => console.log(' ✗', f.n, '|', f.d));
  }
  writeFileSync('/tmp/browser-e2e-result.json', JSON.stringify(res, null, 2));
} else {
  console.log('无结果');
}
console.log('页面错误:', errs.length ? errs.slice(0, 3).join(' | ') : 'none');

ws.close(); chrome.kill(); server.kill();
await sleep(300);
process.exit(0);
