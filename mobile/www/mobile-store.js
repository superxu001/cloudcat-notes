/* 云猫笔记 · 移动端原生 SQLite 存储适配（仅 Android 壳内生效）
 *
 * 工作方式：
 * 1. 本文件在 app.js 之前加载，只定义 window.__MOBILE_STORE_INIT__ 钩子；
 *    mobile/www/app.js（仅移动端副本）在 init() 之前同步调用该钩子，
 *    因此能保证在读取数据之前完成 Store 切换，不会出现被 file:// 下快速失败的
 *    /api/ping 抢先按 localStorage 模式加载的问题。
 * 2. 数据写入 Android 应用私有目录的 cloudcat.db（app_state 表，结构同桌面端）。
 * 3. 单条超过 12 万字符的大文本（长笔记正文、历史版本、state 元数据）自动分块：
 *    实际内容存 key + \u0001 + 序号，原 key 只存 \u0001YMCHUNKS:<块数> 标记。
 *    这样每次跨 JS 桥、SQLite 绑定、CursorWindow 读取都远小于 Android 的 2MB 限制。
 * 4. 普通浏览器 / 桌面 Chrome 没有 AndroidHost.dbGet，钩子直接返回，保持原有 localStorage 模式。
 */
(function () {
  'use strict';

  window.__MOBILE_DEFER_INITIAL_DOC__ = true;

  window.__MOBILE_STORE_INIT__ = function () {
    var host = window.AndroidHost;
    if (!host || typeof host.dbGet !== 'function' || typeof host.dbPut !== 'function' || typeof host.dbListKeys !== 'function') return;
    if (window.__mobileNativeStoreReady) return;
    window.__mobileNativeStoreReady = true;

    var LEGACY_KEY = 'cloudcat_notes_v1';
    var CHUNK = 120000;            // 每块字符数（UTF-8 最大约 360KB，远低于 2MB）
    var CHUNK_SEP = '\u0001';
    var SENTINEL = '\u0001YMCHUNKS:';
    var mNotesDbError = '';

    function lastDbError() {
      try { return typeof host.dbLastError === 'function' ? String(host.dbLastError() || '') : ''; } catch (e) { return ''; }
    }
    function rawGet(key) {
      try {
        var v = host.dbGet(key);
        if (v === null || v === undefined || v === 'null') return '';
        return String(v);
      } catch (e) { console.error('[native-store] dbGet failed', key, e); return ''; }
    }
    function rawPut(key, value) {
      try {
        var ok = host.dbPut(key, value == null ? '' : String(value)) !== false;
        return !!ok;
      } catch (e) {
        console.error('[native-store] dbPut failed', key, e);
        return false;
      }
    }
    function rawDel(key) {
      try { host.dbDel(key); } catch (e) { /* ignore */ }
    }
    function rawListKeys(prefix) {
      try {
        var a = JSON.parse(host.dbListKeys(prefix) || '[]');
        return Array.isArray(a) ? a : [];
      } catch (e) { return []; }
    }
    function putOrThrow(key, value) {
      if (!rawPut(key, value)) {
        var le = lastDbError();
        throw new Error('数据库写入失败（' + key + '）' + (le ? '：' + le : ''));
      }
    }
    function splitChunks(str) {
      var out = [];
      var i = 0, len = str.length;
      while (i < len) {
        var end = Math.min(i + CHUNK, len);
        if (end < len) {
          var c = str.charCodeAt(end - 1);
          if (c >= 0xD800 && c <= 0xDBFF) end -= 1;   // 不拆开 UTF-16 代理对
          if (end <= i) end = Math.min(i + CHUNK, len);
        }
        out.push(str.slice(i, end));
        i = end;
      }
      return out;
    }
    /* 逻辑 key 读取：小块直接返回，大块按 \u0001 序号拼接 */
    function readKey(key) {
      var raw = rawGet(key);
      if (raw.indexOf(SENTINEL) !== 0) return raw;
      var n = parseInt(raw.slice(SENTINEL.length), 10);
      if (!isFinite(n) || n < 0 || n > 100000) return '';
      var parts = [];
      for (var i = 0; i < n; i++) {
        var part = rawGet(key + CHUNK_SEP + i);
        if (part === '' && i < n) {
          // 空字符串也可能是合法分块，这里只在缺失时无法区分；作为空块处理
        }
        parts.push(part);
      }
      return parts.join('');
    }
    function removeChunkKeys(key) {
      var prefix = key + CHUNK_SEP;
      rawListKeys(prefix).forEach(function (suf) { rawDel(prefix + suf); });
    }
    /* 逻辑 key 写入：自动分块 / 自动清理多余旧块 */
    function writeKey(key, value) {
      var val = value == null ? '' : String(value);
      if (val.length <= CHUNK) {
        putOrThrow(key, val);
        removeChunkKeys(key);
        return;
      }
      var parts = splitChunks(val);
      var prefix = key + CHUNK_SEP;
      for (var i = 0; i < parts.length; i++) putOrThrow(prefix + i, parts[i]);
      rawListKeys(prefix).forEach(function (suf) {
        var n = parseInt(suf, 10);
        if (!isFinite(n) || n >= parts.length) rawDel(prefix + suf);
      });
      putOrThrow(key, SENTINEL + parts.length);
    }
    function deleteKey(key) {
      rawDel(key);
      removeChunkKeys(key);
    }
    /* 只返回逻辑 key（过滤掉分块子 key） */
    function listBaseKeys(prefix) {
      return rawListKeys(prefix).filter(function (k) { return k.indexOf(CHUNK_SEP) < 0; });
    }
    function docHtmlLooksBlank(html) {
      if (typeof html !== 'string' || !html) return true;
      if (/<\s*(img|table|video|audio|canvas|svg)\b/i.test(html)) return false;
      return html.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;|&#xA0;/gi, ' ').replace(/[\s\u200b-\u200d\ufeff]+/g, '').length === 0;
    }
    // 快速首屏模式下，数据库里已有、但本次会话尚未补水到内存的笔记：绝不能把内存里的空正文写回覆盖原文。
    function isUnhydratedExistingDoc(id) {
      id = String(id);
      try {
        if (!Store._docKeys || typeof Store._docKeys.has !== 'function' || !Store._docKeys.has(id)) return false;
        return !(Store._docLoaded && typeof Store._docLoaded.has === 'function' && Store._docLoaded.has(id));
      } catch (e) { return false; }
    }

    function metaOf(s) {
      if (typeof stateMetaOf === 'function') return stateMetaOf(s);
      var o = Object.assign({}, s || {});
      o.docs = ((s && s.docs) || []).map(function (d) { var c = Object.assign({}, d); delete c.content; return c; });
      delete o.revisions;
      return o;
    }
    function sigOf(arr) {
      if (typeof revSig === 'function') return revSig(arr);
      return (arr || []).map(function (r) { return (r.id || '') + ':' + (r.ts || 0) + ':' + ((r.content || '').length); }).join(',');
    }
    function groupByDoc(list) {
      if (typeof groupRevs === 'function') return groupRevs(list || []);
      var m = new Map();
      (list || []).forEach(function (r) {
        if (!r || !r.docId) return;
        var a = m.get(r.docId) || []; a.push(r); m.set(r.docId, a);
      });
      return m;
    }
    /* 批量写入用原生事务包起来，避免 100+ 篇笔记 / 几百个分块逐条提交卡顿 */
    function withTx(fn) {
      if (typeof host.dbBegin !== 'function') return fn();
      var tx = false;
      try {
        var begun = host.dbBegin();
        if (begun === false) throw new Error('数据库事务开启失败' + (lastDbError() ? '：' + lastDbError() : ''));
        tx = true;
        fn();
        var committed = host.dbCommit();
        tx = false;
        if (committed === false) {
          // Java 端 endTransaction 已执行，事务已由 SQLite 回滚
          throw new Error('数据库提交失败' + (lastDbError() ? '：' + lastDbError() : ''));
        }
      } catch (e) {
        if (tx) { try { host.dbRollback && host.dbRollback(); } catch (err) { } }
        throw e;
      }
    }

    /* 把浏览器 localStorage 里的旧数据迁移到原生 SQLite（首次升级时自动执行一次） */
    function seedFromState(s) {
      var groups = groupByDoc(s.revisions || []);
      withTx(function () {
        (s.docs || []).forEach(function (d) {
          if (!d || !d.id) return;
          writeKey('doc:' + d.id, typeof d.content === 'string' ? d.content : '');
        });
        groups.forEach(function (arr, id) { writeKey('rev:' + id, JSON.stringify(arr)); });
        writeKey('state', JSON.stringify(metaOf(s)));
      });
    }

    function loadAllRevisionsSync(loaded) {
      var revRows = listBaseKeys('rev:');
      loaded.revisions = [];
      if (revRows.length) {
        revRows.forEach(function (id) {
          try {
            var arr = JSON.parse(readKey('rev:' + id) || '[]');
            if (Array.isArray(arr)) loaded.revisions = loaded.revisions.concat(arr);
          } catch (e) { /* 忽略损坏的单篇历史 */ }
        });
      }
      var keepN = (loaded.settings && loaded.settings.revKeep != null) ? loaded.settings.revKeep : 50;
      loaded.revisions = typeof pruneRevList === 'function' ? pruneRevList(loaded.revisions || [], keepN) : (loaded.revisions || []);
    }
    function loadAllDocsSync(loaded) {
      var contents = {};
      listBaseKeys('doc:').forEach(function (id) { contents[id] = readKey('doc:' + id); });
      (loaded.docs || []).forEach(function (d) {
        if (Object.prototype.hasOwnProperty.call(contents, d.id)) d.content = contents[d.id] || '';
        else if (typeof d.content !== 'string') d.content = '';
      });
      return contents;
    }

    function nativeLoad() {
      var metaRaw = readKey('state');
      var metaRevisions = [];
      if (!metaRaw) {
        // 首次升级：把旧 localStorage 笔记搬进手机 SQLite
        var legacyRaw = null;
        try { legacyRaw = localStorage.getItem(LEGACY_KEY); } catch (e) { }
        if (legacyRaw) {
          var legacy = null;
          try { legacy = JSON.parse(legacyRaw); } catch (e) { }
          var norm = legacy && Store.normalize ? Store.normalize(legacy) : null;
          if (norm) {
            try {
              seedFromState(norm);
              metaRaw = readKey('state');
              if (metaRaw) {
                // 迁移成功后清掉旧 localStorage 大副本，避免占空间（失败时仍保留）
                try { localStorage.removeItem(LEGACY_KEY); } catch (e) { }
              }
            } catch (e) { console.error('[native-store] seed failed', e); }
            if (!metaRaw) return norm; // 极端情况下写库失败：先用内存数据，原 localStorage 仍保留
          }
        }
      }
      if (!metaRaw) return null;

      var meta = JSON.parse(metaRaw);
      if (Array.isArray(meta.revisions)) metaRevisions = meta.revisions;
      var loaded = Store.normalize ? Store.normalize(meta) : meta;
      if (!loaded) throw new Error('手机数据库中的笔记格式异常');

      var hasInlineContent = (loaded.docs || []).some(function (d) { return typeof d.content === 'string' && d.content.length > 0; });
      var inlineRevs = metaRevisions.length > 0 || (Array.isArray(meta.revisions) && meta.revisions.length > 0);
      var brandReady = !!(loaded.settings && loaded.settings.brandV === 2);
      // 旧格式（正文/历史还塞在 state 里或尚未做品牌迁移）走同步全量加载并立即迁移；
      // 正常新格式走「先首屏、后补水」：先只读 lightweight meta，正文和历史在首帧后分批从 SQLite 水合。
      var fullSync = hasInlineContent || inlineRevs || !brandReady;

      if (fullSync) {
        loadAllDocsSync(loaded);
        loadAllRevisionsSync(loaded);
        if (hasInlineContent || metaRevisions.length > 0) {
          try { seedFromState(loaded); } catch (e) { console.error('[native-store] migrate failed', e); }
        }
        Store._sentContent = new Map((loaded.docs || []).map(function (d) { return [d.id, d.content || '']; }));
        Store._sentRevs = new Map();
        groupByDoc(loaded.revisions || []).forEach(function (arr, id) { Store._sentRevs.set(id, sigOf(arr)); });
        Store._docLoaded = new Set((loaded.docs || []).map(function (d) { return d.id; }));
        Store._docById = new Map((loaded.docs || []).map(function (d) { return [d.id, d]; }));
        Store._hydrationDone = true;
        Store._hydrating = false;
        Store._hydrationPromise = Promise.resolve(loaded);
        Store.waitHydrated = function () { return Promise.resolve(loaded); };
        Store.ensureDocLoaded = function () { return true; };
        return loaded;
      }

      // ---------- 快速首屏模式 ----------
      var docKeySet = new Set(listBaseKeys('doc:'));
      var revKeys = listBaseKeys('rev:');
      var target = loaded;
      var pendingDocIds = [];
      Store._docKeys = docKeySet;
      Store._docLoaded = new Set();
      Store._docById = new Map();
      Store._sentContent = new Map();
      Store._sentRevs = new Map();
      target.revisions = [];
      (target.docs || []).forEach(function (d) {
        if (!d || !d.id) return;
        if (typeof d.content !== 'string') d.content = '';
        Store._docById.set(d.id, d);
        pendingDocIds.push(d.id);
      });
      Store._hydrationDone = false;
      Store._hydrating = true;
      Store._hydrationPromise = null;

      var startHydration = function () {
        if (Store._hydrationPromise) return Store._hydrationPromise;
        Store._hydrating = true;
        Store._hydrationPromise = new Promise(function (resolve) {
          var docIdx = 0, revIdx = 0;
          var docContents = Object.create(null);
          var revs = [];
          var keepN = (target.settings && target.settings.revKeep != null) ? target.settings.revKeep : 50;
          var nowMs = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };
          function assignDocs() {
            (target.docs || []).forEach(function (d) {
              if (!d || !d.id) return;
              if (Store._docLoaded.has(d.id)) return; // 期间已被打开/编辑过的文档，以内存为准
              var html = Object.prototype.hasOwnProperty.call(docContents, d.id) ? docContents[d.id] : '';
              d.content = html;
              Store._sentContent.set(d.id, html);
              Store._docLoaded.add(d.id);
            });
            try { if (typeof window.__mOnStoreDocsHydrated === 'function') window.__mOnStoreDocsHydrated(); } catch (e) { }
            stepRevs();
          }
          function stepDocs() {
            var t0 = nowMs();
            while (docIdx < pendingDocIds.length) {
              var id = pendingDocIds[docIdx++];
              if (Store._docLoaded.has(id)) continue;
              if (docKeySet.has(id)) {
                try { docContents[id] = readKey('doc:' + id); } catch (e) { docContents[id] = ''; }
              } else {
                docContents[id] = '';
              }
              if (nowMs() - t0 > 10) break;
            }
            if (docIdx < pendingDocIds.length) setTimeout(stepDocs, 0);
            else assignDocs();
          }
          function finishRevs() {
            var pruned = typeof pruneRevList === 'function' ? pruneRevList(revs, keepN) : revs;
            target.revisions = pruned;
            Store._sentRevs = new Map();
            groupByDoc(pruned || []).forEach(function (arr, id) { Store._sentRevs.set(id, sigOf(arr)); });
            Store._hydrationDone = true;
            Store._hydrating = false;
            resolve(target);
            try { if (typeof window.__mOnStoreHydrated === 'function') window.__mOnStoreHydrated(); } catch (e) { }
          }
          function stepRevs() {
            var t0 = nowMs();
            while (revIdx < revKeys.length) {
              var id = revKeys[revIdx++];
              try {
                var arr = JSON.parse(readKey('rev:' + id) || '[]');
                if (Array.isArray(arr)) revs = revs.concat(arr);
              } catch (e) { /* 忽略损坏的单篇历史 */ }
              if (nowMs() - t0 > 10) break;
            }
            if (revIdx < revKeys.length) setTimeout(stepRevs, 0);
            else finishRevs();
          }
          stepDocs();
        });
        return Store._hydrationPromise;
      };
      Store.waitHydrated = function () {
        if (Store._hydrationDone) return Promise.resolve(target);
        return startHydration();
      };
      Store.ensureDocLoaded = function (id) {
        if (!id) return false;
        if (Store._docLoaded.has(id)) return true;
        var d = Store._docById && Store._docById.get(id);
        if (!d) return false;
        var html = '';
        if (docKeySet.has(id)) {
          try { html = readKey('doc:' + id); } catch (e) { html = ''; }
        }
        d.content = html;
        Store._sentContent.set(id, html);
        Store._docLoaded.add(id);
        return true;
      };
      // 首帧后再开始补水，避免 30MB+ 正文/历史阻塞启动
      setTimeout(function () { try { startHydration(); } catch (e) { console.error('[native-store] hydration failed', e); } }, 30);
      return loaded;
    }

    /* 增量写入：只写正文有变化的文档 + 轻量 state，大文本自动分块 */
    async function nativeWrite(payload) {
      if (Store._hydrating && typeof Store.waitHydrated === 'function') { try { await Store.waitHydrated(); } catch (e) { } }
      if (!Store._sentContent) Store._sentContent = new Map();
      if (!Store._sentRevs) Store._sentRevs = new Map();
      var sentC = Store._sentContent, sentR = Store._sentRevs;
      var curIds = new Set();
      var changed = [];
      (payload.docs || []).forEach(function (d) {
        if (!d || d.id == null) return;
        curIds.add(d.id);
        var html = d.content || '';
        if (sentC.has(d.id)) {
          if (sentC.get(d.id) !== html) changed.push([d.id, html]);
        } else if (isUnhydratedExistingDoc(d.id) && docHtmlLooksBlank(html)) {
          // 尚未补水完成：跳过空正文写入，保留数据库里已有原文
        } else {
          changed.push([d.id, html]);
        }
      });
      var groups = groupByDoc(payload.revisions || []);
      var revUpdates = [];
      groups.forEach(function (arr, docId) {
        var sig = sigOf(arr);
        if (sentR.get(docId) !== sig) revUpdates.push([docId, arr, sig]);
      });
      var removeDocs = Array.from(new Set(Array.from(sentC.keys()).concat(Store._docKeys ? Array.from(Store._docKeys) : []))).filter(function (id) { return !curIds.has(id); });
      var removeRevs = Array.from(sentR.keys()).filter(function (id) { return !groups.has(id); });

      // 只有事务提交成功后才更新 _sentContent / _sentRevs，失败重试时不会误跳过
      withTx(function () {
        changed.forEach(function (it) { writeKey('doc:' + it[0], it[1]); });
        revUpdates.forEach(function (it) { writeKey('rev:' + it[0], JSON.stringify(it[1])); });
        writeKey('state', JSON.stringify(metaOf(payload)));
        removeDocs.forEach(function (id) { deleteKey('doc:' + id); });
        removeRevs.forEach(function (id) { deleteKey('rev:' + id); });
      });
      changed.forEach(function (it) { sentC.set(it[0], it[1]); });
      revUpdates.forEach(function (it) { sentR.set(it[0], it[2]); });
      removeDocs.forEach(function (id) { sentC.delete(id); if (Store._docKeys) Store._docKeys.delete(String(id)); });
      removeRevs.forEach(function (id) { sentR.delete(id); });
    }

    /* ---------- 同步 v2 内部存储与原子应用（备份 + 单事务） ---------- */
    function internalRead(key) {
      if (Store.mode === 'native') return readKey(key) || '';
      try { return localStorage.getItem('ym_sync_v2:' + key) || ''; } catch (e) { return ''; }
    }
    function internalWrite(key, value) {
      var val = value == null ? '' : String(value);
      if (Store.mode === 'native') {
        try { writeKey(key, val); mNotesDbError = ''; return true; }
        catch (e) { mNotesDbError = e && e.message ? e.message : String(e); Store._nativeError = e; return false; }
      }
      try { localStorage.setItem('ym_sync_v2:' + key, val); return true; } catch (e) { return false; }
    }
    function internalDelete(key) {
      if (Store.mode === 'native') { try { deleteKey(key); } catch (e) { } return true; }
      try { localStorage.removeItem('ym_sync_v2:' + key); } catch (e) { }
      return true;
    }
    window.__mStoreEnsureDocLoaded = function (id) {
      try { return typeof Store.ensureDocLoaded === 'function' ? Store.ensureDocLoaded(id) : false; } catch (e) { return false; }
    };
    // 同步修复/打开笔记时按需读取 SQLite 中真实的正文，绕过内存 state 可能残留的空正文
    Store.readStoredDocContent = function (id) {
      try { return readKey('doc:' + String(id)) || ''; } catch (e) { return ''; }
    };
    Store.rememberDocContent = function (id, html) {
      id = String(id);
      try {
        if (Store._docById) { var d0 = Store._docById.get(id); if (d0) d0.content = html; }
        if (Store._sentContent) Store._sentContent.set(id, html);
        if (Store._docLoaded) Store._docLoaded.add(id);
      } catch (e) { }
    };
    Store.readInternal = internalRead;
    Store.writeInternal = internalWrite;
    Store.deleteInternal = internalDelete;

    /* 把一次三方合并得到的新 state + 基线/待下载/归档，在同一 SQLite 事务中落盘。
       事务前用 VACUUM INTO 做整库备份；提交失败由 SQLite 回滚且内存 state 不替换。 */
    Store.applyStateWithInternal = async function (newState, extraWrites, opts) {
      opts = opts || {};
      if (Store.mode !== 'native') {
        // 浏览器预览/调试模式：写 localStorage（真实手机端始终走 native SQLite 分支）
        var extras0 = extraWrites || [];
        for (var z = 0; z < extras0.length; z++) {
          if (extras0[z][1] == null) internalDelete(extras0[z][0]); else internalWrite(extras0[z][0], extras0[z][1]);
        }
        try { localStorage.setItem('cloudcat_notes_v1', JSON.stringify(newState)); } catch (e) { return { ok: false, error: '本地存储写入失败' }; }
        return { ok: true, backupPath: '' };
      }
      if (Store._hydrating && typeof Store.waitHydrated === 'function') { try { await Store.waitHydrated(); } catch (e) { } }
      if (!Store._sentContent) Store._sentContent = new Map();
      if (!Store._sentRevs) Store._sentRevs = new Map();
      var sentC = Store._sentContent, sentR = Store._sentRevs;
      var payload = newState || {};
      // 同步合并结果保护：云端没有明确把正文清空时，不允许把手机端原本非空的正文覆盖成空（防止任何 hydration/合并竞态再次清空本地库）
      if (opts.protectNonEmpty) {
        var allowEmpty = opts.allowEmptyDocs || {};
        (payload.docs || []).forEach(function (d) {
          if (!d || d.id == null) return;
          if (allowEmpty[String(d.id)]) return;
          if (!docHtmlLooksBlank(d.content)) return;
          var prev = sentC.get(d.id);
          if (prev && !docHtmlLooksBlank(prev)) d.content = prev;
        });
      }
      var curIds = new Set();
      var changed = [];
      (payload.docs || []).forEach(function (d) {
        if (!d || d.id == null) return;
        curIds.add(d.id);
        var html = d.content || '';
        if (sentC.has(d.id)) {
          if (sentC.get(d.id) !== html) changed.push([d.id, html]);
        } else if (isUnhydratedExistingDoc(d.id) && docHtmlLooksBlank(html)) {
          // 尚未补水完成：跳过空正文写入，保留数据库里已有原文
        } else {
          changed.push([d.id, html]);
        }
      });
      var groups = groupByDoc(payload.revisions || []);
      var revUpdates = [];
      groups.forEach(function (arr, docId) {
        var sig = sigOf(arr);
        if (sentR.get(docId) !== sig) revUpdates.push([docId, arr, sig]);
      });
      var removeDocs = Array.from(new Set(Array.from(sentC.keys()).concat(Store._docKeys ? Array.from(Store._docKeys) : []))).filter(function (id) { return !curIds.has(id); });
      var removeRevs = Array.from(sentR.keys()).filter(function (id) { return !groups.has(id); });

      var backupPath = '';
      if (typeof host.dbBackup === 'function') {
        var label = opts.backupName || ('pre-sync-' + Date.now());
        var bk = '';
        try { bk = String(host.dbBackup(label) || ''); } catch (e) { bk = 'ERR:' + (e && e.message ? e.message : e); }
        if (!bk || bk.indexOf('ERR') === 0) {
          var be = new Error('同步前数据库备份失败' + (bk ? '：' + bk.replace(/^ERR:?/, '') : ''));
          Store._nativeError = be;
          throw be;
        }
        backupPath = bk;
      } else {
        var bne = new Error('当前版本缺少数据库备份接口，已取消同步');
        Store._nativeError = bne;
        throw bne;
      }

      var extras = extraWrites || [];
      try {
        withTx(function () {
          changed.forEach(function (it) { writeKey('doc:' + it[0], it[1]); });
          revUpdates.forEach(function (it) { writeKey('rev:' + it[0], JSON.stringify(it[1])); });
          writeKey('state', JSON.stringify(metaOf(payload)));
          removeDocs.forEach(function (id) { deleteKey('doc:' + id); });
          removeRevs.forEach(function (id) { deleteKey('rev:' + id); });
          extras.forEach(function (pair) {
            if (pair[1] == null) deleteKey(pair[0]); else writeKey(pair[0], pair[1]);
          });
        });
      } catch (e) {
        Store._nativeError = e;
        mNotesDbError = e && e.message ? e.message : String(e);
        throw e;
      }
      changed.forEach(function (it) { sentC.set(it[0], it[1]); });
      revUpdates.forEach(function (it) { sentR.set(it[0], it[2]); });
      removeDocs.forEach(function (id) { sentC.delete(id); if (Store._docKeys) Store._docKeys.delete(String(id)); });
      removeRevs.forEach(function (id) { sentR.delete(id); });
      mNotesDbError = '';
      return { ok: true, backupPath: backupPath };
    };

    var origWrite = Store.write;
    var origPersist = persist;

    Store.mode = 'native';
    Store.available = true;
    Store.load = async function () {
      Store.mode = 'native';
      Store.available = true;
      try {
        var info = JSON.parse(host.dbGetStatus ? (host.dbGetStatus() || '{}') : '{}');
        if (info && info.ok !== false) Store.dbInfo = info;
      } catch (e) { }
      return nativeLoad();
    };
    Store.write = async function (payload) {
      if (Store.mode === 'native') {
        Store._nativeError = null;
        try { return await nativeWrite(payload); }
        catch (e) { Store._nativeError = e; throw e; }
      }
      return origWrite.call(this, payload);
    };
    Store.detect = async function () {
      Store.mode = 'native';
      Store.available = true;
      return 'native';
    };
    // 原生模式下跳过 localStorage 影子副本（大库 JSON 化开销大且本来也放不下）
    persist = function () {
      if (Store.mode !== 'native') return origPersist.apply(this, arguments);
      if (!state || Store.suspended) return false;
      try {
        state.settings = state.settings || {};
        state.settings.store = 'native';
        Store._error = false;
        Store.queue(state);
        return true;
      } catch (e) {
        Store._error = true;
        try { setSaveError(); } catch (err) { }
        return false;
      }
    };
  };
})();