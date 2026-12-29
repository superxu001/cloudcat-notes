// 同步桌面端构建产物到 mobile/www，并注入移动端适配资源
// 用法：node mobile/sync-web.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '../desktop/dist');
const dst = path.resolve(here, 'www');
if (!fs.existsSync(src)) { console.error('未找到 desktop/dist，请先运行 desktop 的构建'); process.exit(1); }
fs.mkdirSync(dst, { recursive: true });

// 保留移动端自有资源，其余从桌面产物覆盖
const keep = new Set(['mobile-store.js', 'mobile.js', 'mobile-sync-v2.js', 'mobile-sync-ui.js', 'mobile-app.css', 'mobile-native.css', 'mobile-sync-center.css', 'mobile-projects.css', 'mobile-memo.css', 'mobile-todo.css', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'jsQR.js']);
function copyDir(from, to, depth = 0) {
  for (const ent of fs.readdirSync(from, { withFileTypes: true })) {
    if (ent.name === '.DS_Store') continue;
    const s = path.join(from, ent.name), d = path.join(to, ent.name);
    if (ent.isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyDir(s, d, depth + 1); continue; }
    if (depth === 0 && keep.has(ent.name)) continue;
    fs.copyFileSync(s, d);
  }
}
copyDir(src, dst);

const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">';

const pages = {
  'index.html': { htmlClass: 'm-app', css: ['mobile-app.css', 'mobile-native.css', 'mobile-sync-center.css'], preJs: ['mobile-store.js', 'jsQR.js'], js: ['mobile.js', 'mobile-sync-v2.js', 'mobile-sync-ui.js'] },
  'projects.html': { htmlClass: 'm-page-projects', css: ['mobile-projects.css'], js: ['mobile.js'] },
  'memo.html': { htmlClass: 'm-page-memo', css: ['mobile-memo.css'], js: ['mobile.js'] },
  'todo.html': { htmlClass: 'm-page-todo', css: ['mobile-todo.css'], js: ['mobile.js'] },
  'contacts.html': { htmlClass: 'm-page-contacts', css: [], js: ['mobile.js'] }
};

const BOOT_SPLASH_FILE = path.join(here, 'boot-splash.html');
function injectBootSplash(html) {
  if (html.includes('id="mBootSplash"') || !fs.existsSync(BOOT_SPLASH_FILE)) return html;
  const frag = fs.readFileSync(BOOT_SPLASH_FILE, 'utf8');
  return html.replace(/<body([^>]*)>/i, m => m + '\n' + frag);
}

function inject(file, cfg) {
  const f = path.join(dst, file);
  if (!fs.existsSync(f)) { console.warn('跳过（不存在）:', file); return; }
  let s = fs.readFileSync(f, 'utf8');
  // 注入根 class
  s = s.replace(/<html\b([^>]*)>/i, (m, attrs) => {
    if (/\bclass=/.test(attrs)) return '<html' + attrs.replace(/class="([^"]*)"/, (mm, c) => `class="${c} ${cfg.htmlClass}"`) + '>';
    return '<html class="' + cfg.htmlClass + '"' + attrs + '>';
  });
  // viewport：替换或补加
  if (/<meta\s+name=["']viewport["'][^>]*>/i.test(s)) {
    s = s.replace(/<meta\s+name=["']viewport["'][^>]*>/i, VIEWPORT);
  } else if (/<head[^>]*>/i.test(s)) {
    s = s.replace(/<head[^>]*>/i, m => m + '\n' + VIEWPORT);
  }
  // 移动端样式插到 </head> 前（位于内联样式之后）
  const cssTags = (cfg.css || []).filter(c => !s.includes('href="' + c + '"')).map(c => `<link rel="stylesheet" href="${c}">`).join('\n');
  if (cssTags) {
    s = s.replace(/<\/head>/i, cssTags + '\n</head>');
  }
  // 需要在 app.js 之前执行的脚本（例如原生 SQLite 存储钩子）
  const preJsTags = (cfg.preJs || []).filter(j => !s.includes('src="' + j + '"')).map(j => `<script src="${j}"></script>`).join('\n');
  if (preJsTags) {
    if (/<script\s+src=["']app\.js["']/i.test(s)) {
      s = s.replace(/(<script\s+src=["']app\.js["'])/i, preJsTags + '\n$1');
    } else {
      s = s.replace(/<\/body>/i, preJsTags + '\n</body>');
    }
  }
  // 移动端脚本插到 </body> 前
  const jsTags = (cfg.js || []).filter(j => !s.includes('src="' + j + '"')).map(j => `<script src="${j}"></script>`).join('\n');
  if (jsTags) {
    s = s.replace(/<\/body>/i, jsTags + '\n</body>');
  }
  // 移动端冷启动不预加载联系人与项目 iframe 的整页 JS/CSS，首次进入对应 Tab 时再按需加载
  if (file === 'index.html') {
    s = s.replace(/<iframe id="contactsFrame"\s+src="contacts\.html"/, '<iframe id="contactsFrame" data-src="contacts.html"');
    s = s.replace(/<iframe id="projectsFrame"\s+src="projects\.html\?embed=1"/, '<iframe id="projectsFrame" data-src="projects.html?embed=1"');
  }
  // 冷启动过渡背景：紧跟 <body> 注入，先于桌面模板/脚本绘制，盖住初始化空白文档闪屏
  if (file === 'index.html') s = injectBootSplash(s);
  fs.writeFileSync(f, s);
}

for (const [file, cfg] of Object.entries(pages)) inject(file, cfg);


// 移动端联系人同步：把宿主 state.people/peopleInfo 完整覆盖进联系人模块，而不是只补缺失姓名（否则 PC 修改/删除联系人永远不生效）
{
  const contactsFile = path.join(dst, 'contacts.html');
  if (fs.existsSync(contactsFile) && !fs.readFileSync(contactsFile, 'utf8').includes('__mSetPeopleFromHost')) {
    let c = fs.readFileSync(contactsFile, 'utf8');
    const marker = '      setNotes(notes) {';
    const method = [
      "      __mSetPeopleFromHost: true,",
      "      setPeople(list, info) {",
      "        const names = Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x) : [];",
      "        const inf = info && typeof info === 'object' ? info : {};",
      "        const uniq = []; const seen = new Set();",
      "        // 只以主程序传入的联系人名单为准；peopleInfo 里残留的旧键不能复活成联系人",
      "        names.forEach((n) => { if (!seen.has(n)) { seen.add(n); uniq.push(n); } });",
      "        const byName = new Map(state.contacts.map((c) => [String(c.name || ''), c]));",
      "        const nowIso = new Date().toISOString();",
      "        state.contacts = uniq.map((name) => {",
      "          const old = byName.get(name) || null;",
      "          const p = inf[name] && typeof inf[name] === 'object' ? inf[name] : {};",
      "          const base = old ? Object.assign({}, old) : { id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, role: '', dept: '', company: '', phone: '', email: '', tags: [], favorite: false, note: '', createdAt: nowIso, updatedAt: nowIso };",
      "          base.name = name;",
      "          base.role = String(p.role || ''); base.dept = String(p.dept || ''); base.company = String(p.company || '');",
      "          base.phone = String(p.phone || ''); base.email = String(p.email || '');",
      "          base.note = String(p.note || '');",
      "          return base;",
      "        });",
      "        if (state.selectedId && !state.contacts.some((c) => c.id === state.selectedId)) state.selectedId = state.contacts[0] ? state.contacts[0].id : null;",
      "        if (!state.selectedId && state.contacts[0]) state.selectedId = state.contacts[0].id;",
      "        saveState();",
      "        renderAll();",
      "        return true;",
      "      },",
      ""
    ].join('\n');
    if (c.includes(marker)) {
      c = c.replace(marker, method + marker);
      // 移动端联系人页不使用内置示例联系人：无本地缓存时先为空，等宿主把电脑端联系人灌入
      const seedInit = 'state = loaded || seedState();';
      if (c.includes(seedInit)) {
        c = c.replace(seedInit, "state = loaded || (document.documentElement.classList.contains('m-page-contacts') ? { version: 1, contacts: [], notes: [], selectedId: null } : seedState());");
      } else {
        console.warn('未找到 contacts.html init 种子行，跳过移动端默认联系人禁用');
      }
      fs.writeFileSync(contactsFile, c);
    } else {
      console.warn('未找到 contacts.html setNotes 注入标记，跳过联系人同步补丁');
    }
  }
}

// 仅对移动端副本的 app.js 注入钩子：在任何异步检测/加载之前切换到原生 SQLite 存储
// （桌面端 app.js 与 desktop/ 目录完全不动；每次同步后重新注入）
{
  const appFile = path.join(dst, 'app.js');
  if (fs.existsSync(appFile)) {
    let app = fs.readFileSync(appFile, 'utf8');
    const marker = '// 桌面壳里错误信息会被 WebView 吞成 "Script error."';
    const hook = "if (window.__MOBILE_STORE_INIT__) { try { window.__MOBILE_STORE_INIT__(); } catch (e) { console.error('[mobile-store] init failed', e); } }\n";
    if (!app.includes('__MOBILE_STORE_INIT__') && app.includes(marker)) {
      app = app.replace(marker, hook + marker);
      fs.writeFileSync(appFile, app);
    } else if (!app.includes('__MOBILE_STORE_INIT__')) {
      console.warn('未找到 app.js 注入标记，跳过 mobile-store 钩子注入');
    }

    // 移动端原生 SQLite 模式下，设置「数据占用」直接标明已启用，不再显示会触发桌面本机 /api/ping 的「切换到 SQLite」按钮
    const oldStoreRow = [
      "        ${Store.mode === 'tauri'",
      "          ? '<button class=\"mbtn\" id=\"btnOpenDataDir\">打开数据目录</button>'",
      "          : `<button class=\"mbtn\" id=\"btnStoreSwitch\">${Store.mode === 'sqlite' ? '切换到浏览器' : '切换到 SQLite'}</button>`}"
    ].join('\n');
    const newStoreRow = [
      "        ${Store.mode === 'native'",
      "          ? '<span class=\"m-store-badge\" id=\"mNativeDbState\">已使用 SQLite</span>'",
      "          : Store.mode === 'tauri'",
      "          ? '<button class=\"mbtn\" id=\"btnOpenDataDir\">打开数据目录</button>'",
      "          : `<button class=\"mbtn\" id=\"btnStoreSwitch\">${Store.mode === 'sqlite' ? '切换到浏览器' : '切换到 SQLite'}</button>`}"
    ].join('\n');
    if (app.includes(oldStoreRow)) {
      app = app.replace(oldStoreRow, newStoreRow);
    } else if (!app.includes('mNativeDbState')) {
      console.warn('未找到数据占用按钮模板，跳过移动端 SQLite 状态替换');
    }

    // 移动端本地存储说明同步按 native 模式展示
    const oldHelp = "    <p>${Store.mode === 'tauri' ? '桌面版把笔记保存在本机 SQLite 数据库中。仅配置 OSS 后可将数据库快照上传到指定存储桶。' : '笔记默认保存在浏览器本地存储中。'}打开「设置 → 数据占用」可查看备份选项。外置附件和独立联系人需另行备份。</p>";
    const newHelp = "    <p>${Store.mode === 'tauri' ? '桌面版把笔记保存在本机 SQLite 数据库中。仅配置 OSS 后可将数据库快照上传到指定存储桶。' : (Store.mode === 'native' ? '手机版把笔记保存在应用私有 SQLite 数据库（cloudcat.db）中，离线可用。' : '笔记默认保存在浏览器本地存储中。')}打开「设置 → 数据占用」可查看备份选项。外置附件和独立联系人需另行备份。</p>";
    if (app.includes(oldHelp)) app = app.replace(oldHelp, newHelp);

    // 移动端首屏优化：跳过启动时自动打开首篇文档；点开文档前按需读取该篇正文
    if (!app.includes('__MOBILE_DEFER_INITIAL_DOC__')) {
      const markerOpenDoc = 'function openDoc(id, opts = {}) {';
      if (app.includes(markerOpenDoc)) {
        app = app.replace(markerOpenDoc, markerOpenDoc + "\n  try { if (window.__mStoreEnsureDocLoaded) window.__mStoreEnsureDocLoaded(id); } catch (e) { }");
      }
      const oldInit = [
        "  const first = docsLive().find(d => d.id === state.active) || docsLive()[0];",
        "  if (first) {",
        "    openDoc(first.id, { force: true, silent: true });",
        "    setSaved('已保存');",
        "  } else {",
        "    newDoc(null);",
        "  }",
        "  updateEmptyState();"
      ].join('\n');
      const newInit = [
        "  if (window.__MOBILE_DEFER_INITIAL_DOC__) {",
        "    // 移动端首屏是笔记首页：不在启动时渲染桌面编辑器里的首篇文档，等用户点开时再加载",
        "    updateEmptyState();",
        "  } else {",
        "    const first = docsLive().find(d => d.id === state.active) || docsLive()[0];",
        "    if (first) {",
        "      openDoc(first.id, { force: true, silent: true });",
        "      setSaved('已保存');",
        "    } else {",
        "      newDoc(null);",
        "    }",
        "    updateEmptyState();",
        "  }"
      ].join('\n');
      if (app.includes(oldInit)) app = app.replace(oldInit, newInit);
      else console.warn('未找到启动打开首篇文档的代码块，跳过移动端延迟打开补丁');
    }
    // 移动端联系人同步：绑定/打开联系人页前先把宿主 state 的联系人灌入模块，避免旧 localStorage 反向覆盖已同步数据
    if (!app.includes('__mPushPeopleToContactsModule')) {
      const cMarker = "    syncPeopleFromContactsModule();\n    pushNotesToContactsModule();";
      if (app.includes(cMarker)) {
        // 移动端先由宿主把电脑端联系人覆盖进联系人模块；在 mobile.js 还没就绪或灌入失败时，
        // 绝不能反向把联系人模块的内置示例联系人同步回宿主 state.people
        const gate = [
          "    try {",
          "      if (window.__mPushPeopleToContactsModule) {",
          "        if (window.__mPushPeopleToContactsModule()) syncPeopleFromContactsModule();",
          "      } else if (!document.documentElement.classList.contains('m-app')) {",
          "        syncPeopleFromContactsModule();",
          "      }",
          "    } catch (e) { }",
          "    pushNotesToContactsModule();"
        ].join('\n');
        app = app.replace(cMarker, gate);
        const delayedSync = "      try { syncPeopleFromContactsModule(); pushNotesToContactsModule(); } catch (e) { }";
        if (app.includes(delayedSync)) {
          app = app.replace(delayedSync, "      try { if (!window.__mPushPeopleToContactsModule || window.__mPushPeopleToContactsModule()) syncPeopleFromContactsModule(); pushNotesToContactsModule(); } catch (e) { }");
        }
      } else {
        console.warn('未找到 bindContactsFrame 联系人同步标记');
      }
      const oldLegacy = "  if (syncPeopleIntoContactsModule()) {";
      if (app.includes(oldLegacy)) {
        app = app.replace(oldLegacy, "  if (false && syncPeopleIntoContactsModule()) {");
      }
    }

    // 移动端按需加载联系人 / 项目 iframe（HTML 中初始为 data-src，无 src）
    if (!app.includes('function ensureProjectsFrameLoaded()')) {
      const markerProjects = "function bindProjectsFrame() {\n  const f = $('#projectsFrame');";
      if (app.includes(markerProjects)) {
        app = app.replace(markerProjects, [
          "function ensureProjectsFrameLoaded() {",
          "  const f = $('#projectsFrame');",
          "  if (!f) return;",
          "  if (!f.getAttribute('src')) {",
          "    const src = f.getAttribute('data-src') || 'projects.html?embed=1';",
          "    if (src) f.setAttribute('src', src);",
          "  }",
          "}",
          "function bindProjectsFrame() {",
          "  ensureProjectsFrameLoaded();",
          "  const f = $('#projectsFrame');"
        ].join('\n'));
      }
      const oldRenderProjects = "  const pane = $('#projectsPage');\n  if (pane) pane.hidden = false;\n  bindProjectsFrame();";
      const newRenderProjects = "  const pane = $('#projectsPage');\n  if (pane) pane.hidden = false;\n  ensureProjectsFrameLoaded();\n  bindProjectsFrame();";
      if (app.includes(oldRenderProjects)) app = app.replace(oldRenderProjects, newRenderProjects);
    }
    if (!app.includes('function ensureContactsFrameLoaded()')) {
      const markerContacts = "function contactsFrameWin() {\n  const f = $('#contactsFrame');";
      if (app.includes(markerContacts)) {
        app = app.replace(markerContacts, [
          "function ensureContactsFrameLoaded() {",
          "  const f = $('#contactsFrame');",
          "  if (!f) return;",
          "  if (!f.getAttribute('src')) {",
          "    const src = f.getAttribute('data-src') || 'contacts.html';",
          "    if (src) f.setAttribute('src', src);",
          "  }",
          "}",
          "function contactsFrameWin() {",
          "  const f = $('#contactsFrame');"
        ].join('\n'));
      }
      const oldBindContacts = "function bindContactsFrame() {\n  const f = $('#contactsFrame');";
      const newBindContacts = "function bindContactsFrame() {\n  ensureContactsFrameLoaded();\n  const f = $('#contactsFrame');";
      if (app.includes(oldBindContacts)) app = app.replace(oldBindContacts, newBindContacts);
      const oldRenderContacts = "function renderContactsPage() {\n  const page = $('#contactsPage');\n  if (!page) return;\n  if (state.view !== 'contacts') return;";
      const newRenderContacts = "function renderContactsPage() {\n  const page = $('#contactsPage');\n  if (!page) return;\n  if (state.view !== 'contacts') return;\n  ensureContactsFrameLoaded();";
      if (app.includes(oldRenderContacts)) app = app.replace(oldRenderContacts, newRenderContacts);
    }

    fs.writeFileSync(appFile, app);
  }
}

// 其余可能存在的子页面只补 viewport，避免默认 980px 缩放
for (const ent of fs.readdirSync(dst, { withFileTypes: true })) {
  if (!ent.isFile() || !/\.html?$/i.test(ent.name)) continue;
  if (pages[ent.name]) continue;
  const f = path.join(dst, ent.name);
  let s = fs.readFileSync(f, 'utf8');
  if (/<meta\s+name=["']viewport["'][^>]*>/i.test(s)) s = s.replace(/<meta\s+name=["']viewport["'][^>]*>/i, VIEWPORT);
  else if (/<head[^>]*>/i.test(s)) s = s.replace(/<head[^>]*>/i, m => m + '\n' + VIEWPORT);
  fs.writeFileSync(f, s);
}
console.log('已同步 mobile/www 并注入移动端适配资源');
