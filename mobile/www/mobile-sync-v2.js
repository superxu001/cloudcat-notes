/* 云猫笔记 · 移动端增量同步引擎 v2
 *
 * 与桌面端 desktop/src-tauri/src/sync_v2.rs 对应：
 *  - 实体拆分 + canonical JSON + SHA-256 内容哈希
 *  - 三方合并：手机本地 L / 上次电脑基线 B / 电脑最新 R
 *  - 电脑冲突版笔记副本（可见）、非笔记冲突归档、删除软处理
 *  - 局域网 POST /api/v2/plan 增量计划；OSS current.json + packs + snapshot + media 拉取
 *  - 图片可选下载：doc_content 存去图骨架，doc_media 单独存完整 HTML（或 OSS mediaKey）
 *
 * 本文件不直接修改全局 state；applyMergeResult 通过 Store.applyStateWithInternal
 * 在同一 SQLite 事务里应用，事务前做 VACUUM INTO 整库备份。
 */
(function (root) {
  'use strict';

  var INTERNAL = {
    BASE: '__sync_v2_base',
    BASE_OSS: '__sync_v2_base_oss',
    META: '__sync_v2_meta',
    CONFIG: '__sync_v2_config',
    PENDING: '__sync_v2_pending_media',
    TRASH: '__sync_v2_trash',
    CONFLICTS: '__sync_v2_conflicts',
    LAST: '__sync_v2_last',
    MEDIA_INDEX: '__sync_v2_media_index',
    LOGS: '__sync_v2_logs'
  };

  var SHARED_SETTING_KEYS = ['revKeep', 'revInterval', 'calendarOn', 'scheduleBoard', 'projectsOn', 'quickNotesOn', 'todoBoardOn', 'mindnoteOn', 'contactsOn', 'boardOn', 'pasteImageCompress', 'pasteImageQuality', 'pageWidth'];

  /* ======================= 基础：规范 JSON 与 SHA-256 ======================= */

  function asciiLower(s) {
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      out += (c >= 65 && c <= 90) ? String.fromCharCode(c + 32) : s.charAt(i);
    }
    return out;
  }

  function canonicalJson(v) {
    if (v === null || v === undefined) return 'null';
    var t = typeof v;
    if (t === 'boolean') return v ? 'true' : 'false';
    if (t === 'number') {
      if (!isFinite(v)) return 'null';
      if (Math.floor(v) === v && Math.abs(v) < 9007199254740991) return String(v === 0 ? 0 : v);
      var raw = v.toFixed(9);
      var trimmed = raw.replace(/0+$/, '').replace(/\.$/, '');
      return (trimmed === '-0' || trimmed === '') ? '0' : trimmed;
    }
    if (t === 'string') return JSON.stringify(v);
    if (Array.isArray(v)) {
      var parts = [];
      for (var i = 0; i < v.length; i++) {
        var item = v[i];
        parts.push(item === undefined || typeof item === 'function' ? 'null' : canonicalJson(item));
      }
      return '[' + parts.join(',') + ']';
    }
    if (t === 'object') {
      if (typeof v.toJSON === 'function') return canonicalJson(v.toJSON());
      var keys = Object.keys(v).filter(function (k) { return v[k] !== undefined && typeof v[k] !== 'function'; });
      keys.sort();
      var out = [];
      for (var j = 0; j < keys.length; j++) {
        out.push(JSON.stringify(keys[j]) + ':' + canonicalJson(v[keys[j]]));
      }
      return '{' + out.join(',') + '}';
    }
    return 'null';
  }

  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) { out.push(0xC0 | (c >> 6), 0x80 | (c & 63)); }
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        var c2 = str.charCodeAt(++i);
        if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
          var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
          out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
        } else {
          out.push(0xED, 0xA0 | ((c >> 6) & 63), 0x80 | (c & 63));
          i--;
        }
      } else { out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
    }
    return new Uint8Array(out);
  }

  var SHA_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

  function sha256Bytes(bytes) {
    var len = bytes.length;
    var bitLenHi = Math.floor(len / 0x20000000) >>> 0;
    var bitLenLo = (len << 3) >>> 0;
    var paddedLen = (((len + 9) + 63) >> 6) << 6;
    var buf = new Uint8Array(paddedLen);
    buf.set(bytes);
    buf[len] = 0x80;
    buf[paddedLen - 8] = (bitLenHi >>> 24) & 255;
    buf[paddedLen - 7] = (bitLenHi >>> 16) & 255;
    buf[paddedLen - 6] = (bitLenHi >>> 8) & 255;
    buf[paddedLen - 5] = bitLenHi & 255;
    buf[paddedLen - 4] = (bitLenLo >>> 24) & 255;
    buf[paddedLen - 3] = (bitLenLo >>> 16) & 255;
    buf[paddedLen - 2] = (bitLenLo >>> 8) & 255;
    buf[paddedLen - 1] = bitLenLo & 255;
    var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    var h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    var w = new Int32Array(64);
    for (var off = 0; off < paddedLen; off += 64) {
      for (var i = 0; i < 16; i++) {
        var p = off + i * 4;
        w[i] = (buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3];
      }
      for (var j = 16; j < 64; j++) {
        var s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        var s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }
      var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (var k = 0; k < 64; k++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + SHA_K[k] + w[k]) | 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    function hex(x) { return ('00000000' + (x >>> 0).toString(16)).slice(-8); }
    return hex(h0) + hex(h1) + hex(h2) + hex(h3) + hex(h4) + hex(h5) + hex(h6) + hex(h7);
  }

  function sha256Hex(str) { return sha256Bytes(utf8Bytes(String(str))); }
  function hashValue(v) { return sha256Hex(canonicalJson(v)); }
  function entityKey(type, id) { return type + ':' + id; }

  /* ======================= 去图骨架：与 Rust strip_img_html 保持一致 ======================= */

  function stripImagesHtml(input) {
    if (typeof input !== 'string' || !input) return input || '';
    var lower = asciiLower(input);
    var out = '';
    var i = 0, n = input.length;
    while (i < n) {
      if (i + 7 <= n && lower.slice(i, i + 7) === '<figure') {
        var te = lower.indexOf('>', i);
        if (te >= 0) {
          var tag = lower.slice(i, te + 1);
          if (tag.indexOf('img-blk') >= 0) {
            var closeRel = lower.indexOf('</figure>', te + 1);
            if (closeRel >= 0) { i = closeRel + 9; continue; }
            break;
          }
        }
      }
      var next = lower.indexOf('<', i);
      if (next > i) { out += input.slice(i, next); i = next; continue; }
      if (next < 0) { out += input.slice(i); break; }
      out += input.charAt(i); i++;
    }
    var lower2 = asciiLower(out);
    var out2 = '';
    var j = 0;
    while (j < out.length) {
      var pos = lower2.indexOf('<img', j);
      if (pos >= 0) {
        out2 += out.slice(j, pos);
        var gt = lower2.indexOf('>', pos);
        if (gt >= 0) j = gt + 1; else j = out.length;
      } else { out2 += out.slice(j); break; }
    }
    return out2;
  }

  /* 电脑媒体 HTML 会把附件 asset:// 链接内联成 data:...；手机恢复成电脑骨架里的 asset:// 链接，
     这样去图骨架哈希才能和电脑端骨架完全一致，避免含附件笔记被误判为正文冲突 */
  function restoreAssetHrefs(fullHtml, skeletonHtml) {
    if (typeof fullHtml !== 'string' || !fullHtml || typeof skeletonHtml !== 'string' || !skeletonHtml) return fullHtml;
    var hrefs = [];
    skeletonHtml.replace(/\b(data-href|href)="([^"]+)"/g, function (m, attr, val) {
      if (val && val.indexOf('asset://') === 0) hrefs.push(val);
      return m;
    });
    if (!hrefs.length) return fullHtml;
    var i = 0;
    return fullHtml.replace(/\b(data-href|href)="data:[^"]*"/g, function (m, attr) {
      if (i < hrefs.length) { var v = hrefs[i++]; return attr + '="' + v + '"'; }
      return m;
    });
  }

  /* 表格选中热区（tbl-rail/tbl-crail）是视图临时 DOM，不同屏幕宽度会算出不同的行高；
     比较/保存正文时不能把这类视觉 DOM 差异当成内容改动 */
  function stripTableUiHtml(html) {
    if (typeof html !== 'string' || !html) return html || '';
    return html.replace(/<div[^>]*\bclass="[^"]*\btbl-(?:rail|crail)\b[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '');
  }

  function canonicalDocHtml(html) {
    var s = stripTableUiHtml(stripReadModeAttrs(String(html || '')));
    return s.replace(/\b(data-href|href)="(?:asset:\/\/[^"]*|data:application\/[^"]*)"/gi, '$1="__asset_ref__"');
  }

  function docUiArtifactEqual(localHtml, remoteSkeletonHtml) {
    if (typeof localHtml !== 'string' || typeof remoteSkeletonHtml !== 'string') return false;
    return canonicalDocHtml(stripImagesHtml(localHtml)) === canonicalDocHtml(stripImagesHtml(remoteSkeletonHtml));
  }

  /* ======================= 状态 / 内部存储 ======================= */

  function cloneJson(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }

  function cloneState(st) {
    st = st || {};
    var out = Object.assign({}, st);
    out.docs = (st.docs || []).map(function (d) { return Object.assign({}, d); });
    out.revisions = (st.revisions || []).map(function (r) { return Object.assign({}, r); });
    out.kbs = (st.kbs || []).map(function (x) { return cloneJson(x); });
    out.folders = (st.folders || []).map(function (x) { return cloneJson(x); });
    if (st.kbLayout !== undefined) out.kbLayout = cloneJson(st.kbLayout);
    out.events = (st.events || []).map(function (x) { return cloneJson(x); });
    out.people = Array.isArray(st.people) ? st.people.slice() : [];
    out.peopleInfo = cloneJson(st.peopleInfo || {});
    out.settings = cloneJson(st.settings || {});
    out.memoData = cloneJson(st.memoData || { version: 1, memos: [] });
    if (!Array.isArray(out.memoData.memos)) out.memoData.memos = [];
    out.todoData = cloneJson(st.todoData || { version: 2, workspaces: [], stages: [], lists: [], tasks: [], trash: [] });
    ['workspaces', 'stages', 'lists', 'tasks', 'trash'].forEach(function (k) { if (!Array.isArray(out.todoData[k])) out.todoData[k] = []; });
    out.projectsData = cloneJson(st.projectsData || { version: 1, projects: [], ui: {} });
    if (!Array.isArray(out.projectsData.projects)) out.projectsData.projects = [];
    return out;
  }

  // 应用电脑端下发的知识库结构：按 PC 的数组顺序恢复知识库/文件夹/笔记顺序，并恢复归属（kbId / parentId / folderId）。
  // 独立于文档正文与元信息的三方合并，避免排序丢失或笔记本地改过后归属变化被冲突挡住。
  // 除了调整顺序与归属，还以电脑端结构为准补齐缺失的知识库/文件夹（含名称），并清理电脑端已删除的残留文件夹，
  // 让手机端目录树即使此前因子实体合并冲突而停留在旧状态，也能在每次同步后恢复成与电脑端一致。
  function applyKbLayout(st, layout) {
    if (!st || !layout || typeof layout !== 'object') return 0;
    var changed = 0;
    function sid(v) { return v == null ? '' : String(v); }
    function samePrimitive(a, b) { var x = a === undefined ? null : a; var y = b === undefined ? null : b; return x === y; }
    if (Array.isArray(layout.kbs) && !Array.isArray(st.kbs)) st.kbs = [];
    if (Array.isArray(layout.kbs) && Array.isArray(st.kbs)) {
      var kbById = {};
      st.kbs.forEach(function (k, i) { if (k) kbById[idOf(k, 'idx' + i)] = k; });
      // 电脑端知识库定义（名称 / 简介 / 预置标记）：手机端缺失则补建，有差异则按电脑端更新
      if (Array.isArray(layout.kbDefs)) {
        layout.kbDefs.forEach(function (def) {
          if (!def || def.id == null) return;
          var did = sid(def.id); if (!did) return;
          var cur = kbById[did];
          if (!cur) {
            cur = { id: did, name: def.name != null ? String(def.name) : '未命名知识库', desc: def.desc != null ? String(def.desc) : '', preset: !!def.preset };
            st.kbs.push(cur); kbById[did] = cur; changed++;
            return;
          }
          if (hasProp(def, 'name') && cur.name !== String(def.name)) { cur.name = String(def.name); changed++; }
          if (hasProp(def, 'desc') && String(cur.desc || '') !== String(def.desc || '')) { cur.desc = String(def.desc || ''); changed++; }
          if (hasProp(def, 'preset') && !!cur.preset !== !!def.preset) { cur.preset = !!def.preset; changed++; }
        });
      }
      var seenKb = {}, nextKbs = [];
      layout.kbs.forEach(function (raw) {
        var id = sid(raw); if (!id || seenKb[id]) return;
        var k = kbById[id]; if (!k) return;
        seenKb[id] = 1; nextKbs.push(k);
      });
      st.kbs.forEach(function (k, i) {
        var id = k ? idOf(k, 'idx' + i) : '';
        if (!seenKb[id]) nextKbs.push(k);
      });
      if (nextKbs.length !== st.kbs.length || !nextKbs.every(function (k, i) { return k === st.kbs[i]; })) {
        st.kbs = nextKbs; changed++;
      }
    }
    if (Array.isArray(layout.folders)) {
      if (!Array.isArray(st.folders)) st.folders = [];
      var folderById = {};
      st.folders.forEach(function (f, i) { if (f) folderById[idOf(f, 'idx' + i)] = f; });
      var kbExists = {};
      (st.kbs || []).forEach(function (k, i) { if (k) kbExists[idOf(k, 'idx' + i)] = 1; });
      var seenF = {}, nextFolders = [];
      layout.folders.forEach(function (item) {
        if (!item || item.id == null) return;
        var id = sid(item.id); if (!id || seenF[id]) return;
        var f = folderById[id];
        if (!f) {
          f = { id: id, name: item.name != null ? String(item.name) : '未命名文件夹', kbId: item.kbId != null ? sid(item.kbId) : 'kb_personal', parentId: item.parentId == null ? null : String(item.parentId) };
          folderById[id] = f; changed++;
        } else {
          if (hasProp(item, 'name') && String(f.name || '') !== String(item.name == null ? '' : item.name)) { f.name = String(item.name == null ? '' : item.name); changed++; }
          if (hasProp(item, 'kbId') && !samePrimitive(f.kbId, item.kbId)) { f.kbId = cloneJson(item.kbId); changed++; }
          if (hasProp(item, 'parentId') && !samePrimitive(f.parentId, item.parentId)) {
            if (item.parentId == null) f.parentId = null; else f.parentId = String(item.parentId);
            changed++;
          }
        }
        var fkb = f.kbId || 'kb_personal';
        if (fkb && !kbExists[fkb]) {
          var stub = { id: fkb, name: fkb, desc: '', preset: false };
          if (!Array.isArray(st.kbs)) st.kbs = [];
          st.kbs.push(stub); kbExists[fkb] = 1; changed++;
        }
        seenF[id] = 1;
        nextFolders.push(f);
      });
      st.folders.forEach(function (f, i) {
        if (!f) return;
        var id = idOf(f, 'idx' + i);
        if (seenF[id]) return;
        // 电脑端已删除（或本地遗留）的文件夹不再保留；仅保留手机端同步冲突收纳文件夹，避免冲突笔记失去归属
        if (id === 'sync_conflicts' || f.name === '同步冲突') { nextFolders.push(f); return; }
        changed++;
      });
      if (nextFolders.length !== st.folders.length || !nextFolders.every(function (f, i) { return f === st.folders[i]; })) {
        st.folders = nextFolders; changed++;
      }
    }
    if (Array.isArray(layout.docs) && Array.isArray(st.docs)) {
      var docById = {};
      st.docs.forEach(function (d) { if (d && d.id != null) docById[String(d.id)] = d; });
      var seenD = {}, nextDocs = [];
      layout.docs.forEach(function (item) {
        if (!item || item.id == null) return;
        var id = sid(item.id); if (!id || seenD[id]) return;
        var d = docById[id]; if (!d) return;
        seenD[id] = 1;
        if (hasProp(item, 'kbId') && !samePrimitive(d.kbId, item.kbId)) { d.kbId = cloneJson(item.kbId); changed++; }
        if (hasProp(item, 'folderId') && !samePrimitive(d.folderId, item.folderId)) {
          if (item.folderId == null) d.folderId = null; else d.folderId = String(item.folderId);
          changed++;
        }
        nextDocs.push(d);
      });
      st.docs.forEach(function (d) { if (!d || d.id == null || !seenD[String(d.id)]) nextDocs.push(d); });
      if (nextDocs.length !== st.docs.length || !nextDocs.every(function (d, i) { return d === st.docs[i]; })) {
        st.docs = nextDocs; changed++;
      }
    }
    return changed;
  }

  function idOf(item, fallback) {
    var id = item && item.id;
    if (typeof id === 'string' && id !== '') return id;
    if (typeof id === 'number' && isFinite(id)) return String(id);
    return fallback;
  }

  function makeIndex(st) {
    var idx = {
      docs: new Map(), revisions: new Map(), kbs: new Map(), folders: new Map(), events: new Map(), memos: new Map(),
      todoWs: new Map(), todoStage: new Map(), todoList: new Map(), todoTask: new Map(),
      projects: new Map(), reqs: new Map(), milestones: new Map(), contacts: new Map(), settings: new Map()
    };
    (st.docs || []).forEach(function (d) { if (d && d.id != null) idx.docs.set(String(d.id), d); });
    (st.revisions || []).forEach(function (r) {
      if (!r || !r.docId) return;
      var rid = r.id != null ? String(r.id) : ('ts' + (Number(r.ts) || 0));
      idx.revisions.set(String(r.docId) + ':' + rid, { docId: String(r.docId), id: rid, rev: r });
    });
    (st.kbs || []).forEach(function (x, i) { if (x) idx.kbs.set(idOf(x, 'idx' + i), x); });
    (st.folders || []).forEach(function (x, i) { if (x) idx.folders.set(idOf(x, 'idx' + i), x); });
    (st.events || []).forEach(function (x, i) { if (x) idx.events.set(idOf(x, 'idx' + i), x); });
    ((st.memoData && st.memoData.memos) || []).forEach(function (x, i) { if (x) idx.memos.set(idOf(x, 'idx' + i), x); });
    var td = st.todoData || {};
    (td.workspaces || []).forEach(function (x, i) { if (x) idx.todoWs.set(idOf(x, 'idx' + i), x); });
    (td.stages || []).forEach(function (x, i) { if (x) idx.todoStage.set(idOf(x, 'idx' + i), x); });
    (td.lists || []).forEach(function (x, i) { if (x) idx.todoList.set(idOf(x, 'idx' + i), x); });
    (td.tasks || []).forEach(function (x, i) { if (x) idx.todoTask.set(idOf(x, 'idx' + i), x); });
    var projs = (st.projectsData && st.projectsData.projects) || [];
    projs.forEach(function (p) {
      if (!p || p.id == null) return;
      var pid = String(p.id);
      idx.projects.set(pid, p);
      (p.requirements || []).forEach(function (rq, i) {
        if (rq) idx.reqs.set(pid + ':' + String(rq.id != null ? rq.id : ('idx' + i)), { projectId: pid, id: String(rq.id != null ? rq.id : ('idx' + i)), item: rq, index: i });
      });
      (p.milestones || []).forEach(function (ms, i) {
        if (ms) idx.milestones.set(pid + ':' + String(ms.id != null ? ms.id : ('idx' + i)), { projectId: pid, id: String(ms.id != null ? ms.id : ('idx' + i)), item: ms, index: i });
      });
    });
    // contacts: people 数组 + peopleInfo 对象合并
    var seen = new Set();
    (st.people || []).forEach(function (name) {
      if (typeof name === 'string' && name && !seen.has(name)) { seen.add(name); idx.contacts.set(name, name); }
    });
    Object.keys(st.peopleInfo || {}).forEach(function (name) { if (name && !seen.has(name)) { seen.add(name); idx.contacts.set(name, name); } });
    Object.keys(st.settings || {}).forEach(function (k) { if (SHARED_SETTING_KEYS.indexOf(k) >= 0) idx.settings.set(k, st.settings[k]); });
    return idx;
  }

  function hasProp(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function docMetaValue(d) {
    var o = Object.assign({}, d || {});
    delete o.content;
    if (o.deleted === undefined) delete o.deleted;
    return o;
  }
  function metaComparable(meta) {
    var o = Object.assign({}, meta || {});
    delete o.content;
    delete o.updated;
    delete o.created;
    delete o.deleted;
    delete o.deletedAt;
    return canonicalJson(o);
  }
  function docSkeleton(d) { return stripImagesHtml(d && typeof d.content === 'string' ? d.content : ''); }
  // 正文骨架是否还有可见内容（空段落 / 空白 / 零宽字符都视为空）
  function skeletonHasVisibleContent(html) {
    if (typeof html !== 'string' || !html) return false;
    if (/<\s*(img|table|video|audio|canvas|svg)\b/i.test(html)) return true;
    var text = html.replace(/<[^>]*>/g, '')
      .replace(/&nbsp;|&#160;|&#xA0;/gi, ' ')
      .replace(/[\s\u200b-\u200d\ufeff]+/g, '');
    return text.length > 0;
  }

  function getLocalEntity(st, idx, type, id) {
    if (type === 'doc_meta') {
      var d = idx.docs.get(id);
      return d ? { exists: true, value: docMetaValue(d) } : { exists: false };
    }
    if (type === 'doc_content') {
      var dc = idx.docs.get(id);
      return dc ? { exists: true, value: docSkeleton(dc) } : { exists: false };
    }
    if (type === 'doc_media') return { exists: false, special: 'media' };
    if (type === 'doc_rev') {
      var rv = idx.revisions.get(id);
      return rv ? { exists: true, value: rv.rev } : { exists: false };
    }
    if (type === 'kb') { var kb = idx.kbs.get(id); return kb ? { exists: true, value: kb } : { exists: false }; }
    if (type === 'folder') { var f = idx.folders.get(id); return f ? { exists: true, value: f } : { exists: false }; }
    if (type === 'kb_layout') return (st.kbLayout && typeof st.kbLayout === 'object') ? { exists: true, value: st.kbLayout } : { exists: false };
    if (type === 'event') { var ev = idx.events.get(id); return ev ? { exists: true, value: ev } : { exists: false }; }
    if (type === 'memo') { var m = idx.memos.get(id); return m ? { exists: true, value: m } : { exists: false }; }
    if (type === 'todo_ws') { var w = idx.todoWs.get(id); return w ? { exists: true, value: w } : { exists: false }; }
    if (type === 'todo_stage') { var sg = idx.todoStage.get(id); return sg ? { exists: true, value: sg } : { exists: false }; }
    if (type === 'todo_list') { var l = idx.todoList.get(id); return l ? { exists: true, value: l } : { exists: false }; }
    if (type === 'todo_task') { var tk = idx.todoTask.get(id); return tk ? { exists: true, value: tk } : { exists: false }; }
    if (type === 'project_meta') {
      var p = idx.projects.get(id);
      if (!p) return { exists: false };
      var pm = cloneJson(p); delete pm.requirements; delete pm.milestones;
      return { exists: true, value: pm };
    }
    if (type === 'requirement') {
      var rq = idx.reqs.get(id);
      return rq ? { exists: true, value: rq.item } : { exists: false };
    }
    if (type === 'milestone') {
      var ms = idx.milestones.get(id);
      return ms ? { exists: true, value: ms.item } : { exists: false };
    }
    if (type === 'contact') {
      var hasPeople = (st.people || []).indexOf(id) >= 0;
      var hasInfo = hasProp(st.peopleInfo || {}, id);
      if (!hasPeople && !hasInfo) return { exists: false };
      return { exists: true, value: { name: id, info: hasInfo ? st.peopleInfo[id] : null } };
    }
    if (type === 'setting') {
      if (!(st.settings && hasProp(st.settings, id))) return { exists: false };
      return { exists: true, value: st.settings[id] };
    }
    return { exists: false };
  }

  function extractLocalEntities(st, skipMedia) {
    var out = [];
    var idx = makeIndex(st);
    function push(type, id, value) { if (id === '' || id == null) return; out.push({ key: entityKey(type, String(id)), type: type, id: String(id), value: value }); }
    (st.docs || []).forEach(function (d) {
      if (!d || d.id == null) return;
      var id = String(d.id);
      push('doc_meta', id, docMetaValue(d));
      push('doc_content', id, docSkeleton(d));
    });
    (st.revisions || []).forEach(function (r, i) {
      if (!r || !r.docId) return;
      var rid = r.id != null ? String(r.id) : ('ts' + (Number(r.ts) || 0));
      push('doc_rev', String(r.docId) + ':' + rid, r);
    });
    (st.kbs || []).forEach(function (x, i) { if (x) push('kb', idOf(x, 'idx' + i), x); });
    (st.folders || []).forEach(function (x, i) { if (x) push('folder', idOf(x, 'idx' + i), x); });
    if (st.kbLayout && typeof st.kbLayout === 'object') push('kb_layout', 'main', st.kbLayout);
    (st.events || []).forEach(function (x, i) { if (x) push('event', idOf(x, 'idx' + i), x); });
    ((st.memoData && st.memoData.memos) || []).forEach(function (x, i) { if (x) push('memo', idOf(x, 'idx' + i), x); });
    var td = st.todoData || {};
    [['workspaces', 'todo_ws'], ['stages', 'todo_stage'], ['lists', 'todo_list'], ['tasks', 'todo_task']].forEach(function (pair) {
      (td[pair[0]] || []).forEach(function (x, i) { if (x) push(pair[1], idOf(x, 'idx' + i), x); });
    });
    ((st.projectsData && st.projectsData.projects) || []).forEach(function (p) {
      if (!p || p.id == null) return;
      var pid = String(p.id);
      var pm = cloneJson(p); delete pm.requirements; delete pm.milestones;
      push('project_meta', pid, pm);
      (p.requirements || []).forEach(function (rq, i) { if (rq) push('requirement', pid + ':' + (rq.id != null ? rq.id : ('idx' + i)), rq); });
      (p.milestones || []).forEach(function (ms, i) { if (ms) push('milestone', pid + ':' + (ms.id != null ? ms.id : ('idx' + i)), ms); });
    });
    var names = [], seen = new Set();
    (st.people || []).forEach(function (n) { if (typeof n === 'string' && n && !seen.has(n)) { seen.add(n); names.push(n); } });
    Object.keys(st.peopleInfo || {}).forEach(function (n) { if (n && !seen.has(n)) { seen.add(n); names.push(n); } });
    names.forEach(function (name) {
      var info = hasProp(st.peopleInfo || {}, name) ? st.peopleInfo[name] : null;
      push('contact', name, { name: name, info: info });
    });
    SHARED_SETTING_KEYS.forEach(function (k) {
      if (st.settings && hasProp(st.settings, k)) push('setting', k, st.settings[k]);
    });
    return out;
  }

  function buildLocalManifest(st) {
    var map = {};
    extractLocalEntities(st, true).forEach(function (e) { map[e.key] = hashValue(e.value); });
    return map;
  }

  function extractImgSrcs(html) {
    var out = [];
    if (!html) return out;
    var re = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    var m;
    while ((m = re.exec(String(html)))) out.push(m[1] != null ? m[1] : (m[2] != null ? m[2] : (m[3] || '')));
    return out;
  }

  function localMediaHash(doc) {
    var srcs = extractImgSrcs(doc && doc.content);
    return srcs.length ? hashValue(srcs) : undefined;
  }

  /* ======================= 归档 / 冲突副本 ======================= */

  function pushTrash(trash, key, type, id, value) {
    trash.push({ key: key, type: type, id: id, at: Date.now(), value: cloneJson(value) });
    if (trash.length > 500) trash.splice(0, trash.length - 500);
  }
  function pushConflict(conflicts, rec) {
    conflicts.push(rec);
    if (conflicts.length > 300) conflicts.splice(0, conflicts.length - 300);
  }

  function ensureConflictFolder(st, idx) {
    var id = 'sync_conflicts';
    if (idx.folders.has(id)) return id;
    for (var i = 0; i < (st.folders || []).length; i++) {
      if (st.folders[i] && st.folders[i].name === '同步冲突') { idx.folders.set(id, st.folders[i]); return String(st.folders[i].id); }
    }
    var f = { id: id, name: '同步冲突' };
    st.folders = st.folders || [];
    st.folders.push(f);
    idx.folders.set(id, f);
    return id;
  }

  function fmtConflictTime(ms) {
    var d = new Date(ms);
    function pad(n) { return String(n).padStart(2, '0'); }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function conflictDocPrefix(docId) {
    return 'conf_' + String(docId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  }
  function findExistingConflictDoc(st, idx, docId) {
    var prefix = conflictDocPrefix(docId);
    var docs = (st && st.docs) || [];
    for (var i = 0; i < docs.length; i++) {
      var d = docs[i];
      if (!d || d.deleted) continue;
      var id = String(d.id || '');
      if (id !== prefix && id.indexOf(prefix + '_') !== 0) continue;
      var isConflict = d.folderId === 'sync_conflicts' || (Array.isArray(d.tags) && d.tags.indexOf('同步冲突') >= 0) || id.indexOf(prefix + '_') === 0;
      if (isConflict) return id;
    }
    return '';
  }
  function stripReadModeAttrs(html) {
    if (typeof html !== 'string' || html.indexOf('data-m-read-orig') < 0) return html;
    return html.replace(/\s+data-m-read-orig(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, '');
  }
  function decodeHtmlEntitiesLite(s) {
    return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|nbsp|amp|lt|gt|quot|apos|#39);/gi, function (m, e) {
      var k = e.toLowerCase();
      if (k === 'nbsp') return ' ';
      if (k === 'amp') return '&';
      if (k === 'lt') return '<';
      if (k === 'gt') return '>';
      if (k === 'quot') return '"';
      if (k === 'apos' || k === '#39') return "'";
      if (k.charAt(0) === '#') {
        var n = k.charAt(1) === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
        if (isFinite(n) && n > 0) { try { return String.fromCodePoint(n); } catch (e2) { return ' '; } }
      }
      return ' ';
    });
  }
  function visibleTextOf(html) {
    var s = String(html || '');
    s = s.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ');
    s = s.replace(/<[^>]*>/g, ' ');
    s = decodeHtmlEntitiesLite(s).replace(/\u00a0/g, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }
  function isBoardLikeDoc(d) {
    return !!(d && (d.mode || d.fbData || d.boardData || d.mindData));
  }
  function isReadModeArtifactConflict(orig, conf) {
    if (!orig || !conf || orig.deleted || conf.deleted) return false;
    if (isBoardLikeDoc(orig) || isBoardLikeDoc(conf)) return false;
    var ph = String(orig.content || ''), ch = String(conf.content || '');
    if (!ph || !ch) return false;
    if (ph.indexOf('data-m-read-orig') < 0) return false;
    var ps = extractImgSrcs(ph), cs = extractImgSrcs(ch);
    if (ps.length !== cs.length) return false;
    for (var i = 0; i < ps.length; i++) if (ps[i] !== cs[i]) return false;
    return visibleTextOf(ph) === visibleTextOf(ch);
  }
  function addConflictDoc(st, idx, docId, pcMeta, pcHtml, remoteHashes, batchId, reason) {
    var now = Date.now();
    var folderId = ensureConflictFolder(st, idx);
    var baseTitle = (pcMeta && pcMeta.title) ? String(pcMeta.title) : ((idx.docs.get(docId) && idx.docs.get(docId).title) || '无标题文档');
    var suffix = '（电脑冲突版 ' + fmtConflictTime(now) + '）';
    var title = baseTitle.slice(0, 80) + suffix;
    // 同一篇笔记之前已经生成过冲突副本时，直接更新旧副本，不再每同步一次就多出一篇冲突文档
    var existingId = findExistingConflictDoc(st, idx, docId);
    if (existingId) {
      var ex = idx.docs.get(existingId);
      var exMeta = pcMeta ? cloneJson(pcMeta) : (idx.docs.get(docId) ? cloneJson(docMetaValue(idx.docs.get(docId))) : {});
      var keepCreated = ex && ex.created ? ex.created : now;
      Object.keys(ex).forEach(function (k) { delete ex[k]; });
      exMeta.id = existingId;
      exMeta.title = title;
      exMeta.folderId = folderId;
      exMeta.deleted = false;
      exMeta.deletedAt = 0;
      exMeta.created = keepCreated;
      exMeta.updated = now;
      exMeta.star = false;
      exMeta.tags = ['同步冲突'];
      exMeta.content = pcHtml || '';
      Object.keys(exMeta).forEach(function (k) { ex[k] = exMeta[k]; });
      return existingId;
    }
    var h = (remoteHashes && (remoteHashes.content || remoteHashes.media || remoteHashes.meta) || '').slice(0, 8) || 'h';
    var shortBatch = String(batchId || now).replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'b';
    var newId = conflictDocPrefix(docId) + '_' + h + '_' + shortBatch;
    if (idx.docs.has(newId)) return newId;
    var meta = pcMeta ? cloneJson(pcMeta) : (idx.docs.get(docId) ? docMetaValue(idx.docs.get(docId)) : {});
    meta.id = newId;
    meta.title = title;
    meta.folderId = folderId;
    meta.deleted = false;
    meta.deletedAt = 0;
    meta.created = now;
    meta.updated = now;
    meta.star = false;
    meta.tags = ['同步冲突'];
    meta.content = pcHtml || '';
    st.docs.push(meta);
    idx.docs.set(newId, meta);
    return newId;
  }

  function applyDocMetaFields(existing, incomingMeta) {
    // 用电脑 meta 覆盖字段，但保留本地正文 content
    var keepContent = existing.content;
    Object.keys(existing).forEach(function (k) { delete existing[k]; });
    Object.keys(incomingMeta || {}).forEach(function (k) { if (k !== 'content') existing[k] = cloneJson(incomingMeta[k]); });
    existing.content = typeof keepContent === 'string' ? keepContent : '';
    return existing;
  }

  /* 清理已解决的「电脑冲突版」副本：当电脑端正文恢复、手机原笔记已与电脑端骨架+媒体 hash 对齐，
     且冲突副本无图片、文字与原笔记高度重合（≥85%）时，自动移入回收站并从冲突记录移除；
     若冲突副本带图/内容差异大，则保留不动，避免误删有效修改。 */
  function conflictComparableText(html) {
    var s = visibleTextOf(html);
    s = s.replace(/asset:\/\/[\s\S]*?\.(?:png|jpe?g|gif|webp|svg)/gi, ' ');
    s = s.replace(/(?:https?|[a-zA-Z][a-zA-Z0-9+.-]*):\/\/[^\s<]+/gi, ' ');
    s = s.replace(/(?:copy)?link\s*target\s*blank\s*noopener/gi, ' ');
    s = s.replace(/(?:blank|target|rel)?noopener/gi, ' ');
    s = s.replace(/＋?行＋?列－行－列表头色填充删除|列表头色填充删除|行列列表头色填充删除/g, ' ');
    return s.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '').toLowerCase();
  }
  function conflictTextCoverage(confHtml, origHtml) {
    var a = conflictComparableText(confHtml), b = conflictComparableText(origHtml);
    if (!a.length) return 1;
    if (a.length < 4) return b.indexOf(a) >= 0 ? 1 : 0;
    var total = 0, hit = 0;
    for (var i = 0; i + 4 <= a.length; i += 4) {
      total++;
      if (b.indexOf(a.substr(i, 4)) >= 0) hit++;
    }
    return total ? hit / total : 1;
  }
  function cleanupResolvedConflictDocs(st, idx, newBase, manifest, images) {
    var cleanedIds = [];
    var docs = (st && st.docs) || [];
    for (var i = 0; i < docs.length; i++) {
      var conf = docs[i];
      if (!conf || conf.deleted) continue;
      var cid = String(conf.id || '');
      if (cid.indexOf('conf_') !== 0) continue;
      var isConflict = conf.folderId === 'sync_conflicts' || (Array.isArray(conf.tags) && conf.tags.indexOf('同步冲突') >= 0);
      if (!isConflict) continue;
      var orig = null;
      for (var j = 0; j < docs.length; j++) {
        var o = docs[j];
        if (!o || o.deleted || o === conf) continue;
        var oid = String(o.id || '');
        if (!oid || oid.indexOf('conf_') === 0) continue;
        if (cid.indexOf(conflictDocPrefix(oid) + '_') === 0) { orig = o; break; }
      }
      if (!orig) continue;
      var origId = String(orig.id);
      var rC = manifest[entityKey('doc_content', origId)], rD = manifest[entityKey('doc_media', origId)];
      if (rD === undefined) continue;
      if (rC !== undefined && hashValue(docSkeleton(orig)) !== rC) continue;
      // 图片模式下若原文已带图但与电脑端不一致则保留（可能手机刚改过图）；尚未下载图片（undefined）但骨架已对齐时仍可清理无图副本
      var origMediaNow = localMediaHash(orig);
      if (images && origMediaNow !== undefined && origMediaNow !== rD) continue;
      if (extractImgSrcs(conf.content).length > 0) continue;
      if (conflictTextCoverage(conf.content, orig.content) < 0.85) continue;
      conf.deleted = true;
      conf.deletedAt = Date.now();
      cleanedIds.push(cid);
    }
    return cleanedIds;
  }

  /* ======================= 通用实体的读写 ======================= */

  function ensureProject(st, idx, pid) {
    var p = idx.projects.get(pid);
    if (p) return p;
    p = { id: pid, key: '', name: '未命名项目', desc: '', color: '', status: '', health: '', priority: '', owner: '', startDate: '', endDate: '', members: [], docIds: [], taskIds: [], eventIds: [], requirements: [], milestones: [], createdAt: Date.now(), updatedAt: Date.now() };
    st.projectsData = st.projectsData || { version: 1, projects: [], ui: {} };
    st.projectsData.projects = st.projectsData.projects || [];
    st.projectsData.projects.push(p);
    idx.projects.set(pid, p);
    return p;
  }

  function arrayRemoveByRef(arr, ref) {
    if (!Array.isArray(arr)) return;
    var i = arr.indexOf(ref);
    if (i >= 0) arr.splice(i, 1);
  }

  function applyRemoteEntity(st, idx, type, id, value, replaceMetaOnly) {
    if (type === 'doc_meta') {
      var d = idx.docs.get(id);
      if (!d) {
        var nd = cloneJson(value) || {};
        nd.id = id; nd.content = '';
        st.docs.push(nd); idx.docs.set(id, nd);
      } else {
        applyDocMetaFields(d, value);
      }
      return;
    }
    if (type === 'doc_rev') {
      var parts = id.indexOf(':') >= 0 ? id.split(':') : [id, ''];
      var docId = parts[0], rid = parts.slice(1).join(':');
      var existing = idx.revisions.get(id);
      if (existing) {
        var rv = existing.rev;
        Object.keys(rv).forEach(function (k) { delete rv[k]; });
        Object.keys(value || {}).forEach(function (k) { rv[k] = cloneJson(value[k]); });
        rv.docId = docId; rv.id = rid;
      } else {
        var copy = cloneJson(value) || {};
        copy.docId = docId; copy.id = rid;
        st.revisions = st.revisions || [];
        st.revisions.push(copy);
        idx.revisions.set(id, { docId: docId, id: rid, rev: copy });
      }
      return;
    }
    if (type === 'kb_layout') {
      if (!value || typeof value !== 'object') return;
      st.kbLayout = cloneJson(value);
      applyKbLayout(st, st.kbLayout);
      return;
    }
    if (type === 'kb') {
      var kb = cloneJson(value) || {}; kb.id = id;
      st.kbs = Array.isArray(st.kbs) ? st.kbs : [];
      var ekb = idx.kbs.get(id);
      if (ekb) { Object.keys(ekb).forEach(function (k) { delete ekb[k]; }); Object.assign(ekb, kb); }
      else { st.kbs.push(kb); idx.kbs.set(id, kb); }
      return;
    }
    if (type === 'folder') {
      var f = cloneJson(value); f.id = id;
      var ef = idx.folders.get(id);
      if (ef) { Object.keys(ef).forEach(function (k) { delete ef[k]; }); Object.assign(ef, f); }
      else { st.folders.push(f); idx.folders.set(id, f); }
      return;
    }
    if (type === 'event') {
      var ev = cloneJson(value); ev.id = id;
      var ee = idx.events.get(id);
      if (ee) { Object.keys(ee).forEach(function (k) { delete ee[k]; }); Object.assign(ee, ev); }
      else { st.events.push(ev); idx.events.set(id, ev); }
      return;
    }
    if (type === 'memo') {
      var m = cloneJson(value); m.id = id;
      var em = idx.memos.get(id);
      st.memoData = st.memoData || { version: 1, memos: [] };
      if (!Array.isArray(st.memoData.memos)) st.memoData.memos = [];
      if (em) { Object.keys(em).forEach(function (k) { delete em[k]; }); Object.assign(em, m); }
      else { st.memoData.memos.push(m); idx.memos.set(id, m); }
      return;
    }
    var todoMap = { todo_ws: ['workspaces', 'todoWs'], todo_stage: ['stages', 'todoStage'], todo_list: ['lists', 'todoList'], todo_task: ['tasks', 'todoTask'] };
    if (todoMap[type]) {
      var field = todoMap[type][0], imap = todoMap[type][1];
      var v = cloneJson(value); v.id = id;
      var ex = idx[imap].get(id);
      st.todoData = st.todoData || { version: 2, workspaces: [], stages: [], lists: [], tasks: [], trash: [] };
      if (!Array.isArray(st.todoData[field])) st.todoData[field] = [];
      if (ex) { Object.keys(ex).forEach(function (k) { delete ex[k]; }); Object.assign(ex, v); }
      else { st.todoData[field].push(v); idx[imap].set(id, v); }
      return;
    }
    if (type === 'project_meta') {
      var p = ensureProject(st, idx, id);
      var reqs = p.requirements, mss = p.milestones;
      Object.keys(p).forEach(function (k) { delete p[k]; });
      Object.assign(p, cloneJson(value) || {});
      p.id = id;
      p.requirements = Array.isArray(reqs) ? reqs : [];
      p.milestones = Array.isArray(mss) ? mss : [];
      return;
    }
    if (type === 'requirement') {
      var sp = id.indexOf(':');
      var pid = sp >= 0 ? id.slice(0, sp) : id;
      var rid = sp >= 0 ? id.slice(sp + 1) : id;
      var proj = ensureProject(st, idx, pid);
      proj.requirements = Array.isArray(proj.requirements) ? proj.requirements : [];
      var fullId = pid + ':' + rid;
      var existingReq = idx.reqs.get(fullId);
      var rq = cloneJson(value) || {}; rq.id = rid;
      if (existingReq) { Object.keys(existingReq.item).forEach(function (k) { delete existingReq.item[k]; }); Object.assign(existingReq.item, rq); }
      else {
        proj.requirements.push(rq);
        idx.reqs.set(fullId, { projectId: pid, id: rid, item: rq, index: proj.requirements.length - 1 });
      }
      return;
    }
    if (type === 'milestone') {
      var smp = id.indexOf(':');
      var mpid = smp >= 0 ? id.slice(0, smp) : id;
      var mid = smp >= 0 ? id.slice(smp + 1) : id;
      var mproj = ensureProject(st, idx, mpid);
      mproj.milestones = Array.isArray(mproj.milestones) ? mproj.milestones : [];
      var fullMid = mpid + ':' + mid;
      var existingMs = idx.milestones.get(fullMid);
      var ms = cloneJson(value) || {}; ms.id = mid;
      if (existingMs) { Object.keys(existingMs.item).forEach(function (k) { delete existingMs.item[k]; }); Object.assign(existingMs.item, ms); }
      else {
        mproj.milestones.push(ms);
        idx.milestones.set(fullMid, { projectId: mpid, id: mid, item: ms, index: mproj.milestones.length - 1 });
      }
      return;
    }
    if (type === 'contact') {
      var nm = (value && value.name) || id;
      st.people = Array.isArray(st.people) ? st.people : [];
      if (st.people.indexOf(nm) < 0) st.people.push(nm);
      st.peopleInfo = st.peopleInfo || {};
      if (value && value.info != null) st.peopleInfo[nm] = cloneJson(value.info);
      else delete st.peopleInfo[nm];
      idx.contacts.set(nm, nm);
      return;
    }
    if (type === 'setting') {
      st.settings = st.settings || {};
      st.settings[id] = cloneJson(value);
      idx.settings.set(id, st.settings[id]);
      return;
    }
  }

  function deleteLocalEntity(st, idx, type, id) {
    if (type === 'doc_meta' || type === 'doc_content' || type === 'doc_media') {
      // 笔记删除在主流程里做软删除，这里不处理
      return;
    }
    if (type === 'doc_rev') {
      var rv = idx.revisions.get(id);
      if (rv) { arrayRemoveByRef(st.revisions, rv.rev); idx.revisions.delete(id); }
      return;
    }
    if (type === 'kb') {
      if (id === 'kb_personal') return;
      var kbd = idx.kbs.get(id);
      st.kbs = Array.isArray(st.kbs) ? st.kbs : [];
      if (kbd) { arrayRemoveByRef(st.kbs, kbd); idx.kbs.delete(id); }
      return;
    }
    if (type === 'folder') { var f = idx.folders.get(id); if (f) { arrayRemoveByRef(st.folders, f); idx.folders.delete(id); } return; }
    if (type === 'event') { var ev = idx.events.get(id); if (ev) { arrayRemoveByRef(st.events, ev); idx.events.delete(id); } return; }
    if (type === 'memo') { var m = idx.memos.get(id); if (m) { arrayRemoveByRef(st.memoData.memos, m); idx.memos.delete(id); } return; }
    var todoMap = { todo_ws: ['workspaces', 'todoWs'], todo_stage: ['stages', 'todoStage'], todo_list: ['lists', 'todoList'], todo_task: ['tasks', 'todoTask'] };
    if (todoMap[type]) {
      var field = todoMap[type][0], imap = todoMap[type][1];
      var item = idx[imap].get(id);
      if (item) { arrayRemoveByRef(st.todoData[field], item); idx[imap].delete(id); }
      return;
    }
    if (type === 'project_meta') {
      var p = idx.projects.get(id);
      if (p) {
        (p.requirements || []).forEach(function (rq, i) { idx.reqs.delete(id + ':' + (rq.id != null ? rq.id : ('idx' + i))); });
        (p.milestones || []).forEach(function (ms, i) { idx.milestones.delete(id + ':' + (ms.id != null ? ms.id : ('idx' + i))); });
        arrayRemoveByRef(st.projectsData.projects, p); idx.projects.delete(id);
      }
      return;
    }
    if (type === 'requirement') {
      var rr = idx.reqs.get(id); if (!rr) return;
      var rp = idx.projects.get(rr.projectId);
      if (rp) arrayRemoveByRef(rp.requirements, rr.item);
      idx.reqs.delete(id); return;
    }
    if (type === 'milestone') {
      var mm = idx.milestones.get(id); if (!mm) return;
      var mp = idx.projects.get(mm.projectId);
      if (mp) arrayRemoveByRef(mp.milestones, mm.item);
      idx.milestones.delete(id); return;
    }
    if (type === 'contact') {
      st.people = (st.people || []).filter(function (n) { return n !== id; });
      if (st.peopleInfo) delete st.peopleInfo[id];
      idx.contacts.delete(id); return;
    }
    if (type === 'setting') {
      if (st.settings) delete st.settings[id];
      idx.settings.delete(id); return;
    }
  }

  /* ======================= 三方合并主逻辑 ======================= */

  function normalizeChangeMap(changes) {
    var map = {};
    if (Array.isArray(changes)) {
      changes.forEach(function (c) {
        if (!c || !c.type || c.id == null) return;
        map[entityKey(c.type, String(c.id))] = { type: c.type, id: String(c.id), data: c.data };
      });
    } else if (changes && typeof changes === 'object') {
      Object.keys(changes).forEach(function (k) {
        var c = changes[k]; if (c && c.type) map[k] = { type: c.type, id: String(c.id), data: c.data };
      });
    }
    return map;
  }

  /**
   * 纯函数：把远端 manifest / changes 合并到本地 state 的副本。
   * 参数：state, base, pending, manifest(全量 hash 表), changes(数组或 map), images, mediaHtmlByDoc, pendingApply, batchId, fillMatched
   */
  function mergeRemote(args) {
    var sourceState = args.state || {};
    var st = cloneState(sourceState);
    var idx = makeIndex(st);
    var base = Object.assign({}, args.base || {});
    var newBase = Object.assign({}, base);
    var pending = Object.assign({}, args.pending || {});
    var mediaIndex = Object.assign({}, args.mediaIndex || {});
    var manifest = args.manifest || {};
    var changeMap = normalizeChangeMap(args.changes);
    var images = args.images !== false;
    var mediaHtmlByDoc = args.mediaHtmlByDoc || {};
    var pendingApply = args.pendingApply || {};
    var batchId = args.batchId || String(Date.now());
    var fillMatched = !!args.fillMatched;
    var bootstrapSince = Number(args.bootstrapSince || 0); // 旧版快照同步时间：用于首次 v2 对账判断手机是否真的改过
    var trash = cloneJson(args.trash || []);
    var conflicts = cloneJson(args.conflicts || []);
    var report = { added: 0, updated: 0, conflicts: 0, deletedApplied: 0, mediaApplied: 0, skippedMedia: 0, archived: 0, repaired: 0, projectMetaFixed: 0, kbLayoutFixed: 0, needsResync: false, missingEntities: 0, conflictDocs: [], clearedDocIds: [], warnings: [] };

    function isProjectPlaceholder(p) {
      return !!(p && p.name === '未命名项目' && !p.key && !p.owner && !p.desc && !p.status && !p.health && !p.startDate && !p.endDate && (!p.members || !p.members.length));
    }
    function entityUpdatedAt(v) {
      var n = v && v.updatedAt != null ? Number(v.updatedAt) : 0;
      return isFinite(n) && n > 0 ? n : 0;
    }
    // 同一实体双方都改但无法做字段级合并时，用 updatedAt 判断较新的一侧；只有本地更新才保留手机版。
    function remoteEntityNewer(localValue, remoteValue) {
      if (!remoteValue || typeof remoteValue !== 'object') return false;
      var ru = entityUpdatedAt(remoteValue), lu = entityUpdatedAt(localValue);
      return ru > 0 && ru > lu;
    }
    function localProjectMeta(p) {
      if (!p) return null;
      var pm = cloneJson(p);
      delete pm.requirements; delete pm.milestones;
      return pm;
    }
    // 项目关联的文档/待办/日程是集合关系：即使手机项目对象较新（例如在手机上改过需求/成员导致 updatedAt 更新），
    // 也不能因为“手机版更新”就把电脑后来补上的关联项丢掉；这里只补齐电脑端新增的关联 ID，不覆盖手机已有字段。
    function mergeProjectMetaLinks(st, idx, id, remoteMeta) {
      var p = idx.projects.get(String(id));
      if (!p || !remoteMeta || typeof remoteMeta !== 'object') return false;
      var changed = false;
      ['docIds', 'taskIds', 'eventIds'].forEach(function (field) {
        if (!Array.isArray(remoteMeta[field])) return;
        var cur = Array.isArray(p[field]) ? p[field].map(String) : [];
        var seen = {};
        cur.forEach(function (x) { seen[x] = 1; });
        remoteMeta[field].forEach(function (x) {
          var v = String(x);
          if (!v || seen[v]) return;
          cur.push(v); seen[v] = 1; changed = true;
        });
        if (changed) p[field] = cur;
      });
      return changed;
    }
    function removeLegacyRequirementCopies(proj, idx, pid, remoteId, remoteData, manifest) {
      if (!proj || !Array.isArray(proj.requirements)) return 0;
      var title = String((remoteData && remoteData.title) || '').trim();
      if (!title) return 0;
      var removed = 0;
      for (var i = proj.requirements.length - 1; i >= 0; i--) {
        var rq = proj.requirements[i]; if (!rq) continue;
        var rid = String(rq.id != null ? rq.id : '');
        if (!rid || rid === String(remoteId)) continue;
        if (String(rq.title || '').trim() !== title) continue;
        // 旧手机库用过另一套需求 ID；仅当该旧 ID 不在电脑 manifest 且同项目同标题时才视为历史副本
        if (hasProp(manifest, entityKey('requirement', pid + ':' + rid))) continue;
        proj.requirements.splice(i, 1);
        idx.reqs.delete(pid + ':' + rid);
        removed++;
      }
      return removed;
    }
    function cleanupStaleRequirementCopies(st, idx, manifest) {
      var removed = 0;
      (st.projectsData && st.projectsData.projects || []).forEach(function (p) {
        if (!p || !Array.isArray(p.requirements)) return;
        var pid = String(p.id);
        var byTitle = {};
        p.requirements.forEach(function (rq) {
          if (!rq || rq.id == null) return;
          var k = entityKey('requirement', pid + ':' + String(rq.id));
          if (!hasProp(manifest, k)) return;
          var t = String(rq.title || '').trim();
          if (t && !byTitle[t]) byTitle[t] = rq;
        });
        for (var i = p.requirements.length - 1; i >= 0; i--) {
          var rq = p.requirements[i]; if (!rq || rq.id == null) continue;
          var rid = String(rq.id);
          var key = entityKey('requirement', pid + ':' + rid);
          if (hasProp(manifest, key)) continue;
          var t = String(rq.title || '').trim(); if (!t || !byTitle[t]) continue;
          var match = byTitle[t];
          var sameCreated = Number(rq.createdAt) > 0 && Number(rq.createdAt) === Number(match.createdAt);
          var notNewer = Number(rq.updatedAt || 0) <= Number(match.updatedAt || 0);
          if (!(sameCreated || notNewer)) continue;
          p.requirements.splice(i, 1);
          idx.reqs.delete(pid + ':' + rid);
          removed++;
        }
      });
      return removed;
    }

    // 修复历史误判：旧版首次 v2 对账把电脑 project_meta 归档为 bootstrap_diff，手机一直保留旧项目对象
    // （典型表现：项目名称/需求都在，但 docIds 仍是很早以前的 1 篇）。归档里电脑版 updatedAt 更新时恢复电脑元数据，
    // requirements / milestones 单独按增量同步，applyRemoteEntity 会原样保留，不会丢。
    (function repairProjectMetaConflicts() {
      if (!conflicts.length) return;
      var kept = [];
      conflicts.forEach(function (rec) {
        if (rec && rec.type === 'project_meta' && rec.remote && rec.id != null) {
          var pid = String(rec.id);
          var p = idx.projects.get(pid);
          var rmeta = rec.remote && typeof rec.remote === 'object' ? rec.remote : null;
          if (rmeta && rmeta.name && rmeta.name !== '未命名项目') {
            var needRepair = !p || isProjectPlaceholder(p) ||
              (remoteEntityNewer(localProjectMeta(p), rmeta) && entityUpdatedAt(rmeta) > 0);
            if (needRepair) {
              applyRemoteEntity(st, idx, 'project_meta', pid, rmeta);
              var pk = entityKey('project_meta', pid);
              if (manifest[pk] && hashValue(getLocalEntity(st, idx, 'project_meta', pid).value) === manifest[pk]) newBase[pk] = manifest[pk];
              report.repaired++;
              return;
            }
          }
        }
        kept.push(rec);
      });
      conflicts = kept;
    })();

    // 本地实体缺失但基线仍记录已同步：旧版会进入「手机删过、电脑未改」分支并永久跳过。
    // 手机端同步是电脑数据的镜像，这类不一致统一清掉失效基线，缺失项由增量/完整快照补回。
    Object.keys(manifest).forEach(function (key) {
      if (key.indexOf('doc_meta:') === 0 || key.indexOf('doc_content:') === 0 || key.indexOf('doc_media:') === 0) return;
      if (!hasProp(base, key)) return;
      var sp = key.indexOf(':');
      if (sp < 0) return;
      var type = key.slice(0, sp), id = key.slice(sp + 1);
      if (type === 'doc_media') return;
      var loc = getLocalEntity(st, idx, type, id);
      if (!loc.exists) {
        delete base[key];
        delete newBase[key];
        report.repaired++;
      }
    });

    var deletedKeys = {};
    Object.keys(base).forEach(function (k) { if (!hasProp(manifest, k)) deletedKeys[k] = true; });

    // 知识库定义必须先于文档应用，否则未知 kbId 会被旧归一化逻辑丢回「个人」
    var kbPreApplied = {};
    Object.keys(changeMap).forEach(function (key) {
      var ch = changeMap[key];
      if (!ch || ch.type !== 'kb' || ch.data === undefined) return;
      var rkb = manifest[key];
      if (rkb === undefined) return;
      var hadKb = getLocalEntity(st, idx, 'kb', ch.id).exists;
      applyRemoteEntity(st, idx, 'kb', ch.id, ch.data);
      newBase[key] = rkb;
      kbPreApplied[key] = true;
      if (hadKb) report.updated++; else report.added++;
    });

    function addConflictRecord(rec) {
      pushConflict(conflicts, rec);
      report.conflicts++;
    }

    /* ---------- 1. 笔记：按 doc 维度联合处理 meta / content / media ---------- */
    var docIds = new Set();
    Object.keys(changeMap).forEach(function (k) {
      if (k.indexOf('doc_meta:') === 0) docIds.add(k.slice(9));
      else if (k.indexOf('doc_content:') === 0) docIds.add(k.slice(12));
      else if (k.indexOf('doc_media:') === 0) docIds.add(k.slice(10));
    });
    Object.keys(deletedKeys).forEach(function (k) {
      if (k.indexOf('doc_meta:') === 0) docIds.add(k.slice(9));
      else if (k.indexOf('doc_content:') === 0) docIds.add(k.slice(12));
      else if (k.indexOf('doc_media:') === 0) docIds.add(k.slice(10));
    });
    Object.keys(pendingApply).forEach(function (id) { docIds.add(id); });

    docIds.forEach(function (docId) {
      var keyM = entityKey('doc_meta', docId), keyC = entityKey('doc_content', docId), keyD = entityKey('doc_media', docId);
      var rM = manifest[keyM], rC = manifest[keyC], rD = manifest[keyD];
      var bM = base[keyM], bC = base[keyC], bD = base[keyD];
      var localDoc = idx.docs.get(docId);
      var forceRepair = !!(args.repairDocIds && args.repairDocIds[docId]);
      // 知识库归属一次性修复：旧版手机把未知知识库的文档强制归到「个人」，这里只恢复 kbId 字段
      if (args.kbRepair && localDoc && changeMap[keyM] && changeMap[keyM].data) {
        var kbRepairVal = String(changeMap[keyM].data.kbId || '');
        if (kbRepairVal && idx.kbs.has(kbRepairVal) && String(localDoc.kbId || '') !== kbRepairVal) {
          localDoc.kbId = kbRepairVal;
          report.repaired++;
        }
      }

      // 电脑端已删除整篇笔记（manifest 无 doc_meta）
      if (rM === undefined) {
        if (!localDoc) {
          delete newBase[keyM]; delete newBase[keyC]; delete newBase[keyD];
          return;
        }
        var lMetaDel = docMetaValue(localDoc);
        var lMetaHashDel = hashValue(lMetaDel);
        var localChangedDel = (bM !== undefined && lMetaHashDel !== bM) || (bC !== undefined && hashValue(docSkeleton(localDoc)) !== bC);
        if (bM === undefined) return; // 本地独有笔记：保留，不参与删除
        if (!localChangedDel) {
          if (!localDoc.deleted) {
            localDoc.deleted = true;
            localDoc.deletedAt = Date.now();
            report.deletedApplied++;
          }
          delete newBase[keyM]; delete newBase[keyC]; delete newBase[keyD];
          delete mediaIndex[docId];
        } else {
          pushConflict(conflicts, { at: Date.now(), key: keyM, type: 'doc_meta', id: docId, reason: 'pc_deleted_local_changed', title: localDoc.title || '' });
          report.conflicts++;
          delete newBase[keyM]; delete newBase[keyC]; delete newBase[keyD];
        }
        return;
      }

      // 手机本地没有这篇笔记
      if (!localDoc) {
        var cMeta = changeMap[keyM] ? changeMap[keyM].data : null;
        var cContent = changeMap[keyC] ? changeMap[keyC].data : null;
        var cMedia = changeMap[keyD] ? changeMap[keyD].data : null;
        var incomingSkeleton = cContent ? (cContent.skeletonHtml != null ? cContent.skeletonHtml : (cContent.html != null ? stripImagesHtml(cContent.html) : null)) : null;
        var incomingFull = null;
        if (images) {
          if (mediaHtmlByDoc[docId] != null) incomingFull = mediaHtmlByDoc[docId];
          else if (cMedia && typeof cMedia.html === 'string') incomingFull = cMedia.html;
          else if (cContent && cContent.full && typeof cContent.html === 'string') incomingFull = cContent.html;
          else if (cMedia && cMedia.empty) incomingFull = incomingSkeleton;
        }
        if (incomingFull != null && incomingSkeleton != null) incomingFull = restoreAssetHrefs(incomingFull, incomingSkeleton);
        var htmlForNew = images ? (incomingFull != null ? incomingFull : incomingSkeleton) : incomingSkeleton;
        if (!cMeta || htmlForNew == null) {
          // 缺少重建数据（例如手机本地清空过），标记需要重新对账；清掉基线让下次补发
          report.needsResync = true;
          delete newBase[keyM]; delete newBase[keyC]; delete newBase[keyD];
          return;
        }
        var newDoc = cloneJson(cMeta) || {};
        newDoc.id = docId;
        newDoc.content = htmlForNew;
        st.docs.push(newDoc); idx.docs.set(docId, newDoc);
        newBase[keyM] = rM;
        if (rC !== undefined && (images || incomingSkeleton != null)) newBase[keyC] = rC;
        if (images) delete pending[docId];
        if (rD !== undefined) {
          if (cMedia && cMedia.empty) {
            delete mediaIndex[docId];
            newBase[keyD] = rD;
          } else {
            mediaIndex[docId] = { hash: rD, mediaKey: (cMedia && cMedia.mediaKey) || '', contentHash: rC || '' };
            if (images) newBase[keyD] = rD;
            else if (cMedia && cMedia.mediaKey) {
              pending[docId] = { hash: rD, mediaKey: cMedia.mediaKey, contentHash: rC || '' };
              report.skippedMedia++;
            } else if (cMedia && cMedia.skipped && !cMedia.empty) {
              report.skippedMedia++;
            }
          }
        }
        report.added++;
        return;
      }

      var lMeta = docMetaValue(localDoc);
      var lMetaHash = hashValue(lMeta);
      var lContentHash = hashValue(docSkeleton(localDoc));
      var cMetaCh = changeMap[keyM], cContentCh = changeMap[keyC], cMediaCh = changeMap[keyD];
      var remoteMetaData = cMetaCh ? cMetaCh.data : null;
      var contentData = cContentCh ? cContentCh.data : null;
      var mediaData = cMediaCh ? cMediaCh.data : null;
      var skeletonHtml = contentData ? (contentData.skeletonHtml != null ? contentData.skeletonHtml : (contentData.html != null ? stripImagesHtml(contentData.html) : null)) : null;
      var fullHtml = null;
      if (images) {
        if (mediaHtmlByDoc[docId] != null) fullHtml = mediaHtmlByDoc[docId];
        else if (mediaData && typeof mediaData.html === 'string') fullHtml = mediaData.html;
        else if (contentData && contentData.full && typeof contentData.html === 'string') fullHtml = contentData.html;
        else if (mediaData && mediaData.empty && skeletonHtml != null) fullHtml = skeletonHtml;
      }
      if (fullHtml != null && skeletonHtml != null) fullHtml = restoreAssetHrefs(fullHtml, skeletonHtml);
      var localContentRaw = String(localDoc.content || '');
      var localUiArtifact = skeletonHtml != null && lContentHash !== rC && docUiArtifactEqual(localContentRaw, skeletonHtml);
      var localSkeletonEmpty = !skeletonHasVisibleContent(localContentRaw);
      var remoteSkeletonHasText = skeletonHtml != null && skeletonHasVisibleContent(skeletonHtml);

      // 首次 v2 对账（无基线）：旧版同步后手机 updated 没变过，且正文不含阅读模式污染标记 → 视为手机未改，直接应用电脑版
      var untouchedBootstrap = bootstrapSince > 0 && bM === undefined && bC === undefined && localDoc &&
        Number(localDoc.updated || 0) > 0 && Number(localDoc.updated) <= bootstrapSince &&
        String(localDoc.content || '').indexOf('data-m-read-orig') < 0;
      // 正文骨架未改（本地与电脑版一致，或与本地基线一致，或只是视图/阅读模式假差异）：
      // 此时电脑端媒体变化（例如去除图片、重排图片）不能算手机改了图片，不生成媒体冲突。
      var localContentUnchanged = (rC !== undefined && lContentHash === rC) || (bC !== undefined && lContentHash === bC) || localUiArtifact || untouchedBootstrap;

      // --- meta 三方 ---
      var metaConflict = false;
      var metaNeedsApply = false;
      if (rM !== undefined) {
        if (bM === undefined) {
          if (rM === lMetaHash) newBase[keyM] = rM;
          else if (untouchedBootstrap || (rC !== undefined && (lContentHash === rC || localUiArtifact) && remoteMetaData && metaComparable(lMeta) === metaComparable(remoteMetaData))) {
            // 正文一致、仅 updated/created 等时间字段不同（如手机点完成时刷新了 updated），不算冲突，直接跟电脑对齐
            if (remoteMetaData) { metaNeedsApply = true; newBase[keyM] = rM; }
            else { report.needsResync = true; }
          } else metaConflict = true;
        } else if (rM === bM) {
          // 电脑 meta 未变：保留手机本地
        } else if (lMetaHash === bM) {
          if (remoteMetaData) { metaNeedsApply = true; newBase[keyM] = rM; }
          else { report.needsResync = true; }
        } else if (lMetaHash === rM) {
          newBase[keyM] = rM;
        } else {
          metaConflict = true;
        }
      }
      if (forceRepair && rM !== undefined && remoteMetaData) {
        metaConflict = false; metaNeedsApply = true; newBase[keyM] = rM;
      }

      // --- content 三方 ---
      var contentConflict = false;
      var contentNeedsApply = false;
      var repairContent = forceRepair && rC !== undefined && (skeletonHtml != null || (images && fullHtml != null));
      // 本地正文被清空（空字符串/空段落）但电脑端有正文：即使基线 hash 已被错误写成电脑端 hash，也直接修复而不是生成冲突副本
      if (!repairContent && localSkeletonEmpty && remoteSkeletonHasText && rC !== undefined && !localDoc.deleted) {
        var rUpd = remoteMetaData ? Number(remoteMetaData.updated || 0) : 0;
        var lUpd = Number(localDoc.updated || 0);
        if (!(rUpd > 0 && lUpd > rUpd)) repairContent = true;
      }
      if (repairContent) {
        contentNeedsApply = true; newBase[keyC] = rC; report.repaired++;
      } else if (rC !== undefined) {
        if (bC === undefined) {
          if (rC === lContentHash) newBase[keyC] = rC;
          else if (untouchedBootstrap || localUiArtifact) {
            if (skeletonHtml != null || (images && fullHtml != null)) {
              contentNeedsApply = true; newBase[keyC] = rC;
              if (localUiArtifact && !untouchedBootstrap) report.repaired++;
            } else { report.needsResync = true; }
          } else contentConflict = true;
        } else if (rC === bC) {
          // 电脑正文未变：保留手机本地；若本地只是阅读模式/表格手柄/附件内联造成的假差异，直接对齐电脑正文
          if (localUiArtifact && (skeletonHtml != null || (images && fullHtml != null))) {
            contentNeedsApply = true; newBase[keyC] = rC; report.repaired++;
          }
        } else if (lContentHash === bC) {
          if (skeletonHtml != null || (images && fullHtml != null)) { contentNeedsApply = true; newBase[keyC] = rC; }
          else { report.needsResync = true; }
        } else if (lContentHash === rC) {
          newBase[keyC] = rC;
        } else if (localUiArtifact) {
          // 手机本地正文与电脑版只差视图临时 DOM / 附件内联写法，不算用户修改
          contentNeedsApply = true; newBase[keyC] = rC; report.repaired++;
        } else {
          contentConflict = true;
        }
      }

      // --- media 三方：手机换了图片、电脑也换了图片 → 媒体冲突 ---
      // 旧版手机没有 media 基线（bD 缺失）时，允许用 mediaIndex 里的历史媒体 hash 作为基线，
      // 并且正文骨架与电脑版/基线一致时视为「手机没改」，直接跟随电脑端，避免升级后批量误报冲突。
      var mediaConflict = false;
      if (!forceRepair && !untouchedBootstrap && rD !== undefined && rD !== bD) {
        var lMediaHash = localMediaHash(localDoc);
        var mediaBaseHash = bD;
        if (mediaBaseHash === undefined && mediaIndex[docId] && mediaIndex[docId].hash) mediaBaseHash = mediaIndex[docId].hash;
        if (lMediaHash !== undefined && lMediaHash !== rD && (mediaBaseHash === undefined || lMediaHash !== mediaBaseHash) && !localContentUnchanged) mediaConflict = true;
      }

      // --- 冲突：保留手机原版本 + 电脑版本生成冲突副本 ---
      if (metaConflict || contentConflict || mediaConflict) {
        var pcMeta = remoteMetaData ? cloneJson(remoteMetaData) : cloneJson(lMeta);
        if (!remoteMetaData && cMetaCh) pcMeta = cloneJson(cMetaCh.data);
        pcMeta.id = docId;
        var pcContent = fullHtml != null ? fullHtml : (skeletonHtml != null ? skeletonHtml : localDoc.content);
        if (!pcContent && (contentConflict || mediaConflict)) { report.needsResync = true; }
        var conflictReason = (metaConflict && contentConflict) ? 'both_changed' : (contentConflict ? 'content_changed' : (metaConflict ? 'meta_changed' : 'media_changed'));
        var newConflictId = addConflictDoc(st, idx, docId, pcMeta, pcContent, { meta: rM, content: rC, media: rD }, batchId, conflictReason);
        report.conflictDocs.push(newConflictId);
        pushConflict(conflicts, {
          at: Date.now(), key: keyM, type: 'doc_meta', id: docId, reason: conflictReason,
          title: (pcMeta && pcMeta.title) || localDoc.title || '', conflictDocId: newConflictId
        });
        report.conflicts++;
        if (rM !== undefined) newBase[keyM] = rM;
        if (rC !== undefined) newBase[keyC] = rC;
        if (images && rD !== undefined) {
          if (mediaData && mediaData.empty) newBase[keyD] = rD;
          else if (fullHtml != null || (mediaData && mediaData.inline) || (contentData && contentData.full)) newBase[keyD] = rD;
          else if (mediaData && mediaData.mediaKey) pending[docId] = { hash: rD, mediaKey: mediaData.mediaKey, contentHash: rC || '' };
        }
        if (images) {
          delete pending[docId];
          if (rD !== undefined && rD !== bD && fullHtml == null && !(mediaData && mediaData.empty)) {
            report.warnings.push('笔记「' + (localDoc.title || docId) + '」存在冲突，电脑版图片未自动合并到手机原稿，已保留在冲突副本中');
          }
        }
        // 冲突情况下不修改手机原笔记
        return;
      }

      // --- 应用 meta ---
      if (metaNeedsApply) {
        applyDocMetaFields(localDoc, remoteMetaData);
        report.updated++;
      }

      // --- media / content 应用 ---
      var appliedHtml = null;
      var mediaChanged = rD !== undefined && rD !== bD;
      if (rD !== undefined) {
        if (!images) {
          if (mediaChanged || bD === undefined) {
            if (mediaData && mediaData.empty) {
              // 无图片文档：骨架即完整内容，可直接把 media 基线记上；若手机还留着旧图，骨架已确认未改时一并去掉
              delete mediaIndex[docId];
              if (rC === undefined || rC === lContentHash || contentNeedsApply || bC === undefined) newBase[keyD] = rD;
              if (skeletonHtml != null && localContentUnchanged && !contentNeedsApply && localDoc.content !== skeletonHtml) { localDoc.content = skeletonHtml; report.updated++; }
            } else {
              var pm = pending[docId] || {};
              var oldIdx = mediaIndex[docId] || {};
              var newKey = (mediaData && mediaData.mediaKey) ? mediaData.mediaKey : (pm.mediaKey || oldIdx.mediaKey || '');
              var newContentHash = rC || newBase[keyC] || base[keyC] || oldIdx.contentHash || '';
              if (newKey || (mediaData && mediaData.skipped)) {
                mediaIndex[docId] = { hash: rD, mediaKey: newKey || '', contentHash: newContentHash };
              }
              if (newKey) {
                pending[docId] = { hash: rD, mediaKey: newKey, contentHash: newContentHash };
              }
              report.skippedMedia++;
            }
          }
        } else {
          if (mediaChanged || (bD === undefined && bC === undefined && lContentHash === rC && rD !== undefined) || (mediaData && mediaData.refreshed && fullHtml != null)) {
            // bD === undefined 且正文骨架一致（旧版手机升级）时也补一次完整图片；电脑刷新媒体 HTML（修复坏路径）时同样覆盖本地旧图
            if (mediaData && mediaData.empty) {
              newBase[keyD] = rD;
              delete pending[docId];
              delete mediaIndex[docId];
              if (skeletonHtml != null && localContentUnchanged && localDoc.content !== skeletonHtml) { appliedHtml = skeletonHtml; report.mediaApplied++; }
            } else if (fullHtml != null) {
              newBase[keyD] = rD;
              delete pending[docId];
              mediaIndex[docId] = { hash: rD, mediaKey: (mediaData && mediaData.mediaKey) || '', contentHash: rC || newBase[keyC] || '' };
              if (localContentUnchanged) {
                appliedHtml = fullHtml;
                report.mediaApplied++;
              } else {
                // 手机在缺图期间改过正文：不能拿电脑旧正文覆盖手机修改；保留手机正文，仅记录提示
                report.warnings.push('笔记「' + (localDoc.title || docId) + '」在未下载图片期间已在手机上修改，已保留手机正文，未叠加电脑图片');
              }
            } else if (mediaData && mediaData.inline) {
              // 完整 HTML 随 doc_content 一起发送
              newBase[keyD] = rD;
              if (contentNeedsApply && contentData && contentData.full && typeof contentData.html === 'string') appliedHtml = contentData.html;
            } else if (mediaData && mediaData.mediaKey) {
              pending[docId] = { hash: rD, mediaKey: mediaData.mediaKey, contentHash: rC || newBase[keyC] || '' };
              mediaIndex[docId] = { hash: rD, mediaKey: mediaData.mediaKey, contentHash: rC || newBase[keyC] || '' };
              report.skippedMedia++;
            } else if (contentNeedsApply && contentData && contentData.full && typeof contentData.html === 'string') {
              appliedHtml = contentData.html;
              newBase[keyD] = rD;
              delete pending[docId];
            } else if (bD === undefined && mediaChanged) {
              // 无可用完整 HTML：保留待重试
              report.needsResync = true;
            }
          }
        }
      }

      if (contentNeedsApply) {
        var htmlToUse = images
          ? (fullHtml != null ? fullHtml : (contentData && contentData.full ? contentData.html : skeletonHtml))
          : skeletonHtml;
        if (htmlToUse == null) report.needsResync = true;
        else {
          localDoc.content = htmlToUse;
          report.updated++;
          if (images && fullHtml != null) {
            // 已拿到电脑完整 HTML（含图片）：清理旧的待补图片记录，确保媒体索引与最新正文对齐
            delete pending[docId];
            if (extractImgSrcs(localDoc.content).length) {
              var mkNow = (mediaData && mediaData.mediaKey) || (mediaIndex[docId] && mediaIndex[docId].mediaKey) || '';
              mediaIndex[docId] = { hash: rD || '', mediaKey: mkNow, contentHash: newBase[keyC] || rC || hashValue(docSkeleton(localDoc)) };
            } else {
              delete mediaIndex[docId];
            }
          }
        }
      } else if (images && appliedHtml != null) {
        var unchangedForImages = localContentUnchanged || (contentData && contentData.full && lContentHash === hashValue(stripImagesHtml(appliedHtml)));
        if (unchangedForImages) {
          if (localDoc.content !== appliedHtml) {
            localDoc.content = appliedHtml;
            report.updated++;
          }
          delete pending[docId];
        } else {
          report.warnings.push('笔记「' + (localDoc.title || docId) + '」在未下载图片期间已在手机上修改，已保留手机正文，未覆盖图片');
        }
      }
      if (contentNeedsApply && skeletonHtml != null && !remoteSkeletonHasText) {
        report.clearedDocIds.push(docId);
      }
      // 未开启图片时正文骨架已更新：同步刷新待补图片的 contentHash，避免之后开启图片时被误判“跳过图片后已编辑”而丢弃
      if (!images && rD !== undefined && localDoc && !localDoc.deleted) {
        var curSkelHash = hashValue(docSkeleton(localDoc));
        if ((rC === undefined || curSkelHash === rC)) {
          if (pending[docId]) { pending[docId].hash = rD; pending[docId].contentHash = curSkelHash; }
          if (mediaIndex[docId]) { mediaIndex[docId].hash = rD; mediaIndex[docId].contentHash = curSkelHash; }
        }
      }
      // 如果 images=true 且前面用 pendingApply 过，则这里不再重复处理
    });

    /* ---------- 2. 待下载图片（例如上次未勾选图片，这次勾选后补下） ---------- */
    Object.keys(pendingApply).forEach(function (docId) {
      var info = pendingApply[docId];
      var d = idx.docs.get(docId);
      if (!d || d.deleted) { delete pending[docId]; return; }
      if (!pending[docId]) return;
      var curHash = hashValue(docSkeleton(d));
      if (info.contentHash && curHash !== info.contentHash) {
        // 手机在跳过图片后又编辑了正文：保留本地编辑，丢弃这次补图，避免覆盖手机修改
        delete pending[docId];
        report.warnings.push('笔记「' + (d.title || docId) + '」在跳过图片后已编辑，未覆盖其正文');
        return;
      }
      if (typeof info.html === 'string') {
        d.content = restoreAssetHrefs(info.html, d.content);
        var mh = info.hash || pending[docId].hash;
        newBase[entityKey('doc_media', docId)] = mh;
        var pmi = mediaIndex[docId] || {};
        mediaIndex[docId] = { hash: mh, mediaKey: (pending[docId] && pending[docId].mediaKey) || pmi.mediaKey || '', contentHash: (pending[docId] && pending[docId].contentHash) || pmi.contentHash || '' };
        delete pending[docId];
        report.mediaApplied++;
        report.updated++;
      }
    });

    /* ---------- 3. 其他实体 ---------- */
    var handled = {};
    // 项目元数据必须先于里程碑/需求处理：否则新项目会先被里程碑建成「未命名项目」，随后 project_meta 被误判为首次对账冲突
    var entityKeys = Object.keys(changeMap).sort(function (a, b) {
      var ta = changeMap[a].type === 'project_meta' ? 0 : 1;
      var tb = changeMap[b].type === 'project_meta' ? 0 : 1;
      return ta - tb;
    });
    entityKeys.forEach(function (key) {
      var ch = changeMap[key];
      if (ch.type === 'doc_meta' || ch.type === 'doc_content' || ch.type === 'doc_media' || ch.type === 'kb_layout' || kbPreApplied[key]) return;
      handled[key] = true;
      var type = ch.type, id = ch.id;
      var r = manifest[key];
      var b = base[key];
      var loc = getLocalEntity(st, idx, type, id);
      var lhash = loc.exists ? hashValue(loc.value) : undefined;
      if (args.kbRepair && type === 'folder' && loc.exists && ch.data) {
        var folderKbId = String(ch.data.kbId || '');
        if (folderKbId && idx.kbs.has(folderKbId) && String(loc.value.kbId || '') !== folderKbId) {
          loc.value.kbId = folderKbId;
          lhash = hashValue(loc.value);
          report.repaired++;
        }
      }

      // 联系人以电脑端为唯一权威（PC→手机单向）：不参与三方合并，也不产生冲突归档；
      // 手机端本地旧的姓名/部门/备注/备注等字段一律按电脑端覆盖，电脑端删掉的联系人同步删除。
      if (type === 'contact') {
        if (r === undefined) {
          if (loc.exists) {
            pushTrash(trash, key, type, id, loc.value);
            deleteLocalEntity(st, idx, type, id);
            report.deletedApplied++;
            report.archived++;
          }
          delete newBase[key];
          return;
        }
        if (ch.data === undefined) {
          if (lhash !== r) report.needsResync = true;
          return;
        }
        if (lhash !== r) {
          applyRemoteEntity(st, idx, type, id, ch.data);
          if (loc.exists) report.updated++; else report.added++;
        }
        newBase[key] = r;
        return;
      }
      if (r === undefined) {
        // 远端没有这个实体（可能已被删除/未包含），交给删除逻辑；避免把新数据写回
        return;
      }
      // 旧版首次对账把项目元数据误归档后，本地只剩「未命名项目」占位：直接用远端完整项目信息覆盖修复
      if (type === 'project_meta' && loc.exists && isProjectPlaceholder(loc.value) && ch.data && lhash !== r) {
        applyRemoteEntity(st, idx, type, id, ch.data);
        newBase[key] = r;
        report.updated++;
        return;
      }
      if (!loc.exists) {
        if (b === undefined) {
          if (ch.data === undefined) { report.needsResync = true; return; }
          if (type === 'requirement') {
            // 旧手机库给版本项目重建过另一套需求 ID：同项目同标题的旧副本直接让位给电脑需求，避免 22 条变 44 条
            var rsp = id.indexOf(':');
            var rpid = rsp >= 0 ? id.slice(0, rsp) : id;
            var rrid = rsp >= 0 ? id.slice(rsp + 1) : id;
            var rproj = idx.projects.get(rpid);
            if (rproj && removeLegacyRequirementCopies(rproj, idx, rpid, rrid, ch.data, manifest) > 0) report.repaired++;
          }
          applyRemoteEntity(st, idx, type, id, ch.data);
          newBase[key] = r;
          report.added++;
        } else if (r === b) {
          // 手机删过、电脑未改：保留手机删除
        } else {
          // 手机删过、电脑又改：电脑版本进冲突归档
          pushConflict(conflicts, { at: Date.now(), key: key, type: type, id: id, reason: 'phone_deleted_pc_changed', remote: cloneJson(ch.data) });
          report.conflicts++;
          newBase[key] = r;
        }
        return;
      }
      if (b === undefined) {
        if (lhash === r) { newBase[key] = r; return; }
        // 首次对账时若电脑版 updatedAt 更新（例如首次 v2 对账在电脑加完关联文档之后），直接跟电脑对齐，不再把旧手机对象永久冻结
        if (ch.data !== undefined && remoteEntityNewer(loc.value, ch.data)) {
          applyRemoteEntity(st, idx, type, id, ch.data);
          newBase[key] = r;
          report.updated++;
          report.repaired++;
          return;
        }
        // 首次对账/同键不同内容：保留手机版本 + 归档电脑版本；项目关联集合先补齐电脑新增项
        if (type === 'project_meta' && mergeProjectMetaLinks(st, idx, id, ch.data)) {
          report.updated++;
          report.repaired++;
        }
        pushConflict(conflicts, { at: Date.now(), key: key, type: type, id: id, reason: 'bootstrap_diff', remote: cloneJson(ch.data) });
        report.conflicts++;
        newBase[key] = r;
        return;
      }
      if (r === b) {
        // 远端哈希未变但本地被旧版同步留在旧状态：完整快照携带了远端数据且电脑版更新时，一并修复
        if (lhash !== r && ch.data !== undefined) {
          if (remoteEntityNewer(loc.value, ch.data)) {
            applyRemoteEntity(st, idx, type, id, ch.data);
            newBase[key] = r;
            report.updated++;
            report.repaired++;
          } else if (type === 'project_meta' && mergeProjectMetaLinks(st, idx, id, ch.data)) {
            newBase[key] = r;
            report.updated++;
            report.repaired++;
          }
        }
        return;
      }
      if (lhash === b) {
        applyRemoteEntity(st, idx, type, id, ch.data);
        newBase[key] = r;
        report.updated++;
        return;
      }
      if (lhash === r) { newBase[key] = r; return; }
      // 双方都改：电脑版 updatedAt 更新则采用电脑版，否则保留手机 + 归档电脑冲突版本
      if (ch.data !== undefined && remoteEntityNewer(loc.value, ch.data)) {
        applyRemoteEntity(st, idx, type, id, ch.data);
        newBase[key] = r;
        report.updated++;
        report.repaired++;
        return;
      }
      if (type === 'project_meta' && ch.data !== undefined && mergeProjectMetaLinks(st, idx, id, ch.data)) {
        report.updated++;
        report.repaired++;
      }
      pushConflict(conflicts, { at: Date.now(), key: key, type: type, id: id, reason: 'both_changed', remote: cloneJson(ch.data) });
      report.conflicts++;
      newBase[key] = r;
    });

    Object.keys(deletedKeys).forEach(function (key) {
      if (handled[key] || kbPreApplied[key]) return;
      var sp = key.indexOf(':');
      if (sp < 0) return;
      var type = key.slice(0, sp), id = key.slice(sp + 1);
      if (type === 'doc_meta' || type === 'doc_content' || type === 'doc_media') return;
      if (type === 'kb_layout') { handled[key] = true; delete newBase[key]; return; }
      if (type === 'contact') {
        // 电脑端删除/清理掉的联系人：手机端无条件跟随删除
        var cloc = getLocalEntity(st, idx, type, id);
        if (cloc.exists) {
          pushTrash(trash, key, type, id, cloc.value);
          deleteLocalEntity(st, idx, type, id);
          report.deletedApplied++;
          report.archived++;
        }
        delete newBase[key];
        return;
      }
      handled[key] = true;
      var b = base[key];
      var loc = getLocalEntity(st, idx, type, id);
      if (!loc.exists) { delete newBase[key]; return; }
      var lhash = hashValue(loc.value);
      if (b === undefined) { delete newBase[key]; return; } // 本地独有，保留
      if (lhash === b) {
        pushTrash(trash, key, type, id, loc.value);
        deleteLocalEntity(st, idx, type, id);
        delete newBase[key];
        report.deletedApplied++;
        report.archived++;
      } else {
        pushConflict(conflicts, { at: Date.now(), key: key, type: type, id: id, reason: 'pc_deleted_local_changed', local: cloneJson(loc.value) });
        report.conflicts++;
        delete newBase[key];
      }
    });

    // 联系人单向同步兜底：电脑端 manifest 的联系人名单是唯一权威，清掉手机本地任何不在名单里的联系人/幽灵档案
    var remoteContacts = {};
    Object.keys(manifest).forEach(function (k) { if (k.indexOf('contact:') === 0) remoteContacts[k.slice(8)] = 1; });
    Array.from(idx.contacts.keys()).forEach(function (nm) {
      if (remoteContacts[nm]) return;
      var hasLocal = (st.people || []).indexOf(nm) >= 0 || (st.peopleInfo && hasProp(st.peopleInfo, nm));
      if (!hasLocal) { idx.contacts.delete(nm); return; }
      pushTrash(trash, entityKey('contact', nm), 'contact', nm, { name: nm, info: st.peopleInfo && hasProp(st.peopleInfo, nm) ? cloneJson(st.peopleInfo[nm]) : null });
      deleteLocalEntity(st, idx, 'contact', nm);
      report.deletedApplied++;
    });

    // 清理旧手机库里遗留的「同项目同标题、但使用旧 ID」的重复需求副本（仅旧 ID 不在电脑 manifest 时才清）
    var staleReqRemoved = cleanupStaleRequirementCopies(st, idx, manifest);
    if (staleReqRemoved) report.repaired += staleReqRemoved;

    // 电脑端下发的知识库结构：覆盖知识库/文件夹/笔记顺序与归属。
    // 每次都按已保存的结构重新落位，手机端本地移动/排序在下次同步时也会回到电脑端结构。
    var kbLayoutKey = entityKey('kb_layout', 'main');
    var kbLayoutChange = changeMap[kbLayoutKey];
    var kbLayoutHash = manifest[kbLayoutKey];
    var hasRemoteLayoutData = !!(kbLayoutChange && kbLayoutChange.data !== undefined);
    var kbLayoutVal = null;
    if (hasRemoteLayoutData) {
      kbLayoutVal = kbLayoutChange.data;
    } else if (kbLayoutHash === undefined) {
      kbLayoutVal = (sourceState.kbLayout !== undefined ? sourceState.kbLayout : st.kbLayout);
    } else {
      // 本次变更没有携带布局数据时，只有本地布局哈希与 manifest 完全一致才沿用；
      // 否则绝不能把旧布局当成云端最新结构并冒领 base 哈希，需等待 OSS 侧从 kb-meta.json 补齐。
      var localLayoutVal = sourceState.kbLayout !== undefined ? sourceState.kbLayout : st.kbLayout;
      if (localLayoutVal && typeof localLayoutVal === 'object' && hashValue(localLayoutVal) === kbLayoutHash) kbLayoutVal = localLayoutVal;
    }
    if (kbLayoutVal && typeof kbLayoutVal === 'object') {
      st.kbLayout = cloneJson(kbLayoutVal);
      var layoutFixes = applyKbLayout(st, st.kbLayout);
      if (layoutFixes) report.kbLayoutFixed = layoutFixes;
      if (kbLayoutHash !== undefined && (hasRemoteLayoutData || hashValue(kbLayoutVal) === kbLayoutHash)) newBase[kbLayoutKey] = kbLayoutHash;
    } else if (kbLayoutHash !== undefined) {
      report.warnings = report.warnings || [];
      report.warnings.push('知识库目录结构数据待补齐，本次未更新目录结构');
    }

    /* ---------- 4. 首次对账：本地与远端哈希一致的实体补齐基线 ---------- */
    if (fillMatched) {
      Object.keys(manifest).forEach(function (key) {
        if (hasProp(newBase, key)) return;
        var sp = key.indexOf(':');
        if (sp < 0) return;
        var type = key.slice(0, sp), id = key.slice(sp + 1);
        if (type === 'doc_media') return;
        var loc = getLocalEntity(st, idx, type, id);
        if (!loc.exists) return;
        if (hashValue(loc.value) === manifest[key]) newBase[key] = manifest[key];
      });
    }

    // 仍有「未命名项目」占位且基线已对齐远端（说明历史误判归档已丢失）：标记需要重新拉快照修复
    (st.projectsData && st.projectsData.projects || []).forEach(function (p) {
      if (!p || !isProjectPlaceholder(p)) return;
      var pk = entityKey('project_meta', String(p.id));
      if (manifest[pk] && hasProp(base, pk) && base[pk] === manifest[pk]) {
        var lv = getLocalEntity(st, idx, 'project_meta', String(p.id));
        if (lv.exists && hashValue(lv.value) !== manifest[pk]) report.needsResync = true;
      }
    });

    /* ---------- 5. 增量补齐检测：旧版遗留的缺失实体 / 附件内联假差异 ---------- */
    // 旧版手机基线里没有的需求、待办、项目等实体，如果远端 manifest 已有而增量包不会再次下发，
    // 仅靠日常增量永远补不回来；这里检测到缺失就触发一次完整快照对账。
    Object.keys(manifest).forEach(function (key) {
      if (report.needsResync) return;
      if (hasProp(newBase, key) || hasProp(handled, key)) return;
      var sp = key.indexOf(':');
      if (sp < 0) return;
      var type = key.slice(0, sp), id = key.slice(sp + 1);
      if (type === 'doc_media') return;
      var loc = getLocalEntity(st, idx, type, id);
      if (!loc.exists) { report.needsResync = true; report.missingEntities++; }
    });
    // 含附件笔记的本地正文若仍是旧媒体 HTML 内联的 data:application 链接，且哈希与电脑不一致，也需要完整快照做一次修复
    (st.docs || []).forEach(function (d) {
      if (report.needsResync || !d || d.deleted) return;
      var kc = entityKey('doc_content', String(d.id));
      if (!manifest[kc] || hashValue(docSkeleton(d)) === manifest[kc]) return;
      var s = String(d.content || '');
      if (/\b(?:data-href|href)="data:application\//i.test(s)) report.needsResync = true;
    });

    // 统计本次同步实际变化的项目关联集合（docIds/taskIds/eventIds），供同步日志确认修复是否生效
    try {
      var pmBefore = {};
      ((sourceState.projectsData && sourceState.projectsData.projects) || []).forEach(function (p) {
        if (!p) return;
        pmBefore[String(p.id)] = JSON.stringify([p.docIds || [], p.taskIds || [], p.eventIds || []]);
      });
      ((st.projectsData && st.projectsData.projects) || []).forEach(function (p) {
        if (!p) return;
        var sig = JSON.stringify([p.docIds || [], p.taskIds || [], p.eventIds || []]);
        if (pmBefore[String(p.id)] !== undefined && pmBefore[String(p.id)] !== sig) report.projectMetaFixed++;
      });
    } catch (e) { }

    // 清理本轮同步后已解决的旧「电脑冲突版」副本（仅限骨架/图片已对齐且内容高度重合的无图冲突副本）
    try {
      var cleanedConflictIds = cleanupResolvedConflictDocs(st, idx, newBase, manifest, images);
      if (cleanedConflictIds.length) {
        var cleanedMap = {};
        cleanedConflictIds.forEach(function (cid) { cleanedMap[cid] = 1; });
        conflicts = conflicts.filter(function (rec) { return !(rec && rec.conflictDocId && cleanedMap[String(rec.conflictDocId)]); });
        report.conflictDocsCleaned = cleanedConflictIds.length;
        report.repaired += cleanedConflictIds.length;
      }
    } catch (e) { }

    return {
      state: st, base: newBase, pending: pending, mediaIndex: mediaIndex, trash: trash, conflicts: conflicts,
      report: report
    };
  }

  /* ======================= 内部存储 / 配置 ======================= */

  // 桌面 app.js 里的 Store 是顶层 const，不会挂到 window 上，必须按全局词法变量读取
  function getStore() {
    try { if (root.Store) return root.Store; } catch (e) { }
    try { if (typeof Store !== 'undefined' && Store) return Store; } catch (e) { }
    return null;
  }

  function readJsonInternal(key, fallback) {
    try {
      var st = getStore();
      var raw = (st && typeof st.readInternal === 'function') ? st.readInternal(key) : (localStorage.getItem('ym_sync_v2:' + key) || '');
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }

  function defaultsConfig() {
    return {
      mode: 'lan',
      images: false,
      autoPull: true,
      wifiOnly: true,
      lastLanUrl: '',
      oss: { endpoint: '', bucket: '', prefix: 'cloudcat/', syncPrefix: '', accessKeyId: '', accessKeySecret: '' }
    };
  }
  function normalizeConfig(cfg) {
    cfg = cfg || {};
    var oss = Object.assign({ endpoint: '', bucket: '', prefix: 'cloudcat/', syncPrefix: '', accessKeyId: '', accessKeySecret: '' }, cfg.oss || {});
    oss.endpoint = String(oss.endpoint || '').trim();
    oss.bucket = String(oss.bucket || '').trim();
    oss.prefix = String(oss.prefix == null || oss.prefix === '' ? 'cloudcat/' : oss.prefix).trim();
    oss.syncPrefix = String(oss.syncPrefix || '').trim();
    oss.accessKeyId = String(oss.accessKeyId || '').trim();
    oss.accessKeySecret = String(oss.accessKeySecret || '').trim();
    return {
      mode: cfg.mode === 'oss' ? 'oss' : 'lan',
      images: cfg.images === true,
      autoPull: cfg.autoPull !== false,
      wifiOnly: cfg.wifiOnly !== false,
      lastLanUrl: String(cfg.lastLanUrl || ''),
      oss: oss
    };
  }
  function loadConfig() { return normalizeConfig(readJsonInternal(INTERNAL.CONFIG, defaultsConfig())); }
  function saveConfig(cfg) {
    var norm = normalizeConfig(cfg);
    var ok = false;
    var st = getStore();
    if (st && typeof st.writeInternal === 'function') ok = st.writeInternal(INTERNAL.CONFIG, JSON.stringify(norm));
    else { try { localStorage.setItem('ym_sync_v2:' + INTERNAL.CONFIG, JSON.stringify(norm)); ok = true; } catch (e) { } }
    if (!ok) throw new Error('保存同步配置失败');
    return norm;
  }
  function ossReady(cfg) {
    var o = (cfg || loadConfig()).oss || {};
    return !!(o.endpoint && o.bucket && o.accessKeyId && o.accessKeySecret);
  }
  function syncPrefixOf(cfg) {
    var o = (cfg || loadConfig()).oss || {};
    var raw = String(o.syncPrefix || '').trim().replace(/^\/+/, '');
    if (!raw) {
      var p = String(o.prefix || 'cloudcat/').trim() || 'cloudcat/';
      if (p.slice(-1) !== '/') p += '/';
      raw = p + 'sync/v1/';
    }
    if (raw.slice(-1) !== '/') raw += '/';
    return raw;
  }
  function baseKeyForMode(mode) { return mode === 'oss' ? INTERNAL.BASE_OSS : INTERNAL.BASE; }
  function loadBase(mode) { var b = readJsonInternal(baseKeyForMode(mode), {}); return (b && typeof b === 'object' && !Array.isArray(b)) ? b : {}; }
  function loadPending() { var p = readJsonInternal(INTERNAL.PENDING, {}); return (p && typeof p === 'object' && !Array.isArray(p)) ? p : {}; }
  function loadMeta() { return readJsonInternal(INTERNAL.META, { lastSeq: 0, writerEpoch: '', bootstrapDone: false, lastSyncAt: 0, lastMode: '' }); }
  function loadTrash() { return readJsonInternal(INTERNAL.TRASH, []); }
  function loadConflicts() { return readJsonInternal(INTERNAL.CONFLICTS, []); }
  function loadLast() { return readJsonInternal(INTERNAL.LAST, null); }
  function loadMediaIndex() { var m = readJsonInternal(INTERNAL.MEDIA_INDEX, {}); return (m && typeof m === 'object' && !Array.isArray(m)) ? m : {}; }
  function loadLogs() { var a = readJsonInternal(INTERNAL.LOGS, []); return Array.isArray(a) ? a : []; }
  function writeInternalRaw(key, str) {
    var st = getStore();
    if (st && typeof st.writeInternal === 'function') return !!st.writeInternal(key, str);
    try { localStorage.setItem('ym_sync_v2:' + key, str); return true; } catch (e) { return false; }
  }
  function appendSyncLog(entry) {
    try {
      var arr = loadLogs();
      arr.unshift(Object.assign({ at: Date.now() }, entry || {}));
      if (arr.length > 40) arr.length = 40;
      writeInternalRaw(INTERNAL.LOGS, JSON.stringify(arr));
    } catch (e) { }
  }

  function readState() {
    try { if (typeof state !== 'undefined' && state) return state; } catch (e) { }
    try { if (root.state) return root.state; } catch (e) { }
    return null;
  }

  /* ======================= 事务应用 ======================= */

  async function applyMergeResult(result, meta, opts) {
    opts = opts || {};
    if (!result || !result.state) throw new Error('没有可应用的同步结果');
    if (typeof flushEditor === 'function') { try { flushEditor(); } catch (e) { } }
    function stamp() {
      var d = new Date();
      function p(n) { return String(n).padStart(2, '0'); }
      return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
    }
    var backupName = 'pre-sync-' + stamp();
    var baseKey = baseKeyForMode(opts.mode || (meta && meta.lastMode) || 'lan');
    var extra = [
      [baseKey, JSON.stringify(result.base || {})],
      [INTERNAL.META, JSON.stringify(meta || {})],
      [INTERNAL.PENDING, JSON.stringify(result.pending || {})],
      [INTERNAL.TRASH, JSON.stringify(result.trash || [])],
      [INTERNAL.CONFLICTS, JSON.stringify(result.conflicts || [])],
      [INTERNAL.MEDIA_INDEX, JSON.stringify(result.mediaIndex || {})],
      [INTERNAL.LAST, JSON.stringify(Object.assign({ at: Date.now(), mode: (meta && meta.lastMode) || '' }, result.report || {}, { backupName: backupName }))]
    ];
    var applyRes = null;
    var store = getStore();
    if (store && typeof store.applyStateWithInternal === 'function') {
      var allowEmptyDocs = {};
      ((result.report && result.report.clearedDocIds) || []).forEach(function (id) { allowEmptyDocs[String(id)] = 1; });
      applyRes = await store.applyStateWithInternal(result.state, extra, { backupName: backupName, protectNonEmpty: true, allowEmptyDocs: allowEmptyDocs });
    } else if (store && store.mode === 'native') {
      throw new Error('当前版本缺少 Store.applyStateWithInternal，已取消写入以保护本地数据');
    } else {
      // 浏览器预览/调试模式：localStorage 模拟落盘
      try {
        extra.forEach(function (pair) {
          var k = 'ym_sync_v2:' + pair[0];
          if (pair[1] == null) localStorage.removeItem(k); else localStorage.setItem(k, pair[1]);
        });
        localStorage.setItem('cloudcat_notes_v1', JSON.stringify(result.state));
        applyRes = { ok: true, backupPath: '' };
      } catch (e) { applyRes = { ok: false, error: '本地存储写入失败：' + (e && e.message ? e.message : e) }; }
    }
    if (!applyRes || applyRes.ok === false) throw new Error((applyRes && applyRes.error) || '写入手机数据库失败');
    var hook = root.__mSyncApplyExternal || root.__mOnSyncApplied;
    var hookReport = Object.assign({ mode: opts.mode || (meta && meta.lastMode) || '' }, result.report || {}, { backupPath: applyRes.backupPath || '' });
    if (typeof hook === 'function') {
      try {
        var hookRet = hook(result.state, hookReport);
        if (hookRet && typeof hookRet.then === 'function') await hookRet;
      } catch (e) { console.error('[sync] after apply hook failed', e); }
    } else {
      try { state = result.state; } catch (e) { if (root) root.state = result.state; }
    }
    return applyRes;
  }

  /* ======================= 首次同步冲突清理（V4.24.1-mobile.1） ======================= */

  var CLEANUP_DONE_KEY = 'ym_sync_cleanup_v4241';

  function cleanupStamp() {
    var d = new Date();
    function p(n) { return String(n).padStart(2, '0'); }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }
  function cleanupAlreadyDone() {
    try { return localStorage.getItem(CLEANUP_DONE_KEY) === '1'; } catch (e) { return false; }
  }
  function markCleanupDone() {
    try { localStorage.setItem(CLEANUP_DONE_KEY, '1'); } catch (e) { }
  }
  function countConflictDocs(st) {
    var folderIds = {};
    (st && st.folders || []).forEach(function (f) {
      if (f && (f.id === 'sync_conflicts' || f.name === '同步冲突')) folderIds[String(f.id)] = 1;
    });
    return ((st && st.docs) || []).filter(function (d) {
      if (!d || d.deleted) return false;
      if (d.folderId === 'sync_conflicts' || folderIds[String(d.folderId)]) return true;
      return Array.isArray(d.tags) && d.tags.indexOf('同步冲突') >= 0;
    }).length;
  }
  function buildCleanupState(sourceState, conflictsIn, trashIn) {
    var st = cloneState(sourceState);
    var idx = makeIndex(st);
    var conflictsArr = cloneJson(Array.isArray(conflictsIn) ? conflictsIn : []);
    var trashArr = cloneJson(Array.isArray(trashIn) ? trashIn : []);
    var fakeRemoved = 0, strippedDocs = 0, cleanedDocIds = [];
    var kept = [];
    for (var i = 0; i < conflictsArr.length; i++) {
      var rec = conflictsArr[i];
      var didClean = false;
      if (rec && rec.type === 'doc_meta' && rec.conflictDocId && rec.id != null) {
        var origId = String(rec.id), confId = String(rec.conflictDocId);
        var orig = idx.docs.get(origId), conf = idx.docs.get(confId);
        if (orig && conf && (isReadModeArtifactConflict(orig, conf) || docUiArtifactEqual(orig.content, conf.content))) {
          // 保存手机旧正文到内部回收站后再恢复电脑版正文，确保可回退
          pushTrash(trashArr, 'doc_content:' + origId, 'doc_content', origId, orig.content || '');
          var pcConfHtml = stripReadModeAttrs(conf.content || '');
          orig.content = restoreAssetHrefs(pcConfHtml, orig.content || '');
          arrayRemoveByRef(st.docs, conf);
          idx.docs.delete(confId);
          fakeRemoved++;
          cleanedDocIds.push(origId);
          didClean = true;
        }
      }
      if (!didClean) kept.push(rec);
    }
    conflictsArr = kept;
    // 清理所有文档正文里残留的阅读模式标记（新版本已不再写入，这里处理历史数据）
    st.docs.forEach(function (d) {
      if (d && typeof d.content === 'string' && d.content.indexOf('data-m-read-orig') >= 0) {
        d.content = stripReadModeAttrs(d.content);
        strippedDocs++;
      }
    });
    var remainingConflicts = countConflictDocs(st);
    if (remainingConflicts === 0) {
      st.folders = (st.folders || []).filter(function (f) { return !(f && (f.id === 'sync_conflicts' || f.name === '同步冲突')); });
    }
    return {
      state: st, conflicts: conflictsArr, trash: trashArr,
      fakeRemoved: fakeRemoved, strippedDocs: strippedDocs, cleanedDocIds: cleanedDocIds,
      remainingConflictDocs: remainingConflicts,
      changed: fakeRemoved > 0 || strippedDocs > 0
    };
  }
  async function cleanupSyncArtifacts(opts) {
    opts = opts || {};
    if (!opts.force && cleanupAlreadyDone()) return { changed: false, done: true };
    if (!opts.force && isUserEditing()) return { changed: false, skipped: 'editing' };
    // 必须等本地正文补水完成后再克隆 state：否则尚未水合的笔记正文是空串，
    // 清理结果落盘时会把数据库里原本完好的正文覆盖成空（启动清理会误清空全部笔记）。
    await waitLocalHydrated();
    try { if (typeof flushEditor === 'function') flushEditor(); } catch (e) { }
    var st = readState();
    if (!st) return { changed: false, skipped: 'no-state' };
    var res = buildCleanupState(st, loadConflicts(), loadTrash());
    if (!res.changed) {
      markCleanupDone();
      return { changed: false, done: true, remainingConflictDocs: res.remainingConflictDocs };
    }
    var extra = [
      [INTERNAL.CONFLICTS, JSON.stringify(res.conflicts)],
      [INTERNAL.TRASH, JSON.stringify(res.trash)]
    ];
    // 假冲突恢复电脑正文后，基线 meta 对齐到手机当前 meta（正文仍等于电脑），避免下次电脑修改时再次误判为 meta 冲突
    if (res.cleanedDocIds.length) {
      ['lan', 'oss'].forEach(function (mode) {
        var bkey = baseKeyForMode(mode);
        var base = loadBase(mode);
        if (!base || !Object.keys(base).length) return;
        var touched = false;
        res.cleanedDocIds.forEach(function (id) {
          var d = null;
          for (var j = 0; j < res.state.docs.length; j++) {
            if (res.state.docs[j] && String(res.state.docs[j].id) === String(id)) { d = res.state.docs[j]; break; }
          }
          if (!d) return;
          var km = 'doc_meta:' + id, kc = 'doc_content:' + id;
          if (hasProp(base, km)) {
            var mh = hashValue(docMetaValue(d));
            if (base[km] !== mh) { base[km] = mh; touched = true; }
          }
          if (hasProp(base, kc)) {
            var ch = hashValue(docSkeleton(d));
            if (base[kc] !== ch) { base[kc] = ch; touched = true; }
          }
        });
        if (touched) extra.push([bkey, JSON.stringify(base)]);
      });
    }
    var backupName = 'pre-sync-cleanup-' + cleanupStamp();
    var store = getStore();
    var applyRes = null;
    if (store && typeof store.applyStateWithInternal === 'function') {
      applyRes = await store.applyStateWithInternal(res.state, extra, { backupName: backupName, protectNonEmpty: true });
    } else if (store && store.mode === 'native') {
      throw new Error('当前版本缺少 Store.applyStateWithInternal，已取消清理以保护本地数据');
    } else {
      try {
        extra.forEach(function (pair) {
          var k = 'ym_sync_v2:' + pair[0];
          if (pair[1] == null) localStorage.removeItem(k); else localStorage.setItem(k, pair[1]);
        });
        localStorage.setItem('cloudcat_notes_v1', JSON.stringify(res.state));
        applyRes = { ok: true, backupPath: '' };
      } catch (e) {
        applyRes = { ok: false, error: '本地存储写入失败：' + (e && e.message ? e.message : e) };
      }
    }
    if (!applyRes || applyRes.ok === false) throw new Error((applyRes && applyRes.error) || '写入手机数据库失败');
    var report = {
      cleanup: true, cleanedFake: res.fakeRemoved, strippedReadAttrs: res.strippedDocs,
      remainingConflictDocs: res.remainingConflictDocs, backupPath: applyRes.backupPath || ''
    };
    var hook = root.__mSyncApplyExternal || root.__mOnSyncApplied;
    if (typeof hook === 'function') {
      try {
        var hr = hook(res.state, report);
        if (hr && typeof hr.then === 'function') await hr;
      } catch (e) { console.error('[sync] cleanup hook failed', e); }
    } else {
      try { state = res.state; } catch (e) { if (root) root.state = res.state; }
    }
    markCleanupDone();
    return Object.assign({ changed: true, done: true }, report);
  }

  function legacySyncAtForBootstrap(meta, base) {
    if (!meta || meta.bootstrapDone) return 0;
    if (Object.keys(base || {}).length > 0) return 0;
    try {
      var j = JSON.parse(localStorage.getItem('m_last_sync') || 'null');
      return j && j.at ? Number(j.at) : 0;
    } catch (e) { return 0; }
  }

  /* ======================= OSS / 局域网传输 ======================= */

  function hostObj() { return root.AndroidHost || null; }

  function ossParseRaw(raw) {
    raw = String(raw == null ? '' : raw);
    if (raw.indexOf('@@OSS_ERR@@') === 0) {
      var rest = raw.slice('@@OSS_ERR@@'.length);
      var idx = rest.indexOf('@@');
      var code = idx >= 0 ? rest.slice(0, idx) : '0';
      var msg = idx >= 0 ? rest.slice(idx + 2) : rest;
      var err = new Error(msg || ('OSS 返回 ' + code));
      err.ossStatus = Number(code) || 0;
      throw err;
    }
    return raw;
  }

  // 同步桥：仅作非 Android 环境或旧版壳的兜底
  function nativeOssGet(endpoint, bucket, key, ak, sk, timeoutMs) {
    var h = hostObj();
    if (!h || typeof h.ossGet !== 'function') throw new Error('OSS 同步需要在安卓 App 中使用（当前环境不支持原生网络）');
    var raw = '';
    try { raw = String(h.ossGet(endpoint, bucket, key, ak, sk, timeoutMs || 60000) || ''); }
    catch (e) { throw new Error('OSS 请求失败：' + (e && e.message ? e.message : e)); }
    return ossParseRaw(raw);
  }

  // 异步桥：请求在 Android 后台线程执行，JS 主线程不阻塞，拉取期间页面仍可滚动/阅读/编辑
  // 新版原生壳把响应按 ~10 万字符分块回传（__mOssGetChunk），避免大对象一次性转义/跨桥导致 OOM；
  // 旧壳只支持 __mOssGetResult 整串回调，保留兼容。
  var ossGetPending = {}, ossGetSeq = 0;
  function resetOssTimer(id, p) {
    if (p.timer) clearTimeout(p.timer);
    p.timer = setTimeout(function () {
      if (!ossGetPending[id]) return;
      delete ossGetPending[id];
      p.chunks = null;
      try { p.reject(new Error('OSS 请求超时')); } catch (e) { }
    }, p.wait);
  }
  root.__mOssGetResult = function (id, raw) {
    var p = ossGetPending[id];
    if (!p) return;
    delete ossGetPending[id];
    if (p.timer) clearTimeout(p.timer);
    try { p.resolve(ossParseRaw(raw)); } catch (e) { p.reject(e); }
  };
  root.__mOssGetChunk = function (id, chunk, last, err) {
    var p = ossGetPending[id];
    if (!p || !p.chunks) return;
    if (err) {
      delete ossGetPending[id];
      if (p.timer) clearTimeout(p.timer);
      p.chunks = null;
      try { p.reject(new Error(String(err))); } catch (e) { }
      return;
    }
    if (chunk) p.chunks.push(String(chunk));
    if (last) {
      delete ossGetPending[id];
      if (p.timer) clearTimeout(p.timer);
      var parts = p.chunks;
      p.chunks = null;
      var raw = '';
      try { raw = parts.join(''); parts = null; p.resolve(ossParseRaw(raw)); }
      catch (e) { try { p.reject(e); } catch (e2) { } }
    } else {
      resetOssTimer(id, p);
    }
  };
  function nativeOssGetAsync(endpoint, bucket, key, ak, sk, timeoutMs) {
    var h = hostObj();
    if (!h || typeof h.ossGet !== 'function') return Promise.reject(new Error('OSS 同步需要在安卓 App 中使用（当前环境不支持原生网络）'));
    var useChunked = typeof h.ossGetChunkedAsync === 'function';
    if (!useChunked && typeof h.ossGetAsync !== 'function') {
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          try { resolve(nativeOssGet(endpoint, bucket, key, ak, sk, timeoutMs)); } catch (e) { reject(e); }
        }, 0);
      });
    }
    return new Promise(function (resolve, reject) {
      var id = 'og' + (++ossGetSeq) + '_' + Date.now();
      var wait = Math.max(20000, (timeoutMs || 60000) + 15000);
      var p = { resolve: resolve, reject: reject, timer: null, wait: wait, chunks: useChunked ? [] : null };
      ossGetPending[id] = p;
      resetOssTimer(id, p);
      try {
        if (useChunked) h.ossGetChunkedAsync(endpoint, bucket, key, ak, sk, timeoutMs || 60000, id);
        else h.ossGetAsync(endpoint, bucket, key, ak, sk, timeoutMs || 60000, id);
      } catch (e) {
        delete ossGetPending[id];
        if (p.timer) clearTimeout(p.timer);
        reject(new Error('OSS 请求失败：' + (e && e.message ? e.message : e)));
      }
    });
  }
  // 完整快照按手机端 base 与云端 manifest 的差异筛选后再由原生壳回传，只输出真正变化的实体；
  // 避免把 70MB+ 快照整体读进 JS（旧版直接 ossGetJson 会 OOM/卡死）。
  function nativeOssGetSnapshotFilteredAsync(endpoint, bucket, key, ak, sk, timeoutMs, neededKeys) {
    var h = hostObj();
    if (!h || typeof h.ossGetSnapshotFilteredAsync !== 'function') {
      return Promise.reject(new Error('当前 App 版本较旧，无法安全同步云端完整快照，请安装新版 APK 后再试'));
    }
    return new Promise(function (resolve, reject) {
      var id = 'os' + (++ossGetSeq) + '_' + Date.now();
      var wait = Math.max(40000, (timeoutMs || 180000) + 30000);
      var p = { resolve: resolve, reject: reject, timer: null, wait: wait, chunks: [] };
      ossGetPending[id] = p;
      resetOssTimer(id, p);
      try { h.ossGetSnapshotFilteredAsync(endpoint, bucket, key, ak, sk, timeoutMs || 180000, id, JSON.stringify(neededKeys || {})); }
      catch (e) {
        delete ossGetPending[id];
        if (p.timer) clearTimeout(p.timer);
        reject(new Error('OSS 请求失败：' + (e && e.message ? e.message : e)));
      }
    });
  }

  async function ossGetText(cfg, relativeKey, timeoutMs) {
    var o = cfg.oss;
    var fullKey = syncPrefixOf(cfg) + relativeKey;
    return await nativeOssGetAsync(o.endpoint, o.bucket, fullKey, o.accessKeyId, o.accessKeySecret, timeoutMs || 60000);
  }
  async function ossGetJson(cfg, relativeKey, timeoutMs) {
    var text = await ossGetText(cfg, relativeKey, timeoutMs);
    try { return JSON.parse(text); }
    catch (e) { throw new Error('OSS 对象不是有效 JSON（' + relativeKey + '）：' + (e && e.message ? e.message : e)); }
  }

  function nativeLanFetch(method, url, body, timeoutMs) {
    var h = hostObj();
    if (!h || typeof h.lanFetch !== 'function') return null;
    var raw = '';
    try { raw = String(h.lanFetch(method, url, body == null ? '' : String(body), timeoutMs || 45000) || ''); }
    catch (e) { throw new Error('连接电脑失败：' + (e && e.message ? e.message : e)); }
    if (raw.indexOf('@@HTTP_ERR@@') === 0) {
      var rest = raw.slice('@@HTTP_ERR@@'.length);
      var idx = rest.indexOf('@@');
      var code = idx >= 0 ? rest.slice(0, idx) : '0';
      var msg = idx >= 0 ? rest.slice(idx + 2) : rest;
      var err = new Error(msg || ('HTTP ' + code));
      err.httpStatus = Number(code) || 0;
      err.isNetwork = Number(code) === 0;
      throw err;
    }
    return raw;
  }

  async function lanRequest(method, url, body, timeoutMs) {
    var native = nativeLanFetch(method, url, body, timeoutMs);
    if (native !== null) return native;
    var ctrl = null, timer = null;
    try {
      ctrl = new AbortController();
      timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { } }, timeoutMs || 45000);
    } catch (e) { }
    try {
      var res = await fetch(url, { method: method, headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined, body: body == null ? undefined : body, cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
      var text = await res.text();
      if (!res.ok) {
        var msg = text;
        try { var j = JSON.parse(text); if (j && j.error) msg = j.error; } catch (e) { }
        var err = new Error(msg || ('HTTP ' + res.status));
        err.httpStatus = res.status;
        throw err;
      }
      return text;
    } catch (e) {
      if (e && e.name === 'AbortError') { var te = new Error('连接电脑超时'); te.timeout = true; throw te; }
      throw e;
    } finally { if (timer) clearTimeout(timer); }
  }

  function parseLanTarget(raw) {
    var s = String(raw || '').trim();
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    var m = s.match(/^(https?:\/\/[^\/?#]+)([^?#]*)(\?[^#]*)?/i);
    if (!m) return null;
    var base = m[1];
    if (!/:\d+$/.test(base.replace(/^https?:\/\//i, ''))) base += ':8787';
    var token = '';
    var qm = (m[3] || '').match(/[?&]token=([^&]*)/);
    if (qm && qm[1]) { try { token = decodeURIComponent(qm[1]); } catch (e) { token = qm[1]; } }
    return { base: base.replace(/\/+$/, ''), token: token, raw: s };
  }
  function parseScannedQr(text) {
    var raw = String(text || '').trim();
    if (!/^https?:\/\/[^\/\s?#]+(?::\d+)?\/(?:sync|api\/snapshot|api\/data)(?:\?|$)/i.test(raw)) return null;
    if (!/[?&]token=/i.test(raw)) return null;
    return parseLanTarget(raw);
  }

  function friendlyError(err, target, cfg) {
    var addr = target && target.base ? target.base.replace(/^https?:\/\//i, '') : '';
    var myIp = '';
    try { var h = hostObj(); if (h && typeof h.getLocalIpv4 === 'function') myIp = String(h.getLocalIpv4() || ''); } catch (e) { }
    var msg = err && err.message ? String(err.message) : '连接失败';
    if (err && (err.name === 'AbortError' || err.timeout)) return '连接电脑超时' + (addr ? '（' + addr + '）' : '') + '：请确认手机与电脑连接同一 Wi-Fi，电脑端二维码/同步服务仍在运行';
    if (err && err.httpStatus === 403) return '同步码已失效，请在电脑端重新生成二维码';
    if (err && (err.isNetwork || /Failed to fetch|NetworkError|Load failed|ECONNREFUSED|No route|unreachable|timed out|connect failed/i.test(msg))) {
      return '无法连接电脑（' + addr + (myIp ? '，本机 ' + myIp : '') + '）：' + msg + '。请检查：① 手机和电脑连同一个 Wi-Fi；② 电脑端「设置→手机同步」里的二维码/服务仍在显示；③ 路由器未开启设备隔离；④ 若电脑有多个网卡地址，换二维码下方的其他地址试试';
    }
    return msg;
  }

  /* ---------- 局域网同步 ---------- */
  async function fetchLanPlan(target, images, base, meta, onStatus) {
    var pingUrl = target.base + '/api/ping';
    var pingText = await lanRequest('GET', pingUrl, null, 8000);
    var ping = null;
    try { ping = JSON.parse(pingText); } catch (e) { }
    if (!ping || !ping.ok) throw new Error('电脑端返回异常：不是云猫笔记同步服务');
    if (!Array.isArray(ping.syncVersions) || ping.syncVersions.indexOf(2) < 0) {
      throw new Error('电脑端版本过旧（不支持增量同步 v2），请先把电脑端升级到 V4.24.0 或更高');
    }
    var bootstrap = !meta || !meta.bootstrapDone || Object.keys(base || {}).length === 0;
    var st = readState();
    if (!st) throw new Error('手机端数据尚未加载完成');
    var local = null;
    if (bootstrap) {
      if (onStatus) onStatus('首次同步：正在核对本地数据…');
      await new Promise(function (r) { setTimeout(r, 0); });
      local = buildLocalManifest(st);
    }
    var needKbRepair = !meta || !meta.kbSyncV;
    var bodyObj = { protocol: 2, base: bootstrap ? {} : base, local: local, bootstrap: bootstrap, images: images };
    if (needKbRepair) bodyObj.withKbMeta = true;
    var body = JSON.stringify(bodyObj);
    var url = target.base + '/api/v2/plan' + (target.token ? ('?token=' + encodeURIComponent(target.token)) : '');
    if (onStatus) onStatus('正在向电脑请求增量变更…');
    var text = await lanRequest('POST', url, body, 120000);
    var plan = null;
    try { plan = JSON.parse(text); } catch (e) { throw new Error('电脑端增量计划解析失败'); }
    if (!plan || plan.protocol !== 2 || !plan.manifest || !Array.isArray(plan.changes)) throw new Error('电脑端增量计划格式不正确');
    plan.__bootstrap = bootstrap;
    return plan;
  }

  // 合并前先把编辑器里尚未落盘的输入刷回 state，并重新读取当前 state，
  // 避免同步等待网络期间用户刚输入的内容被基于旧快照的合并结果覆盖。
  async function waitLocalHydrated() {
    try {
      if (typeof Store !== 'undefined' && Store && typeof Store.waitHydrated === 'function') await Store.waitHydrated();
    } catch (e) { }
  }

  function captureStateForMerge() {
    try { if (typeof flushEditor === 'function') flushEditor(); } catch (e) { }
    return readState();
  }

  function isUserEditing() {
    try {
      if (typeof mDocOpen !== 'undefined' && mDocOpen) return true;
      if (typeof mDocEditing !== 'undefined' && mDocEditing) return true;
    } catch (e) { }
    return false;
  }

  function isAutoSyncBlocked() {
    if (isUserEditing()) return true;
    try {
      if (typeof mScreen !== 'undefined' && mScreen && mScreen !== 'notes') return true;
    } catch (e) { }
    return false;
  }

  async function syncLAN(target, opts) {
    opts = opts || {};
    if (opts.onStatus) opts.onStatus('正在准备本地数据…');
    await waitLocalHydrated();
    var cfg = loadConfig();
    var images = opts.images != null ? !!opts.images : cfg.images;
    var meta = loadMeta();
    var base = loadBase('lan');
    var pending = loadPending();
    var mediaIndex = loadMediaIndex();
    var bootstrapSince = legacySyncAtForBootstrap(meta, base);
    if (opts.onStatus) opts.onStatus('正在连接电脑…');
    var plan = await fetchLanPlan(target, images, base, meta, opts.onStatus);
    var kbRepairLan = !meta.kbSyncV && !!plan.kbMetaIncluded;
    if (opts.onStatus) opts.onStatus('正在合并增量数据…');
    await new Promise(function (r) { setTimeout(r, 0); });
    var st = captureStateForMerge();
    var res = mergeRemote({
      state: st, base: base, pending: pending, mediaIndex: mediaIndex, manifest: plan.manifest, changes: plan.changes,
      images: images, batchId: plan.batchId || String(Date.now()),
      trash: loadTrash(), conflicts: loadConflicts(), fillMatched: !!plan.__bootstrap,
      bootstrapSince: plan.__bootstrap ? bootstrapSince : 0,
      kbRepair: kbRepairLan,
      mediaHtmlByDoc: {}
    });
    // 首次对账时如发现本地缺失电脑已有笔记，自动补一次 bootstrap 对账
    if (res.report.needsResync && !plan.__bootstrap) {
      if (opts.onStatus) opts.onStatus('检测到本地数据缺失，正在进行补充对账…');
      var targetBase = { base: res.base, meta: Object.assign({}, meta, { bootstrapDone: false }) };
      var plan2 = await fetchLanPlan(target, images, targetBase.base, targetBase.meta, opts.onStatus);
      // plan2 是 bootstrap 模式，但使用刚才合并后的状态
      var res2 = mergeRemote({
        state: res.state, base: res.base, pending: res.pending, mediaIndex: res.mediaIndex, manifest: plan2.manifest, changes: plan2.changes,
        images: images, batchId: plan2.batchId || String(Date.now()),
        trash: res.trash, conflicts: res.conflicts, fillMatched: true,
        bootstrapSince: bootstrapSince, mediaHtmlByDoc: {}
      });
      res = res2;
    }
    var newMeta = Object.assign({}, meta, {
      lastMode: 'lan',
      lastSyncAt: Date.now(),
      bootstrapDone: true,
      kbSyncV: !!(meta.kbSyncV || plan.kbMetaIncluded),
      lastLanUrl: target.base
    });
    // LAN 不使用 seq / writerEpoch（每次按 base 基线对账）；保留原 OSS 游标不动，切换模式不互相污染
    var applyRes = await applyMergeResult(res, newMeta, Object.assign({}, opts, { mode: 'lan' }));
    var report = Object.assign({ mode: 'lan', images: images, at: Date.now(), batchId: plan.batchId, source: opts.source || '', backupPath: applyRes.backupPath || '' }, res.report);
    logSyncReport(report);
    return report;
  }

  /* ---------- OSS 同步 ---------- */
  async function fetchOssMediaForChanges(cfg, changes, images, onStatus) {
    var mediaHtmlByDoc = {};
    if (!images) return mediaHtmlByDoc;
    var list = [];
    changes.forEach(function (c) {
      if (!c || c.type !== 'doc_media' || !c.data) return;
      if (c.data.mediaKey) list.push({ docId: String(c.id), key: c.data.mediaKey });
    });
    // pending 对象里的 mediaKey 也一起预取（由 syncOSS 另行筛选适用项）
    for (var i = 0; i < list.length; i++) {
      if (onStatus) onStatus('正在下载图片数据 ' + (i + 1) + '/' + list.length + '…');
      await new Promise(function (r) { setTimeout(r, 0); });
      var obj = await ossGetJson(cfg, list[i].key, 120000);
      if (obj && typeof obj.html === 'string') mediaHtmlByDoc[list[i].docId] = obj.html;
    }
    return mediaHtmlByDoc;
  }

  async function preparePendingApply(cfg, pending, images, onStatus) {
    var pendingApply = {};
    if (!images) return pendingApply;
    var ids = Object.keys(pending || {});
    if (!ids.length) return pendingApply;
    var st = readState();
    if (!st) return pendingApply;
    var docMap = {};
    (st.docs || []).forEach(function (d) { if (d && d.id != null) docMap[String(d.id)] = d; });
    var count = 0;
    for (var i = 0; i < ids.length; i++) {
      var docId = ids[i];
      var p = pending[docId];
      if (!p || !p.mediaKey) continue;
      var d = docMap[docId];
      if (!d || d.deleted) continue;
      if (p.contentHash && hashValue(docSkeleton(d)) !== p.contentHash) {
        // 本地已修改，无需预取，merge 阶段会丢弃 pending 并提示
        pendingApply[docId] = { html: null, hash: p.hash, contentHash: p.contentHash };
        continue;
      }
      count++;
      if (onStatus) onStatus('正在补下载图片 ' + count + '…');
      await new Promise(function (r) { setTimeout(r, 0); });
      try {
        var obj = await ossGetJson(cfg, p.mediaKey, 120000);
        if (obj && typeof obj.html === 'string') pendingApply[docId] = { html: obj.html, hash: p.hash, contentHash: p.contentHash };
      } catch (e) {
        // 单个图片对象失败不阻塞其他变更；保留 pending 下次再试
      }
    }
    return pendingApply;
  }

  function seedPendingFromMediaIndex(pending, mediaIndex, base) {
    var st = readState();
    if (!st) return;
    var docs = {};
    (st.docs || []).forEach(function (d) { if (d && d.id != null) docs[String(d.id)] = d; });
    Object.keys(mediaIndex || {}).forEach(function (docId) {
      if (pending[docId]) return;
      var mi = mediaIndex[docId];
      if (!mi || !mi.mediaKey) return;
      var d = docs[docId];
      if (!d || d.deleted) return;
      if (extractImgSrcs(d.content).length) return;
      if (mi.contentHash && hashValue(docSkeleton(d)) !== mi.contentHash) return;
      pending[docId] = { hash: mi.hash || base['doc_media:' + docId] || '', mediaKey: mi.mediaKey, contentHash: mi.contentHash || '' };
    });
  }

  async function syncOSS(opts) {
    opts = opts || {};
    await waitLocalHydrated();
    var cfg = loadConfig();
    if (cfg.mode !== 'oss' && !opts.force) throw new Error('当前同步方式不是 OSS，请先在同步中心切换到 OSS');
    if (!ossReady(cfg)) throw new Error('请先填写并保存 OSS 配置（Endpoint / Bucket / AccessKey）');
    var images = opts.images != null ? !!opts.images : cfg.images;
    var onStatus = opts.onStatus || function () { };
    var meta = loadMeta();
    var base = loadBase('oss');
    var pending = loadPending();
    var mediaIndex = loadMediaIndex();
    var ossBootstrapSince = legacySyncAtForBootstrap(meta, base);
    if (!readState()) throw new Error('手机端数据尚未加载完成');
    if (images) seedPendingFromMediaIndex(pending, mediaIndex, base);

    onStatus('正在读取 OSS 同步指针…');
    var cur = await ossGetJson(cfg, 'current.json', 30000);
    if (!cur || cur.protocol !== 2 || !cur.manifest || !cur.writerEpoch || !cur.seq) throw new Error('OSS 上还没有云猫笔记同步数据，请先在电脑端「同步中心 → 上传到 OSS」');
    var remoteEpoch = String(cur.writerEpoch);
    var remoteSeq = Number(cur.seq) || 0;
    var localEpoch = String(meta.writerEpoch || '');
    var localSeq = Number(meta.lastSeq || 0);
    var sameEpoch = localEpoch === remoteEpoch && !!localEpoch;
    var forceSnapshot = !!opts.forceSnapshot;
    var changesAgg = {};
    var targetSeq = remoteSeq;
    var usedSnapshot = false;
    var batchId = 'oss-' + remoteEpoch + '-' + remoteSeq;

    function addChanges(list) {
      if (!Array.isArray(list)) return;
      list.forEach(function (c) {
        if (!c || !c.type || c.id == null) return;
        changesAgg[entityKey(c.type, String(c.id))] = c;
      });
    }

    // 旧版对账可能把手机 project_meta 冻结在旧 docIds 上。完整快照解压后约 70MB，手机上拉取会卡死；
    // 因此修复只从 OSS 拉一个几 KB 的 project-meta.json（六个项目的 project_meta），校验哈希与 manifest 一致后并入本次合并。
    // 知识库设置与归属修复：旧版手机端没有 kb 实体，文档与文件夹会被强制归到「个人」。
    // 电脑端上传时额外写入轻量 kb-meta.json（kb + folder + doc_meta），首次同步按 manifest 校验后只修 kbId。
    var kbRepairOk = !!meta.kbSyncV;
    var kbRepair = false;
    if (!meta.kbSyncV) {
      try {
        var kbMeta = await ossGetJson(cfg, 'kb-meta.json', 30000);
        if (kbMeta && kbMeta.writerEpoch && String(kbMeta.writerEpoch) !== remoteEpoch) kbMeta = null;
        var kbList = (kbMeta && Array.isArray(kbMeta.changes)) ? kbMeta.changes : [];
        var kbTotal = 0, kbMatched = 0;
        Object.keys(cur.manifest || {}).forEach(function (mk) { if (mk.indexOf('kb:') === 0) kbTotal++; });
        kbList.forEach(function (c) {
          if (!c || !c.type || c.id == null || !c.data) return;
          if (c.type !== 'kb' && c.type !== 'doc_meta' && c.type !== 'folder' && c.type !== 'kb_layout') return;
          var kk = entityKey(c.type, String(c.id));
          var rh = cur.manifest ? cur.manifest[kk] : undefined;
          if (!rh || hashValue(c.data) !== rh) return;
          changesAgg[kk] = { type: c.type, id: String(c.id), data: c.data };
          if (c.type === 'kb') kbMatched++;
        });
        if (kbTotal > 0 && kbMatched >= kbTotal) { kbRepairOk = true; kbRepair = true; }
      } catch (kbErr) { kbRepairOk = false; }
    }
    var repairFetchOk = !!meta.projectMetaLinksRepairDone;
    if (!meta.projectMetaLinksRepairDone || !meta.projectMetaRepairDone) {
      repairFetchOk = false;
      try {
        var pmRepair = await ossGetJson(cfg, 'project-meta.json', 30000);
        if (pmRepair && pmRepair.writerEpoch && String(pmRepair.writerEpoch) !== remoteEpoch) pmRepair = null;
        var pmList = (pmRepair && Array.isArray(pmRepair.changes)) ? pmRepair.changes : [];
        var pmMatched = 0;
        pmList.forEach(function (c) {
          if (!c || c.type !== 'project_meta' || c.id == null || !c.data) return;
          var pk = entityKey('project_meta', String(c.id));
          var rh = cur.manifest ? cur.manifest[pk] : undefined;
          if (!rh) return;
          if (hashValue(c.data) !== rh) return;
          if (!changesAgg[pk]) changesAgg[pk] = { type: 'project_meta', id: String(c.id), data: c.data };
          pmMatched++;
        });
        repairFetchOk = pmMatched > 0;
      } catch (repairErr) {
        repairFetchOk = false;
      }
    }

    // 旧版首次对账曾把空正文的错误本地状态写成基线，导致后续增量永远跳过这些笔记。
    // 这里按 OSS 上的轻量正文修复包（分块 ≤ 约 2MB）只补手机端确实为空或缺失的笔记，避免拉 70MB 完整快照卡死。
    var repairDocIds = {};
    var docRepairFetchOk = false;
    var repairIdForMeta = '';
    if (!meta.docRepairDoneV) {
      onStatus('正在检查手机笔记正文完整性…');
      try {
        var drIdx = await ossGetJson(cfg, 'doc-repair/index.json', 30000);
        if (drIdx && drIdx.repairId && drIdx.docs && drIdx.chunks) {
          repairIdForMeta = String(drIdx.repairId);
          if (String(meta.docRepairDoneV || '') === repairIdForMeta) {
            docRepairFetchOk = true;
          } else {
            var stRepair = readState();
            var localDocMap = {};
            ((stRepair && stRepair.docs) || []).forEach(function (d) { if (d && d.id != null) localDocMap[String(d.id)] = d; });
            var neededChunks = {};
            var neededDocIds = {};
            var neededCount = 0;
            Object.keys(drIdx.docs).forEach(function (docId) {
              var info = drIdx.docs[docId] || {};
              var rkC = entityKey('doc_content', docId), rkM = entityKey('doc_meta', docId);
              var rhC = cur.manifest ? cur.manifest[rkC] : undefined;
              if (!rhC || String(info.contentHash || '') !== String(rhC)) return; // 电脑端已更新：交给正常增量包
              if (info.hasText === false) return;
              var rhM = cur.manifest ? cur.manifest[rkM] : undefined;
              if (rhM && info.metaHash && String(info.metaHash) !== String(rhM)) return;
              var ld = localDocMap[docId];
              if (ld && !ld.deleted) {
                if (skeletonHasVisibleContent(ld.content)) return;
                var dbHtml = '';
                try { if (typeof Store !== 'undefined' && Store && typeof Store.readStoredDocContent === 'function') dbHtml = Store.readStoredDocContent(docId) || ''; } catch (e) { }
                if (dbHtml && skeletonHasVisibleContent(dbHtml)) {
                  ld.content = dbHtml;
                  try { if (typeof Store !== 'undefined' && Store && typeof Store.rememberDocContent === 'function') Store.rememberDocContent(docId, dbHtml); } catch (e) { }
                  return;
                }
              } else if (ld && ld.deleted) {
                return;
              }
              neededDocIds[docId] = 1;
              neededChunks[String(info.chunk)] = 1;
              neededCount++;
            });
            if (neededCount === 0) {
              docRepairFetchOk = true;
            } else {
              var chunkIds = Object.keys(neededChunks).sort();
              var gotChunks = 0;
              for (var dci = 0; dci < chunkIds.length; dci++) {
                var cid = chunkIds[dci];
                var cmeta = null;
                for (var cj = 0; cj < drIdx.chunks.length; cj++) { if (String(drIdx.chunks[cj].id) === String(cid)) { cmeta = drIdx.chunks[cj]; break; } }
                if (!cmeta || !cmeta.key) continue;
                onStatus('正在恢复手机缺失的笔记正文 ' + (dci + 1) + '/' + chunkIds.length + '…');
                var chunkObj = null;
                try { chunkObj = await ossGetJson(cfg, cmeta.key, 120000); } catch (chunkErr) { chunkObj = null; }
                if (!chunkObj || String(chunkObj.repairId || '') !== repairIdForMeta || !Array.isArray(chunkObj.changes)) continue;
                chunkObj.changes.forEach(function (c) {
                  if (!c || c.id == null) return;
                  var cid2 = String(c.id);
                  if (!neededDocIds[cid2]) return;
                  var ck = entityKey(c.type, cid2);
                  if (!changesAgg[ck]) changesAgg[ck] = { type: c.type, id: cid2, data: c.data };
                });
                gotChunks++;
              }
              var allHave = true;
              Object.keys(neededDocIds).forEach(function (docId) {
                if (!changesAgg[entityKey('doc_content', docId)] || !changesAgg[entityKey('doc_meta', docId)]) allHave = false;
                else repairDocIds[docId] = 1;
              });
              docRepairFetchOk = allHave && gotChunks === chunkIds.length;
            }
          }
        } else {
          // OSS 上还没有正文修复包：继续正常同步即可，不因它阻塞
          docRepairFetchOk = true;
        }
      } catch (drErr) {
        docRepairFetchOk = false;
      }
    }

    // 决定增量路径：同 epoch 且连续 packs 可走增量；否则用快照
    var packs = Array.isArray(cur.packs) ? cur.packs.slice() : [];
    var packBySeq = {};
    packs.forEach(function (p) { if (p && p.seq != null) packBySeq[Number(p.seq)] = p.key; });
    var contiguous = sameEpoch && !forceSnapshot && remoteSeq >= localSeq;
    if (contiguous && remoteSeq > localSeq) {
      for (var s = localSeq + 1; s <= remoteSeq; s++) { if (!packBySeq[s]) { contiguous = false; break; } }
    }
    // 知识库结构自愈：云端 manifest 里的 kb_layout 与手机当前布局哈希不一致（或基线缺失），
    // 但本次没有增量包携带布局时，从轻量 kb-meta.json 补齐，避免目录层级长期停在旧状态。
    var kbLayoutKeyMain = 'kb_layout:main';
    var manifestLayoutHash = cur.manifest ? cur.manifest[kbLayoutKeyMain] : undefined;
    if (manifestLayoutHash && !changesAgg[kbLayoutKeyMain]) {
      var liveForLayout = readState();
      var liveLayoutHash = (liveForLayout && liveForLayout.kbLayout && typeof liveForLayout.kbLayout === 'object') ? hashValue(liveForLayout.kbLayout) : '';
      if (liveLayoutHash !== manifestLayoutHash || base[kbLayoutKeyMain] !== manifestLayoutHash) {
        try {
          var kbMetaLayout = await ossGetJson(cfg, 'kb-meta.json', 30000);
          if (kbMetaLayout && kbMetaLayout.writerEpoch && String(kbMetaLayout.writerEpoch) !== remoteEpoch) kbMetaLayout = null;
          var kbMetaList = (kbMetaLayout && Array.isArray(kbMetaLayout.changes)) ? kbMetaLayout.changes : [];
          for (var kmi = 0; kmi < kbMetaList.length; kmi++) {
            var kmc = kbMetaList[kmi];
            if (!kmc || kmc.type !== 'kb_layout' || String(kmc.id) !== 'main' || !kmc.data) continue;
            if (hashValue(kmc.data) === manifestLayoutHash) changesAgg[kbLayoutKeyMain] = { type: 'kb_layout', id: 'main', data: kmc.data };
            break;
          }
        } catch (layoutMetaErr) { /* 布局补齐失败不阻塞同步，下次再试 */ }
      }
    }
    if (contiguous && remoteSeq === localSeq) {
      // 无新包；只处理 pending 图片、历史项目元数据修复与基线状态
      var pendingApply0 = await preparePendingApply(cfg, pending, images, onStatus);
      await new Promise(function (r) { setTimeout(r, 0); });
      var stNoop = captureStateForMerge();
      var baseStr0 = JSON.stringify(base), pendStr0 = JSON.stringify(pending);
      var confBefore = loadConflicts(), trashBefore = loadTrash();
      var noopRepairChanges = Object.keys(changesAgg).map(function (k) { return changesAgg[k]; });
      var resNoop = mergeRemote({
        state: stNoop, base: base, pending: pending, mediaIndex: mediaIndex, manifest: cur.manifest, changes: noopRepairChanges, images: images,
        pendingApply: pendingApply0, batchId: batchId, trash: trashBefore, conflicts: confBefore, fillMatched: false, repairDocIds: repairDocIds,
        kbRepair: kbRepair
      });
      if (resNoop.report && resNoop.report.needsResync) {
        resNoop.report.warnings = resNoop.report.warnings || [];
        resNoop.report.warnings.push('部分云端实体缺失；已跳过完整快照重试，避免手机拉取大快照卡死');
      }
      var metaNoop = Object.assign({}, meta, {
        lastMode: 'oss', lastSyncAt: Date.now(), writerEpoch: remoteEpoch, lastSeq: remoteSeq,
        snapshotSeq: cur.snapshot ? cur.snapshot.seq : meta.snapshotSeq,
        projectMetaRepairDone: !!(meta.projectMetaRepairDone || repairFetchOk),
        projectMetaLinksRepairDone: !!(meta.projectMetaLinksRepairDone || repairFetchOk),
        kbSyncV: !!(meta.kbSyncV || kbRepairOk),
        docRepairDoneV: (docRepairFetchOk && repairIdForMeta) ? repairIdForMeta : meta.docRepairDoneV
      });
      var rep0 = resNoop.report || {};
      var anyHtml = Object.keys(pendingApply0).some(function (k) { return pendingApply0[k] && typeof pendingApply0[k].html === 'string'; });
      var changed0 = !!(rep0.added || rep0.updated || rep0.conflicts || rep0.deletedApplied || rep0.mediaApplied || rep0.repaired || rep0.needsResync || rep0.kbLayoutFixed) || anyHtml ||
        JSON.stringify(resNoop.pending) !== pendStr0 || JSON.stringify(resNoop.base) !== baseStr0 ||
        JSON.stringify(resNoop.conflicts) !== JSON.stringify(confBefore) || JSON.stringify(resNoop.trash) !== JSON.stringify(trashBefore);
      if (!changed0) {
        // 没变化时不要替换全局 state，否则编辑前拉取会关闭当前正在看的笔记
        writeInternalRaw(INTERNAL.META, JSON.stringify(metaNoop));
        if (JSON.stringify(resNoop.mediaIndex || {}) !== JSON.stringify(mediaIndex)) writeInternalRaw(INTERNAL.MEDIA_INDEX, JSON.stringify(resNoop.mediaIndex || {}));
        var repNoop = Object.assign({ mode: 'oss', images: images, at: Date.now(), batchId: batchId, source: opts.source || '', unchanged: true, seq: remoteSeq, backupPath: '' }, rep0);
        logSyncReport(repNoop);
        return repNoop;
      }
      var applyNoop = await applyMergeResult(resNoop, metaNoop, Object.assign({}, opts, { mode: 'oss' }));
      var repApplied0 = Object.assign({ mode: 'oss', images: images, at: Date.now(), batchId: batchId, source: opts.source || '', unchanged: true, seq: remoteSeq, backupPath: applyNoop.backupPath || '' }, rep0);
      logSyncReport(repApplied0);
      return repApplied0;
    }

    if (!contiguous) {
      // 快照兜底：同一 epoch 且只是落后太多也走快照；epoch 变化则清空基线按首次对账
      if (!sameEpoch) {
        base = {};
        pending = {};
      }
      var snap = cur.snapshot;
      if (!snap || !snap.key) throw new Error('OSS 同步快照缺失，请在电脑端重新上传一次');
      // 不再把完整快照整包读进 JS：先按手机基线 base 与云端 manifest 的哈希差异算出需要的实体，
      // 由原生壳流式解析 gzip 快照，只回传发生变化的实体（通常几 MB），避免 76MB JSON 造成 Java OOM / JS 卡死。
      var snapManifest = cur.manifest || {};
      var snapNeedKeys = {};
      Object.keys(snapManifest).forEach(function (k) {
        if (base[k] !== snapManifest[k]) snapNeedKeys[k] = 1;
      });
      onStatus('正在读取云端快照中的变更…');
      var snapText = await nativeOssGetSnapshotFilteredAsync(
        cfg.oss.endpoint, cfg.oss.bucket, syncPrefixOf(cfg) + snap.key,
        cfg.oss.accessKeyId, cfg.oss.accessKeySecret, 180000, snapNeedKeys
      );
      var snapChanges = null;
      try { snapChanges = JSON.parse(snapText); } catch (e) { throw new Error('云端快照解析失败：' + (e && e.message ? e.message : e)); }
      snapText = null; snapNeedKeys = null;
      if (!Array.isArray(snapChanges)) throw new Error('云端快照格式异常');
      addChanges(snapChanges);
      snapChanges = null;
      usedSnapshot = true;
      var snapSeq = Number(snap.seq) || 0;
      if (snapSeq < remoteSeq) {
        var missing = false;
        for (var s2 = snapSeq + 1; s2 <= remoteSeq; s2++) { if (!packBySeq[s2]) { missing = true; break; } }
        if (missing) throw new Error('云端快照后的增量包已被清理，请在电脑端「立即上传到 OSS」生成新的完整快照');
        for (var s3 = snapSeq + 1; s3 <= remoteSeq; s3++) {
          onStatus('正在补齐快照后的增量包 ' + (s3 - snapSeq) + '/' + (remoteSeq - snapSeq) + '…');
          var pk = await ossGetJson(cfg, packBySeq[s3], 120000);
          addChanges(pk.changes);
        }
      }
    } else {
      for (var sq = localSeq + 1; sq <= remoteSeq; sq++) {
        onStatus('正在下载增量包 ' + (sq - localSeq) + '/' + (remoteSeq - localSeq) + '…');
        var pack = await ossGetJson(cfg, packBySeq[sq], 120000);
        if (pack.writerEpoch && pack.writerEpoch !== remoteEpoch) throw new Error('OSS 同步写者标识不一致，请重试');
        addChanges(pack.changes);
      }
    }

    var changeList = Object.keys(changesAgg).map(function (k) { return changesAgg[k]; });
    var mediaHtmlByDoc = await fetchOssMediaForChanges(cfg, changeList, images, onStatus);
    var pendingApply = await preparePendingApply(cfg, pending, images, onStatus);
    // 本次 changes 已包含的 doc_media 会随合并写入，不在 pendingApply 重复处理
    Object.keys(mediaHtmlByDoc).forEach(function (docId) { if (pendingApply[docId]) delete pendingApply[docId]; });

    onStatus('正在合并云端变更…');
    await new Promise(function (r) { setTimeout(r, 0); });
    var st = captureStateForMerge();
    var res = mergeRemote({
      state: st, base: base, pending: pending, mediaIndex: mediaIndex, manifest: cur.manifest, changes: changeList,
      images: images, mediaHtmlByDoc: mediaHtmlByDoc, pendingApply: pendingApply, batchId: batchId,
      trash: loadTrash(), conflicts: loadConflicts(), fillMatched: !sameEpoch,
      bootstrapSince: (!sameEpoch && !Object.keys(base).length) ? ossBootstrapSince : 0,
      repairDocIds: repairDocIds,
      kbRepair: kbRepair
    });

    // 同一写者周期内不再自动回退到完整快照：完整快照解压约 70MB，手机端拉取会长时间卡死；
    // 缺失实体先记录警告，必要时由电脑端重新生成小体积增量或等下次首次对账（epoch 变化）处理。
    if (res.report.needsResync) {
      res.report.warnings = res.report.warnings || [];
      res.report.warnings.push('部分云端实体缺失；已跳过完整快照重试，避免手机拉取大快照卡死');
    }

    var newMeta = Object.assign({}, meta, {
      lastMode: 'oss',
      lastSyncAt: Date.now(),
      writerEpoch: remoteEpoch,
      lastSeq: remoteSeq,
      snapshotSeq: cur.snapshot ? Number(cur.snapshot.seq) || 0 : meta.snapshotSeq || 0,
      bootstrapDone: true,
      projectMetaRepairDone: !!(meta.projectMetaRepairDone || repairFetchOk),
      projectMetaLinksRepairDone: !!(meta.projectMetaLinksRepairDone || repairFetchOk),
      kbSyncV: !!(meta.kbSyncV || kbRepairOk),
      docRepairDoneV: (docRepairFetchOk && repairIdForMeta) ? repairIdForMeta : meta.docRepairDoneV
    });
    var applyRes = await applyMergeResult(res, newMeta, Object.assign({}, opts, { mode: 'oss' }));
    var report = Object.assign({ mode: 'oss', images: images, at: Date.now(), batchId: batchId, seq: remoteSeq, source: opts.source || '', usedSnapshot: usedSnapshot, backupPath: applyRes.backupPath || '' }, res.report);
    logSyncReport(report);
    return report;
  }

  async function checkOSS(cfg, targetCfg) {
    cfg = cfg || loadConfig();
    var o = Object.assign({}, cfg.oss || {}, targetCfg || {});
    var probeCfg = Object.assign({}, cfg, { oss: o });
    if (!ossReady(probeCfg)) throw new Error('请先填写 OSS 配置（Endpoint / Bucket / AccessKey）');
    var cur = await ossGetJson(probeCfg, 'current.json', 30000);
    if (!cur || cur.protocol !== 2 || !cur.writerEpoch || !cur.seq) throw new Error('OSS 上没有可用的同步数据，请先在电脑端上传');
    return { ok: true, seq: Number(cur.seq) || 0, writerEpoch: String(cur.writerEpoch), snapshotSeq: cur.snapshot ? Number(cur.snapshot.seq) || 0 : 0, snapshotAt: cur.snapshot ? Number(cur.snapshot.createdAt) || 0 : 0, updatedAt: Number(cur.createdAt) || 0 };
  }

  async function syncCurrent(opts) {
    opts = opts || {};
    var cfg = loadConfig();
    var images = opts.images != null ? !!opts.images : cfg.images;
    if (cfg.mode === 'oss') return await syncOSS(Object.assign({}, opts, { images: images }));
    var url = opts.lanUrl || cfg.lastLanUrl;
    var target = parseLanTarget(url);
    if (!target) throw new Error('请先扫描电脑端二维码，或填写电脑同步地址');
    return await syncLAN(target, Object.assign({}, opts, { images: images }));
  }

  /* ---------- 自动拉取（Wi-Fi / 前台定时） ---------- */
  var autoTimer = null;
  var autoRunning = false;
  function isWifiConnected() {
    try {
      var h = hostObj();
      if (h && typeof h.isWifiConnected === 'function') return !!h.isWifiConnected();
      if (h && typeof h.getLocalIpv4 === 'function') return !!String(h.getLocalIpv4() || '');
      if (root.navigator && root.navigator.onLine === false) return false;
      return true;
    } catch (e) { return false; }
  }
  function startAutoPull(getUiStatus) {
    stopAutoPull();
    var cfg = loadConfig();
    if (!cfg.autoPull) return;
    if (cfg.mode === 'oss' && !ossReady(cfg)) return;
    if (cfg.mode === 'lan' && !cfg.lastLanUrl) return;
    // 仅 Wi-Fi 下自动同步，前台每 5 分钟检查一次；首页下拉/回到前台也会主动触发
    autoTimer = setInterval(function () {
      if (autoRunning) return;
      if (document && document.visibilityState && document.visibilityState !== 'visible') return;
      var c = loadConfig();
      if (!c.autoPull) return;
      if (c.wifiOnly !== false && !isWifiConnected()) return;
      if (isAutoSyncBlocked()) return;
      var target = c.mode === 'lan' ? parseLanTarget(c.lastLanUrl) : null;
      if (c.mode === 'lan' && (!target || !target.base)) return;
      autoRunning = true;
      if (getUiStatus) getUiStatus('正在后台检查' + (c.mode === 'oss' ? ' OSS 增量…' : '电脑增量…'), 'busy');
      var task = c.mode === 'oss' ? syncOSS({ source: 'auto' }) : syncLAN(target, { source: 'auto' });
      task.then(function (rep) {
        if (getUiStatus) getUiStatus('后台同步完成：' + summarizeReport(rep), 'ok');
        autoRunning = false;
      }).catch(function (e) {
        var msg = e && e.message ? e.message : String(e || '同步失败');
        appendSyncLog({ mode: c.mode, status: 'err', summary: '后台同步失败', message: msg, source: 'auto' });
        if (getUiStatus) getUiStatus('后台同步失败：' + msg, 'err');
        autoRunning = false;
      });
    }, 5 * 60 * 1000);
  }
  function stopAutoPull() { if (autoTimer) { clearInterval(autoTimer); autoTimer = null; } }

  function logSyncReport(rep) {
    if (!rep) return;
    appendSyncLog({
      at: rep.at || Date.now(),
      mode: rep.mode || '',
      status: rep.unchanged ? 'unchanged' : 'ok',
      summary: summarizeReport(rep),
      seq: rep.seq || 0,
      added: rep.added || 0,
      updated: rep.updated || 0,
      conflicts: rep.conflicts || 0,
      mediaApplied: rep.mediaApplied || 0,
      skippedMedia: rep.skippedMedia || 0,
      images: rep.images !== false,
      source: rep.source || ''
    });
  }
  function addSyncLog(entry) {
    appendSyncLog(Object.assign({ at: Date.now(), status: 'err' }, entry || {}));
  }

  function summarizeReport(rep) {
    if (!rep) return '';
    if (rep.unchanged) return (rep.mediaApplied ? ('已补下 ' + rep.mediaApplied + ' 篇图片') : '无新变化');
    var parts = [];
    if (rep.added) parts.push('新增 ' + rep.added);
    if (rep.updated) parts.push('更新 ' + rep.updated);
    if (rep.projectMetaFixed) parts.push('项目关联修复 ' + rep.projectMetaFixed);
    if (rep.kbLayoutFixed) parts.push('知识库结构修复 ' + rep.kbLayoutFixed);
    if (rep.conflicts) parts.push('冲突 ' + rep.conflicts + '（已保留手机版并生成电脑冲突版）');
    if (rep.deletedApplied) parts.push('移除/回收 ' + rep.deletedApplied);
    if (rep.skippedMedia) parts.push('跳过图片 ' + rep.skippedMedia + ' 篇');
    if (!parts.length) return '无新变化';
    return parts.join('，');
  }

  /* ---------- 同步诊断导出：只含版本/项目关联/同步元信息，不含 OSS 凭证与笔记正文 ---------- */
  function buildSyncDiagnostic() {
    var cfg = loadConfig();
    var meta = loadMeta();
    var base = loadBase(cfg.mode === 'oss' ? 'oss' : 'lan');
    var conflicts = loadConflicts();
    var logs = loadLogs();
    var st = readState() || {};
    var docs = st.docs || [];
    var docsById = {};
    docs.forEach(function (d) { if (d && d.id != null) docsById[String(d.id)] = d; });
    var projects = ((st.projectsData && st.projectsData.projects) || []).map(function (p) {
      if (!p) return null;
      var pid = String(p.id);
      var pm = cloneJson(p); delete pm.requirements; delete pm.milestones;
      var localHash = hashValue(pm);
      var key = entityKey('project_meta', pid);
      var baseHash = hasProp(base, key) ? base[key] : null;
      var docIds = Array.isArray(p.docIds) ? p.docIds.map(String) : [];
      var missing = docIds.filter(function (id) { return !(docsById[id] && !docsById[id].deleted); });
      var pconf = conflicts.filter(function (c) { return c && c.type === 'project_meta' && String(c.id) === pid; }).map(function (c) {
        return {
          at: c.at || 0,
          reason: c.reason || '',
          remoteName: c.remote && c.remote.name || '',
          remoteUpdatedAt: c.remote && Number(c.remote.updatedAt) || 0,
          remoteDocIdsCount: c.remote && Array.isArray(c.remote.docIds) ? c.remote.docIds.length : null,
          remoteDocIds: c.remote && Array.isArray(c.remote.docIds) ? c.remote.docIds.map(String) : null
        };
      });
      return {
        id: pid, name: p.name || '', updatedAt: Number(p.updatedAt) || 0,
        docIdsCount: docIds.length, docIds: docIds,
        docsFound: docIds.length - missing.length, docsMissing: missing,
        taskIdsCount: Array.isArray(p.taskIds) ? p.taskIds.length : 0,
        eventIdsCount: Array.isArray(p.eventIds) ? p.eventIds.length : 0,
        requirementsCount: Array.isArray(p.requirements) ? p.requirements.length : 0,
        localMetaHash: localHash, baseHash: baseHash, hashMatchesBase: localHash === baseHash,
        conflicts: pconf
      };
    }).filter(Boolean);
    var app = '', web = '';
    try { if (root.AndroidHost && typeof root.AndroidHost.getAppVersionInfo === 'function') app = String(root.AndroidHost.getAppVersionInfo() || ''); } catch (e) { }
    try { if (root.AndroidHost && typeof root.AndroidHost.getWebBundleInfo === 'function') web = String(root.AndroidHost.getWebBundleInfo() || ''); } catch (e) { }
    return {
      schema: 'cloudcat-mobile-sync-diagnostic/1',
      generatedAt: new Date().toISOString(),
      appVersionInfo: app,
      webBundleInfo: web,
      locationHref: String(root.location && root.location.href || ''),
      config: { mode: cfg.mode, images: cfg.images, autoPull: cfg.autoPull, wifiOnly: cfg.wifiOnly, syncPrefix: syncPrefixOf(cfg) },
      meta: {
        lastMode: meta.lastMode || '', lastSeq: Number(meta.lastSeq) || 0, snapshotSeq: Number(meta.snapshotSeq) || 0,
        writerEpoch: meta.writerEpoch || '', bootstrapDone: !!meta.bootstrapDone, lastSyncAt: Number(meta.lastSyncAt) || 0,
        projectMetaRepairDone: !!meta.projectMetaRepairDone, projectMetaLinksRepairDone: !!meta.projectMetaLinksRepairDone,
        lastLanUrl: meta.lastLanUrl || ''
      },
      baseCount: Object.keys(base || {}).length,
      docsCount: docs.length,
      liveDocsCount: docs.filter(function (d) { return d && !d.deleted; }).length,
      conflictsCount: conflicts.length,
      projectMetaConflicts: conflicts.filter(function (c) { return c && c.type === 'project_meta'; }).map(function (c) {
        return { id: c.id || '', reason: c.reason || '', remoteName: c.remote && c.remote.name || '', remoteUpdatedAt: c.remote && Number(c.remote.updatedAt) || 0, remoteDocIdsCount: c.remote && Array.isArray(c.remote.docIds) ? c.remote.docIds.length : null };
      }),
      projects: projects,
      recentLogs: logs.slice(0, 20)
    };
  }

  /* ---------- 供 UI 使用的同步状态摘要 ---------- */
  function statusSummary() {
    var cfg = loadConfig();
    var meta = loadMeta();
    var base = loadBase(cfg.mode === 'oss' ? 'oss' : 'lan');
    var pending = loadPending();
    var last = loadLast();
    return {
      config: cfg,
      ossReady: ossReady(cfg),
      syncPrefix: syncPrefixOf(cfg),
      meta: meta,
      baseCount: Object.keys(base).length,
      pendingCount: Object.keys(pending).length,
      last: last,
      lastLanUrl: cfg.lastLanUrl || meta.lastLanUrl || ''
    };
  }

  root.MobileSyncV2 = {
    INTERNAL: INTERNAL,
    canonicalJson: canonicalJson,
    sha256Hex: sha256Hex,
    hashValue: hashValue,
    stripImagesHtml: stripImagesHtml,
    cloneState: cloneState,
    makeIndex: makeIndex,
    extractLocalEntities: extractLocalEntities,
    buildLocalManifest: buildLocalManifest,
    mergeRemote: mergeRemote,
    applyMergeResult: applyMergeResult,
    cleanupSyncArtifacts: cleanupSyncArtifacts,
    buildCleanupState: buildCleanupState,
    stripReadModeAttrs: stripReadModeAttrs,
    defaultsConfig: defaultsConfig,
    normalizeConfig: normalizeConfig,
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    loadBase: loadBase,
    loadPending: loadPending,
    loadMeta: loadMeta,
    loadTrash: loadTrash,
    loadConflicts: loadConflicts,
    loadLast: loadLast,
    loadMediaIndex: loadMediaIndex,
    loadLogs: loadLogs,
    addSyncLog: addSyncLog,
    buildSyncDiagnostic: buildSyncDiagnostic,
    ossReady: ossReady,
    syncPrefixOf: syncPrefixOf,
    parseLanTarget: parseLanTarget,
    parseScannedQr: parseScannedQr,
    friendlyError: friendlyError,
    syncLAN: syncLAN,
    syncOSS: syncOSS,
    checkOSS: checkOSS,
    syncCurrent: syncCurrent,
    summarizeReport: summarizeReport,
    statusSummary: statusSummary,
    startAutoPull: startAutoPull,
    stopAutoPull: stopAutoPull,
    isWifiConnected: isWifiConnected,
    isUserEditing: isUserEditing,
    isAutoSyncBlocked: isAutoSyncBlocked
  };
})(typeof window !== 'undefined' ? window : globalThis);