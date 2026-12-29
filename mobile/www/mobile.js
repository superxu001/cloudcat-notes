/* 云猫笔记 · 移动端原生交互脚本（仅 mobile/www 使用，不合并回桌面端）
   结构：
   - 主应用：底部 5 Tab + 右下 FAB + 双态顶栏 + 卡片化笔记首页 + 月历议程
   - 子页面：小记（卡片流 + 底部输入面板）、待办（底部快速添加）、项目（底部动作面板）
   - 保留：Android 桥接、返回键、长按菜单、文档操作面板、大纲/历史/查找/导出 */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('m-mobile');
  if (window.AndroidHost) root.classList.add('m-android-native');
  try { root.dataset.navGlass = localStorage.getItem('m_nav_glass') === '0' ? '0' : '1'; } catch (e) { root.dataset.navGlass = '1'; }
  var isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || window.innerWidth <= 900;
  if (!isMobile) return;
  try {
    if (!document.getElementById('mScrollbarStyle')) {
      var st = document.createElement('style'); st.id = 'mScrollbarStyle';
      st.textContent = 'html.m-mobile ::-webkit-scrollbar{width:0!important;height:0!important;display:none!important} html.m-mobile *{scrollbar-width:none}';
      (document.head || root).appendChild(st);
    }
  } catch (e) { }

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function bridge() { return window.AndroidHost || null; }
  function haptic(ms) { try { if (bridge() && bridge().vibrate) bridge().vibrate(ms || 12); else if (navigator.vibrate) navigator.vibrate(ms || 12); } catch (e) { } }
  function safe(fn) { try { return fn(); } catch (e) { return undefined; } }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function postSheet(open, page) {
    try { if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'm-subsheet', open: !!open, page: page || '' }, '*'); } catch (e) { }
  }

  /* =========================================================
     外部链接 / 文件导出：交给 Android 原生壳处理
     ========================================================= */
  if (bridge()) {
    try {
      var origOpen = window.open;
      window.open = function (url) {
        var u = url == null ? '' : String(url);
        if (/^https?:\/\//i.test(u)) {
          try { bridge().openUrl(u); } catch (e) { }
          return null;
        }
        try { return origOpen.apply(window, arguments); } catch (e) { return null; }
      };
    } catch (e) { }
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (a.hasAttribute('download') && /^(blob:|data:)/i.test(href)) {
        e.preventDefault(); e.stopPropagation();
        var name = a.getAttribute('download') || '云猫导出.txt';
        try {
          if (/^data:/i.test(href)) {
            var m = href.match(/^data:([^,]*),(.*)$/);
            if (!m) return;
            var meta = m[1] || '';
            var isB64 = /;base64(?:$|;)/i.test(meta);
            var mime = (meta.split(';')[0] || '').trim() || (isB64 ? 'application/octet-stream' : 'text/plain');
            var payload = m[2] || '';
            if (isB64) {
              bridge().saveBase64(name, mime, payload);
            } else {
              var text = payload;
              try { text = decodeURIComponent(payload); } catch (e) { }
              bridge().saveText(name, mime, text);
            }
            return;
          }
          fetch(href).then(function (r) { return r.blob(); }).then(function (blob) {
            var mime = blob.type || 'application/octet-stream';
            var fr = new FileReader();
            if (/^(text\/|application\/(json|markdown|xml|x-yaml)|image\/svg)/i.test(mime)) {
              fr.onload = function () { bridge().saveText(name, mime, String(fr.result || '')); };
              fr.readAsText(blob);
            } else {
              fr.onload = function () { var d = String(fr.result || ''); bridge().saveBase64(name, mime, d.split(',')[1] || ''); };
              fr.readAsDataURL(blob);
            }
          }).catch(function () { bridge().toast('导出失败，请重试'); });
        } catch (err) { bridge().toast('导出失败'); }
        return;
      }
      if (/^https?:\/\//i.test(href)) {
        e.preventDefault(); e.stopPropagation();
        bridge().openUrl(href);
      }
    }, true);
  }

  /* 跟随主题切换系统状态栏 / 导航栏颜色 */
  function syncSystemBar() {
    if (window !== window.top) return;
    if (!bridge() || !bridge().setSystemBar) return;
    var t = root.getAttribute('data-theme') || 'light';
    try { bridge().setSystemBar(t === 'dark' || t === 'ink'); } catch (e) { }
  }
  try {
    new MutationObserver(syncSystemBar).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    syncSystemBar();
  } catch (e) { }

  /* =========================================================
     子页面：项目模块（projects.html）
     ========================================================= */
  function initProjectsPage() {
    if (window.__mProjectsInit) return;
    window.__mProjectsInit = true;
    var app = document.getElementById('app');
    var work = document.getElementById('work');
    if (!app || !work) return;
    /* 记录进入看板前的项目与页签，返回键时恢复到原项目页 */
    var mBoardOriginId = '';
    var mBoardOriginTab = 'overview';
    function captureBoardOrigin() {
      try {
        var d = window.ProjectsModule && typeof window.ProjectsModule.getData === 'function' ? window.ProjectsModule.getData() : null;
        if (d && d.ui) {
          if (d.ui.selectedId) mBoardOriginId = d.ui.selectedId;
          if (d.ui.tab && !window.ProjectsModule.getData().ui.board) mBoardOriginTab = d.ui.tab;
        }
      } catch (e) { }
      if (!mBoardOriginId) {
        var it = work.querySelector('.p-item.on[data-id], .p-item[data-id]');
        if (it) mBoardOriginId = it.dataset.id || '';
      }
      var tab = work.querySelector('.tabs .tab.on[data-tab]');
      if (tab && tab.dataset.tab) mBoardOriginTab = tab.dataset.tab;
    }
    var scrim = document.createElement('div');
    scrim.className = 'm-proj-scrim';
    scrim.id = 'mProjScrim';
    document.body.appendChild(scrim);

    var bar = document.createElement('header');
    bar.className = 'm-projbar';
    bar.id = 'mProjBar';
    bar.innerHTML =
      '<button type="button" class="m-proj-switch" data-mproj="menu" aria-label="切换项目">' +
        '<svg class="m-proj-ico" viewBox="0 0 24 24"><rect x="3.5" y="7" width="17" height="13" rx="2.5"/><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7"/></svg>' +
        '<svg class="m-proj-ico m-proj-ico-board" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.6"/><path d="M9.2 4.8v14.4M14.8 4.8v14.4"/></svg>' +
        '<span id="mProjTitle">选择项目</span>' +
        '<span class="m-proj-pct" id="mProjPct" hidden></span>' +
        '<svg class="m-proj-chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>' +
      '</button>' +
      '<button type="button" class="m-projbar-btn m-proj-edit" data-mproj="edit" aria-label="编辑项目" title="编辑项目" hidden>' +
        '<svg viewBox="0 0 24 24"><path d="M4 20h4.2L19 9.2 14.8 5 4 15.8V20z"/><path d="M13 6.8l4.2 4.2"/></svg>' +
      '</button>';
    app.insertBefore(bar, work);

    function closeSide() { document.body.classList.remove('m-side-open'); }
    function toggleSide() {
      var open = !document.body.classList.contains('m-side-open');
      document.body.classList.toggle('m-side-open', open);
      if (open) haptic(8);
    }
    window.__mOpenSide = function () {
      if (!document.body.classList.contains('m-side-open')) {
        document.body.classList.add('m-side-open');
        try { if (typeof haptic === 'function') haptic(8); } catch (e) { }
      }
      return true;
    };
    function isReqBoard() { return !!work.querySelector('.rb-page'); }
    function syncTitle() {
      var board = isReqBoard();
      bar.classList.toggle('m-proj-board', board);
      var h = board ? null : work.querySelector('.detail h1');
      var title = board ? '需求看板' : ((h && h.textContent.trim()) || '');
      var el = document.getElementById('mProjTitle');
      if (el) el.textContent = title || '选择项目';
      var sw = bar.querySelector('.m-proj-switch');
      if (sw) sw.setAttribute('aria-label', board ? '切换项目，当前为需求看板' : (title ? '切换项目，当前 ' + title : '切换项目'));
      var eb = bar.querySelector('.m-proj-edit');
      if (eb) eb.hidden = board || !title;
      // 进度：标题后显示百分比，顶栏分割线上显示细进度条（需求看板不显示进度）
      var prog = board ? null : work.querySelector('.meta-prog');
      var pctEl = document.getElementById('mProjPct');
      var pctText = prog && prog.querySelector('b') ? String(prog.querySelector('b').textContent || '').trim() : '';
      var pctNum = parseInt(pctText, 10);
      if (!board && title && pctText && !isNaN(pctNum)) {
        pctNum = Math.max(0, Math.min(100, pctNum));
        if (pctEl) { pctEl.textContent = pctNum + '%'; pctEl.hidden = false; }
        var fill = prog.querySelector('.trk i');
        var col = '';
        try { col = fill ? getComputedStyle(fill).backgroundColor : ''; } catch (e) { }
        bar.style.setProperty('--proj-pct', pctNum + '%');
        if (col && col !== 'rgba(0, 0, 0, 0)') bar.style.setProperty('--proj-color', col);
      } else {
        if (pctEl) { pctEl.textContent = ''; pctEl.hidden = true; }
        bar.style.setProperty('--proj-pct', '0%');
        bar.style.removeProperty('--proj-color');
      }
    }
    /* 项目头部元信息：手机端只读，点击不再直接改状态/健康度/优先级/日期，统一在「编辑项目」修改 */
    function decorateProjectMeta() {
      var meta = work.querySelector('.meta-bar');
      if (!meta) return;
      Array.prototype.slice.call(meta.querySelectorAll('.pill-sel')).forEach(function (lab) {
        if (lab.dataset.mReadonly === '1') return;
        var sel = lab.querySelector('select');
        if (!sel) return;
        var idx = sel.selectedIndex;
        var txt = (idx >= 0 && sel.options && sel.options[idx]) ? String(sel.options[idx].textContent || '').trim() : String(sel.value || '');
        var field = sel.getAttribute('data-pfield') || 'status';
        var sp = document.createElement('span');
        sp.className = 'm-meta-pill m-meta-' + field;
        sp.dataset.mReadonly = '1';
        if (field === 'health') {
          var hd = lab.querySelector('.health-dot');
          if (hd) sp.appendChild(hd);
        }
        sp.appendChild(document.createTextNode(txt));
        lab.parentNode.replaceChild(sp, lab);
      });
      var md = meta.querySelector('.meta-date');
      if (md && md.dataset.mReadonly !== '1') {
        var sp2 = document.createElement('span');
        sp2.className = 'm-meta-pill m-meta-date' + (md.classList.contains('od') ? ' od' : '');
        sp2.dataset.mReadonly = '1';
        var svg = md.querySelector('svg');
        if (svg) sp2.appendChild(svg.cloneNode(true));
        var dtxt = String(md.textContent || '').trim();
        if (!dtxt || /设置起止日期/.test(dtxt)) dtxt = '未设置日期';
        if (dtxt.indexOf('·') > -1) { var base = dtxt.split('·')[0].trim(); if (base) dtxt = base; }
        sp2.appendChild(document.createTextNode(dtxt));
        md.parentNode.replaceChild(sp2, md);
      }
      var mp = meta.querySelector('.meta-prog');
      if (mp) mp.setAttribute('aria-hidden', 'true');
    }
    /* 需求页签：去掉「xx 条 · 已上线 xx 条」，把分组 / 排序按钮移到「需求」标题后面，无边框样式 */
    function decorateReqHeader() {
      var head = work.querySelector('.req-view-head');
      if (!head) return;
      var title = head.querySelector('.req-vh-title');
      if (!title) return;
      var sum = title.querySelector(':scope > .n') || title.querySelector('.n');
      if (sum) sum.remove();
      var tools = work.querySelector('#reqTools');
      if (tools && tools.parentNode !== title) {
        title.appendChild(tools);
      }
      title.classList.add('m-req-title-row');
    }
    /* iframe 内打开看板筛选面板 / 需求查看弹窗时，通知宿主隐藏悬浮按钮，避免压住底部面板 */
    function syncHostOverlay() {
      try {
        if (window.parent && window.parent !== window) {
          var pr = window.parent.document.documentElement;
          if (pr && pr.classList.contains('m-app')) {
            var has = !!(work.querySelector('.rb-filter.open .rb-pop') || document.querySelector('#modalRoot .modal-layer'));
            pr.classList.toggle('m-frame-overlay', has);
          }
        }
      } catch (e) { }
    }
    /* 需求看板：手机端重排为纵向月份分组 + 底部筛选面板 */
    function boardSheetClose() {
      var mask = document.getElementById('mRbMask');
      if (mask) { mask.click(); syncHostOverlay(); return; }
      document.documentElement.classList.remove('m-rb-sheet-open');
      try { document.body.click(); } catch (e) { }
      syncHostOverlay();
    }
    function decorateReqBoard() {
      var page = work.querySelector('.rb-page');
      var on = !!page;
      document.documentElement.classList.toggle('m-rb-mode', on);
      if (!on) {
        document.documentElement.classList.remove('m-rb-sheet-open');
        window.__mRbSheetSession = false;
        bar.classList.remove('m-projbar-hidden');
        syncHostOverlay();
        return;
      }
      // 工具栏：搜索独占一行，筛选按钮进入横向滑动的筛选条
      var toolbar = page.querySelector('.rb-toolbar');
      if (toolbar && !toolbar.querySelector('.m-rb-chips')) {
        var chips = document.createElement('div');
        chips.className = 'm-rb-chips';
        Array.prototype.slice.call(toolbar.querySelectorAll('.rb-filter, .rb-reset-btn')).forEach(function (el) { chips.appendChild(el); });
        toolbar.appendChild(chips);
      }
      // 筛选按钮：默认状态只显示维度名（项目 / 产品负责人 / 状态 / 上线日期），已筛选时再显示所选值
      Array.prototype.slice.call(page.querySelectorAll('.rb-filter-btn')).forEach(function (btn) {
        var label = btn.querySelector('.fb-label');
        var b = label && label.querySelector('b');
        if (!label || !b || label.dataset.mCompact === '1') return;
        var raw = String(label.textContent || '').trim();
        var val = String(b.textContent || '').trim();
        var idx = raw.indexOf('：');
        var key = idx >= 0 ? raw.slice(0, idx) : raw;
        var k = document.createElement('span');
        k.className = 'fb-k'; k.textContent = key;
        var colon = document.createElement('span');
        colon.className = 'fb-colon'; colon.textContent = '：';
        label.textContent = '';
        b.textContent = val;
        b.className = 'fb-v';
        label.appendChild(k); label.appendChild(colon); label.appendChild(b);
        label.dataset.mCompact = '1';
        btn.setAttribute('aria-label', raw);
        btn.title = raw;
        // 「全部 / 未完成」是默认值，其余值（含全部状态、未选择、具体项目/负责人/日期）都显示在筛选按钮上
        if (val && val !== '全部' && val !== '未完成') btn.classList.add('m-rb-fshow');
      });
      // 没有需求的分组在手机端不占位（整体无结果时仍展示空态）
      Array.prototype.slice.call(page.querySelectorAll('.rb-col')).forEach(function (col) {
        var body = col.querySelector('.rb-col-body');
        var isEmpty = !!(body && body.querySelector('.rb-col-empty')) && !(body && body.querySelector('.rb-card'));
        col.classList.toggle('m-rb-col-empty', isEmpty);
      });
      // 打开的筛选浮层：转成底部面板，并补上面板标题栏
      var openPop = page.querySelector('.rb-filter.open .rb-pop');
      if (openPop && !openPop.querySelector('.m-rb-sheet-hd')) {
        var filterEl = openPop.closest('.rb-filter');
        var key = filterEl ? filterEl.getAttribute('data-rb-filter') : '';
        var heads = { proj: '按项目筛选', product: '按产品负责人筛选', status: '按需求状态筛选', date: '按上线日期筛选' };
        var hd = document.createElement('div');
        hd.className = 'm-rb-sheet-hd';
        hd.innerHTML = '<span class="m-rb-sheet-title">' + (heads[key] || '筛选') + '</span>' +
          '<button type="button" class="m-rb-sheet-done">完成</button>';
        hd.querySelector('.m-rb-sheet-done').addEventListener('click', function (ev) {
          ev.preventDefault(); ev.stopPropagation();
          boardSheetClose();
        });
        openPop.insertBefore(hd, openPop.firstChild);
      }
      if (openPop) {
        // 首次打开带弹出动画；同一次筛选里勾选后重绘不再反复弹出
        if (!window.__mRbSheetSession) window.__mRbSheetSession = true;
        else openPop.classList.add('m-rb-sheet-touched');
      } else {
        window.__mRbSheetSession = false;
      }
      var mask = document.getElementById('mRbMask');
      if (!mask) {
        mask = document.createElement('div');
        mask.id = 'mRbMask';
        mask.className = 'm-rb-mask';
        document.body.appendChild(mask);
        mask.addEventListener('click', function () {
          document.documentElement.classList.remove('m-rb-sheet-open');
          window.__mRbSheetSession = false;
          setTimeout(syncHostOverlay, 0);
        });
      }
      document.documentElement.classList.toggle('m-rb-sheet-open', !!openPop);
      syncHostOverlay();
    }
    window.addEventListener('message', function (e) {
      var d = e && e.data;
      if (!d || d.type !== 'm-rb-head-visibility') return;
      if (!isReqBoard()) { bar.classList.remove('m-projbar-hidden'); return; }
      bar.classList.toggle('m-projbar-hidden', !!d.hidden);
    });
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mproj]');
      if (!b) return;
      if (b.dataset.mproj === 'menu') { toggleSide(); return; }
      if (b.dataset.mproj === 'edit') {
        var editBtn = work.querySelector('.dh-acts [data-act="edit-project"]') || work.querySelector('[data-act="edit-project"]');
        if (editBtn) { editBtn.click(); haptic(6); }
      }
    });
    scrim.addEventListener('click', closeSide);
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      // 项目抽屉里的搜索按钮统一改走宿主全局搜索页，不再显示桌面内嵌搜索弹层
      var gsBtn = t.closest('[data-act="open-search"]');
      if (gsBtn) {
        e.preventDefault();
        e.stopPropagation();
        closeSide();
        try {
          if (window.parent && window.parent !== window && typeof window.parent.__mOpenGlobalSearch === 'function') window.parent.__mOpenGlobalSearch();
        } catch (err) { }
        return;
      }
      if (t.closest('[data-act="select"]')) setTimeout(closeSide, 80);
      if (t.closest('[data-act="open-board"]')) { captureBoardOrigin(); haptic(6); setTimeout(closeSide, 40); }
      if (t.closest('.modal-layer')) closeSide();
    }, true);
    // 兜底：未选项目时原页面的 close-modal 委托会因 !p 提前返回，导致取消/X 关不掉弹窗；
    // 通过点击遮罩层（#modalLayer 自身）命中它自己的关闭逻辑（在 !p 判断之前）
    window.addEventListener('click', function (e) {
      var b = e.target && e.target.closest && e.target.closest('.modal-layer [data-act="close-modal"]');
      if (!b) return;
      var layer = document.querySelector('.modal-layer');
      if (layer) layer.click();
    }, false);
    /* 项目看板移动端精简：设为负责人图标化；整行点击打开笔记 */
    function decorateProjectRows() {
      if (!work) return;
      // 参与人：把「设为负责人」文字按钮改成右侧小图标，释放姓名空间
      $$('[data-act="set-owner"]', work).forEach(function (b) {
        if (b.dataset.mIconReady === '1') return;
        var label = String(b.textContent || '').trim() || '设为负责人';
        b.dataset.mIconReady = '1';
        b.classList.add('m-icon-act', 'm-owner-act');
        b.setAttribute('aria-label', label);
        b.title = label;
        b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="9.4" cy="8" r="3.4"/><path d="M3.2 19.2c0-3.1 2.7-5.2 6.2-5.2 1 0 1.9.2 2.7.5"/><path d="M15.2 17.2l2 2 4-4.6"/></svg>';
      });
      // 笔记关联：取消关联按钮提示改文案
      $$('[data-act="unlink-doc"]', work).forEach(function (b) {
        b.title = '取消关联';
        b.setAttribute('aria-label', '取消关联');
      });
      // 参与人角色：select 视觉上是小图标，补上文字提示便于长按/读屏识别
      $$('[data-mrole]', work).forEach(function (sel) {
        sel.title = '项目角色：' + String(sel.value || '');
        sel.setAttribute('aria-label', '项目角色：' + String(sel.value || ''));
      });
    }
    // 项目笔记看板：点击整行即可打开笔记（右侧「打开」按钮隐藏）
    work.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('.x-btn,[data-act="unlink-doc"]')) return;
      var row = t.closest('.rel-row');
      if (!row) return;
      var open = row.querySelector('[data-act="open-doc"]');
      if (!open) return;
      // 避免点击行内其它带动作的元素时重复触发
      if (t.closest('[data-act]') && t.closest('[data-act]') !== open) return;
      if (t.closest('[data-act="open-doc"]')) return;
      e.preventDefault();
      open.click();
    }, false);

    /* 项目 / 需求 / 里程碑等新建编辑表单：移动端改为全屏页，顶部固定「取消 / 标题 / 保存」 */
    var modalRoot = document.getElementById('modalRoot');
    function syncHostFormOpen(open) {
      try {
        if (window.parent && window.parent !== window) {
          var pr = window.parent.document.documentElement;
          if (pr && pr.classList.contains('m-app')) pr.classList.toggle('m-frame-form-open', !!open);
        }
      } catch (e) { }
    }
    function enhanceMobileModal() {
      syncHostOverlay();
      var layer = modalRoot && modalRoot.querySelector('.modal-layer:not(.subpick)');
      if (!layer) { syncHostFormOpen(false); return; }
      if (layer.dataset.mFormReady === '1') { syncHostFormOpen(layer.classList.contains('m-proj-form')); return; }
      var modal = layer.querySelector(':scope > .modal');
      var form = modal && modal.querySelector(':scope > form');
      var ft = form && form.querySelector(':scope > .modal-ft');
      var hd = modal && modal.querySelector(':scope > .modal-hd');
      var submit = ft && ft.querySelector('button[type="submit"]');
      if (!modal || !form || !ft || !hd || !submit) { syncHostFormOpen(false); return; }
      layer.dataset.mFormReady = '1';
      layer.classList.add('m-proj-form');
      var safeTop = '';
      try {
        if (window.parent && window.parent !== window) {
          safeTop = window.parent.getComputedStyle(window.parent.document.documentElement).getPropertyValue('--m-safe-t').trim();
        }
      } catch (e) { }
      if (safeTop) layer.style.setProperty('--m-form-safe-top', safeTop);
      var titleText = (hd.querySelector('h3') && hd.querySelector('h3').textContent || '').trim() || '编辑';
      var top = document.createElement('div');
      top.className = 'm-proj-mtop';
      var cancel = document.createElement('button');
      cancel.type = 'button'; cancel.className = 'm-proj-mcancel'; cancel.textContent = '取消';
      cancel.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        var x = hd.querySelector('[data-act="close-modal"]');
        if (x) x.click();
      });
      var heading = document.createElement('span');
      heading.className = 'm-proj-mtitle'; heading.textContent = titleText;
      var save = document.createElement('button');
      save.type = 'button'; save.className = 'm-proj-msave'; save.textContent = '保存';
      save.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        if (submit.disabled) return;
        submit.click();
      });
      top.appendChild(cancel); top.appendChild(heading); top.appendChild(save);
      modal.insertBefore(top, modal.firstChild);
      var left = ft.querySelector('.ft-left');
      if (left) {
        var bd = form.querySelector('.modal-bd');
        if (bd) {
          var foot = document.createElement('div');
          foot.className = 'm-proj-mleft';
          foot.appendChild(left);
          bd.appendChild(foot);
        }
      }
      syncHostFormOpen(true);
    }
    if (modalRoot && window.MutationObserver) {
      new MutationObserver(enhanceMobileModal).observe(modalRoot, { childList: true });
    }
    enhanceMobileModal();
    window.addEventListener('pagehide', function () { syncHostFormOpen(false); try { if (window.parent && window.parent !== window) window.parent.document.documentElement.classList.remove('m-frame-overlay'); } catch (e) { } });
    if (window.MutationObserver) {
      new MutationObserver(function () { syncTitle(); decorateProjectRows(); decorateProjectMeta(); decorateReqHeader(); decorateReqBoard(); }).observe(work, { childList: true, subtree: true });
    }
    syncTitle();
    decorateProjectRows();
    decorateProjectMeta();
    decorateReqHeader();
    decorateReqBoard();
    try { document.body.style.webkitUserSelect = 'auto'; } catch (e) { }

    window.__mBack = function () {
      if (document.body.classList.contains('m-side-open')) { closeSide(); return true; }
      var modal = document.querySelector('.modal-layer');
      if (modal) {
        var closeBtn = modal.querySelector('[data-act="close-modal"],[data-act="close"],[data-act="cancel"],.modal-x,.close-btn');
        if (closeBtn) { closeBtn.click(); return true; }
      }
      if (document.getElementById('dpPop')) {
        try { if (typeof window.closeDatePicker === 'function') { window.closeDatePicker(); return true; } } catch (e) { }
      }
      if (document.documentElement.classList.contains('m-rb-sheet-open')) {
        boardSheetClose();
        return true;
      }
      if (isReqBoard()) {
        try {
          var PM = window.ProjectsModule;
          if (PM && typeof PM.openProject === 'function') {
            var pid = mBoardOriginId;
            if (!pid) { var it = work.querySelector('.p-item[data-id]'); if (it) pid = it.dataset.id || ''; }
            if (pid && PM.openProject(pid)) {
              if (mBoardOriginTab && mBoardOriginTab !== 'overview' && typeof PM.selectTab === 'function') {
                try { PM.selectTab(mBoardOriginTab); } catch (e2) { }
              }
              return true;
            }
          }
        } catch (e) { }
      }
      return false;
    };
  }

  /* =========================================================
     子页面：小记（卡片流 + 底部输入面板）
     ========================================================= */
  function initMemoPage() {
    if (window.__mMemoInit) return;
    window.__mMemoInit = true;
    var body = document.body;
    var composer = document.getElementById('composer');
    if (!composer) return;

    // 移动端提示文案
    try {
      $$('textarea').forEach(function (t) {
        if (t.placeholder && /⌘\s*\+\s*Enter/.test(t.placeholder)) {
          t.placeholder = '记下此刻的想法… 用 #标签 归类';
        }
      });
      $$('.hint, .composer-hint, .tip, p, span').forEach(function (el) {
        if (el.children.length === 0 && el.textContent && el.textContent.indexOf('拖拽') !== -1) {
          el.textContent = el.textContent.replace(/图片可粘贴或拖拽/g, '图片可从相册或拍照');
        }
      });
    } catch (e) { }

    // 遮罩
    var mask = document.createElement('div');
    mask.id = 'mMemoMask';
    mask.className = 'm-compose-mask';
    mask.hidden = true;
    body.appendChild(mask);

    // 面板头部
    if (!composer.querySelector('.m-compose-head')) {
      var head = document.createElement('div');
      head.className = 'm-compose-head';
      head.innerHTML = '<span>写一条小记</span>' +
        '<button type="button" class="m-compose-close" aria-label="关闭" title="关闭">' +
        '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
      composer.insertBefore(head, composer.firstChild);
      head.querySelector('.m-compose-close').addEventListener('click', function () { closeCompose(); });
    }

    function openCompose() {
      if (body.classList.contains('m-memo-compose')) return false;
      if (body.classList.contains('m-memo-side-open')) body.classList.remove('m-memo-side-open');
      body.classList.add('m-memo-compose');
      mask.hidden = false;
      postSheet(true, 'memo');
      setTimeout(function () {
        var ed = document.getElementById('editor');
        if (ed) { try { ed.focus({ preventScroll: true }); } catch (e) { ed.focus(); } }
      }, 80);
      return true;
    }
    function closeCompose() {
      if (!body.classList.contains('m-memo-compose')) return false;
      body.classList.remove('m-memo-compose');
      mask.hidden = true;
      var pop = document.getElementById('popover'); if (pop) pop.hidden = true;
      try { var ed = document.getElementById('editor'); if (ed) ed.blur(); } catch (e) { }
      postSheet(false, 'memo');
      return true;
    }
    mask.addEventListener('click', closeCompose);

    /* 小记专属侧边栏：右滑呼出筛选和标签 */
    var memoSideScrim = document.createElement('div');
    memoSideScrim.className = 'm-memo-side-scrim';
    var memoSide = document.createElement('aside');
    memoSide.id = 'mMemoSide';
    memoSide.className = 'm-memo-side';
    memoSide.innerHTML = '<div class="m-memo-side-hd"><span class="m-memo-side-title">小记</span>' +
      '<button type="button" class="m-memo-side-close" aria-label="关闭侧边栏" title="关闭">' +
      '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
      '<div class="m-memo-side-body"><div class="m-memo-side-stats" id="mMemoSideStats"></div><div id="mMemoSideList"></div></div>';
    body.insertBefore(memoSide, body.firstChild);
    body.insertBefore(memoSideScrim, body.firstChild);
    function syncMemoSide() {
      var list = document.getElementById('mMemoSideList');
      var stats = document.getElementById('mMemoSideStats');
      if (!list) return;
      var memos = [];
      try {
        var d = window.MemoModule && typeof window.MemoModule.getData === 'function' ? window.MemoModule.getData() : null;
        memos = (d && d.memos) || [];
      } catch (e) { memos = []; }
      if (stats) stats.textContent = '共 ' + memos.length + ' 条小记';
      var chips = Array.prototype.slice.call(document.querySelectorAll('#chips .chip'));
      function buildItem(chip) {
        var type = chip.getAttribute('data-filter') || '';
        var tag = chip.getAttribute('data-tag') || '';
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'm-memo-side-item' + (chip.classList.contains('is-on') ? ' on' : '');
        btn.setAttribute('data-filter', type);
        if (tag) btn.setAttribute('data-tag', tag);
        var hash = chip.querySelector('.hash');
        if (hash) {
          var hs = document.createElement('span'); hs.className = 'm-memo-side-hash'; hs.textContent = '#';
          btn.appendChild(hs);
        }
        var nEl = chip.querySelector('.n');
        var count = nEl ? String(nEl.textContent || '') : '';
        var raw = String(chip.textContent || '').replace(/^#/, '');
        var label = count && raw.slice(-count.length) === count ? raw.slice(0, raw.length - count.length) : raw;
        btn.appendChild(document.createTextNode(label || type));
        if (count) {
          var ns = document.createElement('span'); ns.className = 'm-memo-side-n'; ns.textContent = count;
          btn.appendChild(ns);
        }
        return btn;
      }
      var general = [], tags = [];
      chips.forEach(function (c) { (c.getAttribute('data-filter') === 'tag' ? tags : general).push(c); });
      list.innerHTML = '';
      if (general.length) {
        var h1 = document.createElement('div'); h1.className = 'm-memo-side-sec'; h1.textContent = '筛选';
        list.appendChild(h1);
        general.forEach(function (c) { list.appendChild(buildItem(c)); });
      }
      var h2 = document.createElement('div'); h2.className = 'm-memo-side-sec'; h2.textContent = '标签';
      list.appendChild(h2);
      if (tags.length) tags.forEach(function (c) { list.appendChild(buildItem(c)); });
      else {
        var em = document.createElement('div'); em.className = 'm-memo-side-empty';
        em.textContent = '还没有标签，在正文中使用 #标签 归类';
        list.appendChild(em);
      }
    }
    function openMemoSide() {
      if (body.classList.contains('m-memo-compose')) return false;
      syncMemoSide();
      body.classList.add('m-memo-side-open');
      try { if (typeof haptic === 'function') haptic(6); } catch (e) { }
      return true;
    }
    function closeMemoSide() {
      if (!body.classList.contains('m-memo-side-open')) return false;
      body.classList.remove('m-memo-side-open');
      return true;
    }
    memoSide.querySelector('.m-memo-side-close').addEventListener('click', closeMemoSide);
    memoSideScrim.addEventListener('click', closeMemoSide);
    memoSide.querySelector('.m-memo-side-body').addEventListener('click', function (e) {
      var item = e.target.closest && e.target.closest('.m-memo-side-item');
      if (!item) return;
      var type = item.getAttribute('data-filter') || 'all';
      var tag = item.getAttribute('data-tag') || '';
      var chips = Array.prototype.slice.call(document.querySelectorAll('#chips .chip'));
      var hit = null;
      for (var i = 0; i < chips.length; i++) {
        if ((chips[i].getAttribute('data-filter') || '') === type && (chips[i].getAttribute('data-tag') || '') === tag) { hit = chips[i]; break; }
      }
      closeMemoSide();
      if (hit) setTimeout(function () { hit.click(); }, 80);
      try { if (typeof haptic === 'function') haptic(5); } catch (e) { }
    });
    window.__mOpenMemoSide = openMemoSide;
    window.__mOpenSide = openMemoSide;

    // 空状态「写第一条」：移动端内联输入区已隐藏，改为唤起底部小记面板
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest && e.target.closest('[data-empty="compose"]');
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      openCompose();
    }, true);
    var sendBtn = document.getElementById('sendBtn');
    if (sendBtn) {
      sendBtn.addEventListener('click', function () {
        setTimeout(function () {
          var ed = document.getElementById('editor');
          if (body.classList.contains('m-memo-compose') && ed && !ed.value.trim()) closeCompose();
        }, 140);
      });
    }

    /* 小记卡片：4 个操作收进「⋯」更多菜单 */
    function memoMenuIcon(name) {
      var svg = {
        pin: '<svg viewBox="0 0 24 24"><path d="M9 4h6l-.9 5.2 3.9 2.8v1.8H6v-1.8l3.9-2.8z"/><path d="M12 14v6"/></svg>',
        copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
        edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4.2L19 9.2 14.8 5 4 15.8z"/><path d="M13.2 6.6l4.2 4.2"/></svg>',
        trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4.8h6V7M6.5 7l.9 12.2h9.2L17.5 7"/><path d="M10 11v5M14 11v5"/></svg>'
      };
      return svg[name] || '';
    }
    function syncHostOverlayBar() {
      try { if (window.parent && window.parent !== window && typeof window.parent.mSyncBar === 'function') window.parent.mSyncBar(); } catch (e) { }
    }
    function closeMemoMore() {
      var m = document.getElementById('mMemoMore');
      if (m) m.remove();
      syncHostOverlayBar();
    }
    function openMemoMore(card) {
      if (!card) return;
      closeMemoMore();
      var pinBtn = card.querySelector('.memo-acts [data-act="pin"]');
      var pinned = !!(pinBtn && pinBtn.classList.contains('is-on'));
      var wrap = document.createElement('div');
      wrap.id = 'mMemoMore';
      wrap.className = 'm-memo-more-mask';
      wrap.innerHTML =
        '<div class="m-memo-more-sheet" role="dialog" aria-modal="true" aria-label="小记操作">' +
          '<div class="m-memo-more-handle"></div>' +
          '<div class="m-memo-more-group">' +
            '<button type="button" class="m-memo-more-item" data-more-act="pin"><span class="ico">' + memoMenuIcon('pin') + '</span><span>' + (pinned ? '取消置顶' : '置顶') + '</span></button>' +
            '<button type="button" class="m-memo-more-item" data-more-act="copy"><span class="ico">' + memoMenuIcon('copy') + '</span><span>复制内容</span></button>' +
            '<button type="button" class="m-memo-more-item" data-more-act="edit"><span class="ico">' + memoMenuIcon('edit') + '</span><span>编辑</span></button>' +
            '<button type="button" class="m-memo-more-item danger" data-more-act="delete"><span class="ico">' + memoMenuIcon('trash') + '</span><span>删除</span></button>' +
          '</div>' +
          '<button type="button" class="m-memo-more-cancel" data-more-close>取消</button>' +
        '</div>';
      wrap.addEventListener('click', function (e) {
        if (e.target === wrap || e.target.closest('[data-more-close]')) { closeMemoMore(); return; }
        var b = e.target.closest('[data-more-act]');
        if (!b) return;
        var act = b.dataset.moreAct;
        closeMemoMore();
        var real = card.querySelector('.memo-acts [data-act="' + act + '"]');
        if (real) setTimeout(function () { real.click(); }, 20);
      });
      document.body.appendChild(wrap);
      syncHostOverlayBar();
      haptic(5);
    }
    function decorateMemoCards() {
      var feed = document.getElementById('feed');
      if (!feed) return;
      var cards = feed.querySelectorAll('.memo:not(.is-editing)');
      for (var i = 0; i < cards.length; i++) {
        var acts = cards[i].querySelector('.memo-acts');
        if (!acts || acts.querySelector('.m-memo-more')) continue;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'm-memo-more';
        btn.setAttribute('aria-label', '更多操作');
        btn.title = '更多操作';
        btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>';
        (function (card, b) {
          b.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            openMemoMore(card);
          });
        })(cards[i], btn);
        acts.appendChild(btn);
      }
    }
    var memoFeed = document.getElementById('feed');
    if (memoFeed) {
      decorateMemoCards();
      if (window.MutationObserver) {
        new MutationObserver(function () { decorateMemoCards(); }).observe(memoFeed, { childList: true, subtree: true });
      }
    }
    window.__mOpenMemoCompose = openCompose;
    window.__mCloseSheet = function () { closeMemoMore(); return closeCompose(); };
    window.__mBack = function () {
      if (document.getElementById('mMemoMore')) { closeMemoMore(); return true; }
      if (body.classList.contains('m-memo-side-open')) { closeMemoSide(); return true; }
      var ov = document.getElementById('overlay');
      if (ov && !ov.hidden) {
        if (typeof closeModal === 'function') { try { closeModal(); return true; } catch (e) { } }
      }
      if (body.classList.contains('m-memo-compose')) { closeCompose(); return true; }
      var edit = document.querySelector('.edit-composer');
      if (edit) {
        var cancel = edit.querySelector('[data-edit-cancel],[data-cancel]');
        if (cancel) { cancel.click(); return true; }
      }
      return false;
    };
  }

  /* =========================================================
     子页面：待办（底部快速添加）
     ========================================================= */
  function initTodoPage() {
    if (window.__mTodoInit) return;
    window.__mTodoInit = true;
    var body = document.body;
    var addWrap = document.getElementById('addWrap');
    var addBar = document.getElementById('addBar');
    var quick = document.getElementById('quickInput');
    if (quick) quick.placeholder = '要做什么？';

    /* 记住上次打开的待办工作区 / 清单 / 智能视图，下次进入不再默认回到「今天」 */
    var TODO_VIEW_KEY = 'ym_todo_last_view_v1';
    (function restoreLastTodoView() {
      var tries = 0;
      function apply() {
        var T = window.TodoModule;
        if (!T || typeof T.setView !== 'function') {
          if (++tries < 30) setTimeout(apply, 80);
          return;
        }
        var saved = null;
        try { saved = JSON.parse(localStorage.getItem(TODO_VIEW_KEY) || 'null'); } catch (e) { saved = null; }
        var smart = ['today', 'week', 'inbox', 'summary', 'completed', 'trash', 'abandoned'];
        if (!saved || !saved.type || saved.type === 'search') {
          try { T.setView('today'); } catch (e) { }
          return;
        }
        var ok = smart.indexOf(saved.type) !== -1;
        if (saved.type === 'list') {
          try { ok = (T.getLists() || []).some(function (l) { return String(l.id) === String(saved.id); }); } catch (e) { ok = false; }
        } else if (saved.type === 'tag') {
          try { ok = (T.getTags() || []).some(function (t) { return String(t.name) === String(saved.id); }); } catch (e) { ok = false; }
        }
        if (!ok) { try { T.setView('today'); } catch (e) { } return; }
        try {
          var cur = T.getView ? T.getView() : null;
          var same = cur && cur.type === saved.type && String(cur.id || '') === String(saved.id || '');
          if (!same) {
            if (saved.type === 'list' || saved.type === 'tag') T.setView(saved.type, saved.id);
            else T.setView(saved.type);
          }
        } catch (e) { }
      }
      apply();
    })();
    document.addEventListener('todo:view', function (e) {
      var v = e && e.detail && e.detail.view;
      if (!v || !v.type || v.type === 'search') return;
      try { localStorage.setItem(TODO_VIEW_KEY, JSON.stringify({ type: v.type, id: v.id || '' })); } catch (err) { }
    });

    if (addWrap && addBar) {
      // 遮罩
      var mask = document.createElement('div');
      mask.id = 'mTodoAddMask';
      mask.className = 'm-todo-add-mask';
      mask.hidden = true;
      body.appendChild(mask);

      if (!addWrap.querySelector('.m-todo-sheet-head')) {
        var head = document.createElement('div');
        head.className = 'm-todo-sheet-head';
        head.innerHTML = '<span>添加任务</span>' +
          '<button type="button" class="m-todo-sheet-close" aria-label="关闭" title="关闭">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
        addWrap.insertBefore(head, addWrap.firstChild);
        head.querySelector('.m-todo-sheet-close').addEventListener('click', function () { closeAddSheet(true); });
      }

      function openAddSheet() {
        if (!body.classList.contains('m-todo-add-open')) {
          body.classList.add('m-todo-add-open');
          mask.hidden = false;
          postSheet(true, 'todo');
          var ta = document.getElementById('quickInput');
          try {
            if (typeof focusQuick === 'function') focusQuick();
            else if (typeof openQuick === 'function') openQuick({ focus: true });
            else if (ta) { ta.focus(); ta.dispatchEvent(new Event('focus', { bubbles: true })); }
          } catch (e) { if (ta) ta.focus(); }
          setTimeout(function () { if (ta) { try { ta.focus(); } catch (e) { } } }, 100);
        }
        return true;
      }
      function closeAddSheet(clear) {
        if (!body.classList.contains('m-todo-add-open')) return false;
        body.classList.remove('m-todo-add-open');
        mask.hidden = true;
        try { if (typeof closeQuick === 'function') closeQuick(!!clear); } catch (e) { }
        var ta = document.getElementById('quickInput'); if (ta) { try { ta.blur(); } catch (e) { } }
        postSheet(false, 'todo');
        return true;
      }
      mask.addEventListener('click', function () { closeAddSheet(true); });

      // 保存按钮 / 回车提交后收起面板（支持 Ctrl+Enter 直接打开详情后也收起）
      var saveBtn = document.getElementById('qaAddBtn');
      if (saveBtn) {
        saveBtn.addEventListener('click', function () {
          var hasText = !!(quick && quick.value.trim());
          if (hasText) setTimeout(function () { closeAddSheet(false); }, 160);
        }, true);
      }
      if (quick) {
        quick.addEventListener('keydown', function (e) {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAddSheet(true); return; }
          if (e.key === 'Enter' && !e.shiftKey) {
            var hasText = !!quick.value.trim();
            if (hasText) setTimeout(function () { closeAddSheet(false); }, 180);
          }
        }, true);
      }
      window.__mOpenTodoAdd = openAddSheet;
      window.__mCloseSheet = function () { return closeAddSheet(true); };
    }

    /* 待办看板「更多」菜单：移动端去掉深色模式 / 键盘快捷键 / 重置示例数据 */
    function pruneTodoMenus() {
      var hideLabels = { '深色模式': 1, '浅色模式': 1, '键盘快捷键': 1, '重置示例数据': 1 };
      $$('#popRoot .menu-pop').forEach(function (menu) {
        $$('.menu-item', menu).forEach(function (it) {
          var lb = it.querySelector('.mi-label');
          var txt = String((lb && lb.textContent) || it.textContent || '').trim();
          if (hideLabels[txt]) it.classList.add('m-menu-hidden');
        });
        // 清理因隐藏项目产生的连续分隔线与孤尾分隔线
        var nodes = Array.prototype.slice.call(menu.children).filter(function (n) { return !n.classList.contains('m-menu-hidden'); });
        nodes.forEach(function (n, idx) {
          if (!n.classList.contains('menu-sep')) return;
          var prev = nodes[idx - 1], next = nodes[idx + 1];
          if (!prev || !next || prev.classList.contains('menu-sep')) n.classList.add('m-menu-hidden');
        });
        var first = nodes[0], last = nodes[nodes.length - 1];
        if (first && first.classList.contains('menu-sep')) first.classList.add('m-menu-hidden');
        if (last && last.classList.contains('menu-sep')) last.classList.add('m-menu-hidden');
      });
    }
    var todoPopRoot = document.getElementById('popRoot');
    if (todoPopRoot) {
      pruneTodoMenus();
      if (window.MutationObserver) {
        new MutationObserver(function () { pruneTodoMenus(); }).observe(todoPopRoot, { childList: true, subtree: true });
      }
    }

    window.__mOpenSide = function () {
      var app = document.getElementById('app');
      if (!app || window.innerWidth > 840) return false;
      app.classList.add('side-open');
      try { if (typeof haptic === 'function') haptic(6); } catch (e) { }
      return true;
    };
    window.__mBack = function () {
      if (body.classList.contains('m-todo-add-open')) { closeAddSheet(true); return true; }
      var open = document.querySelector('.drawer.is-open');
      if (open) { var c = document.getElementById('dCloseBtn'); if (c) { c.click(); return true; } }
      var app = document.getElementById('app');
      if (app && app.classList.contains('side-open')) {
        var sc = document.getElementById('sideClose'); if (sc) { sc.click(); return true; }
        app.classList.remove('side-open');
        return true;
      }
      return false;
    };
  }

  /* =========================================================
     主应用
     ========================================================= */
  function initMainApp() {
    if (window.__mAppInit) return;
    var main = $('.main');
    if (!main) return;
    window.__mAppInit = true;
    root.classList.add('m-app');
    root.classList.add('m-screen-notes');
    // 首帧后后台水合正文完成：刷新笔记首页摘要/字数（不阻塞启动）
    window.__mOnStoreDocsHydrated = function () {
      try { mHomeSig = ''; if (mScreen === 'notes' && !mDocOpen) renderNotesHome(true); } catch (e) { }
    };

    // 性能：原 normalizeHeadingFontSize 会对每个标题调用 getComputedStyle 触发布局；
    // 移动端仅当标题内确实存在带字号的子 span/font 时才测量计算样式（大文档打开耗时从 ~300ms 降到 ~10ms）。
    if (typeof window.normalizeHeadingFontSize === 'function') {
      window.normalizeHeadingFontSize = function (h) {
        if (!h || !/^H[1-6]$/.test(h.tagName)) return;
        var spans = h.querySelectorAll('span[style*="font-size"], font[size]');
        if (!spans.length) return;
        var base = parseFloat(getComputedStyle(h).fontSize) || 0;
        if (!base) return;
        for (var i = 0; i < spans.length; i++) {
          var sp = spans[i];
          var fs = parseFloat(getComputedStyle(sp).fontSize) || 0;
          if (fs && fs < base - 0.5) {
            sp.style.fontSize = '';
            if (sp.tagName === 'FONT') sp.removeAttribute('size');
            if (!sp.getAttribute('style') && !sp.className && sp.parentNode) {
              while (sp.firstChild) sp.parentNode.insertBefore(sp.firstChild, sp);
              sp.parentNode.removeChild(sp);
            }
          }
        }
      };
    }

    var scrim = document.createElement('div');
    scrim.id = 'mScrim';
    document.body.appendChild(scrim);

    /* ---------- 顶部应用栏 ---------- */
    var bar = document.createElement('header');
    bar.id = 'mTopbar';
    bar.className = 'm-topbar';
    bar.innerHTML =
      '<button type="button" class="m-icon-btn m-menu-btn" id="mMenuBtn" aria-label="打开导航" title="导航">' +
        '<span class="m-avatar" id="mAvatar">云</span></button>' +
      '<div class="m-title-wrap"><div class="m-title" id="mTitle">笔记</div><div class="m-sub" id="mSub"></div></div>' +
      '<div class="m-top-actions">' +
        '<button type="button" class="m-pill-btn" id="mTodayBtn" hidden>今天</button>' +
        '<button type="button" class="m-icon-btn" id="mActSearch" hidden aria-label="搜索" title="搜索">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="6.4"/><path d="M16 16l4.3 4.3"/></svg></button>' +
        '<button type="button" class="m-icon-btn" id="mActMore" hidden aria-label="文档操作" title="文档操作">' +
          '<svg viewBox="0 0 24 24"><path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.4"/></svg></button>' +
      '</div>';
    main.insertBefore(bar, main.firstChild);

    /* ---------- 笔记首页（手机原生卡片流） ---------- */
    var home = document.createElement('section');
    home.id = 'mNotesHome';
    home.className = 'm-notes-home';
    home.setAttribute('aria-label', '笔记');
    home.innerHTML =
      '<div class="m-home-top">' +
        '<div class="m-home-search">' +
          '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.4"/><path d="M16 16l4.3 4.3"/></svg>' +
          '<input id="mNotesSearch" type="search" placeholder="搜索笔记" autocomplete="off" spellcheck="false" aria-label="搜索笔记">' +
          '<button type="button" class="m-search-clear" id="mNotesSearchClear" hidden aria-label="清除搜索">' +
            '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
        '</div>' +
        '<div class="m-home-chips" id="mNotesChips"></div>' +
      '</div>' +
      '<div class="m-pull-refresh" id="mPullRefresh" aria-live="polite">' +
        '<span class="m-pull-refresh-ic"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg></span>' +
        '<span class="m-pull-refresh-text" id="mPullRefreshText">下拉刷新</span>' +
      '</div>' +
      '<div class="m-home-list" id="mNotesList"></div>';
    main.insertBefore(home, main.querySelector('#docWrap'));

    /* ---------- 知识库页（知识库首页 / 全部知识库，手机原生卡片） ---------- */
    var kbPageEl = document.createElement('section');
    kbPageEl.id = 'mKbPage';
    kbPageEl.className = 'm-kb-page';
    kbPageEl.setAttribute('aria-label', '知识库');
    main.insertBefore(kbPageEl, main.querySelector('#docWrap'));

    /* ---------- 底部 5 Tab ---------- */
    var tabbar = document.createElement('nav');
    tabbar.id = 'mTabbar';
    tabbar.className = 'm-tabbar';
    tabbar.setAttribute('aria-label', '主导航');
    var mTabDefs = [
      {
        key: 'notes', label: '笔记',
        fill: 'M7 2.8h10a2.4 2.4 0 0 1 2.4 2.4v13.6a2.4 2.4 0 0 1-2.4 2.4H7a2.4 2.4 0 0 1-2.4-2.4V5.2A2.4 2.4 0 0 1 7 2.8z',
        lines: '<path d="M7 2.8h10a2.4 2.4 0 0 1 2.4 2.4v13.6a2.4 2.4 0 0 1-2.4 2.4H7a2.4 2.4 0 0 1-2.4-2.4V5.2A2.4 2.4 0 0 1 7 2.8z"/><path d="M9.4 3.2v17.6"/><path d="M12.3 8.2h4.2M12.3 12.1h3M12.3 16h2"/>'
      },
      {
        key: 'memo', label: '小记',
        fill: 'M7.4 3.8h9.2a3.8 3.8 0 0 1 3.8 3.8v5.6a3.8 3.8 0 0 1-3.8 3.8h-6.2l-3.9 3.1.6-3.3a3.8 3.8 0 0 1-3.5-3.8V7.6a3.8 3.8 0 0 1 3.8-3.8z',
        lines: '<path d="M7.4 3.8h9.2a3.8 3.8 0 0 1 3.8 3.8v5.6a3.8 3.8 0 0 1-3.8 3.8h-6.2l-3.9 3.1.6-3.3a3.8 3.8 0 0 1-3.5-3.8V7.6a3.8 3.8 0 0 1 3.8-3.8z"/><path d="M8.4 8.4h7.2M8.4 11.8h4.8"/>'
      },
      {
        key: 'schedule', label: '日程',
        fill: 'M5.8 4.4h12.4a2.6 2.6 0 0 1 2.6 2.6v11a2.6 2.6 0 0 1-2.6 2.6H5.8a2.6 2.6 0 0 1-2.6-2.6V7a2.6 2.6 0 0 1 2.6-2.6z',
        lines: '<path d="M5.8 4.4h12.4a2.6 2.6 0 0 1 2.6 2.6v11a2.6 2.6 0 0 1-2.6 2.6H5.8a2.6 2.6 0 0 1-2.6-2.6V7a2.6 2.6 0 0 1 2.6-2.6z"/><path d="M3.2 9.6h17.6M8.1 2.4v3.7M15.9 2.4v3.7"/><circle class="tb-dot" cx="8.3" cy="14.3" r="1"/><circle class="tb-dot" cx="12" cy="14.3" r="1"/><circle class="tb-dot" cx="15.7" cy="14.3" r="1"/>'
      },
      {
        key: 'todo', label: '待办',
        fill: 'M6.2 3h11.6a2.8 2.8 0 0 1 2.8 2.8v12.4a2.8 2.8 0 0 1-2.8 2.8H6.2a2.8 2.8 0 0 1-2.8-2.8V5.8A2.8 2.8 0 0 1 6.2 3z',
        lines: '<path d="M6.2 3h11.6a2.8 2.8 0 0 1 2.8 2.8v12.4a2.8 2.8 0 0 1-2.8 2.8H6.2a2.8 2.8 0 0 1-2.8-2.8V5.8A2.8 2.8 0 0 1 6.2 3z"/><path d="M7.2 12.1l3.2 3.3 6.4-6.8"/>'
      },
      {
        key: 'projects', label: '项目',
        fill: 'M5.2 6.4h13.6a2.8 2.8 0 0 1 2.8 2.8v8.2a2.8 2.8 0 0 1-2.8 2.8H5.2a2.8 2.8 0 0 1-2.8-2.8V9.2a2.8 2.8 0 0 1 2.8-2.8z',
        lines: '<path d="M5.2 6.4h13.6a2.8 2.8 0 0 1 2.8 2.8v8.2a2.8 2.8 0 0 1-2.8 2.8H5.2a2.8 2.8 0 0 1-2.8-2.8V9.2a2.8 2.8 0 0 1 2.8-2.8z"/><path d="M8.4 6.4V5.2a2 2 0 0 1 2-2h3.2a2 2 0 0 1 2 2v1.2M2.4 11.2h19.2"/><rect class="tb-cut" x="9.3" y="9.7" width="5.4" height="2.8" rx="1.4"/>'
      },
      {
        key: 'contacts', label: '联系人',
        fill: 'M9.2 4.5a3.6 3.6 0 1 1 0 7.2 3.6 3.6 0 0 1 0-7.2zM3.2 20.2c.3-3.8 2.9-6.3 6-6.3s5.7 2.5 6 6.3zM16.7 5.6a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM17 14.1c2.5.5 4.2 2.7 4.5 5.5h-2.1c-.2-2.3-1.2-4-3-4.9z',
        lines: '<circle cx="9.2" cy="8.1" r="3.6"/><path d="M3.2 20.2c.3-3.8 2.9-6.3 6-6.3s5.7 2.5 6 6.3"/><circle cx="16.7" cy="8.6" r="3"/><path d="M16.7 14.2c2.8.3 4.7 2.5 5 5.9"/>'
      },
      {
        key: 'mine', label: '我的',
        fill: 'M12 3.2a8.8 8.8 0 1 1 0 17.6 8.8 8.8 0 0 1 0-17.6z',
        lines: '<circle cx="12" cy="12" r="8.8"/><circle cx="12" cy="9.7" r="2.8"/><path d="M6.8 18.1c.7-2.5 2.6-4 5.2-4s4.5 1.5 5.2 4"/>'
      }
    ];
    var TAB_DEFAULT = ['notes', 'memo', 'schedule', 'todo', 'projects'];
    var TAB_ALL = mTabDefs.map(function (t) { return t.key; }).filter(function (k) { return k !== 'mine'; });
    var TAB_BY = {}; mTabDefs.forEach(function (t) { TAB_BY[t.key] = t; });
    var TAB_STORE_KEY = 'm_bottom_tabs_v1';
    /* 「我的」是可选的固定末位入口：不写入 mTabList，单独保存开关，避免影响原有最少 4 个功能与拖拽顺序 */
    var TAB_MINE_KEY = 'm_bottom_mine_v1';
    var mMineTabEnabled = false;
    try { mMineTabEnabled = localStorage.getItem(TAB_MINE_KEY) === '1'; } catch (e) { }
    function saveMineTabEnabled() { try { localStorage.setItem(TAB_MINE_KEY, mMineTabEnabled ? '1' : '0'); } catch (e) { } }
    var MORE_ICON = '<svg class="m-tab-more-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.2" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="18.8" cy="12" r="2" fill="currentColor" stroke="none"/></svg>';
    function normTabList(list) {
      var out = [];
      if (Array.isArray(list)) list.forEach(function (k) { if (TAB_BY[k] && k !== 'mine' && out.indexOf(k) === -1) out.push(k); });
      out = out.filter(function (k) { return k !== 'notes'; });
      out.unshift('notes');
      TAB_DEFAULT.forEach(function (k) { if (out.length < 4 && out.indexOf(k) === -1) out.push(k); });
      TAB_ALL.forEach(function (k) { if (out.length < 4 && out.indexOf(k) === -1) out.push(k); });
      return out;
    }
    function loadTabList() {
      try {
        var raw = JSON.parse(localStorage.getItem(TAB_STORE_KEY) || 'null');
        if (Array.isArray(raw)) return normTabList(raw);
      } catch (e) { }
      return TAB_DEFAULT.slice();
    }
    function saveTabList() { try { localStorage.setItem(TAB_STORE_KEY, JSON.stringify(mTabList)); } catch (e) { } }
    var mTabList = loadTabList();
    function tabMainAndMore() {
      // 底栏最多展示 5 个位置（含「更多」按钮）：把「我的」视为固定在最后的可选功能，
      // 合计不超过 5 个时全部直接展示；超过 5 个时第 5 个及之后（包括「我的」）一起收进「更多」。
      var combined = mTabList.slice();
      if (mMineTabEnabled) combined.push('mine');
      if (combined.length > 5) return { main: combined.slice(0, 4), more: combined.slice(4), mine: !!mMineTabEnabled };
      return { main: combined, more: [], mine: !!mMineTabEnabled };
    }
    function settingsModalOpen() {
      var mask = $('#modalMask'), box = $('#modal');
      return !!(mask && mask.classList.contains('show') && box && box.classList.contains('settings-modal'));
    }
    function tabBtnHTML(t) {
      return '<button type="button" class="m-tab" data-mtab="' + t.key + '" aria-label="' + t.label + '">' +
        '<span class="m-tab-ico"><svg class="m-tab-svg" viewBox="1 1 22 22" aria-hidden="true">' +
          '<path class="tb-fill" d="' + t.fill + '"/>' +
          '<g class="tb-line">' + t.lines + '</g>' +
        '</svg></span><span class="m-tab-lb">' + t.label + '</span></button>';
    }
    function tabMiniSvg(key) {
      var t = TAB_BY[key];
      if (!t) return '';
      return '<svg viewBox="1 1 22 22" aria-hidden="true"><path class="tb-fill" d="' + t.fill + '"/><g class="tb-line">' + t.lines + '</g></svg>';
    }
    function activeTabKey() {
      var s = mScreen;
      if (s === 'notes' || s === 'doc') return 'notes';
      return TAB_BY[s] ? s : '';
    }
    function updateTabbarActive() {
      var mm = tabMainAndMore();
      var act = activeTabKey();
      var settingsOn = settingsModalOpen();
      var mineActive = !!(mm.mine && settingsOn);
      var mineInMore = mineActive && mm.more.indexOf('mine') !== -1;
      $$('.m-tab', tabbar).forEach(function (b) {
        var k = b.dataset.mtab;
        var on;
        if (mineActive) {
          on = (k === 'mine' && mm.main.indexOf('mine') !== -1) || (k === '__more' && mineInMore);
        } else {
          on = k === '__more' ? mm.more.indexOf(act) !== -1 : (k !== 'mine' && k === act);
        }
        b.classList.toggle('on', on);
        b.setAttribute('aria-current', on ? 'page' : 'false');
      });
    }
    function renderTabbar() {
      var mm = tabMainAndMore();
      var html = mm.main.map(function (k) { return tabBtnHTML(TAB_BY[k]); }).join('');
      if (mm.more.length) {
        html += '<button type="button" class="m-tab m-tab-more" data-mtab="__more" aria-label="更多" title="更多">' +
          '<span class="m-tab-ico">' + MORE_ICON + '</span><span class="m-tab-lb">更多</span></button>';
      }
      tabbar.innerHTML = html;
      var cols = mm.main.length + (mm.more.length ? 1 : 0);
      tabbar.style.gridTemplateColumns = 'repeat(' + Math.max(1, cols) + ',1fr)';
      tabbar.classList.toggle('m-tabbar-more', mm.more.length > 0);
      updateTabbarActive();
    }
    function openMoreSheet() {
      var mm = tabMainAndMore();
      if (!mm.more.length) return;
      var html = '<div class="m-more-head"><span>更多</span><button type="button" class="m-more-edit" data-more-edit="1">编辑</button></div>' +
        '<div class="m-more-grid">' +
        mm.more.map(function (k) {
          var t = TAB_BY[k];
          return '<button type="button" class="m-more-item" data-mtab="' + k + '">' +
            '<span class="m-more-ico">' + tabMiniSvg(k) + '</span>' +
            '<span class="m-more-lb">' + t.label + '</span></button>';
        }).join('') +
        '</div>';
      var mask = openSheetShell('mSheet', html);
      var sheet = mask.querySelector('.m-sheet');
      if (sheet) sheet.classList.add('m-more-sheet');
      mask.addEventListener('click', function (e) {
        if (e.target.closest('[data-more-edit]')) {
          closeSheet();
          setTimeout(function () { openBottomTabSettings(); }, 40);
          return;
        }
        var b = e.target.closest('.m-more-item[data-mtab]');
        if (!b) return;
        var k = b.dataset.mtab;
        closeSheet();
        setTimeout(function () { goTab(k); }, 30);
      });
    }
    function openBottomTabSettings() {
      try { if (typeof openSettings === 'function') openSettings(); } catch (e) { }
      setTimeout(function () {
        var box = document.querySelector('.modal.settings-modal');
        if (box && typeof box.__mOpenSetPage === 'function') box.__mOpenSetPage('tabs');
      }, 60);
    }
    window.__mBottomTabsGet = function () { return mTabList.slice(); };
    window.__mBottomTabsSet = function (list) {
      mTabList = normTabList(list);
      saveTabList();
      renderTabbar();
      try { updateChrome(); } catch (e) { }
      return mTabList.slice();
    };
    window.__mBottomTabsMineGet = function () { return !!mMineTabEnabled; };
    window.__mBottomTabsMineSet = function (on) {
      mMineTabEnabled = !!on;
      saveMineTabEnabled();
      renderTabbar();
      try { updateChrome(); } catch (e) { }
      return !!mMineTabEnabled;
    };
    window.__mOpenBottomTabSettings = openBottomTabSettings;
    renderTabbar();
    document.body.appendChild(tabbar);
    // 设置弹窗打开/关闭时刷新底栏高亮，让「我的」在设置页打开时保持选中，关闭后回到原页面
    try {
      var mTabMask = document.getElementById('modalMask'), mTabModal = document.getElementById('modal');
      if (mTabMask && !mTabMask.__mTabStateObs && window.MutationObserver) {
        var mTabObs = new MutationObserver(function () { updateTabbarActive(); });
        mTabObs.observe(mTabMask, { attributes: true, attributeFilter: ['class'] });
        if (mTabModal) mTabObs.observe(mTabModal, { attributes: true, attributeFilter: ['class'], childList: true });
        mTabMask.__mTabStateObs = mTabObs;
      }
    } catch (e) { }

    /* ---------- 右下悬浮 FAB ---------- */
    var fab = document.createElement('button');
    fab.id = 'mFab';
    fab.className = 'm-fab';
    fab.type = 'button';
    fab.setAttribute('aria-label', '新建');
    fab.title = '新建';
    fab.innerHTML = '<svg viewBox="3 3 18 18"><path d="M12 5v14M5 12h14"/></svg>';
    document.body.appendChild(fab);

    /* ---------- 笔记页右下角悬浮小笔（编辑 / 完成） ---------- */
    var docEditFab = document.createElement('button');
    docEditFab.id = 'mDocEditFab';
    docEditFab.className = 'm-doc-edit-fab';
    docEditFab.type = 'button';
    docEditFab.hidden = true;
    docEditFab.setAttribute('aria-label', '编辑笔记');
    docEditFab.title = '编辑笔记';
    document.body.appendChild(docEditFab);
    var DOC_ICON_EDIT = '<svg viewBox="3 3 18 18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.6 19.4h4.1L19 9.1 14.9 5 4.6 15.3z"/><path d="M13.3 6.6l4.1 4.1"/></svg>';
    var DOC_ICON_DONE = '<svg viewBox="3 3 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 12.4l4.2 4.2 8.6-9.1"/></svg>';

    /* ---------- 抽屉关闭按钮 ---------- */
    try {
      var side = $('.sidebar');
      if (side && !$('#mDrawerClose')) {
        var dc = document.createElement('button');
        dc.type = 'button'; dc.id = 'mDrawerClose'; dc.className = 'm-drawer-close'; dc.setAttribute('aria-label', '关闭导航');
        dc.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        side.appendChild(dc);
        dc.addEventListener('click', function () { closeDrawer(); });
      }
    } catch (e) { }

    /* ---------- 基础工具 ---------- */
    function stateRef() { try { return (typeof state !== 'undefined') ? state : null; } catch (e) { return null; } }
    /* 移动端只读打开笔记时，桌面版 openDoc 会重建表格拖拽手柄（行高随手机视口变化）；
       未真正编辑就 close/switch 时不能让 flushEditor 把这类临时 DOM 写回正文，否则每次打开都可能改正文哈希、引发同步冲突。 */
    try {
      var __mOrigFlushEditor = (typeof window.flushEditor === 'function') ? window.flushEditor : null;
      if (__mOrigFlushEditor && !window.__mFlushEditorWrapped) {
        window.__mFlushEditorWrapped = true;
        window.flushEditor = function (commitStudio) {
          var aid = '', doc = null, dirty = false, studio = false;
          try { aid = (typeof activeDocId !== 'undefined' && activeDocId) ? String(activeDocId) : ''; } catch (e) { }
          try { if (aid && typeof getDoc === 'function') doc = getDoc(aid); } catch (e) { }
          try { studio = !!(doc && (doc.mode === 'board' || doc.mode === 'mindnote')); } catch (e) { }
          try { dirty = !!(typeof editedId !== 'undefined' && editedId && String(editedId) === aid); } catch (e) { }
          if (doc && !studio && !dirty) {
            try { doc.title = (($('#docTitle') && $('#docTitle').value) || '').trim(); } catch (e) { }
            return;
          }
          return __mOrigFlushEditor.apply(this, arguments);
        };
      }
    } catch (e) { }
    function hostToast(msg) {
      try { if (typeof toast === 'function') { toast(msg); return; } } catch (e) { }
      var t = document.createElement('div');
      t.textContent = msg;
      t.style.cssText = 'position:fixed;left:50%;bottom:calc(var(--m-nav-h) + var(--m-safe-b) + 80px);transform:translateX(-50%);background:rgba(31,35,41,.92);color:#fff;padding:10px 16px;border-radius:10px;font-size:13.5px;z-index:500;max-width:84vw;text-align:center;';
      document.body.appendChild(t);
      setTimeout(function () { t.remove(); }, 1800);
    }
    function todayISO() {
      var d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    // 首次启动默认开启功能模块
    function applyMobileBootDefaults() {
      var st0 = stateRef();
      if (!st0 || !st0.settings) return false;
      try {
        if (!localStorage.getItem('m_mobile_boot_v2')) {
          st0.settings.projectsOn = true;
          st0.settings.quickNotesOn = true;
          st0.settings.todoBoardOn = true;
          st0.settings.calendarOn = true;
          st0.settings.quickEntryPlace = 'sidebar';
          localStorage.setItem('m_mobile_boot_v2', '1');
          if (typeof persist === 'function') persist();
          if (typeof renderSidebar === 'function') renderSidebar();
          if (typeof renderQuickEntries === 'function') renderQuickEntries();
          if (typeof showToolPanes === 'function') showToolPanes();
        }
      } catch (e) { }
      return true;
    }
    if (!applyMobileBootDefaults()) {
      var bootTries = 0;
      var bootTimer = setInterval(function () {
        if (applyMobileBootDefaults() || ++bootTries > 120) clearInterval(bootTimer);
      }, 100);
    }

    /* ---------- 知识库（手机端）：范围切换 / 知识库首页 / 全部知识库 ---------- */
    var mDocKbOrigin = null;
    var mKbRefreshQueued = false;
    var KB_IC = {
      book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 5.2A2.2 2.2 0 0 1 6.7 3H19v15.2H6.7a2.2 2.2 0 0 0-2.2 2.2z"/><path d="M4.5 18.4A2.2 2.2 0 0 1 6.7 16H19"/><path d="M9 7.6h5.5M9 11h3.5"/></svg>',
      library: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="9" y="4.5" width="4.2" height="15" rx="1.2"/><path d="M15.6 5.4l3.8-1 3 14.4-3.8 1z"/><path d="M3.5 17.2h9.7"/></svg>',
      folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>',
      doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4"/><path d="M9 12.5h6M9 16h4"/></svg>',
      mind: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.5" cy="12" r="2.5"/><circle cx="17" cy="6.5" r="2.5"/><circle cx="17" cy="17.5" r="2.5"/><path d="M8.8 10.8l6-3.2M8.8 13.2l6 3.2"/></svg>',
      board: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><rect x="7" y="8" width="5" height="3.5" rx="1"/><rect x="13" y="12.5" width="4" height="3" rx="1"/><path d="M12 9.7h1v3.5"/></svg>',
      chevR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
      chevL: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
      chevD: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
      plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
      folderPlus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M12 11.5v4.5M9.8 13.8h4.4"/></svg>',
      gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 3.5v2M12 18.5v2M4.5 12h2M17.5 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4"/></svg>',
      more: '<svg viewBox="0 0 24 24"><path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.4" fill="none" stroke="currentColor" stroke-linecap="round"/></svg>',
      star: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/></svg>',
      check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 12.4l4.2 4.2 8.6-9.1"/></svg>',
      open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7M9 7h8v8"/></svg>',
      trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4.8h6V7M6.5 7l.9 12.2h9.2L17.5 7"/><path d="M10 11v5M14 11v5"/></svg>'
    };
    function mKbState() { return stateRef(); }
    function mKbList(st) {
      var list = (st && Array.isArray(st.kbs)) ? st.kbs.filter(function (k) { return k && k.id; }) : [];
      return list.length ? list : [{ id: 'kb_personal', name: '个人', desc: '', preset: true }];
    }
    function mKbGet(st, id) {
      if (!id) return null;
      var list = mKbList(st);
      for (var i = 0; i < list.length; i++) { if (String(list[i].id) === String(id)) return list[i]; }
      return null;
    }
    function mKbCurrent(st) { return mKbGet(st, st && st.activeKbId) || mKbList(st)[0]; }
    function mKbOfDoc(st, d) {
      var kid = d && d.kbId;
      return (kid && mKbGet(st, kid)) ? kid : 'kb_personal';
    }
    function mKbSortDocs(st, list) {
      // 与电脑端「手动排序」一致：置顶在前，其余按 state.docs 顺序（同步后即电脑端数组顺序）
      var pos = {};
      ((st && st.docs) || []).forEach(function (d, i) { if (d && d.id != null) pos[String(d.id)] = i; });
      return (list || []).slice().sort(function (a, b) {
        var pa = a.pinned ? 1 : 0, pb = b.pinned ? 1 : 0;
        if (pa !== pb) return pb - pa;
        if (pa && pb) { var pd = (b.pinnedAt || 0) - (a.pinnedAt || 0); if (pd) return pd; }
        var oa = pos[String(a.id)], ob = pos[String(b.id)];
        if (oa != null && ob != null) return oa - ob;
        if (oa != null) return -1;
        if (ob != null) return 1;
        return (b.updated || b.created || 0) - (a.updated || a.created || 0);
      });
    }
    function mKbDocs(st, kbId) {
      return mKbSortDocs(st, ((st && st.docs) || []).filter(function (d) { return d && !d.deleted && mKbOfDoc(st, d) === kbId; }));
    }
    function mKbRecentDocs(st, kbId) {
      return ((st && st.docs) || []).filter(function (d) { return d && !d.deleted && mKbOfDoc(st, d) === kbId; })
        .sort(function (a, b) { return (b.updated || b.created || 0) - (a.updated || a.created || 0); });
    }
    function mKbFolders(st, kbId) {
      return ((st && st.folders) || []).filter(function (f) { return f && f.id && ((f.kbId && mKbGet(st, f.kbId)) ? f.kbId : 'kb_personal') === kbId; });
    }
    function mKbChildFolders(st, kbId, parentId) {
      return mKbFolders(st, kbId).filter(function (f) { return (f.parentId || null) === (parentId || null); });
    }
    function mKbFolderDeepIds(folders, fid) {
      var out = [String(fid)];
      var grew = true, guard = 0;
      while (grew && guard++ < 20) {
        grew = false;
        folders.forEach(function (f) {
          if (f.parentId && out.indexOf(String(f.parentId)) !== -1 && out.indexOf(String(f.id)) === -1) { out.push(String(f.id)); grew = true; }
        });
      }
      return out;
    }
    function mKbFolderCount(st, kbId, fid) {
      var folders = mKbFolders(st, kbId);
      var ids = mKbFolderDeepIds(folders, fid);
      return ((st && st.docs) || []).filter(function (d) {
        return d && !d.deleted && mKbOfDoc(st, d) === kbId && d.folderId && ids.indexOf(String(d.folderId)) !== -1;
      }).length;
    }
    function mKbRootDocs(st, kbId, docs) {
      var folders = mKbFolders(st, kbId), fmap = {};
      folders.forEach(function (f) { fmap[f.id] = 1; });
      return docs.filter(function (d) { return !d.folderId || !fmap[d.folderId]; });
    }
    function mKbLatest(st, kbId, docs) {
      var list = docs || mKbDocs(st, kbId), max = 0;
      list.forEach(function (d) { var t = (d && (d.updated || d.created)) || 0; if (t > max) max = t; });
      return max;
    }
    function mKbFmt(ts) {
      if (!ts) return '';
      try { return fmtWhen(ts); } catch (e) { return ''; }
    }
    function mKbDocIcon(d) {
      var mode = d && d.mode === 'mindnote' ? 'mind' : (d && d.mode === 'board' ? 'board' : 'doc');
      return { cls: mode === 'doc' ? '' : mode, svg: mode === 'mind' ? KB_IC.mind : (mode === 'board' ? KB_IC.board : KB_IC.doc) };
    }
    function mKbDocRowHTML(d, depth) {
      var ic = mKbDocIcon(d);
      var meta = [];
      meta.push(mKbFmt(d.updated || d.created));
      if (d.star) meta.push('已收藏');
      var pad = 12 + Math.max(0, depth || 0) * 16;
      return '<button type="button" class="m-kb-row doc" data-kb-doc="' + esc(d.id) + '" style="padding-left:' + pad + 'px">' +
        '<span class="m-kb-row-ic ' + ic.cls + '">' + ic.svg + '</span>' +
        '<span class="m-kb-row-main"><span class="m-kb-row-name">' + esc(d.title || '无标题文档') + '</span>' +
        '<span class="m-kb-row-sub">' + esc(meta.filter(Boolean).join(' · ')) + '</span></span>' +
        (d.star ? '<span class="m-kb-row-star">' + KB_IC.star + '</span>' : '') +
        '<span class="m-kb-row-arrow">' + KB_IC.chevR + '</span></button>';
    }
    function mKbFolderRowsHTML(st, kbId, parentId, depth) {
      var out = '';
      mKbChildFolders(st, kbId, parentId).forEach(function (f) {
        var open = st.openFolders ? st.openFolders[f.id] !== false : true;
        var cnt = mKbFolderCount(st, kbId, f.id);
        var pad = 10 + depth * 16;
        out += '<button type="button" class="m-kb-row folder' + (open ? ' open' : '') + '" data-kb-fid="' + esc(f.id) + '" style="padding-left:' + pad + 'px">' +
          '<span class="m-kb-row-chev">' + KB_IC.chevR + '</span>' +
          '<span class="m-kb-row-ic folder">' + KB_IC.folder + '</span>' +
          '<span class="m-kb-row-main"><span class="m-kb-row-name">' + esc(f.name || '未命名文件夹') + '</span></span>' +
          '<span class="m-kb-row-count">' + cnt + ' 篇</span></button>';
        if (open) {
          out += mKbFolderRowsHTML(st, kbId, f.id, depth + 1);
          var fdocs = mKbSortDocs(st, ((st.docs) || []).filter(function (d) { return d && !d.deleted && mKbOfDoc(st, d) === kbId && d.folderId === f.id; }));
          out += fdocs.map(function (d) { return mKbDocRowHTML(d, depth + 1); }).join('');
        }
      });
      return out;
    }
    function mKbHomeSig(st, kb) {
      var docs = mKbDocs(st, kb.id), folders = mKbFolders(st, kb.id);
      var fp = folders.map(function (f) { return [f.id, f.name, f.parentId || '', st.openFolders && st.openFolders[f.id] === false ? 0 : 1].join(','); }).join(';');
      var dp = docs.map(function (d) { return [d.id, d.title || '', d.updated || 0, d.folderId || '', d.star ? 1 : 0, d.pinned ? 1 : 0, d.pinnedAt || 0, d.mode || ''].join(','); }).join(';');
      return 'home|' + kb.id + '|' + kb.name + '|' + (kb.desc || '') + '|' + (kb.preset ? 1 : 0) + '|' + fp + '|' + dp;
    }
    function mKbHubSig(st) {
      var parts = mKbList(st).map(function (kb) {
        var docs = mKbDocs(st, kb.id), folders = mKbFolders(st, kb.id);
        return [kb.id, kb.name || '', kb.desc || '', kb.preset ? 1 : 0, docs.length, folders.length, mKbLatest(st, kb.id, docs)].join(',');
      });
      return 'hub|' + (st.activeKbId || '') + '|' + (st.kbScopeAll ? 1 : 0) + '|' + parts.join(';');
    }
    function mKbViewActive() {
      var st = mKbState();
      return !!(st && (st.kbPage === 'kbhome' || st.kbPage === 'hub'));
    }
    function mKbRefreshSoon() {
      if (mKbRefreshQueued) return;
      mKbRefreshQueued = true;
      setTimeout(function () {
        mKbRefreshQueued = false;
        try {
          if (mScreen === 'notes' && mKbViewActive()) updateChrome();
        } catch (e) { }
      }, 24);
    }
    function mKbHomeHTML(st, kb) {
      var docs = mKbDocs(st, kb.id), folders = mKbFolders(st, kb.id);
      var latest = mKbLatest(st, kb.id, docs);
      var toc = mKbFolderRowsHTML(st, kb.id, null, 0) +
        mKbSortDocs(st, mKbRootDocs(st, kb.id, docs)).map(function (d) { return mKbDocRowHTML(d, 0); }).join('');
      var recent = mKbRecentDocs(st, kb.id).slice(0, 5).map(function (d) { return mKbDocRowHTML(d, 0); }).join('');
      return '<div class="m-kb-topline">' +
          '<button type="button" class="m-kb-back" data-kb-act="exit">' + KB_IC.chevL + '<span>全部文档</span></button>' +
          '<button type="button" class="m-kb-top-act" data-kb-act="settings">' + KB_IC.gear + '<span>设置</span></button>' +
        '</div>' +
        '<div class="m-kb-hero">' +
          '<div class="m-kb-hero-head">' +
            '<span class="m-kb-hero-ico">' + KB_IC.book + '</span>' +
            '<div class="m-kb-hero-info">' +
              '<div class="m-kb-hero-name"><span>' + esc(kb.name) + '</span>' + (kb.preset ? '<em class="m-kb-tag">预置</em>' : '') + '</div>' +
              '<div class="m-kb-hero-desc">' + esc(kb.desc || '暂无简介') + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="m-kb-hero-meta"><span><b>' + docs.length + '</b> 篇文档</span><i></i><span><b>' + folders.length + '</b> 个文件夹</span>' + (latest ? '<i></i><span>最近更新 ' + esc(mKbFmt(latest)) + '</span>' : '') + '</div>' +
          '<div class="m-kb-hero-acts">' +
            '<button type="button" class="m-kb-btn primary" data-kb-act="new-doc">' + KB_IC.plus + '<span>新建文档</span></button>' +
            '<button type="button" class="m-kb-btn" data-kb-act="new-folder">' + KB_IC.folderPlus + '<span>新建文件夹</span></button>' +
          '</div>' +
        '</div>' +
        '<div class="m-kb-sec">' +
          '<div class="m-kb-sec-hd"><b>目录</b><span>' + docs.length + ' 篇</span></div>' +
          '<div class="m-kb-list">' + ((docs.length || folders.length) ? toc : '<div class="m-kb-empty">这个知识库还是空的<br><span>点上方「新建文档」写第一篇</span></div>') + '</div>' +
        '</div>' +
        (docs.length > 1 ? '<div class="m-kb-sec"><div class="m-kb-sec-hd"><b>最近更新</b><span>最近 ' + Math.min(5, docs.length) + ' 篇</span></div><div class="m-kb-list">' + recent + '</div></div>' : '');
    }
    function mKbHubHTML(st) {
      var kbs = mKbList(st);
      var total = ((st.docs) || []).filter(function (d) { return d && !d.deleted; }).length;
      var rows = kbs.map(function (kb) {
        var docs = mKbDocs(st, kb.id), folders = mKbFolders(st, kb.id), latest = mKbLatest(st, kb.id, docs);
        return '<div class="m-kb-hub-card" data-kb-open="' + esc(kb.id) + '" role="button" tabindex="0">' +
          '<span class="m-kb-hub-ico">' + KB_IC.book + '</span>' +
          '<div class="m-kb-hub-main">' +
            '<div class="m-kb-hub-name"><span>' + esc(kb.name) + '</span>' + (kb.preset ? '<em class="m-kb-tag">预置</em>' : '') + '</div>' +
            '<div class="m-kb-hub-desc">' + esc(kb.desc || '暂无简介') + '</div>' +
            '<div class="m-kb-hub-meta">' + docs.length + ' 篇文档 · ' + folders.length + ' 个文件夹' + (latest ? ' · 更新于 ' + esc(mKbFmt(latest)) : '') + '</div>' +
          '</div>' +
          '<button type="button" class="m-kb-hub-more" data-kb-more="' + esc(kb.id) + '" aria-label="更多操作">' + KB_IC.more + '</button>' +
        '</div>';
      }).join('');
      return '<div class="m-kb-topline">' +
          '<button type="button" class="m-kb-back" data-kb-act="exit">' + KB_IC.chevL + '<span>全部文档</span></button>' +
        '</div>' +
        '<div class="m-kb-hub-sum"><span><b>' + kbs.length + '</b> 个知识库</span><i></i><span>共 <b>' + total + '</b> 篇文档</span></div>' +
        '<button type="button" class="m-kb-btn primary m-kb-hub-new" data-kb-act="new-kb">' + KB_IC.plus + '<span>新建知识库</span></button>' +
        '<div class="m-kb-hub-list">' + (rows || '<div class="m-kb-empty">还没有知识库</div>') + '</div>';
    }
    function renderMobileKbPage(force) {
      var st = mKbState();
      if (!st || !kbPageEl) return;
      if (st.kbPage !== 'kbhome' && st.kbPage !== 'hub') { kbPageEl.innerHTML = ''; kbPageEl.__mSig = ''; return; }
      var html = '', sig = '';
      if (st.kbPage === 'hub') {
        sig = mKbHubSig(st); html = mKbHubHTML(st);
      } else {
        var kb = mKbCurrent(st);
        sig = mKbHomeSig(st, kb); html = mKbHomeHTML(st, kb);
      }
      if (!force && kbPageEl.__mSig === sig && kbPageEl.innerHTML) return;
      kbPageEl.__mSig = sig;
      kbPageEl.innerHTML = html;
      kbPageEl.scrollTop = 0;
    }
    function mKbNavState(kbId, page, scopeAll) {
      var st = mKbState(); if (!st) return false;
      if (kbId && !mKbGet(st, kbId)) return false;
      st.kbScopeAll = !!scopeAll;
      if (kbId) st.activeKbId = kbId;
      st.kbPage = page;
      st.view = 'all'; st.tagFilter = '';
      try { var si = $('#searchInput'); if (si) si.value = ''; } catch (e) { }
      try { closeKbSwitcher(); } catch (e2) { }
      mDocOpen = false; mDocKbOrigin = null;
      try { persist(); } catch (e3) { }
      try { renderSidebar(); } catch (e4) { }
      try { renderCrumbs(); } catch (e5) { }
      closeDrawer();
      updateChrome();
      if (page === 'doc') renderNotesHome(true);
      else { renderMobileKbPage(true); haptic(5); }
      return true;
    }
    function mKbEnterHome(kbId) { return mKbNavState(kbId, 'kbhome', false); }
    function mKbOpenHub() { var st = mKbState(); if (!st) return; mKbNavState(st.activeKbId || 'kb_personal', 'hub', true); }
    function mKbSetScope(kbId) {
      var st = mKbState(); if (!st) return;
      if (kbId === '__all__') { mKbNavState(st.activeKbId || 'kb_personal', 'doc', true); return; }
      var kb = mKbGet(st, kbId); if (!kb) return;
      if (!mKbDocs(st, kbId).length) { mKbNavState(kbId, 'kbhome', false); return; }
      mKbNavState(kbId, 'doc', false);
    }
    function mKbExitToDocs() {
      var st = mKbState(); if (!st) return;
      st.kbPage = 'doc';
      try { persist(); } catch (e) { }
      try { renderSidebar(); } catch (e2) { }
      try { renderCrumbs(); } catch (e3) { }
      updateChrome();
      renderNotesHome(true);
      try { home.scrollTop = 0; } catch (e4) { }
      haptic(4);
    }
    function mKbOpenDocFromPage(id, kbId) {
      if (!id) return;
      var st = mKbState(); if (!st) return;
      mDocKbOrigin = { kbScopeAll: !!st.kbScopeAll, activeKbId: kbId || st.activeKbId || 'kb_personal', kbPage: st.kbPage === 'hub' ? 'hub' : 'kbhome' };
      mReturnView = null;
      mDocOpen = true; mEditNext = false; mDocEditing = false;
      safe(function () { openDoc(id, { allowDeleted: true, force: true }); });
      closeDrawer();
      updateChrome();
      haptic(6);
    }
    function mKbNewFolderInline(kbId) {
      var st = mKbState(); if (!st) return;
      var kb = mKbGet(st, kbId); if (!kb) return;
      safe(function () {
        askText({ title: '新建文件夹 · ' + kb.name, placeholder: '例如：工作台 / 读书笔记', ok: '创建' }).then(function (name) {
          name = String(name || '').trim(); if (!name) return;
          var nid = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          try { if (typeof uid === 'function') nid = uid('f'); } catch (e) { }
          st.folders = Array.isArray(st.folders) ? st.folders : [];
          st.folders.push({ id: nid, name: name, parentId: null, kbId: kbId });
          st.openFolders = st.openFolders || {}; st.openFolders[nid] = true;
          try { persist(); } catch (e2) { }
          try { renderSidebar(); } catch (e3) { }
          renderMobileKbPage(true);
          try { toast('文件夹已创建'); } catch (e4) { }
          haptic(8);
        });
      });
    }
    function mKbOpenActionSheet(kbId) {
      var st = mKbState(); var kb = mKbGet(st, kbId); if (!kb) return;
      var item = function (act, ico, label, danger) {
        return '<button type="button" class="m-sheet-item' + (danger ? ' danger' : '') + '" data-kb-sheet="' + act + '"><span class="m-si-ico">' + ico + '</span><span>' + label + '</span></button>';
      };
      var html = '<div class="m-sheet-head">' + esc(kb.name) + '</div>' +
        item('home', KB_IC.book, '知识库首页') +
        item('docs', KB_IC.doc, '查看全部文档') +
        item('newdoc', KB_IC.plus, '新建文档') +
        item('settings', KB_IC.gear, '知识库设置') +
        (!kb.preset ? item('delete', KB_IC.trash, '删除知识库', true) : '') +
        '<button type="button" class="m-sheet-cancel" data-close>取消</button>';
      var mask = openSheetShell('mSheet', html);
      mask.addEventListener('click', function (e) {
        var b = e.target.closest('[data-kb-sheet]'); if (!b) return;
        var act = b.dataset.kbSheet;
        closeSheet();
        haptic(6);
        setTimeout(function () {
          if (act === 'home') { mKbEnterHome(kbId); return; }
          if (act === 'docs') { mKbSetScope(kbId); return; }
          if (act === 'newdoc') {
            safe(function () { newDoc(null, kbId); });
            mDocKbOrigin = null; mDocOpen = true; mEditNext = true; mReturnView = null;
            closeDrawer(); updateChrome();
            return;
          }
          if (act === 'settings') { safe(function () { if (typeof openKbSettings === 'function') openKbSettings(kbId); }); return; }
          if (act === 'delete') { safe(function () { if (typeof deleteKb === 'function') deleteKb(kbId); }); return; }
        }, 50);
      });
    }
    if (kbPageEl) {
      kbPageEl.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || !t.closest) return;
        var st = mKbState(); if (!st) return;
        var more = t.closest('[data-kb-more]');
        if (more) { e.preventDefault(); e.stopPropagation(); haptic(6); mKbOpenActionSheet(more.dataset.kbMore); return; }
        var open = t.closest('[data-kb-open]');
        if (open) {
          if (t.closest('button') && !t.closest('[data-kb-open]')) return;
          haptic(5); mKbEnterHome(open.dataset.kbOpen); return;
        }
        var actEl = t.closest('[data-kb-act]');
        if (actEl) {
          var act = actEl.dataset.kbAct;
          if (act === 'exit') { mKbExitToDocs(); return; }
          if (act === 'new-kb') { haptic(6); safe(function () { if (typeof newKbModal === 'function') newKbModal(); }); return; }
          if (act === 'settings') { var kb0 = mKbCurrent(st); haptic(6); if (kb0) safe(function () { if (typeof openKbSettings === 'function') openKbSettings(kb0.id); }); return; }
          if (act === 'new-doc') {
            var kb1 = mKbCurrent(st); if (!kb1) return;
            haptic(6); mDocKbOrigin = null; mDocOpen = true; mEditNext = true; mReturnView = null;
            safe(function () { newDoc(null, kb1.id); });
            updateChrome();
            setTimeout(function () { var ti = $('#docTitle'); if (ti && mScreen === 'doc') { try { ti.focus(); } catch (err) { } } }, 120);
            return;
          }
          if (act === 'new-folder') {
            var kb2 = mKbCurrent(st); if (!kb2) return;
            haptic(6); mKbNewFolderInline(kb2.id); return;
          }
          return;
        }
        var frow = t.closest('[data-kb-fid]');
        if (frow) {
          var fid = frow.dataset.kbFid;
          st.openFolders = st.openFolders || {};
          st.openFolders[fid] = st.openFolders[fid] === false;
          try { persist(); } catch (e2) { }
          renderMobileKbPage(true);
          haptic(4);
          return;
        }
        var drow = t.closest('[data-kb-doc]');
        if (drow) { mKbOpenDocFromPage(drow.dataset.kbDoc, mKbCurrent(st).id); return; }
      });
    }
    // 知识库栏 / 切换浮层：手机端接管交互，切换知识库后停留在知识库内查看列表，不自动打开文档
    document.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      var side = t.closest('.sidebar'); if (!side) return;
      var homeBtn = t.closest('#kbBarHome');
      if (homeBtn) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        var st = mKbState(); if (!st) return;
        haptic(6);
        if (st.kbScopeAll) mKbOpenHub(); else mKbEnterHome(mKbCurrent(st).id);
        return;
      }
      var item = t.closest('.kb-sw-item');
      if (item) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        haptic(6); mKbSetScope(item.dataset.kb);
        return;
      }
      var foot = t.closest('#kbSwitchPop [data-sw-act]');
      if (foot && foot.dataset.swAct === 'all') {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        haptic(6); mKbOpenHub();
        return;
      }
      // 侧栏知识库分组（与工作区一致的折叠样式）
      var kbHd = t.closest('.m-kb-group .nav-group-hd');
      if (kbHd) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        var grp = kbHd.closest('.m-kb-group');
        var next = !(grp && grp.classList.contains('collapsed'));
        try { localStorage.setItem('m_kb_nav_collapsed', next ? '1' : '0'); } catch (er) { }
        if (grp) grp.classList.toggle('collapsed', next);
        var tg = kbHd.querySelector('.ng-toggle');
        if (tg) tg.setAttribute('aria-label', next ? '展开栏目' : '收起栏目');
        renderMobileKbNav(true);
        haptic(4);
        return;
      }
      var kbBtn = t.closest('.m-kb-nav-item');
      if (kbBtn) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        var kid = kbBtn.dataset.mkbScope;
        if (kid) { haptic(6); mKbSetScope(kid); }
        return;
      }
      var kbAct = t.closest('.m-kb-nav-act');
      if (kbAct) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        var act = kbAct.dataset.mkbAct;
        if (act === 'hub') { haptic(6); mKbOpenHub(); return; }
        if (act === 'new') {
          haptic(6); closeDrawer();
          setTimeout(function () { safe(function () { if (typeof newKbModal === 'function') newKbModal(); }); }, 80);
          return;
        }
      }
    }, true);
    /* 侧栏「知识库」分组：不占顶部旧栏，和「工作区」保持相同的分组折叠样式 */
    function mKbNavCollapsed() { try { return localStorage.getItem('m_kb_nav_collapsed') === '1'; } catch (e) { return false; } }
    var KB_NAV_BOOK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H19v15H5.5A1.5 1.5 0 0 0 4 20.5z"/><path d="M8 8h6M8 11.5h4"/></svg>';
    function renderMobileKbNav(force) {
      var st = mKbState(); if (!st) return;
      var sbNav = $('.sidebar .sb-nav'); if (!sbNav) return;
      var grp = sbNav.querySelector('.m-kb-group');
      if (!grp) {
        grp = document.createElement('div');
        grp.className = 'nav-group m-kb-group';
        grp.dataset.group = 'kb';
        var first = sbNav.querySelector('.nav-group');
        sbNav.insertBefore(grp, first || sbNav.firstChild);
      }
      var collapsed = mKbNavCollapsed();
      grp.classList.toggle('collapsed', collapsed);
      var kbs = mKbList(st);
      var hubActive = !!(st.kbScopeAll || st.kbPage === 'hub');
      var rows = kbs.map(function (kb) {
        var active = !hubActive && String(st.activeKbId || 'kb_personal') === String(kb.id);
        var cnt = mKbDocs(st, kb.id).length;
        return '<button type="button" class="nav-item m-kb-nav-item' + (active ? ' active' : '') + '" data-mkb-scope="' + esc(kb.id) + '">' +
          '<span class="m-kb-nav-ic">' + KB_NAV_BOOK + '</span>' +
          '<span class="m-kb-nav-name">' + esc(kb.name || '未命名知识库') + '</span>' +
          '<span class="m-kb-nav-count">' + cnt + '</span></button>';
      }).join('');
      var sig = [collapsed ? '1' : '0', hubActive ? '1' : '0', rows].join('|');
      if (!force && grp.__mKbSig === sig) return;
      grp.__mKbSig = sig;
      grp.innerHTML =
        '<div class="nav-group-hd"><span class="ng-arrow"></span>知识库' +
          '<button type="button" class="ng-toggle" aria-label="' + (collapsed ? '展开栏目' : '收起栏目') + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button></div>' +
        '<div class="nav-group-body">' +
          '<div class="m-kb-nav-list">' + rows + '</div>' +
          '<div class="m-kb-nav-actions">' +
            '<button type="button" class="m-kb-nav-act" data-mkb-act="new"><span class="m-kb-nav-act-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span>新建知识库</button>' +
            '<button type="button" class="m-kb-nav-act' + (hubActive ? ' active' : '') + '" data-mkb-act="hub"><span class="m-kb-nav-act-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="6.2" height="6.2" rx="1.4"/><rect x="13.8" y="4" width="6.2" height="6.2" rx="1.4"/><rect x="4" y="13.8" width="6.2" height="6.2" rx="1.4"/><rect x="13.8" y="13.8" width="6.2" height="6.2" rx="1.4"/></svg></span>全部知识库</button>' +
          '</div>' +
        '</div>';
    }
    // 原生侧栏重绘（新建文件夹 / 知识库改名 / 删除等）后，同步刷新手机知识库页与知识库分组
    (function wrapKbRenderSidebar() {
      if (typeof window.renderSidebar !== 'function' || window.renderSidebar.__mKbWrapped) return;
      var orig = window.renderSidebar;
      var wrapped = function () {
        var r = orig.apply(this, arguments);
        try { renderMobileKbNav(); } catch (e0) { }
        try { if (mKbViewActive()) mKbRefreshSoon(); } catch (e) { }
        return r;
      };
      wrapped.__mKbWrapped = true;
      window.renderSidebar = wrapped;
    })();
    // 新建知识库（弹窗确认）后，手机端直接进入新知识库的「使用说明」阅读页
    (function wrapKbEnterKb() {
      if (typeof window.enterKb !== 'function' || window.enterKb.__mKbWrapped) return;
      var orig = window.enterKb;
      var wrapped = function (kbId, opts) {
        var r = orig.apply(this, arguments);
        try {
          var st = mKbState();
          var aid = (typeof activeDocId !== 'undefined') ? activeDocId : '';
          if (st && st.kbPage === 'doc' && aid && opts && opts.docId && String(aid) === String(opts.docId)) {
            mDocKbOrigin = null; mDocOpen = true; mEditNext = false; mReturnView = null;
            closeDrawer(); updateChrome();
          } else if (st && mKbViewActive()) { mKbRefreshSoon(); }
        } catch (e) { }
        return r;
      };
      wrapped.__mKbWrapped = true;
      window.enterKb = wrapped;
    })();
    // 关闭弹窗（编辑知识库等）后刷新知识库页
    (function watchKbModalClose() {
      var mm = $('#modalMask');
      if (!mm || mm.__mKbObs || !window.MutationObserver) return;
      mm.__mKbObs = true;
      new MutationObserver(function () {
        if (!mm.classList.contains('show') && mKbViewActive()) mKbRefreshSoon();
      }).observe(mm, { attributes: true, attributeFilter: ['class'] });
    })();

    /* ---------- 抽屉 / 大纲 ---------- */
    function openDrawer() { root.classList.add('m-drawer-open'); root.classList.remove('m-drawer-dragging'); root.style.removeProperty('--m-drawer-x'); root.style.removeProperty('--m-drawer-scrim'); haptic(8); }
    function closeDrawer() { root.classList.remove('m-drawer-open', 'm-drawer-dragging'); root.style.removeProperty('--m-drawer-x'); root.style.removeProperty('--m-drawer-scrim'); }
    window.__mOpenDrawer = function () {
      if (root.classList.contains('m-drawer-open')) return true;
      openDrawer();
      return true;
    };
    window.__mCloseDrawer = closeDrawer;
    // 抽屉里打开设置/重命名等模态层时，自动收起抽屉，避免返回键和层级冲突
    var modalForDrawer = $('#modalMask');
    if (modalForDrawer && window.MutationObserver) {
      new MutationObserver(function () {
        if (root.classList.contains('m-drawer-open') && modalForDrawer.classList.contains('show')) closeDrawer();
      }).observe(modalForDrawer, { attributes: true, attributeFilter: ['class'] });
    }
    function closeOutline() {
      var o = $('#outline');
      if (o) o.classList.remove('show', 'peek');
      var m = $('.main'); if (m) m.classList.remove('outline-open');
      var b = $('#btnOutline'); if (b) b.classList.remove('on');
      var p = $('#outlinePin'); if (p) p.classList.remove('on');
      root.classList.remove('m-outline-open');
      var st = stateRef();
      if (st && st.settings) { st.settings.outlinePinned = false; st.settings.outlineOpen = false; }
    }
    var outlineEl = $('#outline');
    if (outlineEl) {
      // 移动端：隐藏图钉，追加显式关闭按钮
      var oTitle = outlineEl.querySelector('.o-title');
      if (oTitle && !oTitle.querySelector('.m-outline-close')) {
        var oClose = document.createElement('button');
        oClose.type = 'button'; oClose.className = 'm-outline-close'; oClose.setAttribute('aria-label', '关闭大纲'); oClose.title = '关闭';
        oClose.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        oClose.addEventListener('click', function () { closeOutline(); });
        oTitle.appendChild(oClose);
      }
      new MutationObserver(function () {
        var open = outlineEl.classList.contains('show') && !outlineEl.classList.contains('peek');
        root.classList.toggle('m-outline-open', open);
      }).observe(outlineEl, { attributes: true, attributeFilter: ['class'] });
    }
    if (outlineEl && outlineEl.classList.contains('show')) closeOutline();

    /* ---------- 右侧标签面板：全部标签 + 对应文档数量 ---------- */
    function closeMobileTagPanel() {
      if (typeof window.closeTagPanel === 'function') {
        try { window.closeTagPanel(); } catch (e) { }
      } else {
        var p0 = $('#tagPanel'); if (p0) p0.classList.remove('show');
        var m0 = $('.main'); if (m0) m0.classList.remove('tag-panel-open');
      }
      root.classList.remove('m-tag-panel-open');
    }
    function openMobileTagPanel() {
      if (typeof window.openTagPanel === 'function') {
        try { window.openTagPanel(); return; } catch (e) { }
      }
      var p1 = $('#tagPanel'); if (p1) p1.classList.add('show');
      root.classList.add('m-tag-panel-open');
    }
    var tagPanelEl = $('#tagPanel');
    if (tagPanelEl) {
      var tagPanelWasOpen = tagPanelEl.classList.contains('show');
      if (tagPanelWasOpen) root.classList.add('m-tag-panel-open');
      new MutationObserver(function () {
        var open = tagPanelEl.classList.contains('show');
        root.classList.toggle('m-tag-panel-open', open);
        if (tagPanelWasOpen && !open) {
          safe(function () { updateChrome(); });
          safe(function () { if (mScreen === 'notes') renderNotesHome(true); });
        }
        tagPanelWasOpen = open;
      }).observe(tagPanelEl, { attributes: true, attributeFilter: ['class'] });
      var tagPanelListEl = $('#tagPanelList');
      if (tagPanelListEl && !tagPanelListEl.__mTagTap) {
        tagPanelListEl.__mTagTap = true;
        // 捕获阶段接管点击，避免桌面端 onclick 先执行后又在移动端重复刷新
        tagPanelListEl.addEventListener('click', function (e) {
          var it = e.target && e.target.closest ? e.target.closest('[data-tag-panel]') : null;
          if (!it) return;
          e.preventDefault(); e.stopPropagation();
          var stTag = stateRef(); if (!stTag) return;
          var tg = it.getAttribute('data-tag-panel') || '';
          stTag.tagFilter = stTag.tagFilter === tg ? '' : tg;
          stTag.view = stTag.tagFilter ? 'tags' : 'all';
          safe(function () { renderSidebar(); });
          safe(function () { if (mScreen === 'notes') renderNotesHome(true); });
          safe(function () { updateChrome(); });
          closeMobileTagPanel();
          haptic(5);
        }, true);
      }
    }

    /* ---------- 文档操作面板 ---------- */
    function closeSheet() {
      var s = $('#mSheet'); if (s) s.remove();
      var f = $('#mFabSheet'); if (f) f.remove();
    }
    function openSheetShell(id, html) {
      closeSheet();
      document.body.insertAdjacentHTML('beforeend',
        '<div class="m-sheet-mask" id="' + id + '"><div class="m-sheet" role="dialog" aria-modal="true">' +
        '<div class="m-sheet-handle"></div>' + html + '</div></div>');
      var mask = $('#' + id);
      mask.addEventListener('click', function (e) {
        if (e.target === mask || e.target.closest('[data-close]')) { closeSheet(); return true; }
        return false;
      });
      return mask;
    }
    function openDocSheet() {
      var doc = activeDocObj();
      var starOn = false;
      try { starOn = $('#btnStar').classList.contains('on'); } catch (e) { }
      var words = 0;
      try {
        var ed = $('#editor');
        var txt = ed ? (ed.innerText || ed.textContent || '') : String((doc && doc.content) || '').replace(/<[^>]+>/g, ' ');
        words = String(txt || '').replace(/\s+/g, '').length;
      } catch (e) { }
      var stat = words > 0 ? (words + ' 字 · 阅读约 ' + Math.max(1, Math.ceil(words / 400)) + ' 分钟') : '空白文档';
      var ico = {
        star: '<svg viewBox="0 0 24 24"><path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/></svg>',
        export: '<svg viewBox="0 0 24 24"><path d="M12 4v11M8 11l4 4 4-4M5 19.5h14"/></svg>',
        outline: '<svg viewBox="0 0 24 24"><path d="M4 6h10M4 12h16M4 18h13"/></svg>',
        history: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 109-9 9 9 0 00-7.5 4"/><path d="M3 4v4h4"/><path d="M12 8v4l3 2"/></svg>',
        rename: '<svg viewBox="0 0 24 24"><path d="M4 20h4.2L19 9.2 14.8 5 4 15.8z"/><path d="M13 6.8l4.2 4.2"/></svg>',
        move: '<svg viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>',
        copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
        trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4.8h6V7M6.5 7l.9 12.2h9.2L17.5 7"/><path d="M10 11v5M14 11v5"/></svg>'
      };
      var html =
        '<div class="m-sheet-head m-doc-sheet-stat"><span>' + esc(stat) + '</span></div>' +
        '<div class="m-doc-sheet-cards">' +
          '<button type="button" class="m-doc-sheet-card' + (starOn ? ' on' : '') + '" data-sheet-act="star">' +
            '<span class="ic">' + ico.star + '</span><span>' + (starOn ? '取消收藏' : '收藏') + '</span></button>' +
          '<button type="button" class="m-doc-sheet-card" data-sheet-act="export">' +
            '<span class="ic">' + ico.export + '</span><span>导出 Markdown</span></button>' +
          '<button type="button" class="m-doc-sheet-card" data-sheet-act="outline">' +
            '<span class="ic">' + ico.outline + '</span><span>文档大纲</span></button>' +
        '</div>' +
        '<div class="m-doc-sheet-group">' +
          '<button type="button" class="m-doc-sheet-item" data-sheet-act="history"><span class="m-si-ico">' + ico.history + '</span><span>历史版本</span></button>' +
          '<button type="button" class="m-doc-sheet-item" data-sheet-act="rename"><span class="m-si-ico">' + ico.rename + '</span><span>重命名</span></button>' +
          '<button type="button" class="m-doc-sheet-item" data-sheet-act="move"><span class="m-si-ico">' + ico.move + '</span><span>移动到…</span></button>' +
          '<button type="button" class="m-doc-sheet-item" data-sheet-act="copy"><span class="m-si-ico">' + ico.copy + '</span><span>复制一份</span></button>' +
          '<button type="button" class="m-doc-sheet-item danger" data-sheet-act="delete"><span class="m-si-ico">' + ico.trash + '</span><span>删除（移入回收站）</span></button>' +
        '</div>' +
        '<button type="button" class="m-sheet-cancel" data-close>取消</button>';
      var mask = openSheetShell('mSheet', html);
      var sheet = mask.querySelector('.m-sheet');
      if (sheet) sheet.classList.add('m-sheet-doc');
      mask.addEventListener('click', function (e) {
        var b = e.target.closest('[data-sheet-act]');
        if (!b) return;
        var act = b.dataset.sheetAct;
        closeSheet();
        setTimeout(function () {
          if (act === 'star') { var x = $('#btnStar'); if (x) x.click(); return; }
          if (act === 'export') { try { if (typeof exportMarkdown === 'function') exportMarkdown(); } catch (err) { } return; }
          if (act === 'outline') { var x1 = $('#btnOutline'); if (x1) x1.click(); return; }
          if (act === 'history') { var x2 = $('#btnHistory'); if (x2) x2.click(); return; }
          var cur = activeDocObj();
          if (!cur) return;
          if (act === 'rename') {
            safe(function () {
              askText({ title: '重命名文档', value: cur.title || '', ok: '保存' }).then(function (v) {
                if (v === null || !String(v).trim()) return;
                cur.title = String(v).trim();
                cur.updated = Date.now();
                try { if ((cur.mode === 'mindnote' || cur.mode === 'board') && typeof syncStudioTitle === 'function') syncStudioTitle(cur); } catch (err) { }
                try { if (typeof titleSaveTimer !== 'undefined' && titleSaveTimer) { clearTimeout(titleSaveTimer); titleSaveTimer = null; } } catch (err) { }
                var ti = $('#docTitle'); if (ti) ti.value = cur.title;
                persist();
                try { renderCrumbs(); } catch (err) { }
                try {
                  // 只更新标题相关节点，不在改名后整棵重建侧边栏（减少大列表重绘与内存抖动）
                  var row = document.querySelector('.doc-item[data-id="' + cur.id + '"] .dtitle');
                  if (row) row.textContent = cur.title || '无标题文档';
                  var stamp = $('#docMeta .meta-info-row span');
                  if (stamp && typeof fmtTime === 'function') stamp.textContent = '更新于 ' + fmtTime(cur.updated);
                  updateChrome();
                } catch (err) { }
              });
            });
          } else if (act === 'move') {
            safe(function () {
              var fromKb = (typeof docKbId === 'function') ? docKbId(cur) : (cur.kbId || 'kb_personal');
              pickFolder(cur.folderId || null, { kbId: fromKb }).then(function (res) {
                if (!res) return;
                var targetFid = res.folderId || null;
                if ((res.kbId || fromKb) === fromKb && targetFid === (cur.folderId || null)) return;
                cur.kbId = res.kbId || fromKb;
                cur.folderId = targetFid;
                if (cur.id === activeDocId && !state.kbScopeAll) { state.activeKbId = cur.kbId; state.kbPage = 'doc'; }
                if (targetFid) state.openFolders[targetFid] = true;
                persist(); renderSidebar(); renderCrumbs();
                var kbName = '';
                try { var kb = kbById(cur.kbId); kbName = kb ? kb.name : ''; } catch (e2) { }
                var fName = '';
                if (targetFid) { try { fName = folderName(targetFid); } catch (e3) { } }
                try { toast('已移动到「' + (kbName || '知识库') + ' / ' + (fName || '根目录') + '」'); } catch (e4) { }
              });
            });
          } else if (act === 'copy') {
            safe(function () {
              var c = Object.assign({}, copySource(cur), { id: uid('d'), title: (cur.title || '无标题') + ' 副本', created: Date.now(), updated: Date.now() });
              state.docs.unshift(c); persist(); openDoc(c.id, { force: true });
            });
          } else if (act === 'delete') {
            safe(function () { deleteDoc(cur.id); });
          }
        }, 40);
      });
    }

    /* ---------- 电脑 → 手机同步（扫二维码 / Wi-Fi 拉取 / 备份文件导入） ---------- */
    var mSyncSnapshot = null;
    var mSyncMode = 'replace';
    var mSyncSource = '';
    var mSyncImages = false;
    var mSyncParsed = null;
    var mSyncBusy = false;
    var mQrStream = null;
    var mQrScanTimer = null;
    var mQrScanCanvas = null;
    var mQrScanning = false;
    var mQrLastDecode = 0;
    var mNativeScanPending = false;

    function fmtSyncTime(v) {
      if (!v) return '未知时间';
      var d = new Date(typeof v === 'number' ? v : (String(v).length <= 10 ? Number(v) * 1000 : v));
      if (isNaN(d.getTime())) return String(v);
      var pad = function (n) { return String(n).padStart(2, '0'); };
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
    function normalizeSyncAddr(raw) {
      var s = String(raw || '').trim();
      if (!s) return '';
      if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
      var m = s.match(/^(https?:\/\/)?([^\/]+)(.*)$/i);
      if (m && m[2] && !/:\d+$/.test(m[2])) s = (m[1] || 'http://') + m[2] + ':8787' + (m[3] || '');
      return s.replace(/\/+$/, '');
    }
    /* 解析手动地址或二维码内容：支持 http://host:port/sync?token=xxx、http://host:port、备份 .json 地址 */
    function parseSyncTarget(raw) {
      var s = String(raw || '').trim();
      if (!s) return null;
      if (/\.json(\?|$)/i.test(s)) {
        var direct = /^https?:\/\//i.test(s) ? s : normalizeSyncAddr(s);
        return { directUrl: direct, base: '', token: '', raw: s };
      }
      if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
      var m = s.match(/^(https?:\/\/[^\/?#]+)([^?#]*)(\?[^#]*)?/i);
      if (!m) return null;
      var base = m[1];
      if (!/:\d+$/.test(base.replace(/^https?:\/\//i, ''))) base += ':8787';
      var token = '';
      var qm = (m[3] || '').match(/[?&]token=([^&]*)/);
      if (qm && qm[1]) { try { token = decodeURIComponent(qm[1]); } catch (e) { token = qm[1]; } }
      return { directUrl: '', base: base.replace(/\/+$/, ''), token: token, raw: s };
    }
    function validateSyncSnapshot(json) {
      if (!json || typeof json !== 'object') return null;
      var data = json.data || json;
      if (!data || !Array.isArray(data.docs)) return null;
      return { state: data, exportedAt: json.exportedAt || data.exportedAt || null, docs: data.docs.filter(function (d) { return d && !d.deleted; }).length, allDocs: data.docs.length, events: (data.events || []).length };
    }
    function setSyncStatus(text, cls) {
      try {
        var ui = window.MobileSyncUI;
        if (ui && typeof ui.isOpen === 'function' && ui.isOpen() && typeof ui.setStatus === 'function') ui.setStatus(text, cls);
      } catch (e) { }
      var el = $('#mSyncStatus');
      if (!el) return;
      el.hidden = !text;
      el.textContent = text || '';
      el.className = 'm-sync-status' + (cls ? ' ' + cls : '');
    }
    function buildSnapshotUrl(target, images) {
      if (target.directUrl) return target.directUrl;
      var qs = [];
      if (target.token) qs.push('token=' + encodeURIComponent(target.token));
      qs.push('images=' + (images ? '1' : '0'));
      return target.base + '/api/snapshot?' + qs.join('&');
    }
    function syncAddrLabel(target) {
      if (!target) return '';
      if (target.directUrl) return target.directUrl;
      return target.base || '';
    }
    function friendlySyncError(err, images, target) {
      var addr = syncAddrLabel(target);
      var myIp = '';
      try {
        var b = bridge();
        if (b && typeof b.getLocalIpv4 === 'function') myIp = String(b.getLocalIpv4() || '');
      } catch (e) { }
      var at = addr ? ('（' + addr + (myIp ? '，本机 ' + myIp : '') + '）') : (myIp ? '（本机 ' + myIp + '）' : '');
      if (!err) return '连接失败' + at;
      if (err.name === 'AbortError') {
        var head = images ? '下载超时' : '连接超时';
        return head + at + '：请确认手机与电脑连接的是同一个 Wi-Fi（不是移动数据或访客网络），并保持电脑端同步二维码显示';
      }
      var msg = err.message ? String(err.message) : '无法连接';
      if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) msg = '无法连接电脑' + at + '，请检查手机和电脑是否连接同一个 Wi-Fi，以及电脑端同步二维码是否仍在显示';
      return msg;
    }
    /* ---------- Android 17+ 本地网络权限：进入电脑同步页 / 点扫一扫前触发系统授权 ---------- */
    var mLocalNetPrevState = '';
    var mScanAfterLocalNet = false;
    var mLocalNetSkipPageAuto = false;
    function localNetApi() {
      var b = bridge();
      return b && typeof b.getLocalNetworkPermissionState === 'function' ? b : null;
    }
    function readLocalNetState() {
      var api = localNetApi();
      if (!api) return 'granted';
      try { return String(api.getLocalNetworkPermissionState() || 'granted'); } catch (e) { return 'granted'; }
    }
    function renderLocalNetBanner(state) {
      var card = $('#mSyncPermCard');
      if (!card) return;
      card.hidden = state !== 'denied';
    }
    function onLocalNetPermissionResult(state) {
      state = state === 'granted' ? 'granted' : 'denied';
      var was = mLocalNetPrevState;
      mLocalNetPrevState = state;
      renderLocalNetBanner(state);
      if (state === 'granted') {
        if (was === 'denied') toast('本地网络权限已开启');
        if (mScanAfterLocalNet) {
          mScanAfterLocalNet = false;
          openQrScanFlow();
        }
      } else {
        mScanAfterLocalNet = false;
        setSyncStatus('本地网络权限未开启：请点击上方「允许访问」重新授权，或到系统设置中开启', 'err');
      }
    }
    window.__mLocalNetworkPermissionResult = onLocalNetPermissionResult;
    function requestLocalNetPermission() {
      var api = localNetApi();
      if (!api) { onLocalNetPermissionResult('granted'); return; }
      var state = readLocalNetState();
      if (state !== 'denied') { onLocalNetPermissionResult(state); return; }
      renderLocalNetBanner('denied');
      setSyncStatus('需要「本地网络」权限才能连接电脑，请在系统弹窗中允许', 'busy');
      try { api.ensureLocalNetworkPermission(); } catch (e) { onLocalNetPermissionResult('denied'); }
    }
    function ensureLocalNetOnSyncPage() {
      var api = localNetApi();
      if (!api) return;
      var state = readLocalNetState();
      mLocalNetPrevState = state;
      renderLocalNetBanner(state);
      if (state === 'denied') {
        setSyncStatus('需要「本地网络」权限，请在系统弹窗中允许', 'busy');
        try { api.ensureLocalNetworkPermission(); } catch (e) { onLocalNetPermissionResult('denied'); }
      }
    }
    function fetchSyncSnapshot(target, images, timeoutMs, cb) {
      var ctrl = null, timer = null;
      try {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { } }, timeoutMs || (images ? 120000 : 45000));
      } catch (e) { }
      fetch(buildSnapshotUrl(target, images), { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined }).then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) {
          return res.text().then(function (t) {
            var msg = res.status === 404 ? (t || '电脑端还没有加载备份文件') : (res.status === 403 || res.status === 401 ? '同步码已失效，请在电脑端重新生成二维码' : ('连接失败（' + res.status + '）'));
            throw new Error(msg);
          });
        }
        return res.json();
      }).then(function (json) {
        var snap = validateSyncSnapshot(json);
        if (!snap) throw new Error('电脑返回的数据不是云猫笔记备份');
        cb(null, snap);
      }).catch(function (err) {
        if (timer) clearTimeout(timer);
        cb(err);
      });
    }
    /* ---------- 图片开关：关闭时从电脑快照里移除图片 ---------- */
    function stripImagesFromHtml(html) {
      if (typeof html !== 'string' || html.indexOf('<') < 0) return html;
      if (!/<\s*(figure|img)\b/i.test(html)) return html;
      try {
        var doc = new DOMParser().parseFromString('<div id="__syncRoot">' + html + '</div>', 'text/html');
        var rootEl = doc.getElementById('__syncRoot');
        if (!rootEl) return html;
        Array.prototype.slice.call(rootEl.querySelectorAll('figure')).forEach(function (fig) {
          if (fig.querySelector('img')) fig.remove();
        });
        Array.prototype.slice.call(rootEl.querySelectorAll('img')).forEach(function (img) { img.remove(); });
        return rootEl.innerHTML;
      } catch (e) {
        return html.replace(/<figure\b[\s\S]*?<\/figure>/gi, '').replace(/<img\b[^>]*>/gi, '');
      }
    }
    function stripImagesFromValue(v) {
      if (typeof v === 'string') {
        if (/^data:image\//i.test(v)) return '';
        if (v.indexOf('<') >= 0 && /<\s*(figure|img)\b/i.test(v)) return stripImagesFromHtml(v);
        return v;
      }
      if (Array.isArray(v)) {
        for (var i = 0; i < v.length; i++) v[i] = stripImagesFromValue(v[i]);
        return v;
      }
      if (v && typeof v === 'object') {
        for (var k in v) { if (Object.prototype.hasOwnProperty.call(v, k)) v[k] = stripImagesFromValue(v[k]); }
        return v;
      }
      return v;
    }
    /* ---------- 合并辅助：按 id 合并数组，同一项保留较新的一份 ---------- */
    function itemTime(x) {
      if (!x || typeof x !== 'object') return 0;
      return Number(x.updatedAt || x.updated || x.modifiedAt || x.createdAt || x.created || x.ts || 0) || 0;
    }
    function mergeById(pcList, mobileList) {
      var out = (Array.isArray(mobileList) ? mobileList : []).slice();
      var idx = {};
      out.forEach(function (x, i) { if (x && x.id != null) idx[String(x.id)] = i; });
      (Array.isArray(pcList) ? pcList : []).forEach(function (x) {
        if (!x) return;
        var key = x.id != null ? String(x.id) : '';
        if (key && idx[key] != null) {
          var cur = out[idx[key]];
          if (itemTime(x) >= itemTime(cur)) out[idx[key]] = x;
        } else {
          out.push(x);
          if (key) idx[key] = out.length - 1;
        }
      });
      return out;
    }
    function mergeModulePayload(pc, mob, listKeys) {
      if (!pc) return mob;
      if (!mob) return JSON.parse(JSON.stringify(pc));
      var out = JSON.parse(JSON.stringify(pc));
      listKeys.forEach(function (k) {
        if (Array.isArray(pc[k]) || Array.isArray(mob[k])) out[k] = mergeById(pc[k] || [], mob[k] || []);
      });
      return out;
    }
    function mergePortableState(pc, mobile) {
      var st = pc;
      st.docs = mergeById(st.docs || [], mobile.docs || []);
      // 笔记合并后补回手机端独有的历史版本
      if (Array.isArray(mobile.revisions) || Array.isArray(st.revisions)) st.revisions = mergeById(st.revisions || [], mobile.revisions || []);
      st.folders = Array.isArray(st.folders) ? st.folders : [];
      var fids = {};
      st.folders.forEach(function (f) { if (f && f.id) fids[f.id] = 1; });
      (mobile.folders || []).forEach(function (f) { if (f && f.id && !fids[f.id]) st.folders.push(f); });
      st.events = mergeById(st.events || [], mobile.events || []);
      ['memoData', 'todoData', 'projectsData'].forEach(function (k) {
        if (pc[k] || mobile[k]) {
          var keys = k === 'memoData' ? ['memos'] : (k === 'todoData' ? ['workspaces', 'stages', 'lists', 'tasks', 'trash'] : ['projects']);
          st[k] = mergeModulePayload(pc[k], mobile[k], keys);
        }
      });
      if (Array.isArray(pc.people) || Array.isArray(mobile.people)) {
        st.people = Array.isArray(pc.people) ? pc.people.slice() : [];
        (mobile.people || []).forEach(function (n) { if (n && st.people.indexOf(n) < 0) st.people.push(n); });
      }
      if (pc.peopleInfo || mobile.peopleInfo) {
        st.peopleInfo = Object.assign({}, mobile.peopleInfo || {}, pc.peopleInfo || {});
      }
      return st;
    }

    function showSyncPage() {
      try {
        var ui = window.MobileSyncUI;
        if (ui && typeof ui.open === 'function') { ui.open(); return; }
      } catch (e) { }
      var pg = $('#mSyncPage');
      if (!pg) return;
      pg.hidden = false;
      root.classList.add('m-sync-open');
      var addrI = $('#mSyncAddr');
      if (addrI && !addrI.value) addrI.value = localStorage.getItem('m_sync_addr') || '';
      var lastEl = $('#mSyncLast');
      if (lastEl) {
        var last = null;
        try { last = JSON.parse(localStorage.getItem('m_last_sync') || 'null'); } catch (e) { }
        lastEl.textContent = last ? (fmtSyncTime(last.at) + ' · ' + (last.docs || 0) + ' 篇笔记' + (last.images === false ? ' · 未同步图片' : '')) : '尚未同步';
      }
      var sc = $('#mSyncScroll'); if (sc) sc.scrollTop = 0;
      setTimeout(function () {
        if (!$('#mSyncPage') || $('#mSyncPage').hidden) return;
        if (mLocalNetSkipPageAuto) { mLocalNetSkipPageAuto = false; return; }
        ensureLocalNetOnSyncPage();
      }, 160);
      haptic(6);
    }
    function hideSyncPage() {
      var pg = $('#mSyncPage');
      if (pg) pg.hidden = true;
      root.classList.remove('m-sync-open');
    }
    function renderSyncPreview(snap, source, target) {
      var box = $('#mSyncPreview');
      if (!box) return;
      mSyncSnapshot = snap;
      mSyncSource = source || '';
      mSyncParsed = target || mSyncParsed || null;
      mSyncMode = 'replace';
      mSyncImages = false;
      var srcLabel = source === 'qr' ? '已扫描电脑同步二维码' : (source === 'wifi' ? '已连接电脑' : '已读取备份文件');
      var fromText = target && target.base ? ' · 地址 ' + String(target.base).replace(/^https?:\/\//i, '') : '';
      box.hidden = false;
      box.innerHTML =
        '<div class="m-sync-info">' +
          '<span class="m-sync-ok"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' +
          '<div><b>' + srcLabel + '</b><span>' + fmtSyncTime(snap.exportedAt) + ' 数据时间 · ' + snap.docs + ' 篇笔记 · ' + snap.events + ' 条日程' + fromText + '</span></div>' +
        '</div>' +
        '<div class="m-sync-modes" id="mSyncModes">' +
          '<label class="m-sync-mode on" data-sync-mode="replace"><input type="radio" name="mSyncMode" value="replace" checked>' +
            '<span><b>覆盖手机端</b><em>用电脑端数据整体替换手机端的笔记、日程、小记、待办、项目、联系人与设置</em></span></label>' +
          '<label class="m-sync-mode" data-sync-mode="merge"><input type="radio" name="mSyncMode" value="merge">' +
            '<span><b>与手机端数据合并</b><em>保留手机端独有的笔记、日程、小记、待办、项目与联系人；相同笔记以较新一份为准，设置以电脑端为准</em></span></label>' +
        '</div>' +
        '<label class="m-sync-images" for="mSyncImagesChk" id="mSyncImagesRow">' +
          '<input type="checkbox" id="mSyncImagesChk">' +
          '<span><b>同步图片</b><em>把电脑端笔记里的图片一并同步到手机；取消勾选则跳过图片，数据更小、同步更快</em></span>' +
        '</label>' +
        '<div class="m-sync-confirm" id="mSyncConfirmBox" hidden>' +
          '<p id="mSyncConfirmText"></p>' +
          '<div class="m-sync-confirm-acts"><button type="button" id="mSyncConfirmCancel">取消</button><button type="button" id="mSyncConfirmOk">确认同步</button></div>' +
        '</div>' +
        '<button type="button" class="m-sync-apply" id="mSyncApplyBtn">同步到手机</button>';
      $$('#mSyncModes .m-sync-mode', box).forEach(function (lb) {
        lb.addEventListener('click', function () {
          mSyncMode = lb.dataset.syncMode || 'replace';
          $$('#mSyncModes .m-sync-mode', box).forEach(function (x) { x.classList.toggle('on', x === lb); });
          var r = lb.querySelector('input'); if (r) r.checked = true;
          var cf = $('#mSyncConfirmBox'); if (cf) cf.hidden = true;
          haptic(4);
        });
      });
      var imgChk = $('#mSyncImagesChk', box);
      if (imgChk) {
        imgChk.checked = false;
        imgChk.addEventListener('change', function () {
          mSyncImages = !!imgChk.checked;
          var row = $('#mSyncImagesRow', box); if (row) row.classList.toggle('on', mSyncImages);
          var cf = $('#mSyncConfirmBox'); if (cf) cf.hidden = true;
          haptic(4);
        });
      }
      var applyBtn = $('#mSyncApplyBtn', box);
      if (applyBtn) applyBtn.onclick = function () {
        var cur = stateRef() || {};
        var curCount = (cur.docs || []).filter(function (d) { return d && !d.deleted; }).length;
        var cf = $('#mSyncConfirmBox'); if (!cf) return;
        var txt = $('#mSyncConfirmText');
        var imgText = mSyncImages ? '将同时同步电脑端笔记里的图片。' : '不会同步电脑端图片（图片会被跳过，可减少流量占用）。';
        if (txt) txt.textContent = mSyncMode === 'replace'
          ? '将用电脑端的 ' + snap.docs + ' 篇笔记覆盖手机端现有的 ' + curCount + ' 篇笔记，手机端日程、小记、待办、项目、联系人与设置也会替换为电脑端数据。' + imgText
          : '保留手机端独有的内容，与电脑端相同的笔记、日程、小记、待办、项目等按较新一份合并；设置以电脑端为准。' + imgText;
        cf.hidden = false;
        cf.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };
      var cancelC = $('#mSyncConfirmCancel');
      if (cancelC) cancelC.onclick = function () { var cf = $('#mSyncConfirmBox'); if (cf) cf.hidden = true; };
      var okC = $('#mSyncConfirmOk');
      if (okC) okC.onclick = function () { startApplySync(); };
    }
    async function startApplySync() {
      if (mSyncBusy || !mSyncSnapshot) return;
      var snap = mSyncSnapshot;
      var cf = $('#mSyncConfirmBox'); if (cf) cf.hidden = true;
      mSyncBusy = true;
      var btn = $('#mSyncApplyBtn');
      if (btn) { btn.disabled = true; btn.textContent = '正在同步…'; }
      try {
        var finalSnap = snap;
        var needRefetch = mSyncImages && mSyncSource !== 'file' && mSyncParsed && !mSyncParsed.directUrl;
        if (needRefetch) {
          setSyncStatus('正在从电脑下载完整数据和图片…（数据较多时请稍候）', 'busy');
          finalSnap = await new Promise(function (resolve, reject) {
            fetchSyncSnapshot(mSyncParsed, true, 120000, function (err, s) {
              if (err) reject(err); else resolve(s);
            });
          });
        }
        var ok = await applySyncSnapshot(finalSnap, mSyncMode, mSyncImages);
        if (!ok) {
          if (btn) { btn.disabled = false; btn.textContent = '同步到手机'; }
        }
      } catch (err) {
        var msg = friendlySyncError(err, true, mSyncParsed);
        setSyncStatus(msg, 'err');
        toast('同步失败：' + msg);
        if (btn) { btn.disabled = false; btn.textContent = '同步到手机'; }
      } finally {
        mSyncBusy = false;
      }
    }
    /* 同步完成后把新数据重新灌入已加载的小记/待办/项目 iframe，避免子模块停留在旧内存数据 */
    function refreshSyncedFrames() {
      mMediaIndexLoaded = false;
      var st = stateRef();
      if (!st) return;
      try {
        var mf = $('#notesPane iframe');
        var mw = mf && mf.contentWindow;
        if (mw && mw.MemoModule && typeof mw.MemoModule.setData === 'function') {
          mw.MemoModule.setData(st.memoData || { version: 1, memos: [] });
          try { if (mw.MemoModule.setDocs && typeof memoDocIndex === 'function') mw.MemoModule.setDocs(memoDocIndex()); } catch (e) { }
          try { if (mw.MemoModule.setTheme) mw.MemoModule.setTheme(effectiveTheme()); } catch (e) { }
        }
      } catch (e) { }
      try {
        var tf = $('#todoPane iframe');
        var tw = tf && tf.contentWindow;
        if (tw && tw.TodoModule && typeof tw.TodoModule.setData === 'function') {
          tw.TodoModule.setData(st.todoData || {}, true);
          try { if (tw.TodoModule.setTheme) tw.TodoModule.setTheme(effectiveTheme()); } catch (e) { }
          try {
            var td = tw.TodoModule.getData();
            if (td) { td.__synced = true; state.todoData = td; }
          } catch (e) { }
        }
      } catch (e) { }
      try {
        var pf = $('#projectsFrame');
        var pw = pf && pf.contentWindow;
        if (pf && pw && pw.ProjectsModule && typeof pw.ProjectsModule.setData === 'function') {
          pw.ProjectsModule.setData(st.projectsData && st.projectsData.version ? st.projectsData : { version: 1, projects: [], ui: {} });
          if (typeof projectsCatalog === 'function' && typeof pw.ProjectsModule.setCatalog === 'function') pw.ProjectsModule.setCatalog(projectsCatalog());
          try { if (pw.ProjectsModule.setTheme) pw.ProjectsModule.setTheme(effectiveTheme()); } catch (e) { }
          pf._projectsDataSynced = true;
        } else if (pf) {
          pf._projectsDataSynced = false;
        }
      } catch (e) {
        try { var pf2 = $('#projectsFrame'); if (pf2) pf2._projectsDataSynced = false; } catch (e2) { }
      }
      try { pushPeopleToContactsFrame(); } catch (e) { }
      try {
        var cn = $('#cntNotes');
        if (cn) cn.textContent = ((st.memoData && st.memoData.memos) || []).length || '';
        var ct = $('#cntTodo');
        if (ct) ct.textContent = ((st.todoData && st.todoData.tasks) || []).filter(function (x) { return !x.done; }).length || '';
        var cp = $('#cntPeople');
        if (cp) cp.textContent = (st.people || []).length || '';
        var cpr = $('#cntProjects');
        if (cpr) cpr.textContent = ((st.projectsData && st.projectsData.projects) || []).length || '';
      } catch (e) { }
    }

    /* 联系人 iframe 使用独立 localStorage；同步后必须把 state.people/peopleInfo 完整灌入，不能只补缺失姓名 */
    function pushPeopleToContactsFrame() {
      var st = stateRef(); if (!st) return false;
      var f = $('#contactsFrame');
      var w = f && f.contentWindow;
      var app = w && w.contactsApp;
      if (!app || typeof app.setPeople !== 'function') return false;
      try {
        app.setPeople(st.people || [], st.peopleInfo || {});
        try { if (app.setTheme) app.setTheme(effectiveTheme()); } catch (e) { }
        return true;
      } catch (e) { return false; }
    }
    window.__mPushPeopleToContactsModule = pushPeopleToContactsFrame;

    /* 同步中心 v2 在 Store 事务落盘后调用：只替换内存 state 并刷新界面，不再重复写库 */
    window.__mSyncApplyExternal = async function (newState, report) {
      try { if (typeof flushEditor === 'function') flushEditor(); } catch (e) { }
      var prev = stateRef() || {};
      var prevScreen = mScreen;
      var prevView = prev.view || 'all';
      var prevTag = prev.tagFilter || '';
      var prevDocId = activeDocId;
      var prevDocKey = activeDocId != null ? String(activeDocId) : '';
      var prevDoc = (prevScreen === 'doc' && prevDocKey) ? (prev.docs || []).filter(function (d) { return d && String(d.id) === prevDocKey; })[0] : null;
      var prevContent = prevDoc ? String(prevDoc.content || '') : '';
      var prevTitle = prevDoc ? String(prevDoc.title || '') : '';
      var dwEl = $('#docWrap');
      var prevScroll = dwEl ? dwEl.scrollTop : 0;

      state = Object.assign(defaultState(), newState);
      var nextDoc = prevDocKey ? (state.docs || []).filter(function (d) { return d && String(d.id) === prevDocKey; })[0] : null;
      var keepDoc = prevScreen === 'doc' && prevDocKey && nextDoc && !nextDoc.deleted;

      if (keepDoc) {
        // 保持当前打开的笔记：同步期间正在阅读/编辑的笔记不被踢回首页，页面仍可继续操作
        var wasEditing = !!mDocEditing;
        state.view = prevView;
        state.tagFilter = prevTag;
        activeDocId = prevDocId;
        mDocOpen = true;
        mHomeSig = '';
        try { applyAppTheme(); } catch (e) { }
        try { document.documentElement.dataset.accent = (state.settings && state.settings.accent) || 'green'; } catch (e) { }
        if (!wasEditing) {
          var changed = String(nextDoc.content || '') !== prevContent || String(nextDoc.title || '') !== prevTitle;
          if (changed) {
            mDocEditableState = '';
            try { openDoc(prevDocId, { force: true, silent: true }); } catch (e) { }
            try { var dw2 = $('#docWrap'); if (dw2) dw2.scrollTop = prevScroll; } catch (e) { }
            setTimeout(function () { try { var dw3 = $('#docWrap'); if (dw3) dw3.scrollTop = prevScroll; } catch (e) { } }, 60);
          }
        }
        try { refreshSyncedFrames(); } catch (e) { }
        try { showToolPanes(); } catch (e) { }
        try { renderSidebar(); } catch (e) { }
        try { if (typeof renderContactsPage === 'function') renderContactsPage(); } catch (e) { }
        try { updateChrome(); } catch (e) { }
        var stCountKeep = (state.docs || []).filter(function (d) { return d && !d.deleted; }).length;
        try { localStorage.setItem('m_last_sync', JSON.stringify({ at: Date.now(), docs: stCountKeep, mode: (report && report.mode) || '', images: !(report && report.images === false) })); } catch (e) { }
        haptic(12);
        return true;
      }

      // 非文档页尽量停留在当前模块；模块被关闭或当前文档已删除时回退到笔记首页
      var keepScreen = prevScreen;
      if (prevScreen === 'memo' && typeof quickNotesOn === 'function' && quickNotesOn()) {
        state.view = 'notes'; state.tagFilter = '';
      } else if (prevScreen === 'schedule' && typeof scheduleEnabled === 'function' && scheduleEnabled()) {
        state.view = 'schedule'; state.tagFilter = '';
      } else if (prevScreen === 'todo' && state.settings && state.settings.todoBoardOn) {
        state.view = 'todo'; state.tagFilter = '';
      } else if (prevScreen === 'projects' && state.settings && state.settings.projectsOn) {
        state.view = 'projects'; state.tagFilter = '';
      } else if (prevScreen === 'contacts' && typeof contactsEnabled === 'function' && contactsEnabled()) {
        state.view = 'contacts'; state.tagFilter = '';
      } else if (prevScreen === 'notes' && !mDocOpen) {
        state.view = prevView; state.tagFilter = prevTag;
      } else {
        state.view = 'all'; state.tagFilter = '';
        keepScreen = 'notes';
      }
      if (keepScreen !== 'doc') {
        activeDocId = null;
        mDocOpen = false; mReturnView = null; mDocEditId = ''; mDocEditableState = ''; mDocEditing = false;
        mScreen = keepScreen;
        mHomeSig = ''; mHomeScrollKey = '';
        try { if (typeof closeMobileEventEditor === 'function') closeMobileEventEditor(); } catch (e) { }
        try { closeSheet(); } catch (e) { }
        try { closeDrawer(); } catch (e) { }
      }
      try { applyAppTheme(); } catch (e) { }
      try { document.documentElement.dataset.accent = (state.settings && state.settings.accent) || 'green'; } catch (e) { }
      try { refreshSyncedFrames(); } catch (e) { }
      try { showToolPanes(); } catch (e) { }
      try { renderSidebar(); } catch (e) { }
      try { if (typeof renderContactsPage === 'function') renderContactsPage(); } catch (e) { }
      try { updateChrome(); } catch (e) { }
      try { renderNotesHome(true); } catch (e) { }
      var stCount = (state.docs || []).filter(function (d) { return d && !d.deleted; }).length;
      try { localStorage.setItem('m_last_sync', JSON.stringify({ at: Date.now(), docs: stCount, mode: (report && report.mode) || '', images: !(report && report.images === false) })); } catch (e) { }
      haptic(12);
      return true;
    };

    async function applySyncSnapshot(snap, mode, images) {
      var cur = safe(function () { return stateRef(); }) || {};
      var incoming = null;
      try { incoming = JSON.parse(JSON.stringify(snap.state)); } catch (e) { toast('同步数据解析失败'); return false; }
      try { if (typeof flushEditor === 'function') flushEditor(); } catch (e) { }
      var wantImages = images !== false;
      if (!wantImages) {
        try { stripImagesFromValue(incoming); } catch (e) { }
      }
      var st = incoming;
      if (mode === 'merge') {
        try { st = mergePortableState(incoming, cur); } catch (e) { st = incoming; }
      }
      try {
        state = Object.assign(defaultState(), st);
        state.view = 'all';
        state.tagFilter = '';
        activeDocId = null;
      } catch (e) { toast('写入数据失败'); return false; }
      mDocOpen = false; mReturnView = null; mDocEditId = ''; mDocEditableState = ''; mDocEditing = false;
      mScreen = 'notes';
      mHomeSig = ''; mHomeScrollKey = '';
      try { if (typeof closeMobileEventEditor === 'function') closeMobileEventEditor(); } catch (e) { }
      try { closeSheet(); } catch (e) { }
      try { closeDrawer(); } catch (e) { }
      try { applyAppTheme(); } catch (e) { }
      try { document.documentElement.dataset.accent = (state.settings && state.settings.accent) || 'green'; } catch (e) { }
      var persisted = true;
      try { persisted = persist(); } catch (e) { persisted = false; }
      if (persisted === false) {
        setSyncStatus('写入手机本地数据库失败，请检查手机存储空间后重试', 'err');
        toast('同步失败：手机存储写入失败');
        return false;
      }
      try {
        if (typeof Store !== 'undefined' && Store.mode !== 'local' && Store.flush) {
          setSyncStatus('正在写入手机数据库…', 'busy');
          var flushed = await Store.flush();
          if (flushed === false) {
            var detail = '';
            try { if (Store._nativeError && Store._nativeError.message) detail = '（' + String(Store._nativeError.message).slice(0, 140) + '）'; } catch (e) { }
            setSyncStatus('写入手机本地数据库失败' + detail + '，请重试', 'err');
            toast('同步失败：手机存储写入失败' + detail);
            try { location.reload(); } catch (e) { }
            return false;
          }
        }
      } catch (e) {
        setSyncStatus('写入手机本地数据库失败：' + (e && e.message ? e.message : e), 'err');
        toast('同步失败：手机存储写入失败');
        return false;
      }
      try { refreshSyncedFrames(); } catch (e) { }
      try { showToolPanes(); } catch (e) { }
      try { renderSidebar(); } catch (e) { }
      try { if (typeof renderContactsPage === 'function') renderContactsPage(); } catch (e) { }
      hideSyncPage();
      updateChrome();
      renderNotesHome();
      var stCount = (state.docs || []).filter(function (d) { return d && !d.deleted; }).length;
      try { localStorage.setItem('m_last_sync', JSON.stringify({ at: Date.now(), docs: stCount, mode: mSyncMode, images: wantImages })); } catch (e) { }
      toast('已同步 ' + stCount + ' 篇笔记' + (wantImages ? '' : '（未同步图片）'));
      haptic(12);
      return true;
    }
    function connectPcSync() {
      var addrI = $('#mSyncAddr');
      var raw = addrI ? addrI.value : '';
      var target = parseSyncTarget(raw);
      if (!target) { setSyncStatus('请先填写电脑端显示的地址（例如 192.168.1.8:8787）', 'err'); if (addrI) addrI.focus(); return; }
      try { localStorage.setItem('m_sync_addr', String(raw).trim()); } catch (e) { }
      var preview = $('#mSyncPreview'); if (preview) preview.hidden = true;
      setSyncStatus('正在连接电脑并读取数据…（电脑数据较多时请稍候）', 'busy');
      fetchSyncSnapshot(target, false, 45000, function (err, snap) {
        if (err) { setSyncStatus(friendlySyncError(err, false, target), 'err'); return; }
        setSyncStatus('已连接 ' + target.base, 'ok');
        renderSyncPreview(snap, 'wifi', target);
      });
    }

    /* ---------- 扫一扫：Android 原生相机优先，Web 端用 jsQR 兜底 ---------- */
    function parseScannedQrTarget(text) {
      var raw = String(text || '').trim();
      // 电脑端二维码固定为 http://<局域网IP>:<端口>/sync?token=<同步码>，避免把任意网址当成同步码去连接
      if (!/^https?:\/\/[^\/\s?#]+(?::\d+)?\/(?:sync|api\/snapshot|api\/data)(?:\?|$)/i.test(raw)) return null;
      if (!/[?&]token=/i.test(raw)) return null;
      return parseSyncTarget(raw);
    }
    function handleScannedQrText(text) {
      try {
        var ui = window.MobileSyncUI;
        if (ui && typeof ui.handleScannedText === 'function') { ui.handleScannedText(text); return; }
      } catch (e) { }
      var target = parseScannedQrTarget(text);
      showSyncPage();
      var preview = $('#mSyncPreview'); if (preview) preview.hidden = true;
      var confirmBox = $('#mSyncConfirmBox'); if (confirmBox) confirmBox.hidden = true;
      if (!target) {
        setSyncStatus('不是云猫笔记的同步二维码，请扫描电脑端「设置 → 手机同步」里的二维码', 'err');
        return;
      }
      setSyncStatus('已识别二维码，正在连接电脑并读取数据…（电脑数据较多时请稍候）', 'busy');
      fetchSyncSnapshot(target, false, 45000, function (err, snap) {
        if (err) { setSyncStatus(friendlySyncError(err, false, target), 'err'); return; }
        setSyncStatus('已连接 ' + target.base, 'ok');
        renderSyncPreview(snap, 'qr', target);
      });
    }
    window.__mQrScanResult = function (text, err) {
      mNativeScanPending = false;
      if (err === 'cancel') { toast('已取消扫码'); return; }
      if (err) {
        var uiErr = window.MobileSyncUI;
        var msgErr = err === 'permission' ? '没有相机权限，请在系统设置里允许云猫笔记使用相机' : '打开相机失败，请重试';
        if (uiErr && typeof uiErr.isOpen === 'function' && uiErr.isOpen()) {
          try { uiErr.setStatus(msgErr, 'err'); toast(msgErr); return; } catch (e) { }
        }
        showSyncPage();
        var pvErr = $('#mSyncPreview'); if (pvErr) pvErr.hidden = true;
        var cfErr = $('#mSyncConfirmBox'); if (cfErr) cfErr.hidden = true;
        setSyncStatus(msgErr, 'err');
        return;
      }
      handleScannedQrText(text);
    };
    function stopWebQrScan() {
      mQrScanning = false;
      if (mQrScanTimer) { clearInterval(mQrScanTimer); mQrScanTimer = null; }
      if (mQrStream) {
        try { mQrStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { } }); } catch (e) { }
        mQrStream = null;
      }
      var v = $('#mScanVideo');
      if (v) { try { v.pause(); } catch (e) { } try { v.srcObject = null; } catch (e) { } }
      var pg = $('#mScanPage'); if (pg) pg.hidden = true;
      root.classList.remove('m-scan-open');
    }
    function showWebScanError(msg) {
      var loading = $('#mScanLoading'); if (loading) loading.hidden = true;
      var errEl = $('#mScanErr'); if (errEl) { errEl.hidden = false; errEl.textContent = msg || '打开相机失败'; }
    }
    function ensureQrScanPage() {
      if ($('#mScanPage')) return;
      var pg = document.createElement('div');
      pg.id = 'mScanPage';
      pg.className = 'm-scan-page';
      pg.hidden = true;
      pg.innerHTML =
        '<div class="m-scan-top">' +
          '<button type="button" class="m-icon-btn" id="mScanBack" aria-label="返回"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>' +
          '<b>扫一扫</b>' +
          '<button type="button" class="m-scan-album" id="mScanAlbum">相册</button>' +
        '</div>' +
        '<div class="m-scan-stage">' +
          '<video id="mScanVideo" playsinline muted autoplay></video>' +
          '<div class="m-scan-mask"><div class="m-scan-frame"><i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i><span class="m-scan-line"></span></div></div>' +
          '<div class="m-scan-loading" id="mScanLoading">正在打开相机…</div>' +
          '<div class="m-scan-err" id="mScanErr" hidden></div>' +
          '<div class="m-scan-tip" id="mScanTip">对准电脑屏幕上的同步二维码</div>' +
        '</div>' +
        '<div class="m-scan-foot">' +
          '<p>电脑端打开「设置 → 手机同步 → 生成同步二维码」，手机与电脑连接同一 Wi-Fi</p>' +
        '</div>' +
        '<input type="file" id="mScanAlbumInput" accept="image/*" hidden>';
      document.body.appendChild(pg);
      var back = $('#mScanBack', pg);
      if (back) back.addEventListener('click', function () { stopWebQrScan(); haptic(4); });
      var albumBtn = $('#mScanAlbum', pg), albumInp = $('#mScanAlbumInput', pg);
      if (albumBtn && albumInp) {
        albumBtn.addEventListener('click', function () { albumInp.value = ''; albumInp.click(); });
        albumInp.addEventListener('change', function () {
          var f = albumInp.files && albumInp.files[0]; if (!f) return;
          decodeQrFromImageFile(f);
        });
      }
    }
    function scanWebQrFrame() {
      if (!mQrScanning) return;
      var now = Date.now();
      if (now - mQrLastDecode < 160) return;
      mQrLastDecode = now;
      var v = $('#mScanVideo');
      if (!v || v.readyState < 2 || !v.videoWidth) return;
      try {
        if (typeof jsQR !== 'function') { showWebScanError('二维码识别组件未加载，请点右上角「相册」重试'); mQrScanning = false; return; }
        var canvas = mQrScanCanvas || (mQrScanCanvas = document.createElement('canvas'));
        var scale = Math.min(1, 720 / v.videoWidth);
        var w = Math.max(1, Math.round(v.videoWidth * scale)), h = Math.max(1, Math.round(v.videoHeight * scale));
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(v, 0, 0, w, h);
        var img = ctx.getImageData(0, 0, w, h);
        var code = jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' });
        if (code && code.data) {
          var text = String(code.data);
          stopWebQrScan();
          haptic(18);
          handleScannedQrText(text);
        }
      } catch (e) { }
    }
    function decodeQrFromImageFile(file) {
      if (typeof jsQR !== 'function') { showWebScanError('二维码识别组件未加载'); return; }
      var url = '';
      try { url = URL.createObjectURL(file); } catch (e) { }
      if (!url) { showWebScanError('读取图片失败'); return; }
      var img = new Image();
      img.onload = function () {
        try {
          var canvas = document.createElement('canvas');
          var scale = Math.min(1, 1400 / Math.max(img.naturalWidth || img.width, 1));
          var w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
          var h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, w, h);
          var data = ctx.getImageData(0, 0, w, h);
          var code = jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' });
          try { URL.revokeObjectURL(url); } catch (e) { }
          if (!code || !code.data) { showWebScanError('没有识别到二维码，请换一张清晰的二维码照片'); return; }
          var text = String(code.data);
          stopWebQrScan();
          haptic(18);
          handleScannedQrText(text);
        } catch (e) {
          try { URL.revokeObjectURL(url); } catch (e2) { }
          showWebScanError('识别图片失败，请重试');
        }
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(url); } catch (e) { }
        showWebScanError('读取图片失败，请重新选择');
      };
      img.src = url;
    }
    function openWebQrScan() {
      ensureQrScanPage();
      var pg = $('#mScanPage'); if (!pg) return;
      pg.hidden = false;
      root.classList.add('m-scan-open');
      var loading = $('#mScanLoading'); if (loading) loading.hidden = false;
      var errEl = $('#mScanErr'); if (errEl) errEl.hidden = true;
      var video = $('#mScanVideo');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showWebScanError('当前环境无法直接打开相机，可以点右上角「相册」选择二维码照片');
        return;
      }
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }).then(function (stream) {
        if (pg.hidden) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { } return; }
        mQrStream = stream;
        if (video) {
          video.srcObject = stream;
          video.setAttribute('playsinline', '');
          video.muted = true;
          var p = video.play(); if (p && p.catch) p.catch(function () { });
        }
        if (loading) loading.hidden = true;
        mQrScanning = true;
        mQrLastDecode = 0;
        if (mQrScanTimer) clearInterval(mQrScanTimer);
        mQrScanTimer = setInterval(scanWebQrFrame, 180);
      }).catch(function (err) {
        var msg = '无法打开相机';
        if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) msg = '没有相机权限：请在系统设置中允许相机，或点右上角「相册」选择二维码照片';
        else if (err && err.name === 'NotFoundError') msg = '没有检测到可用的相机，点右上角「相册」选择二维码照片';
        showWebScanError(msg);
      });
    }
    function openQrScanFlow() {
      if (localNetApi() && readLocalNetState() === 'denied') {
        mScanAfterLocalNet = true;
        closeModal();
        if (!$('#mSyncPage') || $('#mSyncPage').hidden) {
          mLocalNetSkipPageAuto = true;
          showSyncPage();
        }
        requestLocalNetPermission();
        return;
      }
      try { closeModal(); } catch (e) { }
      setSyncStatus('');
      var pv = $('#mSyncPreview'); if (pv) pv.hidden = true;
      if (bridge() && typeof bridge().startQrScan === 'function') {
        mNativeScanPending = true;
        try { bridge().startQrScan(); return; } catch (e) { mNativeScanPending = false; }
      }
      openWebQrScan();
    }
    window.__mOpenQrScanFlow = openQrScanFlow;

    /* ---------- 移动端设置：注入「手机同步 → 扫一扫」 ---------- */
    /* 手机端设置裁剪：日历订阅（仅 PC 支持）、桌面与提醒（快捷键 / 待办到期提醒）、关于里的帮助与快捷键 */
    function pruneMobileSettings(box) {
      var body = box.querySelector('.set-body'), nav = box.querySelector('.set-nav');
      if (!body) return;
      var calBtn = body.querySelector('#calSubMgr');
      if (calBtn) { var calRow = calBtn.closest('.set-row'); if (calRow) calRow.remove(); }
      var helpBtn = body.querySelector('#setHelp');
      if (helpBtn) { var helpRow = helpBtn.closest('.set-row'); if (helpRow) helpRow.remove(); }
      $$('.set-sec', body).forEach(function (sec) {
        var h = sec.querySelector('h4');
        var title = h ? String(h.textContent || '').trim() : '';
        if (title === '桌面与提醒' || title === '快捷键') sec.remove();
      });
      if (nav) {
        $$('.set-nav-item', nav).forEach(function (it) {
          var tx = String(it.textContent || '').trim();
          if (tx === '桌面与提醒' || tx === '快捷键') it.remove();
        });
        // 若当前高亮的是已被移除的分区，回退到第一个可见分区
        var active = nav.querySelector('.set-nav-item.on');
        if (!active) {
          var first = nav.querySelector('.set-nav-item');
          if (first) {
            first.classList.add('on');
            var firstName = String(first.textContent || '').trim();
            $$('.set-sec', body).forEach(function (sec) {
              var h = sec.querySelector('h4');
              var match = h && String(h.textContent || '').trim() === firstName;
              sec.style.display = match ? '' : 'none';
            });
          }
        }
      }
    }
    var MOBILE_WEB_BUILD = { code: 10300, name: 'v1.3.0' };
    /* 开源版：检查更新走 GitHub Release（不依赖用户的 OSS 配置）
       - 页面包热更新：Release 中的 cloudcat-notes-<tag>-web.zip（免重装 APK）
       - APK 更新：Release 中的 cloudcat-notes-<tag>-android.apk（应用内下载后交给系统安装器）
       - webCode / versionCode 约定与版本号一致：主*10000 + 次*100 + 修订 */
    var GITHUB_UPDATE_API = 'https://api.github.com/repos/superxu001/cloudcat-notes/releases/latest';
    var mUpdateState = { busy: false, downloading: false, ready: false, latest: null, pendingApk: null, status: '', tone: '' };
    function verLabel(name) {
      var s = String(name || '').trim();
      if (!s) return '';
      return /^v/i.test(s) ? s : 'v' + s;
    }
    function parseVerTag(tag) {
      var m = String(tag || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)/i);
      return m ? [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)] : null;
    }
    function versionCodeOfTag(tag) {
      var p = parseVerTag(tag);
      return p ? (p[0] * 10000 + p[1] * 100 + p[2]) : 0;
    }
    function updateAssetUrl(a) { return String((a && (a.browser_download_url || a.url)) || ''); }
    function updateAssetSha(a) { return String((a && a.digest) || '').replace(/^sha256:/i, '').toLowerCase(); }

      var MOBILE_UPDATE_NOTE = '同步本地版最新能力并按开源版规范适配：知识库、项目需求看板、需求负责人四类角色、系统日历提醒、设置中心改版、同步与编辑器修复；保留示例数据开关与检查更新。';
    function hostAppInfo() {
      var b = bridge();
      if (!b || typeof b.getAppVersionInfo !== 'function') return null;
      try {
        var raw = String(b.getAppVersionInfo() || '');
        var p = raw.split('|');
        return { name: p[0] || '', code: parseInt(p[1], 10) || 0 };
      } catch (e) { return null; }
    }
    function hostWebInfo() {
      var fallback = { code: MOBILE_WEB_BUILD.code, name: MOBILE_WEB_BUILD.name, hot: false };
      var b = bridge();
      if (!b || typeof b.getWebBundleInfo !== 'function') return fallback;
      try {
        var raw = String(b.getWebBundleInfo() || '');
        if (!raw) return fallback;
        var p = raw.split('|');
        var code = parseInt(p[0], 10) || 0;
        if (code > 0) return { code: code, name: p[1] || '', hot: p[2] === '1' };
      } catch (e) { }
      return fallback;
    }
    function updateLatestNewer(info) {
      var latest = mUpdateState.latest;
      if (!latest) return false;
      if (latest.kind === 'web') return Number(latest.webCode || 0) > Number(hostWebInfo().code || 0);
      return !!(info && Number(latest.versionCode || 0) > info.code);
    }
    function updateRowUi(box) {
      var b = box || document;
      var row = $('#mSetUpdateRow', b);
      if (!row) return;
      var info = hostAppInfo();
      var st = $('#mSetUpdateStatus', row);
      if (st) {
        var msg = mUpdateState.status;
        if (!msg) {
          var wNow = hostWebInfo();
          msg = info ? ('当前版本 ' + verLabel(info.name) + (wNow.hot ? ' · 页面包 ' + verLabel(wNow.name) : '')) : '仅 Android 客户端支持应用内更新';
        }
        st.textContent = msg;
        st.style.color = mUpdateState.tone === 'err' ? 'var(--danger)' : (mUpdateState.tone === 'ok' ? 'var(--brand-dark)' : '');
      }
      var btn = $('#mSetUpdateBtn', row);
      if (btn) {
        btn.disabled = !!mUpdateState.busy;
        if (mUpdateState.busy) btn.textContent = mUpdateState.downloading ? '下载中…' : '检查中…';
        else {
          var newer = updateLatestNewer(info);
          btn.textContent = newer ? (mUpdateState.ready ? '重新安装' : '下载并更新') : '检查更新';
        }
      }
    }
    function setUpdateStatus(text, tone) {
      mUpdateState.status = text || '';
      mUpdateState.tone = tone || '';
      updateRowUi(document);
    }
    function startMobileWebUpdate(latest) {
      var b = bridge();
      if (!latest || !b || typeof b.downloadWebUpdateFromUrl !== 'function') {
        setUpdateStatus('当前客户端不支持页面包热更新，请前往 GitHub Releases 下载新版 APK', 'err'); return;
      }
      if (!latest.url) { setUpdateStatus('更新信息缺少页面包下载地址', 'err'); return; }
      mUpdateState.busy = true;
      mUpdateState.downloading = true;
      mUpdateState.ready = false;
      setUpdateStatus('正在下载页面包 ' + verLabel(latest.webVersion) + '… 0%', '');
      window.__mUpdateProgress = function (pct) {
        mUpdateState.status = '正在下载页面包 ' + verLabel(latest.webVersion) + '… ' + Math.max(0, Math.min(100, Number(pct) || 0)) + '%';
        updateRowUi(document);
      };
      window.__mWebUpdateDownloadResult = function (ok, msg) {
        mUpdateState.busy = false;
        mUpdateState.downloading = false;
        window.__mUpdateProgress = null;
        window.__mWebUpdateDownloadResult = null;
        if (!ok) {
          msg = msg || '请稍后重试';
          if (String(msg).indexOf('需要新版客户端') >= 0 && mUpdateState.pendingApk) {
            mUpdateState.latest = mUpdateState.pendingApk;
            mUpdateState.pendingApk = null;
            mUpdateState.ready = false;
            setUpdateStatus('该页面更新需要新版客户端，请下载并安装新版 APK', 'err');
            return;
          }
          setUpdateStatus('页面包下载失败：' + msg, 'err');
          return;
        }
        setUpdateStatus('页面包已就绪，正在切换…', 'ok');
        try { localStorage.setItem('ym_web_update_notice', '页面包已更新到 ' + verLabel(latest.webVersion)); } catch (e) { }
        setTimeout(function () {
          try {
            var prefs = {};
            try {
              var total = 0;
              for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (!k || k === 'cloudcat_notes_v1' || k.indexOf('ym_sync_v2:') === 0 || k.indexOf('m_sync_') === 0) continue;
                var val = localStorage.getItem(k);
                if (val == null) continue;
                val = String(val);
                if (val.length > 4000 || total + val.length > 60000) continue;
                prefs[k] = val;
                total += val.length;
              }
            } catch (e0) { }
            b.reloadWebApp(JSON.stringify(prefs));
          } catch (e) { setUpdateStatus('切换页面包失败：' + (e && e.message ? e.message : e), 'err'); }
        }, 180);
      };
      try {
        b.downloadWebUpdateFromUrl(String(latest.url), String(latest.sha256 || ''), 180000, String(latest.webVersion || ''), Number(latest.webCode) || 0);
      } catch (e) {
        mUpdateState.busy = false; mUpdateState.downloading = false;
        window.__mUpdateProgress = null; window.__mWebUpdateDownloadResult = null;
        setUpdateStatus('页面包下载失败：' + (e && e.message ? e.message : e), 'err');
      }
    }
    function startMobileUpdateDownload() {
      var latest = mUpdateState.latest;
      if (latest && latest.kind === 'web') { startMobileWebUpdate(latest); return; }
      var b = bridge();
      if (!latest || !b || typeof b.downloadApkUpdateFromUrl !== 'function') {
        setUpdateStatus('当前客户端不支持应用内下载，请前往 GitHub Releases 下载新版', 'err'); return;
      }
      if (!latest.url) { setUpdateStatus('更新信息缺少安装包下载地址', 'err'); return; }
      mUpdateState.busy = true;
      mUpdateState.downloading = true;
      mUpdateState.ready = false;
      setUpdateStatus('正在下载 ' + verLabel(latest.versionName) + '… 0%', '');
      window.__mUpdateProgress = function (pct) {
        mUpdateState.status = '正在下载 ' + verLabel(latest.versionName) + '… ' + Math.max(0, Math.min(100, Number(pct) || 0)) + '%';
        updateRowUi(document);
      };
      window.__mUpdateDownloadResult = function (ok, msg) {
        mUpdateState.busy = false;
        mUpdateState.downloading = false;
        window.__mUpdateProgress = null;
        window.__mUpdateDownloadResult = null;
        if (!ok) { mUpdateState.ready = false; setUpdateStatus('下载失败：' + (msg || '请稍后重试'), 'err'); return; }
        mUpdateState.ready = true;
        setUpdateStatus('下载完成，正在打开系统安装器…', 'ok');
        try {
          var r = b.installUpdateApk();
          if (r === 'permission') setUpdateStatus('请允许「安装未知应用」，返回后自动安装', '');
          else if (r === 'ok') setUpdateStatus('已打开系统安装器，完成覆盖安装即可', 'ok');
          else setUpdateStatus('更新包不存在，请重新下载', 'err');
        } catch (e) { setUpdateStatus('无法打开系统安装器：' + (e && e.message ? e.message : e), 'err'); }
      };
      try {
        b.downloadApkUpdateFromUrl(String(latest.url), String(latest.sha256 || ''), 300000);
      } catch (e) {
        mUpdateState.busy = false; mUpdateState.downloading = false;
        window.__mUpdateProgress = null; window.__mUpdateDownloadResult = null;
        setUpdateStatus('下载失败：' + (e && e.message ? e.message : e), 'err');
      }
    }
    function checkMobileUpdate() {
      if (mUpdateState.busy) return;
      var b = bridge();
      if (!b || typeof b.githubGetText !== 'function') {
        setUpdateStatus('当前客户端不支持应用内检查更新，请前往 GitHub Releases 下载新版', 'err'); return;
      }
      var info = hostAppInfo();
      if (!info) { setUpdateStatus('无法读取当前版本', 'err'); return; }
      mUpdateState.busy = true;
      mUpdateState.latest = null;
      mUpdateState.pendingApk = null;
      mUpdateState.ready = false;
      mUpdateState.status = '';
      setUpdateStatus('正在从 GitHub 检查更新…', '');
      setTimeout(function () {
        try {
          var raw = b.githubGetText(GITHUB_UPDATE_API, 20000);
          if (!raw || raw.indexOf('@@ERR@@') === 0) {
            mUpdateState.busy = false;
            var errMsg = raw ? String(raw).split('@@')[2] || '' : '';
            setUpdateStatus('检查更新失败：' + (errMsg || '请稍后重试'), 'err');
            return;
          }
          var rel = null;
          try { rel = JSON.parse(raw); } catch (e) { rel = null; }
          if (!rel || !rel.tag_name) { mUpdateState.busy = false; setUpdateStatus('更新信息格式不正确', 'err'); return; }
          var tag = String(rel.tag_name).trim();
          var codeAtTag = versionCodeOfTag(tag);
          if (!codeAtTag) { mUpdateState.busy = false; setUpdateStatus('最新版本号无法识别：' + tag, 'err'); return; }
          var assets = rel.assets || [];
          var webAsset = null, apkAsset = null;
          for (var i = 0; i < assets.length; i++) {
            var nm = String((assets[i] && assets[i].name) || '');
            if (!webAsset && /-web\.zip$/i.test(nm)) webAsset = assets[i];
            if (!apkAsset && /-android\.apk$/i.test(nm)) apkAsset = assets[i];
          }
          var curWeb = hostWebInfo();
          if (webAsset && codeAtTag > Number(curWeb.code || 0)) {
            mUpdateState.busy = false;
            if (apkAsset && codeAtTag > info.code) {
              mUpdateState.pendingApk = {
                kind: 'apk', versionCode: codeAtTag, versionName: tag,
                url: updateAssetUrl(apkAsset), sha256: updateAssetSha(apkAsset)
              };
            }
            mUpdateState.latest = {
              kind: 'web', webCode: codeAtTag, webVersion: tag,
              url: updateAssetUrl(webAsset), sha256: updateAssetSha(webAsset)
            };
            setUpdateStatus('发现页面更新 ' + tag + '，可直接热更新（免重装 APK）', 'ok');
            updateRowUi(document);
            return;
          }
          if (apkAsset && codeAtTag > info.code) {
            mUpdateState.busy = false;
            mUpdateState.latest = {
              kind: 'apk', versionCode: codeAtTag, versionName: tag,
              url: updateAssetUrl(apkAsset), sha256: updateAssetSha(apkAsset)
            };
            setUpdateStatus('发现新版本 ' + tag, 'ok');
            updateRowUi(document);
            return;
          }
          mUpdateState.busy = false;
          mUpdateState.latest = null;
          if (codeAtTag > info.code) {
            setUpdateStatus('发现新版本 ' + tag + '，该版本未提供 Android 安装包', '');
            return;
          }
          var wNow = hostWebInfo();
          setUpdateStatus('已是最新版本 ' + verLabel(info.name) + (wNow.hot ? ' · 页面包 ' + verLabel(wNow.name) : ''), 'ok');
        } catch (e) {
          mUpdateState.busy = false;
          setUpdateStatus('检查更新失败：' + (e && e.message ? e.message : e), 'err');
        }
      }, 40);
    }
    function injectMobileUpdateRow(box) {
      var body = box.querySelector('.set-body'); if (!body) return;
      var about = null;
      $$('.set-sec', body).forEach(function (sec) {
        var h = sec.querySelector('h4');
        if (h && String(h.textContent || '').trim() === '关于') about = sec;
      });
      if (!about) return;
      var cl = about.querySelector('details.changelog');
      if (cl && !cl.querySelector('[data-mver="' + MOBILE_WEB_BUILD.name + '"]')) {
        var clItem = document.createElement('div');
        clItem.className = 'cl-item';
        clItem.setAttribute('data-mver', MOBILE_WEB_BUILD.name);
        clItem.innerHTML = '<b>' + (/^v/i.test(MOBILE_WEB_BUILD.name) ? MOBILE_WEB_BUILD.name : 'V' + MOBILE_WEB_BUILD.name) + '</b><span>' + MOBILE_UPDATE_NOTE + '</span>';
        var firstCl = cl.querySelector('.cl-item');
        if (firstCl && firstCl.parentNode === cl) cl.insertBefore(clItem, firstCl); else cl.appendChild(clItem);
      }
      var row = about.querySelector('#mSetUpdateRow');
      if (!row) {
        row = document.createElement('div');
        row.className = 'set-row';
        row.id = 'mSetUpdateRow';
        row.innerHTML = '<div class="st"><b>检查更新</b><span id="mSetUpdateStatus">当前版本</span></div>' +
          '<button type="button" class="mbtn" id="mSetUpdateBtn">检查更新</button>';
        var anchor = about.querySelector('.ver-badge');
        var anchorRow = anchor && anchor.closest ? anchor.closest('.set-row') : null;
        if (anchorRow && anchorRow.nextSibling) about.insertBefore(row, anchorRow.nextSibling);
        else about.appendChild(row);
        var btn = $('#mSetUpdateBtn', row);
        if (btn) btn.addEventListener('click', function () {
          haptic(6);
          if (mUpdateState.busy) return;
          var info = hostAppInfo();
          if (updateLatestNewer(info)) {
            if (mUpdateState.ready) {
              var b = bridge();
              try {
                var r = b && b.installUpdateApk ? b.installUpdateApk() : 'missing';
                if (r === 'permission') setUpdateStatus('请允许「安装未知应用」，返回后自动安装', '');
                else if (r === 'ok') setUpdateStatus('已打开系统安装器，完成覆盖安装即可', 'ok');
                else { mUpdateState.ready = false; setUpdateStatus('更新包不存在，请重新下载', 'err'); }
              } catch (e) { setUpdateStatus('无法打开系统安装器：' + (e && e.message ? e.message : e), 'err'); }
            } else startMobileUpdateDownload();
          } else checkMobileUpdate();
        });
      }
      updateRowUi(box);
    }
    function navGlassOn() { try { return localStorage.getItem('m_nav_glass') !== '0'; } catch (e) { return true; } }
    function setNavGlass(on) {
      try { localStorage.setItem('m_nav_glass', on ? '1' : '0'); } catch (e) { }
      root.dataset.navGlass = on ? '1' : '0';
    }
    function scrollHideTopbarOn() { try { return localStorage.getItem('m_hide_topbar_on_scroll') !== '0'; } catch (e) { return true; } }
    function setScrollHideTopbar(on) {
      try { localStorage.setItem('m_hide_topbar_on_scroll', on ? '1' : '0'); } catch (e) { }
      root.dataset.hideTopbar = on ? '1' : '0';
      if (!on) showTopbar();
    }
    function showTopbar() { try { root.classList.remove('m-topbar-hidden'); } catch (e) { } }
    function injectMobileAppearanceRow(box) {
      var body = box.querySelector('.set-body'); if (!body) return;
      var appearance = null;
      $$('.set-sec', body).forEach(function (sec) {
        var h = sec.querySelector('h4');
        if (h && String(h.textContent || '').trim() === '外观') appearance = sec;
      });
      if (!appearance) return;
      var row = appearance.querySelector('#mSetNavGlassRow');
      if (!row) {
        row = document.createElement('div');
        row.className = 'set-row';
        row.id = 'mSetNavGlassRow';
        row.innerHTML = '<div class="st"><b>毛玻璃底栏</b><span>底部导航采用半透明模糊效果</span></div>' +
          '<label class="sw"><input type="checkbox" id="mSetNavGlassSw"><i></i></label>';
        appearance.appendChild(row);
        var sw0 = $('#mSetNavGlassSw', row);
        if (sw0) sw0.addEventListener('change', function () { setNavGlass(!!sw0.checked); haptic(6); });
      }
      var sw = $('#mSetNavGlassSw', row);
      if (sw) sw.checked = navGlassOn();
      var row2 = appearance.querySelector('#mSetScrollHideRow');
      if (!row2) {
        row2 = document.createElement('div');
        row2.className = 'set-row';
        row2.id = 'mSetScrollHideRow';
        row2.innerHTML = '<div class="st"><b>上滑隐藏标题栏</b><span>向上滑动页面时收起顶部标题栏，增加可视空间</span></div>' +
          '<label class="sw"><input type="checkbox" id="mSetScrollHideSw"><i></i></label>';
        appearance.appendChild(row2);
        var sw02 = $('#mSetScrollHideSw', row2);
        if (sw02) sw02.addEventListener('change', function () { setScrollHideTopbar(!!sw02.checked); haptic(6); });
      }
      var sw2 = $('#mSetScrollHideSw', row2);
      if (sw2) sw2.checked = scrollHideTopbarOn();
    }
    /* ---------- 移动端设置页：卡片分组列表 + 二级设置页 ---------- */
    var M_SET_PAGE_LABEL = { profile: '个人中心', kb: '知识库', appearance: '外观', features: '功能', tabs: '底部功能', paste: '粘贴', sync: '手机同步', storage: '数据与存储', about: '关于云猫笔记' };
    var M_SET_PAGE_SEC = { profile: '个人中心', kb: '知识库', appearance: '外观', features: '功能', paste: '粘贴', sync: '手机同步', storage: '数据占用', about: '关于' };
    var M_SET_TAB_META = [
      { key: 'notes', label: '笔记', desc: '记录与整理日常笔记' },
      { key: 'memo', label: '小记', desc: '随手记下灵感与碎片' },
      { key: 'schedule', label: '日程', desc: '安排会议与重要日期' },
      { key: 'todo', label: '待办', desc: '管理任务与清单' },
      { key: 'projects', label: '项目', desc: '跟踪项目与需求进度' },
      { key: 'contacts', label: '联系人', desc: '管理联系人与分组' }
    ];
    var M_SET_MINE_META = { key: 'mine', label: '我的', desc: '固定在最后，点击打开设置' };
    var M_SET_ICONS = {
      close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
      back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
      chev: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
      palette: '<svg viewBox="0 0 24 24"><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 2-.8 2-1.9 0-.6-.3-1-.6-1.4-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8h1.6a4.2 4.2 0 0 0 4.2-4.2c0-3.8-3.8-6.4-8.5-6.4z"/><circle cx="7.8" cy="11" r="1"/><circle cx="10.2" cy="7.6" r="1"/><circle cx="14.4" cy="7.4" r="1"/></svg>',
      book: '<svg viewBox="0 0 24 24"><path d="M4.5 5.2A2.2 2.2 0 0 1 6.7 3H19v15.2H6.7a2.2 2.2 0 0 0-2.2 2.2z"/><path d="M4.5 18.4A2.2 2.2 0 0 1 6.7 16H19"/><path d="M9 7.6h5.5M9 11h3.5"/></svg>',
      grid: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5" rx="1.7"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.7"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.7"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.7"/></svg>',
      modules: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="4.2" rx="1.8"/><rect x="4" y="10.2" width="10.5" height="4.2" rx="1.8"/><rect x="4" y="16.4" width="13" height="4.2" rx="1.8"/><circle cx="18.5" cy="12.3" r="1.3"/><circle cx="19.2" cy="18.5" r="1.3"/></svg>',
      paste: '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="12" height="15" rx="2"/><path d="M9.2 5V3.8h5.6V5M9 11h6M9 14.6h4"/></svg>',
      sync: '<svg viewBox="0 0 24 24"><path d="M4.5 11a7.7 7.7 0 0 1 13.1-4.3L20 9"/><path d="M20 4.5V9h-4.5"/><path d="M19.5 13a7.7 7.7 0 0 1-13.1 4.3L4 15"/><path d="M4 19.5V15h4.5"/></svg>',
      database: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="5.6" rx="7" ry="2.8"/><path d="M5 5.6v6c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8v-6"/><path d="M5 11.6v6c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8v-6"/></svg>',
      info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.2M12 7.8h.01"/></svg>',
      profile: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4.8 20c.5-3.6 3.5-5.9 7.2-5.9s6.7 2.3 7.2 5.9"/></svg>',
      lock: '<svg viewBox="0 0 24 24"><rect x="5.5" y="10.5" width="13" height="9.5" rx="2.2"/><path d="M8.4 10.5V8a3.6 3.6 0 0 1 7.2 0v2.5"/></svg>',
      minus: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>',
      plus: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
      drag: '<svg viewBox="0 0 24 24"><path d="M8 7h.01M8 12h.01M8 17h.01M16 7h.01M16 12h.01M16 17h.01"/></svg>'
    };
    function buildMobileSettingsShell(box) {
      if (!box || box.querySelector('.m-set-shell')) return;
      var body = box.querySelector('.set-body'); if (!body) return;
      box.classList.add('m-settings-ready');
      function findSec(title) {
        var found = null;
        $$('.set-sec', body).forEach(function (sec) {
          var h = sec.querySelector('h4');
          if (!found && h && String(h.textContent || '').trim() === title) found = sec;
        });
        return found;
      }
      function secForPage(page) { var t = M_SET_PAGE_SEC[page]; return t ? findSec(t) : null; }
      var shell = document.createElement('div');
      shell.className = 'm-set-shell';
      shell.innerHTML =
        '<header class="m-set-head">' +
          '<button type="button" class="m-set-head-btn" id="mSetBackBtn" aria-label="关闭设置">' + M_SET_ICONS.close + '</button>' +
          '<h2 id="mSetHeadTitle">设置</h2>' +
        '</header>' +
        '<div class="m-set-scroll" id="mSetScroll">' +
          '<div class="m-set-home" id="mSetHome"></div>' +
          '<div class="m-set-sub" id="mSetSub" hidden><div class="m-set-sub-body" id="mSetSubBody"></div></div>' +
        '</div>';
      box.appendChild(shell);
      var homeEl = $('#mSetHome', shell), subEl = $('#mSetSub', shell), subBody = $('#mSetSubBody', shell);
      var titleEl = $('#mSetHeadTitle', shell), backBtn = $('#mSetBackBtn', shell), scrollEl = $('#mSetScroll', shell);
      var curPage = 'home';
      function profileName() { var inp = $('#setUserName', body); return (inp && inp.value.trim()) || '云猫笔记'; }
      function profileAvatarHTML() { var pv = $('#setAvatarPreview', body); return pv ? pv.innerHTML : esc(profileName().slice(0, 1)); }
      function rowHTML(page, label, desc, iconKey) {
        return '<button type="button" class="m-set-entry" data-set-page="' + page + '">' +
          '<span class="m-set-ic">' + (M_SET_ICONS[iconKey] || M_SET_ICONS.info) + '</span>' +
          '<span class="m-set-entry-txt"><b>' + label + '</b><em>' + desc + '</em></span>' +
          '<span class="m-set-chev">' + M_SET_ICONS.chev + '</span></button>';
      }
      function buildHome() {
        var html = '';
        if (secForPage('profile')) {
          html += '<button type="button" class="m-set-profile" data-set-page="profile">' +
            '<span class="m-set-avatar" id="mSetHomeAvatar">' + profileAvatarHTML() + '</span>' +
            '<span class="m-set-profile-txt"><b id="mSetHomeName">' + esc(profileName()) + '</b><em>本地优先，数据仅存本机</em></span>' +
            '<span class="m-set-chev">' + M_SET_ICONS.chev + '</span></button>';
        }
        var groups = [
          { title: '', items: [
            { page: 'kb', label: '知识库', desc: '管理知识库、新建与删除', icon: 'book' },
            { page: 'appearance', label: '外观', desc: '主题、字号、底栏与滑动隐藏标题栏', icon: 'palette' },
            { page: 'features', label: '功能', desc: '小记、待办、日程、项目等模块', icon: 'grid' },
            { page: 'tabs', label: '底部功能', desc: '自定义底部导航与排序', icon: 'modules' },
            { page: 'paste', label: '粘贴', desc: '外部图片压缩与画质', icon: 'paste' }
          ] },
          { title: '同步与数据', items: [
            { page: 'sync', label: '手机同步', desc: '扫码、OSS、仅 Wi‑Fi 自动同步', icon: 'sync' },
            { page: 'storage', label: '数据与存储', desc: '占用、历史版本与重置', icon: 'database' }
          ] },
          { title: '其他', items: [
            { page: 'about', label: '关于云猫笔记', desc: '版本、检查更新与更新日志', icon: 'info' }
          ] }
        ];
        groups.forEach(function (g) {
          var items = g.items.filter(function (it) { return it.page === 'tabs' || !!secForPage(it.page); });
          if (!items.length) return;
          if (g.title) html += '<div class="m-set-cap">' + g.title + '</div>';
          html += '<div class="m-set-card">' + items.map(function (it) { return rowHTML(it.page, it.label, it.desc, it.icon); }).join('') + '</div>';
        });
        homeEl.innerHTML = html;
      }
      function showHome() {
        while (subBody.firstChild) body.appendChild(subBody.firstChild);
        curPage = 'home';
        shell.classList.remove('m-set-sub-open');
        subEl.hidden = true; homeEl.hidden = false;
        buildHome();
        titleEl.textContent = '设置';
        backBtn.innerHTML = M_SET_ICONS.close; backBtn.setAttribute('aria-label', '关闭设置');
        scrollEl.scrollTop = 0;
      }
      function openPage(page) {
        if (page === 'tabs') { openTabsPage(); return; }
        if (page === 'home') { showHome(); return; }
        var sec = secForPage(page); if (!sec) return;
        while (subBody.firstChild) body.appendChild(subBody.firstChild);
        subBody.innerHTML = '';
        sec.style.display = '';
        subBody.appendChild(sec);
        curPage = page;
        homeEl.hidden = true; subEl.hidden = false;
        shell.classList.add('m-set-sub-open');
        titleEl.textContent = M_SET_PAGE_LABEL[page] || '设置';
        backBtn.innerHTML = M_SET_ICONS.back; backBtn.setAttribute('aria-label', '返回');
        scrollEl.scrollTop = 0;
        if (page === 'kb') enhanceKbSettingsPage(sec);
        haptic(4);
      }
      function enhanceKbSettingsPage(sec) {
        if (!sec || sec.__mKbEnhanced) return;
        sec.__mKbEnhanced = true;
        var list = $('#kbMgrList', sec);
        if (list) list.classList.add('m-kb-mgr-list');
        var btn = $('#setNewKb', sec);
        if (btn) {
          var row = btn.closest('.set-row');
          if (row) {
            row.classList.add('m-kb-set-newrow');
            row.addEventListener('click', function (e) {
              if (e.target && e.target.closest && e.target.closest('button')) return;
              try { btn.click(); } catch (err) { }
            });
          }
        }
      }
      // 设置内「新建知识库」/ 编辑知识库来源标记（供取消/保存后回到知识库设置页）
      subBody.addEventListener('click', function (e) {
        if (!e.target || !e.target.closest) return;
        if (e.target.closest('#setNewKb')) window.__mKbNewFromSettings = true;
        var krow = e.target.closest('.kb-mgr-row[data-set-kb]');
        if (krow) {
          window.__mKbSettingsReturn = true;
          clearTimeout(window.__mKbSettingsReturnTimer);
          window.__mKbSettingsReturnTimer = setTimeout(function () { window.__mKbSettingsReturn = false; }, 1600);
        }
      }, true);
      function tabsIcon(key) { return tabMiniSvg(key); }
      function btRow(t) {
        var isNote = t.key === 'notes';
        var isMine = t.key === 'mine';
        var op = isNote
          ? '<span class="m-bt-op locked" aria-label="固定第一位">' + M_SET_ICONS.lock + '</span>'
          : isMine
            ? '<button type="button" class="m-bt-op minus" data-bt-remove-mine="1" aria-label="停用我的">' + M_SET_ICONS.minus + '</button>'
            : '<button type="button" class="m-bt-op minus" data-bt-remove="' + t.key + '" aria-label="移除' + t.label + '">' + M_SET_ICONS.minus + '</button>';
        var drag = isNote
          ? '<span class="m-bt-drag static" aria-label="固定第一位"></span>'
          : isMine
            ? '<span class="m-bt-drag static" aria-label="固定在最后">' + M_SET_ICONS.lock + '</span>'
            : '<span class="m-bt-drag" data-bt-drag="1" aria-label="拖动排序">' + M_SET_ICONS.drag + '</span>';
        return '<div class="m-bt-row" data-tab="' + t.key + '">' + op +
          '<span class="m-bt-ico">' + tabsIcon(t.key) + '</span>' +
          '<span class="m-bt-info"><b>' + t.label + '</b><em>' + t.desc + '</em></span>' + drag + '</div>';
      }
      function btAddRow(t, isMine) {
        var addAttr = isMine ? 'data-bt-add-mine="1"' : 'data-bt-add="' + t.key + '"';
        var addLabel = isMine ? '启用我的' : '添加' + t.label;
        return '<div class="m-bt-row" data-tab="' + t.key + '">' +
          '<button type="button" class="m-bt-op plus" ' + addAttr + ' aria-label="' + addLabel + '">' + M_SET_ICONS.plus + '</button>' +
          '<span class="m-bt-ico">' + tabsIcon(t.key) + '</span>' +
          '<span class="m-bt-info"><b>' + t.label + '</b><em>' + t.desc + '</em></span>' +
          '<span class="m-bt-drag static">' + M_SET_ICONS.drag + '</span></div>';
      }
      function renderTabsEditor() {
        var enabled = window.__mBottomTabsGet ? window.__mBottomTabsGet() : ['notes', 'memo', 'schedule', 'todo', 'projects'];
        var mineOn = !!(window.__mBottomTabsMineGet && window.__mBottomTabsMineGet());
        var enabledSet = {};
        enabled.forEach(function (k) { enabledSet[k] = 1; });
        var on = enabled.map(function (k) { var m = M_SET_TAB_META.filter(function (x) { return x.key === k; })[0]; return m || { key: k, label: k, desc: '' }; });
        var off = M_SET_TAB_META.filter(function (x) { return !enabledSet[x.key]; });
        var html = '<div class="m-bt-cap">已启用 · 拖动右侧手柄调整顺序（固定项除外）</div>' +
          '<div class="m-bt-card" id="mBtEnabled">' + on.map(function (t) { return btRow(t); }).join('') +
          (mineOn ? btRow(M_SET_MINE_META) : '') + '</div>';
        if (!mineOn) off = off.concat([M_SET_MINE_META]);
        if (off.length) html += '<div class="m-bt-cap">未启用</div><div class="m-bt-card" id="mBtDisabled">' +
          off.map(function (t) { return btAddRow(t, t.key === 'mine'); }).join('') + '</div>';
        var tip = '至少保留 4 个功能；「我的」不参与排序，固定在最后；底栏最多展示 5 项，超过 5 项时第 5 项及之后（含「我的」）收进「更多」';
        html += '<div class="m-bt-tip">' + M_SET_ICONS.info + '<span>' + tip + '</span></div>';
        subBody.innerHTML = html;
      }
      function openTabsPage() {
        while (subBody.firstChild) body.appendChild(subBody.firstChild);
        curPage = 'tabs';
        homeEl.hidden = true; subEl.hidden = false;
        shell.classList.add('m-set-sub-open');
        titleEl.textContent = '底部功能';
        backBtn.innerHTML = M_SET_ICONS.back; backBtn.setAttribute('aria-label', '返回');
        scrollEl.scrollTop = 0;
        renderTabsEditor();
        haptic(4);
      }
      subBody.addEventListener('click', function (e) {
        if (curPage !== 'tabs') return;
        var rmMine = e.target.closest('[data-bt-remove-mine]');
        if (rmMine) {
          if (window.__mBottomTabsMineSet) window.__mBottomTabsMineSet(false);
          renderTabsEditor(); haptic(6); return;
        }
        var addMine = e.target.closest('[data-bt-add-mine]');
        if (addMine) {
          if (window.__mBottomTabsMineSet) window.__mBottomTabsMineSet(true);
          renderTabsEditor(); haptic(6); return;
        }
        var rm = e.target.closest('[data-bt-remove]');
        if (rm) {
          var k = rm.dataset.btRemove, list = window.__mBottomTabsGet();
          if (list.length <= 4) { hostToast('至少保留 4 个底部功能'); return; }
          window.__mBottomTabsSet(list.filter(function (x) { return x !== k; }));
          renderTabsEditor(); haptic(6); return;
        }
        var add = e.target.closest('[data-bt-add]');
        if (add) {
          var k2 = add.dataset.btAdd, list2 = window.__mBottomTabsGet();
          if (list2.indexOf(k2) === -1) list2.push(k2);
          window.__mBottomTabsSet(list2);
          renderTabsEditor(); haptic(6); return;
        }
      });
      var btDrag = null;
      function finishDrag() {
        if (!btDrag) return;
        var card = btDrag.card, row = btDrag.row;
        row.classList.remove('dragging');
        var enabledOrder = $$('.m-bt-row', card).map(function (r) { return r.dataset.tab; }).filter(function (k) { return k !== 'mine'; });
        btDrag = null;
        window.__mBottomTabsSet(enabledOrder);
        renderTabsEditor();
      }
      subBody.addEventListener('pointerdown', function (e) {
        if (curPage !== 'tabs') return;
        var h = e.target.closest('[data-bt-drag]'); if (!h || h.classList.contains('static')) return;
        var row = h.closest('.m-bt-row'); if (!row || row.dataset.tab === 'notes' || row.dataset.tab === 'mine') return;
        e.preventDefault();
        btDrag = { row: row, card: row.parentElement };
        row.classList.add('dragging');
        try { h.setPointerCapture(e.pointerId); } catch (err) { }
      });
      subBody.addEventListener('pointermove', function (e) {
        if (!btDrag || !btDrag.row) return;
        e.preventDefault();
        var el = document.elementFromPoint(e.clientX, e.clientY);
        var over = el && el.closest ? el.closest('.m-bt-row') : null;
        if (!over || over === btDrag.row || over.parentElement !== btDrag.card || over.dataset.tab === 'notes' || over.dataset.tab === 'mine') return;
        var rect = over.getBoundingClientRect();
        btDrag.card.insertBefore(btDrag.row, e.clientY > rect.top + rect.height / 2 ? over.nextSibling : over);
      });
      subBody.addEventListener('pointerup', finishDrag);
      subBody.addEventListener('pointercancel', finishDrag);
      backBtn.addEventListener('click', function () {
        if (curPage === 'home') { try { closeModal(); } catch (e) { } }
        else { showHome(); haptic(4); }
      });
      homeEl.addEventListener('click', function (e) {
        var r = e.target.closest('[data-set-page]'); if (!r) return;
        openPage(r.dataset.setPage);
      });
      box.__mOpenSetPage = function (page) { if (page === 'tabs') openTabsPage(); else openPage(page); };
      shell.__mGoHome = showHome;
      shell.__mPage = function () { return curPage; };
      window.__mSetBack = function () {
        var s = document.querySelector('.modal.settings-modal .m-set-shell');
        if (!s || !s.__mPage || s.__mPage() === 'home') return false;
        if (s.__mGoHome) s.__mGoHome();
        return true;
      };
      showHome();
    }
    function injectMobileSettingsSync() {
      var box = document.querySelector('.modal.settings-modal');
      if (!box) return;
      try { pruneMobileSettings(box); } catch (e) { }
      try { injectMobileAppearanceRow(box); } catch (e) { }
      try { injectMobileUpdateRow(box); } catch (e) { }
      var body = box.querySelector('.set-body'), nav = box.querySelector('.set-nav');
      if (!body || !nav) return;
      if (body.querySelector('#mSetQrSyncSec')) {
        var w0 = $('#mSetWifiOnlySw', body);
        if (w0) { try { w0.checked = window.MobileSyncV2.loadConfig().wifiOnly !== false; } catch (e) { } }
        try { buildMobileSettingsShell(box); } catch (e) { }
        return;
      }
      var sec = document.createElement('div');
      sec.className = 'set-sec';
      sec.id = 'mSetQrSyncSec';
      sec.style.display = 'none';
      var wifiOnlyNow = true;
      try { wifiOnlyNow = window.MobileSyncV2.loadConfig().wifiOnly !== false; } catch (e) { }
      sec.innerHTML =
        '<h4>手机同步</h4>' +
        '<div class="set-row" id="mSetScanRow">' +
          '<div class="st"><b>扫一扫</b><span>扫描电脑端二维码，增量同步新增和修改的内容</span></div>' +
          '<button type="button" class="mbtn primary" id="mSetScanBtn">扫一扫</button>' +
        '</div>' +
        '<div class="set-row" id="mSetSyncPageRow">' +
          '<div class="st"><b>同步中心</b><span>OSS / 局域网、图片、自动同步与日志</span></div>' +
          '<button type="button" class="mbtn" id="mSetSyncPageBtn">打开</button>' +
        '</div>' +
        '<div class="set-row" id="mSetWifiOnlyRow">' +
          '<div class="st"><b>仅 Wi-Fi 自动同步</b><span>关闭后移动数据也会自动同步</span></div>' +
          '<label class="sw"><input type="checkbox" id="mSetWifiOnlySw"' + (wifiOnlyNow ? ' checked' : '') + '><i></i></label>' +
        '</div>';
      body.appendChild(sec);
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'set-nav-item';
      item.textContent = '手机同步';
      item.dataset.mSyncNav = '1';
      nav.appendChild(item);
      item.addEventListener('click', function () {
        $$('.set-nav-item', nav).forEach(function (x) { x.classList.toggle('on', x === item); });
        $$('.set-sec', body).forEach(function (s) { s.style.display = s === sec ? '' : 'none'; });
        haptic(4);
      });
      nav.addEventListener('click', function (e) {
        var t = e.target && e.target.closest ? e.target.closest('.set-nav-item') : null;
        if (t && t !== item) sec.style.display = 'none';
      }, true);
      var scanBtn = $('#mSetScanBtn', sec);
      if (scanBtn) scanBtn.addEventListener('click', function () { haptic(8); openQrScanFlow(); });
      var pageBtn = $('#mSetSyncPageBtn', sec);
      if (pageBtn) pageBtn.addEventListener('click', function () { closeModal(); showSyncPage(); });
      var scanRow = $('#mSetScanRow', sec);
      if (scanRow) scanRow.addEventListener('click', function (e) {
        if (e.target && e.target.closest && e.target.closest('button')) return;
        haptic(8); openQrScanFlow();
      });
      var wifiSw = $('#mSetWifiOnlySw', sec);
      if (wifiSw) wifiSw.addEventListener('change', function () {
        try {
          var E2 = window.MobileSyncV2;
          if (E2) {
            var cfg = E2.loadConfig();
            cfg.wifiOnly = !!wifiSw.checked;
            E2.saveConfig(cfg);
          }
          if (window.MobileSyncUI && typeof window.MobileSyncUI.restartAuto === 'function') window.MobileSyncUI.restartAuto();
          if (window.MobileSyncUI && typeof window.MobileSyncUI.refreshSummary === 'function') window.MobileSyncUI.refreshSummary();
        } catch (e) { }
        haptic(6);
      });
      try { buildMobileSettingsShell(box); } catch (e) { }
    }
    function installMobileSettingsHook() {
      // 记录知识库编辑弹窗来源：保存 / 取消后回到设置的「知识库」页，而不是设置首页
      if (typeof window.openKbSettings === 'function' && !window.openKbSettings.__mSyncWrapped) {
        var origKbSet = window.openKbSettings;
        var wrappedKbSet = function (kbId, opts) {
          if (opts && opts.fromSettings) {
            window.__mKbSettingsReturn = true;
            clearTimeout(window.__mKbSettingsReturnTimer);
            window.__mKbSettingsReturnTimer = setTimeout(function () { window.__mKbSettingsReturn = false; }, 1600);
          }
          return origKbSet.apply(this, arguments);
        };
        wrappedKbSet.__mSyncWrapped = true;
        window.openKbSettings = wrappedKbSet;
      }
      // 从设置里新建知识库：取消时回到设置的「知识库」页
      if (typeof window.newKbModal === 'function' && !window.newKbModal.__mSyncWrapped) {
        var origNewKb = window.newKbModal;
        var wrappedNewKb = function () {
          var fromSet = !!window.__mKbNewFromSettings;
          window.__mKbNewFromSettings = false;
          var r = origNewKb.apply(this, arguments);
          if (fromSet) {
            try {
              var nbox = document.getElementById('modal');
              var nCancel = nbox && nbox.querySelector('[data-cancel]');
              if (nCancel) {
                nCancel.onclick = function (ev) {
                  if (ev) ev.preventDefault();
                  try { closeModal(); } catch (e) { }
                  window.__mKbSettingsReturn = true;
                  clearTimeout(window.__mKbSettingsReturnTimer);
                  window.__mKbSettingsReturnTimer = setTimeout(function () { window.__mKbSettingsReturn = false; }, 1600);
                  try { if (typeof openSettings === 'function') openSettings(); } catch (e2) { }
                };
              }
            } catch (e3) { }
          }
          return r;
        };
        wrappedNewKb.__mSyncWrapped = true;
        window.newKbModal = wrappedNewKb;
      }
      if (typeof window.openSettings === 'function' && !window.openSettings.__mSyncWrapped) {
        var orig = window.openSettings;
        var wrapped = function () {
          var r = orig.apply(this, arguments);
          try { injectMobileSettingsSync(); } catch (e) { }
          try {
            if (window.__mKbSettingsReturn) {
              window.__mKbSettingsReturn = false;
              clearTimeout(window.__mKbSettingsReturnTimer);
              var sbox = document.querySelector('.modal.settings-modal');
              if (sbox && typeof sbox.__mOpenSetPage === 'function') sbox.__mOpenSetPage('kb');
            }
          } catch (e2) { }
          return r;
        };
        wrapped.__mSyncWrapped = true;
        window.openSettings = wrapped;
      }
      try { injectMobileSettingsSync(); } catch (e) { }
    }

    function watchSettingsModal() {
      var modal = document.getElementById('modal');
      if (!modal || modal.__mSyncObserver) return;
      try {
        var mo = new MutationObserver(function () {
          try { injectMobileSettingsSync(); } catch (e) { }
        });
        mo.observe(modal, { childList: true });
        modal.__mSyncObserver = mo;
      } catch (e) { }
    }
    function initMobileSync() {
      installMobileSettingsHook();
      watchSettingsModal();
      // 侧边栏「工具」下不再放电脑同步入口（统一收敛到 设置 → 手机同步）
      var oldSyncBtn = $('#mNavSync');
      if (oldSyncBtn && oldSyncBtn.parentNode) oldSyncBtn.parentNode.removeChild(oldSyncBtn);
      var pg = $('#mSyncPage');
      if (!pg) {
        pg = document.createElement('div');
        pg.id = 'mSyncPage';
        pg.className = 'm-sync-page';
        pg.hidden = true;
        pg.innerHTML =
          '<div class="m-sync-top">' +
            '<button type="button" class="m-icon-btn" id="mSyncBack" aria-label="返回"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>' +
            '<b>电脑同步</b><span></span>' +
          '</div>' +
          '<div class="m-sync-scroll" id="mSyncScroll">' +
            '<div class="m-sync-perm" id="mSyncPermCard" hidden>' +
              '<div class="m-sync-perm-txt"><b>需要「本地网络」权限</b><span>连接同一 Wi-Fi 下的电脑需要开启本地网络权限；请允许，或到系统设置中开启。</span></div>' +
              '<div class="m-sync-perm-acts">' +
                '<button type="button" class="m-sync-perm-btn" id="mSyncPermBtn">允许访问</button>' +
                '<button type="button" class="m-sync-perm-btn ghost" id="mSyncPermSettingsBtn">系统设置</button>' +
              '</div>' +
            '</div>' +
            '<div class="m-sync-hero">' +
              '<span class="m-sync-hero-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><rect x="7.5" y="7.5" width="3.5" height="3.5" rx=".6"/><rect x="13" y="7.5" width="3.5" height="3.5" rx=".6"/><rect x="7.5" y="13" width="3.5" height="3.5" rx=".6"/><path d="M13 13h1.5v1.5H13zM15 15h1.5v1.5H15zM13 16.5h1.5M16.5 13v1.5"/></svg></span>' +
              '<h2>从电脑同步到手机</h2>' +
              '<p>同一 Wi-Fi 下，扫描电脑端生成的同步二维码，把电脑上的最新数据同步到手机；也可以手动填写地址或导入备份文件。</p>' +
            '</div>' +
            '<div class="m-sync-card m-sync-scan-card">' +
              '<div class="m-sync-step"><span>1</span>扫一扫电脑同步二维码</div>' +
              '<p class="m-sync-p">电脑端打开「设置 → 手机同步 → 生成同步二维码」，用手机扫描电脑屏幕上的二维码。</p>' +
              '<button type="button" class="m-sync-scan-btn" id="mSyncScanBtn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M7 12h10M12 7v10"/></svg>扫一扫</button>' +
              '<p class="m-sync-hint">扫码后可选「覆盖手机端」或「与手机端数据合并」，还可选择是否同步图片。</p>' +
            '</div>' +
            '<div class="m-sync-status" id="mSyncStatus" hidden></div>' +
            '<div class="m-sync-preview" id="mSyncPreview" hidden></div>' +
            '<div class="m-sync-card">' +
              '<div class="m-sync-step"><span>或</span>手动连接 / 导入备份文件</div>' +
              '<p class="m-sync-p">旧版电脑端可在项目根目录运行 <code>node mobile/pc-sync.mjs</code>，再填写终端显示的地址；也可以选择电脑导出的备份 JSON。</p>' +
              '<div class="m-sync-addr">' +
                '<input id="mSyncAddr" type="url" inputmode="url" placeholder="192.168.1.8:8787" autocomplete="off" spellcheck="false" autocapitalize="off">' +
                '<button type="button" id="mSyncConnect">连接</button>' +
              '</div>' +
              '<input type="file" id="mSyncFile" accept=".json,application/json" hidden>' +
              '<button type="button" class="m-sync-outline-btn" id="mSyncPickFile">选择备份文件</button>' +
            '</div>' +
            '<div class="m-sync-note">最近同步：<span id="mSyncLast">尚未同步</span><br>同步范围：笔记、目录、日程、小记、待办、项目、联系人与设置；可在同步前选择是否同步图片<br>手机端数据存放在应用私有 SQLite 数据库（cloudcat.db），大数据库也可保存</div>' +
          '</div>';
        document.body.appendChild(pg);
        var back = $('#mSyncBack'); if (back) back.addEventListener('click', function () { hideSyncPage(); haptic(4); });
        var scan = $('#mSyncScanBtn'); if (scan) scan.addEventListener('click', function () { haptic(8); openQrScanFlow(); });
        var permBtn = $('#mSyncPermBtn'); if (permBtn) permBtn.addEventListener('click', function () { haptic(6); requestLocalNetPermission(); });
        var permSetBtn = $('#mSyncPermSettingsBtn'); if (permSetBtn) permSetBtn.addEventListener('click', function () {
          haptic(6);
          var api = localNetApi();
          if (api && typeof api.openAppSettings === 'function') { try { api.openAppSettings(); } catch (e) { } }
        });
        var con = $('#mSyncConnect'); if (con) con.addEventListener('click', connectPcSync);
        var addr = $('#mSyncAddr');
        if (addr) addr.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addr.blur(); connectPcSync(); } });
        var pick = $('#mSyncPickFile'), file = $('#mSyncFile');
        if (pick && file) {
          pick.addEventListener('click', function () { file.value = ''; file.click(); });
          file.addEventListener('change', function () {
            var f = file.files && file.files[0]; if (!f) return;
            var rd = new FileReader();
            rd.onload = function () {
              try {
                var json = JSON.parse(String(rd.result || ''));
                var snap = validateSyncSnapshot(json);
                if (!snap) throw new Error('bad');
                setSyncStatus('已读取备份文件：' + f.name, 'ok');
                renderSyncPreview(snap, 'file', null);
              } catch (e) { setSyncStatus('文件格式不正确，请选择云猫笔记导出的备份 JSON', 'err'); }
            };
            rd.onerror = function () { setSyncStatus('读取文件失败', 'err'); };
            rd.readAsText(f);
          });
        }
      }
    }

    /* ---------- 搜索/筛选状态 ---------- */
    var mScreen = 'notes';
    var mDocOpen = false;
    var mReturnView = null;
    var mDocEditing = false;      // 笔记页：默认只读阅读模式，点「编辑」才可改
    var mDocEditId = '';          // 当前应用了阅读/编辑状态的文档 id
    var mDocPrevScreen = 'notes';
    var mDocEditableState = '';
    var mReadEditableSaved = null; // 阅读模式临时改 contenteditable 的原值（只存内存，绝不写进正文 DOM）
    var mEditNext = false;        // 新建笔记进入编辑态
    var mNotesQuery = '';
    var mNotesFilter = 'all';
    var mHomeSig = '';
    var mHomeScrollKey = '';
    var mMediaIndex = {};
    var mMediaIndexLoaded = false;
    var mEditSyncPending = false;

    /* ---------- 笔记首页渲染 ---------- */
    var ICON = {
      doc: '<svg viewBox="0 0 24 24"><path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4"/><path d="M9 12.5h6M9 16h4"/></svg>',
      mind: '<svg viewBox="0 0 24 24"><circle cx="6.5" cy="12" r="2.5"/><circle cx="17" cy="6.5" r="2.5"/><circle cx="17" cy="17.5" r="2.5"/><path d="M8.8 10.8l6-3.2M8.8 13.2l6 3.2"/></svg>',
      board: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><rect x="7" y="8" width="5" height="3.5" rx="1"/><rect x="13" y="12.5" width="4" height="3" rx="1"/><path d="M12 9.7h1v3.5"/></svg>',
      star: '<svg viewBox="0 0 24 24"><path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/></svg>',
      pin: '<svg viewBox="0 0 24 24"><path d="M9 4h6l-.8 5.2L18 12v1.8H6V12l3.8-2.8z"/><path d="M12 13.8V20"/></svg>',
      more: '<svg viewBox="0 0 24 24"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>',
      book: '<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15.5H6.5A2.5 2.5 0 0 0 4 21z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H19"/><path d="M8.5 7.5h6M8.5 11h4"/></svg>',
      image: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.4"/><path d="M4.5 16.5l4.2-4 3.2 3 2.5-2.4 5.1 4.8"/></svg>',
      plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
    };

    /* 图片下载索引：默认不同步图片时，用来判断哪些笔记含图片并显示小图标占位 */
    function refreshMediaIndexCache() {
      mMediaIndex = {};
      try {
        if (window.MobileSyncV2 && typeof window.MobileSyncV2.loadMediaIndex === 'function') {
          mMediaIndex = window.MobileSyncV2.loadMediaIndex() || {};
        }
      } catch (e) { mMediaIndex = {}; }
      mMediaIndexLoaded = true;
    }
    function docHasRealImages(doc) {
      return !!(doc && typeof doc.content === 'string' && /<img\b/i.test(doc.content));
    }
    function docImageState(doc) {
      if (!doc) return { has: false, loaded: false };
      if (docHasRealImages(doc)) return { has: true, loaded: true };
      if (!mMediaIndexLoaded) refreshMediaIndexCache();
      var mi = mMediaIndex[String(doc.id)];
      if (mi && mi.hasImages !== false) return { has: true, loaded: false };
      return { has: false, loaded: false };
    }
    function ensureDocImageNote() {
      var meta = $('#docMeta');
      if (!meta || !meta.parentNode) return null;
      var el = $('#mDocImgNote');
      if (!el) {
        el = document.createElement('button');
        el.type = 'button';
        el.id = 'mDocImgNote';
        el.className = 'm-doc-img-note';
        el.hidden = true;
        el.innerHTML = ICON.image + '<span>含图片 · 未加载，点此去同步</span>';
        meta.parentNode.insertBefore(el, meta.nextSibling);
        el.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          if (window.MobileSyncUI && typeof window.MobileSyncUI.open === 'function') window.MobileSyncUI.open();
        });
      }
      return el;
    }
    function syncDocImageNote() {
      var el = ensureDocImageNote();
      if (!el) return;
      var doc = mScreen === 'doc' ? activeDocObj() : null;
      var info = doc && isNormalDoc(doc) ? docImageState(doc) : { has: false, loaded: false };
      var show = !!(doc && info.has && !info.loaded);
      el.hidden = !show;
    }
    var VIEW_TITLES = { all: '笔记', recent: '最近使用', star: '收藏', tags: '标签', trash: '回收站' };
    var VIEW_LABELS = { all: '全部', recent: '最近使用', star: '收藏', tags: '标签', trash: '回收站' };
    var homeSearch = $('#mNotesSearch');
    var homeClear = $('#mNotesSearchClear');
    var homeChips = $('#mNotesChips');
    var homeList = $('#mNotesList');
    var pullRefreshEl = $('#mPullRefresh');
    var pullRefreshText = $('#mPullRefreshText');
    var mPull = { sx: 0, sy: 0, dy: 0, tracking: false, busy: false, collapseTimer: 0 };
    function setPullVisual(height, cls, text, arrowDeg) {
      if (!pullRefreshEl) return;
      pullRefreshEl.classList.remove('pulling', 'loading', 'ok', 'err');
      if (cls) pullRefreshEl.classList.add(cls);
      pullRefreshEl.style.height = height + 'px';
      if (pullRefreshText && text != null) pullRefreshText.textContent = text;
      var ic = pullRefreshEl.querySelector('.m-pull-refresh-ic');
      if (ic) ic.style.transform = arrowDeg == null ? '' : ('rotate(' + arrowDeg + 'deg)');
    }
    function collapsePullRefresh(delay) {
      if (mPull.collapseTimer) { clearTimeout(mPull.collapseTimer); mPull.collapseTimer = 0; }
      var run = function () {
        mPull.collapseTimer = 0;
        if (!mPull.busy) setPullVisual(0, '', '下拉刷新', 0);
      };
      if (delay) mPull.collapseTimer = setTimeout(run, delay);
      else run();
    }
    async function runPullRefresh() {
      if (mPull.busy) return;
      mPull.busy = true;
      setPullVisual(42, 'loading', '正在从 OSS 同步…', 0);
      var ok = false, msg = '';
      try {
        if (!window.MobileSyncUI || typeof window.MobileSyncUI.pullToRefresh !== 'function') {
          throw new Error('当前版本不支持 OSS 增量同步');
        }
        var rep = await window.MobileSyncUI.pullToRefresh();
        if (rep && rep.skipped) {
          msg = '已有同步任务进行中';
        } else {
          ok = true;
          msg = rep && rep.unchanged ? '已是最新' : '同步完成';
        }
      } catch (e) {
        msg = '同步失败';
        var emsg = (e && e.message) ? e.message : String(e || '未知错误');
        setTimeout(function () { try { toast('同步失败：' + emsg); } catch (err) { } }, 0);
      }
      mPull.busy = false;
      setPullVisual(42, ok ? 'ok' : 'err', msg, 0);
      if (ok) haptic(10);
      collapsePullRefresh(ok ? 620 : 1100);
    }
    function bindNotesPullRefresh() {
      if (!home || !homeList || home.__mPullBound) return;
      home.__mPullBound = true;
      // 首页改为整页滚动（chips 随内容滚走），下拉刷新监听挂到首页滚动容器
      home.addEventListener('touchstart', function (e) {
        if (mScreen !== 'notes' || mPull.busy || e.touches.length !== 1) { mPull.tracking = false; return; }
        if (home.scrollTop > 0) { mPull.tracking = false; return; }
        var t = e.touches[0];
        var edgeZone = Math.min(52, Math.max(36, window.innerWidth * .13));
        if (t.clientX <= edgeZone) { mPull.tracking = false; return; }
        mPull.sx = t.clientX; mPull.sy = t.clientY; mPull.dy = 0; mPull.tracking = true;
      }, { passive: true });
      home.addEventListener('touchmove', function (e) {
        if (!mPull.tracking || mPull.busy) return;
        if (e.touches.length !== 1) { mPull.tracking = false; collapsePullRefresh(0); return; }
        var t = e.touches[0];
        var dy = t.clientY - mPull.sy;
        var dx = Math.abs(t.clientX - mPull.sx);
        if (home.scrollTop > 0 || dy <= 0 || (dx > 12 && dx > Math.abs(dy) * .8)) {
          mPull.tracking = false;
          collapsePullRefresh(0);
          return;
        }
        if (dy < 4) return;
        var h = Math.min(66, dy * 0.5);
        mPull.dy = h;
        if (e.cancelable) e.preventDefault();
        setPullVisual(h, 'pulling', h >= 46 ? '松手同步 OSS' : '下拉刷新', Math.min(180, (h / 46) * 180));
      }, { passive: false });
      var endPull = function () {
        if (!mPull.tracking) return;
        mPull.tracking = false;
        if (mPull.busy) return;
        if (mPull.dy >= 46) runPullRefresh();
        else collapsePullRefresh(0);
      };
      home.addEventListener('touchend', endPull, { passive: true });
      home.addEventListener('touchcancel', function () {
        mPull.tracking = false;
        if (!mPull.busy) collapsePullRefresh(0);
      }, { passive: true });
    }
    bindNotesPullRefresh();

    function fmtWhen(ts) {
      var d = new Date(ts || Date.now());
      if (isNaN(d.getTime())) return '';
      var now = new Date();
      var sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      var hh = String(d.getHours()).padStart(2, '0'), mm = String(d.getMinutes()).padStart(2, '0');
      if (sameDay) return '今天 ' + hh + ':' + mm;
      var yd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      if (d.getFullYear() === yd.getFullYear() && d.getMonth() === yd.getMonth() && d.getDate() === yd.getDate()) return '昨天 ' + hh + ':' + mm;
      if (d.getFullYear() === now.getFullYear()) return (d.getMonth() + 1) + '月' + d.getDate() + '日';
      return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
    }
    /* 性能：纯文本/摘要改为正则/分段提取，避免对每篇大文档创建 DOM 解析（原实现打开首页会对全部文档 innerHTML） */
    var mDocTextCache = Object.create(null);
    var mDocWordCache = Object.create(null);
    var mWordTimer = 0;
    function decodeHtmlEntities(str) {
      if (!str || str.indexOf('&') === -1) return str;
      str = str.replace(/&#(x?)([0-9a-fA-F]+);/g, function (m, hex, num) {
        var code = parseInt(num, hex ? 16 : 10);
        if (!isFinite(code) || code <= 0 || code > 0x10ffff) return m;
        try { return String.fromCodePoint(code); } catch (e) { return m; }
      });
      return str.replace(/&(nbsp|ensp|emsp|thinsp);/gi, ' ')
        .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
        .replace(/&apos;/gi, "'").replace(/&amp;/gi, '&');
    }
    function plainText(html) {
      var s = String(html || '');
      if (!s) return '';
      if (s.indexOf('<') === -1) return decodeHtmlEntities(s).replace(/\s+/g, ' ').trim();
      s = s.replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<(script|style|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
        .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/blockquote|\/pre|\/table|\/ul|\/ol)[^>]*>/gi, ' ')
        .replace(/<[^>]*>/g, '');
      return decodeHtmlEntities(s).replace(/\s+/g, ' ').trim();
    }
    /* 只读取开头够用的一段文字：遇到大文档/大图 dataURL 也能提前停止 */
    function plainExcerpt(html, max) {
      var s = String(html || '');
      max = max || 96;
      if (!s) return '';
      if (s.indexOf('<') === -1) {
        var direct = decodeHtmlEntities(s).replace(/\s+/g, ' ').trim();
        return direct.length > max ? direct.slice(0, max) + '…' : direct;
      }
      var n = s.length, i = 0, out = '', need = max + 16, guard = 0;
      while (i < n && out.length < need && guard++ < 6000) {
        var lt = s.indexOf('<', i);
        if (lt < 0) { out += s.slice(i, Math.min(n, i + need + 48)); break; }
        if (lt > i) {
          out += s.slice(i, Math.min(lt, i + need + 48));
          if (out.length >= need) break;
        }
        if (s.substr(lt, 4) === '<!--') {
          var ce = s.indexOf('-->', lt + 4);
          i = ce < 0 ? n : ce + 3;
          continue;
        }
        var gt = s.indexOf('>', lt + 1);
        if (gt < 0) break;
        var tag = s.slice(lt + 1, Math.min(gt, lt + 60)).toLowerCase();
        if (/^\/?(p|div|li|tr|h[1-6]|blockquote|pre|br|table|ul|ol)\b/.test(tag)) out += ' ';
        if (/^(script|style|svg|template)\b/.test(tag)) {
          var tagName = tag.match(/^[a-z]+/)[0];
          var rest = s.slice(gt + 1);
          var mm = new RegExp('</' + tagName + '\\s*>', 'i').exec(rest);
          i = mm ? gt + 1 + mm.index + mm[0].length : n;
        } else {
          i = gt + 1;
        }
      }
      out = decodeHtmlEntities(out).replace(/\s+/g, ' ').trim();
      if (out.length > max) return out.slice(0, max) + '…';
      if (i < n) return out ? out + '…' : '';
      return out;
    }
    function searchTextOf(doc) {
      if (doc && doc.id && window.__mStoreEnsureDocLoaded) {
        try { window.__mStoreEnsureDocLoaded(doc.id); } catch (e) { }
      }
      return docPlainInfo(doc);
    }
    /* 完整纯文本按文档缓存（搜索/全局搜索复用），content 引用变化后自动重算 */
    function docPlainInfo(doc) {
      var src = (doc && doc.content) || '';
      var id = (doc && doc.id) || '';
      var c = id ? mDocTextCache[id] : null;
      if (c && c.src === src) return c;
      var text = plainText(src);
      var info = { src: src, text: text, lower: text.toLowerCase() };
      if (id) mDocTextCache[id] = info;
      return info;
    }
    function docWordCountMaybe(doc) {
      var src = (doc && doc.content) || '';
      var id = (doc && doc.id) || '';
      var c = id ? mDocWordCache[id] : null;
      if (c && c.src === src) return c.count;
      if (src.length <= 30000) {
        var info = docPlainInfo(doc);
        var cnt = info.text.length;
        if (id) mDocWordCache[id] = { src: src, count: cnt };
        return cnt;
      }
      return null;
    }
    function fillWordCounts() {
      mWordTimer = 0;
      if (!homeList) return;
      var nodes = homeList.querySelectorAll('.m-doc-words[data-words-id]:not([data-done])');
      if (!nodes.length) return;
      var start = (window.performance && performance.now) ? performance.now() : Date.now();
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        var id = el.getAttribute('data-words-id');
        var doc = safe(function () { return getDoc(id); });
        if (!doc) { el.setAttribute('data-done', '1'); continue; }
        var src = doc.content || '';
        var cnt = docWordCountMaybe(doc);
        if (cnt === null) {
          var nowMs = (window.performance && performance.now) ? performance.now() : Date.now();
          if (nowMs - start > 8) { break; }
          cnt = plainText(src).length;
          mDocWordCache[id] = { src: src, count: cnt };
        }
        el.textContent = cnt + ' 字';
        el.hidden = false;
        var dot = el.previousElementSibling;
        if (dot && dot.classList.contains('m-dot')) dot.hidden = false;
        el.setAttribute('data-done', '1');
      }
      if (homeList.querySelector('.m-doc-words[data-words-id]:not([data-done])')) {
        mWordTimer = setTimeout(fillWordCounts, 24);
      }
    }
    function scheduleWordCounts() {
      if (!homeList) return;
      if (mWordTimer) { clearTimeout(mWordTimer); mWordTimer = 0; }
      if (homeList.querySelector('.m-doc-words[data-words-id]:not([data-done])')) {
        mWordTimer = setTimeout(fillWordCounts, 70);
      }
    }
    function sortDocs(list) {
      return list.slice().sort(function (a, b) {
        var pa = a.pinned ? 1 : 0, pb = b.pinned ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return (b.updatedAt || b.updated || b.createdAt || b.created || 0) - (a.updatedAt || a.updated || a.createdAt || a.created || 0);
      });
    }
    function allTagsOf(docs) {
      var set = {}, out = [];
      docs.forEach(function (d) { (d.tags || []).forEach(function (t) { var k = String(t || '').trim(); if (k && !set[k]) { set[k] = 1; out.push(k); } }); });
      return out;
    }
    function getHomeDocs(st) {
      var docs = Array.isArray(st.docs) ? st.docs : [];
      // 知识库范围：当前知识库只展示本库笔记，「全部」时展示所有知识库
      var scopeAll = !!st.kbScopeAll;
      var scopeKb = st.activeKbId || 'kb_personal';
      var inScope = function (d) {
        if (scopeAll) return true;
        var kid = (d && d.kbId && mKbGet(st, d.kbId)) ? d.kbId : 'kb_personal';
        return kid === scopeKb;
      };
      docs = docs.filter(inScope);
      var live = docs.filter(function (d) { return d && !d.deleted; });
      var dead = docs.filter(function (d) { return d && d.deleted; });
      var view = st.view || 'all';
      var q = mNotesQuery.trim().toLowerCase();
      var list = [];
      if (view === 'trash') list = sortDocs(dead);
      else if (view === 'star') list = sortDocs(live.filter(function (d) { return d.star; }));
      else if (view === 'tags') {
        var tf = st.tagFilter || '';
        list = sortDocs(live.filter(function (d) { return !tf || (d.tags || []).some(function (t) { return String(t || '').trim() === tf; }); }));
      } else if (view === 'recent') {
        var ids = st.recent || [];
        var seen = {};
        ids.forEach(function (id) { var d = safe(function () { return getDoc(id); }); if (d && !d.deleted && !seen[d.id]) { seen[d.id] = 1; list.push(d); } });
      } else {
        list = sortDocs(live);
        if (mNotesFilter === 'star') list = list.filter(function (d) { return d.star; });
        else if (mNotesFilter === 'pin') list = list.filter(function (d) { return d.pinned; });
      }
      if (q) {
        list = list.filter(function (d) {
          return String(d.title || '').toLowerCase().indexOf(q) !== -1 ||
            searchTextOf(d).lower.indexOf(q) !== -1 ||
            (d.tags || []).some(function (t) { return String(t || '').toLowerCase().indexOf(q) !== -1; });
        });
      }
      return { list: list, live: live, dead: dead, view: view };
    }
    function docCardHTML(doc, view) {
      var isTrash = view === 'trash';
      var mode = doc.mode === 'mindnote' ? 'mind' : doc.mode === 'board' ? 'board' : '';
      var ico = mode === 'mind' ? ICON.mind : mode === 'board' ? ICON.board : ICON.doc;
      var ex = plainExcerpt(doc.content, 96);
      var words = isTrash ? 0 : docWordCountMaybe(doc);
      var tags = (doc.tags || []).map(function (t) { return String(t || '').trim(); }).filter(Boolean);
      var badges = '';
      if (!isTrash) {
        var imgInfo = docImageState(doc);
        if (imgInfo.has) badges += '<span class="m-doc-badge img' + (imgInfo.loaded ? ' loaded' : '') + '" title="' + (imgInfo.loaded ? '含图片' : '含图片，未加载') + '">' + ICON.image + '</span>';
        if (doc.pinned) badges += '<span class="m-doc-badge" title="已置顶">' + ICON.pin + '</span>';
        if (doc.star) badges += '<span class="m-doc-badge star" title="已收藏">' + ICON.star + '</span>';
      }
      var foot = '<span>' + esc(fmtWhen(doc.updatedAt || doc.updated || doc.createdAt || doc.created)) + '</span>';
      if (!isTrash && words === null) foot += '<i class="m-dot" hidden></i><span class="m-doc-words" data-words-id="' + esc(doc.id) + '" hidden></span>';
      else if (!isTrash && words) foot += '<i class="m-dot"></i><span>' + words + ' 字</span>';
      if (!isTrash) {
        tags.slice(0, 2).forEach(function (t) { foot += '<span class="m-doc-tag">#' + esc(t) + '</span>'; });
        if (tags.length > 2) foot += '<span class="m-doc-tag">+' + (tags.length - 2) + '</span>';
      }
      return '<article class="m-doc-card" data-id="' + esc(doc.id) + '" tabindex="0">' +
        '<span class="m-doc-ico ' + mode + '">' + ico + '</span>' +
        '<div class="m-doc-main">' +
          '<div class="m-doc-head">' +
            '<div class="m-doc-title">' + esc(doc.title || '无标题文档') + '</div>' +
            '<span class="m-doc-badges">' + badges + '</span>' +
            '<button type="button" class="m-doc-more" aria-label="更多操作" title="更多操作">' + ICON.more + '</button>' +
          '</div>' +
          '<div class="m-doc-ex">' + esc(ex) + '</div>' +
          '<div class="m-doc-foot">' + foot + '</div>' +
        '</div>' +
      '</article>';
    }
    function renderChips(st, view, data) {
      if (view === 'all') {
        var pinned = data.live.filter(function (d) { return d.pinned; }).length;
        var star = data.live.filter(function (d) { return d.star; }).length;
        var items = [
          { chip: 'all', label: '全部', n: data.live.length },
          { chip: 'star', label: '收藏', n: star },
          { chip: 'pin', label: '置顶', n: pinned }
        ];
        homeChips.innerHTML = items.map(function (it) {
          return '<button type="button" class="m-chip' + (mNotesFilter === it.chip ? ' on' : '') + '" data-chip="' + it.chip + '">' +
            it.label + '<span class="m-chip-n">' + it.n + '</span></button>';
        }).join('');
        homeChips.hidden = false;
      } else if (view === 'tags') {
        var tags = allTagsOf(data.live);
        if (!tags.length) { homeChips.innerHTML = ''; homeChips.hidden = true; return; }
        var cur = st.tagFilter || '';
        homeChips.innerHTML = tags.map(function (t) {
          return '<button type="button" class="m-chip' + (cur === t ? ' on' : '') + '" data-tag="' + esc(t) + '">#' + esc(t) + '</button>';
        }).join('');
        homeChips.hidden = false;
      } else {
        homeChips.innerHTML = '';
        homeChips.hidden = true;
      }
    }
    function renderNotesHome(force) {
      if (!mMediaIndexLoaded) refreshMediaIndexCache();
      var st = stateRef();
      if (!st) {
        homeList.innerHTML = '<div class="m-home-empty"><b>正在读取笔记…</b><span>稍等片刻</span></div>';
        return;
      }
      var data = getHomeDocs(st);
      var view = data.view;
      var isTagView = view === 'tags';
      var title = VIEW_TITLES[view] || '笔记';
      if (isTagView && st.tagFilter) title = '#' + st.tagFilter;
      var q = mNotesQuery.trim();
      var scrollKey = [view, st.tagFilter || '', mNotesFilter, q].join('|');
      if (scrollKey !== mHomeScrollKey) {
        mHomeScrollKey = scrollKey;
        home.scrollTop = 0;
      }
      renderChips(st, view, data);
      var count = data.list.length;
      var sortLabel = view === 'recent' ? '最近打开' : view === 'trash' ? '删除时间' : '最近更新';
      var scopeName = st.kbScopeAll ? '全部知识库' : ((mKbCurrent(st) || {}).name || '个人');
      if (homeSearch) {
        var ph = st.kbScopeAll ? '搜索全部知识库' : ('搜索「' + scopeName + '」中的笔记');
        if (homeSearch.placeholder !== ph) homeSearch.placeholder = ph;
      }
      var html = '';
      if (count) {
        html += '<div class="m-home-meta"><span><b>' + (VIEW_LABELS[view] || '全部') + '</b> · ' + esc(scopeName) + ' · ' + count + ' 篇' + (q ? '（搜索）' : '') + '</span><span>' + sortLabel + '</span></div>';
        html += data.list.map(function (d) { return docCardHTML(d, view); }).join('');
      } else if (q) {
        html += '<div class="m-home-empty"><span class="m-he-ico">' + ICON.book + '</span><b>没有找到匹配的笔记</b><span>换个关键词试试</span></div>';
      } else if (isTagView && !st.tagFilter && allTagsOf(data.live).length) {
        html += '<div class="m-home-empty"><span class="m-he-ico">' + ICON.book + '</span><b>选择一个标签</b><span>在上方按标签筛选笔记</span></div>';
      } else {
        var emptyMap = {
          trash: ['回收站是空的', '删除的笔记会先放到这里'],
          star: ['还没有收藏的笔记', '在文档右上角「⋯」里可以收藏'],
          recent: ['还没有最近打开记录', '打开一篇笔记后会自动出现在这里'],
          tags: ['还没有标签', '打开笔记，在标题下方添加标签'],
          all: ['还没有筛选结果', '换个筛选条件，或新建一篇笔记']
        };
        var em = emptyMap[view] || emptyMap.all;
        if (mNotesFilter !== 'all' && view === 'all') em = mNotesFilter === 'star' ? emptyMap.star : ['还没有置顶的笔记', '长按或点「⋯」可以把重要笔记置顶'];
        var canCreate = view === 'all' || view === 'recent' || view === 'star' || view === 'tags';
        html += '<div class="m-home-empty"><span class="m-he-ico">' + ICON.book + '</span><b>' + em[0] + '</b><span>' + em[1] + '</span>' +
          (canCreate ? '<button type="button" class="m-he-btn" data-home-new>' + ICON.plus + '新建笔记</button>' : '') + '</div>';
      }
      homeList.innerHTML = html;
      scheduleWordCounts();
      mHomeSig = homeSig(st);
    }
    function homeSig(st) {
      var docs = Array.isArray(st.docs) ? st.docs : [];
      var viewNow = st.view || 'all';
      var parts = ['kb:' + (st.kbScopeAll ? '*' : (st.activeKbId || 'kb_personal')) + ':' + ((mKbCurrent(st) || {}).name || ''), viewNow, st.tagFilter || '', viewNow === 'recent' && st.recent ? st.recent.slice(0, 6).join(',') : ''];
      for (var i = 0; i < docs.length; i++) {
        var d = docs[i];
        parts.push([d.id, d.title || '', d.updatedAt || d.updated || d.created || 0, d.deleted ? 1 : 0, d.star ? 1 : 0, d.pinned ? 1 : 0, (d.tags || []).length, (d.content || '').length, mMediaIndex[String(d.id)] ? 1 : 0, d.kbId || '', d.folderId || ''].join(','));
      }
      return parts.join('|');
    }
    function refreshHomeIfNeeded() {
      if (mScreen !== 'notes') return;
      var st = stateRef();
      if (!st) { renderNotesHome(); return; }
      if (homeSig(st) !== mHomeSig) renderNotesHome();
    }
    function focusHomeSearch() {
      try {
        var inView = mScreen === 'notes';
        if (!inView) goTab('notes');
        setTimeout(function () {
          if (homeSearch) { homeSearch.focus(); try { homeSearch.select(); } catch (e) { } }
          home.scrollTop = 0;
        }, 40);
      } catch (e) { }
    }
    /* ---------- 统一右上角搜索入口（按页面场景分发） ---------- */
    function frameDoc(sel) {
      var f = $(sel);
      try { return (f && f.contentDocument) || null; } catch (e) { return null; }
    }
    function focusFrameInput(sel, inputSel, before) {
      var d = frameDoc(sel);
      if (!d) return false;
      if (typeof before === 'function') { try { before(d); } catch (e) { } }
      var el = d.querySelector(inputSel);
      if (!el) return false;
      try { el.focus(); if (el.select && el.type !== 'search') el.select(); } catch (e) { }
      return true;
    }
    function openScheduleSearch() {
      if (!root.classList.contains('m-screen-schedule')) { goTab('schedule'); }
      var box = $('#mSchedSearch');
      if (!box) {
        box = document.createElement('div');
        box.id = 'mSchedSearch';
        box.className = 'm-sched-search';
        box.hidden = true;
        box.innerHTML =
          '<div class="m-ss-bar">' +
            '<button type="button" class="m-icon-btn" id="mSsBack" aria-label="返回"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>' +
            '<div class="m-ss-input">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="6.4"/><path d="M16 16l4.3 4.3"/></svg>' +
              '<input id="mSsInput" type="search" placeholder="搜索日程、地点、备注" autocomplete="off" spellcheck="false" aria-label="搜索日程">' +
              '<button type="button" class="m-search-clear" id="mSsClear" hidden aria-label="清除搜索"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
            '</div>' +
          '</div>' +
          '<div class="m-ss-body" id="mSsBody"></div>';
        document.body.appendChild(box);
        var back = $('#mSsBack');
        if (back) back.addEventListener('click', closeScheduleSearch);
        var inp = $('#mSsInput');
        var clr = $('#mSsClear');
        if (inp) inp.addEventListener('input', function () { if (clr) clr.hidden = !inp.value; renderSchedSearch(inp.value); });
        if (clr) clr.addEventListener('click', function () { if (inp) { inp.value = ''; inp.focus(); } clr.hidden = true; renderSchedSearch(''); });
        var body = $('#mSsBody');
        if (body) body.addEventListener('click', function (e) {
          var row = e.target.closest('[data-ev-id]');
          if (!row) return;
          var ev = null;
          try { ev = eventsAll().filter(function (x) { return x.id === row.dataset.evId; })[0]; } catch (err) { }
          if (ev && typeof openCalEventView === 'function') { try { openCalEventView(ev); } catch (err) { toast('打开日程失败'); } }
        });
      }
      box.hidden = false;
      root.classList.add('m-sched-search-open');
      var input = $('#mSsInput');
      renderSchedSearch(input ? input.value : '');
      if (input) { input.value = ''; try { input.focus(); } catch (e) { } }
      if ($('#mSsClear')) $('#mSsClear').hidden = true;
    }
    function closeScheduleSearch() {
      var box = $('#mSchedSearch');
      if (box) box.hidden = true;
      root.classList.remove('m-sched-search-open');
      haptic(4);
    }
    function renderSchedSearch(q) {
      var body = $('#mSsBody');
      if (!body) return;
      var query = String(q || '').trim().toLowerCase();
      var list = [];
      try { list = eventsAll() || []; } catch (e) { list = []; }
      var hits = list.filter(function (ev) {
        if (!query) return true;
        var persons = (ev.attendees || []).concat(ev.contacts || []).map(function (p) { return (p && (p.name || p.email)) || ''; }).join(' ');
        return [ev.title || '', ev.place || '', ev.note || '', persons].join(' ').toLowerCase().indexOf(query) !== -1;
      });
      if (!hits.length) {
        body.innerHTML = '<div class="m-ss-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="6.4"/><path d="M16 16l4.3 4.3"/></svg><b>' + (query ? '没有找到匹配的日程' : '还没有日程') + '</b><span>' + (query ? '换个关键词，如会议名称、地点、参与人' : '点右下角 + 新建第一条日程') + '</span></div>';
        return;
      }
      var week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
      var html = '<div class="m-ss-count">共 ' + hits.length + ' 条日程' + (query ? ' · 关键词“' + esc(q.trim()) + '”' : '') + '</div>';
      hits.forEach(function (ev) {
        var d = String(ev.start || '').slice(0, 10);
        var dt = d ? new Date(d + 'T00:00:00') : null;
        var dateLabel = dt && !isNaN(dt.getTime()) ? (dt.getMonth() + 1) + '月' + dt.getDate() + '日 ' + week[dt.getDay()] : '未定日期';
        var time = '';
        try { time = fmtEventTime(ev); } catch (e) { }
        var col = 'var(--brand)';
        try { col = eventColor(ev) || col; } catch (e) { }
        var place = ev.place && !/^https?:\/\//i.test(ev.place) ? ' · ' + esc(ev.place) : '';
        html += '<button type="button" class="m-ss-row" data-ev-id="' + esc(ev.id || '') + '">' +
          '<span class="m-ss-dot" style="background:' + esc(col) + '"></span>' +
          '<span class="m-ss-main"><b>' + esc(ev.title || '（无标题日程）') + '</b>' +
          '<span>' + dateLabel + ' · ' + esc(time) + place + '</span></span>' +
          '<span class="m-ss-arrow"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></span>' +
        '</button>';
      });
      body.innerHTML = html;
    }
    /* ---------- 独立全局搜索页（所有功能页右上角放大镜统一入口） ---------- */
    var GS_CATS = [
      { key: 'notes', label: '笔记', icon: 'note' },
      { key: 'memo', label: '小记', icon: 'memo' },
      { key: 'projects', label: '项目', icon: 'project' },
      { key: 'reqs', label: '需求', icon: 'req' },
      { key: 'todos', label: '待办', icon: 'todo' },
      { key: 'events', label: '日程', icon: 'event' },
      { key: 'contacts', label: '联系人', icon: 'contact' }
    ];
    var GS_REQ_STATUS = { backlog: '待评审', planned: '已排期', developing: '开发中', testing: '测试中', released: '已上线', canceled: '已取消' };
    var GS_PROJ_STATUS = { planning: '规划中', active: '进行中', review: '验收中', paused: '已暂停', done: '已完成' };
    var mGsData = null;
    var mGsScope = 'all';
    function gsIcon(kind) {
      var paths = {
        note: '<path d="M7 3.5h7l4 4V20.5H7z"/><path d="M14 3.5v4h4"/><path d="M9.5 12h5M9.5 15.5h5"/>',
        memo: '<path d="M5.5 4.5h13v11.5l-4 4h-9z"/><path d="M14.5 20v-4h4"/><path d="M8.5 8.5h7M8.5 12h4.5"/>',
        project: '<rect x="3.5" y="7" width="17" height="13" rx="2.5"/><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7"/>',
        req: '<path d="M5 6h14M5 12h14M5 18h9"/><circle cx="18.5" cy="18" r="1.4"/>',
        todo: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12l2.4 2.4 4.6-5"/>',
        event: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8 3.5v3M16 3.5v3"/>',
        contact: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.6-3.4 3.3-5.2 7-5.2s6.4 1.8 7 5.2"/>',
        search: '<circle cx="11" cy="11" r="6.4"/><path d="M16 16l4.3 4.3"/>',
        back: '<path d="M15 5l-7 7 7 7"/>',
        close: '<path d="M6 6l12 12M18 6L6 18"/>',
        chev: '<path d="M9 5l7 7-7 7"/>'
      };
      return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[kind] || paths.note) + '</svg>';
    }
    function gsTokens(q) {
      return String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    }
    function gsExcerpt(text, tokens, max) {
      var raw = String(text || '').replace(/\s+/g, ' ').trim();
      if (!raw) return '';
      max = max || 64;
      var lower = raw.toLowerCase();
      var pos = -1;
      if (tokens && tokens.length) {
        for (var i = 0; i < tokens.length; i++) {
          var idx = lower.indexOf(tokens[i]);
          if (idx >= 0 && (pos < 0 || idx < pos)) pos = idx;
        }
      }
      if (pos < 0) return raw.length > max ? raw.slice(0, max - 1) + '…' : raw;
      var start = Math.max(0, pos - Math.floor(max * 0.3));
      var end = Math.min(raw.length, start + max);
      if (end - start < max) start = Math.max(0, end - max);
      return (start > 0 ? '…' : '') + raw.slice(start, end) + (end < raw.length ? '…' : '');
    }
    function gsHi(text, tokens) {
      var raw = String(text == null ? '' : text);
      if (!tokens || !tokens.length) return esc(raw);
      var re = new RegExp('(' + tokens.map(function (t) { return String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'gi');
      var out = '', last = 0, m;
      while ((m = re.exec(raw))) {
        if (m.index > last) out += esc(raw.slice(last, m.index));
        out += '<mark>' + esc(m[0]) + '</mark>';
        last = m.index + m[0].length;
        if (!m[0].length) re.lastIndex++;
      }
      return out + esc(raw.slice(last));
    }
    function gsFmtEventTime(ev) {
      var start = String(ev.start || '');
      var day = start.slice(0, 10);
      var disp = day;
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
        var p = day.split('-');
        disp = (+p[1]) + '月' + (+p[2]) + '日';
      }
      if (ev.allDay) return disp ? disp + ' 全天' : '全天';
      var t = start.slice(11, 16);
      var t2 = String(ev.end || '').slice(11, 16);
      if (!t) return disp;
      return disp + ' ' + t + (t2 && t2 !== t ? '–' + t2 : '');
    }
    function gsDefaultScope() {
      // 从哪个功能页进入搜索，默认停留在对应页签；无对应分类时回落到「全部」
      var map = { notes: 'notes', doc: 'notes', memo: 'memo', schedule: 'events', todo: 'todos', projects: 'projects', contacts: 'contacts' };
      return map[mScreen] || 'all';
    }
    function gsMemoList() {
      // 优先读取已加载小记 iframe 的实时数据；未加载时从 localStorage 兜底
      try {
        var f = $('#notesPane iframe');
        var api = f && f.contentWindow && f.contentWindow.MemoModule;
        if (api && typeof api.getData === 'function') {
          var d = api.getData();
          if (d && Array.isArray(d.memos)) return d.memos;
        }
      } catch (e) { }
      try {
        var st = stateRef && stateRef();
        if (st && st.memoData && Array.isArray(st.memoData.memos)) return st.memoData.memos;
      } catch (e) { }
      try {
        var raw = localStorage.getItem('memo.v1');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.memos)) return parsed.memos;
        }
      } catch (e) { }
      return [];
    }
    function gsMemoTitle(content) {
      var lines = String(content || '').replace(/\r/g, '').split('\n');
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].replace(/^\s*[-*]\s*(\[[ xX]\]\s*)?/, '').trim();
        if (!line) continue;
        return line.length > 34 ? line.slice(0, 33) + '…' : line;
      }
      return '';
    }
    function gsCollect() {
      var st = stateRef() || {};
      var data = { notes: [], memo: [], projects: [], reqs: [], todos: [], events: [], contacts: [] };
      var folderName = {};
      (st.folders || []).forEach(function (f) { if (f && f.id) folderName[f.id] = f.name || '未分组'; });
      (st.docs || []).forEach(function (d) {
        if (!d || d.deleted) return;
        data.notes.push({
          id: d.id, title: d.title || '无标题文档',
          text: searchTextOf(d).text,
          tags: (d.tags || []).map(function (t) { return '#' + String(t || '').replace(/^#+/, ''); }).join(' '),
          folder: folderName[d.folderId] || '未分组',
          updated: d.updatedAt || d.updated || d.createdAt || d.created || 0
        });
      });
      gsMemoList().forEach(function (m) {
        if (!m) return;
        var content = String(m.content || '');
        var images = Array.isArray(m.images) ? m.images.length : 0;
        data.memo.push({
          id: m.id, content: content, images: images, pinned: !!m.pinned,
          updated: m.updatedAt || m.createdAt || 0
        });
      });
      var projects = (st.projectsData && st.projectsData.projects) || [];
      projects.forEach(function (p) {
        if (!p) return;
        data.projects.push({
          id: p.id, name: p.name || '未命名项目', key: p.key || '', status: p.status || '',
          owner: p.owner || '', desc: p.desc || '',
          members: (p.members || []).map(function (m) { return (m && (m.name || m)) || ''; }).join(' '),
          updated: p.updatedAt || 0
        });
        (p.requirements || []).forEach(function (r, i) {
          if (!r) return;
          var no = i + 1;
          var code = 'REQ-' + (no < 10 ? '0' + no : String(no));
          var roles = (r.mainRoles && typeof r.mainRoles === 'object') ? r.mainRoles : {};
          data.reqs.push({
            id: r.id, projectId: p.id, projectName: p.name || '未命名项目', projectKey: p.key || '',
            code: code, title: r.title || '未命名需求', status: r.status || 'backlog',
            priority: r.priority || '', desc: r.desc || '',
            people: (r.people || []).join(' '),
            roles: [roles.product, roles.dev, roles.qa].filter(Boolean).join(' '),
            updated: r.updatedAt || 0
          });
        });
      });
      var td = st.todoData || {};
      var listName = {};
      (td.lists || []).forEach(function (l) { if (l && l.id) listName[l.id] = l.name || ''; });
      (td.tasks || []).forEach(function (t) {
        if (!t || t.deleted) return;
        data.todos.push({
          id: t.id, title: t.title || '未命名任务', notes: plainText(t.notes || ''),
          list: listName[t.listId] || (t.listId === 'inbox' ? '收集箱' : ''),
          due: t.due || '', done: !!t.done, tags: (t.tags || []).join(' ')
        });
      });
      var evs = [];
      try { evs = eventsAll() || []; } catch (e) { evs = st.events || []; }
      evs.forEach(function (ev) {
        if (!ev) return;
        data.events.push({
          id: ev.id, title: ev.title || '未命名日程', place: ev.place || '', note: ev.note || '',
          start: ev.start || '', end: ev.end || '', allDay: !!ev.allDay,
          contacts: (ev.contacts || []).concat(ev.attendees || []).map(function (p) { return (p && (p.name || p.email)) || p || ''; }).join(' ')
        });
      });
      try {
        var cf = $('#contactsFrame');
        var capp = cf && cf.contentWindow && cf.contentWindow.contactsApp;
        if (capp && capp.getData) {
          var cd = capp.getData();
          (cd.contacts || []).forEach(function (c) {
            if (!c || !c.name) return;
            data.contacts.push({
              id: c.id, name: c.name, dept: c.dept || '', company: c.company || '',
              phone: c.phone || '', email: c.email || '', role: c.role || '', note: c.note || ''
            });
          });
        }
      } catch (e) { }
      return data;
    }
    function gsMatchItem(item, tokens) {
      if (!tokens.length) return true;
      var hay = String(item).toLowerCase();
      for (var i = 0; i < tokens.length; i++) if (hay.indexOf(tokens[i]) === -1) return false;
      return true;
    }
    function gsMatchNote(n, tokens) {
      var tags = ' ' + String(n.tags || '').toLowerCase() + ' ';
      var others = [];
      for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        if (t.length > 1 && t.charAt(0) === '#') {
          if (tags.indexOf(t.slice(1)) === -1) return false;
        } else others.push(t);
      }
      return gsMatchItem([n.title, n.text, n.tags, n.folder].join(' '), others);
    }
    function gsCompute(rawQuery) {
      var q = String(rawQuery || '').trim();
      var tokens = gsTokens(q);
      var hasQ = tokens.length > 0;
      var data = mGsData || (mGsData = gsCollect());
      var limit = hasQ ? 20 : 4;
      var counts = { notes: 0, memo: 0, projects: 0, reqs: 0, todos: 0, events: 0, contacts: 0 };
      var groups = [];
      function add(cat, label, items) {
        counts[cat] = items.length;
        if (!items.length) return;
        groups.push({ key: cat, label: label, total: items.length, items: items.slice(0, limit) });
      }
      // 笔记
      var noteTagTokens = tokens.filter(function (t) { return t.length > 1 && t.charAt(0) === '#'; });
      var notes = data.notes.filter(function (n) {
        return gsMatchNote(n, tokens);
      }).sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); }).map(function (n) {
        var sub = gsExcerpt(n.text, tokens, 62) || '暂无正文';
        var meta = n.folder + (noteTagTokens.length ? ' · 标签 ' + noteTagTokens.join(' ') : '') + (n.updated ? ' · ' + fmtWhen(n.updated) : '');
        return { type: 'note', id: n.id, title: n.title, sub: sub, meta: meta };
      });
      add('notes', '笔记', notes);
      // 小记
      var memos = data.memo.filter(function (m) {
        return gsMatchItem([m.content, m.pinned ? '置顶' : '', m.images ? '图片' : ''].join(' '), tokens);
      }).sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); }).map(function (m) {
        var title = gsMemoTitle(m.content) || '图片小记';
        var firstLine = String(m.content || '').split('\n')[0].trim();
        var rest = m.content.indexOf('\n') >= 0 ? m.content.slice(m.content.indexOf('\n') + 1) : '';
        var sub = gsExcerpt(rest || (title !== m.content.trim() ? '' : m.content), tokens, 58);
        if (!sub && m.images) sub = m.images + ' 张图片';
        var meta = [m.pinned ? '置顶' : '', m.updated ? fmtWhen(m.updated) : ''].filter(Boolean).join(' · ');
        return { type: 'memo', id: m.id, title: title, sub: sub, meta: meta };
      });
      add('memo', '小记', memos);
      // 项目
      var projects = data.projects.filter(function (p) {
        return gsMatchItem([p.name, p.key, p.desc, p.owner, p.members].join(' '), tokens);
      }).sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); }).map(function (p) {
        var sub = gsExcerpt(p.desc, tokens, 58) || '暂无项目说明';
        var meta = [p.key, GS_PROJ_STATUS[p.status] || '', p.owner ? '负责人 ' + p.owner : ''].filter(Boolean).join(' · ');
        return { type: 'project', id: p.id, title: p.name, sub: sub, meta: meta };
      });
      add('projects', '项目', projects);
      // 需求
      var reqs = data.reqs.filter(function (r) {
        return gsMatchItem([r.title, r.code, r.desc, r.people, r.roles, GS_REQ_STATUS[r.status] || '', r.projectName, r.projectKey, r.priority].join(' '), tokens);
      }).map(function (r) {
        var descHit = hasQ && r.desc && tokens.some(function (t) { return r.desc.toLowerCase().indexOf(t) !== -1; });
        var sub = descHit ? gsExcerpt(r.desc, tokens, 58) : [r.projectKey, r.projectName].filter(Boolean).join(' · ');
        var meta = [r.code, GS_REQ_STATUS[r.status] || '', r.priority].filter(Boolean).join(' · ');
        return { type: 'req', id: r.id, projectId: r.projectId, title: r.title, sub: sub, meta: meta };
      });
      add('reqs', '需求', reqs);
      // 待办
      var todos = data.todos.filter(function (t) {
        return gsMatchItem([t.title, t.notes, t.list, t.tags, t.done ? '已完成' : '未完成', t.due ? String(t.due).slice(0, 10) : ''].join(' '), tokens);
      }).sort(function (a, b) {
        if (a.done !== b.done) return a.done ? 1 : -1;
        return String(a.due || '9999').localeCompare(String(b.due || '9999'));
      }).map(function (t) {
        var sub = t.notes ? gsExcerpt(t.notes, tokens, 58) : '';
        var due = t.due ? String(t.due).replace('T', ' ').slice(0, 16) : '';
        var meta = [t.list || '收集箱', due, t.done ? '已完成' : '未完成'].filter(Boolean).join(' · ');
        return { type: 'todo', id: t.id, title: t.title, sub: sub, meta: meta };
      });
      add('todos', '待办', todos);
      // 日程
      var events = data.events.filter(function (ev) {
        return gsMatchItem([ev.title, ev.place, ev.note, ev.contacts].join(' '), tokens);
      }).sort(function (a, b) { return String(b.start || '').localeCompare(String(a.start || '')); }).map(function (ev) {
        var sub = ev.place ? gsExcerpt(ev.place, tokens, 42) : gsExcerpt(ev.note, tokens, 56);
        return { type: 'event', id: ev.id, title: ev.title, sub: sub || '', meta: gsFmtEventTime(ev) };
      });
      add('events', '日程', events);
      // 联系人
      var contacts = data.contacts.filter(function (c) {
        return gsMatchItem([c.name, c.dept, c.company, c.phone, c.email, c.role, c.note].join(' '), tokens);
      }).map(function (c) {
        var sub = [c.dept, c.company].filter(Boolean).join(' · ') || c.role || '';
        var meta = [c.phone, c.email].filter(Boolean).join(' · ') || '联系人';
        return { type: 'contact', id: c.id, title: c.name, sub: sub, meta: meta };
      });
      add('contacts', '联系人', contacts);
      var total = 0;
      Object.keys(counts).forEach(function (k) { total += counts[k]; });
      return { tokens: tokens, groups: groups, counts: counts, total: total, query: q };
    }
    function gsRowHTML(it, tokens) {
      return '<button type="button" class="m-gs-row" data-gtype="' + it.type + '" data-gid="' + esc(it.id) + '"' +
        (it.projectId ? ' data-gpid="' + esc(it.projectId) + '"' : '') + '>' +
        '<span class="m-gs-ic m-gs-ic-' + it.type + '">' + gsIcon(it.type) + '</span>' +
        '<span class="m-gs-main">' +
          '<span class="m-gs-title">' + gsHi(it.title, tokens) + '</span>' +
          (it.sub ? '<span class="m-gs-sub">' + gsHi(it.sub, tokens) + '</span>' : '') +
          (it.meta ? '<span class="m-gs-meta">' + esc(it.meta) + '</span>' : '') +
        '</span>' +
        '<span class="m-gs-chev">' + gsIcon('chev') + '</span>' +
      '</button>';
    }
    function gsEnsurePage() {
      var page = $('#mGlobalSearch');
      if (page) return page;
      page = document.createElement('div');
      page.id = 'mGlobalSearch';
      page.className = 'm-gsearch';
      page.hidden = true;
      page.innerHTML =
        '<header class="m-gs-top">' +
          '<div class="m-gs-field">' +
            '<span class="m-gs-field-ic">' + gsIcon('search') + '</span>' +
            '<input id="mGSearchInput" type="search" placeholder="搜索" autocomplete="off" spellcheck="false" aria-label="全局搜索（支持 #标签）">' +
            '<button type="button" class="m-gs-clear" id="mGsClear" hidden aria-label="清除">' + gsIcon('close') + '</button>' +
          '</div>' +
          '<button type="button" class="m-gs-cancel" id="mGsCancel">取消</button>' +
        '</header>' +
        '<div class="m-gs-chips" id="mGsChips" role="tablist" aria-label="搜索分类"></div>' +
        '<div class="m-gs-body" id="mGsBody"></div>';
      document.body.appendChild(page);
      var cancel = $('#mGsCancel');
      if (cancel) cancel.addEventListener('click', closeGlobalSearch);
      var inp = $('#mGSearchInput');
      var clr = $('#mGsClear');
      if (inp) {
        inp.addEventListener('input', function () { if (clr) clr.hidden = !inp.value; renderGlobalSearch(); });
        inp.addEventListener('keydown', function (e) {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === 'Escape') {
            if (inp.value) { inp.value = ''; if (clr) clr.hidden = true; renderGlobalSearch(); }
            else closeGlobalSearch();
          }
          if (e.key === 'Enter') {
            var first = $('#mGsBody .m-gs-row');
            if (first) { e.preventDefault(); gsGoResult(first); }
          }
        });
      }
      if (clr) clr.addEventListener('click', function () {
        if (!inp) return;
        inp.value = '';
        clr.hidden = true;
        renderGlobalSearch();
        try { inp.focus(); } catch (e) { }
      });
      var chips = $('#mGsChips');
      if (chips) chips.addEventListener('click', function (e) {
        var ch = e.target.closest('[data-gscope]');
        if (!ch) return;
        mGsScope = ch.dataset.gscope || 'all';
        renderGlobalSearch();
        haptic(4);
      });
      var body = $('#mGsBody');
      if (body) body.addEventListener('click', function (e) {
        var row = e.target.closest('.m-gs-row');
        if (row) gsGoResult(row);
      });
      return page;
    }
    function renderGlobalSearch() {
      var inp = $('#mGSearchInput');
      var q = inp ? inp.value : '';
      var res = gsCompute(q);
      var tokens = res.tokens;
      var chips = $('#mGsChips');
      if (chips) {
        var chHtml = '<button type="button" class="m-gs-chip' + (mGsScope === 'all' ? ' on' : '') + '" data-gscope="all" role="tab">全部<span class="n">' + res.total + '</span></button>';
        GS_CATS.forEach(function (c) {
          chHtml += '<button type="button" class="m-gs-chip' + (mGsScope === c.key ? ' on' : '') + '" data-gscope="' + c.key + '" role="tab">' + c.label + '<span class="n">' + (res.counts[c.key] || 0) + '</span></button>';
        });
        chips.innerHTML = chHtml;
      }
      var body = $('#mGsBody');
      if (!body) return;
      var groups = res.groups.filter(function (g) { return mGsScope === 'all' || g.key === mGsScope; });
      if (!groups.length) {
        var label = '';
        for (var ci = 0; ci < GS_CATS.length; ci++) if (GS_CATS[ci].key === mGsScope) label = GS_CATS[ci].label;
        body.innerHTML = '<div class="m-gs-empty">' +
          '<span class="m-gs-empty-ic">' + gsIcon('search') + '</span>' +
          '<b>' + (q ? '没有找到「' + esc(q.trim()) + '」' + (label ? '相关' + label : '') : '还没有可搜索的内容') + '</b>' +
          '<span>' + (q ? '换个关键词，试试 #标签、项目编号、REQ 编号、小记、待办或日程标题' : '新建笔记、小记、项目、需求、待办或日程后，会出现在这里') + '</span>' +
        '</div>';
        return;
      }
      var html = '<div class="m-gs-summary">' + (q ? '找到 ' + res.total + ' 条结果' : '最近内容') + '</div>';
      groups.forEach(function (g) {
        html += '<section class="m-gs-group" data-ggroup="' + g.key + '">' +
          '<div class="m-gs-ghead"><span>' + g.label + '</span><span class="m-gs-gcount">' + (g.total > g.items.length ? '显示 ' + g.items.length + ' / ' + g.total : g.total) + '</span></div>' +
          g.items.map(function (it) { return gsRowHTML(it, tokens); }).join('') +
        '</section>';
      });
      body.innerHTML = html;
      body.scrollTop = 0;
    }
    function withFrameApi(frameSel, getApi, fn, tries) {
      tries = tries || 0;
      var api = null;
      try {
        var f = $(frameSel);
        var w = f && f.contentWindow;
        if (w && getApi) api = getApi(w);
      } catch (e) { api = null; }
      if (api) { try { fn(api, f && f.contentWindow); } catch (e) { } return; }
      if (tries < 50) setTimeout(function () { withFrameApi(frameSel, getApi, fn, tries + 1); }, 70);
    }
    function withProjectsApi(fn) {
      withFrameApi('#projectsFrame', function (w) { return w.ProjectsModule || null; }, fn, 0);
    }
    function withTodoTask(id, fn) {
      var tries = 0;
      (function poll() {
        var f = $('#todoPane iframe');
        var api = null;
        try { api = f && f.contentWindow && f.contentWindow.TodoModule; } catch (e) { api = null; }
        if (api) {
          var found = false;
          try {
            var d = api.getData();
            found = (d.tasks || []).some(function (t) { return String(t.id) === String(id); });
          } catch (e) { found = true; }
          if (found || tries > 25) {
            try { if (found) api.openTask(id); else fn && fn(false); } catch (e) { }
            return;
          }
        }
        if (tries++ < 45) setTimeout(poll, 80);
      })();
    }
    function gsHighlightReq(rid) {
      setTimeout(function () {
        try {
          var f = $('#projectsFrame');
          var d = f && f.contentDocument;
          if (!d) return;
          var allBtn = d.querySelector('#reqFilters [data-act="req-filter"][data-status="all"]');
          if (allBtn) allBtn.click();
          var inp = d.querySelector('#reqSearch');
          if (inp && inp.value) {
            inp.value = '';
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.blur();
          }
          var sel = '.req-card[data-id="' + (window.CSS && CSS.escape ? CSS.escape(rid) : String(rid).replace(/"/g, '\\"')) + '"]';
          var card = d.querySelector(sel);
          if (card) {
            var box = card.closest('.req-grp-cards');
            if (box && box.classList.contains('hidden')) {
              var head = box.parentNode && box.parentNode.querySelector('.req-grp-head');
              if (head) { head.click(); card = d.querySelector(sel); }
            }
          }
          if (card) {
            card.scrollIntoView({ block: 'center', behavior: 'smooth' });
            card.classList.remove('search-hit');
            void card.offsetWidth;
            card.classList.add('search-hit');
            setTimeout(function () { card.classList.remove('search-hit'); }, 2200);
          }
        } catch (e) { }
      }, 260);
    }
    function gsGoResult(btn) {
      var type = btn.dataset.gtype || '';
      var id = btn.dataset.gid || '';
      var pid = btn.dataset.gpid || '';
      closeGlobalSearch();
      haptic(6);
      if (type === 'note') {
        setView('all');
        mReturnView = 'all';
        mDocOpen = true;
        mEditNext = false;
        mDocEditing = false;
        safe(function () { openDoc(id, { force: true, allowDeleted: true }); });
        updateChrome();
        return;
      }
      if (type === 'memo') {
        goTab('memo');
        withFrameApi('#notesPane iframe', function (w) { return (w.MemoModule && w.MemoModule.search) ? w.MemoModule : null; }, function (api, win) {
          try { api.search(''); } catch (e) { }
          try {
            var allChip = win.document.querySelector('#chips .chip[data-filter="all"]');
            if (allChip) allChip.click();
          } catch (e) { }
          setTimeout(function () {
            try {
              var card = win.document.querySelector('.memo[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : String(id).replace(/"/g, '\\"')) + '"]');
              if (!card) return;
              card.scrollIntoView({ block: 'center', behavior: 'smooth' });
              card.classList.remove('m-gs-memo-hit');
              void card.offsetWidth;
              card.classList.add('m-gs-memo-hit');
              setTimeout(function () { card.classList.remove('m-gs-memo-hit'); }, 2400);
            } catch (e) { }
          }, 180);
        });
        return;
      }
      if (type === 'project') {
        goTab('projects');
        withProjectsApi(function (api) { api.openProject(id); });
        return;
      }
      if (type === 'req') {
        goTab('projects');
        withProjectsApi(function (api) {
          api.openProject(pid);
          api.selectTab('reqs');
          gsHighlightReq(id);
        });
        return;
      }
      if (type === 'todo') {
        goTab('todo');
        withTodoTask(id, function () { toast('未在待办中找到该任务'); });
        return;
      }
      if (type === 'event') {
        var ev = null;
        try { ev = (eventsAll() || []).filter(function (x) { return String(x.id) === String(id); })[0] || null; } catch (e) { ev = null; }
        if (!ev) { toast('该日程已不存在'); return; }
        var day = String(ev.start || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
          try { schedDate = day; } catch (e) { }
          mSchedSel = day;
        }
        mSchedMonthSig = '';
        goTab('schedule');
        setTimeout(function () {
          try { if (typeof window.openEventEditor === 'function') window.openEventEditor(ev); } catch (e) { }
        }, 220);
        return;
      }
      if (type === 'contact') {
        setView('contacts');
        withFrameApi('#contactsFrame', function (w) { return (w.contactsApp && w.contactsApp.openContact) ? w.contactsApp : null; }, function (api) { api.openContact(id); });
        return;
      }
    }
    // V4.22.0 应用内待办提醒：手机上先切到待办 Tab（懒加载 iframe），再打开对应任务详情
    window.openTodoFromNotification = function (taskId) {
      goTab('todo');
      if (!taskId) return;
      withTodoTask(taskId, function () { toast('未在待办中找到该任务'); });
    };
    window.__mOpenGlobalSearch = function () { openGlobalSearch(); };
    function openGlobalSearch() {
      var page = gsEnsurePage();
      if (!page) return;
      haptic(6);
      mGsData = gsCollect();
      mGsScope = gsDefaultScope();
      page.hidden = false;
      root.classList.add('m-gsearch-open');
      var inp = $('#mGSearchInput');
      if (inp) inp.value = '';
      var clr = $('#mGsClear');
      if (clr) clr.hidden = true;
      renderGlobalSearch();
      setTimeout(function () { if (inp) { try { inp.focus(); } catch (e) { } } }, 60);
    }
    function closeGlobalSearch() {
      var page = $('#mGlobalSearch');
      if (!page || page.hidden) return;
      page.hidden = true;
      root.classList.remove('m-gsearch-open');
      var ae = document.activeElement;
      if (ae && ae.id === 'mGSearchInput') { try { ae.blur(); } catch (e) { } }
      haptic(4);
    }
    function openTopSearch() {
      openGlobalSearch();
    }
    // 搜索
    if (homeSearch) {
      homeSearch.addEventListener('input', function () {
        mNotesQuery = homeSearch.value || '';
        if (homeClear) homeClear.hidden = !mNotesQuery;
        renderNotesHome();
      });
      homeSearch.addEventListener('keydown', function (e) {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') {
          if (homeSearch.value) { homeSearch.value = ''; mNotesQuery = ''; if (homeClear) homeClear.hidden = true; renderNotesHome(); }
          else homeSearch.blur();
        }
        if (e.key === 'Enter') {
          var first = homeList.querySelector('.m-doc-card');
          if (first) openDocFromHome(first.dataset.id);
        }
      });
    }
    if (homeClear) {
      homeClear.addEventListener('click', function () {
        if (homeSearch) { homeSearch.value = ''; homeSearch.focus(); }
        mNotesQuery = ''; homeClear.hidden = true; renderNotesHome();
      });
    }
    if (homeChips) {
      homeChips.addEventListener('click', function (e) {
        var ch = e.target.closest('[data-chip]');
        if (ch) {
          mNotesFilter = ch.dataset.chip || 'all';
          renderNotesHome();
          haptic(5);
          return;
        }
        var tg = e.target.closest('[data-tag]');
        if (tg) {
          var st = stateRef(); if (!st) return;
          st.tagFilter = tg.dataset.tag || '';
          safe(function () { renderSidebar(); });
          renderNotesHome();
          haptic(5);
        }
      });
    }

    // 卡片点击 / 更多 / 长按
    var homeLp = { timer: null, el: null, x: 0, y: 0, fired: false, suppressUntil: 0, contextUntil: 0 };
    // 长按弹出底部操作面板时，手指还停留在某个选项上方；等手指抬起后短暂屏蔽点击，避免误触立即执行某个操作
    var mCtxGuard = { waitRelease: false, releaseAt: 0, activeUntil: 0 };
    function armCtxGuard() {
      mCtxGuard.waitRelease = true;
      mCtxGuard.releaseAt = 0;
      mCtxGuard.activeUntil = Date.now() + 1600;
      try { var mm = document.querySelector('.ctx-menu'); if (mm) mm.classList.add('m-ctx-armed'); } catch (e) { }
    }
    function disarmCtxGuard() { mCtxGuard.waitRelease = false; mCtxGuard.releaseAt = 0; mCtxGuard.activeUntil = 0; }
    function ctxGuardBlocking() {
      if (Date.now() > mCtxGuard.activeUntil) return false;
      if (mCtxGuard.waitRelease) return true;
      return Date.now() < mCtxGuard.releaseAt + 280;
    }
    document.addEventListener('touchend', function () {
      if (mCtxGuard.waitRelease && Date.now() <= mCtxGuard.activeUntil) {
        mCtxGuard.waitRelease = false;
        mCtxGuard.releaseAt = Date.now();
      }
    }, true);
    document.addEventListener('touchcancel', function () {
      if (mCtxGuard.waitRelease && Date.now() <= mCtxGuard.activeUntil) {
        mCtxGuard.waitRelease = false;
        mCtxGuard.releaseAt = Date.now();
      }
    }, true);
    function blockEarlyCtx(e) {
      var t = e.target;
      if (!t || !t.closest || !t.closest('.ctx-menu')) return;
      if (!ctxGuardBlocking()) return;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    }
    document.addEventListener('touchstart', blockEarlyCtx, true);
    document.addEventListener('mousedown', blockEarlyCtx, true);
    document.addEventListener('click', blockEarlyCtx, true);
    function cancelHomeLp() {
      if (homeLp.timer) { clearTimeout(homeLp.timer); homeLp.timer = null; }
      if (homeLp.el) homeLp.el.classList.remove('pressing');
      homeLp.el = null;
    }
    function openDocMenuAt(id, x, y) {
      var doc = safe(function () { return getDoc(id); });
      if (!doc) return;
      var sb = $('#sbList');
      if (!sb) return;
      var el = sb.querySelector('.doc-item[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : String(id).replace(/"/g, '\\"')) + '"]');
      var temp = false;
      if (!el) {
        el = document.createElement('div');
        el.className = 'doc-item';
        el.dataset.id = id;
        el.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden;';
        sb.appendChild(el);
        temp = true;
      }
      var fromLongPress = window.__mLongPressCtxAt && (Date.now() - window.__mLongPressCtxAt) < 600;
      window.__mLongPressCtxAt = 0;
      homeLp.contextUntil = Date.now() + 650;
      try {
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
      } catch (err) { }
      if (fromLongPress) armCtxGuard(); else disarmCtxGuard();
      if (temp) setTimeout(function () { if (el.parentNode) el.remove(); }, 100);
    }
    // 笔记正文为空但 SQLite 或已修复的数据里有内容时，在打开前补回内存，避免页面渲染成 0 字空文档
    window.__mReloadDocIfBlank = function (id) {
      try {
        var st = stateRef(); if (!st || !Array.isArray(st.docs)) return false;
        var d = null;
        for (var i = 0; i < st.docs.length; i++) { if (st.docs[i] && String(st.docs[i].id) === String(id)) { d = st.docs[i]; break; } }
        if (!d) return false;
        function blank(h) {
          h = String(h || '');
          if (!h) return true;
          if (/<\s*(img|table|video|audio|canvas|svg)\b/i.test(h)) return false;
          return h.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;|&#xA0;/gi, ' ').replace(/[\s\u200b-\u200d\ufeff]+/g, '').length === 0;
        }
        if (!blank(d.content)) return false;
        var dbHtml = '';
        try { if (window.Store && typeof Store.readStoredDocContent === 'function') dbHtml = Store.readStoredDocContent(id) || ''; } catch (e) { }
        if (dbHtml && !blank(dbHtml)) { d.content = dbHtml; return true; }
      } catch (e) { }
      return false;
    };
    function openDocFromHome(id) {
      if (!id) return;
      var st = stateRef(); if (st) mReturnView = st.view || 'all';
      mDocKbOrigin = null;
      mDocOpen = true;
      safe(function () { openDoc(id, { allowDeleted: true, force: true }); });
      updateChrome();
      closeDrawer();
      haptic(6);
    }
    /* 项目模块点笔记：走移动端文档阅读页，返回时回到项目模块而不是笔记首页 */
    function openDocFromProject(id) {
      if (!id) return;
      mReturnView = 'projects';
      mDocKbOrigin = null;
      mDocOpen = true;
      mDocEditing = false;
      mEditNext = false;
      safe(function () { openDoc(id, { allowDeleted: true, force: true }); });
      updateChrome();
      closeDrawer();
      haptic(6);
    }
    /* capture 阶段拦截项目 iframe 的 openDoc 动作，避免 app.js 默认跳到桌面视图 */
    (function bindProjectOpenDocBridge() {
      var f = $('#projectsFrame');
      if (!f) return;
      function attach() {
        var d = null;
        try { d = f.contentDocument; } catch (e) { return; }
        if (!d || d.__mOpenDocBridge) return;
        d.__mOpenDocBridge = true;
        d.addEventListener('projects:action', function (e) {
          var detail = e && e.detail || {};
          if (detail.type !== 'openDoc') return;
          var id = detail.id || (detail.payload && detail.payload.id) || '';
          if (!id) return;
          e.stopImmediatePropagation();
          openDocFromProject(id);
        }, true);
      }
      f.addEventListener('load', attach);
      attach();
    })();
    if (homeList) {
      homeList.addEventListener('click', function (e) {
        if (e.target.closest('[data-home-new]')) {
          closeDrawer();
          mDocOpen = true; mReturnView = null; mEditNext = true;
          safe(function () { newDoc(); });
          updateChrome();
          return;
        }
        if (Date.now() < homeLp.suppressUntil) return;
        var more = e.target.closest('.m-doc-more');
        if (more) {
          e.preventDefault(); e.stopPropagation();
          var card = more.closest('.m-doc-card');
          if (card) {
            var r = more.getBoundingClientRect();
            openDocMenuAt(card.dataset.id, r.left + r.width / 2, r.top + r.height / 2);
            haptic(8);
          }
          return;
        }
        var c = e.target.closest('.m-doc-card');
        if (c) openDocFromHome(c.dataset.id);
      });
      homeList.addEventListener('contextmenu', function (e) {
        var c = e.target.closest && e.target.closest('.m-doc-card');
        if (!c) return;
        e.preventDefault();
        if (Date.now() < homeLp.contextUntil) return;
        openDocMenuAt(c.dataset.id, e.clientX, e.clientY);
      });
      homeList.addEventListener('touchstart', function (e) {
        var c = e.target.closest && e.target.closest('.m-doc-card');
        if (!c || (e.target.closest && e.target.closest('.m-doc-more'))) return;
        if (e.touches.length !== 1) return;
        var t = e.touches[0];
        cancelHomeLp();
        homeLp.el = c; homeLp.x = t.clientX; homeLp.y = t.clientY; homeLp.fired = false;
        homeLp.timer = setTimeout(function () {
          homeLp.timer = null;
          if (!homeLp.el) return;
          homeLp.fired = true;
          homeLp.suppressUntil = Date.now() + 750;
          homeLp.el.classList.add('pressing');
          try { var sel = window.getSelection(); if (sel && sel.removeAllRanges) sel.removeAllRanges(); } catch (err) { }
          haptic(18);
          window.__mLongPressCtxAt = Date.now();
          openDocMenuAt(homeLp.el.dataset.id, homeLp.x, homeLp.y);
        }, 520);
      }, { passive: true });
      homeList.addEventListener('touchmove', function (e) {
        if (!homeLp.timer) return;
        var t = e.touches[0];
        if (Math.abs(t.clientX - homeLp.x) > 10 || Math.abs(t.clientY - homeLp.y) > 10) cancelHomeLp();
      }, { passive: true });
      homeList.addEventListener('touchend', function () { cancelHomeLp(); }, { passive: true });
      homeList.addEventListener('touchcancel', function () { cancelHomeLp(); }, { passive: true });
    }

    /* 性能：离开文档时清理当前激活文档，下次从首页打开不再 flush 上一篇大文档的 innerHTML；
       同时保留首页 DOM 与滚动位置（homeSig 未变时无需整页重绘）。 */
    function detachActiveDoc() {
      var doc = activeDocObj();
      try {
        if (mDocEditing) {
          setDocEditing(false);
        } else if (doc && (doc.mode === 'board' || doc.mode === 'mindnote')) {
          if (typeof flushEditor === 'function') flushEditor();
          if (typeof persist === 'function') persist();
        }
      } catch (e) { }
      try { activeDocId = null; } catch (e) { }
      try { if (window.__mClearReadUiState) window.__mClearReadUiState(); } catch (e) { }
      try { var st = stateRef(); if (st) st.active = null; } catch (e) { }
      mDocEditing = false;
      mDocEditId = '';
      mDocEditableState = '';
    }

    /* ---------- 视图切换 / 顶栏状态 ---------- */
    function setView(view) {
      if (mScreen === 'doc' && mDocOpen) detachActiveDoc();
      var st = stateRef();
      mDocOpen = false;
      closeSheet();
      closeDrawer();
      if (!st) return;
      st.view = view;
      var si = $('#searchInput'); if (si) si.value = '';
      safe(function () { renderSidebar(); });
      safe(function () { showToolPanes(); });
      if (view === 'schedule') {
        mSchedMonthSig = '';
        setTimeout(function () { decorateSchedule(); }, 70);
      }
      updateChrome();
    }
    var TAB_VIEW = { memo: 'notes', schedule: 'schedule', todo: 'todo', projects: 'projects', contacts: 'contacts' };
    function openMineSettings() {
      closeDrawer();
      closeSheet();
      try { if (typeof openSettings === 'function') openSettings(); } catch (e) { }
      updateTabbarActive();
    }
    function goTab(tab) {
      haptic(6);
      if (tab === 'mine') { openMineSettings(); return; }
      if (mScreen === 'doc' && mDocOpen) detachActiveDoc();
      // 关闭 iframe 内已打开的底部面板
      try {
        ['#notesPane iframe', '#todoPane iframe'].forEach(function (sel) {
          var f = $(sel); if (f && f.contentWindow && typeof f.contentWindow.__mCloseSheet === 'function') f.contentWindow.__mCloseSheet();
        });
      } catch (e) { }
      root.classList.remove('m-subsheet-open');
      closeDrawer();
      closeSheet();
      if (tab === 'notes') {
        mDocOpen = false;
        mDocKbOrigin = null;
        var st = stateRef();
        if (st && (st.kbPage === 'kbhome' || st.kbPage === 'hub')) {
          st.kbPage = 'doc';
          try { persist(); } catch (eKb) { }
          try { renderSidebar(); } catch (eKb2) { }
        }
        if (st && ['all', 'recent', 'star', 'tags', 'trash'].indexOf(st.view || 'all') === -1) {
          setView('all');
        } else {
          updateChrome();
        }
        if (homeList) home.scrollTop = 0;
        renderNotesHome(true);
        return;
      }
      var view = TAB_VIEW[tab];
      if (!view) return;
      setView(view);
    }
    function activeDocObj() {
      return safe(function () { return getDoc(activeDocId); }) || null;
    }
    function isNormalDoc(doc) {
      if (!doc) return true;
      var mode = doc.mode || doc.type || '';
      return mode !== 'mindnote' && mode !== 'board';
    }
    function restoreDocEditableMemory() {
      var saved = mReadEditableSaved;
      mReadEditableSaved = null;
      if (!saved) return;
      for (var i = 0; i < saved.length; i++) {
        var n = saved[i][0], o = saved[i][1];
        if (!n) continue;
        if (o === null || o === undefined) n.removeAttribute('contenteditable');
        else n.setAttribute('contenteditable', o);
      }
    }
    function applyDocEditable(editable) {
      var ed = $('#editor');
      if (!ed) return;
      // 先恢复上一次阅读模式临时改过的节点（可能是同一篇，也可能是已切走的上一篇）
      restoreDocEditableMemory();
      if (!editable) {
        var saved = [];
        var rootOrig = ed.getAttribute('contenteditable');
        saved.push([ed, rootOrig]);
        var nodes = ed.querySelectorAll('[contenteditable]');
        for (var i = 0; i < nodes.length; i++) {
          var el = nodes[i];
          saved.push([el, el.getAttribute('contenteditable')]);
          if (el.getAttribute('contenteditable') !== 'false') el.setAttribute('contenteditable', 'false');
        }
        if (rootOrig !== 'false') ed.setAttribute('contenteditable', 'false');
        mReadEditableSaved = saved;
      } else {
        if (ed.getAttribute('contenteditable') !== 'true') ed.setAttribute('contenteditable', 'true');
      }
    }
    function syncDocEditButton() {
      var eb = $('#mDocEditFab');
      if (!eb) return;
      var doc = activeDocObj();
      var normal = isNormalDoc(doc);
      var editing = mDocEditing || !normal;
      var show = mScreen === 'doc' && normal;
      eb.hidden = !show;
      eb.classList.toggle('on', editing);
      var mode = editing ? 'done' : 'edit';
      if (eb.dataset.mode !== mode) {
        eb.dataset.mode = mode;
        eb.innerHTML = editing ? DOC_ICON_DONE : DOC_ICON_EDIT;
      }
      eb.setAttribute('aria-label', editing ? '完成编辑' : '编辑笔记');
      eb.title = editing ? '完成编辑' : '编辑笔记';
    }
    function setDocEditing(on) {
      var doc = activeDocObj();
      if (!isNormalDoc(doc)) on = true;
      // 退出编辑时先把编辑态正文落盘，再切只读；顺序反了会把只读态的 DOM 属性存进正文
      if (!on) {
        try { if (typeof flushEditor === 'function') flushEditor(); } catch (e) { }
        try { if (typeof persist === 'function') persist(); } catch (e) { }
      }
      mDocEditing = !!on;
      // 进入编辑前，把阅读模式下临时展开/收起的标题、目录、折叠块、代码块恢复为笔记原本状态，避免污染正文
      if (on) { try { if (window.__mRestoreReadUiState) window.__mRestoreReadUiState(); } catch (e) { } }
      root.classList.toggle('m-doc-read', root.classList.contains('m-screen-doc') && !on);
      root.classList.toggle('m-doc-edit', root.classList.contains('m-screen-doc') && on);
      applyDocEditable(on);
      mDocEditableState = 'edit:' + ((doc && doc.id) || '');
      if (!on) mDocEditableState = 'read:' + ((doc && doc.id) || '');
      var ti = $('#docTitle');
      if (ti) ti.readOnly = !on;
      if (!on) {
        try {
          var ae = document.activeElement;
          var ed = $('#editor');
          if (ae && (ae.id === 'editor' || ae.id === 'docTitle' || (ed && ed.contains(ae)))) ae.blur();
          if (window.getSelection) window.getSelection().removeAllRanges();
        } catch (e) { }
      }
      syncDocEditButton();
      haptic(on ? 8 : 5);
    }
    function enterDocEditDirect(focusTarget) {
      setDocEditing(true);
      setTimeout(function () {
        if (mScreen !== 'doc' || !mDocOpen) return;
        var el = focusTarget === 'title' ? $('#docTitle') : $('#editor');
        if (!el) return;
        try {
          // 从阅读态点标题时，input 之前是 readOnly 且已被系统聚焦；先 blur 再 focus 才能稳定拉起软键盘
          if (focusTarget === 'title') {
            var ae = document.activeElement;
            if (ae && ae !== el && ae !== document.body && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
            if (document.activeElement === el) el.blur();
            el.focus();
            if (typeof el.setSelectionRange === 'function') {
              var n = String(el.value || '').length;
              try { el.setSelectionRange(n, n); } catch (e) { }
            }
          } else {
            el.focus();
          }
        } catch (e) { }
      }, focusTarget === 'title' ? 50 : 60);
    }
    // 移动端笔记修改前实时拉取 PC 增量，避免手机基于旧基线编辑造成不一致/冲突
    function requestDocEdit(focusTarget) {
      var doc = activeDocObj();
      if (!doc || !isNormalDoc(doc)) { enterDocEditDirect(focusTarget); return; }
      if (mDocEditing || mEditSyncPending) return;
      var canPull = !!(window.MobileSyncUI && typeof window.MobileSyncUI.canPull === 'function' && window.MobileSyncUI.canPull());
      if (!canPull) { enterDocEditDirect(focusTarget); return; }
      mEditSyncPending = true;
      var docId = String(doc.id);
      try { toast('正在同步电脑最新内容…'); } catch (e) { }
      Promise.resolve().then(function () {
        return window.MobileSyncUI.pullToRefresh({ source: 'edit', silent: true });
      }).then(function (rep) {
        mEditSyncPending = false;
        // 等待同步期间用户可能已返回首页/切到其它页面，不能把用户强行拉回文档编辑态
        if (mScreen !== 'doc' || !mDocOpen) return;
        var curId = String(activeDocId || '');
        if (curId !== docId) {
          // 同步应用了新状态并关闭当前文档，重新打开最新内容后进入编辑
          var d = safe(function () { return getDoc(docId); });
          if (!d || d.deleted) {
            try { toast('该笔记已在电脑端删除'); } catch (e) { }
            return;
          }
          mDocOpen = true; mReturnView = null; mEditNext = true; mDocEditing = false;
          safe(function () { openDoc(docId, { force: true }); });
          updateChrome();
        }
        if (rep && rep.conflicts) { try { toast('已同步，存在 ' + rep.conflicts + ' 处冲突'); } catch (e) { } }
        enterDocEditDirect(focusTarget);
      }).catch(function () {
        mEditSyncPending = false;
        if (mScreen !== 'doc' || !mDocOpen) return;
        try { toast('未连上电脑，已离线进入编辑'); } catch (e) { }
        if (String(activeDocId || '') === docId) enterDocEditDirect(focusTarget);
      });
    }
    /* ---------- 上滑隐藏顶部标题栏（全局，可在设置 → 外观关闭） ---------- */
    var mScrollLastTop = new WeakMap();
    var mScrollAccum = new WeakMap();
    function scrollHideBlocked() {
      if (!scrollHideTopbarOn()) return true;
      if (root.classList.contains('m-drawer-open') || root.classList.contains('m-gsearch-open') || root.classList.contains('m-sync-open') || root.classList.contains('m-outline-open') || root.classList.contains('m-subsheet-open') || root.classList.contains('m-frame-overlay')) return true;
      if (document.querySelector('#modalMask.show, #mFabSheet, #mSheet, #mEvPage:not([hidden]), #mEvPicker:not([hidden])')) return true;
      return false;
    }
    function scrollHideReset() {
      mScrollLastTop = new WeakMap();
      mScrollAccum = new WeakMap();
      showTopbar();
    }
    function handleTopbarScroll(el, fromFrame) {
      if (!el || !el.getBoundingClientRect) return;
      if (scrollHideBlocked()) { showTopbar(); return; }
      if (!fromFrame) {
        if (!el.closest('.main')) return;
        if (el.closest('.sidebar, .modal, .m-sheet, .m-gs-page, #mSyncPage, #mGsPage, #mEvPage, .m-outline')) return;
      }
      try { if (el.scrollHeight <= el.clientHeight + 6) return; } catch (e) { return; }
      var top = Math.max(0, Number(el.scrollTop) || 0);
      var prev = mScrollLastTop.get(el);
      if (prev === undefined) { mScrollLastTop.set(el, top); return; }
      var d = top - prev;
      if (Math.abs(d) < 1) return;
      mScrollLastTop.set(el, top);
      if (top <= 12) { mScrollAccum.set(el, 0); showTopbar(); return; }
      var acc = (mScrollAccum.get(el) || 0) + d;
      if (acc <= -18) { mScrollAccum.set(el, 0); showTopbar(); return; }
      if (acc >= 18) {
        mScrollAccum.set(el, 0);
        // 至少滚过顶栏高度（46px）再隐藏，避免刚滚动一点就露出顶栏留下的空白带
        var th = 46;
        try { var tbEl = $('#mTopbar'); if (tbEl) th = tbEl.getBoundingClientRect().height || 46; } catch (e2) { }
        if (top > th + 2) root.classList.add('m-topbar-hidden');
        return;
      }
      mScrollAccum.set(el, acc);
    }
    function bindFrameScrollHide(f) {
      try {
        if (!f || f.tagName !== 'IFRAME') return;
        var w = f.contentWindow, d = f.contentDocument;
        if (!w || !d || w.__mTopbarScrollBound) return;
        w.__mTopbarScrollBound = true;
        w.addEventListener('scroll', function (e) {
          try {
            var t = e.target;
            var el = (t && t.nodeType === 1) ? t : (d.scrollingElement || d.documentElement);
            handleTopbarScroll(el, true);
          } catch (err) { }
        }, { capture: true, passive: true });
      } catch (e) { }
    }
    function bindAllFrameScrollHide() {
      $$('iframe').forEach(function (f) { bindFrameScrollHide(f); });
      bindContactsOverlayWatch();
    }
    function initScrollHideTopbar() {
      root.dataset.hideTopbar = scrollHideTopbarOn() ? '1' : '0';
      document.addEventListener('scroll', function (e) {
        try {
          var t = e.target;
          if (!t || t === document || t === window) return;
          if (t.nodeType !== 1) return;
          handleTopbarScroll(t, false);
        } catch (err) { }
      }, { capture: true, passive: true });
      document.addEventListener('load', function (e) {
        var t = e.target;
        if (t && t.tagName === 'IFRAME') { bindFrameScrollHide(t); if (t.id === 'contactsFrame') bindContactsOverlayWatch(); }
      }, true);
      bindAllFrameScrollHide();
      window.addEventListener('load', bindAllFrameScrollHide);
    }

    function updateChrome() {
      var st = stateRef() || {};
      var v = st.view || 'all';
      var screen;
      if (v === 'schedule') screen = 'schedule';
      else if (v === 'notes') screen = 'memo';
      else if (v === 'todo') screen = 'todo';
      else if (v === 'projects') screen = 'projects';
      else if (v === 'contacts') screen = 'contacts';
      else if (mDocOpen) screen = 'doc';
      else screen = 'notes';
      var prevScreen = mScreen;
      mScreen = screen;
      if (prevScreen !== screen) {
        try { scrollHideReset(); setTimeout(bindAllFrameScrollHide, 80); } catch (e00) { }
      }

      // 笔记阅读模式：进入/切换文档默认只读，点顶栏「编辑」或新建笔记才进入编辑
      if (screen === 'doc') {
        var curDoc = activeDocObj();
        var normalDoc = isNormalDoc(curDoc);
        var docKey = (curDoc && curDoc.id) || '__none__';
        if (prevScreen !== 'doc' || mDocEditId !== docKey) {
          mDocEditId = docKey;
          mDocEditableState = '';
          mDocEditing = !!mEditNext;
          mEditNext = false;
        }
        if (!normalDoc) mDocEditing = false;
        var editOn = mDocEditing || !normalDoc;
        root.classList.toggle('m-doc-read', !editOn);
        root.classList.toggle('m-doc-edit', editOn);
        if (!editOn) {
          var edEl = $('#editor');
          if (mDocEditableState !== 'read:' + docKey || (edEl && edEl.getAttribute('contenteditable') !== 'false')) {
            applyDocEditable(false);
            mDocEditableState = 'read:' + docKey;
          }
        } else {
          if (mDocEditableState !== 'edit:' + docKey) {
            applyDocEditable(true);
            mDocEditableState = 'edit:' + docKey;
          }
        }
        var tiRead = $('#docTitle');
        if (tiRead) tiRead.readOnly = !editOn;
      } else if (prevScreen === 'doc') {
        mDocEditId = '';
        mDocEditableState = '';
        root.classList.remove('m-doc-read', 'm-doc-edit');
      }

      var classes = ['m-screen-notes', 'm-screen-doc', 'm-screen-memo', 'm-screen-schedule', 'm-screen-todo', 'm-screen-projects', 'm-screen-contacts'];
      classes.forEach(function (c) { root.classList.toggle(c, c === 'm-screen-' + screen); });
      var kbViewOn = screen === 'notes' && (st.kbPage === 'kbhome' || st.kbPage === 'hub');
      root.classList.toggle('m-kb-view', kbViewOn);

      // 底部 Tab 高亮（含「更多」收纳态）
      updateTabbarActive();

      // 左侧按钮：头像 / 返回
      var menuBtn = $('#mMenuBtn');
      var isBack = screen === 'doc';
      if (menuBtn) {
        var mode = isBack ? 'back' : 'avatar';
        if (menuBtn.dataset.mode !== mode) {
          menuBtn.dataset.mode = mode;
          menuBtn.classList.toggle('m-menu-btn', !isBack);
          if (isBack) {
            menuBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
            menuBtn.setAttribute('aria-label', '返回');
            menuBtn.title = '返回';
          } else {
            menuBtn.innerHTML = '<span class="m-avatar" id="mAvatar">云</span>';
            menuBtn.setAttribute('aria-label', '打开导航');
            menuBtn.title = '导航';
          }
        }
        if (!isBack) {
          var avText = safe(function () {
            var u = $('#userAvatar') && $('#userAvatar').textContent.trim();
            if (u) return u.slice(0, 1);
            var n = $('#userName') && $('#userName').textContent.trim();
            return n ? n.slice(0, 1) : '云';
          }) || '云';
          var av = $('#mAvatar');
          if (av && av.textContent !== avText) av.textContent = avText;
        }
      }

      // 标题 / 副标题
      var title = '笔记', sub = '';
      if (screen === 'doc') {
        var ti = $('#docTitle');
        title = (ti && ti.value && ti.value.trim()) || '无标题文档';
        // 移动端不展示「已保存」状态副标题，保持顶栏干净
        sub = '';
      } else if (screen === 'notes') {
        var kbTitleName = ((mKbCurrent(st) || {}).name) || '个人';
        if (st.kbPage === 'hub') title = '全部知识库';
        else if (st.kbPage === 'kbhome') title = kbTitleName;
        else if (v === 'tags' && st.tagFilter) title = '#' + st.tagFilter;
        else if (v === 'all') title = st.kbScopeAll ? '全部知识库' : kbTitleName;
        else title = VIEW_TITLES[v] || '笔记';
      } else if (screen === 'memo') title = '小记';
      else if (screen === 'schedule') title = '日程';
      else if (screen === 'todo') title = '待办';
      else if (screen === 'projects') title = '项目';
      else if (screen === 'contacts') title = '联系人';
      var titleEl = $('#mTitle'), subEl = $('#mSub');
      if (titleEl && titleEl.textContent !== title) titleEl.textContent = title;
      if (subEl) {
        if (subEl.textContent !== sub) subEl.textContent = sub;
        subEl.classList.toggle('show', !!sub);
      }
      if (document.title !== title + ' - 云猫笔记') document.title = title + ' - 云猫笔记';

      // 顶栏右侧动作：所有页面右上角统一放大镜搜索
      var actSearch = $('#mActSearch'), actMore = $('#mActMore'), todayBtn = $('#mTodayBtn');
      if (actSearch) actSearch.hidden = false;
      if (actMore) actMore.hidden = screen !== 'doc';
      if (todayBtn) todayBtn.hidden = screen !== 'schedule';
      syncDocEditButton();
      try { syncDocImageNote(); } catch (e) { }

      // 按屏幕清理遗留浮层
      if (screen !== 'notes' && homeLp.pressing) cancelHomeLp();

      // 日程：同步视图模式并刷新选中日议程
      if (screen === 'schedule') {
        var sp = $('#schedulePane');
        if (sp && !sp.hidden) {
          var onMode = sp.querySelector('.sc-mode.on');
          var mtxt = onMode ? String(onMode.textContent || '').trim() : '';
          var md = mtxt.indexOf('日') !== -1 ? 'day' : mtxt.indexOf('周') !== -1 ? 'week' : 'month';
          if (sp.dataset.mode !== md) sp.dataset.mode = md;
          decorateSchedule();
        }
      }
      // 笔记首页 / 知识库页：数据变动后自动刷新
      if (screen === 'notes') {
        if (kbViewOn) renderMobileKbPage();
        else refreshHomeIfNeeded();
      }
      // 子模块 iframe 内打开了弹窗/抽屉时，隐藏宿主 FAB，避免叠在其上
      root.classList.toggle('m-frame-overlay', frameHasOverlay());
      if (root.classList.contains('m-frame-overlay')) showTopbar();
    }

    function frameHasOverlay() {
      var f = null;
      if (mScreen === 'memo') f = $('#notesPane iframe');
      else if (mScreen === 'todo') f = $('#todoPane iframe');
      else if (mScreen === 'projects') f = $('#projectsFrame');
      else if (mScreen === 'contacts') f = $('#contactsFrame');
      if (!f) return false;
      try {
        var d = f.contentDocument;
        if (!d) return false;
        if (d.querySelector('.modal-mask.show, .modal-mask, .modal-layer, #overlay:not([hidden]), .drawer.is-open, #mMemoMore, .m-memo-more-mask, .rb-filter.open .rb-pop, #contactModalBackdrop:not([hidden]), #confirmBackdrop:not([hidden]), #contactPop:not([hidden])')) return true;
      } catch (e) { }
      return false;
    }
    function bindContactsOverlayWatch() {
      var f = $('#contactsFrame'); if (!f) return;
      try {
        var d = f.contentDocument; if (!d || d.__mContactsWatch) return;
        d.__mContactsWatch = true;
        var sync = function () {
          if (mScreen !== 'contacts') return;
          var ov = frameHasOverlay();
          root.classList.toggle('m-frame-overlay', ov);
          if (ov) showTopbar();
        };
        var targets = [d.getElementById('contactModalBackdrop'), d.getElementById('confirmBackdrop'), d.getElementById('contactPop')];
        if (window.MutationObserver) {
          var mo = new MutationObserver(sync);
          targets.forEach(function (el) { if (el) mo.observe(el, { attributes: true, attributeFilter: ['hidden'] }); });
        }
        sync();
      } catch (e) { }
    }

    /* ---------- 日程：月历 + 选中日议程 ---------- */
    var mSchedSel = null;
    var mSchedMonthSig = '';
    var mAgSig = '';
    var mSchedRaf = 0;
    function schedLocalToday() {
      var t = safe(function () { return schedToday(); });
      return t || todayISO();
    }
    function schedLocalAnchor() {
      var a = safe(function () { return schedAnchor(); });
      return a || schedLocalToday();
    }
    function schedSelectedDay() {
      var today = schedLocalToday();
      var anchor = schedLocalAnchor();
      if (!mSchedSel || mSchedSel.slice(0, 7) !== anchor.slice(0, 7)) {
        mSchedSel = anchor.slice(0, 7) === today.slice(0, 7) ? today : anchor;
      }
      return mSchedSel;
    }
    function renderAgenda(ag, iso) {
      if (!ag || !iso) return;
      var evs = [];
      try { evs = eventsOnDay(iso) || []; } catch (e) { evs = []; }
      evs = evs.slice().sort(function (a, b) {
        if (!!a.allDay !== !!b.allDay) return a.allDay ? -1 : 1;
        return String(a.start || '').localeCompare(String(b.start || ''));
      });
      var d = new Date(iso + 'T00:00:00');
      var wks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
      var today = schedLocalToday();
      var sig = iso + '|' + evs.map(function (e) { return [e.id, e.title || '', e.start || '', e.end || '', e.place || '', e.source || '', e.color || ''].join(','); }).join(';');
      if (ag.dataset.sig === sig) return;
      ag.dataset.sig = sig;
      var html = '<div class="m-agenda-hd">' +
        '<div class="m-ag-date"><b>' + (d.getMonth() + 1) + '月' + d.getDate() + '日</b>' +
          '<span' + (iso === today ? ' class="em"' : '') + '>' + wks[d.getDay()] + (iso === today ? ' · 今天' : '') + '</span></div>' +
        '<button type="button" class="m-agenda-add" data-agadd>＋ 日程</button>' +
      '</div>';
      if (!evs.length) {
        html += '<div class="m-agenda-empty">这一天没有日程，点右上角添加</div>';
      } else {
        html += '<div class="m-agenda-list">' + evs.map(function (e) {
          var color = safe(function () { return eventColor(e); }) || 'var(--brand)';
          var time = e.allDay ? '全天' : (safe(function () { return fmtEventTime(e); }) || '');
          var meta = [time, e.place || ''].filter(Boolean).join(' · ');
          var src = e.source === 'caldav' ? '<span class="m-ag-src">外部日历</span>' : '';
          return '<button type="button" class="m-ag-item" data-ag-eid="' + esc(e.id) + '" style="--c:' + esc(color) + '">' +
            '<i></i><div class="m-ag-main"><b>' + esc(e.title || '未命名日程') + '</b><span>' + esc(meta) + '</span></div>' + src + '</button>';
        }).join('') + '</div>';
      }
      ag.innerHTML = html;
    }
    function decorateSchedule() {
      var pane = $('#schedulePane');
      if (!pane || pane.hidden) return;
      var month = pane.querySelector('.sc-month');
      var mode = pane.dataset.mode || (month ? 'month' : 'day');
      if (!mode) {
        var onMode = pane.querySelector('.sc-mode.on');
        var mtxt = onMode ? String(onMode.textContent || '').trim() : '';
        mode = mtxt.indexOf('日') !== -1 ? 'day' : mtxt.indexOf('周') !== -1 ? 'week' : 'month';
        pane.dataset.mode = mode;
      }
      var left = pane.querySelector('.sc-left');
      if (left) {
        var subs = left.querySelector('.sc-subs');
        // 订阅日历只在 PC 端配置：手机端只保留勾选显隐，移掉「管理」入口
        if (subs) {
          var mgrs = subs.querySelectorAll('.sc-subs-mgr,[data-calmanage]');
          for (var mi = mgrs.length - 1; mi >= 0; mi--) mgrs[mi].remove();
        }
        var hasSubs = !!(subs && subs.children.length);
        left.style.display = hasSubs ? '' : 'none';
      }
      // 周/日视图：缩短日期范围文案，避免手机宽度下被截断成省略号
      var rng = pane.querySelector('.sc-top .sc-range');
      if (rng && mode !== 'month') {
        var raw = String(rng.textContent || '').trim();
        if (mode === 'week') {
          var rm = raw.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日\s*[-–—~至]\s*(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/);
          if (rm) {
            var aStr = (+rm[2]) + '月' + (+rm[3]) + '日';
            var bStr = String(+rm[5]) === String(+rm[2]) ? ((+rm[6]) + '日') : ((+rm[5]) + '月' + (+rm[6]) + '日');
            rng.textContent = aStr + ' - ' + bStr;
          }
        } else if (mode === 'day') {
          var dm = raw.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日\s*(?:星期|周)?([一二三四五六日天])?/);
          if (dm) rng.textContent = (+dm[2]) + '月' + (+dm[3]) + '日' + (dm[4] ? ' 周' + dm[4] : '');
        }
      }
      if (mode !== 'month') {
        var oldAg = pane.querySelector('#mAgenda');
        if (oldAg) oldAg.remove();
        return;
      }
      var anchor = schedLocalAnchor();
      var monthKey = anchor.slice(0, 7);
      if (mSchedMonthSig !== monthKey) {
        mSchedMonthSig = monthKey;
        mSchedSel = null;
        mAgSig = '';
      }
      var sel = schedSelectedDay();
      $$('.sc-mcell', pane).forEach(function (c) {
        c.classList.toggle('sel', c.dataset.mday === sel);
      });
      var main = pane.querySelector('.sc-main');
      if (!main) return;
      var ag = pane.querySelector('#mAgenda');
      if (!ag) {
        ag = document.createElement('div');
        ag.id = 'mAgenda';
        ag.className = 'm-agenda';
        ag.dataset.sig = '';
        ag.addEventListener('click', function (e) {
          if (e.target.closest('[data-agadd]')) {
            e.preventDefault(); e.stopPropagation();
            openScheduleEditor(sel);
            return;
          }
          var it = e.target.closest('[data-ag-eid]');
          if (it) {
            e.preventDefault(); e.stopPropagation();
            var x = safe(function () { return eventsAll().find(function (v) { return v.id === it.dataset.agEid; }); });
            if (x) safe(function () { openEventEditor(x); });
          }
        });
        main.appendChild(ag);
      }
      renderAgenda(ag, sel);
    }
    /* ---------- 移动端日程表单（覆盖桌面弹窗 openEventEditor） ---------- */
    var mEvState = null;
    function closeMobileEventEditor() {
      var pg = $('#mEvPage');
      if (pg) pg.hidden = true;
      root.classList.remove('m-event-open');
      mEvState = null;
    }
    function mobileEventEditor(ev) {
      var e = ev || { id: '', title: '', start: '', end: '', allDay: false, place: '', note: '', color: '#00b96b' };
      if (e.source === 'caldav') { if (typeof openCalEventView === 'function') openCalEventView(e); return; }
      var isEdit = !!(ev && e.id);
      var d0 = e.start ? String(e.start).slice(0, 10) : schedLocalToday();
      var t0 = e.start && !e.allDay ? String(e.start).slice(11, 16) : '09:00';
      var t1 = e.end ? String(e.end).slice(11, 16) : '10:00';
      if (!t1) t1 = '10:00';
      var colors = ['#00b96b', '#3370ff', '#ff8800', '#f54a45', '#8f959e'];
      var page = $('#mEvPage');
      if (!page) {
        page = document.createElement('div');
        page.id = 'mEvPage';
        page.className = 'm-ev-page';
        document.body.appendChild(page);
      }
      page.hidden = false;
      root.classList.add('m-event-open');
      haptic(8);
      var contactsList = [];
      try { contactsList = cloudcatContacts() || []; } catch (err) { contactsList = []; }
      var contactNames = {};
      contactsList.forEach(function (c) { if (c && c.name) contactNames[c.name] = c; });
      var people = [];
      (e.contacts || []).forEach(function (n) { if (n && people.indexOf(n) === -1) people.push(n); });
      var color = e.color || '#00b96b';
      var weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
      function refreshWeek() {
        var di = $('#mEvDate'), wk = $('#mEvWeek');
        if (!di || !wk) return;
        var v = normalizeDateStr(di.value) || d0;
        var dd = new Date(v + 'T00:00:00');
        wk.textContent = (!isNaN(dd.getTime())) ? weekNames[dd.getDay()] : '';
      }
      function renderPeopleChips() {
        var box = $('#mEvPeopleChips');
        if (!box) return;
        if (!people.length) {
          box.innerHTML = '<span class="m-ev-people-empty">未添加参与人</span>';
        } else {
          box.innerHTML = people.map(function (n) {
            var known = !!contactNames[n];
            return '<span class="m-ev-pchip' + (known ? '' : ' plain') + '">' + avatarHTML(n) + '<span>' + esc(n) + '</span>' +
              '<button type="button" class="m-ev-pchip-x" data-ev-rm="' + esc(n) + '" aria-label="移除参与人">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M7 7l10 10M17 7L7 17"/></svg></button></span>';
          }).join('');
          $$('[data-ev-rm]', box).forEach(function (x) {
            x.onclick = function (evt) { evt.preventDefault(); evt.stopPropagation(); var nm = x.dataset.evRm; people = people.filter(function (p) { return p !== nm; }); renderPeopleChips(); renderPickList($('#mEvPickSearch') ? $('#mEvPickSearch').value : ''); };
          });
        }
        var pb = $('#mEvPeopleCount');
        if (pb) pb.textContent = people.length ? (people.length + ' 人') : '';
      }
      function renderPickList(q) {
        var list = $('#mEvPickList');
        if (!list) return;
        if (!contactsList.length) {
          list.innerHTML = '<div class="m-ev-pick-empty">还没有云猫联系人，可先到「联系人」页添加。</div>';
          return;
        }
        var k = String(q || '').trim().toLowerCase();
        var arr = contactsList.filter(function (c) {
          return !k || [c.name, c.dept, c.company, c.phone, c.email].some(function (v) { return String(v || '').toLowerCase().indexOf(k) !== -1; });
        });
        if (!arr.length) { list.innerHTML = '<div class="m-ev-pick-empty">没有匹配的联系人</div>'; return; }
        list.innerHTML = arr.map(function (c) {
          var on = people.indexOf(c.name) !== -1;
          var sub = [c.dept, c.company, c.phone].filter(Boolean).join(' · ') || '云猫联系人';
          return '<button type="button" class="m-ev-pick-row' + (on ? ' on' : '') + '" data-pick="' + esc(c.name) + '">' +
            '<span class="m-ev-pick-av">' + avatarHTML(c.name) + '</span>' +
            '<span class="m-ev-pick-info"><b>' + esc(c.name) + '</b><em>' + esc(sub) + '</em></span>' +
            '<span class="m-ev-pick-check">' + (on ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : '') + '</span>' +
          '</button>';
        }).join('');
        $$('.m-ev-pick-row', list).forEach(function (row) {
          row.onclick = function () {
            var nm = row.dataset.pick;
            var idx = people.indexOf(nm);
            if (idx >= 0) people.splice(idx, 1); else people.push(nm);
            renderPickList(q);
            renderPeopleChips();
          };
        });
      }
      function openPick() {
        var pk = $('#mEvPicker');
        if (!pk) return;
        pk.hidden = false;
        var si = $('#mEvPickSearch');
        if (si) si.value = '';
        renderPickList('');
        if (si) setTimeout(function () { try { si.focus(); } catch (err) { } }, 60);
      }
      function closePick() { var pk = $('#mEvPicker'); if (pk) pk.hidden = true; }
      var linkedDocs = [];
      try { linkedDocs = (e.docIds || []).map(getDoc).filter(Boolean); } catch (err) { linkedDocs = []; }
      page.innerHTML =
        '<div class="m-ev-top">' +
          '<button type="button" class="m-ev-cancel" id="mEvCancel">取消</button>' +
          '<span class="m-ev-heading">' + (isEdit ? '编辑日程' : '新建日程') + '</span>' +
          '<button type="button" class="m-ev-save" id="mEvSaveBtn">保存</button>' +
        '</div>' +
        '<div class="m-ev-scroll">' +
          '<div class="m-ev-title-row">' +
            '<span class="m-ev-tdot" id="mEvTdot" style="background:' + esc(color) + '"></span>' +
            '<input id="mEvTitle" type="text" placeholder="添加标题" value="' + esc(e.title || '') + '" autocomplete="off">' +
          '</div>' +
          '<section class="m-ev-card">' +
            '<div class="m-ev-row m-ev-date-row">' +
              '<svg class="m-ev-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.2v3.4M16 3.2v3.4"/></svg>' +
              '<div class="m-ev-datetime"><input id="mEvDate" type="date" value="' + esc(d0) + '"><span class="m-ev-week" id="mEvWeek"></span></div>' +
              '<label class="m-ev-switch"><input type="checkbox" id="mEvAllDay"' + (e.allDay ? ' checked' : '') + '><span>全天</span><i></i></label>' +
            '</div>' +
            '<div class="m-ev-row m-ev-time-row" id="mEvTimeRow">' +
              '<svg class="m-ev-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>' +
              '<div class="m-ev-times"><input id="mEvStart" type="time" value="' + esc(t0) + '"><span>至</span><input id="mEvEnd" type="time" value="' + esc(t1) + '"></div>' +
            '</div>' +
            '<div class="m-ev-row">' +
              '<svg class="m-ev-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s6.5-5.8 6.5-11a6.5 6.5 0 10-13 0c0 5.2 6.5 11 6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>' +
              '<input id="mEvPlace" type="text" placeholder="添加地点 / 会议链接" value="' + esc(e.place || '') + '">' +
            '</div>' +
            '<div class="m-ev-row m-ev-people-row">' +
              '<svg class="m-ev-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.1"/><path d="M3.6 19c0-3 2.4-4.8 5.4-4.8s5.4 1.8 5.4 4.8M16 5.3a3 3 0 0 1 0 5.4M17.5 14.1c2 .7 3.1 2.4 3.1 4.5"/></svg>' +
              '<div class="m-ev-people-main">' +
                '<div class="m-ev-people-chips" id="mEvPeopleChips"></div>' +
                '<button type="button" class="m-ev-people-add" id="mEvPeopleAdd"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg><span>添加参与人</span><em id="mEvPeopleCount"></em></button>' +
              '</div>' +
            '</div>' +
          '</section>' +
          '<section class="m-ev-card m-ev-note-card">' +
            '<div class="m-ev-note-h">备注</div>' +
            '<textarea id="mEvNote" placeholder="添加备注">' + esc(e.note || '') + '</textarea>' +
          '</section>' +
          '<section class="m-ev-card">' +
            '<div class="m-ev-row m-ev-color-row"><span class="m-ev-lbl">颜色</span>' +
              '<div class="m-ev-colors" id="mEvColors">' + colors.map(function (c) {
                return '<button type="button" class="m-ev-color' + (c === color ? ' on' : '') + '" data-c="' + c + '" style="--c:' + c + '" aria-label="颜色"></button>';
              }).join('') + '</div>' +
            '</div>' +
            (linkedDocs.length ? '<div class="m-ev-docs"><span class="m-ev-lbl">关联笔记</span><div class="m-ev-doc-chips">' + linkedDocs.map(function (d) {
              return '<button type="button" class="m-ev-doc-chip" data-evdoc="' + esc(d.id) + '">' + esc(d.title || '无标题文档') + '</button>';
            }).join('') + '</div></div>' : '') +
          '</section>' +
          (isEdit ? '<button type="button" class="m-ev-del" id="mEvDelete">删除日程</button>' : '') +
          '<div class="m-ev-tip">本地日历日程保存在这台手机上</div>' +
        '</div>' +
        '<div class="m-ev-picker" id="mEvPicker" hidden>' +
          '<div class="m-ev-picker-panel">' +
            '<div class="m-ev-picker-head"><button type="button" id="mEvPickCancel">取消</button><b>选择联系人</b><button type="button" id="mEvPickDone" class="primary">完成</button></div>' +
            '<div class="m-ev-pick-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="6.2"/><path d="M15.8 15.8L20 20"/></svg><input id="mEvPickSearch" type="search" placeholder="搜索云猫联系人" autocomplete="off"></div>' +
            '<div class="m-ev-pick-list" id="mEvPickList"></div>' +
          '</div>' +
        '</div>';

      var dateI = $('#mEvDate'), startI = $('#mEvStart'), endI = $('#mEvEnd'), allI = $('#mEvAllDay');
      var timeRow = $('#mEvTimeRow');
      function syncAllDay() {
        var on = !!(allI && allI.checked);
        if (timeRow) timeRow.hidden = on;
      }
      if (allI) allI.onchange = syncAllDay;
      syncAllDay();
      refreshWeek();
      if (dateI) dateI.addEventListener('change', refreshWeek);
      if (dateI) dateI.addEventListener('input', refreshWeek);
      renderPeopleChips();
      $$('.m-ev-color', page).forEach(function (b) {
        b.onclick = function () {
          color = b.dataset.c;
          $$('.m-ev-color', page).forEach(function (x) { x.classList.toggle('on', x === b); });
          var dot = $('#mEvTdot'); if (dot) dot.style.background = color;
        };
      });
      $$('[data-evdoc]', page).forEach(function (b) {
        b.onclick = function () { var id = b.dataset.evdoc; closeMobileEventEditor(); try { openDoc(id); } catch (err) { } };
      });
      var addBtn = $('#mEvPeopleAdd'); if (addBtn) addBtn.onclick = openPick;
      var pkCancel = $('#mEvPickCancel'); if (pkCancel) pkCancel.onclick = closePick;
      var pkDone = $('#mEvPickDone'); if (pkDone) pkDone.onclick = closePick;
      var pkSearch = $('#mEvPickSearch'); if (pkSearch) pkSearch.addEventListener('input', function () { renderPickList(pkSearch.value); });
      var cancelBtn = $('#mEvCancel'); if (cancelBtn) cancelBtn.onclick = function () { closeMobileEventEditor(); haptic(4); };
      var saveBtn = $('#mEvSaveBtn');
      if (saveBtn) saveBtn.onclick = function () {
        var st = stateRef(); if (!st) return;
        var title = ($('#mEvTitle').value || '').trim() || '未命名日程';
        var date = normalizeDateStr(dateI && dateI.value) || d0;
        var isAll = !!(allI && allI.checked);
        var stt = isAll ? date : (date + ' ' + ((startI && startI.value) || '09:00'));
        var enn = isAll ? date : (date + ' ' + ((endI && endI.value) || ''));
        if (!isAll && enn && enn < stt) enn = stt;
        var data = {
          id: e.id || uid('ev'), title: title, start: stt, end: enn, allDay: isAll,
          place: ($('#mEvPlace').value || '').trim(), note: ($('#mEvNote').value || '').trim(), color: color
        };
        if (people.length) data.contacts = people.slice();
        st.events = st.events || [];
        var idx = -1;
        for (var i = 0; i < st.events.length; i++) if (st.events[i].id === data.id) { idx = i; break; }
        var meta = (idx >= 0 ? st.events[idx] : e) || {};
        if (meta.fromCalId) { data.fromCalId = meta.fromCalId; data.fromCalEv = meta.fromCalEv; }
        if (idx >= 0) st.events[idx] = data; else st.events.push(data);
        try { persist(); } catch (err) { }
        closeMobileEventEditor();
        try { if (st.view === 'schedule') renderSidebar(); } catch (err) { }
        try { if (typeof refreshScheduleIfOpen === 'function') refreshScheduleIfOpen(); } catch (err) { }
        mSchedMonthSig = '';
        updateChrome();
        toast(isEdit ? '日程已更新' : '日程已创建');
      };
      var delBtn = $('#mEvDelete');
      if (delBtn) delBtn.onclick = function () {
        var run = function () {
          var st = stateRef(); if (!st) return;
          st.events = (st.events || []).filter(function (x) { return x.id !== e.id; });
          try { persist(); } catch (err) { }
          closeMobileEventEditor();
          try { renderSidebar(); } catch (err) { }
          try { if (typeof refreshScheduleIfOpen === 'function') refreshScheduleIfOpen(); } catch (err) { }
          mSchedMonthSig = '';
          updateChrome();
          toast('日程已删除');
        };
        if (typeof confirmBox === 'function') {
          Promise.resolve(confirmBox({ title: '删除日程？', desc: '该日程将从云猫笔记本地日历中移除，删除后不可恢复。', ok: '删除' })).then(function (yes) {
            if (!yes) { var pg = $('#mEvPage'); if (pg) pg.hidden = false; root.classList.add('m-event-open'); }
            else run();
          });
          var pg2 = $('#mEvPage'); if (pg2) pg2.hidden = true; root.classList.remove('m-event-open');
        } else if (window.confirm('删除这条日程？')) run();
      };
      setTimeout(function () {
        var ti = $('#mEvTitle');
        if (ti && !isEdit) { try { ti.focus(); } catch (err) { } }
      }, 200);
    }
    window.openEventEditor = mobileEventEditor;

    function openScheduleEditor(iso) {
      var d = iso || schedLocalToday();
      try {
        if (typeof openEventEditor === 'function') {
          openEventEditor({ start: d + ' 09:00', end: d + ' 10:00', allDay: false, color: '#00b96b' });
          return;
        }
      } catch (e) { }
      var btn = $('#scNew'); if (btn) btn.click();
    }
    // 月历空白/日期点击：选中日期并在下方显示议程（拦截 app 原有切换到日视图的点击）；点事件照常打开详情
    var schedulePane = $('#schedulePane');
    if (schedulePane) {
      schedulePane.addEventListener('click', function (e) {
        if (mScreen !== 'schedule') return;
        var cell = e.target.closest && e.target.closest('.sc-mcell');
        if (!cell) return;
        if (e.target.closest('[data-eid]')) return;
        if ((schedulePane.dataset.mode || 'month') !== 'month') return;
        e.preventDefault(); e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        mSchedSel = cell.dataset.mday;
        decorateSchedule();
        haptic(5);
      }, true);
      if (window.MutationObserver) {
        new MutationObserver(function () {
          if (mScreen !== 'schedule') return;
          if (mSchedRaf) cancelAnimationFrame(mSchedRaf);
          mSchedRaf = requestAnimationFrame(function () { mSchedRaf = 0; decorateSchedule(); });
        }).observe(schedulePane, { childList: true });
      }
    }

    /* ---------- 项目 FAB 动作面板 ---------- */
    function projFrameDoc() {
      var f = $('#projectsFrame');
      try { return f && f.contentWindow ? f.contentDocument : null; } catch (e) { return null; }
    }
    function projAction(act) {
      var doc = projFrameDoc();
      if (!doc) { hostToast('项目模块还在加载'); return; }
      if (act === 'new-project') {
        var np = doc.querySelector('[data-act="new-project"]');
        if (np) { np.click(); return; }
        hostToast('请稍后再试');
        return;
      }
      var rbAdd = doc.querySelector('[data-act="rb-new-req"]');
      if (rbAdd) { rbAdd.click(); return; }
      var add = doc.querySelector('[data-act="add-req"]');
      if (add) { add.click(); return; }
      var tabs = Array.prototype.slice.call(doc.querySelectorAll('.tabs .tab, .tab'));
      var reqTab = tabs.filter(function (t) { return /需求/.test(t.textContent || ''); })[0];
      if (reqTab) {
        reqTab.click();
        setTimeout(function () {
          var d2 = projFrameDoc();
          var a2 = d2 && d2.querySelector('[data-act="add-req"]');
          if (a2) a2.click(); else hostToast('请先选择一个项目');
        }, 180);
      } else {
        hostToast('请先选择一个项目');
      }
    }
    function openProjFabSheet() {
      var pdoc = projFrameDoc();
      var noProject = !!(pdoc && pdoc.querySelector('.empty-page, .rb-empty [data-act="new-project"]'));
      var html =
        '<div class="m-sheet-head">新建</div>' +
        (noProject ? '' : '<button type="button" class="m-sheet-item" data-proj-act="add-req">' +
          '<span class="m-si-ico"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 12.5h8M8 16h5"/></svg></span><span>新建需求</span></button>') +
        '<button type="button" class="m-sheet-item" data-proj-act="new-project">' +
          '<span class="m-si-ico"><svg viewBox="0 0 24 24"><rect x="3.2" y="7.2" width="17.6" height="12.6" rx="2.4"/><path d="M8.8 7.2V5.4A1.4 1.4 0 0 1 10.2 4h3.6a1.4 1.4 0 0 1 1.4 1.4v1.8M12 10.5v5M9.5 13h5"/></svg></span><span>新建项目</span></button>' +
        '<button type="button" class="m-sheet-cancel" data-close>取消</button>';
      var mask = openSheetShell('mFabSheet', html);
      mask.addEventListener('click', function (e) {
        var b = e.target.closest('[data-proj-act]');
        if (!b) return;
        var act = b.dataset.projAct;
        closeSheet();
        setTimeout(function () { projAction(act); }, 50);
      });
    }

    /* ---------- FAB 分发 ---------- */
    function callFrame(sel, fnName) {
      var tries = 0;
      (function attempt() {
        var f = $(sel);
        try {
          if (f && f.contentWindow && typeof f.contentWindow[fnName] === 'function') {
            f.contentWindow[fnName]();
            return;
          }
        } catch (e) { }
        if (++tries < 24) setTimeout(attempt, 120);
        else root.classList.remove('m-subsheet-open');
      })();
    }
    fab.addEventListener('click', function () {
      haptic(10);
      if (mScreen === 'notes') {
        mDocOpen = true; mReturnView = null; mEditNext = true;
        safe(function () { newDoc(); });
        updateChrome();
        setTimeout(function () {
          var ti = $('#docTitle');
          if (!ti || mScreen !== 'doc') return;
          try {
            if (document.activeElement === ti) ti.blur();
            ti.focus();
            if (typeof ti.setSelectionRange === 'function') {
              var n = String(ti.value || '').length;
              try { ti.setSelectionRange(n, n); } catch (e) { }
            }
          } catch (e) { }
        }, 180);
      } else if (mScreen === 'memo') {
        root.classList.add('m-subsheet-open');
        callFrame('#notesPane iframe', '__mOpenMemoCompose');
      } else if (mScreen === 'todo') {
        root.classList.add('m-subsheet-open');
        callFrame('#todoPane iframe', '__mOpenTodoAdd');
      } else if (mScreen === 'schedule') {
        openScheduleEditor(schedSelectedDay());
      } else if (mScreen === 'projects') {
        openProjFabSheet();
      } else if (mScreen === 'contacts') {
        var cf = $('#contactsFrame');
        try {
          var cw = cf && cf.contentWindow;
          if (cw && cw.contactsApp && typeof cw.contactsApp.openAddContact === 'function') cw.contactsApp.openAddContact();
          else if (cf && cf.contentDocument) {
            var addBtn = cf.contentDocument.getElementById('addContactBtnSide');
            if (addBtn) addBtn.click();
          }
        } catch (e) { }
      }
    });

    /* ---------- 顶栏按钮 / 底部 Tab ---------- */
    var menuBtnEl = $('#mMenuBtn');
    if (menuBtnEl) {
      menuBtnEl.addEventListener('click', function () {
        if (mScreen === 'doc') { goBack(); return; }
        if (root.classList.contains('m-drawer-open')) closeDrawer(); else openDrawer();
      });
    }
    scrim.addEventListener('click', function () {
      if (root.classList.contains('m-drawer-open')) { closeDrawer(); return; }
      if (root.classList.contains('m-tag-panel-open')) { closeMobileTagPanel(); return; }
      if (root.classList.contains('m-outline-open')) closeOutline();
    });
    var actMore = $('#mActMore');
    if (actMore) actMore.addEventListener('click', openDocSheet);
    var actSearch = $('#mActSearch');
    if (actSearch) actSearch.addEventListener('click', openTopSearch);
    var editBtnEl = $('#mDocEditFab');
    if (editBtnEl) editBtnEl.addEventListener('click', function () {
      var doc = activeDocObj();
      if (!isNormalDoc(doc)) return;
      if (mDocEditing) { setDocEditing(false); toast('已退出编辑'); }
      else { requestDocEdit('editor'); }
    });
    // 新建文档时 app.js 会自动 focus 标题 → 自动进入编辑态；阅读模式点标题也直接进入编辑
    var docTitleEl = $('#docTitle');
    if (docTitleEl) {
      docTitleEl.addEventListener('focus', function () {
        var doc = activeDocObj();
        if (!doc || !isNormalDoc(doc) || mDocEditing) return;
        if (mScreen !== 'doc') { mEditNext = true; return; }
        if (root.classList.contains('m-doc-read') && !mEditSyncPending) {
          requestDocEdit('title');
        }
      });
      docTitleEl.addEventListener('click', function () {
        if (root.classList.contains('m-doc-read') && docTitleEl.readOnly) {
          var doc = activeDocObj();
          if (doc && isNormalDoc(doc) && !mEditSyncPending) { docTitleEl.blur(); requestDocEdit('title'); }
        }
      });
    }
    // 阅读模式下拦截会改内容的编辑器交互；链接、标题/目录折叠、折叠块 summary、代码块收起与复制仍可操作
    var editorEl = $('#editor');
    if (editorEl) editorEl.addEventListener('click', function (e) {
      if (!root.classList.contains('m-doc-read')) return;
      var t = e.target;
      if (!t || !t.closest) { e.preventDefault(); e.stopPropagation(); return; }
      if (t.closest('a[href], .hfold, .toc-hd, .code-fold, [data-copy]')) return;
      var sum = t.closest('summary');
      if (sum && sum.parentElement && sum.parentElement.matches('details.fold')) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    var todayBtn = $('#mTodayBtn');
    if (todayBtn) {
      todayBtn.addEventListener('click', function () {
        mSchedSel = schedLocalToday();
        mSchedMonthSig = '';
        var btn = schedulePane && schedulePane.querySelector('[data-stoday]');
        if (btn) btn.click();
        setTimeout(function () { decorateSchedule(); }, 70);
        haptic(6);
      });
    }
    tabbar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mtab]');
      if (!b) return;
      if (b.dataset.mtab === '__more') { haptic(6); openMoreSheet(); return; }
      if (b.dataset.mtab === 'mine') { haptic(6); openMineSettings(); return; }
      goTab(b.dataset.mtab);
    });

    /* ---------- 抽屉 / 侧栏相关委派 ---------- */
    // 侧栏导航点击统一接管（保证联系人/项目/日程的显隐与移动端顶栏一致）
    document.addEventListener('click', function (e) {
      var n = e.target.closest && e.target.closest('.sidebar .nav-item');
      if (!n) return;
      e.preventDefault();
      e.stopPropagation();
      var view = n.dataset.view || 'all';
      var stNav = stateRef();
      if (stNav && (stNav.kbPage === 'kbhome' || stNav.kbPage === 'hub')) {
        stNav.kbPage = 'doc';
        mDocKbOrigin = null;
        try { persist(); } catch (eNav) { }
      }
      closeDrawer();
      if (view === 'contacts') {
        var st = stateRef();
        if (st) st.view = 'contacts';
        mDocOpen = false;
        safe(function () { renderSidebar(); });
        safe(function () { showToolPanes(); });
        safe(function () { renderContactsPage(); });
        updateChrome();
        return;
      }
      if (view === 'calendar') {
        // 日历看板不是移动端主入口，直接去日程
        setView('schedule');
        return;
      }
      if (view === 'tags') {
        closeDrawer();
        setView('tags');
        setTimeout(function () { openMobileTagPanel(); }, 30);
        return;
      }
      setView(view);
    }, true);
    // 侧栏文档点击 / 新建文档：标记进入文档编辑态
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('.sidebar .nav-item')) return;
      var docEl = t.closest('#sbList .doc-item');
      if (docEl && !t.closest('button')) {
        var stSb = stateRef();
        if (stSb && (stSb.kbPage === 'kbhome' || stSb.kbPage === 'hub')) {
          mDocKbOrigin = { kbScopeAll: !!stSb.kbScopeAll, activeKbId: stSb.activeKbId || 'kb_personal', kbPage: stSb.kbPage };
        } else {
          mDocKbOrigin = null;
        }
        mDocOpen = true; mReturnView = null;
        setTimeout(updateChrome, 30);
        setTimeout(closeDrawer, 30);
        return;
      }
      if (t.closest('#btnNewDoc')) {
        mDocKbOrigin = null;
        mDocOpen = true; mReturnView = null; mEditNext = true;
        setTimeout(updateChrome, 40);
        setTimeout(closeDrawer, 40);
      }
    }, true);
    // 右键菜单选「打开」后也进入文档编辑态
    document.addEventListener('click', function (e) {
      var it = e.target.closest && e.target.closest('.ctx-menu .ctx-item');
      if (!it) return;
      if (/^\s*打开/.test(it.textContent || '')) {
        var stCtx = stateRef();
        if (stCtx && (stCtx.kbPage === 'kbhome' || stCtx.kbPage === 'hub')) {
          mDocKbOrigin = { kbScopeAll: !!stCtx.kbScopeAll, activeKbId: stCtx.activeKbId || 'kb_personal', kbPage: stCtx.kbPage };
        } else {
          mDocKbOrigin = null;
        }
        mDocOpen = true; mReturnView = null;
        setTimeout(updateChrome, 40);
      }
      setTimeout(function () {
        if (!document.querySelector('.ctx-menu')) closeDrawer();
        updateChrome();
      }, 140);
    }, true);
    // 长按抽屉文档
    var lp = { timer: null, el: null, x: 0, y: 0, fired: false, suppressUntil: 0 };
    function cancelLp() {
      if (lp.timer) { clearTimeout(lp.timer); lp.timer = null; }
      if (lp.el) lp.el.classList.remove('pressing');
      lp.el = null;
    }
    var sbList = $('#sbList');
    if (sbList) {
      sbList.addEventListener('touchstart', function (e) {
        var el = e.target.closest && e.target.closest('.doc-item, .folder-row');
        if (!el || (e.target.closest && e.target.closest('button'))) return;
        if (e.touches.length !== 1) return;
        var t = e.touches[0];
        cancelLp();
        lp.el = el; lp.x = t.clientX; lp.y = t.clientY; lp.fired = false;
        lp.timer = setTimeout(function () {
          lp.timer = null;
          if (!lp.el) return;
          lp.fired = true;
          lp.suppressUntil = Date.now() + 700;
          lp.el.classList.add('pressing');
          haptic(18);
          window.__mLongPressCtxAt = Date.now();
          try {
            lp.el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: lp.x, clientY: lp.y, button: 2 }));
          } catch (err) { }
        }, 520);
      }, { passive: true });
      sbList.addEventListener('touchmove', function (e) {
        if (!lp.timer) return;
        var t = e.touches[0];
        if (Math.abs(t.clientX - lp.x) > 10 || Math.abs(t.clientY - lp.y) > 10) cancelLp();
      }, { passive: true });
      sbList.addEventListener('touchend', function () { cancelLp(); }, { passive: true });
      sbList.addEventListener('touchcancel', function () { cancelLp(); }, { passive: true });
      sbList.addEventListener('click', function (e) {
        if (Date.now() < lp.suppressUntil) { e.preventDefault(); e.stopPropagation(); }
      }, true);
    }

    /* ---------- 小记/待办面板关闭通知 ---------- */
    window.addEventListener('message', function (ev) {
      var d = ev.data;
      if (!d || d.type !== 'm-subsheet') return;
      if (d.page === 'memo' && mScreen !== 'memo') return;
      if (d.page === 'todo' && mScreen !== 'todo') return;
      root.classList.toggle('m-subsheet-open', !!d.open);
    });

    /* ---------- 页面内右滑打开抽屉（左缘交给系统返回；抽屉打开后左滑关闭） ---------- */
    var sideEl = $('.sidebar');
    var sw = { x: 0, y: 0, t: 0, from: '', w: 0, tracking: false, dead: false };
    var swClickUntil = 0;
    function swipeBlocked(target) {
      if (!target || !target.closest) return false;
      if (target.closest('input,textarea,select,[contenteditable=""],[contenteditable="true"],.modal-mask,.modal-layer,.m-sheet-mask,.rev-drawer,.drawer,.outline,.tag-panel,.m-compose-mask,.m-todo-add-mask,#mFabSheet,#mSheet,.m-contact-sheet-mask,.contact-sheet-mask')) return true;
      if (target.closest('.m-home-chips,.chips,.tabs,.req-filters,.m-gs-chips,.m-ev-people-chips,.m-cal-strip,.cal-strip,.m-doc-toolbar,.req-tools,.doc-cat-tools,.m-cal-weekdays,.m-doc-words')) return true;
      return false;
    }
    function swipeHasHScroll(target) {
      var el = target;
      while (el && el.nodeType === 1 && el !== document.body && el !== document.documentElement) {
        try {
          var cs = getComputedStyle(el);
          if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 4) return true;
        } catch (err) { }
        el = el.parentElement;
      }
      return false;
    }
    function swipeHasBlockingLayer() {
      if (root.classList.contains('m-gsearch-open') || root.classList.contains('m-outline-open') || root.classList.contains('m-tag-panel-open') ||
          root.classList.contains('m-sched-search-open') || root.classList.contains('m-sync-open') ||
          root.classList.contains('m-event-open')) return true;
      var mm = $('#modalMask');
      if (mm && mm.classList.contains('show')) return true;
      if ($('#mGlobalSearch') && !$('#mGlobalSearch').hidden) return true;
      if (document.querySelector('.m-sheet-mask,.rev-drawer.show,.drawer.show,.outline.show,.tag-panel.show,.m-compose-mask,.m-todo-add-mask')) return true;
      return false;
    }
    function drawerWidth() { return sideEl ? sideEl.getBoundingClientRect().width : Math.min(window.innerWidth * .84, 320); }
    document.addEventListener('touchstart', function (e) {
      sw.from = ''; sw.tracking = false; sw.dead = false;
      if (e.touches.length !== 1) return;
      var t = e.touches[0];
      sw.x = t.clientX; sw.y = t.clientY; sw.t = Date.now();
      if (root.classList.contains('m-drawer-open')) {
        if (e.target.closest && e.target.closest('.sidebar, #mScrim')) sw.from = 'side';
        return;
      }
      if (swipeHasBlockingLayer()) return;
      if (swipeBlocked(e.target) || swipeHasHScroll(e.target)) return;
      try { var sel = window.getSelection && window.getSelection(); if (sel && String(sel).trim()) return; } catch (err) { }
      var zone = Math.min(52, Math.max(36, window.innerWidth * .13));
      if (t.clientX <= zone) {
        // 左缘右滑交给 Android 系统返回手势（不拦截，也不阻止默认行为）
        sw.from = '';
        return;
      }
      // 页面内右滑：笔记页面呼出笔记侧边栏；其他功能面板由各自 iframe 呼出对应侧边栏
      sw.from = 'page';
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (!sw.from || sw.dead) return;
      if (e.touches.length !== 1) { sw.dead = true; return; }
      var t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
      if (sw.from !== 'page') return;
      if (!sw.tracking) {
        if (Math.abs(dy) > 24 && Math.abs(dy) >= Math.abs(dx)) { sw.dead = true; return; }
        if (dx < -14 && Math.abs(dx) > Math.abs(dy)) { sw.dead = true; return; }
        if (dx > 14 && dx > Math.abs(dy) * 1.35) sw.tracking = true;
        else return;
      }
    }, { passive: true });
    function finishSwipe(e) {
      if (!sw.from) return;
      var t = e.changedTouches && e.changedTouches[0];
      if (sw.from === 'side') {
        if (t) {
          var sdx = t.clientX - sw.x, sdy = t.clientY - sw.y, sdt = Date.now() - sw.t;
          if (sdt < 700 && Math.abs(sdy) < 64 && sdx < -48) closeDrawer();
        }
        sw.from = ''; return;
      }
      if (sw.from === 'page') {
        if (sw.tracking && t && !sw.dead) {
          var pdx = t.clientX - sw.x, pdy = t.clientY - sw.y, pdt = Math.max(1, Date.now() - sw.t);
          var pfast = pdx / pdt > .45 && pdx > 36;
          if (pdt < 800 && Math.abs(pdy) < 70 && (pdx > 56 || pfast)) {
            swClickUntil = Date.now() + 350;
            if (mScreen === 'notes' || mScreen === 'doc') openDrawer();
          }
        }
        sw.from = ''; return;
      }
      sw.from = '';
    }
    document.addEventListener('touchend', finishSwipe, { passive: true });
    document.addEventListener('touchcancel', function () {
      sw.from = ''; sw.tracking = false;
      root.classList.remove('m-drawer-dragging');
      root.style.removeProperty('--m-drawer-x');
      root.style.removeProperty('--m-drawer-scrim');
    }, { passive: true });
    document.addEventListener('click', function (e) {
      if (Date.now() < swClickUntil) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    window.addEventListener('message', function (ev) {
      var d = ev.data;
      if (!d) return;
      if (d.type === 'm-open-drawer') openDrawer();
      else if (d.type === 'm-close-drawer') closeDrawer();
    });

    /* ---------- 返回键 / 返回处理 ---------- */
    function goBack() {
      if (root.classList.contains('m-gsearch-open')) { closeGlobalSearch(); return true; }
      if ($('#mFabSheet') || $('#mSheet')) { closeSheet(); return true; }
      if (root.classList.contains('m-sync-open')) { hideSyncPage(); return true; }
      if ($('#mEvPicker') && !$('#mEvPicker').hidden) { var pd0 = $('#mEvPickDone'); if (pd0) pd0.click(); return true; }
      if ($('#mEvPage') && !$('#mEvPage').hidden) { closeMobileEventEditor(); return true; }
      if (root.classList.contains('m-sched-search-open')) { closeScheduleSearch(); return true; }
      if (root.classList.contains('m-drawer-open')) { closeDrawer(); return true; }
      if (root.classList.contains('m-tag-panel-open')) { closeMobileTagPanel(); return true; }
      if (root.classList.contains('m-outline-open')) { closeOutline(); return true; }
      var mask = $('#modalMask');
      if (mask && mask.classList.contains('show')) {
        if (typeof window.__mSetBack === 'function' && window.__mSetBack()) return true;
        try { if (typeof closeModal === 'function') closeModal(); else mask.classList.remove('show'); } catch (e) { mask.classList.remove('show'); }
        return true;
      }
      var hist = $('#historyDrawer');
      if (hist && hist.classList.contains('show')) { var hc = $('#btnHistoryClose'); if (hc) hc.click(); return true; }
      var rev = $('#revDrawer');
      if (rev && rev.classList.contains('show')) {
        try { if (typeof closeRevPreview === 'function') closeRevPreview(); else rev.classList.remove('show'); } catch (e) { rev.classList.remove('show'); }
        return true;
      }
      if ($('.popmenu')) { $$('.popmenu').forEach(function (m) { m.remove(); }); return true; }
      if ($('.ctx-menu')) { $$('.ctx-menu').forEach(function (m) { m.remove(); }); return true; }
      if ($('.blk-menu,.bm-sub')) { $$('.blk-menu,.bm-sub').forEach(function (m) { m.remove(); }); return true; }
      var sl = $('#slash');
      if (sl && sl.classList.contains('show')) { try { if (typeof closeSlash === 'function') closeSlash(); } catch (e) { } return true; }
      if (mScreen === 'doc') {
        detachActiveDoc();
        mDocOpen = false;
        var kbOrigin = mDocKbOrigin; mDocKbOrigin = null;
        if (kbOrigin) {
          var stKb = stateRef();
          if (stKb) {
            stKb.kbScopeAll = !!kbOrigin.kbScopeAll;
            stKb.activeKbId = kbOrigin.activeKbId || stKb.activeKbId || 'kb_personal';
            stKb.kbPage = (kbOrigin.kbPage === 'hub') ? 'hub' : 'kbhome';
            stKb.view = 'all';
            try { persist(); } catch (eKb3) { }
          }
          safe(function () { renderSidebar(); });
          safe(function () { renderCrumbs(); });
          updateChrome();
          renderMobileKbPage(true);
          return true;
        }
        var rv = mReturnView; mReturnView = null;
        if (rv && ['all', 'recent', 'star', 'tags', 'trash', 'projects', 'schedule', 'todo', 'memo'].indexOf(rv) !== -1) {
          setView(rv);
        } else {
          updateChrome();
          refreshHomeIfNeeded();
        }
        return true;
      }
      if (mScreen === 'contacts') { setView('all'); return true; }
      if (mScreen === 'memo' || mScreen === 'schedule' || mScreen === 'todo' || mScreen === 'projects') {
        setView('all');
        return true;
      }
      return false;
    }
    window.__mBack = function () {
      // 底部面板/弹窗/抽屉/大纲优先
      if (root.classList.contains('m-gsearch-open')) { closeGlobalSearch(); return true; }
      if ($('#mFabSheet') || $('#mSheet')) { closeSheet(); return true; }
      if (root.classList.contains('m-sync-open')) { hideSyncPage(); return true; }
      if ($('#mEvPicker') && !$('#mEvPicker').hidden) { var pd0 = $('#mEvPickDone'); if (pd0) pd0.click(); return true; }
      if ($('#mEvPage') && !$('#mEvPage').hidden) { closeMobileEventEditor(); return true; }
      if (root.classList.contains('m-sched-search-open')) { closeScheduleSearch(); return true; }
      var mm = $('#modalMask');
      if (mm && mm.classList.contains('show')) {
        if (typeof window.__mSetBack === 'function' && window.__mSetBack()) return true;
        try { if (typeof closeModal === 'function') closeModal(); else mm.classList.remove('show'); } catch (e) { mm.classList.remove('show'); }
        return true;
      }
      if (root.classList.contains('m-drawer-open')) { closeDrawer(); return true; }
      if (root.classList.contains('m-tag-panel-open')) { closeMobileTagPanel(); return true; }
      if (root.classList.contains('m-outline-open')) { closeOutline(); return true; }
      // 让当前可见的子模块（项目 / 待办 / 联系人 / 小记 iframe）先处理内部返回（输入面板、详情、弹窗等）
      var frames = ['.projects-page:not([hidden]) iframe', '#todoPane:not([hidden]) iframe', '#contactsPage:not([hidden]) iframe', '#notesPane:not([hidden]) iframe'];
      for (var i = 0; i < frames.length; i++) {
        var f = $(frames[i]);
        try {
          if (f && f.contentWindow && typeof f.contentWindow.__mBack === 'function' && f.contentWindow.__mBack()) return true;
        } catch (e) { }
      }
      return goBack();
    };
    window.mSyncBar = updateChrome;

    /* ---------- 启动同步 ---------- */
    initMobileSync();
    initScrollHideTopbar();
    try { renderMobileKbNav(true); } catch (eKbNav) { }
    updateChrome();
    // 冷启动过渡背景：等首页真实内容完成首帧绘制后再淡出，避免看到空白「无标题」文档
    (function scheduleBootSplashDismiss() {
      if (!window.__mHideBootSplash || window.__mBootDismissScheduled) return;
      window.__mBootDismissScheduled = true;
      var tries = 0;
      function ready() {
        if (!stateRef()) return false;
        if (mScreen === 'notes') return !!(homeList && homeList.innerHTML);
        // 若上次停留在小记/待办/项目等页面，等对应容器挂载好即可收起启动页，不再固定等超时
        if (mScreen === 'memo' || mScreen === 'todo' || mScreen === 'projects') {
          var sel = mScreen === 'memo' ? '#notesPane iframe' : mScreen === 'todo' ? '#todoPane iframe' : '#projectsFrame';
          var fr = $(sel);
          try { return !!(fr && fr.getAttribute('src') && fr.contentDocument && fr.contentDocument.body && fr.contentDocument.body.children.length); } catch (e) { return false; }
        }
        return root.classList.contains('m-screen-' + mScreen);
      }
      function tick() {
        if (ready() || ++tries > 45) {
          requestAnimationFrame(function () {
            requestAnimationFrame(function () {
              try { window.__mHideBootSplash(); } catch (e) { }
            });
          });
          return;
        }
        setTimeout(tick, 70);
      }
      setTimeout(tick, 60);
    })();
    syncSystemBar();
    setInterval(updateChrome, 350);
    document.addEventListener('input', function (e) {
      if (!e.target || e.target.id !== 'docTitle') return;
      // 标题输入时只同步顶部标题文本，避免每个字符都跑完整的 updateChrome/底栏查询
      var t = String(e.target.value || '').trim() || '无标题文档';
      var te = $('#mTitle');
      if (te && te.textContent !== t) te.textContent = t;
    }, true);
  }

  /* 子页面（项目 / 小记 / 待办 / 联系人 iframe）：页面内右滑拉起本功能侧边栏，左缘交给系统返回 */
  function installSubpageSwipeDrawer() {
    if (window.parent === window) return;
    if (document.__mSubSwipeInit) return;
    document.__mSubSwipeInit = true;
    var body = document.body;
    var sw = { x: 0, y: 0, t: 0, from: '', tracking: false, dead: false };
    var clickUntil = 0;
    function ownOpen() {
      try {
        if (typeof window.__mOpenSide === 'function' && window.__mOpenSide()) return true;
      } catch (e) { }
      var path = location.pathname || '';
      if (/projects\.html/i.test(path)) {
        var ps = document.querySelector('.m-proj-switch');
        if (ps) { ps.click(); return true; }
      }
      if (/todo\.html/i.test(path)) {
        var app = document.getElementById('app');
        if (app && window.innerWidth <= 840) { app.classList.add('side-open'); return true; }
      }
      if (/contacts\.html/i.test(path)) {
        var board = document.querySelector('.board.mobile-detail');
        var back = document.getElementById('backBtn');
        if (board && back) { back.click(); return true; }
      }
      // 小记页由 initMemoPage 提供 window.__mOpenSide；其余没有独立侧栏的面板不再错误拉起笔记侧边栏
      return false;
    }
    function blocked(target) {
      if (!target || !target.closest) return false;
      if (target.closest('input,textarea,select,[contenteditable=""],[contenteditable="true"]')) return true;
      if (target.closest('.chips,.req-filters,.tabs,.m-cal-strip,.cal-strip,.req-tools,.req-res-row,.m-gs-chips,.contact-sheet-mask,.m-contact-sheet-mask')) return true;
      if (body.classList.contains('m-side-open') || body.classList.contains('m-memo-side-open') || body.classList.contains('m-memo-compose') || body.classList.contains('m-todo-add-open')) return true;
      var appEl = document.getElementById('app');
      if (appEl && appEl.classList.contains('side-open')) return true;
      if (document.querySelector('#contactModalBackdrop:not([hidden]),#confirmBackdrop:not([hidden]),#contactPop:not([hidden]),.modal-layer,.modal-mask.show,.drawer.is-open,.m-sheet-mask:not([hidden]),.m-memo-more-mask:not([hidden]),#mMemoMore:not([hidden])')) return true;
      return false;
    }
    function hasHScroll(target) {
      var el = target;
      while (el && el.nodeType === 1 && el !== body && el !== document.documentElement) {
        try {
          var cs = getComputedStyle(el);
          if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 4) return true;
        } catch (err) { }
        el = el.parentElement;
      }
      return false;
    }
    document.addEventListener('touchstart', function (e) {
      sw.from = ''; sw.tracking = false; sw.dead = false;
      if (e.touches.length !== 1) return;
      var t = e.touches[0];
      sw.x = t.clientX; sw.y = t.clientY; sw.t = Date.now();
      if (blocked(e.target) || hasHScroll(e.target)) return;
      try { var sel = window.getSelection && window.getSelection(); if (sel && String(sel).trim()) return; } catch (err) { }
      var zone = Math.min(52, Math.max(36, window.innerWidth * .13));
      if (t.clientX <= zone) {
        // 左缘右滑交给 Android 系统返回（子页面由宿主 __mBack 分发）
        sw.from = '';
        return;
      }
      // 页面内右滑：拉起当前功能自己的侧边栏
      sw.from = 'page';
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (!sw.from || sw.dead) return;
      if (e.touches.length !== 1) { sw.dead = true; return; }
      var t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
      if (sw.from !== 'page') return;
      if (!sw.tracking) {
        if (Math.abs(dy) > 24 && Math.abs(dy) >= Math.abs(dx)) { sw.dead = true; return; }
        if (dx < -14 && Math.abs(dx) > Math.abs(dy)) { sw.dead = true; return; }
        if (dx > 14 && dx > Math.abs(dy) * 1.35) sw.tracking = true;
        else return;
      }
    }, { passive: true });
    document.addEventListener('touchend', function (e) {
      if (!sw.from) return;
      var t = e.changedTouches && e.changedTouches[0];
      var dt = Math.max(1, Date.now() - sw.t);
      if (sw.from === 'page' && t && !sw.dead && dt < 800) {
        var dx = t.clientX - sw.x, dy = t.clientY - sw.y;
        if (Math.abs(dy) < 72 && dx > 56 && dx > Math.abs(dy) * 1.15) {
          clickUntil = Date.now() + 350;
          ownOpen();
        }
      }
      sw.from = '';
    }, { passive: true });
    document.addEventListener('touchcancel', function () { sw.from = ''; sw.tracking = false; }, { passive: true });
    document.addEventListener('click', function (e) {
      if (Date.now() < clickUntil) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }

  /* =========================================================
     入口
     ========================================================= */
  function initMobileContactsPage() {
    // 联系人面板：去掉顶部贯穿搜索条与「联系人 + 添加联系人」整行（宿主顶栏已有标题、右下角已有 FAB）
    var cst = document.createElement('style');
    cst.textContent = '.m-contact-top{display:none;}' +
      '@media(max-width:860px){' +
      '.search-wrap{display:none!important;}' +
      '.panel-head{display:none!important;}' +
      '.filter-seg{margin-top:10px!important;}' +
      '.people-list{padding-bottom:calc(84px + env(safe-area-inset-bottom,0px))!important;}' +
      '.detail-content{padding-bottom:calc(96px + env(safe-area-inset-bottom,0px))!important;}' +
      '.contact-backdrop{padding:0!important;align-items:stretch!important;justify-content:stretch!important;background:var(--soft)!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;animation:none!important;}' +
      '.contact-modal{width:100%!important;max-width:none!important;height:100%!important;max-height:none!important;border-radius:0!important;box-shadow:none!important;background:var(--soft)!important;animation:none!important;}' +
      '.contact-modal-head{display:none!important;}' +
      '.contact-form{flex:1 1 auto!important;min-height:0!important;display:flex;flex-direction:column;}' +
      '.form-body{flex:1 1 auto;min-height:0;overflow-y:auto!important;-webkit-overflow-scrolling:touch;padding:14px 16px 28px!important;}' +
      '.form-foot{display:none!important;}' +
      '.field{margin-top:14px;font-size:13px;gap:6px;}' +
      '.field input,.field textarea{font-size:16px!important;padding:11px 12px;border-radius:12px;}' +
      '.field textarea{min-height:88px;}' +
      '.m-contact-top{display:flex!important;flex:none;align-items:center;justify-content:space-between;gap:8px;padding:calc(var(--m-form-safe-top,0px) + 8px) 8px 8px;min-height:calc(56px + var(--m-form-safe-top,0px));box-sizing:border-box;background:#fff;border-bottom:1px solid var(--line);}' +
      '.m-contact-top button{min-width:64px;height:40px;padding:0 12px;border:0;border-radius:10px;background:transparent;font:inherit;font-size:15.5px;font-weight:600;-webkit-tap-highlight-color:transparent;}' +
      '.m-contact-cancel{color:var(--muted);text-align:left;}' +
      '.m-contact-cancel:active{background:#f1f4f9;}' +
      '.m-contact-save{color:var(--accent);text-align:right;}' +
      '.m-contact-save:active{background:var(--accent-soft);}' +
      '.m-contact-title{flex:1;min-width:0;text-align:center;font-size:16px;font-weight:650;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.m-contact-delete{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;height:44px;margin-top:20px;border-radius:12px;background:var(--danger-soft);color:var(--danger);font-size:14px;font-weight:600;}' +
      '.m-contact-delete[hidden]{display:none!important;}' +
      '[data-theme=dark] .m-contact-top{background:#1e2129;border-bottom-color:#2b2f39;}' +
      '[data-theme=dark] .m-contact-cancel{color:#c6cad4;}' +
      '[data-theme=dark] .m-contact-top button:active{background:#262b36;}' +
      '[data-theme=dark] .m-contact-save{color:#8aabff;}' +
      '[data-theme=dark] .contact-modal{background:#13161c!important;}' +
      '}';
    document.head.appendChild(cst);

    var card = document.getElementById('contactModalCard');
    var backdrop = document.getElementById('contactModalBackdrop');
    var titleEl = document.getElementById('contactModalTitle');
    var cancelBtn = document.getElementById('contactCancelBtn');
    var saveBtn = document.getElementById('contactSaveBtn');
    var deleteBtn = document.getElementById('deleteContactBtn');
    var formBody = card && card.querySelector('.form-body');
    if (!card || !backdrop) return;
    var mq = window.matchMedia ? window.matchMedia('(max-width:860px)') : null;
    var formFoot = card.querySelector('.form-foot');
    function placeDeleteBtn() {
      if (!deleteBtn || !formBody) return;
      var mobile = !mq || mq.matches;
      if (mobile) {
        deleteBtn.classList.add('m-contact-delete');
        if (deleteBtn.parentNode !== formBody) formBody.appendChild(deleteBtn);
      } else {
        deleteBtn.classList.remove('m-contact-delete');
        if (formFoot && deleteBtn.parentNode !== formFoot) formFoot.insertBefore(deleteBtn, formFoot.firstChild);
      }
    }
    placeDeleteBtn();
    if (mq && mq.addEventListener) mq.addEventListener('change', placeDeleteBtn);
    else if (mq && mq.addListener) mq.addListener(placeDeleteBtn);
    var top = card.querySelector('.m-contact-top');
    if (!top) {
      top = document.createElement('div');
      top.className = 'm-contact-top';
      top.innerHTML = '<button type="button" class="m-contact-cancel">取消</button>' +
        '<span class="m-contact-title">添加联系人</span>' +
        '<button type="button" class="m-contact-save">保存</button>';
      card.insertBefore(top, card.firstChild);
    }
    var topCancel = top.querySelector('.m-contact-cancel');
    var topTitle = top.querySelector('.m-contact-title');
    var topSave = top.querySelector('.m-contact-save');
    topCancel.addEventListener('click', function () { if (cancelBtn) cancelBtn.click(); });
    topSave.addEventListener('click', function () { if (saveBtn) saveBtn.click(); });
    var syncModal = function () {
      var open = !backdrop.hidden;
      var mobile = !mq || mq.matches;
      if (open && titleEl && topTitle) topTitle.textContent = String(titleEl.textContent || '添加联系人').trim();
      placeDeleteBtn();
      try {
        if (window.parent && window.parent !== window) {
          window.parent.document.documentElement.classList.toggle('m-frame-form-open', open && mobile);
        }
      } catch (e) { }
    };
    if (window.MutationObserver) new MutationObserver(syncModal).observe(backdrop, { attributes: true, attributeFilter: ['hidden'] });
    window.addEventListener('beforeunload', function () {
      try { if (window.parent && window.parent !== window) window.parent.document.documentElement.classList.remove('m-frame-form-open'); } catch (e) { }
    });
    syncModal();
    window.__mBack = function () {
      if (!backdrop.hidden) { if (cancelBtn) cancelBtn.click(); return true; }
      var cb = document.getElementById('confirmBackdrop');
      if (cb && !cb.hidden) { var cc = document.getElementById('confirmCancelBtn'); if (cc) cc.click(); return true; }
      return false;
    };
  }

  function boot() {
    var path = location.pathname || '';
    if (/todo\.html|memo\.html|contacts\.html|projects\.html/i.test(path)) {
      try { installSubpageSwipeDrawer(); } catch (e) { }
    }
    if (/todo\.html/i.test(path)) { initTodoPage(); return; }
    if (/memo\.html/i.test(path)) { initMemoPage(); return; }
    if (/contacts\.html/i.test(path)) {
      initMobileContactsPage();
      return;
    }
    if (/projects\.html/i.test(path)) {
      root.classList.add('m-page-projects');
      initProjectsPage();
      return;
    }
    if (document.querySelector('.app .sidebar') && document.querySelector('.main > .topbar') && document.querySelector('#modalMask')) {
      initMainApp();
      // 若联系人 iframe 在 mobile.js 就绪前已加载，启动后再补灌一次宿主（电脑端同步来的）联系人，避免显示空/默认数据
      var hydrateContacts = function () { try { if (window.__mPushPeopleToContactsModule) window.__mPushPeopleToContactsModule(); } catch (e) { } };
      setTimeout(hydrateContacts, 120);
      setTimeout(hydrateContacts, 700);
    }
  }
  function importWebPrefs() {
    try {
      var b = bridge();
      if (!b || typeof b.takeWebPrefs !== 'function') return;
      var raw = String(b.takeWebPrefs() || '');
      if (!raw) return;
      var obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') {
        Object.keys(obj).forEach(function (k) {
          try { if (localStorage.getItem(k) === null) localStorage.setItem(k, String(obj[k])); } catch (e) { }
        });
      }
    } catch (e) { }
  }
  importWebPrefs();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  /* 页面包热更新：加载完成后向原生壳确认健康；若刚完成更新则提示一次 */
  function notifyNativeReady() {
    try {
      var b = bridge();
      if (b && typeof b.notifyWebReady === 'function') b.notifyWebReady();
    } catch (e) { }
    if (window.top !== window) return;
    try {
      var notice = localStorage.getItem('ym_web_update_notice');
      if (notice) {
        localStorage.removeItem('ym_web_update_notice');
        if (typeof hostToast === 'function') hostToast(notice);
      }
    } catch (e) { }
  }
  if (document.readyState === 'complete') setTimeout(notifyNativeReady, 1500);
  else window.addEventListener('load', function () { setTimeout(notifyNativeReady, 1500); });
})();