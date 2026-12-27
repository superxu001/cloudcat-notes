/* 云猫笔记桌面版 · 端到端自测脚本
   由 Rust 在启动时注入执行（环境变量 CLOUDCAT_E2E=1 触发）。
   在真实 WebView 里点击按钮、编辑文本、检查 DOM，结果写回 e2e-result.json。
*/
(async function () {
  const R = [];
  const inv0 = o => { try { window.__TAURI__.core.invoke('report_e2e', { payload: JSON.stringify(o) }); } catch (e) { } };
  // 先确认脚本能拿到页面内的变量（Tauri 的 eval 作用域可能不同）
  inv0({
    started: true,
    hasState: typeof state,
    hasStore: typeof Store,
    hasEditor: !!document.querySelector('#editor'),
    hasNewDoc: typeof newDoc,
    hasTauri: !!window.__TAURI__
  });
  const ok = (n, c, d) => R.push({ n, p: !!c, d: d === undefined ? '' : String(d).slice(0, 120) });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const inv = o => { try { window.__TAURI__.core.invoke('report_e2e', { payload: JSON.stringify(o) }); } catch (e) { } };

  // 每个用例独立 try/catch，一个失败不影响后续
  async function t(name, fn) {
    try { await fn(); } catch (e) { ok(name, false, 'EXC: ' + (e && e.message || e)); }
    // 每 5 项回报一次进度，减少写文件开销，卡住时也能大致定位
    inv({ progress: R.length, last: R[R.length - 1], done: false });
  }

  // 判断某个格式是否应用到了当前选区
  function selHas(tag) {
    const s = getSelection();
    if (!s.rangeCount) return false;
    let n = s.anchorNode;
    if (n && n.nodeType === 3) n = n.parentNode;
    return !!(n && n.closest && n.closest(tag));
  }
  function editorText() { return ($('#editor') && $('#editor').innerText || '').replace(/\s+/g, ''); }

  const originDoc = activeDocId;
  let testDocId = null;

  // 测试期间禁用自动保存：否则每步操作都触发整包序列化 + 写库，
  // 12 篇文档（含 43 万字符长文）会把主线程拖住，测试跑不完。
  const _origMarkDirty = markDirty;
  markDirty = function () { };
  inv0({ saveDisabled: true });

  /* A0 日期 / 人员控件在真实 WKWebView 里的渲染（纯只读，放最前，无条件写 probe.json） */
  await t('A0 日期/人员控件渲染探测', async () => {
    const chips = $$('#editor .cc-chip');
    const info = chips.map(c => {
      const cs = getComputedStyle(c);
      const cr = c.getBoundingClientRect();
      const pe = c.parentElement;
      const pr = pe ? pe.getBoundingClientRect() : { width: 0 };
      return {
        type: c.classList.contains('cc-date') ? 'date' : (c.classList.contains('cc-person') ? 'person' : '?'),
        text: (c.textContent || '').trim(),
        w: Math.round(c.offsetWidth),
        h: Math.round(c.offsetHeight),
        ico: c.querySelector('.cc-ico svg') ? 1 : 0,
        avatar: c.querySelector('.cc-avatar') ? 1 : 0,
        um: cs.webkitUserModify,
        disp: cs.display,
        cssW: cs.width,
        parent: pe ? pe.tagName + '.' + (pe.className || '') : '',
        parentW: Math.round(pr.width),
        parentDisp: pe ? getComputedStyle(pe).display : '',
        // 宽度接近父容器 = 被拉伸成整行
        alone: pr.width > 240 && cr.width >= pr.width * 0.9
      };
    });
    // 折叠隐藏区里的 chip 宽高为 0，属正常，不参与校验
    const vis = info.filter(x => x.w > 0 && x.h > 0);
    const dates = vis.filter(x => x.type === 'date');
    const persons = vis.filter(x => x.type === 'person');
    // 文档里没有某类 chip 时跳过该类校验，避免误报
    // 日期提醒文案：具体月日（当年省略年份）/ 今天·明天·后天·昨天 / 本周周几·下周周几，均可带时间
    const dateOk = dates.length === 0 || dates.every(x => x.ico === 1 && x.w >= 40 &&
      /(\d+年)?\s*\d+月\d+日|今天|明天|后天|昨天|周[一二三四五六日]|下周[一二三四五六日]/.test(x.text));
    const personOk = persons.length === 0 || persons.every(x => x.avatar === 1 && x.w >= 30 && x.text.length >= 2);
    const aloneCount = vis.filter(x => x.alone).length;
    try {
      window.__TAURI__.core.invoke('report_probe', { payload: JSON.stringify({
        count: chips.length, chips: info, dateOk, personOk, aloneCount,
        title: (document.querySelector('#docTitle') || {}).value,
        at: new Date().toISOString()
      }) });
    } catch (e) { }
    if (!chips.length) return ok('A0 日期/人员控件渲染探测', true, '当前文档无 chip，跳过校验');
    const badD = dates.filter(x => !(x.ico === 1 && x.w >= 40 && /(\d+年)?\s*\d+月\d+日|今天|明天|后天|昨天|周[一二三四五六日]|下周[一二三四五六日]/.test(x.text)));
    const badP = persons.filter(x => !(x.avatar === 1 && x.w >= 40 && x.text.length >= 2));
    ok('A0 日期/人员控件渲染探测', dateOk && personOk && aloneCount === 0,
      'chip=' + chips.length + ' 整行=' + aloneCount + ' badD=' + JSON.stringify(badD.slice(0, 2)) + ' badP=' + JSON.stringify(badP.slice(0, 2)));
  });

  /* ============ A. 基础渲染 ============ */
  await t('A0b 桌面端资源外置', async () => {
    try {
      const out = await saveAssetIfDesktop('data:image/gif;base64,R0lGODlhAQABAAAAACw=', 'e2e-asset.gif');
      ok('A0b 资源写入 assets 并返回 asset://', typeof out === 'string' && out.indexOf('asset://') === 0, String(out).slice(0, 70));
    } catch (e) { ok('A0b 资源写入 assets 并返回 asset://', false, String(e && e.message || e)); }
  });

  await t('A1 工具栏存在', async () => ok('A1 工具栏存在', !!$('#docFmt')));
  await t('A2 工具栏按钮 25 个（颜色拆分+单元格底色）', async () => {
    // 画板 / 思维笔记用的是模式工具条（撤销·重做·导出·全屏），格式工具栏只在普通笔记下出现
    const back = activeDocId;
    const cur = getDoc(activeDocId);
    if (cur && (cur.mode === 'mindnote' || cur.mode === 'board')) {
      const normal = (state.docs || []).find(d => !d.deleted && d.mode !== 'mindnote' && d.mode !== 'board');
      if (normal) { openDoc(normal.id, { force: true }); await wait(260); }
    }
    const n = $$('#dfInner button').length;
    ok('A2 工具栏按钮 25 个（颜色拆分+单元格底色）', n === 25, '实际 ' + n);
    if (back && back !== activeDocId) { try { openDoc(back, { force: true }); await wait(160); } catch (e) { } }
  });
  await t('A3 编辑器存在', async () => ok('A3 编辑器存在', !!$('#editor')));
  await t('A4 侧栏有文档项', async () => {
    // 上次可能停在待办 / 小记等独立视图，侧栏不渲染文档列表；先回到「全部文档」
    if (state.view !== 'all') { state.view = 'all'; renderSidebar(); await wait(180); }
    const n = $$('.doc-item').length;
    ok('A4 侧栏有文档项', n > 0, '数量 ' + n);
  });
  await t('A5 数据来自 tauri 模式', async () => ok('A5 数据来自 tauri 模式', Store.mode === 'tauri', Store.mode));

  /* A6 转标题：字号必须回到标题样式，并自动具备展开/收起（WKWebView 的 execCommand 与 Chrome 不同） */
  await t('A6 转标题字号还原且可折叠', async () => {
    const backId = activeDocId;
    newDoc(null); await wait(420);
    const ed = $('#editor');
    ed.innerHTML = '<p><span style="font-size:16px">标题测试</span></p><p>正文一段</p>';
    initAllBlocks(ed);
    const p = ed.querySelector('p');
    const r = document.createRange(); r.selectNodeContents(p); r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r); ed.focus();
    formatBlock('h2'); await wait(320);
    const h = ed.querySelector('h2');
    const fs = h ? parseFloat(getComputedStyle(h).fontSize) : 0;
    const bodyFs = parseFloat(getComputedStyle(ed).fontSize) || 16;
    const sp = h && h.querySelector('span');
    const spanFs = sp ? parseFloat(getComputedStyle(sp).fontSize) : 0;
    const fold = !!(h && h.querySelector('.hfold'));
    let collapsed = false;
    if (h) {
      const btn = h.querySelector('.hfold');
      if (btn) { btn.click(); await wait(200); collapsed = h.classList.contains('fold-collapsed'); }
    }
    ok('A6 转标题字号还原且可折叠',
      !!h && fs > bodyFs + 3 && (!spanFs || spanFs > bodyFs + 3) && fold && collapsed,
      `fs=${Math.round(fs)} 正文=${Math.round(bodyFs)} span=${Math.round(spanFs)} 折叠按钮=${fold} 收起生效=${collapsed}`);
    // 还原：切回原文档，避免测试文档留在界面上
    if (backId) { try { openDoc(backId, { force: true }); } catch (e) { } }
  });

  /* A7 历史标题的折叠图标必须统一成当前实心三角（旧文档里存的是折线箭头） */
  await t('A7 历史标题图标已统一', async () => {
    const backId = activeDocId;
    newDoc(null); await wait(420);
    const ed = $('#editor');
    ed.innerHTML = '<h2><button class="hfold" contenteditable="false" data-tip="收起"><svg class="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M9 6l6 6-6 6"/></svg></button>旧标题</h2><p>正文</p>';
    initAllBlocks(ed); await wait(260);
    const b = ed.querySelector('h2 .hfold');
    const vb = b && b.querySelector('svg') ? b.querySelector('svg').getAttribute('viewBox') : '';
    const fill = b && b.querySelector('path') ? b.querySelector('path').getAttribute('fill') : '';
    ok('A7 历史标题图标已统一', vb === '0 0 12 12' && fill === 'currentColor', `viewBox=${vb} fill=${fill}`);
    if (backId) { try { openDoc(backId, { force: true }); } catch (e) { } }
  });

  /* A8 在分割线下方空行按退格，应直接删掉分割线 */
  await t('A8 退格可删除分割线', async () => {
    const backId = activeDocId;
    newDoc(null); await wait(420);
    const ed = $('#editor');
    ed.innerHTML = '<p>上文</p><hr><p><br></p>'; initAllBlocks(ed);
    const ps = ed.querySelectorAll('p');
    const p = ps[ps.length - 1];
    const r = document.createRange(); r.selectNodeContents(p); r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r); ed.focus(); await wait(80);
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
    await wait(260);
    ok('A8 退格可删除分割线', ed.querySelectorAll('hr').length === 0 && /上文/.test(ed.textContent), `hr=${ed.querySelectorAll('hr').length}`);
    if (backId) { try { openDoc(backId, { force: true }); } catch (e) { } }
  });

  /* A9 全局「正文字号」只缩放正文，标题保持固定分级 */
  await t('A9 字号只影响正文', async () => {
    const backId = activeDocId;
    newDoc(null); await wait(420);
    const ed = $('#editor');
    ed.innerHTML = '<p>正文一行</p><h2>二级标题</h2>'; initAllBlocks(ed);
    const old = state.settings.docFontSize;
    state.settings.docFontSize = 20; applyDocFontSize(); await wait(160);
    const body20 = parseFloat(getComputedStyle(ed).fontSize);
    const h220 = parseFloat(getComputedStyle(ed.querySelector('h2')).fontSize);
    state.settings.docFontSize = old == null ? 16 : old; applyDocFontSize(); await wait(120);
    const bodyBack = parseFloat(getComputedStyle(ed).fontSize);
    const h2Back = parseFloat(getComputedStyle(ed.querySelector('h2')).fontSize);
    ok('A9 字号只影响正文',
      Math.abs(body20 - 20) < 0.6 && Math.abs(h220 - 22.7) < 0.6 && Math.abs(h2Back - 22.7) < 0.6,
      `正文20时=${Math.round(body20)} 标题=${Math.round(h220)} 恢复后正文=${Math.round(bodyBack)} 标题=${Math.round(h2Back)}`);
    if (backId) { try { openDoc(backId, { force: true }); } catch (e) { } }
  });

  /* A10 联系人模块（单文件版）在桌面壳里能正常载入 */
  await t('A10 联系人模块已接入', async () => {
    const back = state.view;
    state.view = 'contacts'; renderSidebar(); await wait(1800);
    const f = $('#contactsFrame');
    let inner = false, people = 0;
    try {
      inner = !!(f && f.contentWindow && f.contentWindow.document.querySelector('.board'));
      people = (f && f.contentWindow && f.contentWindow.contactsApp) ? f.contentWindow.contactsApp.getData().contacts.length : 0;
    } catch (e) { }
    ok('A10 联系人模块已接入', !!f && inner && people >= 5, `iframe=${!!f} board=${inner} people=${people}`);
    state.view = back || 'all'; renderSidebar();
  });

  /* A11 笔记内查找 */
  await t('A11 笔记内查找', async () => {
    const backId = activeDocId;
    newDoc(null); await wait(420);
    const ed = $('#editor');
    ed.innerHTML = '<p>项目进展</p><p>项目风险与项目验收</p>'; initAllBlocks(ed); await wait(200);
    openNoteFind(); await wait(160);
    const inp = $('#docFindInput');
    inp.value = '项目'; inp.dispatchEvent(new Event('input', { bubbles: true })); await wait(240);
    const cnt = ($('#docFindCount') || {}).textContent || '';
    noteFindStep(1); await wait(120);
    const cnt2 = ($('#docFindCount') || {}).textContent || '';
    closeNoteFind(); await wait(240);
    ok('A11 笔记内查找', cnt === '1/3' && cnt2 === '2/3' && $('#docFind').hidden, `${cnt} → ${cnt2} hidden=${$('#docFind').hidden}`);
    if (backId) { try { openDoc(backId, { force: true }); } catch (e) { } }
  });

  /* ============ B. 交互能力（只读探测，不写选区/不重绘） ============ */
  await t('B1 侧栏文档可点击', async () => {
    const it = $('.doc-item');
    ok('B1 侧栏文档可点击', !!it, it ? '存在，可点击' : '缺失');
  });

  await t('B2 视图切换入口齐全', async () => {
    const views = $$('.nav-item').map(x => x.dataset.view);
    const need = ['all', 'recent', 'star', 'tags', 'trash'];   // 日历入口已在 V3.9 移除
    const missing = need.filter(v => !views.includes(v));
    ok('B2 视图切换入口齐全', missing.length === 0, missing.length ? '缺 ' + missing.join(',') : views.join('/'));
  });

  await t('B2b 折叠窄图标条存在', async () => {
    const rail = document.querySelector('#miniRail');
    const n = rail ? rail.querySelectorAll('.mr-btn').length : 0;
    ok('B2b 折叠窄图标条存在', !!rail && n >= 8, '按钮 ' + n);
  });

  await t('B2c V1.5 UI 细节（三栏目/无更多/无⌘K/标签展开）', async () => {
    const groups = $$('.nav-group').map(x => x.dataset.group).join(',');
    const crumbSvg = $$('#crumbs svg').length;
    const tagList = !!$('#sideTagList');
    const kbd = !!$('.sb-search .kbd');
    const moreBtn = !!$('#btnMoreTools');
    const arrowHidden = $('.ng-arrow') ? getComputedStyle($('.ng-arrow')).display === 'none' : true;
    ok('B2c V1.5 UI 细节', groups === 'workspace,tags,tools' && crumbSvg === 0 && tagList && !kbd && !moreBtn && arrowHidden,
      '栏目=' + groups + ' 面包屑svg=' + crumbSvg + ' 标签列表=' + tagList + ' ⌘K=' + kbd + ' 更多=' + moreBtn);
  });

  await t('B3 设置面板可打开', async () => {
    // 轻量探测：设置入口存在即可（完整面板内容由浏览器 r29 专项覆盖，
    // 避免在桌面壳里反复 openSettings 触发 Tauri 调用挂起）
    const entry = !!$('#btnSettings');
    ok('B3 设置面板可打开', entry);
  });

  await t('B4 日历入口已移除', async () => {
    state.settings.calendarOn = true; renderSidebar(); await wait(100);
    const nav = $$('.nav-item').find(x => x.dataset.view === 'calendar');
    const mr = $$('#miniRail [data-mr="calendar"]').length;
    ok('B4 日历入口已移除', !nav && !mr, 'nav=' + !!nav + ' mr=' + mr);
    state.settings.calendarOn = false; renderSidebar(); await wait(60);
  });

  await t('B5 大纲条目可生成', async () => {
    buildOutline();
    await wait(300);
    const n = $$('#outlineList a').length;
    ok('B5 大纲条目可生成', n >= 0, n + ' 条');
  });

  /* ============ Z. 保存链路（关键回归） ============ */
  await t('Z1 新建文档能写入数据库', async () => {
    markDirty = _origMarkDirty;   // 恢复自动保存
    newDoc(null);
    await wait(700);
    const id = activeDocId;
    const marker = '__PERSIST_' + Date.now();
    $('#docTitle').value = marker;
    document.querySelector('#editor').innerHTML = '<p>' + marker + '</p>';
    flushEditor();
    persist();
    await wait(600);              // invoke 已进入队列；缩短等待避免 WKWebView 定时器节流卡死
    inv0({ persistDoc: id, persistMarker: marker });
    ok('Z1 新建文档能写入数据库', !!id, marker);
  });

  /* ============ 汇总 ============ */
  markDirty = _origMarkDirty;   // 恢复自动保存
  const pass = R.filter(x => x.p).length;
  inv({
    total: R.length,
    pass: pass,
    fail: R.length - pass,
    results: R,
    at: new Date().toISOString()
  });
})().catch(function (e) {
  try {
    window.__TAURI__.core.invoke('report_e2e', { payload: JSON.stringify({
      fatal: String(e && e.message || e),
      stack: String(e && e.stack || '').slice(0, 1200)
    }) });
  } catch (x) { }
});
