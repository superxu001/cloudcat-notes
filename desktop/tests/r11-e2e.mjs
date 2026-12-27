/* 第 11 轮专项验证：真实操作界面（点击 / 粘贴 / 输入 / 切视图）
   驱动 desktop/dist 里的同一份 app.js。用法：node tests/r11-e2e.mjs
   覆盖：表格列宽、创建时间排序、粘贴归一化、品牌区、标签、设置精简、
        折叠图标条、行内加号、画布类隐藏、数据表 2.0、日期 / 人员控件。 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const PORT = 8952;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(1200);

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const P = 9512;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + P, '--window-size=1440,900',
  '--user-data-dir=/tmp/cdpR11-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });

let tab = null;
for (let i = 0; i < 50; i++) {
  await sleep(300);
  try {
    const l = await (await fetch('http://127.0.0.1:' + P + '/json')).json();
    tab = l.find(x => x.type === 'page' && x.url.includes(String(PORT)));
    if (tab) break;
  } catch (e) { }
}
const ws = new WebSocket(tab.webSocketDebuggerUrl);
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
await sleep(3200);

const script = `(async () => {
  const R = [];
  const ok = (n, c, d) => R.push({ n, p: !!c, d: d === undefined ? '' : String(d).slice(0, 100) });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const ed = () => $('#editor');
  const t = async (name, fn) => { try { await fn(); } catch (e) { ok(name, false, 'EXC: ' + (e && e.message || e)); } };
  const caretStart = p => {
    const r = document.createRange(); r.selectNodeContents(p); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r); ed().focus();
  };

  /* ===== 1 表格宽度独立：拖动只影响当前表格，超宽可滚动（V1.5 设计） ===== */
  await t('1 表格宽度独立且可横向滚动', async () => {
    ed().innerHTML =
      '<div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody><tr><td>A</td><td>B</td><td>C</td></tr><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table></div></div>' +
      '<div class="blk table-blk" contenteditable="false"><div class="tbl-scroll"><table><tbody><tr><td>X</td><td>Y</td><td>Z</td></tr><tr><td>4</td><td>5</td><td>6</td></tr></tbody></table></div></div>';
    initAllBlocks(ed());
    const t1 = ed().querySelectorAll('table')[0], t2 = ed().querySelectorAll('table')[1];
    // 记录第二个表格宽度与列宽作为对照
    const before2 = t2.getBoundingClientRect().width;
    const t2Before = Array.from(t2.querySelectorAll('col')).map(c => parseFloat(c.style.width) || 0);
    // 初始 col 未写宽度，用实际渲染宽度作基准
    const beforeW = Array.from(t1.rows[0].cells).map(c => c.getBoundingClientRect().width);
    startColDrag({ button: 0, clientX: 100, pointerId: 1, preventDefault(){}, stopPropagation(){},
      target: { setPointerCapture(){}, releasePointerCapture(){} } }, t1, 0);
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 160, bubbles: true }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    await wait(80);
    const afterW = Array.from(t1.querySelectorAll('col')).map(c => parseFloat(c.style.width) || 0);
    const t2W = Array.from(t2.querySelectorAll('col')).map(c => parseFloat(c.style.width) || 0);
    const fixedPx = String(t1.style.width || '').endsWith('px');
    // 当前表第一列变宽 60，其余列不变；第二张表完全不受影响；滚动容器 overflow-x:auto
    const ok1 = fixedPx && afterW[0] > beforeW[0] + 40 && Math.abs(afterW[1] - beforeW[1]) < 1 && Math.abs(afterW[2] - beforeW[2]) < 1;
    const ok2 = Math.abs(t2.getBoundingClientRect().width - before2) < 1;
    const scrollable = getComputedStyle(t1.closest('.tbl-scroll')).overflowX === 'auto';
    ok('1 表格宽度独立且可横向滚动', ok1 && ok2 && scrollable,
      't1col=' + afterW.join('/') + ' fixed=' + fixedPx + ' t2未变=' + ok2 + ' 滚动=' + scrollable);
  });

  /* ===== 2 排序按创建时间 ===== */
  await t('2 目录树按创建时间排序', async () => {
    ok('2 目录树按创建时间排序',
      typeof byCreated === 'function' && byCreated({created:2},{created:1}) < 0 && byCreated({created:1},{created:2}) > 0);
  });

  /* ===== 3 粘贴归一化 ===== */
  await t('3a 外部表格转 .table-blk（保留富文本）', async () => {
    const out = sanitizeHTML('<table><tr><th>列A</th><th>列B</th></tr><tr><td><b>加粗</b></td><td>2</td></tr></table>');
    ok('3a 外部表格转块', out.includes('table-blk') && out.includes('tbl-scroll') && out.includes('colgroup') && out.includes('<b>加粗</b>'), out.slice(0, 85));
  });
  await t('3b 外部图片转 .img-blk', async () => {
    const out = sanitizeHTML('<p>前</p><img src="data:image/png;base64,AAA" alt="截图"><p>后</p>');
    ok('3b 外部图片转块（原尺寸无图注）', out.includes('blk img-blk') && out.includes('data-w="orig"') && !out.includes('figcaption'), out.slice(0, 95));
  });
  await t('3c 真实粘贴事件触发转换 + 初始化', async () => {
    ed().innerHTML = '<p><br></p>'; initAllBlocks(ed());
    caretStart(ed().querySelector('p'));
    const dt = new DataTransfer();
    dt.setData('text/html', '<table><tr><td>X</td><td>Y</td></tr></table><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="pic">');
    ed().dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await wait(250);
    const tbl = ed().querySelector('.table-blk'), img = ed().querySelector('.img-blk');
    ok('3c 真实粘贴', !!tbl && !!img && !!tbl.querySelector('.tbl-tools') && !!img.querySelector('.img-resizer'),
      'tbl=' + !!tbl + ' img=' + !!img + ' tools=' + !!tbl?.querySelector('.tbl-tools'));
  });

  /* ===== 4 品牌区 ===== */
  await t('4 账号区：头像 / 名称 / 搜索与新建', async () => {
    const name = $('.account-name');
    const avatar = $('.account .avatar');
    const addBtn = $('.sb-add');
    ok('4 账号区', !!name && !!avatar && !!addBtn && name.textContent.trim() === '云猫笔记',
      'name=' + (name ? name.textContent.trim() : '?') + ' avatar=' + !!avatar + ' add=' + !!addBtn);
  });

  /* ===== 5 标签 ===== */
  await t('5a 文档标题下渲染标签 + 添加入口', async () => {
    const doc = getDoc(activeDocId) || state.docs[0];
    if (activeDocId !== doc.id) openDoc(doc.id, { force: true });
    doc.tags = ['回归测试', '工作'];
    renderMeta(); renderSidebar(); await wait(80);
    ok('5a 标签渲染', $$('#docMeta .meta-tag').length === 2 && !!$('#tagAdd'), 'tags=' + $$('#docMeta .meta-tag').length);
  });
  await t('5b 标签视图 + 点标签筛选', async () => {
    state.view = 'tags'; state.tagFilter = ''; renderSidebar(); await wait(80);
    const side = $$('#sideTagList .side-tag').length;
    const dup = $$('#sbList .tag-cloud, #sbList .tag-chip').length;   // V4.5.30：列表区不再重复渲染标签云
    const chip = $('#sideTagList .side-tag[data-side-tag="回归测试"]');
    if (chip) { chip.click(); await wait(80); }
    ok('5b 标签视图', side >= 2 && dup === 0 && !!$('.tag-clear') && $$('#sbList .doc-item').length > 0, 'side=' + side + ' dup=' + dup);
  });
  await t('5c 搜索命中标签', async () => {
    const si = $('#searchInput');
    si.value = '回归测试'; si.dispatchEvent(new Event('input', { bubbles: true })); await wait(320);
    const hit = $$('#sbList .doc-item').length > 0;
    si.value = ''; si.dispatchEvent(new Event('input', { bubbles: true })); await wait(250);
    ok('5c 搜索命中标签', hit);
  });
  await t('5d 点 × 移除标签', async () => {
    state.view = 'all'; state.tagFilter = ''; renderSidebar(); renderMeta(); await wait(60);
    const doc = getDoc(activeDocId);
    const b = $('#docMeta [data-tag-del="回归测试"]');
    if (b) b.click(); await wait(80);
    ok('5d 移除标签', !(doc.tags || []).includes('回归测试'), JSON.stringify(doc.tags));
    doc.tags = []; persist();
  });

  /* ===== 6 设置面板 ===== */
  await t('6a 设置面板可打开且无隐藏模块残留', async () => {
    closeModal(); openSettings(); await wait(120);
    const modal = !!$('.modal');
    ok('6a 设置面板', modal && $$('#bkPick').length === 0 && $$('#ossTpl').length === 0 && !!$('#bkNow'),
      'modal=' + modal + ' bkPick=' + $$('#bkPick').length + ' ossTpl=' + $$('#ossTpl').length + ' bkNow=' + !!$('#bkNow'));
  });
  await t('6b 立即备份绑定原生快照', async () => {
    const b = $('#bkNow');
    const fn = b && b.onclick ? String(b.onclick) : '';
    ok('6b 立即备份绑定', !!b && (fn.includes('backup_now') || fn.includes('inTauriShell')), fn.slice(0, 75));
    closeModal();
  });

  /* ===== 7 折叠图标条 + 行内加号 ===== */
  await t('7a 折叠后显示窄图标条', async () => {
    $('.app').classList.add('collapsed');
    const vis = getComputedStyle($('#miniRail')).display !== 'none';
    const hidden = getComputedStyle($('.sidebar')).display === 'none';
    const n = $$('#miniRail .mr-btn').length;
    ok('7a 折叠窄图标条', vis && hidden && n >= 8, 'vis=' + vis + ' hidden=' + hidden + ' btns=' + n);
  });
  await t('7b 窄图标条点标签切视图', async () => {
    $('#miniRail [data-mr="tags"]').click(); await wait(120);
    ok('7b 窄图标条切视图', state.view === 'tags' && !$('#sbList .tag-cloud') && !!$('#sideTagList'), 'view=' + state.view);
  });
  await t('7c 目录行含加号按钮', async () => {
    state.view = 'all'; renderSidebar(); await wait(80);
    const d = $$('#sbList .doc-item [data-act="newunder"]').length;
    const f = $$('#sbList .folder-row [data-fact="addmenu"]').length;
    ok('7c 目录行加号', d > 0 && f > 0, 'doc=' + d + ' folder=' + f);
    $('.app').classList.remove('collapsed');
  });
  await t('7d 加号真实新建文档', async () => {
    const n0 = state.docs.length;
    const b = $('#sbList .doc-item [data-act="newunder"]');
    if (b) b.click(); await wait(150);
    ok('7d 行内新建', state.docs.length === n0 + 1, n0 + '->' + state.docs.length);
    state.docs.shift(); persist(); renderSidebar();
  });

  /* ===== 8 画布类入口（V4.5.30 方面板不再提供画板入口，画布块仍可程序化创建） ===== */
  await t('8a 导图/流程入口改为画布且面板隐藏', async () => {
    ok('8a 画布类入口', !CMD.mindmap && !CMD.flowchart && !!CMD.canvas && !CMD.canvas.hidden);
  });
  await t('8b 斜杠面板分组与画板入口已移除', async () => {
    renderSlash(''); await wait(50);
    const h = slashEl().innerHTML;
    const good = h.includes('文本格式') && h.includes('基础') && h.includes('日期与人员') &&
      h.includes('/rq') && h.includes('提及') && h.includes('看板视图') && !h.includes('画板画布');
    renderSlash('huaban'); await wait(50);
    const h2 = slashEl().innerHTML;
    const hit = h2.includes('画板画布');
    ok('8b 斜杠面板', good && !hit, 'good=' + good + ' hit=' + hit);
    closeSlash();
  });
  await t('8c 智能助手无「转成导图」', async () => {
    openAIHelper(); await wait(80);
    const has = $$('[data-ai="mind"]').length > 0;
    ok('8c 无转成导图', !has);
    closeModal();
  });

  /* ===== 9 数据表 2.0 ===== */
  const dbData = {
    title: '测试表',
    fields: [
      { id: 'f1', name: '名称', type: 'text', options: [] },
      { id: 'f2', name: '状态', type: 'status', options: [{ label: '进行中', color: '#3370ff' }, { label: '完成', color: '#00b96b' }] },
      { id: 'f3', name: '负责人', type: 'person', options: [] },
      { id: 'f4', name: '完成', type: 'checkbox', options: [] },
      { id: 'f5', name: '日期', type: 'date', options: [] }
    ],
    rows: [
      { id: 'r1', cells: { f1: '任务A', f2: '进行中', f3: '林知夏', f4: false, f5: '2026-12-11' } },
      { id: 'r2', cells: { f1: '任务B', f2: '完成', f3: '周予安', f4: true, f5: '2026-12-08' } }
    ],
    view: { mode: 'table', search: '', sort: null, filter: null, boardField: 'f2' }
  };
  await t('9a 字段类型化渲染', async () => {
    ed().innerHTML = '<div class="blk db-blk" contenteditable="false"></div>';
    ed().querySelector('.db-blk').dataset.db = JSON.stringify(dbData);
    initAllBlocks(ed()); await wait(80);
    ok('9a 字段渲染',
      $$('.db-blk .db-table th[data-fid]').length === 5 && !!$('.db-tag') && !!$('.db-check') && !!$('.db-person') && !!$('.db-date'),
      'th=' + $$('.db-blk .db-table th[data-fid]').length);
  });
  await t('9b 旧格式自动迁移', async () => {
    const blk = ed().querySelector('.db-blk');
    blk.dataset.db = JSON.stringify({ title: '旧表', cols: ['需求', '状态'], rows: [['A', '规划中'], ['B', '待评估']] });
    initDB(blk); await wait(60);
    const first = $('.db-blk .db-table tbody td[data-fid]');
    ok('9b 旧格式迁移', $$('.db-blk .db-table tbody tr').length === 2 && first && first.textContent.trim() === 'A');
  });
  await t('9c 列头菜单可打开', async () => {
    ed().querySelector('.db-blk').dataset.db = JSON.stringify(dbData);
    initDB(ed().querySelector('.db-blk'));
    $('.db-colmenu').click(); await wait(80);
    const m = $('.popmenu');
    ok('9c 列头菜单', !!m && m.innerText.includes('编辑字段') && m.innerText.includes('向左插入字段') && m.innerText.includes('按本列升序'),
      m ? m.innerText.slice(0, 60) : 'no menu');
  });
  await t('9d 真实点击「按本列升序」', async () => {
    const item = $$('.popmenu div').find(d => d.textContent.includes('按本列升序'));
    if (item) item.click(); await wait(100);
    const d = JSON.parse($('.db-blk').dataset.db);
    ok('9d 排序生效', d.view.sort && d.view.sort.fid === 'f1' && !!$('.db-pill'), JSON.stringify(d.view.sort));
  });
  await t('9e 看板视图分组', async () => {
    $('[data-viewmode="board"]').click(); await wait(120);
    ok('9e 看板视图', $$('.db-bcol').length >= 2 && $$('.db-card').length >= 2,
      'cols=' + $$('.db-bcol').length + ' cards=' + $$('.db-card').length);
  });
  await t('9e2 无选项字段看板按实际值分组（无重复列）', async () => {
    const blk = ed().querySelector('.db-blk');
    const d = JSON.parse(blk.dataset.db);
    d.fields = [
      { id: 'f1', name: '名称', type: 'text', options: [] },
      { id: 'f2', name: '状态', type: 'text', options: [] }
    ];
    d.rows = [
      { id: 'r1', cells: { f1: '甲', f2: '进行中' } },
      { id: 'r2', cells: { f1: '乙', f2: '完成' } },
      { id: 'r3', cells: { f1: '', f2: '' } }
    ];
    d.view = { mode: 'board', search: '', sort: null, filter: null, boardField: 'f1' };
    blk.dataset.db = JSON.stringify(d);
    initDB(blk); await wait(100);
    const labels = $$('.db-bhd .db-tag').map(x => x.textContent.trim());
    const dup = labels.filter((x, i) => labels.indexOf(x) !== i);
    ok('9e2 无选项字段看板分组', $$('.db-bcol').length >= 3 && dup.length === 0 && $$('.db-card').length === 3,
      '分组=' + labels.join('/') + ' 卡片=' + $$('.db-card').length);
  });
  await t('9f 切回表格 + 添加记录', async () => {
    $('[data-viewmode="table"]').click(); await wait(100);
    const before = $$('.db-blk .db-table tbody tr').length;
    $('[data-db="addrow"]').click(); await wait(100);
    ok('9f 添加记录', $$('.db-blk .db-table tbody tr').length === before + 1, before + '->' + $$('.db-blk .db-table tbody tr').length);
  });
  await t('9g 单元格点击弹出编辑器', async () => {
    $('.db-blk td[data-fid]').click(); await wait(80);
    ok('9g 单元格编辑', !!$('.db-cell-input') || !!$('.cc-pop'), 'input=' + !!$('.db-cell-input') + ' pop=' + !!$('.cc-pop'));
    if (typeof closeChipPop === 'function') closeChipPop();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  });
  await t('9h 搜索过滤记录', async () => {
    const inp = $('.db-search');
    inp.value = '甲'; inp.dispatchEvent(new Event('input', { bubbles: true })); await wait(350);
    ok('9h 搜索', $$('.db-blk .db-table tbody tr').length === 1, 'rows=' + $$('.db-blk .db-table tbody tr').length);
  });
  await t('9i Markdown 导出按字段生成', async () => {
    const md = dbToMarkdown($('.db-blk'));
    ok('9i 数据表导出', md.includes('| 名称 | 状态 |') && md.includes('甲'), md.slice(0, 70));
  });

  /* ===== 10 日期控件 ===== */
  await t('10a 插入日期控件', async () => {
    ed().innerHTML = '<p><br></p>'; initAllBlocks(ed());
    caretStart(ed().querySelector('p'));
    insertDateChip(); await wait(80);
    const c = ed().querySelector('.cc-date');
    ok('10a 日期控件', !!c && /^\\d{4}-\\d{2}-\\d{2}$/.test(c.dataset.date || ''), 'date=' + c?.dataset.date);
  });
  await t('10b 点日期弹选择器', async () => {
    ed().querySelector('.cc-date').click(); await wait(120);
    // 第 14 轮起换成自定义日历面板（不再是原生 input[type=date]）
    ok('10b 日期选择器', !!$('.cc-pop.dp-pop .dp-grid') && $$('.cc-pop .dp-day').length === 42);
    closeChipPop();
  });
  await t('10c 日期导出 Markdown', async () => {
    const md = inlineMd(ed().querySelector('p'));
    ok('10c 日期导出', md.includes('📅'), md.slice(0, 60));
  });

  /* ===== 11 人员控件 ===== */
  await t('11a 输入 @ 唤起组件面板人 tab', async () => {
    ed().innerHTML = '<p><br></p>'; initAllBlocks(ed());
    caretStart(ed().querySelector('p'));
    document.execCommand('insertText', false, '@');
    await wait(250);
    const wk = document.querySelector('#wikiBox');
    const on = document.querySelector('.wk-tab.on');
    ok('11a @ 唤起', !!wk && on?.dataset.tab === 'person', 'panel=' + !!wk + ' tab=' + (on?.dataset.tab));
  });
  await t('11b 面板点人员插入控件', async () => {
    state.people = state.people || []; if (!state.people.includes('测试同学')) state.people.push('测试同学');
    openWikiPicker();
    await wait(180);
    const item = [...document.querySelectorAll('#wkPeople .wk-item')].find(x => x.dataset.name === '测试同学');
    if (item) item.click();
    await wait(180);
    const c = ed().querySelector('.cc-person');
    ok('11b 人员控件', !!c && c.dataset.person === '测试同学', 'text=' + ed().innerText.slice(0, 30));
  });
  await t('11c 人员导出 Markdown', async () => {
    const md = inlineMd(ed());
    ok('11c 人员导出', md.includes('@测试同学'), md.slice(0, 60));
  });
  await t('11d 人员被记录可复用', async () => {
    ok('11d 人员记忆', (state.people || []).includes('测试同学') && collectPeople().includes('测试同学'));
  });

  const pass = R.filter(x => x.p).length;
  return { total: R.length, pass, fail: R.length - pass, results: R };
})()`;

const res = await ev(script);
if (res && res.__err) {
  console.log('执行出错:', res.__err);
} else if (res) {
  console.log('总计 ' + res.total + ' | 通过 ' + res.pass + ' | 失败 ' + res.fail);
  const fails = res.results.filter(x => !x.p);
  if (fails.length) {
    console.log('--- 失败项 ---');
    fails.forEach(f => console.log(' ✗', f.n, '|', f.d));
  } else {
    console.log('全部通过');
  }
} else {
  console.log('无结果');
}
console.log('页面错误:', errs.length ? errs.slice(0, 4).join(' | ') : 'none');

ws.close(); chrome.kill(); server.kill();
await sleep(300);
process.exit(0);
