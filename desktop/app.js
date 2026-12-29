/* =========================================================
   云猫笔记  ——  单文件、零依赖、数据全在本地
   ========================================================= */

/* ---------------- 基础工具 ---------------- */
const APP_VERSION = 'v1.3.0';
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const uid = (p = 'd') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmtTime = ts => {
  const d = new Date(ts), n = new Date();
  const p = x => String(x).padStart(2, '0');
  const sameDay = d.toDateString() === n.toDateString();
  if (sameDay) return `今天 ${p(d.getHours())}:${p(d.getMinutes())}`;
  if (d.getFullYear() === n.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};
const fmtSize = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
const debounce = (fn, wait = 400) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), wait); }; };

function toast(msg, ms = 1900) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), ms);
}

/* ---------------- 弹层 ---------------- */
let qrSyncActive = false;
function stopQrSyncServer() {
  qrSyncActive = false;
  if (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) {
    try { window.__TAURI__.core.invoke('stop_qr_sync').catch(() => { }); } catch (e) { }
  }
}
function closeModal() {
  // 注意：关闭设置弹窗不能停止局域网同步服务，否则用户关掉设置后手机扫码/同步会立刻断连。
  // 同步服务只在用户点「停止同步」或重新生成二维码（替换旧服务）时停止。
  $('#modalMask').classList.remove('show');
  $('#modal').innerHTML = '';
}
function openModal(html, mount, opts = {}) {
  const mask = $('#modalMask'), box = $('#modal');
  box.className = 'modal' + (opts.wide ? ' wide' : '') + (opts.cls ? ' ' + opts.cls : '');
  box.innerHTML = html;
  mask.classList.add('show');
  if (mount) mount(box);
  // 主动把键盘焦点交给弹窗里的第一个输入框。
  // WKWebView 从 contenteditable 切到弹窗 input 时焦点常常不转移，表现为「点输入框没反应、打不了字」。
  setTimeout(() => {
    const ed = document.activeElement;
    if (ed && ed.closest && ed.closest('#editor')) ed.blur();
    const first = box.querySelector('input:not([type=checkbox]):not([type=radio]):not([readonly]):not([data-no-autofocus]),textarea');
    if (first && !box.contains(document.activeElement)) { try { first.focus(); } catch (e) { } }
  }, 50);
  return box;
}
function askText({ title, desc = '', value = '', placeholder = '', ok = '确定', danger = false }) {
  return new Promise(resolve => {
    const box = openModal(`
      <h3>${esc(title)}</h3>
      ${desc ? `<p>${desc}</p>` : ''}
      <input type="text" id="mInput" value="${esc(value)}" placeholder="${esc(placeholder)}" spellcheck="false">
      <div class="modal-acts">
        <button class="mbtn" data-cancel>取消</button>
        <button class="mbtn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button>
      </div>`, b => {
      const inp = $('#mInput', b);
      // WKWebView 下首次 focus 可能不生效，多试一次
      const focusInp = () => { try { inp.focus(); inp.select(); } catch (e) { } };
      setTimeout(focusInp, 30);
      setTimeout(() => { if (document.activeElement !== inp) focusInp(); }, 160);
      const done = v => { closeModal(); resolve(v); };
      $('[data-ok]', b).onclick = () => done(inp.value.trim() || null);
      $('[data-cancel]', b).onclick = () => done(null);
      inp.onkeydown = e => {
        if (e.key === 'Enter') { e.preventDefault(); done(inp.value.trim() || null); }
        if (e.key === 'Escape') done(null);
      };
    });
    $('#modalMask').onclick = e => { if (e.target.id === 'modalMask') { closeModal(); resolve(null); } };
    return box;
  });
}
function confirmBox({ title, desc = '', ok = '确定', danger = true }) {
  return new Promise(resolve => {
    openModal(`
      <h3>${esc(title)}</h3>
      ${desc ? `<p>${desc}</p>` : ''}
      <div class="modal-acts">
        <button class="mbtn" data-cancel>取消</button>
        <button class="mbtn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button>
      </div>`, b => {
      const done = v => { closeModal(); resolve(v); };
      $('[data-ok]', b).onclick = () => done(true);
      $('[data-cancel]', b).onclick = () => done(false);
    });
    $('#modalMask').onclick = e => { if (e.target.id === 'modalMask') { closeModal(); resolve(false); } };
  });
}
function folderDescendantIds(fid) {
  const out = new Set([String(fid)]);
  let grew = true, guard = 0;
  while (grew && guard++ < 24) {
    grew = false;
    state.folders.forEach(f => {
      const p = f.parentId || null;
      if (p && out.has(String(p)) && !out.has(String(f.id))) { out.add(String(f.id)); grew = true; }
    });
  }
  return out;
}
function pickFolder(currentId, opts) {
  opts = opts || {};
  const cur = currentId || null;
  const curKb = opts.kbId || (state.activeKbId || 'kb_personal');
  const exclude = opts.excludeId ? folderDescendantIds(opts.excludeId) : null;
  const rootLabel = opts.rootLabel || '未分组';
  return new Promise(resolve => {
    // 目标从「文件夹」扩展为「知识库 + 文件夹」：按知识库分组，组内根目录 + 该库文件夹树
    const buildOpts = (kbId, parentId, depth, guard) => {
      if (guard > 12) return '';
      let out = '';
      childFolders(parentId, kbId).forEach(f => {
        const blocked = !!(exclude && exclude.has(String(f.id)));
        const isCur = !blocked && curKb === kbId && cur === f.id;
        out += `<div data-fid="${f.id}" data-kbid="${esc(kbId)}" class="${isCur ? 'on' : ''}${blocked ? ' disabled' : ''}"${blocked ? ' aria-disabled="true"' : ''} style="padding-left:${26 + depth * 16}px">` +
          `<span class="fp-ic">${ICON.folder}</span><span class="fp-name">${esc(f.name)}</span>` +
          (blocked ? '<span class="fp-tip">不可移入</span>' : (isCur ? '<span class="fp-tip">当前</span>' : '')) + '</div>';
        out += buildOpts(kbId, f.id, depth + 1, guard + 1);
      });
      return out;
    };
    const kbs = (state.kbs || []).length ? state.kbs : [{ id: 'kb_personal', name: '个人', desc: '', preset: true }];
    let optsHTML = '';
    kbs.forEach(kb => {
      const rootCur = !exclude && curKb === kb.id && !cur;
      const n = docsLive().filter(d => (d.kbId || 'kb_personal') === kb.id).length;
      optsHTML += `<section class="fp-kb-hd"><span class="kb-ico s22">${ICON.book}</span><span class="fp-kb-name">${esc(kb.name)}</span><span class="fp-kb-cnt">${n} 篇</span></section>`;
      optsHTML += `<div data-fid="" data-kbid="${esc(kb.id)}" class="${rootCur ? 'on' : ''}${exclude ? ' fp-root' : ''}" style="padding-left:26px"><span class="fp-ic">${opts.rootFolder ? ICON.folder : ICON.doc}</span><span class="fp-name">${esc(rootLabel)}</span>${rootCur ? '<span class="fp-tip">当前</span>' : ''}</div>`;
      optsHTML += buildOpts(kb.id, null, 0, 0);
    });
    openModal(`
      <h3>${esc(opts.title || '移动到')}</h3>
      <p>${esc(opts.desc || (exclude ? '选择目标知识库与文件夹（不能移入自身或其子文件夹）' : '选择目标知识库与文件夹'))}</p>
      <div class="folder-pick" role="listbox" aria-label="目标知识库与文件夹">${optsHTML}</div>
      <div class="modal-acts"><button class="mbtn" data-cancel>取消</button></div>`, b => {
      $$('.folder-pick div[data-fid]', b).forEach(d => d.onclick = () => {
        if (d.classList.contains('disabled')) { toast(exclude && d.dataset.fid === String(opts.excludeId) ? '不能把文件夹移入自身' : '不能把文件夹移入自己的子文件夹'); return; }
        const res = { kbId: d.dataset.kbid || 'kb_personal', folderId: d.dataset.fid || null };
        closeModal(); resolve(res);
      });
      $('[data-cancel]', b).onclick = () => { closeModal(); resolve(undefined); };
    });
    $('#modalMask').onclick = e => { if (e.target.id === 'modalMask') { closeModal(); resolve(undefined); } };
  });
}
function moveFolderTo(fid, parentId, kbId) {
  const f = folderById(fid);
  if (!f) return false;
  const oldKb = f.kbId || 'kb_personal';
  let targetKb = kbId || oldKb;
  if (!kbById(targetKb)) targetKb = 'kb_personal';
  let target = parentId || null;
  if (target) {
    const tf = folderById(target);
    if (!tf || (tf.kbId || 'kb_personal') !== targetKb) { toast('目标文件夹不存在'); return false; }
  }
  if (target && targetKb === oldKb && folderDescendantIds(fid).has(String(target))) {
    toast(String(target) === String(fid) ? '不能把文件夹移入自身' : '不能把文件夹移入自己的子文件夹');
    return false;
  }
  if (targetKb === oldKb && (f.parentId || null) === target) {
    toast('文件夹已在目标目录');
    return false;
  }
  const movedIds = folderDescendantIds(fid);
  const crossKb = targetKb !== oldKb;
  f.kbId = targetKb;
  f.parentId = target;
  if (crossKb) {
    // 文件夹移动到其他知识库：所有子文件夹与其中文档同步归属，层级不变
    state.folders.forEach(x => { if (movedIds.has(String(x.id))) x.kbId = targetKb; });
    state.docs.forEach(d => { if (d.folderId && movedIds.has(String(d.folderId))) d.kbId = targetKb; });
    const act = getDoc(activeDocId);
    if (act && !act.deleted && movedIds.has(String(act.folderId)) && !state.kbScopeAll) {
      state.activeKbId = targetKb; state.view = 'all'; state.tagFilter = '';
    }
  }
  if (target) state.openFolders[target] = true;
  // 移入新父级后默认排在目标同级文件夹的最后，保证侧栏与同步布局顺序直观可控
  const fromIdx = state.folders.findIndex(x => String(x.id) === String(fid));
  if (fromIdx >= 0) {
    const moved = state.folders.splice(fromIdx, 1)[0];
    let lastSib = -1;
    state.folders.forEach((x, i) => {
      if ((x.parentId || null) === (target || null) && (x.kbId || 'kb_personal') === targetKb) lastSib = i;
    });
    state.folders.splice(lastSib + 1, 0, moved);
  }
  persist();
  renderSidebar();
  renderCrumbs();
  const tk = kbById(targetKb);
  toast(crossKb
    ? '已移动到「' + (tk ? tk.name : '知识库') + ' / ' + (target ? folderName(target) : '根目录') + '」'
    : '已移动到「' + (target ? folderName(target) : '知识库根目录') + '」');
  return true;
}
/* 同级文件夹拖拽排序：把 fid 插到同级目标 targetFid 的前/后，层级与知识库保持不变 */
function reorderFolderRelative(fid, targetFid, before) {
  if (!fid || !targetFid || String(fid) === String(targetFid)) return false;
  const f = folderById(fid), target = folderById(targetFid);
  if (!f || !target) return false;
  if ((f.kbId || 'kb_personal') !== (target.kbId || 'kb_personal')) return false;
  if ((f.parentId || null) !== (target.parentId || null)) return false;
  if (folderDescendantIds(fid).has(String(targetFid))) return false;
  const from = state.folders.findIndex(x => String(x.id) === String(fid));
  if (from < 0) return false;
  const moved = state.folders.splice(from, 1)[0];
  let ti = state.folders.findIndex(x => String(x.id) === String(targetFid));
  if (ti < 0) { state.folders.splice(from, 0, moved); return false; }
  if (!before) ti += 1;
  state.folders.splice(ti, 0, moved);
  return true;
}
function moveFolderSibling(fid, dir) {
  const f = folderById(fid);
  if (!f) return false;
  const sibs = childFolders(f.parentId || null, f.kbId || 'kb_personal');
  const idx = sibs.findIndex(x => String(x.id) === String(fid));
  const other = sibs[idx + dir];
  if (!other) return false;
  if (!reorderFolderRelative(fid, other.id, dir < 0)) return false;
  persist(); renderSidebar(); renderCrumbs();
  toast(dir < 0 ? '已上移文件夹' : '已下移文件夹');
  return true;
}
/* ---------------- 数据存储 ---------------- */
const KEY = 'cloudcat_notes_v1';
let state = null;
let activeDocId = null;

/* ---------------- 示例数据（开源版内置虚构示例，可在设置中关闭/删除） ---------------- */
const SAMPLE_CATALOG = {
  docIds: ['d_welcome', 'd_editor', 'd_mind', 'd_read'],
  folderIds: ['f_work', 'f_note'],
  memoIds: ['sample_memo_1', 'sample_memo_2', 'sample_memo_3', 'sample_memo_4'],
  taskIds: ['sample_task_1', 'sample_task_2', 'sample_task_3', 'sample_task_4', 'sample_task_5', 'sample_task_6'],
  listIds: ['sample_list_work', 'sample_list_life'],
  eventIds: ['sample_event_1', 'sample_event_2', 'sample_event_3', 'sample_event_4'],
  contactIds: ['sample_c1', 'sample_c2', 'sample_c3', 'sample_c4', 'sample_c5', 'sample_c6'],
  contactNoteIds: ['sample_cn1', 'sample_cn2'],
  projectIds: ['sample_project_1', 'sample_project_2'],
  contactNames: ['林知夏', '周予安', '陈一诺', '苏明远', '顾清和', '沈知夏']
};
function samplePad2(n) { return String(n).padStart(2, '0'); }
function sampleDateDay(offset) {
  const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + (offset || 0));
  return d.getFullYear() + '-' + samplePad2(d.getMonth() + 1) + '-' + samplePad2(d.getDate());
}
function sampleDateTime(offset, h, m) {
  const d = new Date(); d.setHours(h || 0, m || 0, 0, 0); d.setDate(d.getDate() + (offset || 0));
  return d.getFullYear() + '-' + samplePad2(d.getMonth() + 1) + '-' + samplePad2(d.getDate()) + 'T' + samplePad2(h || 0) + ':' + samplePad2(m || 0) + ':00';
}
function sampleIsoTime(deltaMin) { return new Date(Date.now() + (deltaMin || 0) * 60000).toISOString(); }

function sampleDocsBundle(now) {
  const f1 = { id: 'f_work', name: '入门指南', parentId: null, open: true };
  const f2 = { id: 'f_note', name: '示例资料', parentId: null, open: false };
  const docs = [
    {
      id: 'd_welcome', title: '欢迎使用 · 云猫笔记', folderId: 'f_work', star: true,
      created: now - 86400000 * 2, updated: now,
      content: `
<p>在这里写下想法、整理资料，或记录下一次会议。笔记会<strong>自动保存在本机</strong>，离线也能继续编辑。</p>
<div class="callout tip" data-callout="tip"><span class="c-emoji" contenteditable="false">💡</span><div class="c-body" contenteditable="true">当前欢迎笔记、待办、日程、联系人和项目均为<strong>虚构示例</strong>，仅用于介绍功能。可在「设置 → 示例数据」关闭或一键删除，不会影响你创建的内容。</div></div>
<div class="callout tip" data-callout="tip"><span class="c-emoji" contenteditable="false">💡</span><div class="c-body" contenteditable="true">在空行输入 <code class="inline">/</code> 插入表格、图片和待办，输入 <code class="inline">@</code> 提及联系人、笔记或日程。<br>按 <code class="inline">⌘ N</code> 新建笔记，按 <code class="inline">⌘ F</code> 在当前笔记中查找。</div></div>
<h2>试试常用的内容块</h2>
<h3>1. 折叠块</h3>
<details class="fold" open=""><summary contenteditable="true">会议记录 · 点击展开或收起</summary><div class="fold-body" contenteditable="true"><p>把讨论过程收进折叠块，正文只保留结论和下一步安排。</p><p>点击这段文字，就可以直接编辑。</p></div></details>
<h3>2. 表格</h3>
<div class="blk table-blk" contenteditable="false"><div class="tbl-tools" contenteditable="false"><button data-tbl="row">＋行</button><button data-tbl="col">＋列</button><button data-tbl="delrow">－行</button><button data-tbl="delcol">－列</button><button class="del" data-tbl="del">删除</button></div><div class="tbl-scroll"><table><tbody><tr><th>能力</th><th>是否支持</th><th>说明</th></tr><tr><td>离线编辑</td><td>✅</td><td>无需联网，数据留在本机</td></tr><tr><td>Markdown 快捷输入</td><td>✅</td><td>行首符号自动转换</td></tr><tr><td>导出 Markdown</td><td>✅</td><td>顶栏「更多」菜单</td></tr></tbody></table></div></div>
<h3>3. 日期与人员控件</h3>
<p>正文输入 <code class="inline">@</code> 唤起人员选择器；斜杠面板选「日期」或输入 <code class="inline">/rq</code> 插入日期。两类控件点一下都能重新选择。</p>
<p>示例：<span class="cc-chip cc-date" contenteditable="false" data-date="2026-12-11"><span class="cc-ico"><svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.2v3.4M16 3.2v3.4"/></svg></span><span class="cc-txt">2026年12月11日</span></span> 由 <span class="cc-chip cc-person" contenteditable="false" data-person="林知夏"><span class="cc-avatar" style="--c:hsl(210,56%,46%)">林</span>林知夏</span> 负责。</p>
<h3>4. 数据表（字段化记录）</h3>
<p>每一列都有固定类型：文本、数字、单选、状态、日期、人员、复选框、链接……点列头 ▾ 可改类型、排序、筛选，工具栏可切到看板视图，还能搜索记录。</p>
<div class="blk db-blk" contenteditable="false" data-db='{"title":"本周任务","fields":[{"id":"f1","name":"任务","type":"text","options":[]},{"id":"f2","name":"状态","type":"status","options":[{"label":"待办","color":"#8a94a6"},{"label":"进行中","color":"#3370ff"},{"label":"完成","color":"#00b96b"}]},{"id":"f3","name":"负责人","type":"person","options":[]},{"id":"f4","name":"截止","type":"date","options":[]}],"rows":[{"id":"r1","cells":{"f1":"整理会议纪要","f2":"进行中","f3":"林知夏","f4":"2026-12-12"}},{"id":"r2","cells":{"f1":"收集反馈","f2":"待办","f3":"周予安","f4":""}}],"view":{"mode":"table","search":"","sort":null,"filter":null,"boardField":"f2"}}'></div>
<h3>5. 状态与待办</h3>
<p>正文里可以插入状态标签：<span class="status-badge" contenteditable="false" data-status="doing"><span class="status-dot" style="background:#ff8800"></span>进行中</span> ，点一下就能换。</p>
<div class="todo-item"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">试着输入 / 打开插入面板</div></div>
<div class="todo-item"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">新建一篇自己的文档</div></div>
<div class="todo-item done"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">读完这一页</div></div>
<h3>6. 代码块</h3>
<div class="blk code-blk" contenteditable="false" data-lang="javascript"><div class="code-head" contenteditable="false"><select contenteditable="false"><option>javascript</option><option>python</option><option>html</option><option>css</option><option>json</option><option>bash</option><option>sql</option><option>text</option></select><button class="cbtn" data-copy>复制</button></div><pre contenteditable="true"><code>// 在代码块里记录常用片段
const title = '我的第一篇笔记';</code></pre></div>
<hr>
<p style="color:var(--text-3);font-size:13px">提示：顶栏「更多」里可导出当前文档 Markdown，在「设置 → 数据占用」中查看备份选项。</p>
`},
    {
      id: 'd_editor', title: '编辑器能力清单', folderId: 'f_work', star: false,
      created: now - 86400000, updated: now - 3600000,
      content: `
<p>这份清单用于核对实现范围，勾选状态会随编辑实时保存。</p>
<h2>插入面板</h2>
<div class="todo-item done"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">最近使用：折叠块 / 表格 / 数据表</div></div>
<div class="todo-item done"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">正文 T、H1–H6、无序 / 有序列表、待办、链接、代码</div></div>
<div class="todo-item done"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">基础：图片、表格、附件、状态</div></div>
<div class="todo-item done"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">智能专区：本地文本转表格 / 代码块</div></div>
<div class="todo-item done"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">日期与人员：/rq 插日期、输入 @ 唤起人员选择器</div></div>
<div class="todo-item done"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">数据表：字段类型 / 筛选 / 排序 / 表格与看板双视图</div></div>
<div class="todo-item done"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">标签：标题下添加标签，侧栏「标签」按标签索引</div></div>
<h2>其他</h2>
<p>左侧可建多级文件夹、收藏、回收站；顶栏有大纲、历史、收藏和更多操作。</p>
`},
    {
      id: 'd_mind', title: '示例 · 需求池（数据表）', folderId: 'f_work', star: false,
      created: now - 7200000, updated: now - 1800000,
      content: `
<p>这是一张字段化的数据表：每列有类型，支持筛选、排序、搜索，还能切到看板视图按状态分组。</p>
<div class="blk db-blk" contenteditable="false" data-db='{"title":"示例需求池","fields":[{"id":"f1","name":"需求","type":"text","options":[]},{"id":"f2","name":"优先级","type":"select","options":[{"label":"高","color":"#f0544f"},{"label":"中","color":"#ff9f1c"},{"label":"低","color":"#00b96b"}]},{"id":"f3","name":"状态","type":"status","options":[{"label":"待评估","color":"#8a94a6"},{"label":"进行中","color":"#3370ff"},{"label":"已完成","color":"#00b96b"}]},{"id":"f4","name":"负责人","type":"person","options":[]},{"id":"f5","name":"截止","type":"date","options":[]},{"id":"f6","name":"完成","type":"checkbox","options":[]}],"rows":[{"id":"r1","cells":{"f1":"模板中心","f2":"高","f3":"进行中","f4":"林知夏","f5":"2026-12-25","f6":false}},{"id":"r2","cells":{"f1":"全文检索增强","f2":"中","f3":"待评估","f4":"周予安","f5":"","f6":false}},{"id":"r3","cells":{"f1":"移动端适配","f2":"低","f3":"已完成","f4":"林知夏","f5":"2026-12-08","f6":true}}],"view":{"mode":"table","search":"","sort":null,"filter":null,"boardField":"f3"}}'></div>
<h2>用法</h2>
<p>点单元格修改值；点列头 ▾ 改字段类型、按本列排序或筛选；工具栏「看板」按状态把记录分组展示。</p>
`},
    {
      id: 'd_read', title: '示例 · 会议纪要', folderId: 'f_note', star: false,
      created: now - 86400000 * 1, updated: now - 86400000,
      content: `
<h2>会议信息</h2>
<p><strong>主题：</strong>示例项目 · 启动会</p>
<p><strong>参与人：</strong><span class="cc-chip cc-person" contenteditable="false" data-person="林知夏"><span class="cc-avatar" style="--c:hsl(210,56%,46%)">林</span>林知夏</span>、<span class="cc-chip cc-person" contenteditable="false" data-person="周予安"><span class="cc-avatar" style="--c:hsl(150,45%,42%)">周</span>周予安</span>、<span class="cc-chip cc-person" contenteditable="false" data-person="陈一诺"><span class="cc-avatar" style="--c:hsl(28,70%,52%)">陈</span>陈一诺</span></p>
<h2>讨论结论</h2>
<ul><li>先跑通「需求 → 待办 → 日程」的最小闭环。</li><li>每个需求保留产品、研发、测试负责人。</li><li>阶段验收前统一整理项目笔记与里程碑。</li></ul>
<h2>行动项</h2>
<div class="todo-item"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">林知夏：整理需求清单</div></div>
<div class="todo-item"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">周予安：补充技术评估</div></div>
<div class="todo-item done"><span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">陈一诺：确认评审时间</div></div>
`}
  ];
  return { folders: [f1, f2], docs };
}

function sampleMemos(now) {
  const items = [
    { id: 'sample_memo_1', content: '把「小记」当作临时收件箱：先记下来，再慢慢整理成笔记。\n#示例 #记录方法', pinned: true, createdAt: now - 42 * 60 * 1000 },
    { id: 'sample_memo_2', content: '读书卡片可以这样写：\n- 一句话结论\n- 自己的例子\n- 可以立刻用上的一步\n#示例 #读书', pinned: false, createdAt: now - 3 * 3600000 },
    { id: 'sample_memo_3', content: '待办拆小一点更容易开始：\n- [ ] 明确下一步动作\n- [ ] 定一个开始时间\n#示例 #效率', pinned: false, createdAt: now - 26 * 3600000 },
    { id: 'sample_memo_4', content: '今天值得记住的一句话：持续记录，比偶尔写得很长更重要。\n#示例 #灵感', pinned: false, createdAt: now - 2 * 86400000 }
  ];
  return items.map(m => ({ id: m.id, content: m.content, images: [], pinned: !!m.pinned, createdAt: m.createdAt, updatedAt: m.createdAt }));
}

function sampleTodoData(existing) {
  const defaultWs = [{ id: 'ws_work', name: '工作', icon: '💼', order: 0 }, { id: 'ws_life', name: '个人', icon: '🏠', order: 1 }];
  const defaultStages = [
    { id: '', name: '未分组', color: '#c3c9d4', order: -1 },
    { id: 'st_todo', name: '待处理', color: '#8b93a7', order: 0 },
    { id: 'st_doing', name: '进行中', color: '#4772fa', order: 1 },
    { id: 'st_done', name: '已完成', color: '#2db26a', order: 2 }
  ];
  const td = (existing && typeof existing === 'object') ? existing : {};
  td.version = 2;
  td.workspaces = Array.isArray(td.workspaces) && td.workspaces.length ? td.workspaces : defaultWs;
  td.stages = Array.isArray(td.stages) && td.stages.length ? td.stages : defaultStages;
  td.lists = Array.isArray(td.lists) ? td.lists : [];
  td.tasks = Array.isArray(td.tasks) ? td.tasks : [];
  td.trash = Array.isArray(td.trash) ? td.trash : [];
  td.sortMode = td.sortMode || 'manual';
  td.completedOpen = td.completedOpen !== false;
  td.viewMode = td.viewMode || 'list';
  td.collapsed = td.collapsed || {};
  td.sidebarCollapsed = !!td.sidebarCollapsed;
  const wsA = td.workspaces.find(w => w.id === 'ws_work') || td.workspaces[0];
  const wsB = td.workspaces.find(w => w.id === 'ws_life') || td.workspaces[0];
  if (!td.lists.some(l => l.id === 'inbox')) td.lists.push({ id: 'inbox', name: '收集箱', icon: 'inbox', color: '#8b93a7', order: -1, workspaceId: wsA.id });
  if (!td.lists.some(l => l.id === 'sample_list_work')) td.lists.push({ id: 'sample_list_work', name: '示例清单 · 工作', icon: '📋', color: '#3370ff', order: 1, workspaceId: wsA.id });
  if (!td.lists.some(l => l.id === 'sample_list_life')) td.lists.push({ id: 'sample_list_life', name: '示例清单 · 生活', icon: '🌿', color: '#2fa77a', order: 2, workspaceId: wsB.id });
  const created = sampleIsoTime(-360);
  const defs = [
    { id: 'sample_task_1', title: '整理本周会议纪要', notes: '把会议结论整理成三条可执行的行动项。', listId: 'sample_list_work', stageId: 'st_doing', priority: 2, due: sampleDateTime(0, 23, 0), remindOffset: -1, done: false, completedAt: null, createdAt: created, order: 0, tags: ['示例', '工作'], subtasks: [{ id: 'sample_sub_1', title: '补充负责人和截止时间', done: false }] },
    { id: 'sample_task_2', title: '准备项目周会材料', notes: '同步本周进度、风险与下周计划。', listId: 'sample_list_work', stageId: 'st_todo', priority: 3, due: sampleDateTime(1, 10, 0), remindOffset: 30, done: false, completedAt: null, createdAt: created, order: 1, tags: ['示例', '评审'], subtasks: [] },
    { id: 'sample_task_3', title: '预约一次体检', notes: '', listId: 'sample_list_life', stageId: 'st_todo', priority: 1, due: sampleDateTime(2, 19, 0), remindOffset: -1, done: false, completedAt: null, createdAt: created, order: 0, tags: ['示例', '生活'], subtasks: [] },
    { id: 'sample_task_4', title: '整理书桌与文件', notes: '', listId: 'sample_list_life', stageId: 'st_todo', priority: 0, due: sampleDateTime(3, 9, 30), remindOffset: -1, done: false, completedAt: null, createdAt: created, order: 1, tags: ['示例', '生活'], subtasks: [] },
    { id: 'sample_task_5', title: '整理一篇阅读摘录', notes: '', listId: 'sample_list_work', stageId: 'st_done', priority: 1, due: sampleDateTime(-1, 20, 0), remindOffset: -1, done: true, completedAt: sampleDateTime(0, 9, 0), createdAt: created, order: 0, tags: ['示例', '学习'], subtasks: [] },
    { id: 'sample_task_6', title: '梳理团队知识库目录', notes: '先列出常用主题，再决定层级。', listId: 'sample_list_work', stageId: 'st_todo', priority: 2, due: sampleDateTime(4, 18, 0), remindOffset: -1, done: false, completedAt: null, createdAt: created, order: 2, tags: ['示例', '整理'], subtasks: [{ id: 'sample_sub_2', title: '收集现有文档', done: false }, { id: 'sample_sub_3', title: '合并重复主题', done: false }] }
  ];
  defs.forEach(t => { if (!td.tasks.some(x => x.id === t.id)) td.tasks.push(t); });
  return td;
}

function sampleEvents() {
  return [
    { id: 'sample_event_1', title: '示例 · 项目周会', start: sampleDateTime(0, 10, 0), end: sampleDateTime(0, 11, 0), allDay: false, place: '线上会议', note: '同步本周进度与风险。', color: '#3370ff', docIds: ['d_editor'] },
    { id: 'sample_event_2', title: '示例 · 需求评审', start: sampleDateTime(1, 15, 0), end: sampleDateTime(1, 16, 0), allDay: false, place: '会议室 A', note: '评审本轮需求范围与优先级。', color: '#8b5cf6', docIds: ['d_mind'] },
    { id: 'sample_event_3', title: '示例 · 阶段验收', start: sampleDateDay(3) + 'T00:00:00', end: sampleDateDay(3) + 'T23:59:00', allDay: true, place: '', note: '检查里程碑完成情况。', color: '#2fa77a', docIds: [] },
    { id: 'sample_event_4', title: '示例 · 读书分享会', start: sampleDateTime(5, 14, 0), end: sampleDateTime(5, 15, 30), allDay: false, place: '线上会议', note: '', color: '#d97706', docIds: ['d_read'] }
  ];
}

function sampleContactsBundle() {
  const base = new Date().toISOString();
  const contacts = [
    { id: 'sample_c1', name: '林知夏', role: '产品经理', dept: '产品部', company: '示例工作室', phone: '138 0000 0101', email: 'lin.zhixia@example.com', tags: ['产品', '示例'], favorite: true, note: '示例联系人：负责需求梳理与项目进度同步。', createdAt: base, updatedAt: base },
    { id: 'sample_c2', name: '周予安', role: '研发工程师', dept: '研发部', company: '示例工作室', phone: '138 0000 0102', email: 'zhou.yuan@example.com', tags: ['研发', '示例'], favorite: false, note: '示例联系人：负责技术方案与接口联调。', createdAt: base, updatedAt: base },
    { id: 'sample_c3', name: '陈一诺', role: '交互设计师', dept: '设计部', company: '示例工作室', phone: '138 0000 0103', email: 'chen.yinuo@example.com', tags: ['设计', '示例'], favorite: true, note: '示例联系人：负责界面与交互体验。', createdAt: base, updatedAt: base },
    { id: 'sample_c4', name: '苏明远', role: '测试工程师', dept: '质量部', company: '示例工作室', phone: '138 0000 0104', email: 'su.mingyuan@example.com', tags: ['测试', '示例'], favorite: false, note: '', createdAt: base, updatedAt: base },
    { id: 'sample_c5', name: '顾清和', role: '运营经理', dept: '运营部', company: '示例工作室', phone: '138 0000 0105', email: 'gu.qinghe@example.com', tags: ['运营', '示例'], favorite: false, note: '', createdAt: base, updatedAt: base },
    { id: 'sample_c6', name: '沈知夏', role: '项目经理', dept: '项目管理部', company: '示例工作室', phone: '138 0000 0106', email: 'shen.zhixia@example.com', tags: ['项目', '示例'], favorite: false, note: '', createdAt: base, updatedAt: base }
  ];
  const notes = [
    { id: 'sample_cn1', title: '示例 · 项目启动会', segments: [{ type: 'text', text: '和 ' }, { type: 'mention', id: 'sample_c1', name: '林知夏' }, { type: 'text', text: ' 对齐了本轮迭代范围，约定周五前完成需求评审。\n\n下一步：' }, { type: 'mention', id: 'sample_c2', name: '周予安' }, { type: 'text', text: ' 补充技术评估。' }], createdAt: base, updatedAt: base },
    { id: 'sample_cn2', title: '示例 · 评审准备', segments: [{ type: 'text', text: '请 ' }, { type: 'mention', id: 'sample_c3', name: '陈一诺' }, { type: 'text', text: ' 更新交互稿，并请 ' }, { type: 'mention', id: 'sample_c4', name: '苏明远' }, { type: 'text', text: ' 准备验收清单。' }], createdAt: base, updatedAt: base }
  ];
  return { contacts, notes };
}

function sampleProjectsData(now) {
  const d = sampleDateDay;
  const p1 = {
    id: 'sample_project_1', key: 'DEMO-01', name: '示例项目 · 新版工作台上线',
    desc: '演示如何把需求文档、人员、待办与日程节点串成一个轻量项目。',
    color: '#3370ff', status: 'active', health: 'on_track', priority: 'P1', owner: '林知夏',
    startDate: d(-12), endDate: d(18),
    members: [{ name: '林知夏', role: '负责人' }, { name: '周予安', role: '研发' }, { name: '陈一诺', role: '产品' }, { name: '苏明远', role: '测试' }],
    docIds: ['d_welcome', 'd_editor'], taskIds: ['sample_task_1', 'sample_task_2', 'sample_task_6'], eventIds: ['sample_event_1', 'sample_event_2'],
    requirements: [
      { id: 'sample_req_1', title: '项目工作台与项目列表', desc: '支持项目创建、筛选与进度总览。', status: 'released', priority: 'P1', people: ['林知夏', '陈一诺'], mainRoles: { product: '林知夏', dev: '周予安', qa: '苏明远' }, docId: 'd_welcome', link: '', startDate: d(-12), endDate: d(-4), expectedLaunchDate: d(-4), createdAt: now - 86400000 * 12, updatedAt: now - 86400000 * 4 },
      { id: 'sample_req_2', title: '需求管理与里程碑联动', desc: '在项目内维护子需求并关联文档与人员。', status: 'developing', priority: 'P0', people: ['林知夏', '周予安'], mainRoles: { product: '林知夏', dev: '周予安', qa: '苏明远' }, docId: 'd_editor', link: 'https://example.com/prd/req-milestone', startDate: d(-3), endDate: d(6), expectedLaunchDate: d(9), createdAt: now - 86400000 * 3, updatedAt: now },
      { id: 'sample_req_3', title: '日程与待办双向联动', desc: '', status: 'testing', priority: 'P2', people: ['周予安', '苏明远'], mainRoles: { product: '陈一诺', dev: '周予安', qa: '苏明远' }, docId: '', link: 'https://example.com/prd/req-task', startDate: d(-6), endDate: d(2), expectedLaunchDate: d(4), createdAt: now - 86400000 * 6, updatedAt: now }
    ],
    milestones: [
      { id: 'sample_ms_1', title: '立项与范围评审', date: d(-10), done: true },
      { id: 'sample_ms_2', title: '方案与交互定稿', date: d(-3), done: true },
      { id: 'sample_ms_3', title: '开发联调完成', date: d(8), done: false },
      { id: 'sample_ms_4', title: '验收发布', date: d(18), done: false }
    ],
    createdAt: now - 86400000 * 12, updatedAt: now
  };
  const p2 = {
    id: 'sample_project_2', key: 'DEMO-02', name: '示例项目 · 团队知识库整理',
    desc: '演示知识库梳理项目：整理文档目录、收集常见问题并安排分享。',
    color: '#d97706', status: 'active', health: 'at_risk', priority: 'P2', owner: '周予安',
    startDate: d(-20), endDate: d(7),
    members: [{ name: '周予安', role: '负责人' }, { name: '林知夏', role: '项目经理' }, { name: '顾清和', role: '运营' }, { name: '沈知夏', role: '协调' }],
    docIds: ['d_mind', 'd_read'], taskIds: ['sample_task_3', 'sample_task_4', 'sample_task_5'], eventIds: ['sample_event_3', 'sample_event_4'],
    requirements: [
      { id: 'sample_req_4', title: '整理现有文档目录', desc: '合并重复主题，补充缺失的入门说明。', status: 'released', priority: 'P1', people: ['周予安', '顾清和'], mainRoles: { product: '林知夏', dev: '周予安', qa: '苏明远' }, docId: 'd_mind', link: '', startDate: d(-20), endDate: d(-5), expectedLaunchDate: d(-5), createdAt: now - 86400000 * 20, updatedAt: now - 86400000 * 5 },
      { id: 'sample_req_5', title: '分享会与反馈收集', desc: '组织一次读书分享会并收集改进建议。', status: 'planned', priority: 'P2', people: ['顾清和', '沈知夏'], mainRoles: { product: '沈知夏', dev: '', qa: '' }, docId: 'd_read', link: 'https://example.com/prd/knowledge-share', startDate: d(-4), endDate: d(2), expectedLaunchDate: d(3), createdAt: now - 86400000 * 4, updatedAt: now }
    ],
    milestones: [
      { id: 'sample_ms_5', title: '知识库盘点', date: d(-19), done: true },
      { id: 'sample_ms_6', title: '目录方案确认', date: d(-5), done: true },
      { id: 'sample_ms_7', title: '分享会', date: d(2), done: false },
      { id: 'sample_ms_8', title: '反馈汇总', date: d(7), done: false }
    ],
    createdAt: now - 86400000 * 20, updatedAt: now - 3600000
  };
  return { version: 1, projects: [p1, p2], ui: { filter: 'all', search: '', selectedId: 'sample_project_1', tab: 'overview' } };
}

function installSampleData(st) {
  if (!st || typeof st !== 'object') return st;
  const now = Date.now();
  st.docs = Array.isArray(st.docs) ? st.docs : [];
  st.folders = Array.isArray(st.folders) ? st.folders : [];
  const docsBundle = sampleDocsBundle(now);
  docsBundle.folders.forEach(f => { f.kbId = f.kbId || 'kb_personal'; if (!st.folders.some(x => x.id === f.id)) st.folders.push(f); });
  docsBundle.docs.forEach(d => { d.kbId = d.kbId || 'kb_personal'; if (!st.docs.some(x => x.id === d.id)) st.docs.push(d); });
  if (!st.active || !st.docs.some(d => d.id === st.active && !d.deleted)) st.active = 'd_welcome';
  st.recent = Array.isArray(st.recent) ? st.recent : [];
  if (!st.recent.includes('d_welcome')) st.recent.unshift('d_welcome');
  st.openFolders = Object.assign({}, st.openFolders || {}, { f_work: true });
  st.memoData = (st.memoData && Array.isArray(st.memoData.memos)) ? st.memoData : { version: 1, memos: [] };
  sampleMemos(now).forEach(m => { if (!st.memoData.memos.some(x => x.id === m.id)) st.memoData.memos.push(m); });
  st.todoData = sampleTodoData(st.todoData);
  st.events = Array.isArray(st.events) ? st.events : [];
  sampleEvents().forEach(e => { if (!st.events.some(x => x.id === e.id)) st.events.push(e); });
  const cb = sampleContactsBundle();
  st.people = Array.isArray(st.people) ? st.people : [];
  st.peopleInfo = (st.peopleInfo && typeof st.peopleInfo === 'object') ? st.peopleInfo : {};
  cb.contacts.forEach(c => {
    if (!st.people.includes(c.name)) st.people.push(c.name);
    if (!st.peopleInfo[c.name]) st.peopleInfo[c.name] = { dept: c.dept, phone: c.phone, email: c.email, role: c.role, company: c.company, note: c.note, avatar: '' };
  });
  const sp = sampleProjectsData(now);
  if (!st.projectsData || typeof st.projectsData !== 'object') st.projectsData = { version: 1, projects: [], ui: { filter: 'all', search: '', selectedId: '', tab: 'overview' } };
  st.projectsData.projects = Array.isArray(st.projectsData.projects) ? st.projectsData.projects : [];
  sp.projects.forEach(p => { if (!st.projectsData.projects.some(x => x.id === p.id)) st.projectsData.projects.push(p); });
  st.projectsData.ui = Object.assign({ filter: 'all', search: '', selectedId: '', tab: 'overview' }, st.projectsData.ui || {});
  if (!st.projectsData.ui.selectedId) st.projectsData.ui.selectedId = 'sample_project_1';
  st.settings = st.settings || {};
  if (!st.activeKbId) st.activeKbId = 'kb_personal';
  st.settings.sampleDataOn = true;
  return st;
}

function isSampleContact(c) {
  if (!c) return false;
  const id = String(c.id || '');
  if (id.indexOf('sample_') === 0) return true;
  const nm = String(c.name || '');
  const em = String(c.email || '').toLowerCase();
  return SAMPLE_CATALOG.contactNames.indexOf(nm) !== -1 && /@example\.com$/.test(em);
}
function removeSampleContactsFromStore() {
  try {
    const raw = JSON.parse(localStorage.getItem('contacts.v1') || 'null');
    if (!raw || !Array.isArray(raw.contacts)) return;
    raw.contacts = raw.contacts.filter(c => !isSampleContact(c));
    if (Array.isArray(raw.notes)) raw.notes = raw.notes.filter(n => String(n.id || '').indexOf('sample_') !== 0);
    if (raw.selectedId && !raw.contacts.some(c => c.id === raw.selectedId)) raw.selectedId = raw.contacts[0] ? raw.contacts[0].id : null;
    localStorage.setItem('contacts.v1', JSON.stringify(raw));
  } catch (e) { }
}
function mergeSampleContactsIntoStore() {
  try {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem('contacts.v1') || 'null'); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') raw = { version: 1, contacts: [], notes: [], selectedId: null };
    if (!Array.isArray(raw.contacts)) raw.contacts = [];
    if (!Array.isArray(raw.notes)) raw.notes = [];
    const cb = sampleContactsBundle();
    cb.contacts.forEach(c => {
      if (!raw.contacts.some(x => x.id === c.id || String(x.email || '').toLowerCase() === String(c.email).toLowerCase())) raw.contacts.push(c);
    });
    cb.notes.forEach(n => { if (!raw.notes.some(x => x.id === n.id)) raw.notes.push(n); });
    if (!raw.selectedId || !raw.contacts.some(c => c.id === raw.selectedId)) raw.selectedId = (raw.contacts[0] || {}).id || null;
    localStorage.setItem('contacts.v1', JSON.stringify(raw));
  } catch (e) { }
}
function ensureSampleContactsSeeded() {
  if (!state || !state.settings || !state.settings.sampleDataOn) return false;
  if (state.sampleContactsSeeded) return false;
  mergeSampleContactsIntoStore();
  state.sampleContactsSeeded = true;
  return true;
}
function removeSampleDataFromState(st) {
  if (!st) return st;
  const docSet = new Set(SAMPLE_CATALOG.docIds);
  st.docs = (st.docs || []).filter(d => !docSet.has(d.id));
  st.recent = (st.recent || []).filter(id => !docSet.has(id));
  st.revisions = (st.revisions || []).filter(r => !docSet.has(r && r.docId));
  st.folders = (st.folders || []).filter(f => {
    if (SAMPLE_CATALOG.folderIds.indexOf(f.id) === -1) return true;
    (st.docs || []).forEach(d => { if (d.folderId === f.id) d.folderId = null; });
    return false;
  });
  if (st.active && docSet.has(st.active)) st.active = (st.docs.find(d => !d.deleted) || {}).id || null;
  if (st.memoData && Array.isArray(st.memoData.memos)) st.memoData.memos = st.memoData.memos.filter(m => String(m.id || '').indexOf('sample_') !== 0);
  const td = st.todoData;
  if (td) {
    if (Array.isArray(td.tasks)) td.tasks = td.tasks.filter(t => String(t.id || '').indexOf('sample_') !== 0);
    if (Array.isArray(td.trash)) td.trash = td.trash.filter(t => String((t && t.id) || '').indexOf('sample_') !== 0);
    if (Array.isArray(td.lists)) {
      const removedListIds = new Set(td.lists.filter(l => String(l.id || '').indexOf('sample_') === 0).map(l => l.id));
      td.lists = td.lists.filter(l => !removedListIds.has(l.id));
      if (!td.lists.length) td.lists.push({ id: 'inbox', name: '收集箱', icon: 'inbox', color: '#8b93a7', order: -1, workspaceId: ((td.workspaces || [])[0] || {}).id || 'ws_work' });
      const fallbackList = (td.lists.find(l => l.id === 'inbox') || td.lists[0] || {}).id || 'inbox';
      if (Array.isArray(td.tasks)) td.tasks.forEach(t => { if (removedListIds.has(t.listId)) t.listId = fallbackList; });
    }
    td.__synced = false;
  }
  st.events = (st.events || []).filter(e => String(e.id || '').indexOf('sample_') !== 0);
  const names = new Set(SAMPLE_CATALOG.contactNames);
  st.people = (st.people || []).filter(n => !names.has(n));
  if (st.peopleInfo && typeof st.peopleInfo === 'object') SAMPLE_CATALOG.contactNames.forEach(n => { delete st.peopleInfo[n]; });
  if (st.projectsData) {
    st.projectsData.projects = (st.projectsData.projects || []).filter(p => String(p.id || '').indexOf('sample_') !== 0);
    if (st.projectsData.ui) {
      if (String(st.projectsData.ui.selectedId || '').indexOf('sample_') === 0) st.projectsData.ui.selectedId = (st.projectsData.projects[0] || {}).id || '';
      st.projectsData.ui.search = '';
    }
  }
  if (st.settings) st.settings.sampleDataOn = false;
  st.sampleDataOn = false;
  st.sampleContactsSeeded = false;
  return st;
}
async function toggleSampleData(on) {
  try { flushEditor(); } catch (e) { }
  if (on) {
    installSampleData(state);
    state.sampleContactsSeeded = false;
    ensureSampleContactsSeeded();
  } else {
    removeSampleDataFromState(state);
    removeSampleContactsFromStore();
  }
  let ok = false;
  try { ok = persist(); } catch (e) { ok = false; }
  if (ok && Store && typeof Store.flush === 'function') { try { ok = await Store.flush(); } catch (e) { ok = false; } }
  if (!ok) { toast('保存失败，请重试'); return; }
  try { sessionStorage.setItem('cloudcat.sampleToast', on ? '已开启示例数据' : '已删除示例数据'); } catch (e) { }
  location.reload();
}

function defaultState(withSamples = true) {
  const KB0 = { id: 'kb_personal', name: '个人', desc: '预置知识库，全部历史文件夹与笔记都在这里', preset: true };
  const st = {
    kbs: [KB0], activeKbId: KB0.id, kbScopeAll: false, kbPage: 'doc',
    folders: [], docs: [], active: null, view: 'all',
    theme: 'light', recent: [],
    recentBlocks: ['fold', 'table', 'mindmap'],
    openFolders: {},
    revisions: [],
    events: [], people: [], peopleInfo: {},
    memoData: { version: 1, memos: [] },
    todoData: null,
    projectsData: { version: 1, projects: [], ui: { filter: 'all', search: '', selectedId: '', tab: 'overview' } },
    sampleDataOn: false, sampleContactsSeeded: false,
    settings: {
      accent: 'blue', revKeep: 50, revInterval: 3,
      autoBackup: true, backupInterval: 5,
      outlineOpen: false,
      lastBackupAt: 0,
      installTipClosed: false,
      calendarOn: false, scheduleBoard: true,
      projectsOn: true,
      quickNotesOn: true, todoBoardOn: true, contactsOn: true,
      quickEntryPlace: 'sidebar',
      quickShortcuts: ['schedule', 'todo', 'contacts'],
      mindnoteOn: true, boardOn: true,
      pasteImageCompress: true, pasteImageQuality: 80,
      globalHotkeyOn: true,
      globalHotkey: 'Alt+Meta+KeyN',
      todoNotifyOn: true,
      calendarRemindOn: true,
      sampleDataOn: false
    }
  };
  if (withSamples) installSampleData(st);
  return st;
}
/* ---------------- 存储适配层：浏览器存储 / 本地 SQLite 服务 ----------------
   保持 persist() 同步签名不变，内部按 Store.mode 分发，编辑器代码无需改动。
   SQLite 模式下同时写一份 localStorage 影子副本：
   - 服务不可用时可立即回退，不丢数据
   - 切回浏览器存储无需再迁移
 */
/* ================= 拆分存储（P1）与历史版本预算 =================
   state 只持久化轻量元数据；每篇正文写 doc:<id>，每篇历史版本写 rev:<docId>。
   目标：保存时不再对 100MB+ 的整包 state 做 JSON.stringify / IPC / SQLite 解析。 */
const REV_BUDGET_CHARS = 12 * 1024 * 1024;   // 全部历史版本正文合计字符上限（UTF-16 约 24MB）
function pruneRevList(list, keepN) {
  const keep = Math.max(1, Math.min(100, Number(keepN) || 50));
  const byDoc = new Map();
  (list || []).forEach(r => { if (!r || !r.docId) return; const a = byDoc.get(r.docId) || []; a.push(r); byDoc.set(r.docId, a); });
  let out = [];
  byDoc.forEach(a => { a.sort((x, y) => (y.ts || 0) - (x.ts || 0)); out = out.concat(a.slice(0, keep)); });
  out.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const kept = []; let chars = 0;
  for (const r of out) {
    const n = (r.content || '').length;
    if (kept.length && chars + n > REV_BUDGET_CHARS) continue;   // 超出总预算丢弃较旧版本（最新一份始终保留）
    kept.push(r); chars += n;
  }
  kept.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return kept;
}
function groupRevs(list) {
  const m = new Map();
  for (const r of (list || [])) { if (!r || !r.docId) continue; const a = m.get(r.docId) || []; a.push(r); m.set(r.docId, a); }
  return m;
}
function revSig(arr) { return (arr || []).map(r => (r.id || '') + ':' + (r.ts || 0) + ':' + ((r.content || '').length)).join(','); }
/* 轻量元数据：去掉 docs[].content 与 revisions（不修改原 state） */
function stateMetaOf(s) {
  const o = Object.assign({}, s);
  o.docs = (s.docs || []).map(d => { const c = Object.assign({}, d); delete c.content; return c; });
  delete o.revisions;
  return o;
}
const MODE_KEY = 'cloudcat_store_mode';
/* Tauri 桌面壳：存在注入的全局对象时优先使用原生能力 */
const inTauriShell = () => !!(window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke);
const tauriInvoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);

const Store = {
  mode: 'local',        // 'local' | 'sqlite' | 'tauri'
  available: false,     // 本地 SQLite 服务 / 桌面壳是否可达
  failed: false,        // 是否发生过写入失败
  dbInfo: null,
  shadowTooBig: false,   // 上次影子副本是否因超出 localStorage 配额而失败
  _timer: null, _pending: null, _sending: false,
  _sentContent: null, _sentRevs: null, _needCompact: false,

  readPreference() {
    try { return localStorage.getItem(MODE_KEY) || 'local'; } catch (e) { return 'local'; }
  },
  writePreference(mode) {
    try { localStorage.setItem(MODE_KEY, mode); } catch (e) { }
  },
  async ping() {
    try {
      const r = await fetch('/api/ping', { cache: 'no-store' });
      if (!r.ok) return false;
      const j = await r.json();
      if (!j || j.service !== 'cloudcat' || !j.ok) return false;
      this.dbInfo = j;
      return true;
    } catch (e) { return false; }
  },
  async detect() {
    // 桌面壳内直接走原生 SQLite，不再探测 HTTP 服务
    if (inTauriShell()) {
      this.mode = 'tauri';
      this.available = true;
      // 读取成功前不能清除旧副本，原生模式也不能用它覆盖数据库。
      try { this.dbInfo = await tauriInvoke('get_status'); } catch (e) { }
      return this.mode;
    }
    const want = this.readPreference();
    this.available = await this.ping();
    if (want === 'sqlite' && this.available) this.mode = 'sqlite';
    else this.mode = 'local';
    if (want === 'sqlite' && !this.available) this.failed = true;
    return this.mode;
  },
  normalize(s) {
    if (!s || !Array.isArray(s.docs) || s.docs.some(d => !d || typeof d.id !== 'string' || !d.id)) return null;
    const base = defaultState(false);
    const merged = Object.assign(base, s);
    const ownSettings = (s.settings && typeof s.settings === 'object') ? Object.assign({}, s.settings) : null;
    if (!ownSettings) {
      merged.settings = Object.assign({}, base.settings, { sampleDataOn: false });
    } else {
      if (ownSettings.sampleDataOn === undefined) ownSettings.sampleDataOn = false;
      merged.settings = ownSettings;
    }
    if (merged.sampleDataOn === undefined) merged.sampleDataOn = false;
    if (merged.sampleContactsSeeded === undefined) merged.sampleContactsSeeded = false;
    return migrateKbs(merged);
  },
  readLocal() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? this.normalize(JSON.parse(raw)) : null;
    } catch (e) { return null; }
  },
  async load() {
    // 仅数据库明确返回空值时创建示例。异常、损坏 JSON 和空文档列表分别处理。
    if (this.mode === 'tauri') {
      const json = await tauriInvoke('get_state');
      if (json === null) return null;
      const loaded = this.normalize(JSON.parse(json));
      if (!loaded) throw new Error('数据库中的笔记格式异常');
      let contents = null, revMap = null;
      try { contents = await tauriInvoke('get_doc_contents'); } catch (e) { contents = null; }
      try { revMap = await tauriInvoke('get_doc_revisions'); } catch (e) { revMap = null; }
      const hadContentInMeta = (loaded.docs || []).some(d => typeof d.content === 'string' && d.content.length > 0);
      const hadRevsInMeta = Array.isArray(loaded.revisions) && loaded.revisions.length > 0;
      const hasRevBlobs = !!(revMap && typeof revMap === 'object' && Object.keys(revMap).length);
      // 正文：优先取拆分的 doc:<id>；旧格式（还塞在 state.docs[].content 里）沿用
      (loaded.docs || []).forEach(d => {
        if (contents && typeof contents === 'object' && Object.prototype.hasOwnProperty.call(contents, d.id)) d.content = contents[d.id] || '';
        else if (typeof d.content !== 'string') d.content = '';
      });
      // 历史版本：优先 rev:<docId>；否则沿用旧 state.revisions
      if (hasRevBlobs) {
        const merged = [];
        Object.keys(revMap).forEach(id => {
          try { const arr = JSON.parse(revMap[id]); if (Array.isArray(arr)) merged.push(...arr); } catch (e) { }
        });
        loaded.revisions = merged;
      } else if (!Array.isArray(loaded.revisions)) loaded.revisions = [];
      // 历史预算裁剪（旧数据 785 条 → 小量）
      const keepN = loaded.settings?.revKeep ?? 50;
      const pruned = pruneRevList(loaded.revisions, keepN);
      const revTrimmed = pruned.length !== loaded.revisions.length;
      loaded.revisions = pruned;
      const needMigrate = hadContentInMeta || hadRevsInMeta || revTrimmed;
      if (needMigrate) {
        try {
          // 先把正文/版本写入独立 key，最后覆盖轻量 meta —— 中途失败旧 state 仍完整
          for (const d of (loaded.docs || [])) await tauriInvoke('put_doc_content', { id: d.id, html: d.content || '' });
          for (const [id, arr] of groupRevs(loaded.revisions)) await tauriInvoke('put_doc_revisions', { id, json: JSON.stringify(arr) });
          await tauriInvoke('put_state', { json: JSON.stringify(stateMetaOf(loaded)) });
          this._needCompact = true;
        } catch (e) { console.warn('拆分存储迁移失败（下次保存/启动重试）', e); }
      }
      this._sentContent = new Map((loaded.docs || []).map(d => [d.id, d.content || '']));
      this._sentRevs = new Map();
      groupRevs(loaded.revisions).forEach((arr, id) => this._sentRevs.set(id, revSig(arr)));
      // 瘦身后压缩一次数据库文件（VACUUM 释放旧大 state 的空闲页），延后避免影响首屏
      try {
        if (this._needCompact || localStorage.getItem('cloudcat_compact_v2') !== '1') {
          setTimeout(() => {
            try {
              Promise.resolve(tauriInvoke('compact_db')).then(() => { try { localStorage.setItem('cloudcat_compact_v2', '1'); } catch (e) { } }).catch(() => { });
            } catch (e) { }
          }, 45000);
        }
      } catch (e) { }
      return loaded;
    }
    if (this.mode === 'sqlite') {
      const r = await fetch('/api/state', { cache: 'no-store' });
      if (!r.ok) throw new Error('无法读取本地数据库');
      const j = await r.json();
      if (j.empty === true && j.state == null) return null;
      const loaded = this.normalize(j.state);
      if (!loaded) throw new Error('数据库中的笔记格式异常');
      return loaded;
    }
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const loaded = this.normalize(JSON.parse(raw));
    if (!loaded) throw new Error('浏览器中的笔记格式异常');
    return loaded;
  },
  shadow(s) {
    try {
      const json = JSON.stringify(s);
      // localStorage 各家浏览器上限 5MB 左右（按字符计），
      // 超过就别硬写了，否则每次 persist 都要抛一次异常、还拖慢主线程。
      if (json.length > 4_500_000) { this.shadowTooBig = true; return false; }
      localStorage.setItem(KEY, json);
      this.shadowTooBig = false;
      return true;
    } catch (e) {
      this.shadowTooBig = (e && (e.name === 'QuotaExceededError' || e.code === 22)) || false;
      return false;
    }
  },
  _retry: 0, _error: false, suspended: false,
  queue(s) {
    if (this.suspended) return;
    this._pending = s;
    clearTimeout(this._timer);
    if (!this._error) setSaving();
    this._timer = setTimeout(() => this.flush(), 350);
  },
  async write(payload) {
    if (this.mode === 'tauri') {
      // 拆分存储：正文/历史版本按需增量写，state 只写轻量元数据（不再整包 stringify 上百 MB）
      if (!this._sentContent) this._sentContent = new Map();
      if (!this._sentRevs) this._sentRevs = new Map();
      const sentC = this._sentContent, sentR = this._sentRevs;
      const curIds = new Set();
      const changed = [];
      for (const d of (payload.docs || [])) {
        curIds.add(d.id);
        const html = d.content || '';
        if (sentC.get(d.id) !== html) changed.push([d.id, html]);
      }
      // 1) 先落变化的正文（崩溃时旧 meta 仍在；新文档在 meta 写入前只是孤儿 blob）
      for (const [id, html] of changed) {
        await tauriInvoke('put_doc_content', { id, html });
        sentC.set(id, html);
      }
      // 2) 历史版本：按文档比较签名，只写有变化的文档
      const groups = groupRevs(payload.revisions || []);
      for (const [id, arr] of groups) {
        const sig = revSig(arr);
        if (sentR.get(id) !== sig) {
          await tauriInvoke('put_doc_revisions', { id, json: JSON.stringify(arr) });
          sentR.set(id, sig);
        }
      }
      // 3) 最后写轻量 meta（不含 docs[].content 与 revisions）
      await tauriInvoke('put_state', { json: JSON.stringify(stateMetaOf(payload)) });
      // 4) meta 成功后清理已删除文档的正文/历史 blob
      for (const id of Array.from(sentC.keys())) {
        if (!curIds.has(id)) { sentC.delete(id); try { await tauriInvoke('del_doc_content', { id }); } catch (e) { } }
      }
      for (const id of Array.from(sentR.keys())) {
        if (!groups.has(id)) { sentR.delete(id); try { await tauriInvoke('del_doc_revisions', { id }); } catch (e) { } }
      }
      return;
    }
    const json = JSON.stringify(payload);
    const r = await fetch('/api/state', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json,
      keepalive: document.hidden && json.length < 20000
    });
    if (!r.ok || !(await r.json()).ok) throw new Error('写入失败');
  },
  async flush() {
    clearTimeout(this._timer);
    this._timer = null;
    if (this.suspended) return false;
    if (this._sending) return this._sending;
    if (!this._pending) return !this._error;
    // 串行落库。等待过程中发生的新编辑覆盖排队的旧快照，不能覆盖正在提交的版本。
    this._sending = this.drain();
    try { return await this._sending; }
    finally { this._sending = null; }
  },
  async drain() {
    while (this._pending) {
      const next = this._pending;
      this._pending = null;
      const tauriMode = this.mode === 'tauri';
      if (tauriMode) { try { await tauriInvoke('begin_save'); } catch (e) { } }
      try {
        await this.write(next);
        this._retry = 0;
        this.failed = this._error = false;
      } catch (e) {
        this._pending ||= next;
        this.failed = this._error = true;
        setSaveError();
        clearTimeout(this._timer);
        if (this._retry < 3) {
          this._timer = setTimeout(() => this.flush(), 1500 * (2 ** this._retry++));
        }
        if (this._retry === 1) toast('写入失败，修改仍在内存中。请勿退出，可点右上角重试。', 4200);
        return false;
      } finally {
        if (tauriMode) { try { await tauriInvoke('end_save'); } catch (e) { } }
      }
    }
    clearTimeout(this._timer); this._timer = null;
    if (!saveTimer) setSaved();
    if (this.mode === 'tauri' && !(typeof ossSkipNextSchedule !== 'undefined' && ossSkipNextSchedule)) { try { scheduleOssAutoUpload(); } catch (e) { } }
    return true;
  },
  flushUnload() {
    if (!this.suspended && this.mode !== 'local') void this.flush();
  },
  async migrate(to) {
    if (to === this.mode) return true;
    if (to === 'sqlite') {
      this.available = await this.ping();
      if (!this.available) { toast('本地服务未启动，无法切换到 SQLite'); return false; }
      if (!state) state = this.readLocal() || defaultState(false);
      try {
        const r = await fetch('/api/state', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state)
        });
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || 'write failed');
      } catch (e) { toast('迁移失败：' + e.message); return false; }
    } else {
      // 切回浏览器存储：把数据库里的当前内容落到 localStorage
      try {
        const r = await fetch('/api/state', { cache: 'no-store' });
        const j = await r.json();
        if (j && j.state && this.normalize(j.state)) {
          state = this.normalize(j.state);
        }
      } catch (e) { }
      this.shadow(state || defaultState(false));
    }
    this.mode = to;
    this.writePreference(to);
    if (state) {
      state.settings = state.settings || defaultState(false).settings;
      state.settings.store = to;
    }
    this.shadow(state);
    return true;
  }
};
function loadState() { return Store.readLocal(); }
function persist() {
  if (!state || Store.suspended) return false;
  try {
    state.settings = state.settings || {};
    state.settings.store = Store.mode;

    // 桌面壳里正文已经落在 SQLite，不需要再往 localStorage 塞一份整包副本。
    // 长文档（几十万字）会让 JSON 轻松超过 localStorage 的 5MB 配额，
    // 那份副本毫无用处，只会制造「空间不足」的假警报。
    const needShadow = Store.mode !== 'tauri';
    const copied = !needShadow || Store.shadow(state);
    const ok = Store.mode !== 'local' || copied;
    if (Store.mode === 'local') {
      Store._error = !ok;
      if (!ok) setSaveError();
      else if (!saveTimer) setSaved();
    }

    // 数据库模式（含桌面壳）都要进保存队列 —— 之前只判断了 sqlite，
    // 导致 tauri 模式下编辑内容根本没有写库。
    if (Store.mode === 'sqlite' || Store.mode === 'tauri') Store.queue(state);

    if (!ok) {
      if (Store.shadowTooBig) {
        toast('这篇内容超出了浏览器存储上限（约 5MB）。请在设置里切换到 SQLite 数据库，或先导出备份。');
      } else {
        toast('本地存储写入失败，建议导出备份后重试。');
      }
      return false;
    }
    scheduleReminderCheck();
    try { scheduleNativeTodoNotifications(); } catch (e) { }
    return true;
  } catch (e) { Store._error = true; setSaveError(); return false; }
}
const persistSoon = debounce(() => persist(), 500);

function docsLive() { return state.docs.filter(d => !d.deleted); }
function docsTrash() { return state.docs.filter(d => d.deleted); }
/* 清空回收站：永久删除所有已删文档（含历史版本与最近记录），并切回文档列表 */
function emptyTrash() {
  const t = scopeDocsTrash();
  if (!t.length) { toast('回收站已经是空的'); return; }
  const curName = state.kbScopeAll ? '全部知识库' : (currentKb()?.name || '当前知识库');
  confirmBox({ title: '清空回收站？', desc: state.kbScopeAll ? `将永久删除回收站中的 ${t.length} 篇文档，无法恢复。` : `将永久删除「${curName}」回收站中的 ${t.length} 篇文档，无法恢复。`, ok: '清空回收站' }).then(ok => {
    if (!ok) return;
    const ids = new Set(t.map(d => d.id));
    state.docs = state.docs.filter(d => !ids.has(d.id));
    state.revisions = (state.revisions || []).filter(r => !ids.has(r.docId));
    state.recent = (state.recent || []).filter(id => !ids.has(id));
    if (state.view === 'trash') state.view = 'all';
    if (!state.kbScopeAll && state.tagFilter) state.tagFilter = '';
    persist();
    if (!activeDocId || ids.has(activeDocId)) {
      activeDocId = null; state.active = null;
      const first = scopeDocsLive()[0];
      if (first) openDoc(first.id, { force: true });
      else if (!state.kbScopeAll) { state.kbPage = 'kbhome'; clearDocViewDom(); renderSidebar(); renderCrumbs(); }
      else { try { newDoc(null); } catch (e) { } }
    }
    renderSidebar();
    toast(`已清空回收站（${t.length} 篇）`);
  });
}
function clearDocViewDom() {
  try {
    const di = document.querySelector('#docWrap .doc-inner');
    if (di) { di.classList.remove('has-welcome', 'mn-mode', 'board-mode'); }
    const dw = $('#docWrap');
    if (dw) dw.classList.remove('mn-mode', 'board-mode');
    clearTimeout(saveTimer); saveTimer = null;
    const ti = $('#docTitle'); if (ti) ti.value = '';
    const ed = $('#editor'); if (ed) ed.innerHTML = '';
    const mn = $('#mindnote'); if (mn) mn.innerHTML = '';
    const bd = $('#boardDoc'); if (bd) bd.innerHTML = '';
    const dm = $('#docMeta'); if (dm) dm.innerHTML = '';
    renderCrumbs(); updateStarBtn(); buildOutline(); renderDocCat();
  } catch (e) { }
}
/* 目录树固定按创建时间排序：编辑文档不会让它在树里乱跳 */
function byCreated(a, b) {
  // 手动拖动排序优先：sortOrder 小的在前；未排序的按创建时间
  if (a.sortOrder != null || b.sortOrder != null) {
    return (a.sortOrder == null ? Infinity : a.sortOrder) - (b.sortOrder == null ? Infinity : b.sortOrder);
  }
  return (b.created || b.updated || 0) - (a.created || a.updated || 0);
}
/* 目录树排序规则（设置可切换）：置顶文档始终排在当前文件夹最前，其余按所选规则 */
const DOC_SORTS = [
  ['manual', '手动排序（拖动）'],
  ['created_desc', '创建时间：新 → 旧'],
  ['created_asc', '创建时间：旧 → 新'],
  ['updated_desc', '修改时间：新 → 旧'],
  ['updated_asc', '修改时间：旧 → 新'],
  ['name_asc', '名称：A → Z'],
  ['name_desc', '名称：Z → A']
];
function docSortKey() { return (state.settings && state.settings.docSort) || 'manual'; }
function docSortName(a, b) {
  return String(a.title || '无标题文档').localeCompare(String(b.title || '无标题文档'), 'zh-Hans-CN', { numeric: true, sensitivity: 'base' });
}
function docSortList(list) {
  const mode = docSortKey();
  const arr = list.slice();
  const cmp = {
    created_desc: (a, b) => (b.created || 0) - (a.created || 0),
    created_asc: (a, b) => (a.created || 0) - (b.created || 0),
    updated_desc: (a, b) => (b.updated || 0) - (a.updated || 0),
    updated_asc: (a, b) => (a.updated || 0) - (b.updated || 0),
    name_asc: (a, b) => docSortName(a, b),
    name_desc: (a, b) => docSortName(b, a)
  }[mode];
  arr.sort((a, b) => {
    const pa = a.pinned ? 1 : 0, pb = b.pinned ? 1 : 0;
    if (pa !== pb) return pb - pa;
    if (pa && pb) {
      const d = (b.pinnedAt || 0) - (a.pinnedAt || 0);
      if (d) return d;
    }
    return cmp ? cmp(a, b) : 0;
  });
  return arr;
}
function getDoc(id) { return state.docs.find(d => d.id === id) || null; }
function folderById(id) { return state.folders.find(f => f.id === id) || null; }
/* 多级目录：返回从根到该文件夹的完整路径，防循环 */
function folderPath(id, guard = 0) {
  if (!id || guard > 8) return [];
  const f = folderById(id);
  if (!f) return [];
  return [...folderPath(f.parentId || null, guard + 1), f.name];
}
function folderName(id) { const p = folderPath(id); return p.length ? p.join(' / ') : '未分组'; }
/* 该文件夹下的子文件夹（按创建顺序） */
function childFolders(parentId, kbId) {
  return state.folders.filter(f => (f.parentId || null) === (parentId || null)
    && (kbId == null || (f.kbId || 'kb_personal') === kbId));
}
/* 知识库迁移（幂等）：只补字段不删数据；历史文件夹与笔记全部归入预置「个人」 */
function migrateKbs(s) {
  if (!s || typeof s !== 'object') return s;
  const personal = { id: 'kb_personal', name: '个人', desc: '预置知识库，全部历史文件夹与笔记都在这里', preset: true };
  if (!Array.isArray(s.kbs) || !s.kbs.length) s.kbs = [personal];
  s.kbs = s.kbs.filter(k => k && typeof k.id === 'string' && k.id);
  if (!s.kbs.some(k => k.id === 'kb_personal')) s.kbs.unshift(personal);
  // 确保预置库字段完整，但不覆盖用户改过的名称/简介
  const pk = s.kbs.find(k => k.id === 'kb_personal');
  if (pk) { if (!pk.name) pk.name = '个人'; if (pk.desc === undefined) pk.desc = personal.desc; pk.preset = true; }
  s.kbs.forEach(k => { k.name = String(k.name || '未命名知识库'); k.desc = String(k.desc || ''); if (k.id !== 'kb_personal' && k.preset) k.preset = false; });
  if (!kbInList(s.kbs, s.activeKbId)) s.activeKbId = 'kb_personal';
  s.kbScopeAll = !!s.kbScopeAll;
  if (!['doc', 'kbhome', 'hub'].includes(s.kbPage)) s.kbPage = 'doc';
  // 只补缺失归属，不覆盖已有 kbId：避免手机端在知识库定义同步完成前把未知知识库的文档/文件夹强制归回个人
  (s.folders || []).forEach(f => { if (!f.kbId) f.kbId = 'kb_personal'; });
  (s.docs || []).forEach(d => { if (!d.kbId) d.kbId = 'kb_personal'; });
  return s;
}
function kbInList(kbs, id) { return !!(id && Array.isArray(kbs) && kbs.some(k => k.id === id)); }

/* ---------------- 侧边栏渲染 ---------------- */
const ICON = {
  star: '<svg viewBox="0 0 24 24" fill="currentColor" width="15" height="15"><path d="M12 3l2.6 5.6 6.1.9-4.4 4.3 1 6-5.3-2.9L6.7 20l1-6-4.4-4.3 6.1-.9z"/></svg>',
  // 已置顶：实心图钉（与收藏星标同尺寸 15px，视觉对齐）
  pinFill: '<svg viewBox="0 0 24 24" fill="none" width="15" height="15"><path d="M8.7 3.3h6.6a1.25 1.25 0 0 1 1.21 1.56l-1.08 4.3 2.2 1.95a1.25 1.25 0 0 1-.85 2.19H13.1v6.1a.5.5 0 0 1-.15.36l-.6.58a.5.5 0 0 1-.7 0l-.6-.58a.5.5 0 0 1-.15-.36v-6.1H7.22a1.25 1.25 0 0 1-.85-2.19l2.2-1.95-1.08-4.3A1.25 1.25 0 0 1 8.7 3.3Z" fill="currentColor"/></svg>',
  folderPlus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 012-2h4l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M12 11v5M9.5 13.5h5"/></svg>',
  docPlus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v6"/><path d="M14 3v4h4"/><path d="M17 15v6M14 18h6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>',
  del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>',
  restore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 12a8 8 0 108-8 8 8 0 00-6.9 4"/><path d="M4 4v4h4"/></svg>',
  doc: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="3.5" width="15" height="17" rx="1.6"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
  // 思维笔记：中心主题 + 两条分支（体现大纲↔脑图）
  mind: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.6" cy="12" r="2.3"/><circle cx="17.2" cy="6.4" r="1.9"/><circle cx="17.2" cy="17.6" r="1.9"/><path d="M8.7 11.2l6.6-3.6M8.7 12.8l6.6 3.6"/></svg>',
  // 画板：画布框 + 图元 + 连线（体现流程图/画板）
  board: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="4.4" width="17.2" height="15.2" rx="2"/><rect x="6.8" y="7.8" width="4.8" height="3.6" rx="1"/><circle cx="16.5" cy="15.3" r="1.8"/><path d="M9.2 11.6v1.8a2.2 2.2 0 0 0 2.2 2.2h2.3"/></svg>',
  // 标题折叠三角：实心、约 80° 顶角；默认朝下（可收起），收起后旋转 −90° 朝右（可展开）
  caret: '<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.35h7L6 8.75z" fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round"/></svg>',
  folder: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 7a2 2 0 012-2h4l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>',
  // 知识库：统一的中性线框图标（合上的笔记本 / 书架 / 房子 / 箭头 / 齿轮）
  book: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 4.5A1.5 1.5 0 0 1 7 3h11a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H7a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M5.5 17.5H19M8.8 7.2h6"/></svg>',
  bookLibrary: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H8v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M8 4h4v16H8zM12 4h4v16h-4zM17.2 4.5l2.5 14.9"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  chevD: '<svg class="kb-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  home: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10.5L12 4l8 6.5V19a1 1 0 0 1-1 1h-4.2v-5.5H9.2V20H5a1 1 0 0 1-1-1z"/></svg>',
  gear: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9.1A1.7 1.7 0 0 0 10.13 3V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.05a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03z"/></svg>'
};

function docRow(doc, opts = {}) {
  // 独立模块视图（待办 / 小记 / 日程 / 联系人 / 项目）或知识库页面不保留笔记的选中态
  const noDocSel = ['todo', 'notes', 'schedule', 'contacts', 'projects'].includes(state.view) || state.kbPage === 'kbhome' || state.kbPage === 'hub';
  const active = (!noDocSel && doc.id === activeDocId) ? ' active' : '';
  // 所属知识库小字（全部范围搜索/收藏/最近/回收站用）；已删知识库的文档标注「已删知识库」
  const kbOfDoc = kbById(doc.kbId);
  const kbTagHTML = kbOfDoc
    ? (opts.kbTag ? `<span class="row-kb">${esc(kbOfDoc.name)}</span>` : '')
    : ((opts.kbTag || opts.trash) ? `<span class="row-kb">已删知识库</span>` : '');
  // 多级目录：按层级缩进
  const depth = opts.depth || 0;
  const pad = 22 + depth * 14;
  // 目录树里不再放「收藏 / 更多 / 删除」按钮：收藏只作状态标记，操作统一走右键菜单
  // 图标按文档类型区分：普通笔记 / 思维笔记（分支节点）/ 画板（画布图元）
  const mk = doc.mode === 'mindnote' ? ['mind', ICON.mind] : doc.mode === 'board' ? ['board', ICON.board] : ['', ICON.doc];
  const pinned = !opts.trash && !!doc.pinned;
  const starred = !opts.trash && !!doc.star;
  return `<div class="doc-item${active}${pinned ? ' pinned' : ''}" data-id="${doc.id}" style="padding-left:${pad}px">
    <span class="dicon${mk[0] ? ' ' + mk[0] : ''}">${mk[1]}</span>
    <span class="dtitle" title="${esc(doc.title || '无标题文档')}">${esc(doc.title || '无标题文档')}</span>
    ${kbTagHTML}
    ${pinned ? `<button class="pin-mark" data-act="pin" title="已置顶，点击取消置顶">${ICON.pinFill}</button>` : ''}
    ${starred ? `<button class="star" data-act="star" title="已收藏，点击取消收藏">${ICON.star}</button>` : ''}
    ${opts.trash
      ? `<span class="row-acts"><button data-act="restore" title="恢复">${ICON.restore}</button><button data-act="purge" title="彻底删除">${ICON.del}</button></span>`
      : `<span class="row-acts">${pinned ? '' : `<button data-act="pin" title="置顶到顶部">${MI.pin}</button>`}${starred ? '' : `<button data-act="star" title="收藏">${MI.star}</button>`}<button data-act="newunder" title="在本层级新建文档">${ICON.plus}</button></span>`}
  </div>`;
}

/* ---------------- 日历看板 ---------------- */
let calYear = null, calMonth = null, calSelDay = null;
function calDocsByDay(y, m) {
  const map = {};
  docsLive().forEach(d => {
    const t = new Date(d.created || d.updated || Date.now());
    if (t.getFullYear() === y && t.getMonth() === m) {
      const k = t.getDate();
      (map[k] = map[k] || []).push(d);
    }
  });
  Object.keys(map).forEach(k => map[k].sort((a, b) => (b.created || 0) - (a.created || 0)));
  return map;
}
/* =========================================================
   日程看板：独立于文档的日程条目（state.events）
   在设置里启用后，侧边栏出现「日程」入口；编辑器可用 @ / 斜杠引用日程
   ========================================================= */
function calSubVisible(sub) { return !!sub && sub.visible !== false; }
function eventsAll() {
  state.events = state.events || [];
  const subs = state.calSubs || [];
  const hidden = new Set(subs.filter(s => s.visible === false).map(s => s.id));
  return state.events.filter(e => !(e.source === 'caldav' && hidden.has(e.calId)))
    .sort((a, b) => (a.start || '').localeCompare(b.start || ''));
}
function eventsOnDay(iso) {
  return eventsAll().filter(e => (e.start || '').slice(0, 10) === iso);
}
function scheduleEnabled() {
  // 默认开启，只有显式关掉才隐藏（V3.4 起日程默认开）
  return !state.settings || state.settings.scheduleBoard !== false;
}
function calendarEnabled() {
  // 默认关闭，设置里打开才显示（V3.4 起日历默认关）
  return !!(state.settings && state.settings.calendarOn);
}
function eventColor(e) { return e.color || 'var(--brand)'; }
function fmtEventTime(e) {
  if (e.allDay || !e.start) return '全天';
  const s = e.start.slice(11, 16), t = (e.end || '').slice(11, 16);
  return t ? `${s} - ${t}` : s;
}
let schedMonth = null, schedSel = null, schedFilter = 'upcoming';
let schedMode = 'month';          // day | week | month
let schedDate = null;             // 当前锚定日期 YYYY-MM-DD
const SCHED_START_H = 0, SCHED_END_H = 24, SCHED_H_H = 44;   // 时间轴：每小时 44px
/* 注意：不要用 toISOString() 取日期 —— 东八区会整体回退一天。统一走本地字段拼接。 */
function isoOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function schedToday() { return isoOf(new Date()); }
function schedAnchor() { if (!schedDate) schedDate = schedToday(); return schedDate; }
function dayAdd(iso, n) {
  const p = iso.split('-').map(Number);
  const d = new Date(p[0], p[1] - 1, p[2]);
  d.setDate(d.getDate() + n);
  return isoOf(d);
}
function weekStart(iso) {
  const d = new Date(iso + 'T00:00:00');
  const w = d.getDay();                              // 0=周日
  return dayAdd(iso, -(w === 0 ? 6 : w - 1));        // 周一为周起点
}
function evMinutes(e) {
  const s = (e.start || '').slice(11, 16);
  if (!s) return 9 * 60;
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
}
function evRange(e) {
  const a = evMinutes(e);
  let b = evMinutes({ start: e.end || '' });
  if (!e.end || (e.end || '').length < 16) b = a + 60;
  if (b <= a) b = a + 30;
  return [a, Math.min(b, 24 * 60)];
}
function schedToolbar(title) {
  return `<div class="sc-top">
    <button class="sc-today-btn" data-stoday>今天</button>
    <button class="cal-nav" data-snav="-1">‹</button>
    <button class="cal-nav" data-snav="1">›</button>
    <b class="sc-range">${esc(title)}</b>
    <span class="spacer"></span>
    <button class="sc-calbtn" data-calsync title="立即同步订阅日历">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 10-2.3 6.3"/><path d="M20 5v6h-6"/></svg>
    </button>
    <div class="sc-modes">
      ${[['day', '日'], ['week', '周'], ['month', '月']].map(([k, n]) =>
        `<button class="sc-mode${schedMode === k ? ' on' : ''}" data-smode="${k}">${n}</button>`).join('')}
    </div>
  </div>`;
}
/* 日视图：单日时间轴 */
function renderSchedDay() {
  const iso = schedAnchor();
  const evs = eventsOnDay(iso);
  const hours = [];
  for (let h = SCHED_START_H; h < SCHED_END_H; h++) hours.push(h);
  const allDay = evs.filter(e => e.allDay);
  const timed = evs.filter(e => !e.allDay);
  const blocks = timed.map(e => {
    const [a, b] = evRange(e);
    const top = (a / 60) * SCHED_H_H, hgt = Math.max(((b - a) / 60) * SCHED_H_H, 22);
    const calCls = e.source === 'caldav' ? ' cal' : '';
    const calTip = e.source === 'caldav' ? ' title="来自订阅日历（只读）"' : '';
    return `<div class="sc-ev${calCls}" data-eid="${e.id}"${calTip} style="top:${top}px;height:${hgt}px;--c:${eventColor(e)}">
      <b>${esc(e.title || '未命名日程')}</b>
      <span>${esc(fmtEventTime(e))}${e.place ? ' · ' + esc(e.place) : ''}</span></div>`;
  }).join('');
  const now = new Date();
  const nowTop = (now.getHours() + now.getMinutes() / 60) * SCHED_H_H;
  const showNow = iso === schedToday();
  return `<div class="sc-day">
    ${allDay.length ? `<div class="sc-allday">${allDay.map(e => `<span class="sc-ad${e.source === 'caldav' ? ' cal' : ''}" data-eid="${e.id}"${e.source === 'caldav' ? ' title="来自订阅日历（只读）"' : ''} style="--c:${eventColor(e)}">${esc(e.title)}</span>`).join('')}</div>` : ''}
    <div class="sc-timewrap">
      <div class="sc-hours">${hours.map(h => `<div class="sc-hr"><i>${String(h).padStart(2, '0')}:00</i></div>`).join('')}</div>
      <div class="sc-track" id="scTrack">
        ${hours.map(() => '<div class="sc-gl"></div>').join('')}
        ${showNow ? `<div class="sc-nowline" style="top:${nowTop}px"><i></i></div>` : ''}
        ${blocks}
      </div>
    </div>
  </div>`;
}
/* 周视图：7 列时间轴 */
function renderSchedWeek() {
  const ws = weekStart(schedAnchor());
  const days = Array.from({ length: 7 }, (_, i) => dayAdd(ws, i));
  const wk = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const today = schedToday();
  const head = `<div class="sc-whead"><div class="sc-gmt">GMT+8</div>${days.map((d, i) => `
    <div class="sc-wday${d === today ? ' today' : ''}"><span>${wk[i]}</span><b>${+d.slice(8)}</b></div>`).join('')}</div>`;
  const cols = days.map(d => {
    const evs = eventsOnDay(d).filter(e => !e.allDay);
    const blocks = evs.map(e => {
      const [a, b] = evRange(e);
      const top = (a / 60) * SCHED_H_H, hgt = Math.max(((b - a) / 60) * SCHED_H_H, 20);
      return `<div class="sc-ev sm${e.source === 'caldav' ? ' cal' : ''}" data-eid="${e.id}"${e.source === 'caldav' ? ' title="来自订阅日历（只读）"' : ''} style="top:${top}px;height:${hgt}px;--c:${eventColor(e)}">
        <b>${esc(e.title || '未命名')}</b><span>${esc(fmtEventTime(e))}</span></div>`;
    }).join('');
    return `<div class="sc-wcol" data-daycol="${d}">${blocks}</div>`;
  }).join('');
  const hours = [];
  for (let h = SCHED_START_H; h < SCHED_END_H; h++) hours.push(h);
  const now = new Date();
  const nowTop = (now.getHours() + now.getMinutes() / 60) * SCHED_H_H;
  const wsIdx = days.indexOf(today);
  return `<div class="sc-week">
    ${head}
    <div class="sc-timewrap sc-week-body">
      <div class="sc-hours">${hours.map(h => `<div class="sc-hr"><i>${String(h).padStart(2, '0')}:00</i></div>`).join('')}</div>
      <div class="sc-wgrid">
        ${hours.map(() => '<div class="sc-gl"></div>').join('')}
        ${wsIdx >= 0 ? `<div class="sc-nowline" style="top:${nowTop}px;left:${wsIdx * (100 / 7)}%;width:${100 / 7}%"><i></i></div>` : ''}
        <div class="sc-wcols">${cols}</div>
      </div>
    </div>
  </div>`;
}
/* 月视图：6×7 网格，每格列出当日日程（超 3 条折叠） */
function renderSchedMonth() {
  const anchor = schedAnchor();
  const d0 = new Date(anchor + 'T00:00:00');
  const y = d0.getFullYear(), m = d0.getMonth();
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;           // 周一为首列
  const gridStart = dayAdd(`${y}-${String(m + 1).padStart(2, '0')}-01`, -lead);
  const today = schedToday();
  const wk = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const heads = wk.map((w, i) => `<div class="sc-mwd${i >= 5 ? ' we' : ''}">${w}</div>`).join('');
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const iso = dayAdd(gridStart, i);
    const inMonth = +iso.slice(5, 7) === m + 1;
    const evs = eventsOnDay(iso);
    const show = evs.slice(0, 3);
    const more = evs.length - show.length;
    cells += `<div class="sc-mcell${inMonth ? '' : ' out'}${iso === today ? ' today' : ''}" data-mday="${iso}">
      <div class="sc-mnum">${+iso.slice(8)}</div>
      ${show.map(e => `<div class="sc-mev${e.source === 'caldav' ? ' cal' : ''}" data-eid="${e.id}"${e.source === 'caldav' ? ' title="来自订阅日历（只读）"' : ''} style="--c:${eventColor(e)}">
        <i></i>${e.allDay ? '' : `<em>${esc((e.start || '').slice(11, 16))}</em>`}${esc(e.title || '未命名')}</div>`).join('')}
      ${more > 0 ? `<div class="sc-mmore">还有 ${more} 项</div>` : ''}
    </div>`;
  }
  const title = `${y}年${m + 1}月`;
  return `<div class="sc-month">
    ${schedToolbarBox(title)}
    <div class="sc-mwd-row">${heads}</div>
    <div class="sc-mgrid">${cells}</div>
  </div>`;
}
/* 月视图内嵌工具条（与日/周共用外观） */
function schedToolbarBox(title) { return schedToolbar(title); }

/* 日 / 周视图默认把视口停在 9:00（视觉焦点），月视图不滚 */
function scrollSchedTo9(pane) {
  if (schedMode === 'month') return;
  const wrap = pane && pane.querySelector('.sc-timewrap');
  if (!wrap) return;
  const target = Math.max(0, (9 - SCHED_START_H) * SCHED_H_H - 6);
  requestAnimationFrame(() => {
    if (!wrap.isConnected) return;
    // 高窗口也要能把 9 点放到顶部，末尾留出的空白不参与日程点击。
    const hours = wrap.querySelector('.sc-hours');
    const track = wrap.querySelector('.sc-track,.sc-wgrid');
    if (hours) hours.style.minHeight = wrap.clientHeight + target + 'px';
    if (track) track.style.height = (SCHED_END_H - SCHED_START_H) * SCHED_H_H + 'px';
    wrap.scrollTop = target;
  });
}
/* 左侧栏：已订阅的外部日历列表（勾选控制展示 / 隐藏，不影响继续同步） */
function schedSubsHTML() {
  const subs = calSubs();
  if (!subs.length) return '';
  const evs = state.events || [];
  const rows = subs.map(s => {
    const on = s.visible !== false;
    const cnt = evs.filter(e => e.source === 'caldav' && e.calId === s.id).length;
    return `<label class="sc-sub${on ? '' : ' off'}" title="${esc(s.lastError ? ('同步失败：' + s.lastError) : (s.name || '订阅日历'))}">
      <input type="checkbox" data-calvis="${esc(s.id)}" ${on ? 'checked' : ''}>
      <i class="cal-dot" style="background:${s.color || '#3370ff'}"></i>
      <span class="sc-sub-name">${esc(s.name || '订阅日历')}</span>
      ${s.lastError ? '<span class="sc-sub-err" title="上次同步失败，点击「管理」查看">!</span>' : ''}
      <em class="sc-sub-cnt">${cnt}</em>
    </label>`;
  }).join('');
  return `<div class="sc-subs">
    <div class="sc-subs-hd"><span>订阅日历</span><button type="button" class="sc-subs-mgr" data-calmanage>管理</button></div>
    ${rows}
  </div>`;
}
function renderSchedule() {
  const now = new Date();
  const todayISO = isoOf(now);
  if (schedMonth === null) schedMonth = now.getMonth();
  const anchor = schedAnchor();
  const aD = new Date(anchor + 'T00:00:00');
  const y = aD.getFullYear();
  // 左侧迷你月历（导航用）
  const mFirst = new Date(y, schedMonth, 1);
  const mLead = (mFirst.getDay() + 6) % 7;
  const mStart = dayAdd(`${y}-${String(schedMonth + 1).padStart(2, '0')}-01`, -mLead);
  const wk = ['一', '二', '三', '四', '五', '六', '日'];
  let cells = wk.map(w => `<div class="sc-wd">${w}</div>`).join('');
  for (let i = 0; i < 42; i++) {
    const iso = dayAdd(mStart, i);
    const inM = +iso.slice(5, 7) === schedMonth + 1;
    const n = eventsOnDay(iso).length;
    cells += `<div class="sc-cell${inM ? '' : ' out'}${iso === todayISO ? ' today' : ''}${iso === anchor ? ' sel' : ''}" data-sday="${iso}">
      <span>${+iso.slice(8)}</span>${n ? '<i class="sc-dot"></i>' : ''}</div>`;
  }
  // 主区域：按模式渲染
  let title = '', body = '';
  if (schedMode === 'day') {
    const d = new Date(anchor + 'T00:00:00');
    const wkn = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    title = `${y}年${d.getMonth() + 1}月${d.getDate()}日 ${wkn}`;
    body = renderSchedDay();
  } else if (schedMode === 'week') {
    const ws = weekStart(anchor), we = dayAdd(ws, 6);
    const fmt = s => { const p = s.split('-'); return { m: +p[1], d: +p[2], y: +p[0] }; };
    const A = fmt(ws), B = fmt(we);
    title = A.y === B.y
      ? `${A.y}年${A.m}月${A.d}日 - ${B.m}月${B.d}日`
      : `${A.y}年${A.m}月${A.d}日 - ${B.y}年${B.m}月${B.d}日`;
    body = renderSchedWeek();
  } else {
    body = renderSchedMonth();     // 自带工具条
  }
  const toolbar = schedMode === 'month' ? '' : schedToolbar(title);
  return `<div class="sc-wrap2">
    <div class="sc-left">
      <div class="sc-mhead"><button class="cal-nav" data-smon="-1">‹</button><b>${y} 年 ${schedMonth + 1} 月</b><button class="cal-nav" data-smon="1">›</button></div>
      <div class="sc-grid">${cells}</div>
      <button class="mbtn sc-add" id="scNew">＋ 新建日程</button>
      ${schedSubsHTML()}
    </div>
    <div class="sc-main">${toolbar}${body}</div>
  </div>`;
}
/* 把日程看板渲染到主区域（schedule 视图），并绑定交互 */
/* ================= 小记 / 待办面板（工具模块） ================= */
const quickNotesOn = () => !!(state.settings && state.settings.quickNotesOn);
const todoBoardOn  = () => !!(state.settings && state.settings.todoBoardOn);
const mindnoteEnabled = () => !state.settings || state.settings.mindnoteOn !== false;
const contactsEnabled = () => !state.settings || state.settings.contactsOn !== false;
const projectsEnabled = () => !!(state.settings && state.settings.projectsOn);
const boardEnabled = () => !state.settings || state.settings.boardOn !== false;

let lastPaneKind = '';
function showToolPanes() {
  const notes = $('#notesPane'), todo = $('#todoPane');
  const inner = document.querySelector('#docWrap .doc-inner');
  const fmt = $('#docFmt');
  const onNotes = state.view === 'notes' && quickNotesOn();
  const onTodo = state.view === 'todo' && todoBoardOn();
  // 日程视图也要把编辑区让出来：否则 .doc-inner 会重新显示在日程面板下面，
  // 切换前若停在笔记底部，看起来就像右侧「没加载」。
  const onSch = state.view === 'schedule' && scheduleEnabled();
  const onContacts = state.view === 'contacts' && contactsEnabled();
  const onProjects = state.view === 'projects' && projectsEnabled();
  const kbHomeEl = $('#kbHomeView'), kbHubEl = $('#kbHubView');
  const onKbPage = !onNotes && !onTodo && !onSch && !onContacts && !onProjects && (state.kbPage === 'kbhome' || state.kbPage === 'hub');
  const hideMain = onNotes || onTodo || onSch || onContacts || onProjects;
  const hideDoc = hideMain || onKbPage;
  const cp = $('#contactsPage');
  if (cp) cp.hidden = !onContacts;
  if (onContacts) { try { renderContactsPage(); } catch (e) { } }
  const pp = $('#projectsPage');
  if (pp) pp.hidden = !onProjects;
  if (onProjects) { try { renderProjectsPage(); } catch (e) { } }
  if (notes) notes.hidden = !onNotes;
  if (todo) todo.hidden = !onTodo;
  const showKbHome = onKbPage && state.kbPage === 'kbhome';
  const showKbHub = onKbPage && state.kbPage === 'hub';
  if (kbHomeEl) { kbHomeEl.hidden = !showKbHome; if (showKbHome) { try { renderKbHome(currentKb()); } catch (e) { } } }
  if (kbHubEl) { kbHubEl.hidden = !showKbHub; if (showKbHub) { try { renderKbHub(); } catch (e) { } } }
  if (inner) inner.style.display = hideDoc ? 'none' : '';
  // 待办是独立模块：笔记的格式栏、顶栏都让出去，界面完全交给模块自己（含侧栏 / 详情抽屉）；知识库首页/书架同样隐藏文档工具
  if (fmt) fmt.style.display = hideDoc ? 'none' : '';
  const wrapEl = $('#docWrap');
  if (wrapEl) wrapEl.classList.toggle('todo-mode', onTodo);
  if (wrapEl) wrapEl.classList.toggle('notes-mode', onNotes);
  const mainEl2 = document.querySelector('.main');
  if (mainEl2) mainEl2.classList.toggle('todo-mode', onTodo);
  if (mainEl2) mainEl2.classList.toggle('notes-mode', onNotes);
  if (mainEl2) mainEl2.classList.toggle('schedule-mode', onSch);
  if (mainEl2) mainEl2.classList.toggle('contacts-mode', onContacts);
  if (wrapEl) wrapEl.classList.toggle('contacts-mode', onContacts);
  if (mainEl2) mainEl2.classList.toggle('projects-mode', onProjects);
  if (wrapEl) wrapEl.classList.toggle('projects-mode', onProjects);
  if (mainEl2) mainEl2.classList.toggle('kb-page-mode', onKbPage);
  if (wrapEl) wrapEl.classList.toggle('kb-page-mode', onKbPage);
  if (hideDoc) {
    if (!$('#docFind').hidden) closeNoteFind();
    // 独立模块视图：收起笔记的大纲 / 历史抽屉，避免鼠标右移又唤出笔记侧栏
    const o = $('#outline');
    if (o) o.classList.remove('show', 'peek');
    if (mainEl2) mainEl2.classList.remove('outline-open');
    try { if ($('#historyDrawer').classList.contains('show')) toggleHistory(false); } catch (e) { }
    try { if ($('#revDrawer') && $('#revDrawer').classList.contains('show')) closeRevPreview(); } catch (e) { }
  }
  // 主区内容类型变化时重建工具栏：待办 ↔ 文档 各自一套按钮
  const kind = onNotes ? 'notes' : onTodo ? 'todo' : onSch ? 'schedule' : 'doc';
  if (kind !== lastPaneKind) {
    const prev = lastPaneKind;
    lastPaneKind = kind;
    if (kind === 'todo' || prev === 'todo' || kind === 'doc') {
      try { renderDocFmt(); } catch (e) { }
    }
  }
  if (onNotes) renderNotesPane();
  if (onTodo) renderTodoPane();
  const nv = $('#navNotes'), tv = $('#navTodo');
  if (nv) nv.hidden = !quickNotesOn();
  if (tv) tv.hidden = !todoBoardOn();
  const cn = $('#cntNotes');
  if (cn) {
    const md = state.memoData;
    cn.textContent = (md && Array.isArray(md.memos)) ? (md.memos.length || '') : '';
  }
  const ct = $('#cntTodo');
  if (ct) {
    const td = state.todoData;
    ct.textContent = (td && Array.isArray(td.tasks)) ? (td.tasks.filter(x => !x.done).length || '') : '';
  }
  // 小记视图隐藏整条顶栏（面包屑 + 已保存/大纲/历史/收藏/更多）
  const mainEl = document.querySelector('.main');
  if (mainEl) mainEl.classList.toggle('notes-mode', onNotes);
}

/* ================= 小记 =================
   轻量记录流：#标签自动提取、标签/关键词筛选、置顶、就地编辑、复制、随机回顾、连续记录天数。 */
const NOTE_TAG_RE = /#([^\s#，,。！!？?、；;：:（）()\[\]"']+)/g;
let noteEditId = null, noteDraft = '';

function noteTags(text) {
  const out = []; const s = String(text || '');
  NOTE_TAG_RE.lastIndex = 0; let m;
  while ((m = NOTE_TAG_RE.exec(s))) { if (m[1] && !out.includes(m[1])) out.push(m[1]); }
  return out;
}
/* 先按原文切段再逐段转义，避免把 esc 产生的 &#39; 误识别成 #标签 */
function noteRichText(text) {
  const s = String(text || ''); let out = '', last = 0, m;
  NOTE_TAG_RE.lastIndex = 0;
  while ((m = NOTE_TAG_RE.exec(s))) {
    out += esc(s.slice(last, m.index));
    out += `<span class="note-tag" data-ntag="${esc(m[1])}">#${esc(m[1])}</span>`;
    last = m.index + m[0].length;
  }
  return out + esc(s.slice(last));
}
function noteDayKey(ts) {
  const d = new Date(ts || Date.now());
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function noteStreak(list) {
  const days = new Set((list || []).map(n => noteDayKey(n.ts)));
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (!days.has(noteDayKey(d.getTime()))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(noteDayKey(d.getTime())) && n < 3660) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function noteTime(ts) { return new Date(ts || Date.now()).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }); }

/* 小记编辑器里插入标签胶囊（contenteditable=false，避免被整体删除） */
function insertNoteTagChip(tag, pane) {
  const ed = $('#noteInput', pane);
  if (!ed) return;
  ed.focus();
  const sel = getSelection();
  let r = null;
  if (sel.rangeCount && ed.contains(sel.anchorNode)) r = sel.getRangeAt(0);
  else { r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); }
  const chip = document.createElement('span');
  chip.className = 'note-tag';
  chip.contentEditable = 'false';
  chip.textContent = '#' + String(tag).replace(/^#+/, '');
  r.insertNode(chip);
  const sp = document.createTextNode('\u00A0');
  chip.after(sp);
  const nr = document.createRange(); nr.setStart(sp, 1); nr.collapse(true);
  sel.removeAllRanges(); sel.addRange(nr);
}
function insertNoteImageAt(file, pane) {
  if (!file) return;
  if (!/^image\//.test(file.type)) { toast('请选择图片文件'); return; }
  if (file.size > 3 * 1024 * 1024) { toast('图片太大（限 3MB）'); return; }
  const fr = new FileReader();
  fr.onload = () => {
    const ed = $('#noteInput', pane);
    if (!ed) return;
    ed.focus();
    const img = document.createElement('img');
    img.src = fr.result;
    const sel = getSelection();
    if (sel.rangeCount && ed.contains(sel.anchorNode)) {
      const r = sel.getRangeAt(0);
      r.insertNode(img);
      r.setStartAfter(img); r.collapse(true);
      sel.removeAllRanges(); sel.addRange(r);
    } else {
      ed.appendChild(img);
    }
    const cnt = $('#ncCount', pane);
    if (cnt) cnt.textContent = (ed.innerText || '').replace(/\s/g, '').length;
  };
  fr.readAsDataURL(file);
}
/* 选中文字时浮出 B / U / S / 高亮 */
let noteFmtBound = false;
function bindNoteFmtBar() {
  if (noteFmtBound) return;
  noteFmtBound = true;
  document.addEventListener('selectionchange', () => {
    const bar = $('#ncFmt'), ed = $('#noteInput');
    if (!bar || !ed) return;
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed || !ed.contains(sel.anchorNode)) { bar.classList.remove('show'); return; }
    const r = sel.getRangeAt(0).getBoundingClientRect();
    if (!r.width && !r.height) { bar.classList.remove('show'); return; }
    bar.classList.add('show');
    bar.style.left = Math.max(8, Math.min(r.left + r.width / 2 - 66, innerWidth - 150)) + 'px';
    // 选区在第一行时上方放不下，改到选区下方，避免压住面板标题
    const box = ed.closest('.note-compose');
    const boxTop = box ? box.getBoundingClientRect().top : 0;
    let top = r.top - 44;
    if (top < boxTop + 4) top = r.bottom + 8;
    bar.style.top = Math.max(8, top) + 'px';
    ['bold', 'underline', 'strikeThrough'].forEach(k => {
      const b = $(`[data-ncf="${k}"]`, bar);
      if (b) { try { b.classList.toggle('on', document.queryCommandState(k)); } catch (e) { } }
    });
  });
}

/* ================= 小记：memo.html（捕捉想法方案，V3.8 替换） =================
   单文件模块，用 iframe 嵌入；数据托管在 state.memoData（笔记自己的持久化）。
   功能条（#标签 / 图片 / Aa / @ / 列表）仍在输入框底部，位置与替换前一致。 */
let memoFrameReady = false;
function memoDocIndex() {
  try {
    return docsLive().map(d => ({
      name: d.title || '无标题文档',
      path: folderName(d.folderId) || '未分组'
    }));
  } catch (e) { return []; }
}
/* 小记里的 [[文档]] / 关联文档点击 → 宿主打开对应文档 */
function bindMemoDocJump() {
  window.addEventListener('message', e => {
    const d = e.data;
    if (!d || d.type !== 'memo:openDoc') return;
    const doc = docsLive().find(x => (x.title || '') === d.title);
    if (doc) {
      if (state.view === 'notes' || state.view === 'todo' || state.view === 'schedule' || state.view === 'projects') {
        state.view = 'all';
        renderSidebar();
      }
      openDoc(doc.id);
    }
    else toast('没有找到文档：' + d.title);
  });
  window.addEventListener('message', e => {
    const d = e.data;
    if (!d || d.type !== 'todo:iconSearch') return;
    const reply = payload => { try { if (e.source) e.source.postMessage(Object.assign({ type: 'todo:iconSearch:reply', id: d.id }, payload), '*'); } catch (_) { } };
    (async () => {
      try {
        if (typeof inTauriShell !== 'function' || !inTauriShell()) throw new Error('在线图标搜索需要在桌面版中使用');
        const data = await tauriInvoke('icon_search', { source: d.source, query: d.query || '', page: d.page || 1, pageSize: d.pageSize || 48 });
        reply({ data: data });
      } catch (err) {
        reply({ error: String((err && err.message) || err || '图标搜索失败') });
      }
    })();
  });
}
function memoApi() {
  const f = document.querySelector('#notesPane iframe.memo-frame');
  try { return f && f.contentWindow ? f.contentWindow.MemoModule : null; } catch (e) { return null; }
}
function migrateMemoData() {
  if (state.memoData) return;
  const legacy = Array.isArray(state.quickNotes) ? state.quickNotes : [];
  const memos = legacy.map(n => ({
    id: n.id || uid('m'),
    content: String(n.text || '').trim(),
    images: [],
    pinned: !!n.pinned,
    createdAt: n.ts || Date.now(),
    updatedAt: n.updated || n.ts || Date.now()
  })).filter(m => m.content);
  state.memoData = { version: 1, memos };
}
function renderNotesPane() {
  const pane = $('#notesPane');
  if (!pane) return;
  migrateMemoData();
  const frame = pane.querySelector('iframe.memo-frame');
  if (frame) return;
  pane.innerHTML = '<iframe class="memo-frame" src="memo.html?embed=1&theme=' + effectiveTheme() + '" title="小记"></iframe>';
  const f = pane.querySelector('iframe');
  f.onload = () => {
    memoFrameReady = true;
    const api = memoApi();
    if (!api) return;
    try {
      api.setData(state.memoData || { version: 1, memos: [] });
      try { if (api.setDocs) api.setDocs(memoDocIndex()); } catch (e) { }
      try { if (api.setTheme) api.setTheme(effectiveTheme()); } catch (e) { }
      // 模块内每次变更写回笔记
      f.contentDocument.addEventListener('memo:change', () => {
        try {
          state.memoData = api.getData();
          persist();
          const cn = $('#cntNotes');
          if (cn) cn.textContent = (state.memoData.memos || []).length || '';
        } catch (e) { }
      });
      const cn = $('#cntNotes');
      if (cn) cn.textContent = ((state.memoData && state.memoData.memos) || []).length || '';
    } catch (e) { console.warn('[memo] 嵌入初始化失败', e); }
  };
}


/* ================= 待办 =================
   智能清单 + 自定义清单、日期/优先级/备注/星标、快速添加语法、进度与筛选、看板/列表双视图。 */
const TODO_GROUPS = ['待办', '进行中', '已完成'];
const TODO_PRIO = ['无', '高', '中', '低'];
const TODO_FILTERS = [
  { k: 'today', n: '今天', ic: '☀' },
  { k: 'next7', n: '最近 7 天', ic: '▤' },
  { k: 'all', n: '全部', ic: '☰' },
  { k: 'star', n: '已星标', ic: '★' },
  { k: 'done', n: '已完成', ic: '✓' }
];
const DEFAULT_TODO_PROJECTS = ['收集箱', '工作', '生活'];
function todoProjects() {
  return (state.todoProjects && state.todoProjects.length) ? state.todoProjects : DEFAULT_TODO_PROJECTS;
}
function todayKey(offset = 0) {
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function dueLabel(due) {
  if (!due) return '';
  if (due === todayKey(0)) return '今天';
  if (due === todayKey(1)) return '明天';
  if (due === todayKey(-1)) return '昨天';
  const p = String(due).split('-');
  return p.length === 3 ? `${+p[1]}月${+p[2]}日` : String(due);
}
/* 快速添加语法：今天/明天/后天、YYYY-MM-DD 或 M-D、!1~!3、#清单 */
function parseQuickTodo(raw) {
  let s = String(raw || '').trim();
  const out = { title: '', due: '', prio: 0, project: '' };
  s = s.replace(/#([^\s#]+)/g, (_m, t) => { out.project = t; return ' '; });
  s = s.replace(/!([1-3]|高|中|低)/g, (_m, t) => { out.prio = ({ '1': 1, '2': 2, '3': 3, '高': 1, '中': 2, '低': 3 })[t] || 0; return ' '; });
  let dm = null;
  if (/后天/.test(s)) { out.due = todayKey(2); s = s.replace(/后天/g, ' '); }
  else if (/明天/.test(s)) { out.due = todayKey(1); s = s.replace(/明天/g, ' '); }
  else if (/今天/.test(s)) { out.due = todayKey(0); s = s.replace(/今天/g, ' '); }
  else if ((dm = s.match(/(\d{4}-)?(\d{1,2})-(\d{1,2})/))) {
    const y = dm[1] ? +dm[1].slice(0, 4) : new Date().getFullYear();
    out.due = y + '-' + String(+dm[2]).padStart(2, '0') + '-' + String(+dm[3]).padStart(2, '0');
    s = s.replace(dm[0], ' ');
  }
  out.title = s.replace(/\s+/g, ' ').trim();
  return out;
}
function todoFiltered(items, filter, project) {
  const today = todayKey(0), d7 = todayKey(7);
  return items.filter(it => {
    if (project) return !it.done && (it.project || '') === project;
    switch (filter) {
      case 'today': return !it.done && !!it.due && it.due <= today;
      case 'next7': return !it.done && !!it.due && it.due <= d7;
      case 'star':  return !it.done && !!it.star;
      case 'done':  return !!it.done;
      default:      return !it.done;
    }
  });
}
function todoSorted(items, mode) {
  const arr = items.slice();
  const ord = v => ({ 1: 0, 2: 1, 3: 2, 0: 3 })[+v || 0];
  if (mode === 'prio') arr.sort((a, b) => ord(a.prio) - ord(b.prio) || (a.ts || 0) - (b.ts || 0));
  else if (mode === 'due') arr.sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || (a.ts || 0) - (b.ts || 0));
  else arr.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  return arr;
}

/* ================= 待办：todo.html（清单式待办模块） =================
   单文件模块用 iframe 嵌入；数据托管在 state.todoData（走 notes 自己的持久化）。
   右侧工具栏（#docFmt 那一行）由 notes 提供，交互与笔记保持一致。 */
let todoFrameReady = false;
function todoApi() {
  const f = document.querySelector('#todoPane iframe.todo-frame');
  try { return f && f.contentWindow ? f.contentWindow.TodoModule : null; } catch (e) { return null; }
}
/* 旧版 todoItems（标题/日期/优先级/分组）一次性迁移成 todo.html 的数据结构 */
function migrateTodoData() {
  if (state.todoData) return;
  const legacy = Array.isArray(state.todoItems) ? state.todoItems : [];
  // 待办默认工作区 / 看板阶段，与 todo.html normalizeState 保持一致
  const TODO_WS = [{ id: 'ws_work', name: '工作', icon: '💼', order: 0 }, { id: 'ws_life', name: '个人', icon: '🏠', order: 1 }];
  const TODO_STAGES = [
    { id: '', name: '未分组', color: '#c3c9d4', order: -1 },
    { id: 'st_todo', name: '待处理', color: '#8b93a7', order: 0 },
    { id: 'st_doing', name: '进行中', color: '#4772fa', order: 1 },
    { id: 'st_done', name: '已完成', color: '#2db26a', order: 2 }
  ];
  if (!legacy.length) {
    // 没有旧数据时给一份空白清单，不要把模块自带的示例任务灌进笔记
    state.todoData = {
      version: 2, workspaces: TODO_WS, stages: TODO_STAGES,
      lists: [{ id: 'inbox', name: '收集箱', icon: 'inbox', color: '#8b93a7', order: -1, workspaceId: 'ws_work' }],
      tasks: [], trash: [], sortMode: 'manual', completedOpen: true, viewMode: 'list', collapsed: {}, sidebarCollapsed: false
    };
    return;
  }
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':00';
  const now = new Date();
  const proj = [...new Set(legacy.map(x => String(x.project || '').trim()).filter(Boolean))];
  const colors = ['#3370ff', '#2fbf71', '#8b5cf6', '#f2a33c', '#e5484d', '#00b8d9'];
  const lists = [{ id: 'inbox', name: '收集箱', icon: 'inbox', color: '#8b93a7', order: -1, workspaceId: 'ws_work' }].concat(
    proj.map((name, i) => ({ id: 'l' + i, name, icon: '📋', color: colors[i % colors.length], order: i, workspaceId: 'ws_work' }))
  );
  const tasks = legacy.map((it, i) => {
    const li = proj.indexOf(String(it.project || '').trim());
    return {
      id: 't' + i, title: String(it.title || '未命名任务'), notes: String(it.note || ''),
      listId: li >= 0 ? 'l' + li : 'inbox',
      priority: it.prio ? Math.min(3, Math.max(1, 4 - Number(it.prio))) : 0,
      due: it.due ? String(it.due) + 'T09:00:00' : null,
      done: !!it.done, completedAt: it.done ? iso(now) : null,
      createdAt: iso(now), order: i, tags: [], subtasks: [], stageId: ''
    };
  });
  state.todoData = { version: 2, workspaces: TODO_WS, stages: TODO_STAGES, lists, tasks, trash: [], sortMode: 'manual', completedOpen: true, viewMode: 'board', collapsed: {}, sidebarCollapsed: false };
}
function renderTodoPane() {
  const pane = $('#todoPane');
  if (!pane) return;
  migrateTodoData();
  const frame = pane.querySelector('iframe.todo-frame');
  if (!frame) {
    pane.innerHTML = '<iframe class="todo-frame" src="todo.html?host=1" title="待办"></iframe>';
    const f = pane.querySelector('iframe');
    f.onload = () => {
      todoFrameReady = true;
      const api = todoApi();
      if (!api) return;
      try {
        if (state.todoData) {
          api.setData(state.todoData, true);
          // 首次灌入后把新版模块归一化的数据（workspaces / stages / trash 等）同步回宿主，避免每次重开都按旧结构灌
          try {
            const synced = api.getData();
            if (synced) { synced.__synced = true; state.todoData = synced; }
          } catch (e) { }
        }
        if (state.todoView === 'board') api.setMode('board');
        if (state.todoSort) api.setSort(state.todoSort);
        try { if (api.setTheme) api.setTheme(effectiveTheme()); } catch (e) { }
        // 主题跟随笔记（iframe 与主页面同源）
        try { api.setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'); } catch (e) { }
        // 模块内每次变更写回 notes 的数据
        api.onChange(() => {
          try {
            state.todoData = api.getData();
            state.todoData.__synced = true;
            state.todoView = api.getMode();
            state.todoSort = api.getSort();
            persist();
            scheduleNativeTodoNotifications();
            renderTodoFmt($('#dfInner'));
            const ct = $('#cntTodo');
            if (ct) ct.textContent = (state.todoData.tasks || []).filter(x => !x.done).length || '';
          } catch (e) { }
        });
      } catch (e) { console.warn('[todo] 嵌入初始化失败', e); }
      renderDocFmt();
    };
    return;
  }
  // 已有 iframe：首次外部数据变化（例如清空数据 / 从备份恢复）时重新灌一次
  if (todoFrameReady && state.todoData && !state.todoData.__synced) {
    try {
      const api = todoApi();
      if (api) { api.setData(state.todoData); state.todoData.__synced = true; }
    } catch (e) { }
  }
}

/* ================= 项目（projects.html 独立模块） =================
   单文件模块用 iframe 嵌入；数据托管在 state.projectsData（走笔记自己的持久化）。
   宿主把笔记 / 联系人 / 待办 / 日程作为目录注入模块，并接管新建与跳转动作。 */
let projectsFrameBound = false;
function projectsFrameWin() {
  const f = $('#projectsFrame');
  try { return f && f.contentDocument && f.contentWindow ? f.contentWindow : null; } catch (e) { return null; }
}
function projectsCatalog() {
  const todo = state.todoData || {};
  const listName = id => {
    const l = (todo.lists || []).find(x => x.id === id);
    return (l && l.name) || (id === 'inbox' ? '收集箱' : '');
  };
  const docs = docsLive().map(d => ({
    id: d.id, title: d.title || '无标题文档',
    folder: folderName(d.folderId) || '未分组',
    updated: d.updated || d.created || Date.now()
  }));
  const people = (state.people || []).map((name, i) => {
    let info = {};
    try { info = personProfile(name) || {}; } catch (e) { }
    return { id: 'p_' + i, name, dept: info.dept || '', role: info.role || '', email: info.email || '', phone: info.phone || '' };
  });
  const tasks = (todo.tasks || []).filter(t => t && !t.deleted).map(t => ({
    id: t.id, title: t.title || '未命名任务', done: !!t.done,
    due: t.due || null, priority: Number(t.priority) || 0,
    list: listName(t.listId), listId: t.listId || 'inbox'
  }));
  const events = (state.events || []).map(e => ({
    id: e.id, title: e.title || '未命名日程', start: e.start || '', end: e.end || '',
    allDay: !!e.allDay, color: e.color || '', place: e.place || ''
  }));
  return { docs, people, tasks, events };
}
function updateProjectsCount() {
  const cnt = $('#cntProjects');
  if (cnt) cnt.textContent = projectsEnabled() ? (((state.projectsData && state.projectsData.projects) || []).length || '') : '';
}
function handleProjectsAction(detail) {
  if (!detail || !detail.type) return;
  const p = detail.payload || detail;
  const nowIso = () => new Date().toISOString().slice(0, 19);
  if (detail.type === 'createDoc') {
    try { flushEditor(); } catch (e) { }
    const now = Date.now();
    const title = String(p.title || '').trim() || '无标题文档';
    const doc = {
      id: uid('d'), title, content: '<p><br></p>', folderId: null,
      star: false, tags: [], created: now, updated: now
    };
    state.docs.unshift(doc);
    persist(); try { renderSidebar(); } catch (e) { }
    detail.result = { doc: { id: doc.id, title: doc.title, updated: now } };
    return;
  }
  if (detail.type === 'createTask') {
    try { migrateTodoData(); } catch (e) { }
    const td = state.todoData;
    if (!td) return;
    td.tasks = td.tasks || [];
    const lists = td.lists || [];
    let listId = p.listId || p.listName || '';
    if (!listId || !lists.some(l => l.id === listId || l.name === listId)) {
      const inbox = lists.find(l => l.id === 'inbox') || lists[0];
      listId = inbox ? inbox.id : 'inbox';
    } else {
      const hit = lists.find(l => l.id === listId || l.name === listId);
      if (hit) listId = hit.id;
    }
    const maxOrder = td.tasks.reduce((m, t) => Math.max(m, Number(t.order) || 0), 0);
    const task = {
      id: p.id || uid('t'), title: String(p.title || '').trim() || '未命名任务', notes: '',
      listId, priority: Math.max(0, Math.min(3, Number(p.priority) || 0)),
      due: p.due || null, done: false, completedAt: null, createdAt: nowIso(),
      order: maxOrder + 1, tags: [], subtasks: [], stageId: ''
    };
    td.tasks.push(task);
    td.__synced = false;
    try { const api = todoApi(); if (api) { api.setData(td, true); td.__synced = true; } } catch (e) { }
    persist(); try { renderSidebar(); } catch (e) { }
    detail.result = { task: { id: task.id, title: task.title, due: task.due, priority: task.priority, done: false, list: (lists.find(l => l.id === listId) || {}).name || '收集箱' } };
    return;
  }
  if (detail.type === 'createEvent') {
    state.events = state.events || [];
    const ev = {
      id: p.id || uid('ev'), title: String(p.title || '').trim() || '未命名日程',
      start: String(p.start || ''), end: String(p.end || ''), allDay: !!p.allDay,
      place: String(p.place || ''), note: '', color: p.color || '#6b93ff', docIds: []
    };
    state.events.push(ev);
    persist();
    try { refreshScheduleIfOpen(); } catch (e) { }
    try { renderSidebar(); } catch (e) { }
    detail.result = { event: { id: ev.id, title: ev.title, start: ev.start, end: ev.end, allDay: ev.allDay, color: ev.color, place: ev.place } };
    return;
  }
  if (detail.type === 'toggleTask') {
    const td = state.todoData;
    const t = ((td && td.tasks) || []).find(x => x.id === p.id);
    if (t) {
      t.done = !!p.done;
      t.completedAt = t.done ? nowIso() : null;
      if (td) td.__synced = false;
      try { const api = todoApi(); if (api && td) { api.setData(td, true); td.__synced = true; } } catch (e) { }
      persist(); try { renderSidebar(); } catch (e) { }
      detail.result = { task: { id: t.id, done: t.done } };
    }
    return;
  }
  if (detail.type === 'openLink') {
    const url = String(p.url || '').trim();
    if (!url) return;
    try { openExternalHref(url); detail.result = true; } catch (e) { }
    return;
  }
  if (detail.type === 'openDoc') {
    const doc = getDoc(p.id);
    if (!doc || doc.deleted) { toast('这篇笔记已不存在'); renderProjectsPage(); return; }
    try { flushEditor(); } catch (e) { }
    state.view = 'all';
    const si = $('#searchInput'); if (si) si.value = '';
    const pp = $('#projectsPage'); if (pp) pp.hidden = true;
    document.querySelector('.main')?.classList.remove('projects-mode', 'contacts-mode', 'schedule-mode');
    openDoc(doc.id, { force: true, allowDeleted: false });
    renderSidebar();
    detail.result = true;
    return;
  }
  if (detail.type === 'openTodo') {
    state.view = 'todo';
    const si = $('#searchInput'); if (si) si.value = '';
    renderSidebar();
    const tid = p.taskId || p.id;
    let tries = 0;
    const timer = setInterval(() => {
      const api = todoApi();
      if (api && todoFrameReady) {
        clearInterval(timer);
        try { if (api.openTask && tid) api.openTask(tid); } catch (e) { }
      } else if (++tries > 40) { clearInterval(timer); }
    }, 80);
    detail.result = true;
    return;
  }
  if (detail.type === 'openSchedule') {
    const eid = p.eventId || p.id;
    const ev = (state.events || []).find(x => x.id === eid);
    if (!ev) { toast('该日程已不存在'); return; }
    try { const d = String(ev.start || '').slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d) && typeof schedDate !== 'undefined') schedDate = d; } catch (e) { }
    state.view = 'schedule';
    const si = $('#searchInput'); if (si) si.value = '';
    renderSidebar();
    setTimeout(() => { try { openEventEditor(ev); } catch (e) { } }, 120);
    detail.result = true;
    return;
  }
  if (detail.type === 'openContact') {
    const name = String(p.name || p.id || '').trim();
    if (!name) return;
    state.view = 'contacts';
    const si = $('#searchInput'); if (si) si.value = '';
    renderSidebar();
    let tries = 0;
    const timer = setInterval(() => {
      const w = contactsFrameWin();
      const app = w && w.contactsApp;
      if (app && app.openContact) {
        let found = false;
        try { found = app.openContact(name) !== false; } catch (e) { }
        if (found) { clearInterval(timer); return; }
      }
      if (++tries > 40) {
        clearInterval(timer);
        toast('未在联系人中找到「' + name + '」');
      }
    }, 90);
    detail.result = true;
    return;
  }
}
function bindProjectsFrame() {
  const f = $('#projectsFrame');
  if (!f) return;
  const doBind = () => {
    const w = projectsFrameWin();
    if (!w) return;
    const api = w.ProjectsModule;
    if (!api) return;
    try { api.setTheme(effectiveTheme()); } catch (e) { }
    if (!f._projectsDataSynced) {
      try {
        api.setData(state.projectsData && state.projectsData.version ? state.projectsData : { version: 1, projects: [], ui: {} });
        state.projectsData = api.getData();
      } catch (e) { }
      f._projectsDataSynced = true;
    }
    try { api.setCatalog(projectsCatalog()); } catch (e) { }
    if (f._projectsBound) return;
    f._projectsBound = true;
    try {
      const doc = w.document;
      doc.addEventListener('projects:change', () => {
        try {
          const api2 = w.ProjectsModule;
          if (!api2) return;
          state.projectsData = api2.getData();
          persist();
          updateProjectsCount();
        } catch (e) { }
      });
      doc.addEventListener('projects:action', e => {
        try { handleProjectsAction(e.detail || {}); } catch (err) { console.warn('[projects] action failed', err); }
      });
    } catch (e) { }
  };
  if (!projectsFrameBound) {
    projectsFrameBound = true;
    f.addEventListener('load', doBind);
  }
  try { if (f.contentDocument && f.contentDocument.readyState === 'complete') doBind(); } catch (e) { }
}
function renderProjectsPage() {
  if (state.view !== 'projects') return;
  if (!state.projectsData) state.projectsData = { version: 1, projects: [], ui: {} };
  const pane = $('#projectsPage');
  if (pane) pane.hidden = false;
  bindProjectsFrame();
  const w = projectsFrameWin();
  const api = w && w.ProjectsModule;
  if (api) {
    try { api.setCatalog(projectsCatalog()); api.setTheme(effectiveTheme()); } catch (e) { }
  }
}

/* ---------------- 待办工具条（与笔记工具栏同位置） ---------------- */
const TD_SEARCH_IC = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>';
function bindTodoPopOutside(box) {
  const pop = $('#tdPop', box);
  if (!pop || pop.hidden) return;
  const off = ev => {
    if (ev.target.closest('#tdPop') || ev.target.closest('[data-mf="tlists"]') || ev.target.closest('[data-mf="tsort"]')) return;
    pop.hidden = true;
    document.removeEventListener('pointerdown', off, true);
  };
  setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
}
function renderTodoFmt(box) {
  if (!box) return;
  box.classList.add('df-mode');
  bindModeMenuOutside();
  bindFullEsc();
  const api = todoApi();
  let view = state.todoViewCurrent || { type: 'today' };
  let sort = state.todoSort || 'manual';
  let mode = state.todoView || 'list';
  let lists = (state.todoData && state.todoData.lists) || [];
  try {
    if (api) {
      view = api.getView() || view;
      sort = api.getSort() || sort;
      mode = api.getMode() || mode;
      const d = api.getData();
      if (d && d.lists) lists = d.lists;
    }
  } catch (e) { }
  state.todoViewCurrent = view;
  const seg = (items, cur, attr, mf) =>
    '<div class="df-mode-seg">' + items.map(([k, t]) =>
      `<button class="df-mode-seg-btn${cur === k ? ' on' : ''}" ${attr}="${k}" data-mf="${mf}">${t}</button>`).join('') + '</div>';
  const SORT_LABEL = { manual: '手动', due: '按日期', priority: '按优先级', title: '按名称' };
  const listLabel = view.type === 'list'
    ? ((lists.find(l => l.id === view.id) || {}).name || '清单') : '清单';
  let html = seg([['today', '今天'], ['week', '最近 7 天'], ['inbox', '收集箱'], ['completed', '已完成']],
    view.type, 'data-tview', 'tview');
  html += `<span class="df-mode-sep"></span>`;
  html += `<button class="df-mode-btn wide" data-mf="tlists" title="切换清单">${IC('database')}<span class="df-td-lbl">${esc(listLabel)}</span>${IC('chev')}</button>`;
  html += `<span class="df-mode-grow"></span>`;
  html += `<label class="df-td-search">${TD_SEARCH_IC}<input id="tdSearch" placeholder="搜索任务…" value="${esc(state.todoQuery || '')}" spellcheck="false"></label>`;
  html += seg([['list', '列表'], ['board', '看板']], mode, 'data-tmode', 'tmode');
  html += `<button class="df-mode-btn wide" data-mf="tsort" title="排序">${IC('align')}<span class="df-td-lbl">${SORT_LABEL[sort] || '手动'}</span>${IC('chev')}</button>`;
  html += `<button class="df-mode-btn" data-mf="tnew" title="新建任务">${IC('plus')}</button>`;
  html += `<button class="df-mode-btn" data-mf="full" data-mode-full title="全屏">${FULL_IC}</button>`;
  html += `<div class="df-td-pop" id="tdPop" hidden></div>`;
  box.innerHTML = html;

  if (box.dataset.tdBound === '1') return;
  box.dataset.tdBound = '1';
  box.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  box.addEventListener('click', e => {
    const api2 = todoApi();
    const pop = $('#tdPop', box);
    const li = e.target.closest('[data-tlist]');
    if (li && api2) { api2.setView('list', li.dataset.tlist); renderTodoFmt(box); return; }
    if (e.target.closest('[data-tlistnew]') && api2) {
      const name = prompt('新建清单名称');
      if (name && name.trim()) {
        const id = api2.createList ? api2.createList(name.trim()) : null;
        if (id) api2.setView('list', id);
        renderTodoFmt(box);
      }
      return;
    }
    const so = e.target.closest('[data-tsort]');
    if (so && api2) { api2.setSort(so.dataset.tsort); renderTodoFmt(box); return; }
    const tv = e.target.closest('[data-tview]');
    if (tv && api2) { api2.setView('smart', tv.dataset.tview); renderTodoFmt(box); return; }
    const tm = e.target.closest('[data-tmode]');
    if (tm && api2) {
      // 「今天」视图只有列表（无日期列），要看板先切到有日期的「最近 7 天」
      if (tm.dataset.tmode === 'board' && view.type === 'today') api2.setView('smart', 'week');
      api2.setMode(tm.dataset.tmode);
      renderTodoFmt(box);
      return;
    }
    const mf = e.target.closest('[data-mf]');
    if (!mf) { if (pop) pop.hidden = true; return; }
    const kind = mf.dataset.mf;
    if (kind === 'full') { toggleModeFull(); return; }
    if (kind === 'tnew') { if (api2) api2.newTask(); return; }
    if (!api2 || !pop) return;
    if (kind === 'tlists') {
      let d = state.todoData;
      try { d = api2.getData() || d; } catch (e) { }
      const ls = (d && d.lists) || [];
      pop.innerHTML = '<div class="td-pop-head">清单</div>' +
        ls.map(l => `<button data-tlist="${esc(l.id)}" class="${view.type === 'list' && view.id === l.id ? 'on' : ''}">` +
          `<i style="--c:${esc(l.color || '#8b93a7')}"></i><span>${esc(l.name)}</span></button>`).join('') +
        '<div class="df-mi-sep"></div><button data-tlistnew="1"><span>＋ 新建清单</span></button>';
      pop.hidden = !pop.hidden;
      if (!pop.hidden) bindTodoPopOutside(box);
      return;
    }
    if (kind === 'tsort') {
      pop.innerHTML = '<div class="td-pop-head">排序</div>' +
        [['manual', '手动排序'], ['due', '按日期'], ['priority', '按优先级'], ['title', '按名称']]
          .map(([k, t]) => `<button data-tsort="${k}" class="${sort === k ? 'on' : ''}"><span>${t}</span></button>`).join('');
      pop.hidden = !pop.hidden;
      if (!pop.hidden) bindTodoPopOutside(box);
      return;
    }
  });
  box.addEventListener('input', e => {
    if (!e.target.matches('#tdSearch')) return;
    state.todoQuery = e.target.value;
    const api2 = todoApi();
    if (api2) api2.search(e.target.value);
  });
}

let lastMainView = '';
function showSchedulePane(on, prevView) {
  const pane = $('#schedulePane');
  const inner = document.querySelector('#docWrap .doc-inner');
  const fmt = $('#docFmt');
  if (!pane) return;
  pane.hidden = !on;
  if (inner) inner.style.display = on ? 'none' : '';
  if (fmt) fmt.style.display = on ? 'none' : '';
  if (!on) return;
  // 刚切到日程视图时把滚动位置归零：之前笔记停在底部的话，日程面板会被顶到看不见
  if (prevView !== 'schedule') {
    const wrap = $('#docWrap');
    if (wrap) wrap.scrollTop = 0;
  }
  pane.innerHTML = renderSchedule();
  scrollSchedTo9(pane);
  const rerender = () => { pane.innerHTML = renderSchedule(); scrollSchedTo9(pane); bind(); };
  const bind = () => {
    // 左侧迷你月历翻月
    $$('[data-smon]', pane).forEach(b => b.onclick = () => {
      schedMonth += (+b.dataset.smon);
      if (schedMonth < 0) schedMonth = 11;
      if (schedMonth > 11) schedMonth = 0;
      rerender();
    });
    // 点日期：切到该日（日/周视图即锚定，月视图跳月）
    $$('[data-sday]', pane).forEach(c => c.onclick = () => {
      const iso = c.dataset.sday;
      schedDate = iso;
      schedMonth = +iso.slice(5, 7) - 1;
      if (schedMode === 'day') { rerender(); }
      else if (schedMode === 'week') { rerender(); }
      else { schedMode = 'day'; rerender(); }
    });
    // 日/周/月视图切换
    $$('[data-smode]', pane).forEach(b => b.onclick = () => {
      schedMode = b.dataset.smode; rerender();
    });
    // 前后翻页（按视图粒度）
    $$('[data-snav]', pane).forEach(b => b.onclick = () => {
      const dir = +b.dataset.snav;
      if (schedMode === 'day') schedDate = dayAdd(schedAnchor(), dir);
      else if (schedMode === 'week') schedDate = dayAdd(schedAnchor(), dir * 7);
      else {
        schedMonth += dir;
        if (schedMonth < 0) { schedMonth = 11; schedDate = `${+schedAnchor().slice(0,4)-1}-12-01`; }
        if (schedMonth > 11) { schedMonth = 0; schedDate = `${+schedAnchor().slice(0,4)+1}-01-01`; }
        else schedDate = `${schedAnchor().slice(0,4)}-${String(schedMonth+1).padStart(2,'0')}-01`;
      }
      schedMonth = +schedAnchor().slice(5, 7) - 1;
      rerender();
    });
    const todayBtn = $('[data-stoday]', pane);
    if (todayBtn) todayBtn.onclick = () => {
      schedDate = schedToday();
      schedMonth = +schedDate.slice(5, 7) - 1;
      rerender();
    };
    // 点空白格新建（日/周视图按时间估算，月视图按当天）
    $$('.sc-wcol', pane).forEach(col => col.onclick = e => {
      if (e.target.closest('.sc-ev')) return;
      const top = e.clientY - col.getBoundingClientRect().top;
      const mins = Math.round(top / SCHED_H_H * 60 / 30) * 30;
      const hh = String(Math.floor(mins / 60)).padStart(2, '0');
      const mm = String(mins % 60).padStart(2, '0');
      openEventEditor({ start: `${col.dataset.daycol} ${hh}:${mm}`, end: `${col.dataset.daycol} ${String(Math.floor(mins/60)+1).padStart(2,'0')}:${mm}`, allDay: false, color: '#00b96b' });
    });
    // 日视图：点时间轴空白处按半小时吸附新建（点已有日程则编辑）
    const dayTrack = $('#scTrack', pane);
    if (dayTrack) dayTrack.onclick = e => {
      const evEl = e.target.closest('.sc-ev, .sc-allday .sc-ad');
      if (evEl) {
        const x = eventsAll().find(v => v.id === evEl.dataset.eid);
        if (x) openEventEditor(x);
        return;
      }
      const top = e.clientY - dayTrack.getBoundingClientRect().top;
      let mins = Math.round(top / SCHED_H_H * 60 / 30) * 30;
      mins = Math.max(0, Math.min(23 * 60 + 30, mins));
      const hh = String(Math.floor(mins / 60)).padStart(2, '0');
      const mm = String(mins % 60).padStart(2, '0');
      const endMins = Math.min(24 * 60, mins + 60);
      const eh = String(Math.floor(endMins / 60) % 24).padStart(2, '0');
      const em = String(endMins % 60).padStart(2, '0');
      openEventEditor({ start: `${schedDate} ${hh}:${mm}`, end: `${schedDate} ${eh}:${em}`, allDay: false, color: '#2fbf71' });
    };
    $$('.sc-mcell', pane).forEach(c => c.onclick = e => {
      const ev = e.target.closest('[data-eid]');
      if (ev) { const x = eventsAll().find(v => v.id === ev.dataset.eid); if (x) openEventEditor(x); return; }
      const d = c.dataset.mday;
      schedDate = d; schedMonth = +d.slice(5, 7) - 1; schedMode = 'day'; rerender();
    });
    // 新建
    const add = $('#scNew', pane);
    if (add) add.onclick = () => {
      const d = schedAnchor();
      openEventEditor({ start: `${d} 09:00`, end: `${d} 10:00`, allDay: false, color: '#00b96b' });
    };
    // 左侧订阅日历：勾选显示 / 隐藏对应日历的日程（隐藏不停止同步）
    $$('[data-calvis]', pane).forEach(cb => cb.onchange = () => {
      const sub = calSubs().find(s => s.id === cb.dataset.calvis);
      if (!sub) return;
      sub.visible = cb.checked;
      persist();
      try { renderSidebar(); } catch (e) { }
      const wrap = pane.querySelector('.sc-timewrap');
      const st = wrap ? wrap.scrollTop : 0;
      pane.innerHTML = renderSchedule();
      bind();
      requestAnimationFrame(() => { const w2 = pane.querySelector('.sc-timewrap'); if (w2) w2.scrollTop = st; });
      toast(sub.visible ? `已显示「${sub.name || '订阅日历'}」的日程` : `已隐藏「${sub.name || '订阅日历'}」的日程`);
    });
    const calMgr = $('[data-calmanage]', pane);
    if (calMgr) calMgr.onclick = () => openCalSubModal();
    // CalDAV 订阅：日程内只保留立即同步按钮（订阅管理入口在设置里）
    $$('[data-calsync]', pane).forEach(x => x.onclick = () => syncAllCalendars(true));
    // 点日程块 / 全天条 → 编辑
    $$('.sc-ev,.sc-ad', pane).forEach(r => r.onclick = e => {
      e.stopPropagation();
      const ev2 = eventsAll().find(x => x.id === r.dataset.eid);
      if (ev2) openEventEditor(ev2);
    });
    $$('[data-escdel]', pane).forEach(b => b.onclick = e => {
      e.stopPropagation();
      confirmBox({ title: '删除日程？', desc: '该日程将被删除。', ok: '删除' }).then(ok => {
        if (!ok) return;
        state.events = (state.events || []).filter(x => x.id !== b.dataset.escdel);
        persist(); rerender(); toast('日程已删除');
      });
    });
  };
  bind();
}
/* 宽松解析用户输入的日期：2026-12-12 / 2026/12/12 / 2026.12.12 / 12-12 / 12/12 → YYYY-MM-DD */
function normalizeDateStr(s) {
  const t = String(s || '').trim();
  if (!t) return '';
  let m = /^(\d{4})[-/.\年](\d{1,2})[-/.\月](\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${String(+m[2]).padStart(2, '0')}-${String(+m[3]).padStart(2, '0')}`;
  m = /^(\d{1,2})[-/.\月](\d{1,2})/.exec(t);
  if (m) return `${new Date().getFullYear()}-${String(+m[1]).padStart(2, '0')}-${String(+m[2]).padStart(2, '0')}`;
  return '';
}
function openEventEditor(ev) {
  const e = ev || { id: '', title: '', start: '', end: '', allDay: false, place: '', note: '', color: '#00b96b' };
  // 订阅日历同步来的事件只读：展示详情，不进入可编辑表单
  if (e.source === 'caldav') { openCalEventView(e); return; }
  const d0 = e.start ? e.start.slice(0, 10) : (schedSel || new Date().toISOString().slice(0, 10));
  const t0 = e.start && !e.allDay ? e.start.slice(11, 16) : '09:00';
  const t1 = e.end ? e.end.slice(11, 16) : '10:00';
  const colors = ['#00b96b', '#3370ff', '#ff8800', '#f54a45', '#8f959e'];
  const linkedDocs = (e.docIds || []).map(getDoc).filter(Boolean);
  openModal(`
    <h3>${ev ? '编辑日程' : '新建日程'}</h3>
    <div class="pc-form">
      <label><span>标题</span><input id="evTitle" value="${esc(e.title || '')}" placeholder="日程标题"></label>
      <label><span>日期</span><input id="evDate" placeholder="如 2026-12-12" spellcheck="false"></label>
      <label><span>时间</span><span class="ev-times"><input id="evStart" type="time" value="${t0}"><em>至</em><input id="evEnd" type="time" value="${t1}"></span></label>
      <label><span>地点</span><input id="evPlace" value="${esc(e.place || '')}" placeholder="地点 / 会议链接"></label>
      <label class="pc-note"><span>备注</span><textarea id="evNote" placeholder="备注">${esc(e.note || '')}</textarea></label>
      <label><span>颜色</span><span class="ev-colors">${colors.map(c => `<button class="ev-color${c === e.color ? ' on' : ''}" data-color="${c}" style="--c:${c}"></button>`).join('')}</span></label>
      <label><span>全天</span><input id="evAllDay" type="checkbox" ${e.allDay ? 'checked' : ''} style="width:auto;justify-self:start"></label>
      ${linkedDocs.length ? `<label class="pc-note"><span>关联笔记</span><span class="ev-docs">
        ${linkedDocs.map(d => `<a class="ev-doc" data-open="${esc(d.id)}">${esc(d.title || '无标题文档')}</a>`).join('')}
      </span></label>` : ''}
      <div class="pc-row"><span class="pc-row-lbl">参与人</span>
        <div class="ev-people-wrap">
          <div class="ev-contacts" id="evContacts"></div>
          <button type="button" class="ev-people-add" id="evPeopleAdd">＋ 选择联系人</button>
          <div class="ev-cpicker" id="evCPicker" hidden>
            <div class="ev-csearch"><span class="ev-csearch-ic">${calEvIcon('search')}</span><input type="search" id="evCPSearch" placeholder="搜索猫笔记联系人" autocomplete="off"></div>
            <div class="ev-cpicker-list" id="evCPList"></div>
            <div class="ev-cphd"><span class="ev-cp-tip">点击联系人添加或移除</span><button type="button" class="mbtn ev-cpdone" id="evCPDone">完成</button></div>
          </div>
        </div>
      </div>
    </div>
    <div class="modal-acts">${ev && e.id ? '<button class="mbtn ev-del" id="evDelete">删除日程</button>' : ''}<button class="mbtn" data-close>取消</button><button class="mbtn primary" id="evSave">保存</button></div>`, b => {
    $$('[data-close]', b).forEach(x => x.onclick = closeModal);
    let color = e.color || '#00b96b';
    $$('.ev-color', b).forEach(x => x.onclick = () => {
      color = x.dataset.color;
      $$('.ev-color', b).forEach(y => y.classList.toggle('on', y === x));
    });
    // 日期：直接输入（不弹日历组件），支持 2026-12-12 / 2026/12/12 / 12-12 等写法
    let pickedDate = d0;
    const dateI = $('#evDate', b);
    if (dateI) {
      dateI.value = d0;
      dateI.oninput = () => { pickedDate = normalizeDateStr(dateI.value) || d0; };
    }
    const allDay = $('#evAllDay', b);
    const stI = $('#evStart', b), enI = $('#evEnd', b);
    const syncAllDay = () => {
      const on = !!(allDay && allDay.checked);
      if (stI) stI.disabled = on;
      if (enI) enI.disabled = on;
    };
    if (allDay) allDay.onchange = syncAllDay;
    syncAllDay();
    $$('.ev-doc', b).forEach(a => a.onclick = () => { closeModal(); openDoc(a.dataset.open); });
    // 本地日程参与人：从猫笔记联系人中选择（支持搜索、多选、移除）
    const contactsList = cloudcatContacts();
    const contactNameSet = new Set(contactsList.map(c => c.name));
    const peopleSet = new Set((e.contacts || []).filter(Boolean));
    const peopleBox = $('#evContacts', b), cpicker = $('#evCPicker', b), cpList = $('#evCPList', b), cpSearch = $('#evCPSearch', b);
    const renderPeople = () => {
      if (!peopleBox) return;
      if (!peopleSet.size) { peopleBox.innerHTML = '<span class="ev-people-empty">未添加参与人</span>'; return; }
      peopleBox.innerHTML = Array.from(peopleSet).map(n => `<span class="ev-contact${contactNameSet.has(n) ? '' : ' plain'}" title="${contactNameSet.has(n) ? '猫笔记联系人' : '同步自外部日历'}">${avatarHTML(n)}<span class="ev-contact-nm">${esc(n)}</span><button type="button" class="ev-contact-x" data-evdel="${esc(n)}" title="移除 ${esc(n)}">×</button></span>`).join('');
      $$('[data-evdel]', peopleBox).forEach(x => x.onclick = evt => {
        evt.preventDefault(); evt.stopPropagation();
        peopleSet.delete(x.dataset.evdel);
        renderPeople(); renderCPList(cpSearch ? cpSearch.value : '');
      });
    };
    const renderCPList = q => {
      if (!cpList) return;
      if (!contactsList.length) { cpList.innerHTML = '<div class="clk-empty">还没有猫笔记联系人，可以先到「联系人」页添加。</div>'; return; }
      const k = String(q || '').trim().toLowerCase();
      const list = contactsList.filter(c => !k || [c.name, c.dept, c.company, c.phone, c.email].some(v => String(v || '').toLowerCase().includes(k)));
      if (!list.length) { cpList.innerHTML = '<div class="clk-empty">没有匹配的联系人</div>'; return; }
      cpList.innerHTML = list.map(c => `<button type="button" class="ev-cp-row${peopleSet.has(c.name) ? ' on' : ''}" data-evcname="${esc(c.name)}">
        <span class="ev-cp-av">${avatarHTML(c.name)}</span>
        <span class="ev-cp-info"><b>${esc(c.name)}</b><em>${esc([c.dept, c.company, c.phone].filter(Boolean).join(' · ') || '猫笔记联系人')}</em></span>
        <span class="ev-cp-check">${peopleSet.has(c.name) ? '✓' : ''}</span>
      </button>`).join('');
      $$('.ev-cp-row', cpList).forEach(row => row.onclick = () => {
        const n = row.dataset.evcname;
        if (peopleSet.has(n)) peopleSet.delete(n); else peopleSet.add(n);
        renderPeople(); renderCPList(cpSearch ? cpSearch.value : '');
      });
    };
    renderPeople(); renderCPList('');
    const addBtn = $('#evPeopleAdd', b);
    if (addBtn && cpicker) addBtn.onclick = () => {
      cpicker.hidden = !cpicker.hidden;
      if (!cpicker.hidden) { renderCPList(cpSearch ? cpSearch.value : ''); setTimeout(() => { try { cpSearch.focus(); } catch (err) { } }, 0); }
    };
    if (cpSearch) cpSearch.oninput = () => renderCPList(cpSearch.value);
    const cpDone = $('#evCPDone', b);
    if (cpDone && cpicker) cpDone.onclick = () => { cpicker.hidden = true; };
    $('#evSave', b).onclick = () => {
      const title = ($('#evTitle', b).value || '').trim() || '未命名日程';
      const date = normalizeDateStr(dateI && dateI.value) || pickedDate || d0;
      const isAll = !!(allDay && allDay.checked);
      const st = isAll ? date : `${date} ${($('#evStart', b).value || '09:00')}`;
      const en = isAll ? date : `${date} ${($('#evEnd', b).value || '')}`;
      const data = { id: e.id || uid('ev'), title, start: st, end: en, allDay: isAll,
        place: ($('#evPlace', b).value || '').trim(), note: ($('#evNote', b).value || '').trim(), color };
      const participants = Array.from(peopleSet);
      if (participants.length) data.contacts = participants;
      state.events = state.events || [];
      const i = state.events.findIndex(x => x.id === data.id);
      const prevRec = i >= 0 ? state.events[i] : null;
      const meta = prevRec || e;
      if (meta && meta.fromCalId) { data.fromCalId = meta.fromCalId; data.fromCalEv = meta.fromCalEv; }
      if (i >= 0) state.events[i] = data; else state.events.push(data);
      persist(); closeModal();
      if (state.view === 'schedule') renderSidebar();
      toast(ev ? '日程已更新' : '日程已创建');
    };
    // 删除本地创建的日程（外部订阅日程仍保持只读，不在此处删除）
    const delBtn = $('#evDelete', b);
    if (delBtn) delBtn.onclick = async () => {
      const yes = await confirmBox({ title: '删除日程？', desc: '该日程将从云猫笔记本地日历中移除，删除后不可恢复。', ok: '删除' });
      if (!yes) { openEventEditor(e); return; }
      state.events = (state.events || []).filter(x => x.id !== e.id);
      persist(); closeModal();
      try { renderSidebar(); } catch (err) { }
      try { refreshScheduleIfOpen(); } catch (err) { }
      toast('日程已删除');
    };
  });
}
/* 编辑器里引用日程：插入 chip，点开可看详情 */
function openEventPicker() {
  // 弹窗会带走选区：先把当前光标位置存下来，插入 chip 前恢复，
  // 否则 insertChipAtCaret 找不到选区会退回到「文档末尾」，表格内引用就会跑到表格外。
  const saved = (() => {
    const sel = getSelection();
    if (sel && sel.rangeCount && isInEditor(sel.anchorNode)) return sel.getRangeAt(0).cloneRange();
    return null;
  })();
  const evs = eventsAll();
  const rows = evs.length ? evs.map(e => `<div class="wk-item" data-kind="event" data-eid="${e.id}">
      <span class="wk-ico"><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${eventColor(e)}"></i></span>
      <span class="wk-t">${esc(e.title || '未命名日程')}</span>
      <span class="wk-s">${esc((e.start || '').slice(5, 16).replace('T', ' '))}</span></div>`).join('')
    : '<div class="wk-empty">还没有日程，先在「日程」里新建</div>';
  openModal(`<h3>引用日程</h3><p>选择一条日程插入到正文，点击可查看详情。</p>
    <div id="wkBox"><div class="wk-list" id="wkEvents">${rows}</div></div>
    <div class="modal-acts"><button class="mbtn" data-close>取消</button></div>`, b => {
    $$('[data-close]', b).forEach(x => x.onclick = closeModal);
    $$('#wkEvents .wk-item', b).forEach(el => el.onclick = () => {
      const e = eventsAll().find(x => x.id === el.dataset.eid);
      closeModal();
      if (saved) restoreRange(saved);      // 恢复打开面板前的位置（表格单元格内也能正确插入）
      if (e) insertEventChip(e);
    });
  });
}
function insertEventChip(ev) {
  const node = document.createElement('span');
  node.className = 'cc-chip cc-event';
  node.setAttribute('contenteditable', 'false');
  node.dataset.eid = ev.id;
  node.style.cssText = `--c:${eventColor(ev)}`;
  node.innerHTML = `<span class="cc-ico"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.2v3.4M16 3.2v3.4"/></svg></span><span class="cc-txt">${esc(ev.title || '日程')}</span>`;
  insertChipAtCaret(node);
  // 在笔记里引用日程 = 一次「添加笔记」的操作：把当前笔记记进日程的关联文档，
  // 日程侧就能看到「这条日程被哪些笔记记录过」。
  linkDocToEvent(ev.id, activeDocId);
  markDirty();
  toast('已引用日程，并记录到该日程');
}
/* =========================================================
   CalDAV 日历订阅（V4.2.0）
   - Rust 侧 caldav_request 发 HTTP（绕开 WebView CORS），前端解析 XML 与 iCalendar
   - 订阅配置存 state.calSubs[]；同步后的事件以 source:'caldav' 写入 state.events（只读）
   ========================================================= */
const CAL_PAST_DAYS = 90, CAL_FUTURE_DAYS = 365;
const CAL_COLORS = ['#3370ff', '#00b96b', '#ff8800', '#f54a45', '#7b61ff', '#00a6a6'];
const CAL_NS = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"';
function calPad2(n) { return String(n).padStart(2, '0'); }
function calHash(str) {
  let h = 5381;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
function calErrMsg(e) {
  const s = String(e && e.message ? e.message : e || '');
  return s.replace(/^Error:\s*/, '') || '未知错误';
}
function calLocalDateStr(ms) { const d = new Date(ms); return `${d.getFullYear()}-${calPad2(d.getMonth() + 1)}-${calPad2(d.getDate())}`; }
function calLocalDTStr(ms) { const d = new Date(ms); return `${calLocalDateStr(ms)} ${calPad2(d.getHours())}:${calPad2(d.getMinutes())}`; }
function calFmtTs(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const sameY = d.getFullYear() === new Date().getFullYear();
  return `${sameY ? '' : d.getFullYear() + '-'}${calPad2(d.getMonth() + 1)}-${calPad2(d.getDate())} ${calPad2(d.getHours())}:${calPad2(d.getMinutes())}`;
}

/* ---------- 时区 / 日期 ---------- */
function calTzOffsetMs(tz, ms) {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
    const p = {};
    for (const x of dtf.formatToParts(new Date(ms))) p[x.type] = x.value;
    const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second);
    return asUTC - ms;
  } catch (e) { return null; }
}
function calZonedMs(y, mo, d, hh, mi, ss, tz) {
  const guess = Date.UTC(y, mo - 1, d, hh, mi, ss);
  let off = calTzOffsetMs(tz, guess);
  if (off == null) return null;
  let ms = guess - off;
  const off2 = calTzOffsetMs(tz, ms);
  if (off2 != null && off2 !== off) ms = guess - off2;
  return ms;
}
/* 解析 iCalendar 日期/时间值：20261218T090000Z / 20261218T090000 / 20261218 / TZID */
function icsDateMs(v, params) {
  const s = String(v || '').trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(s);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (!m[4]) return { allDay: true, ms: new Date(y, mo - 1, d).getTime() };
  const hh = +m[4], mi = +m[5], ss = +(m[6] || 0);
  if (m[7] === 'Z') return { allDay: false, ms: Date.UTC(y, mo - 1, d, hh, mi, ss) };
  const tzid = params && params.TZID;
  if (tzid) {
    const ms = calZonedMs(y, mo, d, hh, mi, ss, tzid);
    if (ms != null) return { allDay: false, ms };
  }
  return { allDay: false, ms: new Date(y, mo - 1, d, hh, mi, ss).getTime() };
}
function icsDurationMs(v) {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(String(v || '').trim());
  if (!m) return null;
  return ((+m[1] || 0) * 7 * 86400 + (+m[2] || 0) * 86400 + (+m[3] || 0) * 3600 + (+m[4] || 0) * 60 + (+m[5] || 0)) * 1000;
}
function icsEndMs(r, st) {
  if (r.DTEND) {
    const e = icsDateMs(r.DTEND.val, r.DTEND.params);
    if (e) return { ms: e.ms, allDay: st.allDay };
  }
  if (r.DURATION) {
    const d = icsDurationMs(r.DURATION.val);
    if (d != null) return { ms: st.ms + d, allDay: st.allDay };
  }
  return { ms: st.ms + (st.allDay ? 86400000 : 3600000), allDay: st.allDay };
}

/* ---------- iCalendar 解析 ---------- */
function icsUnfold(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
}
function icsUnescape(s) {
  return String(s || '').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}
function icsParse(text) {
  const lines = icsUnfold(text).split('\n');
  const events = [];
  const stack = [];
  let cur = null;
  for (const line of lines) {
    if (!line) continue;
    if (/^BEGIN:/i.test(line)) {
      const comp = line.slice(6).trim().toUpperCase();
      stack.push(comp);
      if (comp === 'VEVENT') cur = { exdates: [], rdates: [] };
      continue;
    }
    if (/^END:/i.test(line)) {
      const comp = line.slice(4).trim().toUpperCase();
      stack.pop();
      if (comp === 'VEVENT' && cur) { events.push(cur); cur = null; }
      continue;
    }
    if (!cur || stack[stack.length - 1] !== 'VEVENT') continue;
    // 按第一个不在引号内的冒号切分 name;params:value
    let idx = -1, inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') inQ = !inQ;
      else if (ch === ':' && !inQ) { idx = i; break; }
    }
    if (idx < 0) continue;
    const head = line.slice(0, idx), val = line.slice(idx + 1);
    const parts = head.split(';');
    const name = parts[0].trim().toUpperCase();
    const params = {};
    for (let i = 1; i < parts.length; i++) {
      const eq = parts[i].indexOf('=');
      if (eq > 0) params[parts[i].slice(0, eq).trim().toUpperCase()] = parts[i].slice(eq + 1).trim().replace(/^"|"$/g, '');
    }
    if (name === 'EXDATE') cur.exdates.push({ val, params });
    else if (name === 'RDATE') cur.rdates.push({ val, params });
    else if (name === 'ATTENDEE') { if (!cur.attendees) cur.attendees = []; cur.attendees.push({ val, params }); }
    else if (name === 'BEGIN' || name === 'END') { /* ignore */ }
    else cur[name] = { val, params };
  }
  return events;
}
function parseRRule(v) {
  const r = {};
  String(v || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) r[p.slice(0, i).trim().toUpperCase()] = p.slice(i + 1).trim();
  });
  return r;
}
/* 展开 RRULE：按天遍历匹配，支持 DAILY/WEEKLY/MONTHLY/YEARLY + INTERVAL/COUNT/UNTIL/BYDAY/BYMONTHDAY/BYMONTH */
function expandRRule(startMs, allDay, rule, exKeys, winStart, winEnd) {
  const out = [];
  const sd = new Date(startMs);
  const startY = sd.getFullYear(), startMo = sd.getMonth(), startD = sd.getDate();
  const startH = sd.getHours(), startMi = sd.getMinutes(), startS = sd.getSeconds();
  const freq = String(rule.FREQ || '').toUpperCase();
  if (!freq) return [startMs];
  const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10) || 1);
  const count = rule.COUNT ? (parseInt(rule.COUNT, 10) || 0) : 0;
  const untilParsed = rule.UNTIL ? icsDateMs(rule.UNTIL, {}) : null;
  const untilMs = untilParsed ? untilParsed.ms : null;
  const byday = String(rule.BYDAY || '').split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const m = /^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/i.exec(s);
    if (!m) return null;
    return { ord: m[1] ? parseInt(m[1], 10) : 0, wd: ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].indexOf(m[2].toUpperCase()) };
  }).filter(Boolean);
  const bymd = String(rule.BYMONTHDAY || '').split(',').map(s => parseInt(s.trim(), 10)).filter(n => Number.isFinite(n));
  const bymo = String(rule.BYMONTH || '').split(',').map(s => parseInt(s.trim(), 10)).filter(n => Number.isFinite(n));
  const startWeekday = (sd.getDay() + 6) % 7;
  const startWeekMs = new Date(startY, startMo, startD - startWeekday).getTime();
  const wEnd = new Date(winEnd);
  const hardEnd = new Date(wEnd.getFullYear(), wEnd.getMonth(), wEnd.getDate()).getTime();
  const keyOf = ms => allDay ? calLocalDateStr(ms) : calLocalDTStr(ms);
  let produced = 0, guard = 0;
  let cursor = new Date(startY, startMo, startD);
  const matchBydayInMonth = (y, mo, d, wd) => {
    const first = new Date(y, mo, 1);
    const firstWd = (first.getDay() + 6) % 7;
    const dim = new Date(y, mo + 1, 0).getDate();
    const lastWd = (new Date(y, mo, dim).getDay() + 6) % 7;
    return byday.some(b => {
      if (b.wd !== wd) return false;
      if (!b.ord) return true;
      const firstDay = 1 + ((b.wd - firstWd + 7) % 7);
      const lastDay = dim - ((lastWd - b.wd + 7) % 7);
      if (b.ord > 0) return d === firstDay + (b.ord - 1) * 7;
      return d === lastDay + (b.ord + 1) * 7;
    });
  };
  while (guard++ < 30000) {
    if (cursor.getTime() > hardEnd) break;
    const y = cursor.getFullYear(), mo = cursor.getMonth(), d = cursor.getDate();
    const wd = (cursor.getDay() + 6) % 7;
    let match = false;
    if (freq === 'DAILY') {
      const diffDays = Math.round((new Date(y, mo, d).getTime() - new Date(startY, startMo, startD).getTime()) / 86400000);
      match = diffDays % interval === 0;
      if (match && byday.length) match = byday.some(b => b.wd === wd);
      if (match && bymd.length) match = bymd.includes(d);
      if (match && bymo.length) match = bymo.includes(mo + 1);
    } else if (freq === 'WEEKLY') {
      const wkDiff = Math.round((new Date(y, mo, d - wd).getTime() - startWeekMs) / 86400000 / 7);
      match = wkDiff % interval === 0;
      if (match) match = byday.length ? byday.some(b => b.wd === wd) : wd === startWeekday;
    } else if (freq === 'MONTHLY') {
      const mDiff = (y - startY) * 12 + (mo - startMo);
      match = mDiff >= 0 && mDiff % interval === 0;
      if (match) {
        if (byday.length) match = matchBydayInMonth(y, mo, d, wd);
        else if (bymd.length) {
          const dim = new Date(y, mo + 1, 0).getDate();
          match = bymd.some(n => n > 0 ? d === n : d === dim + 1 + n);
        } else match = d === startD;
      }
    } else if (freq === 'YEARLY') {
      const yDiff = y - startY;
      match = yDiff >= 0 && yDiff % interval === 0;
      if (match) match = bymo.length ? bymo.includes(mo + 1) : mo === startMo;
      if (match) {
        if (byday.length) match = matchBydayInMonth(y, mo, d, wd);
        else if (bymd.length) {
          const dim = new Date(y, mo + 1, 0).getDate();
          match = bymd.some(n => n > 0 ? d === n : d === dim + 1 + n);
        } else match = d === startD;
      }
    }
    if (match) {
      const occMs = allDay ? new Date(y, mo, d).getTime() : new Date(y, mo, d, startH, startMi, startS).getTime();
      if (untilMs != null && occMs > untilMs) break;
      produced++;
      if (count && produced > count) break;
      if (occMs >= winStart && occMs <= winEnd && !(exKeys && exKeys.has(keyOf(occMs)))) out.push(occMs);
      if (count && produced >= count) break;
    }
    cursor = new Date(y, mo, d + 1);
  }
  // DTSTART 始终是重复集合的一员（即使不满足 BYDAY 等规则）
  if (startMs >= winStart && startMs <= winEnd && !(exKeys && exKeys.has(keyOf(startMs)))) {
    if (!out.some(x => keyOf(x) === keyOf(startMs))) out.unshift(startMs);
  }
  return out;
}
/* ---------- ICS 人员 / 会议链接提取 ---------- */
function icsExtractUrl(text) {
  const m = /(https?:\/\/[^\s<>"']+)/i.exec(String(text || ''));
  return m ? m[1].replace(/[),.;]+$/, '') : '';
}
function icsPerson(val, params, status) {
  const email = String(val || '').replace(/^mailto:/i, '').trim();
  let name = params && params.CN ? icsUnescape(params.CN) : '';
  if (!name && params && params.X_NAME) name = icsUnescape(params.X_NAME);
  if (!name && email) name = email.split('@')[0];
  return { name: name || '未命名', email: email, status: String(status || '').toUpperCase() };
}
function icsAttendeesOf(r) {
  return (r.attendees || []).map(function(a) {
    const p = icsPerson(a.val, a.params, a.params && a.params.PARTSTAT);
    p.role = String((a.params && a.params.ROLE) || '').toUpperCase();
    return p;
  }).filter(function(p){ return p.name || p.email; });
}
function icsOrganizerOf(r, attendees) {
  if (r.ORGANIZER) {
    const o = icsPerson(r.ORGANIZER.val, r.ORGANIZER.params, '');
    if (o.name || o.email) return { name: o.name, email: o.email };
  }
  const chair = (attendees || []).find(function(a){ return a.role === 'CHAIR'; });
  return chair ? { name: chair.name, email: chair.email } : null;
}
function icsMeetingUrlOf(r, note, place) {
  const cands = [];
  if (note) cands.push(icsExtractUrl(note));
  if (place) cands.push(icsExtractUrl(place));
  if (r.URL && r.URL.val) cands.push(String(r.URL.val).replace(/^mailto:/i, '').trim());
  const list = cands.filter(Boolean);
  return list.find(function(u){ return /(vc\.|video|meeting|zoom\.|meet\.|teams\.|webinar)/i.test(u); }) || list[0] || '';
}

/* 把一段 ICS 文本解析为日程条目（已展开重复、已应用 EXDATE / RECURRENCE-ID 覆盖） */
function parseCalIcsToEvents(icsText, sub) {
  const raw = icsParse(icsText);
  const winStart = Date.now() - CAL_PAST_DAYS * 86400000;
  const winEnd = Date.now() + CAL_FUTURE_DAYS * 86400000;
  const color = sub.color || CAL_COLORS[0];
  const out = [];
  const masters = new Map(), overrides = new Map();
  for (const r of raw) {
    const uid = (r.UID && r.UID.val) || ('noid-' + calHash(r.SUMMARY ? r.SUMMARY.val : ''));
    r._uid = uid;
    if (r['RECURRENCE-ID']) {
      const rid = icsDateMs(r['RECURRENCE-ID'].val, r['RECURRENCE-ID'].params);
      if (rid) {
        const k = rid.allDay ? calLocalDateStr(rid.ms) : calLocalDTStr(rid.ms);
        if (!overrides.has(uid)) overrides.set(uid, new Map());
        overrides.get(uid).set(k, r);
      }
    } else masters.set(uid, r);
  }
  const build = (r, startMs, endMs, allDay) => {
    const title = icsUnescape(r.SUMMARY ? r.SUMMARY.val : '') || '未命名日程';
    const place = icsUnescape(r.LOCATION ? r.LOCATION.val : '');
    const note = icsUnescape(r.DESCRIPTION ? r.DESCRIPTION.val : '');
    const attendees = icsAttendeesOf(r);
    const organizer = icsOrganizerOf(r, attendees);
    const meetingUrl = icsMeetingUrlOf(r, note, place);
    const people = { organizer: organizer, attendees: attendees, meetingUrl: meetingUrl };
    const evs = [];
    if (allDay) {
      const d0 = new Date(startMs), d1 = new Date(endMs);
      const day0 = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()).getTime();
      const day1 = new Date(d1.getFullYear(), d1.getMonth(), d1.getDate()).getTime();
      let days = Math.round((day1 - day0) / 86400000);
      if (days < 1) days = 1;
      if (days > 366) days = 366;
      for (let i = 0; i < days; i++) {
        const ds = calLocalDateStr(day0 + i * 86400000);
        evs.push(Object.assign({
          id: 'cal_' + sub.id + '_' + calHash(r._uid + '|' + ds), title, start: ds, end: ds, allDay: true,
          place, note, color, source: 'caldav', calId: sub.id, uid: r._uid
        }, people));
      }
    } else {
      const st = calLocalDTStr(startMs), en = calLocalDTStr(endMs);
      evs.push(Object.assign({
        id: 'cal_' + sub.id + '_' + calHash(r._uid + '|' + st), title, start: st, end: en, allDay: false,
        place, note, color, source: 'caldav', calId: sub.id, uid: r._uid
      }, people));
    }
    return evs;
  };
  const uids = new Set([...masters.keys(), ...overrides.keys()]);
  for (const uid of uids) {
    const m = masters.get(uid);
    const ovMap = overrides.get(uid) || new Map();
    if (m && String(m.STATUS && m.STATUS.val || '').toUpperCase() !== 'CANCELLED') {
      const st = icsDateMs(m.DTSTART && m.DTSTART.val, m.DTSTART && m.DTSTART.params);
      if (st) {
        const en = icsEndMs(m, st);
        const allDay = st.allDay;
        const durMs = Math.max(en.ms - st.ms, allDay ? 86400000 : 0);
        const rule = m.RRULE ? parseRRule(m.RRULE.val) : null;
        const exKeys = new Set();
        for (const x of (m.exdates || [])) {
          for (const piece of String(x.val || '').split(',')) {
            const p = icsDateMs(piece, x.params);
            if (p) exKeys.add(p.allDay ? calLocalDateStr(p.ms) : calLocalDTStr(p.ms));
          }
        }
        if (!rule) {
          if (en.ms >= winStart && st.ms <= winEnd) out.push(...build(m, st.ms, en.ms, allDay));
        } else {
          const occ = expandRRule(st.ms, allDay, rule, exKeys, winStart, winEnd);
          for (const oms of occ) {
            const key = allDay ? calLocalDateStr(oms) : calLocalDTStr(oms);
            if (ovMap.has(key)) continue;
            out.push(...build(m, oms, oms + durMs, allDay));
          }
        }
      }
    }
    for (const o of ovMap.values()) {
      if (String(o.STATUS && o.STATUS.val || '').toUpperCase() === 'CANCELLED') continue;
      const st = icsDateMs(o.DTSTART && o.DTSTART.val, o.DTSTART && o.DTSTART.params);
      if (!st) continue;
      const en = icsEndMs(o, st);
      if (en.ms < winStart || st.ms > winEnd) continue;
      out.push(...build(o, st.ms, en.ms, st.allDay));
    }
  }
  const map = new Map();
  for (const e of out) map.set(e.id, e);
  return [...map.values()];
}

/* ---------- CalDAV 网络（经 Rust 侧发请求） ---------- */
async function caldavReq(method, url, sub, body, depth) {
  if (!inTauriShell()) throw new Error('订阅同步需要在桌面端使用');
  const args = {
    method: String(method || 'GET').toUpperCase(),
    url: String(url || ''),
    username: (sub && sub.username) || '',
    password: (sub && sub.password) || '',
    body: body || '',
    depth: depth || ''
  };
  let res;
  try { res = await tauriInvoke('caldav_request', args); }
  catch (e) { throw new Error(calErrMsg(e)); }
  let obj = res;
  if (typeof res === 'string') { try { obj = JSON.parse(res); } catch (e) { throw new Error('日历服务器响应解析失败'); } }
  if (!obj || typeof obj !== 'object') throw new Error('日历服务器响应为空');
  return obj;
}
function xmlAll(root, local) {
  const out = [];
  if (!root || !root.getElementsByTagName) return out;
  const all = root.getElementsByTagName('*');
  const lc = String(local || '').toLowerCase();
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const name = String(el.localName || el.nodeName || '').replace(/^.*:/, '').toLowerCase();
    if (name === lc) out.push(el);
  }
  return out;
}
function xmlText(el) { return el ? String(el.textContent || '').trim() : ''; }
function xmlHref(doc, local) {
  const el = xmlAll(doc, local)[0];
  if (!el) return '';
  const hrefs = xmlAll(el, 'href');
  return hrefs.length ? xmlText(hrefs[0]) : xmlText(el);
}
function xmlDocOf(text) {
  try { return new DOMParser().parseFromString(String(text || ''), 'application/xml'); }
  catch (e) { return null; }
}
function absUrl(base, href) {
  try { return new URL(String(href || ''), String(base || '')).toString(); }
  catch (e) { return String(href || ''); }
}
function calAuthErr(status) {
  if (status === 401) return new Error('认证失败（HTTP 401）：请检查用户名 / 密码（部分日历服务需填 CalDAV 专用密码）');
  return null;
}
function calForbiddenErr() {
  return new Error('无权限访问该日历（HTTP 403）：请填写完整日历地址（形如 https://<服务域名>/calendars/<随机字符>/），并使用 CalDAV 专用密码');
}
function calOriginUrl(u) {
  try { return new URL(u).origin + '/'; } catch (e) { return String(u || ''); }
}
function normalizeCalUrl(u) {
  let s = String(u || '').trim();
  if (/^webcal:\/\//i.test(s)) s = 'https://' + s.slice(9);
  if (/\/calendars\/[^/?#]+$/i.test(s)) s += '/';
  return s;
}
const CAL_PROPFIND_PRINCIPAL = `<?xml version="1.0" encoding="utf-8"?><d:propfind ${CAL_NS}><d:prop><d:current-user-principal/><c:calendar-home-set/></d:prop></d:propfind>`;
const CAL_PROPFIND_HOME = `<?xml version="1.0" encoding="utf-8"?><d:propfind ${CAL_NS}><d:prop><d:resourcetype/><d:displayname/><c:supported-calendar-component-set/></d:prop></d:propfind>`;
const CAL_PROPFIND_EVENTS = `<?xml version="1.0" encoding="utf-8"?><d:propfind ${CAL_NS}><d:prop><d:getetag/><d:resourcetype/></d:prop></d:propfind>`;
const CAL_REPORT_QUERY = `<?xml version="1.0" encoding="utf-8"?><c:calendar-query ${CAL_NS}><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter></c:calendar-query>`;

/* 从 calendar-home-set 的 PROPFIND Depth:1 响应里收集日历集合 */
async function collectCalendarsFromHome(homeUrl, sub) {
  const out = [];
  const r = await caldavReq('PROPFIND', homeUrl, sub, CAL_PROPFIND_HOME, '1');
  if (r.status === 401) throw calAuthErr(401);
  if (!(r.status === 207 || (r.status >= 200 && r.status < 300))) return out;
  const doc = xmlDocOf(r.body);
  if (!doc) return out;
  const homeClean = String(homeUrl || '').replace(/\/+$/, '');
  let homePath = '';
  try { homePath = new URL(homeUrl).pathname.replace(/\/?$/, '/'); } catch (e) { }
  for (const resp of xmlAll(doc, 'response')) {
    const hrefEl = xmlAll(resp, 'href')[0];
    const href = hrefEl ? xmlText(hrefEl) : '';
    if (!href) continue;
    let url = '';
    try { url = absUrl(homeUrl, href); } catch (e) { continue; }
    const clean = url.replace(/\/+$/, '');
    if (!url || clean === homeClean) continue;
    let path = '';
    try { path = new URL(url).pathname; } catch (e) { path = ''; }
    const pathNorm = path ? path.replace(/\/?$/, '/') : '';
    if (homePath && pathNorm && pathNorm.indexOf(homePath) !== 0) continue;
    const rt = xmlAll(resp, 'resourcetype')[0];
    const hasCal = !!(rt && xmlAll(rt, 'calendar').length);
    const hasCol = !!(rt && xmlAll(rt, 'collection').length);
    const comps = xmlAll(resp, 'comp').map(function(x){ return String(x.getAttribute('name') || '').toUpperCase(); }).filter(Boolean);
    if (comps.length && comps.indexOf('VEVENT') === -1) continue;
    const name = xmlText(xmlAll(resp, 'displayname')[0]);
    // 部分日历服务不返回 <c:calendar/>，只要是 home 下的子集合就接受
    if (!hasCal && !hasCol && !name) continue;
    const rest = pathNorm.slice(homePath.length).replace(/\/+$/, '');
    if (!rest) continue;
    const leaf = (rest.split('/').pop() || '').toLowerCase();
    if (['inbox', 'outbox', 'notification', 'notifications', 'principals', 'calendar', 'calendars', 'trash'].indexOf(leaf) !== -1) continue;
    const norm = url.endsWith('/') ? url : url + '/';
    out.push({ url: norm, name: name || '未命名日历' });
  }
  return out;
}

/* 发现账号下的日历集合：标准 principal/home 发现 + /calendars/ 兜底 */
async function discoverCalendars(sub) {
  const base = normalizeCalUrl(sub.url);
  const origin = calOriginUrl(base);
  let r = null;
  // 1) 标准根 PROPFIND；部分服务的根路径可能返回 403/404，不能直接把 403 当权限错误
  const r0 = await caldavReq('PROPFIND', base, sub, CAL_PROPFIND_PRINCIPAL, '0');
  if (r0.status === 401) throw calAuthErr(401);
  if (r0.status === 207 || (r0.status >= 200 && r0.status < 300)) r = r0;
  // 2) well-known 兜底
  if (!r) {
    const wk = absUrl(origin, '/.well-known/caldav');
    if (wk !== base) {
      const rw = await caldavReq('PROPFIND', wk, sub, CAL_PROPFIND_PRINCIPAL, '0');
      if (rw.status === 401) throw calAuthErr(401);
      if (rw.status === 207 || (rw.status >= 200 && rw.status < 300)) r = rw;
    }
  }
  let home = '';
  if (r) {
    const doc = xmlDocOf(r.body);
    home = xmlHref(doc, 'calendar-home-set');
    const principal = xmlHref(doc, 'current-user-principal');
    if (!home && principal) {
      const pu = absUrl(r.url || base, principal);
      const r2 = await caldavReq('PROPFIND', pu, sub, CAL_PROPFIND_PRINCIPAL, '0');
      if (r2.status === 401) throw calAuthErr(401);
      if (r2.status === 207 || (r2.status >= 200 && r2.status < 300)) home = xmlHref(xmlDocOf(r2.body), 'calendar-home-set');
    }
  }
  const cals = [];
  const seen = {};
  const addCals = function(arr) {
    for (const c of arr) {
      const key = String(c.url || '').replace(/\/+$/, '');
      if (!key || seen[key]) continue;
      seen[key] = 1; cals.push(c);
    }
  };
  if (home) {
    const homeUrl = absUrl(base, home);
    addCals(await collectCalendarsFromHome(homeUrl, sub));
  }
  // 3) 通用兜底：PROPFIND /calendars/ Depth:1
  if (!cals.length) {
    const defHome = absUrl(origin, '/calendars/');
    addCals(await collectCalendarsFromHome(defHome, sub));
  }
  if (!cals.length) cals.push({ url: base, name: sub.name || '订阅日历' });
  return cals;
}

/* ---------- 拉取日程：calendar-query → calendar-multiget，避免单事件 GET 403 ---------- */
function xmlEsc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function calCalendarDatas(doc) {
  return xmlAll(doc, 'calendar-data').map(function(el){ return String(el.textContent || ''); }).filter(function(s){ return /BEGIN:VEVENT/i.test(s); });
}
function calEventHrefs(doc, calUrl) {
  const out = [], seen = {};
  const baseClean = String(calUrl || '').replace(/\/+$/, '');
  for (const resp of xmlAll(doc, 'response')) {
    const hrefEl = xmlAll(resp, 'href')[0];
    const href = hrefEl ? xmlText(hrefEl) : '';
    if (!href) continue;
    let abs = '';
    try { abs = absUrl(calUrl, href); } catch (e) { abs = href; }
    if (abs.replace(/\/+$/, '') === baseClean) continue;
    if (/\/$/.test(abs.split('?')[0])) continue;
    let h = href;
    if (!/^https?:\/\//i.test(h) && !h.startsWith('/')) {
      try { const u = new URL(h, calUrl); h = u.pathname + u.search; } catch (e) { }
    }
    if (seen[h]) continue;
    seen[h] = 1; out.push(h);
  }
  return out;
}
function calMultigetBody(hrefs) {
  return '<?xml version="1.0" encoding="utf-8"?><c:calendar-multiget ' + CAL_NS + '><d:prop><d:getetag/><c:calendar-data/></d:prop>' +
    hrefs.map(function(h){ return '<d:href>' + xmlEsc(h) + '</d:href>'; }).join('') + '</c:calendar-multiget>';
}
async function fetchCalendarMultiget(sub, calUrl, hrefs) {
  const rm = await caldavReq('REPORT', calUrl, sub, calMultigetBody(hrefs), '1');
  if (rm.status === 401) throw calAuthErr(401);
  if (rm.status === 403) throw calForbiddenErr();
  if (!(rm.status === 207 || (rm.status >= 200 && rm.status < 300))) {
    throw new Error('批量获取日程失败（HTTP ' + rm.status + '）');
  }
  const datas = calCalendarDatas(xmlDocOf(rm.body));
  if (datas.length) return datas.join('\n');
  throw new Error('日历服务器未返回日程详情（HTTP ' + rm.status + '）');
}
async function listCalendarEventHrefs(sub, calUrl) {
  const rp = await caldavReq('PROPFIND', calUrl, sub, CAL_PROPFIND_EVENTS, '1');
  if (rp.status === 401) throw calAuthErr(401);
  if (!(rp.status === 207 || (rp.status >= 200 && rp.status < 300))) return [];
  return calEventHrefs(xmlDocOf(rp.body), calUrl);
}
async function fetchDirectIcs(sub, calUrl) {
  const g = await caldavReq('GET', calUrl, sub, '', '');
  if (g.status === 401) throw calAuthErr(401);
  if (g.status === 403) throw calForbiddenErr();
  if (g.status >= 400) throw new Error('日历服务器返回 HTTP ' + g.status);
  if (!/BEGIN:VCALENDAR/i.test(g.body || '')) throw new Error('返回内容不是 iCalendar 数据（请检查日历地址）');
  return g.body;
}
/* 拉取单个日历的 ICS：REPORT calendar-query → multiget 批量取详情；不再逐个 GET 事件 */
async function fetchCalendarIcs(sub, calUrl, directGet) {
  if (directGet) return fetchDirectIcs(sub, calUrl);
  let r;
  try { r = await caldavReq('REPORT', calUrl, sub, CAL_REPORT_QUERY, '1'); }
  catch (e) { throw e; }
  if (r.status === 401) throw calAuthErr(401);
  if (r.status === 207 || (r.status >= 200 && r.status < 300)) {
    const doc = xmlDocOf(r.body);
    const datas = calCalendarDatas(doc);
    if (datas.length) return datas.join('\n');
    const hrefs = calEventHrefs(doc, calUrl);
    if (hrefs.length) return await fetchCalendarMultiget(sub, calUrl, hrefs);
    // 成功的 multistatus 且没有事件：空日历（不要回退 GET，部分服务对集合 GET 会 403）
    return '';
  }
  if (r.status === 403) {
    // 某些实现不支持 calendar-query：PROPFIND 列出事件 href 后用 calendar-multiget 批量获取
    let hrefs = [];
    try { hrefs = await listCalendarEventHrefs(sub, calUrl); } catch (e) { if (/认证失败/.test(calErrMsg(e))) throw e; }
    if (hrefs.length) return await fetchCalendarMultiget(sub, calUrl, hrefs);
    throw calForbiddenErr();
  }
  // 非标准服务器不支持 REPORT（400/405/501 等）：先尝试 PROPFIND 列表 + multiget，再退化为整份 GET
  let hrefs = [];
  try { hrefs = await listCalendarEventHrefs(sub, calUrl); } catch (e) { if (/认证失败/.test(calErrMsg(e))) throw e; }
  if (hrefs.length) return await fetchCalendarMultiget(sub, calUrl, hrefs);
  return await fetchDirectIcs(sub, calUrl);
}
function calSubs() {
  state.calSubs = Array.isArray(state.calSubs) ? state.calSubs : [];
  return state.calSubs;
}
/* 同步单个订阅：拉取 → 解析 → 替换该订阅名下的旧事件（不动本地事件） */
async function syncCalendar(sub) {
  if (!sub) throw new Error('订阅不存在');
  const u = String(sub.url || '').trim();
  if (!/^https?:\/\//i.test(u) && !/^webcal:\/\//i.test(u)) throw new Error('请填写以 http(s):// 或 webcal:// 开头的日历地址');
  let ics = '';
  if (/\.ics(\?|#|$)/i.test(u) || /^webcal:/i.test(u)) {
    ics = await fetchCalendarIcs(sub, u, true);
  } else {
    const cals = await discoverCalendars(sub);
    let fetched = 0, firstErr = null;
    for (const c of cals) {
      try {
        ics += '\n' + await fetchCalendarIcs(sub, c.url, false);
        fetched++;
      } catch (e) {
        if (!firstErr) firstErr = e;
      }
    }
    if (!fetched && firstErr) throw firstErr;
  }
  const evs = parseCalIcsToEvents(ics, sub);
  state.events = (state.events || []).filter(e => !(e.source === 'caldav' && e.calId === sub.id));
  state.events.push(...evs);
  sub.lastSync = Date.now();
  sub.lastError = '';
  sub.count = evs.length;
  return evs.length;
}
let calSyncing = false;
async function syncAllCalendars(manual = false, opts = {}) {
  const subs = calSubs().filter(s => s.enabled !== false);
  if (!subs.length) { if (manual) toast('还没有订阅日历'); return { ok: 0, fail: 0 }; }
  if (!inTauriShell()) { if (manual) toast('请在桌面端使用日历订阅'); return { ok: 0, fail: 0 }; }
  if (calSyncing) { if (manual) toast('正在同步中，请稍候…'); return { ok: 0, fail: 0 }; }
  if (!manual && opts.onlyDue) {
    const due = subs.some(s => !s.lastSync || Date.now() - s.lastSync > 15 * 60000);
    if (!due) return { ok: 0, fail: 0 };
  }
  calSyncing = true;
  if (manual) toast('正在同步日历…');
  let ok = 0, fail = 0, lastErr = '';
  try {
    for (const sub of subs) {
      try { await syncCalendar(sub); ok++; }
      catch (e) { sub.lastError = calErrMsg(e); sub.lastFailAt = Date.now(); fail++; lastErr = sub.lastError; }
    }
  } finally { calSyncing = false; }
  try { persist(); } catch (e) { }
  refreshScheduleIfOpen();
  updateCalSubUI();
  if (manual) toast(fail ? `同步完成：${ok} 个成功，${fail} 个失败（${lastErr}）` : `已同步 ${ok} 个日历`);
  return { ok, fail };
}
function refreshScheduleIfOpen() {
  if (state.view !== 'schedule' || !scheduleEnabled()) return;
  const pane = $('#schedulePane');
  if (pane && !pane.hidden) { try { showSchedulePane(true, 'schedule'); } catch (e) { } }
}
function updateCalSubUI() {
  // 弹窗打开时刷新订阅列表
  const box = $('#calList');
  if (box && document.body.contains(box)) renderCalSubList(box);
}

/* ---------- 外部订阅日程详情 ---------- */
function calEvIcon(n) {
  const p = {
    video: '<rect x="3" y="6" width="12" height="12" rx="2.5"/><path d="m15 10 5-3v10l-5-3z"/>',
    pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.4"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M16 5.6a3 3 0 0 1 0 5.6"/><path d="M17.5 14.3c1.6.6 2.7 2.1 3 4.7"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.8 3.4-5.8 7-5.8s6.2 2 7 5.8"/>',
    note: '<path d="M5 4.5h14v15H5z"/><path d="M8 9h8M8 12.5h8M8 16h5"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.2v3.4M16 3.2v3.4"/>',
    copy: '<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    search: '<circle cx="10" cy="10" r="6.5"/><path d="m15.5 15.5 4.5 4.5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    chev: '<path d="m6 9 6 6 6-6"/>'
  };
  return `<svg class="cev-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${p[n] || ''}</svg>`;
}
function calEvParseDT(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(s || ''));
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
}
function calEvWhen(e) {
  const sd = calEvParseDT(e.start), ed = calEvParseDT(e.end || e.start);
  if (!sd) return esc(e.start || '');
  const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const rel = d => {
    const dd = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diff = Math.round((dd - today) / 86400000);
    return diff === 0 ? '今天' : diff === -1 ? '昨天' : diff === 1 ? '明天' : '';
  };
  const dateLabel = d => `${d.getMonth() + 1}月${d.getDate()}日（${rel(d) || wd[d.getDay()]}）`;
  const hm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (e.allDay) {
    if (ed && (ed.getFullYear() !== sd.getFullYear() || ed.getMonth() !== sd.getMonth() || ed.getDate() !== sd.getDate())) return `${dateLabel(sd)} - ${dateLabel(ed)} · 全天`;
    return `${dateLabel(sd)} · 全天`;
  }
  if (!ed) return `${dateLabel(sd)} ${hm(sd)}（GMT+8）`;
  const crossDay = ed.getFullYear() !== sd.getFullYear() || ed.getMonth() !== sd.getMonth() || ed.getDate() !== sd.getDate();
  return `${dateLabel(sd)} ${hm(sd)} - ${crossDay ? dateLabel(ed) + ' ' : ''}${hm(ed)}（GMT+8）`;
}
function calCleanNoteDisplay(note, url) {
  const lines = String(note || '').split(/\r?\n/);
  const out = [];
  lines.forEach(line => {
    const l = line.trim();
    if (!l) return;
    if (url && l.indexOf(url) !== -1) {
      const rest = l.split(url).join('').replace(/[：:]/g, '').replace(/视频会议|会议链接|特约会议|会议/g, '').trim();
      if (!rest) return;
      out.push(rest);
      return;
    }
    out.push(line);
  });
  return out.join('\n').trim();
}
/* 猫笔记联系人：合并联系人模块本地数据 + 主程序人员档案 */
function cloudcatContacts() {
  const map = new Map();
  const add = (c, overwrite) => {
    if (!c || !c.name) return;
    const key = String(c.name).trim();
    if (!key) return;
    const old = map.get(key) || {};
    map.set(key, Object.assign({ name: key }, old, overwrite === false ? {} : c, { name: key }));
  };
  try {
    const raw = localStorage.getItem('contacts.v1');
    if (raw) {
      const data = JSON.parse(raw);
      (data && Array.isArray(data.contacts) ? data.contacts : []).forEach(c => add({
        name: c.name, email: c.email || '', phone: c.phone || '', dept: c.dept || '', company: c.company || '', role: c.role || ''
      }));
    }
  } catch (e) { }
  try { (typeof contactsModuleContacts !== 'undefined' && contactsModuleContacts || []).forEach(c => add({
    name: c.name, email: c.email || '', phone: c.phone || '', dept: c.dept || '', company: c.company || '', role: c.role || ''
  })); } catch (e) { }
  const info = state.peopleInfo || {};
  Object.keys(info).forEach(n => add(Object.assign({ name: n }, info[n] || {})));
  (state.people || []).forEach(n => add(Object.assign({ name: n }, info[n] || {}), false));
  return Array.from(map.values());
}
function calPersonKey(p) {
  const em = String((p && p.email) || '').trim().toLowerCase();
  if (em) return 'm:' + em;
  return 'n:' + String((p && p.name) || '').trim();
}
function calFindCloudContact(p, contacts) {
  const list = contacts || cloudcatContacts();
  const em = String((p && p.email) || '').trim().toLowerCase();
  if (em) {
    const byMail = list.find(c => String(c.email || '').trim().toLowerCase() === em);
    if (byMail) return byMail;
  }
  const nm = String((p && p.name) || '').trim();
  if (nm) {
    const byName = list.find(c => String(c.name || '').trim() === nm);
    if (byName) return byName;
  }
  return null;
}
function calLinkedContact(sub, p, contacts) {
  const key = calPersonKey(p);
  const manualName = sub && sub.contactLinks && sub.contactLinks[key];
  if (manualName) {
    const found = (contacts || cloudcatContacts()).find(c => c.name === manualName);
    return { contact: found || { name: manualName }, manual: true };
  }
  const auto = calFindCloudContact(p, contacts);
  return auto ? { contact: auto, manual: false } : null;
}
/* 同步的外部日历常带出 no-reply / 通知类邮件地址：详情中不展示这类系统地址 */
function calHideExternalEmail(email) {
  const s = String(email || '').trim();
  if (!s) return false;
  return /^(noreply|no-reply|notify|notification|calendar)[-_@.]/i.test(s);
}
function calEvStatusSummary(att) {
  let any = false, accepted = 0, declined = 0, tentative = 0, pending = 0;
  (att || []).forEach(a => {
    const st = String(a.status || '').toUpperCase();
    if (st) any = true;
    if (st === 'ACCEPTED') accepted++;
    else if (st === 'DECLINED') declined++;
    else if (st === 'TENTATIVE') tentative++;
    else pending++;
  });
  if (!any) return '';
  const parts = [];
  if (accepted) parts.push(`${accepted} 人接受`);
  if (declined) parts.push(`${declined} 人拒绝`);
  if (tentative) parts.push(`${tentative} 人待定`);
  if (pending) parts.push(`${pending} 人未回复`);
  return parts.join('，');
}
function calEvStatusBadge(st) {
  const s = String(st || '').toUpperCase();
  if (s === 'ACCEPTED') return `<span class="cev-st ok" title="已接受">✓</span>`;
  if (s === 'DECLINED') return `<span class="cev-st no" title="已拒绝">×</span>`;
  if (s === 'TENTATIVE') return `<span class="cev-st may" title="待定">?</span>`;
  return '';
}
function openCalEventView(e) {
  const sub = calSubs().find(s => s.id === e.calId);
  const contacts = cloudcatContacts();
  const attendees = Array.isArray(e.attendees) ? e.attendees : [];
  const organizer = e.organizer && (e.organizer.name || e.organizer.email) ? e.organizer : null;
  const rawPlace = String(e.place || '').trim();
  let meetingUrl = String(e.meetingUrl || '').trim();
  if (!meetingUrl && rawPlace && /^https?:\/\//i.test(rawPlace)) meetingUrl = rawPlace;
  if (!meetingUrl && e.note) {
    const u = icsExtractUrl(e.note);
    if (u && /(vc\.|video|meeting|zoom\.|meet\.|teams\.|webinar)/i.test(u)) meetingUrl = u;
  }
  const isMeeting = /(vc\.|video|meeting|zoom\.|meet\.|teams\.|webinar)/i.test(meetingUrl);
  const locationText = /^https?:\/\//i.test(rawPlace) ? '' : rawPlace;
  const noteText = calCleanNoteDisplay(e.note, meetingUrl);
  const roleTag = '<span class="cev-tag org">组织者</span>';

  const personHTML = (p, opts) => {
    const key = calPersonKey(p);
    const lk = calLinkedContact(sub, p, contacts);
    const display = p.name || p.email || '未命名';
    const rawEmail = p.email && p.email !== display ? p.email : '';
    const email = calHideExternalEmail(rawEmail) ? '' : rawEmail;
    const linkTag = lk ? `<span class="cev-tag linked" title="已关联猫笔记联系人：${esc(lk.contact.name)}">${lk.contact.name !== display ? '已关联：' + esc(lk.contact.name) : '已关联'}</span>` : '';
    return `<div class="cev-person">
      <span class="cev-pav">${avatarHTML(display)}${(opts && opts.showStatus) ? calEvStatusBadge(p.status) : ''}</span>
      <div class="cev-pinfo">
        <div class="cev-pname"><b>${esc(display)}</b>${(opts && opts.org) ? roleTag : ''}${linkTag}</div>
        ${email ? `<div class="cev-psub">${esc(email)}</div>` : ''}
      </div>
      <button type="button" class="cev-linkbtn" data-cal-link="${esc(key)}">${lk ? '更换关联' : '关联联系人'}</button>
    </div>`;
  };
  const summary = calEvStatusSummary(attendees);
  const meetLabel = isMeeting ? '加入视频会议' : '打开链接';
  const meetLinkText = meetingUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '');

  openModal(`<div class="cev" style="--evc:${eventColor(e)}">
    <div class="cev-head">
      <div class="cev-title-row">
        <i class="cev-mark"></i>
        <h3 class="cev-title">${esc(e.title || '未命名日程')}</h3>
        <button type="button" class="cev-close" data-close aria-label="关闭">×</button>
      </div>
      <div class="cev-when">${calEvWhen(e)}</div>
      ${meetingUrl ? `<div class="cev-meet">
        <div class="cev-meet-row"><span class="cev-meet-ic">${calEvIcon('video')}</span><button type="button" class="cev-meet-btn" data-cal-join>${meetLabel}</button></div>
        <div class="cev-meet-link"><span class="cev-meet-url">${esc(meetLinkText)}</span><button type="button" class="cev-copy" data-cal-copyurl title="复制链接">${calEvIcon('copy')}</button></div>
      </div>` : ''}
    </div>
    <div class="cev-body">
      ${locationText ? `<div class="cev-row"><span class="cev-ic">${calEvIcon('pin')}</span><div class="cev-row-main cev-place">${esc(locationText)}</div></div>` : ''}
      ${organizer ? `<div class="cev-row"><span class="cev-ic">${calEvIcon('user')}</span><div class="cev-row-main">${personHTML(organizer, { org: true })}</div></div>` : ''}
      ${attendees.length ? (() => {
        const collapsedDefault = attendees.length > 5;
        const shown = attendees.slice(0, 5);
        const more = attendees.length - shown.length;
        return `<div class="cev-row cev-att-row cev-att${collapsedDefault ? ' collapsed' : ''}"><span class="cev-ic">${calEvIcon('users')}</span><div class="cev-row-main">
          <button type="button" class="cev-att-head" data-att-toggle aria-expanded="${collapsedDefault ? 'false' : 'true'}">
            <span class="cev-att-info"><b>${attendees.length} 位参与者</b>${summary ? `<em>${esc(summary)}</em>` : ''}</span>
            <span class="cev-att-chev">${calEvIcon('chev')}</span>
          </button>
          <div class="cev-att-avatars">${shown.map(a => {
            const nm = a.name || a.email || '未命名';
            return `<span class="cev-av-stack" title="${esc(nm)}">${avatarHTML(nm)}${calEvStatusBadge(a.status)}</span>`;
          }).join('')}${more > 0 ? `<span class="cev-av-more" title="还有 ${more} 位参与者">+${more}</span>` : ''}</div>
          <div class="cev-people">${attendees.map(a => personHTML(a, { showStatus: true })).join('')}</div>
        </div></div>`;
      })() : ''}
      ${noteText ? `<div class="cev-row"><span class="cev-ic">${calEvIcon('note')}</span><div class="cev-row-main cev-note">${esc(noteText).replace(/\n/g, '<br>')}</div></div>` : ''}
      <div class="cev-row cev-src"><span class="cev-ic">${calEvIcon('calendar')}</span><div class="cev-row-main"><i class="cal-dot" style="background:${eventColor(e)}"></i><span class="cev-src-name">${esc(sub ? (sub.name || '订阅日历') : '订阅日历')}</span><span class="cev-src-tag">外部日历</span></div></div>
    </div>
    <div class="cev-foot">
      <button type="button" class="mbtn" id="calResync">立即同步</button>
      <button type="button" class="mbtn primary" id="calSaveLocal">保存到本地日历</button>
    </div>
  </div>`, b => {
    $$('[data-close]', b).forEach(x => x.onclick = closeModal);
    const attToggle = $('[data-att-toggle]', b);
    if (attToggle) attToggle.onclick = () => {
      const wrap = attToggle.closest('.cev-att');
      if (!wrap) return;
      const collapsed = wrap.classList.toggle('collapsed');
      attToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    };
    const joinBtn = $('[data-cal-join]', b);
    if (joinBtn && meetingUrl) joinBtn.onclick = () => openExternalHref(meetingUrl);
    const copyBtn = $('[data-cal-copyurl]', b);
    if (copyBtn && meetingUrl) copyBtn.onclick = () => {
      const done = () => toast('会议链接已复制');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(meetingUrl).then(done).catch(() => { try { fallbackCopy(meetingUrl); done(); } catch (err) { toast('复制失败'); } });
      else { try { fallbackCopy(meetingUrl); done(); } catch (err) { toast('复制失败'); } }
    };
    // 组织者 / 参与者 → 关联猫笔记联系人
    const allPeople = [];
    if (organizer) allPeople.push(organizer);
    attendees.forEach(a => allPeople.push(a));
    $$('[data-cal-link]', b).forEach(btn => btn.onclick = () => {
      const key = btn.dataset.calLink;
      const p = allPeople.find(x => calPersonKey(x) === key);
      if (p) openCalContactPicker(e, p);
    });
    // 立即同步
    const rs = $('#calResync', b);
    if (rs) rs.onclick = async () => { closeModal(); await syncAllCalendars(true); };
    // 保存到本地日历
    const saveLocal = $('#calSaveLocal', b);
    if (saveLocal) saveLocal.onclick = () => {
      const exists = (state.events || []).find(x => x && x.fromCalEv && x.fromCalEv === e.id && x.source !== 'caldav');
      if (exists) {
        toast('该日程已保存在本地日历中，可直接在日程里编辑');
        closeModal(); refreshScheduleIfOpen();
        return;
      }
      const linkedNames = [];
      const collect = p => {
        if (!p) return;
        const lk = calLinkedContact(sub, p, contacts);
        const nm = (lk && lk.contact && lk.contact.name) ? lk.contact.name : String(p.name || '').trim();
        if (!nm || nm.indexOf('@') !== -1) return;
        if (!linkedNames.includes(nm)) linkedNames.push(nm);
      };
      collect(organizer);
      attendees.forEach(collect);
      const local = {
        id: uid('ev'), title: e.title || '未命名日程', start: e.start, end: e.end, allDay: !!e.allDay,
        place: e.place || '', note: e.note || '', color: e.color || '#3370ff',
        fromCalId: e.calId || '', fromCalEv: e.id || '', savedFromCalAt: Date.now()
      };
      if (linkedNames.length) local.contacts = linkedNames;
      state.events = state.events || [];
      state.events.push(local);
      persist();
      closeModal();
      try { renderSidebar(); } catch (err) { }
      refreshScheduleIfOpen();
      toast('已保存到本地日历，可在日程中直接编辑');
    };
  }, { cls: 'cal-ev-modal' });
}

/* 为外部日程的参与者选择猫笔记联系人 */
function openCalContactPicker(e, attendee) {
  const sub = calSubs().find(s => s.id === e.calId);
  const contacts = cloudcatContacts();
  const key = calPersonKey(attendee);
  const current = sub && sub.contactLinks && sub.contactLinks[key];
  const buildList = q => {
    const k = String(q || '').trim().toLowerCase();
    const list = contacts.filter(c => !k || [c.name, c.dept, c.company, c.phone, c.email].some(v => String(v || '').toLowerCase().includes(k)));
    if (!list.length) return `<div class="clk-empty">${contacts.length ? '没有匹配的联系人' : '还没有猫笔记联系人，可以先到「联系人」页添加。'}</div>`;
    return list.map(c => `<button type="button" class="clk-row${current === c.name ? ' on' : ''}" data-clk-name="${esc(c.name)}">
      <span class="clk-av">${avatarHTML(c.name)}</span>
      <span class="clk-info"><b>${esc(c.name)}</b><em>${esc([c.dept, c.company, c.phone, c.email].filter(Boolean).join(' · ') || '猫笔记联系人')}</em></span>
      ${current === c.name ? '<span class="clk-check">✓</span>' : ''}
    </button>`).join('');
  };
  openModal(`
    <div class="clk-head"><button type="button" class="clk-back" data-clk-back>‹ 返回日程</button><h3>关联猫笔记联系人</h3></div>
    <p class="clk-desc">为「${esc(attendee.name || attendee.email || '参与者')}」选择一位猫笔记联系人，保存本地日程时会一并带上。</p>
    <div class="clk-search"><span>${calEvIcon('search')}</span><input type="search" id="clkSearch" placeholder="搜索姓名 / 部门 / 手机 / 邮箱" autocomplete="off"></div>
    <div class="clk-list" id="clkList">${buildList('')}</div>
    <div class="modal-acts">
      ${current ? '<button type="button" class="mbtn" id="clkUnlink">取消关联</button>' : ''}
      <button type="button" class="mbtn" data-close>取消</button>
    </div>`, b => {
    const back = () => openCalEventView(e);
    const bk = $('[data-clk-back]', b); if (bk) bk.onclick = back;
    $$('[data-close]', b).forEach(x => x.onclick = back);
    const list = $('#clkList', b);
    const bindRows = () => $$('.clk-row', list).forEach(r => r.onclick = () => {
      if (!sub) return;
      sub.contactLinks = sub.contactLinks || {};
      sub.contactLinks[key] = r.dataset.clkName;
      persist();
      openCalEventView(e);
      toast('已关联联系人：' + r.dataset.clkName);
    });
    bindRows();
    const inp = $('#clkSearch', b);
    if (inp) inp.oninput = () => { list.innerHTML = buildList(inp.value); bindRows(); };
    const un = $('#clkUnlink', b);
    if (un) un.onclick = () => {
      if (sub && sub.contactLinks) { delete sub.contactLinks[key]; persist(); }
      openCalEventView(e);
      toast('已取消关联');
    };
  }, { cls: 'cal-link-modal' });
}

/* ---------- 订阅管理弹窗 ---------- */
function renderCalSubList(box) {
  const subs = calSubs();
  if (!subs.length) {
    box.innerHTML = '<div class="cal-empty">还没有订阅日历，在下方添加一个 CalDAV 地址或 .ics 链接。</div>';
    return;
  }
  box.innerHTML = subs.map(s => {
    const st = s.lastError
      ? `<span class="err">同步失败：${esc(s.lastError)}</span>`
      : `<span>${s.lastSync ? `上次同步 ${calFmtTs(s.lastSync)} · ${s.count || 0} 条日程` : '尚未同步'}</span>`;
    return `<div class="cal-row" data-cid="${esc(s.id)}">
      <i class="cal-dot" style="background:${s.color || CAL_COLORS[0]}"></i>
      <div class="cal-info"><b>${esc(s.name || '订阅日历')}</b><span title="${esc(s.url || '')}">${esc(s.url || '')}</span>${st}</div>
      <div class="cal-acts">
        <button data-calsync-one title="立即同步">同步</button>
        <button data-caledit title="编辑">编辑</button>
        <button class="danger" data-caldel title="删除订阅">删除</button>
      </div>
    </div>`;
  }).join('');
}
function openCalSubModal(editId) {
  const subs = calSubs();
  const editing = editId ? subs.find(s => s.id === editId) : null;
  const color = (editing && editing.color) || CAL_COLORS[0];
  openModal(`
    <h3>订阅日历（CalDAV）</h3>
    <p class="cal-hint">同步 iCloud、Nextcloud 等支持 CalDAV 的日历，或直接订阅 .ics 链接。同步后的日程会显示在日程看板中（只读），不会改动你本地新建的日程。</p>
    <div class="cal-list" id="calList"></div>
    <div class="cal-form">
      <h4>${editing ? '编辑订阅' : '添加订阅'}</h4>
      <div class="pc-form">
        <label><span>名称</span><input id="calName" value="${esc(editing ? editing.name : '')}" placeholder="如：工作日历" spellcheck="false"></label>
        <label><span>地址</span><input id="calUrl" value="${esc(editing ? editing.url : '')}" placeholder="https://example.com/caldav/ 或完整日历地址 / .ics 链接" spellcheck="false"></label>
        <label><span>用户名</span><input id="calUser" value="${esc(editing ? editing.username : '')}" placeholder="选填，CalDAV 账号 / 邮箱" spellcheck="false" autocomplete="off"></label>
        <label><span>密码</span><input id="calPass" type="password" value="${esc(editing ? editing.password : '')}" placeholder="选填，CalDAV 密码 / 应用专用密码" autocomplete="off"></label>
        <label><span>颜色</span><span class="ev-colors">${CAL_COLORS.map(c => `<button class="ev-color${c === color ? ' on' : ''}" data-calcolor="${c}" style="--c:${c}"></button>`).join('')}</span></label>
      </div>
      <p class="cal-tip">地址可填日历服务的 CalDAV 入口、完整日历地址或 .ics 链接：填入口地址会自动发现日历；也可以直接填写完整日历地址（形如 <code>https://example.com/calendars/&lt;随机字符&gt;/</code>，由 <code>PROPFIND /calendars/</code> 获取）。用户名、密码填日历服务提供的 CalDAV 账号与专用密码。如果拿到的是 ICS 订阅链接，直接粘贴到地址即可。</p>
      <div class="modal-acts">
        ${editing ? '<button class="mbtn" id="calCancelEdit">取消编辑</button>' : ''}
        <button class="mbtn" data-close>关闭</button>
        <button class="mbtn" id="calSyncAll">全部同步</button>
        <button class="mbtn primary" id="calSave">${editing ? '保存并同步' : '保存并同步'}</button>
      </div>
    </div>`, b => {
    const listBox = $('#calList', b);
    renderCalSubList(listBox);
    let pickedColor = color;
    $$('[data-calcolor]', b).forEach(x => x.onclick = () => {
      pickedColor = x.dataset.calcolor;
      $$('[data-calcolor]', b).forEach(y => y.classList.toggle('on', y === x));
    });
    const bindRow = () => {
      $$('.cal-row', listBox).forEach(row => {
        const cid = row.dataset.cid;
        const one = $('[data-calsync-one]', row);
        if (one) one.onclick = async () => {
          const sub = calSubs().find(s => s.id === cid);
          if (!sub) return;
          one.disabled = true; one.textContent = '同步中…';
          try { const n = await syncCalendar(sub); sub.lastError = ''; toast(`已同步「${sub.name || '订阅日历'}」${n} 条日程`); }
          catch (e) { sub.lastError = calErrMsg(e); toast('同步失败：' + sub.lastError); }
          persist(); refreshScheduleIfOpen(); renderCalSubList(listBox); bindRow(); updateCalSubUI();
        };
        const ed = $('[data-caledit]', row);
        if (ed) ed.onclick = () => openCalSubModal(cid);
        const del = $('[data-caldel]', row);
        if (del) del.onclick = async () => {
          const sub = calSubs().find(s => s.id === cid);
          if (!sub) return;
          const yes = await confirmBox({ title: '删除订阅？', desc: `将删除「${sub.name || '订阅日历'}」及其同步到本地的日程（不影响原日历）。`, ok: '删除' });
          if (!yes) { openCalSubModal(); return; }
          state.calSubs = calSubs().filter(s => s.id !== cid);
          state.events = (state.events || []).filter(e => !(e.source === 'caldav' && e.calId === cid));
          persist(); refreshScheduleIfOpen(); openCalSubModal();
          toast('订阅已删除');
        };
      });
    };
    bindRow();
    $$('[data-close]', b).forEach(x => x.onclick = () => { closeModal(); refreshScheduleIfOpen(); });
    const cancelEdit = $('#calCancelEdit', b);
    if (cancelEdit) cancelEdit.onclick = () => openCalSubModal();
    const syncAllBtn = $('#calSyncAll', b);
    if (syncAllBtn) syncAllBtn.onclick = async () => {
      syncAllBtn.disabled = true; syncAllBtn.textContent = '同步中…';
      await syncAllCalendars(true);
      if (document.body.contains(b)) openCalSubModal(editing ? editing.id : undefined);
    };
    const saveBtn = $('#calSave', b);
    if (saveBtn) saveBtn.onclick = async () => {
      const name = ($('#calName', b).value || '').trim() || '订阅日历';
      const url = ($('#calUrl', b).value || '').trim();
      const username = ($('#calUser', b).value || '').trim();
      const password = $('#calPass', b).value || '';
      if (!url) { toast('请填写日历地址'); return; }
      if (!/^(https?:\/\/|webcal:\/\/)/i.test(url)) { toast('地址需以 http(s):// 或 webcal:// 开头'); return; }
      const subsNow = calSubs();
      let sub = editing ? subsNow.find(s => s.id === editing.id) : null;
      if (sub) Object.assign(sub, { name, url, username, password, color: pickedColor });
      else {
        sub = { id: uid('cal'), name, url, username, password, color: pickedColor, enabled: true, lastSync: 0, lastError: '', count: 0 };
        subsNow.push(sub);
      }
      persist();
      saveBtn.disabled = true; saveBtn.textContent = '同步中…';
      toast('正在同步日历…');
      try { const n = await syncCalendar(sub); toast(`已同步「${name}」${n} 条日程`); }
      catch (e) { sub.lastError = calErrMsg(e); toast('同步失败：' + sub.lastError); }
      persist(); refreshScheduleIfOpen(); openCalSubModal();
    };
  }, { wide: true });
}

/* 笔记 ↔ 日程 双向关联 */
function linkDocToEvent(eid, docId) {
  if (!eid || !docId) return;
  state.events = state.events || [];
  const ev = state.events.find(x => x.id === eid);
  if (!ev) return;
  ev.docIds = ev.docIds || [];
  if (!ev.docIds.includes(docId)) { ev.docIds.push(docId); persist(); }
}

function renderCalendar() {
  const now = new Date();
  if (calYear === null) { calYear = now.getFullYear(); calMonth = now.getMonth(); }
  const map = calDocsByDay(calYear, calMonth);
  const first = new Date(calYear, calMonth, 1);
  const lead = first.getDay();
  const days = new Date(calYear, calMonth + 1, 0).getDate();
  const isToday = (d) => now.getFullYear() === calYear && now.getMonth() === calMonth && now.getDate() === d;
  const weekNames = ['日', '一', '二', '三', '四', '五', '六'];

  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<div class="cal-cell empty"></div>';
  for (let d = 1; d <= days; d++) {
    const list = map[d] || [];
    const dots = list.slice(0, 3).map(() => '<i></i>').join('');
    cells += `<div class="cal-cell${isToday(d) ? ' today' : ''}${calSelDay === d ? ' sel' : ''}${list.length ? ' has' : ''}" data-day="${d}">
      <span class="cal-d">${d}</span>
      ${list.length ? `<span class="cal-dots">${dots}</span>` : ''}
    </div>`;
  }

  const selList = calSelDay ? (map[calSelDay] || []) : [];
  const monthTotal = Object.values(map).reduce((s, a) => s + a.length, 0);

  return `<div class="cal-head">
      <button class="cal-nav" data-cal="prev">‹</button>
      <div class="cal-title">${calYear} 年 ${calMonth + 1} 月<span class="cal-sub">${monthTotal} 篇</span></div>
      <button class="cal-nav" data-cal="next">›</button>
      <button class="cal-today" data-cal="today">今天</button>
    </div>
    <div class="cal-week">${weekNames.map(w => `<span>${w}</span>`).join('')}</div>
    <div class="cal-grid">${cells}</div>
    <div class="cal-detail">
      <div class="cal-detail-h">${calSelDay ? `${calMonth + 1} 月 ${calSelDay} 日 · ${selList.length} 篇` : '点一个日期查看当天笔记'}</div>
      ${selList.map(d => `<div class="cal-doc" data-id="${esc(d.id)}">
          <span class="cd-ico">${ICON.doc}</span>
          <span class="cd-t">${esc(d.title || '无标题文档')}</span>
          <span class="cd-time">${new Date(d.created || Date.now()).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
        </div>`).join('')}
      ${calSelDay && !selList.length ? '<div class="empty-tip" style="padding:10px 4px">这天没有新建的笔记</div>' : ''}
    </div>`;
}
function bindCalendar(root) {
  $$('[data-cal]', root).forEach(b => b.onclick = e => {
    e.stopPropagation();
    const act = b.dataset.cal;
    if (act === 'prev') { calMonth--; if (calMonth < 0) { calMonth = 11; calYear--; } calSelDay = null; }
    if (act === 'next') { calMonth++; if (calMonth > 11) { calMonth = 0; calYear++; } calSelDay = null; }
    if (act === 'today') { const n = new Date(); calYear = n.getFullYear(); calMonth = n.getMonth(); calSelDay = n.getDate(); }
    renderSidebar();
  });
  $$('.cal-cell[data-day]', root).forEach(c => c.onclick = () => {
    const d = +c.dataset.day;
    calSelDay = calSelDay === d ? null : d;
    renderSidebar();
  });
  $$('.cal-doc', root).forEach(el => el.onclick = () => openDoc(el.dataset.id));
}

const DEFAULT_AVATAR = 'yunmao-logo-W2-bare-600.png';
function accountAvatarUrl() {
  // 默认头像使用裸色云猫 logo（透明底），与「云猫笔记」文字高度对齐；上传自定义头像后优先用自定义头像
  const av = (state.settings && state.settings.avatar) || DEFAULT_AVATAR;
  return av ? normalizeAssetUrl(av) : '';
}
function renderAccount() {
  const name = (state.settings && state.settings.userName) || '云猫笔记';
  const av = accountAvatarUrl();
  const n = document.getElementById('userName');
  if (n) n.textContent = name;
  const a = document.getElementById('userAvatar');
  if (a) a.innerHTML = av ? '<img src="' + esc(av) + '" alt="">' : esc(name.slice(0, 1));
  const mini = document.getElementById('miniAvatar');
  if (mini) mini.innerHTML = av ? '<img src="' + esc(av) + '" alt="">' : esc(name.slice(0, 1));
  const prev = document.getElementById('setAvatarPreview');
  if (prev) prev.innerHTML = av ? '<img src="' + esc(av) + '" alt="">' : esc(name.slice(0, 1));
}
/* 右侧标签面板：展示全部标签及对应文档数量，点击标签筛选笔记。 */
const SIDE_TAG_COLORS = ['#4c8dff', '#22b573', '#f5a623', '#e0526e', '#9b6dff', '#00a6a6', '#8a9099'];
let tagPanelOpen = false;
function closeTagPanel(skipRender) {
  tagPanelOpen = false;
  const panel = $('#tagPanel'); if (panel) panel.classList.remove('show');
  const main = $('.main'); if (main) main.classList.remove('tag-panel-open');
  if (state && state.view === 'tags' && !state.tagFilter) state.view = 'all';
  if (!skipRender) { try { renderSidebar(); } catch (e) { } }
}
function openTagPanel() {
  const panel = $('#tagPanel');
  if (!panel) return;
  // 与右侧文档大纲互斥，避免两个右侧面板重叠
  const o = $('#outline');
  if (o && o.classList.contains('show')) {
    o.classList.remove('show', 'peek');
    const main0 = $('.main'); if (main0) main0.classList.remove('outline-open');
    const ob = $('#btnOutline'); if (ob) ob.classList.remove('on');
    const op = $('#outlinePin'); if (op) op.classList.remove('on');
    if (state && state.settings) { state.settings.outlinePinned = false; state.settings.outlineOpen = false; }
  }
  tagPanelOpen = true;
  panel.classList.add('show');
  const main = $('.main'); if (main) main.classList.add('tag-panel-open');
  renderSideTags();
}
function toggleTagPanel() { if (tagPanelOpen) closeTagPanel(); else openTagPanel(); }
function renderSideTags() {
  const box = $('#tagPanelList');
  if (!box) return;
  const map = new Map();
  scopeDocsLive().forEach(d => (d.tags || []).forEach(t => {
    const k = (t || '').trim(); if (!k) return;
    map.set(k, (map.get(k) || 0) + 1);
  }));
  const tags = Array.from(map.keys()).sort((a, b) => a.localeCompare(b, 'zh'));
  const cur = state.tagFilter || '';
  const cntEl = $('#tagPanelCount');
  if (cntEl) cntEl.textContent = tags.length ? `${tags.length} 个` : '';
  if (!tags.length) {
    box.innerHTML = `<div class="tp-empty">${state.kbScopeAll ? '' : '当前知识库'}还没有标签<br>打开笔记在标题下方点「＋ 标签」添加</div>`;
    return;
  }
  box.innerHTML = tags.map((t, i) =>
    `<button type="button" class="tag-item ${cur === t ? 'on' : ''}" data-tag-panel="${esc(t)}" title="筛选标签：${esc(t)}">
       <span class="tdot" style="background:${SIDE_TAG_COLORS[i % SIDE_TAG_COLORS.length]}"></span>
       <span class="tname">${esc(t)}</span>
       <span class="tcount">${map.get(t)} 篇</span>
     </button>`).join('');
  $$('.tag-item', box).forEach(el => el.onclick = () => {
    const t = el.dataset.tagPanel;
    state.tagFilter = state.tagFilter === t ? '' : t;
    state.view = state.tagFilter ? 'tags' : 'all';
    renderSidebar();
  });
}
/* ================= 快捷入口：侧栏底部行 + 底部悬浮快捷栏（V4.11.0） ================= */
const QUICK_ENTRIES = [
  { view: 'all', label: '全部文档', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 4h11l3 3v13H5z"/><path d="M8 11h8M8 15h8"/></svg>' },
  { view: 'recent', label: '最近使用', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>' },
  { view: 'star', label: '收藏', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 4l2.4 5 5.6.8-4 3.9 1 5.5-5-2.7-5 2.7 1-5.5-4-3.9 5.6-.8z"/></svg>' },
  { view: 'schedule', label: '日程', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="16" rx="2"/><path d="M3.5 9.5h17M8 3v3M16 3v3"/><path d="M7.5 13h4M7.5 16.5h7"/></svg>' },
  { view: 'notes', label: '小记', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.2a3.2 3.2 0 0 1 3.2-3.2h9.6A3.2 3.2 0 0 1 20 7.2v6.1a3.2 3.2 0 0 1-3.2 3.2H10l-4.4 3.6v-3.9A3.2 3.2 0 0 1 4 13.3z"/><path d="M8 8.6h8M8 11.8h5"/></svg>' },
  { view: 'todo', label: '待办', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M7.5 9l1.8 1.8L12 8M7.5 15.5l1.8 1.8L12 14.5M15 9h3M15 15.5h3"/></svg>' },
  { view: 'contacts', label: '联系人', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5M16 5.2a3 3 0 0 1 0 5.6M17.5 14c2 .7 3.2 2.4 3.2 4.6"/></svg>' },
  { view: 'projects', label: '项目', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="7.2" width="17.6" height="12.6" rx="2.2"/><path d="M8.8 7.2V5.4A1.4 1.4 0 0 1 10.2 4h3.6a1.4 1.4 0 0 1 1.4 1.4v1.8M3.2 12.2h17.6"/></svg>' },
  { view: 'tags', label: '标签', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.6L13.6 20.6a2 2 0 01-2.8 0L3 12.8V4a1 1 0 011-1h8.8l7.8 7.8a2 2 0 010 2.8z"/><circle cx="7.6" cy="7.6" r="1.3" style="fill:currentColor;stroke:none"/></svg>' },
  { view: 'trash', label: '回收站', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>' }
];
const QUICK_ENTRY_MAP = Object.fromEntries(QUICK_ENTRIES.map(e => [e.view, e]));
const DEFAULT_QUICK_SHORTCUTS = ['schedule', 'todo', 'contacts'];
const QUICK_ADD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';

function quickEntryAvailable(view) {
  if (!QUICK_ENTRY_MAP[view]) return false;
  if (view === 'schedule') return scheduleEnabled();
  if (view === 'notes') return quickNotesOn();
  if (view === 'todo') return todoBoardOn();
  if (view === 'contacts') return contactsEnabled();
  if (view === 'projects') return projectsEnabled();
  return true;
}
function quickEntryPlace() {
  const p = state.settings && state.settings.quickEntryPlace;
  return ['sidebar', 'bottom', 'both', 'none'].includes(p) ? p : 'sidebar';
}
function quickRawViews() {
  const a = state.settings && state.settings.quickShortcuts;
  return Array.isArray(a) ? a.slice() : DEFAULT_QUICK_SHORTCUTS.slice();
}
function quickEffectiveViews() {
  const out = [];
  quickRawViews().forEach(v => {
    if (!out.includes(v) && QUICK_ENTRY_MAP[v] && quickEntryAvailable(v)) out.push(v);
  });
  return out;
}
function quickEntryBtnHTML(view, where, active) {
  const e = QUICK_ENTRY_MAP[view];
  const cls = (where === 'dock' ? 'quick-dock-btn' : 'sb-quick-btn') + (active ? ' active' : '');
  return `<button type="button" class="${cls}" data-quick-view="${view}" data-tip="${esc(e.label)}" aria-label="${esc(e.label)}">${e.icon}</button>`;
}
function quickAddBtnHTML(where) {
  const cls = (where === 'dock' ? 'quick-dock-btn' : 'sb-quick-btn') + ' is-add';
  return `<button type="button" class="${cls}" data-quick-add="1" data-tip="添加 / 管理快捷入口" aria-label="添加或管理快捷入口">${QUICK_ADD_ICON}</button>`;
}
function bindQuickBarEvents(el) {
  if (!el || el._quickBound) return;
  el._quickBound = true;
  el.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  el.addEventListener('click', e => {
    const add = e.target.closest('[data-quick-add]');
    if (add) { openQuickPop(add); return; }
    const b = e.target.closest('[data-quick-view]');
    if (b) openQuickEntry(b.dataset.quickView);
  });
  el.addEventListener('contextmenu', e => {
    const b = e.target.closest('[data-quick-view]');
    if (!b) return;
    e.preventDefault();
    removeQuickEntry(b.dataset.quickView);
  });
}
function renderQuickEntries() {
  if (!state.settings) state.settings = {};
  const place = quickEntryPlace();
  const showSb = place === 'sidebar' || place === 'both';
  const showDock = place === 'bottom' || place === 'both';
  const views = quickEffectiveViews();
  const q = (($('#searchInput') || {}).value || '').trim().toLowerCase();
  const isActive = v => !q && state.view === v;
  const sb = $('#sbQuick');
  if (sb) {
    sb.hidden = !showSb;
    sb.innerHTML = showSb
      ? views.map(v => quickEntryBtnHTML(v, 'sidebar', isActive(v))).join('') + quickAddBtnHTML('sidebar')
      : '';
    bindQuickBarEvents(sb);
  }
  const main = document.querySelector('.main');
  let dock = $('#quickDock');
  if (!dock && main) {
    dock = document.createElement('div');
    dock.id = 'quickDock';
    dock.className = 'quick-dock';
    dock.setAttribute('aria-label', '底部快捷入口');
    main.appendChild(dock);
  }
  if (dock) {
    dock.hidden = !showDock;
    if (showDock) {
      dock.innerHTML = views.map(v => quickEntryBtnHTML(v, 'dock', isActive(v))).join('') +
        (views.length ? '<span class="quick-dock-sep"></span>' : '') + quickAddBtnHTML('dock');
    } else {
      dock.innerHTML = '';
    }
    bindQuickBarEvents(dock);
  }
}
function openQuickEntry(view) {
  if (!QUICK_ENTRY_MAP[view] || !quickEntryAvailable(view)) return;
  closeQuickPop();
  const nav = document.querySelector(`.nav-item[data-view="${view}"]`);
  if (nav && !nav.hidden) { nav.click(); return; }
  const si = $('#searchInput');
  state.view = view;
  if (si) si.value = '';
  renderSidebar();
}
let qiPopEl = null, qiPopAnchor = null;
function qiPopOutside(e) {
  if (!qiPopEl) return;
  if (qiPopEl.contains(e.target)) return;
  if (qiPopAnchor && qiPopAnchor.contains(e.target)) return;
  closeQuickPop();
}
function qiPopKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeQuickPop(); }
}
function closeQuickPop() {
  if (qiPopEl) qiPopEl.remove();
  qiPopEl = null; qiPopAnchor = null;
  document.removeEventListener('pointerdown', qiPopOutside, true);
  document.removeEventListener('keydown', qiPopKey, true);
  window.removeEventListener('resize', closeQuickPop);
}
function syncQuickPop() {
  if (!qiPopEl) return;
  const views = quickEffectiveViews();
  $$('.quick-pop-item', qiPopEl).forEach(it => {
    const on = views.includes(it.dataset.quickToggle);
    it.classList.toggle('on', on);
    const ck = $('.qp-ck', it);
    if (ck) ck.textContent = on ? '✓' : '＋';
  });
}
function openQuickPop(anchor) {
  if (qiPopEl && qiPopAnchor === anchor) { closeQuickPop(); return; }
  closeQuickPop();
  const views = quickEffectiveViews();
  const items = QUICK_ENTRIES.filter(e => quickEntryAvailable(e.view));
  const pop = document.createElement('div');
  pop.className = 'quick-pop';
  pop.id = 'quickPop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', '管理快捷入口');
  pop.innerHTML = '<div class="quick-pop-hd"><b>快捷入口</b><span>仅显示图标</span></div>' +
    '<div class="quick-pop-list">' + (items.length ? items.map(e => {
      const on = views.includes(e.view);
      return `<button type="button" class="quick-pop-item${on ? ' on' : ''}" data-quick-toggle="${e.view}"><span class="qp-ico">${e.icon}</span><span>${esc(e.label)}</span><span class="qp-ck">${on ? '✓' : '＋'}</span></button>`;
    }).join('') : '<div class="quick-mgr-empty">暂无可用入口，请先在「设置 → 功能」中开启模块</div>') + '</div>' +
    '<div class="quick-pop-ft">点击添加或移除；右键快捷图标也可直接移除</div>';
  document.body.appendChild(pop);
  qiPopEl = pop; qiPopAnchor = anchor;
  pop.addEventListener('click', e => {
    const it = e.target.closest('[data-quick-toggle]');
    if (!it) return;
    toggleQuickEntry(it.dataset.quickToggle);
  });
  const r = anchor.getBoundingClientRect();
  const pr = pop.getBoundingClientRect();
  let left = r.left + r.width / 2 - pr.width / 2;
  left = Math.max(10, Math.min(window.innerWidth - pr.width - 10, left));
  let top = r.top - pr.height - 10;
  if (top < 10) top = Math.min(window.innerHeight - pr.height - 10, r.bottom + 10);
  pop.style.left = Math.round(left) + 'px';
  pop.style.top = Math.max(10, Math.round(top)) + 'px';
  document.addEventListener('pointerdown', qiPopOutside, true);
  document.addEventListener('keydown', qiPopKey, true);
  window.addEventListener('resize', closeQuickPop);
}
function toggleQuickEntry(view) {
  if (!QUICK_ENTRY_MAP[view] || !quickEntryAvailable(view)) return;
  const has = Array.isArray(state.settings.quickShortcuts);
  let list = has ? state.settings.quickShortcuts.slice() : quickEffectiveViews();
  let added = false;
  if (list.includes(view)) list = list.filter(v => v !== view);
  else { list.push(view); added = true; }
  state.settings.quickShortcuts = list.filter((v, i, a) => QUICK_ENTRY_MAP[v] && a.indexOf(v) === i);
  persist();
  renderQuickEntries();
  syncQuickPop();
  syncQuickMgr();
  toast((added ? '已添加快捷入口：' : '已移除快捷入口：') + QUICK_ENTRY_MAP[view].label);
}
function removeQuickEntry(view) {
  const e = QUICK_ENTRY_MAP[view];
  if (!e || !quickEntryAvailable(view)) return;
  const list = Array.isArray(state.settings.quickShortcuts) ? state.settings.quickShortcuts.slice() : quickEffectiveViews();
  if (!list.includes(view)) return;
  state.settings.quickShortcuts = list.filter(v => v !== view);
  persist();
  renderQuickEntries();
  syncQuickPop();
  syncQuickMgr();
  toast('已移除快捷入口：' + e.label);
}
function syncQuickMgr(root) {
  const scope = root || document;
  const views = quickEffectiveViews();
  $$('.quick-mgr-item', scope).forEach(btn => {
    const on = views.includes(btn.dataset.quickToggle);
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    const ck = $('.qmi-ck', btn);
    if (ck) ck.textContent = on ? '✓' : '＋';
  });
}
function syncQuickPlaceBtns(root) {
  const scope = root || document;
  const p = quickEntryPlace();
  $$('[data-quick-place]', scope).forEach(b => b.classList.toggle('on', b.dataset.quickPlace === p));
}
function quickMgrItemsHTML() {
  const views = quickEffectiveViews();
  return QUICK_ENTRIES.filter(e => quickEntryAvailable(e.view)).map(e => {
    const on = views.includes(e.view);
    return `<button type="button" class="quick-mgr-item${on ? ' on' : ''}" data-quick-toggle="${e.view}" aria-pressed="${on}">${e.icon}<span>${esc(e.label)}</span><span class="qmi-ck">${on ? '✓' : '＋'}</span></button>`;
  }).join('') || '<span class="quick-mgr-empty">暂无可用入口，请先在下方「功能」中开启模块</span>';
}
function refreshQuickMgr(root) {
  const box = typeof root !== 'undefined' && root ? $('#quickMgr', root) : $('#quickMgr');
  if (!box) return;
  box.innerHTML = quickMgrItemsHTML();
  syncQuickMgr(box);
}
function quickSettingsHTML() {
  const qp = quickEntryPlace();
  const places = [['sidebar', '侧边栏'], ['bottom', '底部'], ['both', '同时展示'], ['none', '都不展示']];
  return `<div class="set-sec">
      <h4>快捷入口</h4>
      <div class="set-row">
        <div class="st"><b>展示位置</b><span>侧边栏：设置那一行的图标；底部：主区域下方悬浮快捷栏；可同时展示或都不展示</span></div>
        <div class="theme-seg quick-place-seg">
          ${places.map(([k, n]) => `<button type="button" data-quick-place="${k}" class="${qp === k ? 'on' : ''}">${n}</button>`).join('')}
        </div>
      </div>
      <div class="set-row">
        <div class="st"><b>快捷入口</b><span>点击勾选要显示的入口（仅图标）；侧边栏图标右侧「＋」可快速添加，右键图标可移除</span></div>
        <div class="quick-mgr" id="quickMgr">${quickMgrItemsHTML()}</div>
      </div>
    </div>`;
}

/* ---------------- 桌面壳：全局快捷键 + 待办本地提醒 ---------------- */
const DEFAULT_HOTKEY = 'Alt+Meta+KeyN';
let settingsHotkeyMsg = '';
let hotkeySyncSeq = 0;
let hotkeyCaptureHandler = null;

function hotkeyLabel(combo) {
  const map = {
    Meta: '⌘', Command: '⌘', Cmd: '⌘', Alt: '⌥', Option: '⌥', Ctrl: '⌃', Control: '⌃', Shift: '⇧',
    Space: '空格', Enter: '↩', Tab: '⇥', Backspace: '⌫', Delete: '⌦', Escape: 'Esc',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→'
  };
  return String(combo || '').split('+').filter(Boolean).map(p => map[p] || p.replace(/^Key/, '').replace(/^Digit/, '')).join('');
}

function hotkeyFromEvent(e) {
  const code = e.code || '';
  const isMod = /^(Meta|Control|Alt|Shift)(Left|Right)$/.test(code);
  if (!code || isMod) return '';
  const mods = [];
  if (e.metaKey) mods.push('Meta');
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (!mods.some(m => m === 'Meta' || m === 'Ctrl' || m === 'Alt')) return '';
  const ok = /^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-9]|20)|Space|Enter|Tab|Backspace|Delete|Escape|Arrow(Up|Down|Left|Right)|Equal|Minus|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|Backquote|Home|End|PageUp|PageDown)$/;
  if (!ok.test(code)) return '';
  return mods.concat(code).join('+');
}

function updateHotkeyUI() {
  if (!state || !state.settings) return;
  const s = state.settings;
  const btn = $('#hotkeyRec');
  const disp = $('#hotkeyDisplay');
  const sw = $('#globalHotkeySw');
  const hint = $('#hotkeyHint');
  const hintRow = $('#hotkeyHintRow');
  const recording = !!(btn && btn.dataset.recording === '1');
  if (sw) sw.checked = s.globalHotkeyOn !== false;
  if (btn) {
    btn.classList.toggle('on', recording);
    btn.disabled = !s.globalHotkeyOn || !inTauriShell();
    btn.title = !inTauriShell() ? '仅桌面版支持全局快捷键' : (s.globalHotkeyOn ? '点击后按下新的组合键' : '请先开启全局快捷键');
  }
  if (disp) {
    if (recording) disp.innerHTML = '<span class="hk-ph">按下组合键…</span>';
    else disp.textContent = hotkeyLabel(s.globalHotkey || DEFAULT_HOTKEY);
  }
  if (hint && hintRow) {
    hint.textContent = settingsHotkeyMsg || '';
    hintRow.style.display = settingsHotkeyMsg ? '' : 'none';
  }
}

function stopHotkeyCapture() {
  if (hotkeyCaptureHandler) {
    document.removeEventListener('keydown', hotkeyCaptureHandler, true);
    hotkeyCaptureHandler = null;
  }
  const btn = $('#hotkeyRec');
  if (btn) delete btn.dataset.recording;
  updateHotkeyUI();
}

async function syncGlobalHotkey() {
  if (!state || !inTauriShell()) { settingsHotkeyMsg = ''; updateHotkeyUI(); return; }
  const s = state.settings || {};
  const seq = ++hotkeySyncSeq;
  let msg = '';
  try {
    await tauriInvoke('register_global_hotkey', { enabled: s.globalHotkeyOn !== false, shortcut: s.globalHotkey || DEFAULT_HOTKEY });
  } catch (err) {
    msg = (typeof err === 'string' ? err : (err && err.message ? err.message : String(err || ''))) || '注册快捷键失败';
  }
  if (seq !== hotkeySyncSeq) return;
  settingsHotkeyMsg = msg;
  updateHotkeyUI();
}

function todoRemindOffsetOf(t) {
  if (t && (t.remindOffset === -1 || t.remindOffset === '-1')) return -1;
  const n = Number(t && t.remindOffset);
  return Number.isFinite(n) ? Math.min(10080, Math.max(0, Math.round(n))) : 0;
}
function todoRemindLabel(offset) {
  const n = Number(offset) || 0;
  if (n <= 0) return '到期提醒';
  if (n === 5) return '提前 5 分钟';
  if (n === 10) return '提前 10 分钟';
  if (n === 30) return '提前 30 分钟';
  if (n === 60) return '提前 1 小时';
  if (n === 1440) return '提前 1 天';
  if (n % 1440 === 0) return '提前 ' + (n / 1440) + ' 天';
  if (n % 60 === 0) return '提前 ' + (n / 60) + ' 小时';
  return '提前 ' + n + ' 分钟';
}

/* 待办 → 提醒列表：未设置时间的待办按当天 09:00 计算；24 小时内到期的才参与提醒 */
function buildTodoReminders(nowInput) {
  const td = state.todoData || {};
  const tasks = Array.isArray(td.tasks) ? td.tasks : [];
  const lists = Array.isArray(td.lists) ? td.lists : [];
  const now = typeof nowInput === 'number' ? nowInput : Date.now();
  const pad = n => String(n).padStart(2, '0');
  const fmt = ms => {
    const d = new Date(ms);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  const out = [];
  tasks.forEach(t => {
    if (!t || t.done || t.abandoned || !t.due) return;
    const offset = todoRemindOffsetOf(t);
    if (offset < 0) return;
    const dueMs = new Date(t.due).getTime();
    if (!Number.isFinite(dueMs)) return;
    const allDay = /T00:00(?::00)?$/.test(String(t.due));
    const base = allDay ? dueMs + 9 * 60 * 60 * 1000 : dueMs;
    const at = base - offset * 60 * 1000;
    if (at < now - 24 * 60 * 60 * 1000) return;
    if (at > now + 60 * 24 * 60 * 60 * 1000) return;
    const list = lists.find(l => l.id === t.listId);
    const prefix = list && list.name && list.id !== 'inbox' ? '[' + list.name + '] ' : '';
    let body = prefix + '到期 ' + fmt(base);
    const note = String(t.notes || '').replace(/\s+/g, ' ').trim();
    if (note) body += '\n' + note.slice(0, 140);
    out.push({
      key: String(t.id) + '|' + String(t.due) + '|' + offset,
      taskId: String(t.id),
      title: String(t.title || '未命名任务').slice(0, 120),
      label: todoRemindLabel(offset),
      body: body.slice(0, 400),
      at,
      due: t.due
    });
  });
  return out;
}

/* ---------------- 待办到期提醒：系统级本地通知 + 应用内提醒卡片 ---------------- */
const TODO_NOTIFY_STORE_KEY = 'ym_todo_internal_notified_v1';
const TODO_NOTIFY_CATCHUP_MS = 2 * 60 * 60 * 1000;   // 重开应用时只补最近 2 小时内错过的提醒
const TODO_NATIVE_SCHEDULED_KEY = 'ym_todo_native_scheduled_v1';
let todoNativeScheduleSeq = 0;
let todoNativeScheduleTimer = null;
const TODO_NOTIFY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
let todoNotifySeenCache = null;

function readTodoNotified() {
  if (todoNotifySeenCache) return todoNotifySeenCache;
  let map = {};
  try {
    const raw = JSON.parse(localStorage.getItem(TODO_NOTIFY_STORE_KEY) || '{}');
    if (raw && typeof raw === 'object') map = raw;
  } catch (e) { }
  todoNotifySeenCache = map;
  return map;
}
function writeTodoNotified(map, now) {
  const cutoff = now - 7 * 24 * 60 * 60 * 1000;
  Object.keys(map).forEach(k => { if (!(Number(map[k]) >= cutoff)) delete map[k]; });
  todoNotifySeenCache = map;
  try { localStorage.setItem(TODO_NOTIFY_STORE_KEY, JSON.stringify(map)); } catch (e) { }
}
function notifyStackEl() {
  let el = $('#notifyStack');
  if (!el) {
    el = document.createElement('div');
    el.id = 'notifyStack';
    el.className = 'notify-stack';
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  return el;
}
function dismissInternalNotification(card) {
  if (!card || !card.parentNode) return;
  card.classList.add('out');
  setTimeout(() => { try { card.remove(); } catch (e) { } }, 190);
}
function clearInternalNotifications() {
  $$('#notifyStack .notify-card').forEach(c => c.remove());
}
function openTodoFromNotification(taskId) {
  state.view = 'todo';
  const si = $('#searchInput'); if (si) si.value = '';
  try { renderSidebar(); } catch (e) { }
  if (!taskId) return;
  let tries = 0;
  const timer = setInterval(() => {
    const api = todoApi();
    if (api && todoFrameReady) {
      clearInterval(timer);
      try { if (api.openTask) api.openTask(taskId); } catch (e) { }
    } else if (++tries > 40) clearInterval(timer);
  }, 80);
}
function showInternalNotification(item, opts) {
  opts = opts || {};
  const stack = notifyStackEl();
  if (opts.test) $$('.notify-card.is-test', stack).forEach(c => c.remove());
  while (stack.children.length >= 4) stack.lastElementChild.remove();
  const card = document.createElement('div');
  const isChip = item.kind === 'chip';
  const canOpen = isChip ? !!item.docId : !!item.taskId;
  card.className = 'notify-card' + (opts.test ? ' is-test' : '') + (isChip ? ' is-chip' : '');
  card.dataset.key = item.key || '';
  const label = item.label ? '<i></i><span>' + esc(item.label) + '</span>' : '';
  const action = canOpen ? '<button type="button" class="notify-btn primary" data-notify-open>' + (isChip ? '打开笔记' : '查看待办') + '</button>' : '';
  card.innerHTML =
    '<div class="notify-ic">' + TODO_NOTIFY_ICON + '</div>' +
    '<div class="notify-main">' +
      '<div class="notify-kicker"><b>' + (isChip ? '笔记提醒' : '待办提醒') + '</b>' + label + '</div>' +
      '<div class="notify-title">' + esc(item.title || (isChip ? '无标题文档' : '未命名任务')) + '</div>' +
      (item.body ? '<div class="notify-body">' + esc(item.body) + '</div>' : '') +
      '<div class="notify-acts"><button type="button" class="notify-btn" data-notify-close>' + (canOpen ? '知道了' : '关闭') + '</button>' + action + '</div>' +
    '</div>' +
    '<button type="button" class="notify-x" data-notify-close aria-label="关闭">×</button>';
  card.querySelectorAll('[data-notify-close]').forEach(btn => { btn.onclick = () => dismissInternalNotification(card); });
  const openBtn = card.querySelector('[data-notify-open]');
  if (openBtn) openBtn.onclick = () => {
    dismissInternalNotification(card);
    if (isChip) openChipFromNotification(item.taskId || item); else openTodoFromNotification(item.taskId);
  };
  stack.prepend(card);
  return card;
}
function openChipFromNotification(ref) {
  let docId = '', date = '', time = '', idx = -1;
  if (typeof ref === 'string') {
    const p = ref.split('|');
    docId = p[1] || ''; date = p[2] || ''; time = p[3] || ''; idx = parseInt(p[4] || '-1', 10);
  } else if (ref && typeof ref === 'object') {
    docId = ref.docId || ''; date = ref.chipDate || ''; time = ref.chipTime || ''; idx = typeof ref.chipIndex === 'number' ? ref.chipIndex : -1;
  }
  if (!docId || !getDoc(docId) || (getDoc(docId).deleted)) return;
  try { const mb = document.querySelector('.modal-bg'); if (mb && typeof closeModal === 'function') closeModal(); } catch (e) { }
  try { openDoc(docId, { force: true, allowDeleted: false }); } catch (e) { return; }
  setTimeout(() => {
    try {
      const chips = Array.from(document.querySelectorAll('#editor .cc-date'));
      let el = null;
      if (idx >= 0 && chips[idx]) el = chips[idx];
      if (!el && date) el = chips.find(c => c.dataset.date === date && (c.dataset.time || '09:00') === time) || null;
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add('notify-flash');
        setTimeout(() => { try { el.classList.remove('notify-flash'); } catch (e) { } }, 2600);
      }
    } catch (e) { }
  }, 260);
}
function handleSystemNotificationClick(ref) {
  const s = String(ref || '');
  if (!s) return;
  if (s.indexOf('chip|') === 0) openChipFromNotification(s);
  else if (s.indexOf('test-') !== 0) openTodoFromNotification(s);
}
function readTodoNativeScheduled() {
  try {
    const raw = JSON.parse(localStorage.getItem(TODO_NATIVE_SCHEDULED_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch (e) { return {}; }
}
function deliverTodoSystemNotification(r) {
  if (!inTauriShell() || !r) return;
  try {
    const p = tauriInvoke('notify_todo', {
      title: r.title || '未命名任务',
      subtitle: r.label || '待办提醒',
      body: r.body || '',
      taskId: r.taskId || '',
      sound: true
    });
    if (p && p.catch) p.catch(err => console.warn('[todo] 系统通知发送失败', err));
  } catch (e) { console.warn('[todo] 系统通知发送失败', e); }
}
/* 把未来 60 天内的待办提醒交给系统层定时投递：应用隐藏/在后台时也能弹系统通知 */
function scheduleNativeTodoNotifications() {
  if (!inTauriShell() || !state || !state.settings) return;
  const seq = ++todoNativeScheduleSeq;
  clearTimeout(todoNativeScheduleTimer);
  todoNativeScheduleTimer = setTimeout(() => {
    if (seq !== todoNativeScheduleSeq) return;
    const now = Date.now();
    const on = state.settings.todoNotifyOn !== false;
    const list = on
      ? [...buildTodoReminders(now), ...buildChipReminders(now)].sort((a, b) => a.at - b.at).filter(r => r.at > now + 1000).slice(0, 64)
      : [];
    const map = {};
    list.forEach(r => { map[r.key] = r.at; });
    const items = list.map(r => r.kind === 'chip' ? ({
      taskId: r.taskId,
      title: '笔记提醒',
      subtitle: String(r.docTitle || '无标题文档').slice(0, 100),
      body: r.body || '',
      at: r.at
    }) : ({
      taskId: r.taskId,
      title: r.title,
      subtitle: r.label || '',
      body: r.body || '',
      at: r.at
    }));
    Promise.resolve()
      .then(() => tauriInvoke('schedule_todo_notifications', { items }))
      .then(() => {
        if (seq !== todoNativeScheduleSeq) return;
        try { localStorage.setItem(TODO_NATIVE_SCHEDULED_KEY, JSON.stringify(map)); } catch (e) { }
      })
      .catch(err => console.warn('[todo] 系统通知调度失败', err));
    try { syncReminderCalendar(); } catch (e) { console.warn('[todo] 系统日历提醒同步失败', e); }
  }, 300);
}
/* ---------------- 系统日历提醒（macOS EventKit） ----------------
   把未来 60 天内的待办/笔记提醒写入专属日历「云猫笔记提醒」并设置到期警报：
   即使云猫笔记窗口关闭或应用退出，macOS 日历也会按时弹出原生提醒。
   按提醒内容生成签名做增量同步，签名不变时不重复调用系统日历。 */
let calendarRemindSeq = 0;
let calendarRemindSig = '';
let calendarRemindState = null;
let calendarRemindWarned = false;
let calendarRemindRetryTimer = null;
function buildCalendarReminderItems(now) {
  const notifyOn = state.settings.todoNotifyOn !== false;
  const calOn = state.settings.calendarRemindOn !== false;
  if (!notifyOn || !calOn) return [];
  const list = [...buildTodoReminders(now), ...buildChipReminders(now)]
    .sort((a, b) => a.at - b.at)
    .filter(r => r.at > now + 1000)
    .slice(0, 96);
  return list.map(r => r.kind === 'chip' ? ({
    key: r.key,
    title: String(r.docTitle || '笔记提醒').slice(0, 100),
    subtitle: '笔记提醒 · ' + String(r.label || '到点提醒'),
    body: String(r.body || ''),
    at: r.at
  }) : ({
    key: r.key,
    title: String(r.title || '未命名任务').slice(0, 100),
    subtitle: '待办提醒 · ' + String(r.label || '到点提醒'),
    body: String(r.body || ''),
    at: r.at
  }));
}
function calendarRemindStatusText(res) {
  if (!res) return '';
  if (res.unsupported) return '当前系统不支持写入系统日历';
  if (res.authorized) {
    const name = res.calendar || '云猫笔记提醒';
    if (!res.count) return (state.settings.calendarRemindOn === false || state.settings.todoNotifyOn === false)
      ? '系统日历提醒已关闭'
      : '已同步：当前没有需要写入的系统日历提醒';
    return '已同步 ' + res.count + ' 条提醒到系统日历「' + name + '」（应用退出后仍会提醒）';
  }
  if (res.status === 'denied' || res.status === 'restricted' || res.status === 'writeOnly') {
    return '未获得日历权限：请到「系统设置 → 隐私与安全性 → 日历」允许云猫笔记访问';
  }
  if (res.pending) return '正在等待你确认日历权限…';
  return res.error ? String(res.error) : '系统日历提醒未启用';
}
function refreshCalendarRemindStatusUI() {
  const el = document.getElementById('calendarRemindStatus');
  if (!el) return;
  el.textContent = calendarRemindState ? calendarRemindStatusText(calendarRemindState) : '把待办和笔记提醒写入系统日历，应用退出后也会由 macOS 提醒';
}
function syncReminderCalendar(force) {
  if (!inTauriShell() || !state || !state.settings) return;
  clearTimeout(calendarRemindRetryTimer);
  const now = Date.now();
  const items = buildCalendarReminderItems(now);
  const sig = JSON.stringify(items);
  if (!force && sig === calendarRemindSig) return;
  const seq = ++calendarRemindSeq;
  Promise.resolve()
    .then(() => tauriInvoke('calendar_sync_reminders', { items }))
    .then(res => {
      if (seq !== calendarRemindSeq) return;
      if (res && res.pending) {
        calendarRemindState = res;
        refreshCalendarRemindStatusUI();
        calendarRemindRetryTimer = setTimeout(() => {
          if (state.settings.calendarRemindOn !== false && state.settings.todoNotifyOn !== false) syncReminderCalendar();
        }, 2500);
        return;
      }
      calendarRemindSig = sig;
      calendarRemindState = res || null;
      refreshCalendarRemindStatusUI();
      if (res && res.authorized === false && (res.status === 'denied' || res.status === 'restricted') && items.length && !calendarRemindWarned) {
        calendarRemindWarned = true;
        toast('未获得系统日历权限，无法写入应用外提醒；请在 系统设置 → 隐私与安全性 → 日历 中允许云猫笔记');
      }
    })
    .catch(err => {
      if (seq !== calendarRemindSeq) return;
      calendarRemindState = { ok: false, authorized: false, status: 'error', error: String(err && err.message ? err.message : err) };
      refreshCalendarRemindStatusUI();
      console.warn('[todo] 系统日历提醒同步失败', err);
    });
}
function checkTodoReminders(nowInput) {
  if (!state || !state.settings) return [];
  const on = state.settings.todoNotifyOn !== false;
  const now = typeof nowInput === 'number' ? nowInput : Date.now();
  const list = on ? buildTodoReminders(now) : [];
  const seen = readTodoNotified();
  const scheduled = readTodoNativeScheduled();
  let dirty = false;
  const fresh = [];
  list.forEach(r => {
    if (r.at > now) return;
    if (seen[r.key]) return;
    seen[r.key] = now;
    dirty = true;
    if (now - r.at > TODO_NOTIFY_CATCHUP_MS) return;   // 太久以前的旧提醒只记已读，不弹卡片
    fresh.push(r);
  });
  if (dirty) writeTodoNotified(seen, now);
  if (on) fresh.sort((a, b) => a.at - b.at).forEach(r => {
    // 已经交给系统层定时投递且刚触发时不重复发，避免一次提醒弹两条
    const wasScheduled = scheduled[r.key] && Math.abs(now - r.at) <= 120000;
    if (!wasScheduled) deliverTodoSystemNotification(r);
    showInternalNotification(r);
  });
  return fresh;
}
function initTodoSystemNotificationEvents() {
  if (!inTauriShell()) return;
  try {
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (ev && typeof ev.listen === 'function') {
      ev.listen('todo-notification-clicked', e => {
        const id = e && e.payload && e.payload.taskId;
        if (id) handleSystemNotificationClick(String(id));
      });
    }
  } catch (e) { console.warn('[todo] 监听系统通知点击失败', e); }
}
let todoRemindTimer = null;
function scheduleReminderCheck(delay) {
  if (!state) return;
  clearTimeout(todoRemindTimer);
  todoRemindTimer = setTimeout(() => {
    try { checkTodoReminders(); } catch (e) { console.warn('[todo] 待办提醒检查失败', e); }
    try { checkChipReminders(); } catch (e) { console.warn('[chip] 笔记日期提醒检查失败', e); }
  }, typeof delay === 'number' ? delay : 1200);
}
function showTodoNotifyTest() {
  showInternalNotification({
    key: 'test',
    title: '待办到期提醒测试',
    label: '系统通知',
    body: '这是一条待办提醒测试。到点时会同时通过系统通知弹出，应用在后台或窗口隐藏时也能看到。'
  }, { test: true });
  if (inTauriShell()) {
    try {
      const p = tauriInvoke('notify_todo', {
        title: '待办到期提醒测试',
        subtitle: '云猫笔记',
        body: '到点的待办会通过系统通知弹出，点击通知可直接打开对应任务。',
        taskId: 'test-' + Date.now(),
        sound: true
      });
      if (p && p.catch) p.catch(err => toast('系统通知发送失败：' + (typeof err === 'string' ? err : (err && err.message) || String(err))));
    } catch (e) { toast('系统通知发送失败：' + (e && e.message ? e.message : String(e))); }
  }
}

function renderSidebar() {
  const list = $('#sbList');
  const prevView = lastMainView;
  if (state.view === 'projects' && !projectsEnabled()) state.view = 'all';
  // 非工具类侧栏视图（最近/收藏/标签/回收站/日历等）主区回到文档页；工具模块保持独立页面
  if (!['all', 'notes', 'todo', 'schedule', 'contacts', 'projects'].includes(state.view) && state.kbPage && state.kbPage !== 'doc') state.kbPage = 'doc';
  lastMainView = state.view;
  // 日程视图：主区域切到日程看板（侧栏列表留空），其余视图恢复编辑区
  if (typeof showSchedulePane === 'function') {
    try { showSchedulePane(state.view === 'schedule' && scheduleEnabled(), prevView); } catch (e) { }
    try { showToolPanes(); } catch (e) { }
  }
  renderKbBar();
  renderSideTags();
  const q = ($('#searchInput').value || '').trim().toLowerCase();
  if (!q && searchAllKbs) searchAllKbs = false;
  const scopedLive = scopeDocsLive();
  const scopedTrash = scopeDocsTrash();
  $('#cntAll').textContent = scopedLive.length;
  $('#cntTrash').textContent = scopedTrash.length || '';
  // 日程入口：设置里启用后才显示
  const navCt = $('#navContacts');
  if (navCt) {
    navCt.hidden = !contactsEnabled();
    const cnt = $('#cntPeople');
    if (cnt) cnt.textContent = contactsEnabled() ? ((state.people || []).length || '') : '';
  }
  const navSc = $('#navSchedule');
  if (navSc) {
    const on = scheduleEnabled();
    navSc.hidden = !on;
    const cnt = $('#cntEvents');
    if (cnt) cnt.textContent = on ? (eventsAll().length || '') : '';
    if (!on && state.view === 'schedule') state.view = 'all';
  }
  const navPr = $('#navProjects');
  if (navPr) {
    const on = projectsEnabled();
    navPr.hidden = !on;
    const cnt = $('#cntProjects');
    if (cnt) cnt.textContent = on ? (((state.projectsData && state.projectsData.projects) || []).length || '') : '';
    if (!on && state.view === 'projects') state.view = 'all';
  }

  const activeNavView = tagPanelOpen ? 'tags' : state.view;
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === activeNavView && !q));
  // 日历入口：设置里启用后才显示
  const navCal = $('[data-view="calendar"]');
  if (navCal) {
    navCal.hidden = !calendarEnabled();
    if (!calendarEnabled() && state.view === 'calendar') state.view = 'all';
  }
  // 折叠态窄图标条：只展示已开启的功能模块，且与当前视图同步高亮
  // 画板 / 思维笔记没有「直接新建」的入口，收起态窄栏不再放它们的按钮（V3.8）
  const mrVis = { schedule: scheduleEnabled(), projects: projectsEnabled(),
    notes: quickNotesOn(), todo: todoBoardOn() };
  $$('#miniRail .mr-btn[data-mr]').forEach(x => {
    const k = x.dataset.mr;
    if (Object.prototype.hasOwnProperty.call(mrVis, k)) x.hidden = !mrVis[k];
    x.classList.toggle('active', !q && k === state.view && !x.hidden);
  });
  // 快捷入口同步（侧栏底部行 / 底部悬浮快捷栏）
  try { renderQuickEntries(); } catch (e) { }

  // 搜索优先：默认只搜当前知识库，可一键扩展到全部知识库
  if (q) {
    const match = d => (d.title || '').toLowerCase().includes(q) ||
      (d.content || '').toLowerCase().includes(q) ||
      (d.tags || []).some(t => String(t).toLowerCase().includes(q));
    const allHits = docsLive().filter(match);
    const showAll = !!state.kbScopeAll || searchAllKbs;
    if (showAll) {
      list.innerHTML = `<div class="sec-head">搜索结果 · 全部知识库 ${allHits.length}${!state.kbScopeAll ? '<span class="spacer"></span><button class="sec-link" id="btnSearchLocal" title="只看当前知识库">只看当前</button>' : ''}</div>` +
        (allHits.length ? allHits.map(d => docRow(d, { kbTag: true })).join('') : `<div class="empty-tip">没有匹配「${esc(q)}」的文档</div>`);
      const localBtn = $('#btnSearchLocal', list);
      if (localBtn) localBtn.onclick = () => { searchAllKbs = false; renderSidebar(); };
    } else {
      const kid = currentKbId();
      const localHits = allHits.filter(d => docKbId(d) === kid);
      const more = allHits.length - localHits.length;
      list.innerHTML = `<div class="sec-head">搜索结果 · 当前知识库 ${localHits.length}</div>` +
        (localHits.length ? localHits.map(d => docRow(d)).join('') : `<div class="empty-tip">当前知识库没有匹配「${esc(q)}」的文档</div>`) +
        (more > 0 ? `<div class="search-more" id="btnSearchAll" role="button" tabindex="0"><span>在全部知识库中搜索</span><span class="sm-count">另有 ${more} 篇</span></div>` : '');
      const moreBtn = $('#btnSearchAll', list);
      if (moreBtn) moreBtn.onclick = () => { searchAllKbs = true; renderSidebar(); };
    }
    return;
  }

  if (state.view === 'calendar') {
    list.innerHTML = renderCalendar();
    bindCalendar(list);
    return;
  }

  if (state.view === 'schedule') {
    list.innerHTML = `<div class="sec-head">日程</div><div class="empty-tip">日程看板在右侧主区域展示</div>`;
    return;
  }
  if (state.view === 'trash') {
    const t = scopedTrash;
    if (state.kbScopeAll) {
      list.innerHTML = `<div class="sec-head">回收站 · ${t.length}<span class="spacer"></span><span style="font-size:11px;font-weight:400;color:var(--text-4)">全部知识库</span></div>` +
        (t.length ? t.map(d => docRow(d, { trash: true, kbTag: true })).join('') : `<div class="empty-tip">回收站是空的</div>`) +
        (t.length ? `<div class="empty-tip" style="padding:10px 10px 4px;text-align:left;line-height:1.65">恢复时回到原知识库；已删除知识库的文档恢复后放进预置知识库「个人」。</div>` : '');
    } else {
      const isOrphanDoc = d => !kbById(d.kbId);
      const own = t.filter(d => !isOrphanDoc(d) && docKbId(d) === currentKbId());
      const orphans = t.filter(isOrphanDoc);
      const kb = currentKb();
      list.innerHTML = `<div class="sec-head">回收站 · ${t.length}<span class="spacer"></span><span style="font-size:11px;font-weight:400;color:var(--text-4)">${esc(kb ? kb.name : '')}</span></div>` +
        own.map(d => docRow(d, { trash: true })).join('') +
        orphans.map(d => docRow(d, { trash: true, kbTag: true })).join('') +
        (!t.length ? `<div class="empty-tip">回收站是空的</div>` : (orphans.length ? `<div class="empty-tip" style="padding:10px 10px 4px;text-align:left;line-height:1.65">标注「已删知识库」的文档恢复后会放进当前知识库根目录。</div>` : ''));
    }
    return;
  }
  if (state.view === 'recent') {
    const kid = currentKbId();
    const inScope = d => d && !d.deleted && (state.kbScopeAll || docKbId(d) === kid);
    const ids = state.recent || [];
    const recent = ids.map(getDoc).filter(inScope).slice(0, 20);
    const rest = scopedLive.filter(d => !ids.includes(d.id)).sort(byCreated).slice(0, 10);
    const kw = state.kbScopeAll ? ' · 全部知识库' : '';
    list.innerHTML = `<div class="sec-head">最近打开${kw}</div>` +
      (recent.length ? recent.map(d => docRow(d, { kbTag: state.kbScopeAll })).join('') : `<div class="empty-tip">还没有打开过文档</div>`) +
      (rest.length ? `<div class="sec-head">更早</div>` + rest.map(d => docRow(d, { kbTag: state.kbScopeAll })).join('') : '');
    return;
  }
  if (state.view === 'star') {
    const s = scopedLive.filter(d => d.star);
    list.innerHTML = `<div class="sec-head">收藏${state.kbScopeAll ? ' · 全部知识库' : ''} · ${s.length}</div>` +
      (s.length ? s.map(d => docRow(d, { kbTag: state.kbScopeAll })).join('') : `<div class="empty-tip">${state.kbScopeAll ? '' : '当前知识库'}还没有收藏的文档</div>`);
    return;
  }

  // 标签视图：全部标签在右侧标签面板（#tagPanel）中展示，这里展示对应筛选结果
  if (state.view === 'tags') {
    const cur = state.tagFilter || '';
    if (!cur) {
      const ds = scopedLive.slice().sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0));
      list.innerHTML = `<div class="sec-head">全部文档 · ${ds.length}<span class="spacer"></span><span style="font-size:11px;font-weight:400;color:var(--text-4)">点右侧标签筛选</span></div>` +
        (ds.length ? ds.map(d => docRow(d, { kbTag: state.kbScopeAll })).join('') : `<div class="empty-tip">${state.kbScopeAll ? '' : '当前知识库'}还没有文档</div>`);
      return;
    }
    const ds = scopedLive.filter(d => (d.tags || []).some(t => (t || '').trim() === cur)).sort(byCreated);
    list.innerHTML = `<div class="sec-head">标签筛选 · ${esc(cur)} · ${ds.length} 篇<span class="spacer"></span><button class="tag-clear" data-tag="">清除筛选</button></div>` +
      (ds.length ? ds.map(d => docRow(d, { kbTag: state.kbScopeAll })).join('') : `<div class="empty-tip">该标签下${state.kbScopeAll ? '' : '当前知识库'}暂无文档</div>`);
    const clr = $('.tag-clear', list);
    if (clr) clr.onclick = () => { state.tagFilter = ''; state.view = 'tags'; renderSidebar(); };
    return;
  }

  // 全部文档：文件夹树（支持任意层级嵌套）；「全部」范围按知识库分组汇总
  let html = `<div class="sec-head">${state.kbScopeAll ? '目录 · 全部知识库' : '目录'}<span class="spacer"></span><button id="btnNewFolder" title="${state.kbScopeAll ? '新建文件夹（默认放入「个人」）' : '新建文件夹'}">＋</button></div>`;
  const renderLevel = (kbId, parentId, depth, guard) => {
    if (guard > 12) return '';             // 防异常数据造成死循环
    let out = '';
    childFolders(parentId, kbId).forEach(f => {
      // 置顶优先，其余按设置里的排序规则（手动 / 创建时间 / 修改时间 / 名称）
      const docs = docSortList(docsLive().filter(d => d.folderId === f.id && docKbId(d) === kbId));
      const open = state.openFolders[f.id] !== false;
      const kids = childFolders(f.id, kbId).length;
      out += `<div class="folder-row ${open ? 'open' : ''}" data-fid="${f.id}" data-kbid="${esc(kbId)}" style="padding-left:${8 + depth * 14}px">
        ${ICON.caret}${ICON.folder}<span class="fname" title="${esc(folderName(f.id))}">${esc(f.name)}</span>
        <span class="fcount">${docs.length || ''}</span>
        <span class="row-acts">
          <button data-fact="addmenu" title="添加下级文档或子文件夹">${ICON.plus}</button>
        </span>
      </div>`;
      if (open) {
        out += renderLevel(kbId, f.id, depth + 1, guard + 1);
        out += docs.map(d => docRow(d, { depth: depth + 1 })).join('')
          || (kids ? '' : `<div class="empty-tip" style="padding:8px 10px 12px ${22 + (depth + 1) * 14}px;text-align:left">空文件夹</div>`);
      }
    });
    return out;
  };
  if (state.kbScopeAll) {
    (state.kbs || []).forEach(kb => {
      const kbDocs = docsOfKb(kb.id);
      const folders = foldersOfKb(kb.id);
      const roots = docSortList(rootDocsOfKb(kb.id));
      html += `<div class="kb-group-hd" data-gkb="${esc(kb.id)}" title="进入「${esc(kb.name)}」">${ICON.book}<span class="gname">${esc(kb.name)}</span><span class="gcount">${kbDocs.length || ''}</span></div>`;
      if (!folders.length && !roots.length) {
        html += `<div class="empty-tip" style="padding:2px 10px 8px 26px;text-align:left">暂无文档</div>`;
        return;
      }
      html += renderLevel(kb.id, null, 0, 0);
      html += roots.map(d => docRow(d)).join('');
    });
  } else {
    const kbId = currentKbId();
    html += renderLevel(kbId, null, 0, 0);
    const loose = docSortList(rootDocsOfKb(kbId));
    if (loose.length) {
      html += `<div class="sec-head" style="margin-top:6px">未分组</div>` + loose.map(d => docRow(d)).join('');
    }
    if (!foldersOfKb(kbId).length && !loose.length) {
      html += `<div class="empty-tip" style="padding:12px 10px;text-align:left;line-height:1.7">这个知识库还是空的，点右上角 ＋ 新建文档。</div>`;
    }
  }
  list.innerHTML = html;

  const nf = $('#btnNewFolder');
  if (nf) nf.onclick = () => createFolder(null, defaultKbId());
}

/* =========================================================
   知识库（V4.33.0）
   知识库 = 独立的书：各自拥有文件夹、文档、标签、收藏与回收站
   ========================================================= */
const KB_PERSONAL = 'kb_personal';
let lastDocByKb = {};
let searchAllKbs = false;
let kbSwitcherOpen = false;

function kbById(id) { return ((state && state.kbs) || []).find(k => k.id === id) || null; }
function currentKb() { const list = (state && state.kbs) || []; return kbById(state.activeKbId) || list[0] || null; }
function currentKbId() { const k = currentKb(); return k ? k.id : KB_PERSONAL; }
function defaultKbId() { return state.kbScopeAll ? KB_PERSONAL : currentKbId(); }
function docKbId(d) { return (d && kbById(d.kbId)) ? d.kbId : KB_PERSONAL; }
function docsOfKb(kbId) { return docsLive().filter(d => docKbId(d) === kbId); }
function foldersOfKb(kbId) { return state.folders.filter(f => (f.kbId || KB_PERSONAL) === kbId); }
function scopeDocsLive() {
  const live = docsLive();
  if (state.kbScopeAll) return live;
  const kid = currentKbId();
  return live.filter(d => docKbId(d) === kid);
}
function scopeDocsTrash() {
  const t = docsTrash();
  if (state.kbScopeAll) return t;
  const kid = currentKbId();
  // 当前库的回收站 + 已删知识库遗留的孤儿文档（便于恢复）
  return t.filter(d => d.kbId === kid || !kbById(d.kbId));
}
function rootDocsOfKb(kbId) {
  return docsOfKb(kbId).filter(d => {
    if (!d.folderId) return true;
    const f = folderById(d.folderId);
    return !f || (f.kbId || KB_PERSONAL) !== kbId;
  });
}
function expandToDoc(d) {
  if (!d || !d.folderId) return;
  let fid = d.folderId, guard = 0;
  while (fid && guard++ < 24) {
    const f = folderById(fid); if (!f) break;
    state.openFolders[fid] = true;
    fid = f.parentId;
  }
}
function folderDocCountDeep(fid) {
  const ids = folderDescendantIds(fid);
  return docsLive().filter(d => d.folderId && ids.has(String(d.folderId))).length;
}
function latestOfKb(kbId) {
  let m = 0;
  docsLive().forEach(d => { if (docKbId(d) === kbId && (d.updated || 0) > m) m = d.updated || 0; });
  return m;
}
function resolveNewDocDest(folderId, kbIdOpt) {
  let fid = folderId === undefined ? (getDoc(activeDocId)?.folderId || null) : (folderId || null);
  const f = fid ? folderById(fid) : null;
  if (!f) fid = null;
  let kid = f && kbById(f.kbId) ? f.kbId : (kbIdOpt && kbById(kbIdOpt) ? kbIdOpt : defaultKbId());
  if (!kbById(kid)) kid = KB_PERSONAL;
  return { folderId: fid, kbId: kid };
}
function kbIcoHtml(size = 22) { return `<span class="kb-ico s${size}">${ICON.book}</span>`; }

/* ---------------- 侧栏知识库入口 & 切换浮层 ---------------- */
function renderKbBar() {
  const list = $('#kbNavList'); if (!list) return;
  const hubActive = !!(state.kbScopeAll || state.kbPage === 'hub');
  const kbNow = String(state.activeKbId || currentKbId() || KB_PERSONAL);
  const kbs = (state.kbs && state.kbs.length) ? state.kbs : [{ id: KB_PERSONAL, name: '个人' }];
  const rows = kbs.map(k => {
    const active = !hubActive && kbNow === String(k.id);
    return `<div class="kb-nav-item${active ? ' active' : ''}" data-kb-nav="${esc(k.id)}" title="${esc(k.desc || k.name)}">
      <span class="kb-nav-ic">${ICON.book}</span>
      <span class="kb-nav-name">${esc(k.name || '未命名知识库')}</span>
      <span class="kb-nav-count">${docsOfKb(k.id).length}</span>
    </div>`;
  }).join('');
  if (list.__kbSig !== rows) { list.__kbSig = rows; list.innerHTML = rows; }
  const allBtn = $('#kbNavAll');
  if (allBtn) allBtn.classList.toggle('active', hubActive);
}
function renderSwitcherList() {
  const box = $('#kbSwList'); if (!box) return;
  const allRow = `<div class="kb-sw-item${state.kbScopeAll ? ' active' : ''}" data-kb="__all__">
    <span class="kb-sw-ico">${ICON.bookLibrary}</span><span class="kb-sw-name">全部</span><span class="kb-sw-cnt">${docsLive().length} 篇</span>
  </div>`;
  box.innerHTML = allRow + `<div class="kb-sw-sep"></div>` + ((state.kbs || []).map(k => `<div class="kb-sw-item${!state.kbScopeAll && k.id === state.activeKbId ? ' active' : ''}" data-kb="${esc(k.id)}" title="${esc(k.desc || k.name)}">
    <span class="kb-sw-ico">${ICON.book}</span><span class="kb-sw-name">${esc(k.name)}</span><span class="kb-sw-cnt">${docsOfKb(k.id).length} 篇</span>
  </div>`).join(''));
}
function closeKbSwitcher() {
  const pop = $('#kbSwitchPop');
  if (pop) {
    if (pop._onDown) document.removeEventListener('mousedown', pop._onDown, true);
    pop.remove();
  }
  kbSwitcherOpen = false;
  const bar = $('#kbBar'); if (bar) bar.classList.remove('open');
}
function toggleKbSwitcher() {
  if (kbSwitcherOpen) { closeKbSwitcher(); return; }
  closeKbSwitcher();
  const bar = $('#kbBar'), sb = $('.sidebar');
  if (!bar || !sb) return;
  const pop = document.createElement('div');
  pop.className = 'kb-switch-pop'; pop.id = 'kbSwitchPop';
  pop.innerHTML = `<div class="kb-sw-list" id="kbSwList"></div>
    <div class="kb-sw-sep"></div>
    <div class="kb-sw-foot" data-sw-act="new">${ICON.plus}<span>新建知识库</span></div>
    <div class="kb-sw-foot" data-sw-act="all">${ICON.bookLibrary}<span>全部知识库</span><span class="kb-sw-arrow">${ICON.chevR}</span></div>`;
  sb.appendChild(pop);
  const br = bar.getBoundingClientRect(), sr = sb.getBoundingClientRect();
  pop.style.left = '8px';
  pop.style.top = Math.max(4, Math.round(br.bottom - sr.top + 4)) + 'px';
  kbSwitcherOpen = true;
  bar.classList.add('open');
  renderSwitcherList();
  pop.addEventListener('mousedown', e => e.stopPropagation());
  pop.addEventListener('click', e => {
    const item = e.target.closest('.kb-sw-item');
    if (item) {
      const id = item.dataset.kb;
      if (id === '__all__') {
        if (state.kbScopeAll) closeKbSwitcher(); else enterAll();
        return;
      }
      if (!state.kbScopeAll && id === state.activeKbId && state.kbPage === 'kbhome') { closeKbSwitcher(); return; }
      enterKb(id, { home: true });
      return;
    }
    const foot = e.target.closest('[data-sw-act]');
    if (foot) {
      const act = foot.dataset.swAct;
      closeKbSwitcher();
      if (act === 'new') newKbModal();
      else if (act === 'all') openHub();
    }
  });
  pop.addEventListener('contextmenu', e => {
    const item = e.target.closest('.kb-sw-item');
    if (!item || item.dataset.kb === '__all__') return;
    e.preventDefault(); closeKbSwitcher();
    showKbMenu(e.clientX, e.clientY, item.dataset.kb);
  });
  const onDown = ev => {
    if (pop.contains(ev.target) || ev.target.closest('#kbBar')) return;
    closeKbSwitcher();
  };
  pop._onDown = onDown;
  setTimeout(() => { if (kbSwitcherOpen) document.addEventListener('mousedown', onDown, true); }, 0);
}
function showKbMenu(x, y, kbId) {
  const kb = kbById(kbId); if (!kb) return;
  const items = [
    { label: '打开知识库', icon: MI.open, onClick: () => enterKb(kbId) },
    { label: '知识库首页', icon: ICON.home, onClick: () => enterKb(kbId, { home: true }) },
    { sep: true },
    { label: '新建文档', icon: MI.doc, onClick: () => newDoc(null, kbId) },
    { label: '新建文件夹', icon: MI.folderPlus, onClick: () => createFolder(null, kbId) },
    { sep: true },
    { label: '知识库设置', icon: ICON.gear, onClick: () => openKbSettings(kbId) }
  ];
  if (!kb.preset) {
    items.push({ sep: true });
    items.push({ label: '删除知识库', icon: MI.trash, danger: true, onClick: () => deleteKb(kbId) });
  }
  showCtxMenu(x, y, items);
}

/* ---------------- 进入 / 切换范围 ---------------- */
function enterAll() {
  closeKbSwitcher();
  if (state.kbPage === 'kbhome') state.kbPage = 'hub';
  else if (state.kbPage !== 'hub' && state.kbPage !== 'doc') state.kbPage = 'doc';
  state.kbScopeAll = true;
  if (state.view !== 'all') { state.view = 'all'; state.tagFilter = ''; }
  const si = $('#searchInput'); if (si) si.value = '';
  searchAllKbs = false;
  persist();
  renderSidebar(); renderCrumbs();
  const dw = $('#docWrap'); if (dw && state.kbPage === 'hub') dw.scrollTop = 0;
}
function enterKb(kbId, opts = {}) {
  const kb = kbById(kbId); if (!kb) return;
  closeKbSwitcher();
  if (state.kbPage === 'doc') { try { flushEditor(); } catch (e) { } }
  const changed = state.activeKbId !== kbId;
  state.kbScopeAll = false;
  state.activeKbId = kbId;
  if (changed || state.view !== 'all') { state.view = 'all'; state.tagFilter = ''; }
  const si = $('#searchInput'); if (si) si.value = '';
  searchAllKbs = false;
  if (opts.docId) {
    const d = getDoc(opts.docId);
    if (d && !d.deleted && docKbId(d) === kbId) { openDoc(d.id, { force: true }); return; }
  }
  if (!opts.home) {
    let target = lastDocByKb[kbId] ? getDoc(lastDocByKb[kbId]) : null;
    if (!target || target.deleted || docKbId(target) !== kbId) {
      target = docsOfKb(kbId).slice().sort((a, b) => (b.updated || 0) - (a.updated || 0))[0] || null;
    }
    if (target) { openDoc(target.id, { force: true }); return; }
  }
  state.kbPage = 'kbhome';
  persist();
  renderSidebar(); renderCrumbs();
  const dw = $('#docWrap'); if (dw) dw.scrollTop = 0;
}
function openHub() {
  closeKbSwitcher();
  if (state.kbPage === 'doc') { try { flushEditor(); } catch (e) { } }
  state.kbPage = 'hub';
  if (state.view !== 'all') { state.view = 'all'; state.tagFilter = ''; }
  const si = $('#searchInput'); if (si) si.value = '';
  searchAllKbs = false;
  persist();
  renderSidebar(); renderCrumbs();
  const dw = $('#docWrap'); if (dw) dw.scrollTop = 0;
}
function switchMainView(view) {
  const si = $('#searchInput'); if (si) si.value = '';
  searchAllKbs = false;
  if (view === 'contacts') { if (tagPanelOpen) closeTagPanel(true); state.view = 'contacts'; contactsQuery = ''; renderSidebar(); renderContactsPage(); return; }
  if (view === 'projects') { if (tagPanelOpen) closeTagPanel(true); state.view = 'projects'; renderSidebar(); renderProjectsPage(); return; }
  // 再次点击「标签」：已打开右侧标签面板时收起
  if (view === 'tags' && tagPanelOpen && state.view === 'tags') { closeTagPanel(); return; }
  if (tagPanelOpen && view !== 'tags') closeTagPanel(true);
  const wasHub = state.kbPage === 'hub';
  state.view = view;
  if (wasHub && ['all', 'star', 'recent', 'trash', 'tags', 'calendar'].includes(view)) {
    // 从「全部知识库」页切到文档区侧栏视图时回到文档页，避免主区与侧栏内容错位
    const pool = state.kbScopeAll ? docsLive() : docsOfKb(currentKbId());
    const target = pool.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
    if (target) { openDoc(target.id, { force: true }); if (view === 'tags') openTagPanel(); return; }
    state.kbPage = 'doc';
  }
  renderSidebar();
  if (view === 'tags') openTagPanel();
}

/* ---------------- 知识库首页 / 全部知识库 ---------------- */
function ovDocRow(d, pad) {
  const mk = d.mode === 'mindnote' ? ' mind' : d.mode === 'board' ? ' board' : '';
  const icon = d.mode === 'mindnote' ? ICON.mind : d.mode === 'board' ? ICON.board : ICON.doc;
  const title = d.title || '无标题文档';
  return `<div class="ov-row" data-ov-doc="${d.id}" style="padding-left:${pad}px" title="${esc(title)}">
    <span class="ov-ico${mk}">${icon}</span><span class="ov-name">${esc(title)}</span><span class="ov-time">${d.star ? '★ ' : ''}${esc(fmtTime(d.updated || d.created))}</span>
  </div>`;
}
function ovFoldersHtml(kbId, parentId, depth) {
  let out = '';
  childFolders(parentId, kbId).forEach(f => {
    const open = state.openFolders[f.id] !== false;
    const docs = docSortList(docsLive().filter(d => d.folderId === f.id && docKbId(d) === kbId));
    const cnt = folderDocCountDeep(f.id);
    out += `<div class="ov-row folder${open ? ' open' : ''}" data-ov-fid="${f.id}" style="padding-left:${8 + depth * 16}px">
      ${ICON.caret}<span class="ov-ico">${ICON.folder}</span><span class="ov-name">${esc(f.name)}</span><span class="ov-count">${cnt} 篇</span>
    </div>`;
    if (open) {
      out += ovFoldersHtml(kbId, f.id, depth + 1);
      out += docs.map(d => ovDocRow(d, 38 + depth * 16)).join('');
    }
  });
  return out;
}
function renderKbHome(kb) {
  const el = $('#kbHomeView'); if (!el) return;
  if (!kb) { el.innerHTML = ''; return; }
  const kbDocs = docsOfKb(kb.id);
  const kbFolders = foldersOfKb(kb.id);
  const latest = kbDocs.reduce((m, d) => Math.max(m, d.updated || 0), 0);
  const roots = docSortList(rootDocsOfKb(kb.id));
  const toc = ovFoldersHtml(kb.id, null, 0) + roots.map(d => ovDocRow(d, 8)).join('');
  const recent = kbDocs.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, 5).map(d => ovDocRow(d, 8)).join('');
  el.innerHTML = `
    <div class="kb-ov-head">
      ${kbIcoHtml(44)}
      <div class="kb-ov-info">
        <h1 class="kb-ov-name">${esc(kb.name)}</h1>
        <div class="kb-ov-desc">${esc(kb.desc || '暂无简介')}</div>
      </div>
    </div>
    <div class="kb-ov-meta">
      <span>${kbDocs.length} 篇文档</span><span class="m-dot"></span><span>${kbFolders.length} 个文件夹</span>
      ${latest ? `<span class="m-dot"></span><span>最近更新 ${esc(fmtTime(latest))}</span>` : ''}
    </div>
    <div class="kb-ov-actions">
      <button class="mbtn primary" data-ov-act="new-doc">＋ 新建文档</button>
      <button class="mbtn" data-ov-act="new-folder">新建文件夹</button>
      <button class="mbtn" data-ov-act="settings">知识库设置</button>
    </div>
    <div class="kb-ov-sec">
      <div class="kb-ov-hd"><span>目录</span><span class="kb-ov-cnt">${kbDocs.length} 篇</span></div>
      <div class="kb-ov-toc">${(kbDocs.length || kbFolders.length) ? toc : '<div class="ov-empty">这个知识库还是空的，点「新建文档」写第一篇。</div>'}</div>
    </div>
    ${kbDocs.length ? `<div class="kb-ov-sec"><div class="kb-ov-hd"><span>最近更新</span></div><div class="kb-ov-toc">${recent}</div></div>` : ''}`;
}
function renderKbHub() {
  const el = $('#kbHubView'); if (!el) return;
  const kbs = state.kbs || [];
  const total = docsLive().length;
  const rows = kbs.map(kb => {
    const n = docsOfKb(kb.id).length, folders = foldersOfKb(kb.id).length, latest = latestOfKb(kb.id);
    return `<div class="kh-row" data-hub-kb="${esc(kb.id)}">
      ${kbIcoHtml(32)}
      <div class="kh-main">
        <div class="kh-name"><span>${esc(kb.name)}</span>${!state.kbScopeAll && kb.id === state.activeKbId ? '<span class="kh-cur">当前</span>' : ''}</div>
        <div class="kh-desc">${esc(kb.desc || '暂无简介')}</div>
      </div>
      <div class="kh-meta"><div>${n} 篇文档 · ${folders} 个文件夹</div><div>${latest ? '更新于 ' + esc(fmtTime(latest)) : '还没有文档'}</div></div>
    </div>`;
  }).join('');
  el.innerHTML = `
    <h1 class="kb-hub-title">全部知识库</h1>
    <div class="kb-hub-sub">${kbs.length} 个知识库 · 共 ${total} 篇文档</div>
    <div class="kb-hub-acts"><button class="mbtn primary" data-hub-act="new-kb">＋ 新建知识库</button></div>
    <div class="kb-hub-list">${rows || '<div class="ov-empty">还没有知识库</div>'}</div>
    <div class="kb-hub-foot">右键知识库可打开首页、设置或删除；在任意文档上右键「移动到…」可以移到其他知识库。</div>`;
}

/* ---------------- 移动到…（跨知识库） ---------------- */
function moveDocDialog(doc) {
  if (!doc) return;
  const fromKb = docKbId(doc);
  pickFolder(doc.folderId || null, { kbId: fromKb, title: '移动笔记', desc: '选择目标知识库与文件夹', rootLabel: '未分组' }).then(res => {
    if (!res) return;
    const targetFid = res.folderId || null;
    if (res.kbId === fromKb && targetFid === (doc.folderId || null)) return;
    doc.kbId = res.kbId;
    doc.folderId = targetFid;
    if (targetFid) state.openFolders[targetFid] = true;
    const kb = kbById(res.kbId);
    if (doc.id === activeDocId && !state.kbScopeAll) { state.activeKbId = res.kbId; state.kbPage = 'doc'; }
    lastDocByKb[res.kbId] = doc.id;
    persist(); renderSidebar(); renderCrumbs();
    if (res.kbId !== fromKb) {
      toast('已移动到「' + (kb ? kb.name : '个人') + ' / ' + (targetFid ? folderName(targetFid) : '根目录') + '」');
    } else {
      toast('已移动到「' + (targetFid ? folderName(targetFid) : '未分组') + '」');
    }
  });
}
function moveFolderDialog(f) {
  if (!f) return;
  const fromKb = f.kbId || KB_PERSONAL;
  pickFolder(f.parentId || null, { kbId: fromKb, title: '移动文件夹', desc: '选择目标知识库与文件夹（不能移入自身或其子文件夹）', rootLabel: '知识库根目录', rootFolder: true, excludeId: f.id }).then(res => {
    if (!res) return;
    const target = res.folderId || null;
    if (res.kbId === fromKb && target === (f.parentId || null)) return;
    moveFolderTo(f.id, target, res.kbId);
  });
}
/* ---------------- 新建 / 设置 / 删除知识库 ---------------- */
function kbMgrRowsHTML() {
  return (state.kbs || []).map(kb => {
    const n = docsOfKb(kb.id).length, fn = foldersOfKb(kb.id).length;
    return `<div class="kb-mgr-row" data-set-kb="${esc(kb.id)}" role="button" tabindex="0">
      ${kbIcoHtml(32)}
      <div class="kb-mgr-main">
        <div class="kb-mgr-name"><span>${esc(kb.name)}</span>${kb.preset ? '<span class="kb-preset-tag">预置</span>' : ''}</div>
        <div class="kb-mgr-desc">${esc(kb.desc || '暂无简介')}</div>
        <div class="kb-mgr-meta">${n} 篇文档 · ${fn} 个文件夹</div>
      </div>
      <span class="kb-mgr-go">编辑 <span aria-hidden="true">›</span></span>
    </div>`;
  }).join('');
}
function newKbModal() {
  openModal(`<div class="kb-edit-hd"><h3>新建知识库</h3></div>
    <p class="kb-edit-sub">知识库是一本独立的书：拥有自己的文件夹、文档、标签、收藏与回收站。</p>
    <div class="kb-field"><label for="newKbName">名称</label><input type="text" id="newKbName" maxlength="30" placeholder="例如：工作、读书、生活" autocomplete="off" spellcheck="false"></div>
    <div class="kb-field"><label for="newKbDesc">简介 <span>可选</span></label><textarea id="newKbDesc" rows="2" maxlength="100" placeholder="一句话说明这个知识库存放什么"></textarea></div>
    <div class="kb-edit-acts"><span class="grow"></span><button class="mbtn" data-cancel>取消</button><button class="mbtn primary" id="newKbOk">创建</button></div>`, box => {
    const nameIn = $('#newKbName', box), descIn = $('#newKbDesc', box);
    setTimeout(() => { try { nameIn.focus(); } catch (e) { } }, 50);
    const submit = () => {
      const name = (nameIn.value || '').trim();
      if (!name) { toast('请填写知识库名称'); nameIn.focus(); return; }
      if ((state.kbs || []).some(k => k.name === name)) { toast('已有同名知识库'); nameIn.focus(); return; }
      const now = Date.now();
      const kb = { id: uid('kb'), name, desc: (descIn.value || '').trim(), preset: false };
      state.kbs.push(kb);
      const doc = {
        id: uid('d'), title: '使用说明', kbId: kb.id, folderId: null,
        content: `<h2>欢迎使用「${esc(name)}」</h2><p>这里是「${esc(name)}」知识库的根目录。你可以：</p><ul><li>新建文件夹整理文档，或新建文档开始记录；</li><li>右键文档或文件夹选择「移动到…」，把内容移到其他知识库；</li><li>右键侧栏中的文档，添加标签与收藏；</li><li>点击侧栏「知识库」右侧的名称，可以随时切换其他知识库。</li></ul><p>这篇使用说明可以直接编辑或删除。</p>`,
        star: false, tags: [], created: now, updated: now
      };
      state.docs.unshift(doc);
      lastDocByKb[kb.id] = doc.id;
      persist();
      closeModal();
      enterKb(kb.id, { docId: doc.id });
      toast('已创建知识库「' + name + '」');
    };
    nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    $('#newKbOk', box).onclick = submit;
    $('[data-cancel]', box).onclick = closeModal;
  });
}
function openKbSettings(kbId, opts = {}) {
  const kb = kbById(kbId); if (!kb) return;
  const fromSettings = !!opts.fromSettings;
  const docsN = docsOfKb(kbId).length, fN = foldersOfKb(kbId).length;
  openModal(`<div class="kb-edit-top"><button type="button" class="kb-back" id="kbBack">‹ 知识库</button></div>
    <div class="kb-edit-hd"><h3>${esc(kb.name)}</h3><span class="kb-edit-count">${docsN} 篇文档 · ${fN} 个文件夹</span></div>
    <p class="kb-edit-sub">知识库是一本独立的书；修改名称与简介不会影响库内文档。</p>
    ${kb.preset ? `<div class="kb-edit-note"><b>预置知识库</b>　「个人」随应用内置，收纳全部历史文件夹与笔记；可以改名和修改简介，但不能删除。</div>` : ''}
    <div class="kb-field"><label for="kbEditName">名称</label><input type="text" id="kbEditName" maxlength="30" value="${esc(kb.name)}" autocomplete="off" spellcheck="false"></div>
    <div class="kb-field"><label for="kbEditDesc">简介 <span>可选</span></label><textarea id="kbEditDesc" rows="3" maxlength="100" placeholder="一句话说明这个知识库存放什么">${esc(kb.desc || '')}</textarea></div>
    <div class="kb-edit-acts"><span class="grow"></span><button class="mbtn" data-cancel>取消</button><button class="mbtn primary" id="kbSaveBtn">保存</button></div>
    ${!kb.preset ? `<div class="kb-danger-zone"><div class="dz-txt"><b>删除知识库</b>库内 ${docsN} 篇文档将移入回收站（可恢复），${fN} 个文件夹会被删除。</div><button class="kb-del-link" id="kbDelBtn">删除知识库</button></div>` : ''}`, box => {
    const back = () => { if (fromSettings) openSettings(); else closeModal(); };
    $('#kbBack', box).onclick = back;
    $('[data-cancel]', box).onclick = back;
    const nameIn = $('#kbEditName', box), descIn = $('#kbEditDesc', box);
    setTimeout(() => { try { nameIn.focus(); nameIn.select(); } catch (e) { } }, 50);
    $('#kbSaveBtn', box).onclick = () => {
      const cur = kbById(kbId); if (!cur) return;
      const name = (nameIn.value || '').trim();
      if (!name) { toast('请填写知识库名称'); nameIn.focus(); return; }
      if ((state.kbs || []).some(k => k.id !== kbId && k.name === name)) { toast('已有同名知识库'); nameIn.focus(); return; }
      cur.name = name; cur.desc = (descIn.value || '').trim();
      persist();
      renderSidebar(); renderCrumbs();
      toast('知识库已更新');
      if (fromSettings) openSettings(); else closeModal();
    };
    const doDel = () => { closeModal(); deleteKb(kbId, { afterDelete: fromSettings ? openSettings : null }); };
    const delBtn = $('#kbDelBtn', box); if (delBtn) delBtn.onclick = doDel;
  });
}
function deleteKb(kbId, opts = {}) {
  const kb = kbById(kbId); if (!kb) return;
  // 预置知识库硬性拦截：任何入口都不允许删除「个人」
  if (kb.preset) { toast('预置知识库「' + kb.name + '」不能删除'); return; }
  if ((state.kbs || []).length <= 1) { toast('至少保留一个知识库'); return; }
  const docs = docsOfKb(kbId), folders = foldersOfKb(kbId);
  confirmBox({
    title: '删除知识库「' + kb.name + '」？',
    desc: `库内 ${docs.length} 篇文档会移入回收站（可恢复，标注「已删知识库」），${folders.length} 个文件夹将一并删除。`,
    ok: '删除知识库'
  }).then(ok => {
    if (!ok) return;
    const cur = kbById(kbId);
    if (!cur || cur.preset) { toast('预置知识库「个人」不能删除'); return; }
    const now = Date.now();
    state.docs.forEach(d => { if (!d.deleted && docKbId(d) === kbId) { d.deleted = true; d.deletedAt = now; } });
    state.folders = state.folders.filter(f => {
      if ((f.kbId || KB_PERSONAL) === kbId) { delete state.openFolders[f.id]; return false; }
      return true;
    });
    state.kbs = state.kbs.filter(k => k.id !== kbId);
    delete lastDocByKb[kbId];
    state.recent = (state.recent || []).filter(id => { const d = getDoc(id); return d && !d.deleted; });
    let switched = false;
    if (state.activeKbId === kbId) {
      const remain = state.kbs.slice().map(k => ({ k, t: latestOfKb(k.id) })).sort((a, b) => b.t - a.t);
      const nextKb = remain[0] ? remain[0].k : (state.kbs[0] || null);
      if (nextKb) { state.activeKbId = nextKb.id; switched = true; }
    }
    if (switched) {
      state.view = 'all'; state.tagFilter = '';
      const si = $('#searchInput'); if (si) si.value = '';
    }
    persist();
    closeModal();
    const nextKb = currentKb();
    const ad = getDoc(activeDocId);
    const activeGone = !ad || ad.deleted;
    // 从「知识库首页 / 文档页」删掉当前库：切到最近更新的下一个库的最近文档或首页
    if (switched && !state.kbScopeAll && (state.kbPage === 'kbhome' || activeGone)) {
      let target = lastDocByKb[nextKb.id] ? getDoc(lastDocByKb[nextKb.id]) : null;
      if (!target || target.deleted || docKbId(target) !== nextKb.id) {
        target = docsOfKb(nextKb.id).slice().sort((a, b) => (b.updated || 0) - (a.updated || 0))[0] || null;
      }
      if (target) {
        openDoc(target.id, { force: true });
      } else {
        activeDocId = null; state.active = null;
        state.kbPage = 'kbhome';
        clearDocViewDom();
        renderSidebar(); renderCrumbs();
      }
    } else if (state.kbScopeAll) {
      if (state.kbPage === 'kbhome') state.kbPage = 'hub';
      if (activeGone && state.kbPage === 'doc') {
        const pool = docsLive();
        const target = pool.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0))[0] || null;
        if (target) openDoc(target.id, { force: true });
        else { activeDocId = null; state.active = null; state.kbPage = 'hub'; clearDocViewDom(); renderSidebar(); renderCrumbs(); }
      } else {
        renderSidebar(); renderCrumbs();
      }
    } else {
      renderSidebar(); renderCrumbs();
    }
    toast('已删除知识库，文档已移到回收站');
    if (typeof opts.afterDelete === 'function') setTimeout(opts.afterDelete, 0);
  });
}

/* ---------------- 文档操作 ---------------- */
/* R2：画板、思维笔记专用。模板只生成新文档。 */
const mindStarts = {
  brief: ['需求分析', ['业务背景','使用场景','现有问题'], ['方案设计','核心流程','异常处理'], ['上线验收','验收标准','效果指标']],
  plan: ['项目计划', ['目标','交付范围','衡量指标'], ['里程碑','需求评审','开发联调','上线验证'], ['协作','负责人','风险与依赖']],
  week: ['工作周报', ['本周完成','需求进度','关键数据'], ['问题与协作','待确认事项','需要支持'], ['下周计划','重点任务','预期交付']]
};
function mindStart(kind) {
  const node = t => { const [text,...children] = Array.isArray(t) ? t : [t]; return {id:uid('n'),text,children:children.map(node),collapsed:false}; };
  const t=mindStarts[kind] || ['中心主题','分支主题 1','分支主题 2','分支主题 3'];
  return {title:kind?t[0]:'未命名思维笔记',root:node(t),view:kind?'map':'outline'};
}
const studioIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17h7m-3.5-3.5v7"/></svg>';
function prepareDestination(fid) {
  state.view='all'; $('#searchInput').value='';
  let p=fid;
  for(let n=0;p&&n<12;n++){state.openFolders[p]=true;p=folderById(p)?.parentId;}
}
function studioTemplates(fid, type, fillEmpty) {
  const tabs=[...(mindnoteEnabled()?['mind']:[]),...(boardEnabled()?['board']:[])];
  if(!tabs.length)return;
  const options={
    mind:[['brief','需求分析','业务背景、方案与验收'],['plan','项目计划','目标、里程碑与协作'],['week','工作周报','本周进度与下周计划']],
    board:[['flow','审批流程图','申请、判断与驳回'],['lane','运单泳道图','货主、调度与司机分工'],['product','产品架构图','模块与功能层级'],['mind','产品规划导图','主题与左右分支'],['notes','会议便签','整理讨论与行动项']]
  };
  const all=tabs.flatMap(key=>options[key].map(([id,title,sub])=>({id,title,sub,key})));
  const groups=[['all','推荐'],...tabs.map(t=>[t,t==='mind'?'思维笔记':'画板']),['work','项目管理'],['design','研发制图']];
  const logo='<svg width="24" height="24" viewBox="0 0 24 24"><circle fill="#4978fa" cx="8" cy="12" r="6"/><rect x="10" y="2" width="11" height="11" rx="2" transform="rotate(16 15 8)" fill="#ffbe27"/><path d="M14 9 21 22H7Z" fill="#f55352"/></svg>';
  openModal('<div class="tpl-head">'+logo+'<b>模板库</b><label>'+'<svg class="ic" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none"><circle cx="10" cy="10" r="7"/><path d="m16 16 5 5"/></svg><input type="search" placeholder="搜索模板" aria-label="搜索模板"></label><button data-close aria-label="关闭">×</button></div><div class="tpl-tabs"></div><div class="tpl-main"><div class="tpl-list"></div><div class="tpl-dest"></div></div>', box=>{
    let current='all';
    const list=$('.tpl-list',box),input=$('input',box);
    $('.tpl-dest',box).textContent=(fillEmpty?'画板模板将载入当前空画板 · ':'新建至　')+(folderById(fid)?.name||'知识库根目录');
    // 小图和详情共用同一份矢量预览，文字来自内置模板。
  function glyph(id,key) {
    let body='';
    const skin=[['#eaf1ff','#82a7f8'],['#e2f7f1','#6ac5a6'],['#fff4df','#e9b455'],['#f2edff','#b9a0f9'],['#ffeaed','#fb9ea8']];
    const text=(x,y,t,size=10,c='#2c3442')=>'<text x="'+x+'" y="'+y+'" text-anchor="middle" font-size="'+size+'" fill="'+c+'">'+esc(t)+'</text>';
    const line=(d,c='#8d99ae')=>'<path fill="none" d="'+d+'" stroke="'+c+'" stroke-width="1.3" stroke-linejoin="round"/>';
    const box=(x,y,t,i=0,w=72,h=23,r=4)=>'<rect x="'+(x-w/2)+'" y="'+(y-h/2)+'" width="'+w+'" height="'+h+'" rx="'+r+'" stroke="'+skin[i][1]+'" fill="'+skin[i][0]+'"/>'+text(x,y+3.6,t);
    if(key==='mind'){
      const [title,...rows]=mindStarts[id];
      body+=line('M87 100H101V34H115M101 100H115M101 100V166H115','#3370ff');
      body+='<rect x="5" y="85" width="82" height="30" rx="5" fill="#3370ff"/>'+text(46,104,title,12,'white');
      rows.forEach(([t,...items],i)=>{
        const y=34+i*66;
        body+=box(152,y,t,0,74,23);
        items.forEach((sub,j)=>{
          const v=y+(j-(items.length-1)/2)*22;
          body+=line('M189 '+y+'H204V'+v+'H223','#3370ff')+text(255,v+3,sub,10,'currentColor');
        });
      });
    }else if(id==='product'){
      body=line('M150 30V53H53V171M150 53V171M150 53H247V171')+box(150,22,'运输管理系统',0,110,28);
      [['订单管理','创建订单','批量导入','订单分配'],['运单管理','智能抓单','实际承运','在途跟踪'],['数据报表','运单总量','导入统计','趋势分析']].forEach((col,i)=>col.forEach((t,j)=>body+=box(53+i*97,69+j*36,t,[0,3,1][i],82,22)));
    }else if(id==='lane'){
      ['货主','调度','司机'].forEach((t,i)=>{body+='<rect x="4" y="'+(10+60*i)+'" width="292" height="58" fill="'+skin[[0,3,1][i]][0]+'"/>'+text(23,42+i*60,t)});
      body+=line('M70 39V99H134V159H263V39');
      ['提交订单','创建运单','指派司机','确认接单','装货发运','送达回单','核对回单','确认签收'].forEach((t,i)=>{
        const row=[0,1,1,2,2,2,1,0][i];
        body+=box([70,70,134,134,198,263,263,263][i],39+60*row,t,[0,3,1][row],54,22);
      });
    }else if(id==='notes'){
      ['本周进展','待办事项','风险'].forEach((t,i)=>{
        const x=[86,211,149][i],y=i===2?146:55;
        body+=box(x,y,'',[2,0,4][i],105,74)+text(x,y-14,t,12);
        for(let n=0;n<3;n++)body+=line('M'+(x-35)+' '+(y+n*9)+'h'+[68,58,38][n]);
      });
    }else if(id==='mind'){
      body=line('M60 52H87V146H60M87 100H215V40H246M215 100H246M215 100V160H246','#637ff2')+box(150,100,'产品规划 Q4',0,90,30);
      ['技术债','团队','用户增长','商业化','体验升级'].forEach((t,i)=>body+=box(i<2?42:258,[52,146,40,100,160][i],t,i));
    }else{
      body=line('M94 33V164M150 114H190M55 164C0 164 0 69 55 69')+
        box(94,25,'开始',1,72,24,12)+box(94,69,'提交申请',0,82)+
        '<path d="M94 90 151 114 94 138 37 114Z" fill="#fff4df" stroke="#e9b455"/>'+text(94,117,'审批通过？')+
        box(94,164,'补充材料',3,82)+box(231,114,'归档并通知',1,86)+text(171,108,'通过',9,'#21a585')+text(108,148,'驳回',9,'#f67435');
    }
    return '<svg viewBox="0 0 300 200" role="img" aria-label="模板预览">'+body+'</svg>';
  }
    function use(item){
      closeModal();
      if(fillEmpty&&item.key==='board')return fillEmpty(item.id);
      prepareDestination(fid);toggleModeFull(false);
      if(item.key==='mind')newMindNote(fid,item.id);
      else newBoardDoc(fid,item.id);
    }
    function draw(){
      const q=input.value.trim().toLowerCase();
      $$('.tpl-tabs button',box).forEach(b=>b.classList.toggle('active',!q&&current===b.dataset.tab));
      const filtered=all.filter(o=>q?(o.title+o.sub).toLowerCase().includes(q):
        current==='all'||current===o.key||(current==='design'?['brief','flow','product','lane'].includes(o.id):current==='work'&&['plan','notes','week'].includes(o.id)));
      filtered.sort((a,b)=>(b.key===type)-(a.key===type));
      list.innerHTML=filtered.map(o=>'<article><strong>'+o.title+'</strong><button data-start="'+o.id+'" aria-label="使用'+o.title+'">'+glyph(o.id,o.key)+'</button><div class="tpl-controls"><button data-preview="'+o.id+'">预览</button><button data-use="'+o.id+'">使用</button></div></article>').join('')||'<p class="tpl-none">没有找到相关模板</p>';
    }
    list.onclick=e=>{
      const d=e.target.closest('button')?.dataset;
      if(!d)return;
      if('back' in d)return draw();
      const item=all.find(o=>o.id===(d.start||d.use||d.preview));
      if(!item)return;
      if(d.preview)list.innerHTML='<section class="tpl-detail"><button data-back>‹　返回模板库</button><h3>'+item.title+'</h3><p>'+item.sub+'</p>'+glyph(item.id,item.key)+'<button data-use="'+item.id+'">使用此模板</button></section>';
      else use(item);
    };
    $('.tpl-tabs',box).innerHTML=groups.map(([k,t])=>'<button data-tab="'+k+'">'+t+'</button>').join('');
    $$('.tpl-tabs button',box).forEach(b=>b.onclick=()=>{input.value='';current=b.dataset.tab;draw()});
    $('[data-close]',box).onclick=closeModal;
    input.oninput=draw;draw();
  },{cls:'studio-gallery',wide:true});

}
function studioCount(doc) {
  if(doc.mode==='board'){
    const c=boardCount(docBoardData(doc)); return c.shapes+' 个图形';
  }
  if(doc.mode==='mindnote'){
    const count=n=>1+(n.children||[]).reduce((s,c)=>s+count(c),0);
    return (doc.mindData?.root?count(doc.mindData.root):0)+' 个节点';
  }
}
// 用编辑器实际加载的内容作为起点。兼容旧格式时补齐的默认值不算用户修改。
const studioState = new WeakMap();
function studioChanged(api,data) {
  const text = JSON.stringify(data);
  if(studioState.get(api)===text)return false;
  studioState.set(api,text);
  return true;
}
function readStudio(doc) {
  try {
    if(doc.mode==='board' && boardFrameDocId===doc.id) {
      const w=modeFrame('board'), fb=w?.CloudBoard;
      if(fb) {
        try { if(w.eval('typeof state!=="undefined" && state.editing && typeof commitEdit==="function"')) w.eval('commitEdit()'); } catch(e){}
        const data=fb.getData();
        if(!studioChanged(fb,data))return;
        doc.fbData=JSON.parse(JSON.stringify(data));
        doc.updated=Date.now();
      }
    }
    if(doc.mode==='mindnote' && mnFrameDocId===doc.id) {
      const api=modeFrame('mindnote')?.MindNote;
      if(api?.hostReady) {
        const data=api.getData();
        if(!studioChanged(api,data))return;
        doc.mindData=data;
        doc.updated=Date.now();
        doc.content='<p>'+esc(api.getMarkdown()).replace(/\n/g,'<br>')+'</p>';
      }
    }
  }catch(e){console.warn('编辑区同步失败',e);}
}
function copySource(doc) {
  if(doc.mode!=='board'&&doc.mode!=='mindnote')return doc;
  if(doc.id===activeDocId)flushEditor();
  return JSON.parse(JSON.stringify(doc));
}
function syncStudioTitle(doc) {
  if(doc.mode==='board') {
    if(doc.fbData)doc.fbData.title=doc.title;
    const w=modeFrame('board');
    if(boardFrameDocId===doc.id && w && w.CloudBoard) {
      try {
        const inp=w.document.querySelector('#boardTitle');
        if(inp && inp.value!==doc.title){ inp.value=doc.title; inp.dispatchEvent(new w.Event('input',{bubbles:true})); }
      } catch(e){}
    }
  } else if(doc.mode==='mindnote'){
    if(doc.mindData)doc.mindData.title=doc.title;
    if(mnFrameDocId===doc.id) modeFrame('mindnote')?.MindNote?.setTitle?.(doc.title);
  }
}

function flushEditor(commitStudio=true) {
  if (!activeDocId) return;
  const doc = getDoc(activeDocId);
  if (!doc) return;
  if(commitStudio && (doc.mode==='board'||doc.mode==='mindnote')) readStudio(doc);
  doc.title = ($('#docTitle').value || '').trim();
  if(doc.mode==='board'||doc.mode==='mindnote')syncStudioTitle(doc);
  if (doc.mode === 'mindnote' && doc.mindData) {
    doc.mindData.title = doc.title || '未命名思维笔记';
  } else if (doc.mode !== 'mindnote' && doc.mode !== 'board') {
    doc.content = $('#editor').innerHTML;
  }
  if (editedId === doc.id) {
    doc.updated = Date.now();
    editedId = null;
  }
}

/* =========================================================
   画板文档 + 笔记内嵌画布（board.html：流程图 / 思维导图 / 自由画布）
   ========================================================= */
let boardFrameDocId = null;
function emptyBoardData(title) {
  return { __cloudBoard: 1, version: 3, title: title || '画板画布', mode: 'board', nodes: [], mind: null,
    settings: { grid: 'dots', theme: effectiveTheme(), minimap: true }, view: { x: 0, y: 0, scale: 1 } };
}
/* 兼容 v1.1 及更早的存档：旧数据没有 __cloudBoard 标记，但同样是 version 3 且带 nodes 数组 */
function isBoardData(d) { return !!(d && typeof d === 'object' && Array.isArray(d.nodes) && (d.__cloudBoard || d.version === 3)); }
function isLegacyBoardData(d) { return !!(d && typeof d === 'object' && Array.isArray(d.nodes) && Array.isArray(d.edges)); }
/* 兼容旧画板数据：早期 view 用过 {x,y,zoom}，现画板统一使用 {x,y,scale} */
function normalizeBoardView(data) {
  const d = data && typeof data === 'object' ? data : emptyBoardData();
  const v = d.view && typeof d.view === 'object' ? d.view : {};
  const scale = Number(v.scale) || Number(v.zoom) || 1;
  return Object.assign({}, d, { view: { x: Number(v.x) || 0, y: Number(v.y) || 0, scale: Math.min(4, Math.max(0.1, scale)) } });
}
/* 早期画板数据结构 → 现画板（保留图形、文字、便签、连线与视图；只做结构转换，不改原始老数据） */
const LEGACY_TO_BOARD_SHAPE = {
  rect:'rect', roundRect:'round', ellipse:'ellipse', diamond:'diamond', triangle:'triangle', rightTriangle:'rightTriangle',
  parallelogram:'parallelogram', trapezoid:'trapezoid', pentagon:'pentagon', hexagon:'hexagon', octagon:'octagon', star:'star',
  cross:'cross', cloud:'cloud', speech:'callout', roundSpeech:'roundSpeech', teardrop:'teardrop', card:'card', cube:'cube',
  arrowRight:'arrow', arrowLeft:'arrowLeft', arrowDouble:'arrowDouble', chevron:'chevron',
  line:'line', dashedLine:'line', arrowLine:'arrowLine', doubleArrowLine:'doubleArrowLine',
  swimlane:'swimlane', swimlaneV:'swimlaneV', swimlaneGrid:'swimlaneGrid',
  process:'flowProcess', start:'flowStart', dataIO:'flowData', doc:'flowDoc', cylinder:'cylinder', directData:'flowDirect',
  delay:'flowDelay', predefined:'flowPredefined', manualInput:'flowInput', manualOperation:'flowManual', preparation:'flowPrep',
  offPage:'flowOffpage', onPage:'flowOnpage', or:'flowOr', merge:'flowMerge', summing:'flowSumming',
  internalStorage:'flowInternal', display:'flowDisplay', extract:'flowExtract', classBox:'classBox', package:'package'
};
function legacyToBoard(data) {
  const src = data && typeof data === 'object' ? data : {};
  const nodes = [];
  const idMap = new Map();
  const textOf = n => String(n && n.text != null ? n.text : '');
  (Array.isArray(src.nodes) ? src.nodes : []).forEach(n => {
    if (!n || typeof n.x !== 'number' || typeof n.y !== 'number') return;
    const id = String(n.id || uid('fbn')); idMap.set(n.id, id);
    const text = textOf(n), html = text ? esc(text).replace(/\n/g, '<br>') : '';
    if (n.kind === 'text') {
      nodes.push({ id, type: 'text', x: n.x, y: n.y, w: n.w || 160, h: n.h || 40, html, text,
        fontSize: n.fontSize || 16, color: n.textColor || '#1F2329', align: n.align || 'left', valign: 'top',
        bold: (n.fontWeight || 400) >= 600 });
      return;
    }
    if (n.kind === 'note') {
      nodes.push({ id, type: 'sticky', x: n.x, y: n.y, w: n.w || 200, h: n.h || 132, color: 'yellow', html, text,
        fontSize: n.fontSize || 15, align: n.align || 'left', valign: 'top' });
      return;
    }
    const kind = LEGACY_TO_BOARD_SHAPE[n.shape] || (n.kind === 'mind' ? 'round' : 'rect');
    const lineKind = ['line', 'arrowLine', 'doubleArrowLine'].includes(kind);
    const fill = lineKind || !n.fill || n.fill === 'none' ? (lineKind ? 'none' : '#FFFFFF') : n.fill;
    const stroke = n.stroke && n.stroke !== 'none' ? n.stroke : '#DEE0E3';
    nodes.push({ id, type: 'shape', kind, x: n.x, y: n.y, w: n.w || 160, h: n.h || 64,
      fill, stroke, strokeWidth: n.strokeWidth != null ? n.strokeWidth : 1.5,
      dash: n.dashed || n.shape === 'dashedLine' ? 'dashed' : 'solid',
      radius: n.radius == null ? 8 : n.radius, html, text,
      fontSize: n.fontSize || 14, color: n.textColor || '#1F2329', align: n.align || 'center', valign: 'middle',
      bold: (n.fontWeight || 400) >= 600, opacity: n.opacity != null ? n.opacity : 1 });
  });
  const anchorMap = a => ({ r: 'right', right: 'right', l: 'left', left: 'left', t: 'top', top: 'top', b: 'bottom', bottom: 'bottom' }[a]);
  const mapEp = ep => {
    if (!ep) return null;
    if (ep.node) return { node: idMap.get(ep.node) || ep.node, anchor: anchorMap(ep.anchor) };
    return { x: Number(ep.x) || 0, y: Number(ep.y) || 0 };
  };
  (Array.isArray(src.edges) ? src.edges : []).forEach(e => {
    if (!e || !e.from || !e.to) return;
    if (e.from.node && !idMap.has(e.from.node)) return;
    if (e.to.node && !idMap.has(e.to.node)) return;
    const from = mapEp(e.from), to = mapEp(e.to);
    if (!from || !to) return;
    const okArrow = v => ['none', 'arrow', 'triangle', 'circle', 'diamond'].includes(v) ? v : null;
    nodes.push({ id: String(e.id || uid('fbc')), type: 'connector', x: 0, y: 0, w: 0, h: 0, from, to,
      lineShape: e.type === 'straight' ? 'straight' : e.type === 'curve' ? 'curve' : 'rightAngle',
      stroke: e.color || '#8F959E', lineWidth: e.width || 1.5,
      lineStyle: e.dashed ? 'dashed' : 'solid',
      startArrow: okArrow(e.startArrow) || 'none', endArrow: okArrow(e.endArrow) || 'arrow', label: e.label || '' });
  });
  // 老版思维导图节点：按 parentId 补连线，保证层级仍可读
  (Array.isArray(src.nodes) ? src.nodes : []).forEach(n => {
    if (!n || n.kind !== 'mind' || !n.mind || !n.mind.parentId) return;
    if (!idMap.has(n.id) || !idMap.has(n.mind.parentId)) return;
    const left = n.mind.side === 'left';
    nodes.push({ id: uid('fbc'), type: 'connector', x: 0, y: 0, w: 0, h: 0,
      from: { node: idMap.get(n.mind.parentId), anchor: left ? 'left' : 'right' },
      to: { node: idMap.get(n.id), anchor: left ? 'right' : 'left' },
      lineShape: 'curve', stroke: n.mind.color || '#8F959E', lineWidth: 1.5, lineStyle: 'solid',
      startArrow: 'none', endArrow: 'none', label: '' });
  });
  const st = src.settings || {};
  return { __cloudBoard: 1, version: 3, title: src.title || '画板画布', mode: 'board', nodes, mind: null,
    settings: { grid: st.grid === 'grid' ? 'grid' : st.grid === 'none' ? 'none' : 'dots', theme: st.theme === 'dark' ? 'dark' : 'light', minimap: st.minimap !== false },
    view: normalizeBoardView(src).view };
}
function docBoardData(doc) {
  if (!doc) return emptyBoardData();
  if (isBoardData(doc.fbData)) return normalizeBoardView(JSON.parse(JSON.stringify(doc.fbData)));
  if (doc.boardData && Array.isArray(doc.boardData.nodes) && doc.boardData.nodes.length) return legacyToBoard(doc.boardData);
  return emptyBoardData(doc.title || '未命名画板');
}
function blockBoardData(blk) {
  let fb = null, old = null;
  try { const d = JSON.parse(blk.dataset.fbBoard || 'null'); if (isBoardData(d)) fb = d; } catch (e) { }
  try { const d = JSON.parse(blk.dataset.board || 'null'); if (d && Array.isArray(d.nodes)) old = d; } catch (e) { }
  const fbHas = !!(fb && (fb.nodes || []).length), oldHas = !!(old && old.nodes.length);
  if (fb && (fbHas || !oldHas)) return normalizeBoardView(fb);
  if (oldHas) return legacyToBoard(old);
  return emptyBoardData('画板画布');
}
function boardCount(data) {
  const list = (data && Array.isArray(data.nodes)) ? data.nodes : [];
  const conns = list.filter(n => n && n.type === 'connector').length;
  return { shapes: Math.max(0, list.length - conns), conns };
}
/* 画板文档：embed 模式下隐藏画板自带标题栏/顶栏，由宿主工具栏统一控制；
   数据存 doc.fbData，首次打开老画板时自动把 doc.boardData 转成现结构，不破坏老数据。 */
function renderBoardDoc() {
  const box = $('#boardDoc');
  if (!box || !activeDocId) return;
  const doc = getDoc(activeDocId);
  if (!doc || doc.mode !== 'board') return;
  if (boardFrameDocId === doc.id && box.querySelector('iframe.board-frame')) return;
  boardFrameDocId = doc.id;
  box.innerHTML = '<iframe class="board-frame" src="board.html?embed=1" title="画板"></iframe>';
  const f = box.querySelector('iframe');
  f.onload = () => {
    try {
      const w = f.contentWindow, fb = w && w.CloudBoard;
      if (!fb) return;
      const initial = docBoardData(doc);
      initial.title = doc.title || initial.title || '未命名画板';
      const theme = effectiveTheme();
      initial.settings = Object.assign({}, initial.settings || {}, { theme });
      fb.setTheme(theme);
      fb.loadData(initial, {});
      f._fbReady = true;
      bindStudioKeys(w, doc);
      try { syncModeSeg('board', $('#dfInner')); } catch (e) { }
      const empty = !(initial.nodes || []).length;
      studioChanged(fb, fb.getData());
      if (doc.boardTemplate) {
        const kind = doc.boardTemplate; delete doc.boardTemplate;
        setTimeout(() => { try { if (typeof w.loadTemplate === 'function') w.loadTemplate(kind); else fb.loadTemplate(kind); } catch (e) { } }, 60);
      } else if (empty) { try { fb.fitView(); } catch (e) { } }
      fb.on('change', data => {
        try {
          if (!data || !f.isConnected || getDoc(doc.id) !== doc || doc.deleted) return;
          if (!studioChanged(fb, data)) return;
          doc.fbData = JSON.parse(JSON.stringify(data));
          doc.title = data.title || doc.title;
          const ti = $('#docTitle'); if (ti && activeDocId === doc.id && document.activeElement !== ti) ti.value = doc.title;
          doc.updated = Date.now();
          if (activeDocId === doc.id) { markDirty(); renderMeta(); renderCrumbs(); }
          if (activeDocId === doc.id || boardFrameDocId === doc.id) persist();
        } catch (e) { console.warn('[board] 同步失败', e); }
      });
    } catch (e) { console.warn('[board] 嵌入初始化失败', e); toast('画板读取失败，请切换文档后重试'); }
  };
}
function bindStudioKeys(w, doc) {
  const updateUndoState = () => {
    if (activeDocId !== doc.id) return;
    for (const button of $$('.studio-history button')) {
      const source = w.document.querySelector(button.dataset.sel);
      button.disabled = !!source?.disabled;
    }
  };
  const watch = new w.MutationObserver(updateUndoState);
  for (const b of w.document.querySelectorAll('#btnUndo,#btnRedo')) watch.observe(b, { attributes: true, attributeFilter: ['disabled'] });
  w.addEventListener('pagehide', () => watch.disconnect(), { once: true });
  w.syncUndoState = updateUndoState;
  updateUndoState();
  w.addEventListener('keydown', e => {
    if (activeDocId !== doc.id || e.isComposing) return;
    if (e.key === 'Escape' && !e.defaultPrevented && !w.document.querySelector('.modal,.ctx-menu,.mnode.is-editing,#modalRoot:not(:empty),#helpModal:not([hidden])') && $('#docWrap').classList.contains('mode-full')) toggleModeFull(false);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(); }
  });
}
function newBoardDoc(folderId, boardTemplate) {
  flushEditor();
  const now = Date.now();
  const dest = resolveNewDocDest(folderId);
  const doc = {
    id: uid('d'), title: '未命名画板', mode: 'board', boardTemplate,
    fbData: emptyBoardData('未命名画板'),
    content: '<p><br></p>',
    folderId: dest.folderId, kbId: dest.kbId,
    star: false, tags: [], created: now, updated: now
  };
  state.docs.unshift(doc);
  persist();
  openDoc(doc.id, { force: true });
  if (!boardTemplate) toast('已新建画板', 900);
}
function blockCanvas(data) {
  const d = document.createElement('div');
  d.className = 'blk cv-blk';
  d.contentEditable = 'false';
  const bd = isBoardData(data) ? data : (isLegacyBoardData(data) ? legacyToBoard(data) : emptyBoardData());
  d.dataset.fbBoard = JSON.stringify(bd);
  return d;
}
function canvasSummary(data) {
  const c = boardCount(data);
  return c.shapes + ' 个图元 · ' + c.conns + ' 条连线';
}
function syncCanvasBlockMeta(blk, data) {
  if (!blk || !data) return;
  const t = $('.cv-title', blk); if (t) t.textContent = data.title || '画板画布';
  const sub = $('.cv-sub', blk); if (sub) sub.textContent = canvasSummary(data);
  const ovTip = $('.cv-expand', blk); if (ovTip) ovTip.title = '全屏编辑画布';
}
/* 笔记内嵌画布：直接用画板的 embed 模式（studio + 宿主回写），
   支持在笔记里直接增删图元、连线、模板、导出，编辑结果自动写回块数据。 */
function mountCanvasInline(blk) {
  const inline = $('.cv-inline', blk);
  const f = $('.cv-inline-frame', blk);
  if (!inline || !f) return;
  const h = parseInt(blk.dataset.cvHeight, 10);
  inline.style.height = Math.max(180, Math.min(900, h || 360)) + 'px';
  f.onload = () => {
    try {
      const w = f.contentWindow, fb = w && w.CloudBoard;
      if (!fb) return;
      const data = blockBoardData(blk);
      data.title = data.title || '画板画布';
      fb.setTheme(effectiveTheme());
      fb.loadData(data);
      fb.setPreview(true);
      studioChanged(fb, fb.getData());
      fb.on('change', out => {
        try {
          if (!out || !blk.isConnected) return;
          if (!studioChanged(fb, out)) return;
          blk.dataset.fbBoard = JSON.stringify(out);
          syncCanvasBlockMeta(blk, out);
          markDirty();
        } catch (e) { }
      });
      syncCanvasBlockMeta(blk, data);
      setTimeout(() => { try { if (fb.fitView && f.isConnected) fb.fitView(); } catch (e) { } }, 40);
    } catch (e) { console.warn('[canvas inline] 初始化失败', e); }
  };
  if (!f.getAttribute('src') || !/board\.html/.test(f.getAttribute('src'))) {
    f.setAttribute('src', 'board.html?embed=1&preview=1');
  }
  try {
    if (!blk._cvRO) {
      blk._cvRO = new ResizeObserver(() => {
        try { const w = f.contentWindow; if (w && w.CloudBoard && w.CloudBoard.fitView && f.isConnected) w.CloudBoard.fitView(); } catch (e) { }
      });
      blk._cvRO.observe(inline);
    }
  } catch (e) { }
}
function syncCanvasPreview(blk, data) {
  try {
    const fw = $('.cv-inline-frame', blk)?.contentWindow;
    const fb = fw && fw.CloudBoard;
    if (!fb) return;
    const out = isBoardData(data) ? data : legacyToBoard(data);
    fb.loadData(out);
    fb.setPreview(true);
    studioChanged(fb, fb.getData());
  } catch (e) { }
}
function initCanvas(blk) {
  if (!blk || blk._cvReady) return;
  blk._cvReady = true;
  const data = blockBoardData(blk);
  blk.innerHTML = `<div class="cv-body" contenteditable="false">
      <span class="btile" style="--tile:#E0F5F4;--icon:#0B8C8C"><svg viewBox="0 0 24 24"><use href="#b-whiteboard"/></svg></span>
      <div class="cv-info"><div class="cv-title">${esc(data.title || '画板画布')}</div>
        <div class="cv-sub">${esc(canvasSummary(data))}</div></div>
      <div class="cv-actions"><button type="button" class="mbtn cv-open cv-expand" data-cvopen title="全屏编辑画布">全屏编辑</button></div>
    </div>
    <div class="cv-inline" contenteditable="false">
      <iframe class="cv-inline-frame" src="board.html?embed=1&preview=1" title="画布预览" tabindex="-1" aria-hidden="true"></iframe>
      <button type="button" class="cv-preview-hit" data-cvopen title="全屏编辑画板" aria-label="全屏编辑画板"><span class="cv-preview-tip">全屏编辑</span></button>
      <div class="cv-resize" data-cvresize title="拖动调整画布高度"></div>
    </div>`;
  $$('[data-cvopen]', blk).forEach(btn => btn.onclick = e => { e.stopPropagation(); openCanvasEditor(blk); });
  const handle = $('[data-cvresize]', blk);
  const inline = $('.cv-inline', blk);
  if (handle && inline) {
    handle.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      try { handle.setPointerCapture(e.pointerId); } catch (err) { }
      const startY = e.clientY;
      const h0 = inline.getBoundingClientRect().height;
      const onMove = ev => {
        const h = Math.round(Math.max(180, Math.min(900, h0 + ev.clientY - startY)));
        blk.dataset.cvHeight = String(h);
        inline.style.height = h + 'px';
      };
      const onUp = () => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        markDirty();
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp, { once: true });
    });
  }
  mountCanvasInline(blk);
  // 防止点击画布区域把光标移到块外/触发块选择
  inline?.addEventListener('click', e => e.stopPropagation());
}
function openCanvasEditor(blk) {
  const data = blockBoardData(blk);
  openModal(`<div class="cv-ed-head">
      <div class="cv-ed-title"><span class="btile" style="--tile:#E0F5F4;--icon:#0B8C8C"><svg viewBox="0 0 24 24"><use href="#b-whiteboard"/></svg></span>
        <div><h3>编辑画板</h3><div class="cv-ed-sub">在画板中拖动画布、添加图形 / 连线 / 便签，完成后点右侧「保存并退出」，内容会同步回笔记。</div></div></div>
      <div class="cv-ed-acts"><button type="button" class="mbtn" data-cancel>退出</button>
        <button type="button" class="mbtn primary" data-ok>保存并退出</button></div>
    </div>
    <iframe class="cv-board-frame" src="board.html?embed=1" title="画板编辑"></iframe>`, b => {
    const f = $('iframe.cv-board-frame', b);
    f.onload = () => {
      try {
        const w = f.contentWindow, fb = w && w.CloudBoard;
        if (!fb) return;
        const theme = effectiveTheme();
        data.settings = Object.assign({}, data.settings || {}, { theme });
        fb.setTheme(theme);
        fb.loadData(data, { fit: true, pad: 70 });
        try { fb.fitView(); } catch (e) { }
        studioChanged(fb, fb.getData());
        bindStudioKeys(w, { id: activeDocId, mode: 'board' });
      } catch (e) { console.warn('[canvas editor] 初始化失败', e); }
    };
    const close = () => closeModal();
    $('[data-cancel]', b).onclick = close;
    $('[data-ok]', b).onclick = () => {
      let out = data;
      try {
        const w = f.contentWindow, fb = w && w.CloudBoard;
        if (!fb) throw new Error('画板未就绪');
        try { if (w.eval('typeof state!=="undefined" && state.editing && typeof commitEdit==="function"')) w.eval('commitEdit()'); } catch (e) { }
        out = fb.getData();
      } catch (e) { toast('读取画布失败：' + e.message); return; }
      blk.dataset.fbBoard = JSON.stringify(out);
      syncCanvasBlockMeta(blk, out);
      syncCanvasPreview(blk, out);
      markDirty(); persist(); closeModal(); toast('画布已保存并同步到笔记');
    };
    f.onkeydown = e => { if (e.key === 'Escape') close(); };
  }, { cls: 'canvas-editor' });
}

/* =========================================================
   思维笔记：基于 mindnote.html 的「大纲 ↔ 脑图」双向同步方案
   ========================================================= */
let mnFrameDocId = null;

function mnFromOutline(outline, title) {
  if (!outline || typeof outline !== 'object') return null;
  const walk = n => ({
    id: uid('n'), text: String((n && n.text) || ''), collapsed: false,
    children: ((n && Array.isArray(n.children)) ? n.children : []).map(walk)
  });
  return { title: title || outline.text || '未命名思维笔记', root: walk(outline) };
}
function renderMindNote() {
  const box = $('#mindnote');
  if (!box || !activeDocId) return;
  const doc = getDoc(activeDocId);
  if (!doc || doc.mode !== 'mindnote') return;
  if (!doc.mindData) {
    doc.mindData = mnFromOutline(doc.outline, doc.title) || {
      title: doc.title || '未命名思维笔记',
      root: { id: uid('n'), text: doc.title || '未命名思维笔记', collapsed: false,
        children: [{ id: uid('n'), text: '一级标签', collapsed: false,
          children: [{ id: uid('n'), text: '二级标签', collapsed: false, children: [] }] }] }
    };
  }
  if (mnFrameDocId === doc.id && box.querySelector('iframe.mn-frame')) return;
  mnFrameDocId = doc.id;
  box.innerHTML = '<iframe class="mn-frame" src="mindnote.html?embed=1" title="思维笔记"></iframe>';
  const f = box.querySelector('iframe');
  f.onload = () => {
    try {
      const w = f.contentWindow;
      if (!w || !w.MindNote) return;
      w.MindNote.setData({...doc.mindData,title:doc.title});
      w.MindNote.onView=()=>{if(activeDocId===doc.id)syncModeSeg('mindnote',$('#dfInner'))};
      w.MindNote.hostReady=true; bindStudioKeys(w,doc);
      try { if (w.MindNote.setTheme) w.MindNote.setTheme(effectiveTheme()); } catch (e) { }
      w.MindNote.setView(doc.mindData.view || 'split');
      studioChanged(w.MindNote,w.MindNote.getData());
      if(doc.content==='<p><br></p>')doc.content='<p>'+esc(w.MindNote.getMarkdown()).replace(/\n/g,'<br>')+'</p>';
      try { syncModeSeg('mindnote', $('#dfInner')); } catch (e) { }
      w.MindNote.onChange(data => {
        if (!data || !f.isConnected || getDoc(doc.id)!==doc || doc.deleted) return;
        if (!studioChanged(w.MindNote,data)) return;
        doc.mindData = data;
        doc.title = data.title || doc.title;
        const ti = $('#docTitle'); if (ti && activeDocId === doc.id) ti.value = doc.title;
        try { doc.content = '<p>' + esc(w.MindNote.getMarkdown()).replace(/\n/g, '<br>') + '</p>'; } catch (e) { }
        doc.updated = Date.now();
        if (activeDocId === doc.id) {markDirty();renderMeta();}
        persist();
      });
    } catch (e) { console.warn('[mindnote] 嵌入初始化失败', e); }
  };
}
function newMindNote(folderId, kind) {
  const mindData=mindStart(kind);
  flushEditor();
  const now = Date.now();
  const dest = resolveNewDocDest(folderId);
  const doc = {
    id: uid('d'), title: mindData.title, mode: 'mindnote',
    mindData, content: '<p><br></p>',
    folderId: dest.folderId, kbId: dest.kbId,
    star: false, tags: [], created: now, updated: now
  };
  state.docs.unshift(doc);
  persist();
  openDoc(doc.id, { force: true });
  toast('已新建思维笔记');
}

/* 文档云猫图标：悬停标题区显示「添加云猫」，点击把欢迎页的云猫插画加入当前文档；
   悬停云猫右上角显示移除按钮；状态存 doc.cat，按文档独立保存。 */
function docCatSvgHTML() {
  const src = document.querySelector('.welcome-art');
  if (!src) return '';
  const c = src.cloneNode(true);
  c.setAttribute('class', 'doc-cat-art');
  c.setAttribute('aria-hidden', 'true');
  c.removeAttribute('style');
  return c.outerHTML;
}
function renderDocCat() {
  const inner = document.querySelector('#docWrap .doc-inner');
  const wrap = $('#docCatWrap'), tools = $('#docCatTools');
  if (!inner || !wrap || !tools) return;
  const doc = getDoc(activeDocId);
  const isNormal = !!doc && doc.mode !== 'mindnote' && doc.mode !== 'board';
  const isWelcome = !!doc && doc.id === 'd_welcome';
  const hasCat = !!(doc && doc.cat);
  wrap.hidden = !hasCat;
  if (hasCat) {
    if (!wrap.querySelector('svg')) {
      wrap.innerHTML = docCatSvgHTML() + '<button type="button" class="doc-cat-remove" id="docCatRemove" title="移除云猫" aria-label="移除云猫">✕</button>';
    }
    const rm = $('#docCatRemove', wrap);
    if (rm) rm.onclick = e => {
      e.preventDefault(); e.stopPropagation();
      if (!doc) return;
      doc.cat = false;
      persist();
      renderDocCat();
      toast('已移除云猫');
    };
  } else {
    wrap.innerHTML = '';
  }
  const showTools = isNormal && !isWelcome && !hasCat;
  tools.hidden = !showTools;
  inner.classList.toggle('has-doc-cat', hasCat);
  if (showTools) {
    const add = $('#docCatAdd', tools);
    if (add) add.onclick = e => {
      e.preventDefault(); e.stopPropagation();
      const d = getDoc(activeDocId);
      if (!d) return;
      d.cat = true;
      persist();
      renderDocCat();
      toast('已添加云猫');
    };
  }
  if (!showTools) inner.classList.remove('cat-tools-open');
}
function initDocCat() {
  const inner = document.querySelector('#docWrap .doc-inner');
  const tools = $('#docCatTools');
  if (!inner || !tools) return;
  let hideT = 0;
  const show = () => {
    clearTimeout(hideT);
    if (!tools.hidden) inner.classList.add('cat-tools-open');
  };
  const hide = () => {
    clearTimeout(hideT);
    hideT = setTimeout(() => {
      if (!tools.matches(':hover')) inner.classList.remove('cat-tools-open');
    }, 140);
  };
  ['#docTitle', '#docMeta'].forEach(sel => {
    const el = $(sel);
    if (!el) return;
    el.addEventListener('mouseenter', show);
    el.addEventListener('mouseleave', hide);
  });
  tools.addEventListener('mouseenter', show);
  tools.addEventListener('mouseleave', hide);
  const dw = $('#docWrap');
  if (dw) dw.addEventListener('mouseleave', () => { clearTimeout(hideT); inner.classList.remove('cat-tools-open'); });
}
function openDoc(id, opts = {}) {
  const doc = getDoc(id);
  // 回收站里允许查看已删除文档（仅查看/编辑，不会自动恢复）
  if (!doc || (doc.deleted && !opts.allowDeleted)) return;
  // 正常打开文档：同步当前知识库；从「全部知识库」搜索/分组打开时保持「全部」范围
  if (!doc.deleted) {
    const kid = docKbId(doc);
    const hasKb = !!kbById(doc.kbId);
    const changedKb = hasKb && state.activeKbId !== kid;
    if (hasKb) state.activeKbId = kid;
    if (changedKb && !state.kbScopeAll) {
      state.view = 'all'; state.tagFilter = '';
      const si0 = $('#searchInput'); if (si0) si0.value = '';
    }
    lastDocByKb[kid] = id;
    expandToDoc(doc);
  }
  state.kbPage = 'doc';
  searchAllKbs = false;
  closeKbSwitcher();
  const inTool = ['contacts','notes','todo','schedule','calendar','projects'].includes(state.view);
  if (!opts.silent && inTool) {
    state.view = 'all';
    const si1 = $('#searchInput'); if (si1) si1.value = '';
  }
  if (activeDocId === id && !opts.force) {
    renderCrumbs(); updateStarBtn(); renderSidebar();
    if (typeof showToolPanes === 'function') showToolPanes();
    return;
  }
  if($('#docWrap').classList.contains('mode-full'))toggleModeFull(false);
  clearTimeout(saveTimer);
  saveTimer = null;
  flushEditor();
  const prev = getDoc(activeDocId);
  if (prev) maybeSnapshot(prev);
  if (!$('#docFind').hidden) closeNoteFind();
  activeDocId = id;
  state.active = id;
  state.recent = [id, ...(state.recent || []).filter(x => x !== id)].slice(0, 20);
  const isMN = doc.mode === 'mindnote', isBoard = doc.mode === 'board';
  const mnBox = $('#mindnote'); if (mnBox) mnBox.hidden = !isMN;
  const bdBox = $('#boardDoc'); if (bdBox) bdBox.hidden = !isBoard;
  const docInner = document.querySelector('.doc-inner');
  docInner?.classList.toggle('has-welcome', doc.id === 'd_welcome' && !isMN && !isBoard);
  if (docInner) { docInner.classList.toggle('mn-mode', isMN); docInner.classList.toggle('board-mode', isBoard); }
  const dw = $('#docWrap');
  if (dw) { dw.classList.toggle('mn-mode', isMN); dw.classList.toggle('board-mode', isBoard); }
  $('#docTitle').value = doc.title || '';
  $('#editor').innerHTML = doc.content || '<p><br></p>';
  // 交互优化：切换文档时内容区 160ms 淡入，替代生硬的整页瞬间替换
  {
    const di = document.querySelector('.doc-inner');
    if (di) { di.classList.remove('doc-enter'); void di.offsetWidth; di.classList.add('doc-enter'); }
  }
  // 清掉历史数据里删不掉的首行空白块，并把干净的正文写回（不刷新更新时间）
  if (dropLeadingBlank($('#editor'))) doc.content = $('#editor').innerHTML;
  UndoStack.reset($('#editor').innerHTML);
  renderCrumbs();
  renderMeta();
  renderDocCat();
  renderDocFmt();          // 画布 / 思维笔记切换时换成同位置的模式工具条
  initAllBlocks($('#editor'));
  // 旧文档里的 chip 可能是残缺 HTML（见 normalizeChips 注释），加载时顺手修好并保存
  if (normalizeChips($('#editor'))) flushEditor();
  updateStarBtn();
  renderSidebar();
  buildOutline();
  if (isMN) renderMindNote();
  if (isBoard) renderBoardDoc();
  $('#docWrap').scrollTop = 0;
  persist();
  if (!opts.silent) setSaved('已保存');
}

function newDoc(folderId, kbIdOpt) {
  flushEditor();
  if (state.view !== 'all' || $('#searchInput').value) {
    state.view = 'all';
    $('#searchInput').value = '';
  }
  const now = Date.now();
  const dest = resolveNewDocDest(folderId, kbIdOpt);
  const doc = {
    id: uid('d'), title: '', content: '<p><br></p>',
    folderId: dest.folderId, kbId: dest.kbId,
    star: false, tags: [], created: now, updated: now
  };
  state.docs.unshift(doc);
  if (dest.folderId) state.openFolders[dest.folderId] = true;
  lastDocByKb[dest.kbId] = doc.id;
  persist();
  openDoc(doc.id, { force: true });
  const ti = $('#docTitle'); if (ti) ti.focus();
  toast('已新建文档');
}

function deleteDoc(id) {
  const doc = getDoc(id);
  if (!doc) return;
  if (activeDocId === id) flushEditor();
  doc.deleted = true;
  doc.deletedAt = Date.now();
  persist();
  if (activeDocId === id) {
    const pool = state.kbScopeAll ? docsLive() : docsOfKb(docKbId(doc));
    const next = pool.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
    if (next) openDoc(next.id, { force: true });
    else {
      activeDocId = state.active = null;
      state.kbPage = state.kbScopeAll ? 'hub' : 'kbhome';
      clearDocViewDom();
      persist();
    }
  }
  renderSidebar();
  toast('已移入回收站');
}
function restoreDoc(id) {
  const doc = getDoc(id);
  if (!doc) return;
  // 原知识库已删除：恢复到当前知识库根目录；否则保留原目录（目录失效时回根目录）
  if (!kbById(doc.kbId)) {
    doc.kbId = currentKbId();
    doc.folderId = null;
  } else if (doc.folderId) {
    const f = folderById(doc.folderId);
    if (!f || (f.kbId || 'kb_personal') !== doc.kbId) doc.folderId = null;
  }
  doc.deleted = false;
  delete doc.deletedAt;
  state.view = 'all'; state.tagFilter = '';
  expandToDoc(doc);
  persist();
  openDoc(id, { force: true });
  toast('已恢复到「' + (kbById(doc.kbId)?.name || '知识库') + '」');
}
function purgeDoc(id) {
  state.docs = state.docs.filter(d => d.id !== id);
  state.recent = (state.recent || []).filter(x => x !== id);
  persist(); renderSidebar();
  toast('已彻底删除');
}

function createFolder(parentId = null, kbIdOpt = null) {
  const parent = parentId ? folderById(parentId) : null;
  let kbId = parent && kbById(parent.kbId) ? parent.kbId : (kbIdOpt && kbById(kbIdOpt) ? kbIdOpt : defaultKbId());
  if (!kbById(kbId)) kbId = 'kb_personal';
  askText({
    title: parent ? `在「${parent.name}」下新建子文件夹` : (state.kbScopeAll || kbIdOpt ? `新建文件夹 · ${kbById(kbId)?.name || ''}` : '新建文件夹'),
    placeholder: '例如：工作台 / 读书笔记', ok: '创建'
  }).then(name => {
    if (!name) return;
    const f = { id: uid('f'), name, parentId: parentId || null, kbId };
    state.folders.push(f);
    state.openFolders[f.id] = true;
    if (parentId) state.openFolders[parentId] = true;   // 建子目录时自动展开父级
    persist(); renderSidebar();
    toast(parent ? '子文件夹已创建' : '文件夹已创建');
  });
}

/* 列表缩进：生成合法嵌套（子列表必须位于父 li 内部，不能是兄弟节点） */
function indentListItem(li) {
  const prev = li.previousElementSibling;
  if (!prev || prev.tagName !== 'LI') return false;      // 第一项无法缩进
  const list = li.parentElement;
  const isOrdered = list.tagName === 'OL';
  // 目标父项里已有的子列表
  let sub = null;
  for (const ch of prev.children) {
    if (ch.tagName === 'OL' || ch.tagName === 'UL') { sub = ch; break; }
  }
  if (!sub) {
    sub = document.createElement(isOrdered ? 'ol' : 'ul');
    prev.appendChild(sub);
  }
  sub.appendChild(li);   // 移入子列表
  if (!list.children.length) list.remove();
  return true;
}
function outdentListItem(li) {
  const sub = li.parentElement;
  const parentLi = sub.parentElement;
  if (!parentLi || parentLi.tagName !== 'LI') return false;  // 已在顶层
  // 把当前 li 移到 parentLi 之后（同级）
  const topList = parentLi.parentElement;
  parentLi.after(li);
  if (!sub.children.length) sub.remove();
  return !!topList;
}
/* 嵌套列表辅助（V4.33.1）：
   li 自身的文字/行内内容与它直属的子列表分开处理。光标不能放到整个 li 的末尾
   （那样会落到子列表最后一项后面），回车也不能把子列表当尾部内容搬到新 li。 */
function directChildListOf(li) {
  if (!li || !li.children) return null;
  for (const ch of li.children) {
    if (ch.tagName === 'OL' || ch.tagName === 'UL') return ch;
  }
  return null;
}
function listItemOwnText(li) {
  let t = '';
  if (!li) return t;
  for (const n of li.childNodes) {
    if (n.nodeType === 1 && (n.tagName === 'OL' || n.tagName === 'UL')) continue;
    t += n.textContent || '';
  }
  return t.replace(/[\u200B\u00A0]/g, '').trim();
}
function placeCaretAtEndOfListItem(li) {
  if (!li) return;
  const sub = directChildListOf(li);
  let last = null;
  for (const n of li.childNodes) {
    if (n === sub) break;
    if (n.nodeType === 3) last = n;
    else if (n.nodeType === 1 && n.getAttribute('contenteditable') !== 'false' && !n.classList.contains('cc-icon-chip')) last = n;
  }
  if (last && last.nodeType === 1) { placeCaretAtEnd(last); return; }
  if (last && last.nodeType === 3) {
    const r = document.createRange();
    r.setStart(last, last.length); r.collapse(true);
    restoreRange(r);
    return;
  }
  // li 直属内容为空（只剩子列表或本来就空）：在子列表前补一个可编辑文本节点
  const tn = document.createTextNode('\u200B');
  if (sub) li.insertBefore(tn, sub); else li.appendChild(tn);
  const r = document.createRange();
  r.setStart(tn, 1); r.collapse(true);
  restoreRange(r);
}
/* 带序号标题（ol > li > h1..h6）：序号归一化为 .hnum span，按标题层级自动编号（3. / 3.1 / 3.2 / 3.2.1…），
   跨独立列表连续；手工修改过的编号（data-manual）保留并让后续顺延。
   外部文档粘贴来的带序号标题（h[data-flat-num] / .hnum[data-flat]），
   以及整篇没有「带序号 h1」的文档（常见：H2 带序号 1. / 2. / 3.），按单级序号编号，不再垫成 1.1。 */
const HEADING_LIST_SEL = 'ol > li > h1, ol > li > h2, ol > li > h3, ol > li > h4, ol > li > h5, ol > li > h6';
function headingListHeads(root) {
  const scope = root || editor();
  if (!scope || !scope.querySelectorAll) return [];
  return Array.from(scope.querySelectorAll(HEADING_LIST_SEL));
}
function headingLevelOf(h) { return +String(h.tagName || 'H1')[1] || 1; }
function headingNumberText(counters, level) {
  const parts = counters.slice(0, level);
  return level === 1 ? parts[0] + '.' : parts.join('.');
}
function normalizeHeadingNumbers(root) {
  const heads = headingListHeads(root);
  if (!heads.length) return;
  const docRoot = (() => { try { return editor() || root; } catch (e) { return root; } })();
  // 整篇没有带序号的 h1：外部粘贴来的 h2/h3 编号标题是单级序号（1. / 2. / 3.），不补上级前缀
  const noNumH1 = !(docRoot && docRoot.querySelector && docRoot.querySelector('ol > li > h1'));
  const counters = [0, 0, 0, 0, 0, 0];                  // 层级自动编号
  const flatSeq = [null, null, null, null, null, null]; // 单级 / 自由编号：存各段数字（如 [5] / [5,1]）
  const flatMode = [false, false, false, false, false, false]; // 被手工改成少段编号（如 h2 → 1.）后，本层级及下级按单级顺延
  const fmtParts = p => (p.length <= 1 ? (p[0] || 1) + '.' : p.join('.'));
  const parseParts = s2 => String(s2 || '').replace(/[。．、]/g, '.').split(/[.\s]+/).map(n => parseInt(n, 10)).filter(n => Number.isFinite(n) && n > 0);
  heads.forEach(h => {
    const level = headingLevelOf(h);
    let span = h.querySelector(':scope > .hnum');
    if (!span) {
      span = document.createElement('span');
      span.className = 'hnum';
      span.setAttribute('contenteditable', 'false');
      span.setAttribute('data-tip', '设置编号');
      const fold = h.querySelector(':scope > .hfold');
      if (fold) fold.after(span); else h.insertBefore(span, h.firstChild);
    } else {
      if (span.getAttribute('contenteditable') !== 'false') span.setAttribute('contenteditable', 'false');
      if (!span.getAttribute('data-tip')) span.setAttribute('data-tip', '设置编号');
    }
    const isFlat = span.dataset.flat === '1' || h.dataset.flatNum === '1' || noNumH1 || flatMode.slice(0, level).some(Boolean);
    if (isFlat) {
      if (span.dataset.flat !== '1') span.dataset.flat = '1';
      if (span.dataset.manual === '1') {
        // 手工改过的编号原样保留（任意段数都行），后续按它的分段顺延
        const p = parseParts(span.textContent);
        if (p.length) flatSeq[level - 1] = p;
        for (let i = level; i < 6; i++) flatSeq[i] = null;
        return;
      }
      let cur = flatSeq[level - 1] && flatSeq[level - 1].length ? flatSeq[level - 1].slice() : [0];
      cur[cur.length - 1] = (cur[cur.length - 1] || 0) + 1;
      flatSeq[level - 1] = cur;
      for (let i = level; i < 6; i++) flatSeq[i] = null;
      const ftxt = fmtParts(cur);
      if (span.textContent !== ftxt) span.textContent = ftxt;
      return;
    }
    if (span.dataset.manual === '1') {
      const p = parseParts(span.textContent);
      if (!p.length) return;   // 非数字编号（如“一、”）原样保留
      if (p.length < level) {
        // 少段编号（例如 h2 设成 1.）：不再按层级补成 1.1，本层级及下级改为按它顺延（2. / 3.）
        flatMode[level - 1] = true;
        flatSeq[level - 1] = p;
        for (let i = level; i < 6; i++) { flatMode[i] = false; flatSeq[i] = null; }
        return;
      }
      for (let i = 0; i < Math.min(6, p.length); i++) counters[i] = p[i];
      for (let i = Math.max(level, p.length); i < 6; i++) counters[i] = 0;
      for (let i = level; i < 6; i++) { flatMode[i] = false; flatSeq[i] = null; }
      return;
    }
    // 上级计数器缺省补 1（跳过层级时编号仍连续）
    for (let i = 0; i < level - 1; i++) { if (!counters[i]) counters[i] = 1; }
    counters[level - 1] = (counters[level - 1] || 0) + 1;
    for (let i = level; i < 6; i++) counters[i] = 0;
    const txt = headingNumberText(counters, level);
    if (span.textContent !== txt) span.textContent = txt;
  });
}
function clearHeadingManualFrom(h) {
  const all = headingListHeads();
  const i = all.indexOf(h);
  if (i < 0) return;
  for (let k = i; k < all.length; k++) {
    const sp = all[k].querySelector(':scope > .hnum');
    if (sp) delete sp.dataset.manual;
  }
}
function renumberHeadingFrom(h, mode, value) {
  const all = headingListHeads();
  const i = all.indexOf(h);
  if (i < 0) return false;
  const level = headingLevelOf(h);
  const sp = h.querySelector(':scope > .hnum');
  if (!sp) return false;
  const parsePartsOf = el => {
    const s2 = el ? el.querySelector(':scope > .hnum') : null;
    return s2 ? String(s2.textContent || '').replace(/[。．、]/g, '.').split(/[.\s]+/).map(n => parseInt(n, 10)).filter(n => Number.isFinite(n) && n > 0) : [];
  };
  const fmtParts = p => (p.length <= 1 ? (p[0] || 1) + '.' : p.join('.'));
  const incParts = p => { const q = (p && p.length ? p.slice() : [1]); q[q.length - 1] = (q[q.length - 1] || 0) + 1; return fmtParts(q); };
  const textFromInput = raw0 => {
    const raw = String(raw0 || '').trim();
    if (!raw) return '';
    const t = raw.replace(/[。．]/g, '.');
    const p = t.split(/[.\s]+/).map(n => parseInt(n, 10)).filter(n => Number.isFinite(n) && n > 0);
    return p.length ? fmtParts(p) : raw;   // 允许输入任意位数（1 / 3.1 / 3.1.2），也允许“一、”这类自定义文本（原样保留）
  };
  const docRoot2 = (() => { try { return editor(); } catch (e) { return null; } })();
  const noNumH1 = !(docRoot2 && docRoot2.querySelector && docRoot2.querySelector('ol > li > h1'));
  const isFlat = sp.dataset.flat === '1' || h.dataset.flatNum === '1' || noNumH1;
  let text = '';
  if (isFlat) {
    sp.dataset.flat = '1';
    if (mode === 'restart') text = '1.';
    else if (mode === 'continue') {
      let prev = null;
      for (let k = i - 1; k >= 0; k--) {
        if (headingLevelOf(all[k]) === level) { const pp = parsePartsOf(all[k]); if (pp.length) { prev = pp; break; } }
      }
      text = incParts(prev && prev.length ? prev : parsePartsOf(h));
    } else {
      text = textFromInput(value);
      if (!text) return false;
    }
    clearHeadingManualFrom(h);
    sp.dataset.manual = '1';
    sp.textContent = text;
    normalizeHeadingNumbers();
    markDirty(); persist();
    return true;
  }
  if (mode === 'restart') {
    if (level === 1) text = '1.';
    else {
      // 用前面最近一个真实的上级编号做前缀（如上级是 3. → 3.1）；前面没有带序号上级 → 单级 1.（不再把 1.1 重排成 1.1）
      let prefix = [];
      for (let k = i - 1; k >= 0; k--) {
        if (headingLevelOf(all[k]) < level) {
          const pn = parsePartsOf(all[k]);
          if (pn.length) { prefix = pn.slice(0, Math.min(pn.length, level - 1)); break; }
        }
      }
      text = prefix.length ? prefix.concat(1).join('.') : '1.';
    }
  } else if (mode === 'continue') {
    let prev = null;
    for (let k = i - 1; k >= 0; k--) {
      if (headingLevelOf(all[k]) === level) { const pp = parsePartsOf(all[k]); if (pp.length) { prev = pp; break; } }
    }
    // 同级前一项按它自己的分段 +1（手改成单级 / 多级都顺延）
    if (prev && prev.length) text = incParts(prev);
    else text = incParts(parsePartsOf(h));
  } else {
    text = textFromInput(value);
    if (!text) return false;
  }
  clearHeadingManualFrom(h);
  sp.dataset.manual = '1';
  sp.textContent = text;
  normalizeHeadingNumbers();
  markDirty(); persist();
  return true;
}
function openHeadingNumberMenu(h) {
  const sp = h && h.querySelector(':scope > .hnum');
  if (!sp) return;
  const curText = String(sp.textContent || '').replace(/\.$/, '');
  const r = sp.getBoundingClientRect();
  showCtxMenu(r.left - 6, r.bottom + 6, [
    { label: '重新编号', icon: IC('undo'), onClick: () => { if (renumberHeadingFrom(h, 'restart')) toast('已重新编号'); } },
    { label: '继续编号', icon: IC('redo'), onClick: () => { if (renumberHeadingFrom(h, 'continue')) toast('已继续编号'); } },
    { sep: true },
    { label: '修改编号', icon: IC('edit'), onClick: () => {
        askText({ title: '修改编号', desc: '序号位数不再受标题层级限制：可输入 1、3.1、3.1.2 等任意格式（输入 1 即单级编号，后面会按 2、3 顺延）。', value: curText, ok: '确定' })
          .then(v => {
            if (v == null) return;
            if (renumberHeadingFrom(h, 'set', v)) toast('该标题编号已改为 ' + String(sp.textContent || '').replace(/\.$/, ''));
          });
      } },
  ], { iconSize: 14 });
}
/* 有序列表序号菜单：重新编号 / 继续编号 / 修改样式 */
function openListNumberMenu(li) {
  const ol = li.parentElement;
  const styles = [
    { key: '', label: '1. / a. / i.', desc: '默认分级编号' },
    { key: 'ol-cn', label: '一、(一)、1.', desc: '中文分级编号' },
    { key: 'ol-num', label: '1. / 1.1. / 1.1.1.', desc: '多级数字编号' },
  ];
  const idx = Array.from(ol.children).indexOf(li);
  showCtxMenu(li.getBoundingClientRect().left - 6, li.getBoundingClientRect().top + 8, [
    { label: '重新编号', icon: IC('undo'), onClick: () => {
        // 从列表开头重排：清除起始编号
        ol.removeAttribute('start');
        ol.style.removeProperty('--ol-start');
        Array.from(ol.children).forEach(x => x.removeAttribute('value'));
        markDirty(); toast('已从 1 重新编号');
      } },
    { label: '继续编号', icon: IC('redo'), onClick: () => {
        // counter 方案：用 --ol-start 指定本列表起始序号
        ol.style.setProperty('--ol-start', String(idx + 1));
        markDirty(); toast('从 ' + (idx + 1) + ' 继续编号');
      } },
    { sep: true },
    { label: '修改编号', icon: IC('edit'), onClick: () => {
        // 手动输入：该项显示成指定数字，后面的项自动顺延
        const cur = idx + 1;
        askText({ title: '修改编号', desc: '输入这一项要显示的序号，后面的编号会自动顺延。', value: String(cur), ok: '确定' })
          .then(v => {
            const n = parseInt(v, 10);
            if (!n || n < 1) return;
            ol.style.setProperty('--ol-start', String(n - idx));
            markDirty(); persist();
            toast('该列表项编号已改为 ' + n);
          });
      } },
  ], { iconSize: 14 });
}
/* 轻量通用弹层菜单：用于侧栏「更多」等收纳入口 */
function openSimpleMenu(anchor, items) {
  $$('.simple-menu').forEach(m => m.remove());
  const menu = document.createElement('div');
  menu.className = 'simple-menu';
  menu.style.cssText = `position:fixed;z-index:170;background:var(--bg);border:1px solid var(--line);
    border-radius:9px;box-shadow:var(--shadow-lg);padding:5px;min-width:150px`;
  menu.innerHTML = items.map((it, i) =>
    `<div data-i="${i}" style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:5px;font-size:13px;cursor:pointer;color:var(--text-2)">${esc(it.label)}</div>`).join('');
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = Math.min(r.left, innerWidth - w - 8) + 'px';
  menu.style.top = (r.bottom + h + 8 > innerHeight ? r.top - h - 6 : r.bottom + 6) + 'px';
  $$('[data-i]', menu).forEach(el => {
    el.onmouseenter = () => el.style.background = 'var(--bg-hover)';
    el.onmouseleave = () => el.style.background = 'transparent';
    el.onclick = ev => { ev.stopPropagation(); const it = items[+el.dataset.i]; menu.remove(); if (it && it.act) it.act(); };
  });
  setTimeout(() => {
    const close = ev => { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('mousedown', close, true); } };
    document.addEventListener('mousedown', close, true);
  }, 0);
}

/* ---------------- 顶栏 ---------------- */
function renderCrumbs() {
  const box = $('#crumbs'); if (!box) return;
  const page = state.kbPage || 'doc';
  const kbCur = currentKb();
  if (page === 'hub') {
    box.innerHTML = `<span class="crumb cur">全部知识库</span>`;
    return;
  }
  if (page === 'kbhome' && kbCur) {
    box.innerHTML = `<span class="crumb crumb-link" data-crumb-act="hub" title="全部知识库">全部知识库</span><span class="sep">/</span><span class="crumb cur">${esc(kbCur.name)}</span>`;
    return;
  }
  const doc = getDoc(activeDocId);
  if (!doc) {
    box.innerHTML = kbCur ? `<span class="crumb crumb-link" data-crumb-act="kb-home" data-kb="${esc(kbCur.id)}">${esc(kbCur.name)}</span>` : '';
    return;
  }
  const docKb = kbById(doc.kbId);
  const path = folderPath(doc.folderId);
  let head = '';
  if (docKb) {
    head += `<span class="crumb crumb-link" data-crumb-act="kb-home" data-kb="${esc(docKb.id)}" title="进入「${esc(docKb.name)}」首页">${esc(docKb.name)}</span><span class="sep">/</span>`;
  } else if (!doc.deleted) {
    head += `<span class="crumb">已删知识库</span><span class="sep">/</span>`;
  }
  head += path.length
    ? path.map(n => `<span class="crumb">${esc(n)}</span>`).join('<span class="sep">/</span>')
    : `<span class="crumb">未分组</span>`;
  box.innerHTML = head + `<span class="sep">/</span>
    <span class="crumb cur">${esc(doc.title || '无标题文档')}</span>`;
}
function renderMeta() {
  const doc = getDoc(activeDocId);
  if (!doc) { $('#docMeta').innerHTML = ''; return; }
  // 用 textContent：innerText 会强制重排（这个函数在保存/切换时会调用）
  const text = ($('#editor').textContent || '').replace(/\s+/g, '');
  const tags = Array.isArray(doc.tags) ? doc.tags : [];
  // 标签与「更新于 · 字数」放在同一行：左边标签，右边更新时间与字数
  $('#docMeta').innerHTML = `
    <div class="meta-row">
      <div class="tag-row">
        ${tags.map(t => `<span class="meta-tag">${esc(t)}<button data-tag-del="${esc(t)}" title="移除标签">×</button></span>`).join('')}
        <button class="meta-tag-add" id="tagAdd" title="添加标签，可用逗号一次添加多个">＋ 标签</button>
      </div>
      <div class="meta-info-row">
        <span>更新于 ${fmtTime(doc.updated)}</span><span class="m-dot"></span>
        <span id="wordCount">${studioCount(doc)||text.length+' 字'}</span>
      </div>
    </div>`;
  const add = $('#tagAdd');
  if (add) add.onclick = addTag;
  $$('[data-tag-del]', $('#docMeta')).forEach(b => b.onclick = () => {
    doc.tags = (doc.tags || []).filter(t => t !== b.dataset.tagDel);
    persist(); renderMeta(); renderSidebar();
  });
}
/* 给当前文档加标签：支持逗号 / 空格一次输入多个，自动去重 */
function addTag() {
  const doc = getDoc(activeDocId);
  if (!doc) return;
  askText({ title: '添加标签', placeholder: '例如：工作, 读书, 待整理', ok: '添加' }).then(raw => {
    if (!raw) return;
    const list = raw.split(/[,，、\s]+/).map(s => s.trim()).filter(Boolean);
    if (!list.length) return;
    doc.tags = Array.isArray(doc.tags) ? doc.tags.slice() : [];
    list.forEach(t => { if (!doc.tags.includes(t)) doc.tags.push(t); });
    persist(); renderMeta(); renderSidebar();
    toast('标签已添加');
  });
}
function updateStarBtn() {
  const doc = getDoc(activeDocId);
  const btn = $('#btnStar');
  const on = !!(doc && doc.star);
  btn.classList.toggle('on', on);
  btn.title = on ? '已收藏，点击取消' : '收藏本文档';
  const lbl = $('#btnStar .lbl') || btn.lastChild;
  if (lbl) lbl.textContent = on ? '已收藏' : '收藏';
}
let saveTimer = null, editedId = null;
function syncDfSaveState() {
  const src = $('#saveState'), dst = $('#dfSaveState');
  if (!src || !dst) return;
  dst.classList.toggle('saving', src.classList.contains('saving'));
  dst.classList.toggle('unsaved', src.classList.contains('unsaved'));
  const st = $('.txt', src), dt = $('.txt', dst);
  if (st && dt) dt.textContent = st.textContent;
}
function setSaveIndicatorState(cls, txt) {
  ['#saveState', '#dfSaveState'].forEach(sel => {
    const el = $(sel); if (!el) return;
    el.classList.remove('saving', 'unsaved');
    if (cls) el.classList.add(cls);
    const t = $('.txt', el); if (t) t.textContent = txt;
  });
}
function setSaving() {
  if (Store._error) return setSaveError();
  setSaveIndicatorState('saving', '保存中…');
}
function setSaveError() {
  setSaveIndicatorState('unsaved', '未保存 · 重试');
}
async function saveNow(announce = true) {
  clearTimeout(saveTimer); saveTimer = null;
  flushEditor();
  if (!persist()) return false;
  const ok = await Store.flush();
  if (ok && !saveTimer) {
    setSaved();
    if (announce) toast('已保存到本地');
  }
  return ok;
}
function setSaved(txt) {
  if (Store._error) return setSaveError();
  if (Store._pending || saveTimer) return setSaving();
  setSaveIndicatorState('', txt || ('已保存 ' + new Date().toTimeString().slice(0, 5)));
}
let contactsNotesTimer = 0;
function scheduleContactsNotesSync() {
  clearTimeout(contactsNotesTimer);
  // 只有联系人页可见时才需要把笔记提及推给模块；其它页面输入不触发全量解析
  if (state.view !== 'contacts') return;
  contactsNotesTimer = setTimeout(() => {
    if (state.view === 'contacts' && $('#contactsFrame')) { try { pushNotesToContactsModule(); } catch (e) { } }
  }, 1500);
}
function markDirty() {
  try { if (typeof scheduleContactsNotesSync === 'function') scheduleContactsNotesSync(); } catch (e) { }
  if (!activeDocId || Store.suspended) return;
  editedId = activeDocId;
  setSaving();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    // 输入中的画板文字由编辑器管理，定时保存不能打断输入。
    flushEditor(false);
    persist();
    renderCrumbs();
    const stamp = $('#docMeta .meta-info-row span');
    if (stamp && getDoc(activeDocId)) stamp.textContent = '更新于 ' + fmtTime(getDoc(activeDocId).updated);
    updateEmptyState();
    const d = getDoc(activeDocId);
    if (d) maybeSnapshot(d);
    if (state.view === 'all') {
      // 仅更新计数，避免输入时侧边栏重排
      const t = $('#docTitle').value.trim();
      const row = $(`.doc-item[data-id="${activeDocId}"] .dtitle`);
      if (row) row.textContent = t || '无标题文档';
    }
  }, 1200);
}

/* =========================================================
   编辑器：选区、块定位、插入
   ========================================================= */
const editor = () => $('#editor');

function saveRange() {
  const sel = getSelection();
  return sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
}
function restoreRange(r) {
  if (!r) return;
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}
function caretRect() {
  const sel = getSelection();
  if (sel.rangeCount) {
    const r = sel.getRangeAt(0).cloneRange();
    r.collapse(true);
    const rects = r.getClientRects();
    if (rects.length) return rects[0];
    const sp = document.createElement('span');
    sp.textContent = '\u200b';
    r.insertNode(sp);
    const rect = sp.getBoundingClientRect();
    sp.remove();
    if (rect && (rect.width || rect.height)) return rect;
  }
  return editor().getBoundingClientRect();
}
function currentBlock() {
  const sel = getSelection();
  let n = sel.anchorNode;
  if (!n || !editor().contains(n)) return null;
  if (n.nodeType === 3) n = n.parentNode;
  while (n && n.parentNode && n.parentNode !== editor()) n = n.parentNode;
  return n && n.parentNode === editor() ? n : null;
}
/* 光标所在的表格单元格（没有则返回 null） */
function caretCell() {
  const sel = getSelection();
  let n = sel.anchorNode;
  if (!n || !editor().contains(n)) return null;
  if (n.nodeType === 3) n = n.parentNode;
  const cell = n.closest ? n.closest('td,th') : null;
  return cell && editor().contains(cell) ? cell : null;
}
/* 光标所在的分栏列（没有则返回 null）：栏内插组件时要落在本栏，不能跑到分栏外 */
function caretColumn() {
  const sel = getSelection();
  let n = sel.anchorNode;
  if (!n || !editor().contains(n)) return null;
  if (n.nodeType === 3) n = n.parentNode;
  const c = n && n.closest ? n.closest('.col-col') : null;
  return c && editor().contains(c) ? c : null;
}
/* 光标所在的“行级”容器：表格单元格、折叠块/提示块内的段落等 */
function lineBlock() {
  const sel = getSelection();
  let n = sel.anchorNode;
  if (!n || !editor().contains(n)) return currentBlock();
  if (n.nodeType === 3) n = n.parentNode;
  const cell = n.closest ? n.closest('td,th') : null;
  const stop = cell || editor();
  let cur = n;
  while (cur && cur !== stop) {
    if (cur.nodeType === 1) {
      if (cur.classList && cur.classList.contains('todo-text')) return null;
      if (/^(P|H1|H2|H3|H4|H5|H6|DIV|BLOCKQUOTE|LI)$/.test(cur.tagName)) {
        if (cur.classList.contains('fold-body') || cur.classList.contains('c-body')) { cur = cur.parentNode; continue; }
        return cur;
      }
    }
    cur = cur.parentNode;
  }
  if (cell) return cell;
  return currentBlock();
}
function isInEditor(node) {
  return node && (node === editor() || editor().contains(node));
}
function placeCaretAtStart(el) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(true);
  restoreRange(r);
}
function placeCaretAtEnd(el) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  restoreRange(r);
}
function emptyP() {
  const p = document.createElement('p');
  p.innerHTML = '<br>';
  return p;
}
/* 新建空列表项：里面放一个零宽字符而不是 <br>。
   只用 <br> 时 WebKit 会出现「序号不绘制 + 光标看不见」的情况；
   有真实文本节点后，序号一定渲染，光标也能稳定落进去。 */
function newEmptyLi() {
  const li = document.createElement('li');
  li.appendChild(document.createTextNode('\u200B'));
  return li;
}

/* 在光标处插入一个块级元素 */
function insertBlock(el, opts = {}) {
  // 光标在分栏列里：块直接放进这一栏（栏内可放当前笔记的任何组件）
  const col = caretColumn();
  if (col && !opts.outsideTable) {
    col.appendChild(el);
    initBlock(el);
    updateEmptyState();
    placeCaretAtEnd(col);
    markDirty();
    UndoStack.snap(true);
    return el;
  }
  // 光标在表格单元格里：块直接放进单元格，不再插到表格后面
  const cell = caretCell();
  if (cell && !opts.outsideTable) {
    if (!cell.textContent.trim() && !cell.querySelector('img,.table-blk,.mm-blk,.fc-blk,.wb-blk,.code-blk')) cell.innerHTML = '';
    cell.appendChild(el);
    initBlock(el);
    updateEmptyState();
    placeCaretAtEnd(cell);
    markDirty();
    return el;
  }
  const ed = editor();
  const blk = currentBlock();
  if (!blk) {
    ed.appendChild(el);
  } else if (opts.replace || (blk.tagName === 'P' && !blk.textContent.trim() && !blk.querySelector('img,table,iframe,svg'))) {
    blk.replaceWith(el);
  } else {
    // 光标在段落中间：拆成两段
    const sel = getSelection();
    if (sel.rangeCount && !opts.after) {
      const r = sel.getRangeAt(0).cloneRange();
      const tail = r.cloneRange();
      tail.setEndAfter(blk.lastChild || blk);
      const after = document.createElement(blk.tagName.toLowerCase());
      try { after.appendChild(tail.extractContents()); } catch (e) { }
      blk.after(el);
      if (after.textContent.trim() || after.querySelector('*')) el.after(after);
    } else {
      blk.after(el);
    }
  }
  // 保证后面有可输入的段落
  let next = el.nextElementSibling;
  if (!next) { next = emptyP(); el.after(next); }
  initBlock(el);
  updateEmptyState();
  if (opts.keepCaret !== true) {
    const target = el.nextElementSibling && el.nextElementSibling.tagName === 'P' ? el.nextElementSibling : emptyP();
    if (!target.parentNode) el.after(target);
    placeCaretAtStart(target);
  }
  markDirty();
  UndoStack.snap(true);
  return el;
}

/* 插入行内元素 */
function insertInline(node) {
  const sel = getSelection();
  if (!sel.rangeCount) { editor().appendChild(node); return; }
  const r = sel.getRangeAt(0);
  r.deleteContents();
  r.insertNode(node);
  r.setStartAfter(node);
  r.collapse(true);
  restoreRange(r);
  markDirty();
}

/* =========================================================
   命令注册表
   ========================================================= */
const ICONS = {
  text: '<span style="font-size:16px;font-weight:600">T</span>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17l4.5-4.5 3 3L15 12l5 5"/></svg>',
  table: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M9 9.5V20M15 9.5V20"/></svg>',
  // 附件：回形针，和工具栏「链接/附件」同一套线条风格
  file: '<svg viewBox="0 0 24 24"><path d="M20 11.5l-7.6 7.6a5 5 0 01-7.1-7.1l7.9-7.9a3.4 3.4 0 014.8 4.8l-7.9 7.9a1.8 1.8 0 01-2.5-2.5l7.1-7.1"/></svg>',
  status: '<svg viewBox="0 0 24 24"><path d="M4 12l4-8h11l-3 8 3 8H8z"/><circle cx="12" cy="12" r="2.2"/></svg>',
  ai: '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18 15l.9 2.3 2.1.7-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.7z"/></svg>',
  board: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2.2"/><path d="M13 15h4M13 11h4"/></svg>',
  mindmap: '<svg viewBox="0 0 24 24"><rect x="3" y="9" width="6" height="6" rx="1.5"/><rect x="15" y="3" width="6" height="5" rx="1.5"/><rect x="15" y="16" width="6" height="5" rx="1.5"/><path d="M9 12h3v-6h3M12 12v6.5h3"/></svg>',
  flow: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="7" height="5" rx="1"/><path d="M12 6.5h4l2.5 5.5-2.5 5.5h-4"/><rect x="3" y="15" width="7" height="5" rx="1"/><path d="M6.5 9v6"/></svg>',
  // 数据表：外观沿用表格，但左侧加一列小圆点（表示「记录/字段」），和普通表格区分开
  database: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M10 9.5V20M15.5 9.5V20"/><circle cx="5.9" cy="12.2" r=".9" style="fill:currentColor;stroke:none"/><circle cx="5.9" cy="15.8" r=".9" style="fill:currentColor;stroke:none"/></svg>',
  fold: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 9l4 4 4-4"/></svg>',
  code: '<svg viewBox="0 0 24 24"><path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 13a4 4 0 005.7 0l2.6-2.6a4 4 0 10-5.7-5.7L11 6.3"/><path d="M14 11a4 4 0 00-5.7 0l-2.6 2.6a4 4 0 105.7 5.7l1.6-1.6"/></svg>',
  todo: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12.5l2.6 2.6L16 9.5"/></svg>',
  priority: '<svg viewBox="0 0 24 24"><path d="M6 21V4M6 4h11l-2.2 3.6L17 11H6"/></svg>',
  event: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.2v3.4M16 3.2v3.4"/><path d="M7.5 13h4M7.5 16.5h7"/></svg>',
  ul: '<svg viewBox="0 0 24 24"><path d="M9 7h11M9 12h11M9 17h11"/><circle cx="4.5" cy="7" r="1.4" style="fill:currentColor;stroke:none"/><circle cx="4.5" cy="12" r="1.4" style="fill:currentColor;stroke:none"/><circle cx="4.5" cy="17" r="1.4" style="fill:currentColor;stroke:none"/></svg>',
  ol: '<svg viewBox="0 0 24 24"><path d="M9 7h11M9 12h11M9 17h11"/><path d="M4 6h1v3M3.6 15.2c0-.7.5-1.2 1.2-1.2s1.2.5 1.2 1.2c0 1-2.4 1.8-2.4 3.8H6" stroke-width="1.3"/></svg>',
  quote: '<svg viewBox="0 0 24 24"><path d="M7 7h4v5a4 4 0 01-4 4M15 7h4v5a4 4 0 01-4 4"/></svg>',
  hr: '<svg viewBox="0 0 24 24"><path d="M4 12h16"/><circle cx="12" cy="12" r="1.6" style="fill:currentColor;stroke:none"/></svg>',
  callout: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 10h.01M8 14h.01M12 10h5M12 14h5"/></svg>',
  smile: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M8.4 13.8c.9 1.6 2.1 2.5 3.6 2.5s2.7-.9 3.6-2.5"/><circle cx="9.2" cy="9.8" r="1" style="fill:currentColor;stroke:none"/><circle cx="14.8" cy="9.8" r="1" style="fill:currentColor;stroke:none"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 8L4 13l5 5"/><path d="M4 13h9a6 6 0 110 12h-1"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="M15 8l5 5-5 5"/><path d="M20 13h-9a6 6 0 100 12h1"/></svg>',
  clear: '<svg viewBox="0 0 24 24"><path d="M5 17l7-7 6 6-4 4H8z"/><path d="M12 10l4-4a2 2 0 013 0l2 2a2 2 0 010 3l-4 4"/></svg>',
  caretDown: '<svg class="caret" viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg>',
  pen: '<svg viewBox="0 0 24 24"><path d="M4 19.5l3.6-.9 9.7-9.7-2.7-2.7-9.7 9.7z"/><path d="M14.6 6.2l2.7 2.7"/></svg>',
  align: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 11h10M4 16h16M4 21h7"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M9 7h11M9 12h11M9 17h11"/><circle cx="4.5" cy="7" r="1.3" style="fill:currentColor;stroke:none"/><circle cx="4.5" cy="12" r="1.3" style="fill:currentColor;stroke:none"/><circle cx="4.5" cy="17" r="1.3" style="fill:currentColor;stroke:none"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5.5" cy="12" r="1.5" style="fill:currentColor;stroke:none"/><circle cx="12" cy="12" r="1.5" style="fill:currentColor;stroke:none"/><circle cx="18.5" cy="12" r="1.5" style="fill:currentColor;stroke:none"/></svg>',
  size: '<svg viewBox="0 0 24 24"><path d="M4 18L8.5 6l4.5 12M5.6 14h5.8"/><path d="M14.5 18l3-7 3 7M15.4 15.6h4.2"/></svg>',
  calendar: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.2v3.4M16 3.2v3.4"/></svg>',
  person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.2" r="3.6"/><path d="M5.2 20a6.8 6.8 0 0113.6 0"/></svg>',
  at: '<span style="font-size:16.5px;font-weight:600;line-height:1;letter-spacing:0">@</span>',
  columns: '<svg viewBox="0 0 24 24"><rect x="3" y="4.5" width="8" height="15" rx="1.6"/><rect x="13" y="4.5" width="8" height="15" rx="1.6"/></svg>',
  fill: '<svg viewBox="0 0 24 24"><path d="M5 13l7-7 7 7-7 7z"/><path d="M8 4l3 3"/><path d="M20 16c0 1.4-1 2.4-2.2 2.4S15.6 17.4 15.6 16s2.2-3.6 2.2-3.6S20 14.6 20 16z"/></svg>'
};

/* 菜单 / 操作类图标：统一 1.6 线宽、圆头圆角，克制风格 */
const MI = {
  open: '<svg viewBox="0 0 24 24"><path d="M4 6.5A1.5 1.5 0 015.5 5h4l2 2h7A1.5 1.5 0 0120 8.5v9A1.5 1.5 0 0118.5 19h-13A1.5 1.5 0 014 17.5z"/></svg>',
  rename: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.1 2.1 0 10-3-3L5 17z"/><path d="M14.5 6.5l3 3"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 4l2.3 4.9 5.2.7-3.8 3.7.9 5.2-4.6-2.5-4.6 2.5.9-5.2L4.5 9.6l5.2-.7z"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 6.5V5.5A1.5 1.5 0 0013.5 4h-8A1.5 1.5 0 004 5.5v8A1.5 1.5 0 005.5 15h1"/></svg>',
  cut: '<svg viewBox="0 0 24 24"><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/><path d="M8.5 15.5L18 4M15.5 15.5L6 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9.5 7V5h5v2M6.5 7l.8 12.2A1.5 1.5 0 008.8 20.5h6.4a1.5 1.5 0 001.5-1.3L17.5 7"/><path d="M10 11v6M14 11v6"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  indent: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 12h10M10 17h10"/><path d="M4 10.5l3 2-3 2"/></svg>',
  add: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  convert: '<svg viewBox="0 0 24 24"><path d="M4 8h11l-2.5-2.5M20 16H9l2.5 2.5"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 13a4 4 0 005.7 0l2.6-2.6a4 4 0 10-5.7-5.7L11 6.3"/><path d="M14 11a4 4 0 00-5.7 0l-2.6 2.6a4 4 0 105.7 5.7l1.6-1.6"/></svg>',
  moveTo: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 012-2h4l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M9 13h6M12.5 10.5L15 13l-2.5 2.5"/></svg>',
  md: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M6.5 15.5V9l2.5 3 2.5-3v6.5M15 9v6.5M15 15.5l2-2"/></svg>',
  img: '<svg viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="10" r="1.6"/><path d="M4 17l4.5-4.5 3 3L15 12l5 5"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 012-2h4l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>',
  folderPlus: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 012-2h4l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M12 11v5M9.5 13.5h5"/></svg>',
  doc: '<svg viewBox="0 0 24 24"><path d="M6 4.5h7l5 5V19a1.5 1.5 0 01-1.5 1.5h-10A1.5 1.5 0 015 19V6a1.5 1.5 0 011-1.5z"/><path d="M13 4.5V10h5"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
  calendar: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3.5v3M16 3.5v3"/></svg>',
  exportPng: '<svg viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M4 17l4.5-4.5 3 3L15 12l5 5"/><path d="M12 11.5V6.5M9.5 9L12 6.5 14.5 9"/></svg>',
  restore: '<svg viewBox="0 0 24 24"><path d="M4 10a8 8 0 1115 3"/><path d="M4 5v5h5"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5.5" r="1.4" style="fill:currentColor;stroke:none"/><circle cx="12" cy="12" r="1.4" style="fill:currentColor;stroke:none"/><circle cx="12" cy="18.5" r="1.4" style="fill:currentColor;stroke:none"/></svg>'
};

/* 命令：run 负责实际插入 */
const CMD = {
  p: { name: '正文', icon: 'text', kw: 'text paragraph zhengwen', run: () => formatBlock('p') },
  h1: { name: '一级标题', icon: 'text', kw: 'h1 biaoti heading', run: () => formatBlock('h1') },
  h2: { name: '二级标题', icon: 'text', kw: 'h2 biaoti', run: () => formatBlock('h2') },
  h3: { name: '三级标题', icon: 'text', kw: 'h3 biaoti', run: () => formatBlock('h3') },
  h4: { name: '四级标题', icon: 'text', kw: 'h4 biaoti', run: () => formatBlock('h4') },
  h5: { name: '五级标题', icon: 'text', kw: 'h5 biaoti', run: () => formatBlock('h5') },
  h6: { name: '六级标题', icon: 'text', kw: 'h6 biaoti', run: () => formatBlock('h6') },
  ul: { name: '无序列表', icon: 'ul', kw: 'ul liebiao list bullet', run: () => exec('insertUnorderedList') },
  ol: { name: '有序列表', icon: 'ol', kw: 'ol liebiao list number', run: () => exec('insertOrderedList') },
  todo: { name: '待办事项', icon: 'todo', kw: 'todo daiban checkbox task', run: () => makeTodo() },
  link: { name: '链接', icon: 'link', kw: 'link lianjie url', run: () => insertLink() },
  code: { name: '代码块', icon: 'code', kw: 'code daima pre', run: () => insertBlock(blockCode()) },
  fold: { name: '折叠块', icon: 'fold', kw: 'fold zhedie details', run: () => insertBlock(blockFold()) },
  table: { name: '表格', icon: 'table', kw: 'table biaoge grid', run: () => insertBlock(blockTable(3, 3)) },
  image: { name: '图片', icon: 'image', kw: 'image tupian picture', run: () => pickImage() },
  file: { name: '附件', icon: 'file', kw: 'file fujian attachment', run: () => pickFile() },
  // 画布块仍可由已有笔记/程序化调用创建，但「/」面板里不再提供画板入口（V3.7）
  canvas: { name: '画板', icon: 'board', kw: 'canvas huaban huabu hua ban 画布 画板 白板', run: () => insertBlock(blockCanvas()) },
  folder: { name: '添加目录', icon: 'list', kw: 'folder mulu directory addfolder', run: () => createFolder(null) },
  priority: { name: '优先级标识', icon: 'priority', kw: 'priority youxianji p0 p1 p2 p3 flag qizhi', run: () => openPriorityPicker() },
  event: { name: '引用日程', icon: 'calendar', kw: 'event richeng schedule calendar agenda', hidden: true, run: () => openEventPicker() },
  // 「提及」= 工具栏 @ 按钮（本文档目录 / 其他文档 / 标题锚点），取代原来的「引用日程」
  mention: { name: '提及', icon: 'at', kw: 'mention tiji wiki at @ 提及', run: () => openWikiPicker() },
  status: { name: '状态', icon: 'status', kw: 'status zhuangtai tag', run: () => insertStatus() },
  ai: { name: '云猫 AI 助手-写作助手', icon: 'ai', kw: 'ai assistant xiezuo', run: () => openAIHelper() },
  whiteboard: { name: '画板', icon: 'board', kw: 'whiteboard huaban draw hb', hidden: true, run: () => insertBlock(blockWhiteboard()) },
  date: { name: '日期提醒', icon: 'calendar', kw: 'date riqi rq calendar tixing 提醒', run: () => insertDateChip(null, null, { autoOpen: true }) },
  // 本轮：分栏容器（2–5 栏），栏内可放当前笔记的任意组件，占比可左右拖动
  columns: { name: '分栏', icon: 'columns', kw: 'columns fenlan fl 2栏 3栏 分栏', run: () => openColumnsMenu() },
  person: { name: '人员', icon: 'person', kw: 'person renyuan member mention @', run: () => openPersonPicker() },
  database: { name: '数据表', icon: 'database', kw: 'database shujubiao sheet', run: () => insertBlock(blockDB()) },
  quote: { name: '引用', icon: 'quote', kw: 'quote yinyong', run: () => formatBlock('blockquote') },
  divider: { name: '分割线', icon: 'hr', kw: 'divider fengexian hr', run: () => insertBlock(document.createElement('hr')) },
  callout: { name: '提示块', icon: 'callout', kw: 'callout tishi note', run: () => insertBlock(blockCallout()) },
  icon: { name: '图标', icon: 'smile', kw: 'icon tubiao biaoqing smile iconify iconfont 图标 表情', run: () => openIconPicker({ kind: 'inline', createAtCaret: true }) }
};

function exec(cmd, val = null) {
  // 不要粗暴 focus 编辑器，否则表格单元格里的选区会被重置
  if (!editor().contains(document.activeElement)) editor().focus();
  document.execCommand(cmd, false, val);
  if (cmd === 'insertUnorderedList' || cmd === 'insertOrderedList') fixListNesting();
  markDirty();
}
/* 把光标放到某个原子控件后面；后面没有可落点就先补一个零宽字符 */
function placeCaretAfter(node) {
  if (!node || !node.parentNode) return;
  let next = node.nextSibling;
  if (!next || (next.nodeType === 3 && !next.nodeValue)) {
    next = document.createTextNode('\u200B');
    node.parentNode.insertBefore(next, node.nextSibling);
  }
  const sel = getSelection();
  const r = document.createRange();
  if (next.nodeType === 3) { r.setStart(next, Math.min(1, (next.nodeValue || '').length)); }
  else { r.setStartBefore(next); }
  r.collapse(true);
  sel.removeAllRanges(); sel.addRange(r);
  const ed = editor();
  if (document.activeElement !== ed) { try { ed.focus({ preventScroll: true }); } catch (e) { ed.focus(); } }
  markDirty();
}
/* 无序 ↔ 有序 互转：只换容器标签，li 内容与嵌套全部保留（保证格式兼容） */
function swapListType(to) {
  const sel = getSelection();
  let n = sel.anchorNode;
  if (n && n.nodeType === 3) n = n.parentNode;
  const li = n && n.closest ? n.closest('li') : null;
  const host = li ? li.parentElement : null;
  if (!host || (host.tagName !== 'OL' && host.tagName !== 'UL')) return false;
  const want = to === 'ol' ? 'OL' : 'UL';
  if (host.tagName === want) return false;
  const next = document.createElement(want);
  // 保留起始序号等信息
  if (want === 'OL' && host.style.getPropertyValue('--ol-start')) {
    next.style.setProperty('--ol-start', host.style.getPropertyValue('--ol-start'));
  }
  // 原列表的样式类一并带过去（编号样式等）
  [...host.classList].forEach(c => next.classList.add(c));
  while (host.firstChild) next.appendChild(host.firstChild);
  host.replaceWith(next);
  // 递归转换嵌套的子列表：否则子列表仍是旧类型，缩进层级会和父级看起来一样高
  Array.from(next.querySelectorAll('li > ul, li > ol')).forEach(sub => {
    if (sub.tagName === want) return;
    const subNext = document.createElement(want);
    if (want === 'OL' && sub.style.getPropertyValue('--ol-start')) {
      subNext.style.setProperty('--ol-start', sub.style.getPropertyValue('--ol-start'));
    }
    [...sub.classList].forEach(c => subNext.classList.add(c));
    while (sub.firstChild) subNext.appendChild(sub.firstChild);
    sub.replaceWith(subNext);
  });
  // 光标放回原来那一项
  const back = next.querySelector('li');
  if (back) placeCaretAtStart(back);
  markDirty();
  return true;
}
/* Markdown 快捷输入：直接创建合法列表 DOM（ol/ul > li），结构稳定、回车不乱 */
function insertListBlock(type, fromBlock) {
  const list = document.createElement(type);
  const li = document.createElement('li');
  const keep = fromBlock ? String(fromBlock.textContent || '').trim() : '';
  li.innerHTML = keep ? esc(keep) : '<br>';
  list.appendChild(li);
  const host = fromBlock || currentBlock();
  if (host && /^(TD|TH)$/.test(host.tagName)) {
    // 表格单元格内：不能把 td 换成 ul（会破坏表格结构导致编号消失），而是放进单元格
    host.innerHTML = ''; host.appendChild(list);
  } else if (host && host.parentNode) host.replaceWith(list);
  else editor().appendChild(list);
  placeCaretAtStart(li);
  markDirty();
  return list;
}
/* 浏览器偶尔把列表包进 <p> 里，纠正为合法结构，否则缩进层级会错乱 */
function fixListNesting() {
  $$('#editor > p > ul, #editor > p > ol, #editor > p > blockquote').forEach(list => {
    const p = list.parentElement;
    if (p.children.length === 1 && !p.textContent.trim()) p.replaceWith(list);
  });
}
function textBlockAtCaret() {
  const sel = getSelection();
  let n = sel.anchorNode;
  if (!n) return null;
  if (n.nodeType === 3) n = n.parentNode;
  while (n && n !== editor()) {
    if (/^(P|H1|H2|H3|H4|H5|H6|DIV|BLOCKQUOTE|LI)$/.test(n.tagName)) return n;
    n = n.parentNode;
  }
  return null;
}
/* 标题字号归位：转成标题后，块内残留的内联 font-size 会盖掉标题字号（表现为「还是正文大小」）。
   比标题本身小的内联字号一律清掉；比标题更大的保留（用户在标题里显式放大的局部文字）。 */
function normalizeHeadingFontSize(h) {
  if (!h || !/^H[1-6]$/.test(h.tagName)) return;
  const base = parseFloat(getComputedStyle(h).fontSize) || 0;
  if (!base) return;
  $$('span[style*="font-size"], font[size]', h).forEach(sp => {
    const fs = parseFloat(getComputedStyle(sp).fontSize) || 0;
    if (fs && fs < base - 0.5) {
      sp.style.fontSize = '';
      if (sp.tagName === 'FONT') sp.removeAttribute('size');
      if (!sp.getAttribute('style') && !sp.className) sp.replaceWith(...sp.childNodes);
    }
  });
}
function formatBlock(tag) {
  if (!editor().contains(document.activeElement)) editor().focus();
  const before = textBlockAtCaret();
  if (before && before.tagName.toLowerCase() === tag) return;
  // 转回正文前先摘掉折叠按钮：contenteditable=false 的按钮会让 execCommand
  // 把标题拆成「<p>文字</p> + 空标题壳」两段
  if (before && !/^H[1-6]$/i.test(tag)) {
    $$('.hfold', before).forEach(b => b.remove());
  }
  document.execCommand('formatBlock', false, tag);
  let after = textBlockAtCaret();
  // 兜底：仅当目标块是编辑器顶层段落时手动替换
  if (after && after.tagName.toLowerCase() !== tag && after.parentElement === editor()
    && /^(P|H[1-6])$/.test(after.tagName)) {
    const el = document.createElement(tag);
    el.innerHTML = after.innerHTML || '<br>';
    after.replaceWith(el);
    placeCaretAtEnd(el);
    after = el;
  }
  if (after) {
    if (/^H[1-6]$/.test(after.tagName)) {
      // 转标题：字号回到标题样式 + 立即挂上展开/收起按钮
      normalizeHeadingFontSize(after);
      initHeadingFold(after);
      placeCaretAtEnd(after);
    } else {
      // 转回正文：清掉可能残留的折叠按钮与空标题壳
      $$('.hfold', after).forEach(b => b.remove());
      $$('#editor h1,#editor h2,#editor h3,#editor h4,#editor h5,#editor h6').forEach(h => {
        if (!h.textContent.replace(/[\u200B\u00a0]/g, '').trim()) h.remove();
      });
    }
  }
  markDirty();
}
/* 清空一个块并把光标放进去（用于 Markdown 快捷输入） */
function clearBlock(blk) {
  const r = document.createRange();
  r.selectNodeContents(blk);
  r.deleteContents();
  const br = document.createElement('br');
  blk.appendChild(br);
  const c = document.createRange();
  c.setStart(blk, 0);
  c.collapse(true);
  restoreRange(c);
}
function makeTodo() {
  const sel = getSelection();
  let n = sel.anchorNode;
  if (n && n.nodeType === 3) n = n.parentNode;
  const inTodo = n && n.closest ? n.closest('.todo-item') : null;
  const cell = caretCell();
  let host = lineBlock();
  if (cell && (!host || host.matches('.table-blk,.db-blk'))) host = cell;
  if (!host) host = currentBlock();
  const item = document.createElement('div');
  item.className = 'todo-item';
  item.innerHTML = `<span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true"><br></div>`;
  const tgt = $('.todo-text', item);
  // 搬运原始节点而不是 textContent：否则优先级标识、日期、人员等行内控件
  // 会被压成纯文字（表现就是「加了待办，优先级样式没了」）。
  if (!inTodo && host && tgt) {
    const frag = document.createDocumentFragment();
    Array.from(host.childNodes).forEach(nd => frag.appendChild(nd.cloneNode(true)));
    if (!frag.textContent.trim() && !frag.querySelector('.prio-chip,.cc-chip,img')) {
      tgt.innerHTML = '<br>';
    } else {
      tgt.innerHTML = '';
      tgt.appendChild(frag);
    }
  }
  if (inTodo) inTodo.after(item);
  else if (host && (host.tagName === 'TD' || host.tagName === 'TH')) {
    host.innerHTML = '';
    host.appendChild(item);
  } else if (host && host.tagName === 'P') host.replaceWith(item);
  else if (host && host.parentNode) host.after(item);
  else editor().appendChild(item);
  bindTodo(item);
  placeCaretAtEnd($('.todo-text', item));
  markDirty();
}
/* 异步操作（选文件、弹窗）会丢失选区，先存后还原 */
let pendingRange = null;
function rememberSelection() {
  try { pendingRange = saveRange(); } catch (e) { pendingRange = null; }
}
function restorePendingSelection() {
  if (!pendingRange) return;
  try { restoreRange(pendingRange); } catch (e) { }
  pendingRange = null;
}

/* 用系统默认程序/浏览器打开外链（桌面壳里不要用 window.open，会被拦） */
async function openExternalHref(href) {
  try {
    const T = window.__TAURI__;
    if (inTauriShell() && T) {
      if (T.opener && T.opener.openUrl) { await T.opener.openUrl(href); return; }
      if (T.shell && T.shell.open) { await T.shell.open(href); return; }
      if (T.core && T.core.invoke) { await T.core.invoke('open_url', { url: href }); return; }
    }
    window.open(href, '_blank', 'noopener');
  } catch (err) {
    toast('打开链接失败：' + ((err && err.message) || err));
  }
}
function insertLink() {
  const sel = getSelection();
  const text = sel.rangeCount ? sel.toString() : '';
  rememberSelection();
  const savedRange = saveRange();
  openModal(`
    <h3>插入链接</h3>
    <div class="pc-form lnk-form">
      <label><span>文本</span><input type="text" id="lnkText" value="${esc(text || '')}" placeholder="输入文本" spellcheck="false"></label>
      <label><span>链接</span><input type="text" id="lnkUrl" value="" placeholder="粘贴或输入链接" spellcheck="false"></label>
    </div>
    <div class="modal-acts">
      <button class="mbtn" data-inner>内部链接</button>
      <button class="mbtn" data-cancel>取消</button>
      <button class="mbtn primary" data-ok>确认</button>
    </div>`, b => {
    const inp = $('#lnkUrl', b);
    const txtInp = $('#lnkText', b);
    setTimeout(() => { inp.focus(); }, 30);
    const applyUrl = () => {
      const raw = (inp.value || '').trim();
      const label = (txtInp.value || '').trim();
      closeModal();
      if (!raw || raw === 'https://') { pendingRange = null; return; }
      // #h=标题 / #doc=id / 带 hash 的完整 URL → 内部链接（点击跳转）
      const inner = parseInternalLink(raw);
      if (inner) {
        if (!internalTargetExists(inner)) {
          toast(inner.type === 'anchor' ? '本文档没有这个标题：' + inner.text : '目标不存在');
          pendingRange = null; return;
        }
        wikiSavedRange = savedRange;
        insertWikiLink(inner, text);
        return;
      }
      restorePendingSelection();
      if (label && text && label === text) { document.execCommand('createLink', false, raw); }
      else {
        const a = document.createElement('a');
        a.href = raw;
        a.textContent = label || raw.replace(/^https?:\/\//, '');
        a.target = '_blank'; a.rel = 'noopener noreferrer';
        insertInline(a);
      }
      markDirty();
    };
    $('[data-ok]', b).onclick = applyUrl;
    $('[data-cancel]', b).onclick = closeModal;
    $('[data-inner]', b).onclick = () => { closeModal(); openWikiPicker({ range: savedRange, text: label2() }); };
    const label2 = () => (txtInp.value || '').trim();
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); applyUrl(); } };
  });
}
function todoLevelOf(item) {
  if (!item || !item.classList || !item.classList.contains('todo-item')) return 0;
  const dl = item.getAttribute('data-level');
  if (dl !== null && dl !== '') return Math.max(0, Math.min(8, parseInt(dl, 10) || 0));
  const ml = parseFloat(item.style && item.style.marginLeft) || 0;
  return Math.max(0, Math.min(8, Math.round(ml / 24)));
}
function setTodoLevel(item, level) {
  if (!item || !item.classList || !item.classList.contains('todo-item')) return;
  level = Math.max(0, Math.min(8, level | 0));
  item.setAttribute('data-level', String(level));
  // 统一由 data-level + CSS 变量控制缩进；清掉历史内联 margin-left，避免两套缩进叠加
  if (item.style) {
    item.style.marginLeft = '';
    if (level) item.style.setProperty('--todo-lvl', String(level));
    else item.style.removeProperty('--todo-lvl');
  }
}
/* 调整当前待办及其后续子任务（连续的更深层级项）的层级，保持树形结构合法 */
function shiftTodoSubtree(item, delta) {
  if (!item || !delta) return;
  const oldLv = todoLevelOf(item);
  const newLv = Math.max(0, Math.min(8, oldLv + delta));
  const realDelta = newLv - oldLv;
  if (!realDelta) return;
  let cur = item.nextElementSibling;
  const moves = [];
  while (cur && cur.classList && cur.classList.contains('todo-item') && todoLevelOf(cur) > oldLv) {
    moves.push([cur, todoLevelOf(cur) + realDelta]);
    cur = cur.nextElementSibling;
  }
  moves.forEach(([el, lv]) => setTodoLevel(el, lv));
  setTodoLevel(item, newLv);
}
/* 插入到当前待办「整个子树」之后：父项回车新增同级项时，原有子任务仍归属原父项 */
function todoInsertAfterSubtree(item, newNode) {
  const lv = todoLevelOf(item);
  let anchor = item;
  let cur = item.nextElementSibling;
  while (cur && cur.classList && cur.classList.contains('todo-item') && todoLevelOf(cur) > lv) {
    anchor = cur;
    cur = cur.nextElementSibling;
  }
  anchor.after(newNode);
}
function bindTodo(item) {
  const box = $('.todo-box', item);
  // 兼容历史笔记：旧数据用内联 margin-left 表示缩进，这里迁移为 data-level，视觉位置不变
  if (box && !item.hasAttribute('data-level') && item.style && parseFloat(item.style.marginLeft) > 0) {
    setTodoLevel(item, Math.round((parseFloat(item.style.marginLeft) || 0) / 24));
  }
  if (!box || box._bound) return;
  box._bound = true;
  box.addEventListener('mousedown', e => { e.preventDefault(); });
  box.addEventListener('click', () => {
    item.classList.toggle('done');
    markDirty();
  });
}

/* 把外部粘贴进来的原生 <input type=checkbox> 统一成 .todo-item。
   原因：原生复选框的勾选只改 DOM property 不改 attribute，
   innerHTML 序列化后勾选状态会丢失；而且它没有 .done 类，
   所以勾选后不会变灰/划线——这正是「表格里出现两种待办」的根源。 */
/* 纯文本待办：整段每行以 [] / [x] / ☐ 开头时，还原成待办块 */
function pasteTodoLines(text) {
  const lines = String(text || '').split(/\r?\n/).map(s => s.replace(/\s+$/, ''));
  const re = /^\s*(?:\[\s*([xX]?)\s*\]|[☐☑✅✔])\s*(.*)$/;
  const rows = lines.filter(l => l.trim());
  if (!rows.length) return false;
  if (!rows.every(l => re.test(l))) return false;
  const selNow = getSelection();
  const nNow = selNow && selNow.anchorNode ? (selNow.anchorNode.nodeType === 3 ? selNow.anchorNode.parentElement : selNow.anchorNode) : null;
  if (nNow && nNow.closest && nNow.closest('td,th,li')) return false;   // 表格/列表内不乱拆
  const frag = document.createDocumentFragment();
  let lastText = null;
  rows.forEach(l => {
    const m = re.exec(l);
    const checked = !!m[1] || /^\s*[☑✅✔]/.test(l);
    const body = (m[2] || '').replace(/^\s+/, '');
    const item = document.createElement('div');
    item.className = 'todo-item' + (checked ? ' done' : '');
    item.innerHTML = '<span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true"></div>';
    const tx = $('.todo-text', item);
    tx.textContent = body;
    frag.appendChild(item);
    lastText = tx;
  });
  let r = (typeof pendingRange !== 'undefined' && pendingRange) || (selNow && selNow.rangeCount ? selNow.getRangeAt(0) : null);
  if (!r || !isInEditor(r.startContainer)) { r = document.createRange(); r.selectNodeContents(editor()); r.collapse(false); }
  r.deleteContents();
  r.insertNode(frag);
  // 光标落到最后一个待办末尾
  if (lastText) {
    const nr = document.createRange(); nr.selectNodeContents(lastText); nr.collapse(false);
    const s2 = getSelection(); s2.removeAllRanges(); s2.addRange(nr);
  }
  $$('.todo-item', editor()).forEach(el => { if (!el._inited) initBlock(el); });
  return true;
}
function normalizeTodos(root) {
  if (!root) return false;
  const hosts = new Set();
  $$('input[type="checkbox"]', root).forEach(inp => {
    const h = inp.closest('p, div, li') || inp.parentElement;
    if (h && h !== root) hosts.add(h);
  });
  let changed = false;
  // 外部文档粘贴的待办：标记在 <li> 上（data-checked / todo|task 类），没有 input[type=checkbox]
  $$('li', root).forEach(li => {
    if (li.closest('.todo-item')) return;
    const cls = String(li.className || '');
    const attrs = ['data-checked', 'data-task-checked', 'data-list-type', 'data-item-type', 'aria-checked', 'data-type']
      .map(a => li.getAttribute(a) || '').join(' ');
    const leadTxt = (li.textContent || '').trim();
    const isTodo = li.hasAttribute('data-checked') || /todo|task|checkbox/i.test(cls + ' ' + attrs) ||
      /^\[\s*[xX]?\s*\]/.test(leadTxt) || /^[☐☑✅✔]/.test(leadTxt);
    if (!isTodo) return;
    const checked = /true|done|checked/i.test(li.getAttribute('data-checked') || '') ||
      li.getAttribute('aria-checked') === 'true' || /\b(done|checked)\b/i.test(cls) ||
      /^\[\s*[xX]\s*\]/.test(leadTxt) || /^[☑✅✔]/.test(leadTxt);
    const item = document.createElement('div');
    item.className = 'todo-item' + (checked ? ' done' : '');
    item.innerHTML = '<span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true"></div>';
    const txt = $('.todo-text', item);
    Array.from(li.childNodes).forEach(n => {
      if (n.nodeType === 1 && n.matches && n.matches('input[type="checkbox"]')) return;
      if (n.nodeType === 1 && /todo-box|checkbox/i.test(n.className || '')) return;
      const c = n.cloneNode(true);
      if (c.nodeType === 3) c.nodeValue = c.nodeValue.replace(/^\s*(?:\[\s*[xX]?\s*\]|[☐☑✅✔])\s*/, '');
      else if (c.querySelectorAll) c.querySelectorAll('*').forEach(x => { if (x.firstChild && x.firstChild.nodeType === 3 && x.children.length === 0) x.firstChild.nodeValue = x.firstChild.nodeValue.replace(/^\s*(?:\[\s*[xX]?\s*\]|[☐☑✅✔])\s*/, ''); });
      txt.appendChild(c);
    });
    if (txt.firstChild && txt.firstChild.nodeType === 3) txt.firstChild.nodeValue = txt.firstChild.nodeValue.replace(/^\s*(?:\[\s*[xX]?\s*\]|[☐☑✅✔])\s*/, '');
    li.replaceWith(item);
    // 列表里 li 全被替换掉后拆掉外层 ul/ol，避免还带项目符号
    const ul = item.parentElement;
    if (ul && /^(UL|OL)$/.test(ul.tagName) && !ul.querySelector(':scope > li')) {
      while (ul.firstChild) ul.parentNode.insertBefore(ul.firstChild, ul);
      ul.remove();
    }
    changed = true;
  });
  hosts.forEach(host => {
    if (!host.isConnected) return;
    // 部分文档用 <label><input>文字</label> 包裹，先拆开
    $$('label', host).forEach(lb => {
      if ($('input[type="checkbox"]', lb)) lb.replaceWith(...Array.from(lb.childNodes));
    });
    const nodes = Array.from(host.childNodes);
    if (!nodes.some(n => n.nodeType === 1 && n.matches && n.matches('input[type="checkbox"]'))) return;
    const frag = document.createDocumentFragment();
    let cur = null;
    nodes.forEach(node => {
      if (node.nodeType === 1 && node.matches && node.matches('input[type="checkbox"]')) {
        const checked = !!node.checked || node.hasAttribute('checked');
        const item = document.createElement('div');
        item.className = 'todo-item' + (checked ? ' done' : '');
        item.innerHTML = '<span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true"></div>';
        frag.appendChild(item);
        cur = $('.todo-text', item);
        changed = true;
      } else if (cur) {
        cur.appendChild(node);
      } else {
        frag.appendChild(node);
      }
    });
    const parts = Array.from(frag.childNodes);
    // 单元格内不能把 td/th 整个换掉，否则表格结构被破坏
    if (host.matches && host.matches('td,th')) {
      host.innerHTML = '';
      host.append(...parts);
    } else {
      host.replaceWith(...parts);
    }
    changed = true;
  });
  if (changed) $$('.todo-item', root).forEach(bindTodo);
  return changed;
}

/* =========================================================
   撤销 / 重做：自建快照栈
   浏览器的原生撤销栈记不住 DOM 结构性操作（插表格、删块、拖列宽、
   插入图片等），所以这里按「文档快照」自己接管 Ctrl+Z。
   ========================================================= */
const UndoStack = {
  frames: [], idx: -1, limit: 40, maxBytes: 4 * 1024 * 1024,
  locked: false, timer: null,

  reset(html) {
    this.frames = [{ html: html || '', caret: 0 }];
    this.idx = 0;
  },
  snap(force) {
    if (this.locked) return;
    const ed = editor();
    if (!ed) return;
    const html = ed.innerHTML;
    const cur = this.frames[this.idx];
    if (!force && cur && cur.html === html) return;
    // 截断 redo 分支
    if (this.idx < this.frames.length - 1) this.frames = this.frames.slice(0, this.idx + 1);
    this.frames.push({ html, caret: getCaretOffset() });
    // 控制总内存
    let total = this.frames.reduce((s, f) => s + f.html.length, 0);
    while (this.frames.length > this.limit || (total > this.maxBytes && this.frames.length > 2)) {
      total -= this.frames[0].html.length;
      this.frames.shift();
    }
    this.idx = this.frames.length - 1;
  },
  snapSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.snap(), 500);
  },
  undo() {
    if (this.idx <= 0) return false;
    this.idx--;
    this.apply();
    return true;
  },
  redo() {
    if (this.idx >= this.frames.length - 1) return false;
    this.idx++;
    this.apply();
    return true;
  },
  apply() {
    const f = this.frames[this.idx];
    if (!f) return;
    this.locked = true;
    const ed = editor();
    // 交互优化：撤销/重做保持滚动位置，避免整页重建后视口跳动
    const wrap = $('#docWrap');
    const keepScroll = wrap ? wrap.scrollTop : 0;
    ed.innerHTML = f.html;
    initAllBlocks(ed);
    buildOutlineSoon();
    markDirty();
    // 尽量把光标放回原处
    try { setCaretOffset(f.caret || 0); } catch (e) { }
    if (wrap) wrap.scrollTop = keepScroll;
    setTimeout(() => { this.locked = false; }, 30);
  }
};
function getCaretOffset() {
  const sel = getSelection();
  if (!sel.rangeCount) return 0;
  const r = sel.getRangeAt(0);
  if (!editor().contains(r.startContainer)) return 0;
  const pre = document.createRange();
  pre.selectNodeContents(editor());
  try { pre.setEnd(r.startContainer, r.startOffset); } catch (e) { return 0; }
  return pre.toString().length;
}
function setCaretOffset(offset) {
  const ed = editor();
  const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT, null);
  let acc = 0, node;
  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length;
    if (acc + len >= offset) {
      const r = document.createRange();
      r.setStart(node, Math.max(0, offset - acc));
      r.collapse(true);
      const s = getSelection();
      s.removeAllRanges(); s.addRange(r);
      return;
    }
    acc += len;
  }
  const last = ed.lastElementChild;
  if (last) placeCaretAtEnd(last);
}

/* 正文宽度：standard / wide / xwide / full */
function applyPageWidth() {
  const v = state?.settings?.pageWidth || 'standard';
  document.documentElement.dataset.pagewidth = v;
}
/* 全局正文字号：通过 CSS 变量 --doc-fs 让正文与标题按比例缩放。
   可选范围 9–24，默认 16；旧版本存的是 small/standard/large/xlarge，这里做一次映射兼容。 */
const DOC_FONT_MIN = 8, DOC_FONT_MAX = 72, DOC_FONT_DEFAULT = 16;
const DOC_FONT_ALIAS = { small: 14, standard: 16, large: 17, xlarge: 19 };
function docFontPx(v) {
  if (v === null || v === undefined || v === '') return DOC_FONT_DEFAULT;
  if (typeof v === 'number') return clamp(v, DOC_FONT_MIN, DOC_FONT_MAX);
  const s = String(v).trim();
  if (DOC_FONT_ALIAS[s] != null) return DOC_FONT_ALIAS[s];
  const n = parseFloat(s);
  return isFinite(n) ? clamp(n, DOC_FONT_MIN, DOC_FONT_MAX) : DOC_FONT_DEFAULT;
}
function applyDocFontSize() {
  const px = docFontPx(state && state.settings ? state.settings.docFontSize : null);
  document.documentElement.style.setProperty('--doc-fs', px + 'px');
}
/* 勾选后的样式：删除线 / 仅变灰 / 不变 */
function applyTodoStyle() {
  const v = state?.settings?.todoDoneStyle || 'strike';
  document.documentElement.dataset.todostyle = v;
}

/* =========================================================
   斜杠插入面板
   ========================================================= */
const slashEl = () => $('#slash');
let slashState = { open: false, start: null, query: '', index: 0 };

function slashChips() {
  const ids = (state.recentBlocks || [])
    .filter(id => CMD[id] && !CMD[id].hidden)
    .slice(0, 4);
  return ids.map(id => `<div class="chip" data-cmd="${id}"><span class="chip-ic">${ICONS[CMD[id].icon] || ''}</span>${CMD[id].name}</div>`).join('');
}
function iconCell(id, tip, inner) {
  return `<div class="icon-cell" data-cmd="${id}" data-tip="${esc(tip || CMD[id]?.name || '')}">${inner}</div>`;
}
function textCell(id, label) {
  return `<div class="fmt-cell" data-cmd="${id}" data-tip="${esc(CMD[id]?.name || label)}">${label}</div>`;
}
const slashDiv = () => '<div class="slash-div"></div>';
const slashGroup = t => `<div class="slash-label">${t}</div>`;
function slashIcon(id) {
  const c = CMD[id];
  return (c && ICONS[c.icon]) || ICONS.text || '';
}
function gitem(id, label, arrow) {
  return `<div class="gitem" data-cmd="${id}"><div class="gicon">${slashIcon(id)}</div>
    <div class="gtext">${label}${arrow ? '<span class="arrow">›</span>' : ''}</div></div>`;
}
function litem(id, desc, key) {
  const c = CMD[id];
  return `<div class="litem" data-cmd="${id}"><div class="licon">${slashIcon(id)}</div>
    <div class="ltext"><div class="lt">${c.name}</div>${desc ? `<div class="ld">${desc}</div>` : ''}</div>
    ${key ? `<div class="lk">${key}</div>` : ''}</div>`;
}

function renderSlash(query = '') {
  const q = query.trim().toLowerCase();
  let html = '<div class="slash-scroll">';

  if (q) {
    const hits = Object.entries(CMD).filter(([id, c]) =>
      !c.hidden && (c.name.toLowerCase().includes(q) || (c.kw || '').toLowerCase().includes(q) || id.includes(q)));
    html += hits.length
      ? hits.map(([id, c]) => litem(id, c.kw.split(' ')[0] && '', '')).join('')
      : `<div class="slash-empty">没有匹配「${esc(q)}」的内容</div>`;
  } else {
    // 最近使用（带图标的 chip）+ 右侧数量
    const recent = slashChips();
    const recentN = (recent.match(/data-cmd=/g) || []).length;
    if (recentN) {
      html += `<div class="slash-head">最近使用<span class="slash-count">${recentN}</span></div>`;
      html += `<div class="chips">${recent}</div>`;
      html += slashDiv();
    }
    // 文本格式：第一行 正文~H6，第二行 5 个图标按钮
    html += slashGroup('文本格式');
    html += `<div class="fmt-row">
      ${textCell('p', '正文')}
      ${textCell('h1', 'H1')}
      ${textCell('h2', 'H2')}
      ${textCell('h3', 'H3')}
      ${textCell('h4', 'H4')}
      ${textCell('h5', 'H5')}
      ${textCell('h6', 'H6')}
    </div>`;
    html += `<div class="icon-row icon-row-5">
      ${iconCell('ul', '无序列表', ICONS.ul)}
      ${iconCell('ol', '有序列表', ICONS.ol)}
      ${iconCell('todo', '待办事项', ICONS.todo)}
      ${iconCell('link', '链接', ICONS.link)}
      ${iconCell('code', '代码块', ICONS.code)}
    </div>`;
    html += slashDiv();
    // 基础：两列网格，「引用日程」改为「提及」（工具栏 @ 的能力）
    html += slashGroup('基础') + `<div class="grid2">
      ${gitem('image', '图片')}
      ${gitem('table', '表格')}
      ${gitem('file', '附件')}
      ${gitem('status', '状态')}
      ${gitem('icon', '图标')}
      ${gitem('priority', '优先级')}
      ${gitem('mention', '提及')}
      ${gitem('canvas', '画板')}
    </div>`;
    html += slashDiv();
    // 智能专区默认关闭，在「设置」里打开后才出现在面板
    if (state.settings && state.settings.aiPanel) {
      html += slashGroup('智能专区') + litem('ai', '把文本变成表格、代码块等', '') + slashDiv();
    }
    html += slashGroup('数据表') +
      litem('database', '字段分类型，支持筛选、排序、看板视图', '/db');
    html += slashGroup('日期与人员') +
      litem('date', '插入日期 / 提醒，自动打开日历', '/rq') +
      litem('person', '插入人员，正文输入 @ 也可唤起', '@');
    html += slashDiv();
    // 更多：两列紧凑网格（画板已移到「基础」分组）
    html += slashGroup('更多') + `<div class="grid2 grid2-more">
      ${gitem('columns', '分栏', true)}
      ${gitem('fold', '折叠块')}
      ${gitem('quote', '引用')}
      ${gitem('callout', '提示块')}
      ${gitem('divider', '分割线')}
    </div>`;
  }
  html += '</div>';
  slashEl().innerHTML = html;
  slashState.index = -1;
  bindSlashItems();
  // 有搜索词时默认选中第一条，回车即可插入
  if (q) {
    const first = slashEl().querySelector('[data-cmd]');
    if (first) { first.classList.add('on'); slashState.index = 0; }
  }
}

function bindSlashItems() {
  $$('[data-cmd]', slashEl()).forEach(el => {
    el.addEventListener('mousedown', e => { e.preventDefault(); });
    el.addEventListener('click', () => runCommand(el.dataset.cmd));
    el.addEventListener('mouseenter', () => {
      $$('[data-cmd]', slashEl()).forEach(x => x.classList.remove('on'));
      el.classList.add('on');
      slashState.index = $$('[data-cmd]', slashEl()).indexOf(el);
    });
  });
}

/* 刚输入的顿号/反斜杠是否应触发组件面板：只有"行首空位置"才触发。
   触发时把那个字符就地换成 "/"，让面板的查询词解析保持一致。 */
function slashFromTypedChar() {
  const sel = getSelection();
  if (!sel || !sel.rangeCount) return false;
  const r = sel.getRangeAt(0);
  if (!r.collapsed) return false;
  const node = r.startContainer;
  if (!node || node.nodeType !== 3) return false;
  const off = r.startOffset;
  if (off <= 0) return false;
  const val = node.nodeValue || '';
  const typed = val[off - 1];
  if (typed !== '、' && typed !== '\\') return false;
  const before = val.slice(0, off - 1);
  if (before.replace(/[\u00a0\s]/g, '').trim()) return false;   // 句中：当普通标点
  node.nodeValue = before + '/' + val.slice(off);
  const nr = document.createRange();
  nr.setStart(node, off);
  nr.collapse(true);
  sel.removeAllRanges(); sel.addRange(nr);
  return true;
}
/* 在光标处插入一个 "/"（表格单元格里 execCommand 不可靠，直接用 Range） */
function insertSlashChar() {
  const sel = getSelection();
  if (!sel || !sel.rangeCount) return;
  const r = sel.getRangeAt(0);
  r.deleteContents();
  const tn = document.createTextNode('/');
  r.insertNode(tn);
  const nr = document.createRange();
  nr.setStart(tn, 1); nr.collapse(true);
  sel.removeAllRanges(); sel.addRange(nr);
}
function openSlash(opts = {}) {
  // 工具栏 / 块菜单打开面板时，先补一个真实的 "/" 到正文，
  // 后续输入关键字才能被反查解析（否则面板一输入就自动关闭）。
  if (opts.insertSlash) insertSlashChar();
  // 面板打开后输入框会抢走焦点；先把光标位置存下来，
  // 供「人员/日期」等需要插入控件的面板还原使用。
  rememberSelection();
  slashState.open = true;
  slashState.start = 'typed';
  slashState.query = '';
  renderSlash('');
  positionSlash();
  slashEl().classList.add('show');
}
function closeSlash() {
  slashState.open = false;
  slashState.start = null;
  slashState.index = -1;
  slashEl().classList.remove('show');
}
/* 从当前行文本里反查 “/” 后面的查询词，避免依赖已保存的选区 */
function slashQueryText() {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!r.collapsed) return null;
  const host = lineBlock() || currentBlock();
  if (!host) return null;
  const pre = r.cloneRange();
  try {
    pre.selectNodeContents(host);
    pre.setEnd(r.endContainer, r.endOffset);
  } catch (e) { return null; }
  const t = pre.toString();
  const i = t.lastIndexOf('/');
  if (i < 0) return null;
  const q = t.slice(i + 1);
  if (q.length > 24 || /[\s\u00a0]/.test(q)) return null;
  return q;
}
function positionSlash() {
  const el = slashEl();
  el.classList.add('show');
  el.style.maxHeight = '';
  const r = caretRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  const pad = 12, gap = 8;
  const below = innerHeight - r.bottom - pad - gap;
  const above = r.top - pad - gap;
  // 面板在笔记底部呼出时展示过少：下方不够放「足够高的一屏」且上方更宽裕就整体向上翻
  // 交互优化：面板整体限高 380px（紧凑列表 + 内部滚动），不再一次铺开全部分组盖住正文
  const want = Math.min(h, 340);
  let top, cap;
  if (below >= Math.min(want, 300) || below >= above) {
    top = r.bottom + gap;
    cap = Math.min(380, Math.max(160, below));
  } else {
    cap = Math.min(380, Math.max(160, above));
    top = Math.max(pad, r.top - gap - cap);   // 贴着光标上方展开，尽量多露内容
  }
  el.style.maxHeight = cap + 'px';
  let left = r.left;
  if (left + w > innerWidth - pad) left = innerWidth - w - pad;
  left = Math.max(pad, left);
  top = clamp(top, pad, Math.max(pad, innerHeight - cap - pad));
  el.style.left = left + 'px';
  el.style.top = top + 'px';
}

function runCommand(id) {
  const cmd = CMD[id];
  if (!cmd) return;
  const delLen = (slashState.query || '').length + 1;  // “/” + 查询词
  closeSlash();
  // 记录到最近使用
  if (['fold', 'table', 'mindmap', 'whiteboard', 'flowchart', 'database', 'code'].includes(id)) {
    state.recentBlocks = [id, ...(state.recentBlocks || []).filter(x => x !== id)].slice(0, 6);
  }
  // 关键：不要无条件 focus 编辑器，否则表格单元格里的选区会被清掉
  if (!editor().contains(document.activeElement)) editor().focus();
  // 逐字删除已输入的 “/query”（跨文本节点也可靠）
  for (let i = 0; i < delLen; i++) {
    try { document.execCommand('delete', false); } catch (e) { break; }
  }
  cmd.run();
  markDirty();
}

/* 面板打开时的输入/键盘接管 */
function handleSlashInput() {
  if (!slashState.open) return;
  const q = slashQueryText();
  if (q === null) { closeSlash(); return; }
  slashState.query = q;
  renderSlash(q);
  positionSlash();
}
function slashKeydown(e) {
  if (!slashState.open) return false;
  const items = $$('[data-cmd]', slashEl());
  if (!items.length) {
    if (e.key === 'Escape') { closeSlash(); return true; }
    return false;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (slashState.index < 0) {
      slashState.index = e.key === 'ArrowDown' ? 0 : items.length - 1;
    } else {
      slashState.index = (slashState.index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    }
    items.forEach(x => x.classList.remove('on'));
    items[slashState.index].classList.add('on');
    items[slashState.index].scrollIntoView({ block: 'nearest' });
    return true;
  }
  if (e.key === 'Enter' || e.key === 'Tab') {
    if (slashState.index < 0) { closeSlash(); return false; }
    e.preventDefault();
    runCommand(items[slashState.index].dataset.cmd);
    return true;
  }
  if (e.key === 'Escape') { e.preventDefault(); closeSlash(); return true; }
  return false;
}

/* =========================================================
   浮动格式工具条
   ========================================================= */
const bubble = () => $('#bubble');
/* 通用下拉菜单：锚点按钮 + 选项数组 */
function openDrop(anchor, items, opts = {}) {
  $$('.b-drop-menu').forEach(m => m.remove());
  const menu = document.createElement('div');
  menu.className = 'b-drop-menu';
  menu.innerHTML = items.map((it, i) => it.sep
    ? '<div class="dm-sep"></div>'
    : `<div class="dm-item${it.on ? ' on' : ''}" data-i="${i}">${it.icon ? it.icon : ''}<span>${esc(it.label)}</span>${it.key ? `<span class="dm-k">${esc(it.key)}</span>` : ''}</div>`
  ).join('');
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - mw - 8)) + 'px';
  menu.style.top = (r.bottom + 6 + mh > innerHeight - 8 ? r.top - mh - 6 : r.bottom + 6) + 'px';
  menu.addEventListener('mousedown', e => e.preventDefault());
  $$('.dm-item', menu).forEach(el => {
    el.onclick = () => {
      const it = items[+el.dataset.i];
      menu.remove();
      it.onClick?.();
    };
  });
  setTimeout(() => {
    const off = e => {
      if (!menu.contains(e.target) && !anchor.contains(e.target)) {
        menu.remove(); document.removeEventListener('mousedown', off);
      }
    };
    document.addEventListener('mousedown', off);
  }, 0);
  return menu;
}

const BLOCK_LABEL = { p: '正文', h1: '标题1', h2: '标题2', h3: '标题3', h4: '标题4', h5: '标题5', h6: '标题6', blockquote: '引用', li: '列表' };

/* ---------------- 常驻工具栏（文档顶部） ---------------- */
/* 交互优化：常驻格式工具栏默认收起（极简页面），顶栏按钮可切换并记住偏好。
   仅普通文档视图生效；画板/思维笔记的模式工具条、小记/待办等模块工具栏不受影响。 */
function fmtBarOn() { return !!(state.settings && state.settings.fmtBarOn); }
function applyFmtBarVis() {
  const bar = $('#docFmt');
  if (!bar) return;
  const mode = getDoc(activeDocId)?.mode;
  const isCanvas = mode === 'mindnote' || mode === 'board';
  const toolView = ['notes', 'todo', 'schedule', 'contacts'].includes(state.view);
  bar.classList.toggle('fmt-off', !isCanvas && !toolView && !fmtBarOn());
  const btn = $('#btnFmtBar');
  if (btn) {
    btn.classList.toggle('on', fmtBarOn());
    btn.setAttribute('aria-pressed', String(fmtBarOn()));
  }
}
function toggleFmtBar() {
  state.settings = state.settings || {};
  state.settings.fmtBarOn = !fmtBarOn();
  persist();
  applyFmtBarVis();
}
/* 工具栏图标：统一走内联 sprite（24 画布 / 17px / 1.4 线宽 / currentColor） */
const IC = (id, accent) => `<svg class="ic"${accent ? ` style="--accent:${accent}"` : ''} aria-hidden="true"><use href="#i-${id}"/></svg>`;
function bindToolbarOverflow() {
  const bar = $('#docFmt'), row = $('#dfInner');
  const [prev, next] = $$('.fmt-scroll', bar);
  const measure = () => {
    const mode = row.classList.contains('df-mode');
    const room = row.clientWidth;
    const extra = bar.classList.contains('has-overflow') ? 28 : 0;
    const overflow = !mode && room > 0 && row.scrollWidth - room > extra + 1;
    bar.classList.toggle('has-overflow', overflow);
    prev.hidden = !overflow || row.scrollLeft <= 1;
    next.hidden = !overflow || row.scrollLeft + room >= row.scrollWidth - 1;
    // 工具栏收起时宽度为 0，不能据此判定窄屏（否则欢迎页插画会被误隐藏）；回退用主区宽度
    const barW = bar.offsetWidth || ($('#docWrap') ? $('#docWrap').clientWidth : 0);
    $('.doc-inner').classList.toggle('narrow-note', barW < 660);
  };
  [prev, next].forEach((b, i) => {
    b.onmousedown = e => e.preventDefault();
    b.onclick = () => row.scrollBy({left: (i ? 1 : -1) * Math.max(180, row.clientWidth * .72), behavior:'auto'});
  });
  row.addEventListener('scroll', measure, {passive:true});
  if (window.ResizeObserver) new ResizeObserver(measure).observe(bar);
  window.addEventListener('resize', measure);
  new MutationObserver(() => { row.scrollLeft = 0; measure(); }).observe(row, {childList:true});
  measure();
}

function renderDocFmt() {
  const box = $('#dfInner');
  if (!box) return;
  applyFmtBarVis();
  const mode = getDoc(activeDocId)?.mode;
  if (mode === 'mindnote' || mode === 'board') { renderModeFmt(box, mode); return; }
  box.classList.remove('df-mode');
  const s = state.settings || {};
  box.innerHTML = `
    <button data-f="block" class="df-drop df-block" title="段落类型">
      <span id="dfBlockLabel">正文</span>${IC('chev')}
    </button>
    <span class="df-sep"></span>
    <button data-f="size" class="df-size-btn" title="字号：点击设置（支持自定义）">${docFontPx(s.docFontSize)}px</button>
    <span class="df-sep"></span>
    <button data-f="undo" title="撤销 ⌘Z">${IC('undo')}</button>
    <button data-f="redo" title="重做 ⇧⌘Z">${IC('redo')}</button>
    <span class="df-sep"></span>
    <button data-f="bold" title="加粗 ⌘B">${IC('bold')}</button>
    <button data-f="italic" title="斜体 ⌘I">${IC('italic')}</button>
    <button data-f="strikeThrough" title="删除线">${IC('strike')}</button>
    <button data-f="underline" title="下划线 ⌘U">${IC('underline')}</button>
    <span class="df-sep"></span>
    <span class="df-split">
      <button data-f="color-apply" class="df-color df-main" title="应用当前文字颜色">${IC('color', s.lastTextColor || '#E5484D')}</button>
      <button data-f="color" class="df-caret" title="更多颜色">${IC('chev')}</button>
    </span>
    <span class="df-split">
      <button data-f="highlight-apply" class="df-color df-main" title="应用当前高亮色">${IC('highlight', s.lastHighlight || '#FFC60A')}</button>
      <button data-f="highlight" class="df-caret" title="更多颜色">${IC('chev')}</button>
    </span>
    <span class="df-split">
      <button data-f="cellcolor-apply" class="df-color df-main" title="应用当前单元格底色">${IC('bucket', s.lastCellBg || '#eaf2ff')}</button>
      <button data-f="cellcolor" class="df-caret" title="更多单元格底色">${IC('chev')}</button>
    </span>
    <span class="df-sep"></span>
    <button data-f="align" class="df-drop" title="对齐">${IC('align')}${IC('chev')}</button>
    <button data-f="list" class="df-drop" title="列表">${IC('ul')}${IC('chev')}</button>
    <button data-f="todo" title="任务列表">${IC('task')}</button>
    <button data-f="indent" title="缩进">${IC('indent')}</button>
    <span class="df-sep"></span>
    <button data-f="link" title="插入链接">${IC('link')}</button>
    <button data-f="wiki" title="提及：本文档目录 / 其他文档 / 标题锚点">${IC('at')}</button>
    <button data-f="divider" title="分割线">${IC('divider')}</button>
    <button data-f="code" title="行内代码">${IC('code')}</button>
    <span class="df-sep"></span>
    <button data-f="image" title="插入图片">${IC('image')}</button>
    <button data-f="table" title="插入表格">${IC('table')}</button>
    <button data-f="attach" title="插入附件">${IC('paperclip')}</button>`;
  $$('button', box).forEach(b => {
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => docFmtAction(b.dataset.f, b));
  });
}

/* ---------------- 画布 / 思维笔记：与笔记同位置的模式工具条 ----------------
   iframe 自带顶栏在嵌入态隐藏，功能按钮统一提到常驻工具栏那一行，
   通过 iframe 内的 API / 原生按钮代理执行，避免两套按钮与提示重复。 */
function modeFrame(mode) {
  const sel = mode === 'mindnote' ? '#mindnote iframe.mn-frame' : '#boardDoc iframe.board-frame';
  const f = document.querySelector(sel);
  try { return f && f.contentWindow ? f.contentWindow : null; } catch (e) { return null; }
}
function modeClick(mode, sel) {
  const w = modeFrame(mode);
  if (!w) return;
  try {
    const b = w.document && w.document.querySelector(sel);
    if (b && !b.disabled) b.click();
  } catch (e) { /* iframe 尚未就绪 */ }
}
function syncModeSeg(mode, box) {
  const w = modeFrame(mode);
  let cur = '';
  try { cur = (w && w.document && w.document.querySelector('.seg-btn.is-on') || {}).dataset?.view || ''; } catch (e) { }
  if(mode==='mindnote')box.dataset.presentation=cur;
  $$('.df-mode-seg [data-view]', box).forEach(b => {
    b.classList.toggle('on',b.dataset.view===cur);
    b.setAttribute('aria-pressed',String(b.dataset.view===cur));
  });
}
/* 全屏 / 退出全屏图标（内联，避免为一个按钮新增 sprite） */
const FULL_IC = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const SHRINK_IC = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
let modeMenuDocBound = false, fullEscBound = false;
function bindFullEsc() {
  if (fullEscBound) return;
  fullEscBound = true;
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const wrap = $('#docWrap');
    if (!wrap || !wrap.classList.contains('mode-full')) return;
    if (document.querySelector('#modalMask.show')) return;   // 弹窗自己处理 Esc
    toggleModeFull(false);
  });
}
function closeModeExportMenu() {
  const box = $('#dfInner');
  if (box) $$('.df-export-menu', box).forEach(m => { m.hidden = true; });
}
function bindModeMenuOutside() {
  if (modeMenuDocBound) return;
  modeMenuDocBound = true;
  document.addEventListener('pointerdown', e => {
    if (e.target.closest('.df-export-wrap')) return;
    closeModeExportMenu();
  }, true);
}
function boardExport(kind) {
  const w = modeFrame('board');
  try {
    if (w && w.CloudBoard) {
      if (kind === 'png2' || kind === 'png1') { if (typeof w.exportPNG === 'function') w.exportPNG(); else toast('当前画板暂不支持导出 PNG'); }
      else if (kind === 'svg') { toast('当前画板不支持导出 SVG，可导出 PNG 图片'); }
      else if (kind === 'jsonout') { if (typeof w.exportJSON === 'function') w.exportJSON(); }
      else if (kind === 'jsonin') { const ji = w.document.querySelector('#jsonInput'); if (ji) { ji.value = ''; ji.click(); } }
      else if (kind === 'save') {
        const doc = getDoc(activeDocId);
        try { if (doc && doc.mode === 'board') { readStudio(doc); persist(); } } catch (e) { }
        toast('画板已保存到本地');
      }
      return;
    }
    toast('画板尚未就绪');
  } catch (e) { toast('导出失败：' + (e.message || e)); }
}
/* 应用内全屏：把整个内容区（含工具条）铺满窗口，再点一次或 Esc 退出 */
function toggleModeFull(force) {
  const wrap = $('#docWrap');
  if (!wrap) return;
  const on = force === undefined ? !wrap.classList.contains('mode-full') : !!force;
  wrap.classList.toggle('mode-full', on);
  const b = $('#dfInner [data-mode-full]');
  if (b) {
    b.classList.toggle('on', on);
    b.innerHTML = on ? SHRINK_IC : FULL_IC;
    b.title = on ? '退出全屏（Esc）' : '全屏';
  }
  // 尺寸变化后让画板 / 思维笔记重新适配
  setTimeout(() => {
    const mode = getDoc(activeDocId)?.mode;
    if (mode === 'board') {
      const w = modeFrame('board');
      try {
        if (w && w.CloudBoard && w.CloudBoard.fitView) w.CloudBoard.fitView();
      } catch (e) { }
    }
  }, 80);
}
function renderModeFmt(box, mode) {
  box.classList.add('df-mode');
  bindModeMenuOutside();
  bindFullEsc();
  const btn = (mf, label, title, extra = '') =>
    `<button class="df-mode-btn wide" data-mf="${mf}" ${extra} title="${esc(title)}">${label}</button>`;
  // 所有浮动控件只代理当前编辑器，不改变普通笔记的工具栏。
  const pictogram=path=>'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+path+'"/></svg>';
  const views=[
    ['outline','大纲笔记','M4 5h1M4 12h1M4 19h1M9 5h11M9 12h11M9 19h11'],
    ['split','分屏','M3 4H21V20H3ZM11 4V20M6 8H8M6 12H8M6 16H8M14 12H16V9H18M16 12V15H18'],
    ['map','思维导图','M11 4H9Q6 4 6 7V17Q6 20 9 20H11M3 12H11M14 4H21M14 12H21M14 20H21'],
  ];
  let html='<div class="studio-history">'+btn('click',IC('undo'),'撤销','data-sel="#btnUndo" aria-label="撤销"')+
    btn('click',IC('redo'),'重做','data-sel="#btnRedo" aria-label="重做"')+'</div>';
  if(mode==='mindnote')html+='<div class="df-mode-seg">'+views.map(([v,t,d])=>
    '<button class="df-mode-seg-btn" data-mf="view" data-view="'+v+'" title="'+t+'" aria-label="'+t+'">'+pictogram(d)+'</button>').join('')+'</div>';
  html+='<span class="df-mode-grow"></span><button type="button" class="df-save-state" id="dfSaveState" data-mf="save" title="立即保存 ⌘S" aria-live="polite"><span class="dot"></span><span class="txt">已保存</span></button>'+btn('studio',studioIcon+'<span>模板库</span>','从模板新建','aria-label="从模板新建"');
  if (mode === 'mindnote') {
    html+='<div class="df-export-wrap"><button class="df-mode-btn df-export" data-mf="export" title="导出笔记">导出'+IC('chev')+'</button>'+
      '<div class="df-export-menu" hidden><button data-mnfile="md">Markdown 文档</button><button data-mnfile="json">JSON 备份</button><button data-mnfile="copy">复制 Markdown</button></div></div>';
  } else {
    const mi = (kind, ic, label, key) =>
      `<button data-exp="${kind}"><span class="df-mi-ic">${ic}</span><span class="df-mi-t">${label}</span>${key ? `<em>${key}</em>` : ''}</button>`;
    const expMenu = `${mi('png2', '↓', '导出 PNG 图片', '.png')}
        ${mi('jsonout', '↓', '导出 JSON 备份', '.json')}
        ${mi('jsonin', '↑', '导入 JSON', '.json')}
        <div class="df-mi-sep"></div>
        ${mi('save', '✓', '保存到本地', '⌘S')}`;
    html += `<div class="df-export-wrap">
      <button class="df-mode-btn df-export" data-mf="export" title="导出 / 导入"><span>导出</span>${IC('chev')}</button>
      <div class="df-export-menu" hidden>
        ${expMenu}
      </div>
    </div>`;
  }
  html += btn('full', FULL_IC, '全屏', 'data-mode-full');
  box.innerHTML = html;
  $$('button', box).forEach(b => {
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => {
      const mf = b.dataset.mf;
      if (mf==='save') {
        if (mode==='board') {
          try { const doc=getDoc(activeDocId); if(doc) readStudio(doc); } catch (e) { }
        }
        saveNow();
      } else if (mf==='studio') {
        if (mode==='board') {
          try { const fb=modeFrame('board')?.CloudBoard; if(fb && fb.openTemplates){ fb.openTemplates(); return; } } catch (e) { }
        }
        studioTemplates(getDoc(activeDocId)?.folderId,mode==='board'?'board':'mind');
      }
      else if (mf === 'view') {
        const w = modeFrame(mode);
        try { if (w && w.MindNote && w.MindNote.setView) w.MindNote.setView(b.dataset.view); } catch (e) { }
        syncModeSeg(mode, box);
      } else if (mf === 'export') {
        const menu = $('.df-export-menu', box);
        if (menu) menu.hidden = !menu.hidden;
      } else if (mf === 'full') {
        toggleModeFull();
      } else if (mf === 'click') {
        modeClick(mode, b.dataset.sel);
        if (b.dataset.sel === '#btnMore') syncModeSeg(mode, box);
      } else if(b.dataset.mnfile){
        modeFrame('mindnote')?.MindNote?.exportFile(b.dataset.mnfile);
        closeModeExportMenu();
      } else if (b.dataset.exp) {
        boardExport(b.dataset.exp);
        closeModeExportMenu();
      }
    });
  });
  syncModeSeg(mode, box);
  syncDfSaveState();
  modeFrame(mode)?.syncUndoState?.();
}
function docFmtAction(kind, btn) {
  if (kind === 'insert') { openSlash({ insertSlash: true }); return; }
  if (kind === 'todo') { makeTodo(); return; }
  if (kind === 'quote') { formatBlock('blockquote'); return; }
  if (kind === 'divider') { insertBlock(document.createElement('hr')); return; }
  if (kind === 'wiki') { openWikiPicker(); return; }
  // 原来藏在「更多」里的三项，现在直接放到工具栏
  if (kind === 'code') { wrapInlineCode(); return; }
  if (kind === 'link') { insertLink(); return; }
  if (kind === 'cellcolor' || kind === 'cellcolor-apply') {
    // 选中整行/整列时，对全部选中单元格填色；否则只填光标所在单元格
    const selCells = activeTblBlk ? $$('td.tbl-sel, th.tbl-sel', activeTblBlk) : [];
    const cell = caretCell();
    const targets = selCells.length ? selCells : (cell ? [cell] : []);
    if (!targets.length) { toast('请先选中表格行/列，或把光标放到单元格里'); return; }
    const apply = c => {
      targets.forEach(x => applyBg(x, c));
      markDirty();
    };
    if (kind === 'cellcolor-apply') {
      // 主按钮：直接复用上次颜色（与文字色 / 高亮色交互一致）
      const c = (state.settings && state.settings.lastCellBg) || '#eaf2ff';
      apply(c);
      return;
    }
    openColorPanel(btn, {
      title: selCells.length ? '整行/整列底色' : '单元格底色', cmd: '',
      apply,
      recentKey: 'recentCellBg'
    });
    return;
  }
  if (kind === 'size') { openSizeMenu(btn); return; }
  if (kind === 'indent') { document.execCommand('indent'); markDirty(); return; }
  if (kind === 'image') { pickImage(); return; }
  if (kind === 'table') { insertBlock(blockTable(3, 3), { replace: true }); return; }
  if (kind === 'attach') { pickFile(); return; }
  if (kind === 'priority') { openPriorityMenu(btn); return; }
  bubbleAction(kind, btn);
}
function updateDocFmtState() {
  const box = $('#dfInner');
  if (!box) return;
  const lbl = $('#dfBlockLabel', box);
  if (lbl) lbl.textContent = BLOCK_LABEL[currentBlockTag()] || '正文';
  ['bold', 'italic', 'underline', 'strikeThrough'].forEach(k => {
    const b = $(`[data-f="${k}"]`, box);
    if (!b) return;
    try { b.classList.toggle('on', document.queryCommandState(k)); } catch (e) { }
  });
}

function renderBubble() {
  // BT-3.2 选区浮动工具条：32/40 栅格 · 16px 图标统一 1.7 描边 · 12px 箭头 · 单一 1×16 分隔线
  // 顺序：Aa 正文▾ 列表▾ 对齐▾ | B S I U 链接 </> A▾ 高亮▾（已移除首个清除格式小笔）
  const s = state.settings || {};
  const hexOk = (c, fb) => /^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : fb;
  const textC = hexOk(s.lastTextColor, '#D93E31');
  const hiC = hexOk(s.lastHighlight, '#FFC60A');
  const hiIcon = c => `<svg class="ic b-hi" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.8 20.2l4.2-1 10.4-10.4-3.2-3.2L4.8 16z"/><path d="M14.6 5.4l3.2 3.2"/><path d="M3.8 20.2l4-.9.9-4z" fill="${c}" stroke="none"/></svg>`;
  const BCARET = '<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 4.3L6 7.7l3.4-3.4"/></svg>';
  const BICO = {
    list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5.8h11M9 12h11M9 18.2h11"/><circle cx="4.6" cy="5.8" r="1.4" fill="currentColor" stroke="none"/><circle cx="4.6" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="4.6" cy="18.2" r="1.4" fill="currentColor" stroke="none"/></svg>',
    align: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.4h16M4 10h10M4 14.6h16M4 19.2h10"/></svg>',
    link: ICONS.link,
    code: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 5.5L3 12l5.2 6.5M15.8 5.5l5.2 6.5-5.2 6.5"/></svg>'
  };
  const bub = bubble();
  bub.setAttribute('role', 'toolbar');
  bub.setAttribute('aria-label', '文本格式工具条');
  bub.innerHTML = `
    <button data-b="size" title="字号" aria-label="字号"><span class="b-aa">Aa</span></button>
    <button data-b="block" class="b-drop b-block" title="段落类型" aria-label="段落类型"><span class="b-block-label" id="bBlockLabel">正文</span>${BCARET}</button>
    <button data-b="list" class="b-drop" title="列表" aria-label="列表">${BICO.list}${BCARET}</button>
    <button data-b="align" class="b-drop" title="对齐" aria-label="对齐">${BICO.align}${BCARET}</button>
    <span class="bsep" aria-hidden="true"></span>
    <button data-b="bold" title="加粗 ⌘B" aria-label="加粗"><b>B</b></button>
    <button data-b="strikeThrough" title="删除线" aria-label="删除线"><s>S</s></button>
    <button data-b="italic" title="斜体 ⌘I" aria-label="斜体"><i>I</i></button>
    <button data-b="underline" title="下划线 ⌘U" aria-label="下划线"><u>U</u></button>
    <button data-b="link" title="插入链接" aria-label="插入链接">${BICO.link}</button>
    <button data-b="code" title="行内代码" aria-label="行内代码">${BICO.code}</button>
    <span class="b-split">
      <button data-b="color-apply" class="b-main" title="应用当前文字颜色" aria-label="应用当前文字颜色"><span class="b-color-a" style="color:${textC}">A</span></button>
      <button data-b="color" class="b-caret" title="更多文字颜色" aria-label="更多文字颜色">${BCARET}</button>
    </span>
    <span class="b-split">
      <button data-b="highlight-apply" class="b-main" title="应用当前高亮色" aria-label="应用当前高亮色">${hiIcon(hiC)}</button>
      <button data-b="highlight" class="b-caret" title="更多高亮颜色" aria-label="更多高亮颜色">${BCARET}</button>
    </span>`;
  $$('button', bub).forEach(b => {
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => bubbleAction(b.dataset.b, b));
  });
}
const TEXT_COLORS = ['#1f2329', '#8f959e', '#f54a45', '#ff8800', '#00b96b', '#3370ff', '#b06bff', '#ffffff', ''];
const P_HUES = ['#f54a45', '#ff8800', '#ffc60a', '#00b96b', '#00c2b3', '#3370ff', '#6b5cff', '#b06bff', '#ff4fa3'];
const P_GRAYS = ['#000000', '#262626', '#595959', '#8c8c8c', '#bfbfbf', '#d9d9d9', '#f0f0f0', '#ffffff'];
function mixHex(hex, t, toDark) {
  const n = parseInt(hex.slice(1), 16);
  const tr = toDark ? 0 : 255;
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(v + (tr - v) * t));
  return '#' + ((1 << 24) + (ch[0] << 16) + (ch[1] << 8) + ch[2]).toString(16).slice(1);
}
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}
/* 记住最近用过的颜色（文字/高亮各一份），面板顶部可一键再用 */
function rememberColor(key, c) {
  if (!c) return;
  if (!state.settings) state.settings = {};
  const arr = (state.settings[key] || []).filter(x => x !== c);
  arr.unshift(c);
  state.settings[key] = arr.slice(0, 8);
  if (key === 'recentTextColors') state.settings.lastTextColor = c;
  if (key === 'recentHighlightColors') state.settings.lastHighlight = c;
  if (key === 'recentCellBg') state.settings.lastCellBg = c;
  updateColorBars();
  persist();
}
function updateColorBars() {
  const t = (state.settings && state.settings.lastTextColor) || '#f54a45';
  const h = (state.settings && state.settings.lastHighlight) || '#ffe58f';
  const cb = (state.settings && state.settings.lastCellBg) || '#eaf2ff';
  $$('#dfInner [data-f="color-apply"] .cbar').forEach(el => { el.style.background = t; });
  $$('#dfInner [data-f="highlight-apply"] .cbar').forEach(el => { el.style.background = h; });
  $$('#dfInner [data-f="cellcolor-apply"] .cbar').forEach(el => { el.style.background = cb; });
  // 浮动工具栏的颜色图标与顶部保持一致（色条走 --accent，主按钮与箭头分离）
  const bc = $('#bubble [data-b="color-apply"] .ic'); if (bc) bc.style.setProperty('--accent', t);
  const bh = $('#bubble [data-b="highlight-apply"] .ic'); if (bh) bh.style.setProperty('--accent', h);
}
function openColorPanel(anchor, opts) {
  $$('.palette').forEach(p => p.remove());
  let cur = '';
  try { cur = document.queryCommandValue(opts.cmd || 'foreColor') || ''; } catch (e) { }
  const sw = c => `<button class="p-sw" data-c="${c}" style="background:${c}"></button>`;
  const recents = ((state.settings && state.settings[opts.recentKey]) || []).slice(0, 8);
  const p = document.createElement('div');
  p.className = 'palette p-rich';
  p.innerHTML = `<div class="p-title">${esc(opts.title)}</div>
    <button class="p-def" data-c=""><span class="p-defdot"></span>默认</button>
    ${recents.length ? `<div class="p-label">最近使用</div><div class="p-row p-recent">${recents.map(sw).join('')}</div>` : ''}
    <div class="p-row">${P_GRAYS.map(sw).join('')}</div>
    <div class="p-row">${P_HUES.map(sw).join('')}</div>
    <div class="p-row">${P_HUES.map(c => sw(mixHex(c, .42, false))).join('')}</div>
    <div class="p-row">${P_HUES.map(c => sw(mixHex(c, .75, false))).join('')}</div>
    <div class="p-row">${P_HUES.map(c => sw(mixHex(c, .38, true))).join('')}</div>`;
  p.addEventListener('mousedown', e => e.preventDefault());
  document.body.appendChild(p);
  const r = anchor.getBoundingClientRect();
  p.style.left = clamp(r.left - 30, 12, innerWidth - p.offsetWidth - 12) + 'px';
  p.style.top = Math.min(r.bottom + 8, innerHeight - p.offsetHeight - 12) + 'px';
  if (cur) {
    const norm = cur.replace(/\s+/g, ' ').trim();
    $$('.p-sw', p).forEach(b => {
      try { if (hexToRgb(b.dataset.c) === norm) b.classList.add('on'); } catch (e) { }
    });
  }
  $$('[data-c]', p).forEach(b => b.onclick = () => {
    opts.apply(b.dataset.c);
    rememberColor(opts.recentKey, b.dataset.c);
    p.remove();
  });
  setTimeout(() => {
    const off = e => { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('mousedown', off); } };
    document.addEventListener('mousedown', off);
  }, 0);
}
function applyHighlight(color) {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;
  if (!color) {
    const node = sel.getRangeAt(0).commonAncestorContainer;
    const root = node.nodeType === 1 ? node : node.parentNode;
    (root.querySelectorAll ? root.querySelectorAll('span[style*="background"]') : []).forEach(sp => {
      if (sel.containsNode(sp, true)) {
        sp.style.backgroundColor = '';
        if (!sp.getAttribute('style')) sp.replaceWith(...sp.childNodes);
      }
    });
    markDirty();
    return;
  }
  document.execCommand('styleWithCSS', false, true);
  document.execCommand('hiliteColor', false, color);
  markDirty();
}
const FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32];

function applyTextColor(color) {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;
  if (!color) {
    // 恢复默认：把选区里带 color 的 span 去掉颜色
    const node = sel.getRangeAt(0).commonAncestorContainer;
    const root = node.nodeType === 1 ? node : node.parentNode;
    const spans = root.querySelectorAll ? root.querySelectorAll('span[style*="color"]') : [];
    spans.forEach(sp => {
      if (sel.containsNode(sp, true)) {
        sp.style.color = '';
        if (!sp.getAttribute('style')) sp.replaceWith(...sp.childNodes);
      }
    });
    markDirty();
    return;
  }
  document.execCommand('styleWithCSS', false, true);
  document.execCommand('foreColor', false, color);
  markDirty();
}
function applyFontSize(px) {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;
  if (!px) {
    const node = sel.getRangeAt(0).commonAncestorContainer;
    const root = node.nodeType === 1 ? node : node.parentNode;
    (root.querySelectorAll ? root.querySelectorAll('span[style*="font-size"]') : []).forEach(sp => {
      if (sel.containsNode(sp, true)) {
        sp.style.fontSize = '';
        if (!sp.getAttribute('style')) sp.replaceWith(...sp.childNodes);
      }
    });
    markDirty();
    return;
  }
  document.execCommand('styleWithCSS', false, false);
  document.execCommand('fontSize', false, '7');
  $$('font[size="7"]', editor()).forEach(f => {
    const s = document.createElement('span');
    s.style.fontSize = px + 'px';
    s.innerHTML = f.innerHTML;
    f.replaceWith(s);
  });
  document.execCommand('styleWithCSS', false, true);
  markDirty();
}
function openSizeMenu(anchor) {
  $$('.palette').forEach(p => p.remove());
  const p = document.createElement('div');
  p.className = 'palette size-palette';
  p.style.gridTemplateColumns = 'repeat(4,1fr)';
  const cur = docFontPx(state.settings.docFontSize);
  p.innerHTML = `<div class="p-title">字号（px）</div>` +
    FONT_SIZES.map(s => `<button data-size="${s}" style="border:1px solid var(--line-2);background:var(--bg);border-radius:5px;height:28px;font-size:12px;color:var(--text);cursor:pointer">${s}</button>`).join('') +
    `<div class="size-custom"><span>自定义</span><input id="sizeCustom" type="number" min="8" max="72" value="${cur}" title="8–72 px"><button id="sizeCustomOk">应用</button></div>` +
    `<button data-size="0" style="grid-column:1/-1;border:1px solid var(--line-2);background:var(--bg);border-radius:5px;height:26px;font-size:12px;color:var(--text-3);cursor:pointer;margin-top:2px">默认字号</button>`;
  p.addEventListener('mousedown', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
  document.body.appendChild(p);
  const r = anchor.getBoundingClientRect();
  p.style.left = clamp(r.left - 40, 12, innerWidth - p.offsetWidth - 12) + 'px';
  p.style.top = Math.min(r.bottom + 6, innerHeight - p.offsetHeight - 12) + 'px';
  // 字号只作用于选中的文字，不改全局正文字号（无选区时提示先选中）
  const hasSel = (() => {
    const s = getSelection();
    return !!(s && s.rangeCount && !s.isCollapsed && isInEditor(s.anchorNode));
  })();
  const apply = n => {
    if (!hasSel) { toast('请先选中要设置字号的文字'); return; }
    if (n === 0) {
      applyFontSize(0);
      persist();
      toast('已恢复选中文字的默认字号');
      p.remove();
      return;
    }
    if (!n || n < 8 || n > 72) { toast('字号需在 8–72 px 之间'); return; }
    applyFontSize(n);
    persist();
    toast('已将选中文字设为 ' + n + 'px');
    p.remove();
  };
  $$('[data-size]', p).forEach(b => b.onclick = () => apply(+b.dataset.size));
  const inp = $('#sizeCustom', p);
  const ok = $('#sizeCustomOk', p);
  if (ok) ok.onclick = () => apply(parseInt(inp.value, 10));
  if (inp) inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); apply(parseInt(inp.value, 10)); } };
  setTimeout(() => {
    const off = e => { if (!p.contains(e.target) && !anchor.contains(e.target)) { p.remove(); document.removeEventListener('mousedown', off); } };
    document.addEventListener('mousedown', off);
  }, 0);
}
function bubbleAction(kind, btn) {
  const sel = getSelection();
  if (!sel.rangeCount && !['undo', 'redo'].includes(kind)) return;

  if (kind === 'undo') {
    if (!UndoStack.undo()) toast('没有可撤销的操作');
    return;
  }
  if (kind === 'redo') {
    if (!UndoStack.redo()) toast('没有可重做的操作');
    return;
  }

  if (['bold', 'italic', 'underline', 'strikeThrough'].includes(kind)) {
    document.execCommand(kind); markDirty(); updateBubbleState(); return;
  }

  if (kind === 'block') {
    const cur = currentBlockTag();
    openDrop(btn, [
      { label: '正文', on: cur === 'p', onClick: () => { formatBlock('p'); hideBubble(); } },
      { label: '标题 1', key: 'H1', on: cur === 'h1', onClick: () => { formatBlock('h1'); hideBubble(); } },
      { label: '标题 2', key: 'H2', on: cur === 'h2', onClick: () => { formatBlock('h2'); hideBubble(); } },
      { label: '标题 3', key: 'H3', on: cur === 'h3', onClick: () => { formatBlock('h3'); hideBubble(); } },
      { label: '标题 4', key: 'H4', on: cur === 'h4', onClick: () => { formatBlock('h4'); hideBubble(); } },
      { label: '标题 5', key: 'H5', on: cur === 'h5', onClick: () => { formatBlock('h5'); hideBubble(); } },
      { label: '标题 6', key: 'H6', on: cur === 'h6', onClick: () => { formatBlock('h6'); hideBubble(); } }
    ]);
    return;
  }

  if (kind === 'color') { openColorPanel(btn, { title: '文字颜色', cmd: 'foreColor', apply: applyTextColor, recentKey: 'recentTextColors', slot: 'text' }); return; }
  if (kind === 'highlight') { openColorPanel(btn, { title: '背景高亮', cmd: 'backColor', apply: applyHighlight, recentKey: 'recentHighlightColors', slot: 'highlight' }); return; }
  if (kind === 'color-apply') { const c = (state.settings && state.settings.lastTextColor) || '#D93E31'; applyTextColor(c); return; }
  if (kind === 'highlight-apply') { const c = (state.settings && state.settings.lastHighlight) || '#FFC60A'; applyHighlight(c); return; }

  if (kind === 'list') {
    openDrop(btn, [
      { label: '无序列表', icon: ICONS.ul, onClick: () => {
          // 已在有序列表里 → 直接换标签，内容和缩进全部保留
          if (!swapListType('ul')) { document.execCommand('insertUnorderedList'); fixListNesting(); }
          markDirty(); hideBubble();
        } },
      { label: '有序列表', icon: ICONS.ol, onClick: () => {
          if (!swapListType('ol')) { document.execCommand('insertOrderedList'); fixListNesting(); }
          markDirty(); hideBubble();
        } },
      { label: '任务列表', icon: ICONS.todo, onClick: () => { makeTodo(); hideBubble(); } },
      { sep: true },
      { label: '减少缩进', onClick: () => { document.execCommand('outdent'); markDirty(); hideBubble(); } },
      { label: '增加缩进', onClick: () => { document.execCommand('indent'); markDirty(); hideBubble(); } }
    ]);
    return;
  }

  if (kind === 'align') {
    const cur = (() => { try { return document.queryCommandState('justifyCenter') ? 'center' : document.queryCommandState('justifyRight') ? 'right' : 'left'; } catch (e) { return 'left'; } })();
    openDrop(btn, [
      { label: '左对齐', on: cur === 'left', onClick: () => { document.execCommand('justifyLeft'); markDirty(); hideBubble(); } },
      { label: '居中', on: cur === 'center', onClick: () => { document.execCommand('justifyCenter'); markDirty(); hideBubble(); } },
      { label: '右对齐', on: cur === 'right', onClick: () => { document.execCommand('justifyRight'); markDirty(); hideBubble(); } }
    ]);
    return;
  }

  // 「更多」已取消：行内代码 / 链接 / 字号 直接放在工具栏，重复项（分割线、待办、清除格式）不再出现
  if (kind === 'code') { wrapInlineCode(); return; }
  if (kind === 'link') { insertLink(); hideBubble(); return; }
  if (kind === 'size') { openSizeMenu(btn); return; }
  if (kind === 'clear') { document.execCommand('removeFormat'); markDirty(); hideBubble(); }
}

function addBlockAfter(blk, type) {
  const p = emptyP();
  blk.after(p);
  placeCaretAtStart(p);
  if (type === 'p') { markDirty(); return; }
  const map = {
    todo: () => makeTodo(),
    table: () => insertBlock(blockTable(3, 3), { replace: true }),
    code: () => insertBlock(blockCode('javascript'), { replace: true }),
    divider: () => insertBlock(document.createElement('hr'), { replace: true })
  };
  map[type]?.();
  UndoStack.snap(true);
}

function currentBlockTag() {
  try {
    let n = getSelection().anchorNode;
    if (n && n.nodeType === 3) n = n.parentNode;
    if (!n) return 'p';
    const el = n.closest?.('h1,h2,h3,h4,h5,h6,blockquote,p,li,div');
    if (!el) return 'p';
    if (el.tagName === 'LI') return 'li';
    if (el.tagName === 'DIV' && !/^H[1-6]$/.test(el.tagName)) return 'p';
    return el.tagName.toLowerCase();
  } catch (e) { return 'p'; }
}
function wrapInlineCode() {
  const sel = getSelection();
  const text = sel.toString();
  if (!text || !sel.rangeCount) return;
  const code = document.createElement('code');
  code.className = 'inline';
  code.textContent = text;
  sel.getRangeAt(0).deleteContents();
  sel.getRangeAt(0).insertNode(code);
  placeCaretAtEnd(code);
  markDirty(); hideBubble();
}
/* 只选中编辑器正文：避开浏览器默认 Cmd+A 会连侧栏一起选中的行为 */
function selectAllEditor() {
  const ed = editor();
  if (!ed) return;
  const r = document.createRange();
  r.selectNodeContents(ed);
  const s = getSelection();
  s.removeAllRanges(); s.addRange(r);
  ed.classList.add('all-selected');
  updateBubbleState();   // selectionchange 会自动排程浮动工具栏
}
function syncSelectAllClass() {
  const ed = editor();
  if (!ed) return;
  const s = getSelection();
  const r = s && s.rangeCount ? s.getRangeAt(0) : null;
  ed.classList.toggle('all-selected', !!(
    r && !r.collapsed && (r.commonAncestorContainer === ed || (s.anchorNode === ed && s.focusNode === ed))
  ));
}
function updateBubbleState() {
  try {
    $('[data-b="bold"]', bubble())?.classList.toggle('on', document.queryCommandState('bold'));
    $('[data-b="italic"]', bubble())?.classList.toggle('on', document.queryCommandState('italic'));
    $('[data-b="underline"]', bubble())?.classList.toggle('on', document.queryCommandState('underline'));
    $('[data-b="strikeThrough"]', bubble())?.classList.toggle('on', document.queryCommandState('strikeThrough'));
  } catch (e) { }
}
function hideBubble() { bubble().classList.remove('show'); }
/* 鼠标离开浮动工具栏后自动消失（留 150ms 缓冲，避免误触） */
(function bindBubbleLeave() {
  const b = bubble();
  if (!b || b.dataset.leaveBound === '1') return;
  b.dataset.leaveBound = '1';
  b.addEventListener('mouseleave', () => {
    setTimeout(() => {
      if (!b.matches(':hover')) hideBubble();
    }, 150);
  });
})();

function maybeShowBubble() {
  const sel = getSelection();
  if (!sel.rangeCount) return hideBubble();
  if (sel.isCollapsed) return hideBubble();
  if (!isInEditor(sel.anchorNode) || !isInEditor(sel.focusNode)) return hideBubble();
  const blk = currentBlock();
  // 表格单元格（td/th contenteditable=true）里的选区是允许编辑的，不能被表格块的 contenteditable=false 误伤
  const _n0 = sel.anchorNode && (sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode);
  const _inCellEdit = !!(_n0 && _n0.closest && _n0.closest('td[contenteditable="true"], th[contenteditable="true"]'));
  if (blk && blk.closest('[contenteditable="false"]') && !_inCellEdit) return hideBubble();
  const r = sel.getRangeAt(0).getBoundingClientRect();
  if (!r.width && !r.height) return hideBubble();
  bubble().classList.add('show');
  const w = bubble().offsetWidth, h = bubble().offsetHeight;
  let left = r.left + r.width / 2 - w / 2;
  let top = r.top - h - 8;
  left = clamp(left, 12, innerWidth - w - 12);
  if (top < 60) top = r.bottom + 8;
  bubble().style.left = left + 'px';
  bubble().style.top = top + 'px';
  updateBubbleState();
  // 显示当前段落类型（正文 / 标题 N / 引用）
  const lbl = $('#bBlockLabel');
  if (lbl) lbl.textContent = BLOCK_LABEL[currentBlockTag()] || '正文';
}

/* =========================================================
   Markdown 快捷输入
   ========================================================= */
/* 光标是否停在某个块的末尾（用于「向后删除紧邻分割线」的判断） */
function caretAtBlockEnd(blk) {
  if (!blk) return false;
  const sel = getSelection();
  if (!sel.rangeCount) return false;
  const r = sel.getRangeAt(0);
  if (!r.collapsed || !isInEditor(r.endContainer)) return false;
  const post = r.cloneRange();
  try { post.selectNodeContents(blk); post.setStart(r.endContainer, r.endOffset); } catch (e) { return false; }
  return !post.toString().replace(/[\u200B\u00a0]/g, '').trim();
}
function textBeforeCaret() {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!r.collapsed) return null;
  const blk = lineBlock();
  if (!blk) return null;
  if (blk.closest && blk.closest('.code-blk')) return null;
  const pre = r.cloneRange();
  pre.selectNodeContents(blk);
  pre.setEnd(r.endContainer, r.endOffset);
  return { text: pre.toString(), blk };
}
function handleMarkdownSpace(e) {
  // 输入第二个 [ 时立即唤起内部链接面板（wiki 风格，不必等空格）
  if (e.key === '[') {
    const i0 = textBeforeCaret();
    if (i0 && i0.text.trim() === '[' && i0.blk.tagName !== 'TD' && i0.blk.tagName !== 'TH') {
      e.preventDefault();
      clearBlock(i0.blk);
      openWikiPicker();
      return true;
    }
    return false;
  }
  if (e.key !== ' ') return false;
  const info = textBeforeCaret();
  if (!info) return false;
  const { text, blk } = info;
  const raw = text.trim();
  if (!raw || text !== raw) return false;
  // 光标后面还有正文时的处理：列表把后面的文字收进列表项；其它块类型不转换，
  // 否则 clearBlock 会把后面已写好的文字一起清掉。
  const tail = String(blk.textContent || '').slice(String(text || '').length);
  const tailText = tail.trim();
  const inCell = blk.tagName === 'TD' || blk.tagName === 'TH';
  const heads = { '#': 'h1', '##': 'h2', '###': 'h3', '####': 'h4', '#####': 'h5', '######': 'h6' };
  // 表格单元格内只支持待办与列表，避免把单元格结构改坏
  if (inCell) {
    if (raw === '[]' || raw === '[ ]') {
      e.preventDefault(); clearBlock(blk); makeTodo(); return true;
    }
    if (raw === '-' || raw === '*') {
      e.preventDefault();
      const list = insertListBlock('ul', blk);
      const li = list && list.querySelector('li');
      if (li && tailText) { li.textContent = tailText; placeCaretAtEnd(li); }
      return true;
    }
    if (raw === '1.') {
      e.preventDefault();
      const list = insertListBlock('ol', blk);
      const li = list && list.querySelector('li');
      if (li && tailText) { li.textContent = tailText; placeCaretAtEnd(li); }
      return true;
    }
    return false;
  }
  if (heads[raw]) {
    if (tailText) return false;
    e.preventDefault();
    clearBlock(blk);
    formatBlock(heads[raw]);
    return true;
  }
  // "---" / "***" / "___" → 分割线
  if (raw === '---' || raw === '***' || raw === '___') {
    e.preventDefault();
    clearBlock(blk);
    insertBlock(document.createElement('hr'));
    return true;
  }
  if (raw === '-' || raw === '*') {
    e.preventDefault();
    const list = insertListBlock('ul', blk);
    const li = list && list.querySelector('li');
    if (li && tailText) { li.textContent = tailText; placeCaretAtEnd(li); }
    return true;
  }
  if (raw === '1.') {
    e.preventDefault();
    const list = insertListBlock('ol', blk);
    const li = list && list.querySelector('li');
    if (li && tailText) { li.textContent = tailText; placeCaretAtEnd(li); }
    return true;
  }
  if (raw === '[]' || raw === '[ ]') {
    if (tailText) return false;
    e.preventDefault(); clearBlock(blk); makeTodo(); return true;
  }
  // [[ 唤起内部链接选择器（wiki 风格）
  if (raw === '[[') {
    e.preventDefault(); clearBlock(blk); openWikiPicker(); return true;
  }
  if (raw === '>') {
    if (tailText) return false;
    e.preventDefault(); clearBlock(blk); formatBlock('blockquote'); return true;
  }
  if (raw === '```') {
    e.preventDefault();
    const el = blockCode('javascript');
    blk.replaceWith(el);
    initBlock(el);
    placeCaretAtEnd($('pre', el));
    markDirty();
    return true;
  }
  if (raw === '---') {
    e.preventDefault();
    const hr = document.createElement('hr');
    const p = emptyP();
    blk.replaceWith(hr);
    hr.after(p);
    placeCaretAtStart(p);
    markDirty();
    return true;
  }
  return false;
}

/* =========================================================
   文档大纲
   ========================================================= */
function buildOutline() {
  const list = $('#outlineList');
  if (!list) return;
  const hs = $$('h1,h2,h3,h4,h5,h6', editor());
  const cnt = $('#outlineCount');
  if (cnt) cnt.textContent = hs.length ? hs.length + ' 项' : '';
  if (!hs.length) {
    list.innerHTML = '<div class="o-empty">暂无标题<br>行首输入 # 加空格可创建标题</div>';
    return;
  }
  hs.forEach((h, i) => { if (!h.id) h.id = 'h_' + i + '_' + Math.random().toString(36).slice(2, 5); });
  // 每个目录项前面带上层级标识（H1–H6），和块左侧手柄的标识一致
  list.innerHTML = hs.map(h => {
    const lv = h.tagName[1];
    return `<a class="h${lv}" data-target="${h.id}" title="${esc(h.textContent || '')}">
      <span class="oh-badge">H${lv}</span><span class="oh-text">${esc(h.textContent || '（空标题）')}</span>
    </a>`;
  }).join('');
  $$('a', list).forEach(a => a.onclick = () => {
    const t = document.getElementById(a.dataset.target);
    if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $$('a', list).forEach(x => x.classList.toggle('active', x === a));
  });
  updateOutlineActive();
}
let outlineRaf = 0;
function updateOutlineActive() {
  if (outlineRaf) return;
  outlineRaf = requestAnimationFrame(() => {
    outlineRaf = 0;
    const links = $$('#outlineList a');
    if (!links.length) return;
    const wrapTop = $('#docWrap').getBoundingClientRect().top + 90;
    let active = null;
    $$('h1,h2,h3,h4,h5,h6', editor()).forEach(h => {
      if (h.getBoundingClientRect().top <= wrapTop) active = h.id;
    });
    if (!active) active = $$('h1,h2,h3,h4,h5,h6', editor())[0]?.id || null;
    links.forEach(a => a.classList.toggle('active', a.dataset.target === active));
  });
}
const buildOutlineSoon = debounce(buildOutline, 600);

/* =========================================================
   编辑器事件绑定
   ========================================================= */
function bindEditor() {
  const ed = editor();
  // 兜底：某些预览/编辑器会回写 HTML 并抹掉 contenteditable，这里强制恢复，保证正文始终可输入
  if (ed.getAttribute('contenteditable') !== 'true') ed.setAttribute('contenteditable', 'true');
  ed.spellcheck = false;

  // 兜底：部分内核（WKWebView）允许把光标放进 contenteditable=false 的 chip 内、逐字删内部文本。
  // beforeinput 的目标删除范围只要涉及 chip，就直接整块移除，不让它删到一个字。
  ed.addEventListener('beforeinput', e => {
    if (e.inputType !== 'deleteContentBackward' && e.inputType !== 'deleteContentForward') return;
    let ranges = [];
    try { ranges = e.getTargetRanges ? Array.from(e.getTargetRanges()) : []; } catch (err) { }
    if (!ranges.length) {
      const s0 = getSelection();
      if (s0 && s0.rangeCount) ranges = [s0.getRangeAt(0)];
    }
    for (const r of ranges) {
      const c0 = atomAncestor(r.startContainer) || atomAncestor(r.endContainer);
      if (c0) { e.preventDefault(); removeChip(c0); return; }
    }
  });

  ed.addEventListener('keydown', e => {
    // 中文输入法正在选词：回车/空格/方向键都交给输入法，不要抢
    if (e.isComposing || e.keyCode === 229) return;
    if (slashKeydown(e)) return;

    const mod = e.metaKey || e.ctrlKey;
    // 撤销 / 重做：走自建快照栈，才能回退插表格、删块这类结构性操作
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (UndoStack.locked) return;
      const ok = e.shiftKey ? UndoStack.redo() : UndoStack.undo();
      if (!ok) toast(e.shiftKey ? '没有可重做的操作' : '没有可撤销的操作');
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      if (!UndoStack.locked && !UndoStack.redo()) toast('没有可重做的操作');
      return;
    }

    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); insertLink(); return; }
    // 本轮 全选：只选笔记正文，不把侧栏/工具栏一起选中，并给出明显的选中效果
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAllEditor(); return; }
    // "/" 或中文顿号「、」唤起组件选择器（顿号只在行首空位置触发，避免吃掉正常标点）
    if ((e.key === '/' || e.key === '、' || e.key === '\\') && !mod) {
      // 表格单元格里必须能唤起（原来 caretCell 判定失败时会被 .table-blk 拦掉）
      const selNow = getSelection();
      let nn = selNow.anchorNode;
      if (nn && nn.nodeType === 3) nn = nn.parentNode;
      const inCellNow = !!(nn && nn.closest && nn.closest('td,th') && editor().contains(nn.closest('td,th')));
      const cell = inCellNow ? nn.closest('td,th') : caretCell();
      const blk0 = currentBlock();
      // 代码块 / 数据表 / 第三方块里不弹面板；表格是支持的
      if (!cell && blk0 && blk0.closest('.code-blk, .db-blk, .mm-blk, .fc-blk, .wb-blk, [contenteditable="false"]')) return;
      if (e.key !== '/') {
        const info = textBeforeCaret();
        const atLineStart = !info || !String(info.text || '').trim();
        if (!atLineStart) return;   // 句中的顿号按普通标点处理
      }
      e.preventDefault();
      // 单元格里 execCommand('insertText') 常常不生效，直接用 Range 插入更可靠
      if (cell) {
        const s2 = getSelection();
        if (s2.rangeCount) {
          const r2 = s2.getRangeAt(0);
          r2.deleteContents();
          const tn = document.createTextNode('/');
          r2.insertNode(tn);
          const nr = document.createRange();
          nr.setStart(tn, 1); nr.collapse(true);
          s2.removeAllRanges(); s2.addRange(nr);
        }
      } else {
        document.execCommand('insertText', false, '/');
      }
      openSlash();
      return;
    }
    // Shift+Enter：在当前块内软换行；列表项里也不新增序号
    if (e.key === 'Enter' && e.shiftKey && !slashState.open) {
      const selS = getSelection();
      if (selS && selS.rangeCount && isInEditor(selS.anchorNode)) {
        e.preventDefault();
        const rS = selS.getRangeAt(0);
        rS.deleteContents();
        const brS = document.createElement('br');
        rS.insertNode(brS);
        const z = document.createTextNode('\u200B');
        brS.parentNode.insertBefore(z, brS.nextSibling);
        const nrS = document.createRange();
        nrS.setStart(z, 1);
        nrS.collapse(true);
        selS.removeAllRanges(); selS.addRange(nrS);
        markDirty();
        return;
      }
    }
    // 输入 "---" 后回车 → 分割线（常见文档习惯）
    if (e.key === 'Enter' && !e.shiftKey && !slashState.open) {
      const iHr = textBeforeCaret();
      if (iHr && /^(\-{3,}|\*{3,}|_{3,})$/.test(iHr.text.trim())
        && iHr.blk.tagName !== 'TD' && iHr.blk.tagName !== 'TH') {
        e.preventDefault();
        const blkHr = iHr.blk;
        clearBlock(blkHr);
        insertBlock(document.createElement('hr'));
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !slashState.open) {
      // 待办项里回车：应该拆出下一条待办，而不是在同一项里换行（否则文字会缩进，看起来像多了个 tab）
      const sel0 = getSelection();
      let n0 = sel0.anchorNode;
      if (n0 && n0.nodeType === 3) n0 = n0.parentNode;
      const todo = n0 && n0.closest ? n0.closest('.todo-item') : null;
      if (todo && sel0.rangeCount) {
        e.preventDefault();
        const txt = $('.todo-text', todo);
        if (!txt) return;
        const hadText = !!txt.textContent.trim();
        const r = sel0.getRangeAt(0);
        const tail = r.cloneRange();
        try {
          tail.setEnd(txt, txt.childNodes.length);
        } catch (err) {
          tail.selectNodeContents(txt);
          tail.collapse(false);
        }
        const frag = tail.extractContents();
        const tailEmpty = !frag.textContent.trim() && !frag.querySelector('img,br');
        const lv = todoLevelOf(todo);
        if (!hadText) {
          // 空待办再回车：子任务先退回上一层级；已是顶层则退出待办，变回普通段落
          if (lv > 0) {
            shiftTodoSubtree(todo, -1);
            placeCaretAtEnd(txt);
            markDirty();
            return;
          }
          const p = emptyP();
          todo.replaceWith(p);
          placeCaretAtStart(p);
          markDirty();
          return;
        }
        const item = document.createElement('div');
        item.className = 'todo-item';
        item.innerHTML = '<span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true"></div>';
        setTodoLevel(item, lv);
        const nt = $('.todo-text', item);
        if (tailEmpty) nt.innerHTML = '<br>';
        else nt.appendChild(frag);
        // 插到当前项的整个子树之后，原待办的子任务不被新同级项截走
        todoInsertAfterSubtree(todo, item);
        bindTodo(item);
        placeCaretAtStart(nt);
        markDirty();
        return;
      }
      // 列表项里回车：生成同级下一项（编号/项目符号连续），空项回车退出列表。
      // WKWebView 对 contenteditable 列表回车支持不一，这里显式接管，保证 marker 不丢。
      const selL = getSelection();
      let nL = selL.anchorNode;
      if (nL && nL.nodeType === 3) nL = nL.parentNode;
      const liCur = nL && nL.closest ? nL.closest('li') : null;
      if (liCur && editor().contains(liCur) && !liCur.closest('.code-blk, [contenteditable="false"]')) {
        e.preventDefault();
        const liSub = directChildListOf(liCur);
        if (!listItemOwnText(liCur)) {
          // 本轮 空项回车：向前缩进一级；已是一级则去掉序号转普通文本行
          const list = liCur.parentElement;
          const isSub = list.parentElement && list.parentElement.tagName === 'LI';
          if (isSub) {
            outdentListItem(liCur);
            placeCaretAtEndOfListItem(liCur);
          } else if (liSub) {
            // 自身没文字但还有子列表：保留子列表不动，在后面补一个同级新项
            const liKeep = newEmptyLi();
            liCur.after(liKeep);
            placeCaretAtStart(liKeep);
          } else {
            // 一级空项：从列表里拆出来变成 p，后续项另起一个同级列表
            const rest = [];
            let n = liCur.nextElementSibling;
            while (n) { rest.push(n); n = n.nextElementSibling; }
            const p = emptyP();
            liCur.remove();
            list.after(p);
            if (rest.length) {
              const l2 = document.createElement(list.tagName);
              if (list.className) l2.className = list.className;
              if (list.hasAttribute('start')) l2.setAttribute('start', list.getAttribute('start'));
              rest.forEach(x => l2.appendChild(x));
              p.after(l2);
            }
            if (!list.children.length) list.remove();
            placeCaretAtStart(p);
          }
          markDirty();
          return;
        }
        // 同级新项：只把光标后、子列表之前的行内内容移到新 li；子列表始终留在原父项里
        const liNew = newEmptyLi();
        const r0 = selL.getRangeAt(0);
        let frag = null;
        try {
          const tail = r0.cloneRange();
          if (liSub) tail.setEndBefore(liSub);
          else tail.setEnd(liCur, liCur.childNodes.length);
          frag = tail.extractContents();
        } catch (err) { frag = null; }
        if (frag) {
          frag.querySelectorAll('ul,ol').forEach(x => x.remove());
          if (frag.textContent.trim() || frag.querySelector('img,br,.cc-icon-chip')) {
            liNew.innerHTML = '';
            liNew.appendChild(frag);
          }
        }
        liCur.after(liNew);
        placeCaretAtStart(liNew);
        markDirty();
        return;
      }
      const blk = currentBlock();
      // 光标停在编辑器根部（点在正文下方空白处时会发生）：回车应该新起一段
      if (!blk && !caretCell()) {
        e.preventDefault();
        const p = emptyP();
        editor().appendChild(p);
        placeCaretAtStart(p);
        markDirty();
        return;
      }
      // 在代码块 / 表格里不接管
      if (blk && blk.closest('.code-blk, table, [contenteditable="false"]')) return;
      // 收起标题下回车：浏览器插入的新块会落在折叠区内，等它插入完再移到折叠区外
      setTimeout(() => {
        const b = currentBlock();
        if (b && moveOutOfCollapsedFold(b)) placeCaretAtEnd(b);
      }, 0);
    }
    // 原子组件整体删除：光标在 chip 内或紧贴 chip 时，退格 / Delete 一次删掉整个组件
    if ((e.key === 'Backspace' || e.key === 'Delete') && !mod) {
      const c0 = chipToDelete(e.key === 'Backspace' ? -1 : 1);
      if (c0) { e.preventDefault(); removeChip(c0); return; }
      // 首行空白删不掉：光标在这个空块里且后面还有内容时，直接删块并把光标接到下一块
      const ed0 = editor(), b0 = leadingBlankBlock(ed0);
      if (b0) {
        const sel0 = getSelection();
        let n0 = sel0.anchorNode;
        if (n0 && n0.nodeType === 3) n0 = n0.parentNode;
        if (n0 && (n0 === b0 || b0.contains(n0)) && sel0.rangeCount && sel0.getRangeAt(0).collapsed) {
          e.preventDefault();
          const next0 = b0.nextElementSibling;
          b0.remove();
          if (next0) placeCaretAtStart(next0);
          markDirty();
          return;
        }
      }
    }
    if (e.key === 'Backspace') {
      // 空列表项按退格：退出列表（回车只负责一直加序号，退出交给退格，符合常见编辑器习惯）
      const selB = getSelection();
      let nB = selB.anchorNode;
      if (nB && nB.nodeType === 3) nB = nB.parentNode;
      const liB = nB && nB.closest ? nB.closest('li') : null;
      if (liB && editor().contains(liB) && selB.rangeCount && selB.getRangeAt(0).collapsed
        && !liB.textContent.replace(/\u200B/g, '').trim()) {
        e.preventDefault();
        const listB = liB.parentElement;
        const isSub = listB.parentElement && listB.parentElement.tagName === 'LI';
        if (isSub) {
          // 子项：先退回上一级（等同 Shift+Tab）
          outdentListItem(liB);
          placeCaretAtEnd(liB);
        } else {
          const pB = emptyP();
          listB.after(pB);
          liB.remove();
          if (!listB.children.length) listB.remove();
          placeCaretAtStart(pB);
        }
        markDirty();
        return;
      }
      // 空待办行首退格：删掉这一条，光标回到上一条末尾
      const sel1 = getSelection();
      let n1 = sel1.anchorNode;
      if (n1 && n1.nodeType === 3) n1 = n1.parentNode;
      const todo1 = n1 && n1.closest ? n1.closest('.todo-item') : null;
      if (todo1 && sel1.rangeCount) {
        const txt1 = $('.todo-text', todo1);
        const r1 = sel1.getRangeAt(0);
        const pre1 = r1.cloneRange();
        try { pre1.selectNodeContents(txt1); pre1.setEnd(r1.endContainer, r1.endOffset); } catch (err) { }
        if (pre1.toString() === '' && !txt1.textContent.trim()) {
          e.preventDefault();
          const lv1 = todoLevelOf(todo1);
          if (lv1 > 0) {
            // 空的子任务行首退格：先退回上一层级，不直接删掉
            shiftTodoSubtree(todo1, -1);
            placeCaretAtEnd(txt1);
            markDirty();
            return;
          }
          const prev1 = todo1.previousElementSibling;
          todo1.remove();
          if (prev1) {
            const prevTxt = prev1.classList && prev1.classList.contains('todo-item') ? $('.todo-text', prev1) : null;
            placeCaretAtEnd(prevTxt || prev1);
          }
          else { const p0 = emptyP(); editor().prepend(p0); placeCaretAtStart(p0); }
          markDirty();
          return;
        }
      }
      const blk = currentBlock();
      if (blk && !blk.textContent.trim() && !blk.querySelector('img,table,svg,canvas')) {
        const prev = blk.previousElementSibling;
        if (prev && prev.matches('.table-blk,.mm-blk,.fc-blk,.wb-blk,.code-blk,.db-blk,.img-blk,.file-blk,hr')) {
          e.preventDefault();
          // 分割线：退格直接删掉它（之前只是把光标挪到前面，线还在，看起来「删不掉」）
          if (prev.tagName === 'HR') {
            const before = prev.previousElementSibling;
            prev.remove();
            blk.remove();
            if (before) placeCaretAtEnd(before);
            else { const p0 = emptyP(); editor().prepend(p0); placeCaretAtStart(p0); }
            markDirty();
            return;
          }
          placeCaretAtEnd(prev.previousElementSibling || prev);
          return;
        }
      }
    }
    // 光标在块末尾按 Delete：向后删掉紧邻的分割线
    if (e.key === 'Delete' && !mod) {
      const blkD = currentBlock();
      if (blkD && blkD.tagName !== 'HR') {
        const nextD = blkD.nextElementSibling;
        if (nextD && nextD.tagName === 'HR' && caretAtBlockEnd(blkD)) {
          e.preventDefault();
          nextD.remove();
          markDirty();
          return;
        }
      }
    }
    if (e.key === 'Tab') {
      // 列表 / 待办支持多级缩进
      const selT = getSelection();
      let nT = selT.anchorNode;
      if (nT && nT.nodeType === 3) nT = nT.parentNode;
      const liT = nT && nT.closest ? nT.closest('li') : null;
      if (liT && editor().contains(liT)) {
        e.preventDefault();
        // 不用 execCommand('indent')：它会把 <ol> 生成到 <li> 的兄弟位置（结构非法，
        // 导致编号错乱、回车失效）。这里直接构造合法的嵌套结构。
        const moved = e.shiftKey ? outdentListItem(liT) : indentListItem(liT);
        // DOM 移动会让选区失效，需把光标放回该 li 的自身文字末尾（不能落到子列表后面）
        if (moved) placeCaretAtEndOfListItem(liT);
        markDirty();
        return;
      }
      const todoT = nT && nT.closest ? nT.closest('.todo-item') : null;
      if (todoT && editor().contains(todoT)) {
        e.preventDefault();
        const curLv = todoLevelOf(todoT);
        if (e.shiftKey) {
          if (curLv > 0) {
            shiftTodoSubtree(todoT, -1);
            const tt = $('.todo-text', todoT);
            placeCaretAtEnd(tt || todoT);
            markDirty();
          }
          return;
        }
        // Tab 缩进为上一待办的子任务（仅当前面紧邻的是待办项时可缩进）
        const prevT = todoT.previousElementSibling;
        if (prevT && prevT.classList && prevT.classList.contains('todo-item')) {
          const targetLv = Math.min(8, todoLevelOf(prevT) + 1);
          if (targetLv > curLv) {
            shiftTodoSubtree(todoT, targetLv - curLv);
            const tt = $('.todo-text', todoT);
            placeCaretAtEnd(tt || todoT);
            markDirty();
          }
        }
        return;
      }
    }
    if (handleMarkdownSpace(e)) return;
  });

  // 复制「已收起的标题」时，连同被收起的内容一起复制（否则只拿到一行标题）
  ed.addEventListener('copy', e => {
    // 选中的图片块：复制图片（HTML + 链接）而不是文字
    const figC = currentSelImgFig();
    if (figC) {
      const im = $('img', figC);
      e.clipboardData.setData('text/html', figC.outerHTML);
      e.clipboardData.setData('text/plain', (im && (im.currentSrc || im.src)) || '');
      e.preventDefault();
      toast('已复制图片');
      return;
    }
    const sel = getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const asEl = n => (n && n.nodeType === 3 ? n.parentNode : n);
    const startEl = asEl(range.startContainer);
    const head = startEl && startEl.closest ? startEl.closest('h1,h2,h3,h4,h5,h6') : null;
    if (!head || !head.classList.contains('fold-collapsed')) return;
    if (!head.contains(range.startContainer) || !head.contains(range.endContainer)) return;
    const scope = headingFoldScope(head);
    if (!scope.length) return;
    const clean = el => {
      const c = el.cloneNode(true);
      $$('.hfold', c).forEach(b => b.remove());
      c.classList.remove('fold-hidden', 'fold-collapsed');
      c.removeAttribute('id');
      return c;
    };
    const box = document.createElement('div');
    box.appendChild(clean(head));
    scope.forEach(el => box.appendChild(clean(el)));
    try {
      e.clipboardData.setData('text/html', box.innerHTML);
      e.clipboardData.setData('text/plain', [...box.children].map(el => el.textContent.trim()).filter(Boolean).join('\n'));
      e.preventDefault();
      toast('已连同收起的内容一起复制');
    } catch (err) { }
  });

  // 输入法组合期（拼音预编辑等）自绘光标：
  // macOS WebKit 在 marked text 组合期间偶尔会把原生插入光标画在最后一个字母中间（与预编辑下划线重叠），
  // 这里在组合期间隐藏原生 caret，按 DOM 选区几何位置在文本末尾绘制一条同尺寸的覆盖光标，组合结束即恢复原生光标。
  const imeCaret = { el: null, raf: 0, active: false, key: '' };
  const ensureImeCaretEl = () => {
    if (imeCaret.el) return imeCaret.el;
    const el = document.createElement('div');
    el.id = 'imeCaret';
    el.setAttribute('contenteditable', 'false');
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    imeCaret.el = el;
    return el;
  };
  const imeCaretGeometry = () => {
    const sel = getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!isInEditor(range.startContainer)) return null;
    const collapsed = range.collapsed ? range : (() => { const r = range.cloneRange(); r.collapse(false); return r; })();
    const rect = collapsed.getBoundingClientRect();
    if (!rect || !(rect.height > 0)) return null;
    const anchor = sel.anchorNode;
    const host = anchor && anchor.nodeType === 1 ? anchor : (anchor && anchor.parentElement);
    return { rect, host };
  };
  const paintImeCaret = () => {
    if (!imeCaret.active) return;
    const el = ensureImeCaretEl();
    const geo = imeCaretGeometry();
    if (!geo) { el.style.display = 'none'; return; }
    const { rect, host } = geo;
    let color = '';
    try { color = getComputedStyle(host || ed).color || ''; } catch (err) { }
    const left = Math.round(rect.left), top = Math.round(rect.top), height = Math.round(rect.height);
    const key = left + '|' + top + '|' + height + '|' + color;
    if (key === imeCaret.key && el.style.display === 'block') return;
    imeCaret.key = key;
    el.style.display = 'block';
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.width = '2px';
    el.style.height = height + 'px';
    if (color) el.style.background = color;
  };
  const stopImeCaret = () => {
    if (!imeCaret.active && !imeCaret.raf) return;
    imeCaret.active = false;
    imeCaret.key = '';
    if (imeCaret.raf) { cancelAnimationFrame(imeCaret.raf); imeCaret.raf = 0; }
    ed.classList.remove('ime-composing');
    if (imeCaret.el) imeCaret.el.style.display = 'none';
  };
  const startImeCaret = () => {
    if (!imeCaret.active) {
      imeCaret.active = true;
      ed.classList.add('ime-composing');
      const tick = () => {
        if (!imeCaret.active) return;
        paintImeCaret();
        imeCaret.raf = requestAnimationFrame(tick);
      };
      imeCaret.raf = requestAnimationFrame(tick);
    }
  };
  ed.addEventListener('compositionupdate', e => {
    if (e.data) startImeCaret(); else stopImeCaret();
  });
  ed.addEventListener('compositionend', stopImeCaret);
  ed.addEventListener('blur', stopImeCaret);

  ed.addEventListener('input', e => {
    // 中文输入法下 keydown 的 '/' '、' 可能被 IME 吞掉，这里用 input 兜底唤起组件面板
    if (e.inputType === 'insertText' && (e.data === '/' || e.data === '、' || e.data === '\\') && !slashState.open) {
      if (e.data !== '/' && !slashFromTypedChar()) return;   // 顿号/反斜杠：仅行首触发，否则当普通标点
      openSlash(); return;
    }
    // 本轮：「/关键字」一次性上屏（输入法 / 粘贴 / 快速键入）也要直接激活面板
    if (e.inputType === 'insertText' && !slashState.open && e.data && String(e.data).length > 1 && String(e.data).includes('/')) {
      const q = slashQueryText();
      if (q !== null) {
        openSlash();
        // 不 return：末尾 handleSlashInput() 会按当前行的查询词再筛选一次
      }
    }
    // 正文里输入 @ 唤起人员选择器（记住 @ 的位置，选中人员后把 @ 删掉再插入控件）
    if (e.inputType === 'insertText' && e.data === '@' && !slashState.open) {
      const sel = getSelection();
      if (sel && sel.rangeCount) {
        const r = sel.getRangeAt(0).cloneRange();
        const node = r.startContainer, off = r.startOffset;
        if (node.nodeType === 3 && off > 0 && node.textContent[off - 1] === '@') {
          const atr = document.createRange();
          atr.setStart(node, off - 1);
          atr.setEnd(node, off);
          pendingAtRange = atr.cloneRange();
          setTimeout(() => openWikiPicker({ range: pendingAtRange }), 0);
        }
      }
    }
    handleSlashInput();
    // 收起状态下在标题下写的内容，输入时再兜底移出折叠范围（IME 组合中不动，避免打断输入）
    if (!e.isComposing) {
      const blkFold = currentBlock();
      if (blkFold && moveOutOfCollapsedFold(blkFold)) placeCaretAtEnd(blkFold);
    }
    if (!UndoStack.locked) UndoStack.snapSoon();
    markDirty();
    updateEmptyState();
    buildOutlineSoon();
    // 字数统计：innerText 会强制重排，不能每键都算。改成停顿后再更新（视觉上无感）。
    if ($('#wordCount')) {
      clearTimeout(wordCountTimer);
      wordCountTimer = setTimeout(() => {
        const wc = $('#wordCount');
        if (!wc || studioCount(getDoc(activeDocId)||{})) return;
        const n = (ed.textContent || '').replace(/\s+/g, '').length;
        wc.textContent = n + ' 字';
      }, 400);
    }
  });

  ed.addEventListener('click', e => {
    // 表格单元格里的待办（尤其最后一条空待办）：WKWebView 嵌套 contenteditable 下
    // 点击空白待办行时原生选区可能落到 td 上导致看不到光标，这里兜底拉回 .todo-text。
    const todoClick = e.target.closest && e.target.closest('.todo-item');
    if (todoClick && todoClick.closest('td,th') && !e.target.closest('.todo-box')) {
      const txClick = $('.todo-text', todoClick);
      if (txClick) {
        const s0 = getSelection();
        let n0 = s0.anchorNode; if (n0 && n0.nodeType === 3) n0 = n0.parentNode;
        if (!n0 || !txClick.contains(n0)) { e.preventDefault(); placeCaretAtEnd(txClick); }
      }
    }
    // 标题折叠 / 目录折叠 优先（按钮随文档序列化，必须用委托）
    if (handleFoldClick(e)) return;
    // 点优先级标识 → 换优先级
    const prio = e.target.closest('.prio-chip');
    if (prio) {
      e.preventDefault(); e.stopPropagation();
      const r = prio.getBoundingClientRect();
      // 点右半边 = 想把光标放到标识后面继续打字；点左半边才弹优先级菜单。
      if (e.clientX > r.left + r.width * 0.62) {
        placeCaretAfter(prio);
        return;
      }
      showCtxMenu(r.left, r.bottom + 4, PRIORITIES.map(p => ({
        label: p.label, onClick: () => {
          prio.dataset.prio = p.key;
          prio.style.cssText = `color:${p.color};background:${p.bg}`;
          prio.innerHTML = priorityHTML(p);
          markDirty();
        }
      })).concat([{ sep: true }, {
        label: '移除优先级', onClick: () => {
          const nx = prio.nextSibling;
          if (nx && nx.nodeType === 3 && !nx.nodeValue.trim()) nx.remove();
          prio.remove(); markDirty(); toast('已移除优先级');
        }
      }]));
      return;
    }
    // 内部链接优先：点一下直接跳转
    if (handleWikiClick(e)) return;
    const badge = e.target.closest('.status-badge');
    if (badge) { openStatusMenu(badge); return; }
    const dchip = e.target.closest('.cc-date');
    if (dchip) { e.preventDefault(); openDatePicker(dchip); return; }
    const pchip = e.target.closest('.cc-person');
    if (pchip) { e.preventDefault(); openPersonCard(pchip); return; }
    const echip = e.target.closest('.cc-event');
    if (echip) {
      e.preventDefault();
      const ev = eventsAll().find(x => x.id === echip.dataset.eid);
      if (ev) openEventEditor(ev); else toast('该日程已不存在');
      return;
    }
    // 带序号标题：点击序号 .hnum 弹出设置编号菜单（与折叠三角分离）
    const hnum = e.target.closest('.hnum');
    if (hnum) {
      const h = hnum.closest('h1,h2,h3,h4,h5,h6');
      if (h) { e.preventDefault(); e.stopPropagation(); openHeadingNumberMenu(h); return; }
    }
    // 有序列表：点击序号区域（li 左侧）弹出「重新编号 / 继续编号 / 修改样式」
    const li = e.target.closest('li');
    if (li && li.parentElement && li.parentElement.tagName === 'OL') {
      // 列表项内是标题时，序号由 .hnum 负责，旧的左侧热区不再生效（避免压住折叠三角）
      if (li.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6')) return;
      const lr = li.getBoundingClientRect();
      // 序号热区：li 左边缘往外 34px 到正文起点之间，都能点出编号菜单（原来只有 28px，容易点空）
      if (e.clientX >= lr.left - 34 && e.clientX < lr.left + 4) { e.preventDefault(); openListNumberMenu(li); return; }
    }
    // 点到空白块时选区可能跑出编辑器，拉回最近的文本块，避免「找不到光标」
    const sel = getSelection();
    if (!sel.rangeCount || !isInEditor(sel.anchorNode)) {
      const last = Array.from(ed.children).reverse().find(x => x.matches('p,h1,h2,h3,h4,h5,h6,li,blockquote'));
      if (last) {
        const rr = document.createRange(); rr.selectNodeContents(last); rr.collapse(false);
        sel.removeAllRanges(); sel.addRange(rr);
      }
    }
  });

  // WKWebView 里 contenteditable 内的链接单击会被当成「定位光标」，不触发 click。
  // 用 mousedown/mouseup 兜底：没有拖动（即单击）时手动跳转。
  let mdLink = null, mdX = 0, mdY = 0;
  ed.addEventListener('mousedown', e => {
    // 表格单元格里的空待办行（常见于最后一条）：直接接管点击，把光标放进 .todo-text，
    // 避免嵌套 contenteditable 下点击后选区留在 td、无法输入。
    const todoMd = e.target.closest && e.target.closest('.todo-item');
    if (todoMd && todoMd.closest('td,th') && !e.target.closest('.todo-box')) {
      const txMd = $('.todo-text', todoMd);
      const plain = txMd ? txMd.textContent.replace(/[\u200B\u00a0\s]/g, '') : '';
      if (txMd && (!plain || e.target === todoMd)) {
        e.preventDefault();
        placeCaretAtEnd(txMd);
        try { ed.focus({ preventScroll: true }); } catch (err) { ed.focus(); }
      }
    }
    mdLink = e.target.closest && e.target.closest('.wiki-link');
    mdX = e.clientX; mdY = e.clientY;
    // WKWebView 偶发「第一次点不激活编辑区，再点一次才能输入」：
    // 鼠标按下时如果焦点不在编辑器上，主动聚焦一次，让光标立刻出现。
    // 仅对可编辑的文字区域生效：点击图片/画板/组件等非文字块时不要抢焦点，
    // 否则 contenteditable 会把光标重置到文末，并带动页面滚到笔记最后面。
    const ft = e.target;
    const editableClick = !!(ft && ft.closest && ft.closest('p,li,h1,h2,h3,h4,h5,h6,blockquote,.ace-line,.todo-text,td,th,[contenteditable="true"]'));
    if (e.button === 0 && document.activeElement !== ed && editableClick &&
        !(ft.closest && ft.closest('input,textarea,button,a,select,.img-blk,.img-resizer'))) {
      const sel0 = getSelection();
      let r0 = null;
      try { if (sel0 && sel0.rangeCount && isInEditor(sel0.anchorNode)) r0 = sel0.getRangeAt(0).cloneRange(); } catch (err) { }
      try { ed.focus({ preventScroll: true }); } catch (err) { ed.focus(); }
      if (r0) { try { const s2 = getSelection(); s2.removeAllRanges(); s2.addRange(r0); } catch (err) { } }
    }
  });
  ed.addEventListener('mouseup', e => {
    const a = mdLink; mdLink = null;
    if (!a) return;
    if (Math.abs(e.clientX - mdX) + Math.abs(e.clientY - mdY) > 4) return;  // 拖动选择文字
    // 外部链接（http/https）：直接调用系统浏览器打开
    if (!a.dataset.doc && !a.dataset.bid && !a.dataset.anchor) {
      const href = a.getAttribute('href') || '';
      if (/^https?:\/\//i.test(href) || /^mailto:/i.test(href)) {
        e.preventDefault();
        openExternalHref(href);
        return;
      }
    }
    if (Date.now() - wikiJumpAt < 350) return;
    wikiJumpAt = Date.now();
    e.preventDefault();
    if (a.dataset.doc) {
      const d = getDoc(a.dataset.doc);
      if (!d || d.deleted) { toast('目标文档已删除'); return; }
      flushEditor(); openDoc(d.id);
    } else if (a.dataset.bid) {
      if (!jumpToBlock(a.dataset.bid)) toast('目标区块已不存在');
    } else if (a.dataset.anchor) {
      if (!jumpToAnchor(a.dataset.anchor)) toast('目标标题已不存在');
    }
  });

  // 点在正文下方的空白处：把光标放到最后一段，避免落在编辑器根部导致回车无效
  ed.addEventListener('mousedown', e => {
    if (e.target !== ed) return;
    e.preventDefault();
    const last = ed.lastElementChild;
    if (last) placeCaretAtEnd(last);
    else {
      const p = emptyP();
      ed.appendChild(p);
      placeCaretAtStart(p);
    }
    ed.focus();
  });

  ed.addEventListener('cut', e => {
    const figX = currentSelImgFig();
    if (!figX) return;
    const im = $('img', figX);
    e.clipboardData.setData('text/html', figX.outerHTML);
    e.clipboardData.setData('text/plain', (im && (im.currentSrc || im.src)) || '');
    e.preventDefault();
    figX.replaceWith(emptyP());
    hideImgBar();
    markDirty();
    toast('已剪切图片');
  });

  ed.addEventListener('paste', e => {
    const cd = e.clipboardData;
    if (!cd) return;
    // 粘贴内部链接（#h=标题 / #doc=id / 带 hash 的完整 URL）→ 直接变成可点击链接
    const plain = cd.getData('text/plain') || '';
    if (plain && plain.length < 800 && !/\s/.test(plain.trim())) {
      const inner = parseInternalLink(plain);
      if (inner) {
        if (internalTargetExists(inner)) {
          e.preventDefault();
          insertWikiLinkAtCaret(inner, '');
          toast('已插入内部链接，点击可跳转');
          return;
        }
      }
    }
    const files = Array.from(cd.files || []);
    const imgs = files.filter(f => f.type.startsWith('image/'));
    if (imgs.length) {
      e.preventDefault();
      // 表格单元格内粘贴图片：插到光标处与文字混排（不再追加成末尾的图片块）
      const selP = getSelection();
      const nP = selP && selP.anchorNode ? (selP.anchorNode.nodeType === 3 ? selP.anchorNode.parentElement : selP.anchorNode) : null;
      const cellP = nP && nP.closest ? nP.closest('td[contenteditable="true"], th[contenteditable="true"]') : null;
      if (cellP) {
        const savedR = selP.rangeCount ? selP.getRangeAt(0).cloneRange() : null;
        (async () => {
          for (const f of imgs) {
            try {
              let dataUrl = await new Promise((res, rej) => { const rd = new FileReader(); rd.onload = () => res(rd.result); rd.onerror = rej; rd.readAsDataURL(f); });
              if (pasteImgCompressOn()) {
                try { dataUrl = await compressPastedImageDataUrl(dataUrl, pasteImgQualityPct()); } catch (err) { }
              }
              const ext = extForDataUrl(dataUrl);
              const srcExt = String(f.name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
              const fname = (f.name && (srcExt === ext || (ext === 'jpg' && srcExt === 'jpeg'))) ? f.name : ('image-' + Date.now() + '.' + ext);
              const href = await saveAssetIfDesktop(dataUrl, fname);
              if (savedR) { const s2 = getSelection(); s2.removeAllRanges(); s2.addRange(savedR); }
              document.execCommand('insertHTML', false, `<img class="cell-img" src="${href}" alt="" style="max-width:100%;height:auto;vertical-align:middle;border-radius:4px;margin:2px 0">`);
            } catch (err) { toast('图片粘贴失败'); }
          }
          markDirty();
        })();
        return;
      }
      readImage(imgs[0], { fromPaste: true }); return;
    }
    const html = cd.getData('text/html');
    const text = cd.getData('text/plain');
    if (html) {
      e.preventDefault();
      const clean = sanitizeHTML(html);
      document.execCommand('insertHTML', false, clean);
      // 粘贴来的原生复选框统一成待办块
      const todoDone = normalizeTodos(ed);
      try { normalizeHeadingNumbers(ed); } catch (err) { }
      // 外部表格 / 图片已转成云猫块，补上列宽拖拽、图片缩放等交互绑定
      const converted = /class="[^"]*\b(table-blk|img-blk|code-blk|callout)\b/.test(clean);
      if (converted) initAllBlocks(ed);
      if (converted) toast('已把外部内容转成云猫组件');
      if (todoDone) toast('已把外部待办转成可勾选的待办块');
      markDirty();
      // 粘贴来的外部图片转存本地（临时签名 URL 会过期，避免变叉）
      setTimeout(() => { try { localizePastedImages(ed); } catch (e) { } }, 80);
    } else if (text) {
      e.preventDefault();
      if (pasteTodoLines(text)) { markDirty(); toast('已还原为待办'); return; }
      document.execCommand('insertText', false, text);
      markDirty();
    }
  });

  ed.addEventListener('dragover', e => { e.preventDefault(); });
  ed.addEventListener('drop', e => {
    const files = Array.from(e.dataTransfer.files || []);
    if (!files.length) return;
    e.preventDefault();
    const img = files.find(f => f.type.startsWith('image/'));
    if (img) { readImage(img); return; }
    files.forEach(f => insertFileBlock(f));
  });

  // selectionchange 会随每次光标移动触发（键盘、拖选都会连发）。
  // 里面 updateDocFmtState 要跑一串 queryCommandState（都会同步布局），
  // 直接执行会明显拖慢输入手感 —— 统一合并到下一帧，一帧最多算一次。
  let selRaf = 0;
  let bubbleTimer = 0;
  // 交互优化：区分「正在选」与「选完了」。
  // 拖选过程中（selectionchange 连发）用 150ms 防抖避免乱闪；mouseup / keyup 作为选择结束信号立即弹出。
  const scheduleBubble = (immediate) => {
    clearTimeout(bubbleTimer);
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !isInEditor(sel.anchorNode)) { hideBubble(); return; }
    if (immediate) { bubbleTimer = 0; maybeShowBubble(); return; }
    bubbleTimer = setTimeout(() => { bubbleTimer = 0; maybeShowBubble(); }, 150);
  };
  document.addEventListener('selectionchange', () => {
    if (selRaf) return;
    selRaf = requestAnimationFrame(() => {
      selRaf = 0;
      const inEd = isInEditor(getSelection().anchorNode);
      syncSelectAllClass();
      if (inEd) updateDocFmtState(); else hideBubble();
      if (inEd) scheduleBubble(); else { clearTimeout(bubbleTimer); bubbleTimer = 0; hideBubble(); }
    });
  });

  document.addEventListener('mousedown', e => {
    if (slashState.open && !slashEl().contains(e.target)) closeSlash();
  });

  ed.addEventListener('keyup', () => scheduleBubble(true));
  ed.addEventListener('mouseup', () => scheduleBubble(true));
  ed.addEventListener('scroll', () => { hideBubble(); if (slashState.open) positionSlash(); });
  $('#docWrap').addEventListener('scroll', () => { hideBubble(); if (slashState.open) positionSlash(); });
  // 点在正文下方/右侧空白（editor 之外的留白）时，把光标落到文末并新建空段，任何位置都能继续写
  $('#docWrap').addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('#editor,.blk-handle,.hfold,.toc-hd')) return;
    if (e.target.closest('a,button,input,select,textarea')) return;
    const ed = editor();
    if (!ed) return;
    e.preventDefault();
    const last = ed.lastElementChild;
    if (last && last.tagName === 'P' && !last.textContent.trim()) {
      placeCaretAtEnd(last);
    } else {
      const p = emptyP();
      ed.appendChild(p);
      placeCaretAtEnd(p);
      markDirty();
    }
    ed.focus();
  });
  window.addEventListener('resize', () => { hideBubble(); if (slashState.open) positionSlash(); });
}

let _emptyState = null;
let wordCountTimer = 0;
function updateEmptyState() {
  const ed = editor();
  if (!ed) return;
  // 快速判定：多块直接视为非空（清空后 DOM 会归一成 1 个空块）；单块只看首块内容 —— 避免大文档每次按键扫描全文 textContent
  let empty;
  const n = ed.childElementCount;
  if (n > 1) empty = false;
  else if (n === 0) empty = !(ed.textContent || '').trim();
  else {
    const first = ed.firstElementChild;
    const VOID = 'img,table,svg,canvas,.mm-blk,.fc-blk,.wb-blk,.db-blk,.code-blk,.img-blk,.table-blk,.callout,.todo-item,.file-blk,hr';
    if ((first.matches && first.matches(VOID)) || first.querySelector(VOID)) empty = false;
    else empty = !(first.textContent || '').trim();
  }
  if (empty === _emptyState) return;
  _emptyState = empty;
  ed.classList.toggle('is-empty', empty);
}

/* 首行多余空白块：contenteditable 有时会在文档开头留下一个删不掉的空段落
   （截图里标题下方那一大块空白），打开文档时统一清掉，退格/删除也能直接干掉。 */
function leadingBlankBlock(ed) {
  const b = ed && ed.firstElementChild;
  if (!b || !ed.children || ed.children.length < 2) return null;
  if (!/^(P|DIV|H1|H2|H3|H4|H5|H6|BLOCKQUOTE)$/.test(b.tagName)) return null;
  if (b.querySelector('img,table,svg,canvas,hr,input,button,video,iframe,.blk,.chip,.todo-item,.callout')) return null;
  if (b.textContent.replace(/[\u200B\s]/g, '') !== '') return null;
  return b;
}
function dropLeadingBlank(ed) {
  const b = leadingBlankBlock(ed);
  if (!b) return false;
  b.remove();
  try { updateEmptyState(); } catch (e) { }
  return true;
}

/* 简单 HTML 清洗（粘贴用） */
/* =========================================================
   外部文档粘贴增强：代码块、高亮块、@提及、字体清洗、图片转存本地
   ========================================================= */
/* 外部 pre/code → 云猫 .code-blk */
function normalizePastedCode(root) {
  const langs = (typeof LANGS !== 'undefined' && LANGS.length) ? LANGS : ['javascript','python','html','css','json','bash','sql','text'];
  Array.from(root.querySelectorAll('pre')).forEach(pre => {
    if (pre.closest('.code-blk')) return;
    const codeEl = pre.querySelector('code') || pre;
    const clsAll = String(pre.className || '') + ' ' + String(codeEl.className || '');
    const m = /(?:language|lang|code)-([a-z0-9+#]+)/i.exec(clsAll);
    const raw = (m && m[1] || '').toLowerCase();
    let lang = langs.find(l => l.toLowerCase() === raw) || 'text';
    if (raw === 'js') lang = langs.includes('javascript') ? 'javascript' : lang;
    if (raw === 'py') lang = langs.includes('python') ? 'python' : lang;
    const text = (codeEl.textContent || '').replace(/\n+$/, '');
    const wrap = document.createElement('div');
    wrap.className = 'blk code-blk';
    wrap.contentEditable = 'false';
    wrap.dataset.lang = lang;
    wrap.innerHTML = `<div class="code-head" contenteditable="false"><select contenteditable="false">${langs.map(l => `<option ${l === lang ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="code-head-acts" contenteditable="false"><button class="cbtn code-fold" data-codefold contenteditable="false" title="收起代码" aria-label="收起代码" aria-expanded="true">${CODE_FOLD_ICON}</button><button class="cbtn" data-copy contenteditable="false">复制</button></span></div><pre contenteditable="true" spellcheck="false"><code>${esc(text)}</code></pre>`;
    pre.replaceWith(wrap);
  });
}

/* 外部文档行内代码 → 云猫 code.inline（保留灰底圆角等行内代码格式） */
function normalizePastedInlineCode(root) {
  // 1) 标准 <code>（不在代码块内）统一补 class="inline"
  root.querySelectorAll('code').forEach(c => {
    if (c.closest('pre, .code-blk')) return;
    c.className = 'inline';
    c.removeAttribute('style');
  });
  // 2) 外部文档用 span 包裹的行内代码 → code.inline
  const sel = '.inline-code, [class*="inline-code"], [class*="inline_code"], [class*="inlineCode"], [class*="docx-code"], [class*="text-code"], [data-text-type="code"], [data-type="inline-code"], [data-type="inline_code"], [data-block-type="inline-code"], [data-block-type="inline_code"], [data-format="code"]';
  Array.from(root.querySelectorAll(sel)).forEach(el => {
    if (!el.parentNode) return;
    if (el.closest('pre, .code-blk, code.inline')) return;
    const txt = el.textContent || '';
    if (!txt.trim()) return;
    const code = document.createElement('code');
    code.className = 'inline';
    code.textContent = txt;
    el.replaceWith(code);
  });
}

/* 外部文档高亮块（callout）→ 云猫 .callout */
function normalizePastedCallouts(root) {
  const sel = '[data-block-type="callout"], [data-block-type="highlight"], .callout, .callout-block, .docx-callout';
  Array.from(root.querySelectorAll(sel)).forEach(el => {
    if (el.closest('.callout')) return;
    if (el.querySelector('table, .table-blk, .img-blk')) return;
    const cls = String(el.className || '') + ' ' + String(el.getAttribute('data-block-type') || '');
    const type = /warn|caution/i.test(cls) ? 'warn' : (/danger|error/i.test(cls) ? 'danger' : 'tip');
    const html = (el.innerHTML || '').trim() || '<br>';
    const wrap = document.createElement('div');
    wrap.className = 'callout ' + type;
    wrap.dataset.callout = type;
    wrap.innerHTML = `<span class="c-emoji" contenteditable="false">💡</span><div class="c-body" contenteditable="true">${html}</div>`;
    el.replaceWith(wrap);
  });
}

/* 外部文档 @提及 → 云猫人员 chip；「引用文档 / @文档」保持为蓝色文档链接，不转人员胶囊 */
function normalizePastedMentions(root) {
  const MENTION_CLS = /mention|at-user|user-mention|docx-user|doc-user/i;
  const DOC_REF_ATTRS = ['data-doc-token', 'data-doc-id', 'data-docx-token', 'data-file-token', 'data-obj-token', 'data-doc-url', 'data-wiki-token', 'data-doc-type', 'data-doc-node-token', 'data-file-id'];
  const DOC_REF_CLS = /doc[-_]?(ref|link|mention|card|token|block|biz)|mention[-_]?(doc|file)|docx[-_]?doc|docx[-_]?link|docx[-_]?block|docx[-_]?ref|wiki[-_]?link|block[-_]?link|cloud[-_]?doc|inline[-_]?doc/i;
  // 人员提及的明确特征：带用户属性 / 头像 / 文本以 @ 开头
  const USER_ATTRS = ['data-user-id', 'data-uid', 'data-user-name', 'data-username'];
  // 已知联系人名单（先建好，后续判断「不像人名」时要用）
  const knownPeople = new Set();
  (state && state.people || []).forEach(n => n && knownPeople.add(n));
  Object.keys((state && state.peopleInfo) || {}).forEach(n => n && knownPeople.add(n));
  (typeof contactsModuleContacts !== 'undefined' ? (contactsModuleContacts || []) : []).forEach(c => c && c.name && knownPeople.add(c.name));
  const NAME_RE = /^[^\s@【】\[\]（）(){}<>《》:：,，。；;·]{1,16}$/;
  // 像人名：2–4 个纯中文，或在已知联系人名单里
  const personLike = txt => {
    const t = String(txt || '').trim().replace(/^@+\s*/, '');
    if (!t || !NAME_RE.test(t)) return false;
    return /^[\u4e00-\u9fa5]{2,4}$/.test(t) || knownPeople.has(t);
  };
  const hasDocIco = el => !!el.querySelector && !!el.querySelector('svg, img, [class*="doc-ico"], [class*="doc-icon"], [class*="file-icon"], [class*="link-icon"], [class*="docx-icon"], [class*="block-icon"], use[href*="doc"], use[href*="file"]');
  const isDocRef = el => {
    if (!el || !el.getAttribute) return false;
    const cls = String(el.className || '');
    const txt = (el.textContent || '').trim();
    // 明确的人员语义，直接判定不是文档引用（防误伤 @ 提及）
    if (USER_ATTRS.some(a => el.hasAttribute(a))) return false;
    if (/^@/.test(txt)) return false;
    const hasUserAv = !!el.querySelector && !!el.querySelector('[class*="avatar"], [class*="user-avatar"]');
    if (hasUserAv) return false;
    if (el.matches && el.matches('a[href]')) return true;
    if (el.closest && el.closest('a[href]')) return true;
    if (DOC_REF_ATTRS.some(a => el.hasAttribute(a))) return true;
    if (DOC_REF_CLS.test(cls)) return true;
    const dt = String(el.getAttribute('data-type') || el.getAttribute('data-obj-type') || '');
    if (/^(doc|docx|file|wiki|link)$/i.test(dt)) return true;
    // 内部带文档图标且文本不以 @ 开头：视为文档引用
    if (hasDocIco(el) && txt) return true;
    // 外部文档的「引用文档」也会用 mention 类（如 docx-mention）序列化：不带 @、无用户属性、标题不像人名 → 文档引用而非人员胶囊
    if (txt && (MENTION_CLS.test(cls) || el.hasAttribute('data-mention')) && !personLike(txt)) return true;
    return false;
  };
  // 先把文档引用统一成蓝色文档链接样式（保留标题；有 URL 时输出 <a> 可点击打开）
  const DOC_REF_SEL = '[data-doc-token],[data-doc-id],[data-docx-token],[data-file-token],[data-obj-token],[data-doc-url],[data-wiki-token],[data-doc-node-token],[data-file-id],' +
    '[class*="doc-link"],[class*="doc-ref"],[class*="doc-mention"],[class*="mention-doc"],[class*="docx-doc"],[class*="docx-link"],[class*="docx-mention"],[class*="doc-block"],[class*="docx-block"],' +
    '[class*="wiki-link"],.mention,[data-mention],[data-type="doc"],[data-type="docx"],[data-type="file"]';
  const docRefEls = Array.from(root.querySelectorAll(DOC_REF_SEL)).filter(el => {
    if (el.closest('.doc-ref-link, .code-blk, .callout, .cc-person')) return false;
    return !(el.parentElement && el.parentElement.closest(DOC_REF_SEL));
  });
  docRefEls.forEach(el => {
    if (!isDocRef(el)) return;
    const title = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!title) return;
    const href = el.getAttribute('href') || el.getAttribute('data-href') || el.getAttribute('data-doc-url') || el.getAttribute('data-url') || '';
    const token = el.getAttribute('data-doc-token') || el.getAttribute('data-doc-id') || el.getAttribute('data-docx-token') || el.getAttribute('data-file-token') || '';
    const ico = '<span class="doc-ref-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5h8l4 4V20a1.5 1.5 0 01-1.5 1.5h-10A1.5 1.5 0 015 20V5a1.5 1.5 0 011-1.5z"/><path d="M14 3.5V8h4M8.5 12.5h7M8.5 16h5"/></svg></span>';
    let node;
    if (/^https?:\/\//i.test(href)) {
      node = document.createElement('a');
      node.className = 'doc-ref-link';
      node.setAttribute('href', href);
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener');
      node.setAttribute('contenteditable', 'false');
    } else {
      node = document.createElement('span');
      node.className = 'doc-ref-link';
      node.setAttribute('contenteditable', 'false');
      if (token) node.setAttribute('data-doc-token', token);
    }
    node.innerHTML = ico + '<span class="doc-ref-t">' + esc(title) + '</span>';
    el.replaceWith(node);
  });
  const realMention = el => {
    if (isDocRef(el)) return false;
    const cls = String(el.className || '');
    const txt = (el.textContent || '').trim();
    const hasUser = USER_ATTRS.some(a => el.hasAttribute(a));
    const atTxt = /^@/.test(txt);
    if (MENTION_CLS.test(cls)) {
      if (atTxt || hasUser) return true;
      return personLike(txt);   // 无 @ 且无用户属性：只有像人名才算人员提及
    }
    if (el.hasAttribute('data-mention')) return atTxt || hasUser || personLike(txt);
    if (el.hasAttribute('data-user-id') || el.hasAttribute('data-uid')) {
      return atTxt || /user|mention/i.test(cls);
    }
    return false;
  };
  const isCand = el => {
    if (el.closest && el.closest('.doc-ref-link')) return false;
    if (isDocRef(el)) return false;
    if (realMention(el)) return true;
    const t = (el.textContent || '').trim();
    // 普通 @xxx 文本（span 内且整段只有一个 @xxx）；不带 mention 语义的 data-name/data-uid 不算（在线文档链接不带 @）
    return el.tagName === 'SPAN' && !el.querySelector('img, table') && t.length <= 25 && /^@\S/.test(t) && !/\s/.test(t.slice(1));
  };
  const cands = Array.from(root.querySelectorAll('span, a, [data-user-id], [data-mention], [data-uid], [data-user-name]')).filter(isCand);
  const toChip = name => {
    const chip = document.createElement('span');
    chip.className = 'cc-chip cc-person';
    chip.setAttribute('contenteditable', 'false');
    chip.dataset.person = name;
    chip.innerHTML = (typeof personInner === 'function') ? personInner(name) : esc(name);
    return chip;
  };
  cands.forEach(el => {
    if (el.closest('.cc-person, .doc-ref-link, .code-blk, .callout, a')) return;
    // 只处理最内层的候选（外层 span 包内层 span 时避免整块被替换）
    if (cands.some(o => o !== el && el.contains(o))) return;
    const cls = String(el.className || '');
    const txt = (el.textContent || '').trim();
    if (!txt || txt.length > 26 || txt.includes('\n')) return;
    const re = /^@\s*([^\s@]{1,24})$/;
    const m = re.exec(txt);
    const isReal = realMention(el);
    if (!isReal && !m) return;   // 仅「明确的 mention 元素」或「@xxx 文本」才转
    const attrName = isReal ? String(el.getAttribute('data-name') || el.getAttribute('data-user-name') || el.getAttribute('data-username') || '').trim() : '';
    let name = (m && m[1]) || attrName;
    if (!name && isReal) name = txt.replace(/^@+\s*/, '');
    // 名字必须像人名：不含括号/空白/冒号等标点（防止把「【V1.255】物流指数二期优化」这类链接标题当人）
    if (!name || !NAME_RE.test(name)) return;
    el.replaceWith(toChip(name));
  });
  // 纯文本里的「@已知联系人」：拆文本节点转胶囊（名单来自 state.people / peopleInfo / 联系人模块）
  const names = knownPeople;
  const list = Array.from(names).filter(n => n.length >= 2 && n.length <= 20).sort((x, y) => y.length - x.length);
  if (!list.length) return;
  const before = /[\s(（\[【,，。；;:：、>]/;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (!n.nodeValue || n.nodeValue.indexOf('@') < 0) return NodeFilter.FILTER_REJECT;
      const p = n.parentElement;
      if (!p || p.closest('.cc-person, .doc-ref-link, a, .code-blk, .callout')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const targets = [];
  let tn; while ((tn = walker.nextNode())) targets.push(tn);
  targets.forEach(node => {
    const raw = node.nodeValue || '';
    const out = []; let cur = 0; let at = 0; let changed = false;
    for (;;) {
      const idx = raw.indexOf('@', at);
      if (idx < 0) break;
      const prev = idx > 0 ? raw[idx - 1] : '';
      if (prev && !before.test(prev)) { at = idx + 1; continue; }
      const rest = raw.slice(idx + 1);
      const hit = list.find(n => rest.startsWith(n));
      if (!hit) { at = idx + 1; continue; }
      const end = idx + 1 + hit.length;
      const nextCh = raw[end] || '';
      if (nextCh && /[\w\u4e00-\u9fa5]/.test(nextCh)) { at = idx + 1; continue; }
      if (cur < idx) out.push(document.createTextNode(raw.slice(cur, idx)));
      out.push(toChip(hit));
      cur = end; at = end; changed = true;
    }
    if (!changed) return;
    if (cur < raw.length) out.push(document.createTextNode(raw.slice(cur)));
    const frag = document.createDocumentFragment();
    out.forEach(x => frag.appendChild(x));
    node.parentNode.replaceChild(frag, node);
  });
}

/* 清理外部文档带来的字体名 / 极端字号，保留颜色与高亮 */
function normalizePastedFontStyles(root) {
  root.querySelectorAll('[style]').forEach(el => {
    if (!el.style) return;
    el.style.fontFamily = '';
    const fs = parseFloat(el.style.fontSize || '');
    if (fs > 0) el.style.fontSize = Math.min(26, Math.max(11, fs)) + 'px';
    if (!el.getAttribute('style')) el.removeAttribute('style');
  });
}

/* 外部图片（临时签名 URL / blob / data）转存到本地 assets，避免过期变叉 */
function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const rd = new FileReader();
    rd.onload = () => resolve(rd.result);
    rd.onerror = reject;
    rd.readAsDataURL(blob);
  });
}
/* 复制外部文档粘贴图片：按设置自动缩放（最长边 1920px）+ 按质量重编码，避免原图过大 */
const PASTE_IMG_MAX_EDGE = 1920;
function pasteImgCompressOn() {
  return !state.settings || state.settings.pasteImageCompress !== false;
}
function pasteImgQualityPct() {
  const q = Number(state.settings && state.settings.pasteImageQuality);
  return Number.isFinite(q) && q > 0 ? Math.max(40, Math.min(95, Math.round(q))) : 80;
}
function extForDataUrl(dataUrl) {
  const m = /^data:image\/([a-z0-9+.-]+);/i.exec(String(dataUrl || ''));
  const t = (m ? m[1] : 'png').toLowerCase();
  if (t === 'jpeg') return 'jpg';
  if (t === 'svg+xml') return 'svg';
  return t.replace(/[^a-z0-9]/g, '') || 'png';
}
function loadImageFromDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = dataUrl;
  });
}
async function compressPastedImageDataUrl(dataUrl, qualityPct) {
  if (!/^data:image\//i.test(String(dataUrl || ''))) return dataUrl;
  const m = /^data:image\/([a-z0-9+.-]+)[;,]/i.exec(dataUrl);
  const srcType = (m ? m[1] : '').toLowerCase();
  if (srcType === 'gif' || srcType === 'svg+xml') return dataUrl; // 保留动图 / 矢量图
  let img;
  try { img = await loadImageFromDataUrl(dataUrl); } catch (e) { return dataUrl; }
  const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
  if (!w0 || !h0) return dataUrl;
  const scale = Math.min(1, PASTE_IMG_MAX_EDGE / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
  const origLen = dataUrl.length;
  // 小图且不需要缩放就不重编码，避免无意义画质损失
  if (scale === 1 && origLen < 260 * 1024) return dataUrl;
  const q = Math.max(0.4, Math.min(0.95, (Number(qualityPct) || 80) / 100));
  let hasAlpha = false;
  if (srcType === 'png' || srcType === 'webp') {
    try {
      const p = document.createElement('canvas'); p.width = 48; p.height = 48;
      const pc = p.getContext('2d'); pc.drawImage(img, 0, 0, 48, 48);
      const d = pc.getImageData(0, 0, 48, 48).data;
      for (let i = 3; i < d.length; i += 4) { if (d[i] < 250) { hasAlpha = true; break; } }
    } catch (e) { }
  }
  const cvs = document.createElement('canvas'); cvs.width = w; cvs.height = h;
  const ctx = cvs.getContext('2d'); if (!ctx) return dataUrl;
  let outType = 'image/jpeg';
  if (hasAlpha) {
    let webpOk = false;
    try { const t = document.createElement('canvas'); t.width = t.height = 1; webpOk = t.toDataURL('image/webp').indexOf('data:image/webp') === 0; } catch (e) { }
    outType = webpOk ? 'image/webp' : 'image/png';
  }
  if (outType === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); }
  ctx.drawImage(img, 0, 0, w, h);
  let out = '';
  try { out = outType === 'image/png' ? cvs.toDataURL('image/png') : cvs.toDataURL(outType, q); } catch (e) { return dataUrl; }
  if (!out || out.indexOf('data:image/') !== 0) return dataUrl;
  if (scale === 1 && out.length >= origLen) return dataUrl; // 压缩后反而更大则保留原图
  return out;
}
async function localizePastedImageData(dataUrl) {
  let d = dataUrl;
  if (pasteImgCompressOn()) {
    try { d = await compressPastedImageDataUrl(d, pasteImgQualityPct()); } catch (e) { }
  }
  return await saveAssetIfDesktop(d, 'img-' + Date.now() + '.' + extForDataUrl(d));
}
async function localizeImageSrc(src) {
  if (!src) return '';
  if (src.startsWith('asset://')) return '';
  if (src.startsWith('data:')) return await localizePastedImageData(src);
  if (src.startsWith('blob:')) {
    try {
      const r = await fetch(src);
      const b = await r.blob();
      const d = await blobToDataURL(b);
      return await localizePastedImageData(d);
    } catch (e) { return ''; }
  }
  if (/^https?:/i.test(src)) {
    const wantCompress = pasteImgCompressOn();
    if (inTauriShell()) {
      try {
        if (wantCompress) {
          // 桌面壳下载原图字节返回 data URL → 前端压缩 → 再存本地
          const data = await tauriInvoke('fetch_image', { url: src, asData: true });
          if (data) return await localizePastedImageData(data);
        } else {
          const href = await tauriInvoke('fetch_image', { url: src });
          if (href) return href;
        }
      } catch (e) { /* 回退后端原图下载 / 前端下载 */ }
      if (wantCompress) {
        try {
          const href = await tauriInvoke('fetch_image', { url: src });
          if (href) return href;
        } catch (e) { }
      }
    }
    try {
      const r = await fetch(src, { mode: 'cors', credentials: 'omit' });
      if (r.ok) {
        const b = await r.blob();
        const d = await blobToDataURL(b);
        return await localizePastedImageData(d);
      }
    } catch (e) { }
  }
  return '';
}
async function localizePastedImages(scope) {
  const root = scope || editor();
  if (!root) return 0;
  const imgs = Array.from(root.querySelectorAll('img[data-paste-img]'));
  if (!imgs.length) return 0;
  let saved = 0, failed = 0;
  for (const img of imgs) {
    if (!img.isConnected) continue;
    const src = img.getAttribute('src') || '';
    if (!src) continue;
    img.removeAttribute('data-paste-img');
    try {
      const next = await localizeImageSrc(src);
      if (next && next !== src) { img.setAttribute('src', next); saved++; }
      else if (!next && /^https?:/i.test(src)) failed++;
    } catch (e) { failed++; }
  }
  if (saved || failed) {
    markDirty();
    if (saved && failed) toast(`已把 ${saved} 张图片保存到本地，${failed} 张下载失败`);
    else if (saved) toast(`已把 ${saved} 张图片保存到本地`);
    else if (failed) toast('图片下载失败，链接可能已过期');
  }
  return saved;
}

/* 外部文字链接：确保 <a href> 保留；各种伪链接（data-href / data-url / class 含 link 等）转成真正的 <a href>。
   外部文档剪贴板有时把超链接序列化成没有 href 的 <a>、<span class="link">，或把 URL 塞在 data-* 属性里，
   旧逻辑只认 span[data-href]/span[data-link]/span[data-url]，其余会退化成纯文字；现统一归一化。 */
function normalizePastedLinks(root) {
  const URL_RE = /^(https?:\/\/|mailto:|tel:|#)/i;
  const cleanUrl = v => {
    let s = String(v == null ? '' : v).trim().replace(/^["'<\s]+|["'>\s]+$/g, '');
    if (!s || s === '#' || /^javascript:/i.test(s)) return '';
    if (s.startsWith('//')) s = 'https:' + s;
    if (!URL_RE.test(s) && /^(www\.)?[\w-]+(\.[\w-]+)+(\/|\?|#|$)/.test(s)) s = 'https://' + s;   // 省略协议的网址
    return URL_RE.test(s) ? s : '';
  };
  const fromBlob = v => {   // URL 被塞进 JSON / URL-encoded 字符串里的情况
    const s = String(v || '');
    if (!s) return '';
    let t = s;
    try { if (/%3A%2F%2F|%253A/i.test(s)) t = decodeURIComponent(s); } catch (e) { }
    const m = /https?%3A%2F%2F[^\s"'<>]+/i.exec(t) || /https?:\/\/[^\s"'<>\\]+/.exec(t);
    if (!m) return '';
    let u = m[0];
    try { if (/^https?%3A/i.test(u)) u = decodeURIComponent(u); } catch (e) { }
    return cleanUrl(u);
  };
  const LINK_ATTRS = ['href', 'data-href', 'data-link', 'data-url', 'data-link-url', 'data-url-encoded', 'data-unfolded-link', 'data-target-url', 'data-origin-url'];
  const pickHref = el => {
    if (!el || !el.getAttribute) return '';
    for (const a of LINK_ATTRS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const u = cleanUrl(v) || fromBlob(v);
      if (u) return u;
    }
    return '';
  };
  const mark = a => { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); };
  // 1) <a> 补 href（常见 <a data-href> / 缺 href / URL 在 data-* 属性里）
  Array.from(root.querySelectorAll('a')).forEach(a => {
    if (a.closest('.wiki-link, .doc-ref-link, .cc-chip, .file-blk, .code-blk')) return;
    const href = pickHref(a);
    if (href) { a.setAttribute('href', href); mark(a); }
  });
  // 2) 伪链接容器 → <a href>：带链接类属性或 class 含 link / hyperlink 的元素，且内部没有真链接
  const PSEUDO_SEL = LINK_ATTRS.filter(a => a !== 'href').map(a => `[${a}]`).join(',') + ',[class*="link"],[class*="hyperlink"],[class*="url-text"]';
  Array.from(root.querySelectorAll(PSEUDO_SEL)).forEach(el => {
    if (el.closest('a, .doc-ref-link, .wiki-link, .cc-chip, .file-blk, .code-blk')) return;
    if (el.querySelector('a[href]')) return;
    const href = pickHref(el);
    const txt = (el.textContent || '').trim();
    if (!href || !txt) return;
    const a = document.createElement('a');
    a.setAttribute('href', href);
    while (el.firstChild) a.appendChild(el.firstChild);   // 保留原始文字样式（颜色 / 加粗等）
    mark(a);
    el.replaceWith(a);
  });
}
/* 外部文档的「带序号标题」复制出来是 ol > li > hN，外部文档里显示的是单级序号 1. / 2. / 3.（各层级各自顺排）。
   云猫原生带序号标题按层级拼多级（h1=3. / h2=3.1），直接套用会把顶层的 h2 垫成 1.1。
   粘贴时给这类外部标题打 data-flat-num，编号按外部文档原样单级显示，后续手工重新/继续/修改编号仍可用。 */
/* 外部文档复制的列表会带内联 style="list-style-type: decimal / disc / ..."，
   会覆盖 .editor ul/ol 的 list-style:none，导致原生 ::marker 与云猫自绘的 ::before 序号/圆点同时显示（双序号、双圆点）。
   粘贴清洗时移除外部列表的内联 list-style* 样式，统一由云猫自己的列表标记渲染。 */
function stripPastedListStyles(root) {
  root.querySelectorAll('ul,ol,li').forEach(el => {
    const raw = el.getAttribute('style');
    if (!raw || !/list-style/i.test(raw)) return;
    try {
      el.style.removeProperty('list-style');
      el.style.removeProperty('list-style-type');
      el.style.removeProperty('list-style-image');
      el.style.removeProperty('list-style-position');
    } catch (err) { }
    const left = (el.getAttribute('style') || '').replace(/(?:^|;)\s*list-style(?:-[a-z-]+)?\s*:[^;]*/gi, ';').replace(/^;+|;+$/g, '').trim();
    if (left) el.setAttribute('style', left); else el.removeAttribute('style');
  });
}
function markPastedHeadingNumbers(root) {
  root.querySelectorAll('ol > li > h1, ol > li > h2, ol > li > h3, ol > li > h4, ol > li > h5, ol > li > h6').forEach(h => {
    h.setAttribute('data-flat-num', '1');
  });
}
function sanitizeHTML(html) {
  const tpl = document.createElement('div');
  tpl.innerHTML = html;
  tpl.querySelectorAll('script,style,iframe,meta,link,object,embed,form').forEach(n => n.remove());
  tpl.querySelectorAll('*').forEach(n => {
    Array.from(n.attributes).forEach(a => {
      if (/^on/i.test(a.name) || (a.name === 'style' && /position|expression|url\(/i.test(a.value))) n.removeAttribute(a.name);
      if (a.name === 'href' && /^javascript:/i.test(a.value)) n.removeAttribute('href');
      if (a.name === 'src' && /^javascript:/i.test(a.value)) n.removeAttribute('src');
    });
  });
  // 从外部文档 / 网页复制来的原生表格与图片，转成云猫自己的块组件
  normalizePastedTables(tpl);
  normalizePastedImages(tpl);
  normalizePastedCode(tpl);
  normalizePastedInlineCode(tpl);
  normalizePastedCallouts(tpl);
  normalizePastedLinks(tpl);
  normalizePastedMentions(tpl);
  stripPastedListStyles(tpl);
  markPastedHeadingNumbers(tpl);
  normalizePastedFontStyles(tpl);
  // 标记外部图片：粘贴后异步转存本地（临时图片链接会过期）
  tpl.querySelectorAll('img').forEach(im => im.setAttribute('data-paste-img', '1'));
  return tpl.innerHTML;
}

/* 外部表格 → .table-blk：保留单元格里的富文本，补齐 colgroup / 工具条 / 加行加列按钮。
   只转最外层 table，嵌套表格留在单元格里，避免把结构拆散。 */
function normalizePastedTables(root) {
  const tables = Array.from(root.querySelectorAll('table'))
    .filter(t => !t.parentElement?.closest('table') && !t.closest('.table-blk'));
  tables.forEach(table => {
    const firstRow = table.querySelector('tr');
    const n = firstRow ? firstRow.cells.length : 0;
    if (!n) { table.remove(); return; }
    // 外部文档表格列宽：清 style 前先读 colgroup col 或首行单元格的宽度。
    // 统一换算成 px 并给每列保底宽度 —— 旧做法按比例压进 100% 容器，宽表（或带超窄列的表）
    // 粘进较窄的笔记栏后，窄列会被挤到十几像素、逐字换行、整行高度暴涨；
    // 现在按 px 保留原宽、窄列抬到可读下限，总宽超出容器时由 .tbl-scroll 横向滚动（可以左右拖）。
    const readW = el => {
      const st = el.getAttribute('style') || '';
      const m = /(?:^|;)\s*width\s*:\s*([\d.]+)\s*(px|%)?/i.exec(st);
      const attr = el.getAttribute('width');
      const raw = m ? parseFloat(m[1]) : (attr ? parseFloat(attr) : 0);
      if (!(raw > 0)) return null;
      return { raw, isPct: (m && m[2] === '%') || String(attr || '').includes('%') };
    };
    let widths = Array.from(table.querySelectorAll('colgroup col')).map(readW);
    if (widths.length !== n || !widths.every(Boolean)) {
      const cells0 = firstRow ? Array.from(firstRow.cells) : [];
      const w2 = cells0.map(readW);
      widths = (cells0.length === n && w2.every(Boolean)) ? w2 : null;
    }
    const TBL_MIN_COL = 72;
    const edEl = document.getElementById('editor');
    const containerW = (() => {
      if (!edEl) return 760;
      let w = edEl.clientWidth || 0;
      try { const cs = getComputedStyle(edEl); w = w - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0); } catch (e) { }
      return Math.max(320, Math.min(1200, w || 760));
    })();
    let pxW = null;
    if (widths) pxW = widths.map(w => w.isPct ? w.raw / 100 * containerW : w.raw);
    if (!pxW) {
      // 兜底：没有宽度信息时按每列内容长度估算（取所有行里最长的那格），并保证不低于可读下限
      const lenOf = i => {
        let mx = 0;
        Array.from(table.rows).forEach(r => { const c = r.cells[i]; if (c) mx = Math.max(mx, (c.textContent || '').trim().length); });
        return mx;
      };
      pxW = Array.from({ length: n }, (_, i) => Math.max(96, Math.min(360, lenOf(i) * 15 + 32)));
    }
    pxW = pxW.map(w => Math.max(TBL_MIN_COL, Number(w) > 0 ? Number(w) : TBL_MIN_COL));   // 只保底、不封顶：宽列保留原宽，超出容器交给横向滚动
    let totalPx = pxW.reduce((a, b) => a + b, 0);
    if (totalPx < containerW) {           // 比容器窄：等比放大铺满，观感和原来一致
      const k = containerW / totalPx;
      pxW = pxW.map(w => w * k);
    }
    pxW = pxW.map(w => Math.round(w));
    totalPx = pxW.reduce((a, b) => a + b, 0);
    // 外部表格常带固定宽度 / 内联样式，清掉（宽度改由 colgroup 的 px 值 + table.style.width 控制）
    table.removeAttribute('style');
    table.removeAttribute('width');
    table.querySelectorAll('colgroup').forEach(c => c.remove());
    table.querySelectorAll('[style]').forEach(c => c.removeAttribute('style'));
    table.querySelectorAll('td,th').forEach(c => {
      c.setAttribute('contenteditable', 'true');
      c.removeAttribute('width');
    });
    // 表格内图片统一按单元格图片（可单击选中、双击看大图）
    table.querySelectorAll('td img, th img').forEach(im => im.classList.add('cell-img'));
    const cg = document.createElement('colgroup');
    pxW.forEach(w => {
      const col = document.createElement('col');
      col.style.width = w + 'px';
      cg.appendChild(col);
    });
    table.insertBefore(cg, table.firstChild);
    table.style.tableLayout = 'fixed';
    table.style.width = totalPx + 'px';

    const blk = document.createElement('div');
    blk.className = 'blk table-blk';
    blk.contentEditable = 'false';
    const tools = document.createElement('div');
    tools.className = 'tbl-tools';
    tools.contentEditable = 'false';
    tools.innerHTML = '<button data-tbl="row" title="在下方插入行">＋行</button>' +
      '<button data-tbl="col" title="在右侧插入列">＋列</button>' +
      '<button data-tbl="delrow" title="删除当前行">－行</button>' +
      '<button data-tbl="delcol" title="删除当前列">－列</button>' +
    '<button data-tbl="headcolor" title="设置表头底色">表头色</button>' +
    '<button data-tbl="cellbg" title="设置当前单元格底色"><i class="tbl-fill-ico"></i>填充</button>' +
    '<button class="del" data-tbl="del" title="删除表格">删除</button>';
    const scroller = document.createElement('div');
    scroller.className = 'tbl-scroll';
    table.parentNode.insertBefore(blk, table);
    scroller.appendChild(table);
    blk.appendChild(tools);
    blk.appendChild(scroller);
    const addCol = document.createElement('button');
    addCol.className = 'tbl-add-col'; addCol.contentEditable = 'false';
    addCol.dataset.tbl = 'addcolend'; addCol.title = '在右侧添加一列'; addCol.textContent = '＋';
    const addRow = document.createElement('button');
    addRow.className = 'tbl-add-row'; addRow.contentEditable = 'false';
    addRow.dataset.tbl = 'addrowend'; addRow.title = '在下方添加一行'; addRow.textContent = '＋';
    blk.appendChild(addCol); blk.appendChild(addRow);
  });
}

/* 外部图片 → .img-blk：转成可缩放、可并排的图片块。
   表格单元格里的图片保持原样，避免破坏表格编辑。 */
function normalizePastedImages(root) {
  Array.from(root.querySelectorAll('img'))
    .filter(im => !im.closest('.img-blk') && !im.closest('td,th') && (im.getAttribute('src') || im.getAttribute('data-src')))
    .forEach(im => {
      const fig = document.createElement('figure');
      fig.className = 'blk img-blk';
      fig.contentEditable = 'false';
      const img = document.createElement('img');
      img.src = im.getAttribute('src') || im.getAttribute('data-src');
      // 不要沿用剪贴板的 alt（常常就是文件名或 "image"）：图片加载失败时会把它当文字显示出来
      img.alt = '';
      // 粘贴的图片按原尺寸、默认左对齐显示，不生成 image 之类的默认图注
      fig.dataset.w = 'orig';
      fig.appendChild(img);
      im.parentNode.replaceChild(fig, im);
    });
}

/* =========================================================
   日期控件 / 人员控件（正文里输入 @ 唤起）
   ========================================================= */
let chipPopEl = null;
let chipPopCleanup = null;
let pendingAtRange = null;

function todayISO(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function fmtDateCN(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return iso || '';
  // 当前年份不显示年份，只显示「12月12日」，减少冗余
  const nowY = new Date().getFullYear();
  return +m[1] === nowY ? `${+m[2]}月${+m[3]}日` : `${m[1]}年${+m[2]}月${+m[3]}日`;
}
function colorForName(s) {
  let h = 0;
  for (let i = 0; i < (s || '').length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return `hsl(${h},56%,46%)`;
}
function personInner(name) {
  return `<span class="cc-avatar" style="--c:${colorForName(name)}">${esc((name || '').slice(0, 1))}</span>${esc(name)}`;
}
/* 只返回头像圆本身（弹窗头部用，避免姓名重复出现两次） */
function avatarHTML(name) {
  return `<span class="cc-avatar" style="--c:${colorForName(name)}">${esc((name || '').slice(0, 1))}</span>`;
}
/* 人员来源：显式记录 + 扫描已有文档里的人员控件，换设备也不丢 */
function collectPeople() {
  const set = new Set(state.people || []);
  (state.docs || []).forEach(d => {
    const re = /data-person="([^"]*)"/g;
    let m;
    while ((m = re.exec(d.content || ''))) if (m[1]) set.add(m[1]);
  });
  return Array.from(set);
}
function rememberPerson(name) {
  state.people = state.people || [];
  if (!state.people.includes(name)) state.people.push(name);
}

/* 从任意节点向上找它所属的 chip（限定在编辑器内） */
/* 原子组件：日期/人员 chip、图片块。命中则整块删除，不允许逐字删内部内容。 */
function atomAncestor(n) {
  const el = n && n.nodeType === 3 ? n.parentNode : n;
  if (!el || !el.closest) return null;
  if (el.closest('figcaption')) return null;   // 图片说明文字按普通文本编辑
  const c = el.closest('.cc-chip, .img-blk');
  return c && isInEditor(c) ? c : null;
}
function isAtom(n) {
  return !!(n && n.nodeType === 1 && n.classList &&
    (n.classList.contains('cc-chip') || n.classList.contains('img-blk')));
}
const isBlankText = n => !!(n && n.nodeType === 3 && !n.nodeValue.replace(/\u00A0/g, ''));
/* 判断这次退格 / 删除是否应整块移除某个原子组件 */
function chipToDelete(dir) {
  const sel = getSelection();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  // 0) 选区与组件有交集（哪怕只选中内部一部分），也一律整块删
  if (!r.collapsed) {
    return atomAncestor(r.startContainer) || atomAncestor(r.endContainer) || atomAncestor(r.commonAncestorContainer);
  }
  // 1) 光标落在组件内部（WKWebView 允许把光标放进 contenteditable=false 的元素里）
  const inside = atomAncestor(r.startContainer);
  if (inside) return inside;
  const node = r.startContainer, off = r.startOffset;
  if (dir < 0) {
    if (node.nodeType === 3) {
      // 光标前还有可见文字：按常规删字
      if (node.nodeValue.slice(0, off).replace(/\u00A0|\s/g, '')) return null;
      const prev = off > 0 ? node.previousSibling : (() => {
        let p = node.previousSibling;
        while (isBlankText(p)) p = p.previousSibling;
        return p;
      })();
      if (isAtom(prev)) return prev;
      return null;
    }
    let prev = node.childNodes[off - 1] || null;
    if (isAtom(prev)) return prev;
    if (isBlankText(prev)) {
      let p2 = prev.previousSibling;
      while (isBlankText(p2)) p2 = p2.previousSibling;
      if (isAtom(p2)) return p2;
    }
    // 光标在块首（如图片后那个空段落的开头）：前一个兄弟是原子也整块删
    if (off === 0) {
      let pb = node.previousSibling;
      while (isBlankText(pb)) pb = pb.previousSibling;
      if (isAtom(pb)) return pb;
    }
    return null;
  }
  // Delete（向后删）
  if (node.nodeType === 3) {
    if (node.nodeValue.slice(off).replace(/\u00A0|\s/g, '')) return null;
    let next = node.nextSibling;
    while (isBlankText(next)) next = next.nextSibling;
    if (isAtom(next)) return next;
    return null;
  }
  let next = node.childNodes[off] || null;
  if (isAtom(next)) return next;
  if (isBlankText(next)) {
    let n2 = next.nextSibling;
    while (isBlankText(n2)) n2 = n2.nextSibling;
    if (isAtom(n2)) return n2;
  }
  // 光标在块尾：后一个兄弟是原子也整块删
  if (off === node.childNodes.length) {
    let nb = node.nextSibling;
    while (isBlankText(nb)) nb = nb.nextSibling;
    if (isAtom(nb)) return nb;
  }
  return null;
}
function removeChip(chip) {
  // 连同紧随其后的 &nbsp; 一起清掉，避免留下孤立空格
  let sib = chip.nextSibling;
  if (sib && sib.nodeType === 3 && sib.nodeValue === '\u00A0') {
    const t = sib; sib = sib.nextSibling; t.remove();
  }
  const parent = chip.parentNode;
  chip.remove();
  const r = document.createRange();
  if (sib && sib.parentNode === parent) r.setStart(sib, 0);
  else if (parent) { r.selectNodeContents(parent); r.collapse(false); }
  r.collapse(true);
  restoreRange(r);
  markDirty();
}
function closeChipPop(keepAtRange) {
  if (chipPopEl) { chipPopEl.remove(); chipPopEl = null; }
  if (chipPopCleanup) { chipPopCleanup(); chipPopCleanup = null; }
  if (!keepAtRange) pendingAtRange = null;
}
function caretAnchorRect() {
  const s = getSelection();
  if (s && s.rangeCount) {
    const r = s.getRangeAt(0).getBoundingClientRect();
    if (r && (r.top || r.left || r.width || r.height)) return r;
  }
  return editor().getBoundingClientRect();
}
function openChipPop(anchor, html, wire) {
  closeChipPop(true);
  const pop = document.createElement('div');
  pop.className = 'cc-pop';
  pop.innerHTML = html;
  document.body.appendChild(pop);
  chipPopEl = pop;

  // 按锚点定位：优先放锚点下方，下方空间不够翻到上方，再不够就贴视口并允许内部滚动，
  // 避免「固定在底部、显示不全」。
  const place = () => {
    if (!pop.isConnected) return;
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : (anchor || caretAnchorRect());
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const m = 8, vw = innerWidth, vh = innerHeight;
    pop.style.maxHeight = '';
    pop.style.overflowY = '';
    let top = (r.bottom || 0) + 6;
    if (top + h > vh - m) {
      const above = (r.top || 0) - h - 6;
      if (above >= m) top = above;
      else if (h > vh - 2 * m) { top = m; pop.style.maxHeight = (vh - 2 * m) + 'px'; pop.style.overflowY = 'auto'; }
      else top = Math.max(m, vh - h - m);
    }
    pop.style.left = clamp(r.left || 0, m, Math.max(m, vw - w - m)) + 'px';
    pop.style.top = Math.max(m, top) + 'px';
  };
  place();
  requestAnimationFrame(place);   // 字体/图标加载后高度可能变化，再校正一次

  pop.addEventListener('mousedown', e => e.stopPropagation());
  if (wire) wire(pop);

  const docWrap = document.getElementById('docWrap');
  const onMove = () => { if (chipPopEl === pop) closeChipPop(); };
  chipPopCleanup = () => {
    if (docWrap) docWrap.removeEventListener('scroll', onMove);
    window.removeEventListener('resize', onMove);
  };
  setTimeout(() => {
    document.addEventListener('mousedown', function outside(e) {
      if (chipPopEl === pop && !pop.contains(e.target)) closeChipPop();
      document.removeEventListener('mousedown', outside);
    });
    if (docWrap) docWrap.addEventListener('scroll', onMove, { passive: true });
    window.addEventListener('resize', onMove);
  }, 0);
  return pop;
}

const CAL_SVG = '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.2v3.4M16 3.2v3.4"/></svg>';
const CLOCK_SVG = '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9.5V13l2.5 1.8"/><path d="M7.5 4.2l1.6 1.6M16.5 4.2l-1.6 1.6"/></svg>';
// 提及面板「日程」图标：与侧栏日程入口一致（日历 + 事项线），不再用时钟
// 日程条目图标：时钟（与参考图一致，不再用带铃铛的闹钟）
const WK_SCHED_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2"/><path d="M12 7.4V12l3.1 1.9"/></svg>';
const WEEK_CN = ['一', '二', '三', '四', '五', '六', '日'];
/* 日期相对周次：本周一所在周 = 0，下周 = 1，之后 >= 2，过去 < 0 */
function dateWeekInfo(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return { week: 99, days: 99, dow: 0 };
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  const now = new Date();
  const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = (d.getDay() + 6) % 7;                       // 0 = 周一
  const monday = new Date(d0);
  monday.setDate(d0.getDate() - ((d0.getDay() + 6) % 7));
  return { week: Math.floor((d - monday) / (7 * 86400000)), days: Math.round((d - d0) / 86400000), dow };
}
/* 本周 / 下周 → 橙色；之后（含过去）→ 蓝色 */
function dateTone(iso) {
  const w = dateWeekInfo(iso || '').week;
  return (w === 0 || w === 1) ? 'near' : 'far';
}
/* 日期提醒文案：今天/明天/后天 → 本周周几 → 下周周几 → 具体月日；有时间就带上时间 */
function fmtDateDisplay(iso, time) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return '';
  const w = dateWeekInfo(iso);
  const hhmm = time ? ' ' + time : '';
  if (w.days === 0) return '今天' + hhmm;
  if (w.days === 1) return '明天' + hhmm;
  if (w.days === 2) return '后天' + hhmm;
  if (w.days === -1) return '昨天' + hhmm;
  if (w.week === 0) return '周' + WEEK_CN[w.dow] + hhmm;
  if (w.week === 1) return '下周' + WEEK_CN[w.dow] + hhmm;
  return fmtDateCN(m[1] + '-' + m[2] + '-' + m[3]) + hhmm;
}
/* 兼容旧调用 */
function fmtRemindCN(iso) {
  const m = /(\d{2}:\d{2})$/.exec(iso || '');
  return fmtDateDisplay(iso, m ? m[1] : '');
}
/* 全部日期一律闹钟图标；设了提醒 → 实心闹钟，仅日期 → 线框闹钟 */
function dateInner(iso, remind, time) {
  // time 独立存储；旧数据里时间拼在 remind 末尾，这里也兼容
  let t = time || '';
  if (!t && remind && remind !== true) {
    const m = /(\d{2}:\d{2})$/.exec(remind);
    if (m) t = m[1];
  }
  const label = fmtDateDisplay(iso, t);
  return `<span class="cc-ico">${CLOCK_SVG}</span><span class="cc-txt">${esc(label || '日期')}</span>`;
}
/* 统一重绘日期 chip：文案 + 橙蓝色调 + 实心/线框闹钟 */
function refreshDateChip(chip) {
  if (!chip) return;
  const iso = chip.dataset.date || todayISO();
  let remind = chip.dataset.remind || '';
  let time = chip.dataset.time || '';
  // 旧格式迁移：remind = "2026-12-20 15:30" → 拆成独立 time，提醒改为「事件发生时」
  const mm = /(\d{2}:\d{2})$/.exec(remind);
  if (!time && mm) {
    time = mm[1];
    remind = 'at';
    chip.dataset.time = time;
    chip.dataset.remind = 'at';
  }
  chip.classList.toggle('has-remind', !!remind);
  const tone = dateTone(iso + (time ? ' ' + time : ''));
  chip.classList.toggle('tone-near', tone === 'near');
  chip.classList.toggle('tone-far', tone === 'far');
  chip.innerHTML = dateInner(iso, remind || null, time);
}
/* 用 Range 直接插入原子组件，不用 execCommand('insertHTML')：
   后者在 WKWebView 里会丢掉 chip 内部的部分节点（人员姓名只剩头像）。 */
function insertChipAtCaret(node) {
  const sel = getSelection();
  let r;
  if (sel && sel.rangeCount && isInEditor(sel.anchorNode)) r = sel.getRangeAt(0);
  else {
    // 面板（人员/日期等）拿焦点后，选区会跑到输入框里。
    // 必须先把 rememberSelection 存的光标位置还原回去，否则会 fallback 到
    // 编辑器末尾 —— 表现就是「在表格单元格里用面板加人员，人却跑到表格外」。
    r = (typeof pendingRange !== 'undefined' && pendingRange) ? pendingRange : null;
    pendingRange = null;
    if (!r || !isInEditor(r.startContainer)) {
      r = document.createRange();
      r.selectNodeContents(editor());
      r.collapse(false);
    }
  }
  r.deleteContents();
  r.insertNode(node);
  const sp = document.createTextNode('\u00A0');
  if (node.parentNode) node.parentNode.insertBefore(sp, node.nextSibling);
  const nr = document.createRange();
  nr.setStart(sp, sp.nodeValue.length);
  nr.collapse(true);
  restoreRange(nr);
  return node;
}
/* 斜杠 /rq 插入日期；点已有日期控件可改 */
function insertDateChip(date, remind, opts = {}) {
  const d = date || todayISO();
  const node = document.createElement('span');
  node.className = 'cc-chip cc-date';
  node.setAttribute('contenteditable', 'false');
  node.dataset.date = d;
  if (opts.time) node.dataset.time = opts.time;
  if (remind) {
    const raw = remind === true ? d : String(remind);
    const mt = /(\d{2}:\d{2})$/.exec(raw);
    if (mt && !opts.time) node.dataset.time = mt[1];
    node.dataset.remind = mt ? 'at' : raw;
  }
  refreshDateChip(node);
  insertChipAtCaret(node);
  markDirty();
  if (!remind) toast('已插入日期，点一下可修改');
  // 本轮：插入日期提醒时自动打开日历弹窗，方便直接选日期 / 勾提醒
  if (opts.autoOpen) setTimeout(() => { if (node.isConnected) openDatePicker(node); }, 80);
  return node;
}
/* 就地把已有日期 chip 切成「提醒」样式（或切回普通日期） */
function setChipRemind(chip, remind) {
  if (!chip) return;
  if (remind) chip.dataset.remind = remind === true ? (chip.dataset.date || todayISO()) : remind;
  else delete chip.dataset.remind;
  refreshDateChip(chip);
  markDirty();
}
/* ===== 日历面板：正文日期控件与数据表日期单元格共用 ===== */
function calendarHTML() {
  return `<div class="dp">
    <div class="dp-hd">
      <button class="dp-nav" data-nav="-12" title="上一年">«</button>
      <button class="dp-nav" data-nav="-1" title="上一月">‹</button>
      <div class="dp-title"></div>
      <button class="dp-nav" data-nav="1" title="下一月">›</button>
      <button class="dp-nav" data-nav="12" title="下一年">»</button>
    </div>
    <div class="dp-week"><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span></div>
    <div class="dp-grid"></div>
    <div class="dp-ft">
      <button class="dp-q" data-q="0">今天</button>
      <button class="dp-q" data-q="1">明天</button>
      <button class="dp-q" data-q="7">+7天</button>
      <span class="grow"></span>
      <button class="dp-q dp-clear" data-q="clear">清除</button>
    </div>
  </div>`;
}
function wireCalendar(pop, opts) {
  const base = (opts.value || todayISO()).split('-').map(Number);
  let vy = base[0] || new Date().getFullYear();
  let vm = (base[1] || 1) - 1;
  let picked = opts.value || '';
  const grid = $('.dp-grid', pop), title = $('.dp-title', pop);
  const pick = v => { picked = v; opts.onPick(v); };
  const render = () => {
    title.textContent = vy + '年 ' + (vm + 1) + '月';
    const startDow = new Date(vy, vm, 1).getDay();
    const dim = new Date(vy, vm + 1, 0).getDate();
    const pdim = new Date(vy, vm, 0).getDate();
    const cells = [];
    for (let i = startDow - 1; i >= 0; i--) cells.push({ d: pdim - i, y: vm === 0 ? vy - 1 : vy, m: vm === 0 ? 11 : vm - 1, o: 1 });
    for (let d = 1; d <= dim; d++) cells.push({ d, y: vy, m: vm, o: 0 });
    let nd = 1;
    while (cells.length < 42) cells.push({ d: nd++, y: vm === 11 ? vy + 1 : vy, m: vm === 11 ? 0 : vm + 1, o: 1 });
    const today = todayISO();
    grid.innerHTML = cells.map(c => {
      const iso = c.y + '-' + String(c.m + 1).padStart(2, '0') + '-' + String(c.d).padStart(2, '0');
      const cls = 'dp-day' + (c.o ? ' other' : '') + (iso === today ? ' today' : '') + (iso === picked ? ' on' : '');
      return `<button class="${cls}" data-iso="${iso}">${c.d}</button>`;
    }).join('');
    $$('.dp-day', grid).forEach(b => b.onclick = () => pick(b.dataset.iso));
  };
  $$('.dp-nav', pop).forEach(b => b.onclick = () => {
    vm += +b.dataset.nav;
    while (vm < 0) { vm += 12; vy--; }
    while (vm > 11) { vm -= 12; vy++; }
    render();
  });
  $$('.dp-q', pop).forEach(b => b.onclick = () => {
    const q = b.dataset.q;
    if (q === 'clear') { if (opts.onClear) opts.onClear(); else pick(''); return; }
    const d = new Date(); d.setDate(d.getDate() + (+q)); pick(todayISO(d));
  });
  render();
}

function openDatePicker(chip) {
  // 旧数据 chip 把时间存在 data-remind 里，先迁移成 data-time，否则弹窗会显示当前时间且未勾选
  if (chip && chip.dataset.remind && !chip.dataset.time) {
    const m = /(\d{2}:\d{2})$/.exec(chip.dataset.remind);
    if (m) { chip.dataset.time = m[1]; chip.dataset.remind = 'at'; refreshDateChip(chip); }
  }
  openChipPop(chip || caretAnchorRect(), calendarHTML(), pop => {
    pop.classList.add('dp-pop');
    // 底部追加「提醒」区：勾选后 chip 变成闹钟 + 相对时间
    const ft = $('.dp-ft', pop);
    if (ft) {
      const box = document.createElement('div');
      box.className = 'dp-remind';
      const curDate = (chip && chip.dataset.date) || todayISO();
      const normTime = v => {
        const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*$/.exec(v || '');
        if (!m) return '';
        return String(Math.min(23, +m[1])).padStart(2, '0') + ':' + String(Math.min(59, +(m[2] || 0))).padStart(2, '0');
      };
      const curTime = (chip && chip.dataset.time) || (() => {
        const n = new Date();
        return String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0');
      })();
      let curWhen = (chip && chip.dataset.remind) || 'at';
      const WHEN = [
        ['at', '事件发生时'], ['5m', '提前 5 分钟'], ['15m', '提前 15 分钟'], ['30m', '提前 30 分钟'],
        ['1h', '提前 1 小时'], ['2h', '提前 2 小时'], ['1d', '提前 1 天'], ['2d', '提前 2 天']
      ];
      const whenLabel = v => (WHEN.find(x => x[0] === v) || WHEN[0])[1];
      const timeOpts = [];
      for (let h = 0; h < 24; h++) {
        timeOpts.push(String(h).padStart(2, '0') + ':00', String(h).padStart(2, '0') + ':30');
      }
      box.innerHTML = `
        <div class="dp-set-row">
          <label class="dp-set-lbl"><input type="checkbox" id="dpSetTime" ${chip && chip.dataset.time ? 'checked' : ''}><span>设置时间</span></label>
          <span class="dp-time-wrap">
            <input type="text" inputmode="numeric" id="dpRemindTime" class="dp-remind-time" value="${esc(curTime)}" placeholder="HH:MM" autocomplete="off">
            <button type="button" class="dp-time-caret" id="dpTimeCaret" title="选择时间">⌄</button>
            <span class="dp-time-menu" id="dpTimeMenu">${timeOpts.map(t => `<button type="button" data-tv="${t}">${t}</button>`).join('')}</span>
          </span>
        </div>
        <div class="dp-set-row">
          <label class="dp-set-lbl"><input type="checkbox" id="dpRemind" ${chip && chip.dataset.remind ? 'checked' : ''}><span>提醒</span></label>
          <span class="dp-when-wrap">
            <button type="button" class="dp-when-btn" id="dpWhenBtn">${esc(whenLabel(curWhen))}<span class="wc">⌄</span></button>
            <span class="dp-when-menu" id="dpWhenMenu">${WHEN.map(([v, l]) => `<button type="button" data-wv="${v}">${l}</button>`).join('')}</span>
          </span>
        </div>`;
      ft.parentNode.insertBefore(box, ft);
      const st = $('#dpSetTime', pop), rm = $('#dpRemind', pop), tm = $('#dpRemindTime', pop);
      const wbtn = $('#dpWhenBtn', pop), wmenu = $('#dpWhenMenu', pop);
      // 时间与提醒完全解耦：勾选「设置时间」只写 dataset.time，勾选「提醒」只写 dataset.remind
      const write = () => {
        if (!chip) return;
        const v = normTime(tm.value);
        if (v) tm.value = v;
        if (st.checked) chip.dataset.time = v || curTime; else delete chip.dataset.time;
        if (rm.checked) chip.dataset.remind = curWhen; else delete chip.dataset.remind;
        refreshDateChip(chip); markDirty();
      };
      const hint = document.createElement('div');
      hint.className = 'dp-default-time';
      hint.textContent = '未设置时间，按当天 09:00 计算提醒';
      box.append(hint);
      const syncHint = () => { hint.hidden = !rm.checked || st.checked; };
      syncHint();
      st.onchange = rm.onchange = () => { write(); syncHint(); };
      if (tm) {
        tm.onchange = tm.onblur = write;
        tm.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); write(); closeChipPop(); } };
      }
      const menu = $('#dpTimeMenu', pop), caret = $('#dpTimeCaret', pop);
      if (menu && caret) {
        caret.onclick = e => { e.preventDefault(); menu.classList.toggle('show'); if (wmenu) wmenu.classList.remove('show'); };
        menu.onclick = e => {
          const b = e.target.closest('button[data-tv]');
          if (!b) return;
          e.preventDefault(); e.stopPropagation();
          tm.value = b.dataset.tv; menu.classList.remove('show'); write();
        };
      }
      if (wbtn && wmenu) {
        wbtn.onclick = e => { e.preventDefault(); wmenu.classList.toggle('show'); if (menu) menu.classList.remove('show'); };
        wmenu.onclick = e => {
          const b = e.target.closest('button[data-wv]');
          if (!b) return;
          e.preventDefault(); e.stopPropagation();
          curWhen = b.dataset.wv;
          wbtn.innerHTML = esc(whenLabel(curWhen)) + '<span class="wc">⌄</span>';
          wmenu.classList.remove('show');
          if (rm.checked) write();
        };
      }
    }
    wireCalendar(pop, {
      value: (chip && chip.dataset.date) || todayISO(),
      onPick: v => {
        if (chip) {
          chip.dataset.date = v;
          // 时间与提醒独立保存，改日期不影响它们；仅更新日期字段
          refreshDateChip(chip);
        } else insertDateChip(v);
        markDirty(); closeChipPop();
      },
      onClear: () => {
        if (chip) chip.replaceWith(document.createTextNode(fmtDateCN(chip.dataset.date || '')));
        markDirty(); closeChipPop();
      }
    });
  });
}
/* 日期提醒（笔记正文日期控件）：扫描全部未删除笔记，不依赖当前打开的文档 */
const CHIP_REMIND_OFFSET_MIN = { at: 0, '5m': 5, '15m': 15, '30m': 30, '1h': 60, '2h': 120, '1d': 1440, '2d': 2880 };
const CHIP_NOTIFY_STORE_KEY = 'ym_chip_internal_notified_v1';
const CHIP_NOTIFY_CATCHUP_MS = 2 * 60 * 60 * 1000;
let chipNotifySeenCache = null;
const chipReminderDocCache = new Map();

function chipRemindLabel(v) {
  if (!v || !Object.prototype.hasOwnProperty.call(CHIP_REMIND_OFFSET_MIN, v)) return '事件发生时';
  const n = CHIP_REMIND_OFFSET_MIN[v];
  if (n === 0) return '事件发生时';
  if (n % 1440 === 0) return '提前 ' + (n / 1440) + ' 天';
  if (n % 60 === 0) return '提前 ' + (n / 60) + ' 小时';
  return '提前 ' + n + ' 分钟';
}
function chipReminderFromRaw(doc, date, time, remind, idx, chipText) {
  if (!doc || !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^\d{2}:\d{2}$/.test(time || '')) return null;
  const dt = new Date(date + 'T' + time + ':00');
  if (isNaN(dt.getTime())) return null;
  const off = Object.prototype.hasOwnProperty.call(CHIP_REMIND_OFFSET_MIN, remind) ? CHIP_REMIND_OFFSET_MIN[remind] : 0;
  const at = dt.getTime() - off * 60000;
  const label = chipRemindLabel(remind);
  const docTitle = String(doc.title || '无标题文档').trim() || '无标题文档';
  const body = (chipText ? '「' + chipText + '」 ' : '') + date + ' ' + time + (off ? ' · ' + label : '');
  return {
    key: 'chip|' + doc.id + '|' + date + '|' + time + '|' + remind + '|' + idx,
    taskId: 'chip|' + doc.id + '|' + date + '|' + time + '|' + idx,
    kind: 'chip', docId: doc.id, docTitle: docTitle, title: docTitle,
    label: label, body: body.slice(0, 400), at: at, chipDate: date, chipTime: time, chipIndex: idx
  };
}
function parseChipRemindersFromHtml(doc, html) {
  const list = [];
  if (!html || html.indexOf('data-remind') < 0) return list;
  const re = /<span\b[^>]*\bclass="(?:[^"]*\s)?cc-date(?:\s[^"]*)?"[^>]*>/gi;
  const attr = (tag, name) => { const m = new RegExp('\\b' + name + '="([^"]*)"', 'i').exec(tag); return m ? m[1] : ''; };
  let m, idx = 0;
  while ((m = re.exec(html))) {
    const tag = m[0];
    let remind = attr(tag, 'data-remind');
    if (!remind) continue;
    const date = attr(tag, 'data-date') || '';
    let time = attr(tag, 'data-time') || '';
    if (!time) { const tm = /(\d{2}:\d{2})$/.exec(remind); if (tm) { time = tm[1]; remind = 'at'; } }
    if (!time) time = '09:00';
    const item = chipReminderFromRaw(doc, date, time, remind, idx, '');
    if (item) list.push(item);
    idx++;
  }
  return list;
}
function collectActiveChipReminders(doc) {
  const root = document.getElementById('editor');
  const list = [];
  if (!root) return list;
  let idx = 0;
  root.querySelectorAll('.cc-date[data-remind]').forEach(chip => {
    let remind = chip.dataset.remind || '';
    if (!remind) return;
    let time = chip.dataset.time || '';
    if (!time) { const tm = /(\d{2}:\d{2})$/.exec(remind); if (tm) { time = tm[1]; remind = 'at'; } }
    if (!time) time = '09:00';
    const item = chipReminderFromRaw(doc, chip.dataset.date || '', time, remind, idx, (chip.textContent || '').trim());
    if (item) list.push(item);
    idx++;
  });
  return list;
}
function buildChipReminders(nowInput) {
  const now = typeof nowInput === 'number' ? nowInput : Date.now();
  const out = [];
  const docs = Array.isArray(state && state.docs) ? state.docs : [];
  const activeDoc = activeDocId ? getDoc(activeDocId) : null;
  const activeId = activeDoc && !activeDoc.deleted && activeDoc.mode !== 'board' && activeDoc.mode !== 'mindnote' && document.getElementById('editor') ? activeDoc.id : '';
  const minAt = now - 24 * 60 * 60 * 1000;
  const maxAt = now + 60 * 24 * 60 * 60 * 1000;
  const add = (item) => { if (item && item.at >= minAt && item.at <= maxAt) out.push(item); };
  const seenIds = new Set();
  docs.forEach(d => {
    if (!d || d.deleted || d.mode === 'board' || d.mode === 'mindnote') return;
    seenIds.add(d.id);
    if (d.id === activeId) { collectActiveChipReminders(d).forEach(add); return; }
    const html = String(d.content || '');
    if (html.indexOf('data-remind') < 0) { chipReminderDocCache.delete(d.id); return; }
    const sig = String(d.updated || 0) + '|' + html.length + '|' + String(d.title || '');
    const cached = chipReminderDocCache.get(d.id);
    if (cached && cached.sig === sig) { cached.list.forEach(add); return; }
    const list = parseChipRemindersFromHtml(d, html);
    chipReminderDocCache.set(d.id, { sig: sig, list: list });
    list.forEach(add);
  });
  for (const id of chipReminderDocCache.keys()) { if (!seenIds.has(id)) chipReminderDocCache.delete(id); }
  return out;
}
function readChipNotified() {
  if (chipNotifySeenCache) return chipNotifySeenCache;
  let map = {};
  try { const raw = JSON.parse(localStorage.getItem(CHIP_NOTIFY_STORE_KEY) || '{}'); if (raw && typeof raw === 'object') map = raw; } catch (e) { }
  chipNotifySeenCache = map;
  return map;
}
function writeChipNotified(map, now) {
  const cutoff = now - 7 * 24 * 60 * 60 * 1000;
  Object.keys(map).forEach(k => { if (!(Number(map[k]) >= cutoff)) delete map[k]; });
  chipNotifySeenCache = map;
  try { localStorage.setItem(CHIP_NOTIFY_STORE_KEY, JSON.stringify(map)); } catch (e) { }
}
function deliverChipSystemNotification(r) {
  if (!inTauriShell() || !r) return;
  try {
    const p = tauriInvoke('notify_todo', {
      title: '笔记提醒',
      subtitle: String(r.docTitle || '无标题文档').slice(0, 100),
      body: r.body || '',
      taskId: r.taskId || '',
      sound: true
    });
    if (p && p.catch) p.catch(err => console.warn('[chip] 系统通知发送失败', err));
  } catch (e) { console.warn('[chip] 系统通知发送失败', e); }
}
function checkChipReminders(nowInput) {
  if (!state || !state.settings) return [];
  const on = state.settings.todoNotifyOn !== false;
  const now = typeof nowInput === 'number' ? nowInput : Date.now();
  const list = on ? buildChipReminders(now) : [];
  const seen = readChipNotified();
  const scheduled = readTodoNativeScheduled();
  let dirty = false;
  const fresh = [];
  list.forEach(r => {
    if (r.at > now) return;
    if (seen[r.key]) return;
    seen[r.key] = now;
    dirty = true;
    if (now - r.at > CHIP_NOTIFY_CATCHUP_MS) return;
    fresh.push(r);
  });
  if (dirty) writeChipNotified(seen, now);
  if (on) fresh.sort((a, b) => a.at - b.at).forEach(r => {
    const wasScheduled = scheduled[r.key] && Math.abs(now - r.at) <= 120000;
    if (!wasScheduled) deliverChipSystemNotification(r);
    showInternalNotification(r);
  });
  return fresh;
}
setInterval(() => { try { checkChipReminders(); } catch (e) { } }, 15000);

/* 宽松解析时间：14 / 14:00 / 9:5 → HH:mm */
function normalizeTimeStr(s) {
  const t = String(s || '').trim();
  if (!t) return '';
  let m = /^(\d{1,2})[:：.](\d{1,2})$/.exec(t);
  if (m) return String(+m[1]).padStart(2, '0') + ':' + String(+m[2]).padStart(2, '0');
  m = /^(\d{1,2})$/.exec(t);
  if (m && +m[1] < 24) return String(+m[1]).padStart(2, '0') + ':00';
  return '';
}

/* 通用「日期输入」：只读文本框 + 点击弹编辑器同款自定义日历（替代原生 date 控件） */
function attachDateInput(input, getVal, setVal) {
  if (!input) return;
  input.readOnly = true;
  input.classList.add('date-input');
  input.style.cursor = 'pointer';
  const open = () => {
    const cur = getVal() || todayISO();
    openChipPop(input.getBoundingClientRect(), calendarHTML(), pop => {
      pop.classList.add('dp-pop');
      wireCalendar(pop, {
        value: cur,
        onPick: v => { setVal(v); input.value = fmtDateCN(v); closeChipPop(); },
        onClear: () => { closeChipPop(); }
      });
    });
  };
  input.onclick = open;
  input.onfocus = open;
  input.value = fmtDateCN(getVal() || todayISO());
}
/* 插入人员控件 / @ 唤起选择器 */
/* 人员档案：姓名 → { phone, email, dept, note }，state.people 仍是姓名字符串数组（兼容旧数据） */
function personProfile(name) {
  const all = (state.peopleInfo = state.peopleInfo || {});
  return all[name] || {};
}
function setPersonProfile(name, info) {
  state.peopleInfo = state.peopleInfo || {};
  state.peopleInfo[name] = Object.assign({}, state.peopleInfo[name] || {}, info || {});
}
/* 人员信息卡：查看/编辑姓名、手机、邮箱、部门、备注，并可更换人员 */
function openPersonCard(chip) {
  const name = (chip.dataset.person || '').trim();
  const p = personProfile(name);
  openModal(`
    <h3 class="pc-title">人员信息</h3>
    <div class="pc-head">
      <span class="pc-avatar">${avatarHTML(name)}</span>
      <span class="pc-name" id="pcNameView">${esc(name || '未命名')}</span>
      <button class="mbtn" id="pcChange">更换人员</button>
    </div>
    <div class="pc-form">
      <label><span>姓名</span><input id="pcName" value="${esc(name)}" placeholder="姓名"></label>
      <label><span>手机号</span><input id="pcPhone" value="${esc(p.phone || '')}" placeholder="手机号"></label>
      <label><span>邮箱</span><input id="pcEmail" value="${esc(p.email || '')}" placeholder="邮箱"></label>
      <label><span>部门</span><input id="pcDept" value="${esc(p.dept || '')}" placeholder="部门"></label>
      <label class="pc-note"><span>备注</span><textarea id="pcNote" placeholder="备注信息">${esc(p.note || '')}</textarea></label>
    </div>
    <div class="modal-acts">
      <button class="mbtn" data-close>取消</button>
      <button class="mbtn primary" id="pcSave">保存</button>
    </div>`, b => {
    $$('[data-close]', b).forEach(x => x.onclick = closeModal);
    const chg = $('#pcChange', b);
    if (chg) chg.onclick = () => { closeModal(); openPersonPicker({ chip }); };
    const save = $('#pcSave', b);
    if (save) save.onclick = () => {
      const newName = ($('#pcName', b).value || '').trim() || name;
      setPersonProfile(newName, {
        phone: ($('#pcPhone', b).value || '').trim(),
        email: ($('#pcEmail', b).value || '').trim(),
        dept: ($('#pcDept', b).value || '').trim(),
        note: ($('#pcNote', b).value || '').trim(),
      });
      if (newName !== name) {
        // 改名：同步旧档案与人物列表
        const info = state.peopleInfo[name];
        if (info) { delete state.peopleInfo[name]; state.peopleInfo[newName] = info; }
        const i = (state.people || []).indexOf(name);
        if (i >= 0) state.people[i] = newName;
        chip.dataset.person = newName;
      }
      rememberPerson(newName);
      chip.innerHTML = personInner(newName);
      markDirty(); persist(); closeModal();
      toast('已保存人员信息');
    };
  });
}
function insertPersonChip(name) {
  const node = document.createElement('span');
  node.className = 'cc-chip cc-person';
  node.setAttribute('contenteditable', 'false');
  node.dataset.person = name;
  node.innerHTML = personInner(name);
  insertChipAtCaret(node);
  markDirty();
}
function openPersonPicker(opts = {}) {
  const chip = opts.chip || null;
  const people = collectPeople();
  const html = `<div class="cc-pop-hd">${chip ? '更换人员' : '提及人员'}<span>输入姓名后回车可新建</span></div>
    <input class="cc-person-input" placeholder="输入姓名，回车添加" autocomplete="off">
    <div class="cc-person-list">
      ${people.length
        ? people.map(p => `<button class="cc-person-item" data-name="${esc(p)}">${personInner(p)}</button>`).join('')
        : '<div class="cc-empty">还没有人员，输入姓名后回车即可新建</div>'}
    </div>`;
  openChipPop(chip || caretAnchorRect(), html, pop => {
    const inp = $('.cc-person-input', pop);
    const pick = name => {
      name = (name || '').trim();
      if (!name) return;
      rememberPerson(name);
      if (pendingAtRange) {
        const r = pendingAtRange;
        try { r.deleteContents(); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } catch (err) { }
        pendingAtRange = null;
      }
      if (chip) { chip.dataset.person = name; chip.innerHTML = personInner(name); }
      else insertPersonChip(name);
      persist(); markDirty(); closeChipPop();
    };
    $$('.cc-person-item', pop).forEach(b => b.onclick = () => pick(b.dataset.name));
    inp.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); pick(inp.value); }
      if (e.key === 'Escape') { e.preventDefault(); closeChipPop(); }
    };
    inp.oninput = () => {
      const q = inp.value.trim().toLowerCase();
      $$('.cc-person-item', pop).forEach(b => b.style.display = (!q || b.dataset.name.toLowerCase().includes(q)) ? '' : 'none');
    };
    setTimeout(() => inp.focus(), 20);
  });
}

/* 兼容旧数据：早期版本用 execCommand('insertHTML') 插入 chip，WKWebView 下会丢节点——
   日期只剩「📅 + 半截日期」，人员只剩头像（内部甚至是 <br>）没有姓名，而且都没有
   contenteditable="false"（所以能逐字删）。这里按 data-date / data-person 无损重建。 */
function normalizeChips(root) {
  if (!root || !root.querySelectorAll) return false;
  let changed = false;
  root.querySelectorAll('.cc-chip').forEach(c => {
    if (c.getAttribute('contenteditable') !== 'false') { c.setAttribute('contenteditable', 'false'); changed = true; }
    if (c.classList.contains('cc-date')) {
      const iso = (c.dataset.date || '').trim();
      const src = c.dataset.remind || iso;
      const tm = /(\d{2}:\d{2})$/.exec(src || '');
      const want = src ? fmtDateDisplay(src, tm ? tm[1] : '') : '';
      const cur = (c.querySelector('.cc-txt') ? c.querySelector('.cc-txt').textContent : c.textContent)
        .replace(/📅/g, '').trim();
      const tone = dateTone(src || iso);
      if (!c.querySelector('.cc-ico svg') || (want && cur !== want) || !c.classList.contains('tone-' + tone)) {
        c.dataset.date = iso || todayISO();
        refreshDateChip(c);
        changed = true;
      }
    } else if (c.classList.contains('cc-person')) {
      const name = (c.dataset.person || '').trim();
      const av = c.querySelector('.cc-avatar');
      const curName = (av ? c.textContent.replace(av.textContent, '') : c.textContent).trim();
      if (!av || !av.textContent.trim() || (name && curName !== name)) {
        const n = name || curName || '未命名';
        c.dataset.person = n;
        c.innerHTML = personInner(n);
        changed = true;
      }
    }
  });
  return changed;
}

/* =========================================================
   块构造器
   ========================================================= */
const LANGS = ['javascript', 'typescript', 'python', 'html', 'css', 'json', 'bash', 'sql', 'java', 'kotlin', 'go', 'text'];

const CODE_FOLD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
function blockCode(lang = 'javascript', code = '') {
  const d = document.createElement('div');
  d.className = 'blk code-blk';
  d.contentEditable = 'false';
  d.dataset.lang = lang;
  d.innerHTML = `<div class="code-head" contenteditable="false">
      <select contenteditable="false">${LANGS.map(l => `<option ${l === lang ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <span class="code-head-acts" contenteditable="false">
        <button class="cbtn code-fold" data-codefold contenteditable="false" title="收起代码" aria-label="收起代码" aria-expanded="true">${CODE_FOLD_ICON}</button>
        <button class="cbtn" data-copy contenteditable="false">复制</button>
      </span>
    </div>
    <pre contenteditable="true" spellcheck="false"><code>${code ? esc(code) : '<br>'}</code></pre>`;
  return d;
}
function blockFold() {
  const d = document.createElement('details');
  d.className = 'fold';
  d.open = true;
  d.innerHTML = `<summary contenteditable="true">折叠块标题</summary>
    <div class="fold-body" contenteditable="true"><p><br></p></div>`;
  return d;
}
function blockTable(rows = 3, cols = 3, data = null) {
  const wrap = document.createElement('div');
  wrap.className = 'blk table-blk';
  wrap.contentEditable = 'false';
  let body = '';
  const header = data ? data[0] : Array.from({ length: cols }, (_, i) => '列 ' + (i + 1));
  const colCount = header.length;
  body += '<tr>' + header.map(h => `<th contenteditable="true">${esc(h) || '<br>'}</th>`).join('') + '</tr>';
  const rest = data ? data.slice(1) : Array.from({ length: rows - 1 }, () => Array.from({ length: colCount }, () => ''));
  rest.forEach(r => {
    body += '<tr>' + r.map(c => `<td contenteditable="true">${esc(c) || '<br>'}</td>`).join('') + '</tr>';
  });
  wrap.innerHTML = `<div class="tbl-tools" contenteditable="false">
      <button data-tbl="row" title="在下方插入行">＋行</button>
      <button data-tbl="col" title="在右侧插入列">＋列</button>
      <button data-tbl="delrow" title="删除当前行">－行</button>
      <button data-tbl="delcol" title="删除当前列">－列</button>
<button data-tbl="headcolor" title="设置表头底色">表头色</button>
<button data-tbl="cellbg" title="设置当前单元格底色"><i class="tbl-fill-ico"></i>填充</button>
<button class="del" data-tbl="del" title="删除表格">删除</button>
    </div>
    <div class="tbl-scroll"><table style="table-layout:fixed;width:100%"><colgroup>${`<col style="width:${(100 / colCount).toFixed(4)}%">`.repeat(colCount)}</colgroup><tbody>${body}</tbody></table></div>
    <button class="tbl-add-col" contenteditable="false" data-tbl="addcolend" title="在右侧添加一列">＋</button>
    <button class="tbl-add-row" contenteditable="false" data-tbl="addrowend" title="在下方添加一行">＋</button>`;
  return wrap;
}
function blockCallout(type = 'tip') {
  const d = document.createElement('div');
  d.className = 'callout ' + type;
  d.dataset.callout = type;
  d.innerHTML = `<span class="c-emoji" contenteditable="false">💡</span>
    <div class="c-body" contenteditable="true"><br></div>`;
  return d;
}
/* =========================================================
   本轮 分栏容器：2–5 栏；栏内可放当前笔记任意组件，分隔条可左右拖动改占比
   ========================================================= */
const COL_SEP_W = 10;
function colWeights(el) {
  const raw = (el.dataset.weights || '').split(',').map(Number);
  const n = Math.max(2, Math.min(5, +(el.dataset.cols || raw.length || 2)));
  const w = [];
  for (let i = 0; i < n; i++) w.push(Number.isFinite(raw[i]) && raw[i] > 0 ? raw[i] : 100 / n);
  return w;
}
function colApplyWeights(el, w) {
  el.dataset.weights = w.map(x => Math.round(x * 10) / 10).join(',');
  const wrap = $('.col-wrap', el);
  if (!wrap) return;
  const gap = (COL_SEP_W * (w.length - 1)) / w.length;
  $$('.col-col', wrap).forEach((c, i) => {
    c.style.flexBasis = `calc(${w[i]}% - ${gap}px)`;
    const badge = $('.col-badge', c);
    if (badge) badge.textContent = Math.round(w[i]) + '%';
  });
}
function blockColumns(n = 2) {
  n = Math.max(2, Math.min(5, n || 2));
  const d = document.createElement('div');
  d.className = 'blk col-blk';
  d.contentEditable = 'false';
  d.dataset.cols = String(n);
  let inner = '<div class="col-wrap">';
  for (let i = 0; i < n; i++) {
    if (i) inner += `<div class="col-sep" data-sep="${i - 1}" contenteditable="false"></div>`;
    inner += `<div class="col-col" data-ci="${i}" contenteditable="true"><span class="col-badge" contenteditable="false"></span><p><br></p></div>`;
  }
  d.innerHTML = inner + '</div>';
  colApplyWeights(d, Array(n).fill(100 / n));
  return d;
}
function initColumns(el) {
  if (!el || el._colInit) return;
  el._colInit = true;
  colApplyWeights(el, colWeights(el));
  const wrap = $('.col-wrap', el);
  if (!wrap) return;
  $$('.col-sep', wrap).forEach(sep => {
    sep.title = '拖动调整分栏宽度';
    sep.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      const idx = +sep.dataset.sep;
      const w = colWeights(el);
      if (idx < 0 || idx + 1 >= w.length) return;
      const rect = wrap.getBoundingClientRect();
      const startX = e.clientX;
      const a = w[idx], b = w[idx + 1], sum = a + b, min = 12;
      el.classList.add('col-dragging');
      try { sep.setPointerCapture(e.pointerId); } catch (err) { }
      const move = ev => {
        const dx = (ev.clientX - startX) / (rect.width || 1) * 100;
        const na = Math.max(min, Math.min(sum - min, a + dx));
        w[idx] = na; w[idx + 1] = sum - na;
        colApplyWeights(el, w);
      };
      const up = () => {
        el.classList.remove('col-dragging');
        sep.removeEventListener('pointermove', move);
        sep.removeEventListener('pointerup', up);
        sep.removeEventListener('pointercancel', up);
        markDirty(); persist();
      };
      sep.addEventListener('pointermove', move);
      sep.addEventListener('pointerup', up);
      sep.addEventListener('pointercancel', up);
    });
  });
}
function openColumnsMenu() {
  const cards = [2, 3, 4, 5].map(n => `<button class="col-pick" data-n="${n}">
    <div class="col-pick-t">${n} 栏</div>
    <div class="col-pick-g">${Array.from({ length: 5 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>
  </button>`).join('');
  openModal(`<h3>插入分栏</h3><p>把当前横向区域拆成多栏，每栏都能放笔记里的任意组件，拖动分隔条可调整宽度。</p>
    <div class="col-picks">${cards}</div>
    <div class="modal-acts"><button class="mbtn" data-close>取消</button></div>`, b => {
    $$('.col-pick', b).forEach(x => x.onclick = () => { closeModal(); insertBlock(blockColumns(+x.dataset.n)); });
    $$('[data-close]', b).forEach(x => x.onclick = closeModal);
  });
}
function blockMindmap(data) {
  const d = document.createElement('div');
  d.className = 'blk mm-blk';
  d.contentEditable = 'false';
  d.dataset.mm = JSON.stringify(data || { text: '中心主题', children: [{ text: '分支一', children: [] }, { text: '分支二', children: [] }] });
  return d;
}
function blockFlow(data) {
  const d = document.createElement('div');
  d.className = 'blk fc-blk';
  d.contentEditable = 'false';
  d.dataset.fc = JSON.stringify(data || {
    nodes: [
      { id: 'n1', x: 26, y: 150, w: 110, text: '开始', shape: 'round' },
      { id: 'n2', x: 190, y: 150, w: 130, text: '处理步骤', shape: 'rect' },
      { id: 'n3', x: 375, y: 150, w: 130, text: '结束', shape: 'round' }
    ],
    edges: [{ from: 'n1', to: 'n2' }, { from: 'n2', to: 'n3' }]
  });
  return d;
}
function blockWhiteboard() {
  const d = document.createElement('div');
  d.className = 'blk wb-blk';
  d.contentEditable = 'false';
  d.dataset.wb = JSON.stringify({ strokes: [] });
  return d;
}
function blockDB(data) {
  const d = document.createElement('div');
  d.className = 'blk db-blk';
  d.contentEditable = 'false';
  d.dataset.db = JSON.stringify(data || {
    title: '需求池',
    fields: [
      { id: 'f1', name: '需求名称', type: 'text', options: [] },
      { id: 'f2', name: '优先级', type: 'select', options: [
        { label: '高', color: '#f0544f' }, { label: '中', color: '#ff9f1c' }, { label: '低', color: '#00b96b' }] },
      { id: 'f3', name: '状态', type: 'status', options: [
        { label: '未开始', color: '#8a94a6' }, { label: '进行中', color: '#3370ff' },
        { label: '已完成', color: '#00b96b' }, { label: '已阻塞', color: '#f0544f' }] },
      { id: 'f4', name: '负责人', type: 'person', options: [] },
      { id: 'f5', name: '截止日期', type: 'date', options: [] },
      { id: 'f6', name: '已完成', type: 'checkbox', options: [] }
    ],
    rows: [
      { id: 'r1', cells: { f1: '模板中心', f2: '高', f3: '进行中', f4: '小林', f5: '2026-12-20', f6: false } },
      { id: 'r2', cells: { f1: '全文检索增强', f2: '中', f3: '未开始', f4: '阿哲', f5: '', f6: false } },
      { id: 'r3', cells: { f1: '移动端适配', f2: '低', f3: '已完成', f4: '小林', f5: '2026-12-08', f6: true } }
    ],
    view: { mode: 'table', search: '', sort: null, filter: null, boardField: 'f3' }
  });
  return d;
}

/* =========================================================
   代码块
   ========================================================= */
/* ---------------- 语法高亮（轻量词法着色，无依赖） ---------------- */
function hlRules(kws) {
  return [
    [/\/\/[^\n]*/y, 'com'],
    [/\/\*[\s\S]*?\*\//y, 'com'],
    [/`(?:\\[\s\S]|[^`\\])*`/y, 'str'],
    [/"(?:\\.|[^"\\])*"/y, 'str'],
    [/'(?:\\.|[^'\\])*'/y, 'str'],
    [new RegExp('\\b(?:' + kws + ')\\b', 'y'), 'kw'],
    [/\b(?:true|false|null|undefined|NaN|Infinity)\b/y, 'num'],
    [/\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\b/y, 'num'],
    [/[A-Za-z_$][\w$]*(?=\s*\()/y, 'fn']
  ];
}
const HL_RULES = {
  javascript: hlRules('const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|super|this|import|export|default|from|as|async|await|try|catch|finally|throw|typeof|instanceof|delete|in|of|void|yield|static|get|set'),
  typescript: hlRules('const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|implements|interface|type|enum|namespace|public|private|protected|readonly|super|this|import|export|default|from|as|async|await|try|catch|finally|throw|typeof|instanceof|delete|in|of|void|yield|static|get|set'),
  java: hlRules('public|private|protected|class|interface|enum|extends|implements|new|return|if|else|for|while|do|switch|case|break|continue|try|catch|finally|throw|throws|static|final|void|int|long|double|float|boolean|char|byte|short|String|import|package|this|super|null|true|false'),
  kotlin: hlRules('fun|val|var|class|object|interface|data|sealed|enum|if|else|when|for|while|do|return|break|continue|try|catch|finally|throw|import|package|private|public|internal|protected|override|open|abstract|companion|init|this|super|null|true|false|is|as|in|by|lateinit'),
  go: hlRules('package|import|func|var|const|type|struct|interface|map|chan|go|defer|select|case|switch|default|if|else|for|range|return|break|continue|fallthrough|goto|nil|true|false'),
  python: [
    [/#[^\n]*/y, 'com'],
    [/'''[\s\S]*?'''/y, 'str'],
    [/"""[\s\S]*?"""/y, 'str'],
    [/"(?:\\.|[^"\\])*"/y, 'str'],
    [/'(?:\\.|[^'\\])*'/y, 'str'],
    [/\b(?:def|class|return|if|elif|else|for|while|break|continue|import|from|as|try|except|finally|raise|with|lambda|yield|global|nonlocal|pass|assert|del|in|is|not|and|or|async|await|self)\b/y, 'kw'],
    [/\b(?:True|False|None)\b/y, 'num'],
    [/\b\d[\d_]*(?:\.\d+)?\b/y, 'num'],
    [/@[A-Za-z_][\w.]*/y, 'fn'],
    [/[A-Za-z_][\w]*(?=\s*\()/y, 'fn']
  ],
  json: [
    [/"(?:\\.|[^"\\])*"(?=\s*:)/y, 'fn'],
    [/"(?:\\.|[^"\\])*"/y, 'str'],
    [/\b(?:true|false|null)\b/y, 'kw'],
    [/-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/y, 'num']
  ],
  html: [
    [/<!--[\s\S]*?-->/y, 'com'],
    [/<\/?[A-Za-z][\w:-]*/y, 'kw'],
    [/[A-Za-z-]+(?==)/y, 'fn'],
    [/"(?:\\.|[^"\\])*"/y, 'str'],
    [/'(?:\\.|[^'\\])*'/y, 'str'],
    [/>/y, 'kw']
  ],
  css: [
    [/\/\*[\s\S]*?\*\//y, 'com'],
    [/"[^"]*"|'[^']*'/y, 'str'],
    [/@[\w-]+/y, 'kw'],
    [/[a-zA-Z-]+(?=\s*:)/y, 'fn'],
    [/#[0-9a-fA-F]{3,8}\b/y, 'num'],
    [/-?\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg)?\b/y, 'num']
  ],
  sql: [
    [/--[^\n]*/y, 'com'],
    [/\/\*[\s\S]*?\*\//y, 'com'],
    [/'[^']*'/y, 'str'],
    [/\b(?:SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|ALTER|DROP|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|HAVING|LIMIT|OFFSET|AS|AND|OR|NOT|NULL|IS|IN|LIKE|BETWEEN|DISTINCT|COUNT|SUM|AVG|MIN|MAX|UNION|ALL|CASE|WHEN|THEN|ELSE|END|PRIMARY|KEY|INDEX|DEFAULT)\b/y, 'kw'],
    [/\b\d+(?:\.\d+)?\b/y, 'num']
  ],
  bash: [
    [/#[^\n]*/y, 'com'],
    [/"(?:\\.|[^"\\])*"/y, 'str'],
    [/'(?:\\.|[^'\\])*'/y, 'str'],
    [/\$\{[^}]+\}|\$[A-Za-z_][\w]*/y, 'fn'],
    [/\b(?:if|then|else|elif|fi|for|in|do|done|while|until|case|esac|function|return|export|local|readonly|echo|cd|ls|cat|grep|sed|awk|rm|cp|mv|mkdir|chmod|sudo|exit|source)\b/y, 'kw'],
    [/\b\d+\b/y, 'num']
  ]
};
function hlCode(text, lang) {
  const rules = HL_RULES[lang];
  if (!rules) return esc(text);
  let out = '', i = 0;
  while (i < text.length) {
    let hit = false;
    for (let k = 0; k < rules.length; k++) {
      const re = rules[k][0];
      re.lastIndex = i;
      const m = re.exec(text);
      if (m && m.index === i && m[0].length) {
        out += '<span class="tok-' + rules[k][1] + '">' + esc(m[0]) + '</span>';
        i += m[0].length;
        hit = true;
        break;
      }
    }
    if (!hit) { out += esc(text[i]); i++; }
  }
  return out;
}
/* 提取代码文本：把 <br> / <div> 还原成换行，否则高亮后多行会挤成一行 */
function codeText(node) {
  if (!node) return '';
  let out = '';
  const walk = n => {
    n.childNodes.forEach(c => {
      if (c.nodeType === 3) out += c.nodeValue;
      else if (c.nodeName === 'BR') out += '\n';
      else if (c.nodeName === 'DIV' || c.nodeName === 'P') {
        if (out && !out.endsWith('\n')) out += '\n';
        walk(c);
      } else if (c.nodeType === 1) walk(c);
    });
  };
  walk(node);
  return out.replace(/\u200b/g, '');
}
function caretOffsetIn(root) {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!root.contains(r.startContainer)) return null;
  const pre = r.cloneRange();
  pre.selectNodeContents(root);
  try { pre.setEnd(r.startContainer, r.startOffset); } catch (e) { return null; }
  return codeText(pre.cloneContents()).length;
}
function setCaretOffsetIn(root, offset) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let remain = offset, node;
  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length;
    if (remain <= len) {
      const r = document.createRange();
      r.setStart(node, remain);
      r.collapse(true);
      restoreRange(r);
      return true;
    }
    remain -= len;
  }
  placeCaretAtEnd(root);
  return false;
}
function paintCode(blk) {
  const pre = $('pre', blk);
  if (!pre) return;
  const code = $('code', pre) || pre;
  if (pre._composing) return;
  const lang = blk.dataset.lang || 'javascript';
  const text = codeText(code);
  const focused = document.activeElement === pre || pre.contains(document.activeElement);
  const off = focused ? caretOffsetIn(pre) : null;
  code.innerHTML = text ? hlCode(text, lang) : '<br>';
  if (focused && off != null) setCaretOffsetIn(pre, off);
}

function initCode(blk) {
  const head = $('.code-head', blk);
  const sel = $('select', blk), pre = $('pre', blk), copy = $('[data-copy]', blk);
  let foldBtn = $('[data-codefold]', blk);
  // 兼容旧文档 / 粘贴来的代码块：自动补上收起按钮，并统一右侧按钮容器
  if (head && !foldBtn) {
    foldBtn = document.createElement('button');
    foldBtn.className = 'cbtn code-fold';
    foldBtn.setAttribute('data-codefold', '');
    foldBtn.setAttribute('contenteditable', 'false');
    foldBtn.innerHTML = CODE_FOLD_ICON;
    let acts = $('.code-head-acts', head);
    if (!acts) {
      acts = document.createElement('span');
      acts.className = 'code-head-acts';
      acts.setAttribute('contenteditable', 'false');
      Array.from(head.children).filter(x => x !== sel).forEach(x => acts.appendChild(x));
      head.appendChild(acts);
    }
    acts.insertBefore(foldBtn, acts.firstChild);
  }
  if (foldBtn) {
    const syncFold = () => {
      const collapsed = blk.classList.contains('code-collapsed');
      foldBtn.title = collapsed ? '展开代码' : '收起代码';
      foldBtn.setAttribute('aria-label', foldBtn.title);
      foldBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      foldBtn.classList.toggle('is-collapsed', collapsed);
    };
    foldBtn.onclick = e => {
      e.preventDefault(); e.stopPropagation();
      blk.classList.toggle('code-collapsed');
      syncFold();
      markDirty();
    };
    syncFold();
  }
  if (sel) sel.onchange = () => { blk.dataset.lang = sel.value; paintCode(blk); markDirty(); };
  if (copy) copy.onclick = () => {
    const text = pre.innerText || pre.textContent || '';
    const done = () => toast('代码已复制');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else fallbackCopy(text, done);
  };
  if (pre && !pre._bound) {
    pre._bound = true;
    pre.addEventListener('keydown', e => {
      if (e.key === 'Tab') {
        e.preventDefault();
        document.execCommand('insertText', false, '  ');
      }
    });
    pre.addEventListener('compositionstart', () => { pre._composing = true; });
    pre.addEventListener('compositionend', () => { pre._composing = false; paintCode(blk); });
    pre.addEventListener('input', () => {
      clearTimeout(pre._hlT);
      pre._hlT = setTimeout(() => paintCode(blk), 240);
    });
    pre.addEventListener('blur', () => paintCode(blk));
    pre.addEventListener('paste', () => setTimeout(() => paintCode(blk), 60));
  }
  paintCode(blk);
}
function fallbackCopy(text, cb) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;left:-9999px';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); cb && cb(); } catch (e) { toast('复制失败'); }
  ta.remove();
}
/* 复制富文本（HTML + 纯文本）到系统剪贴板：优先 Clipboard API，失败回退隐藏 contenteditable + execCommand('copy')。
   用于块菜单「复制 / 剪切」，粘贴到其他笔记（甚至其他应用）可还原表格/代码块/图片等块结构。 */
function copyHTMLToClipboard(html, text, cb) {
  const done = () => { try { cb && cb(); } catch (e) { } };
  try {
    if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      const item = new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text || ''], { type: 'text/plain' })
      });
      navigator.clipboard.write([item]).then(done).catch(() => fallbackCopyHTML(html, text, done));
      return;
    }
  } catch (e) { }
  fallbackCopyHTML(html, text, done);
}
function fallbackCopyHTML(html, text, cb) {
  const box = document.createElement('div');
  box.contentEditable = 'true';
  box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none;';
  box.innerHTML = html;
  document.body.appendChild(box);
  const sel = getSelection();
  let prev = null;
  try { if (sel && sel.rangeCount) prev = sel.getRangeAt(0).cloneRange(); } catch (e) { }
  try {
    try { box.focus(); } catch (e) { }
    const range = document.createRange();
    range.selectNodeContents(box);
    if (sel) { sel.removeAllRanges(); sel.addRange(range); }
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { }
    if (sel) sel.removeAllRanges();
    if (prev) { try { sel.addRange(prev); } catch (e) { } }
    box.remove();
    if (ok) { try { cb && cb(); } catch (e) { } }
    else fallbackCopy(text || '', cb);
  } catch (e) {
    box.remove();
    fallbackCopy(text || '', cb);
  }
}
/* 提取一个块（含折叠标题的收起内容）用于复制：去掉运行时 id / 折叠按钮 / 隐藏类 */
function blockCopyHTML(block) {
  const foldScope = block.classList.contains('fold-collapsed') ? headingFoldScope(block) : [];
  const clean = el => {
    const c = el.cloneNode(true);
    c.removeAttribute('id');
    $$('.hfold', c).forEach(b => b.remove());
    c.classList.remove('fold-hidden', 'fold-collapsed', 'sel', 'active');
    c.querySelectorAll && c.querySelectorAll('.sel').forEach(x => x.classList.remove('sel'));
    return c;
  };
  const box = document.createElement('div');
  box.appendChild(clean(block));
  foldScope.forEach(el => box.appendChild(clean(el)));
  const html = box.innerHTML;
  const text = Array.from(box.children)
    .map(el => (el.innerText || el.textContent || '').trim())
    .filter(Boolean).join('\n');
  return { html, text };
}

/* =========================================================
   表格
   ========================================================= */
function cellOf(table) {
  const sel = getSelection();
  let n = sel.anchorNode;
  if (!n) return null;
  if (n.nodeType === 3) n = n.parentNode;
  const cell = n.closest ? n.closest('td,th') : null;
  return cell && table.contains(cell) ? cell : null;
}
function ensureColgroup(table) {
  let cg = $('colgroup', table);
  const n = table.rows[0]?.cells.length || 1;
  if (!cg) {
    cg = document.createElement('colgroup');
    table.insertBefore(cg, table.firstChild);
  }
  while (cg.children.length < n) cg.appendChild(document.createElement('col'));
  while (cg.children.length > n) cg.removeChild(cg.lastElementChild);
  return cg;
}
function isDarkColor(hex) {
  const c = String(hex).replace('#', '');
  if (c.length < 6) return false;
  const r = parseInt(c.slice(0, 2), 16), g = parseInt(c.slice(2, 4), 16), b = parseInt(c.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 145;
}
function applyBg(el, color) {
  if (!color) { el.style.backgroundColor = ''; el.style.color = ''; return; }
  el.style.backgroundColor = color;
  el.style.color = isDarkColor(color) ? '#ffffff' : '';
}
const TBL_COLORS = ['#f2f3f5', '#e8f8f0', '#eaf2ff', '#fff7e6', '#ffeceb', '#f4ecff', '#fffbe6', '#1f2329', ''];

function openPalette(anchor, colors, cb, title = '选择底色') {
  $$('.palette').forEach(p => p.remove());
  const p = document.createElement('div');
  p.className = 'palette';
  p.innerHTML = `<div class="p-title">${esc(title)}</div>` +
    colors.map(c => `<i data-c="${c}" style="${c ? 'background:' + c : 'background:linear-gradient(135deg,transparent 44%,#f54a45 44%,#f54a45 56%,transparent 56%)'}" title="${c || '清除'}"></i>`).join('');
  document.body.appendChild(p);
  const r = anchor.getBoundingClientRect();
  p.style.left = clamp(r.left, 12, innerWidth - p.offsetWidth - 12) + 'px';
  p.style.top = Math.min(r.bottom + 6, innerHeight - p.offsetHeight - 12) + 'px';
  $$('i', p).forEach(i => i.onclick = () => { cb(i.dataset.c); p.remove(); });
  setTimeout(() => {
    const off = e => { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('mousedown', off); } };
    document.addEventListener('mousedown', off);
  }, 0);
}

function tableAddRow(table, afterRow) {
  const ref = afterRow || table.rows[table.rows.length - 1];
  const nr = table.insertRow(ref ? ref.rowIndex + 1 : -1);
  const n = ref ? ref.cells.length : 1;
  for (let i = 0; i < n; i++) {
    const td = document.createElement('td');
    td.contentEditable = 'true'; td.innerHTML = '<br>';
    nr.appendChild(td);
  }
  return nr;
}
function tableAddCol(table, afterIdx) {
  const cg = ensureColgroup(table);
  const idx = (afterIdx == null ? table.rows[0].cells.length - 1 : afterIdx);
  Array.from(table.rows).forEach(r => {
    const isHead = r.parentElement.tagName === 'THEAD' || r.cells[0]?.tagName === 'TH';
    const c = document.createElement(isHead ? 'th' : 'td');
    c.contentEditable = 'true';
    c.innerHTML = isHead ? '新列' : '<br>';
    r.insertBefore(c, r.cells[idx + 1] || null);
  });
  const col = document.createElement('col');
  // 新列必须有明确宽度：否则在 table-layout:fixed 下会抢占其他列空间
  const refCol = cg.children[idx];
  const refW = parseFloat(refCol?.style.width) || 0;
  const newW = refW > 0 ? refW : 120;
  col.style.width = newW + 'px';
  cg.insertBefore(col, cg.children[idx + 1] || null);
  // 表格总宽恒由 CSS 100% 决定：新列宽度交给 colgroup 即可，
  // 绝不再把「各列之和」写回 table.style.width（那会在拖窄列后留下右侧空白）
  return idx + 1;
}
/* ===== 表格行 / 列选择手柄与操作条 ===== */
let activeTblBlk = null;
function clearTableSel(blk) {
  const target = blk || activeTblBlk;
  if (target) {
    $$('td.tbl-sel, th.tbl-sel, td.tbl-hover-line, th.tbl-hover-line', target).forEach(x => x.classList.remove('tbl-sel', 'tbl-hover-line'));
    $$('.tbl-rh.on,.tbl-ch.on', target).forEach(x => x.classList.remove('on'));
  }
  activeTblBlk = null;
  const bar = $('#tblBar'); if (bar) bar.classList.remove('show');
}
// 点击表格外部 / 滚动时收起操作栏，避免一直挂着
document.addEventListener('mousedown', e => {
  if (!activeTblBlk) return;
  if (e.target.closest && (e.target.closest('#tblBar') || e.target.closest('.tbl-rh,.tbl-ch'))) return;
  // 点当前表格里「非选中行/列」的单元格 → 释放选中态并收起操作栏
  const cell = e.target.closest && e.target.closest('td,th');
  if (cell && activeTblBlk.contains(cell)) {
    if (!cell.classList.contains('tbl-sel')) clearTableSel();
    return;
  }
  if (e.target.closest && activeTblBlk.contains(e.target)) return;
  clearTableSel();
});
document.addEventListener('scroll', () => { if (activeTblBlk) clearTableSel(); }, true);
const MIN_COL_HIT = 24;
function buildTableHandles(blk) {
  const scroll = $('.tbl-scroll', blk), table = scroll && $('table', scroll);
  if (!table) return;
  $$('.tbl-rail,.tbl-crail', blk).forEach(x => x.remove());
  const dot = '<svg viewBox="0 0 12 12" fill="currentColor"><circle cx="3" cy="2.5" r="1"/><circle cx="9" cy="2.5" r="1"/><circle cx="3" cy="6" r="1"/><circle cx="9" cy="6" r="1"/><circle cx="3" cy="9.5" r="1"/><circle cx="9" cy="9.5" r="1"/></svg>';
  const rail = document.createElement('div'); rail.className = 'tbl-rail'; rail.contentEditable = 'false';
  const crail = document.createElement('div'); crail.className = 'tbl-crail'; crail.contentEditable = 'false';
  Array.from(table.rows).forEach((tr, i) => {
    const b = document.createElement('button');
    b.className = 'tbl-rh'; b.dataset.row = i; b.innerHTML = dot;
    b.style.height = Math.max(20, tr.offsetHeight) + 'px';
    b.onmouseenter = () => Array.from(tr.cells).forEach(c => c.classList.add('tbl-hover-line'));
    b.onmouseleave = () => Array.from(tr.cells).forEach(c => c.classList.remove('tbl-hover-line'));
    b.onclick = e => { e.stopPropagation(); selectTableRow(blk, i); };
    rail.appendChild(b);
  });
  const head = table.rows[0];
  if (head) Array.from(head.cells).forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'tbl-ch'; b.dataset.col = i; b.innerHTML = dot;
    // 用实际渲染宽度，保证拖动列宽后热区与列宽一一对应
    b.style.width = Math.max(MIN_COL_HIT, Math.round(c.getBoundingClientRect().width)) + 'px';
    b.onmouseenter = () => Array.from(table.rows).forEach(tr => { const cc = tr.cells[i]; if (cc) cc.classList.add('tbl-hover-line'); });
    b.onmouseleave = () => Array.from(table.rows).forEach(tr => { const cc = tr.cells[i]; if (cc) cc.classList.remove('tbl-hover-line'); });
    b.onclick = e => { e.stopPropagation(); selectTableCol(blk, i); };
    crail.appendChild(b);
  });
  // 用表格内部坐标（offset*）对齐，避免 getBoundingClientRect 在滚动/缩放下错位
  rail.style.left = Math.max(0, scroll.offsetLeft - 22) + 'px';
  rail.style.top = scroll.offsetTop + 'px';
  crail.style.left = scroll.offsetLeft + 'px';
  crail.style.top = Math.max(0, scroll.offsetTop - 18) + 'px';
  // 热区轨道宽度 = 表格实际宽度（而非容器宽度），避免表格缩窄后热区铺到右侧留白上
  crail.style.width = Math.round(table.getBoundingClientRect().width) + 'px';
  scroll.parentNode.insertBefore(crail, scroll);
  scroll.parentNode.insertBefore(rail, scroll);
}
function showTblBar(anchorRect, html, acts) {
  const bar = $('#tblBar'); if (!bar) return;
  bar.innerHTML = html;
  bar.classList.add('show');   // 先显示才能量到高度
  bar.style.left = Math.max(8, anchorRect.left - 24) + 'px';
  // 放在选中行上方，不盖住正在操作的那一行
  bar.style.top = Math.max(8, anchorRect.top - bar.offsetHeight - 6) + 'px';
  $$('[data-op]', bar).forEach(b => b.onclick = () => acts(b.dataset.op));
}
function selectTableRow(blk, idx) {
  clearTableSel();
  activeTblBlk = blk;
  const table = $('table', blk), tr = table && table.rows[idx]; if (!tr) return;
  Array.from(tr.cells).forEach(c => c.classList.add('tbl-sel'));
  const rh = $('.tbl-rh[data-row="' + idx + '"]', blk); if (rh) rh.classList.add('on');
  showTblBar(tr.getBoundingClientRect(),
    '<button class="mbtn" data-op="rowup">↑ 上移</button>' +
    '<button class="mbtn" data-op="rowdown">↓ 下移</button>' +
    '<button class="mbtn" data-op="rowbefore">＋ 上方插入</button>' +
    '<button class="mbtn" data-op="rowafter">＋ 下方插入</button>' +
    '<button class="mbtn" data-op="rowdel" style="color:var(--danger)">删除行</button>',
    op => applyTableOp(blk, idx, op));
}
function selectTableCol(blk, idx) {
  clearTableSel();
  activeTblBlk = blk;
  const table = $('table', blk); if (!table) return;
  Array.from(table.rows).forEach(tr => { const c = tr.cells[idx]; if (c) c.classList.add('tbl-sel'); });
  const ch = $('.tbl-ch[data-col="' + idx + '"]', blk); if (ch) ch.classList.add('on');
  const head = table.rows[0] && table.rows[0].cells[idx];
  showTblBar(head ? head.getBoundingClientRect() : table.getBoundingClientRect(),
    '<button class="mbtn" data-op="colleft">← 左移</button>' +
    '<button class="mbtn" data-op="colright">→ 右移</button>' +
    '<button class="mbtn" data-op="colbefore">＋ 左侧插入</button>' +
    '<button class="mbtn" data-op="colafter">＋ 右侧插入</button>' +
    '<button class="mbtn" data-op="coldel" style="color:var(--danger)">删除列</button>',
    op => applyTableOp(blk, idx, op));
}
function applyTableOp(blk, idx, op) {
  const table = $('table', blk); if (!table) return;
  const rows = table.rows.length, cols = table.rows[0] ? table.rows[0].cells.length : 0;
  try {
    if (op === 'rowup' && idx > 0) {
      const tr = table.rows[idx], prev = table.rows[idx - 1];
      tr.parentNode.insertBefore(tr, prev);
      buildTableHandles(blk); selectTableRow(blk, idx - 1);
    }
    else if (op === 'rowdown' && idx < rows - 1) {
      const tr = table.rows[idx], next = table.rows[idx + 1];
      tr.parentNode.insertBefore(next, tr);
      buildTableHandles(blk); selectTableRow(blk, idx + 1);
    }
    else if (op === 'rowbefore') { table.insertRow(idx).innerHTML = Array.from({length:cols},()=>'<td contenteditable="true"><br></td>').join(''); buildTableHandles(blk); selectTableRow(blk, idx); }
    else if (op === 'rowafter') { table.insertRow(idx+1).innerHTML = Array.from({length:cols},()=>'<td contenteditable="true"><br></td>').join(''); buildTableHandles(blk); selectTableRow(blk, idx+1); }
    else if (op === 'rowdel' && rows > 1) { table.deleteRow(idx); clearTableSel(blk); buildTableHandles(blk); }
    else if (op === 'colleft' && idx > 0) { Array.from(table.rows).forEach(tr => { const c = tr.cells[idx]; tr.deleteCell(idx); tr.insertBefore(c, tr.cells[idx-1]); }); buildTableHandles(blk); selectTableCol(blk, idx-1); }
    else if (op === 'colright' && idx < cols-1) { Array.from(table.rows).forEach(tr => { const c = tr.cells[idx]; tr.deleteCell(idx); tr.insertBefore(c, tr.cells[idx+1] || null); }); buildTableHandles(blk); selectTableCol(blk, idx+1); }
    else if (op === 'colbefore') { Array.from(table.rows).forEach(tr => { const c = document.createElement(tr.cells[0] ? tr.cells[0].tagName.toLowerCase() : 'td'); c.contentEditable='true'; c.innerHTML='<br>'; tr.insertBefore(c, tr.cells[idx]); }); ensureColgroup(table); buildTableHandles(blk); selectTableCol(blk, idx); }
    else if (op === 'colafter') { Array.from(table.rows).forEach(tr => { const c = document.createElement(tr.cells[0] ? tr.cells[0].tagName.toLowerCase() : 'td'); c.contentEditable='true'; c.innerHTML='<br>'; tr.insertBefore(c, tr.cells[idx+1] || null); }); ensureColgroup(table); buildTableHandles(blk); selectTableCol(blk, idx+1); }
    else if (op === 'coldel' && cols > 1) { Array.from(table.rows).forEach(tr => tr.deleteCell(idx)); ensureColgroup(table); clearTableSel(blk); buildTableHandles(blk); }
  } catch (e) { toast('操作失败：' + (e.message || e)); }
  markDirty();
}

function upgradeTable(blk, table) {
  // 兼容旧文档：补齐 colgroup / 工具按钮 / 加行加列按钮
  ensureColgroup(table);
  const tools = $('.tbl-tools', blk);
  if (tools && !$('[data-tbl="headcolor"]', tools)) {
    const b = document.createElement('button');
    b.dataset.tbl = 'headcolor';
    b.title = '设置表头底色';
    b.textContent = '表头色';
    tools.insertBefore(b, $('.del', tools) || null);
  }
  if (!$('.tbl-add-col', blk)) {
    const b = document.createElement('button');
    b.className = 'tbl-add-col';
    b.contentEditable = 'false';
    b.dataset.tbl = 'addcolend';
    b.title = '在右侧添加一列';
    b.textContent = '＋';
    blk.appendChild(b);
  }
  if (!$('.tbl-add-row', blk)) {
    const b = document.createElement('button');
    b.className = 'tbl-add-row';
    b.contentEditable = 'false';
    b.dataset.tbl = 'addrowend';
    b.title = '在下方添加一行';
    b.textContent = '＋';
    blk.appendChild(b);
  }
}
function startColDrag(e, table, i) {
  if (e.button !== undefined && e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const blk = table.closest('.table-blk');
  const startX = e.clientX;
  const cg = ensureColgroup(table);
  const cols = Array.from(cg.children);
  const MIN = 48;

  // 以当前实际渲染宽度为基准（colgroup 里没写宽度的列也要补上）
  const widths = Array.from(table.rows[0].cells).map(c => c.getBoundingClientRect().width);
  table.style.tableLayout = 'fixed';
  table.style.width = Math.round(widths.reduce((a, w) => a + w, 0)) + 'px';
  // 新建表格的 col 是百分比（等分），拖拽时必须先换成 px，
  // 否则 parseFloat('33.33%') 会被当成 33px，一拖就把其它列压扁。
  // 其它列按「当前实际宽度」原样落成 px，不要用 MIN 抬升：
  // 否则窄列会被强行撑到 48px，拖一列时整张表跟着跳。
  cols.forEach((c, j) => { c.style.width = Math.round(widths[j] || MIN) + 'px'; });
  // 表格宽度 = 各列宽之和，写在本表格自己的 style 上：
  // - 每个表格互相独立，拖 A 绝不影响 B；
  // - 拖窄就真缩窄，不残留「隐藏的线」；
  // - 总宽超过 .tbl-scroll 容器时由 overflow-x:auto 提供左右滚动。
  // 固定基准：必须在这里一次性快照，move 里用「基准 + 累计位移」，
  // 否则每帧读回已被修改的 style.width 会造成位移累加（拖 60 变 270）。
  const startW = cols.map(c => parseFloat(c.style.width) || MIN);
  const applyWidth = () => {
    cols.forEach((c, j) => { c.style.width = Math.round(startW[j]) + 'px'; });
    table.style.width = Math.round(startW.reduce((a, w) => a + w, 0)) + 'px';
  };
  applyWidth();

  document.body.classList.add('col-dragging');
  try { e.target.setPointerCapture?.(e.pointerId); } catch (err) { }

  const move = ev => {
    const delta = ev.clientX - startX;
    // 只改当前拖动列，其余列宽保持快照值 —— 其他表格更不会被触碰
    // 用「该列初始宽度 + 本帧累计位移」重算，避免每帧读回已改宽度导致位移累加
    startW[i] = Math.max(MIN, (widths[i] || MIN) + delta);
    applyWidth();
    syncColHandles(blk);
  };
  const up = () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', up);
    document.body.classList.remove('col-dragging');
    try { e.target.releasePointerCapture?.(e.pointerId); } catch (err) { }
    syncColHandles(blk);
    buildTableHandles(blk);   // 重建列选择热区，宽度与新的列宽一致
    markDirty();
    UndoStack.snap(true);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up);
}
/* 把手定位：一律用「相对表格内容左上角」的偏移。
   表格与把手同处一个滚动容器，absolute 定位天然跟随内容滚动，
   所以绝不能再叠加 scrollLeft（之前叠加导致横滚后整体错位）。 */
function syncColHandles(blk) {
  if (!blk) return;
  const scroller = $('.tbl-scroll', blk), table = $('table', blk);
  if (!scroller || !table) return;
  // 表头可能带 colspan，直接拿 rows[0] 会让「把手数量/位置」和真实列错位。
  // 取 cells 最多的那一行作为列边界基准，位置才和视觉上的竖线对得上。
  let row = table.rows[0];
  for (const r of Array.from(table.rows)) {
    if (r.cells.length > (row ? row.cells.length : 0)) row = r;
  }
  if (!row || !row.cells.length) { $$('.col-handle', scroller).forEach(h => h.remove()); return; }

  // 复用已有把手，避免反复增删导致闪烁
  let handles = $$('.col-handle', scroller);
  const need = row.cells.length;
  while (handles.length < need) {
    const h = document.createElement('div');
    h.className = 'col-handle';
    scroller.appendChild(h);
    handles.push(h);
  }
  while (handles.length > need) { handles.pop().remove(); }

  // 以滚动容器的「内容坐标」为基准：把手是 scroller 的绝对定位子元素，
  // 用 (单元格右边界 - 容器内容左边界 + 横向滚动量) 才能在任何滚动位置都压在列线上。
  const sRect = scroller.getBoundingClientRect();
  const cs = getComputedStyle(scroller);
  const padL = parseFloat(cs.paddingLeft) || 0;
  const bdL = parseFloat(cs.borderLeftWidth) || 0;
  const originX = sRect.left + bdL + padL;
  const scrollL = scroller.scrollLeft || 0;
  const tH = Math.max(0, table.getBoundingClientRect().height);
  Array.from(row.cells).forEach((cell, i) => {
    const h = handles[i];
    if (!h) return;
    const r = cell.getBoundingClientRect();
    const last = i === need - 1;
    h.dataset.col = i;
    h.classList.toggle('is-last', last);
    // 把手 11px 宽、margin-left:-5.5px 居中压在列线上；最后一列的把手会往右探出
    // ~6px，被算进 scrollWidth，于是「表格正好铺满」也会冒出横向滚动条。
    // 这里把右边界收进来，保证滚动宽度不超过可视宽度。
    h.style.left = Math.round(r.right - originX + scrollL) + 'px';
    h.style.height = tH + 'px';
    h.style.top = (bdL) + 'px';
    if (!h._bound) {
      h._bound = true;
      h.addEventListener('pointerdown', e => startColDrag(e, table, i));
    }
    h._colIndex = i;
  });
}
function initTable(blk) {
  const table = $('table', blk);
  if (!table) return;
  upgradeTable(blk, table);
  // 表格宽度按「各列之和」写在自身 style 上，跨表格互不干扰；
  // 保留用户拖动后的宽度（不再强制清空回 100%），超过容器由 .tbl-scroll 横向滚动。
  $$('td,th', table).forEach(c => c.contentEditable = 'true');

  $$('.tbl-tools button, .tbl-add-col, .tbl-add-row', blk).forEach(btn => {
    btn.onmousedown = e => e.preventDefault();
    btn.onclick = e => {
      e.stopPropagation();
      const act = btn.dataset.tbl;
      const cell = cellOf(table) || table.rows[table.rows.length - 1]?.cells[0];
      if (!cell && act !== 'addrowend' && act !== 'addcolend') return;
      const row = cell?.parentElement, colIdx = cell?.cellIndex ?? 0;
      if (act === 'row') tableAddRow(table, row);
      else if (act === 'col') tableAddCol(table, colIdx);
      else if (act === 'addrowend') tableAddRow(table, table.rows[table.rows.length - 1]);
      else if (act === 'addcolend') tableAddCol(table, table.rows[0].cells.length - 1);
      else if (act === 'delrow') { if (table.rows.length > 1) table.deleteRow(row.rowIndex); }
      else if (act === 'delcol') {
        if (row.cells.length > 1) {
          Array.from(table.rows).forEach(r => r.deleteCell(colIdx));
          const cg = $('colgroup', table);
          if (cg && cg.children[colIdx]) cg.removeChild(cg.children[colIdx]);
        }
      } else if (act === 'headcolor') {
        openPalette(btn, TBL_COLORS, c => {
          $$('th', table).forEach(th => applyBg(th, c));
          markDirty();
        });
        return;
      } else if (act === 'cellbg') {
        openColorPanel(btn, {
          title: '单元格底色', cmd: '',
          apply: c => applyBg(cell, c),
          recentKey: 'recentCellBg'
        });
        return;
      } else if (act === 'del') {
        const p = emptyP();
        blk.replaceWith(p);
        placeCaretAtStart(p);
      }
      initTable(blk);
      markDirty();
    };
  });

  // 列宽拖拽：整表高度的把手，覆盖在每列右边界上（含最后一列）
  requestAnimationFrame(() => { syncColHandles(blk); buildTableHandles(blk); });
  // 嵌套在单元格里的表格：工具栏被隐藏，单独给一个删除入口
  if (blk.parentElement && blk.parentElement.closest('td')) {
    let nd = $('.nested-del', blk);
    if (!nd) {
      nd = document.createElement('button');
      nd.className = 'nested-del'; nd.contentEditable = 'false'; nd.title = '删除这个嵌套表格';
      nd.textContent = '删除嵌套表格';
      const doDel = ev => {
        if (!blk.isConnected) return;
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        const parent = blk.parentElement;
        blk.remove();
        if (activeTblBlk && !activeTblBlk.isConnected) clearTableSel();
        if (parent) buildTableHandles(parent.closest('.table-blk') || parent);
        markDirty(); buildOutlineSoon();
        toast('已删除嵌套表格');
      };
      nd.onmousedown = doDel;
      nd.onclick = doDel;
      blk.insertBefore(nd, blk.firstChild);
    }
  }
  const scroller = $('.tbl-scroll', blk);
  if (scroller && !scroller._colBound) {
    scroller._colBound = true;
    // 横向滚动时把手要跟着内容走
    scroller.addEventListener('scroll', () => syncColHandles(blk), { passive: true });
    // 容器尺寸变化（窗口缩放、分栏、大纲开关）
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => syncColHandles(blk));
      ro.observe(scroller);
      ro.observe(table);
      scroller._colRO = ro;
    }
  }
  if (!table._bound) {
    table._bound = true;
    table.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      // 单元格里的待办：Tab / Shift+Tab 用于待办子任务缩进，不切换单元格。
      // WKWebView 下 contenteditable 的按键 target 有时是 td 而不是 .todo-text，需要同时看选区。
      let tgtTodo = e.target && e.target.closest ? e.target.closest('.todo-item') : null;
      if (!tgtTodo) {
        try {
          const selT = getSelection();
          let nT = selT && selT.anchorNode;
          if (nT && nT.nodeType === 3) nT = nT.parentNode;
          tgtTodo = nT && nT.closest ? nT.closest('.todo-item') : null;
        } catch (err) { }
      }
      if (tgtTodo && table.contains(tgtTodo)) return;
      const cells = $$('td,th', table);
      const cur = cellOf(table);
      if (!cur) return;
      const i = cells.indexOf(cur);
      e.preventDefault();
      const next = cells[i + (e.shiftKey ? -1 : 1)];
      if (next) { next.focus(); placeCaretAtEnd(next); }
      else if (!e.shiftKey) {
        const nr = tableAddRow(table, table.rows[table.rows.length - 1]);
        placeCaretAtEnd(nr.cells[0]);
        markDirty();
      }
    });
  }
}

/* ---------------- 单元格工具条 ---------------- */
const ALIGN_ICON = {
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M4 12h10M4 18h13"/></svg>',
  center: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M7 12h10M5 18h14"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M10 12h10M7 18h13"/></svg>'
};
let curCell = null;
function hideCellBar() {
  const bar = $('#cellBar');
  if (bar) bar.classList.remove('show');
  curCell = null;
}
function showCellBar(cell) {
  curCell = cell;
  const bar = $('#cellBar');
  if (!bar) return;
  bar.innerHTML =
    TBL_COLORS.slice(0, 8).concat(['']).map(c =>
      `<i class="sw ${c ? '' : 'none'}" data-color="${c}" style="${c ? 'background:' + c : ''}" title="${c || '清除底色'}"></i>`).join('') +
    '<span class="sep"></span>' +
    `<button data-align="left" title="左对齐">${ALIGN_ICON.left}</button>` +
    `<button data-align="center" title="居中">${ALIGN_ICON.center}</button>` +
    `<button data-align="right" title="右对齐">${ALIGN_ICON.right}</button>` +
    '<span class="sep"></span>' +
    `<button data-cell="row" title="下方插入行">＋行</button>` +
    `<button data-cell="col" title="右侧插入列">＋列</button>` +
    `<button data-cell="todo" title="在单元格内插入可勾选的待办">☑ 待办</button>` +
    `<button data-cell="nest" title="在单元格内插入表格">⊞ 嵌套表</button>` +
    `<button data-cell="delrow" title="删除本行">－行</button>` +
    `<button data-cell="delcol" title="删除本列">－列</button>`;
  bar.classList.add('show');
  const r = cell.getBoundingClientRect();
  const w = bar.offsetWidth, h = bar.offsetHeight;
  let left = clamp(r.left, 12, innerWidth - w - 12);
  let top = r.top - h - 8;
  if (top < 56) top = r.bottom + 8;
  bar.style.left = left + 'px';
  bar.style.top = top + 'px';
  const curAlign = (cell.style.textAlign || 'left');
  $$('[data-align]', bar).forEach(b => b.classList.toggle('on', b.dataset.align === curAlign));
}
function initCellBar() {
  const bar = $('#cellBar');
  bar.addEventListener('mousedown', e => e.preventDefault());
  bar.addEventListener('click', e => {
    const sw = e.target.closest('.sw');
    const btn = e.target.closest('button');
    if (sw && curCell) {
      applyBg(curCell, sw.dataset.color);
      markDirty();
      return;
    }
    if (!btn || !curCell) return;
    const table = curCell.closest('table');
    const blk = curCell.closest('.table-blk');
    const row = curCell.parentElement, colIdx = curCell.cellIndex;
    if (btn.dataset.align) {
      curCell.style.textAlign = btn.dataset.align;
      markDirty();
      $$('[data-align]', bar).forEach(b => b.classList.toggle('on', b === btn));
      return;
    }
    const act = btn.dataset.cell;
    if (act === 'row') tableAddRow(table, row);
    else if (act === 'col') tableAddCol(table, colIdx);
    else if (act === 'todo') {
      placeCaretAtEnd(curCell);
      makeTodo();
      hideCellBar();
      return;
    }
    else if (act === 'nest') {
      if (!curCell.textContent.trim()) curCell.innerHTML = '';
      const nt = blockTable(2, 2);
      nt.style.maxWidth = '100%';
      curCell.appendChild(nt);
      initTable(nt);
      markDirty();
      hideCellBar();
      toast('已插入嵌套表格');
      return;
    }
    else if (act === 'delrow') { if (table.rows.length > 1) table.deleteRow(row.rowIndex); }
    else if (act === 'delcol') {
      if (row.cells.length > 1) {
        Array.from(table.rows).forEach(r => r.deleteCell(colIdx));
        const cg = $('colgroup', table);
        if (cg && cg.children[colIdx]) cg.removeChild(cg.children[colIdx]);
      }
    }
    if (blk) initTable(blk);
    markDirty();
    hideCellBar();
  });
  // 点单元格默认进入输入，不弹工具条；右键单元格才显示单元格工具条
  editor().addEventListener('contextmenu', e => {
    const cell = e.target.closest && e.target.closest('td,th');
    if (cell && cell.closest('.table-blk')) {
      e.preventDefault(); e.stopPropagation();
      showCellBar(cell);
    }
  }, true);
  document.addEventListener('mousedown', e => {
    if (!bar.classList.contains('show')) return;
    if (bar.contains(e.target)) return;
    if (e.target.closest && e.target.closest('td,th')) return;
    hideCellBar();
  });
  // 滚动时跟随单元格，滚出视口再关闭
  let cellBarTimer = 0;
  $('#docWrap').addEventListener('scroll', () => {
    if (!bar.classList.contains('show') || !curCell) return;
    const r = curCell.getBoundingClientRect();
    const w = bar.offsetWidth, h = bar.offsetHeight;
    bar.style.left = clamp(r.left, 12, innerWidth - w - 12) + 'px';
    bar.style.top = Math.max(56, r.top - h - 8) + 'px';
    clearTimeout(cellBarTimer);
    cellBarTimer = setTimeout(() => {
      if (!curCell) return;
      const rr = curCell.getBoundingClientRect();
      const wrapR = $('#docWrap').getBoundingClientRect();
      if (rr.bottom < wrapR.top + 20 || rr.top > wrapR.bottom - 10) hideCellBar();
    }, 220);
  }, { passive: true });
}

/* =========================================================
   数据表 2.0：字段类型驱动的记录表
   每列有固定类型（文本/数字/单选/多选/状态/日期/人员/复选/链接），
   支持按列筛选、排序、搜索、表格 ↔ 看板双视图，视图规则与数据分离。
   ========================================================= */
const DB_TYPES = [
  { t: 'text', n: '单行文本', ico: 'T' },
  { t: 'textarea', n: '多行文本', ico: '≡' },
  { t: 'number', n: '数字', ico: '#' },
  { t: 'select', n: '单选', ico: '▾' },
  { t: 'multi', n: '多选', ico: '▦' },
  { t: 'status', n: '状态', ico: '●' },
  { t: 'date', n: '日期', ico: '▤' },
  { t: 'person', n: '人员', ico: '@' },
  { t: 'checkbox', n: '复选框', ico: '☑' },
  { t: 'link', n: '链接', ico: '↗' }
];
const DB_COLORS = ['#3370ff', '#00b96b', '#ff9f1c', '#f0544f', '#9b59b6', '#00b8d9', '#e868a3', '#8a94a6'];

function dbDefaultOptions(type) {
  if (type === 'status') return [
    { label: '未开始', color: '#8a94a6' }, { label: '进行中', color: '#3370ff' },
    { label: '已完成', color: '#00b96b' }, { label: '已阻塞', color: '#f0544f' }
  ];
  if (type === 'select') return [
    { label: '高', color: '#f0544f' }, { label: '中', color: '#ff9f1c' }, { label: '低', color: '#00b96b' }
  ];
  if (type === 'multi') return [
    { label: '设计', color: '#3370ff' }, { label: '开发', color: '#00b96b' }, { label: '测试', color: '#9b59b6' }
  ];
  return [];
}
/* 兼容旧数据：{title, cols:[...], rows:[[...]]} → 字段化结构 */
function normalizeDB(raw) {
  if (raw && Array.isArray(raw.fields)) {
    const fields = raw.fields.map((f, i) => ({
      id: f.id || 'f' + (i + 1), name: String(f.name || ('字段' + (i + 1))),
      type: DB_TYPES.some(x => x.t === f.type) ? f.type : 'text',
      options: Array.isArray(f.options) ? f.options : dbDefaultOptions(f.type)
    }));
    const rows = (Array.isArray(raw.rows) ? raw.rows : []).map((r, i) => ({
      id: r?.id || 'r' + (i + 1), cells: (r && r.cells && typeof r.cells === 'object') ? r.cells : {}
    }));
    const view = Object.assign({ mode: 'table', search: '', sort: null, filter: null, boardField: '' }, raw.view || {});
    return { title: String(raw.title || '数据表'), fields, rows, view };
  }
  const cols = (raw && Array.isArray(raw.cols) && raw.cols.length) ? raw.cols : ['名称'];
  const fields = cols.map((c, i) => ({ id: 'f' + (i + 1), name: String(c || ('字段' + (i + 1))), type: 'text', options: [] }));
  const rows = ((raw && Array.isArray(raw.rows)) ? raw.rows : []).map((arr, i) => {
    const cells = {};
    fields.forEach((f, j) => cells[f.id] = arr && arr[j] != null ? String(arr[j]) : '');
    return { id: 'r' + (i + 1), cells };
  });
  return {
    title: String((raw && raw.title) || '数据表'), fields, rows,
    view: { mode: 'table', search: '', sort: null, filter: null, boardField: '' }
  };
}
function dbField(data, fid) { return data.fields.find(f => f.id === fid) || data.fields[0]; }
function dbOption(f, label) { return (f?.options || []).find(o => o.label === label); }
function dbCellText(f, v) {
  if (v == null) return '';
  if (f?.type === 'multi') return (Array.isArray(v) ? v : []).join('、');
  if (f?.type === 'checkbox') return v ? '是' : '否';
  return String(v);
}
function dbCellHTML(f, v) {
  const t = f?.type || 'text';
  if (t === 'checkbox') return `<span class="db-check ${v ? 'on' : ''}">${v ? '✓' : ''}</span>`;
  if (t === 'status' || t === 'select') {
    if (!v) return '<span class="db-ph">空</span>';
    return `<span class="db-tag" style="--c:${dbOption(f, v)?.color || '#8a94a6'}">${esc(v)}</span>`;
  }
  if (t === 'multi') {
    const arr = Array.isArray(v) ? v : [];
    return arr.length ? arr.map(x => `<span class="db-tag" style="--c:${dbOption(f, x)?.color || '#3370ff'}">${esc(x)}</span>`).join('') : '<span class="db-ph">空</span>';
  }
  if (t === 'person') {
    if (!v) return '<span class="db-ph">空</span>';
    return `<span class="db-person"><span class="cc-avatar" style="--c:${colorForName(v)}">${esc(v.slice(0, 1))}</span>${esc(v)}</span>`;
  }
  if (t === 'date') return v ? `<span class="db-date"><span class="cc-ico">${CLOCK_SVG}</span>${esc(fmtDateCN(v))}</span>` : '<span class="db-ph">空</span>';
  if (t === 'link') return v ? `<a class="db-link" href="${esc(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : '<span class="db-ph">空</span>';
  const s = dbCellText(f, v);
  return s ? esc(s) : '<span class="db-ph">空</span>';
}
function dbVisibleRows(data) {
  const v = data.view;
  let rows = data.rows.slice();
  const q = (v.search || '').trim().toLowerCase();
  if (q) rows = rows.filter(r => data.fields.some(f => dbCellText(f, r.cells[f.id]).toLowerCase().includes(q)));
  if (v.filter && v.filter.fid && String(v.filter.value || '').trim()) {
    const f = dbField(data, v.filter.fid), fq = String(v.filter.value).trim().toLowerCase();
    rows = rows.filter(r => dbCellText(f, r.cells[f.id]).toLowerCase().includes(fq));
  }
  if (v.sort && v.sort.fid) {
    const f = dbField(data, v.sort.fid), dir = v.sort.dir || 1;
    rows.sort((a, b) => {
      const x = dbCellText(f, a.cells[f.id]), y = dbCellText(f, b.cells[f.id]);
      if (f.type === 'number') return ((parseFloat(x) || 0) - (parseFloat(y) || 0)) * dir;
      return x.localeCompare(y, 'zh') * dir;
    });
  }
  return rows;
}
/* 导出 Markdown 时直接从 data-db 生成，表格 / 看板视图都正确 */
function dbToMarkdown(blk) {
  let data;
  try { data = normalizeDB(JSON.parse(blk.dataset.db)); } catch (e) { return ''; }
  const head = '| ' + data.fields.map(f => f.name).join(' | ') + ' |';
  const sep = '| ' + data.fields.map(() => '---').join(' | ') + ' |';
  const body = dbVisibleRows(data).map(r => '| ' + data.fields.map(f =>
    dbCellText(f, r.cells[f.id]).replace(/\|/g, '\\|').replace(/\n/g, ' ')).join(' | ') + ' |').join('\n');
  return [head, sep, body].filter(Boolean).join('\n');
}

function initDB(blk) {
  let data;
  try { data = normalizeDB(JSON.parse(blk.dataset.db)); } catch (e) { data = normalizeDB(null); }
  const save = () => { blk.dataset.db = JSON.stringify(data); markDirty(); };
  const uidF = () => 'f' + Math.random().toString(36).slice(2, 8);
  const uidR = () => 'r' + Math.random().toString(36).slice(2, 8);

  /* ---- 字段编辑 / 新增 ---- */
  const fieldDialog = (field, insertAt) => {
    const isNew = !field;
    const f = field || { id: uidF(), name: '', type: 'text', options: [] };
    const opts = (f.options || []).map(o => o.label).join(', ');
    openModal(`
      <h3>${isNew ? '新增字段' : '编辑字段'}</h3>
      <div class="db-form">
        <label>字段名称<input id="dbFName" value="${esc(f.name)}" placeholder="例如：优先级"></label>
        <label>字段类型<select id="dbFType">${DB_TYPES.map(t => `<option value="${t.t}" ${t.t === f.type ? 'selected' : ''}>${t.n}</option>`).join('')}</select></label>
        <label>选项（逗号分隔，单选 / 多选 / 状态有效）
          <input id="dbFOpts" value="${esc(opts)}" placeholder="例如：未开始, 进行中, 已完成">
        </label>
        <p class="db-hint">切换类型后，已有单元格的值不会自动转换，可点单元格重新填写。</p>
      </div>
      <div class="modal-acts"><button class="mbtn" data-cancel>取消</button><button class="mbtn primary" id="dbFOK">保存</button></div>`, b => {
      $('[data-cancel]', b).onclick = closeModal;
      $('#dbFOK', b).onclick = () => {
        const name = ($('#dbFName', b).value || '').trim() || '未命名字段';
        const type = $('#dbFType', b).value;
        const rawOpts = ($('#dbFOpts', b).value || '').split(/[,，、]+/).map(s => s.trim()).filter(Boolean);
        const oldOpts = f.options || [];
        f.name = name; f.type = type;
        f.options = rawOpts.map((label, i) => {
          const prev = oldOpts.find(o => o.label === label);
          return { label, color: prev?.color || DB_COLORS[i % DB_COLORS.length] };
        });
        if (isNew) {
          if (insertAt == null) data.fields.push(f);
          else data.fields.splice(insertAt, 0, f);
        }
        save(); closeModal(); render();
      };
      setTimeout(() => $('#dbFName', b)?.focus(), 30);
    });
  };

  /* ---- 单元格编辑：按字段类型给不同编辑器 ---- */
  const editCell = (td, f, row) => {
    const cur = row.cells[f.id];
    const commit = v => { row.cells[f.id] = v; save(); render(); };

    if (['text', 'textarea', 'number', 'link'].includes(f.type)) {
      const multi = f.type === 'textarea';
      const inp = document.createElement(multi ? 'textarea' : 'input');
      inp.className = 'db-cell-input';
      if (!multi) inp.type = f.type === 'number' ? 'number' : 'text';
      inp.value = cur == null ? '' : String(cur);
      td.innerHTML = ''; td.appendChild(inp);
      inp.focus(); if (inp.select) inp.select();
      let done = false;
      const finish = ok => {
        if (done) return; done = true;
        if (ok) commit(inp.value.trim()); else render();
      };
      inp.onblur = () => finish(true);
      inp.onkeydown = e => {
        if (e.key === 'Enter' && (!multi || e.metaKey || e.ctrlKey)) { e.preventDefault(); finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      };
      return;
    }
    if (f.type === 'checkbox') { commit(!cur); return; }
    if (f.type === 'date') {
      openChipPop(td, calendarHTML(), pop => {
        pop.classList.add('dp-pop');
        wireCalendar(pop, {
          value: cur || '',
          onPick: v => { closeChipPop(); commit(v); },
          onClear: () => { closeChipPop(); commit(''); }
        });
      });
      return;
    }
    if (f.type === 'person') {
      const people = collectPeople();
      const html = `<div class="cc-pop-hd">选择人员<span>输入姓名后回车可新建</span></div>
        <input class="cc-person-input" placeholder="输入姓名，回车添加" autocomplete="off">
        <div class="cc-person-list">${people.length
          ? people.map(p => `<button class="cc-person-item" data-name="${esc(p)}">${personInner(p)}</button>`).join('')
          : '<div class="cc-empty">还没有人员，输入姓名后回车即可新建</div>'}</div>`;
      openChipPop(td, html, pop => {
        const inp = $('.cc-person-input', pop);
        const pick = name => {
          name = (name || '').trim(); if (!name) return;
          rememberPerson(name); persist();
          closeChipPop(); commit(name);
        };
        $$('.cc-person-item', pop).forEach(x => x.onclick = () => pick(x.dataset.name));
        inp.onkeydown = e => {
          if (e.key === 'Enter') { e.preventDefault(); pick(inp.value); }
          if (e.key === 'Escape') { e.preventDefault(); closeChipPop(); }
        };
        setTimeout(() => inp.focus(), 20);
      });
      return;
    }
    // 单选 / 状态 / 多选
    const opts = (f.options && f.options.length) ? f.options : dbDefaultOptions(f.type);
    const curArr = Array.isArray(cur) ? cur : (cur ? [cur] : []);
    const html = `<div class="cc-pop-hd">${esc(f.name)}<span>${f.type === 'multi' ? '可多选' : '单选'}</span></div>
      <div class="db-opt-list">
        ${opts.map(o => `<button class="db-opt ${curArr.includes(o.label) ? 'on' : ''}" data-v="${esc(o.label)}"><span class="db-tag" style="--c:${o.color}">${esc(o.label)}</span></button>`).join('') || '<div class="cc-empty">该字段还没有选项，请在列菜单「编辑字段」里配置</div>'}
        <button class="db-opt db-opt-clear" data-v="">清除</button>
      </div>
      ${f.type === 'multi' ? '<div class="cc-pop-ft"><button class="mbtn primary cc-done">完成</button></div>' : ''}`;
    openChipPop(td, html, pop => {
      const picked = new Set(curArr);
      const closeAndCommit = v => { closeChipPop(); commit(v); };
      $$('.db-opt', pop).forEach(x => x.onclick = () => {
        const val = x.dataset.v;
        if (f.type === 'multi') {
          if (!val) { closeAndCommit([]); return; }
          picked.has(val) ? picked.delete(val) : picked.add(val);
          x.classList.toggle('on', picked.has(val));
        } else closeAndCommit(val);
      });
      const done = $('.cc-done', pop);
      if (done) done.onclick = () => closeAndCommit(Array.from(picked));
    });
  };

  /* ---- 列菜单 / 筛选 / 排序 ---- */
  const openFilter = (fid, anchor) => {
    const f = dbField(data, fid);
    const cur = data.view.filter?.fid === fid ? data.view.filter.value : '';
    const opts = f?.options || [];
    const html = `<div class="cc-pop-hd">筛选 · ${esc(f?.name || '')}</div>
      ${opts.length ? `<div class="db-opt-list">${opts.map(o => `<button class="db-opt" data-v="${esc(o.label)}"><span class="db-tag" style="--c:${o.color}">${esc(o.label)}</span></button>`).join('')}</div>` : ''}
      <input class="cc-person-input db-filter-input" placeholder="包含文字…" value="${esc(cur || '')}">
      <div class="cc-pop-ft"><button class="mbtn primary cc-ok">应用</button></div>`;
    openChipPop(anchor, html, pop => {
      const inp = $('.db-filter-input', pop);
      const apply = v => { data.view.filter = v ? { fid, value: v } : null; save(); closeChipPop(); render(); };
      $$('.db-opt', pop).forEach(x => x.onclick = () => apply(x.dataset.v));
      $('.cc-ok', pop).onclick = () => apply(inp.value.trim());
      inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); apply(inp.value.trim()); } };
      setTimeout(() => inp.focus(), 20);
    });
  };
  const openColMenu = (fid, btn) => {
    const f = dbField(data, fid);
    const idx = data.fields.findIndex(x => x.id === fid);
    popupMenu([
      { label: '✎ 编辑字段', onClick: () => fieldDialog(f) },
      { label: '← 向左插入字段', onClick: () => fieldDialog(null, idx) },
      { label: '→ 向右插入字段', onClick: () => fieldDialog(null, idx + 1) },
      { divider: true },
      { label: '↑ 按本列升序', onClick: () => { data.view.sort = { fid, dir: 1 }; save(); render(); } },
      { label: '↓ 按本列降序', onClick: () => { data.view.sort = { fid, dir: -1 }; save(); render(); } },
      { label: '⧉ 按本列筛选…', onClick: () => openFilter(fid, btn) },
      { label: '✕ 清除排序与筛选', onClick: () => { data.view.sort = null; data.view.filter = null; save(); render(); } },
      { divider: true },
      {
        label: '删除字段', danger: true, onClick: () => confirmBox({
          title: '删除字段？', desc: `「${f.name}」及其所有记录的值都会被删除。`, ok: '删除'
        }).then(ok => {
          if (!ok) return;
          data.fields = data.fields.filter(x => x.id !== fid);
          data.rows.forEach(r => delete r.cells[fid]);
          if (data.view.sort?.fid === fid) data.view.sort = null;
          if (data.view.filter?.fid === fid) data.view.filter = null;
          save(); render();
        })
      }
    ], btn);
  };
  const openSortMenu = anchor => popupMenu([
    ...data.fields.map(f => ({ label: `${f.name} ↑ 升序`, onClick: () => { data.view.sort = { fid: f.id, dir: 1 }; save(); render(); } })),
    { divider: true },
    ...data.fields.map(f => ({ label: `${f.name} ↓ 降序`, onClick: () => { data.view.sort = { fid: f.id, dir: -1 }; save(); render(); } })),
    { divider: true },
    { label: '清除排序', onClick: () => { data.view.sort = null; save(); render(); } }
  ], anchor);
  const openFilterMenu = anchor => popupMenu([
    ...data.fields.map(f => ({ label: `按「${f.name}」筛选…`, onClick: () => openFilter(f.id, anchor) })),
    { divider: true },
    { label: '清除筛选', onClick: () => { data.view.filter = null; save(); render(); } }
  ], anchor);

  /* ---- 记录编辑弹窗（看板卡片用） ---- */
  const openRowDialog = row => {
    openModal(`<h3>编辑记录</h3>
      <div class="db-form">${data.fields.map(f => {
        const v = row.cells[f.id];
        if (f.type === 'checkbox') return `<label class="db-chk"><input type="checkbox" data-fid="${f.id}" ${v ? 'checked' : ''}>${esc(f.name)}</label>`;
        if (['select', 'status', 'multi'].includes(f.type)) {
          const opts = (f.options && f.options.length) ? f.options : dbDefaultOptions(f.type);
          return `<label>${esc(f.name)}<select data-fid="${f.id}"><option value="">（空）</option>${opts.map(o => `<option value="${esc(o.label)}" ${(Array.isArray(v) ? v.includes(o.label) : v === o.label) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>`;
        }
        return `<label>${esc(f.name)}<input data-fid="${f.id}" value="${esc(dbCellText(f, v))}" ${f.type === 'date' ? 'type="date"' : f.type === 'number' ? 'type="number"' : ''}></label>`;
      }).join('')}</div>
      <div class="modal-acts"><button class="mbtn" data-cancel>取消</button><button class="mbtn primary" id="dbRowOK">保存</button></div>`, b => {
      $('[data-cancel]', b).onclick = closeModal;
      $('#dbRowOK', b).onclick = () => {
        $$('[data-fid]', b).forEach(el => {
          const f = dbField(data, el.dataset.fid);
          let v = el.type === 'checkbox' ? el.checked : el.value;
          if (f.type === 'multi') v = v ? [v] : [];
          row.cells[f.id] = v;
        });
        save(); closeModal(); render();
      };
    }, { wide: true });
  };

  /* ---- 表格 / 看板视图 ---- */
  const tableHTML = () => {
    const rows = dbVisibleRows(data);
    return `<div class="db-scroll"><table class="db-table"><thead><tr>
        <th class="db-num">#</th>
        ${data.fields.map(f => `<th data-fid="${f.id}">
          <span class="db-tico">${DB_TYPES.find(t => t.t === f.type)?.ico || 'T'}</span>
          <span class="db-fname">${esc(f.name)}</span>
          <button class="db-colmenu" data-colmenu="${f.id}" title="字段设置">▾</button>
        </th>`).join('')}
        <th class="db-addcol"><button data-db="addfield" title="新增字段">＋</button></th>
      </tr></thead><tbody>
        ${rows.map((r, i) => `<tr data-rid="${r.id}">
          <td class="db-num">${i + 1}</td>
          ${data.fields.map(f => `<td data-fid="${f.id}" data-rid="${r.id}" title="点击编辑">${dbCellHTML(f, r.cells[f.id])}</td>`).join('')}
          <td class="db-rowdel"><button data-delrow="${r.id}" title="删除记录">×</button></td>
        </tr>`).join('')}
      </tbody></table></div>
      <div class="db-foot" contenteditable="false">
        <button data-db="addrow">＋ 添加记录</button>
        <span class="db-foot-info">${rows.length} / ${data.rows.length} 条记录 · ${data.fields.length} 个字段</span>
      </div>`;
  };
  const boardHTML = () => {
    const f = dbField(data, data.view.boardField) || data.fields.find(x => ['status', 'select'].includes(x.type)) || data.fields[0];
    if (!f) return '<div class="db-empty">先在右上角「＋ 字段」添加一个字段</div>';
    data.view.boardField = f.id;
    const rows = dbVisibleRows(data);
    let opts = (f.options && f.options.length) ? f.options.slice() : null;
    // 文本 / 数字 / 日期 / 人员等无预设选项的字段：按记录里实际出现的值动态分组，
    // 避免整张表退化成一个「未分类」列
    if (!opts) {
      const seen = new Set();
      opts = [];
      rows.forEach(r => {
        const v = r.cells[f.id];
        const vals = (f.type === 'multi' && Array.isArray(v)) ? v : [dbCellText(f, v) || '（空）'];
        vals.forEach(x => {
          if (!seen.has(x)) { seen.add(x); opts.push({ label: x, color: DB_COLORS[opts.length % DB_COLORS.length] }); }
        });
      });
      if (!opts.length) opts = [{ label: '（空）', color: '#8a94a6' }];
    }
    const labelOf = v => dbCellText(f, v) || '（空）';
    const groups = opts.map(o => ({
      label: o.label, color: o.color,
      items: rows.filter(r => {
        const v = r.cells[f.id];
        return f.type === 'multi' ? (Array.isArray(v) ? v.includes(o.label) : false) : labelOf(v) === o.label;
      })
    }));
    const matched = new Set(groups.flatMap(g => g.items.map(r => r.id)));
    const rest = rows.filter(r => !matched.has(r.id));
    if (rest.length) {
      // 合并进已有的「未分类」组，不要出现两个同名列
      const empty = groups.find(g => g.label === '未分类');
      if (empty) empty.items.push(...rest);
      else groups.push({ label: '未分类', color: '#8a94a6', items: rest });
    }
    const primary = data.fields[0];
    return `<div class="db-board">${groups.map(g => `<div class="db-bcol">
        <div class="db-bhd"><span class="db-tag" style="--c:${g.color}">${esc(g.label)}</span><span class="db-bcnt">${g.items.length}</span></div>
        <div class="db-blist">
          ${g.items.map(r => `<div class="db-card" data-rid="${r.id}">
            <div class="db-card-title">${esc(dbCellText(primary, r.cells[primary.id]) || '（空）')}</div>
            ${data.fields.slice(1, 4).map(x => `<div class="db-card-row"><span>${esc(x.name)}</span>${dbCellHTML(x, r.cells[x.id])}</div>`).join('')}
          </div>`).join('')}
          <button class="db-badd" data-boardadd="${esc(g.label)}">＋ 添加记录</button>
        </div>
      </div>`).join('')}</div>`;
  };

  /* ---- 事件绑定 ---- */
  const wireBody = () => {
    $$('[data-colmenu]', blk).forEach(b => b.onclick = e => { e.stopPropagation(); openColMenu(b.dataset.colmenu, b); });
    $$('td[data-fid]', blk).forEach(td => td.onclick = e => {
      // 就地输入框 / 链接 / 按钮自身不重复触发编辑器
      if (e.target.closest('input,textarea,a,button')) return;
      const f = dbField(data, td.dataset.fid);
      const row = data.rows.find(r => r.id === td.dataset.rid);
      if (f && row) editCell(td, f, row);
    });
    $$('[data-delrow]', blk).forEach(b => b.onclick = e => {
      e.stopPropagation();
      data.rows = data.rows.filter(r => r.id !== b.dataset.delrow);
      save(); render();
    });
    $$('[data-boardadd]', blk).forEach(b => b.onclick = () => {
      const f = dbField(data, data.view.boardField) || data.fields[0];
      const r = { id: uidR(), cells: {} };
      if (f && b.dataset.boardadd !== '未分类') r.cells[f.id] = f.type === 'multi' ? [b.dataset.boardadd] : b.dataset.boardadd;
      data.rows.push(r); save(); render();
    });
    $$('.db-card', blk).forEach(c => c.onclick = () => {
      const row = data.rows.find(r => r.id === c.dataset.rid);
      if (row) openRowDialog(row);
    });
  };
  const doSearch = debounce(() => {
    const inp = $('.db-search', blk);
    if (!inp) return;
    data.view.search = inp.value;
    const body = $('.db-body', blk);
    if (body) { body.innerHTML = data.view.mode === 'board' ? boardHTML() : tableHTML(); wireBody(); }
    save();
  }, 180);
  const wire = () => {
    const title = $('.db-title', blk);
    if (title) title.oninput = () => { data.title = title.textContent; save(); };
    $$('[data-viewmode]', blk).forEach(b => b.onclick = () => { data.view.mode = b.dataset.viewmode; save(); render(); });
    const search = $('.db-search', blk);
    if (search) search.oninput = doSearch;
    $$('[data-db]', blk).forEach(b => b.onclick = e => {
      e.stopPropagation();
      const act = b.dataset.db;
      if (act === 'addrow') { data.rows.push({ id: uidR(), cells: {} }); save(); render(); }
      else if (act === 'addfield') fieldDialog(null);
      else if (act === 'sort') openSortMenu(b);
      else if (act === 'filter') openFilterMenu(b);
      else if (act === 'clearview') { data.view.sort = null; data.view.filter = null; save(); render(); }
      else if (act === 'delblk') { const p = emptyP(); blk.replaceWith(p); placeCaretAtStart(p); markDirty(); }
    });
    wireBody();
  };
  const render = () => {
    const v = data.view;
    const sortF = v.sort ? dbField(data, v.sort.fid) : null;
    const filterF = v.filter ? dbField(data, v.filter.fid) : null;
    blk.innerHTML = `<div class="db-head" contenteditable="false">
        <span class="db-badge">数据表</span>
        <span class="db-title" contenteditable="true">${esc(data.title || '数据表')}</span>
        <span class="spacer"></span>
        <span class="db-count">${data.rows.length} 条记录 · ${data.fields.length} 个字段</span>
      </div>
      <div class="db-toolbar" contenteditable="false">
        <div class="db-views">
          <button data-viewmode="table" class="${v.mode === 'board' ? '' : 'on'}">表格</button>
          <button data-viewmode="board" class="${v.mode === 'board' ? 'on' : ''}">看板</button>
        </div>
        <input class="db-search" placeholder="搜索记录…" value="${esc(v.search || '')}">
        <button class="db-tbtn" data-db="sort">⇅ 排序${sortF ? '：' + esc(sortF.name) : ''}</button>
        <button class="db-tbtn" data-db="filter">⧉ 筛选${filterF ? '：' + esc(filterF.name) : ''}</button>
        <span class="spacer"></span>
        <button class="db-tbtn" data-db="addfield">＋ 字段</button>
      </div>
      ${(v.sort || v.filter) ? `<div class="db-active" contenteditable="false">
        ${v.sort ? `<span class="db-pill">排序 ${esc(sortF?.name || '')} ${v.sort.dir > 0 ? '↑' : '↓'}</span>` : ''}
        ${v.filter ? `<span class="db-pill">筛选 ${esc(filterF?.name || '')} 包含「${esc(String(v.filter.value))}」</span>` : ''}
        <button data-db="clearview">清除</button>
      </div>` : ''}
      <div class="db-body" contenteditable="false">${v.mode === 'board' ? boardHTML() : tableHTML()}</div>
      <div class="db-bottom" contenteditable="false"><button data-db="delblk">删除数据表</button></div>`;
    wire();
  };
  blk._save = save;
  render();
}

/* =========================================================
   画布通用工具：缩放 / 抓手平移 / 全屏（思维导图、流程图共用）
   ========================================================= */
function canvasZoom(blk, delta) {
  let z = +(blk.dataset.cvZoom || 100);
  z = Math.max(50, Math.min(200, z + delta));
  blk.dataset.cvZoom = z;
  const cv = $('.mm-canvas,.fc-canvas', blk);
  if (cv) cv.style.zoom = (z / 100);
  const lbl = $('[data-cvzoom]', blk);
  if (lbl) lbl.textContent = z + '%';
}
function canvasFit(blk) {
  blk.dataset.cvZoom = 100;
  const cv = $('.mm-canvas,.fc-canvas', blk);
  if (cv) { cv.style.zoom = 1; cv.scrollLeft = 0; cv.scrollTop = 0; }
  const lbl = $('[data-cvzoom]', blk); if (lbl) lbl.textContent = '100%';
  toast('已适应画布');
}
function canvasFull(blk) {
  if (!blk) return;
  const on = blk.classList.toggle('cv-full');
  document.body.classList.toggle('cv-full-open', on);
  if (!on) canvasFit(blk);
  const b = $('[data-cv="full"]', blk);
  if (b) b.textContent = on ? '×' : '⛶';
}
function bindCanvasTools(blk) {
  $$('[data-cv]', blk).forEach(b => b.onclick = e => {
    e.stopPropagation();
    const a = b.dataset.cv;
    if (a === 'in') canvasZoom(blk, 10);
    else if (a === 'out') canvasZoom(blk, -10);
    else if (a === 'fit') canvasFit(blk);
    else if (a === 'full') canvasFull(blk);
    else if (a === 'hand') {
      const on = blk.classList.toggle('cv-hand');
      b.classList.toggle('on', on);
      toast(on ? '抓手模式：拖动画布' : '已退出抓手模式');
    }
  });
  const cv = $('.mm-canvas,.fc-canvas', blk);
  if (cv && !cv._handBound) {
    cv._handBound = true;
    cv.addEventListener('mousedown', e => {
      if (!blk.classList.contains('cv-hand')) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY, sl = cv.scrollLeft, st = cv.scrollTop;
      const move = ev => { cv.scrollLeft = sl - (ev.clientX - sx); cv.scrollTop = st - (ev.clientY - sy); };
      const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mousemove', up); };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    });
  }
}
/* =========================================================
   思维导图
   ========================================================= */
function mmMeasure(node) {
  node._w = Math.max(84, Math.min(240, (node.text || '').length * 14 + 34));
  const kids = node.children || [];
  if (!kids.length) { node._h = 34; return 34; }
  let h = 0;
  kids.forEach((k, i) => { h += mmMeasure(k); if (i) h += 12; });
  node._h = Math.max(34, h);
  return node._h;
}
function mmLayout(root) {
  const nodes = [], links = [];
  const GAP_X = 54, GAP_Y = 12, H = 34;
  mmMeasure(root);
  (function place(node, depth, x, yTop, id, parentId) {
    const y = yTop + node._h / 2 - H / 2;
    nodes.push({ id, text: node.text || '', x, y, w: node._w, h: H, depth, parent: parentId });
    let cy = yTop;
    (node.children || []).forEach((k, i) => {
      const cid = id + '-' + i;
      place(k, depth + 1, x + node._w + GAP_X, cy, cid, id);
      links.push({ from: id, to: cid });
      cy += k._h + GAP_Y;
    });
  })(root, 0, 18, 18, '0', null);
  const width = Math.max(...nodes.map(n => n.x + n.w)) + 36;
  const height = Math.max(...nodes.map(n => n.y + n.h)) + 26;
  return { nodes, links, width, height };
}
function mmNodeByPath(root, path) {
  const idx = path.split('-').slice(1).map(Number);
  let n = root;
  for (const i of idx) { if (!n.children || !n.children[i]) return null; n = n.children[i]; }
  return n;
}
const MM_COLORS = [
  { fill: '#00b96b', stroke: '#00a05c', color: '#ffffff' },
  { fill: '#eaf2ff', stroke: '#9dc0ff', color: '#1f2329' },
  { fill: '#f4f5f7', stroke: '#d9dde3', color: '#1f2329' }
];
function mmRender(blk) {
  let data;
  try { data = JSON.parse(blk.dataset.mm); } catch (e) { data = { text: '中心主题', children: [] }; }
  const { nodes, links, width, height } = mmLayout(data);
  const sel = blk._sel;
  const paths = links.map(l => {
    const a = nodes.find(n => n.id === l.from), b = nodes.find(n => n.id === l.to);
    const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
    const mx = (x1 + x2) / 2;
    return `<path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" fill="none" stroke="var(--line)" stroke-width="1.6"/>`;
  }).join('');
  const gs = nodes.map(n => {
    const c = MM_COLORS[Math.min(n.depth, 2)];
    const isSel = n.id === sel;
    const label = (n.text || '').length > 16 ? (n.text || '').slice(0, 15) + '…' : (n.text || '');
    return `<g class="mm-node ${isSel ? 'sel' : ''}" data-id="${n.id}">
      <title>${esc(n.text || '')}</title>
      <rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="8"
        fill="${c.fill}" stroke="${isSel ? 'var(--brand)' : c.stroke}" stroke-width="${isSel ? 2 : 1}"/>
      <text x="${n.x + n.w / 2}" y="${n.y + n.h / 2}" text-anchor="middle" dominant-baseline="central"
        font-size="13" fill="${c.color}">${esc(label)}</text>
    </g>`;
  }).join('');
  const canvas = $('.mm-canvas', blk);
  if (!canvas) return;
  canvas.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <g>${paths}</g><g>${gs}</g></svg>`;
  $$('.mm-node', canvas).forEach(g => {
    g.addEventListener('mousedown', e => { e.stopPropagation(); });
    g.addEventListener('click', e => {
      e.stopPropagation();
      blk._sel = g.dataset.id;
      mmRender(blk);
    });
    g.addEventListener('dblclick', e => {
      e.stopPropagation();
      mmEditNode(blk, g.dataset.id);
    });
  });
  canvas.onclick = () => { blk._sel = null; mmRender(blk); };
}
function mmEditNode(blk, id) {
  const data = JSON.parse(blk.dataset.mm);
  const node = mmNodeByPath(data, id);
  if (!node) return;
  const { nodes } = mmLayout(data);
  const n = nodes.find(x => x.id === id);
  const canvas = $('.mm-canvas', blk);
  const rect = canvas.getBoundingClientRect();
  const inp = document.createElement('input');
  inp.value = node.text || '';
  inp.style.cssText = `position:fixed;left:${rect.left + n.x + 8 - canvas.scrollLeft}px;top:${rect.top + n.y + 8 - canvas.scrollTop}px;
    width:${Math.max(90, n.w)}px;height:${n.h}px;font-size:13px;text-align:center;border:2px solid var(--brand);
    border-radius:8px;outline:none;background:var(--bg);color:var(--text);z-index:150;padding:0 6px;font-family:var(--font)`;
  document.body.appendChild(inp);
  inp.focus(); inp.select();
  const commit = ok => {
    if (ok) { node.text = inp.value.trim() || '未命名'; blk.dataset.mm = JSON.stringify(data); markDirty(); }
    inp.remove(); mmRender(blk);
  };
  inp.onblur = () => commit(true);
  inp.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); commit(true); }
    if (e.key === 'Escape') { e.preventDefault(); commit(false); }
  };
}
function mmAddNode(blk, mode) {
  const data = JSON.parse(blk.dataset.mm);
  let sel = blk._sel || '0';
  const node = mmNodeByPath(data, sel);
  if (!node) return;
  if (mode === 'child') {
    node.children = node.children || [];
    node.children.push({ text: '新节点', children: [] });
    blk._sel = sel + '-' + (node.children.length - 1);
  } else if (mode === 'sibling') {
    if (sel === '0') { // 根节点 → 加子节点
      node.children = node.children || [];
      node.children.push({ text: '新节点', children: [] });
      blk._sel = '0-' + (node.children.length - 1);
    } else {
      const parts = sel.split('-');
      const last = +parts.pop();
      const parent = mmNodeByPath(data, parts.join('-'));
      if (!parent) return;
      parent.children.splice(last + 1, 0, { text: '新节点', children: [] });
      blk._sel = parts.join('-') + '-' + (last + 1);
    }
  }
  blk.dataset.mm = JSON.stringify(data);
  markDirty();
  mmRender(blk);
  mmEditNode(blk, blk._sel);
}
function mmDeleteNode(blk) {
  const data = JSON.parse(blk.dataset.mm);
  const sel = blk._sel;
  if (!sel || sel === '0') { toast('根节点不能删除'); return; }
  const parts = sel.split('-');
  const last = +parts.pop();
  const parent = mmNodeByPath(data, parts.join('-'));
  if (!parent) return;
  parent.children.splice(last, 1);
  blk._sel = parts.join('-');
  blk.dataset.mm = JSON.stringify(data);
  markDirty();
  mmRender(blk);
}
function initMindmap(blk) {
  if (!blk.querySelector('.mm-canvas')) {
    blk.innerHTML = `<div class="cv-shell" contenteditable="false">
      <div class="cv-tools">
        <button data-mm="select" class="on" title="选择">↖</button>
        <button data-mm="child" title="加子节点">＋</button>
        <button data-mm="sibling" title="加同级">⇥</button>
        <button data-mm="rename" title="重命名">T</button>
        <button data-mm="del" class="del" title="删除节点">×</button>
      </div>
      <div class="cv-main">
        <div class="cv-top">
          <span class="cv-title">${ICONS.mindmap} 思维导图</span>
          <button data-cv="hand" title="抓手：拖动画布">✋</button>
          <button data-cv="fit" title="适应画布">⊡</button>
          <span class="cv-zoom"><button data-cv="out" title="缩小">−</button><b data-cvzoom>100%</b><button data-cv="in" title="放大">＋</button></span>
          <button data-cv="full" title="全屏">⛶</button>
        </div>
        <div class="mm-canvas"></div>
        <div class="mm-tip">双击节点改文字 · 单击选中 · Tab 加子节点 · Enter 加同级</div>
      </div>
    </div>`;
  }
  $$('[data-mm]', blk).forEach(b => b.onclick = e => {
    e.stopPropagation();
    const a = b.dataset.mm;
    if (a === 'child' || a === 'sibling') mmAddNode(blk, a);
    else if (a === 'del') mmDeleteNode(blk);
    else if (a === 'rename') { if (blk._sel) mmEditNode(blk, blk._sel); else toast('请先选中一个节点'); }
  });
  bindCanvasTools(blk);
  const canvas = $('.mm-canvas', blk);
  if (canvas && !canvas._kb) {
    canvas._kb = true;
    canvas.tabIndex = 0;
    canvas.addEventListener('keydown', e => {
      if (e.key === 'Tab') { e.preventDefault(); mmAddNode(blk, 'child'); }
      else if (e.key === 'Enter') { e.preventDefault(); mmAddNode(blk, 'sibling'); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); mmDeleteNode(blk); }
    });
  }
  mmRender(blk);
}

/* =========================================================
   流程图
   ========================================================= */
function fcData(blk) {
  try { return JSON.parse(blk.dataset.fc); } catch (e) { return { nodes: [], edges: [] }; }
}
function fcSave(blk, data) { blk.dataset.fc = JSON.stringify(data); markDirty(); }
function fcRender(blk) {
  const data = fcData(blk);
  let canvas = $('.fc-canvas', blk);
  if (!canvas) {
    blk.innerHTML = `<div class="cv-shell" contenteditable="false">
      <div class="cv-tools">
        <button data-fc="select" class="on" title="选择">↖</button>
        <button data-fc="add" title="加节点">＋</button>
        <button data-fc="shape" title="基础图形">▭</button>
        <button data-fc="link" title="连线">↗</button>
        <button data-fc="del" class="del" title="删除节点">×</button>
      </div>
      <div class="cv-main">
        <div class="cv-top">
          <span class="cv-title">${ICONS.flow} 流程图</span>
          <button data-cv="hand" title="抓手：拖动画布">✋</button>
          <button data-cv="fit" title="适应画布">⊡</button>
          <span class="cv-zoom"><button data-cv="out" title="缩小">−</button><b data-cvzoom>100%</b><button data-cv="in" title="放大">＋</button></span>
          <button data-cv="full" title="全屏">⛶</button>
        </div>
        <div class="fc-canvas" contenteditable="false"><svg class="fc-edges"></svg></div>
      </div>
      <div class="fc-shapes" hidden>
        <div class="fsp-hd">基础图形</div>
        <div class="fsp-grid">
          <button data-shape="rect" title="矩形">▭</button>
          <button data-shape="round" title="圆角矩形">⬭</button>
          <button data-shape="ellipse" title="椭圆">◯</button>
          <button data-shape="diamond" title="判定">◇</button>
          <button data-shape="parallelogram" title="数据">▱</button>
          <button data-shape="hexagon" title="准备">⬡</button>
        </div>
        <div class="fsp-ft">选中节点后点击形状即可切换</div>
      </div>
    </div>`;
    canvas = $('.fc-canvas', blk);
  }
  // 清空节点（保留 svg）
  $$('.fc-node', canvas).forEach(n => n.remove());
  data.nodes.forEach(n => {
    const el = document.createElement('div');
    el.className = 'fc-node ' + (n.shape || 'rect') + (blk._sel === n.id ? ' sel' : '');
    el.dataset.id = n.id;
    el.style.left = n.x + 'px';
    el.style.top = n.y + 'px';
    el.style.width = (n.w || 120) + 'px';
    el.innerHTML = `<span class="fc-label">${esc(n.text || '节点')}</span><span class="port" title="拖到另一个节点完成连线"></span>`;
    canvas.appendChild(el);
    bindFCNode(blk, el, n);
  });
  fcDrawEdges(blk);
}
function fcDrawEdges(blk) {
  const data = fcData(blk);
  const canvas = $('.fc-canvas', blk);
  const svg = $('.fc-edges', blk);
  if (!canvas || !svg) return;
  const cr = canvas.getBoundingClientRect();
  const pos = id => {
    const el = $(`.fc-node[data-id="${id}"]`, canvas);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left - cr.left, y: r.top - cr.top, w: r.width, h: r.height };
  };
  svg.innerHTML = `<defs><marker id="arw_${blk.dataset.fid || 'x'}" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
      <path d="M0,0 L7,3 L0,6 z" fill="var(--text-4)"/></marker></defs>` +
    data.edges.map(e => {
      const a = pos(e.from), b = pos(e.to);
      if (!a || !b) return '';
      const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
      const mx = Math.max(28, Math.abs(x2 - x1) / 2);
      return `<path d="M${x1},${y1} C${x1 + mx},${y1} ${x2 - mx},${y2} ${x2},${y2}"
        fill="none" stroke="var(--text-4)" stroke-width="1.6" marker-end="url(#arw_${blk.dataset.fid || 'x'})"/>`;
    }).join('');
}
function bindFCNode(blk, el, n) {
  el.addEventListener('mousedown', e => {
    if (e.target.classList.contains('port')) {
      e.stopPropagation();
      // 连线模式：从端口拖出
      blk._linking = n.id;
      el.classList.add('sel');
      return;
    }
    if (el.isContentEditable) return;
    e.preventDefault();
    const canvas = $('.fc-canvas', blk);
    const startX = e.clientX, startY = e.clientY;
    const ox = n.x, oy = n.y;
    blk._sel = n.id;
    $$('.fc-node', canvas).forEach(x => x.classList.toggle('sel', x === el));
    const move = ev => {
      n.x = Math.max(0, ox + ev.clientX - startX);
      n.y = Math.max(0, oy + ev.clientY - startY);
      el.style.left = n.x + 'px';
      el.style.top = n.y + 'px';
      fcDrawEdges(blk);
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      fcSave(blk, fcData(blk));
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
  el.addEventListener('click', e => {
    if (blk._linking && blk._linking !== n.id) {
      const data = fcData(blk);
      if (!data.edges.some(x => x.from === blk._linking && x.to === n.id)) {
        data.edges.push({ from: blk._linking, to: n.id });
        fcSave(blk, data);
      }
      blk._linking = null;
      fcRender(blk);
      toast('已连线');
      e.stopPropagation();
      return;
    }
    blk._sel = n.id;
    $$('.fc-node', el.parentElement).forEach(x => x.classList.toggle('sel', x === el));
  });
  el.addEventListener('dblclick', e => {
    e.stopPropagation();
    el.contentEditable = 'true';
    el.focus();
    placeCaretAtEnd(el.querySelector('.fc-label'));
    const done = () => {
      el.contentEditable = 'false';
      const data = fcData(blk);
      const node = data.nodes.find(x => x.id === n.id);
      if (node) node.text = (el.querySelector('.fc-label')?.textContent || '').trim() || '节点';
      fcSave(blk, data);
      fcRender(blk);
    };
    el.onblur = done;
    el.onkeydown = ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); el.blur(); }
      ev.stopPropagation();
    };
  });
}
function initFlow(blk) {
  blk.dataset.fid = blk.dataset.fid || uid('fc');
  fcRender(blk);
  $$('[data-fc]', blk).forEach(b => b.onclick = e => {
    e.stopPropagation();
    const act = b.dataset.fc;
    if (act === 'select') return;
    if (act === 'shape') {
      const pop = $('.fc-shapes', blk);
      if (pop) pop.hidden = !pop.hidden;
      return;
    }
    const data = fcData(blk);
    if (act === 'add') {
      const id = uid('n');
      data.nodes.push({ id, x: 40 + (data.nodes.length * 24) % 240, y: 40 + (data.nodes.length * 46) % 220, w: 120, text: '新节点', shape: 'rect' });
      blk._sel = id;
      fcSave(blk, data); fcRender(blk);
    } else if (act === 'link') {
      toast(blk._linking ? '已取消连线' : '点击节点右侧小圆点，再点目标节点');
      blk._linking = null;
      const canvas = $('.fc-canvas', blk);
      canvas.classList.toggle('fc-linking');
    } else if (act === 'shape') {
      const node = data.nodes.find(n => n.id === blk._sel);
      if (!node) { toast('请先选中一个节点'); return; }
      const order = ['rect', 'round', 'diamond'];
      node.shape = order[(order.indexOf(node.shape || 'rect') + 1) % order.length];
      fcSave(blk, data); fcRender(blk);
    } else if (act === 'del') {
      if (!blk._sel) { toast('请先选中一个节点'); return; }
      data.nodes = data.nodes.filter(n => n.id !== blk._sel);
      data.edges = data.edges.filter(e => e.from !== blk._sel && e.to !== blk._sel);
      blk._sel = null;
      fcSave(blk, data); fcRender(blk);
    }
  });
  $$('[data-shape]', blk).forEach(b => b.onclick = e => {
    e.stopPropagation();
    const data = fcData(blk);
    const node = data.nodes.find(n => n.id === blk._sel);
    if (!node) { toast('请先选中一个节点'); return; }
    node.shape = b.dataset.shape;
    fcSave(blk, data); fcRender(blk);
    const pop = $('.fc-shapes', blk); if (pop) pop.hidden = true;
  });
  bindCanvasTools(blk);
}

/* =========================================================
   画板
   ========================================================= */
const WB_COLORS = ['#1f2329', '#f54a45', '#3370ff', '#00b96b', '#ff8800', '#b06bff'];
function initWhiteboard(blk) {
  let data;
  try { data = JSON.parse(blk.dataset.wb); } catch (e) { data = { strokes: [] }; }
  if (!data.strokes) data.strokes = [];
  if (!blk.querySelector('.wb-canvas')) {
    blk.innerHTML = `<div class="wb-head" contenteditable="false">
        <span class="t">${ICONS.board} 画板</span>
        <span class="wb-colors" contenteditable="false">
          ${WB_COLORS.map((c, i) => `<i data-color="${c}" class="${i === 0 ? 'on' : ''}" style="background:${c}"></i>`).join('')}
        </span>
        <span style="width:8px"></span>
        <button data-wb="pen" class="on" style="background:var(--bg-hover)">画笔</button>
        <button data-wb="eraser">橡皮</button>
        <button data-wb="undo">撤销</button>
        <button data-wb="clear">清空</button>
      </div>
      <div class="wb-canvas-wrap"><canvas class="wb-canvas"></canvas></div>`;
  }
  const canvas = $('.wb-canvas', blk);
  const ctx = canvas.getContext('2d');
  let color = WB_COLORS[0], size = 2.5, eraser = false, drawing = false, cur = null;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(320, rect.width), h = 340;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
  };
  const redraw = () => {
    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, 340);
    const sx = rect.width / (data.w || rect.width || 1);
    data.strokes.forEach(s => {
      ctx.beginPath();
      ctx.lineWidth = s.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = s.color;
      if (s.erase) ctx.globalCompositeOperation = 'destination-out';
      else ctx.globalCompositeOperation = 'source-over';
      (s.points || []).forEach((p, i) => {
        const x = p[0] * sx, y = p[1];
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
    });
    ctx.globalCompositeOperation = 'source-over';
  };
  const pos = e => {
    const r = canvas.getBoundingClientRect();
    const sx = (data.w || r.width) / r.width;
    return [((e.clientX - r.left) * sx), e.clientY - r.top];
  };
  canvas.onpointerdown = e => {
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    cur = { color, size: eraser ? 16 : size, erase: eraser, points: [pos(e)] };
    data.strokes.push(cur);
  };
  canvas.onpointermove = e => {
    if (!drawing || !cur) return;
    const p = pos(e);
    cur.points.push(p);
    redraw();
  };
  canvas.onpointerup = e => {
    if (!drawing) return;
    drawing = false;
    cur = null;
    blk.dataset.wb = JSON.stringify(data);
    markDirty();
  };
  canvas.onpointerleave = () => { if (drawing) { drawing = false; cur = null; blk.dataset.wb = JSON.stringify(data); markDirty(); } };

  $$('[data-color]', blk).forEach(i => i.onclick = () => {
    color = i.dataset.color; eraser = false;
    $$('[data-color]', blk).forEach(x => x.classList.toggle('on', x === i));
    $$('[data-wb]', blk).forEach(b => b.classList.remove('on'));
    $('[data-wb="pen"]', blk)?.classList.add('on');
  });
  $$('[data-wb]', blk).forEach(b => b.onclick = () => {
    const a = b.dataset.wb;
    if (a === 'pen' || a === 'eraser') {
      eraser = a === 'eraser';
      $$('[data-wb]', blk).forEach(x => x.classList.remove('on'));
      b.classList.add('on');
    } else if (a === 'undo') {
      data.strokes.pop();
      blk.dataset.wb = JSON.stringify(data);
      redraw(); markDirty();
    } else if (a === 'clear') {
      data.strokes = [];
      blk.dataset.wb = JSON.stringify(data);
      redraw(); markDirty();
    }
  });
  // 首次：记录基准宽度
  const rect = canvas.getBoundingClientRect();
  if (!data.w) data.w = rect.width || 700;
  resize();
  if (!canvas._resizeBound) {
    canvas._resizeBound = true;
    let t;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (document.body.contains(canvas)) resize(); }, 200); });
  }
}

/* =========================================================
   图片 / 附件
   ========================================================= */
function pickImage() {
  rememberSelection();
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => { if (inp.files[0]) readImage(inp.files[0]); };
  inp.click();
}
/* 桌面端把文件流写到应用数据目录 assets/，数据库里只存 asset:// 地址；
   浏览器端没有这个能力，继续用 data URI。失败时回退内联，保证不丢内容。 */
async function saveAssetIfDesktop(dataURL, fileName) {
  if (!inTauriShell()) return dataURL;
  try {
    const b64 = String(dataURL || '').split(',')[1] || '';
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const ext = String(fileName || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
    const name = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.' + ext;
    return await tauriInvoke('save_asset', { name, data: Array.from(arr) });
  } catch (e) {
    console.warn('外置资源保存失败，回退内联', e);
    return dataURL;
  }
}
/* 收集与 fig 相邻的一串图片块（连续插入的图片在 DOM 里是兄弟节点） */
function adjacentImages(fig) {
  const group = [fig];
  let p = fig.previousElementSibling;
  while (p && p.classList && p.classList.contains('img-blk')) { group.unshift(p); p = p.previousElementSibling; }
  let n = fig.nextElementSibling;
  while (n && n.classList && n.classList.contains('img-blk')) { group.push(n); n = n.nextElementSibling; }
  return group;
}
/* 连续插入的图片自动并排：2 张 50%、3 张 33%、4 张及以上 25%。
   邻居已经手动定过宽度的，新图跟随它，不覆盖用户设置。返回同组图片数量。 */
function autoLayoutImages(fig) {
  if (!fig || !fig.classList || !fig.classList.contains('img-blk')) return 0;
  const group = adjacentImages(fig);
  if (group.length < 2) return group.length;
  const manual = group.find(g => g !== fig && g.dataset.w);
  if (manual) {
    if (!fig.dataset.w) fig.dataset.w = manual.dataset.w;
    return group.length;
  }
  const w = group.length === 2 ? '50' : (group.length === 3 ? '33' : '25');
  group.forEach(g => { if (!g.dataset.w) g.dataset.w = w; });
  return group.length;
}
function readImage(file, opts) {
  const rd = new FileReader();
  rd.onload = async () => {
    let data = rd.result;
    if (opts && opts.fromPaste && pasteImgCompressOn()) {
      try { data = await compressPastedImageDataUrl(data, pasteImgQualityPct()); } catch (e) { }
    }
    const srcExt = String(file.name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
    const outExt = extForDataUrl(data);
    const fname = (file.name && (srcExt === outExt || (outExt === 'jpg' && srcExt === 'jpeg'))) ? file.name : ('img-' + Date.now() + '.' + outExt);
    const src = await saveAssetIfDesktop(data, fname);
    restorePendingSelection();
    const fig = document.createElement('figure');
    fig.className = 'blk img-blk';
    fig.contentEditable = 'false';
    // 默认不写图注（原来是文件名，会显示成 image / 图片名）；需要时可点图注自行填写
    fig.innerHTML = `<img src="${esc(src)}" alt=""><figcaption contenteditable="true"></figcaption>`;
    insertBlock(fig);
    // 连续插入多张时自动并排，省得用户一张张去调宽度
    const n = autoLayoutImages(fig);
    if (n >= 2) toast(`已自动并排 ${n} 张，点图片可调宽度`);
  };
  rd.readAsDataURL(file);
}
/* 附件按扩展名识别类型：block-icons v1.0 图标 + 6 组语义色，点击可预览 */
const BTILE_GROUPS = {
  file:  { icon: '#3270FF', tile: '#EAF1FF' },
  media: { icon: '#7856E8', tile: '#F0EBFF' },
  data:  { icon: '#0B8C8C', tile: '#E0F5F4' },
  block: { icon: '#C96A18', tile: '#FDF0E2' },
  ext:   { icon: '#2E8B57', tile: '#E6F5EC' },
  misc:  { icon: '#6B7075', tile: '#F1F3F5' }
};
const FILE_TYPES = [
  { re: /\.(png|jpe?g|gif|webp|bmp|svg|heic|tiff?)$/i, kind: 'image', sym: 'b-image', group: 'media', label: '图片' },
  { re: /\.(pdf)$/i, kind: 'pdf', sym: 'b-pdf', group: 'file', label: 'PDF' },
  { re: /\.(xlsx?|csv|ods)$/i, kind: 'sheet', sym: 'b-sheet', group: 'file', label: '电子表格' },
  { re: /\.(pptx?|odp|key)$/i, kind: 'slide', sym: 'b-slides', group: 'file', label: '演示文稿' },
  { re: /\.(docx?|odt|rtf|txt|md)$/i, kind: 'doc', sym: 'b-doc', group: 'file', label: '文档' },
  { re: /\.(zip|rar|7z|tar|gz|bz2)$/i, kind: 'zip', sym: 'b-zip', group: 'media', label: '压缩包' },
  { re: /\.(mp3|wav|flac|aac|m4a|ogg|amr)$/i, kind: 'audio', sym: 'b-audio', group: 'media', label: '音频' },
  { re: /\.(mp4|mov|avi|mkv|webm)$/i, kind: 'video', sym: 'b-video', group: 'media', label: '视频' },
  { re: /\.(json|ya?ml|xml|html?|css|js|ts|py|java|go|rs|sql|sh)$/i, kind: 'code', sym: 'b-code', group: 'data', label: '代码' }
];
function fileKind(name) {
  const n = String(name || '');
  return FILE_TYPES.find(x => x.re.test(n)) ||
    { kind: 'file', sym: 'b-attachment', group: 'ext', label: '文件' };
}
function btileHTML(sym, group, cls = '') {
  const g = BTILE_GROUPS[group] || BTILE_GROUPS.misc;
  return `<span class="btile${cls ? ' ' + cls : ''}" style="--tile:${g.tile};--icon:${g.icon}">` +
    `<svg viewBox="0 0 24 24"><use href="#${esc(sym)}"/></svg></span>`;
}
/* 用系统默认应用打开附件：桌面壳走 Rust 命令，浏览器走下载 */
/* asset://localhost//Users/... 双斜杠 → 真实路径 /Users/...（兼容旧数据） */
function assetPathOf(href) {
  let p = String(href || '');
  if (p.startsWith('asset://')) {
    p = decodeURIComponent(p.replace(/^asset:\/\/[^/]*/, ''));
    if (!p.startsWith('/')) p = '/' + p;
    p = p.replace(/\/{2,}/g, '/');
  }
  return p;
}
/* 给 <img>/<iframe> 用：优先 convertFileSrc（正确编码并匹配 assetProtocol scope） */
function normalizeAssetUrl(href) {
  const raw = String(href || '');
  if (!raw.startsWith('asset://')) return raw;
  const p = assetPathOf(raw);
  try {
    if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.convertFileSrc === 'function') {
      return window.__TAURI__.core.convertFileSrc(p);
    }
  } catch (e) { }
  return 'asset://localhost/' + p.split('/').map(encodeURIComponent).join('/');
}
async function openWithSystemApp(href, name) {
  if (!href) return;
  if (inTauriShell()) {
    try {
      let path = assetPathOf(href);
      if (path.startsWith('data:')) {
        await tauriInvoke('open_data', { name: name || '附件', data: (path.split(',')[1] || '') });
      } else {
        await tauriInvoke('open_path', { path });
      }
    } catch (e) { toast('打开失败：' + ((e && e.message) || e)); }
  } else {
    const a = document.createElement('a'); a.href = href; a.download = name || '附件';
    document.body.appendChild(a); a.click(); a.remove();
  }
}
/* 附件预览：图片/PDF/文本内嵌预览，其他类型交给系统程序打开 */
function openFilePreview(blk) {
  const href = blk && blk.dataset.href;
  if (!href) return;
  const name = ($('.f-name', blk) || {}).textContent || '附件';
  const fk = fileKind(name);
  const viewHref = normalizeAssetUrl(href);
  let body = '';
  if (fk.kind === 'image') {
    body = `<div class="fp-img"><img src="${esc(viewHref)}" alt="${esc(name)}"></div>`;
  } else if (fk.kind === 'pdf') {
    body = `<iframe class="fp-frame" src="${esc(viewHref)}" title="${esc(name)}"></iframe>`;
  } else if (['doc','sheet','slide','code','zip','audio','video','file'].includes(fk.kind)) {
    // data URI / asset 协议可通过 fetch 读文本；二进制则直接给打开按钮
    body = `<div class="fp-placeholder">${btileHTML('b-attachment', fk.group, 'btile-lg')}
      <p>${esc(name)}</p><span>${esc(fk.label)} · 点击「用系统默认应用打开」查看完整内容</span></div>`;
  } else {
    body = `<div class="fp-placeholder"><p>${esc(name)}</p></div>`;
  }
  openModal(`<h3>${esc(name)}</h3><div class="fp-body">${body}</div>
    <div class="modal-acts">
      <button class="mbtn primary" data-fp-open>用系统默认应用打开</button>
      <button class="mbtn" data-close>关闭</button>
    </div>`, b => {
    $('[data-fp-open]', b).onclick = () => openWithSystemApp(href, name);
    $$('[data-close]', b).forEach(x => x.onclick = closeModal);
  }, { wide: true, cls: 'file-preview' });
}
/* 附件块事件：重新打开文档/APP 后也要能点击预览、预览按钮打开系统应用（之前只在插入时绑定，重开丢事件） */
function initFileBlock(el) {
  if (!el || el._fileBound) return;
  el._fileBound = true;
  el.onclick = e => {
    if (e.target.closest('[data-no-preview]')) return;
    e.preventDefault(); e.stopPropagation();
    openFilePreview(el);
  };
  const pv = $('.f-preview', el);
  if (pv) pv.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    const name = ($('.f-name', el) || {}).textContent || '附件';
    openWithSystemApp(el.dataset.href, name);
  };
  // 桌面壳里 asset:// 的 <a download> 往往不触发下载：改为交给系统应用打开（可另存）
  const dl = $('a.f-act', el);
  if (dl) dl.addEventListener('click', e => {
    if (!inTauriShell()) return;
    e.preventDefault(); e.stopPropagation();
    const name = ($('.f-name', el) || {}).textContent || '附件';
    openWithSystemApp(el.dataset.href, name);
  });
}
function pickFile() {
  rememberSelection();
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0';
  // WKWebView（macOS 桌面壳）要求 input 在文档里才会弹出文件选择器
  document.body.appendChild(inp);
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    inp.remove();
    if (f) insertFileBlock(f);
  };
  inp.oncancel = () => inp.remove();
  inp.click();
  setTimeout(() => { if (inp.isConnected) inp.remove(); }, 60000);
}
function insertFileBlock(file) {
  const big = file.size > 2 * 1024 * 1024;
  const go = () => {
    const rd = new FileReader();
    rd.onload = async () => {
      const href = await saveAssetIfDesktop(rd.result, file.name);
      restorePendingSelection();
      const fk = fileKind(file.name);
      const d = document.createElement('div');
      d.className = 'blk file-blk';
      d.contentEditable = 'false';
      d.dataset.href = href;
      d.dataset.kind = fk.kind;
      d.title = '点击预览 / 打开';
      d.innerHTML = `${btileHTML('b-attachment', fk.group)}
        <div class="f-meta"><div class="f-name">${esc(file.name)}</div>
        <div class="f-size">${esc(fk.label)} · ${fmtSize(file.size)} · 已存于本机</div></div>
        <button class="f-act f-preview" data-fpreview data-no-preview title="用系统默认应用打开">预览</button>
        <a class="f-act" href="${esc(href)}" download="${esc(file.name)}" data-no-preview>下载</a>`;
      initFileBlock(d);
      insertBlock(d);
    };
    rd.readAsDataURL(file);
  };
  if (big) {
    confirmBox({
      title: '附件较大',
      desc: `「${esc(file.name)}」有 ${fmtSize(file.size)}，写入本地存储可能超出浏览器配额（约 5MB）。仍要插入吗？`,
      ok: '仍然插入'
    }).then(ok => { if (ok) go(); });
  } else go();
}

/* =========================================================
   图片：缩放与对齐
   ========================================================= */
let curImgFig = null;
function hideImgBar() {
  const b = $('#imgBar');
  if (b) b.classList.remove('show');
  $$('.img-blk.sel, .cell-img.sel').forEach(f => f.classList.remove('sel'));
  curImgFig = null;
}
/* 表格内图片的对齐（img 是行内元素，用 block + margin 控制） */
function cellImgAlign(img) {
  const a = img.dataset.align || '';
  img.style.display = 'block';
  if (a === 'left') { img.style.marginLeft = '0'; img.style.marginRight = 'auto'; }
  else if (a === 'right') { img.style.marginLeft = 'auto'; img.style.marginRight = '0'; }
  else { img.style.marginLeft = 'auto'; img.style.marginRight = 'auto'; }   // 默认居中
}
/* 图片工具条：文档里的图片（.img-blk）与表格内图片（.cell-img）共用同一套功能按钮 */
function showImgBar(target) {
  if (!target || !target.isConnected) return;
  const isCell = target.tagName === 'IMG';
  const img = isCell ? target : $('img', target);
  if (!img) return;
  curImgFig = target;
  $$('.img-blk.sel, .cell-img.sel').forEach(f => { if (f !== target) f.classList.remove('sel'); });
  target.classList.add('sel');
  const bar = $('#imgBar');
  if (!bar) return;
  const align = isCell ? (img.dataset.align || 'center') : (target.style.textAlign || 'center');
  const on = a => align === a ? 'on' : '';
  const wOn = pct => (isCell ? img.dataset.w : target.dataset.w) === pct ? 'on' : '';
  bar.innerHTML =
    `<button data-img="left" class="${on('left')}" title="左对齐">${ALIGN_ICON.left}</button>` +
    `<button data-img="center" class="${on('center')}" title="居中">${ALIGN_ICON.center}</button>` +
    `<button data-img="right" class="${on('right')}" title="右对齐">${ALIGN_ICON.right}</button>` +
    `<span class="sep"></span>` +
    `<button data-img="p25" class="${wOn('25')}" title="25% 宽（4 张一排）">25%</button>` +
    `<button data-img="p33" class="${wOn('33')}" title="33% 宽（3 张一排）">33%</button>` +
    `<button data-img="p50" class="${wOn('50')}" title="50% 宽（2 张一排）">50%</button>` +
    `<button data-img="p66" class="${wOn('66')}" title="66% 宽">66%</button>` +
    `<button data-img="p75" class="${wOn('75')}" title="75% 宽">75%</button>` +
    `<button data-img="p100" class="${wOn('100')}" title="铺满">100%</button>` +
    `<button data-img="reset" title="恢复原始尺寸">原始</button>` +
    `<span class="sep"></span>` +
    `<button data-img="del" title="删除图片" style="color:var(--danger)">删除</button>`;
  bar.classList.add('show');
  const r = img.getBoundingClientRect();
  const w = bar.offsetWidth, h = bar.offsetHeight;
  bar.style.left = clamp(r.left, 12, innerWidth - w - 12) + 'px';
  let top = r.top - h - 8;
  if (top < 56) top = r.bottom + 8;
  bar.style.top = top + 'px';
}
function initImgBar() {
  const bar = $('#imgBar');
  bar.addEventListener('mousedown', e => e.preventDefault());
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || !curImgFig) return;
    const target = curImgFig;
    const isCell = target.tagName === 'IMG';
    const img = isCell ? target : $('img', target);
    const act = b.dataset.img;
    if (['left', 'center', 'right'].includes(act)) {
      if (isCell) { img.dataset.align = act === 'center' ? '' : act; cellImgAlign(img); }
      else { target.style.textAlign = act; $$('figcaption', target).forEach(c => c.style.textAlign = act); }
    } else if (/^p\d+$/.test(act)) {
      const pct = act.slice(1);
      if (isCell) {
        img.dataset.w = pct;
        img.style.width = pct === '100' ? '100%' : pct + '%';
        img.style.height = 'auto';
      } else {
        // 宽度挂在 figure 上（而不是内部 holder），这样多张图才能并排
        target.dataset.w = pct;
        const holder = $('.img-holder', target);
        if (holder) holder.style.width = '';
        img.style.width = '';
        img.style.height = '';
        if (pct !== '100') toast('已设为 ' + pct + '%，再放一张同样宽度的图即可并排');
      }
    } else if (act === 'reset') {
      if (isCell) {
        delete img.dataset.w; delete img.dataset.align;
        img.style.width = ''; img.style.height = ''; img.style.marginLeft = ''; img.style.marginRight = ''; img.style.display = '';
      } else {
        delete target.dataset.w;
        const holder = $('.img-holder', target);
        if (holder) holder.style.width = '';
        img.style.width = '';
        img.style.height = '';
      }
    } else if (act === 'del') {
      if (isCell) {
        const td = img.parentElement;
        hideImgBar();
        img.remove();
        markDirty();
        if (td && td.focus) { try { td.focus(); } catch (e) { } }
        return;
      }
      const p = emptyP();
      target.replaceWith(p);
      hideImgBar();
      markDirty();
      return;
    }
    markDirty();
    showImgBar(target);
  });
  document.addEventListener('mousedown', e => {
    if (!bar.classList.contains('show')) return;
    if (bar.contains(e.target)) return;
    if (e.target.closest && e.target.closest('.img-blk, .cell-img, td img, th img')) return;
    hideImgBar();
  });
  $('#docWrap').addEventListener('scroll', hideImgBar, { passive: true });
  initCellImgBar();
  initLinkOpen();
}
/* ---------- 表格内图片（.cell-img）：单击选中复用图片工具条，双击查看大图 ---------- */
function initCellImgBar() {
  if (window.__cellImgBarBound) return;
  window.__cellImgBarBound = true;
  const cellImgSel = '#editor .cell-img, #editor td img, #editor th img';
  document.addEventListener('mousedown', e => {
    const im = e.target && e.target.closest ? e.target.closest(cellImgSel) : null;
    if (im && e.button === 0) e.preventDefault();
  }, true);
  document.addEventListener('click', e => {
    const im = e.target && e.target.closest ? e.target.closest(cellImgSel) : null;
    if (!im) return;
    if (e.target.closest && e.target.closest('#imgBar')) return;
    e.preventDefault(); e.stopPropagation();
    showImgBar(im);
  }, true);
  document.addEventListener('dblclick', e => {
    const im = e.target && e.target.closest ? e.target.closest(cellImgSel) : null;
    if (!im) return;
    e.preventDefault(); e.stopPropagation();
    hideImgBar();
    openImgViewer(im);
  }, true);
}
/* 正文里的链接：单击用系统浏览器/默认程序打开（拖选文字时不触发） */
function initLinkOpen() {
  if (window.__linkOpenBound) return;
  window.__linkOpenBound = true;
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('#editor a[href]') : null;
    if (!a) return;
    if (a.closest('.file-blk, .code-blk, .wiki-link')) return;   // 附件/内部链接走各自逻辑
    const href = String(a.getAttribute('href') || '').trim();
    if (!href || href === '#') return;
    const sel = getSelection();
    if (sel && !sel.isCollapsed && String(sel).trim()) return;   // 拖选文字/编辑时不打开
    e.preventDefault(); e.stopPropagation();
    if (href.startsWith('#')) {
      const anchor = $('#' + CSS.escape(href.slice(1)));
      if (anchor) { anchor.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    }
    openExternalHref(href);
  }, true);
}
function initImage(fig) {
  const img = $('img', fig);
  if (!img) return;
  let holder = $('.img-holder', fig);
  if (!holder) {
    holder = document.createElement('div');
    holder.className = 'img-holder';
    img.parentNode.insertBefore(holder, img);
    holder.appendChild(img);
    const grip = document.createElement('span');
    grip.className = 'img-resizer';
    grip.contentEditable = 'false';
    grip.title = '拖动调整大小';
    holder.appendChild(grip);
  }
  const grip = $('.img-resizer', holder);
  // 兼容旧数据：早期把宽度写在 img 上，迁移到 holder
  if (img.style.width && !holder.style.width) {
    holder.style.width = img.style.width;
    img.style.width = '';
  }
  if (grip && !grip._bound) {
    grip._bound = true;
    grip.addEventListener('mousedown', e => {
      e.preventDefault(); e.stopPropagation();
      const startX = e.clientX;
      const startW = holder.getBoundingClientRect().width;
      const maxW = Math.max(120, editor().getBoundingClientRect().width - 8);
      const move = ev => {
        const w = clamp(startW + ev.clientX - startX, 60, maxW);
        holder.style.width = Math.round(w) + 'px';
        img.style.width = '';
        img.style.height = '';
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        markDirty();
        if (curImgFig === fig) showImgBar(fig);
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }
  if (!fig._bound) {
    fig._bound = true;
    // 点击图片只选中图片、弹出图片工具条，不改动正文光标，避免页面滚动到笔记末尾
    fig.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      if (e.target.closest && e.target.closest('.img-resizer')) return;
      if (e.target.closest && e.target.closest('img, .img-holder, figcaption')) {
        const sel = getSelection();
        const had = !!(sel && sel.rangeCount && isInEditor(sel.anchorNode));
        e.preventDefault();
        if (had) { try { const r0 = sel.getRangeAt(0).cloneRange(); requestAnimationFrame(() => { try { const s2 = getSelection(); s2.removeAllRanges(); s2.addRange(r0); } catch (err) { } }); } catch (err) { } }
      }
    });
    fig.addEventListener('click', e => {
      if (e.target.tagName === 'IMG') { e.preventDefault(); showImgBar(fig); }
    });
    fig.addEventListener('dblclick', e => {
      if (e.target.closest && e.target.closest('img')) { e.preventDefault(); openImgViewer(fig); }
    });
  }
}
/* 图片大图预览（双击打开；支持按钮 / 滚轮 / 双击 / 快捷键放大缩小，放大后可拖动平移；Esc / 点遮罩关闭） */
let imgViewerState = { zoom: 1, tx: 0, ty: 0 };
let imgViewerRaf = 0, imgViewerLastPct = 100, imgViewerZoomed = false;
/* 性能：缩放/拖动只改状态，渲染合并到每帧一次；transform 走 translate3d + scale（GPU 合成层），
   百分比与 is-zoomed 仅在变化时更新，避免高频 wheel/mousemove 触发样式与布局抖动。 */
function imgViewerApply() {
  if (imgViewerRaf) return;
  imgViewerRaf = requestAnimationFrame(() => {
    imgViewerRaf = 0;
    const ov = $('#imgViewer');
    if (!ov) return;
    const img = ov._img || (ov._img = $('img', ov));
    if (img) img.style.transform = `translate3d(${imgViewerState.tx}px, ${imgViewerState.ty}px, 0) scale(${imgViewerState.zoom})`;
    const pct = Math.round(imgViewerState.zoom * 100);
    if (pct !== imgViewerLastPct) {
      imgViewerLastPct = pct;
      const pctEl = ov._pct || (ov._pct = $('.img-viewer-pct', ov));
      if (pctEl) pctEl.textContent = pct + '%';
    }
    const zoomed = imgViewerState.zoom > 1.001;
    if (zoomed !== imgViewerZoomed) {
      imgViewerZoomed = zoomed;
      ov.classList.toggle('is-zoomed', zoomed);
    }
  });
}
function imgViewerSetZoom(next, cx, cy, smooth) {
  next = Math.max(0.25, Math.min(8, next));
  const z0 = imgViewerState.zoom;
  if (Math.abs(z0 - next) < 0.0001) return;
  if (cx != null && cy != null) {
    const cx0 = innerWidth / 2, cy0 = innerHeight / 2;
    const px = (cx - cx0 - imgViewerState.tx) / z0;
    const py = (cy - cy0 - imgViewerState.ty) / z0;
    imgViewerState.tx = cx - cx0 - px * next;
    imgViewerState.ty = cy - cy0 - py * next;
  }
  imgViewerState.zoom = next;
  if (next <= 1.001) { imgViewerState.tx = 0; imgViewerState.ty = 0; }
  const ov = $('#imgViewer');
  if (ov) {
    // 只有按钮 / 双击切换给短过渡；滚轮与拖动必须即时跟手，否则连续事件会不断重启过渡显得卡顿
    if (smooth && !ov.classList.contains('is-dragging')) {
      ov.classList.add('is-smooth');
      clearTimeout(ov._smoothT);
      ov._smoothT = setTimeout(() => ov.classList.remove('is-smooth'), 180);
    } else {
      ov.classList.remove('is-smooth');
    }
  }
  imgViewerApply();
}
function imgViewerReset() {
  imgViewerState = { zoom: 1, tx: 0, ty: 0 };
  imgViewerLastPct = -1;
  const ov = $('#imgViewer');
  if (ov) ov.classList.remove('is-smooth');
  imgViewerApply();
}
function openImgViewer(fig) {
  const img = fig && (fig.tagName === 'IMG' ? fig : $('img', fig));
  if (!img) return;
  let ov = $('#imgViewer');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'imgViewer'; ov.className = 'img-viewer';
    ov.innerHTML = '<img alt="" draggable="false">' +
      '<div class="img-viewer-hint">滚轮缩放 · 放大后拖动平移 · 双击切换 100% / 200%</div>' +
      '<button type="button" class="img-viewer-x" title="关闭（Esc）">✕</button>' +
      '<div class="img-viewer-bar">' +
        '<button type="button" data-zoom="out" title="缩小（-）">−</button>' +
        '<span class="img-viewer-pct" title="点击恢复 100%">100%</span>' +
        '<button type="button" data-zoom="in" title="放大（+）">＋</button>' +
        '<button type="button" class="img-viewer-fit" data-zoom="reset" title="恢复适应窗口（0）">适应</button>' +
      '</div>';
    document.body.appendChild(ov);
    // 点遮罩 / 关闭按钮关闭（点图片、工具栏不关；拖动结束的 click 不关）
    ov.addEventListener('click', e => {
      if (e.target === ov || (e.target.closest && e.target.closest('.img-viewer-x'))) {
        if (!ov._dragMoved) closeImgViewer();
        ov._dragMoved = false;
      }
    });
    // 工具栏：缩放 / 适应 / 点百分比重置
    ov.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('[data-zoom]');
      if (!b) {
        const p = e.target.closest && e.target.closest('.img-viewer-pct');
        if (p) imgViewerReset();
        return;
      }
      const k = b.dataset.zoom;
      if (k === 'in') imgViewerSetZoom(imgViewerState.zoom * 1.25, null, null, true);
      else if (k === 'out') imgViewerSetZoom(imgViewerState.zoom / 1.25, null, null, true);
      else imgViewerReset();
    });
    // 滚轮缩放（以光标为中心）
    ov.addEventListener('wheel', e => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0015);
      imgViewerSetZoom(imgViewerState.zoom * factor, e.clientX, e.clientY);
    }, { passive: false });
    // 双击图片：100% ↔ 200%
    ov.addEventListener('dblclick', e => {
      if (e.target.tagName !== 'IMG') return;
      e.preventDefault();
      if (imgViewerState.zoom > 1.05) imgViewerReset();
      else imgViewerSetZoom(2, e.clientX, e.clientY, true);
    });
    // 放大后拖动平移
    let drag = null;
    ov.addEventListener('mousedown', e => {
      if (e.target.tagName !== 'IMG' || imgViewerState.zoom <= 1.001) return;
      e.preventDefault();
      drag = { x: e.clientX, y: e.clientY, tx: imgViewerState.tx, ty: imgViewerState.ty, moved: false };
      ov.classList.remove('is-smooth');
      ov.classList.add('is-dragging');
    });
    document.addEventListener('mousemove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
      imgViewerState.tx = drag.tx + dx;
      imgViewerState.ty = drag.ty + dy;
      imgViewerApply();
    });
    document.addEventListener('mouseup', () => {
      if (!drag) return;
      if (drag.moved) ov._dragMoved = true;
      drag = null;
      ov.classList.remove('is-dragging');
      setTimeout(() => { ov._dragMoved = false; }, 60);
    });
    document.addEventListener('keydown', e => {
      if (!ov.classList.contains('show')) return;
      if (e.key === 'Escape') closeImgViewer();
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); imgViewerSetZoom(imgViewerState.zoom * 1.25, null, null, true); }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); imgViewerSetZoom(imgViewerState.zoom / 1.25, null, null, true); }
      else if (e.key === '0') { e.preventDefault(); imgViewerReset(); }
    });
  }
  ov._img = $('img', ov); ov._pct = $('.img-viewer-pct', ov);
  ov._img.src = img.currentSrc || img.src;
  ov.classList.remove('is-smooth', 'is-dragging');
  imgViewerReset();
  ov.classList.add('show');
}
function closeImgViewer() { const ov = $('#imgViewer'); if (ov) ov.classList.remove('show', 'is-dragging'); }
function currentSelImgFig() {
  if (typeof curImgFig === 'undefined' || !curImgFig || !curImgFig.isConnected) return null;
  const sel = getSelection();
  if (sel && !sel.isCollapsed && String(sel).trim()) return null;   // 有文字选区时按文字复制
  return curImgFig;
}

/* =========================================================
   状态标签
   ========================================================= */
/* 状态枚举：默认内置 5 个，可在设置里增删改；实际取值见 getStatuses() */
const STATUS_DEFAULT = [
  { key: 'todo', label: '待办', color: '#8f959e' },
  { key: 'doing', label: '进行中', color: '#ff8800' },
  { key: 'done', label: '已完成', color: '#00b96b' },
  { key: 'risk', label: '有风险', color: '#f54a45' },
  { key: 'pause', label: '已搁置', color: '#3370ff' }
];
const STATUS_COLORS = ['#8f959e', '#ff8800', '#00b96b', '#f54a45', '#3370ff',
  '#f5a623', '#8e44ad', '#009688', '#d13438', '#1f2329', '#795548', '#00bcd4'];
function getStatuses() {
  const list = state?.settings?.statuses;
  if (Array.isArray(list) && list.length) return list;
  return STATUS_DEFAULT;
}
function findStatus(key) {
  return getStatuses().find(x => x.key === key) || null;
}
function statusHTML(s) {
  return `<span class="status-dot" style="background:${s.color}"></span>${esc(s.label)}`;
}
/* 状态枚举管理：增删改，结果写进 state.settings.statuses */
function openStatusManager() {
  // 先落一份可写的副本，避免直接改到 STATUS_DEFAULT 常量
  if (!Array.isArray(state.settings.statuses) || !state.settings.statuses.length) {
    state.settings.statuses = STATUS_DEFAULT.map(s => ({ ...s }));
  }
  const render = () => {
    const list = getStatuses();
    const rows = list.map((s, i) => `
      <div class="st-row" data-i="${i}">
        <span class="st-dot" data-color="${esc(s.color)}" style="background:${esc(s.color)}"></span>
        <input type="text" class="st-name" value="${esc(s.label)}" spellcheck="false" maxlength="12">
        <button class="st-c" data-act="color" title="换颜色">色</button>
        <button class="st-c" data-act="up" title="上移" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="st-c" data-act="down" title="下移" ${i === list.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="st-c del" data-act="del" title="删除">×</button>
      </div>`).join('');
    openModal(`
      <h3>状态标签</h3>
      <p>这些状态会出现在正文的状态菜单里。改名或换色会立即生效；已有文档里的状态按 key 对应。</p>
      <div class="st-list">${rows || '<div class="st-empty">还没有状态，点下面新增</div>'}</div>
      <div class="st-actions">
        <button class="mbtn" id="stAdd">＋ 新增状态</button>
        <button class="mbtn" id="stReset">恢复默认</button>
      </div>
      <div class="modal-acts"><button class="mbtn primary" data-close>完成</button></div>`, b => {
      const commit = () => { persist(); };

      $$('.st-name', b).forEach(inp => {
        inp.oninput = () => {
          const i = +inp.closest('.st-row').dataset.i;
          const arr = getStatuses().slice();
          arr[i].label = inp.value.trim() || arr[i].label;
          state.settings.statuses = arr;
          commit();
        };
      });
      $$('[data-act]', b).forEach(btn => btn.onclick = () => {
        const row = btn.closest('.st-row');
        const i = +row.dataset.i;
        const arr = getStatuses().slice();
        const act = btn.dataset.act;
        if (act === 'del') {
          if (arr.length <= 1) { toast('至少保留一个状态'); return; }
          arr.splice(i, 1);
          state.settings.statuses = arr; commit(); render(); return;
        }
        if (act === 'up' && i > 0) { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; state.settings.statuses = arr; commit(); render(); return; }
        if (act === 'down' && i < arr.length - 1) { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; state.settings.statuses = arr; commit(); render(); return; }
        if (act === 'color') {
          openPalette(btn, STATUS_COLORS, c => {
            arr[i].color = c || STATUS_COLORS[0];
            state.settings.statuses = arr; commit(); render();
          }, '状态颜色');
        }
      });
      $('#stAdd', b).onclick = () => {
        const arr = getStatuses().slice();
        arr.push({ key: 's_' + Date.now().toString(36), label: '新状态', color: STATUS_COLORS[arr.length % STATUS_COLORS.length] });
        state.settings.statuses = arr; commit(); render();
      };
      $('#stReset', b).onclick = () => {
        state.settings.statuses = STATUS_DEFAULT.map(s => ({ ...s }));
        persist(); render(); toast('已恢复默认状态');
      };
      $$('[data-close]', b).forEach(x => x.onclick = closeModal);
    }, { wide: true });
  };
  render();
}

/* ===== 优先级标识：P0 紧急 / P1 高 / P2 中 / P3 低 ===== */
const PRIORITIES = [
  { key: 'p0', label: 'P0 紧急', color: '#f54a45', bg: '#fdecec' },
  { key: 'p1', label: 'P1 高', color: '#ff8800', bg: '#fff4e5' },
  { key: 'p2', label: 'P2 中', color: '#3370ff', bg: '#eef3ff' },
  { key: 'p3', label: 'P3 低', color: '#8f959e', bg: '#f2f3f5' },
];
function priorityHTML(p) {
  return `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 21V4M6 4h11l-2.2 3.6L17 11H6"/></svg><span>${p.key.toUpperCase()}</span>`;
}
function openPriorityMenu(anchor) {
  const r = anchor.getBoundingClientRect();
  showCtxMenu(r.left, r.bottom + 4, PRIORITIES.map(p => ({
    label: p.label,
    onClick: () => insertPriority(p)
  })), { iconSize: 12 });
}
/* 组件面板（斜杠）触发的优先级选择：插到当前任意块/段落开头 */
function openPriorityPicker() {
  const blk = currentBlock() || editor().lastElementChild;
  const rect = blk ? blk.getBoundingClientRect() : { left: 200, top: 200, bottom: 220 };
  // 记下当前光标，菜单点选后恢复到原位（支持插到文字任意位置）
  const sel0 = getSelection();
  const saved = sel0 && sel0.rangeCount && isInEditor(sel0.anchorNode) ? sel0.getRangeAt(0).cloneRange() : null;
  closeSlash && closeSlash();
  showCtxMenu(rect.left, rect.top + 24, PRIORITIES.map(p => ({
    label: p.label,
    onClick: () => { if (saved) restoreRange(saved); insertPriority(p); }
  })).concat(blk && blk.querySelector('.prio-chip')
    ? [{ label: '移除优先级', onClick: () => { blk.querySelectorAll('.prio-chip').forEach(x => x.remove()); markDirty(); toast('已移除优先级'); } }]
    : []), { iconSize: 12 });
}
function insertPriority(p) {
  const sel = getSelection();
  const hasCaret = !!(sel && sel.rangeCount && isInEditor(sel.anchorNode));
  let blk = hasCaret ? lineBlock() : null;
  if (!blk) blk = currentBlock() || editor().lastElementChild;
  if (!blk) return;
  // 待办里要插进 .todo-text（文字容器），插到 .todo-item 上会跑到复选框左边、
  // 或者被 flex 排成独立一行 —— 这正是「待办和优先级不在同一行」的原因。
  const todoHost = blk.closest ? blk.closest('.todo-item') : null;
  if (todoHost) blk = $('.todo-text', todoHost) || blk;
  const chip = document.createElement('span');
  chip.className = 'prio-chip';
  chip.contentEditable = 'false';
  chip.dataset.prio = p.key;
  chip.style.cssText = `color:${p.color};background:${p.bg}`;
  chip.innerHTML = priorityHTML(p);
  chip.title = '点击更换优先级';
  // 在文字任意位置都能插入：光标处插入（行内），否则放在块首
  if (hasCaret && lineBlock() === blk) {
    const r = sel.getRangeAt(0);
    r.deleteContents();
    r.insertNode(chip);
    // 统一用 placeCaretAfter：保证标识后面一定有一个能落光标的位置
    placeCaretAfter(chip);
  } else {
    blk.insertBefore(chip, blk.firstChild);
    chip.after(document.createTextNode('\u00a0'));
  }
  markDirty();
  toast('已标记 ' + p.label);
}
function insertStatus() {
  const list = getStatuses();
  const s = list[1] || list[0];
  const span = document.createElement('span');
  span.className = 'status-badge';
  span.contentEditable = 'false';
  span.dataset.status = s.key;
  span.innerHTML = statusHTML(s);
  insertInline(span);
  document.execCommand('insertText', false, ' ');
  markDirty();
}
function openStatusMenu(badge) {
  $$('.status-menu').forEach(m => m.remove());
  const menu = document.createElement('div');
  menu.className = 'status-menu';
  menu.style.cssText = `position:fixed;z-index:160;background:var(--bg);border-radius:8px;
    box-shadow:var(--shadow-lg);padding:5px;min-width:136px`;
  menu.innerHTML = getStatuses().map(s =>
    `<div data-s="${esc(s.key)}" style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:5px;font-size:13px;cursor:pointer">
      <span style="width:7px;height:7px;border-radius:50%;background:${esc(s.color)}"></span>${esc(s.label)}</div>`).join('')
    + `<div data-s="__edit" style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:5px;font-size:13px;cursor:pointer;color:var(--text-2);border-top:1px solid var(--line-2);margin-top:3px">管理状态…</div>`
    + `<div data-s="__del" style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:5px;font-size:13px;cursor:pointer;color:var(--danger)">删除此状态</div>`;
  document.body.appendChild(menu);
  const r = badge.getBoundingClientRect();
  menu.style.left = Math.min(r.left, innerWidth - 160) + 'px';
  menu.style.top = (r.bottom + 6) + 'px';
  $$('div', menu).forEach(item => {
    item.onmouseenter = () => item.style.background = 'var(--bg-hover)';
    item.onmouseleave = () => item.style.background = 'transparent';
    item.onclick = () => {
      const k = item.dataset.s;
      if (k === '__del') { badge.remove(); menu.remove(); markDirty(); return; }
      if (k === '__edit') { menu.remove(); openStatusManager(); return; }
      const s = findStatus(k);
      if (s) {
        badge.dataset.status = k;
        badge.innerHTML = statusHTML(s);
      }
      menu.remove();
      markDirty();
    };
  });
  setTimeout(() => {
    const off = e => {
      if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('mousedown', off); }
    };
    document.addEventListener('mousedown', off);
  }, 0);
}

/* =========================================================
   通用右键菜单 / 上下文菜单
   items: [{label, icon, key, danger, disabled, onClick} | {sep:true} | {label, sub:[...]}]
   ========================================================= */
function closeCtxMenu() {
  $$('.ctx-menu').forEach(m => m.remove());
}
function showCtxMenu(x, y, items, opts = {}) {
  closeCtxMenu();
  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  const build = (list, cls = '') => `<div class="ctx-inner ${cls}">` + list.map((it, i) => {
    if (it.sep) return '<div class="ctx-sep"></div>';
    return `<div class="ctx-item${it.danger ? ' danger' : ''}${it.disabled ? ' disabled' : ''}${it.sub ? ' has-sub' : ''}" data-i="${i}">
      <span class="ctx-ico">${it.icon || ''}</span>
      <span class="ctx-label">${esc(it.label)}</span>
      ${it.key ? `<span class="ctx-key">${esc(it.key)}</span>` : ''}
      ${it.sub ? '<span class="ctx-arrow">›</span>' : ''}
    </div>`;
  }).join('') + '</div>';
  menu.innerHTML = build(items);
  document.body.appendChild(menu);
  // 定位（避免超出视口）
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(x, innerWidth - mw - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - mh - 8)) + 'px';

  menu.addEventListener('mousedown', e => e.preventDefault());
  menu.addEventListener('contextmenu', e => e.preventDefault());

  const bindItems = (root, list) => {
    $$('.ctx-item', root).forEach(el => {
      const it = list[+el.dataset.i];
      if (!it || it.disabled) return;
      if (it.sub) {
        el.onmouseenter = () => {
          $$('.ctx-sub', menu).forEach(s => s.remove());
          const sub = document.createElement('div');
          sub.className = 'ctx-menu ctx-sub';
          sub.innerHTML = build(it.sub);
          document.body.appendChild(sub);
          const r = el.getBoundingClientRect();
          const sw = sub.offsetWidth, sh = sub.offsetHeight;
          sub.style.left = (r.right + 2 + sw > innerWidth - 8 ? r.left - sw - 2 : r.right + 2) + 'px';
          sub.style.top = Math.max(8, Math.min(r.top - 4, innerHeight - sh - 8)) + 'px';
          sub.addEventListener('mousedown', e => e.preventDefault());
          bindItems(sub, it.sub);
        };
        el.onclick = e => e.stopPropagation();
        return;
      }
      el.onmouseenter = () => $$('.ctx-sub', menu).forEach(s => s.remove());
      el.onclick = () => {
        closeCtxMenu();
        it.onClick?.();
      };
    });
  };
  bindItems(menu, items);

  setTimeout(() => {
    const off = e => {
      if (e.target.closest && e.target.closest('.ctx-menu')) return;
      closeCtxMenu();
      document.removeEventListener('mousedown', off, true);
      document.removeEventListener('contextmenu', off, true);
    };
    document.addEventListener('mousedown', off, true);
    document.addEventListener('contextmenu', off, true);
  }, 0);
  return menu;
}

/* =========================================================
   内部链接（wiki 锚点）：链接到其他文档 / 本文档标题
   ========================================================= */
let wikiSavedRange = null;

function docHeadings() {
  return $$('#editor h1,#editor h2,#editor h3,#editor h4,#editor h5,#editor h6')
    .map((h, i) => ({ el: h, text: (h.textContent || '').trim(), level: +h.tagName[1], idx: i }))
    .filter(h => h.text);
}

/* 本轮：@ 面板统一「圆形头像 / 彩色圆角文档图标 + 主标题 + 副标题」结构 */
const DOC_ICON_COLORS = ['#2a63e8', '#8b5cf6', '#16a34a', '#ea580c', '#0891b2', '#d946a8'];
const DOC_LINE_SVG = '<svg viewBox="0 0 24 24"><path d="M7 4.5h7l4 4V19a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1z"/><path d="M14 4.5V9h4M9 13h6M9 16.5h4"/></svg>';
const DOC_GRID_SVG = '<svg viewBox="0 0 24 24"><rect x="4" y="4.5" width="16" height="15" rx="2"/><path d="M4 9.5h16M4 14.5h16M10 9.5v10"/></svg>';
function docIconColor(d) {
  let h = 0; const s = String(d && d.id || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
  return DOC_ICON_COLORS[h % DOC_ICON_COLORS.length];
}
function wkDocIcon(d, color) {
  const grid = d && (d.mode === 'board' || /表|sheet|grid|数据表/.test(d.title || ''));
  return `<span class="wk-doc-ic" style="--wc:${color || docIconColor(d)}">${grid ? DOC_GRID_SVG : DOC_LINE_SVG}</span>`;
}
function wkPersonAvatar(name) {
  const p = personProfile(name);
  if (p.avatar) return `<span class="wk-av"><img src="${esc(p.avatar)}" alt=""></span>`;
  return `<span class="wk-av" style="--c:${colorForName(name)}">${esc(String(name || '').slice(0, 1))}</span>`;
}
// 人员行只展示真实部门；空值/占位文案不渲染，避免「未设置部门」占一行
function wkPersonDept(name) {
  const dept = String(personProfile(name).dept || '').trim();
  return dept && dept !== '未设置部门' ? esc(dept) : '';
}
function wkRow(attrs, av, title, sub, cls = '', trail = '') {
  return `<div class="wk-item ${cls}" ${attrs}>
    ${av}<span class="wk-main"><span class="wk-t">${title}</span>${sub ? `<span class="wk-sub">${sub}</span>` : ''}${trail ? `<span class="wk-trail">${trail}</span>` : ''}</span>
  </div>`;
}

/* 联系人整页：内嵌 contacts.html 单文件模块，并把联系人/笔记数据接过来 */
let contactsFrameBound = false;
let contactsModuleContacts = [];

/* 把一个文档的 HTML 拆成 contacts 模块需要的 segments（text / mention） */
function docToSegments(html, nameToId) {
  const box = document.createElement('div');
  box.innerHTML = html || '';
  const segs = [];
  const pushText = t => {
    if (!t) return;
    const last = segs[segs.length - 1];
    if (last && last.type === 'text') last.text += t;
    else segs.push({ type: 'text', text: t });
  };
  const blockRe = /^(P|DIV|H1|H2|H3|H4|H5|H6|LI|UL|OL|BLOCKQUOTE|TR|TD|TH)$/;
  const walk = node => {
    if (node.nodeType === 3) { pushText(node.nodeValue); return; }
    if (node.nodeType !== 1) return;
    if (node.classList && node.classList.contains('cc-person')) {
      const name = String(node.dataset.person || node.dataset.name || '').trim();
      if (name) segs.push({ type: 'mention', id: nameToId.get(name) || ('name:' + name), name });
      return;
    }
    if (node.tagName === 'BR') { pushText('\n'); return; }
    if (blockRe.test(node.tagName) && segs.length) pushText('\n');
    [...node.childNodes].forEach(walk);
    if (blockRe.test(node.tagName)) pushText('\n');
  };
  walk(box);
  return segs.filter(x => x.type === 'mention' || (x.text && x.text.trim()));
}

function contactsFrameWin() {
  const f = $('#contactsFrame');
  try { return f && f.contentWindow ? f.contentWindow : null; } catch (e) { return null; }
}

/* 把模块里的联系人同步成 @ 面板使用的 people / peopleInfo */
let contactsPeopleSig = '';
function syncPeopleFromContactsModule() {
  const w = contactsFrameWin();
  const app = w && w.contactsApp;
  if (!app || !app.getData) return;
  let data;
  try { data = app.getData(); } catch (e) { return; }
  if (!data || !Array.isArray(data.contacts)) return;
  contactsModuleContacts = data.contacts;
  const names = data.contacts.map(c => c.name).filter(Boolean);
  if (!names.length) return;
  const sig = JSON.stringify(['v2', names, data.contacts.map(c => [c.name, c.dept || '', c.phone || '', c.email || '', c.role || '', c.company || '', c.note || ''])]);
  if (sig === contactsPeopleSig) return;   // 没变化就不重建 state、不写库
  contactsPeopleSig = sig;
  state.people = names;
  // 以联系人模块的真实名单为准重建档案，避免旧版本残留的 peopleInfo 幽灵键被当成联系人同步
  const nextInfo = {};
  data.contacts.forEach(c => {
    if (!c || !c.name) return;
    nextInfo[c.name] = {
      dept: c.dept || '', phone: c.phone || '', email: c.email || '',
      role: c.role || '', company: c.company || '', note: c.note || '', avatar: ''
    };
  });
  state.peopleInfo = nextInfo;
  persistSoon();
}

/* 清理不在联系人名单里的 peopleInfo 幽灵档案（旧版同步/外部工具曾写入） */
function pruneOrphanPeopleInfo() {
  if (!state || !Array.isArray(state.people) || !state.people.length || !state.peopleInfo || typeof state.peopleInfo !== 'object') return 0;
  const keep = new Set(state.people.map(String));
  let n = 0;
  Object.keys(state.peopleInfo).forEach(k => { if (!keep.has(k)) { delete state.peopleInfo[k]; n++; } });
  return n;
}

/* 一次性启动恢复：MCP 客户端通过 update_note(append) 批量改写导致丢图的文档，
   按升级前生成的校验清单恢复正文（仅当 updated 与正文长度均未变化时覆盖），随后清理幽灵联系人档案。
   恢复前 Rust 侧会自动生成一份在线数据库快照，恢复结果与原数据均可回退。 */
async function applyPendingDocRecovery() {
  if (!inTauriShell()) return;
  let raw = null;
  try { raw = await tauriInvoke('read_pending_doc_recovery'); } catch (e) { console.warn('读取待恢复清单失败', e); return; }
  let hadPending = !!raw, applied = 0;
  if (raw) {
    let plan = null;
    try { plan = JSON.parse(raw); } catch (e) { plan = null; }
    const items = plan && Array.isArray(plan.items) ? plan.items : [];
    for (const it of items) {
      if (!it || !it.id || typeof it.content !== 'string' || !it.content) continue;
      const d = (state.docs || []).find(x => x && String(x.id) === String(it.id) && !x.deleted);
      if (!d) continue;
      if (it.expectedUpdated != null && Number(d.updated) !== Number(it.expectedUpdated)) continue;
      if (it.expectedLength != null && String(d.content || '').length !== Number(it.expectedLength)) continue;
      d.content = it.content;
      d.updated = Math.max(Date.now(), Number(d.updated || 0) + 1);
      applied++;
    }
  }
  const pruned = pruneOrphanPeopleInfo();
  let saved = true;
  if (applied || pruned) {
    persist();
    try { saved = await Store.flush(); } catch (e) { saved = false; }
  }
  if (saved && applied) console.info('已恢复文档正文', applied, '篇，清理幽灵联系人档案', pruned, '条');
  if (hadPending && saved) {
    try { await tauriInvoke('finish_pending_doc_recovery'); } catch (e) { console.warn('完成待恢复清单失败', e); }
  }
}

/* 把主应用文档注入模块，点击引用卡片可跳回对应笔记 */
let contactsNotesLastSent = null;
const contactsSegCache = new Map();
function pushNotesToContactsModule(force) {
  const w = contactsFrameWin();
  const app = w && w.contactsApp;
  if (!app || !app.setNotes) return;
  try { applyContactsConfig(w); } catch (e) { }
  const nameToId = new Map((contactsModuleContacts || []).map(c => [c.name, c.id]));
  const idSig = (contactsModuleContacts || []).map(c => c.name + '>' + c.id).join(',');
  const list = [];
  for (const d of (state.docs || [])) {
    if (d.deleted) continue;
    // 当前正在编辑的文档用编辑器实时内容，避免保存延迟导致引用缺失
    const html = d.id === activeDocId ? editor().innerHTML : (d.content || '');
    let c = contactsSegCache.get(d.id);
    if (!c || c.html !== html || c.idSig !== idSig) {
      c = { html, idSig, segs: docToSegments(html, nameToId) };
      contactsSegCache.set(d.id, c);
      if (contactsSegCache.size > 100) contactsSegCache.delete(contactsSegCache.keys().next().value);
    }
    list.push({
      id: d.id,
      title: (d.id === activeDocId && ($('#docTitle') || {}).value) || d.title || '无标题文档',
      segments: c.segs,
      createdAt: new Date(d.created || Date.now()).toISOString(),
      updatedAt: new Date(d.updated || d.created || Date.now()).toISOString()
    });
  }
  const last = contactsNotesLastSent;
  const same = last && last.length === list.length && list.every((n, i) => {
    const p = last[i];
    return p.id === n.id && p.title === n.title && p.segments === n.segments;
  });
  if (same && !force) return;   // 数据没变就不重渲染联系人 iframe
  contactsNotesLastSent = list;
  try { app.setNotes(list); } catch (e) { contactsNotesLastSent = null; }
}

function contactsOpenNote(detail) {
  try {
    if (!detail) return;
    const id = detail.noteId || detail.id || '';
    let doc = id ? getDoc(id) : null;
    if (!doc && detail.title) {
      const t = String(detail.title).trim();
      doc = (state.docs || []).find(d => !d.deleted && String(d.title || '').trim() === t) || null;
    }
    if (!doc) {
      toast('找不到这篇笔记（可能已删除），已刷新引用列表', 2200);
      try { pushNotesToContactsModule(true); } catch (e) { }
      return;
    }
    state.view = 'all';
    const si = $('#searchInput'); if (si) si.value = '';
    const cp = $('#contactsPage'); if (cp) cp.hidden = true;
    const oh = $('#otherPage'); if (oh) oh.hidden = true;
    document.querySelector('.main')?.classList.remove('contacts-mode', 'schedule-mode');
    openDoc(doc.id, { force: true, allowDeleted: false });
    renderSidebar();
  } catch (e) {
    toast('打开笔记失败：' + ((e && e.message) || e));
  }
}
function applyContactsConfig(w) {
  if (!w) return;
  w.contactsConfig = Object.assign({}, w.contactsConfig, { onOpenNote: contactsOpenNote });
}
function bindContactsFrame() {
  const f = $('#contactsFrame');
  if (!f) return;
  const doBind = () => {
    const w = contactsFrameWin();
    if (!w) return;
    try {
      try { if (w.contactsApp && w.contactsApp.setTheme) w.contactsApp.setTheme(effectiveTheme()); } catch (e) {}
      w.document.documentElement.dataset.theme = effectiveTheme();
      // 点击引用卡片 → 打开对应文档
      applyContactsConfig(w);
    } catch (e) { }
    // 模块内增删改时同步回主应用（模块派发的是同窗口 CustomEvent）
    try {
      ['contacts:contact', 'contacts:select'].forEach(name => {
        w.addEventListener(name, () => {
          if (name === 'contacts:select') return;   // 只是切换选中，不影响宿主
          syncPeopleFromContactsModule();
          if (state.view === 'contacts') scheduleContactsNotesSync();
        });
      });
    } catch (e) { }
    syncPeopleFromContactsModule();
    pushNotesToContactsModule();
  };
  if (!contactsFrameBound) {
    contactsFrameBound = true;
    f.addEventListener('load', doBind);
    try { if (f.contentDocument && f.contentDocument.readyState === 'complete') doBind(); } catch (e) { }
  } else {
    doBind();
  }
}

let contactsLastBind = 0;
function syncPeopleIntoContactsModule() {
  const f = $('#contactsFrame'); const w = contactsFrameWin();
  if (!f || !w) return false;
  let raw = null;
  try { raw = JSON.parse(w.localStorage.getItem('contacts.v1') || 'null'); } catch (e) { return false; }
  if (!raw || !Array.isArray(raw.contacts)) return false;
  const have = new Set(raw.contacts.map(c => String(c.name || '')));
  const missing = (state.people || []).filter(n => n && !have.has(n));
  if (!missing.length) return false;
  const now = new Date().toISOString();
  missing.forEach(n => {
    const info = personProfile(n);
    raw.contacts.push({
      id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: n, role: info.role || '', dept: info.dept || '', company: info.company || '',
      phone: info.phone || '', email: info.email || '', tags: [], favorite: false,
      note: info.note || '', createdAt: now, updatedAt: now
    });
  });
  try { w.localStorage.setItem('contacts.v1', JSON.stringify(raw)); } catch (e) { return false; }
  try { f.contentWindow.location.reload(); } catch (e) { }
  return true;
}
function renderContactsPage() {
  const page = $('#contactsPage');
  if (!page) return;
  if (state.view !== 'contacts') return;
  const now = Date.now();
  if (now - contactsLastBind < 600) return;   // renderSidebar 频繁调用时避免反复同步
  contactsLastBind = now;
  // 笔记里新增的联系人先补进模块（会 reload）：reload 完成后再同步一次，避免拿到旧窗口
  if (syncPeopleIntoContactsModule()) {
    setTimeout(() => {
      try { syncPeopleFromContactsModule(); pushNotesToContactsModule(); } catch (e) { }
    }, 1400);
    return;
  }
  bindContactsFrame();
}

/* 联系人管理：查看 / 新增 / 编辑 / 删除系统维护的联系人 *//* 联系人管理：查看 / 新增 / 编辑 / 删除系统维护的联系人 */
function openContactsManager() {
  const listHTML = () => {
    const people = state.people || [];
    if (!people.length) return '<div class="wk-empty" style="padding:18px;text-align:center">还没有联系人，点右上「＋ 新增」</div>';
    return people.map(p => {
      const info = personProfile(p);
      const meta = [info.dept || '未设置部门', info.phone || '未设置手机'].filter(Boolean).join(' · ');
      return `<div class="ct-row" data-name="${esc(p)}">
        ${wkPersonAvatar(p)}
        <div class="ct-main"><b>${esc(p)}</b><span>${esc(meta)}</span></div>
        <button data-edit="${esc(p)}">编辑</button>
        <button class="danger" data-del="${esc(p)}">删除</button>
      </div>`;
    }).join('');
  };
  const openAdd = (name = '') => {
    const info = name ? personProfile(name) : {};
    openModal(`<div class="ct-add">
      <div class="wk-hd"><b>${name ? '编辑联系人' : '新增联系人'}</b></div>
      <input id="ctName" placeholder="姓名" value="${esc(name)}">
      <input id="ctDept" placeholder="部门" value="${esc(info.dept || '')}">
      <input id="ctPhone" placeholder="手机" value="${esc(info.phone || '')}">
      <input id="ctEmail" placeholder="邮箱" value="${esc(info.email || '')}">
      <div class="ct-ft"><button class="mbtn" data-cancel>取消</button><button class="mbtn primary" data-save>保存</button></div>
    </div>`, mb => {
      $('[data-cancel]', mb).onclick = () => { closeModal(); openContactsManager(); };
      $('[data-save]', mb).onclick = () => {
        const n = $('#ctName', mb).value.trim();
        if (!n) { toast('请填写姓名'); return; }
        if (name && n !== name) {
          state.people = (state.people || []).map(x => x === name ? n : x);
          const infoOld = state.peopleInfo[name];
          delete state.peopleInfo[name];
          if (infoOld) state.peopleInfo[n] = infoOld;
        } else if (!state.people.includes(n)) state.people.push(n);
        state.peopleInfo[n] = Object.assign({}, personProfile(n), {
          dept: $('#ctDept', mb).value.trim(), phone: $('#ctPhone', mb).value.trim(), email: $('#ctEmail', mb).value.trim()
        });
        persist(); closeModal(); openContactsManager(); toast('已保存联系人');
      };
    }, { wide: true, cls: 'ct-modal' });
  };
  openModal(`<div class="ct-mgr">
    <div class="ct-hd"><b>联系人</b><button class="mbtn primary" data-add>＋ 新增</button></div>
    <div class="ct-list">${listHTML()}</div>
    <div class="ct-ft"><button class="mbtn" data-close>关闭</button></div>
  </div>`, b => {
    $('[data-add]', b).onclick = () => openAdd();
    $('[data-close]', b).onclick = closeModal;
    const bindRows = () => {
      $$('.ct-row [data-edit]', b).forEach(x => x.onclick = () => openAdd(x.dataset.edit));
      $$('.ct-row [data-del]', b).forEach(x => x.onclick = () => {
        const n = x.dataset.del;
        state.people = (state.people || []).filter(p => p !== n);
        delete state.peopleInfo[n];
        persist();
        $('.ct-list', b).innerHTML = listHTML();
        bindRows();
        toast('已删除联系人');
      });
    };
    bindRows();
  }, { wide: true, cls: 'ct-modal' });
}

function openWikiPicker(opts = {}) {
  wikiSavedRange = opts.range || saveRange();
  const selText = opts.text != null ? String(opts.text || '') : ((getSelection().toString() || '').trim());
  const curId = activeDocId;
  const others = docsLive().filter(d => d.id !== curId);
  const heads = docHeadings();

  let wikiTab = 'person';
  const render = (kw = '') => {
    const k = kw.trim().toLowerCase();
    const isPerson = wikiTab === 'person';
    const isEvent = wikiTab === 'event';
    const isAll = wikiTab === 'all';
    const eventList = (state.events || []).filter(e => !k || String(e.title || '').toLowerCase().includes(k))
      .slice().sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')));
    const personList = (state.people || []).filter(p => !k || String(p).toLowerCase().includes(k));
    const docList = others.filter(d => !k || (d.title || '').toLowerCase().includes(k));
    const headList = heads.filter(h => !k || h.text.toLowerCase().includes(k));
    const docHTML = docList.length
      ? docList.map(d => wkRow(`data-kind="doc" data-id="${esc(d.id)}"`,
          wkDocIcon(d), esc(d.title || '无标题文档'), '最近修改：' + esc(fmtTime(d.updated || d.created)), 'wk-doc-row')).join('')
      : '<div class="wk-empty">没有匹配的文档</div>';
    const headHTML = headList.length
      ? headList.map(h => wkRow(`data-kind="anchor" data-text="${esc(h.text)}"`,
          `<span class="wk-h-ic">H${h.level}</span>`, esc(h.text), '本文档标题')).join('')
      : '<div class="wk-empty">本文档还没有标题</div>';
    // 输入了搜索词但没有匹配人员时，提供「创建并插入」，避免姓名不在通讯录就无法添加
    const canCreate = (isPerson || isAll) && k && !personList.some(p => String(p).toLowerCase() === k);
    const personHTML = (personList.length
      ? personList.map(p => {
          const dept = wkPersonDept(p);
          const nameHTML = esc(p) + (dept ? `<span class="wk-dept">${dept}</span>` : '');
          return wkRow(`data-kind="person" data-name="${esc(p)}"`,
            wkPersonAvatar(p), nameHTML, '', 'wk-person-row wk-one-line', '<span class="wk-role">成员</span>');
        }).join('')
      : '<div class="wk-empty">没有匹配的人员</div>')
      + (canCreate
        ? wkRow(`data-kind="person-new" data-name="${esc(kw.trim())}"`,
            '<span class="wk-av wk-av-add">＋</span>', '新建「' + esc(kw.trim()) + '」并插入', '加入人员列表', 'wk-create')
        : '');
    $('#wkDocs').innerHTML = docHTML;
    $('#wkHeads').innerHTML = headHTML;
    const wkPeople = $('#wkPeople'); if (wkPeople) wkPeople.innerHTML = personHTML;
    const eventHTML = eventList.length
      ? eventList.map(e => wkRow(`data-kind="event" data-eid="${esc(e.id)}"`,
          `<span class="wk-av wk-ev-ic" style="--c:${eventColor(e)}">${WK_SCHED_SVG}</span>`,
          esc(e.title || '未命名日程'), esc((e.start || '').slice(5, 16).replace('T', ' ')), 'wk-ev-row')).join('')
      : '<div class="wk-empty">还没有日程（在「日程」里新建）</div>';
    const wkEv = $('#wkEvents'); if (wkEv) wkEv.innerHTML = eventHTML;
    const contentSec = $('#wkContentSec'); if (contentSec) contentSec.style.display = (isPerson || isEvent) ? 'none' : '';
    const peopleSec = $('#wkPeopleSec'); if (peopleSec) peopleSec.style.display = (isPerson || isAll) ? '' : 'none';
    const evSec = $('#wkEventSec'); if (evSec) evSec.style.display = isEvent ? '' : 'none';
    $$('.wk-tab').forEach(t => t.classList.toggle('on', t.dataset.tab === wikiTab));
    const items = $$('.wk-item', $('#wikiBox')).filter(x => x.offsetParent !== null || !x.closest('[style*="display:none"]'));
    const cnt = $('#wkCount', $('#wikiBox'));
    if (cnt) cnt.textContent = items.length + ' 项';
    if (items.length) items[0].classList.add('wk-on');
    $$('.wk-item', $('#wikiBox')).forEach(el => el.onclick = () => {
      const kind = el.dataset.kind;
      if (kind === 'doc') {
        const d = getDoc(el.dataset.id);
        if (d) insertWikiLink({ type: 'doc', id: d.id, title: d.title || '无标题文档' }, selText);
      } else if (kind === 'event') {
        restoreRange(ensureEditorRange(wikiSavedRange));
        const ev = eventsAll().find(x => x.id === el.dataset.eid);
        closeModal();
        if (ev) insertEventChip(ev);
        markDirty();
        return;
      } else if (kind === 'person' || kind === 'person-new') {
        // 关键：弹窗会带走选区，必须先恢复到打开面板时的位置，否则会插到编辑器末尾（表格外）
        restoreRange(ensureEditorRange(wikiSavedRange));
        const name = el.dataset.name;
        if (kind === 'person-new') rememberPerson(name);
        insertPersonChip(name);
        closeModal();
        markDirty();
        return;
      } else {
        insertWikiLink({ type: 'anchor', text: el.dataset.text }, selText);
      }
      closeModal();
    });
  };

  openModal(`
    <div id="wikiBox" class="wk-box">
      <div class="wk-tabs"><button class="wk-tab on" data-tab="person">人员</button><button class="wk-tab" data-tab="content">文档</button><button class="wk-tab" data-tab="event">日程</button></div>
      <input type="text" id="wkSearch" placeholder="搜索姓名，回车选择" spellcheck="false">
      <div class="wk-scroll">
        <div id="wkPeopleSec"><div class="wk-sec-title">人员</div><div class="wk-list" id="wkPeople"></div></div>
        <div id="wkEventSec" style="display:none"><div class="wk-sec-title">群名片 · 日程</div><div class="wk-list" id="wkEvents"></div></div>
        <div id="wkContentSec" style="display:none">
          <div class="wk-sec-title">本文档标题（锚点）</div>
          <div class="wk-list" id="wkHeads"></div>
          <div class="wk-sec-title">其他文档</div>
          <div class="wk-list" id="wkDocs"></div>
        </div>
      </div>
      <div class="wk-foot wk-foot-hint">
        <span>↑↓ 选择 · ↵ 插入 · Esc 关闭</span>
        <span class="grow"></span>
        <span id="wkCount">0 项</span>
      </div>
    </div>`, b => {
    render('');
    $$('.wk-tab', b).forEach(t => t.onclick = () => {
      wikiTab = t.dataset.tab;
      const inp = $('#wkSearch', b);
      if (inp) inp.placeholder = wikiTab === 'person' ? '搜索姓名，回车选择'
        : wikiTab === 'content' ? '搜索文档或标题'
        : wikiTab === 'event' ? '搜索日程' : '搜索人员/文档/日程';
      render($('#wkSearch', b).value);
    });
    const inp = $('#wkSearch', b);
    setTimeout(() => inp.focus(), 60);
    inp.oninput = () => render(inp.value);
    const curItem = () => $('.wk-item.wk-on', b) || $('.wk-item', b);
    const move = d => {
      const list = $$('.wk-item', b).filter(x => !x.closest('[style*="display:none"]'));
      if (!list.length) return;
      let i = list.indexOf(curItem());
      i = (i + d + list.length) % list.length;
      $$('.wk-item', b).forEach(x => x.classList.remove('wk-on'));
      list[i].classList.add('wk-on');
      list[i].scrollIntoView({ block: 'nearest' });
    };
    inp.onkeydown = e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); return; }
      if (e.key === 'Enter') { e.preventDefault(); const it = curItem(); if (it) it.click(); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
    };
    $$('[data-close]', b).forEach(x => x.onclick = closeModal);
  }, { wide: true, cls: 'wk-modal' });
}

/* 插入本文档目录：按当前标题层级生成一组锚点链接，点击可跳转 */
function insertTOC() {
  const heads = docHeadings();
  if (!heads.length) { toast('本文档还没有标题，无法生成目录'); return; }
  restoreRange(ensureEditorRange(wikiSavedRange));
  const d = document.createElement('div');
  d.className = 'blk toc-blk';
  d.contentEditable = 'false';
  d.innerHTML = `<button class="toc-hd" contenteditable="false">${ICONS.list || ''}<span>目录</span>${ICON.caret}</button><div class="toc-list">` +
    heads.map(h => `<a class="toc-item lv${h.level}" href="#h=${encodeURIComponent(h.text)}" data-anchor="${esc(h.text)}">${esc(h.text)}</a>`).join('') +
    '</div>';
  insertBlock(d);
  $$('.toc-item', d).forEach(a => bindWikiJump(a, { type: 'anchor', text: a.dataset.anchor }));
  // 目录折叠走 editor 上的 handleFoldClick 委托（.toc-hd 会被序列化保存）
  refreshWikiLinks();
  markDirty();
  toast('已插入目录（点击条目可跳转）');
}

/* 打开面板期间选区可能失效（点到别处、内容被重绘）。
   失效时回退到当前块末尾，绝不插到文档开头。 */
function ensureEditorRange(r) {
  const valid = r && r.startContainer && r.startContainer.isConnected &&
    editor().contains(r.startContainer);
  if (valid) return r;
  const last = editor().lastElementChild;
  if (!last) {
    const p = document.createElement('p');
    p.innerHTML = '<br>';
    editor().appendChild(p);
    const nr = document.createRange();
    nr.selectNodeContents(p);
    nr.collapse(true);
    return nr;
  }
  const nr = document.createRange();
  nr.selectNodeContents(last);
  nr.collapse(false);
  return nr;
}

function insertWikiLink(target, selText) {
  restoreRange(ensureEditorRange(wikiSavedRange));
  const a = document.createElement('a');
  a.className = 'wiki-link';
  bindWikiJump(a, target);
  if (target.type === 'doc') {
    const d = getDoc(target.id);
    a.dataset.doc = target.id;
    a.setAttribute('href', '#doc=' + target.id);
    a.textContent = selText || target.title || (d ? (d.title || '无标题文档') : '已删除的文档');
  } else if (target.type === 'block') {
    a.dataset.bid = target.id;
    a.setAttribute('href', '#b=' + target.id);
    a.textContent = selText || blockTextById(target.id) || '区块链接';
  } else {
    a.dataset.anchor = target.text;
    a.setAttribute('href', '#h=' + encodeURIComponent(target.text));
    a.textContent = selText || target.text;
  }
  insertInline(a);
  // 光标落到链接后面，避免继续输入被吞进链接
  document.execCommand('insertText', false, ' ');
  markDirty();
  refreshWikiLinks();
  toast('已插入内部链接');
}

/* 解析内部链接：支持 #h=标题 / #doc=id / #标题，以及带这些 hash 的完整 URL
   （右键「复制链接」得到的就是完整 URL，粘贴回来要能认出来） */
function parseInternalLink(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let hash = '';
  const m = /#(.+)$/.exec(s);
  if (m) hash = m[1];
  else if (/^#/.test(s)) hash = s.slice(1);
  else if (/^(?:h|doc|b)=/.test(s)) hash = s;
  else return null;
  hash = hash.trim();
  let mm = /^h=(.+)$/.exec(hash);
  if (mm) return { type: 'anchor', text: decodeURIComponent(mm[1]) };
  mm = /^doc=(.+)$/.exec(hash);
  if (mm) return { type: 'doc', id: decodeURIComponent(mm[1]) };
  mm = /^b=(.+)$/.exec(hash);
  if (mm) return { type: 'block', id: decodeURIComponent(mm[1]) };
  // 纯 #标题 也当锚点；其他形如 #foo=bar 的未知协议不认
  if (!/^[a-z]+=/i.test(hash)) return { type: 'anchor', text: decodeURIComponent(hash) };
  return null;
}
/* 给块分配一个稳定 id，用于「复制链接」后跨位置引用 */
function blockBid(el) {
  if (!el) return '';
  if (!el.dataset.bid) el.dataset.bid = 'b' + Math.random().toString(36).slice(2, 9);
  return el.dataset.bid;
}
function blockTextById(bid) {
  const el = document.querySelector('#editor [data-bid="' + (window.CSS && CSS.escape ? CSS.escape(bid) : bid) + '"]');
  const t = el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  return t ? t.slice(0, 24) : '';
}
function jumpToBlock(bid) {
  const el = document.querySelector('#editor [data-bid="' + (window.CSS && CSS.escape ? CSS.escape(bid) : bid) + '"]');
  if (!el) return false;
  const top = el.closest('#editor > *') || el;
  top.scrollIntoView({ behavior: 'smooth', block: 'center' });
  [el, top].forEach(x => {
    x.classList.remove('anchor-flash');
    void x.offsetWidth;
    x.classList.add('anchor-flash');
    setTimeout(() => x.classList.remove('anchor-flash'), 1600);
  });
  return true;
}
/* 判断内部链接目标是否还存在（不存在就不要把普通文本硬转成坏链接） */
function internalTargetExists(t) {
  if (!t) return false;
  if (t.type === 'anchor') return docHeadings().some(h => h.text === t.text);
  if (t.type === 'block') return !!document.querySelector('#editor [data-bid="' + (window.CSS && CSS.escape ? CSS.escape(t.id) : t.id) + '"]');
  if (t.type === 'doc') { const d = getDoc(t.id); return !!(d && !d.deleted); }
  return false;
}
/* 在光标处直接插入内部链接（粘贴场景没有保存的 range） */
function insertWikiLinkAtCaret(target, selText) {
  const a = document.createElement('a');
  a.className = 'wiki-link';
  bindWikiJump(a, target);
  if (target.type === 'doc') {
    const d = getDoc(target.id);
    a.dataset.doc = target.id;
    a.setAttribute('href', '#doc=' + target.id);
    a.textContent = selText || (d ? (d.title || '无标题文档') : '已删除的文档');
  } else if (target.type === 'block') {
    a.dataset.bid = target.id;
    a.setAttribute('href', '#b=' + target.id);
    a.textContent = selText || blockTextById(target.id) || '区块链接';
  } else {
    a.dataset.anchor = target.text;
    a.setAttribute('href', '#h=' + encodeURIComponent(target.text));
    a.textContent = selText || target.text;
  }
  insertInline(a);
  document.execCommand('insertText', false, ' ');
  markDirty();
  refreshWikiLinks();
  return a;
}

/* 目标文档被删除时标记为失效 */
/* 反向链接（双链）：找出哪些文档引用了当前文档，展示在正文底部 */
function docBacklinks(docId) {
  if (!docId) return [];
  const out = [];
  docsLive().forEach(d => {
    if (d.id === docId) return;
    const html = d.content || '';
    if (!html.includes('data-doc')) return;
    if (!new RegExp('data-doc=["\']' + docId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\']').test(html)) return;
    // 抓取链接附近的上下文文字，便于判断引用意图
    let ctx = '';
    try {
      const box = document.createElement('div');
      box.innerHTML = html;
      const hit = [...box.querySelectorAll('[data-doc]')].find(a => a.dataset.doc === docId);
      if (hit) {
        const host = hit.closest('p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote') || hit.parentElement;
        ctx = (host ? host.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 90);
      }
    } catch (e) { }
    out.push({ id: d.id, title: d.title || '无标题文档', ctx });
  });
  return out;
}
/* 本文引用了哪些文档（正向引用） */
function docOutlinks(docId) {
  const d = getDoc(docId);
  if (!d || !d.content) return [];
  const ids = new Set();
  try {
    const box = document.createElement('div');
    box.innerHTML = d.content;
    [...box.querySelectorAll('[data-doc]')].forEach(a => { if (a.dataset.doc && a.dataset.doc !== docId) ids.add(a.dataset.doc); });
  } catch (e) { }
  return [...ids].map(id => getDoc(id)).filter(x => x && !x.deleted)
    .map(x => ({ id: x.id, title: x.title || '无标题文档' }));
}
let blTab = 'in';
function renderBacklinks() {
  const box = $('#backlinks');
  if (!box) return;
  const inList = docBacklinks(activeDocId);
  const outList = docOutlinks(activeDocId);
  if (!inList.length && !outList.length) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  const rows = (blTab === 'in' ? inList : outList);
  box.innerHTML = `<div class="bl-hd">
      <button class="bl-tab${blTab === 'in' ? ' on' : ''}" data-bltab="in">反向引用 <em>${inList.length}</em></button>
      <button class="bl-tab${blTab === 'out' ? ' on' : ''}" data-bltab="out">本文引用 <em>${outList.length}</em></button>
    </div>
    <div class="bl-list">${rows.length ? rows.map(x => `<div class="bl-item" data-bldoc="${esc(x.id)}">
      <span class="bl-ico">${ICON.doc}</span>
      <span class="bl-t">${esc(x.title)}</span>
      ${x.ctx ? `<span class="bl-ctx">${esc(x.ctx)}</span>` : ''}
    </div>`).join('') : `<div class="bl-empty">${blTab === 'in' ? '还没有文档引用本文档' : '本文档还没有引用其他文档'}</div>`}</div>`;
  $$('[data-bltab]', box).forEach(b2 => b2.onclick = () => { blTab = b2.dataset.bltab; renderBacklinks(); });
  $$('.bl-item', box).forEach(it => it.onclick = () => openDoc(it.dataset.bldoc));
}
function refreshWikiLinks() {
  $$('#editor .wiki-link').forEach(a => {
    // 内联 onclick 不会被序列化进文档，重开后必须按 data-* 重新绑一次
    const t = a.dataset.bid ? { type: 'block', id: a.dataset.bid }
      : a.dataset.doc ? { type: 'doc', id: a.dataset.doc }
        : a.dataset.anchor ? { type: 'anchor', text: a.dataset.anchor } : null;
    if (t) bindWikiJump(a, t);
    if (a.dataset.doc) {
      const ok = !!getDoc(a.dataset.doc) && !getDoc(a.dataset.doc).deleted;
      a.classList.toggle('broken', !ok);
      a.title = ok ? '跳转到「' + (getDoc(a.dataset.doc).title || '无标题文档') + '」' : '目标文档已删除';
    } else if (a.dataset.bid) {
      const ok = !!document.querySelector('#editor [data-bid="' + (window.CSS && CSS.escape ? CSS.escape(a.dataset.bid) : a.dataset.bid) + '"]');
      a.classList.toggle('broken', !ok);
      a.title = ok ? '跳到该区块' : '目标区块已不存在';
    } else if (a.dataset.anchor) {
      const ok = docHeadings().some(h => h.text === a.dataset.anchor);
      a.classList.toggle('broken', !ok);
      a.title = ok ? '跳到「' + a.dataset.anchor + '」' : '目标标题已不存在';
    }
  });
  if (typeof renderBacklinks === 'function') { try { renderBacklinks(); } catch (e) { } }
}

function jumpToAnchor(text) {
  const hit = $$('#editor h1,#editor h2,#editor h3,#editor h4,#editor h5,#editor h6')
    .find(h => (h.textContent || '').trim() === text);
  if (!hit) return false;
  hit.scrollIntoView({ behavior: 'smooth', block: 'start' });
  hit.classList.add('anchor-flash');
  setTimeout(() => hit.classList.remove('anchor-flash'), 1200);
  return true;
}

/* 内部链接直接把跳转绑在元素自身上：WKWebView 里 contenteditable 内的 <a>
   经常不把 click 冒泡出来，事件委托会失效；内联处理器最可靠。 */
function bindWikiJump(el, target) {
  if (target) el._jumpTarget = target;
  if (el._jumpBound) return el;
  el._jumpBound = true;
  el.contentEditable = 'false';
  const go = e => {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if (Date.now() - wikiJumpAt < 250) return;
    wikiJumpAt = Date.now();
    const t = el._jumpTarget;
    if (!t) return;
    if (t.type === 'doc') {
      const d = getDoc(t.id);
      if (d && !d.deleted) { flushEditor(); openDoc(d.id); }
      else toast('目标文档已删除');
    } else if (t.type === 'block') {
      if (!jumpToBlock(t.id)) toast('目标区块已不存在');
    } else if (t.type === 'anchor') {
      if (!jumpToAnchor(t.text)) toast('目标标题已不存在');
    }
  };
  el.onclick = go;
  el.onmousedown = go;
  return el;
}
let wikiJumpAt = 0;
function handleWikiClick(e) {
  const a = e.target.closest && e.target.closest('.wiki-link');
  if (!a) return false;
  e.preventDefault();
  e.stopPropagation();
  if (Date.now() - wikiJumpAt < 350) return true;   // mouseup 兜底已经跳过了
  wikiJumpAt = Date.now();
  if (a.dataset.doc) {
    const d = getDoc(a.dataset.doc);
    if (!d || d.deleted) { toast('目标文档已删除'); return true; }
    flushEditor();
    openDoc(d.id);
  } else if (a.dataset.bid) {
    if (!jumpToBlock(a.dataset.bid)) toast('目标区块已不存在');
  } else if (a.dataset.anchor) {
    if (!jumpToAnchor(a.dataset.anchor)) toast('目标标题已不存在');
  }
  return true;
}

/* =========================================================
   提示块 / 图片
   ========================================================= */
/* 预置表情全表：按类别分组，高亮块与正文插入的图标共用这一套
   用 \p{Extended_Pictographic} 拆分，保证 ☀️ / ✌️ / ❤️ 这类带变体选择符的表情不被拆坏 */
const splitEmoji = str => str.match(/(?:[0-9#*]\uFE0F?\u20E3)|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\u20E3|\uFE0E)*/gu) || [];
const EMOJI_GROUPS = [
  { name: '常用推荐', list: splitEmoji('😀😊😄😍🥰😎😇😅😂😭😴🥳😱😳🤔🤓🤗🙏👏🙌👍👌✌️🤞🤙👉💪❤️🌹🎉✨🔥⭐💡📌✅❌🚀🎯📝📚🔍📢❓❗🔔🧩🛠️🏷️📅🔗💼🎨🌱☀️🌈☕💯👀💬📎📊🧠') },
  { name: '笑脸与情绪', list: splitEmoji('😀😃😄😁😆😅🤣😂🙂🙃😉😊😇🥰😍🤩😘😗😚😙😋😛😜🤪😝🤑🤗🤭🤫🤔🤐🤨😐😑😶😏😒🙄😬🤥😌😔😪🤤😴😷🤒🤕🤢🤮🤧🥵🥶🥴😵🤯🤠🥳😎🤓🧐😕😟🙁😮😯😲😳🥺😦😧😨😰😥😢😭😱😖😣😞😓😩😫🥱😤😡😠🤬😈👿💀💩🤡👹👺👻👽👾🤖😺😸😹😻😼😽🙀😿😾') },
  { name: '手势与身体', list: splitEmoji('👋🤚🖐️✋🖖👌🤌🤏✌️🤞🤟🤘🤙👈👉👆🖕👇☝️👍👎✊👊🤛🤜👏🙌👐🤲🤝🙏✍️💅🤳💪🦾🦵🦶👂🦻👃🧠🫀🫁🦷🦴👀👁️👅👄') },
  { name: '人物与角色', list: splitEmoji('👶🧒👦👧🧑👱👨🧔👩🧓👴👵🙍🙎🙅🙆💁🙋🧏🙇🤦🤷👮🕵️💂👷🤴👸👳👲🧕🤵👰🤰🤱👼🎅🤶🦸🦹🧙🧚🧛🧜🧝🧞🧟💆💇🚶🧍🧎🏃💃🕺👯🧖🧗🤺🏇⛷️🏂🏌️🏄🚣🏊⛹️🏋️🚴🚵🤸🤼🤽🤾🤹') },
  { name: '动物与自然', list: splitEmoji('🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐽🐸🐵🙈🙉🙊🐒🐔🐧🐦🐤🐣🐥🦆🦅🦉🦇🐺🐗🐴🦄🐝🪱🐛🦋🐌🐞🐜🪰🪱🦗🕷️🕸️🦂🐢🐍🦎🦖🦕🐙🦑🦐🦞🦀🐡🐠🐟🐬🐳🐋🦈🐊🐅🐆🦓🦍🦧🐘🦛🦏🐪🐫🦒🦘🐃🐂🐄🐎🐖🐏🐑🦙🐐🦌🐕🐩🦮🐈🪶🐓🦃🦚🦜🦢🦩🕊️🐇🦝🦨🦡🦦🦥🐁🐀🐿️🦔🌵🎄🌲🌳🌴🌱🌿☘️🍀🎍🎋🍃🍂🍁🍄🐚🌾💐🌷🌹🥀🌺🌸🌼🌻🌞🌝🌛🌜🌚🌕🌖🌗🌘🌑🌒🌓🌔🌙🌎🌍🌏🪐💫⭐🌟✨⚡☄️💥🔥🌪️🌈☀️🌤️⛅🌥️☁️🌦️🌧️⛈️🌩️🌨️❄️☃️⛄🌬️💨💧💦☔☂️🌊🌫️') },
  { name: '食物与饮品', list: splitEmoji('🍏🍎🍐🍊🍋🍌🍉🍇🍓🫐🍈🍒🍑🥭🍍🥥🥝🍅🍆🥑🥦🥬🥒🌶️🫑🌽🥕🫒🧄🧅🥔🍠🥐🥯🍞🥖🥨🧀🥚🍳🧈🥞🧇🥓🥩🍗🍖🦴🌭🍔🍟🍕🫓🥪🥙🧆🌮🌯🫔🥗🥘🫕🥫🍝🍜🍲🍛🍣🍱🥟🍤🍙🍚🍘🍥🥠🥮🍢🍡🍧🍨🍦🥧🧁🍰🎂🍮🍭🍬🍫🍿🍩🍪🌰🥜🍯🥛🍼🫖☕🍵🧃🥤🧋🍶🍺🍻🥂🍷🥃🍸🍹🧉🍾🧊🥄🍴🍽️🥣🥡🥢🧂') },
  { name: '活动与运动', list: splitEmoji('⚽🏀🏈⚾🥎🎾🏐🏉🥏🎱🪀🏓🏸🏒🏑🥍🏏🪃🥅⛳🪁🏹🎣🤿🥊🥋🎽🛹🛼🛷⛸️🥌🎿⛷️🏂🪂🏋️🤼🤸⛹️🤺🤾🏌️🏇🧘🏄🏊🤽🚣🧗🚵🚴🏆🥇🥈🥉🏅🎖️🏵️🎗️🎫🎟️🎪🤹🎭🩰🎨🎬🎤🎧🎼🎹🥁🪘🎷🎺🪗🎸🪕🎻🎲♟️🎯🎳🎮🎰🧩') },
  { name: '旅行与地点', list: splitEmoji('🚗🚕🚙🚌🚎🏎️🚓🚑🚒🚐🛻🚚🚛🚜🦯🦽🦼🛴🚲🛵🏍️🛺🚨🚔🚍🚘🚖🚡🚠🚟🚃🚋🚞🚝🚄🚅🚈🚂🚆🚇🚊🚉✈️🛫🛬🛩️💺🛰️🚀🛸🚁🛶⛵🚤🛥️🛳️⛴️🚢⚓🪝⛽🚧🚦🚥🚏🗺️🗿🗽🗼🏰🏯🏟️🎡🎢🎠⛲⛱️🏖️🏝️🏜️🌋⛰️🏔️🗻🏕️⛺🛖🏠🏡🏘️🏚️🏗️🏭🏢🏬🏣🏤🏥🏦🏨🏪🏫🏩💒🏛️⛪🕌🕍🛕🕋⛩️🛤️🛣️🗾🎑🏞️🌅🌄🌠🎇🎆🌇🌆🏙️🌃🌌🌉🌁') },
  { name: '物品与工具', list: splitEmoji('⌚📱📲💻⌨️🖥️🖨️🖱️🖲️🕹️🗜️💽💾💿📀📼📷📸📹🎥📽️🎞️📞☎️📟📠📺📻🎙️🎚️🎛️🧭⏱️⏲️⏰🕰️⌛⏳📡🔋🔌💡🔦🕯️🪔🧯🛢️💸💵💴💶💷🪙💰💳💎⚖️🪜🧰🪛🔧🔨⚒️🛠️⛏️🪚🔩⚙️🪤🧱⛓️🧲🔫💣🧨🪓🔪🗡️⚔️🛡️🚬⚰️🪦⚱️🏺🔮📿🧿💈⚗️🔭🔬🕳️🩹🩺💊💉🩸🧬🦠🧫🧪🌡️🧹🪠🧺🧻🚽🚰🚿🛁🛀🧼🪥🪒🧽🪣🧴🛎️🔑🗝️🚪🪑🛋️🛏️🛌🧸🪆🖼️🪞🪟🛍️🛒🎁🎈🎏🎀🪄🪅🎊🎉🎎🏮🎐🧧✉️📩📨📧💌📥📤📦🏷️🪧📪📫📬📭📮📯📜📃📄📑🧾📊📈📉🗒️🗓️📆📅🗑️📇🗃️🗳️🗄️📋📁📂🗂️🗞️📰📓📔📒📕📗📘📙📚📖🔖🧷🔗📎🖇️📐📏🧮📌📍✂️🖊️🖋️✒️🖌️🖍️📝✏️🔍🔎🔏🔐🔒🔓') },
  { name: '符号与标记', list: splitEmoji('❤️🧡💛💚💙💜🖤🤍🤎💔❣️💕💞💓💗💖💘💝💟☮️✝️☪️🕉️☸️✡️🔯🕎☯️☦️🛐⛎♈♉♊♋♌♍♎♏♐♑♒♓🆔⚛️🉑☢️☣️📴📳🈶🈚🈸🈺🈷️✴️🆚💮🉐㊙️㊗️🈴🈵🈹🈲🅰️🅱️🆎🆑🅾️🆘❌⭕🛑⛔📛🚫💯💢♨️🚷🚯🚳🚱🔞📵🚭❗❕❓❔‼️⁉️🔅🔆〽️⚠️🚸🔱⚜️🔰♻️✅🈯💹❇️✳️❎🌐💠Ⓜ️🌀💤🏧🚾♿🅿️🛗🈳🈂️🛂🛃🛄🛅🚹🚺🚼🚻🚮🎦📶🈁🔣ℹ️🔤🔡🔠🆖🆗🆙🆒🆕🆓0️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣9️⃣🔟🔢#️⃣*️⃣⏏️▶️⏸️⏯️⏹️⏺️⏭️⏮️⏩⏪⏫⏬◀️🔼🔽➡️⬅️⬆️⬇️↗️↘️↙️↖️↕️↔️↩️↪️⤴️⤵️🔀🔁🔂🔄🔃🎵🎶➕➖➗✖️🟰♾️💲💱™️©️®️👁️‍🗨️🔚🔙🔛🔝🔜〰️➰➿✔️☑️🔘🔴🟠🟡🟢🔵🟣⚫⚪🟤🔺🔻🔸🔹🔶🔷🔳🔲▪️▫️◾◽◼️◻️🟥🟧🟨🟩🟦🟪⬛⬜🟫🔈🔇🔉🔊🔕📣📢💬💭🗯️♠️♣️♥️♦️🃏🎴🀄') },
  { name: '旗帜', list: splitEmoji('🏳️🏴🏴‍☠️🏁🚩🏳️‍🌈🏳️‍⚧️🇨🇳🇭🇰🇲🇴🇹🇼🇺🇸🇬🇧🇯🇵🇰🇷🇸🇬🇩🇪🇫🇷🇮🇹🇪🇸🇷🇺🇨🇦🇦🇺🇳🇿🇧🇷🇮🇳🇹🇭🇻🇳🇲🇾') }
];
const CALLOUT_EMOJI = EMOJI_GROUPS[0].list;
const CALLOUT_PRESET = [
  { sym: 'b-callout', name: '提示' }, { sym: 'b-todo', name: '待办' },
  { sym: 'b-quote', name: '引用' }, { sym: 'b-link', name: '链接' },
  { sym: 'b-mindmap', name: '导图' }, { sym: 'b-calendar', name: '日期' },
  { sym: 'b-tag', name: '标签' }, { sym: 'b-attachment', name: '附件' }
];
/* ---------------- 外部图标库：Iconify / iconfont（统一缓存 + SVG 清洗 + 渲染） ---------------- */
const EXT_ICON_CACHE_KEY = 'ym_ext_icons_v1';
let EXT_ICON_CACHE = (() => {
  try { const o = JSON.parse(localStorage.getItem(EXT_ICON_CACHE_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
})();
function saveExtIconCache() {
  try {
    const keys = Object.keys(EXT_ICON_CACHE);
    if (keys.length > 300) {
      keys.sort((a, b) => (EXT_ICON_CACHE[a].ts || 0) - (EXT_ICON_CACHE[b].ts || 0))
        .slice(0, keys.length - 300).forEach(k => { delete EXT_ICON_CACHE[k]; });
    }
    localStorage.setItem(EXT_ICON_CACHE_KEY, JSON.stringify(EXT_ICON_CACHE));
  } catch (e) { }
}
function isExtIconId(v) { return /^(iconify|iconfont):/i.test(String(v || '')); }
function normalizeExtIconSvg(svg, id) {
  try {
    const doc = new DOMParser().parseFromString(String(svg || ''), 'image/svg+xml');
    const root = doc && doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg' || (doc.querySelector && doc.querySelector('parsererror'))) return '';
    root.querySelectorAll('script,foreignObject,iframe,object,embed,style').forEach(n => n.remove());
    root.querySelectorAll('*').forEach(el => {
      Array.from(el.attributes).forEach(a => {
        const n = a.name.toLowerCase();
        if (n.startsWith('on')) el.removeAttribute(a.name);
        else if ((n === 'href' || n === 'xlink:href') && /^\s*javascript:/i.test(a.value || '')) el.removeAttribute(a.name);
        else if (n === 'style' && /url\s*\(|expression\s*\(/i.test(a.value || '')) el.removeAttribute(a.name);
      });
    });
    root.removeAttribute('width'); root.removeAttribute('height');
    root.removeAttribute('class'); root.removeAttribute('style'); root.removeAttribute('id');
    root.setAttribute('class', 'xsvg');
    if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    if (String(id || '').indexOf('iconfont:') === 0) {
      // iconfont 单色图标统一跟随文字颜色（否则深色固定色在暗色主题下不可见）
      root.setAttribute('fill', 'currentColor');
      root.querySelectorAll('[fill]').forEach(el => {
        const f = el.getAttribute('fill') || '';
        if (f && !/^(none|currentColor|transparent)$/i.test(f)) el.setAttribute('fill', 'currentColor');
      });
    }
    return root.outerHTML;
  } catch (e) { return ''; }
}
function rememberExtIcon(id, svg, name) {
  const clean = normalizeExtIconSvg(svg, id);
  if (!clean) return '';
  EXT_ICON_CACHE[id] = { svg: clean, name: name || '', ts: Date.now() };
  saveExtIconCache();
  return clean;
}
function getExtIconSvg(id) { const c = EXT_ICON_CACHE[id]; return c && c.svg ? c.svg : ''; }
function extIconHTML(id, svgFallback) {
  let svg = getExtIconSvg(id);
  if (!svg && svgFallback) svg = normalizeExtIconSvg(svgFallback, id);
  if (svg) return '<span class="x-ico" data-xico="' + esc(id) + '">' + svg + '</span>';
  return '<span class="x-ico x-ico-miss" data-xico="' + esc(id) + '">✦</span>';
}
function calloutIconHTML(val, svgFallback) {
  if (!val) return '💡';
  const v = String(val);
  if (v.indexOf('b-') === 0) {
    return '<svg class="ci-svg" viewBox="0 0 24 24"><use href="#' + esc(v) + '"/></svg>';
  }
  if (isExtIconId(v)) return extIconHTML(v, svgFallback);
  return esc(v);
}
function setInlineIconChip(el, v, svg) {
  const val = String(v || '');
  if (!el || !val) return;
  if (isExtIconId(val)) {
    let clean = svg ? rememberExtIcon(val, svg) : getExtIconSvg(val);
    el.dataset.extIcon = val;
    if (clean) el.innerHTML = clean; else el.textContent = '✦';
  } else if (val.indexOf('b-') === 0) {
    el.dataset.extIcon = 'preset:' + val;
    el.innerHTML = '<svg class="xsvg" viewBox="0 0 24 24"><use href="#' + esc(val) + '"/></svg>';
  } else {
    el.dataset.extIcon = 'emoji:' + val;
    el.textContent = val;
  }
  el.title = '点击更换图标';
}
function initInlineIconChip(el) {
  if (!el || el._bound) return;
  el._bound = true;
  el.title = '点击更换图标';
  el.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
  el.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    openIconPicker({ kind: 'inline', target: el, current: el.dataset.extIcon || '' });
  });
}
function initInlineIcons(root) { $$('.cc-icon-chip', root || editor()).forEach(initInlineIconChip); }
async function searchIconLibrary(source, query, page) {
  if (!inTauriShell()) throw new Error('在线图标搜索需要在桌面版中使用');
  const res = await tauriInvoke('icon_search', { source, query: query || '', page: page || 1, pageSize: 48 });
  if (!res || !Array.isArray(res.items)) throw new Error('图标库返回数据异常');
  return res;
}
function openCalloutIconPicker(el) { openIconPicker({ kind: 'callout', target: el }); }

function openIconPicker(opts) {
  opts = opts || {};
  const kind = opts.kind === 'inline' ? 'inline' : 'callout';
  let target = opts.target || null;
  if (kind === 'callout' && (!target || !target.classList.contains('callout'))) return;
  if (kind === 'inline' && !target && !opts.createAtCaret) return;
  const curRaw = kind === 'inline'
    ? (target && target.dataset.extIcon || '')
    : (target && (target.dataset.emoji || ($('.c-emoji', target) || {}).textContent) || '💡');
  const cur = opts.current || curRaw;
  const curMatch = v => cur === v || cur === 'emoji:' + v || cur === 'preset:' + v;
  let tab = opts.tab || (cur.indexOf('iconfont:') === 0 ? 'iconfont' : (cur.indexOf('iconify:') === 0 ? 'iconify' : (kind === 'inline' ? 'iconify' : 'recommend')));
  if (['recommend', 'emoji', 'icon', 'iconify', 'iconfont'].indexOf(tab) < 0) tab = 'recommend';
  let query = '';
  let savedRange = null;
  if (kind === 'inline' && !target) {
    const sel = getSelection();
    if (sel && sel.rangeCount && isInEditor(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
  }
  const remote = {
    iconify: { q: null, items: [], page: 1, hasMore: false, loading: false, error: '' },
    iconfont: { q: null, items: [], page: 1, hasMore: false, loading: false, error: '' }
  };
  const seq = { iconify: 0, iconfont: 0 };
  const itemMap = new Map();
  let modalBox = null, searchTimer = null;

  const cacheItem = it => {
    if (!it || !it.id || !it.svg) return null;
    const id = String(it.id);
    let clean = '';
    if (isExtIconId(id) && getExtIconSvg(id)) clean = getExtIconSvg(id);
    else clean = rememberExtIcon(id, it.svg, it.name);
    if (!clean) return null;
    const item = {
      id, svg: clean,
      name: String(it.name || id.split(':').slice(-1)[0]),
      source: it.source || (id.indexOf('iconfont:') === 0 ? 'iconfont' : 'iconify')
    };
    itemMap.set(id, item);
    return item;
  };
  const localCells = list => list.map(p => {
    const v = typeof p === 'string' ? p : p.sym;
    const inner = typeof p === 'string' ? esc(p) : '<svg viewBox="0 0 24 24"><use href="#' + p.sym + '"/></svg>';
    return '<button type="button" data-ico="' + esc(v) + '" title="' + esc(typeof p === 'string' ? '' : p.name) + '" class="' + (curMatch(v) ? 'on' : '') + '">' + inner + '</button>';
  }).join('');
  const onlineHint = () => {
    const q = query.trim();
    if (!q) return '';
    return '<div class="cip-hint">本地没有合适结果？<button type="button" data-go-tab="iconify">在 Iconify 搜索「' + esc(q) + '」</button><button type="button" data-go-tab="iconfont">在 iconfont 搜索</button></div>';
  };
  const localTabBody = () => {
    const q = query.trim().toLowerCase();
    if (tab === 'icon') {
      const list = CALLOUT_PRESET.filter(p => !q || p.name.toLowerCase().includes(q) || p.sym.toLowerCase().includes(q));
      return '<div class="cip-label">预置图标<span class="cip-gcount">' + list.length + '</span></div>' +
        (list.length ? '<div class="cip-grid">' + localCells(list) + '</div>' : '<div class="cip-remote-msg">预置图标里没有匹配项</div>') + onlineHint();
    }
    if (tab === 'recommend') {
      if (!q) return '<div class="cip-label">常用推荐</div><div class="cip-grid">' + localCells(CALLOUT_EMOJI) + '</div>';
      return '<div class="cip-remote-msg">输入关键词可在 Iconify / iconfont 中搜索图标</div>' + onlineHint();
    }
    const groups = EMOJI_GROUPS.map(g => ({
      name: g.name,
      list: !q ? g.list : (g.name.toLowerCase().includes(q) ? g.list : [])
    })).filter(g => g.list.length);
    return groups.length
      ? groups.map(g => '<div class="cip-group"><div class="cip-glabel">' + esc(g.name) + '<span class="cip-gcount">' + g.list.length + '</span></div><div class="cip-grid">' + localCells(g.list) + '</div></div>').join('') + (q ? onlineHint() : '')
      : '<div class="cip-remote-msg">表情符号里没有匹配「' + esc(query.trim()) + '」的分组</div>' + onlineHint();
  };
  const remoteTabBody = source => {
    const st = remote[source];
    if (st.loading && !st.items.length) {
      const row = '<div class="cip-skel-row">' + '<i></i>'.repeat(8) + '</div>';
      return '<div class="cip-skel">' + row.repeat(4) + '</div><div class="cip-loading-tip">正在搜索 ' + (source === 'iconify' ? 'Iconify' : 'iconfont') + '…</div>';
    }
    if (st.error && !st.items.length) {
      return '<div class="cip-remote-msg">加载失败：' + esc(st.error) + '<button type="button" class="cip-retry" data-retry="' + source + '">重试</button></div>';
    }
    if (!st.items.length) {
      return '<div class="cip-remote-msg">没有找到相关图标' + (query.trim() ? '「' + esc(query.trim()) + '」' : '') + '，换个关键词试试</div>';
    }
    const label = source === 'iconify'
      ? (query.trim() ? 'Iconify 搜索结果' : 'Iconify 常用图标')
      : (query.trim() ? 'iconfont 搜索结果' : 'iconfont 热门图标');
    return '<div class="cip-label">' + label + '<span class="cip-gcount">' + st.items.length + '</span></div>' +
      '<div class="cip-grid cip-grid-x">' + st.items.map(it => '<button type="button" data-xico="' + esc(it.id) + '" title="' + esc(it.name) + '" class="' + (curMatch(it.id) ? 'on' : '') + '">' + it.svg + '</button>').join('') + '</div>' +
      (st.error ? '<div class="cip-remote-msg small">' + esc(st.error) + '</div>' : '') +
      (st.hasMore ? '<button type="button" class="cip-more" data-more="' + source + '">' + (st.loading ? '加载中…' : '加载更多') + '</button>' : '');
  };
  const updateTabs = () => {
    if (!modalBox) return;
    $$('[data-tab]', modalBox).forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
    const inp = $('#cipSearch', modalBox);
    if (inp) inp.placeholder = (tab === 'iconify' || tab === 'iconfont') ? '搜索图标：如 home、设置、猫、arrow' : '筛选本地图标，或切到 Iconify / iconfont 搜索';
    const clr = $('[data-clear-search]', modalBox);
    if (clr) clr.style.display = query ? 'flex' : 'none';
  };
  const updateBody = () => {
    if (!modalBox) return;
    const body = $('.cip-body', modalBox);
    if (!body) return;
    body.innerHTML = (tab === 'iconify' || tab === 'iconfont') ? remoteTabBody(tab) : localTabBody();
    const clr = $('[data-clear-search]', modalBox);
    if (clr) clr.style.display = query ? 'flex' : 'none';
  };
  const loadRemote = async (source, reset) => {
    const st = remote[source];
    const q = query.trim();
    const page = reset ? 1 : st.page + 1;
    if (reset) { st.q = q; st.items = []; st.page = 1; st.hasMore = false; st.error = ''; }
    const my = ++seq[source];
    st.loading = true;
    updateBody();
    try {
      const res = await searchIconLibrary(source, q, page);
      if (my !== seq[source]) return;
      const items = (res.items || []).map(cacheItem).filter(Boolean);
      if (reset) { st.items = items; st.page = 1; } else { st.items = st.items.concat(items); st.page = page; }
      st.hasMore = !!res.hasMore; st.error = ''; st.q = q;
    } catch (e) {
      if (my !== seq[source]) return;
      st.error = String(e && e.message || e);
      if (reset) { st.items = []; st.hasMore = false; }
    } finally {
      if (my === seq[source]) { st.loading = false; if (modalBox && modalBox.isConnected) updateBody(); }
    }
  };
  const ensureRemote = (source, force) => {
    const st = remote[source];
    const q = query.trim();
    if (force || st.q !== q) loadRemote(source, true);
  };
  const switchTab = next => {
    if (['recommend', 'emoji', 'icon', 'iconify', 'iconfont'].indexOf(next) < 0) return;
    tab = next;
    updateTabs();
    if (tab === 'iconify' || tab === 'iconfont') ensureRemote(tab, false);
    updateBody();
    const body = modalBox && $('.cip-body', modalBox); if (body) body.scrollTop = 0;
  };
  const apply = (value, svg) => {
    const v = value || '';
    if (kind === 'callout') {
      if (!target || !target.classList.contains('callout')) { closeModal(); return; }
      if (v) target.dataset.emoji = v; else delete target.dataset.emoji;
      if (v && isExtIconId(v)) {
        const clean = svg ? rememberExtIcon(v, svg) : getExtIconSvg(v);
        if (clean) target.dataset.emojiSvg = clean; else delete target.dataset.emojiSvg;
      } else delete target.dataset.emojiSvg;
      const em = $('.c-emoji', target);
      if (em) em.innerHTML = calloutIconHTML(v || '💡', target.dataset.emojiSvg || '');
      markDirty(); try { persist(); } catch (e) { }
      closeModal();
      return;
    }
    let chip = target;
    if (!v) {
      if (chip && chip.isConnected) chip.remove();
      markDirty(); try { persist(); } catch (e) { }
      closeModal();
      return;
    }
    if (!chip || !chip.isConnected) {
      chip = document.createElement('span');
      chip.className = 'cc-icon-chip';
      chip.setAttribute('contenteditable', 'false');
      if (savedRange && isInEditor(savedRange.startContainer)) pendingRange = savedRange.cloneRange();
      insertChipAtCaret(chip);
      target = chip;
      initInlineIconChip(chip);
    }
    setInlineIconChip(chip, v, svg || '');
    markDirty(); try { persist(); } catch (e) { }
    closeModal();
  };
  const bodyHTML = () => (tab === 'iconify' || tab === 'iconfont') ? remoteTabBody(tab) : localTabBody();
  const html = `<div class="cip">
    <div class="cip-hd">
      <div class="cip-tabs">
        <button type="button" data-tab="recommend" class="${tab === 'recommend' ? 'on' : ''}">推荐</button>
        <button type="button" data-tab="emoji" class="${tab === 'emoji' ? 'on' : ''}">表情符号</button>
        <button type="button" data-tab="icon" class="${tab === 'icon' ? 'on' : ''}">图标</button>
        <button type="button" data-tab="iconify" class="${tab === 'iconify' ? 'on' : ''}">Iconify</button>
        <button type="button" data-tab="iconfont" class="${tab === 'iconfont' ? 'on' : ''}">iconfont</button>
      </div>
      <button type="button" class="cip-remove" data-remove>移除</button>
    </div>
    <div class="cip-search">
      <svg class="cip-search-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.4"/><path d="M15.5 15.5L20 20"/></svg>
      <input id="cipSearch" type="text" value="" autocomplete="off" spellcheck="false" placeholder="${tab === 'iconify' || tab === 'iconfont' ? '搜索图标：如 home、设置、猫、arrow' : '筛选本地图标，或切到 Iconify / iconfont 搜索'}">
      <button type="button" class="cip-search-clr" data-clear-search title="清空搜索" aria-label="清空搜索" style="display:none">×</button>
    </div>
    <div class="cip-body">${bodyHTML()}</div>
    <div class="cip-ft"><span class="cip-tip">Iconify / iconfont 在线搜索需要联网；点击图标即可使用</span><button type="button" class="cip-close" data-close>取消</button></div>
  </div>`;
  modalBox = openModal(html, b => {
    modalBox = b;
    const inp = $('#cipSearch', b);
    const cipRoot = $('.cip', b);
    cipRoot.addEventListener('click', e => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.tab) { switchTab(t.dataset.tab); return; }
      if (t.dataset.goTab) { switchTab(t.dataset.goTab); return; }
      if (t.hasAttribute('data-remove')) { apply('', ''); return; }
      if (t.hasAttribute('data-close')) { closeModal(); return; }
      if (t.hasAttribute('data-clear-search')) { query = ''; inp.value = ''; updateBody(); if (tab === 'iconify' || tab === 'iconfont') ensureRemote(tab, true); inp.focus(); return; }
      if (t.dataset.retry) { loadRemote(t.dataset.retry, true); return; }
      if (t.dataset.more) {
        const source = t.dataset.more, st = remote[source];
        if (!st.loading && st.hasMore) loadRemote(source, false);
        return;
      }
      if (t.dataset.ico !== undefined) { apply(t.dataset.ico, ''); return; }
      if (t.dataset.xico) {
        const id = t.dataset.xico;
        let item = itemMap.get(id);
        let svg = item ? item.svg : getExtIconSvg(id);
        if (!svg) { const sv = t.querySelector('svg'); if (sv) svg = rememberExtIcon(id, sv.outerHTML, item ? item.name : ''); }
        if (svg) apply(id, svg);
        return;
      }
    });
    if (inp) {
      inp.addEventListener('input', () => {
        query = inp.value || '';
        const clr = $('[data-clear-search]', b); if (clr) clr.style.display = query ? 'flex' : 'none';
        if (tab !== 'iconify' && tab !== 'iconfont') { updateBody(); return; }
        updateBody();
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { if (modalBox && modalBox.isConnected) ensureRemote(tab, true); }, 320);
      });
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (tab === 'iconify' || tab === 'iconfont') { clearTimeout(searchTimer); ensureRemote(tab, true); }
        } else if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
      });
      setTimeout(() => { try { inp.focus(); } catch (e) { } }, 60);
    }
    if (tab === 'iconify' || tab === 'iconfont') ensureRemote(tab, true);
  }, { cls: 'cip-modal' });
  return modalBox;
}
function initCallout(el) {
  const emoji = $('.c-emoji', el);
  if (!emoji) return;
  if (el.dataset.emoji) emoji.innerHTML = calloutIconHTML(el.dataset.emoji, el.dataset.emojiSvg || '');
  if (emoji._bound) return;
  emoji._bound = true;
  emoji.title = '切换图标';
  emoji.onclick = e => { e.stopPropagation(); openCalloutIconPicker(el); };
}

/* =========================================================
   本地「AI 助手」——纯规则，不联网
   ========================================================= */
function openAIHelper() {
  const sel = getSelection().toString();
  const box = openModal(`
    <h3>写作助手 <span style="font-size:11px;color:var(--brand-dark);background:var(--brand-soft);padding:2px 6px;border-radius:4px;vertical-align:middle">本地规则</span></h3>
    <p>不联网、不调用模型：把选中的文本按行拆分，转成表格或代码块。</p>
    <textarea id="aiText" style="width:100%;height:130px;border:1px solid var(--line);border-radius:6px;padding:8px 10px;font-size:13px;font-family:var(--font);outline:none;resize:vertical;background:var(--bg);color:var(--text);margin-bottom:14px" placeholder="粘贴或输入文本，例如：&#10;名称,状态,负责人&#10;登录页,进行中,小王">${esc(sel)}</textarea>
    <div class="modal-acts" style="justify-content:flex-start;gap:8px;flex-wrap:wrap">
      <button class="mbtn" data-ai="table">转成表格</button>
      <button class="mbtn" data-ai="code">转成代码块</button>
      <span style="flex:1"></span>
      <button class="mbtn" data-cancel>取消</button>
    </div>`, b => {
    const ta = $('#aiText', b);
    setTimeout(() => ta.focus(), 30);
    $('[data-cancel]', b).onclick = closeModal;
    $$('[data-ai]', b).forEach(btn => btn.onclick = () => {
      const text = ta.value.trim();
      if (!text) { toast('先输入一些文本'); return; }
      closeModal();
      aiTransform(btn.dataset.ai, text);
    });
  });
}
function aiTransform(kind, text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (kind === 'table') {
    const rows = lines.map(l => l.split(/\t|,|，|\||\s{2,}/).map(s => s.trim()));
    const cols = Math.max(...rows.map(r => r.length));
    rows.forEach(r => { while (r.length < cols) r.push(''); });
    const el = blockTable(rows.length, cols, rows);
    insertBlock(el);
    toast('已转成表格');
  } else if (kind === 'code') {
    const el = blockCode('text', text);
    insertBlock(el);
    toast('已转成代码块');
  }
}

/* =========================================================
   笔记内查找（⌘F / 顶栏「查找」）
   ========================================================= */
const noteFindState = { q: '', ranges: [], idx: -1 };
function openNoteFind() {
  const box = $('#docFind');
  if (!box) return;
  box.hidden = false;
  box.classList.remove('closing');
  // fixed 定位：贴着编辑区右上角（窗口缩放/正文滚动都不影响）
  const wrap0 = $('#docWrap');
  if (wrap0) {
    const r0 = wrap0.getBoundingClientRect();
    box.style.top = Math.round(r0.top + 10) + 'px';
    box.style.right = Math.max(16, Math.round(window.innerWidth - r0.right + 22)) + 'px';
  }
  const inp = $('#docFindInput');
  if (inp) {
    inp.focus();
    inp.select();
    noteFindRun(inp.value);
  }
}
function closeNoteFind() {
  const box = $('#docFind');
  if (box && !box.hidden) {
    box.classList.add('closing');
    setTimeout(() => { box.hidden = true; box.classList.remove('closing'); }, 140);
  }
  noteFindState.q = ''; noteFindState.ranges = []; noteFindState.idx = -1;
  try {
    if (window.CSS && CSS.highlights) {
      CSS.highlights.delete('note-find');
      CSS.highlights.delete('note-find-cur');
    }
  } catch (e) { }
  try { editor().focus(); } catch (e) { }
}
function noteFindPaint(scroll) {
  const { ranges, idx } = noteFindState;
  try {
    if (window.CSS && CSS.highlights && typeof Highlight === 'function') {
      if (ranges.length) CSS.highlights.set('note-find', new Highlight(...ranges));
      else CSS.highlights.delete('note-find');
      if (idx >= 0 && ranges[idx]) CSS.highlights.set('note-find-cur', new Highlight(ranges[idx]));
      else CSS.highlights.delete('note-find-cur');
    }
  } catch (e) { }
  const cnt = $('#docFindCount');
  if (cnt) cnt.textContent = ranges.length ? (idx + 1) + '/' + ranges.length : '0/0';
  if (scroll && idx >= 0 && ranges[idx]) {
    const wrap = $('#docWrap');
    const range = ranges[idx];
    let rect = null;
    try { rect = range.getBoundingClientRect(); } catch (e) { }
    if (!rect || (!rect.width && !rect.height)) {
      const node = range.startContainer;
      const host = node.nodeType === 3 ? node.parentElement : node;
      const blk = host && host.closest ? (host.closest('#editor > *') || host) : null;
      if (blk) rect = blk.getBoundingClientRect();
    }
    if (wrap && rect && (rect.width || rect.height)) {
      const wr = wrap.getBoundingClientRect();
      const top = rect.top, bottom = rect.bottom || (rect.top + rect.height);
      if (top < wr.top + 96 || bottom > wr.bottom - 96) {
        wrap.scrollTo({ top: wrap.scrollTop + (top - wr.top) - wr.height / 2 + (bottom - top) / 2, behavior: 'smooth' });
      }
    }
  }
}
function noteFindRun(q) {
  noteFindState.q = String(q || '');
  noteFindState.ranges = [];
  noteFindState.idx = -1;
  const needle = noteFindState.q.trim().toLowerCase();
  const ed = editor();
  if (!needle || !ed) { noteFindPaint(false); return; }
  const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (!n.nodeValue || n.nodeValue.toLowerCase().indexOf(needle) < 0) return NodeFilter.FILTER_REJECT;
      const p = n.parentElement;
      if (!p || p.closest('.hfold')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let node;
  while ((node = walker.nextNode())) {
    const text = node.nodeValue.toLowerCase();
    let from = 0;
    for (;;) {
      const at = text.indexOf(needle, from);
      if (at < 0) break;
      const r = document.createRange();
      try { r.setStart(node, at); r.setEnd(node, at + needle.length); } catch (e) { break; }
      noteFindState.ranges.push(r);
      from = at + needle.length;
    }
  }
  if (noteFindState.ranges.length) noteFindState.idx = 0;
  noteFindPaint(true);
}
function noteFindStep(delta) {
  const n = noteFindState.ranges.length;
  if (!n) return;
  noteFindState.idx = (noteFindState.idx + delta + n) % n;
  noteFindPaint(true);
}
/* 光标所在标题加 caret-here（只在这行显示折叠三角，避免 :focus 残留常显） */
let caretHereBlk = null;
function syncHeadingCaret() {
  let node = null;
  try {
    const sel = getSelection();
    node = sel && sel.anchorNode ? sel.anchorNode : null;
    if (node && node.nodeType === 3) node = node.parentNode;
  } catch (e) { }
  const head = node && node.closest ? node.closest('#editor h1,#editor h2,#editor h3,#editor h4,#editor h5,#editor h6') : null;
  if (head === caretHereBlk) return;
  if (caretHereBlk) caretHereBlk.classList.remove('caret-here');
  caretHereBlk = head || null;
  if (caretHereBlk) caretHereBlk.classList.add('caret-here');
}
function initNoteFind() {
  const inp = $('#docFindInput');
  if (inp) {
    inp.oninput = () => noteFindRun(inp.value);
    inp.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); noteFindStep(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { e.preventDefault(); closeNoteFind(); }
    };
  }
  const prev = $('#docFindPrev'), next = $('#docFindNext'), close = $('#docFindClose'), btn = $('#btnFind');
  if (prev) prev.onclick = () => noteFindStep(-1);
  if (next) next.onclick = () => noteFindStep(1);
  if (close) close.onclick = closeNoteFind;
  if (btn) btn.onclick = openNoteFind;
  if (noteFindBound) return;
  noteFindBound = true;
  let caretRaf = 0;
  document.addEventListener('selectionchange', () => {
    if (caretRaf) return;
    caretRaf = requestAnimationFrame(() => { caretRaf = 0; try { syncHeadingCaret(); } catch (e) { } });
  });
  document.addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 'f') {
      if (state.view === 'contacts' || state.view === 'schedule' || state.view === 'notes' || state.view === 'todo' || state.view === 'projects') return;
      if ($('#modalMask.show')) return;
      e.preventDefault();
      const box = $('#docFind');
      if (box && box.hidden) openNoteFind();
      else if (box) { $('#docFindInput').focus(); $('#docFindInput').select(); }
      return;
    }
    if (e.key === 'Escape' && $('#docFind') && !$('#docFind').hidden) {
      if (document.activeElement === $('#docFindInput')) {
        e.preventDefault();
        closeNoteFind();
      }
    }
  }, true);
}
let noteFindBound = false;

/* =========================================================
   块初始化
   ========================================================= */
function initBlock(el) {
  if (!el || el.nodeType !== 1) return;
  if (el._inited) return;
  el._inited = true;
  // 新增标题（斜杠 / 块菜单 / 快捷输入）当场挂上展开收起按钮，不必切换文档后才出现
  if (/^H[1-6]$/.test(el.tagName)) initHeadingFold(el);
  if (el.matches('.code-blk')) initCode(el);
  else if (el.matches('.table-blk')) initTable(el);
  else if (el.matches('.cv-blk')) initCanvas(el);
  else if (el.matches('.mm-blk')) initMindmap(el);
  else if (el.matches('.fc-blk')) initFlow(el);
  else if (el.matches('.wb-blk')) initWhiteboard(el);
  else if (el.matches('.db-blk')) initDB(el);
  else if (el.matches('.col-blk')) initColumns(el);
  else if (el.matches('.callout')) initCallout(el);
  else if (el.matches('.img-blk')) initImage(el);
  else if (el.matches('.file-blk')) initFileBlock(el);
  else if (el.matches('.todo-item')) bindTodo(el);
  $$('.code-blk,.table-blk,.mm-blk,.fc-blk,.wb-blk,.db-blk,.col-blk,.callout,.img-blk,.file-blk,.todo-item', el).forEach(initBlock);
  try { normalizeHeadingNumbers(el); } catch (e) { }
}
/* 标题折叠：h1–h6 行 hover 显示展开/收起按钮，收起仅保留标题行 */
function initHeadingFold(root) {
  // 清理错位的折叠按钮：粘贴/历史数据可能把 .hfold 留在正文段落里，看起来像「文本行也能折叠」
  $$('.hfold', root).forEach(b => {
    const p = b.parentElement;
    if (!p || !/^H[1-6]$/.test(p.tagName)) b.remove();
  });
  // 支持 root 自身就是标题（formatBlock 转标题后只传这一个块）
  const heads = [];
  if (root && root.nodeType === 1 && root.matches && root.matches('h1,h2,h3,h4,h5,h6')) heads.push(root);
  if (root && root.querySelectorAll) heads.push(...$$('h1,h2,h3,h4,h5,h6', root));
  heads.forEach(h => {
    normalizeHeadingFontSize(h);
    let exist = h.querySelector(':scope > .hfold');
    if (exist) {
      // 老文档里按钮是插在标题文字后面的：统一挪到最前面，且不与左侧类型手柄重叠
      if (h.firstChild !== exist) h.insertBefore(exist, h.firstChild);
      // 历史文档里的按钮是旧图标（折线箭头），统一换成当前实心三角
      if (!exist.querySelector('svg path[fill="currentColor"]')) exist.innerHTML = ICON.caret;
      exist.setAttribute('contenteditable', 'false');
      exist.setAttribute('data-tip', h.classList.contains('fold-collapsed') ? '展开' : '收起');
      return;
    }
    const btn = document.createElement('button');
    btn.className = 'hfold'; btn.contentEditable = 'false';
    btn.innerHTML = ICON.caret;
    // 自定义 tooltip（比原生 title 更快、样式统一）
    btn.setAttribute('data-tip', h.classList.contains('fold-collapsed') ? '展开' : '收起');
    btn.onmousedown = e => e.preventDefault();
    // 不在这里绑定 onclick：按钮会被序列化进文档，重新加载后事件属性会丢失。
    // 统一走 editor 上的事件委托 handleFoldClick（见 initEditor 绑定）。
    ;
    h.insertBefore(btn, h.firstChild);   // 放在标题最前面，不遮挡左侧浮动手柄
  });
}
/* 标题收起范围：从标题之后开始，直到「下个同级或更高级标题」为止；没有就到文档末尾。
   支持标题在分栏 / 提示块等容器里——本层到末尾后向上冒泡，继续收集外层后续块。 */
function headingFoldScope(h) {
  const level = +h.tagName[1];
  const heads = $$('#editor h1,#editor h2,#editor h3,#editor h4,#editor h5,#editor h6');
  let stop = null;
  for (let i = heads.indexOf(h) + 1; i < heads.length; i++) {
    if (+heads[i].tagName[1] <= level) { stop = heads[i]; break; }
  }
  const out = [];
  let node = h;
  while (node) {
    let sib = node.nextElementSibling;
    while (sib) {
      if (sib === stop) return out;
      // 收起状态下新写的内容带 data-fold-exempt：永远不参与折叠
      if (!sib.hasAttribute('data-fold-exempt')) out.push(sib);
      sib = sib.nextElementSibling;
    }
    const parent = node.parentElement;
    if (!parent || parent === editor() || !editor().contains(parent)) break;
    node = parent;
  }
  return out;
}
/* 光标所在块若落在某个「已收起」标题的折叠范围内，返回该标题 */
function collapsedFoldOwner(blk) {
  if (!blk || !blk.parentElement) return null;
  const heads = $$('#editor h1.fold-collapsed,#editor h2.fold-collapsed,#editor h3.fold-collapsed,' +
    '#editor h4.fold-collapsed,#editor h5.fold-collapsed,#editor h6.fold-collapsed');
  for (const h of heads) {
    if (headingFoldScope(h).includes(blk)) return h;
  }
  return null;
}
/* 收起状态下新增的块要落到折叠区「外面」：否则展开后会变成标题的折叠内容 */
function moveOutOfCollapsedFold(blk) {
  let moved = false;
  for (let i = 0; i < 5; i++) {
    const h = collapsedFoldOwner(blk);
    if (!h) break;
    const scope = headingFoldScope(h);
    const last = scope[scope.length - 1];
    if (!last || last === blk) break;
    last.after(blk);
    blk.setAttribute('data-fold-exempt', '1');   // 之后收/展都不再吞掉它
    moved = true;
  }
  return moved;
}
/* 标题折叠 / 目录折叠 的点击委托（元素会被序列化保存，事件属性不可依赖） */
function handleFoldClick(e) {
  const fold = e.target.closest('.hfold');
  if (fold) {
    e.preventDefault(); e.stopPropagation();
    const h = fold.closest('h1,h2,h3,h4,h5,h6');
    if (!h) return;
    const collapsed = h.classList.toggle('fold-collapsed');
    fold.title = collapsed ? '展开本节' : '收起本节';
    fold.setAttribute('data-tip', collapsed ? '展开' : '收起');
    // 折叠会改变布局：把残留的 hover 状态和光标复位，否则「手型」会一直挂在页面上
    document.body.style.cursor = '';
    $$('.hfold').forEach(x => x.blur && x.blur());
    const hd = $('#blkHandle'); if (hd) hd.classList.remove('show');
    $$('.blk-hover').forEach(x => x.classList.remove('blk-hover'));
    buildOutlineSoon();
    // 收起范围：下一个「同级或更高级」标题之前；没有则一直到文档末尾
    try { h.focus({ preventScroll: true }); } catch (e) { }
  const scope = headingFoldScope(h);
    scope.forEach(el => el.classList.toggle('fold-hidden', collapsed));
    // 收起后如果标题被滚出视口，拉回来，避免「点了没反应」的错觉
    if (collapsed) {
      const r = h.getBoundingClientRect();
      if (r.top < 40 || r.bottom > innerHeight - 40) h.scrollIntoView({ block: 'nearest' });
    }
    markDirty();
    return true;
  }
  const tocHd = e.target.closest('.toc-hd');
  if (tocHd) {
    e.preventDefault(); e.stopPropagation();
    const blk = tocHd.closest('.toc-blk');
    if (blk) blk.classList.toggle('collapsed');
    return true;
  }
  return false;
}
function initAllBlocks(root) {
  try { initInlineIcons(root); } catch (e) { }
  // 表格单元格里的图片统一按 .cell-img 处理（旧文档/外部粘贴的表格图片也能选中、双击看大图）
  $$('.table-blk td img, .table-blk th img', root).forEach(im => im.classList.add('cell-img'));
  // 兼容旧文档：把历史遗留的原生复选框转成待办块
  normalizeTodos(root);
  initHeadingFold(root);
  try { normalizeHeadingNumbers(root); } catch (e) { }
  if (root.matches && root.matches('.code-blk,.table-blk,.mm-blk,.fc-blk,.wb-blk,.db-blk,.col-blk,.callout,.img-blk,.file-blk,.todo-item')) initBlock(root);
  $$('.code-blk,.table-blk,.mm-blk,.fc-blk,.wb-blk,.db-blk,.col-blk,.callout,.img-blk,.file-blk,.todo-item', root).forEach(initBlock);
  $$('.status-badge', root).forEach(b => {
    const s = findStatus(b.dataset.status);
    // 始终按当前枚举重绘：改名或换色后，旧文档里的标签也会跟着更新
    if (s) b.innerHTML = statusHTML(s);
    else if (!b.querySelector('.status-dot')) {
      b.innerHTML = `<span class="status-dot" style="background:${STATUS_COLORS[0]}"></span>${esc(b.textContent || '状态')}`;
    }
  });
  refreshWikiLinks();
  updateEmptyState();
}

/* =========================================================
   导出 Markdown
   ========================================================= */
function inlineMd(node) {
  let s = '';
  node.childNodes.forEach(n => {
    if (n.nodeType === 3) { s += n.nodeValue; return; }
    if (n.nodeType !== 1) return;
    const t = n.tagName;
    if (t === 'STRONG' || t === 'B') s += '**' + inlineMd(n) + '**';
    else if (t === 'EM' || t === 'I') s += '*' + inlineMd(n) + '*';
    else if (t === 'CODE') s += '`' + n.textContent + '`';
    else if (t === 'A') s += `[${inlineMd(n)}](${n.getAttribute('href') || ''})`;
    else if (t === 'BR') s += '  \n';
    else if (t === 'DEL' || t === 'S') s += '~~' + inlineMd(n) + '~~';
    else if (t === 'MARK') s += '==' + inlineMd(n) + '==';
    else if (t === 'IMG') s += `![${n.getAttribute('alt') || ''}](${n.getAttribute('src') || ''})`;
    else if (n.classList.contains('status-badge')) s += '`' + n.textContent.trim() + '`';
    else if (n.classList.contains('cc-date')) s += '[📅 ' + (n.dataset.date || n.textContent.trim()) + ']';
    else if (n.classList.contains('cc-person')) s += '@' + (n.dataset.person || n.textContent.trim());
    else s += inlineMd(n);
  });
  return s;
}
function tableToMd(table) {
  const rows = Array.from(table.rows).map(r => Array.from(r.cells).map(c => (c.innerText || '').replace(/\n/g, ' ').trim()));
  if (!rows.length) return '';
  const cols = Math.max(...rows.map(r => r.length));
  rows.forEach(r => { while (r.length < cols) r.push(''); });
  const head = '| ' + rows[0].join(' | ') + ' |';
  const sep = '| ' + rows[0].map(() => '---').join(' | ') + ' |';
  const body = rows.slice(1).map(r => '| ' + r.join(' | ') + ' |').join('\n');
  return [head, sep, body].filter(Boolean).join('\n');
}
/* 列表转 Markdown：兼容“嵌套 ul 与 li 平级”和“嵌套 ul 在 li 内”两种结构 */
function listToMd(list, depth = 0) {
  const lines = [];
  let idx = 0;
  Array.from(list.children).forEach(child => {
    if (child.tagName === 'UL' || child.tagName === 'OL') {
      lines.push(listToMd(child, depth + 1));
      return;
    }
    if (child.tagName !== 'LI') return;
    idx++;
    const clone = child.cloneNode(true);
    clone.querySelectorAll('ul,ol').forEach(n => n.remove());
    const text = inlineMd(clone).trim();
    lines.push('  '.repeat(depth) + (list.tagName === 'OL' ? idx + '. ' : '- ') + text);
    child.querySelectorAll('ul,ol').forEach(sub => lines.push(listToMd(sub, depth + 1)));
  });
  return lines.filter(Boolean).join('\n');
}
function blockToMd(node) {
  if (node.nodeType === 3) return node.nodeValue.trim();
  if (node.nodeType !== 1) return '';
  const tag = node.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) return '#'.repeat(+tag[1]) + ' ' + inlineMd(node).trim();
  if (tag === 'p') return inlineMd(node).trim();
  if (tag === 'hr') return '---';
  if (node.classList && node.classList.contains('toc-blk')) return '[toc]';
  if (tag === 'blockquote') return inlineMd(node).trim().split('\n').map(l => '> ' + l).join('\n');
  if (tag === 'ul' || tag === 'ol') {
    return listToMd(node, 0);
  }
  if (tag === 'details') {
    const sum = $('summary', node);
    const body = $$('.fold-body > *', node).map(blockToMd).filter(Boolean).join('\n\n');
    return `<details>\n<summary>${sum ? sum.textContent.trim() : '折叠块'}</summary>\n\n${body}\n\n</details>`;
  }
  if (node.classList.contains('todo-item')) {
    const done = node.classList.contains('done');
    const txt = $('.todo-text', node)?.innerText.trim() || '';
    return `- [${done ? 'x' : ' '}] ${txt}`;
  }
  if (node.classList.contains('callout')) {
    const emoji = $('.c-emoji', node)?.textContent || '💡';
    const body = $('.c-body', node)?.innerText.trim() || '';
    return '> ' + emoji + ' ' + body.replace(/\n/g, '\n> ');
  }
  if (node.classList.contains('code-blk')) {
    const lang = node.dataset.lang || '';
    const pre = $('pre', node);
    return '```' + lang + '\n' + (pre?.innerText || pre?.textContent || '') + '\n```';
  }
  if (node.classList.contains('db-blk')) return dbToMarkdown(node);
  if (node.classList.contains('table-blk')) {
    const t = $('table', node);
    return t ? tableToMd(t) : '';
  }
  if (node.classList.contains('img-blk')) {
    const img = $('img', node), cap = $('figcaption', node);
    return `![${cap ? cap.textContent.trim() : ''}](${img ? img.getAttribute('src') : ''})`;
  }
  if (node.classList.contains('file-blk')) {
    const name = $('.f-name', node)?.textContent || '附件';
    return `📎 **附件**：${name}`;
  }
  if (node.classList.contains('mm-blk')) {
    let data;
    try { data = JSON.parse(node.dataset.mm); } catch (e) { return ''; }
    const walk = (n, d) => ['  '.repeat(d) + '- ' + (n.text || '')]
      .concat((n.children || []).flatMap(c => walk(c, d + 1)));
    return ['```mermaid', 'mindmap', walk(data, 1).join('\n'), '```'].join('\n');
  }
  if (node.classList.contains('fc-blk')) {
    let data;
    try { data = JSON.parse(node.dataset.fc); } catch (e) { return ''; }
    const nameOf = id => (data.nodes.find(n => n.id === id) || {}).text || id;
    return ['```mermaid', 'flowchart LR']
      .concat(data.edges.map(e => `  ${nameOf(e.from)} --> ${nameOf(e.to)}`)).join('\n') + '\n```';
  }
  if (node.classList.contains('wb-blk')) {
    let n = 0;
    try { n = (JSON.parse(node.dataset.wb).strokes || []).length; } catch (e) { }
    return `> 🎨 画板（${n} 笔手绘，请在应用内查看）`;
  }
  return inlineMd(node).trim();
}
function docToMarkdown(doc) {
  const tmp = document.createElement('div');
  tmp.innerHTML = doc.content || '';
  const body = Array.from(tmp.children).map(blockToMd).filter(s => s && s.trim()).join('\n\n');
  return `# ${doc.title || '无标题文档'}\n\n${body}\n`;
}
function download(filename, text, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function exportMarkdown() {
  flushEditor();
  const doc = getDoc(activeDocId);
  if (!doc) return;
  download((doc.title || '无标题文档').replace(/[\\/:*?"<>|]/g, '_') + '.md', docToMarkdown(doc));
  toast('已导出 Markdown');
}
function backupAll() {
  flushEditor();
  const payload = { app: 'cloudcat-notes', version: 1, exportedAt: new Date().toISOString(), data: state };
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  download(`云猫笔记-备份-${stamp}.json`, JSON.stringify(payload, null, 2), 'application/json');
  toast('备份已下载');
}
function restoreAll() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.onchange = () => {
    const f = inp.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = async () => {
      try {
        const json = JSON.parse(rd.result);
        const data = json.data || json;
        if (!data || !Array.isArray(data.docs)) throw new Error('bad');
        const ok = await confirmBox({
          title: '从备份恢复',
          desc: `将用备份中的 ${data.docs.length} 篇文档替换当前数据（当前 ${state.docs.length} 篇）。此操作不可撤销，建议先导出一份备份。`,
          ok: '确认恢复'
        });
        if (!ok) return;
        state = migrateKbs(Object.assign(defaultState(), data));
        state.kbScopeAll = false;
        state.kbPage = 'doc';
        activeDocId = null;
        applyAppTheme();
        document.documentElement.dataset.accent = state.settings?.accent || 'green';
        persist();
        renderSidebar();
        const first = docsLive().find(d => d.id === state.active) || docsLive()[0];
        if (first) openDoc(first.id, { force: true });
        else newDoc(null);
        toast('已从备份恢复');
      } catch (e) {
        toast('文件格式不正确，恢复失败');
      }
    };
    rd.readAsText(f);
  };
  inp.click();
}

/* =========================================================
   弹出菜单
   ========================================================= */
function popupMenu(items, anchorEl) {
  $$('.popmenu').forEach(m => m.remove());
  const m = document.createElement('div');
  m.className = 'popmenu';
  m.style.cssText = 'position:fixed;z-index:180;background:var(--bg);border-radius:8px;box-shadow:var(--shadow-lg);padding:5px;min-width:158px';
  items.forEach(it => {
    if (it.divider) {
      const hr = document.createElement('div');
      hr.style.cssText = 'height:1px;background:var(--line-2);margin:4px 2px';
      m.appendChild(hr); return;
    }
    const d = document.createElement('div');
    d.textContent = it.label;
    d.style.cssText = `padding:7px 10px;border-radius:5px;font-size:13px;cursor:pointer;white-space:nowrap;color:${it.danger ? 'var(--danger)' : 'var(--text)'}`;
    d.onmouseenter = () => d.style.background = 'var(--bg-hover)';
    d.onmouseleave = () => d.style.background = 'transparent';
    d.onclick = () => { m.remove(); it.onClick(); };
    m.appendChild(d);
  });
  document.body.appendChild(m);
  const r = anchorEl.getBoundingClientRect();
  m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 12) + 'px';
  m.style.top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 12) + 'px';
  setTimeout(() => {
    const off = e => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } };
    document.addEventListener('mousedown', off);
  }, 0);
}
function docMenu(doc, anchor) {
  popupMenu([
    { label: '重命名', onClick: () => askText({ title: '重命名文档', value: doc.title, ok: '保存' }).then(v => {
        if (v === null) return;
        doc.title = v; if(doc.mode==='mindnote'||doc.mode==='board')syncStudioTitle(doc); persist();
        if (doc.id === activeDocId) $('#docTitle').value = v;
        renderSidebar(); renderCrumbs(); renderMeta();
      }) },
    { label: '移动到…', onClick: () => moveDocDialog(doc) },
    { label: '复制一份', onClick: () => {
        const copy = Object.assign({}, copySource(doc), { id: uid('d'), title: (doc.title || '无标题') + ' 副本', created: Date.now(), updated: Date.now() });
        state.docs.unshift(copy); persist(); renderSidebar(); openDoc(copy.id, { force: true });
        toast('已复制');
      } },
    { label: '导出 Markdown', onClick: () => {
        const prev = activeDocId;
        flushEditor();
        download((doc.title || '无标题').replace(/[\\/:*?"<>|]/g, '_') + '.md', docToMarkdown(doc));
        toast('已导出');
      } },
    { divider: true },
    { label: '删除（移入回收站）', danger: true, onClick: () => deleteDoc(doc.id) }
  ], anchor);
}

/* =========================================================
   帮助
   ========================================================= */
function openHelp() {
  const rows = [
    ['/', '打开插入面板（/rq 日期、/db 数据表、@ 人员）'],
    ['# + 空格', '一级标题（## 二级，最多六级）'],
    ['- + 空格', '无序列表'],
    ['1. + 空格', '有序列表'],
    ['[] + 空格', '待办事项'],
    ['> + 空格', '引用'],
    ['``` + 空格', '代码块'],
    ['⌘/Ctrl + B / I / U', '加粗 / 斜体 / 下划线'],
    ['⌘/Ctrl + K', '插入链接'],
    ['⌘/Ctrl + S', '立即保存'],
    ['⌘/Ctrl + N', '新建文档'],
    ['选中文字', '弹出格式工具条'],
    ['Tab / Shift+Tab', '表格单元格间跳转'],
    ['@', '唤起人员选择器，插入人员控件'],
    ['/rq', '插入日期控件，点一下可改日期'],
    ['点击日期 / 人员控件', '重新选择日期或人员'],
    ['块左侧 ⠿ 手柄', '拖动排序，点击可上移/下移/复制/删除']
  ];
  const rows2 = [
    ['表格右侧 ＋ / 底部 ＋', '快速加一列 / 加一行'],
    ['点击单元格', '弹出工具条：底色、对齐、增删行列'],
    ['单元格内 `[] ` 加空格', '在单元格里插入待办勾选项'],
    ['单元格工具条「⊞ 嵌套表」', '在单元格内再嵌一张小表格'],
    ['表格工具栏「表头色」', '一键给表头换底色'],
    ['列与列之间的竖线', '按住左右拖动，调整列宽'],
    ['点击图片 / 拖右下角圆点', '缩放、对齐、删除图片'],
    ['顶栏「历史」', '查看自动存档的版本，可预览与回滚'],
    ['左下角「设置」', '主题、正文宽度、数据占用与备份'],
    ['笔记「标签」', '右侧面板查看全部标签与文档数量，点击标签筛选；标题下点「＋ 标签」添加'],
    ['数据表列头 ▾', '改字段类型、筛选、排序、插入 / 删除字段']
  ];
  const groups = [rows.slice(0, 8), rows.slice(8), rows2];
  const tbl = g => `<table style="width:100%;border-collapse:collapse;font-size:12.5px">
        ${g.map(r => `<tr>
          <td style="padding:5px 6px;border-bottom:1px solid var(--line-2);color:var(--text-2)">${esc(r[0])}</td>
          <td style="padding:5px 6px;border-bottom:1px solid var(--line-2)">${esc(r[1])}</td></tr>`).join('')}
      </table>`;
  openModal(`
    <h3>快捷键与使用说明</h3>
    <p>${Store.mode === 'tauri' ? '桌面版把笔记保存在本机 SQLite 数据库中。仅配置 OSS 后可将数据库快照上传到指定存储桶。' : '笔记默认保存在浏览器本地存储中。'}打开「设置 → 数据占用」可查看备份选项。外置附件和独立联系人需另行备份。</p>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:0 22px;margin-bottom:6px">
      ${groups.map(tbl).join('')}
    </div>
    <p style="margin-top:14px">当前占用约 ${(JSON.stringify(state).length / 1024).toFixed(0)} KB · ${docsLive().length} 篇文档 · ${(state.revisions || []).length} 个历史版本</p>
    <div class="modal-acts"><button class="mbtn primary" data-close>知道了</button></div>`, b => {
    $('[data-close]', b).onclick = closeModal;
  }, { cls: 'help' });
}

/* =========================================================
   主题
   ========================================================= */
function applyAccent(name) {
  state.settings.accent = name;
  document.documentElement.dataset.accent = name;
  persist();
}
/* ---------------- 主题：浅色 / 墨黑（深色）/ 跟随系统 ---------------- */
let systemThemeBound = false;
const systemPrefersDark = () => !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
function effectiveTheme() {
  const t = state.theme || 'light';
  if (t === 'auto') return systemPrefersDark() ? 'dark' : 'light';
  // 深色主题统一采用「墨黑」色板；兼容旧数据里的 dark
  return (t === 'dark' || t === 'ink') ? 'dark' : 'light';
}
function themeModeLabel() {
  if ((state.theme || 'light') === 'auto') return systemPrefersDark() ? '墨黑（跟随系统）' : '浅色（跟随系统）';
  return effectiveTheme() === 'dark' ? '墨黑' : '浅色';
}
function subFrameWin(sel) {
  try { const f = document.querySelector(sel); return f && f.contentWindow ? f.contentWindow : null; } catch (e) { return null; }
}
function syncSubAppThemes() {
  const t = effectiveTheme();
  const contacts = subFrameWin('#contactsFrame');
  try {
    if (contacts?.contactsApp?.setTheme) contacts.contactsApp.setTheme(t);
    else if (contacts?.document?.documentElement) contacts.document.documentElement.dataset.theme = t;
  } catch (_) {}
  const mn = subFrameWin('#mindnote iframe.mn-frame');
  if (mn && mn.MindNote && mn.MindNote.setTheme) { try { mn.MindNote.setTheme(t); } catch (e) { } }
  const bd = subFrameWin('#boardDoc iframe.board-frame');
  if (bd && bd.CloudBoard) {
    try { bd.CloudBoard.setTheme(t); } catch (e) { }
  }
  // 笔记内嵌画布（预览态）同步主题
  document.querySelectorAll('#editor iframe.cv-inline-frame, iframe.cv-board-frame').forEach(fr => {
    try {
      const w = fr.contentWindow;
      if (w && w.CloudBoard) w.CloudBoard.setTheme(t);
    } catch (e) { }
  });
  const td = subFrameWin('#todoPane iframe.todo-frame');
  if (td && td.TodoModule && td.TodoModule.setTheme) { try { td.TodoModule.setTheme(t); } catch (e) { } }
  const mm = subFrameWin('#notesPane iframe.memo-frame');
  if (mm && mm.MemoModule && mm.MemoModule.setTheme) { try { mm.MemoModule.setTheme(t); } catch (e) { } }
  const pj = subFrameWin('#projectsPage iframe');
  if (pj && pj.ProjectsModule && pj.ProjectsModule.setTheme) { try { pj.ProjectsModule.setTheme(t); } catch (e) { } }
}
function applyAppTheme() {
  document.documentElement.dataset.theme = effectiveTheme();
  try { syncSubAppThemes(); } catch (e) { }
  if (!systemThemeBound) {
    systemThemeBound = true;
    try {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if ((state.theme || 'light') === 'auto') applyAppTheme();
      });
    } catch (e) { }
  }
}
function setThemeMode(mode) {
  state.theme = mode === 'ink' || mode === 'dark' ? 'ink' : (mode === 'auto' ? 'auto' : 'light');
  persist();
  applyAppTheme();
}
function syncTodoTheme() {
  const f = document.querySelector('#todoPane iframe.todo-frame');
  try {
    const api = f && f.contentWindow ? f.contentWindow.TodoModule : null;
    if (api && api.setTheme) api.setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  } catch (e) { }
}
function toggleTheme() {
  const next = effectiveTheme() === 'dark' ? 'light' : 'ink';
  setThemeMode(next);
  toast(next === 'ink' ? '已切换到墨黑' : '已切换到浅色');
}

/* =========================================================
   全局绑定
   ========================================================= */
function bindChrome() {
  // 日期 / 人员浮层优先响应 Esc，避免被斜杠面板抢走
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && tagPanelOpen) { closeTagPanel(); e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === 'Escape' && kbSwitcherOpen) { closeKbSwitcher(); e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === 'Escape' && chipPopEl) { closeChipPop(); e.preventDefault(); e.stopPropagation(); }
  }, true);
  // 顶栏/底栏按钮不抢焦点：点完「历史」「设置」等，光标仍留在正文里，回车才能换行
  $$('.top-actions button, .sb-foot button, .nav-item, .drawer-head button, .kb-bar button').forEach(b =>
    b.addEventListener('mousedown', e => e.preventDefault()));
  // 侧边栏收起 / 展开：点窄图标条里的功能是「临时展开」，鼠标离开侧栏即收起；
  // 只有点展开按钮（窄条第一个 / 顶栏按钮）才是固定展开状态。
  const appEl = $('.app');
  let tempExpand = false;
  const expandFixed = () => { appEl.classList.remove('collapsed'); tempExpand = false; };
  const expandTemp  = () => { appEl.classList.remove('collapsed'); tempExpand = true; };
  const collapseSide = () => { closeKbSwitcher(); appEl.classList.add('collapsed'); tempExpand = false; };
  const expandBtn = document.createElement('button');
  expandBtn.className = 'tbtn';
  expandBtn.id = 'btnExpand';
  expandBtn.title = '展开侧边栏';
  expandBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
  $('.topbar').prepend(expandBtn);
  expandBtn.onclick = expandFixed;
  $('#btnCollapse').onclick = collapseSide;
  $('.sidebar').addEventListener('mouseleave', () => { if (tempExpand) collapseSide(); });

  // 折叠后的窄图标条：不展开侧栏也能切视图 / 新建 / 打开设置
  const rail = $('#miniRail');
  if (rail) {
    $$('.mr-btn', rail).forEach(b => {
      b.addEventListener('mousedown', e => e.preventDefault());
      // 用自定义浮层提示代替原生 title（原生要悬停 1 秒才出，且样式不可控）
      if (b.title) { b.dataset.tip = b.title; b.removeAttribute('title'); }
      b.onclick = () => {
        const act = b.dataset.mr;
        if (act === 'expand') { expandFixed(); return; }
        if (act === 'new') { newDoc(); return; }
        if (act === 'settings') { openSettings(); return; }
        // 点功能图标：临时展开侧栏并切到对应视图，鼠标移走自动收起
        expandTemp();
        switchMainView(act);
      };
    });
  }
  // 快捷入口首次渲染（侧栏底部行 / 底部悬浮快捷栏）
  try { renderQuickEntries(); } catch (e) { }

  // 新建
  $('#btnNewDoc').onclick = () => newDoc();
  $('#btnNewDoc').title = '新建文档 ⌘N';
  const accBtn = $('#btnAccount');
  if (accBtn) accBtn.onclick = () => openSettings();

  // 搜索
  const si = $('#searchInput');
  si.addEventListener('input', debounce(renderSidebar, 140));
  si.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') { si.value = ''; renderSidebar(); si.blur(); }
    if (e.key === 'Enter') {
      renderSidebar();
      const first = $('#sbList .doc-item');
      if (first) { state.view = 'all'; openDoc(first.dataset.id); si.value = ''; renderSidebar(); }
    }
  });

  // 视图切换（经过统一入口：重置搜索范围、从知识库页回到文档页）
  $$('.nav-item').forEach(n => n.onclick = () => switchMainView(n.dataset.view));

  // 侧栏知识库分组：点击切换知识库 / 新建 / 全部知识库；右键弹出知识库菜单
  const kbNavGroupEl = $('#kbNavGroup');
  if (kbNavGroupEl) {
    kbNavGroupEl.addEventListener('click', e => {
      const item = e.target.closest('.kb-nav-item');
      if (item) { if (item.dataset.kbNav) enterKb(item.dataset.kbNav, { home: true }); return; }
      if (e.target.closest('#kbNavNew')) { newKbModal(); return; }
      if (e.target.closest('#kbNavAll')) { openHub(); return; }
    });
    kbNavGroupEl.addEventListener('contextmenu', e => {
      const item = e.target.closest('.kb-nav-item');
      if (!item || !item.dataset.kbNav) return;
      e.preventDefault(); e.stopPropagation();
      showKbMenu(e.clientX, e.clientY, item.dataset.kbNav);
    });
  }
  // 面包屑里的「全部知识库 / 知识库首页」快捷跳转
  const crumbsEl2 = $('#crumbs');
  if (crumbsEl2) crumbsEl2.addEventListener('click', e => {
    const link = e.target.closest('[data-crumb-act]'); if (!link) return;
    if (link.dataset.crumbAct === 'hub') openHub();
    else if (link.dataset.crumbAct === 'kb-home') enterKb(link.dataset.kb || currentKbId(), { home: true });
  });
  // 知识库首页：新建文档/文件夹、设置、展开收起目录、打开文档
  const kbHomeEl2 = $('#kbHomeView');
  if (kbHomeEl2) kbHomeEl2.addEventListener('click', e => {
    const act = e.target.closest('[data-ov-act]');
    if (act) {
      const a = act.dataset.ovAct;
      const kb = currentKb(); if (!kb) return;
      if (a === 'new-doc') newDoc(null, kb.id);
      else if (a === 'new-folder') createFolder(null, kb.id);
      else if (a === 'settings') openKbSettings(kb.id);
      return;
    }
    const fRow = e.target.closest('[data-ov-fid]');
    if (fRow) {
      const fid = fRow.dataset.ovFid;
      state.openFolders[fid] = state.openFolders[fid] === false;
      persist();
      const st = $('#docWrap') ? $('#docWrap').scrollTop : 0;
      renderKbHome(currentKb());
      const dw = $('#docWrap'); if (dw) dw.scrollTop = st;
      return;
    }
    const dRow = e.target.closest('[data-ov-doc]');
    if (dRow) openDoc(dRow.dataset.ovDoc);
  });
  // 全部知识库页：新建、打开、右键菜单
  const kbHubEl2 = $('#kbHubView');
  if (kbHubEl2) {
    kbHubEl2.addEventListener('click', e => {
      if (e.target.closest('[data-hub-act="new-kb"]')) { newKbModal(); return; }
      const row = e.target.closest('[data-hub-kb]');
      if (!row) return;
      const id = row.dataset.hubKb;
      enterKb(id, { home: true });
    });
    kbHubEl2.addEventListener('contextmenu', e => {
      const row = e.target.closest('[data-hub-kb]');
      if (!row) return;
      e.preventDefault();
      showKbMenu(e.clientX, e.clientY, row.dataset.hubKb);
    });
  }

  // 三栏目标题：点击收起 / 再次点击展开；chevron 只在本行 hover 时出现
  const applyNavGroups = () => {
    const saved = state.settings.navGroups || {};
    $$('.nav-group').forEach(g => {
      const collapsed = saved[g.dataset.group] === false;
      g.classList.toggle('collapsed', collapsed);
      const t = $('.ng-toggle', g);
      if (t) t.setAttribute('aria-label', collapsed ? '展开栏目' : '收起栏目');
    });
  };
  applyNavGroups();
  $$('.nav-group-hd').forEach(hd => hd.onclick = () => {
    const g = hd.closest('.nav-group');
    const collapsed = g.classList.toggle('collapsed');
    const ng = state.settings.navGroups || (state.settings.navGroups = {});
    ng[g.dataset.group] = !collapsed;
    applyNavGroups();
    persist();
  });
  // 工具栏目的「更多」已移除：主题/帮助收进设置面板（#themeSw / #setHelp）

  // 侧边栏委托
  $('#sbList').addEventListener('click', e => {
    const actBtn = e.target.closest('[data-act],[data-fact]');
    const docEl = e.target.closest('.doc-item');
    const folderEl = e.target.closest('.folder-row');

    if (actBtn) {
      e.stopPropagation();
      const id = docEl?.dataset.id;
      const doc = id ? getDoc(id) : null;
      const act = actBtn.dataset.act || actBtn.dataset.fact;
      // 行内「＋」弹出「下级文档 / 子文件夹」选择
      if (act === 'addmenu' && folderEl) {
        const fid = folderEl.dataset.fid;
        const r = actBtn.getBoundingClientRect();
        showCtxMenu(r.left - 120, r.bottom + 4, [
          { label: '添加下级文档', icon: ICON.doc, onClick: () => newDoc(fid) },
          ...(mindnoteEnabled() ? [{ label: '新建思维笔记', icon: '<span style="color:#895ede">'+ICON.mind+'</span>', onClick: () => { prepareDestination(fid);newMindNote(fid); } }] : []),
          ...(boardEnabled() ? [{ label: '新建画板', icon: '<span style="color:#139986">'+(ICON.whiteboard || ICON.board)+'</span>', onClick: () => { prepareDestination(fid);newBoardDoc(fid); } }] : []),
          { label: '添加子文件夹', icon: ICON.folder, onClick: () => createFolder(fid) }
        ]);
        return;
      }
      if (act === 'newsub' && folderEl) { createFolder(folderEl.dataset.fid); return; }
      if (act === 'newdoc' && folderEl) { newDoc(folderEl.dataset.fid); return; }
      if (act === 'newunder' && doc) { newDoc(doc.folderId === undefined ? null : doc.folderId, docKbId(doc)); return; }
      if (act === 'pin' && doc) {
        doc.pinned = !doc.pinned;
        if (doc.pinned) doc.pinnedAt = Date.now(); else delete doc.pinnedAt;
        persist(); renderSidebar();
        toast(doc.pinned ? '已置顶到当前文件夹顶部' : '已取消置顶');
        return;
      }
      if (act === 'star' && doc) {
        doc.star = !doc.star;
        persist(); updateStarBtn(); renderSidebar();
        toast(doc.star ? '已收藏' : '已取消收藏');
        return;
      }
      if (act === 'restore' && doc) restoreDoc(doc.id);
      if (act === 'purge' && doc) confirmBox({ title: '彻底删除？', desc: '该文档将被永久删除，无法恢复。', ok: '永久删除' }).then(ok => { if (ok) purgeDoc(doc.id); });
      return;
    }
    const groupHdEl = e.target.closest('.kb-group-hd');
    if (groupHdEl) { enterKb(groupHdEl.dataset.gkb); return; }
    if (folderEl) {
      const fid = folderEl.dataset.fid;
      state.openFolders[fid] = state.openFolders[fid] === false;
      persist(); renderSidebar();
      return;
    }
    if (docEl) openDoc(docEl.dataset.id, { allowDeleted: state.view === 'trash' });
  });

  // 正文块右键菜单
  $('#editor').addEventListener('contextmenu', e => {
    const blk = e.target.closest('#editor > *');
    if (!blk) return;
    // 单元格内右键交给浏览器（方便复制表格内容）
    if (e.target.closest('td,th') && !e.target.closest('.table-blk')?.contains(blk)) {
      const inTable = e.target.closest('table');
      if (inTable) return;
    }
    e.preventDefault();
    e.stopPropagation();
    openBlockMenu(blk, null, { x: e.clientX, y: e.clientY });
  });

  // 右键菜单：文档 / 文件夹 / 空白处
  $('#sbList').addEventListener('contextmenu', e => {
    const docEl = e.target.closest('.doc-item');
    const folderEl = e.target.closest('.folder-row');
    e.preventDefault();
    e.stopPropagation();
    const groupHdCtx = e.target.closest('.kb-group-hd');
    if (groupHdCtx) { showKbMenu(e.clientX, e.clientY, groupHdCtx.dataset.gkb); return; }

    if (docEl) {
      const doc = getDoc(docEl.dataset.id);
      if (!doc) return;
      const inTrash = !!doc.deleted;
      const items = inTrash ? [
        { label: '恢复', icon: MI.restore, onClick: () => restoreDoc(doc.id) },
        { sep: true },
        { label: '彻底删除', icon: MI.trash, danger: true, onClick: () => confirmBox({ title: '彻底删除？', desc: '该文档将被永久删除，无法恢复。', ok: '永久删除' }).then(ok => { if (ok) purgeDoc(doc.id); }) },
        { sep: true },
        { label: '清空回收站', icon: MI.trash, danger: true, onClick: emptyTrash }
      ] : [
        { label: '打开', icon: MI.open, onClick: () => openDoc(doc.id) },
        { label: doc.pinned ? '取消置顶' : '置顶到顶部', icon: doc.pinned ? ICON.pinFill : MI.pin, onClick: () => { doc.pinned = !doc.pinned; if (doc.pinned) doc.pinnedAt = Date.now(); else delete doc.pinnedAt; persist(); renderSidebar(); toast(doc.pinned ? '已置顶到当前文件夹顶部' : '已取消置顶'); } },
        { label: doc.star ? '取消收藏' : '收藏', icon: doc.star ? ICON.star : MI.star, onClick: () => { doc.star = !doc.star; persist(); updateStarBtn(); renderSidebar(); toast(doc.star ? '已收藏' : '已取消收藏'); } },
        { sep: true },
        { label: '重命名', icon: MI.rename, onClick: () => askText({ title: '重命名文档', value: doc.title, ok: '保存' }).then(v => { if (v !== null) { doc.title = v; if(doc.mode==='mindnote'||doc.mode==='board')syncStudioTitle(doc); if (doc.id === activeDocId) $('#docTitle').value = v; persist(); renderSidebar(); renderCrumbs(); } }) },
        { label: '复制一份', icon: MI.copy, onClick: () => { const c = Object.assign({}, copySource(doc), { id: uid('d'), title: (doc.title || '无标题') + ' 副本', created: Date.now(), updated: Date.now() }); state.docs.unshift(c); persist(); renderSidebar(); openDoc(c.id, { force: true }); } },
        { sep: true },
        {
          label: '移动到…', icon: MI.moveTo, onClick: () => moveDocDialog(doc)
        },
        { label: '导出 Markdown', icon: MI.md, onClick: () => exportDocMarkdown(doc) },
        { label: '导出为图片', icon: MI.exportPng, onClick: () => exportDocImage(doc) },
        { sep: true },
        { label: '删除', icon: MI.trash, danger: true, key: '⌫', onClick: () => deleteDoc(doc.id) }
      ];
      showCtxMenu(e.clientX, e.clientY, items);
      return;
    }

    if (folderEl) {
      const fid = folderEl.dataset.fid;
      const f = state.folders.find(x => x.id === fid);
      if (!f) return;
      const sibs = childFolders(f.parentId || null, f.kbId || 'kb_personal');
      const sibIdx = sibs.findIndex(x => String(x.id) === String(fid));
      showCtxMenu(e.clientX, e.clientY, [
        { label: '在此新建文档', icon: MI.doc, onClick: () => newDoc(fid) },
        ...(mindnoteEnabled() ? [{ label: '新建思维笔记', icon: '<span style="color:#895ede">'+ICON.mind+'</span>', onClick: () => { prepareDestination(fid);newMindNote(fid); } }] : []),
        ...(boardEnabled() ? [{ label: '新建画板', icon: '<span style="color:#139986">'+(ICON.whiteboard || ICON.board)+'</span>', onClick: () => { prepareDestination(fid);newBoardDoc(fid); } }] : []),
        { label: '在此新建子文件夹', icon: MI.folderPlus, onClick: () => createFolder(fid) },
        { label: '重命名文件夹', icon: MI.rename, onClick: () => askText({ title: '重命名文件夹', value: f.name, ok: '保存' }).then(v => { if (v) { f.name = v; persist(); renderSidebar(); renderCrumbs(); } }) },
        { label: '上移', icon: MI.up, disabled: sibIdx <= 0, onClick: () => moveFolderSibling(fid, -1) },
        { label: '下移', icon: MI.down, disabled: sibIdx < 0 || sibIdx >= sibs.length - 1, onClick: () => moveFolderSibling(fid, 1) },
        { label: '移动到…', icon: MI.moveTo, onClick: () => moveFolderDialog(f) },
        { sep: true },
        { label: '删除文件夹', icon: MI.trash, danger: true, onClick: () => confirmBox({ title: '删除文件夹？', desc: `「${esc(f.name)}」内的文档和子文件夹会移到上一级，不会被删除。`, ok: '删除文件夹' }).then(ok => {
          if (!ok) return;
          const parent = f.parentId || null;
          state.docs.forEach(d => { if (d.folderId === fid) d.folderId = parent; });
          state.folders.filter(x => x.parentId === fid).forEach(x => { x.parentId = parent; });
          state.folders = state.folders.filter(x => x.id !== fid);
          delete state.openFolders[fid];
          persist(); renderSidebar(); renderCrumbs();
        }) }
      ]);
      return;
    }

    // 回收站视图空白处：清空回收站
    if (state.view === 'trash') {
      showCtxMenu(e.clientX, e.clientY, [
        { label: '清空回收站', icon: MI.trash, danger: true, onClick: emptyTrash }
      ]);
      return;
    }
    // 空白处：新建
    showCtxMenu(e.clientX, e.clientY, [
      { label: '新建文档', icon: MI.doc, onClick: () => newDoc(null) },
      ...(mindnoteEnabled() ? [{ label: '新建思维笔记', icon: '<span style="color:#895ede">'+ICON.mind+'</span>', onClick: () => newMindNote(null) }] : []),
      ...(boardEnabled() ? [{ label: '新建画板', icon: '<span style="color:#139986">'+(ICON.whiteboard || ICON.board)+'</span>', onClick: () => newBoardDoc(null) }] : []),
      { label: '新建文件夹', icon: MI.folderPlus, onClick: () => createFolder(null) },
      { sep: true },
      { label: '全部展开', icon: MI.down, onClick: () => { state.folders.forEach(f => state.openFolders[f.id] = true); persist(); renderSidebar(); } },
      { label: '全部折叠', icon: MI.up, onClick: () => { state.folders.forEach(f => state.openFolders[f.id] = false); persist(); renderSidebar(); } }
    ]);
  });

  /* 文档拖动排序：用 pointer 事件自己实现（WKWebView 对 HTML5 drag-and-drop 支持不稳，
     这里在 mousedown 后按位移阈值判定拖拽，实时算插入位置并显示提示线，
     pointerup 时重排 state.docs 数组；拖到文件夹行则归入该文件夹）。 */
  (function initDocDrag() {
    const list = $('#sbList');
    if (!list) return;
    let startX = 0, startY = 0, dragEl = null, dragId = null, dragType = 'doc', dragInvalid = null, armed = false, dragging = false;
    let ghost = null, marker = null, dragPos = 'into';

    const clearVisual = () => {
      if (ghost) { ghost.remove(); ghost = null; }
      if (marker) { marker.remove(); marker = null; }
      $$('#sbList .doc-item.drop-before,.folder-row.drop-into,.folder-row.drop-deny,.folder-row.drop-before', list).forEach(x => {
        x.classList.remove('drop-before', 'drop-into', 'drop-deny');
      });
    };

    const rowOf = (y) => {
      // 找到鼠标 Y 命中的行（doc-item 或 folder-row）
      const rows = $$('#sbList .doc-item,#sbList .folder-row', list);
      for (const r of rows) {
        const b = r.getBoundingClientRect();
        if (y >= b.top && y <= b.bottom) return r;
      }
      return null;
    };

    list.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      if (e.target.closest('button,[data-act],[data-fact]')) return;  // 点按钮不拖
      const docEl = e.target.closest('.doc-item');
      const folderEl = docEl ? null : e.target.closest('.folder-row');
      if (!docEl && !folderEl) return;
      if (docEl) {
        dragEl = docEl; dragId = docEl.dataset.id; dragType = 'doc'; dragInvalid = null;
      } else {
        dragEl = folderEl; dragId = folderEl.dataset.fid; dragType = 'folder'; dragInvalid = folderDescendantIds(dragId);
      }
      startX = e.clientX; startY = e.clientY; armed = true; dragging = false; dragPos = 'into';
    });

    const onMove = e => {
      if (!armed || !dragEl) return;
      if (!dragging) {
        if (Math.abs(e.clientY - startY) < 5 && Math.abs(e.clientX - startX) < 5) return;
        dragging = true;
        document.body.classList.add('doc-dragging');
        ghost = dragEl.cloneNode(true);
        ghost.className = (dragType === 'folder' ? 'folder-row' : 'doc-item') + ' doc-drag-ghost';
        ghost.style.width = dragEl.getBoundingClientRect().width + 'px';
        document.body.appendChild(ghost);
        marker = document.createElement('div'); marker.className = 'doc-drop-line';
        document.body.appendChild(marker);
      }
      e.preventDefault();
      if (ghost) {
        ghost.style.left = e.clientX + 12 + 'px';
        ghost.style.top = e.clientY - 12 + 'px';
      }
      const row = rowOf(e.clientY);
      $$('#sbList .doc-item.drop-before,.folder-row.drop-into,.folder-row.drop-deny,.folder-row.drop-before', list).forEach(x => x.classList.remove('drop-before', 'drop-into', 'drop-deny'));
      if (marker) marker.style.display = 'none';
      dragPos = 'into';
      if (dragType === 'folder') {
        // 文件夹拖拽：拖到同级文件夹的上/下缘调整同级顺序；拖到其他文件夹行归入该文件夹；自身与后代禁用（避免形成环）
        if (row && row.classList.contains('folder-row')) {
          const targetFid = row.dataset.fid;
          if (targetFid === dragId || (dragInvalid && dragInvalid.has(String(targetFid)))) {
            row.classList.add('drop-deny');
          } else {
            const f = folderById(dragId), tf = folderById(targetFid);
            const sameLevel = !!(f && tf && (f.kbId || 'kb_personal') === (tf.kbId || 'kb_personal') && (f.parentId || null) === (tf.parentId || null));
            const b = row.getBoundingClientRect();
            const ratio = (e.clientY - b.top) / Math.max(1, b.height);
            if (sameLevel && (ratio < 0.34 || ratio > 0.66)) {
              const before = ratio < 0.34;
              row.classList.add('drop-before');
              dragPos = before ? 'before' : 'after';
              if (marker) {
                marker.style.display = 'block';
                marker.style.left = b.left + 6 + 'px';
                marker.style.width = Math.max(20, b.width - 12) + 'px';
                marker.style.top = (before ? b.top - 1 : b.bottom - 1) + 'px';
              }
            } else {
              row.classList.add('drop-into');
              dragPos = 'into';
            }
          }
        }
        return;
      }
      if (row && marker) {
        const b = row.getBoundingClientRect();
        const intoFolder = row.classList.contains('folder-row');
        if (intoFolder) {
          row.classList.add('drop-into');
          marker.style.display = 'none';
        } else if (row.dataset.id === dragId) {
          marker.style.display = 'none';
        } else {
          const before = e.clientY < b.top + b.height / 2;
          row.classList.add('drop-before');
          marker.style.display = 'block';
          marker.style.left = b.left + 6 + 'px';
          marker.style.width = (b.width - 12) + 'px';
          marker.style.top = (before ? b.top - 1 : b.bottom - 1) + 'px';
        }
      }
    };

    const onUp = e => {
      const wasDragging = dragging;
      armed = false; dragging = false;
      document.body.classList.remove('doc-dragging');
      if (wasDragging && dragId) {
        const row = rowOf(e.clientY);
        if (dragType === 'folder') {
          if (row && row.classList.contains('folder-row')) {
            const targetFid = row.dataset.fid;
            if (targetFid === dragId) toast('不能把文件夹移入自身');
            else if (dragInvalid && dragInvalid.has(String(targetFid))) toast('不能把文件夹移入自己的子文件夹');
            else if (dragPos === 'before' || dragPos === 'after') {
              if (reorderFolderRelative(dragId, targetFid, dragPos === 'before')) {
                persist(); renderSidebar(); renderCrumbs();
                toast('已调整文件夹顺序');
              }
            } else moveFolderTo(dragId, targetFid, row.dataset.kbid || undefined);
          }
        } else {
          const doc = getDoc(dragId);
          if (doc && row) {
            if (row.classList.contains('folder-row')) {
              // 拖到文件夹 → 归入该文件夹末尾（支持跨知识库拖入）
              const fid = row.dataset.fid;
              const oldKb = docKbId(doc);
              const targetKb = row.dataset.kbid || oldKb;
              const from = state.docs.findIndex(d => d.id === dragId);
              if (from >= 0) {
                state.docs.splice(from, 1);
                let last = -1;
                state.docs.forEach((d, i) => { if (d.folderId === fid && docKbId(d) === targetKb) last = i; });
                doc.folderId = fid;
                doc.kbId = targetKb;
                state.docs.splice(last + 1, 0, doc);
                if (doc.id === activeDocId && !state.kbScopeAll) { state.activeKbId = targetKb; state.kbPage = 'doc'; }
                lastDocByKb[targetKb] = doc.id;
                persist(); renderSidebar(); renderCrumbs();
                const tkb = kbById(targetKb);
                toast(oldKb !== targetKb
                  ? '已移动到「' + (tkb ? tkb.name : '个人') + ' / ' + folderName(fid) + '」'
                  : '已移动到「' + folderName(fid) + '」');
              }
            } else if (row.dataset.id && row.dataset.id !== dragId) {
              // 拖到文档 → 插入到该文档之前/之后
              const b = row.getBoundingClientRect();
              const before = e.clientY < b.top + b.height / 2;
              const target = getDoc(row.dataset.id);
              const from = state.docs.findIndex(d => d.id === dragId);
              if (target && from >= 0) {
                const oldKb2 = docKbId(doc);
                doc.folderId = target.folderId;
                doc.kbId = docKbId(target);
                if (doc.id === activeDocId && !state.kbScopeAll) state.activeKbId = doc.kbId;
                if (oldKb2 !== doc.kbId) lastDocByKb[doc.kbId] = doc.id;
                state.docs.splice(from, 1);
                let at = state.docs.findIndex(d => d.id === target.id);
                if (!before) at += 1;
                state.docs.splice(at, 0, doc);
                persist(); renderSidebar();
                toast('已调整文档顺序');
              }
            }
          }
        }
      }
      clearVisual();
      dragEl = null; dragId = null; dragType = 'doc'; dragInvalid = null;
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  })();

  // 标题
  const title = $('#docTitle');
  title.addEventListener('input', () => {
    const doc = getDoc(activeDocId);
    if (doc) {doc.title = title.value.trim();if(doc.mode==='board'||doc.mode==='mindnote')syncStudioTitle(doc);}
    markDirty();
    renderCrumbs();
  });
  title.addEventListener('keydown', e => {
    if (e.key==='Enter'&&!e.isComposing && ['board','mindnote'].includes(getDoc(activeDocId)?.mode)) { e.preventDefault();title.blur();return; }
    if (e.key === 'Enter') { e.preventDefault(); editor().focus(); placeCaretAtStart(editor().firstElementChild || editor()); }
  });

  // 顶栏
  $('#btnStar').onclick = () => {
    const doc = getDoc(activeDocId);
    if (!doc) return;
    doc.star = !doc.star;
    persist(); updateStarBtn(); renderSidebar();
    toast(doc.star ? '已收藏' : '已取消收藏');
  };
  // MD 按钮已从顶栏移除（导出走顶栏「更多」或右键菜单）；保留兼容性判断
  const mdBtn = $('#btnMd'); if (mdBtn) mdBtn.onclick = exportMarkdown;
  const tagCloseBtn = $('#tagPanelClose'); if (tagCloseBtn) tagCloseBtn.onclick = () => closeTagPanel();
  $('#btnHistory').onclick = () => toggleHistory();
  $('#btnHistoryClose').onclick = () => toggleHistory(false);
  $('#btnSettings').onclick = openSettings;   // 已移到侧栏左下角
  // 桌面壳里去掉了安装入口，下面这些元素可能不存在
  const instBtn = $('#btnInstall'); if (instBtn) instBtn.onclick = doInstall;
  const tipInst = $('#tipInstall'); if (tipInst) tipInst.onclick = doInstall;
  const tipClose = $('#tipClose'); if (tipClose) tipClose.onclick = () => {
    const tip = $('#installTip'); if (tip) tip.classList.remove('show');
    state.settings.installTipClosed = true; persist();
  };
  /* 大纲三态：隐藏 / 悬停预览（不挤压正文）/ 固定（挤压正文） */
  const outlineShow = (mode) => {
    const o = $('#outline');
    const pinned = mode === 'pin';
    const peek = mode === 'peek';
    if ((pinned || peek) && tagPanelOpen) closeTagPanel();
    o.classList.toggle('show', pinned || peek);
    o.classList.toggle('peek', peek);
    $('.main').classList.toggle('outline-open', pinned);
    $('#btnOutline').classList.toggle('on', pinned);
    const pin = $('#outlinePin');
    pin.classList.toggle('on', pinned);
    pin.title = pinned ? '已固定：点击取消固定' : '未固定：鼠标移到右侧边缘即可唤出大纲，点击图钉常驻';
    pin.setAttribute('aria-label', pinned ? '取消固定大纲' : '固定大纲');
    state.settings.outlineOpen = pinned;
    state.settings.outlinePinned = pinned;
    if (pinned || peek) buildOutline();
    persist();
  };
  let peekTimer = null;
  // 未固定时：鼠标一进入右侧热区立即滑出，离开后快速收起（不做长等待）
  const peekIn = () => {
    clearTimeout(peekTimer);
    if (tagPanelOpen) return;
    // 日程 / 项目 / 联系人 / 待办等独立模块整页视图不启用笔记大纲热区；知识库首页/全部知识库页同样不启用
    if (['schedule', 'calendar', 'contacts', 'projects', 'todo'].includes(state.view)) return;
    if (state.kbPage && state.kbPage !== 'doc') return;
    if (!state.settings.outlinePinned) outlineShow('peek');
  };
  const peekOut = () => {
    if (state.settings.outlinePinned) return;
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => {
      if (!state.settings.outlinePinned) outlineShow('hide');
    }, 200);
  };
  $('#outlinePeek').addEventListener('mouseenter', peekIn);
  $('#outlinePeek').addEventListener('click', () => outlineShow('pin'));
  $('#outline').addEventListener('mouseenter', () => clearTimeout(peekTimer));
  $('#outline').addEventListener('mouseleave', peekOut);

  $('#btnOutline').onclick = () => {
    const pinned = $('#outline').classList.contains('show') && !$('#outline').classList.contains('peek');
    outlineShow(pinned ? 'hide' : 'pin');
  };
  // 交互优化：常驻格式工具栏开关（默认收起，偏好持久化）
  if ($('#btnFmtBar')) {
    $('#btnFmtBar').onclick = toggleFmtBar;
    applyFmtBarVis();
  }
  $('#outlinePin').onclick = (e) => {
    e.stopPropagation();
    const pinned = $('#outline').classList.contains('show') && !$('#outline').classList.contains('peek');
    outlineShow(pinned ? 'hide' : 'pin');
  };
  $('#docWrap').addEventListener('scroll', () => {
    updateOutlineActive();
    hideBubble();
    $('#blkHandle').classList.remove('show');
  }, { passive: true });
  $('#btnMore').onclick = () => {
    const doc = getDoc(activeDocId);
    if (!doc) return;
    popupMenu([
      { label: '重命名', onClick: () => askText({ title: '重命名文档', value: doc.title, ok: '保存' }).then(v => { if (v !== null) { doc.title = v; if(doc.mode==='mindnote'||doc.mode==='board')syncStudioTitle(doc); $('#docTitle').value = v; persist(); renderCrumbs(); renderSidebar(); } }) },
      { label: '移动到…', onClick: () => moveDocDialog(doc) },
      { label: '复制一份', onClick: () => { const c = Object.assign({}, copySource(doc), { id: uid('d'), title: (doc.title || '无标题') + ' 副本', created: Date.now(), updated: Date.now() }); state.docs.unshift(c); persist(); openDoc(c.id, { force: true }); } },
      { label: '导出 Markdown', onClick: exportMarkdown },
      { divider: true },
      { label: '删除（移入回收站）', danger: true, onClick: () => deleteDoc(doc.id) }
    ], $('#btnMore'));
  };

  // 底部：主题/帮助已收进设置面板（见 openSettings 的 #themeSw / #setHelp）
  if ($('#btnTheme')) $('#btnTheme').onclick = toggleTheme;
  if ($('#btnHelp')) $('#btnHelp').onclick = openHelp;

  // 全局快捷键
  document.addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey;
    if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); void saveNow(); return; }
    if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); newDoc(); }
    if (e.key === 'Escape') {
      // Esc 逐层关闭：先收菜单/气泡，再关弹窗
      closeSlash(); hideBubble();
      $$('.popmenu,.ctx-menu,.blk-menu,.tip-layer').forEach(m => m.classList.remove('show'));
      const mask = $('#modalMask');
      if (mask && mask.classList.contains('show')) { e.preventDefault(); closeModal(); return; }
      $$('.popmenu,.ctx-menu').forEach(m => m.remove());
      // 块菜单的显示不依赖 .show 类，Esc 需要真正移除（修复：之前 Esc 关不掉块菜单）
      $$('.blk-menu,.bm-sub').forEach(m => m.remove());
      try { closeChipPop(); } catch (err) { }
    }
  });

  // Esc 兜底：任何位置的弹窗都能关闭（输入框里按 Esc 有时会被组件拦掉冒泡）
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const mask = $('#modalMask');
    if (mask && mask.classList.contains('show')) { e.preventDefault(); closeModal(); }
  }, true);

  // 关闭前保存
  $('#saveState').onclick = () => saveNow();
  const settleEdits = () => {
    if (!state || Store.suspended) return;
    if (saveTimer || editedId || ['mindnote','board'].includes(getDoc(activeDocId)?.mode)) {
      clearTimeout(saveTimer); saveTimer = null;
      flushEditor(); persist();
    }
    Store.flushUnload();
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) settleEdits(); });
  window.addEventListener('pagehide', settleEdits);
  window.addEventListener('beforeunload', e => {
    settleEdits();
    if (!Store.suspended && Store._error) { e.preventDefault(); e.returnValue = ''; }
  });

  // 点击弹层外部关闭
  $('#modalMask').addEventListener('mousedown', e => { if (e.target.id === 'modalMask') closeModal(); });
}

/* =========================================================
   版本历史
   ========================================================= */
/* 历史快照里的字数：只要一个近似值，不要再 innerHTML + innerText
   （会把整篇文档解析成 DOM 并强制重排，长文档保存时明显卡顿）。 */
function plainLen(html) {
  let n = 0;
  const s = String(html || '');
  let inTag = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '<') { inTag = true; continue; }
    if (c === '>') { inTag = false; continue; }
    if (inTag) continue;
    // 实体按一个字符算（&nbsp; 等），足够做快照长度参考
    if (c === '&') { const semi = s.indexOf(';', i); if (semi > i && semi - i < 10) { n++; i = semi; continue; } }
    if (!/\s/.test(c)) n++;
  }
  return n;
}
function revsOf(docId) {
  return (state.revisions || []).filter(r => r.docId === docId).sort((a, b) => b.ts - a.ts);
}
function pruneRevs() {
  // 每篇最多 revKeep 个；全局再受 REV_BUDGET_CHARS 字符预算约束（最新优先保留）
  state.revisions = pruneRevList(state.revisions, state.settings?.revKeep ?? 50);
}
function maybeSnapshot(doc, force) {
  if (!doc) return;
  const content = doc.content || '';
  if (!content.trim()) return;
  const revs = state.revisions || (state.revisions = []);
  // 一次遍历找该文档最新快照，避免每次保存都 filter + sort 全量历史
  let last = null;
  for (const r of revs) {
    if (r.docId === doc.id && (!last || r.ts > last.ts)) last = r;
  }
  if (last && last.content === content) return;
  const now = Date.now();
  const gap = (state.settings?.revInterval ?? 3) * 60000;
  const bigChange = !last || Math.abs(content.length - (last.content || '').length) > 800;
  const MIN_SNAP_GAP = 60000;   // 自动快照最短间隔 60s：避免大文档每次保存都复制整篇
  if (!force && last) {
    const age = now - (last.ts || 0);
    if (age < MIN_SNAP_GAP) return;
    if (age < gap && !bigChange) return;
  }
  revs.push({
    id: uid('r'), docId: doc.id, ts: now,
    title: doc.title || '', content, chars: plainLen(content)
  });
  pruneRevs();
  persistSoon();
  if ($('#historyDrawer').classList.contains('show')) renderHistory();
}

let curRevId = null;
function bindRevDrawer() {
  $('#revBack').onclick = closeRevPreview;
  $('#revRestore').onclick = () => {
    const rev = (state.revisions || []).find(r => r.id === curRevId);
    if (!rev) return;
    closeRevPreview();
    restoreRev(rev);
  };
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#revDrawer').classList.contains('show')) {
      e.stopPropagation();
      closeRevPreview();
    }
  }, true);
}
function toggleHistory(force) {
  const d = $('#historyDrawer');
  const show = force === undefined ? !d.classList.contains('show') : force;
  d.classList.toggle('show', show);
  $('.main').classList.toggle('drawer-open', show);
  $('#btnHistory').classList.toggle('on', show);
  if (show) renderHistory();
}
function renderHistory() {
  const list = $('#historyList');
  const doc = getDoc(activeDocId);
  if (!doc) { list.innerHTML = '<div class="rev-empty">没有打开的文档</div>'; return; }
  const revs = revsOf(doc.id);
  const cur = `<div class="rev-item cur">
      <div class="rt"><span>当前版本</span><em>${fmtTime(doc.updated)}</em></div>
      <div class="rm">${plainLen(doc.content)} 字 · 正在编辑</div>
    </div>`;
  if (!revs.length) {
    list.innerHTML = cur + `<div class="rev-empty">还没有历史版本<br>编辑满 ${state.settings?.revInterval ?? 3} 分钟或改动较大时会自动存档</div>`;
    return;
  }
  list.innerHTML = cur + revs.map(r => `
    <div class="rev-item" data-rev="${r.id}">
      <div class="rt"><span>${fmtTime(r.ts)}</span><em>${r.chars} 字</em></div>
      <div class="rm">${esc(r.title || '无标题')}</div>
    </div>`).join('') +
    `<div class="rev-empty" style="padding:14px 6px 6px">最多保留 ${state.settings?.revKeep ?? 50} 个版本</div>`;
  $$('[data-rev]', list).forEach(el => el.onclick = () => previewRev(el.dataset.rev));
}
function previewRev(id) {
  const rev = (state.revisions || []).find(r => r.id === id);
  if (!rev) return;
  curRevId = id;
  $('#revWhen').textContent = fmtTime(rev.ts);
  $('#revSub').textContent = `${rev.chars} 字 · ${rev.title || '无标题'} · 只读预览`;
  const box = $('#revBody');
  box.innerHTML = rev.content || '<p style="color:var(--text-4)">（空白版本）</p>';
  try { initAllBlocks(box); } catch (e) { }
  $$('[contenteditable]', box).forEach(el => el.setAttribute('contenteditable', 'false'));
  $$('#historyList .rev-item').forEach(el => el.classList.toggle('on', el.dataset.rev === id));
  $('#revDrawer').classList.add('show');
  $('#revBody').parentElement.scrollTop = 0;
}
function closeRevPreview() {
  $('#revDrawer').classList.remove('show');
  curRevId = null;
  $$('#historyList .rev-item').forEach(el => el.classList.remove('on'));
}
function restoreRev(rev) {
  const doc = getDoc(activeDocId);
  if (!doc) return;
  maybeSnapshot(doc, true);
  doc.content = rev.content;
  doc.updated = Date.now();
  $('#editor').innerHTML = doc.content || '<p><br></p>';
  initAllBlocks($('#editor'));
  buildOutline();
  persist();
  markDirty();
  renderHistory();
  toast('已恢复到 ' + fmtTime(rev.ts) + ' 的版本');
}

/* =========================================================
   文件夹自动备份（File System Access API）
   ========================================================= */
const FS_OK = typeof window.showDirectoryPicker === 'function';
let backupDir = null;
let backupStatus = 'off';   // off | ready | need-permission | unsupported
let backupBusy = false;
let lastBackupAt = 0;

function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('cloudcat-notes-fs', 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbSet(k, v) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(v, k);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
async function idbGet(k) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readonly');
    const rq = tx.objectStore('kv').get(k);
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
function stampStr(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
function safeFileName(s) {
  return String(s || '无标题').replace(/[\\/:*?"<>|\n\r\t]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60) || '无标题';
}
async function writeTextFile(dir, name, text) {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  await w.close();
}
async function rotateDir(dir, keep, re) {
  const files = [];
  for await (const [name, h] of dir.entries()) {
    if (h.kind === 'file' && (!re || re.test(name))) files.push(name);
  }
  files.sort();
  for (const n of files.slice(0, Math.max(0, files.length - keep))) {
    try { await dir.removeEntry(n); } catch (e) { }
  }
}

async function initBackup() {
  if (!FS_OK) { backupStatus = 'unsupported'; return; }
  try {
    const h = await idbGet('backupDir');
    if (!h) { backupStatus = 'off'; return; }
    backupDir = h;
    const p = await h.queryPermission({ mode: 'readwrite' });
    backupStatus = p === 'granted' ? 'ready' : 'need-permission';
  } catch (e) { backupStatus = 'off'; }
}
async function ensureDirPermission() {
  if (!backupDir) return false;
  const opts = { mode: 'readwrite' };
  try {
    if (await backupDir.queryPermission(opts) === 'granted') return true;
    return (await backupDir.requestPermission(opts)) === 'granted';
  } catch (e) { return false; }
}
async function chooseBackupDir() {
  if (!FS_OK) { toast('当前浏览器不支持文件夹写入，请用 Chrome 或 Edge'); return; }
  try {
    const h = await window.showDirectoryPicker({ id: 'cloudcat-backup', mode: 'readwrite', startIn: 'documents' });
    backupDir = h;
    await idbSet('backupDir', h);
    backupStatus = 'ready';
    toast('备份目录已设置，正在写入…');
    await runBackup('manual');
    updateBackupUI();
  } catch (e) {
    if (e.name !== 'AbortError') toast('无法访问该文件夹：' + e.message);
  }
}
async function runBackup(reason = 'auto') {
  if (!backupDir || backupBusy) return;
  if (backupStatus === 'unsupported') return;
  if (backupStatus === 'need-permission' && reason !== 'manual') return;
  if (!(await ensureDirPermission())) {
    backupStatus = 'need-permission';
    updateBackupUI();
    if (reason === 'manual') toast('需要重新授权访问备份目录');
    return;
  }
  backupStatus = 'ready';
  backupBusy = true;
  try {
    flushEditor();
    const root = await backupDir.getDirectoryHandle('云猫备份', { create: true });
    const docsDir = await root.getDirectoryHandle('文档', { create: true });
    const versDir = await root.getDirectoryHandle('版本', { create: true });
    const stamp = stampStr();

    const payload = { app: 'cloudcat-notes', version: 2, exportedAt: new Date().toISOString(), data: state };
    await writeTextFile(root, `全部数据-${stamp}.json`, JSON.stringify(payload, null, 2));

    // 目录索引
    const index = docsLive().map(d => ({
      id: d.id, title: d.title, folder: folderName(d.folderId),
      updated: new Date(d.updated).toISOString(), chars: plainLen(d.content), file: safeFileName(d.title) + '.md'
    }));
    await writeTextFile(root, '目录.json', JSON.stringify(index, null, 2));

    // Markdown 镜像
    for (const d of docsLive()) {
      await writeTextFile(docsDir, safeFileName(d.title) + '.md', docToMarkdown(d));
    }

    // 当前文档版本快照
    const doc = getDoc(activeDocId);
    if (doc) {
      const sub = await versDir.getDirectoryHandle(`${safeFileName(doc.title).slice(0, 30)}-${doc.id.slice(0, 6)}`, { create: true });
      await writeTextFile(sub, `${stamp}.md`, docToMarkdown(doc));
      await rotateDir(sub, 20);
    }
    await rotateDir(root, 12, /^全部数据-.*\.json$/);

    lastBackupAt = Date.now();
    state.settings.lastBackupAt = lastBackupAt;
    persistSoon();
    if (reason === 'manual') toast('已备份到所选文件夹');
  } catch (e) {
    console.error('[backup]', e);
    if (reason === 'manual') toast('备份失败：' + (e.message || e.name));
  } finally {
    backupBusy = false;
    updateBackupUI();
  }
}
/* 单篇导出 Markdown */
function exportDocMarkdown(doc) {
  if (!doc) return;
  if (doc.id === activeDocId) flushEditor();
  const md = docToMarkdown(doc);
  download(safeFileName(doc.title || '无标题文档') + '.md', md, 'text/markdown;charset=utf-8');
  toast('已导出 Markdown');
}

/* ---------------- 窗口标题栏模式：融合侧栏 / 经典独立（V4.5.30 风格） ---------------- */
function windowChromeMode() { return (state.settings && state.settings.windowChrome === 'classic') ? 'classic' : 'integrated'; }
function applyWindowChrome() {
  const classic = windowChromeMode() === 'classic';
  document.body.classList.toggle('chrome-classic', classic);
  document.body.classList.toggle('chrome-integrated', !classic);
}

/* ---------------- 导出为图片 ----------------
   纯前端方案：把文档 HTML 塞进 SVG 的 <foreignObject>，
   序列化后画到 canvas 再导出 PNG。不依赖任何第三方库。
   - 所有样式内联进 <style>
   - 图片必须是 dataURL（本地插入的本来就是）
   - 超高文档自动分段，避免 canvas 尺寸超限
*/
function collectPageCSS() {
  let css = '';
  for (const sheet of Array.from(document.styleSheets)) {
    let rules;
    try { rules = sheet.cssRules; } catch (e) { continue; } // 跨域样式表跳过
    if (!rules) continue;
    for (const r of Array.from(rules)) css += r.cssText + '\n';
  }
  return css;
}

async function exportDocImage(doc) {
  const target = doc || getDoc(activeDocId);
  if (!target) { toast('没有可导出的文档'); return; }
  if (target.id === activeDocId) flushEditor();
  const isDark = document.documentElement.dataset.theme === 'dark';
  const accent = state.settings?.accent || 'green';

  toast('正在生成图片…');
  await new Promise(r => setTimeout(r, 60));

  const W = 900;
  const PAD = 56;

  // 构造离屏容器，宽度固定，便于精确测量高度
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${W}px;padding:${PAD}px;
    box-sizing:border-box;background:${isDark ? '#16181c' : '#ffffff'};color:${isDark ? '#e6e8ea' : '#1f2329'};
    font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;`;
  host.setAttribute('data-theme', isDark ? 'dark' : 'light');
  host.setAttribute('data-accent', accent);

  const title = document.createElement('div');
  title.style.cssText = `font-size:28px;font-weight:600;line-height:1.4;margin:0 0 6px;color:${isDark ? '#f2f3f5' : '#1f2329'};`;
  title.textContent = target.title || '无标题文档';

  const meta = document.createElement('div');
  meta.style.cssText = `font-size:12.5px;color:${isDark ? '#8b909a' : '#8f959e'};margin:0 0 26px;`;
  const d = new Date(target.created || Date.now());
  meta.textContent = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} · 云猫笔记`;

  const body = document.createElement('div');
  body.className = 'editor export-body';
  body.style.cssText = `font-size:15.5px;line-height:1.78;color:${isDark ? '#e6e8ea' : '#1f2329'};`;
  body.innerHTML = target.content || '<p><br></p>';

  const foot = document.createElement('div');
  foot.style.cssText = `margin-top:34px;padding-top:14px;border-top:1px solid ${isDark ? '#2a2e35' : '#e5e6eb'};
    font-size:11.5px;color:${isDark ? '#6b7280' : '#a6a9ae'};display:flex;justify-content:space-between;`;
  foot.innerHTML = `<span>云猫笔记 CloudCat</span><span>${new Date().toLocaleDateString('zh-CN')}</span>`;

  host.append(title, meta, body, foot);
  document.body.appendChild(host);

  // 让块内控件（表格滚动条、代码头按钮等）在导出图里不可见
  const styleFix = document.createElement('style');
  styleFix.textContent = `
    .export-body .tbl-tools,.export-body .tbl-add-col,.export-body .tbl-add-row,
    .export-body .col-handle,.export-body .img-resizer,.export-body .code-head .cbtn,
    .export-body .blk-handle,.export-body .todo-box{cursor:default}
    .export-body .table-blk{border:1px solid ${isDark ? '#2a2e35' : '#e5e6eb'};border-radius:6px;overflow:hidden}
    .export-body .tbl-scroll{overflow:visible!important}
    .export-body table{width:100%!important;table-layout:fixed}
    .export-body .img-blk[data-w]{display:inline-block}
    .export-body img{max-width:100%;height:auto}
    .export-body .m-special{display:none}
  `;
  host.appendChild(styleFix);

  await new Promise(r => setTimeout(r, 120));
  const H = Math.ceil(host.getBoundingClientRect().height);
  // 关键：必须克隆后清掉离屏定位，否则整块内容被画到 canvas 外面，导出全白
  const clone = host.cloneNode(true);
  clone.style.position = 'static';
  clone.style.left = 'auto';
  clone.style.top = 'auto';
  clone.style.margin = '0';
  const html = clone.outerHTML;
  host.remove();

  const css = collectPageCSS();
  // 用完整页面 CSS，保证颜色变量、代码高亮等与原样一致
  const xhtml = `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${W}px;box-sizing:border-box">
      <style>${css}</style>${html}
    </div>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
      <foreignObject width="100%" height="100%">${xhtml}</foreignObject>
    </svg>`;

  const scale = 2; // 2x 输出更清晰
  const img = new Image();
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  try {
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error('SVG 渲染失败'));
      img.src = url;
    });
  } catch (e) {
    toast('生成失败：文档里有无法内联的内容，可改用「导出 Markdown」');
    return;
  }

  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = isDark ? '#16181c' : '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0);

  canvas.toBlob(blob => {
    if (!blob) { toast('生成失败'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = safeFileName(target.title || '无标题文档') + '.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(`已导出图片 ${W}×${H}（2x）`);
  }, 'image/png');
}

async function exportAllMarkdown() {
  if (!FS_OK) { toast('当前浏览器不支持批量写文件，请用 Chrome 或 Edge'); return; }
  try {
    const dir = await window.showDirectoryPicker({ id: 'cloudcat-md', mode: 'readwrite', startIn: 'documents' });
    flushEditor();
    let n = 0;
    for (const d of docsLive()) {
      await writeTextFile(dir, safeFileName(d.title) + '.md', docToMarkdown(d));
      n++;
    }
    toast(`已导出 ${n} 篇 Markdown，可直接导入其他 Markdown 笔记软件`);
  } catch (e) {
    if (e.name !== 'AbortError') toast('导出失败：' + e.message);
  }
}

/* =========================================================
   PWA 安装
   ========================================================= */
let deferredPrompt = null;
function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}
function initPWA() {
  // 桌面壳内不需要 Service Worker（资源已在本地，注册反而会带来缓存不一致）
  if (inTauriShell()) return;
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => { });
  }
  // 若窗口处于「标题栏浮层」模式，给系统红绿灯让出空间，避免压住侧边栏和顶栏
  const overlay = navigator.windowControlsOverlay;
  if (overlay) {
    const sync = () => {
      const on = !!overlay.visible;
      document.body.classList.toggle('wco', on);
      if (on) {
        let h = 0;
        try { const r = overlay.getTitlebarAreaRect(); h = r ? r.height : 0; } catch (e) { }
        document.body.style.setProperty('--tb-h', (h || 32) + 'px');
      }
    };
    try { overlay.addEventListener('geometrychange', sync); } catch (e) { }
    sync();
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    const b = $('#btnInstall');
    if (b && !isStandalone()) b.style.display = 'inline-flex';
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    const b = $('#btnInstall'); if (b) b.style.display = 'none';
    const tip = $('#installTip'); if (tip) tip.classList.remove('show');
    toast('已安装到桌面，可像 App 一样打开');
  });
  if (!isStandalone() && location.protocol === 'file:' && !state.settings.installTipClosed) {
    const tip = $('#installTip');
    if (tip) setTimeout(() => tip.classList.add('show'), 2200);
  }
}
async function doInstall() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    try {
      const r = await deferredPrompt.userChoice;
      if (r.outcome === 'accepted') toast('正在安装…');
    } catch (e) { }
    deferredPrompt = null;
    return;
  }
  if (location.protocol === 'file:') {
    openModal(`
      <h3>安装到桌面</h3>
      <p>浏览器只允许通过 http(s) 安装网页 App，本地双击打开（file://）不支持。两种办法：</p>
      <div style="font-size:13px;line-height:1.9;color:var(--text-2);background:var(--bg-soft);border-radius:8px;padding:12px 14px;margin-bottom:16px">
        <b>方式一（推荐）</b>：双击同目录下的 <code class="inline">启动云猫笔记.command</code>，
        它会在本机起一个小服务并打开 Chrome，地址栏右侧出现安装图标，点一下即可。<br>
        <b>方式二</b>：用 Chrome 打开后按 ⌘⇧B 显示书签栏，把页面拖上去，当作快捷入口。
      </div>
      <div class="modal-acts"><button class="mbtn primary" data-close>知道了</button></div>`, b => {
      $('[data-close]', b).onclick = closeModal;
    });
    return;
  }
  openModal(`
    <h3>安装到桌面</h3>
    <p>当前浏览器暂未提供安装入口。请确认：</p>
    <ul style="font-size:13px;color:var(--text-2);line-height:1.9;padding-left:20px">
      <li>使用 Chrome / Edge 打开 http://127.0.0.1:端口/ 下的页面（不是 file://）</li>
      <li>地址栏右侧出现「安装」图标，或菜单 →「投放、保存和共享」→「安装页面为应用」</li>
      <li>若已安装过，可从启动台直接打开</li>
    </ul>
    <div class="modal-acts"><button class="mbtn primary" data-close>知道了</button></div>`, b => {
    $('[data-close]', b).onclick = closeModal;
  });
}

/* =========================================================
   设置面板
   ========================================================= */
function backupBadgeInfo() {
  if (!FS_OK) return { cls: 'badge-off', text: '浏览器不支持' };
  if (backupStatus === 'ready') return { cls: 'badge-ok', text: '已连接' };
  if (backupStatus === 'need-permission') return { cls: 'badge-warn', text: '待授权' };
  return { cls: 'badge-off', text: '未设置' };
}
function updateBackupUI() {
  const el = $('#bkBadge');
  if (el) {
    const i = backupBadgeInfo();
    el.className = i.cls;
    el.textContent = i.text;
  }
  const st = $('#bkState');
  if (st) {
    st.textContent = backupStatus === 'ready'
      ? `上次备份：${(lastBackupAt || state.settings.lastBackupAt) ? fmtTime(lastBackupAt || state.settings.lastBackupAt) : '尚未'}`
      : backupStatus === 'need-permission'
        ? '需要重新授权（浏览器安全限制，点「选择目录」再确认一次即可）'
        : backupStatus === 'unsupported'
          ? '当前浏览器不支持，建议用 Chrome / Edge'
          : '尚未选择目录';
  }
}
function renderQrSvg(container, text) {
  if (!container) return false;
  try {
    if (typeof qrcode !== 'function') throw new Error('二维码组件未加载');
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    container.innerHTML = qr.createSvgTag(6, 4);
    const svg = container.querySelector('svg');
    if (svg) {
      svg.setAttribute('width', '192');
      svg.setAttribute('height', '192');
      svg.style.width = '100%';
      svg.style.height = '100%';
      svg.style.display = 'block';
      try { svg.querySelectorAll('rect').forEach(r => r.setAttribute('fill', r.getAttribute('fill') === '#000000' || r.getAttribute('fill') === 'black' ? '#111827' : r.getAttribute('fill'))); } catch (e) { }
    }
    return true;
  } catch (e) {
    container.innerHTML = '<span style="font-size:12px;color:var(--text-3)">二维码生成失败</span>';
    return false;
  }
}
function bindQrSyncSettings(box) {
  const btn = $('#qrSyncBtn', box);
  const panel = $('#qrSyncPanel', box);
  if (!btn || !panel) return;
  let currentUrl = '';
  let currentUrls = [];
  const hostOf = u => String(u || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const stopUi = () => {
    stopQrSyncServer();
    panel.hidden = true;
    panel.innerHTML = '';
    btn.disabled = false;
    btn.textContent = '生成同步二维码';
    currentUrl = '';
    currentUrls = [];
  };
  const paintQr = (url) => {
    currentUrl = url;
    const img = $('#qrSyncImg', panel);
    if (img) renderQrSvg(img, url);
    const addr = $('#qrSyncAddrCode', panel);
    if (addr) addr.textContent = hostOf(url);
    $$('.qr-sync-host-btn', panel).forEach(b => b.classList.toggle('on', b.dataset.url === url));
  };
  const startUi = async () => {
    if (!inTauriShell()) {
      toast('请在桌面版云猫笔记中使用同步二维码');
      return;
    }
    btn.disabled = true;
    btn.textContent = '正在生成…';
    try {
      if (!await saveNow(false)) throw new Error('保存当前数据失败，请稍后重试');
      const res = await tauriInvoke('start_qr_sync');
      if (!res || !res.url) throw new Error('同步服务启动失败');
      currentUrls = (Array.isArray(res.urls) && res.urls.length ? res.urls : [res.url]).filter(Boolean);
      currentUrl = res.url;
      qrSyncActive = true;
      panel.hidden = false;
      const hostsHtml = currentUrls.length > 1
        ? '<div class="qr-sync-hosts" id="qrSyncHosts"><span>电脑有多个地址，手机连不上时换一个试试：</span><div class="qr-sync-host-list">' +
            currentUrls.map((u, i) => `<button type="button" class="qr-sync-host-btn${i === 0 ? ' on' : ''}" data-url="${esc(u)}">${esc(hostOf(u))}</button>`).join('') +
          '</div></div>'
        : '';
      panel.innerHTML =
        '<div class="qr-sync-box">' +
          '<div class="qr-sync-img" id="qrSyncImg"></div>' +
          '<div class="qr-sync-meta">' +
            '<b>用手机扫一扫这个二维码</b>' +
            '<span>手机与电脑连接同一个 Wi-Fi；打开手机云猫笔记 → 设置 → 手机同步 → 扫一扫。手机端需为 V4.24.0 或更高版本。</span>' +
            (res.lan ? '<div class="qr-sync-addr"><span>电脑地址</span><code id="qrSyncAddrCode">' + esc(hostOf(res.url)) + '</code></div>' : '') +
            hostsHtml +
            '<div class="qr-sync-acts">' +
              '<button type="button" class="mbtn" id="qrSyncRegen">重新生成</button>' +
              '<button type="button" class="mbtn" id="qrSyncStop">停止同步</button>' +
            '</div>' +
            '<p class="qr-sync-tip" id="qrSyncTip"></p>' +
          '</div>' +
        '</div>';
      paintQr(res.url);
      const tip = $('#qrSyncTip', panel);
      if (tip) tip.textContent = res.lan
        ? '同步服务在本机运行期间一直有效（关闭设置弹窗不会停止）；只拉取电脑上新增/修改的内容，手机端独有数据不会丢。若手机提示无法连接，请确认同一 Wi-Fi、未被路由器隔离，并尝试切换上面的其他地址。'
        : '未检测到局域网 IP：请确认电脑已连接 Wi-Fi，否则手机无法访问这个地址。';
      const hostBox = $('#qrSyncHosts', panel);
      if (hostBox) hostBox.addEventListener('click', (e) => {
        const hb = e.target && e.target.closest ? e.target.closest('.qr-sync-host-btn') : null;
        if (!hb) return;
        const u = hb.dataset.url || '';
        if (u && u !== currentUrl) { paintQr(u); toast('已切换为 ' + hostOf(u)); }
      });
      try { (panel.closest('.set-sec') || panel).scrollIntoView({ block: 'start' }); } catch (e) { }
      const regen = $('#qrSyncRegen', panel);
      if (regen) regen.onclick = () => startUi();
      const stop = $('#qrSyncStop', panel);
      if (stop) stop.onclick = () => { stopUi(); appendSyncLog('lan', '停止局域网同步', true, ''); toast('已停止手机同步服务'); };
      btn.disabled = false;
      btn.textContent = '重新生成二维码';
      appendSyncLog('lan', '生成同步二维码', true, '电脑地址 ' + hostOf(res.url));
      toast('同步二维码已生成');
    } catch (e) {
      qrSyncActive = false;
      btn.disabled = false;
      btn.textContent = '生成同步二维码';
      appendSyncLog('lan', '生成同步二维码', false, String(e && e.message ? e.message : e));
      toast('生成失败：' + (e && e.message ? e.message : e));
    }
  };
  btn.onclick = () => startUi();
}

/* ---------------- 桌面端 OSS 云同步设置（与手机端同步中心对应） ---------------- */
function ossResultText(res) {
  if (!res) return '';
  const upFiles = Number(res.uploadedFiles) || 0;
  const upBytes = Number(res.uploadedBytes) || 0;
  if (res.unchanged) return '云端已是最新（序号 ' + res.seq + '）' + (upFiles ? '，本次上传 ' + upFiles + ' 个文件，共 ' + fmtSize(upBytes) : '');
  const parts = ['已上传到序号 ' + res.seq];
  if (res.changes) parts.push('变更 ' + res.changes + ' 项');
  if (res.deleted) parts.push('删除 ' + res.deleted + ' 项');
  if (upFiles) parts.push('上传 ' + upFiles + ' 个文件，共 ' + fmtSize(upBytes));
  if (res.snapshotUploaded) parts.push('已生成全量快照');
  if (res.resetReason) parts.push(res.resetReason);
  return parts.join('，');
}
function ossUploadLogExtra(res) {
  if (!res) return null;
  const files = Math.max(0, Number(res.uploadedFiles) || 0);
  const bytes = Math.max(0, Number(res.uploadedBytes) || 0);
  const lines = [];
  if (files > 0) lines.push('上传文件：' + files + ' 个，共 ' + fmtSize(bytes));
  const bd = Array.isArray(res.uploadBreakdown) ? res.uploadBreakdown : [];
  bd.forEach(item => {
    const f = Number(item && item.files) || 0;
    if (!f) return;
    lines.push('· ' + String(item.label || '文件') + '：' + f + ' 个，' + fmtSize(Number(item.bytes) || 0));
  });
  if (res.seq != null) lines.push('云端序号：' + res.seq + ' · 实体 ' + (Number(res.entities) || 0) + ' 项');
  if (res.changes != null || res.deleted != null) lines.push('内容变更：' + (Number(res.changes) || 0) + ' 项，删除 ' + (Number(res.deleted) || 0) + ' 项');
  if (res.snapshotUploaded) lines.push('全量快照：已生成（序号 ' + (res.snapshotSeq || res.seq || '') + '）');
  else if (res.snapshotSeq) lines.push('全量快照：序号 ' + res.snapshotSeq + '（本次未重新生成）');
  if (res.resetReason) lines.push('同步说明：' + res.resetReason);
  if (res.lastUploadAt) lines.push('完成时间：' + new Date(res.lastUploadAt).toLocaleString());
  return { files, bytes, lines };
}
function updateOssSyncUi(text, cls) {
  const st = $('#ossSyncStatus');
  if (st) {
    st.hidden = !text;
    st.textContent = text || '';
    st.className = 'm-sync-status' + (cls ? ' ' + cls : '');
  }
}
let ossAutoTimer = null;
let ossAutoRunning = false;
let ossAutoPending = false;
let ossSkipNextSchedule = false;
function scheduleOssAutoUpload(delayMs) {
  if (!inTauriShell()) return;
  clearTimeout(ossAutoTimer);
  ossAutoTimer = setTimeout(async () => {
    ossAutoTimer = null;
    if (ossAutoRunning) { ossAutoPending = true; return; }
    try {
      const cfg = await tauriInvoke('get_config');
      if (!cfg || (cfg.syncMode || 'lan') !== 'oss' || cfg.syncAuto === false) return;
      if (!cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.accessKeySecret) return;
      ossAutoRunning = true;
      updateOssSyncUi('正在自动上传增量到 OSS…', 'busy');
      ossSkipNextSchedule = true;
      try {
        if (!await saveNow(false)) throw new Error('本地保存尚未完成');
      } finally { ossSkipNextSchedule = false; }
      const res = await tauriInvoke('sync_v2_upload_oss');
      if (res && !res.unchanged) {
        updateOssSyncUi('自动上传完成：' + ossResultText(res), 'ok');
        appendSyncLog('oss', '自动上传', true, ossResultText(res), ossUploadLogExtra(res));
      } else {
        updateOssSyncUi('云端已是最新（序号 ' + (res && res.seq || 0) + '）', 'ok');
      }
      refreshOssSyncMeta();
    } catch (e) {
      const msg = e && e.message ? e.message : e;
      updateOssSyncUi('自动上传失败：' + msg, 'err');
      appendSyncLog('oss', '自动上传', false, String(msg));
    } finally {
      ossAutoRunning = false;
      if (ossAutoPending) { ossAutoPending = false; scheduleOssAutoUpload(1200); }
    }
  }, typeof delayMs === 'number' ? delayMs : 7000);
}
async function refreshOssSyncMeta() {
  const meta = $('#ossSyncMeta');
  if (!meta || !inTauriShell()) return;
  try {
    const st = await tauriInvoke('sync_v2_oss_status');
    if (!st) { meta.textContent = ''; return; }
    const bits = [];
    bits.push('同步目录：' + (st.syncPrefix || '—'));
    if (st.seq) bits.push('已上传序号 ' + st.seq + '（实体 ' + (st.entities || 0) + ' 项，快照序号 ' + (st.snapshotSeq || 0) + '）');
    else bits.push('尚未上传');
    if (st.lastUploadAt) bits.push('上次上传 ' + new Date(st.lastUploadAt).toLocaleString());
    if (st.lastError) bits.push('上次错误：' + st.lastError);
    meta.textContent = bits.join(' · ');
  } catch (e) {
    meta.textContent = '';
  }
}
async function bindOssSyncSettings(box) {
  const pane = $('#syncOssPane', box);
  if (!pane) return;
  const modeSeg = $('#syncModeSeg', box);
  const lanPane = $('#syncLanPane', box);
  let cfg = {};
  let ossEditing = false;
  const fields = ['ossEndpoint', 'ossBucket', 'ossPrefix', 'ossSyncPrefix', 'ossAk', 'ossSk'];
  const fieldEls = () => fields.map(id => $('#' + id, box)).filter(Boolean);
  const isReady = (c) => !!(c && String(c.endpoint || '').trim() && String(c.bucket || '').trim() && String(c.accessKeyId || '').trim() && String(c.accessKeySecret || '').trim());
  const maskAk = (v) => {
    const s = String(v || '');
    if (!s) return '—';
    if (s.length <= 8) return s.slice(0, 2) + '••••';
    return s.slice(0, 4) + '••••••' + s.slice(-4);
  };
  const fill = (c) => {
    cfg = Object.assign({}, c || {});
    const set = (id, v) => { const el = $('#' + id, box); if (el) el.value = v == null ? '' : String(v); };
    set('ossEndpoint', cfg.endpoint || '');
    set('ossBucket', cfg.bucket || '');
    set('ossPrefix', cfg.prefix == null || cfg.prefix === '' ? 'cloudcat/' : cfg.prefix);
    set('ossSyncPrefix', cfg.syncPrefix || '');
    set('ossAk', cfg.accessKeyId || '');
    set('ossSk', cfg.accessKeySecret || '');
    const auto = $('#ossSyncAuto', box); if (auto) auto.checked = cfg.syncAuto !== false;
    updatePrefixHint();
    ossEditing = false;
    renderOssView();
  };
  const currentPrefix = (c) => String(c.syncPrefix || '').trim()
    ? (String(c.syncPrefix).trim().replace(/^\/+/, '').replace(/\/?$/, '/'))
    : ((String(c.prefix == null || c.prefix === '' ? 'cloudcat/' : c.prefix).trim() || 'cloudcat/').replace(/^\/+/, '').replace(/\/?$/, '/') + 'sync/v1/');
  const updatePrefixHint = () => {
    const hint = $('#ossSyncPrefixHint', box);
    if (hint) hint.textContent = '实际同步目录：' + currentPrefix(readForm());
  };
  const readForm = () => ({
    ...cfg,
    endpoint: String(($('#ossEndpoint', box) || {}).value || '').trim(),
    bucket: String(($('#ossBucket', box) || {}).value || '').trim(),
    prefix: String(($('#ossPrefix', box) || {}).value || '').trim() || 'cloudcat/',
    syncPrefix: String(($('#ossSyncPrefix', box) || {}).value || '').trim(),
    accessKeyId: String(($('#ossAk', box) || {}).value || '').trim(),
    accessKeySecret: String(($('#ossSk', box) || {}).value || '').trim(),
    syncAuto: !!($('#ossSyncAuto', box) || {}).checked
  });
  const renderOssView = () => {
    const ready = isReady(cfg);
    const showReadonly = ready && !ossEditing;
    const ro = $('#ossReadonlyView', box), ed = $('#ossEditView', box), acts = $('#ossReadonlyActions', box);
    if (ro) ro.hidden = !showReadonly;
    if (ed) ed.hidden = showReadonly;
    if (acts) acts.hidden = !showReadonly;
    const et = $('#ossEditTitle', box);
    if (et) et.textContent = ready ? '编辑 OSS 配置' : 'OSS 配置';
    if (!showReadonly) return;
    const grid = $('#ossInfoGrid', box);
    if (grid) {
      const rows = [
        ['Endpoint', cfg.endpoint || '—'],
        ['Bucket', cfg.bucket || '—'],
        ['对象前缀', cfg.prefix || 'cloudcat/'],
        ['同步目录前缀', currentPrefix(cfg)],
        ['AccessKey ID', maskAk(cfg.accessKeyId)],
        ['AccessKey Secret', '••••••••••••'],
        ['自动增量上传', cfg.syncAuto === false ? '已关闭' : '已开启']
      ];
      grid.innerHTML = rows.map(([k, v]) => '<div class="oss-info-row"><span>' + esc(k) + '</span><b title="' + esc(v) + '">' + esc(v) + '</b></div>').join('');
    }
  };
  const applyModeUi = (mode) => {
    const m = mode === 'oss' ? 'oss' : 'lan';
    if (modeSeg) $$('button', modeSeg).forEach(b => b.classList.toggle('on', b.dataset.syncMode === m));
    if (lanPane) lanPane.hidden = m !== 'lan';
    pane.hidden = m !== 'oss';
    if (Store.dbInfo) Store.dbInfo.syncMode = m;
    renderOssView();
  };
  const saveCfg = async (opts = {}) => {
    const pickedMode = opts.syncMode || ((cfg.syncMode === 'oss' || !pane.hidden) ? 'oss' : 'lan');
    const next = Object.assign({}, cfg, readForm(), { syncMode: pickedMode });
    await tauriInvoke('save_config', { config: next });
    cfg = next;
    if (Store.dbInfo) {
      Store.dbInfo.ossReady = isReady(next);
      Store.dbInfo.syncMode = next.syncMode;
      Store.dbInfo.syncAuto = next.syncAuto !== false;
    }
    updatePrefixHint();
    refreshOssSyncMeta();
    if (opts.autoUpload && next.syncMode === 'oss' && next.syncAuto !== false) scheduleOssAutoUpload(1500);
    return next;
  };

  // 切换同步方式：局域网扫码 / 阿里云 OSS
  if (modeSeg) modeSeg.addEventListener('click', async (e) => {
    const b = e.target && e.target.closest ? e.target.closest('button[data-sync-mode]') : null;
    if (!b) return;
    const mode = b.dataset.syncMode === 'oss' ? 'oss' : 'lan';
    applyModeUi(mode);
    if (!inTauriShell()) return;
    try {
      const next = await saveCfg({ autoUpload: false, syncMode: mode });
      cfg = next;
      if (Store.dbInfo) Store.dbInfo.syncMode = mode;
      appendSyncLog(mode === 'oss' ? 'oss' : 'lan', '切换同步方式', true, mode === 'oss' ? '阿里云 OSS' : '局域网扫码');
      toast(mode === 'oss' ? '已切换到 OSS 云同步（电脑保存后自动上传）' : '已切换到局域网扫码同步');
      if (mode === 'oss') { renderOssView(); refreshOssSyncMeta(); }
    } catch (err) { toast('切换同步方式失败：' + (err && err.message ? err.message : err)); }
  });

  fields.forEach(id => {
    const el = $('#' + id, box);
    if (el) el.addEventListener('input', updatePrefixHint);
  });
  const editBtn = $('#ossEditBtn', box);
  if (editBtn) editBtn.onclick = () => { ossEditing = true; renderOssView(); const ep = $('#ossEndpoint', box); if (ep) { try { ep.focus(); } catch (e) { } } };
  const cancelBtn = $('#ossSyncCancelBtn', box);
  if (cancelBtn) cancelBtn.onclick = () => {
    if (!isReady(cfg)) { toast('请先填写并保存 OSS 配置'); return; }
    fill(cfg);
  };
  const onSave = async () => {
    if (!inTauriShell()) { toast('请在桌面版中配置 OSS'); return; }
    if (!isReady(readForm())) { updateOssSyncUi('请完整填写 Endpoint / Bucket / AccessKey ID / AccessKey Secret', 'err'); return; }
    try {
      const next = await saveCfg({ autoUpload: true });
      cfg = next;
      fill(next);
      updateOssSyncUi('OSS 配置已保存', 'ok');
      appendSyncLog('oss', '保存 OSS 配置', true, (next.bucket || '') + ' · ' + currentPrefix(next));
      toast('OSS 同步配置已保存');
    } catch (err) { updateOssSyncUi('保存失败：' + (err && err.message ? err.message : err), 'err'); }
  };
  const saveBtn = $('#ossSyncSaveBtn', box);
  if (saveBtn) saveBtn.onclick = onSave;
  const checkBtn = $('#ossSyncCheckBtn', box);
  if (checkBtn) checkBtn.onclick = async () => {
    if (!inTauriShell()) { toast('请在桌面版中检测 OSS 连接'); return; }
    checkBtn.disabled = true;
    updateOssSyncUi('正在检测 OSS 连接…', 'busy');
    try {
      await saveCfg({ autoUpload: false });
      const r = await tauriInvoke('sync_v2_check_oss');
      if (r && r.exists) {
        const txt = '连接成功：云端序号 ' + r.remoteSeq + '，共 ' + (r.entities || 0) + ' 项，' + (r.aligned ? '与本机已对齐' : '与本机未对齐（首次上传会重置为新的全量同步）');
        updateOssSyncUi(txt, 'ok');
        appendSyncLog('oss', '检测连接', true, txt);
      } else {
        const txt = '连接成功，但云端同步目录还没有数据；点「立即上传到 OSS」完成首次上传';
        updateOssSyncUi(txt, 'ok');
        appendSyncLog('oss', '检测连接', true, txt);
      }
    } catch (err) {
      const msg = err && err.message ? err.message : err;
      updateOssSyncUi('检测失败：' + msg, 'err');
      appendSyncLog('oss', '检测连接', false, String(msg));
    } finally { checkBtn.disabled = false; refreshOssSyncMeta(); }
  };
  const uploadBtn = $('#ossSyncUploadBtn', box);
  if (uploadBtn) uploadBtn.onclick = async () => {
    if (!inTauriShell()) { toast('请在桌面版中上传到 OSS'); return; }
    uploadBtn.disabled = true;
    updateOssSyncUi('正在收集本机数据并上传到 OSS…（首次同步会按同名上传图片，可能需几分钟）', 'busy');
    try {
      const next = await saveCfg({ autoUpload: false });
      if (!isReady(next)) throw new Error('请先填写并保存 Endpoint / Bucket / AccessKey');
      if (!await saveNow(false)) throw new Error('保存当前数据失败');
      const res = await tauriInvoke('sync_v2_upload_oss');
      const txt = '上传完成：' + ossResultText(res);
      updateOssSyncUi(txt, 'ok');
      appendSyncLog('oss', '立即上传', true, ossResultText(res) || ('序号 ' + (res && res.seq || 0)), ossUploadLogExtra(res));
      toast('已上传到 OSS（序号 ' + (res && res.seq || 0) + '）');
      refreshOssSyncMeta();
    } catch (err) {
      const msg = err && err.message ? err.message : err;
      updateOssSyncUi('上传失败：' + msg, 'err');
      appendSyncLog('oss', '立即上传', false, String(msg));
    } finally { uploadBtn.disabled = false; }
  };

  if (!inTauriShell()) {
    applyModeUi('lan');
    return;
  }
  try {
    const loaded = await tauriInvoke('get_config') || {};
    fill(loaded);
    applyModeUi(loaded.syncMode || 'lan');
    refreshOssSyncMeta();
  } catch (e) {
    applyModeUi('lan');
  }
}
/* ---------------- 同步日志（本地记录最近 80 条） ---------------- */
const SYNC_LOG_STORE_KEY = 'ym_sync_log_v1';
function readSyncLogs() {
  try {
    const raw = JSON.parse(localStorage.getItem(SYNC_LOG_STORE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch (e) { return []; }
}
function appendSyncLog(kind, action, ok, detail, extra) {
  try {
    const list = readSyncLogs();
    const rec = { t: Date.now(), kind: kind === 'oss' ? 'oss' : 'lan', action: String(action || ''), ok: ok !== false, detail: String(detail || '').slice(0, 400) };
    if (extra && typeof extra === 'object') {
      if (extra.files != null && isFinite(Number(extra.files))) rec.files = Math.max(0, Math.round(Number(extra.files)));
      if (extra.bytes != null && isFinite(Number(extra.bytes))) rec.bytes = Math.max(0, Math.round(Number(extra.bytes)));
      if (Array.isArray(extra.lines)) rec.lines = extra.lines.map(x => String(x || '').trim()).filter(Boolean).slice(0, 12).map(x => x.slice(0, 240));
    }
    list.unshift(rec);
    try { localStorage.setItem(SYNC_LOG_STORE_KEY, JSON.stringify(list.slice(0, 80))); } catch (e) { }
  } catch (e) { }
}
function syncLogTime(t) {
  const d = new Date(t || Date.now());
  const p = n => String(n).padStart(2, '0');
  return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}
function openSyncLogModal() {
  const render = () => {
    const list = readSyncLogs();
    if (!list.length) return '<div class="sync-log-empty">暂无同步记录</div>';
    return list.map((x, idx) => {
      const lines = Array.isArray(x.lines) && x.lines.length ? x.lines : null;
      const moreLines = lines ? lines : [String(x.detail || '无更多信息')];
      const detailHtml = moreLines.map(l => '<div class="sync-log-line">' + esc(l) + '</div>').join('');
      const hasFileStat = x.files != null && isFinite(Number(x.files));
      const fileStat = hasFileStat ? (Number(x.files) + ' 个 · ' + fmtSize(Number(x.bytes) || 0)) : '';
      return '<div class="sync-log-item' + (x.ok === false ? ' err' : '') + '" data-log-idx="' + idx + '">' +
        '<div class="sync-log-row" role="button" tabindex="0" aria-expanded="false">' +
          '<span class="sync-log-time">' + esc(syncLogTime(x.t)) + '</span>' +
          '<span class="sync-log-tag ' + (x.kind === 'oss' ? 'oss' : 'lan') + '">' + (x.kind === 'oss' ? 'OSS' : '局域网') + '</span>' +
          '<span class="sync-log-act">' + esc(x.action || '同步') + (x.ok === false ? ' · 失败' : '') + '</span>' +
          '<span class="sync-log-files" title="' + esc(hasFileStat ? ('上传 ' + x.files + ' 个文件，共 ' + fmtSize(Number(x.bytes) || 0)) : '') + '">' + esc(fileStat) + '</span>' +
          '<span class="sync-log-detail" title="' + esc(x.detail || '') + '">' + esc(x.detail || '') + '</span>' +
          '<span class="sync-log-arrow" aria-hidden="true">' + ICON.caret + '</span>' +
        '</div>' +
        '<div class="sync-log-more" hidden>' + detailHtml + '</div>' +
      '</div>';
    }).join('');
  };
  openModal('<h3>同步日志</h3><div class="sync-log-list" id="syncLogList">' + render() + '</div><div class="modal-acts"><button class="mbtn" id="syncLogClear" style="color:var(--danger)">清空日志</button><button class="mbtn primary" data-close>关闭</button></div>', b => {
    const clr = $('#syncLogClear', b);
    if (clr) clr.onclick = () => { try { localStorage.removeItem(SYNC_LOG_STORE_KEY); } catch (e) { } const box = $('#syncLogList', b); if (box) box.innerHTML = '<div class="sync-log-empty">暂无同步记录</div>'; toast('已清空同步日志'); };
    $$('[data-close]', b).forEach(x => x.onclick = closeModal);
    const listEl = $('#syncLogList', b);
    if (listEl) {
      const toggle = row => {
        if (!row) return;
        const item = row.closest('.sync-log-item'); if (!item) return;
        const more = $('.sync-log-more', item); if (!more) return;
        const open = !item.classList.contains('open');
        item.classList.toggle('open', open);
        row.setAttribute('aria-expanded', open ? 'true' : 'false');
        more.hidden = !open;
      };
      listEl.addEventListener('click', e => {
        const row = e.target.closest('.sync-log-row');
        if (row) toggle(row);
      });
      listEl.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const row = e.target.closest('.sync-log-row'); if (!row) return;
        e.preventDefault(); toggle(row);
      });
    }
  }, { wide: true });
}
function bindSyncCenterSettings(box) {
  bindQrSyncSettings(box);
  bindOssSyncSettings(box);
  const logBtn = $('#syncLogBtn', box);
  if (logBtn) logBtn.onclick = () => openSyncLogModal();
}

/* =========================================================
   检查更新（开源版：GitHub Releases）
   ========================================================= */
const GITHUB_REPO = 'superxu001/cloudcat-notes';
const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_REPO}/releases/latest`;

function parseVerTag(tag) {
  const m = String(tag || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)/i);
  return m ? [+m[1], +m[2], +m[3]] : null;
}
function cmpVerTag(a, b) {
  const pa = parseVerTag(a), pb = parseVerTag(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  return 0;
}
function desktopPlatformKey() {
  const ua = `${navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase();
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('win')) return 'windows';
  return 'other';
}
function pickDesktopAsset(assets) {
  const list = (assets || []).filter(a => a && a.name && a.url);
  const pick = re => list.find(a => re.test(a.name));
  const plat = desktopPlatformKey();
  if (plat === 'macos') return pick(/macOS.*\.dmg$/i) || pick(/macOS.*\.zip$/i);
  if (plat === 'windows') return pick(/windows.*setup\.exe$/i) || pick(/windows.*\.exe$/i);
  return null;
}
function desktopNotice(title, descHtml) {
  return new Promise(resolve => {
    openModal(`<h3>${esc(title)}</h3><p>${descHtml}</p><div class="modal-acts"><button class="mbtn primary" data-ok>知道了</button></div>`, b => {
      $('[data-ok]', b).onclick = () => { closeModal(); resolve(true); };
    });
    $('#modalMask').onclick = e => { if (e.target.id === 'modalMask') { closeModal(); resolve(true); } };
  });
}
let desktopUpdateChecking = false;
async function checkDesktopUpdate(btn) {
  if (desktopUpdateChecking) return;
  if (!inTauriShell()) { toast('仅桌面客户端支持检查更新'); return; }
  const st = $('#setUpdateStatus');
  const setSt = (text, tone) => {
    if (!st) return;
    st.textContent = text || '';
    st.style.color = tone === 'err' ? 'var(--danger)' : (tone === 'ok' ? 'var(--brand)' : '');
  };
  desktopUpdateChecking = true;
  if (btn) { btn.disabled = true; btn.textContent = '检查中…'; }
  setSt('正在从 GitHub 检查更新…', '');
  try {
    const rel = await tauriInvoke('github_latest_release');
    const tag = String((rel && rel.tag) || '').trim();
    if (!parseVerTag(tag)) throw new Error('未获取到有效版本号');
    if (cmpVerTag(tag, APP_VERSION) <= 0) {
      setSt(`已是最新版本 ${APP_VERSION}`, 'ok');
      toast(`已是最新版本 ${APP_VERSION}`);
      return;
    }
    const asset = pickDesktopAsset(rel.assets);
    const htmlUrl = String(rel.html_url || GITHUB_RELEASES_PAGE).replace(/^http:\/\//i, 'https://');
    const sizeTxt = asset && asset.size ? `（${fmtSize(asset.size)}）` : '';
    const plat = desktopPlatformKey();
    const platLabel = plat === 'macos' ? 'macOS' : (plat === 'windows' ? 'Windows' : '当前系统');
    const act = await new Promise(resolve => {
      openModal(`
        <h3>发现新版本 ${esc(tag)}</h3>
        <p>当前版本 ${esc(APP_VERSION)}，最新版本 <b>${esc(tag)}</b>。</p>
        <p>${asset ? `将下载 ${esc(asset.name)}${sizeTxt} 到系统下载目录。` : `最新版本暂未提供 ${esc(platLabel)} 安装包，可前往 GitHub Releases 查看。`}</p>
        <div class="modal-acts">
          <button class="mbtn" data-cancel>取消</button>
          <button class="mbtn" id="updOpenPage">前往 GitHub</button>
          ${asset ? '<button class="mbtn primary" data-ok>下载更新</button>' : ''}
        </div>`, b => {
        const done = v => { closeModal(); resolve(v); };
        $('[data-cancel]', b).onclick = () => done('cancel');
        const pageBtn = $('#updOpenPage', b);
        if (pageBtn) pageBtn.onclick = () => { tauriInvoke('open_url', { url: htmlUrl }).catch(() => { }); };
        const okBtn = $('[data-ok]', b);
        if (okBtn) okBtn.onclick = () => done('download');
      });
      $('#modalMask').onclick = e => { if (e.target.id === 'modalMask') resolve('cancel'); };
    });
    if (act !== 'download' || !asset) return;
    openModal(`<h3>正在下载 ${esc(tag)}</h3><p>正在下载 ${esc(asset.name)}${sizeTxt}，请稍候…</p>`);
    let saved = '';
    try {
      saved = await tauriInvoke('github_download_update', { url: asset.url, fileName: asset.name, sha256: asset.sha256 || '' });
    } catch (e) {
      await desktopNotice('下载失败', esc(String(e && e.message ? e.message : e)));
      return;
    }
    const tip = plat === 'macos' ? '打开后把「云猫笔记」拖入「应用程序」并替换旧版本。' : '运行安装程序完成覆盖安装。';
    const openIt = await confirmBox({
      title: `v${tag.replace(/^v/i, '')} 下载完成`,
      desc: `安装包已保存到：<br><span style="word-break:break-all">${esc(saved)}</span><br><br>${tip}`,
      ok: '打开安装包',
      danger: false
    });
    if (openIt) {
      try { await tauriInvoke('open_path', { path: saved }); } catch (e) { toast('无法打开安装包：' + (e && e.message || e)); }
    }
  } catch (e) {
    setSt('检查更新失败：' + (e && e.message ? e.message : e), 'err');
  } finally {
    desktopUpdateChecking = false;
    if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = '检查更新'; }
  }
}

let settingsLastCat = 'kb';
function openSettings() {
  const s = state.settings;
  const avNow = accountAvatarUrl();
  const nameNow = s.userName || '云猫笔记';
  const used = (JSON.stringify(state).length / 1024).toFixed(0);
  const native = Store.mode === 'tauri';
  const remote = native && Store.dbInfo?.ossReady;
  const timed = native ? remote : !!backupDir;
  const interval = native ? Store.dbInfo?.autoIntervalMin : s.backupInterval;
  openModal(`
    <h3>设置</h3>
    <div class="set-sec">
      <h4>知识库</h4>
      <div class="set-desc">知识库是一本独立的书，各自拥有文件夹、文档、标签、收藏与回收站。</div>
      <div class="kb-mgr" id="kbMgrList">${kbMgrRowsHTML()}</div>
      <div class="set-row">
        <div class="st"><b>新建知识库</b><span>创建一本新书，并自动生成一篇「使用说明」</span></div>
        <button class="mbtn" id="setNewKb">＋ 新建知识库</button>
      </div>
    </div>
    <div class="set-sec">
      <h4>外观</h4>
      <div class="set-row">
        <div class="st"><b>主题色</b><span>按钮、选中态与链接的强调色</span></div>
        <div class="accent-row">
          ${[['green', '绿色', '#00b96b'], ['blue', '蓝色', '#3370ff'], ['gray', '灰色', '#5c6370'], ['red', '红色', '#f0544f']]
      .map(([k, n, c]) => `<button class="accent-dot ${(s.accent || 'green') === k ? 'on' : ''}" data-acc="${k}" title="${n}" style="--c:${c}"></button>`).join('')}
        </div>
      </div>
      <div class="set-row">
        <div class="st"><b>主题模式</b><span>当前：${themeModeLabel()}</span></div>
        <div class="theme-seg">
          <button data-theme-set="light" class="${(state.theme || 'light') === 'light' ? 'on' : ''}">浅色</button>
          <button data-theme-set="ink" class="${(state.theme === 'ink' || state.theme === 'dark') ? 'on' : ''}">墨黑</button>
          <button data-theme-set="auto" class="${state.theme === 'auto' ? 'on' : ''}">跟随系统</button>
        </div>
      </div>
      ${inTauriShell() ? `<div class="set-row">
        <div class="st"><b>窗口标题栏</b><span>${windowChromeMode() === 'classic' ? '系统标题栏独立占一行' : '红黄绿按钮融入侧栏顶部'}</span></div>
        <div class="theme-seg">
          <button data-chrome-set="integrated" class="${windowChromeMode() !== 'classic' ? 'on' : ''}">侧栏融合</button>
          <button data-chrome-set="classic" class="${windowChromeMode() === 'classic' ? 'on' : ''}">经典独立</button>
        </div>
      </div>` : ''}
      <div class="set-row">
        <div class="st"><b>状态标签</b><span>管理正文可插入的状态名称与颜色</span></div>
        <button class="mbtn" id="statusMgr">管理</button>
      </div>
      <div class="set-row">
        <div class="st"><b>正文宽度</b><span>宽表格或多列内容可选「超宽 / 全宽」</span></div>
        <select id="pageWidth">
          ${[['standard', '标准 820'], ['wide', '宽 1040'], ['xwide', '超宽 1280'], ['full', '全宽']]
      .map(([k, n]) => `<option value="${k}" ${(s.pageWidth || 'standard') === k ? 'selected' : ''}>${n}</option>`).join('')}
        </select>
      </div>
      <div class="set-row">
        <div class="st"><b>文档排序</b><span>目录树排列规则，置顶文档始终在最前</span></div>
        <select id="docSort">
          ${DOC_SORTS.map(([k, n]) => `<option value="${k}" ${docSortKey() === k ? 'selected' : ''}>${n}</option>`).join('')}
        </select>
      </div>
      <div class="set-row">
        <div class="st"><b>待办勾选后</b><span>勾选待办时正文的显示方式</span></div>
        <select id="todoStyle">
          ${[['strike', '划掉并变灰'], ['gray', '只变灰，不划线'], ['none', '保持原样']]
      .map(([k, n]) => `<option value="${k}" ${(s.todoDoneStyle || 'strike') === k ? 'selected' : ''}>${n}</option>`).join('')}
        </select>
      </div>
      <div class="set-row">
        <div class="st"><b>正文字号</b><span>仅影响正文大小（9–24 px）</span></div>
        <select id="docFs">
          ${Array.from({ length: DOC_FONT_MAX - DOC_FONT_MIN + 1 }, (_, i) => DOC_FONT_MIN + i)
      .map(n => `<option value="${n}" ${docFontPx(s.docFontSize) === n ? 'selected' : ''}>${n} px${n === DOC_FONT_DEFAULT ? '（默认）' : ''}</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="set-sec">
      <h4>粘贴</h4>
      <div class="set-row">
        <div class="st"><b>外部文档图片自动压缩</b><span>复制外部文档时自动压缩超大图片（最长边 1920px）</span></div>
        <label class="sw"><input type="checkbox" id="pasteImgCompress" ${(s.pasteImageCompress !== false ? 'checked' : '')}><i></i></label>
      </div>
      <div class="set-row" id="pasteImgQualityRow">
        <div class="st"><b>图片压缩质量</b><span>质量越低文件越小；关闭压缩后不生效</span></div>
        <select id="pasteImgQuality">
          ${[['60', '60% · 体积优先'], ['70', '70% · 较小体积'], ['80', '80% · 推荐'], ['90', '90% · 高画质']]
      .map(([v, n]) => `<option value="${v}" ${String(pasteImgQualityPct()) === v ? 'selected' : ''}>${n}</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="set-sec">
      <h4>功能</h4>
      <div class="set-row">
        <div class="st"><b>到期提醒</b><span>待办与笔记到点弹系统通知，后台有效</span></div>
        <div class="hotkey-ctl">
          <button type="button" class="mbtn" id="todoNotifyTest">测试提醒</button>
          <label class="sw"><input type="checkbox" id="todoNotifySw" ${(s.todoNotifyOn !== false ? 'checked' : '')}><i></i></label>
        </div>
      </div>
      <div class="set-row" id="calendarRemindRow">
        <div class="st"><b>系统日历提醒</b><span id="calendarRemindStatus">把待办和笔记提醒写入系统日历，应用退出后也会由 macOS 提醒</span></div>
        <label class="sw"><input type="checkbox" id="calendarRemindSw" ${(s.calendarRemindOn !== false ? 'checked' : '')}><i></i></label>
      </div>
      <div class="set-row">
        <div class="st"><b>智能助手</b><span>在「/」面板显示智能专区（本地规则）</span></div>
        <label class="sw"><input type="checkbox" id="aiSw" ${(s.aiPanel ? 'checked' : '')}><i></i></label>
      </div>
      <div class="set-row">
        <div class="st"><b>小记</b><span>在侧栏「功能」显示快速记事</span></div>
        <label class="sw"><input type="checkbox" id="notesSw" ${(s.quickNotesOn ? 'checked' : '')}><i></i></label>
      </div>
      <div class="set-row">
        <div class="st"><b>待办清单</b><span>在侧栏「功能」显示分组待办</span></div>
        <label class="sw"><input type="checkbox" id="todoSw" ${(s.todoBoardOn ? 'checked' : '')}><i></i></label>
      </div>
      <div class="set-row" hidden>
        <div class="st" hidden><b>日历</b><span>在侧栏「功能」里显示月历视图（默认关闭）</span></div>
        <label class="sw" hidden><input type="checkbox" id="calendarSw" ${(s.calendarOn ? 'checked' : '')}><i></i></label>
      </div>
      <div class="set-row">
        <div class="st"><b>日程</b><span>启用侧栏「日程」，可在正文 @ 引用</span></div>
        <label class="switch"><input type="checkbox" id="swSchedule" ${(scheduleEnabled() ? 'checked' : '')}><i></i></label>
      </div>
      <div class="set-row">
        <div class="st"><b>日历订阅</b><span>订阅外部 CalDAV / ICS 日历（只读）</span></div>
        <button class="mbtn" id="calSubMgr">管理</button>
      </div>
      <div class="set-row">
        <div class="st"><b>联系人</b><span>启用联系人管理和正文 @ 提及</span></div>
        <label class="sw"><input type="checkbox" id="contactsSw" ${(s.contactsOn !== false ? 'checked' : '')}><i></i></label>
      </div>
      <div class="set-row">
        <div class="st"><b>项目</b><span>启用「项目」，聚合笔记、待办与日程</span></div>
        <label class="sw"><input type="checkbox" id="projectsSw" ${(s.projectsOn ? 'checked' : '')}><i></i></label>
      </div>
      <div class="set-row">
        <div class="st"><b>思维笔记</b><span>创建大纲 ↔ 脑图双向同步的思维笔记</span></div>
        <label class="sw"><input type="checkbox" id="mnSw" ${(s.mindnoteOn !== false ? 'checked' : '')}><i></i></label>
      </div>
      <div class="set-row">
        <div class="st"><b>画板</b><span>新建画板，或在笔记中插入画布</span></div>
        <label class="sw"><input type="checkbox" id="boardSw" ${(s.boardOn !== false ? 'checked' : '')}><i></i></label>
      </div>
    </div>

    <div class="set-sec" id="setSampleSec">
      <h4>示例数据</h4>
      <div class="set-row">
        <div class="st"><b>示例数据</b><span>首次启动展示虚构引导内容，可随时关闭</span></div>
        <label class="sw"><input type="checkbox" id="sampleDataSw" ${s.sampleDataOn ? 'checked' : ''}><i></i></label>
      </div>
      <div class="set-row">
        <div class="st"><b>一键删除示例数据</b><span>仅删除内置示例，不影响你创建的内容</span></div>
        <button class="mbtn" id="sampleDeleteBtn">删除</button>
      </div>
    </div>

    <div class="set-sec">
      <h4>快捷键</h4>
      <div class="set-row hotkey-row">
        <div class="st"><b>全局快捷键</b><span>在其他应用里唤起 / 隐藏云猫笔记（仅桌面版）</span></div>
        <div class="hotkey-ctl">
          <button type="button" class="hotkey-rec" id="hotkeyRec"><span id="hotkeyDisplay">${hotkeyLabel(s.globalHotkey || DEFAULT_HOTKEY)}</span></button>
          <button type="button" class="mbtn" id="hotkeyReset">恢复默认</button>
          <label class="sw"><input type="checkbox" id="globalHotkeySw" ${(s.globalHotkeyOn !== false ? 'checked' : '')}><i></i></label>
        </div>
      </div>
      <div class="set-row" id="hotkeyHintRow" style="display:none">
        <div class="st"><span class="set-warn" id="hotkeyHint"></span></div>
      </div>
    </div>

    ${document.documentElement.classList.contains('m-mobile') ? '' : `
    <div class="set-sec" id="setQrSyncSec">
      <h4>手机同步</h4>
      <div class="set-row">
        <div class="st"><b>同步方式</b><span>电脑 → 手机单向增量同步；冲突时保留手机版并另存电脑版</span></div>
        <div class="theme-seg sync-mode-seg" id="syncModeSeg">
          <button type="button" data-sync-mode="lan" class="on">局域网扫码</button>
          <button type="button" data-sync-mode="oss">阿里云 OSS</button>
        </div>
      </div>
      <div id="syncLanPane">
        <div class="set-row">
          <div class="st"><b>同步到手机</b><span>手机扫码后拉取；保持电脑端 App 打开</span></div>
          <button class="mbtn primary" id="qrSyncBtn">生成同步二维码</button>
        </div>
        <div class="qr-sync-panel" id="qrSyncPanel" hidden></div>
      </div>
      <div id="syncOssPane" hidden>
        <div class="oss-sync-form" id="ossSyncForm">
          <div class="oss-readonly" id="ossReadonlyView" hidden>
            <div class="oss-ro-hd"><b>OSS 配置</b><button type="button" class="link-btn" id="ossEditBtn">编辑</button></div>
            <div class="oss-info-grid" id="ossInfoGrid"></div>
          </div>
          <div class="oss-edit" id="ossEditView">
            <div class="oss-ro-hd"><b id="ossEditTitle">OSS 配置</b></div>
            <div class="oss-grid">
              <label><span>Endpoint</span><input id="ossEndpoint" type="text" placeholder="https://oss-cn-hangzhou.aliyuncs.com" autocomplete="off" spellcheck="false"></label>
              <label><span>Bucket</span><input id="ossBucket" type="text" placeholder="my-bucket" autocomplete="off" spellcheck="false"></label>
              <label><span>对象前缀（可选）</span><input id="ossPrefix" type="text" placeholder="cloudcat/" autocomplete="off" spellcheck="false"></label>
              <label><span>同步目录前缀（可选）</span><input id="ossSyncPrefix" type="text" placeholder="留空 = 对象前缀 + sync/v1/" autocomplete="off" spellcheck="false"></label>
              <label><span>AccessKey ID</span><input id="ossAk" type="text" placeholder="LTAI..." autocomplete="off" spellcheck="false"></label>
              <label><span>AccessKey Secret</span><input id="ossSk" type="password" placeholder="AccessKey Secret" autocomplete="new-password" spellcheck="false"></label>
            </div>
            <div class="set-row oss-rows">
              <div class="st"><b>自动增量上传</b><span>保存后自动上传变化到 OSS；手机只会读到完整版本</span></div>
              <label class="sw"><input type="checkbox" id="ossSyncAuto" checked><i></i></label>
            </div>
            <div class="oss-sync-actions">
              <button type="button" class="mbtn" id="ossSyncCancelBtn">取消</button>
              <button type="button" class="mbtn primary" id="ossSyncSaveBtn">保存配置</button>
            </div>
            <div class="oss-sync-hint" id="ossSyncPrefixHint"></div>
          </div>
          <div class="oss-sync-actions" id="ossReadonlyActions" hidden>
            <button type="button" class="mbtn" id="ossSyncCheckBtn">检测连接</button>
            <button type="button" class="mbtn primary" id="ossSyncUploadBtn">立即上传到 OSS</button>
          </div>
          <div class="m-sync-status" id="ossSyncStatus" hidden></div>
          <div class="oss-sync-meta" id="ossSyncMeta"></div>
          <p class="oss-sync-tip">手机端在「设置 → 手机同步 → 同步中心」选择「阿里云 OSS」并填写同一组配置即可拉取，图片可选下载。</p>
        </div>
      </div>
      <div class="set-row">
        <div class="st"><b>同步日志</b><span>查看最近的局域网 / OSS 同步记录</span></div>
        <button class="mbtn" id="syncLogBtn">查看日志</button>
      </div>
    </div>`}

    ${inTauriShell() ? `
    <div class="set-sec" id="setMcpSec">
      <h4>MCP 服务</h4>
      <div class="set-desc">让支持 MCP 的客户端读取或新建云猫笔记中的笔记、待办、日程。仅监听本机 127.0.0.1，默认关闭、默认只读。</div>
      <div class="set-row">
        <div class="st"><b>启用 MCP 服务</b><span id="mcpStatusText">读取状态中…</span></div>
        <label class="sw"><input type="checkbox" id="mcpEnabledSw"><i></i></label>
      </div>
      <div class="mcp-panel mcp-off">
        <div class="set-row">
          <div class="st"><b>允许写入</b><span>开启后 MCP 可新建/修改笔记、待办和日程；首次写入前会自动备份数据库</span></div>
          <label class="sw"><input type="checkbox" id="mcpAllowWriteSw"><i></i></label>
        </div>
        <div class="set-row">
          <div class="st"><b>监听端口</b><span>仅 127.0.0.1；被占用时会自动换一个可用端口</span></div>
          <span class="mcp-inline"><input id="mcpPort" type="number" min="1024" max="65535" step="1" inputmode="numeric"><button type="button" class="mbtn" id="mcpPortSave">保存端口</button></span>
        </div>
        <div class="set-row mcp-col">
          <div class="st"><b>访问 Token</b><span>客户端请求需携带 Bearer Token；不要发给不可信的人</span></div>
          <div class="mcp-token-row"><code id="mcpToken" class="mcp-token">—</code><button type="button" class="mbtn" id="mcpCopyToken">复制</button><button type="button" class="mbtn" id="mcpResetToken">重置</button></div>
        </div>
        <div class="set-row mcp-col">
          <div class="st"><b>HTTP 接入配置</b><span>适用于支持 Streamable HTTP 的 MCP 客户端</span></div>
          <div class="mcp-cfg-row"><code id="mcpHttpCfg" class="mcp-config">—</code><button type="button" class="mbtn" id="mcpCopyHttp">复制 JSON</button></div>
        </div>
        <div class="set-row mcp-col">
          <div class="st"><b>stdio 接入配置</b><span>适用于只支持 stdio 的客户端：命令填云猫笔记可执行文件，参数 --mcp-stdio</span></div>
          <div class="mcp-cfg-row"><code id="mcpStdioCfg" class="mcp-config">—</code><button type="button" class="mbtn" id="mcpCopyStdio">复制 JSON</button></div>
        </div>
        <div class="mcp-hint" id="mcpUrlHint"></div>
        <div class="set-row">
          <div class="st"><b>最近调用</b><span>最多保留最近 50 次工具调用记录（不记录正文）</span></div>
          <button type="button" class="mbtn" id="mcpRefreshLog">刷新</button>
          <button type="button" class="mbtn" id="mcpClearLog">清空</button>
        </div>
        <div class="mcp-log" id="mcpLogList"><div class="mcp-log-empty">暂无调用记录</div></div>
        <p class="mcp-tip">MCP 客户端通过本机 HTTP 或 stdio 桥调用，不经过局域网或公网。关闭开关、退出云猫笔记或重置 Token 后，旧配置立即失效。</p>
      </div>
    </div>` : ''}

    <div class="set-sec">
      <h4>备份与版本</h4>
      <div class="set-row">
        <div class="st"><b>${timed ? (native ? 'OSS 数据库备份' : '备份间隔') : '导出笔记'}</b><span>${timed ? '仅备份笔记数据，外置附件请另行保存' : '下载含历史版本的本地 JSON；外置附件和联系人另行备份'}</span></div>
        <select id="bkInterval" aria-label="备份间隔" ${timed ? '' : 'hidden disabled'}>
          ${[...new Set([...(native ? [0] : []), 1, 5, 15, 30, interval])].filter(Number.isFinite).map(m => `<option value="${m}" ${interval === m ? 'selected' : ''}>${m ? '每 ' + m + ' 分钟' : '关闭自动备份'}</option>`).join('')}
        </select>
        <button class="mbtn" id="bkNow">${timed ? '立即备份' : '导出 JSON'}</button>
      </div>
      <div class="set-row">
        <div class="st"><b>保存版本数量</b><span>最多保留的版本数，超出自动清理</span></div>
        <select id="revKeep">
          ${[20, 50, 100].map(n => `<option value="${n}" ${s.revKeep === n ? 'selected' : ''}>保留 ${n} 个</option>`).join('')}
        </select>
      </div>
      <div class="set-row">
        <div class="st"><b>保存频次</b><span>两次存档的最小间隔，期间修改合并</span></div>
        <select id="revInterval">
          ${[1, 3, 10].map(n => `<option value="${n}" ${s.revInterval === n ? 'selected' : ''}>${n} 分钟/档</option>`).join('')}
        </select>
      </div>
      <div class="set-row">
        <div class="st"><b>删除历史版本</b><span>清空全部历史版本，不影响当前正文</span></div>
        <button class="mbtn" id="revDelete" style="color:var(--danger)">删除</button>
      </div>
    </div>

    <div class="set-sec">
      <h4>数据占用</h4>
      <div class="set-row">
        <div class="st"><b>数据占用</b>
          <span>${docsLive().length} 篇文档 · ${(state.revisions || []).length} 个历史版本 · 约 ${used} KB${Store.dbInfo?.dbSize ? ` · 数据库 ${((Store.dbInfo.dbSize) / 1024).toFixed(1)} KB` : ''}</span>
        </div>
        ${Store.mode === 'tauri'
          ? '<button class="mbtn" id="btnOpenDataDir">打开数据目录</button>'
          : `<button class="mbtn" id="btnStoreSwitch">${Store.mode === 'sqlite' ? '切换到浏览器' : '切换到 SQLite'}</button>`}
      </div>
      <div class="set-row">
        <div class="st"><b>重置笔记</b><span>清空笔记、历史版本和偏好，保留联系人、附件与 OSS 配置</span></div>
        <button class="mbtn" id="wipe" style="color:var(--danger)">清空</button>
      </div>
    </div>

    <div class="set-sec">
      <h4>个人中心</h4>
      <div class="set-row">
        <div class="st"><b>显示名称</b><span>显示在侧栏顶部</span></div>
        <input id="setUserName" value="${esc(s.userName || '云猫笔记')}" spellcheck="false">
      </div>
      <div class="set-row">
        <div class="st"><b>头像</b><span>本地图片，可更换或删除</span></div>
        <span class="avatar-preview" id="setAvatarPreview">${avNow ? `<img src="${esc(avNow)}" alt="">` : esc(nameNow.slice(0, 1))}</span>
        <button class="mbtn" id="setAvatarUpload">更换</button>
        <button class="mbtn" id="setAvatarRemove">删除</button>
        <input type="file" id="setAvatarFile" accept="image/*" style="display:none">
      </div>
    </div>

    <div class="set-sec">
      <h4>关于</h4>
      <div class="set-row">
        <div class="st"><b>云猫笔记</b><span>本地优先的桌面笔记，数据存在本机</span></div>
        <span class="ver-badge">${APP_VERSION}</span>
      </div>
      ${inTauriShell() ? `<div class="set-row">
        <div class="st"><b>检查更新</b><span id="setUpdateStatus">从 GitHub 获取最新版本并下载安装包</span></div>
        <button class="mbtn" id="setCheckUpdate">检查更新</button>
      </div>` : ''}
      <div class="set-row">
        <div class="st"><b>帮助与快捷键</b><span>查看快捷键与功能说明</span></div>
        <button class="mbtn" id="setHelp">查看</button>
      </div>
      <details class="changelog">
        <summary>更新日志</summary>
        <div class="cl-item"><b>v1.3.0</b><span>同步本地版最新能力并按开源版规范适配：① 知识库：支持多个知识库、知识库首页与全部知识库页、笔记/文件夹跨库移动与目录拖拽排序、标签面板；② 项目：需求看板（按上线月份分列、多条件筛选）、需求详情视图、产品/研发/测试/业务四类负责人、多文档与多链接、里程碑联动、侧边栏收起；③ 桌面壳：内置 MCP 服务（默认关闭，本机 127.0.0.1，含笔记/待办/日程/联系人等工具，写入需手动开启并自动备份）、系统日历提醒（macOS 专属日历）、设置中心改版（7 大分类 + 搜索 + 底部完成栏）；④ 同步与编辑器：OSS 图片按原文件名上传并按压缩地址加载、超过 20MB 的附件默认过滤、知识库结构随同步下发、嵌套列表回车/Tab 与图标弹窗修复；⑤ 保留开源版专属能力：示例数据可开关、可一键删除（全部虚构内容），PC 与移动端检查更新。</span></div>
        <div class="cl-item"><b>v1.2.0</b><span>① 新增检查更新：PC 端「设置 → 关于」可检查 GitHub 最新版本并下载对应平台安装包（带 SHA-256 校验）；移动端支持应用内检查更新，页面包热更新免重装，或下载安装新版 APK；② 代码清理：移除旧版重复画板与历史遗留代码，统一使用新版画板；③ 移除第三方品牌命名，统一为云猫笔记自有文案。</span></div>
        <div class="cl-item"><b>v1.1.0</b><span>开源版同步更新：升级 PC 与移动端最新能力——项目/需求/待办/日程/人员同步修复、笔记编辑前实时拉取、默认不加载图片并显示占位图标、仅 Wi-Fi 自动同步、OSS 只读/编辑态与同步日志、移动端可切换的毛玻璃悬浮底栏、App 内检查更新与下载安装、Android 12+ 冷启动直达过渡页、手机端问题修复与体验优化。</span></div>
        <div class="cl-item"><b>v1.0.0</b><span>基线版：云猫笔记 PC 端与移动端源码基线快照。</span></div>
      </details>
    </div>
    <div class="modal-acts">
      <button class="mbtn" data-close>关闭</button>
      <button class="mbtn primary" data-close>完成</button>
    </div>`, b => {
    // 设置打开时同步一次头像预览（已上传头像回显）
    renderAccount();
    // 知识库管理：只读列表行点击进入编辑表单，新建按钮打开创建弹窗
    const setNewKbBtn = $('#setNewKb', b);
    if (setNewKbBtn) setNewKbBtn.onclick = () => newKbModal();
    $$('.kb-mgr-row', b).forEach(row => {
      const openEdit = () => openKbSettings(row.dataset.setKb, { fromSettings: true });
      row.onclick = openEdit;
      row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openEdit(); } };
    });
    // 日程看板开关
    const swSc = $('#swSchedule', b);
    if (swSc) swSc.onchange = () => {
      state.settings.scheduleBoard = swSc.checked;
      persist();
      renderSidebar();
      toast(swSc.checked ? '已启用日程' : '已关闭日程');
    };
    // 日历订阅管理（CalDAV）
    const calMgr = $('#calSubMgr', b);
    if (calMgr) calMgr.onclick = () => { closeModal(); openCalSubModal(); };
    // 手机同步：局域网扫码 / 阿里云 OSS 云同步
    bindSyncCenterSettings(b);
    // MCP 服务（桌面端专属）
    bindMcpSettings(b);
    // 设置中心改版（V4.39）：左侧分类导航 + 右侧卡片化设置页。
    // 只调整布局与视觉：设置项、控件 ID 和原有事件绑定全部保留。
    (function layoutSettings(box) {
      const S_ICONS = {
        search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
        book: '<path d="M5 4.5h9.5A2.5 2.5 0 0 1 17 7v12.5H7.5A2.5 2.5 0 0 1 5 17z"/><path d="M5 17a2.5 2.5 0 0 1 2.5-2.5H17"/><path d="M9 8h4"/>',
        palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 2-.8 2-1.9 0-.6-.2-1-.5-1.4-.3-.4-.5-.8-.5-1.3 0-1 .8-1.7 1.8-1.7h1.5a3.7 3.7 0 0 0 3.7-3.7c0-3.9-3.6-7-8-7Z"/><circle cx="7.8" cy="11.3" r=".9" fill="currentColor" stroke="none"/><circle cx="9.8" cy="7.8" r=".9" fill="currentColor" stroke="none"/><circle cx="14" cy="7" r=".9" fill="currentColor" stroke="none"/><circle cx="17" cy="10.3" r=".9" fill="currentColor" stroke="none"/>',
        pen: '<path d="m4.5 19.5 3.7-.8L18.8 8.1a2 2 0 0 0-2.8-2.8L5.3 15.9z"/><path d="m14.7 6.7 2.8 2.8"/><path d="M5 19.5h5"/>',
        modules: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
        bolt: '<path d="M13.2 3.5 5.8 13h5.1l-.8 7.5 7.8-10h-5.2z"/>',
        sync: '<path d="M19.5 8.5A8 8 0 0 0 5.8 6.7L4 9"/><path d="M4 4.5V9h4.5"/><path d="M4.5 15.5a8 8 0 0 0 13.7 1.8L20 15"/><path d="M20 19.5V15h-4.5"/>',
        user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
        shield: '<path d="M12 3.8 19 6v5.4c0 4.1-2.7 7-7 8.8-4.3-1.8-7-4.7-7-8.8V6z"/><path d="m9 12 2 2 4-4"/>',
        check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
        close: '<path d="m6 6 12 12M18 6 6 18"/>',
        alert: '<path d="M12 4.5 20 18.5H4z"/><path d="M12 9.5v4"/><path d="M12 16.2h.01"/>',
        bell: '<path d="M6.5 16.5h11c-1.1-1.2-1.5-2.4-1.5-4.5V10a4 4 0 0 0-8 0v2c0 2.1-.4 3.3-1.5 4.5Z"/><path d="M10 19a2.2 2.2 0 0 0 4 0"/>',
        memo: '<path d="M6 4.5h12v15l-3-2-3 2-3-2-3 2z"/><path d="M9 9h6M9 12.5h4"/>',
        todo: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="m8 12 2.5 2.5L16 9"/>',
        calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8 3.5v4M16 3.5v4"/>',
        project: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M4 10h16"/><path d="M9 14h6"/>',
        contacts: '<circle cx="12" cy="8.5" r="3.2"/><path d="M5.5 19a6.5 6.5 0 0 1 13 0"/>',
        mindmap: '<circle cx="6" cy="12" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="18" cy="18" r="2"/><path d="M8 11.3 16 6.8M8 12.7l8 4.5"/>',
        link: '<path d="M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.4 6.9"/><path d="M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.4-1.4"/>',
        board: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M8 15l3-3 3 2 4-4"/>',
        cloudCat: '<path d="M6.6 17.8a4 4 0 0 1-.4-7.9 5.4 5.4 0 0 1 10.4-1.4 4.2 4.2 0 0 1 .9 8.3z"/><path d="m9.4 9.9-1-1.7M14.6 9.9l1-1.7"/><path d="M9.8 13.1h.01M14.2 13.1h.01M11 15.1c.6.4 1.4.4 2 0"/>'
      };
      const sIcon = (name, size = 16) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${S_ICONS[name] || ''}</svg>`;
      const cats = [
        { id: 'kb', label: '知识库', icon: 'book' },
        { id: 'look', label: '外观', icon: 'palette' },
        { id: 'notes', label: '笔记与编辑', icon: 'pen' },
        { id: 'features', label: '功能模块', icon: 'modules' },
        { id: 'connect', label: '快捷与连接', icon: 'bolt' },
        { id: 'sync', label: '同步与数据', icon: 'sync' },
        { id: 'account', label: '账户与关于', icon: 'user' }
      ];
      const rowOf = sel => { const el = $(sel, box); return el ? el.closest('.set-row') : null; };
      const add = (parent, ...nodes) => nodes.forEach(n => { if (Array.isArray(n)) n.forEach(x => { if (x) parent.appendChild(x); }); else if (n) parent.appendChild(n); });

      // 先把原有设置节点取出来，再按新分类重新归组（节点本身与事件监听保持不变）
      const kbMgr = $('#kbMgrList', box);
      const newKbRow = rowOf('#setNewKb');
      const themeColorRow = rowOf('.accent-row');
      const themeModeRow = rowOf('[data-theme-set]');
      const chromeRow = rowOf('[data-chrome-set]');
      const docFsRow = rowOf('#docFs');
      const pageWidthRow = rowOf('#pageWidth');
      const todoStyleRow = rowOf('#todoStyle');
      const docSortRow = rowOf('#docSort');
      const statusRow = rowOf('#statusMgr');
      const aiRow = rowOf('#aiSw');
      const pasteSwRow = rowOf('#pasteImgCompress');
      const pasteQualityRow = $('#pasteImgQualityRow', box);
      const notifyRow = rowOf('#todoNotifySw');
      const calRemindRow = $('#calendarRemindRow', box);
      const calSubRow = rowOf('#calSubMgr');
      const notesRow = rowOf('#notesSw');
      const todoRow = rowOf('#todoSw');
      const hiddenCalRow = rowOf('#calendarSw');
      const scheduleRow = rowOf('#swSchedule');
      const contactsRow = rowOf('#contactsSw');
      const projectsRow = rowOf('#projectsSw');
      const mnRow = rowOf('#mnSw');
      const boardRow = rowOf('#boardSw');
      const hotkeyRow = $('.hotkey-row', box);
      const hotkeyHintRow = $('#hotkeyHintRow', box);
      const mcpSec = $('#setMcpSec', box);
      const mcpPanel = mcpSec ? $('.mcp-panel', mcpSec) : null;
      const mcpDesc = mcpSec ? $('.set-desc', mcpSec) : null;
      const mcpEnableRow = rowOf('#mcpEnabledSw');
      const syncSec = $('#setQrSyncSec', box);
      const syncModeRow = rowOf('#syncModeSeg');
      const syncLogRow = rowOf('#syncLogBtn');
      const syncLanPane = $('#syncLanPane', box);
      const syncOssPane = $('#syncOssPane', box);
      const bkRow = rowOf('#bkNow');
      const revKeepRow = rowOf('#revKeep');
      const revIntervalRow = rowOf('#revInterval');
      const revDeleteRow = rowOf('#revDelete');
      const dataUsageRow = rowOf('#btnOpenDataDir') || rowOf('#btnStoreSwitch');
      const wipeRow = rowOf('#wipe');
      const userNameRow = rowOf('#setUserName');
      const avatarRow = rowOf('#setAvatarUpload');
      const aboutRow = rowOf('.ver-badge');
      const helpRow = rowOf('#setHelp');
      const updateRow = rowOf('#setCheckUpdate');
      const sampleSwRow = rowOf('#sampleDataSw');
      const sampleDelRow = rowOf('#sampleDeleteBtn');
      const changelog = $('details.changelog', box);

      const mkPage = (cat, title, desc) => {
        const page = document.createElement('section');
        page.className = 's-page';
        page.dataset.cat = cat;
        page.innerHTML = `<div class="page-head"><h2>${esc(title)}</h2><p>${esc(desc)}</p></div>`;
        return page;
      };
      const mkSecHead = (title, note) => {
        const h = document.createElement('div');
        h.className = 'sec-head';
        h.innerHTML = `<h3>${esc(title)}</h3>${note ? `<span class="sec-note">${esc(note)}</span>` : ''}`;
        return h;
      };
      const mkGroup = (page, title, note) => {
        const group = document.createElement('div');
        group.className = 's-group';
        if (title) group.appendChild(mkSecHead(title, note));
        const card = document.createElement('div');
        card.className = 'set-card';
        group.appendChild(card);
        page.appendChild(group);
        return { group, card };
      };
      const addIco = (row, name) => {
        if (!row || row.querySelector('.row-ico')) return;
        const ico = document.createElement('span');
        ico.className = 'row-ico';
        ico.innerHTML = sIcon(name, 16);
        row.insertBefore(ico, row.firstChild);
      };

      // 1) 知识库
      const pgKb = mkPage('kb', '知识库', '知识库是一本独立的书，各自拥有文件夹、文档、标签、收藏与回收站。');
      if (kbMgr) {
        kbMgr.classList.add('set-card');
        const g = document.createElement('div');
        g.className = 's-group';
        g.appendChild(kbMgr);
        pgKb.appendChild(g);
      }
      if (newKbRow) {
        const g = mkGroup(pgKb, '');
        g.card.classList.add('kb-new-card');
        g.card.appendChild(newKbRow);
        const nk = $('#setNewKb', newKbRow);
        if (nk) nk.classList.add('primary');
      }

      // 2) 外观
      const pgLook = mkPage('look', '外观', '调整主题色、明暗模式与窗口标题栏样式，更改即时生效。');
      add(mkGroup(pgLook, '主题').card, themeColorRow, themeModeRow, chromeRow);

      // 3) 笔记与编辑
      const pgNotes = mkPage('notes', '笔记与编辑', '设置正文的阅读节奏、目录排序与编辑辅助；从外部粘贴内容时的图片处理也在这里管理。');
      add(mkGroup(pgNotes, '正文排版').card, docFsRow, pageWidthRow, todoStyleRow);
      add(mkGroup(pgNotes, '目录与内容').card, docSortRow, statusRow);
      add(mkGroup(pgNotes, '编辑辅助').card, aiRow);
      add(mkGroup(pgNotes, '粘贴与导入').card, pasteSwRow, pasteQualityRow);

      // 4) 功能模块
      const pgFeat = mkPage('features', '功能模块', '启用需要的侧栏模块；关闭只会隐藏入口，不会删除已有数据，可随时重新开启。');
      addIco(notesRow, 'memo');
      addIco(todoRow, 'todo');
      addIco(scheduleRow, 'calendar');
      addIco(contactsRow, 'contacts');
      addIco(projectsRow, 'project');
      addIco(mnRow, 'mindmap');
      addIco(boardRow, 'board');
      add(mkGroup(pgFeat, '侧栏模块').card, notesRow, todoRow, scheduleRow, contactsRow, projectsRow, mnRow, boardRow, hiddenCalRow);
      addIco(notifyRow, 'bell');
      addIco(calRemindRow, 'calendar');
      addIco(calSubRow, 'link');
      add(mkGroup(pgFeat, '提醒与日历').card, notifyRow, calRemindRow, calSubRow);

      // 5) 快捷与连接
      const pgConn = mkPage('connect', '快捷与连接', '设置全局唤起方式，以及允许外部工具访问本机笔记的 MCP 服务。');
      add(mkGroup(pgConn, '全局快捷键').card, hotkeyRow, hotkeyHintRow);
      if (mcpSec && mcpPanel) {
        const mcpHead = mkSecHead('MCP 服务');
        const h4 = mcpSec.querySelector(':scope > h4');
        if (h4) h4.remove();
        if (mcpDesc) mcpDesc.classList.add('s-caption');
        if (mcpEnableRow) mcpPanel.insertBefore(mcpEnableRow, mcpPanel.firstChild);
        mcpPanel.classList.add('set-card');
        // 保留原 #setMcpSec 节点作为新分组容器：bindMcpSettings 里持有该节点引用，
        // renderMcpSettings(sec, st) 仍能在其中找到状态、Token、日志等控件。
        mcpSec.classList.remove('set-sec');
        mcpSec.classList.add('s-group', 'mcp-group');
        mcpSec.insertBefore(mcpHead, mcpSec.firstChild);
        pgConn.appendChild(mcpSec);
      }

      // 6) 同步与数据
      const pgSync = mkPage('sync', '同步与数据', '把笔记同步到手机，并管理本机占用、历史版本与备份。');
      if (syncModeRow) add(mkGroup(pgSync, '手机同步').card, syncModeRow);
      if (syncLanPane) { syncLanPane.classList.add('set-card', 's-extra'); pgSync.appendChild(syncLanPane); }
      if (syncOssPane) { syncOssPane.classList.add('set-card', 's-extra'); pgSync.appendChild(syncOssPane); }
      if (syncLogRow) {
        const g = mkGroup(pgSync, '');
        g.card.classList.add('sync-log-card');
        g.card.appendChild(syncLogRow);
      }
      if (dataUsageRow || bkRow || revKeepRow || revIntervalRow) {
        add(mkGroup(pgSync, '数据与备份').card, dataUsageRow, bkRow, revKeepRow, revIntervalRow);
      }
      if (sampleSwRow || sampleDelRow) {
        add(mkGroup(pgSync, '示例数据').card, sampleSwRow, sampleDelRow);
      }
      if (revDeleteRow || wipeRow) {
        const g = mkGroup(pgSync, '危险操作');
        g.card.classList.add('danger-zone');
        const dh = document.createElement('div');
        dh.className = 'danger-zone-head';
        dh.innerHTML = sIcon('alert', 15) + '<b>危险操作</b><span>不可撤销，执行前建议先立即备份</span>';
        g.card.appendChild(dh);
        add(g.card, revDeleteRow, wipeRow);
        const rdb = revDeleteRow ? $('#revDelete', revDeleteRow) : null;
        if (rdb) { rdb.style.color = ''; rdb.classList.add('danger-ghost'); }
        const wb = wipeRow ? $('#wipe', wipeRow) : null;
        if (wb) { wb.style.color = ''; wb.classList.add('danger'); }
      }

      // 7) 账户与关于
      const pgAcc = mkPage('account', '账户与关于', '管理显示在侧栏顶部的个人资料，查看版本、帮助与更新记录。');
      add(mkGroup(pgAcc, '个人资料').card, userNameRow, avatarRow);
      const aboutGroup = document.createElement('div');
      aboutGroup.className = 's-group';
      aboutGroup.appendChild(mkSecHead('关于'));
      if (aboutRow) {
        aboutRow.classList.add('about-hero');
        const logo = document.createElement('span');
        logo.className = 'about-logo';
        logo.innerHTML = sIcon('cloudCat', 24);
        aboutRow.insertBefore(logo, aboutRow.firstChild);
        aboutGroup.appendChild(aboutRow);
      }
      pgAcc.appendChild(aboutGroup);
      if (updateRow) {
        const g = mkGroup(pgAcc, '');
        g.card.appendChild(updateRow);
      }
      if (helpRow) {
        const g = mkGroup(pgAcc, '');
        g.card.appendChild(helpRow);
      }
      if (changelog) pgAcc.appendChild(changelog);

      // 收集并移除旧设置容器
      const pages = [pgKb, pgLook, pgNotes, pgFeat, pgConn, pgSync, pgAcc];
      const oldTitle = Array.from(box.children).find(x => x.tagName === 'H3');
      if (oldTitle) oldTitle.remove();
      const oldActs = Array.from(box.children).find(x => x.classList && x.classList.contains('modal-acts'));
      if (oldActs) oldActs.remove();
      $$('.set-sec', box).forEach(sec => sec.remove());

      // 新建外壳：左侧分类 + 搜索，右侧页面 + 底部完成栏
      const side = document.createElement('aside');
      side.className = 's-side';
      side.innerHTML = `
        <div class="s-head"><h1>设置</h1><div class="s-sub">云猫笔记 · 桌面端</div></div>
        <label class="s-search" id="setSearchWrap">
          ${sIcon('search', 14)}
          <input id="setSearchInput" type="search" placeholder="搜索设置" aria-label="搜索设置" autocomplete="off" data-no-autofocus>
          <button type="button" class="clear" id="setSearchClear" aria-label="清空搜索">${sIcon('close', 12)}</button>
        </label>
        <nav class="s-nav" aria-label="设置分类">
          ${cats.map(c => `<button type="button" class="s-nav-item" data-cat="${c.id}">${sIcon(c.icon, 16)}<span>${c.label}</span></button>`).join('')}
        </nav>
        <div class="s-side-foot">${sIcon('shield', 13)}<span>数据仅保存在本机</span></div>`;
      const main = document.createElement('main');
      main.className = 's-body';
      main.innerHTML = `
        <div class="s-scroll" tabindex="-1">
          <div class="s-search-summary" id="setSearchSummary" hidden></div>
        </div>
        <footer class="s-foot">
          <div class="s-save">${sIcon('check', 14)}<span>更改会自动保存</span></div>
          <button type="button" class="mbtn primary s-done" data-close>完成</button>
        </footer>`;
      const scroller = $('.s-scroll', main);
      pages.forEach(p => scroller.appendChild(p));

      box.classList.remove('wide');
      box.classList.add('settings-modal');
      box.insertBefore(side, box.firstChild);
      box.appendChild(main);

      // 标记可搜索的行（只标记卡片里的设置行，动态同步面板等不参与搜索）
      pages.forEach(p => {
        $$('.set-card > .set-row, .kb-mgr-row', p).forEach(r => { r.dataset.searchRow = '1'; });
      });

      const navItems = $$('.s-nav-item', side);
      const pageEls = $$('.s-page', box);
      const searchInput = $('#setSearchInput', box);
      const searchWrap = $('#setSearchWrap', box);
      const searchClear = $('#setSearchClear', box);
      const searchSummary = $('#setSearchSummary', box);
      const showCat = id => {
        settingsLastCat = id;
        navItems.forEach(x => x.classList.toggle('on', x.dataset.cat === id));
        pageEls.forEach(p => p.classList.toggle('on', p.dataset.cat === id));
        scroller.scrollTop = 0;
      };
      const resetSearchFilter = () => {
        $$('.s-group.search-hide', box).forEach(x => x.classList.remove('search-hide'));
        $$('.search-hide', box).forEach(x => { if (x.dataset && x.dataset.searchRow) x.classList.remove('search-hide'); });
        $$('.s-page.search-empty', box).forEach(x => x.classList.remove('search-empty'));
        navItems.forEach(x => x.classList.toggle('on', x.dataset.cat === settingsLastCat));
        searchSummary.hidden = true;
        searchSummary.innerHTML = '';
      };
      const applySearch = () => {
        const raw = searchInput.value || '';
        const q = raw.trim().toLowerCase();
        searchWrap.classList.toggle('has-val', !!raw);
        box.classList.toggle('searching', !!q);
        if (!q) { resetSearchFilter(); return; }
        navItems.forEach(x => x.classList.remove('on'));
        let total = 0;
        pageEls.forEach(p => {
          let pageCount = 0;
          $$('.s-group', p).forEach(g => {
            let n = 0;
            $$('[data-search-row]', g).forEach(r => {
              const hay = ((r.dataset.searchKw || '') + ' ' + (r.textContent || '')).toLowerCase();
              const hit = hay.includes(q);
              r.classList.toggle('search-hide', !hit);
              if (hit && !r.hidden) n++;
            });
            g.classList.toggle('search-hide', n === 0);
            pageCount += n;
          });
          p.classList.toggle('search-empty', pageCount === 0);
          total += pageCount;
        });
        searchSummary.hidden = false;
        searchSummary.innerHTML = total
          ? `搜索“${esc(raw.trim())}” · 找到 <b>${total}</b> 项设置`
          : `没有找到与“${esc(raw.trim())}”匹配的设置`;
      };
      navItems.forEach(item => {
        item.onclick = () => {
          if (searchInput.value) { searchInput.value = ''; applySearch(); }
          showCat(item.dataset.cat);
        };
      });
      searchInput.addEventListener('input', applySearch);
      searchClear.onclick = e => {
        e.preventDefault();
        searchInput.value = '';
        applySearch();
        searchInput.focus();
      };
      showCat(cats.some(c => c.id === settingsLastCat) ? settingsLastCat : 'kb');
    })(b);
    // 这两个按钮只在桌面壳内渲染，浏览器里不存在
    const openDirBtn = $('#btnOpenDataDir', b);
    if (openDirBtn) openDirBtn.onclick = () => tauriInvoke('open_data_dir').catch(() => toast('打开失败'));
    // 「立即备份」保留，但桌面壳走原生快照；浏览器方案仍走文件夹备份
    const doBackupNow = async () => {
      if (inTauriShell()) {
        if (!Store.dbInfo?.ossReady) { backupAll(); return; }
        if (!await saveNow(false)) return;
        toast('正在备份…');
        try {
          const key = await tauriInvoke('backup_now');
          toast('已备份：' + key);
        } catch (e) {
          toast('备份失败：' + (e?.message || e));
        }
      } else {
        if (!backupDir) { backupAll(); return; }
        await runBackup('manual');
        updateBackupUI();
      }
    };
    // 快照仅在本次写入确认成功后开始。
    const bkNowBtn = $('#bkNow', b);
    if (bkNowBtn) bkNowBtn.onclick = doBackupNow;
    const importBtn = $('#btnImportDb', b);
    if (importBtn) importBtn.onclick = async () => {
      try {
        const picked = await window.__TAURI__.dialog.open({
          multiple: false,
          filters: [{ name: '数据库', extensions: ['db'] }]
        });
        if (!picked) return;
        if (!await saveNow(false)) return;
        Store.suspended = true;
        const n = await tauriInvoke('import_db', { path: picked });
        toast(`已导入 ${n} 篇文档，正在重新载入…`);
        setTimeout(() => location.reload(), 900);
      } catch (e) {
        Store.suspended = false;
        toast('导入失败：' + (e?.message || e));
      }
    };
    const switchBtn = $('#btnStoreSwitch', b);
    if (switchBtn) switchBtn.onclick = async () => {
      const to = Store.mode === 'sqlite' ? 'local' : 'sqlite';
      const ok = await confirmBox({
        title: to === 'sqlite' ? '切换到本地 SQLite？' : '切换到浏览器存储？',
        desc: to === 'sqlite'
          ? '当前全部笔记会写入项目目录的 cloudcat.db。手机与电脑访问同一地址即可共用这份数据。'
          : '当前全部笔记会写回浏览器本地存储。之后双击 HTML 即可离线使用，但不再与手机共享。',
        ok: '确认切换'
      });
      if (!ok) return;
      const done = await Store.migrate(to);
      if (done) {
        persist(); closeModal(); openSettings();
        toast(to === 'sqlite' ? '已切换到 SQLite 数据库' : '已切换到浏览器存储');
      }
    };
    // 备份目录选择 / OSS 模板入口已从设置面板移除（桌面壳用内置快照），
    // 对应 DOM 不再存在，旧绑定一并去掉，避免打开设置时 TypeError
    $('#bkInterval', b).onchange = async e => {
      const select = e.target, minutes = Number(select.value);
      if (!native) {
        s.backupInterval = minutes;
        if (persist()) toast('备份间隔已更新');
        return;
      }
      select.disabled = true;
      try {
        const config = await tauriInvoke('get_config');
        await tauriInvoke('save_config', { config: { ...config, auto_interval_min: minutes } });
        Store.dbInfo.autoIntervalMin = minutes;
        toast('已更新，重启应用后按新间隔执行');
      } catch (err) {
        select.value = String(Store.dbInfo.autoIntervalMin);
        toast('备份设置保存失败');
      } finally { select.disabled = false; }
    };
    $('#pageWidth', b).onchange = e => {
      state.settings.pageWidth = e.target.value;
      applyPageWidth(); persist();
      toast('正文宽度已切换');
    };
    const docSortSel = $('#docSort', b);
    if (docSortSel) docSortSel.onchange = e => {
      state.settings.docSort = e.target.value;
      persist(); renderSidebar();
      const label = (DOC_SORTS.find(x => x[0] === e.target.value) || ['', ''])[1];
      toast('文档排序：' + label);
    };
    const un = $('#setUserName', b);
    if (un) un.onchange = e => { state.settings.userName = e.target.value.trim() || '云猫笔记'; renderAccount(); persist(); toast('显示名称已更新'); };
    const upBtn = $('#setAvatarUpload', b), upFile = $('#setAvatarFile', b);
    const rmBtn = $('#setAvatarRemove', b);
    if (rmBtn) rmBtn.onclick = () => {
      state.settings.avatar = ''; renderAccount(); persist(); toast('已恢复默认头像');
    };
    if (upBtn && upFile) {
      upBtn.onclick = () => upFile.click();
      upFile.onchange = () => {
        const f = upFile.files && upFile.files[0]; if (!f) return;
        const rd = new FileReader();
        rd.onload = async () => {
          const url = await saveAssetIfDesktop(rd.result, f.name);
          state.settings.avatar = url;
          renderAccount();
          const pv = $('#setAvatarPreview', b);
          if (pv) pv.innerHTML = '<img src="' + esc(normalizeAssetUrl(url)) + '" alt="">';
          persist(); toast('头像已更新');
        };
        rd.readAsDataURL(f);
      };
    }
    const docFsSel = $('#docFs', b);
    if (docFsSel) docFsSel.onchange = e => {
      state.settings.docFontSize = +e.target.value;
      applyDocFontSize(); persist();
      toast('正文字号 ' + e.target.value + ' px');
    };
    $('#statusMgr', b).onclick = () => openStatusManager();
    $('#todoStyle', b).onchange = e => {
      state.settings.todoDoneStyle = e.target.value;
      applyTodoStyle(); persist(); toast('已更新待办样式');
    };
    $$('.accent-dot', b).forEach(btn => btn.onclick = () => {
      applyAccent(btn.dataset.acc);
      $$('.accent-dot', b).forEach(x => x.classList.toggle('on', x === btn));
      toast('主题色已切换');
    });
    $$('[data-theme-set]', b).forEach(btn => {
      btn.onclick = () => {
        setThemeMode(btn.dataset.themeSet);
        closeModal(); openSettings();
      };
    });
    $$('[data-chrome-set]', b).forEach(btn => {
      btn.onclick = () => {
        const mode = btn.dataset.chromeSet === 'classic' ? 'classic' : 'integrated';
        state.settings.windowChrome = mode;
        applyWindowChrome();
        persist();
        closeModal(); openSettings();
        toast(mode === 'classic' ? '已切换为经典独立标题栏' : '已切换为侧栏融合标题栏');
      };
    });
    // 快捷入口：展示位置 + 入口管理
    $$('[data-quick-place]', b).forEach(btn => {
      btn.onclick = () => {
        const place = btn.dataset.quickPlace;
        if (!['sidebar', 'bottom', 'both', 'none'].includes(place)) return;
        state.settings.quickEntryPlace = place;
        persist();
        closeQuickPop();
        syncQuickPlaceBtns(b);
        renderQuickEntries();
        const placeNames = { sidebar: '仅侧边栏', bottom: '仅底部快捷栏', both: '侧边栏 + 底部同时展示', none: '不显示快捷入口' };
        toast('快捷入口展示位置：' + placeNames[place]);
      };
    });
    const qMgr = $('#quickMgr', b);
    if (qMgr) {
      qMgr.addEventListener('click', e => {
        const btn = e.target.closest('[data-quick-toggle]');
        if (btn) toggleQuickEntry(btn.dataset.quickToggle);
      });
      syncQuickMgr(qMgr);
    }
    const aiSw = $('#aiSw', b);
    if (aiSw) aiSw.onchange = () => {
      state.settings.aiPanel = aiSw.checked;
      persist();
      toast(aiSw.checked ? '已在「/」面板显示智能助手' : '已隐藏智能助手');
    };
    // 桌面壳：全局快捷键设置
    const hkRec = $('#hotkeyRec', b);
    if (hkRec) {
      if (hotkeyCaptureHandler) { document.removeEventListener('keydown', hotkeyCaptureHandler, true); hotkeyCaptureHandler = null; }
      updateHotkeyUI();
      hkRec.onclick = () => {
        if (!inTauriShell() || state.settings.globalHotkeyOn === false || hkRec.dataset.recording === '1') return;
        hkRec.dataset.recording = '1';
        updateHotkeyUI();
        hotkeyCaptureHandler = ev => {
          if (!hkRec.isConnected) { stopHotkeyCapture(); ev.preventDefault(); return; }
          ev.preventDefault();
          ev.stopPropagation();
          if (ev.code === 'Escape' && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !ev.shiftKey) { stopHotkeyCapture(); return; }
          if (/^(Meta|Control|Alt|Shift)(Left|Right)$/.test(ev.code || '')) return;
          const combo = hotkeyFromEvent(ev);
          if (!combo) { settingsHotkeyMsg = '请同时按住 ⌘ / ⌃ / ⌥ 中至少一个修饰键，再按一个主按键'; updateHotkeyUI(); return; }
          state.settings.globalHotkey = combo;
          state.settings.globalHotkeyOn = true;
          settingsHotkeyMsg = '';
          persist();
          stopHotkeyCapture();
          syncGlobalHotkey();
        };
        document.addEventListener('keydown', hotkeyCaptureHandler, true);
      };
      const hkSw = $('#globalHotkeySw', b);
      if (hkSw) hkSw.onchange = () => {
        state.settings.globalHotkeyOn = hkSw.checked;
        settingsHotkeyMsg = '';
        persist();
        if (!hkSw.checked && hkRec.dataset.recording === '1') stopHotkeyCapture();
        syncGlobalHotkey();
        toast(hkSw.checked ? '已开启全局快捷键 ' + hotkeyLabel(state.settings.globalHotkey || DEFAULT_HOTKEY) : '已关闭全局快捷键');
      };
      const hkReset = $('#hotkeyReset', b);
      if (hkReset) hkReset.onclick = () => {
        state.settings.globalHotkey = DEFAULT_HOTKEY;
        state.settings.globalHotkeyOn = true;
        settingsHotkeyMsg = '';
        persist();
        if (hkRec.dataset.recording === '1') stopHotkeyCapture();
        syncGlobalHotkey();
        toast('已恢复默认快捷键 ' + hotkeyLabel(DEFAULT_HOTKEY));
      };
    }
    const notifySw = $('#todoNotifySw', b);
    if (notifySw) notifySw.onchange = () => {
      state.settings.todoNotifyOn = notifySw.checked;
      persist();
      if (!notifySw.checked) clearInternalNotifications();
      scheduleNativeTodoNotifications();
      if (notifySw.checked) scheduleReminderCheck(300);
      toast(notifySw.checked ? '已开启待办到期提醒（系统通知）' : '已关闭待办到期提醒');
    };
    const notifyTest = $('#todoNotifyTest', b);
    if (notifyTest) notifyTest.onclick = () => {
      showTodoNotifyTest();
      toast('已弹出测试提醒');
    };
    const calendarRemindSw = $('#calendarRemindSw', b);
    if (calendarRemindSw) calendarRemindSw.onchange = () => {
      state.settings.calendarRemindOn = calendarRemindSw.checked;
      persist();
      calendarRemindWarned = false;
      refreshCalendarRemindStatusUI();
      scheduleNativeTodoNotifications();
      toast(calendarRemindSw.checked ? '已开启系统日历提醒（应用退出后也会提醒）' : '已关闭系统日历提醒，并清理已写入的日历事件');
    };
    try { refreshCalendarRemindStatusUI(); } catch (e) { }
    const picSw = $('#pasteImgCompress', b), picQ = $('#pasteImgQuality', b);
    const syncPasteCompress = () => {
      const on = state.settings.pasteImageCompress !== false;
      if (picSw) picSw.checked = on;
      if (picQ) { picQ.disabled = !on; picQ.value = String(pasteImgQualityPct()); }
      const row = $('#pasteImgQualityRow', b);
      if (row) row.style.opacity = on ? '' : '0.55';
    };
    if (picSw) picSw.onchange = () => {
      state.settings.pasteImageCompress = picSw.checked;
      persist(); syncPasteCompress();
      toast(picSw.checked ? '已开启外部文档图片自动压缩' : '已关闭外部文档图片自动压缩');
    };
    if (picQ) picQ.onchange = () => {
      state.settings.pasteImageQuality = +picQ.value || 80;
      persist();
      toast('图片压缩质量：' + picQ.value + '%');
    };
    syncPasteCompress();
    const bindSw = (id, key, onMsg, offMsg) => {
      const sw = $('#' + id, b);
      if (!sw) return;
      sw.onchange = () => {
        state.settings[key] = sw.checked;
        persist();
        if (typeof renderSidebar === 'function') renderSidebar();
        try { refreshQuickMgr(b); } catch (e) { }
        toast(sw.checked ? onMsg : offMsg);
      };
    };
    bindSw('notesSw', 'quickNotesOn', '已开启小记', '已关闭小记');
    bindSw('todoSw', 'todoBoardOn', '已开启待办清单', '已关闭待办清单');
    bindSw('calendarSw', 'calendarOn', '已开启日历', '已关闭日历');
    bindSw('contactsSw', 'contactsOn', '已开启联系人', '已关闭联系人');
    bindSw('projectsSw', 'projectsOn', '已开启项目', '已关闭项目');
    bindSw('mnSw', 'mindnoteOn', '已开启思维笔记', '已关闭思维笔记');
    bindSw('boardSw', 'boardOn', '已开启画板', '已关闭画板');
    const sampleSw = $('#sampleDataSw', b);
    if (sampleSw) sampleSw.onchange = () => { toggleSampleData(!!sampleSw.checked); };
    const sampleDel = $('#sampleDeleteBtn', b);
    if (sampleDel) sampleDel.onclick = () => { toggleSampleData(false); };
    const setHelpBtn = $('#setHelp', b);
    if (setHelpBtn) setHelpBtn.onclick = () => { closeModal(); openHelp(); };
    const setUpdateBtn = $('#setCheckUpdate', b);
    if (setUpdateBtn) setUpdateBtn.onclick = () => checkDesktopUpdate(setUpdateBtn);
    $('#revKeep', b).onchange = e => { state.settings.revKeep = +e.target.value; pruneRevs(); persist(); renderHistory(); };
    $('#revInterval', b).onchange = e => { state.settings.revInterval = +e.target.value; persist(); };
    const revDel = $('#revDelete', b);
    if (revDel) revDel.onclick = async () => {
      const n = (state.revisions || []).length;
      if (!n) { toast('没有历史版本可删除'); return; }
      const yes = await confirmBox({
        title: '删除历史版本',
        desc: `将删除全部 ${n} 个自动存档（不影响现有文档），不可恢复。`,
        ok: '删除'
      });
      if (!yes) return;
      state.revisions = [];
      persist();
      if ($('#historyDrawer').classList.contains('show')) renderHistory();
      openSettings();
      toast(`已删除 ${n} 个历史版本`);
    };
    const pwaInstallBtn = $('#pwaInstall', b); if (pwaInstallBtn) pwaInstallBtn.onclick = doInstall;
    // 导入旧数据 / 本地存储 / 批量导出模块已移除，绑定做空值保护
    const ex = $('#dataExport', b); if (ex) ex.onclick = backupAll;
    const im = $('#dataImport', b); if (im) im.onclick = () => { closeModal(); restoreAll(); };
    const ma = $('#mdAll', b); if (ma) ma.onclick = exportAllMarkdown;
    $('#wipe', b).onclick = async () => {
      const ok = await confirmBox({ title: '重置笔记？', desc: '所有笔记、待办、小记、日程、历史版本与偏好将恢复初始状态，无法撤销。独立联系人、附件文件和 OSS 配置会保留。', ok: '确认重置' });
      if (!ok) return;
      // 先排空旧写入，再提交重置。重载时禁止卸载事件把旧状态写回。
      if (!await saveNow(false)) return;
      Store.suspended = true;
      const fresh = defaultState();
      try {
        if (Store.mode === 'local') {
          if (!Store.shadow(fresh)) throw new Error('reset');
        } else {
          await Store.write(fresh);
          try { localStorage.removeItem(KEY); } catch (_) {}
        }
        location.reload();
      } catch (_) {
        Store.suspended = false;
        toast('重置失败，当前笔记仍保留');
      }
    };
    $$('[data-close]', b).forEach(x => x.onclick = closeModal);
    updateBackupUI();
  }, { wide: true });
}

/* =========================================================
   块菜单（转化为 / 缩进 / 在下方添加 …）
   ========================================================= */
const COMPLEX_BLOCKS = '.table-blk,.cv-blk,.mm-blk,.fc-blk,.wb-blk,.db-blk,.img-blk,.file-blk';
function closeBlockMenu() {
  $$('.blk-menu,.bm-sub').forEach(m => m.remove());
}
function openSubMenu(itemEl, html) {
  $$('.bm-sub').forEach(s => s.remove());
  const sub = document.createElement('div');
  sub.className = 'bm-sub';
  sub.innerHTML = html;
  document.body.appendChild(sub);
  const r = itemEl.getBoundingClientRect();
  let left = r.right + 4;
  if (left + sub.offsetWidth > innerWidth - 12) left = r.left - sub.offsetWidth - 4;
  sub.style.left = Math.max(8, left) + 'px';
  sub.style.top = Math.min(Math.max(8, r.top - 6), innerHeight - sub.offsetHeight - 12) + 'px';
  return sub;
}
function convertBlock(block, type) {
  if (!block || !block.parentNode) return;
  const html = block.innerHTML;
  const text = (block.innerText || '').trim();
  const mk = (tag, inner) => { const e = document.createElement(tag); if (inner != null) e.innerHTML = inner; return e; };
  let el = null;
  switch (type) {
    case 'p': el = mk('p', html || '<br>'); break;
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
      el = mk(type, text ? esc(text) : '<br>'); break;
    case 'ul': el = mk('ul', '<li>' + (esc(text) || '<br>') + '</li>'); break;
    case 'ol': el = mk('ol', '<li>' + (esc(text) || '<br>') + '</li>'); break;
    case 'todo':
      el = document.createElement('div');
      el.className = 'todo-item';
      el.innerHTML = '<span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true">' + (esc(text) || '<br>') + '</div>';
      break;
    case 'code': el = blockCode(block.dataset.lang || 'javascript', text); break;
    case 'quote': el = mk('blockquote', html || '<br>'); break;
    case 'callout': el = blockCallout('tip'); $('.c-body', el).innerHTML = html || '<br>'; break;
    case 'fold':
      el = blockFold();
      $('summary', el).textContent = text.slice(0, 30) || '折叠块';
      $('.fold-body', el).innerHTML = '<p>' + (html || '<br>') + '</p>';
      break;
    case 'divider': el = document.createElement('hr'); break;
  }
  if (!el) return;
  block.replaceWith(el);
  initBlock(el);
  UndoStack.snap(true);
  if (el.classList && el.classList.contains('todo-item')) bindTodo(el);
  if (el.tagName === 'HR') {
    const p = emptyP();
    el.after(p);
    placeCaretAtStart(p);
  } else {
    placeCaretAtStart(el);
  }
  markDirty();
  buildOutlineSoon();
  toast('已转化');
}
function blockIndent(block, dir) {
  const li = block.matches && block.matches('li') ? block : (block.querySelector ? block.querySelector('li') : null);
  const target = li || block;
  const cur = parseFloat(target.style.marginLeft) || 0;
  const next = Math.max(0, cur + (dir === 'in' ? 24 : -24));
  target.style.marginLeft = next ? next + 'px' : '';
  markDirty();
}
function openBlockMenu(block, anchor, pos) {
  closeBlockMenu();
  if (!block) return;
  const complex = block.matches(COMPLEX_BLOCKS);
  const menu = document.createElement('div');
  menu.className = 'blk-menu bm-pop';
  menu.innerHTML = `
    <div class="bm-item ${complex ? 'disabled' : ''}" data-sub="convert"><span class="bm-ico">${MI.convert}</span>转化为<span class="bm-arrow">›</span></div>
    <div class="bm-sep"></div>
    <div class="bm-item" data-act="delete"><span class="bm-ico">${MI.trash}</span>删除</div>
    <div class="bm-item" data-act="copy"><span class="bm-ico">${MI.copy}</span>复制</div>
    <div class="bm-item" data-act="cut"><span class="bm-ico">${MI.cut}</span>剪切</div>
    <div class="bm-sep"></div>
    <div class="bm-item" data-act="up"><span class="bm-ico">${MI.up}</span>上移</div>
    <div class="bm-item" data-act="down"><span class="bm-ico">${MI.down}</span>下移</div>
    <div class="bm-item" data-sub="indent"><span class="bm-ico">${MI.indent}</span>缩进<span class="bm-arrow">›</span></div>
    <div class="bm-item" data-act="copylink"><span class="bm-ico">${MI.link}</span>复制链接</div>
    <div class="bm-sep"></div>
    <div class="bm-item" data-sub="add"><span class="bm-ico">${MI.add}</span>在下方添加<span class="bm-arrow">›</span></div>`;
  document.body.appendChild(menu);
  if (pos) {
    menu.style.left = Math.max(8, Math.min(pos.x, innerWidth - menu.offsetWidth - 12)) + 'px';
    menu.style.top = Math.max(8, Math.min(pos.y, innerHeight - menu.offsetHeight - 12)) + 'px';
  } else {
    const r = anchor.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 12)) + 'px';
    menu.style.top = Math.max(8, Math.min(r.top, innerHeight - menu.offsetHeight - 12)) + 'px';
  }

  const convHTML = `
    <div class="bm-grid">
      ${['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map(h => `<button data-conv="${h}">H${h[1]}</button>`).join('')}
    </div>
    <div class="bm-label">块类型</div>
    <div class="bm-item" data-conv="p"><span class="bm-ico" style="font-weight:600;font-size:12.5px">T</span>正文</div>
    <div class="bm-item" data-conv="ul"><span class="bm-ico">${ICONS.ul}</span>无序列表</div>
    <div class="bm-item" data-conv="ol"><span class="bm-ico">${ICONS.ol}</span>有序列表</div>
    <div class="bm-item" data-conv="todo"><span class="bm-ico">${ICONS.todo}</span>待办</div>
    <div class="bm-item" data-conv="code"><span class="bm-ico">${ICONS.code}</span>代码块</div>
    <div class="bm-item" data-conv="quote"><span class="bm-ico">${ICONS.quote}</span>引用</div>
    <div class="bm-item" data-conv="callout"><span class="bm-ico">${ICONS.callout}</span>高亮块</div>
    <div class="bm-item" data-conv="fold"><span class="bm-ico">${ICONS.fold}</span>折叠块</div>
    <div class="bm-item" data-conv="divider"><span class="bm-ico">${ICONS.hr}</span>分割线</div>`;

  $$('.bm-item[data-sub]', menu).forEach(item => {
    item.addEventListener('mouseenter', () => {
      const kind = item.dataset.sub;
      if (kind === 'convert') {
        const sub = openSubMenu(item, convHTML);
        $$('[data-conv]', sub).forEach(b => b.onclick = () => { closeBlockMenu(); convertBlock(block, b.dataset.conv); });
      } else if (kind === 'indent') {
        const sub = openSubMenu(item, `
          <div class="bm-item" data-ind="in"><span class="bm-ico">${MI.indent}</span>增加缩进</div>
          <div class="bm-item" data-ind="out"><span class="bm-ico">${MI.up}</span>减少缩进</div>`);
        $$('[data-ind]', sub).forEach(b => b.onclick = () => { closeBlockMenu(); blockIndent(block, b.dataset.ind); });
      } else if (kind === 'add') {
        const sub = openSubMenu(item, `
          <div class="bm-item" data-add="p"><span class="bm-ico" style="font-weight:600;font-size:12.5px">T</span>文本段落</div>
          <div class="bm-item" data-add="todo"><span class="bm-ico">${ICONS.todo}</span>待办</div>
          <div class="bm-item" data-add="table"><span class="bm-ico">${ICONS.table}</span>表格</div>
          <div class="bm-item" data-add="divider"><span class="bm-ico">${ICONS.hr}</span>分割线</div>
          <div class="bm-item" data-add="fold"><span class="bm-ico">${ICONS.fold}</span>折叠块</div>
          <div class="bm-item" data-add="slash"><span class="bm-ico">${MI.add}</span>打开插入面板</div>`);
        $$('[data-add]', sub).forEach(b => b.onclick = () => {
          closeBlockMenu();
          addBelow(block, b.dataset.add);
        });
      }
    });
    item.addEventListener('mouseleave', () => {
      // 移出到菜单外才收起子菜单
      setTimeout(() => {
        const sub = $('.bm-sub');
        if (sub && !sub.matches(':hover') && !item.matches(':hover')) sub.remove();
      }, 220);
    });
  });

  $$('.bm-item[data-act]', menu).forEach(item => {
    item.onclick = () => {
      const act = item.dataset.act;
      closeBlockMenu();
      if (act === 'delete') {
        const p = emptyP();
        block.replaceWith(p);
        placeCaretAtStart(p);
        markDirty(); buildOutlineSoon();
      } else if (act === 'copy') {
        // 复制到系统剪贴板（不再在当前文档里重复插入一份）；粘贴到其他笔记可还原块结构
        const { html, text } = blockCopyHTML(block);
        copyHTMLToClipboard(html, text, () => toast('已复制，可粘贴到其他笔记'));
      } else if (act === 'cut') {
        // 剪切：同样写入富文本剪贴板，方便跨笔记移动表格/代码块等
        const { html, text } = blockCopyHTML(block);
        copyHTMLToClipboard(html, text);
        const p = emptyP();
        block.replaceWith(p);
        placeCaretAtStart(p);
        markDirty(); buildOutlineSoon();
        toast('已剪切');
      } else if (act === 'up') {
        const p = block.previousElementSibling;
        if (p) { p.before(block); markDirty(); buildOutlineSoon(); }
      } else if (act === 'down') {
        const n = block.nextElementSibling;
        if (n) { n.after(block); markDirty(); buildOutlineSoon(); }
      } else if (act === 'copylink') {
        // 标题块复制可读的锚点链接（#h=标题），其他块复制区块链接（#b=id）
        const isHead = /^H[1-6]$/.test(block.tagName);
        const headText = (block.textContent || '').trim();
        const hash = (isHead && headText)
          ? '#h=' + encodeURIComponent(headText)
          : '#b=' + blockBid(block);
        const url = location.origin + location.pathname + hash;
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).catch(() => fallbackCopy(url));
        else fallbackCopy(url);
        toast(isHead ? '已复制标题锚点链接' : '已复制区块链接（粘到正文即可跳转）');
      }
      UndoStack.snap(true);
    };
  });

  setTimeout(() => {
    const off = e => {
      if (!e.target.closest('.blk-menu') && !e.target.closest('.bm-sub')) {
        closeBlockMenu();
        document.removeEventListener('mousedown', off);
      }
    };
    document.addEventListener('mousedown', off);
  }, 0);
}
function addBelow(block, kind) {
  let el = null;
  if (kind === 'p') el = emptyP();
  else if (kind === 'todo') {
    el = document.createElement('div');
    el.className = 'todo-item';
    el.innerHTML = '<span class="todo-box" contenteditable="false"></span><div class="todo-text" contenteditable="true"><br></div>';
  } else if (kind === 'table') el = blockTable(3, 3);
  else if (kind === 'divider') el = document.createElement('hr');
  else if (kind === 'fold') el = blockFold();
  else if (kind === 'slash') {
    const p = emptyP();
    block.after(p);
    placeCaretAtStart(p);
    editor().focus();
    document.execCommand('insertText', false, '/');
    openSlash();
    markDirty();
    return;
  }
  if (!el) return;
  block.after(el);
  initBlock(el);
  if (el.classList && el.classList.contains('todo-item')) bindTodo(el);
  if (el.tagName === 'HR') {
    const p = emptyP();
    el.after(p);
    placeCaretAtStart(p);
  } else {
    const target = $('.todo-text', el) || el;
    placeCaretAtStart(target);
  }
  markDirty();
}

/* =========================================================
   块拖拽手柄
   ========================================================= */
/* 块左侧的类型标识：标题显示 H1-H6，普通段落显示 T，表格/代码/看板等显示对应图标 */
/* 统一的轻量 tooltip：读 data-tip，hover 时在元素下方浮现 */
function initTipLayer() {
  if ($('#tipLayer')) return;
  const tip = document.createElement('div');
  tip.id = 'tipLayer';
  tip.className = 'tip-layer';
  document.body.appendChild(tip);
  let cur = null;
  const show = el => {
    const t = el && el.getAttribute && el.getAttribute('data-tip');
    if (!t) return;
    cur = el;
    tip.textContent = t;
    const r = el.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(r.left + r.width / 2 - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 8)) + 'px';
    tip.style.top = (r.top - tip.offsetHeight - 6) + 'px';
    tip.classList.add('show');
  };
  const hide = () => { cur = null; tip.classList.remove('show'); };
  document.addEventListener('mouseover', e => {
    const el = e.target.closest('[data-tip]');
    // 窄图标条 / 插入面板按钮自带 CSS 浮层提示，别再叠一层统一 tooltip（会出现双提示）
    if (el && (el.classList.contains('mr-btn') || el.classList.contains('icon-cell') || el.classList.contains('fmt-cell'))) { hide(); return; }
    if (el) show(el); else if (cur && !e.target.closest('#tipLayer')) hide();
  });
  document.addEventListener('mousedown', hide);
  window.addEventListener('scroll', hide, true);
}
function blockTypeBadge(blk) {
  const tag = blk.tagName;
  if (/^H[1-6]$/.test(tag)) return { html: 'H' + tag[1], label: tag[1] + ' 级标题', cls: '' };
  if (blk.classList.contains('table-blk')) return { html: IC('table'), label: '表格', cls: 'tbl' };
  if (blk.classList.contains('db-blk')) return { html: IC('database'), label: '数据表', cls: 'tbl' };
  if (blk.classList.contains('code-blk')) return { html: IC('code'), label: '代码块', cls: '' };
  if (blk.classList.contains('callout')) return { html: IC('callout'), label: '提示块', cls: '' };
  if (blk.classList.contains('col-blk')) return { html: ICONS.columns, label: '分栏', cls: 'lst' };
  if (blk.classList.contains('cv-blk')) return { html: ICONS.board || IC('whiteboard'), label: '画板', cls: 'cv' };
  if (blk.classList.contains('toc-blk')) return { html: IC('folder'), label: '目录', cls: '' };
  // 列表块用专用图标：有序 = 123+横线，无序 = 圆点+横线（与工具栏同一套）
  if (tag === 'OL') return { html: ICONS.ol, label: '有序列表', cls: 'lst' };
  if (tag === 'UL') return { html: ICONS.ul, label: '无序列表', cls: 'lst' };
  if (tag === 'LI') return { html: blk.parentElement && blk.parentElement.tagName === 'OL' ? ICONS.ol : ICONS.ul, label: '列表项', cls: 'lst' };
  if (tag === 'BLOCKQUOTE') return { html: IC('quote'), label: '引用', cls: '' };
  if (blk.classList.contains('img-blk')) return { html: IC('image'), label: '图片', cls: '' };
  if (blk.classList.contains('todo-item')) return { html: IC('task'), label: '待办', cls: '' };
  if (tag === 'HR') return { html: IC('divider'), label: '分割线', cls: '' };
  return { html: 'T', label: '正文', cls: 't' };
}
function initBlockHandle() {
  const ed = editor();
  const handle = $('#blkHandle');
  const line = $('#dropLine');
  let hover = null, dragEl = null, dropBefore = null;
  // 悬停左侧功能图标（块手柄）时，给当前块区域加浅蓝色背景高亮
  let hlBlk = null, hoverHl = null;
  const setBlkHighlight = blk => {
    // 只高亮具体内容块，绝不把编辑器/文档容器整体染色
    if (blk && (blk === ed || blk.id === 'editor' || (blk.classList && (blk.classList.contains('doc-inner') || blk.classList.contains('doc-wrap'))))) blk = null;
    if (hlBlk === blk) return;
    if (hlBlk) hlBlk.classList.remove('blk-hover');
    hlBlk = blk || null;
    if (hlBlk) hlBlk.classList.add('blk-hover');
  };

  // ---- 指针跟随：单个 mousemove + requestAnimationFrame 合帧 ----
  // 原实现每帧都做 caretRangeFromPoint / getBoundingClientRect / 全量 selector 查询，
  // 这几项都会强制同步布局，直接导致「鼠标不跟手」。这里改为：只记录坐标，
  // 每帧最多处理一次；布局与类型图标做缓存，只有换块或换行才重算。
  let numTip = null, lastHotLi = null;
  let hoverTipEl = null, tipOn = false;
  let pending = null, rafId = 0;
  const badgeCache = new Map();          // 块类型 → 图标 HTML（避免重复拼 SVG）
  let rectCache = new Map();             // 块 → rect（每帧失效）
  let cacheFrame = -1;
  const rectOf = el => {
    if (cacheFrame !== curFrame) { rectCache = new Map(); cacheFrame = curFrame; }
    let r = rectCache.get(el);
    if (!r) { r = el.getBoundingClientRect(); rectCache.set(el, r); }
    return r;
  };
  let curFrame = 0;
  let lastBadgeBlk = null;

  const badgeOf = blk => {
    const tag = blk.tagName;
    const key = tag + '|' + (blk.className || '');
    let v = badgeCache.get(key);
    if (!v) { v = blockTypeBadge(blk); badgeCache.set(key, v); }
    return v;
  };
  // 解析指针所在的具体语义块（用于手柄定位/类型徽标/悬停高亮）：
  // 外部粘贴的文档常被包在根容器 div 中，若直接用顶层容器计算会与当前行错位半行。
  const SEMANTIC_BLK_SEL = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,hr,.table-blk,.code-blk,.callout,.todo-item,.db-blk,.img-blk,.file-blk,.toc-blk,.col-blk,.cv-blk,.ace-line';
  const semanticAnchor = (target, blk) => {
    if (!target || !target.closest) return blk;
    // 表格单元格内部的组件：按组件本身定位/取类型图标（与表格外悬停一致），不再一律返回整张表格
    const td = target.closest('#editor td, #editor th');
    if (td) {
      const innerHead = target.closest('#editor h1,#editor h2,#editor h3,#editor h4,#editor h5,#editor h6');
      if (innerHead && td.contains(innerHead)) return innerHead;
      const innerComplex = target.closest('#editor .code-blk,#editor .callout,#editor .todo-item,#editor .db-blk,#editor .img-blk,#editor .file-blk,#editor .toc-blk,#editor .col-blk,#editor .cv-blk');
      if (innerComplex && td.contains(innerComplex)) return innerComplex;
      const innerLi = target.closest('#editor li');
      if (innerLi && td.contains(innerLi)) return innerLi;
      const innerBasic = target.closest('#editor p,#editor blockquote,#editor .ace-line,#editor hr');
      if (innerBasic && td.contains(innerBasic)) return innerBasic;
      return td;
    }
    const tbl = target.closest('#editor .table-blk');
    if (tbl) return tbl;
    const head = target.closest('#editor h1,#editor h2,#editor h3,#editor h4,#editor h5,#editor h6');
    if (head) return head;
    const complex = target.closest('#editor .code-blk,#editor .callout,#editor .todo-item,#editor .db-blk,#editor .img-blk,#editor .file-blk,#editor .toc-blk,#editor .col-blk,#editor .cv-blk');
    if (complex) return complex;
    const li = target.closest('#editor li');
    if (li) return li;
    const basic = target.closest('#editor p,#editor blockquote,#editor .ace-line,#editor hr');
    if (basic) return basic;
    // 纯文本 div（外部文档段落 / 容器内块）：取最近的没有块级子元素的 div
    const div = target.closest('#editor div');
    if (div && !div.querySelector('h1,h2,h3,h4,h5,h6,p,li,ul,ol,table,blockquote,div')) return div;
    return blk;
  };

  const hideTip = () => {
    if (!tipOn) return;
    tipOn = false;
    if (numTip) numTip.classList.remove('show');
    if (lastHotLi) { lastHotLi.classList.remove('num-hot'); lastHotLi = null; }
  };

  // 手柄悬停保护：鼠标从内容块移向左侧功能图标时会经过空白/其他行，
  // 不能立刻把图标隐藏或跳到别的块，否则还没点到就消失了。
  let hideTimer = 0;
  const lastPtr = { x: -9999, y: -9999 };
  const cancelHide = () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; } };
  const nearHandle = (x, y, pad = 16) => {
    const hr = handle.getBoundingClientRect();
    return x >= hr.left - pad && x <= hr.right + pad && y >= hr.top - pad && y <= hr.bottom + pad;
  };
  const inHoverCorridor = (x, y, pad = 10) => {
    if (!hoverHl || !hoverHl.isConnected || !handle.classList.contains('show')) return false;
    const ar = hoverHl.getBoundingClientRect();
    const hr = handle.getBoundingClientRect();
    // 只保护「当前块左侧 → 手柄」的通道；块内部移动仍按行正常更新手柄
    return x >= hr.left - pad && x <= ar.left + 2
      && y >= Math.min(ar.top, hr.top) - pad && y <= Math.max(ar.bottom, hr.bottom) + pad;
  };
  const hideHandleNow = () => {
    cancelHide();
    handle.classList.remove('show');
    setBlkHighlight(null);
  };
  const scheduleHideHandle = (ms = 260) => {
    cancelHide();
    hideTimer = setTimeout(() => {
      hideTimer = 0;
      if (dragEl) return;
      if (handle.matches(':hover') || nearHandle(lastPtr.x, lastPtr.y, 18)) return;
      handle.classList.remove('show');
      setBlkHighlight(null);
    }, ms);
  };

  const process = () => {
    rafId = 0;
    const p = pending; pending = null;
    // 拖拽残留保护：拖拽被取消/中断时 dragend 不一定触发，
    // 一旦 dragEl 卡住，手柄就再也不显示（表现为「鼠标移到行，前面不出功能点」）。
    if (dragEl && p && p.buttons === 0) {
      dragEl.style.opacity = '';
      dragEl = null; dropBefore = null;
      line.classList.remove('show');
      document.body.style.cursor = '';
    }
    if (!p || dragEl) return;
    const { x, y, target, buttons } = p;
    lastPtr.x = x; lastPtr.y = y;
    // 指针沿「当前块 → 左侧手柄」通道移动时，保持当前手柄不动、不消失，保证可点击
    if (handle.classList.contains('show') && inHoverCorridor(x, y, 12)) { cancelHide(); return; }
    const ty = $('#bhType');

    // 1) 序号热区（竖条很窄，先判 x 再判 y，避免无谓布局）
    const li = target && target.closest ? target.closest('#editor li') : null;
    const liParentOl = li && li.parentElement && li.parentElement.tagName === 'OL';
    const liHasHead = !!(li && li.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6'));
    if (li && liParentOl && !liHasHead) {
      const lr = rectOf(li);
      const inHot = x >= lr.left - 34 && x < lr.left + 4 && y >= lr.top && y <= lr.bottom;
      if (inHot) {
        if (!numTip) {
          numTip = document.createElement('div');
          numTip.className = 'num-tip';
          numTip.textContent = '设置编号';
          document.body.appendChild(numTip);
        }
        if (numTip.dataset.x !== String(Math.round(lr.left)) || numTip.dataset.y !== String(Math.round(lr.top))) {
          numTip.style.left = Math.max(8, lr.left - 34) + 'px';
          numTip.style.top = (lr.top - 30) + 'px';
          numTip.dataset.x = String(Math.round(lr.left));
          numTip.dataset.y = String(Math.round(lr.top));
        }
        numTip.classList.add('show');
        tipOn = true;
        if (lastHotLi !== li) {
          if (lastHotLi) lastHotLi.classList.remove('num-hot');
          li.classList.add('num-hot');
          lastHotLi = li;
        }
      } else hideTip();
    } else hideTip();

    // 2) 块手柄：表格内一律定位到整张表格的左上角（一个表格只显示一个功能图标），
    //    不再跟随光标所在的单元格——否则每个单元格悬停都会冒出手柄
    let blk = target && target.closest ? target.closest('#editor > *') : null;
    const tblBlk = target && target.closest ? target.closest('#editor .table-blk') : null;
    const cell = tblBlk ? null : (target && target.closest ? target.closest('#editor td, #editor th') : null);
    if (tblBlk) blk = tblBlk;
    else if (cell && target) {
      const start = target.nodeType === 1 ? target : target.parentElement;
      const inner = start && start.closest ? start.closest('p,div,h1,h2,h3,h4,h5,h6,li,blockquote,ul,ol') : null;
      if (inner && inner !== cell && cell.contains(inner)) blk = inner;
    }
    if (!blk) { scheduleHideHandle(240); return; }
    // 优先用指针所在的具体语义块定位与判定类型；顶层容器（如外部文档根 div）本身不作为锚点
    const anchorBlk = semanticAnchor(target, blk) || blk;
    const topSemantic = anchorBlk === blk && blk.matches && blk.matches(SEMANTIC_BLK_SEL);
    hover = topSemantic ? blk : anchorBlk;
    const r = rectOf(anchorBlk);
    // 多行块才需要算「光标在第几行」；单行块直接用块本身，省掉昂贵的 range 查询
    let lineTop = r.top, lineH = Math.min(44, r.height || 28);
    const inCell = !!(anchorBlk.closest && anchorBlk.closest('td,th'));
    if (anchorBlk.matches && anchorBlk.matches('.table-blk')) {
      // 整张表格的块手柄固定定位在表格左上角
      lineTop = r.top;
      lineH = Math.min(28, r.height || 28);
    } else if (r.height > 34) {
      const lh = parseFloat(getComputedStyle(anchorBlk).lineHeight) || 26;
      const idx = Math.max(0, Math.floor((y - r.top) / lh));
      lineH = Math.min(lh, r.height);
      lineTop = r.top + idx * lh;
    }
    const hh = inCell ? Math.max(20, Math.min(lineH, 30)) : Math.max(24, Math.min(lineH + 2, 36));
    const top = Math.round(lineTop + (lineH - hh) / 2);
    // 手柄不能跑出编辑区（.doc-inner 的内容容器）：超宽缩进块（表格/列表内）左移后要夹回容器左边界
    const di = document.querySelector('#docWrap .doc-inner');
    const minLeft = di ? Math.round(di.getBoundingClientRect().left) + 4 : 6;
    const hw = (handle.offsetWidth || 40);
    const left = Math.max(minLeft, Math.round(r.left - 30 - hw));   // 与折叠按钮留约 8px 间隙
    if (handle.dataset.top !== String(top) || handle.dataset.left !== String(left) || handle.dataset.h !== String(hh)) {
      handle.style.height = hh + 'px';
      handle.style.top = top + 'px';
      handle.style.left = left + 'px';
      handle.dataset.top = String(top); handle.dataset.left = String(left); handle.dataset.h = String(hh);
    }
    // 类型徽标直接使用语义锚点（标题/列表项/表格块/代码块/待办等）
    const badgeBlk = anchorBlk;
    if (ty && lastBadgeBlk !== badgeBlk) {
      const info = badgeOf(badgeBlk);
      ty.className = 'bh-type' + (info.cls ? ' ' + info.cls : '');
      ty.innerHTML = info.html;
      ty.title = info.label;
      lastBadgeBlk = badgeBlk;
    }
    // 高亮目标：语义锚点（标题/段落/列表项/表格块等），不染整篇容器
    hoverHl = anchorBlk;
    cancelHide();
    handle.classList.add('show');
  };

  ed.addEventListener('mousemove', e => {
    if (dragEl) return;
    lastPtr.x = e.clientX; lastPtr.y = e.clientY;
    pending = { x: e.clientX, y: e.clientY, target: e.target, buttons: e.buttons };
    if (!rafId) { curFrame++; rafId = requestAnimationFrame(process); }
  }, { passive: true });
  ed.addEventListener('mouseleave', () => { scheduleHideHandle(420); });
  // 鼠标移出编辑区后仍可能在去往手柄的路上：记录全局坐标，靠近手柄就取消隐藏
  document.addEventListener('mousemove', e => {
    lastPtr.x = e.clientX; lastPtr.y = e.clientY;
    if (hideTimer && nearHandle(e.clientX, e.clientY, 18)) cancelHide();
  }, { passive: true });
  handle.addEventListener('mouseenter', () => {
    cancelHide();
    handle.classList.add('show');
    if (hoverHl || hover) setBlkHighlight(hoverHl || hover);
  });
  handle.addEventListener('mouseleave', () => { scheduleHideHandle(180); });
  window.addEventListener('scroll', () => setBlkHighlight(null), true);
  const tyEl = $('#bhType');
  if (tyEl) tyEl.addEventListener('click', e => {
    // 只有高亮块的类型徽标承担「换图标」职责；其余情况让事件冒泡到手柄，正常打开块菜单
    if (hover && hover.classList.contains('callout')) {
      e.stopPropagation();
      openCalloutIconPicker(hover);
    }
  });

  handle.addEventListener('dragstart', e => {
    dragEl = hover;
    if (!dragEl) { e.preventDefault(); return; }
    try {
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', 'block');
      }
    } catch (err) { }
    dragEl.style.opacity = '.45';
  });
  handle.addEventListener('dragend', () => {
    if (dragEl) dragEl.style.opacity = '';
    dragEl = null; dropBefore = null;
    line.classList.remove('show');
  });
  ed.addEventListener('dragover', e => {
    if (!dragEl) return;
    e.preventDefault();
    const blk = e.target.closest('#editor > *');
    if (!blk || blk === dragEl) { line.classList.remove('show'); return; }
    const r = blk.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    dropBefore = after ? blk.nextElementSibling : blk;
    line.style.top = (after ? r.bottom : r.top) + 'px';
    line.style.left = r.left + 'px';
    line.style.width = r.width + 'px';
    line.classList.add('show');
  });
  ed.addEventListener('drop', e => {
    if (!dragEl) return;
    e.preventDefault();
    if (dropBefore === dragEl) dropBefore = dragEl.nextElementSibling;
    if (dropBefore) ed.insertBefore(dragEl, dropBefore);
    else ed.appendChild(dragEl);
    dragEl.style.opacity = '';
    line.classList.remove('show');
    dragEl = null; dropBefore = null;
    markDirty(); buildOutlineSoon();
  });
  handle.addEventListener('click', () => {
    if (!hover) return;
    openBlockMenu(hover, handle);
  });
  // 交互优化：去掉「悬停手柄 380ms 自动弹菜单」——悬停只出现手柄，点击才开菜单
}

/* =========================================================
   启动
   ========================================================= */
/* =========================================================
   内置 MCP 服务：前端工具层（桌面壳通过 mcp-tool-call 事件调用）
   读工具直接读当前内存状态；写工具统一走 saveNow(false) 确认落盘，失败回滚。
   ========================================================= */
let mcpToolChain = Promise.resolve();

function mcpFail(code, msg) {
  const e = new Error(code + ': ' + msg);
  e.mcpCode = code;
  return e;
}
function mcpArr(v) { return Array.isArray(v) ? v : []; }
function mcpCleanTags(v) {
  const out = [];
  mcpArr(v).forEach(t => {
    const s = String(t == null ? '' : t).trim();
    if (s && !out.includes(s)) out.push(s);
  });
  return out;
}
function mcpCleanStrs(v) {
  return mcpArr(v).map(x => String(x == null ? '' : x).trim()).filter(Boolean);
}
function mcpEscHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function mcpEscAttr(s) { return mcpEscHtml(s).replace(/'/g, '&#39;'); }
function mcpSafeUrl(u) {
  const s = String(u || '').trim();
  if (/^(https?:|mailto:|tel:|#|\/|\.\/|\.\.\/)/i.test(s)) return s;
  return '';
}
function mcpNowTodoIso() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') +
    'T' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':00';
}
function mcpLocalDateStr(ms) {
  const d = new Date(Number(ms) || 0);
  if (isNaN(d.getTime())) return '';
  return isoOf(d);
}
function mcpTodayStr() { return isoOf(new Date()); }
function mcpAddDays(iso, n) {
  const p = String(iso || '').split('-').map(Number);
  if (p.length !== 3 || p.some(x => !Number.isFinite(x))) return iso;
  const d = new Date(p[0], p[1] - 1, p[2]);
  d.setDate(d.getDate() + Number(n || 0));
  return isoOf(d);
}
function mcpValidDateStr(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
}
function mcpNormDue(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim().replace(' ', 'T');
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m && mcpValidDateStr(s)) return s + 'T00:00:00';
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (m && mcpValidDateStr(m[1] + '-' + m[2] + '-' + m[3])) {
    const hh = +m[4], mm = +m[5];
    if (hh > 23 || mm > 59) throw mcpFail('INVALID_ARGS', 'due 时间不合法：' + v);
    return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}`;
  }
  throw mcpFail('INVALID_ARGS', 'due 格式需为 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm：' + v);
}
function mcpNormEventTime(v, allDay) {
  const s = String(v || '').trim().replace('T', ' ');
  if (allDay) {
    const d = s.slice(0, 10);
    if (!mcpValidDateStr(d)) throw mcpFail('INVALID_ARGS', '日期格式需为 YYYY-MM-DD：' + v);
    return d;
  }
  let m = s.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/);
  if (!m || !mcpValidDateStr(m[1]) || +m[2] > 23 || +m[3] > 59) throw mcpFail('INVALID_ARGS', '时间格式需为 YYYY-MM-DD HH:mm：' + v);
  return `${m[1]} ${m[2]}:${m[3]}`;
}
function mcpEventDateOnly(s) { return String(s || '').slice(0, 10); }

/* ---------- HTML ↔ Markdown ---------- */
function mcpMdInlineToHtml(s) {
  let t = mcpEscHtml(s);
  const codes = [];
  t = t.replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return '\u0001' + (codes.length - 1) + '\u0001'; });
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, alt, url) => {
    const safe = mcpSafeUrl(url);
    return safe ? `<img src="${mcpEscAttr(safe)}" alt="${alt}">` : m;
  });
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, txt, url) => {
    const safe = mcpSafeUrl(url);
    return safe ? `<a href="${mcpEscAttr(safe)}" target="_blank" rel="noopener">${txt}</a>` : txt;
  });
  t = t.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  t = t.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
  t = t.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>').replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>');
  t = t.replace(/\u0001(\d+)\u0001/g, (m, i) => `<code class="inline">${codes[+i]}</code>`);
  return t;
}
function mcpIndentOf(line) {
  let n = 0;
  for (const ch of String(line)) { if (ch === ' ') n++; else if (ch === '\t') n += 2; else break; }
  return n;
}
function mcpMdList(lines, start, indent) {
  const first = lines[start].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
  const ordered = /\d/.test(first[1]);
  let html = ordered ? '<ol>' : '<ul>';
  let i = start;
  while (i < lines.length) {
    const m = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
    if (!m) break;
    const ind = mcpIndentOf(lines[i]);
    if (ind < indent) break;
    if (ind > indent) {
      if (!/<\/li>\s*$/.test(html)) break;
      const res = mcpMdList(lines, i, ind);
      html = html.replace(/<\/li>\s*$/, res[0] + '</li>');
      i = res[1];
      continue;
    }
    const isOrd = /\d/.test(m[1]);
    if (isOrd !== ordered) break;
    let text = m[2];
    let task = null;
    const tm = text.match(/^\[([ xX])\]\s+(.*)$/);
    if (tm) { task = tm[1].toLowerCase() === 'x'; text = tm[2]; }
    const inner = mcpMdInlineToHtml(text);
    if (task !== null) html += `<li class="md-task-item" data-checked="${task}">${task ? '☑' : '☐'} ${inner}</li>`;
    else html += `<li>${inner}</li>`;
    i++;
  }
  return [html + (ordered ? '</ol>' : '</ul>'), i];
}
function mcpMdIsBlockStart(line, lines, i) {
  if (!line.trim()) return true;
  if (/^\s{0,3}(#{1,6})\s+/.test(line)) return true;
  if (/^\s*```/.test(line)) return true;
  if (/^\s{0,3}>\s?/.test(line)) return true;
  if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) return true;
  if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) return true;
  if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1])) return true;
  return false;
}
function mcpSplitTableRow(line) {
  let s = String(line).trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.replace(/\\\|/g, '\u0002').split('|').map(c => c.replace(/\u0002/g, '|').trim());
}
function mcpMarkdownToHtml(md) {
  let src = String(md == null ? '' : md).replace(/\r\n?/g, '\n');
  if (!src.trim()) return '<p><br></p>';
  const lines = src.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if (/^\s*```/.test(line)) {
      const lang = line.trim().replace(/^```/, '').trim().split(/\s+/)[0].replace(/[^\w+-]/g, '');
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) { buf.push(lines[i]); i++; }
      if (i < lines.length) i++;
      out.push(`<pre><code${lang ? ` class="language-${mcpEscAttr(lang)}"` : ''}>${mcpEscHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }
    if ((m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/))) {
      const lv = m[1].length;
      out.push(`<h${lv}>${mcpMdInlineToHtml(m[2])}</h${lv}>`);
      i++; continue;
    }
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^\s{0,3}>\s?/.test(line)) {
      const q = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) { q.push(lines[i].replace(/^\s{0,3}>\s?/, '')); i++; }
      out.push(`<blockquote>${mcpMarkdownToHtml(q.join('\n'))}</blockquote>`);
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
      const head = mcpSplitTableRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) { rows.push(mcpSplitTableRow(lines[i])); i++; }
      const cols = Math.max(head.length, ...rows.map(r => r.length));
      const cell = (tag, txt) => `<${tag}>${mcpMdInlineToHtml(txt || '')}</${tag}>`;
      let t = '<table><thead><tr>' + Array.from({ length: cols }, (_, k) => cell('th', head[k])).join('') + '</tr></thead><tbody>';
      rows.forEach(r => { t += '<tr>' + Array.from({ length: cols }, (_, k) => cell('td', r[k])).join('') + '</tr>'; });
      out.push(t + '</tbody></table>');
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const res = mcpMdList(lines, i, mcpIndentOf(line));
      out.push(res[0]); i = res[1]; continue;
    }
    const para = [line];
    i++;
    while (i < lines.length && !mcpMdIsBlockStart(lines[i], lines, i)) { para.push(lines[i]); i++; }
    out.push('<p>' + para.map(l => mcpMdInlineToHtml(l)).join('<br>') + '</p>');
  }
  return out.length ? out.join('\n') : '<p><br></p>';
}
function mcpDomInlineMd(node) {
  if (!node) return '';
  if (node.nodeType === 3) return String(node.nodeValue || '').replace(/\u00a0/g, ' ');
  if (node.nodeType !== 1) return '';
  const el = node, tag = el.tagName.toLowerCase();
  if (tag === 'br') return '\n';
  if (tag === 'img') {
    const src = el.getAttribute('src') || '', alt = el.getAttribute('alt') || '';
    return src ? `![${alt}](${src})` : '';
  }
  const inner = Array.from(el.childNodes).map(mcpDomInlineMd).join('');
  if (tag === 'strong' || tag === 'b') return inner.trim() ? `**${inner}**` : inner;
  if (tag === 'em' || tag === 'i') return inner.trim() ? `*${inner}*` : inner;
  if (tag === 's' || tag === 'del' || tag === 'strike') return inner.trim() ? `~~${inner}~~` : inner;
  if (tag === 'code') return '`' + (el.textContent || '').replace(/`/g, '\\`') + '`';
  if (tag === 'a') { const href = el.getAttribute('href') || ''; return href ? `[${inner || href}](${href})` : inner; }
  if (tag === 'pre') return '';
  return inner;
}
function mcpListToMd(list, depth) {
  let out = '';
  const ordered = list.tagName.toLowerCase() === 'ol';
  let idx = 1;
  Array.from(list.children).forEach(li => {
    if (!li.tagName || li.tagName.toLowerCase() !== 'li') return;
    const parts = [], nested = [];
    Array.from(li.childNodes).forEach(ch => {
      if (ch.nodeType === 1 && /^(ul|ol)$/i.test(ch.tagName)) nested.push(ch);
      else parts.push(mcpDomInlineMd(ch));
    });
    let txt = parts.join('').replace(/\s+/g, ' ').trim();
    const isTask = li.classList && li.classList.contains('md-task-item');
    let prefix = '  '.repeat(depth) + (ordered ? `${idx++}. ` : '- ');
    if (isTask) {
      const checked = li.getAttribute('data-checked') === 'true';
      prefix = '  '.repeat(depth) + '- ';
      txt = `[${checked ? 'x' : ' '}] ${txt.replace(/^[☐☑]\s*/, '')}`;
    }
    out += prefix + txt + '\n';
    nested.forEach(nl => { out += mcpListToMd(nl, depth + 1); });
  });
  return out;
}
function mcpTableToMd(table) {
  const rows = Array.from(table.querySelectorAll('tr'));
  if (!rows.length) return '';
  const cells = rows.map(tr => Array.from(tr.children)
    .filter(td => /^t[hd]$/i.test(td.tagName))
    .map(td => mcpDomInlineMd(td).replace(/\n/g, ' ').replace(/\|/g, '\\|').trim()));
  const cols = Math.max(...cells.map(r => r.length));
  if (!cols) return '';
  const pad = r => { const a = r.slice(); while (a.length < cols) a.push(''); return '| ' + a.join(' | ') + ' |'; };
  let out = pad(cells[0]) + '\n| ' + Array(cols).fill('---').join(' | ') + ' |\n';
  for (let k = 1; k < cells.length; k++) out += pad(cells[k]) + '\n';
  return out + '\n';
}
function mcpBlockMd(node) {
  if (!node) return '';
  if (node.nodeType === 3) {
    const t = String(node.nodeValue || '').trim();
    return t ? t + '\n\n' : '';
  }
  if (node.nodeType !== 1) return '';
  const el = node, tag = el.tagName.toLowerCase();
  if (/^(strong|b|em|i|s|del|strike|code|a|img|span|mark|sub|sup|u)$/.test(tag)) {
    return mcpDomInlineMd(el) + (tag === 'span' && el.classList.contains('cc-chip') ? ' ' : '');
  }
  if (tag === 'br') return '\n';
  if (/^h[1-6]$/.test(tag)) {
    const lv = Number(tag[1]);
    return '#'.repeat(lv) + ' ' + mcpDomInlineMd(el).trim() + '\n\n';
  }
  if (tag === 'hr') return '---\n\n';
  if (tag === 'p') {
    const t = mcpDomInlineMd(el).trim();
    return t ? t + '\n\n' : '';
  }
  if (tag === 'pre') {
    const codeEl = el.querySelector('code');
    const lang = (codeEl && (codeEl.className.match(/language-([\w+-]+)/) || [])[1]) || el.getAttribute('data-lang') || '';
    return '```' + lang + '\n' + (el.textContent || '').replace(/\n$/, '') + '\n```\n\n';
  }
  if (tag === 'ul' || tag === 'ol') return mcpListToMd(el, 0) + '\n';
  if (tag === 'blockquote') {
    const inner = Array.from(el.children).map(mcpBlockMd).join('').trim();
    return inner.split('\n').map(l => '> ' + l).join('\n') + '\n\n';
  }
  if (tag === 'table') return mcpTableToMd(el);
  if (tag === 'details') {
    const sum = el.querySelector('summary');
    const body = Array.from(el.children).filter(x => x.tagName.toLowerCase() !== 'summary').map(mcpBlockMd).join('').trim();
    return (sum ? '### ' + mcpDomInlineMd(sum).trim() + '\n\n' : '') + body + '\n\n';
  }
  if (el.classList && el.classList.contains('todo-item')) {
    const txt = (el.querySelector('.todo-text') ? mcpDomInlineMd(el.querySelector('.todo-text')) : mcpDomInlineMd(el)).trim();
    const done = el.classList.contains('done') || el.classList.contains('is-done');
    return `- [${done ? 'x' : ' '}] ${txt}\n`;
  }
  if (el.classList && (el.classList.contains('code-blk') || el.getAttribute('data-lang'))) {
    const pre = el.querySelector('pre');
    const lang = el.getAttribute('data-lang') || '';
    return '```' + lang + '\n' + (pre ? pre.textContent : el.textContent || '').replace(/\n$/, '') + '\n```\n\n';
  }
  if (el.classList && el.classList.contains('db-blk')) {
    const raw = el.getAttribute('data-db');
    let title = '';
    try { title = (JSON.parse(raw || '{}').title) || ''; } catch (e) { }
    return `> [数据表${title ? '：' + title : ''}]\n\n`;
  }
  if (el.classList && el.classList.contains('callout')) {
    const body = el.querySelector('.c-body') || el;
    const inner = Array.from(body.children).map(mcpBlockMd).join('').trim() || mcpDomInlineMd(body).trim();
    return inner.split('\n').map(l => '> ' + l).join('\n') + '\n\n';
  }
  if (/^(div|section|article|main|figure|body)$/.test(tag)) {
    return Array.from(el.childNodes).map(mcpBlockMd).join('');
  }
  return mcpDomInlineMd(el);
}
function mcpHtmlToMarkdown(html) {
  if (!html || !String(html).trim()) return '';
  try {
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    const md = Array.from(doc.body.childNodes).map(mcpBlockMd).join('');
    return md.replace(/\n{3,}/g, '\n\n').trim();
  } catch (e) {
    return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}
function mcpHtmlToText(html) {
  if (!html) return '';
  try {
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    return String(doc.body.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  } catch (e) {
    return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}

/* ---------- 通用状态/路径辅助 ---------- */
function mcpKbList() { return Array.isArray(state.kbs) && state.kbs.length ? state.kbs : [{ id: 'kb_personal', name: '个人', desc: '', preset: true }]; }
function mcpResolveKb(kbId, fallbackDefault) {
  const list = mcpKbList();
  if (kbId) {
    const kb = list.find(k => k.id === kbId);
    if (!kb) throw mcpFail('KB_NOT_FOUND', `未找到知识库 ${kbId}；请先调用 list_knowledge_bases 获取有效 ID`);
    return kb;
  }
  if (fallbackDefault) {
    const pk = list.find(k => k.id === 'kb_personal') || list[0];
    return pk;
  }
  return null;
}
function mcpDocKbId(d) { return kbById(d && d.kbId) ? d.kbId : (kbById('kb_personal') ? 'kb_personal' : (mcpKbList()[0] || {}).id); }
function mcpDocFolderPath(d) {
  const f = d && d.folderId ? folderById(d.folderId) : null;
  if (!f) return '';
  if ((f.kbId || 'kb_personal') !== mcpDocKbId(d)) return '';
  return folderPath(d.folderId).join(' / ');
}
function mcpDocFolderId(d) {
  const f = d && d.folderId ? folderById(d.folderId) : null;
  if (!f || (f.kbId || 'kb_personal') !== mcpDocKbId(d)) return null;
  return d.folderId;
}
function mcpFindLiveDoc(id) {
  if (!id || typeof id !== 'string') throw mcpFail('INVALID_ARGS', '缺少必填参数 id');
  const d = getDoc(id);
  if (!d || d.deleted) throw mcpFail('NOTE_NOT_FOUND', `未找到未删除的笔记 ${id}；可先调用 search_notes 查找`);
  return d;
}
function mcpDocOut(d, withContent) {
  const kb = kbById(mcpDocKbId(d));
  const o = {
    id: d.id, title: d.title || '无标题文档', kb_id: mcpDocKbId(d), kb_name: kb ? kb.name : '个人',
    folder_id: mcpDocFolderId(d), folder_path: mcpDocFolderPath(d) || '未分组',
    tags: Array.isArray(d.tags) ? d.tags.slice() : [], starred: !!d.star, pinned: !!d.pinned,
    created_at: d.created || 0, updated_at: d.updated || 0, mode: d.mode || 'doc'
  };
  if (withContent) o.content_markdown = mcpHtmlToMarkdown(d.content || '');
  return o;
}
function mcpSnapshotDoc(d) { return JSON.parse(JSON.stringify(d)); }
function mcpRefreshSidebarSafe() { try { renderSidebar(); } catch (e) { } }
function mcpRefreshActiveDocUi(d) {
  try { if (activeDocId === d.id) { renderCrumbs(); updateStarBtn(); } } catch (e) { }
  try { if (activeDocId === d.id && typeof buildOutline === 'function' && d.mode !== 'mindnote' && d.mode !== 'board') buildOutline(); } catch (e) { }
}
async function mcpCommitWrite(rollback) {
  let ok = false;
  try { ok = await saveNow(false); } catch (e) { ok = false; }
  if (!ok) {
    try { rollback(); } catch (e) { }
    // 用回滚后的内存状态覆盖可能失败的待写队列，避免后台重试把失败的那次修改又写回去
    try { persist(); } catch (e) { }
    mcpRefreshSidebarSafe();
    throw mcpFail('SAVE_FAILED', '写入本地数据库失败，已回滚本次修改。请检查磁盘空间或应用存储状态后重试');
  }
}

/* ---------- 笔记工具 ---------- */
function mcpSearchNotes(args) {
  const q = String(args.query || '').trim().toLowerCase();
  const kbId = args.kb_id ? mcpResolveKb(args.kb_id, false).id : '';
  const folderArg = args.folder_id !== undefined && args.folder_id !== null ? String(args.folder_id) : '';
  const tag = String(args.tag || '').trim();
  const limit = Math.max(1, Math.min(50, Number.isFinite(+args.limit) ? Math.floor(+args.limit) : 20));
  const rows = [];
  docsLive().forEach(d => {
    if (kbId && mcpDocKbId(d) !== kbId) return;
    if (folderArg) {
      const fid = mcpDocFolderId(d);
      if (folderArg === 'root' || folderArg === 'null') { if (fid) return; }
      else if (fid !== folderArg) return;
    }
    const tags = Array.isArray(d.tags) ? d.tags : [];
    if (tag && !tags.includes(tag)) return;
    if (args.starred === true && !d.star) return;
    if (args.starred === false && d.star) return;
    const text = mcpHtmlToText(d.content || '');
    if (q) {
      const hay = ((d.title || '') + '\n' + text + '\n' + tags.join(' ')).toLowerCase();
      if (!hay.includes(q)) return;
    }
    let snippet = text.slice(0, 160);
    if (q && text) {
      const pos = text.toLowerCase().indexOf(q);
      if (pos >= 0) snippet = (pos > 50 ? '…' : '') + text.slice(Math.max(0, pos - 50), pos + 110);
    }
    const o = mcpDocOut(d, false);
    o.snippet = snippet;
    rows.push(o);
  });
  rows.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
  return { query: args.query || '', total: rows.length, notes: rows.slice(0, limit) };
}
function mcpGetNote(args) {
  const d = mcpFindLiveDoc(args.id);
  const maxChars = Math.max(500, Math.min(100000, Number.isFinite(+args.max_chars) ? Math.floor(+args.max_chars) : 20000));
  const out = mcpDocOut(d, false);
  if (d.mode === 'mindnote' || d.mode === 'board') {
    out.content_markdown = null;
    out.unsupported_mode = true;
    out.warning = d.mode === 'mindnote' ? '这是一篇思维笔记，MCP 首版不支持读取/修改其结构，请在云猫笔记中打开编辑。' : '这是一篇画板文档，MCP 首版不支持读取/修改其画板数据，请在云猫笔记中打开编辑。';
    return out;
  }
  let md = mcpHtmlToMarkdown(d.content || '');
  out.truncated = false;
  if (md.length > maxChars) { md = md.slice(0, maxChars); out.truncated = true; }
  out.content_markdown = md;
  return out;
}
async function mcpCreateNote(args) {
  const titleRaw = args.title;
  if (titleRaw === undefined || titleRaw === null || !String(titleRaw).trim()) throw mcpFail('INVALID_ARGS', '缺少必填参数 title');
  const title = String(titleRaw).trim().slice(0, 300) || '无标题文档';
  const kb = mcpResolveKb(args.kb_id || '', true);
  let folderId = null;
  if (args.folder_id !== undefined && args.folder_id !== null && args.folder_id !== '') {
    const f = folderById(String(args.folder_id));
    if (!f) throw mcpFail('FOLDER_NOT_FOUND', `未找到文件夹 ${args.folder_id}；可先调用 list_folder_tree`);
    if ((f.kbId || 'kb_personal') !== kb.id) throw mcpFail('FOLDER_KB_MISMATCH', '目标文件夹不属于指定知识库');
    folderId = f.id;
  }
  const md = args.content_markdown === undefined || args.content_markdown === null ? '' : String(args.content_markdown);
  const html = md.trim() ? mcpMarkdownToHtml(md) : '<p><br></p>';
  const now = Date.now();
  const doc = {
    id: uid('d'), title, content: html, folderId, kbId: kb.id,
    star: !!args.starred, tags: mcpCleanTags(args.tags), created: now, updated: now
  };
  state.docs.unshift(doc);
  try {
    await mcpCommitWrite(() => {
      state.docs = state.docs.filter(x => x.id !== doc.id);
      if (activeDocId === doc.id) { activeDocId = null; state.active = null; }
    });
  } catch (e) { throw e; }
  mcpRefreshSidebarSafe();
  return { id: doc.id, title: doc.title, kb_id: kb.id, folder_id: folderId, folder_path: folderId ? folderPath(folderId).join(' / ') : '未分组', tags: doc.tags, created_at: now, updated_at: doc.updated, saved: true };
}
/* 判断正文是否包含 Markdown 无法无损表达的富文本块（图片、表格、文件卡片、数据表、画板等）。
   MCP replace 会用 Markdown 重新生成整篇 HTML，遇到这些块必须拒绝，避免静默丢图/丢格式。 */
function mcpDocHasRichBlocks(html) {
  const s = String(html || '');
  if (!s) return false;
  return /<img\b|<table\b|<details\b|<svg\b|<canvas\b|class="[^"]*\b(?:img-blk|file-blk|db-blk|code-blk|callout|todo-item|mindmap)\b|data-db="|[?&]board=/i.test(s);
}
async function mcpUpdateNote(args) {
  const d = mcpFindLiveDoc(args.id);
  if (d.mode === 'mindnote' || d.mode === 'board') throw mcpFail('UNSUPPORTED_DOC_MODE', '不支持通过 MCP 修改思维笔记或画板文档，请在云猫笔记中编辑');
  if (args.title === undefined && args.content_markdown === undefined) throw mcpFail('INVALID_ARGS', '至少传 title 或 content_markdown 之一');
  const hasTitle = args.title !== undefined;
  const hasContent = args.content_markdown !== undefined;
  const mode = String(args.mode || 'replace').toLowerCase();
  if (!['replace', 'append', 'prepend'].includes(mode)) throw mcpFail('INVALID_ARGS', 'mode 只能是 replace / append / prepend');
  try { flushEditor(); } catch (e) { }
  if (d.deleted) throw mcpFail('NOTE_NOT_FOUND', `笔记 ${args.id} 已被删除`);
  if (args.expected_updated_at !== undefined && args.expected_updated_at !== null) {
    const exp = Number(args.expected_updated_at);
    if (Number.isFinite(exp) && Number(d.updated || 0) !== exp) {
      throw mcpFail('NOTE_CONFLICT', `笔记已被修改（当前 updated_at=${d.updated}，期望 ${exp}）。请重新调用 get_note 读取最新内容后再更新，避免覆盖用户修改`);
    }
  }
  const oldDoc = mcpSnapshotDoc(d);
  const isActive = activeDocId === d.id;
  let oldTitleDom = null, oldHtmlDom = null;
  if (isActive) {
    const tEl = $('#docTitle'), eEl = $('#editor');
    oldTitleDom = tEl ? tEl.value : null;
    oldHtmlDom = eEl ? eEl.innerHTML : null;
  }
  if (hasTitle) d.title = String(args.title == null ? '' : args.title).trim().slice(0, 300) || '无标题文档';
  if (hasContent) {
    const incoming = String(args.content_markdown == null ? '' : args.content_markdown);
    const baseHtml = String(d.content || '');
    const incomingHtml = mcpMarkdownToHtml(incoming);
    if (mode === 'replace') {
      if (mcpDocHasRichBlocks(baseHtml)) {
        throw mcpFail('NOTE_HAS_RICH_BLOCKS', '这篇笔记包含图片/表格/附件卡片等富文本内容，整篇替换会丢失这些内容；请改用 mode=append 或 prepend 追加文字，或在云猫笔记中手动编辑');
      }
      d.content = mcpMarkdownToHtml(incoming);
    } else if (!incoming.trim()) {
      // 追加/插入空内容：保持正文不变，避免凭空多出空段落
    } else if (mode === 'append') {
      // 直接拼接 HTML，不再把原正文转成 Markdown 再转回（旧实现会剥掉全部图片与表格结构）
      d.content = baseHtml.trim() ? baseHtml.replace(/\s+$/, '') + '\n' + incomingHtml : incomingHtml;
    } else {
      d.content = baseHtml.trim() ? incomingHtml + '\n' + baseHtml.replace(/^\s+/, '') : incomingHtml;
    }
  }
  d.updated = Math.max(Date.now(), Number(d.updated || 0) + 1);
  if (isActive) {
    const tEl = $('#docTitle'), eEl = $('#editor');
    if (tEl) tEl.value = d.title || '';
    if (eEl) eEl.innerHTML = d.content || '<p><br></p>';
  }
  try {
    await mcpCommitWrite(() => {
      const idx = state.docs.findIndex(x => x.id === oldDoc.id);
      if (idx >= 0) state.docs[idx] = oldDoc; else state.docs.unshift(oldDoc);
      if (isActive) {
        const tEl = $('#docTitle'), eEl = $('#editor');
        if (tEl && oldTitleDom !== null) tEl.value = oldTitleDom;
        if (eEl && oldHtmlDom !== null) eEl.innerHTML = oldHtmlDom;
      }
    });
  } catch (e) { throw e; }
  mcpRefreshSidebarSafe();
  mcpRefreshActiveDocUi(d);
  return { id: d.id, title: d.title, mode, updated_at: d.updated, saved: true };
}
async function mcpUpdateNoteMeta(args) {
  const d = mcpFindLiveDoc(args.id);
  const old = { kbId: d.kbId, folderId: d.folderId, tags: Array.isArray(d.tags) ? d.tags.slice() : [], star: d.star, pinned: d.pinned, pinnedAt: d.pinnedAt, updated: d.updated };
  let newKbId = mcpDocKbId(d);
  if (args.kb_id !== undefined && args.kb_id !== null && args.kb_id !== '') {
    newKbId = mcpResolveKb(String(args.kb_id), false).id;
  }
  let folderId = mcpDocFolderId(d);
  if (args.folder_id !== undefined) {
    if (args.folder_id === null || args.folder_id === '') folderId = null;
    else {
      const f = folderById(String(args.folder_id));
      if (!f) throw mcpFail('FOLDER_NOT_FOUND', `未找到文件夹 ${args.folder_id}；可先调用 list_folder_tree`);
      const fKb = f.kbId || 'kb_personal';
      if (args.kb_id === undefined || args.kb_id === null || args.kb_id === '') {
        newKbId = fKb;
        if (!kbById(newKbId)) newKbId = 'kb_personal';
      } else if (fKb !== newKbId) {
        throw mcpFail('FOLDER_KB_MISMATCH', '目标文件夹不属于指定知识库');
      }
      folderId = f.id;
    }
  } else if (args.kb_id !== undefined && args.kb_id !== null && args.kb_id !== '' && folderId) {
    const f = folderById(folderId);
    if (!f || (f.kbId || 'kb_personal') !== newKbId) folderId = null;
  }
  if (args.tags !== undefined) {
    if (!Array.isArray(args.tags)) throw mcpFail('INVALID_ARGS', 'tags 需为字符串数组');
    d.tags = mcpCleanTags(args.tags);
  }
  if (args.starred !== undefined) d.star = !!args.starred;
  if (args.pinned !== undefined) {
    d.pinned = !!args.pinned;
    if (d.pinned) d.pinnedAt = Date.now(); else delete d.pinnedAt;
  }
  d.kbId = newKbId;
  d.folderId = folderId || null;
  if (d.folderId) { try { state.openFolders[d.folderId] = true; } catch (e) { } }
  try {
    await mcpCommitWrite(() => {
      d.kbId = old.kbId; d.folderId = old.folderId; d.tags = old.tags; d.star = old.star; d.pinned = old.pinned;
      if (old.pinnedAt !== undefined) d.pinnedAt = old.pinnedAt; else delete d.pinnedAt;
      if (old.updated !== undefined) d.updated = old.updated;
    });
  } catch (e) { throw e; }
  mcpRefreshSidebarSafe();
  mcpRefreshActiveDocUi(d);
  const out = mcpDocOut(d, false);
  out.saved = true;
  return out;
}

/* ---------- 联系人 ---------- */
function mcpContactApp() {
  const w = contactsFrameWin();
  const app = w && w.contactsApp;
  if (!app || typeof app.getData !== 'function' || typeof app.replaceContacts !== 'function') return null;
  return app;
}
async function mcpWaitContactsApp() {
  for (let i = 0; i < 40; i++) {
    const app = mcpContactApp();
    if (app) return app;
    await new Promise(r => setTimeout(r, 100));
  }
  throw mcpFail('CONTACTS_UNAVAILABLE', '联系人模块尚未加载完成，请打开一次联系人页面后重试');
}
function mcpContactStr(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max);
}
function mcpContactOut(c) {
  return {
    id: c.id || '', name: c.name || '', role: c.role || '', dept: c.dept || '', company: c.company || '',
    phone: c.phone || '', email: c.email || '', tags: Array.isArray(c.tags) ? c.tags.slice() : [],
    favorite: !!c.favorite, note: c.note || '', created_at: c.createdAt || '', updated_at: c.updatedAt || ''
  };
}
function mcpContactsData(app) {
  let data;
  try { data = app.getData(); } catch (e) { data = null; }
  if (!data || !Array.isArray(data.contacts)) throw mcpFail('CONTACTS_UNAVAILABLE', '联系人数据读取失败，请打开一次联系人页面后重试');
  return data;
}
function mcpFindContact(contacts, args) {
  if (args.id !== undefined && args.id !== null && String(args.id).trim()) {
    const id = String(args.id).trim();
    const c = contacts.find(x => x.id === id);
    if (!c) throw mcpFail('CONTACT_NOT_FOUND', `未找到联系人 ${id}；可先调用 list_contacts 查找`);
    return c;
  }
  const name = String(args.name == null ? '' : args.name).trim();
  if (!name) throw mcpFail('INVALID_ARGS', '需要传 id 或 name 指定联系人');
  const hits = contacts.filter(x => String(x.name || '').trim() === name);
  if (!hits.length) throw mcpFail('CONTACT_NOT_FOUND', `未找到联系人「${name}」；可先调用 list_contacts 查找`);
  if (hits.length > 1) throw mcpFail('CONTACT_AMBIGUOUS', `存在多位同名联系人「${name}」，请改用 id 指定：${hits.map(x => x.id).join('、')}`);
  return hits[0];
}
async function mcpListContacts(args) {
  const app = await mcpWaitContactsApp();
  const all = mcpContactsData(app).contacts;
  const q = String(args.query == null ? '' : args.query).trim().toLowerCase();
  const limit = Math.max(1, Math.min(1000, Number.isFinite(+args.limit) ? Math.floor(+args.limit) : 200));
  let rows = all;
  if (q) {
    rows = rows.filter(c => [c.name, c.role, c.dept, c.company, c.phone, c.email, c.note, (c.tags || []).join(' ')]
      .join(' ').toLowerCase().includes(q));
  }
  rows = rows.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN'));
  return { total: rows.length, total_contacts: all.length, contacts: rows.slice(0, limit).map(mcpContactOut) };
}
async function mcpCreateContact(args) {
  const name = mcpContactStr(args.name, 100);
  if (!name) throw mcpFail('INVALID_ARGS', '缺少必填参数 name');
  const app = await mcpWaitContactsApp();
  const data = mcpContactsData(app);
  const oldContacts = JSON.parse(JSON.stringify(data.contacts));
  const exists = oldContacts.find(c => String(c.name || '').trim() === name);
  if (exists) throw mcpFail('CONTACT_EXISTS', `联系人「${name}」已存在（id=${exists.id}），请改用 update_contact 更新，不要重复创建`);
  const nowIso = new Date().toISOString();
  const contact = {
    id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name,
    role: mcpContactStr(args.role, 120), dept: mcpContactStr(args.dept, 120), company: mcpContactStr(args.company, 120),
    phone: mcpContactStr(args.phone, 60), email: mcpContactStr(args.email, 160), tags: mcpCleanTags(args.tags),
    favorite: !!args.favorite, note: mcpContactStr(args.note, 4000), createdAt: nowIso, updatedAt: nowIso
  };
  const oldPeople = Array.isArray(state.people) ? state.people.slice() : [];
  const oldInfo = JSON.parse(JSON.stringify(state.peopleInfo || {}));
  if (!app.replaceContacts(oldContacts.concat([contact]))) throw mcpFail('SAVE_FAILED', '联系人本地保存失败（可能存储空间不足），未写入');
  try {
    syncPeopleFromContactsModule();
    await mcpCommitWrite(() => {
      try { app.replaceContacts(oldContacts); } catch (e) { }
      state.people = oldPeople; state.peopleInfo = oldInfo;
    });
  } catch (e) { throw e; }
  return Object.assign(mcpContactOut(contact), { saved: true });
}
async function mcpUpdateContact(args) {
  const app = await mcpWaitContactsApp();
  const data = mcpContactsData(app);
  const oldContacts = JSON.parse(JSON.stringify(data.contacts));
  const target = mcpFindContact(oldContacts, args);
  const fields = ['role', 'dept', 'company', 'phone', 'email', 'note'];
  const limits = { role: 120, dept: 120, company: 120, phone: 60, email: 160, note: 4000 };
  const next = Object.assign({}, target);
  let changed = false;
  fields.forEach(k => {
    if (args[k] !== undefined) { next[k] = mcpContactStr(args[k], limits[k]); changed = true; }
  });
  if (args.tags !== undefined) {
    if (!Array.isArray(args.tags)) throw mcpFail('INVALID_ARGS', 'tags 需为字符串数组');
    next.tags = mcpCleanTags(args.tags); changed = true;
  }
  if (args.favorite !== undefined) { next.favorite = !!args.favorite; changed = true; }
  if (!changed) throw mcpFail('INVALID_ARGS', '至少传一个要修改的字段：role / dept / company / phone / email / tags / favorite / note');
  next.updatedAt = new Date().toISOString();
  const newer = oldContacts.map(c => c.id === target.id ? next : c);
  const oldPeople = Array.isArray(state.people) ? state.people.slice() : [];
  const oldInfo = JSON.parse(JSON.stringify(state.peopleInfo || {}));
  if (!app.replaceContacts(newer)) throw mcpFail('SAVE_FAILED', '联系人本地保存失败（可能存储空间不足），未写入');
  try {
    syncPeopleFromContactsModule();
    await mcpCommitWrite(() => {
      try { app.replaceContacts(oldContacts); } catch (e) { }
      state.people = oldPeople; state.peopleInfo = oldInfo;
    });
  } catch (e) { throw e; }
  return Object.assign(mcpContactOut(next), { saved: true });
}

/* ---------- 知识库 / 目录 / 标签 ---------- */
function mcpListKnowledgeBases() {
  const kbs = mcpKbList().map(kb => ({
    id: kb.id, name: kb.name || '未命名知识库', desc: kb.desc || '', preset: !!kb.preset,
    doc_count: docsLive().filter(d => mcpDocKbId(d) === kb.id).length,
    folder_count: state.folders.filter(f => (f.kbId || 'kb_personal') === kb.id).length
  }));
  return { knowledge_bases: kbs, total: kbs.length };
}
function mcpListFolderTree(args) {
  const includeDocs = args.include_docs !== false;
  const kbs = args.kb_id ? [mcpResolveKb(String(args.kb_id), false)] : mcpKbList();
  const docBrief = d => ({ id: d.id, title: d.title || '无标题文档', pinned: !!d.pinned, starred: !!d.star, updated_at: d.updated || 0 });
  const build = (parentId, kbId) => {
    const fs = childFolders(parentId, kbId);
    return fs.map(f => {
      const node = {
        id: f.id, name: f.name || '未命名文件夹', kb_id: kbId, parent_id: parentId || null,
        folder_path: folderPath(f.id).join(' / '), children: build(f.id, kbId)
      };
      if (includeDocs) {
        const docs = docsLive().filter(d => mcpDocKbId(d) === kbId && mcpDocFolderId(d) === f.id);
        node.docs = docSortList(docs).map(docBrief);
      }
      return node;
    });
  };
  const out = kbs.map(kb => {
    const rootDocs = docsLive().filter(d => mcpDocKbId(d) === kb.id && !mcpDocFolderId(d));
    const item = {
      kb_id: kb.id, kb_name: kb.name || '个人',
      folders: build(null, kb.id),
      folder_count: state.folders.filter(f => (f.kbId || 'kb_personal') === kb.id).length,
      doc_count: docsLive().filter(d => mcpDocKbId(d) === kb.id).length
    };
    if (includeDocs) item.root_docs = docSortList(rootDocs).map(docBrief);
    return item;
  });
  return { knowledge_bases: out, total: out.length };
}
function mcpListTags(args) {
  const kbId = args.kb_id ? mcpResolveKb(String(args.kb_id), false).id : '';
  const map = new Map();
  docsLive().forEach(d => {
    if (kbId && mcpDocKbId(d) !== kbId) return;
    (Array.isArray(d.tags) ? d.tags : []).forEach(t => {
      const k = String(t || '').trim(); if (!k) return;
      map.set(k, (map.get(k) || 0) + 1);
    });
  });
  const tags = Array.from(map.entries()).map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh'));
  return { tags, total_tags: tags.length };
}

/* ---------- 待办工具 ---------- */
function mcpTodoListName(td, id) {
  const l = ((td && td.lists) || []).find(x => x.id === id);
  if (l) return l.name || '';
  return id === 'inbox' ? '收集箱' : (id || '');
}
function mcpTodoResolveList(td, args, forCreate) {
  const lists = (td && td.lists) || [];
  const idArg = args.list_id !== undefined && args.list_id !== null ? String(args.list_id).trim() : '';
  const nameArg = args.list_name !== undefined && args.list_name !== null ? String(args.list_name).trim() : '';
  if (idArg) {
    const hit = lists.find(l => l.id === idArg);
    if (!hit) throw mcpFail('TODO_LIST_NOT_FOUND', `未找到清单 ${idArg}；可先调用 list_todos 查看 lists`);
    return hit;
  }
  if (nameArg) {
    const hit = lists.find(l => String(l.name || '').trim() === nameArg) || lists.find(l => String(l.name || '').trim().toLowerCase() === nameArg.toLowerCase());
    if (!hit) throw mcpFail('TODO_LIST_NOT_FOUND', `未找到清单「${nameArg}」；可先调用 list_todos 查看 lists`);
    return hit;
  }
  if (forCreate) {
    const inbox = lists.find(l => l.id === 'inbox') || lists[0];
    return inbox || { id: 'inbox', name: '收集箱' };
  }
  return null;
}
function mcpTodoOut(td, t) {
  const subs = Array.isArray(t.subtasks) ? t.subtasks : [];
  return {
    id: t.id, title: t.title || '未命名任务', notes: t.notes || '',
    list_id: t.listId || 'inbox', list_name: mcpTodoListName(td, t.listId || 'inbox'),
    priority: Number(t.priority) || 0, due: t.due || null, done: !!t.done,
    completed_at: t.completedAt || null, created_at: t.createdAt || null,
    tags: Array.isArray(t.tags) ? t.tags.slice() : [],
    subtasks: subs.map(s => ({ id: s.id, title: s.title || '', done: !!s.done })),
    subtasks_done: subs.filter(s => s.done).length, subtasks_total: subs.length,
    stage_id: t.stageId || '', order: Number(t.order) || 0, pinned: !!t.pinned
  };
}
function mcpPushTodoFrame(td) {
  try {
    const api = todoApi();
    if (api) { td.__synced = false; api.setData(td, true); }
  } catch (e) { }
  // setData 会触发 iframe 的 onChange，宿主 state.todoData 可能被替换为新对象
  const cur = state.todoData || td;
  try { cur.__synced = true; } catch (e) { }
  return cur;
}
function mcpListTodos(args) {
  migrateTodoData();
  const td = state.todoData || { tasks: [], lists: [] };
  const tasks = Array.isArray(td.tasks) ? td.tasks : [];
  const lists = (td.lists || []).map(l => ({ id: l.id, name: l.name || '', icon: l.icon || '', color: l.color || '', workspace_id: l.workspaceId || '' }));
  const status = String(args.status || 'open').toLowerCase();
  if (!['open', 'done', 'all'].includes(status)) throw mcpFail('INVALID_ARGS', 'status 只能是 open / done / all');
  const listArg = args.list_id || args.list_name ? mcpTodoResolveList(td, args, false) : null;
  const dueFrom = args.due_from ? String(args.due_from).slice(0, 10) : '';
  const dueTo = args.due_to ? String(args.due_to).slice(0, 10) : '';
  if (dueFrom && !mcpValidDateStr(dueFrom)) throw mcpFail('INVALID_ARGS', 'due_from 格式需为 YYYY-MM-DD');
  if (dueTo && !mcpValidDateStr(dueTo)) throw mcpFail('INVALID_ARGS', 'due_to 格式需为 YYYY-MM-DD');
  const prioFilter = args.priority !== undefined && args.priority !== null ? Number(args.priority) : null;
  const tag = String(args.tag || '').trim();
  const q = String(args.query || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(200, Number.isFinite(+args.limit) ? Math.floor(+args.limit) : 100));
  const includeAbandoned = args.include_abandoned === true;
  const rows = tasks.filter(t => {
    if (!t || t.deleted) return false;
    if (!includeAbandoned && (t.abandoned || t.abandonedAt)) return false;
    if (status === 'open' && t.done) return false;
    if (status === 'done' && !t.done) return false;
    if (listArg && (t.listId || 'inbox') !== listArg.id) return false;
    const dk = t.due ? String(t.due).slice(0, 10) : '';
    if (dueFrom && (!dk || dk < dueFrom)) return false;
    if (dueTo && (!dk || dk > dueTo)) return false;
    if (prioFilter !== null && (Number(t.priority) || 0) !== prioFilter) return false;
    if (tag && !(Array.isArray(t.tags) && t.tags.includes(tag))) return false;
    if (q) {
      const hay = ((t.title || '') + '\n' + (t.notes || '')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => {
    const pa = a.pinned ? 1 : 0, pb = b.pinned ? 1 : 0;
    if (pa !== pb) return pb - pa;
    const da = a.due || '9999', db = b.due || '9999';
    if (da !== db) return da.localeCompare(db);
    return (Number(a.order) || 0) - (Number(b.order) || 0);
  });
  return { lists, total: rows.length, tasks: rows.slice(0, limit).map(t => mcpTodoOut(td, t)) };
}
async function mcpCreateTodo(args) {
  const titleRaw = args.title;
  if (titleRaw === undefined || titleRaw === null || !String(titleRaw).trim()) throw mcpFail('INVALID_ARGS', '缺少必填参数 title');
  try { migrateTodoData(); } catch (e) { }
  const td = state.todoData;
  if (!td) throw mcpFail('TODO_STATE_ERROR', '待办数据尚未初始化');
  td.tasks = Array.isArray(td.tasks) ? td.tasks : [];
  const list = mcpTodoResolveList(td, args, true);
  const due = args.due !== undefined ? mcpNormDue(args.due) : null;
  const prioRaw = args.priority !== undefined ? Number(args.priority) : 0;
  const priority = Math.max(0, Math.min(3, Number.isFinite(prioRaw) ? Math.floor(prioRaw) : 0));
  const maxOrder = td.tasks.reduce((m, t) => Math.max(m, Number(t && t.order) || 0), 0);
  const task = {
    id: uid('t'), title: String(titleRaw).trim().slice(0, 500), notes: args.notes === undefined ? '' : String(args.notes),
    listId: list.id || 'inbox', priority, due, repeat: null, remindOffset: null,
    done: false, completedAt: null, createdAt: mcpNowTodoIso(), order: maxOrder + 1,
    pinned: false, abandoned: false, abandonedAt: null,
    tags: mcpCleanTags(args.tags),
    subtasks: mcpCleanStrs(args.subtasks).map(s => ({ id: uid('st'), title: s.slice(0, 500), done: false })),
    stageId: ''
  };
  td.tasks.push(task);
  let curTd = mcpPushTodoFrame(td);
  try {
    await mcpCommitWrite(() => {
      const cur = state.todoData || curTd;
      cur.tasks = cur.tasks || [];
      const i = cur.tasks.findIndex(x => x.id === task.id);
      if (i >= 0) cur.tasks.splice(i, 1);
      mcpPushTodoFrame(cur);
    });
  } catch (e) { throw e; }
  mcpRefreshSidebarSafe();
  curTd = state.todoData || curTd;
  const savedTask = (curTd.tasks || []).find(x => x.id === task.id) || task;
  const out = mcpTodoOut(curTd, savedTask);
  out.saved = true;
  return out;
}
async function mcpUpdateTodo(args) {
  try { migrateTodoData(); } catch (e) { }
  const td = state.todoData;
  if (!td) throw mcpFail('TODO_STATE_ERROR', '待办数据尚未初始化');
  const id = args.id;
  if (!id || typeof id !== 'string') throw mcpFail('INVALID_ARGS', '缺少必填参数 id');
  const tasks = Array.isArray(td.tasks) ? td.tasks : (td.tasks = []);
  const idx = tasks.findIndex(t => t && t.id === id && !t.deleted);
  if (idx < 0) throw mcpFail('TODO_NOT_FOUND', `未找到待办任务 ${id}；可先调用 list_todos 查询`);
  const t = tasks[idx];
  const oldTask = JSON.parse(JSON.stringify(t));
  if (args.title !== undefined) {
    const tt = String(args.title == null ? '' : args.title).trim();
    if (!tt) throw mcpFail('INVALID_ARGS', 'title 不能为空');
    t.title = tt.slice(0, 500);
  }
  if (args.notes !== undefined) t.notes = args.notes === null ? '' : String(args.notes);
  if (args.done !== undefined) {
    const done = !!args.done;
    if (done !== !!t.done) {
      t.done = done;
      t.completedAt = done ? mcpNowTodoIso() : null;
    }
  }
  if (args.due !== undefined) t.due = mcpNormDue(args.due);
  if (args.priority !== undefined) {
    const p = Number(args.priority);
    if (!Number.isFinite(p)) throw mcpFail('INVALID_ARGS', 'priority 需为 0–3');
    t.priority = Math.max(0, Math.min(3, Math.floor(p)));
  }
  if (args.list_id !== undefined) {
    if (args.list_id === null || !String(args.list_id).trim()) throw mcpFail('INVALID_ARGS', 'list_id 不能为空；要改清单请传有效清单 ID');
    const list = mcpTodoResolveList(td, { list_id: args.list_id }, false);
    t.listId = list.id;
  }
  if (args.tags !== undefined) {
    if (!Array.isArray(args.tags)) throw mcpFail('INVALID_ARGS', 'tags 需为字符串数组');
    t.tags = mcpCleanTags(args.tags);
  }
  let curTd = mcpPushTodoFrame(td);
  try {
    await mcpCommitWrite(() => {
      const cur = state.todoData || curTd;
      cur.tasks = cur.tasks || [];
      const i = cur.tasks.findIndex(x => x.id === id);
      if (i >= 0) cur.tasks[i] = oldTask; else cur.tasks.push(oldTask);
      mcpPushTodoFrame(cur);
    });
  } catch (e) { throw e; }
  mcpRefreshSidebarSafe();
  curTd = state.todoData || curTd;
  const savedTask = (curTd.tasks || []).find(x => x.id === id) || t;
  const out = mcpTodoOut(curTd, savedTask);
  out.saved = true;
  return out;
}

/* ---------- 日程工具 ---------- */
function mcpLocalEvents() {
  return (state.events || []).filter(e => e && e.source !== 'caldav');
}
function mcpEventOut(e) {
  return {
    id: e.id, title: e.title || '未命名日程', start: e.start || '', end: e.end || '',
    all_day: !!e.allDay, place: e.place || '', note: e.note || '',
    color: e.color || '#6b93ff', doc_ids: Array.isArray(e.docIds) ? e.docIds.slice() : [],
    contacts: Array.isArray(e.contacts) ? e.contacts.slice() : []
  };
}
function mcpEventsBetween(from, to, query) {
  const q = String(query || '').trim().toLowerCase();
  return mcpLocalEvents().filter(e => {
    const s = mcpEventDateOnly(e.start), en = mcpEventDateOnly(e.end || e.start) || s;
    if (!s) return false;
    if (from && en < from) return false;
    if (to && s > to) return false;
    if (q) {
      const hay = ((e.title || '') + '\n' + (e.place || '') + '\n' + (e.note || '')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
}
function mcpListEvents(args) {
  const from = args.from ? String(args.from).slice(0, 10) : mcpTodayStr();
  const to = args.to ? String(args.to).slice(0, 10) : mcpAddDays(from, 7);
  if (!mcpValidDateStr(from) || !mcpValidDateStr(to)) throw mcpFail('INVALID_ARGS', 'from / to 格式需为 YYYY-MM-DD');
  if (to < from) throw mcpFail('INVALID_ARGS', 'to 不能早于 from');
  const limit = Math.max(1, Math.min(200, Number.isFinite(+args.limit) ? Math.floor(+args.limit) : 100));
  const rows = mcpEventsBetween(from, to, args.query).map(mcpEventOut);
  return { from, to, total: rows.length, events: rows.slice(0, limit) };
}
async function mcpCreateEvent(args) {
  const titleRaw = args.title;
  if (titleRaw === undefined || titleRaw === null || !String(titleRaw).trim()) throw mcpFail('INVALID_ARGS', '缺少必填参数 title');
  if (!args.start) throw mcpFail('INVALID_ARGS', '缺少必填参数 start');
  const startStr = String(args.start).trim().replace('T', ' ');
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(startStr);
  const allDay = args.all_day === true || dateOnly;
  const start = mcpNormEventTime(startStr, allDay);
  let end;
  if (allDay) {
    end = args.end ? mcpNormEventTime(args.end, true) : start;
    if (end < start) throw mcpFail('INVALID_ARGS', 'end 不能早于 start');
  } else {
    if (args.end) end = mcpNormEventTime(args.end, false);
    else {
      const d = new Date(start.replace(' ', 'T') + ':00');
      if (isNaN(d.getTime())) throw mcpFail('INVALID_ARGS', 'start 不是有效时间');
      d.setMinutes(d.getMinutes() + 60);
      end = `${isoOf(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    if (end < start) throw mcpFail('INVALID_ARGS', 'end 不能早于 start');
  }
  state.events = state.events || [];
  const ev = {
    id: uid('ev'), title: String(titleRaw).trim().slice(0, 300), start, end, allDay,
    place: args.place ? String(args.place) : '', note: args.note ? String(args.note) : '',
    color: args.color ? String(args.color) : '#6b93ff',
    docIds: mcpCleanStrs(args.doc_ids), contacts: mcpCleanStrs(args.contacts)
  };
  state.events.push(ev);
  try {
    await mcpCommitWrite(() => {
      state.events = (state.events || []).filter(x => x.id !== ev.id);
      try { refreshScheduleIfOpen(); } catch (e) { }
    });
  } catch (e) { throw e; }
  try { refreshScheduleIfOpen(); } catch (e) { }
  mcpRefreshSidebarSafe();
  const out = mcpEventOut(ev);
  out.saved = true;
  return out;
}

/* ---------- 简报工具 ---------- */
function mcpTodosForBrief(from, to) {
  migrateTodoData();
  const td = state.todoData || {};
  const open = (td.tasks || []).filter(t => t && !t.deleted && !t.done && !t.abandoned && !t.abandonedAt);
  const due = open.filter(t => {
    const dk = t.due ? String(t.due).slice(0, 10) : '';
    return dk && dk >= from && dk <= to;
  }).sort((a, b) => String(a.due).localeCompare(String(b.due)));
  const overdue = open.filter(t => {
    const dk = t.due ? String(t.due).slice(0, 10) : '';
    return dk && dk < from;
  }).sort((a, b) => String(a.due).localeCompare(String(b.due)));
  return { done: !!td, due: due.map(t => mcpTodoOut(td, t)), overdue };
}
function mcpNotesUpdatedBetween(from, to) {
  return docsLive().filter(d => {
    const dk = mcpLocalDateStr(d.updated);
    return dk && dk >= from && dk <= to;
  }).sort((a, b) => (b.updated || 0) - (a.updated || 0)).map(d => mcpDocOut(d, false));
}
async function mcpDailyBrief(args) {
  const date = args.date ? String(args.date).slice(0, 10) : mcpTodayStr();
  if (!mcpValidDateStr(date)) throw mcpFail('INVALID_ARGS', 'date 格式需为 YYYY-MM-DD');
  const events = mcpEventsBetween(date, date).map(mcpEventOut);
  const todoInfo = mcpTodosForBrief(date, date);
  const updated = mcpNotesUpdatedBetween(date, date);
  const recent = docsLive().slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, 5).map(d => mcpDocOut(d, false));
  return {
    date, events, due_todos: todoInfo.due, overdue_todos: todoInfo.overdue.map(t => ({ ...t, overdue_days: Math.max(1, Math.round((new Date(date + 'T00:00:00') - new Date(String(t.due).slice(0, 10) + 'T00:00:00')) / 86400000)) })),
    updated_notes: updated, recent_notes: recent,
    summary: { events: events.length, due_todos: todoInfo.due.length, overdue_todos: todoInfo.overdue.length, updated_notes: updated.length }
  };
}
async function mcpWeeklyBrief(args) {
  const start = args.start_date ? String(args.start_date).slice(0, 10) : mcpTodayStr();
  if (!mcpValidDateStr(start)) throw mcpFail('INVALID_ARGS', 'start_date 格式需为 YYYY-MM-DD');
  const days = Math.max(1, Math.min(14, Number.isFinite(+args.days) ? Math.floor(+args.days) : 7));
  const end = mcpAddDays(start, days - 1);
  const events = mcpEventsBetween(start, end).map(mcpEventOut);
  const todoInfo = mcpTodosForBrief(start, end);
  const updated = mcpNotesUpdatedBetween(start, end);
  return {
    start_date: start, end_date: end, days, events, due_todos: todoInfo.due,
    overdue_todos: todoInfo.overdue, updated_notes: updated,
    summary: { events: events.length, due_todos: todoInfo.due.length, overdue_todos: todoInfo.overdue.length, updated_notes: updated.length }
  };
}

async function mcpDispatchTool(name, rawArgs) {
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
  let data;
  switch (name) {
    case 'search_notes': data = mcpSearchNotes(args); break;
    case 'get_note': data = mcpGetNote(args); break;
    case 'create_note': data = await mcpCreateNote(args); break;
    case 'update_note': data = await mcpUpdateNote(args); break;
    case 'update_note_meta': data = await mcpUpdateNoteMeta(args); break;
    case 'list_contacts': data = await mcpListContacts(args); break;
    case 'create_contact': data = await mcpCreateContact(args); break;
    case 'update_contact': data = await mcpUpdateContact(args); break;
    case 'list_knowledge_bases': data = mcpListKnowledgeBases(); break;
    case 'list_folder_tree': data = mcpListFolderTree(args); break;
    case 'list_tags': data = mcpListTags(args); break;
    case 'list_todos': data = mcpListTodos(args); break;
    case 'create_todo': data = await mcpCreateTodo(args); break;
    case 'update_todo': data = await mcpUpdateTodo(args); break;
    case 'list_events': data = mcpListEvents(args); break;
    case 'create_event': data = await mcpCreateEvent(args); break;
    case 'get_daily_brief': data = await mcpDailyBrief(args); break;
    case 'get_weekly_brief': data = await mcpWeeklyBrief(args); break;
    default: throw mcpFail('UNKNOWN_TOOL', '未知工具：' + name);
  }
  return { content: [{ type: 'text', text: JSON.stringify(data) }], isError: false };
}
function mcpRunQueuedTool(name, args) {
  const p = mcpToolChain.then(() => mcpDispatchTool(name, args));
  mcpToolChain = p.catch(() => { });
  return p;
}
function initMcpBridge() {
  if (!inTauriShell()) return;
  try {
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (!ev || typeof ev.listen !== 'function') return;
    ev.listen('mcp-tool-call', (e) => {
      const p = e && e.payload ? e.payload : {};
      if (!p.id || !p.name) return;
      mcpRunQueuedTool(p.name, p.arguments || {})
        .then(res => tauriInvoke('mcp_tool_reply', { id: p.id, ok: true, resultJson: JSON.stringify(res) }))
        .catch(err => {
          const msg = String(err && err.message ? err.message : (err || '工具执行失败'));
          tauriInvoke('mcp_tool_reply', { id: p.id, ok: false, resultJson: msg }).catch(() => { });
        });
    }).catch(() => { });
  } catch (e) { console.warn('[mcp] 初始化桥接失败', e); }
}

/* ---------- MCP 设置界面 ---------- */
async function mcpCopyText(text, okMsg) {
  const s = String(text || '');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(s); toast(okMsg || '已复制'); return; }
  } catch (e) { }
  try {
    const ta = document.createElement('textarea');
    ta.value = s; ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
    document.body.appendChild(ta); ta.focus(); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    toast(ok ? (okMsg || '已复制') : '复制失败，请手动选择复制');
  } catch (e) { toast('复制失败，请手动选择复制'); }
}
function mcpConfigJson(st, kind) {
  if (!st) return '';
  if (kind === 'stdio') {
    return JSON.stringify({ mcpServers: { cloudcat: { command: st.binaryPath || '', args: ['--mcp-stdio'] } } }, null, 2);
  }
  return JSON.stringify({ mcpServers: { cloudcat: { type: 'http', url: st.url || '', headers: { Authorization: 'Bearer ' + (st.token || '') } } } }, null, 2);
}
function renderMcpSettings(sec, st) {
  if (!sec || !st) return;
  const q = id => $('#' + id, sec);
  const swE = q('mcpEnabledSw'), swW = q('mcpAllowWriteSw');
  if (swE) swE.checked = !!st.enabled;
  if (swW) { swW.checked = !!st.allowWrite; swW.disabled = !st.enabled; }
  const panel = $('.mcp-panel', sec); if (panel) panel.classList.toggle('mcp-off', !st.enabled);
  const stText = q('mcpStatusText');
  if (stText) {
    stText.textContent = st.enabled
      ? (st.running ? `运行中 · http://127.0.0.1:${st.port}/mcp` : '已开启但服务未运行，请检查端口或重启云猫笔记')
      : '已关闭（打开后才会在 127.0.0.1 启动本地服务）';
    stText.style.color = st.enabled && !st.running ? 'var(--danger)' : '';
  }
  const portIn = q('mcpPort'); if (portIn && document.activeElement !== portIn) portIn.value = st.port || 37821;
  const tokEl = q('mcpToken'); if (tokEl) tokEl.textContent = st.token || '—';
  const httpEl = q('mcpHttpCfg'); if (httpEl) httpEl.textContent = st.enabled ? mcpConfigJson(st, 'http') : '开启 MCP 服务后生成配置';
  const stdioEl = q('mcpStdioCfg'); if (stdioEl) stdioEl.textContent = st.enabled ? mcpConfigJson(st, 'stdio') : '开启 MCP 服务后生成配置';
  const hint = q('mcpUrlHint');
  if (hint) hint.textContent = st.enabled && st.token
    ? `服务地址：${st.url} · 鉴权方式：Authorization: Bearer <Token> · 仅本机可访问`
    : '服务尚未开启；开启后只监听本机 127.0.0.1，不会暴露到局域网。';
  const logBox = q('mcpLogList');
  if (logBox) {
    const logs = Array.isArray(st.auditLog) ? st.auditLog : [];
    if (!logs.length) logBox.innerHTML = '<div class="mcp-log-empty">暂无调用记录</div>';
    else logBox.innerHTML = logs.slice().reverse().map(x => {
      const ok = x && x.ok !== false;
      const line = `${x && x.time ? x.time : ''} · ${x && x.tool ? x.tool : ''} · ${ok ? '成功' : '失败'} · ${x && x.ms != null ? x.ms + 'ms' : ''}${x && x.summary ? ' · ' + x.summary : ''}`;
      return `<div class="mcp-log-row ${ok ? 'ok' : 'err'}" title="${mcpEscAttr(line)}">${mcpEscHtml(line)}</div>`;
    }).join('');
  }
}
function bindMcpSettings(box) {
  const sec = $('#setMcpSec', box || document);
  if (!sec) return;
  let st = null;
  const refresh = async () => {
    try {
      st = await tauriInvoke('mcp_get_status');
      renderMcpSettings(sec, st);
    } catch (e) {
      const el = $('#mcpStatusText', sec); if (el) el.textContent = '读取 MCP 状态失败：' + (e && e.message || e);
    }
  };
  const q = id => $('#' + id, sec);
  const swE = q('mcpEnabledSw');
  if (swE) swE.onchange = async () => {
    const want = swE.checked; swE.disabled = true;
    try {
      st = await tauriInvoke('mcp_set_enabled', { enabled: want });
      renderMcpSettings(sec, st);
      toast(want ? 'MCP 服务已开启' : 'MCP 服务已关闭');
    } catch (e) {
      swE.checked = !want; toast('MCP 服务操作失败：' + (e && e.message || e));
    } finally { swE.disabled = false; }
  };
  const swW = q('mcpAllowWriteSw');
  if (swW) swW.onchange = async () => {
    const want = swW.checked; swW.disabled = true;
    try {
      st = await tauriInvoke('mcp_set_allow_write', { allowWrite: want });
      renderMcpSettings(sec, st);
      toast(want ? '已允许 MCP 写入（首次写入前会自动备份数据库）' : 'MCP 已切换为只读');
    } catch (e) {
      swW.checked = !want; toast('设置失败：' + (e && e.message || e));
    } finally { swW.disabled = false; }
  };
  const portBtn = q('mcpPortSave');
  if (portBtn) portBtn.onclick = async () => {
    const v = Number(($('#mcpPort', sec) || {}).value);
    if (!Number.isInteger(v) || v < 1024 || v > 65535) { toast('端口需为 1024–65535 的整数'); return; }
    portBtn.disabled = true;
    try {
      st = await tauriInvoke('mcp_set_port', { port: v });
      renderMcpSettings(sec, st);
      toast(st.port !== v ? `端口被占用，已自动改用 ${st.port}` : `端口已保存：${st.port}`);
    } catch (e) { toast('保存端口失败：' + (e && e.message || e)); }
    finally { portBtn.disabled = false; }
  };
  const copyTok = q('mcpCopyToken');
  if (copyTok) copyTok.onclick = () => mcpCopyText(st && st.token || '', '已复制 Token');
  const copyHttp = q('mcpCopyHttp');
  if (copyHttp) copyHttp.onclick = () => mcpCopyText(mcpConfigJson(st, 'http'), '已复制 HTTP 接入配置');
  const copyStdio = q('mcpCopyStdio');
  if (copyStdio) copyStdio.onclick = () => mcpCopyText(mcpConfigJson(st, 'stdio'), '已复制 stdio 接入配置');
  const resetTok = q('mcpResetToken');
  if (resetTok) resetTok.onclick = async () => {
    const yes = await confirmBox({ title: '重置访问 Token？', desc: '重置后已配置的 MCP 客户端需要更新新的 Token 才能继续连接。', ok: '确认重置' });
    if (!yes) return;
    try {
      st = await tauriInvoke('mcp_reset_token');
      renderMcpSettings(sec, st);
      toast('Token 已重置，请更新客户端配置');
    } catch (e) { toast('重置 Token 失败：' + (e && e.message || e)); }
  };
  const refreshLog = q('mcpRefreshLog');
  if (refreshLog) refreshLog.onclick = () => refresh();
  const clearLog = q('mcpClearLog');
  if (clearLog) clearLog.onclick = async () => {
    try {
      st = await tauriInvoke('mcp_clear_log');
      renderMcpSettings(sec, st);
      toast('调用日志已清空');
    } catch (e) { toast('清空日志失败：' + (e && e.message || e)); }
  };
  refresh();
}

async function init() {
  // 桌面壳里整条顶栏参与窗口拖拽（WKWebView 不支持时也无副作用）
  if (inTauriShell()) document.body.classList.add('in-tauri');
  await Store.detect();
  try {
    state = await Store.load();
  } catch (err) {
    Store.suspended = true;
    const screen = document.createElement('main');
    screen.className = 'read-error';
    screen.innerHTML = '<section role="alert"><h2>暂时无法读取笔记</h2><p>已暂停写入，原数据保持不变。请检查存储空间和文件权限后重试。</p><button type="button">重新读取</button></section>';
    $('button', screen).onclick = () => location.reload();
    if (Store.mode === 'tauri') {
      const dir = document.createElement('button');
      dir.textContent = '打开数据目录';
      dir.onclick = () => tauriInvoke('open_data_dir').catch(() => toast('打开失败'));
      $('section', screen).append(dir);
    }
    $('.app').replaceWith(screen);
    throw err;
  }
  if (!state) {
    state = defaultState();
    persist();
  }
  if (!state.revisions) state.revisions = [];
  if (!state.settings) state.settings = defaultState().settings;
  if (state.settings.globalHotkeyOn === undefined) state.settings.globalHotkeyOn = true;
  if (!state.settings.globalHotkey) state.settings.globalHotkey = DEFAULT_HOTKEY;
  if (state.settings.todoNotifyOn === undefined) state.settings.todoNotifyOn = true;
  if (state.settings.calendarRemindOn === undefined) state.settings.calendarRemindOn = true;
  if (state.settings.sampleDataOn === undefined) state.settings.sampleDataOn = false;
  if (ensureSampleContactsSeeded()) { try { persist(); } catch (e) { } }
  // 一次性启动恢复（仅在存在待恢复清单时生效；不触碰其他文档）
  try { await applyPendingDocRecovery(); } catch (e) { console.warn('启动恢复失败', e); }
  // 启动时回到文档页与当前知识库范围（知识库首页/全部知识库/全部范围不跨启动保留）
  state.kbScopeAll = false;
  state.kbPage = 'doc';
  if (Store.failed) setTimeout(() => toast('SQLite 服务不可用，已回退到浏览器存储'), 800);

  applyAppTheme();
  applyWindowChrome();
  document.documentElement.dataset.accent = state.settings?.accent || 'green';
  applyTodoStyle();
  applyPageWidth();
  applyDocFontSize();
  renderAccount();
  // 回车统一生成 <p> 而不是 <div>，避免个别浏览器把换行渲染成内联
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { }
  bindChrome();
  bindMemoDocJump();
  bindEditor();
  renderBubble();
  renderDocFmt();
  bindToolbarOverflow();
  bindRevDrawer();
  initCellBar();
  initImgBar();
  initBlockHandle();
  initDocCat();
  initNoteFind();
  initTipLayer();
  renderSidebar();

  const first = docsLive().find(d => d.id === state.active) || docsLive()[0];
  if (first) {
    openDoc(first.id, { force: true, silent: true });
    setSaved('已保存');
  } else {
    newDoc(null);
  }
  updateEmptyState();
  try {
    const stMsg = sessionStorage.getItem('cloudcat.sampleToast');
    if (stMsg) { sessionStorage.removeItem('cloudcat.sampleToast'); setTimeout(() => toast(stMsg), 700); }
  } catch (e) { }

  // 大纲默认状态：只有上次是「固定」才常驻，否则靠右侧热区悬停唤出
  if ((state.settings.outlineOpen || state.settings.outlinePinned) && !['notes','todo','schedule','contacts'].includes(state.view)) {
    $('#outline').classList.add('show');
    $('.main').classList.add('outline-open');
    $('#btnOutline').classList.add('on');
    $('#outlinePin').classList.add('on');
    $('#outlinePin').title = '已固定：点击取消固定';
    $('#outlinePin').setAttribute('aria-label', '取消固定大纲');
    buildOutline();
  }

  // PWA + 备份
  initPWA();
  initBackup().then(updateBackupUI);

  // 桌面壳：注册全局快捷键
  if (inTauriShell()) syncGlobalHotkey();
  // 桌面壳：注册 MCP 工具调用事件桥（由内置 MCP 服务转发到本地前端执行）
  initMcpBridge();

  // 启动后自动核对一次 OSS：即使没有手动编辑，同步结构升级（如知识库目录布局变化）也能及时上传增量
  if (inTauriShell()) setTimeout(() => { try { scheduleOssAutoUpload(1000); } catch (e) { } }, 2500);

  // 待办到期提醒：系统级本地通知 + 应用内提醒（启动后调度并检查、每 15 秒巡检、窗口回到前台时补查）
  initTodoSystemNotificationEvents();
  scheduleNativeTodoNotifications();
  scheduleReminderCheck(1600);
  setInterval(() => { try { checkTodoReminders(); } catch (e) { } }, 15000);
  window.addEventListener('focus', () => scheduleReminderCheck(500));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleReminderCheck(500); });

  // 日历订阅：启动后延迟同步（15 分钟内已同步则跳过），之后每 15 分钟巡检一次
  if (Array.isArray(state.calSubs) && state.calSubs.some(s => s.enabled !== false)) {
    setTimeout(() => { syncAllCalendars(false, { onlyDue: true }); }, 3500);
    setInterval(() => { syncAllCalendars(false, { onlyDue: true }); }, 15 * 60000);
  }

  // 桌面壳自检：把界面是否渲染完整回报给 Rust，写入 ready.json 便于排查
  if (inTauriShell()) {
    setTimeout(() => {
      try {
        tauriInvoke('report_ready', {
          payload: JSON.stringify({
            mode: Store.mode,
            docs: (state.docs || []).length,
            toolbar: !!document.querySelector('#docFmt'),
            toolbarBtns: document.querySelectorAll('#dfInner button').length,
            sidebarItems: document.querySelectorAll('.doc-item').length,
            hasEditor: !!document.querySelector('#editor'),
            title: document.querySelector('#docTitle')?.value || '',
            at: new Date().toISOString()
          })
        });
      } catch (e) { }
    }, 600);
  }

  // 自动备份巡检
  setInterval(() => {
    if (!state.settings.autoBackup) return;
    if (!backupDir || backupStatus !== 'ready') return;
    const gap = (state.settings.backupInterval || 5) * 60000;
    if (Date.now() - (lastBackupAt || state.settings.lastBackupAt || 0) >= gap) runBackup('auto');
  }, 30000);

  // manifest 快捷方式：?new=1
  if (/[?&]new=1/.test(location.search)) setTimeout(() => newDoc(), 300);
}

// 桌面壳里错误信息会被 WebView 吞成 "Script error."，这里主动把真实原因带出来
init().catch(e => {
  const info = { bootFail: true, msg: String(e && e.message || e), stack: String(e && e.stack || '').slice(0, 1200) };
  window.__BOOT_ERR__.push('init: ' + info.msg);
  try {
    if (window.__TAURI__ && window.__TAURI__.core) {
      window.__TAURI__.core.invoke('report_ready', { payload: JSON.stringify(info) });
    }
  } catch (err) { }
  console.error('init failed', e);
});
