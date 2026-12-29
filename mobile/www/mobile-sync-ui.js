/* 云猫笔记 · 移动端同步中心 UI v2
 * 局域网扫码增量同步 / 阿里云 OSS 云同步 两套方案，在设置与同步中心内切换。
 */
(function (root) {
  'use strict';

  var pageEl = null;
  var curMode = 'lan';
  var ossEditing = false;
  var busy = false;
  var lastStatus = { text: '', cls: '' };
  var autoTimer = null;
  var autoCheckRunning = false;
  var lastAutoAttempt = 0;

  function E() { return root.MobileSyncV2; }
  function $(id) { return document.getElementById(id); }
  function bridge() { return root.AndroidHost || null; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; });
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function fmtTime(ms) {
    if (!ms) return '—';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '—';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtLogTime(ms) {
    if (!ms) return '—';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '—';
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function haptic(ms) {
    try { var b = bridge(); if (b && typeof b.vibrate === 'function') b.vibrate(ms || 6); else if (navigator.vibrate) navigator.vibrate(ms || 6); } catch (e) { }
  }
  function toast(msg) {
    try {
      var t = $('mSyncCenterToast');
      if (!t) {
        t = document.createElement('div');
        t.id = 'mSyncCenterToast';
        t.className = 'msc-toast';
        document.body.appendChild(t);
      }
      t.textContent = msg || '';
      t.classList.add('on');
      clearTimeout(t._timer);
      t._timer = setTimeout(function () { t.classList.remove('on'); }, 2400);
    } catch (e) { }
  }

  function isOpen() { return !!(pageEl && !pageEl.hidden); }

  function setStatus(text, cls) {
    lastStatus = { text: text || '', cls: cls || '' };
    var el = $('mSyncCenterStatus');
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || '';
    el.className = 'm-sync-status' + (cls ? ' ' + cls : '');
    var st = $('mSyncCenterStatusInline');
    if (st) st.hidden = !!text;
  }

  function buildPage() {
    if (pageEl) return pageEl;
    pageEl = document.createElement('div');
    pageEl.id = 'mSyncCenterPage';
    pageEl.className = 'm-sync-page';
    pageEl.hidden = true;
    pageEl.innerHTML =
      '<div class="m-sync-top">' +
        '<button type="button" class="m-icon-btn" id="mSyncCenterBack" aria-label="返回"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>' +
        '<b>同步中心</b><span></span>' +
      '</div>' +
      '<div class="m-sync-scroll" id="mSyncCenterScroll">' +
        '<div class="m-sync-perm" id="mSyncCenterPermCard" hidden>' +
          '<div class="m-sync-perm-txt"><b>需要「本地网络」权限</b><span>连接同一 Wi-Fi 下的电脑需要开启本地网络权限；请允许，或到系统设置中开启。</span></div>' +
          '<div class="m-sync-perm-acts">' +
            '<button type="button" class="m-sync-perm-btn" id="mSyncCenterPermBtn">允许访问</button>' +
            '<button type="button" class="m-sync-perm-btn ghost" id="mSyncCenterPermSet">系统设置</button>' +
          '</div>' +
        '</div>' +
        '<div class="msc-tabs" role="tablist">' +
          '<button type="button" class="msc-tab" id="mSyncCenterTabLan" data-mode="lan">局域网扫码<em>电脑与手机同一 Wi-Fi</em></button>' +
          '<button type="button" class="msc-tab" id="mSyncCenterTabOss" data-mode="oss">阿里云 OSS<em>云端中转 · 自动增量</em></button>' +
        '</div>' +

        '<div class="msc-pane" id="mSyncCenterLanPane">' +
          '<div class="m-sync-card m-sync-scan-card">' +
            '<div class="m-sync-step"><span>1</span>扫一扫电脑同步二维码</div>' +
            '<p class="m-sync-p">电脑端「设置 → 手机同步 → 生成同步二维码」，用手机扫描即可。只拉取新增和修改，不覆盖手机独有数据。</p>' +
            '<button type="button" class="m-sync-scan-btn" id="mSyncCenterScanBtn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M7 12h10M12 7v10"/></svg>扫一扫</button>' +
            '<p class="m-sync-hint">两边同时修改同一篇笔记时，保留手机版本，电脑版生成「电脑冲突版」放进「同步冲突」目录。</p>' +
          '</div>' +
          '<div class="m-sync-card">' +
            '<div class="m-sync-step"><span>或</span>手动填写电脑地址</div>' +
            '<p class="m-sync-p">旧版电脑端可运行 <code>node mobile/pc-sync.mjs</code> 后填写终端地址。</p>' +
            '<div class="m-sync-addr">' +
              '<input id="mSyncCenterAddr" type="url" inputmode="url" placeholder="192.168.1.8:8787" autocomplete="off" spellcheck="false" autocapitalize="off">' +
              '<button type="button" id="mSyncCenterConnect">连接</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="msc-pane" id="mSyncCenterOssPane" hidden>' +
          '<div class="m-sync-card" id="mSyncOssCard">' +
            '<div class="msc-card-head">' +
              '<div class="m-sync-step"><span>云</span>阿里云 OSS 配置</div>' +
              '<button type="button" class="msc-mini-btn" id="mSyncOssEditBtn">编辑</button>' +
            '</div>' +
            '<p class="m-sync-p">电脑上传增量，手机手动或自动拉取。配置保存后为只读，点右上角编辑修改。</p>' +
            '<div class="msc-kv-list" id="mSyncOssView">' +
              '<div class="msc-kv"><span>Endpoint</span><b id="mSyncOssViewEndpoint">—</b></div>' +
              '<div class="msc-kv"><span>Bucket</span><b id="mSyncOssViewBucket">—</b></div>' +
              '<div class="msc-kv"><span>对象前缀</span><b id="mSyncOssViewPrefix">—</b></div>' +
              '<div class="msc-kv"><span>同步目录</span><b id="mSyncOssViewSync">—</b></div>' +
              '<div class="msc-kv"><span>AccessKey ID</span><b id="mSyncOssViewAk">—</b></div>' +
              '<div class="msc-kv"><span>AccessKey Secret</span><b id="mSyncOssViewSk">已保存</b></div>' +
            '</div>' +
            '<div class="msc-form" id="mSyncOssForm" hidden>' +
              '<label>Endpoint<input id="mSyncOssEndpoint" type="url" placeholder="https://oss-cn-hangzhou.aliyuncs.com" autocomplete="off" spellcheck="false" autocapitalize="off"></label>' +
              '<label>Bucket<input id="mSyncOssBucket" type="text" placeholder="my-bucket" autocomplete="off" spellcheck="false" autocapitalize="off"></label>' +
              '<label>对象前缀（可选）<input id="mSyncOssPrefix" type="text" placeholder="cloudcat/" autocomplete="off" spellcheck="false" autocapitalize="off"></label>' +
              '<label>同步目录前缀（可选）<input id="mSyncOssSyncPrefix" type="text" placeholder="留空则用 对象前缀 + sync/v1/" autocomplete="off" spellcheck="false" autocapitalize="off"></label>' +
              '<label>AccessKey ID<input id="mSyncOssAk" type="text" placeholder="LTAI..." autocomplete="off" spellcheck="false" autocapitalize="off"></label>' +
              '<label>AccessKey Secret<input id="mSyncOssSk" type="password" placeholder="AccessKey Secret" autocomplete="new-password" spellcheck="false" autocapitalize="off"></label>' +
            '</div>' +
            '<div class="msc-oss-acts" id="mSyncOssActs" hidden>' +
              '<button type="button" class="m-sync-outline-btn" id="mSyncOssCancelBtn">取消</button>' +
              '<button type="button" class="m-sync-outline-btn" id="mSyncOssTestBtn">检测连接</button>' +
              '<button type="button" class="m-sync-outline-btn primary" id="mSyncOssSaveBtn">保存配置</button>' +
            '</div>' +
            '<p class="m-sync-hint" id="mSyncOssPrefixHint"></p>' +
          '</div>' +
        '</div>' +

        '<div class="m-sync-card msc-options">' +
          '<div class="m-sync-step"><span>选</span>同步选项</div>' +
          '<label class="msc-switch"><input type="checkbox" id="mSyncOptImages"><span><b>同步图片</b><em>默认关闭，开启后才拉取图片；关闭时以图标占位。</em></span></label>' +
          '<label class="msc-switch"><input type="checkbox" id="mSyncOptAuto"><span><b>自动同步</b><em>前台每 5 分钟检查一次，切回应用也会补查。</em></span></label>' +
          '<label class="msc-switch"><input type="checkbox" id="mSyncOptWifiOnly"><span><b>仅 Wi-Fi 时自动同步</b><em>关闭后移动数据也会自动同步。</em></span></label>' +
        '</div>' +

        '<div class="m-sync-card msc-action-card">' +
          '<button type="button" class="m-sync-apply" id="mSyncCenterPullBtn">开始同步</button>' +
          '<p class="m-sync-hint" id="mSyncCenterSummary">尚未同步</p>' +
        '</div>' +

        '<div class="m-sync-status" id="mSyncCenterStatus" hidden></div>' +
        '<div class="m-sync-status" id="mSyncCenterStatusInline" hidden></div>' +
        '<div class="msc-report" id="mSyncCenterReport" hidden></div>' +

        '<div class="m-sync-card msc-log-card">' +
          '<div class="m-sync-step"><span>志</span>同步日志</div>' +
          '<div class="msc-log-list" id="mSyncLogList"><div class="msc-log-empty">暂无同步日志</div></div>' +
          '<button type="button" class="m-sync-outline-btn" id="mSyncDiagBtn" style="width:100%;margin-top:12px">导出同步诊断文件</button>' +
          '<p class="m-sync-hint">仅包含版本、项目关联数量与同步日志，不包含 OSS 密钥或笔记正文。</p>' +
        '</div>' +

        '<div class="m-sync-note">最近同步：<span id="mSyncCenterLast">尚未同步</span><br>同步范围：笔记、目录、日程、小记、待办、项目、联系人与共享设置。</div>' +
      '</div>';
    document.body.appendChild(pageEl);

    $('mSyncCenterBack').addEventListener('click', function () { haptic(4); close(); });
    $('mSyncCenterScanBtn').addEventListener('click', function () { haptic(8); triggerScan(); });
    $('mSyncCenterConnect').addEventListener('click', function () { haptic(6); connectManual(); });
    var addr = $('mSyncCenterAddr');
    addr.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addr.blur(); connectManual(); } });
    addr.addEventListener('blur', function () { try { saveNonOssConfig(); renderSummary(); } catch (e) { } });
    $('mSyncCenterPullBtn').addEventListener('click', function () { haptic(6); pullCurrent(); });
    $('mSyncDiagBtn').addEventListener('click', function () {
      haptic(6);
      try {
        var E2 = E();
        var diag = E2 && typeof E2.buildSyncDiagnostic === 'function' ? E2.buildSyncDiagnostic() : { error: 'diagnostic unavailable' };
        var text = JSON.stringify(diag, null, 2);
        var d = new Date();
        var name = '云猫同步诊断-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()) + '.json';
        var b = bridge();
        if (b && typeof b.saveText === 'function') {
          var saved = b.saveText(name, 'application/json', text);
          if (String(saved).indexOf('ERR:') === 0) toast('导出失败：' + String(saved).slice(4));
          else toast('已导出到「下载/云猫笔记」：' + name);
        } else {
          var blob = new Blob([text], { type: 'application/json' });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob); a.download = name; a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
        }
      } catch (err) { toast('导出失败：' + (err && err.message || err)); }
    });

    ['mSyncCenterTabLan', 'mSyncCenterTabOss'].forEach(function (id) {
      $(id).addEventListener('click', function () {
        var m = $(id).getAttribute('data-mode');
        if (busy || m === curMode) return;
        switchMode(m, true);
        haptic(4);
      });
    });

    $('mSyncCenterPermBtn').addEventListener('click', function () { haptic(6); askLocalNetPermission(); });
    $('mSyncCenterPermSet').addEventListener('click', function () {
      haptic(6);
      var b = bridge(); if (b && typeof b.openAppSettings === 'function') { try { b.openAppSettings(); } catch (e) { } }
    });

    $('mSyncOptImages').addEventListener('change', function () { try { saveNonOssConfig(); } catch (e) { } renderSummary(); });
    $('mSyncOptAuto').addEventListener('change', function () { try { saveNonOssConfig(); } catch (e) { } restartAuto(); renderSummary(); });
    $('mSyncOptWifiOnly').addEventListener('change', function () { try { saveNonOssConfig(); } catch (e) { } restartAuto(); renderSummary(); });

    $('mSyncOssEditBtn').addEventListener('click', function () {
      if (busy) return;
      haptic(5);
      ossEditing = true;
      syncOssUi();
      setStatus('', '');
      renderSummary();
    });
    $('mSyncOssCancelBtn').addEventListener('click', function () {
      if (busy) return;
      haptic(4);
      var cfg = E().loadConfig();
      fillOssInputs(cfg);
      ossEditing = !E().ossReady(cfg);
      syncOssUi();
      setStatus('', '');
      renderSummary();
    });
    $('mSyncOssSaveBtn').addEventListener('click', function () {
      haptic(6);
      try {
        var saved = saveOssForm();
        fillOssInputs(saved);
        ossEditing = !E().ossReady(saved);
        syncOssUi();
        renderSummary();
        setStatus('OSS 配置已保存' + (E().ossReady(saved) ? '' : '（配置尚未填写完整）'), E().ossReady(saved) ? 'ok' : 'busy');
        restartAuto();
      } catch (e) { setStatus(e && e.message ? e.message : String(e), 'err'); }
    });
    $('mSyncOssTestBtn').addEventListener('click', function () { haptic(6); testOss(); });

    return pageEl;
  }

  function readOssForm() {
    return {
      endpoint: String($('mSyncOssEndpoint').value || '').trim(),
      bucket: String($('mSyncOssBucket').value || '').trim(),
      prefix: String($('mSyncOssPrefix').value || '').trim() || 'cloudcat/',
      syncPrefix: String($('mSyncOssSyncPrefix').value || '').trim(),
      accessKeyId: String($('mSyncOssAk').value || '').trim(),
      accessKeySecret: String($('mSyncOssSk').value || '').trim()
    };
  }
  function fillOssInputs(cfg) {
    var o = (cfg && cfg.oss) || {};
    $('mSyncOssEndpoint').value = o.endpoint || '';
    $('mSyncOssBucket').value = o.bucket || '';
    $('mSyncOssPrefix').value = o.prefix || 'cloudcat/';
    $('mSyncOssSyncPrefix').value = o.syncPrefix || '';
    $('mSyncOssAk').value = o.accessKeyId || '';
    $('mSyncOssSk').value = o.accessKeySecret || '';
  }
  function maskKey(s) {
    s = String(s || '');
    if (!s) return '—';
    if (s.length <= 8) return s.slice(0, 2) + '****' + s.slice(-2);
    return s.slice(0, 4) + '****' + s.slice(-4);
  }
  function syncOssUi() {
    if (!pageEl) return;
    var cfg = E().loadConfig();
    var ready = E().ossReady(cfg);
    if (!ready) ossEditing = true;
    var view = $('mSyncOssView'), form = $('mSyncOssForm'), acts = $('mSyncOssActs'), edit = $('mSyncOssEditBtn'), hint = $('mSyncOssPrefixHint');
    if (view) view.hidden = ossEditing;
    if (form) form.hidden = !ossEditing;
    if (acts) acts.hidden = !ossEditing;
    if (edit) edit.hidden = ossEditing || !ready;
    if (hint) hint.textContent = '实际同步目录：' + E().syncPrefixOf(cfg);
    var o = cfg.oss || {};
    if ($('mSyncOssViewEndpoint')) $('mSyncOssViewEndpoint').textContent = o.endpoint || '—';
    if ($('mSyncOssViewBucket')) $('mSyncOssViewBucket').textContent = o.bucket || '—';
    if ($('mSyncOssViewPrefix')) $('mSyncOssViewPrefix').textContent = o.prefix || 'cloudcat/';
    if ($('mSyncOssViewSync')) $('mSyncOssViewSync').textContent = E().syncPrefixOf(cfg);
    if ($('mSyncOssViewAk')) $('mSyncOssViewAk').textContent = maskKey(o.accessKeyId);
    if ($('mSyncOssViewSk')) $('mSyncOssViewSk').textContent = o.accessKeySecret ? '已保存（不显示）' : '—';
    var cancel = $('mSyncOssCancelBtn');
    if (cancel) cancel.hidden = !ossEditing || !ready;
    ['mSyncOssTestBtn', 'mSyncOssSaveBtn'].forEach(function (id) { var el = $(id); if (el) el.hidden = !ossEditing; });
  }

  function fillForm(cfg) {
    $('mSyncCenterAddr').value = (cfg.lastLanUrl || '').replace(/^https?:\/\//i, '');
    fillOssInputs(cfg);
    $('mSyncOptImages').checked = cfg.images === true;
    $('mSyncOptAuto').checked = cfg.autoPull !== false;
    $('mSyncOptWifiOnly').checked = cfg.wifiOnly !== false;
    ossEditing = !E().ossReady(cfg);
    syncOssUi();
  }

  function saveNonOssConfig() {
    var cfg = E().loadConfig();
    cfg.images = !!$('mSyncOptImages').checked;
    cfg.autoPull = !!$('mSyncOptAuto').checked;
    cfg.wifiOnly = !!$('mSyncOptWifiOnly').checked;
    cfg.lastLanUrl = String($('mSyncCenterAddr').value || '').trim();
    cfg.mode = curMode;
    var saved = E().saveConfig(cfg);
    $('mSyncCenterAddr').value = (saved.lastLanUrl || '').replace(/^https?:\/\//i, '');
    return saved;
  }

  function saveOssForm() {
    var cfg = saveNonOssConfig();
    cfg.oss = readOssForm();
    return E().saveConfig(cfg);
  }

  function formConfig() {
    var cfg = E().loadConfig();
    cfg.images = !!$('mSyncOptImages').checked;
    cfg.autoPull = !!$('mSyncOptAuto').checked;
    cfg.wifiOnly = !!$('mSyncOptWifiOnly').checked;
    cfg.lastLanUrl = String($('mSyncCenterAddr').value || '').trim();
    if (ossEditing) cfg.oss = readOssForm();
    return E().normalizeConfig(cfg);
  }

  function switchMode(mode, persist) {
    curMode = mode === 'oss' ? 'oss' : 'lan';
    var lan = $('mSyncCenterTabLan'), oss = $('mSyncCenterTabOss');
    lan.classList.toggle('on', curMode === 'lan');
    oss.classList.toggle('on', curMode === 'oss');
    $('mSyncCenterLanPane').hidden = curMode !== 'lan';
    $('mSyncCenterOssPane').hidden = curMode !== 'oss';
    if (persist) { try { saveNonOssConfig(); } catch (e) { } }
    var pull = $('mSyncCenterPullBtn');
    if (pull) pull.textContent = curMode === 'lan' ? '从电脑拉取增量' : '从 OSS 拉取增量';
    syncOssUi();
    renderSummary();
    checkLocalNetUi();
    restartAuto();
  }

  function logSourceLabel(src) {
    return ({ auto: '自动', pull: '下拉刷新', edit: '编辑前同步', manual: '手动' })[src] || '';
  }
  function logModeLabel(mode) {
    return mode === 'oss' ? 'OSS' : (mode === 'lan' ? '局域网' : '');
  }
  function renderLogs() {
    var box = $('mSyncLogList');
    if (!box) return;
    var logs = [];
    try { logs = E().loadLogs() || []; } catch (e) { logs = []; }
    if (!logs.length) { box.innerHTML = '<div class="msc-log-empty">暂无同步日志</div>'; return; }
    var html = '';
    logs.slice(0, 30).forEach(function (it) {
      var status = it.status || 'ok';
      var stTxt = status === 'err' ? '失败' : (status === 'unchanged' ? '无变化' : '成功');
      var tag = [logModeLabel(it.mode || ''), logSourceLabel(it.source || '')].filter(Boolean).join(' · ');
      var text = it.summary || '';
      if (it.message) text += (text ? '：' : '') + it.message;
      if (it.seq) text += ' · 序号 ' + it.seq;
      html += '<div class="msc-log-row ' + esc(status) + '">' +
        '<div class="msc-log-top"><span class="msc-log-time">' + esc(fmtLogTime(it.at)) + '</span><span class="msc-log-tag">' + esc(tag || '同步') + '</span><span class="msc-log-res ' + esc(status) + '">' + stTxt + '</span></div>' +
        '<div class="msc-log-msg">' + esc(text || '—') + '</div>' +
      '</div>';
    });
    box.innerHTML = html;
  }

  function renderSummary() {
    if (!pageEl) return;
    var cfg = formConfig();
    var E2 = E();
    var hint = $('mSyncOssPrefixHint');
    if (hint) hint.textContent = '实际同步目录：' + E2.syncPrefixOf(E2.loadConfig());
    var sum = $('mSyncCenterSummary');
    if (sum) {
      var meta = E2.loadMeta();
      var text = '';
      if (curMode === 'lan') {
        var host = cfg.lastLanUrl ? String(cfg.lastLanUrl).replace(/^https?:\/\//i, '') : '';
        text = '当前：局域网增量同步' + (host ? '（上次地址 ' + host + '）' : '（尚未扫描或填写地址）');
      } else {
        var saved = E2.loadConfig();
        if (!E2.ossReady(saved)) text = '当前：阿里云 OSS（请先填写并保存配置）';
        else {
          text = '当前：阿里云 OSS · 目录 ' + E2.syncPrefixOf(saved);
          if (meta && meta.lastMode === 'oss' && meta.lastSeq) text += ' · 已同步到序号 ' + meta.lastSeq;
        }
      }
      var pendingCount = E2.statusSummary().pendingCount;
      if (pendingCount > 0) text += ' · 待补下载图片 ' + pendingCount + ' 篇';
      sum.textContent = text;
    }
    var lastEl = $('mSyncCenterLast');
    if (lastEl) {
      var lastReport = E2.loadLast();
      var old = null;
      try { old = JSON.parse(localStorage.getItem('m_last_sync') || 'null'); } catch (e) { }
      var at = (lastReport && lastReport.at) || (old && old.at) || 0;
      if (at) {
        lastEl.textContent = fmtTime(at) + ' · ' + (lastReport ? (lastReport.mode === 'oss' ? 'OSS' : '局域网') + ' · ' + E2.summarizeReport(lastReport) : ((old && old.docs) || 0) + ' 篇笔记');
      } else lastEl.textContent = '尚未同步';
    }
    renderLogs();
  }

  function renderReport(rep) {
    var box = $('mSyncCenterReport');
    if (!box) return;
    if (!rep) { box.hidden = true; return; }
    var E2 = E();
    var rows = [];
    var src = logSourceLabel(rep.source || '');
    rows.push({ k: '同步方式', v: rep.mode === 'oss' ? '阿里云 OSS' + (rep.seq ? '（序号 ' + rep.seq + '）' : '') : '局域网扫码' });
    if (src) rows.push({ k: '触发方式', v: src });
    rows.push({ k: '同步时间', v: fmtTime(rep.at) });
    rows.push({ k: '结果', v: E2.summarizeReport(rep) });
    if (rep.conflicts) rows.push({ k: '冲突处理', v: '保留手机原版本，电脑版本生成冲突副本/归档（' + rep.conflicts + ' 处）' });
    if (rep.skippedMedia) rows.push({ k: '待下载图片', v: rep.skippedMedia + ' 篇（开启「同步图片」后再次同步即可补下）' });
    if (rep.backupPath) rows.push({ k: '同步前备份', v: String(rep.backupPath).split('/').pop() });
    var html = '<div class="msc-report-title">本次同步结果</div>';
    rows.forEach(function (r) { html += '<div class="msc-report-row"><span>' + esc(r.k) + '</span><b>' + esc(r.v) + '</b></div>'; });
    if (rep.warnings && rep.warnings.length) {
      html += '<div class="msc-report-warn">' + rep.warnings.map(esc).join('<br>') + '</div>';
    }
    box.innerHTML = html;
    box.hidden = false;
  }

  function localNetState() {
    var b = bridge();
    if (!b || typeof b.getLocalNetworkPermissionState !== 'function') return 'granted';
    try { return String(b.getLocalNetworkPermissionState() || 'granted'); } catch (e) { return 'granted'; }
  }
  function checkLocalNetUi() {
    var card = $('mSyncCenterPermCard');
    if (!card) return;
    var denied = curMode === 'lan' && localNetState() === 'denied';
    card.hidden = !denied;
  }
  function askLocalNetPermission() {
    var b = bridge();
    if (!b || typeof b.ensureLocalNetworkPermission !== 'function') { checkLocalNetUi(); return; }
    setStatus('需要「本地网络」权限才能连接电脑，请在系统弹窗中允许', 'busy');
    try { b.ensureLocalNetworkPermission(); } catch (e) { setStatus('无法调起本地网络授权，请到系统设置中手动开启', 'err'); }
    setTimeout(checkLocalNetUi, 600);
  }

  function setBusy(v) {
    busy = !!v;
    ['mSyncCenterScanBtn', 'mSyncCenterConnect', 'mSyncCenterPullBtn', 'mSyncOssTestBtn', 'mSyncOssSaveBtn', 'mSyncOssEditBtn', 'mSyncOssCancelBtn'].forEach(function (id) {
      var el = $(id); if (el) el.disabled = busy;
    });
    ['mSyncCenterTabLan', 'mSyncCenterTabOss'].forEach(function (id) { var el = $(id); if (el) el.disabled = busy; });
    var pull = $('mSyncCenterPullBtn');
    if (pull) pull.textContent = busy ? '正在同步…' : (curMode === 'lan' ? '从电脑拉取增量' : '从 OSS 拉取增量');
  }

  function triggerScan() {
    if (busy) return;
    var state = localNetState();
    if (state === 'denied') { askLocalNetPermission(); return; }
    if (typeof root.__mOpenQrScanFlow === 'function') {
      try { root.__mOpenQrScanFlow(); return; } catch (e) { }
    }
    setStatus('当前环境无法打开扫码，请使用下方手动地址连接', 'err');
  }

  function normalizeLanInput(raw) {
    var s = String(raw || '').trim();
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    return E().parseLanTarget(s);
  }

  async function runCleanup(force, silent) {
    try {
      var E2 = E();
      if (!E2 || typeof E2.cleanupSyncArtifacts !== 'function') return null;
      var res = await E2.cleanupSyncArtifacts({ force: !!force });
      if (res && res.changed) {
        if (!silent) {
          var msg = '已清理 ' + res.cleanedFake + ' 篇假冲突副本';
          if (res.remainingConflictDocs) msg += '，保留 ' + res.remainingConflictDocs + ' 篇待确认';
          toast(msg);
        }
        if (isOpen()) renderSummary();
      }
      return res;
    } catch (e) {
      try { console.warn('[sync] cleanup failed', e); } catch (e2) { }
      return null;
    }
  }

  async function runLanSync(rawTarget, sourceLabel, opts) {
    if (busy || autoCheckRunning) return;
    opts = opts || {};
    var source = opts.source || 'manual';
    var target = typeof rawTarget === 'object' && rawTarget ? rawTarget : normalizeLanInput(rawTarget);
    if (!target || !target.base) {
      setStatus('请先扫描电脑端二维码，或填写电脑同步地址（例如 192.168.1.8:8787）', 'err');
      return;
    }
    if (curMode !== 'lan') switchMode('lan', false);
    saveNonOssConfig();
    setBusy(true);
    renderReport(null);
    setStatus(sourceLabel || '正在连接电脑…', 'busy');
    var cfg = E().loadConfig();
    try {
      await runCleanup(true, false);
      var rep = await E().syncLAN(target, {
        images: cfg.images,
        source: source,
        onStatus: function (msg) { setStatus(msg, 'busy'); }
      });
      var saved = E().loadConfig();
      saved.lastLanUrl = target.base;
      saved.mode = 'lan';
      E().saveConfig(saved);
      $('mSyncCenterAddr').value = target.base.replace(/^https?:\/\//i, '');
      renderSummary();
      renderReport(rep);
      setStatus('同步完成：' + E().summarizeReport(rep), 'ok');
      haptic(12);
    } catch (err) {
      var msg = E().friendlyError(err, target, cfg);
      try { E().addSyncLog({ mode: 'lan', status: 'err', summary: '同步失败', message: msg, source: source }); } catch (e) { }
      setStatus(msg, 'err');
      toast('同步失败');
    } finally {
      setBusy(false);
      renderSummary();
    }
  }

  function connectManual() {
    if (busy) return;
    var raw = $('mSyncCenterAddr').value;
    var target = normalizeLanInput(raw);
    if (!target) { setStatus('请填写电脑端显示的地址（例如 192.168.1.8:8787）', 'err'); $('mSyncCenterAddr').focus(); return; }
    runLanSync(target, '正在连接电脑并计算增量…');
  }

  function handleScannedText(text) {
    open();
    renderReport(null);
    var target = E().parseScannedQr(text);
    if (!target) {
      setStatus('不是云猫笔记的同步二维码，请扫描电脑端「设置 → 手机同步」里的二维码', 'err');
      return;
    }
    $('mSyncCenterAddr').value = target.base.replace(/^https?:\/\//i, '');
    runLanSync(target, '已识别二维码，正在连接电脑…');
  }

  async function runOssSync(isAuto) {
    if (!isAuto && autoCheckRunning) {
      setStatus('正在同步中，请稍候…', 'busy');
      return;
    }
    if (busy && !isAuto) return;
    if (isAuto && (busy || autoCheckRunning)) return;
    var source = isAuto ? 'auto' : 'manual';
    var cfg = E().loadConfig();
    if (isAuto && cfg.mode !== 'oss') return;
    if (!E().ossReady(cfg)) {
      if (!isAuto) setStatus('请先填写并保存 OSS 配置（Endpoint / Bucket / AccessKey）', 'err');
      return;
    }
    if (isAuto) autoCheckRunning = true; else { setBusy(true); renderReport(null); }
    setStatus('正在读取 OSS 同步指针…', 'busy');
    try {
      await runCleanup(!isAuto, false);
      var rep = await E().syncOSS({
        images: cfg.images,
        source: source,
        onStatus: function (msg) { setStatus(msg, 'busy'); }
      });
      if (!isAuto) {
        renderReport(rep);
        setStatus((rep.unchanged ? '已是最新：' : '同步完成：') + E().summarizeReport(rep), 'ok');
        haptic(12);
      } else if (rep && !rep.unchanged) {
        toast('OSS 自动同步：' + E().summarizeReport(rep));
      }
      if (isOpen()) renderSummary();
    } catch (err) {
      var msg = (err && err.message) ? String(err.message) : 'OSS 同步失败';
      try { E().addSyncLog({ mode: 'oss', status: 'err', summary: isAuto ? '后台同步失败' : 'OSS 同步失败', message: msg, source: source }); } catch (e) { }
      if (!isAuto) { setStatus(msg, 'err'); toast('OSS 同步失败'); }
      if (isOpen()) renderSummary();
    } finally {
      if (isAuto) autoCheckRunning = false; else setBusy(false);
      renderSummary();
    }
  }

  function pullCurrent() {
    if (busy || autoCheckRunning) {
      if (autoCheckRunning) setStatus('正在同步中，请稍候…', 'busy');
      return;
    }
    if (curMode === 'oss') runOssSync(false);
    else {
      var raw = $('mSyncCenterAddr').value;
      var target = normalizeLanInput(raw);
      if (!target) { setStatus('请先扫描电脑端二维码，或填写电脑同步地址', 'err'); return; }
      runLanSync(target, '正在连接电脑并计算增量…');
    }
  }

  function canPull() {
    try {
      var E2 = E();
      if (!E2) return false;
      var cfg = E2.loadConfig();
      if (cfg.mode === 'oss') return !!(E2.ossReady && E2.ossReady(cfg));
      var t = normalizeLanInput(cfg.lastLanUrl || '');
      return !!(t && t.base);
    } catch (e) { return false; }
  }

  /* 笔记首页下拉刷新 / 编辑前实时同步：不依赖同步中心页面 DOM，直接按当前配置拉取增量 */
  async function pullToRefresh(opts) {
    opts = opts || {};
    var source = opts.source || 'pull';
    var silent = !!opts.silent;
    if (busy || autoCheckRunning) return { skipped: true };
    var E2 = E();
    if (!E2) throw new Error('同步模块未就绪');
    var cfg = E2.loadConfig();
    try {
      if (cfg.mode === 'oss') {
        if (!E2.ossReady(cfg)) throw new Error('请先在同步中心完成 OSS 配置');
        autoCheckRunning = true;
        try {
          await runCleanup(true, true);
          if (!silent) setStatus('正在从 OSS 拉取增量…', 'busy');
          var rep = await E2.syncOSS({
            images: cfg.images,
            source: source,
            onStatus: function (msg) { if (!silent) setStatus(msg, 'busy'); }
          });
          if (isOpen()) {
            renderReport(rep);
            setStatus((rep && rep.unchanged ? '已是最新：' : '同步完成：') + E2.summarizeReport(rep), 'ok');
          }
          if (!silent && rep && rep.conflicts) toast('同步完成：' + E2.summarizeReport(rep));
          if (!silent) haptic(10);
          return rep || { unchanged: true };
        } finally {
          autoCheckRunning = false;
          if (isOpen()) renderSummary();
        }
      }
      var target = normalizeLanInput(cfg.lastLanUrl || '');
      if (!target || !target.base) throw new Error('请先在同步中心完成 OSS 或局域网配置');
      busy = true;
      try {
        await runCleanup(true, true);
        if (!silent) setStatus('正在从电脑拉取增量…', 'busy');
        var repLan = await E2.syncLAN(target, {
          images: cfg.images,
          source: source,
          onStatus: function (msg) { if (!silent) setStatus(msg, 'busy'); }
        });
        if (isOpen()) {
          renderReport(repLan);
          setStatus('同步完成：' + E2.summarizeReport(repLan), 'ok');
        }
        if (!silent && repLan && repLan.conflicts) toast('同步完成：' + E2.summarizeReport(repLan));
        if (!silent) haptic(10);
        return repLan || { unchanged: true };
      } finally {
        busy = false;
        if (isOpen()) renderSummary();
      }
    } catch (err) {
      var msg = (err && err.message) ? String(err.message) : '同步失败';
      try { E2.addSyncLog({ mode: cfg.mode, status: 'err', summary: source === 'edit' ? '编辑前同步失败' : '同步失败', message: msg, source: source }); } catch (e) { }
      if (isOpen()) renderSummary();
      throw err;
    }
  }

  async function testOss() {
    if (busy) return;
    var cfg = E().loadConfig();
    cfg.oss = readOssForm();
    cfg = E().normalizeConfig(cfg);
    if (!E().ossReady(cfg)) { setStatus('请先填写 Endpoint / Bucket / AccessKey ID / AccessKey Secret', 'err'); return; }
    setBusy(true);
    setStatus('正在检测 OSS 连接…', 'busy');
    try {
      var info = await E().checkOSS(cfg);
      setStatus('连接成功：云端同步序号 ' + info.seq + '，快照序号 ' + info.snapshotSeq + '，更新时间 ' + fmtTime(info.updatedAt || info.snapshotAt), 'ok');
    } catch (err) {
      var msg = (err && err.message) ? String(err.message) : '检测失败';
      if (err && err.ossStatus === 404) msg = '已连上 OSS，但同步目录里没有 current.json：请先在电脑端「设置 → 手机同步 → OSS 同步」上传一次';
      else if (err && err.ossStatus === 403) msg = 'OSS 返回 403：请检查 AccessKey 权限与 Bucket 是否正确';
      setStatus(msg, 'err');
    } finally { setBusy(false); }
  }

  function restartAuto() {
    var E2 = E();
    try {
      E2.stopAutoPull();
      var cfg = E2.loadConfig();
      var ready = cfg.mode === 'oss' ? E2.ossReady(cfg) : !!(normalizeLanInput(cfg.lastLanUrl || ''));
      if (cfg.autoPull && ready) {
        E2.startAutoPull(function (msg, cls) {
          if (isOpen()) setStatus(msg, cls);
          else if (cls === 'err') { try { toast(msg); } catch (e) { } }
        });
      }
    } catch (e) { }
  }

  /* 回到前台时补查一次（开启仅 Wi-Fi 自动同步时） */
  function onVisibility() {
    if (document.visibilityState !== 'visible') return;
    var E2 = E();
    var cfg;
    try { cfg = E2.loadConfig(); } catch (e) { return; }
    if (!cfg.autoPull) return;
    if (cfg.mode === 'oss' && !E2.ossReady(cfg)) return;
    if (cfg.mode === 'lan' && !normalizeLanInput(cfg.lastLanUrl || '')) return;
    if (E2.isAutoSyncBlocked ? E2.isAutoSyncBlocked() : (E2.isUserEditing && E2.isUserEditing())) return;
    var now = Date.now();
    if (now - lastAutoAttempt < 60000) return;
    lastAutoAttempt = now;
    if (cfg.wifiOnly !== false && E2.isWifiConnected && !E2.isWifiConnected()) return;
    if (busy || autoCheckRunning) return;
    pullToRefresh({ source: 'auto', silent: true }).catch(function () { });
  }

  function open() {
    buildPage();
    runCleanup(false, true);
    curMode = E().loadConfig().mode === 'oss' ? 'oss' : 'lan';
    fillForm(E().loadConfig());
    pageEl.hidden = false;
    document.documentElement.classList.add('m-sync-center-open');
    document.documentElement.classList.add('m-sync-open');
    switchMode(curMode, false);
    if (lastStatus && lastStatus.text) setStatus(lastStatus.text, lastStatus.cls); else setStatus('', '');
    var sc = $('mSyncCenterScroll'); if (sc) sc.scrollTop = 0;
    haptic(6);
  }

  function close() {
    if (!pageEl) return;
    pageEl.hidden = true;
    document.documentElement.classList.remove('m-sync-center-open');
    document.documentElement.classList.remove('m-sync-open');
    try { saveNonOssConfig(); } catch (e) { }
    restartAuto();
  }

  function bootAutoSync() {
    try {
      var E2 = E();
      if (!E2) return;
      if (isOpen()) return;
      var cfg = E2.loadConfig();
      if (!cfg.autoPull) return;
      if (document && document.visibilityState && document.visibilityState !== 'visible') return;
      if (cfg.mode === 'oss' && !E2.ossReady(cfg)) return;
      if (cfg.mode === 'lan' && !normalizeLanInput(cfg.lastLanUrl || '')) return;
      if (cfg.wifiOnly !== false && E2.isWifiConnected && !E2.isWifiConnected()) return;
      if (E2.isAutoSyncBlocked && E2.isAutoSyncBlocked()) return;
      var now = Date.now();
      if (now - lastAutoAttempt < 60000) return;
      lastAutoAttempt = now;
      if (busy || autoCheckRunning) return;
      pullToRefresh({ source: 'auto', silent: true }).then(function () {
        if (isOpen()) renderSummary();
      }).catch(function (err) {
        try {
          E2.addSyncLog({ mode: cfg.mode, status: 'err', summary: '启动自动同步失败', message: (err && err.message) || String(err), source: 'auto' });
        } catch (e) { }
      });
    } catch (e) { }
  }

  function bootAuto() {
    try {
      var E2 = E();
      if (!E2) return;
      restartAuto();
      document.addEventListener('visibilitychange', onVisibility);
      setTimeout(function () {
        // 升级页面包/冷启动后立即补一次同步，避免“热更已生效但数据还是旧的”
        runCleanup(false, false).then(function () { setTimeout(bootAutoSync, 200); });
      }, 1200);
    } catch (e) { }
  }

  root.MobileSyncUI = {
    open: open,
    close: close,
    isOpen: isOpen,
    setStatus: setStatus,
    handleScannedText: handleScannedText,
    pullToRefresh: pullToRefresh,
    canPull: canPull,
    restartAuto: restartAuto,
    refreshSummary: function () { if (isOpen()) renderSummary(); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(bootAuto, 800); });
  else setTimeout(bootAuto, 800);
})(window);
