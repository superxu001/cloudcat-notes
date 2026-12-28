#!/usr/bin/env node
/**
 * 云猫笔记 · 电脑 → 手机局域网同步服务（零依赖）
 *
 * 默认行为（推荐）：直接读取电脑端云猫笔记的 SQLite 数据库 cloudcat.db（只读，无需导出 JSON）。
 * 在装有桌面端并打开过的电脑上运行本脚本，会自动找到数据库并把最新内容提供给手机。
 *
 * 用法：
 *   node mobile/pc-sync.mjs                 # 自动找桌面端 cloudcat.db，找不到再找最新备份 JSON
 *   node mobile/pc-sync.mjs --db 路径.db    # 指定 SQLite 数据库
 *   node mobile/pc-sync.mjs 备份文件.json    # 读取导出的 JSON 备份（备用）
 *   node mobile/pc-sync.mjs --json          # 强制只用 JSON 备份模式
 *   node mobile/pc-sync.mjs --port 8787     # 指定端口（默认 8787）
 *
 * 说明：手机端 WebView 不能直接访问电脑磁盘，所以由本脚本在电脑上读数据库，
 * 手机在同一 Wi-Fi 下通过 HTTP 拉取快照。数据库读取是只读的，不会修改桌面端数据；
 * 桌面端保存后，手机再次连接/重新拉取即可拿到最新内容。
 *
 * 直接读数据库需要 Node 22+（内置 node:sqlite）；低版本 Node 请使用 JSON 备份模式。
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const hereDir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
function argValue(name) {
  const i = args.indexOf(name);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
  const kv = args.find(a => a.startsWith(name + '='));
  return kv ? kv.slice(name.length + 1) : '';
}
if (args.includes('--help') || args.includes('-h')) {
  console.log(`云猫笔记 电脑→手机同步服务

用法：
  node mobile/pc-sync.mjs [备份文件.json | 数据库.db] [--db 路径.db] [--file 备份.json] [--json] [--port 8787]

说明：
  1. 推荐直接读取电脑端 SQLite 数据库：自动查找 ~/Library/Application Support/com.cloudcat.notes/cloudcat.db
     （或项目目录下的 cloudcat.db）；无需先在设置里导出 JSON，手机每次连接都读取最新内容
  2. 运行本脚本，终端会显示手机端要填的 http://192.168.x.x:8787 地址
  3. 手机和电脑连同一个 Wi-Fi，手机端打开 抽屉 → 电脑同步，填入地址并连接
  4. 也可以打开电脑浏览器访问 http://localhost:端口 查看状态或换数据源
  5. 没有数据库时自动回退读取 下载/桌面 最新的 云猫笔记-备份-*.json

注意：直接读取 cloudcat.db 需要 Node 22+；旧版 Node 请使用 JSON 备份模式`);
  process.exit(0);
}
const PORT = Number(argValue('--port') || process.env.PORT || 8787);
const forceJson = args.includes('--json');
let explicitDb = argValue('--db');
let explicitFile = argValue('--file');
const positional = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--port' || a === '--file' || a === '--db') { i++; continue; }
  if (a.startsWith('-')) continue;
  positional.push(a);
}
if (!explicitDb && !explicitFile && positional.length) {
  const p = positional[0];
  if (/\.(db|sqlite|sqlite3)$/i.test(p)) explicitDb = p;
  else explicitFile = p;
}

const MAX_BODY = 300 * 1024 * 1024;
let current = null; // { kind:'db'|'file'|'upload', path, raw, data, info }
let sqliteDriver = null;

async function getSqliteDriver() {
  if (sqliteDriver) return sqliteDriver;
  try {
    const mod = await import('node:sqlite');
    if (mod && mod.DatabaseSync) { sqliteDriver = mod.DatabaseSync; return sqliteDriver; }
  } catch (e) { /* ignore */ }
  throw new Error('当前 Node 版本不支持直接读取 SQLite（需要 Node 22+）。可改用 JSON 备份模式：node mobile/pc-sync.mjs --json');
}

function summarize(src, raw, data) {
  const docs = Array.isArray(data.docs) ? data.docs : [];
  const live = docs.filter(d => d && !d.deleted).length;
  return {
    ready: true,
    kind: src.kind || 'file',
    file: src.label || (src.path ? path.basename(src.path) : '(浏览器上传)'),
    path: src.path || '',
    exportedAt: data.__exportedAt || null,
    docs: live,
    allDocs: docs.length,
    events: Array.isArray(data.events) ? data.events.length : 0,
    folders: Array.isArray(data.folders) ? data.folders.length : 0,
    revisions: Array.isArray(data.revisions) ? data.revisions.length : 0,
    updatedAt: Date.now(),
  };
}

/* 与桌面端 load() 相同的历史版本预算裁剪，避免手机端拉取过多历史版本 */
const REV_BUDGET_CHARS = 12 * 1024 * 1024;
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
    if (kept.length && chars + n > REV_BUDGET_CHARS) continue;
    kept.push(r); chars += n;
  }
  kept.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return kept;
}

/* ---------- 数据源 1：直接读取电脑端 SQLite（cloudcat.db） ---------- */
async function buildDbSnapshot(dbPath) {
  const DatabaseSync = await getSqliteDriver();
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch (e) {
    throw new Error(`无法打开电脑端数据库（可能被占用）：${dbPath}：${e.message}`);
  }
  try {
    const metaRow = db.prepare("SELECT value FROM app_state WHERE key = 'state'").get();
    if (!metaRow || !metaRow.value) throw new Error('数据库里还没有笔记数据（app_state.state 为空）。请先打开并保存一次桌面端云猫笔记。');
    const data = JSON.parse(metaRow.value);
    if (!data || !Array.isArray(data.docs)) throw new Error('数据库里的笔记状态格式异常（缺少 docs）');

    // 正文：桌面 Tauri 版拆分为 doc:<id> 行；旧格式直接放在 state.docs[].content
    const contents = new Map();
    for (const row of db.prepare("SELECT key, value FROM app_state WHERE key LIKE 'doc:%'").all()) {
      contents.set(String(row.key).slice(4), row.value == null ? '' : row.value);
    }
    (data.docs || []).forEach(d => {
      if (d && contents.has(d.id)) d.content = contents.get(d.id) || '';
      else if (typeof d.content !== 'string') d.content = '';
    });

    // 历史版本：rev:<docId> 行，每行是该文档的 JSON 数组
    const revs = [];
    for (const row of db.prepare("SELECT key, value FROM app_state WHERE key LIKE 'rev:%'").all()) {
      try {
        const arr = JSON.parse(row.value || '[]');
        if (Array.isArray(arr)) revs.push(...arr);
      } catch (e) { /* 忽略损坏的单篇历史 */ }
    }
    data.revisions = pruneRevList(revs, data.settings && data.settings.revKeep);

    // 数据时间取数据库主文件 / WAL 的最新修改时间
    let sourceMs = 0;
    for (const f of [dbPath, dbPath + '-wal']) {
      try { sourceMs = Math.max(sourceMs, fs.statSync(f).mtimeMs); } catch (e) { /* ignore */ }
    }
    const exportedAt = new Date(sourceMs || Date.now()).toISOString();
    data.__exportedAt = exportedAt;

    const payload = { app: 'cloudcat-notes', version: 1, exportedAt, source: 'pc-sqlite', data };
    const raw = JSON.stringify(payload);
    const info = summarize({ kind: 'db', label: '电脑数据库 cloudcat.db', path: dbPath }, raw, data);
    return { kind: 'db', path: dbPath, raw, data, info };
  } finally {
    try { db.close(); } catch (e) { /* ignore */ }
  }
}

/* ---------- 数据源 2：导出的 JSON 备份文件 ---------- */
function loadFileSnapshot(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const json = JSON.parse(raw);
  const data = json && json.data ? json.data : json;
  if (!data || !Array.isArray(data.docs)) throw new Error('不是云猫笔记备份（缺少 data.docs）');
  let exportedAt = (json && json.exportedAt) || data.__exportedAt || null;
  if (!exportedAt) {
    try { exportedAt = fs.statSync(file).mtime.toISOString(); } catch (e) { /* ignore */ }
  }
  data.__exportedAt = exportedAt;
  // 仍是旧版整包备份时顺手补齐标准导出外壳，手机端校验读取 data 不影响
  const outRaw = json && json.data ? raw : JSON.stringify({ app: 'cloudcat-notes', version: 1, exportedAt, data });
  const info = summarize({ kind: 'file', label: path.basename(file), path: file }, outRaw, data);
  return { kind: 'file', path: file, raw: outRaw, data, info };
}

function findDbPath() {
  if (forceJson) return '';
  if (explicitDb) {
    const abs = path.resolve(explicitDb);
    if (!fs.existsSync(abs)) throw new Error(`数据库不存在：${abs}`);
    return abs;
  }
  const home = os.homedir();
  const candidates = [
    // macOS Tauri app_data_dir：~/Library/Application Support/com.cloudcat.notes/cloudcat.db
    path.join(home, 'Library', 'Application Support', 'com.cloudcat.notes', 'cloudcat.db'),
    path.join(home, 'Library', 'Application Support', '云猫笔记', 'cloudcat.db'),
    // Windows
    process.env.APPDATA ? path.join(process.env.APPDATA, 'com.cloudcat.notes', 'cloudcat.db') : '',
    process.env.APPDATA ? path.join(process.env.APPDATA, '云猫笔记', 'cloudcat.db') : '',
    // Linux
    path.join(home, '.local', 'share', 'com.cloudcat.notes', 'cloudcat.db'),
    // 项目目录 / 当前目录
    path.join(process.cwd(), 'cloudcat.db'),
    path.join(hereDir, '..', 'cloudcat.db'),
    path.join(hereDir, '..', 'desktop', 'cloudcat.db'),
  ].filter(Boolean);
  for (const p of candidates) {
    try { if (fs.statSync(p).isFile()) return p; } catch (e) { /* ignore */ }
  }
  return '';
}

function findLatestBackup() {
  const home = os.homedir();
  const dirs = [path.join(home, 'Downloads'), path.join(home, 'Desktop'), process.cwd()];
  let best = null;
  for (const dir of dirs) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (!/^云猫笔记.*备份.*\.json$/i.test(name) && !/^yunmao.*backup.*\.json$/i.test(name)) continue;
      try {
        const full = path.join(dir, name);
        const st = fs.statSync(full);
        if (st.isFile() && (!best || st.mtimeMs > best.mtimeMs)) best = { full, mtimeMs: st.mtimeMs };
      } catch { /* ignore */ }
    }
  }
  return best ? best.full : '';
}

async function refreshFromDisk() {
  // 显式指定 JSON 文件时优先（兼容旧用法）
  if (explicitFile) {
    const abs = path.resolve(explicitFile);
    if (!fs.existsSync(abs)) throw new Error(`文件不存在：${abs}`);
    current = loadFileSnapshot(abs);
    return current.info;
  }
  const db = findDbPath();
  if (db) {
    current = await buildDbSnapshot(db);
    return current.info;
  }
  if (forceJson) {
    const file = findLatestBackup();
    if (!file) throw new Error('没有找到备份 JSON 文件。请先在云猫笔记里导出备份，或去掉 --json 直接读取电脑端数据库。');
    current = loadFileSnapshot(file);
    return current.info;
  }
  const file = findLatestBackup();
  if (file) {
    current = loadFileSnapshot(file);
    return current.info;
  }
  throw new Error('没有找到电脑端数据库 cloudcat.db，也没有找到备份 JSON。请先打开一次云猫笔记桌面端，或把备份 JSON 拖到电脑网页里。');
}

function lanUrls() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const it of ifs[name] || []) {
      if (it.family !== 'IPv4' || it.internal) continue;
      if (/^169\.254\./.test(it.address)) continue;
      out.push({ name, ip: it.address, url: `http://${it.address}:${PORT}` });
    }
  }
  const score = ip => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  out.sort((a, b) => score(a.ip) - score(b.ip));
  return out;
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
}
function send(res, code, body, type = 'application/json; charset=utf-8') {
  cors(res);
  res.writeHead(code, { 'Content-Type': type });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtTime(v) {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v).replace('T', ' ').slice(0, 19);
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

function operatorPage() {
  const info = current ? current.info : null;
  const urls = lanUrls();
  const urlItems = urls.length
    ? urls.map(u => `<li><b>${esc(u.url)}</b><span>${esc(u.name)}</span></li>`).join('')
    : '<li><span>没有检测到局域网 IP，请确认电脑已连接 Wi-Fi</span></li>';
  const isDb = info && info.kind === 'db';
  const stateHtml = info
    ? `<div class="ok">${isDb ? '已直接读取电脑端数据库' : '已加载备份'}</div>
       <div class="meta"><b>${esc(info.file)}</b>
       <span>${info.docs} 篇笔记 · ${info.events} 条日程 · ${info.folders} 个文件夹${info.revisions ? ' · ' + info.revisions + ' 个历史版本' : ''}${info.exportedAt ? ' · 数据时间 ' + esc(fmtTime(info.exportedAt)) : ''}</span>
       ${info.path ? `<span class="path">${esc(info.path)}</span>` : ''}</div>`
    : `<div class="warn">还没有加载数据</div>
       <div class="meta"><span>默认会自动读取电脑端云猫笔记的 SQLite 数据库 cloudcat.db（无需导出 JSON）。如果没有找到，请先打开一次桌面端云猫笔记，或点击下面选择 JSON 备份文件。</span></div>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>云猫笔记 · 电脑同步服务</title>
<style>
  :root{--brand:#00b96b;--ink:#1f2329;--muted:#646a73;--line:#e5e6eb;--bg:#f7f8fa;}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;}
  .wrap{max-width:720px;margin:0 auto;padding:32px 20px 60px;}
  h1{font-size:24px;margin:0 0 6px;display:flex;align-items:center;gap:10px}
  h1 i{width:12px;height:12px;border-radius:50%;background:var(--brand);display:inline-block}
  .sub{color:var(--muted);margin:0 0 22px}
  .card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px 20px;margin-bottom:16px;box-shadow:0 2px 8px rgba(20,24,32,.04)}
  .card h2{font-size:16px;margin:0 0 12px}
  .ok{color:#0a8a52;font-weight:650;margin-bottom:6px}
  .warn{color:#d97706;font-weight:650;margin-bottom:6px}
  .meta b{display:block;font-size:16px;margin-bottom:2px}
  .meta span{display:block;color:var(--muted);font-size:13.5px}
  .meta .path{font-family:ui-monospace,Menlo,monospace;font-size:12px;word-break:break-all;margin-top:4px;color:#8a9099}
  ul.urls{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
  ul.urls li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:#fafbfc}
  ul.urls b{font-family:ui-monospace,Menlo,monospace;font-size:16.5px;color:#0a8a52;user-select:all}
  ul.urls span{color:var(--muted);font-size:12.5px}
  .steps{margin:0;padding-left:20px;color:#40454b}
  .steps li{margin:5px 0}
  .row{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
  button{font:inherit;padding:9px 16px;border-radius:9px;border:1px solid var(--line);background:#fff;cursor:pointer;color:var(--ink)}
  button.primary{background:var(--brand);border-color:var(--brand);color:#fff;font-weight:600}
  button:active{transform:translateY(1px)}
  input[type=file]{display:none}
  .hint{margin:10px 0 0;color:var(--muted);font-size:13px}
  code{background:#eef1f4;padding:2px 6px;border-radius:5px;font-family:ui-monospace,Menlo,monospace;font-size:13px}
  .log{margin-top:10px;color:var(--muted);font-size:13px;min-height:20px}
</style></head><body><div class="wrap">
  <h1><i></i>云猫笔记 · 电脑同步服务</h1>
  <p class="sub">直接读取电脑端云猫笔记数据库（cloudcat.db）的最新内容，通过同一个 Wi-Fi 提供给手机端拉取。保持本窗口开启，手机同步完成后可按 Ctrl+C 结束。</p>
  <div class="card">
    <h2>当前数据源</h2>
    ${stateHtml}
    <div class="row">
      <button class="primary" id="rescan">刷新数据源</button>
      <button id="pick">改用 JSON 备份文件</button>
      <input type="file" id="file" accept=".json,application/json">
    </div>
    <p class="hint">读取数据库是只读操作，不会改动电脑端笔记；桌面端保存新内容后，手机端重新连接即可拿到最新快照。</p>
    <div class="log" id="log"></div>
  </div>
  <div class="card">
    <h2>手机端填写这个地址</h2>
    <ul class="urls">${urlItems}</ul>
    <p class="hint">手机和电脑需连接同一个 Wi-Fi；手机端打开：抽屉 → 电脑同步 → 输入上面的地址 → 连接。也可以在手机端直接选择备份 JSON 文件导入。</p>
  </div>
  <div class="card">
    <h2>操作步骤</h2>
    <ol class="steps">
      <li>电脑端打开云猫笔记（新建或保存过一篇笔记即可，无需导出 JSON）。</li>
      <li>在云猫笔记项目根目录运行 <code>node mobile/pc-sync.mjs</code>（Node 22+ 直接读取 <code>cloudcat.db</code>）。</li>
      <li>手机端进入 <b>电脑同步</b>，填入上方地址并连接，选择「覆盖本机」或「合并笔记」。</li>
      <li>手机端本地使用 SQLite 数据库存储，同步后数据保存在手机本地数据库里，重启不丢。</li>
    </ol>
  </div>
</div>
<script>
const $ = s => document.querySelector(s);
const log = t => { $('#log').textContent = t || ''; };
$('#rescan').onclick = async () => {
  log('正在读取…');
  try { const r = await fetch('/api/rescan', { method: 'POST' }); const j = await r.json(); if (!r.ok) throw new Error(j.error || '读取失败'); log('已刷新，刷新页面中…'); location.reload(); }
  catch (e) { log(e.message || '读取失败'); }
};
$('#pick').onclick = () => $('#file').click();
$('#file').onchange = async () => {
  const f = $('#file').files[0]; if (!f) return;
  log('正在上传 ' + f.name + '…');
  try {
    const r = await fetch('/api/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: await f.text() });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || '上传失败'); log('已加载，刷新页面中…'); location.reload();
  } catch (e) { log(e.message || '上传失败'); }
};
</script></body></html>`;
}

/* ---------- 图片开关：服务端按 images=0/1 剥离或内联图片 ---------- */
function pcDataDirCandidates() {
  const home = os.homedir();
  return [
    path.join(home, 'Library', 'Application Support', 'com.cloudcat.notes'),
    path.join(home, 'Library', 'Application Support', '云猫笔记'),
    process.env.APPDATA ? path.join(process.env.APPDATA, 'com.cloudcat.notes') : '',
    path.join(home, '.local', 'share', 'com.cloudcat.notes'),
  ].filter(Boolean);
}
function mimeForFile(p) {
  const ext = path.extname(p).toLowerCase();
  const map = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.avif': 'image/avif' };
  return map[ext] || 'application/octet-stream';
}
function inlineAssetUrlsInString(input, cache) {
  const PREFIX = 'asset://localhost/';
  let out = '';
  let rest = input;
  while (true) {
    const idx = rest.indexOf(PREFIX);
    if (idx < 0) { out += rest; break; }
    out += rest.slice(0, idx);
    const after = rest.slice(idx + PREFIX.length);
    const m = after.match(/^[^"'<>&\s)\n\r\t]*/);
    const rawPath = m ? m[0] : '';
    const used = rawPath.length;
    let dataUrl = cache.get(rawPath);
    if (dataUrl === undefined) {
      dataUrl = '';
      let decoded = rawPath;
      try { decoded = decodeURIComponent(rawPath); } catch (e) { /* ignore */ }
      const candidates = [];
      if (decoded.startsWith('/')) candidates.push(decoded);
      else {
        candidates.push('/' + decoded);
        for (const d of pcDataDirCandidates()) {
          candidates.push(path.join(d, decoded));
          candidates.push(path.join(d, 'assets', decoded));
        }
      }
      for (const d of pcDataDirCandidates()) candidates.push(path.join(d, 'assets', rawPath.replace(/^\/+/, '')));
      for (const p of candidates) {
        try {
          if (fs.statSync(p).isFile()) {
            dataUrl = 'data:' + mimeForFile(p) + ';base64,' + fs.readFileSync(p).toString('base64');
            break;
          }
        } catch (e) { /* ignore */ }
      }
      cache.set(rawPath, dataUrl);
    }
    out += dataUrl;
    rest = after.slice(used);
  }
  return out;
}
function stripImgHtml(input) {
  if (typeof input !== 'string' || input.indexOf('<') < 0) return input;
  if (!/<\s*(figure|img)\b/i.test(input)) return input;
  let out = input.replace(/<figure\b[^>]*img-blk[^>]*>[\s\S]*?<\/figure>/gi, '');
  out = out.replace(/<img\b[^>]*>/gi, '');
  return out;
}
function transformSnapshotValue(v, includeImages, cache) {
  if (typeof v === 'string') {
    if (includeImages) {
      if (v.includes('asset://localhost/')) return inlineAssetUrlsInString(v, cache);
      return v;
    }
    if (/^data:image\//i.test(v) && v.length > 256) return '';
    if (v.includes('<') && /<\s*(figure|img)\b/i.test(v)) return stripImgHtml(v);
    return v;
  }
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) v[i] = transformSnapshotValue(v[i], includeImages, cache);
    return v;
  }
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) v[k] = transformSnapshotValue(v[k], includeImages, cache);
    return v;
  }
  return v;
}
function snapshotResponseRaw(url) {
  const imagesParam = url.searchParams.get('images');
  const includeImages = !(imagesParam === '0' || imagesParam === 'false' || imagesParam === 'no');
  try {
    const payload = JSON.parse(current.raw);
    const data = payload && payload.data ? payload.data : payload;
    transformSnapshotValue(data, includeImages, new Map());
    return JSON.stringify(payload && payload.data ? payload : { app: 'cloudcat-notes', version: 1, exportedAt: payload.exportedAt || data.__exportedAt || null, data });
  } catch (e) {
    return current.raw;
  }
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url || '/', 'http://localhost');
  if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); res.end(); return; }
  if (req.method === 'GET' && u.pathname === '/api/ping') { send(res, 200, { ok: true, app: 'yunmao-pc-sync' }); return; }
  if (req.method === 'GET' && u.pathname === '/api/info') {
    send(res, 200, current ? { ok: true, ...current.info } : { ok: false, ready: false });
    return;
  }
  if (req.method === 'GET' && (u.pathname === '/api/snapshot' || u.pathname === '/api/data')) {
    if (!current) { send(res, 404, '电脑端还没有加载数据，请确认云猫笔记桌面端数据库存在，或先在电脑页面选择备份文件', 'text/plain; charset=utf-8'); return; }
    try {
      // 数据库 / 文件数据源每次请求都重新读取，保证手机拿到电脑上的最新内容
      if (current.kind === 'db') {
        const snap = await buildDbSnapshot(current.path);
        current.raw = snap.raw; current.data = snap.data; current.info = snap.info;
      } else if (current.kind === 'file' && current.path) {
        try { const snap = loadFileSnapshot(current.path); current.raw = snap.raw; current.data = snap.data; current.info = snap.info; } catch (e) { /* 文件被移走时继续用上次缓存 */ }
      }
      cors(res);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(snapshotResponseRaw(u));
    } catch (e) {
      send(res, 500, { ok: false, error: e.message || '读取电脑数据失败' });
    }
    return;
  }
  if (req.method === 'POST' && u.pathname === '/api/rescan') {
    try { await refreshFromDisk(); send(res, 200, { ok: true, ...current.info }); }
    catch (e) { send(res, 400, { ok: false, error: e.message }); }
    return;
  }
  if (req.method === 'POST' && u.pathname === '/api/upload') {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const json = JSON.parse(raw);
        const data = json && json.data ? json.data : json;
        if (!data || !Array.isArray(data.docs)) throw new Error('不是云猫笔记备份（缺少 data.docs）');
        const exportedAt = (json && json.exportedAt) || data.__exportedAt || new Date().toISOString();
        data.__exportedAt = exportedAt;
        const outRaw = JSON.stringify({ app: 'cloudcat-notes', version: 1, exportedAt, data });
        current = { kind: 'upload', path: '', raw: outRaw, data, info: summarize({ kind: 'upload', label: '(浏览器上传)' }, outRaw, data) };
        send(res, 200, { ok: true, ...current.info });
      } catch (e) { send(res, 400, { ok: false, error: e.message }); }
    });
    return;
  }
  if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
    send(res, 200, operatorPage(), 'text/html; charset=utf-8');
    return;
  }
  send(res, 404, 'Not found', 'text/plain; charset=utf-8');
});

try {
  const info = await refreshFromDisk();
  const srcLabel = info.kind === 'db' ? '电脑端 SQLite 数据库' : '备份文件';
  console.log(`\n已加载${srcLabel}：${info.file}`);
  if (info.path) console.log(`  ${info.path}`);
  console.log(`  ${info.docs} 篇笔记 · ${info.events} 条日程 · ${info.folders} 个文件夹${info.revisions ? ' · ' + info.revisions + ' 个历史版本' : ''}${info.exportedAt ? ' · 数据时间 ' + fmtTime(info.exportedAt) : ''}`);
} catch (e) {
  console.log(`\n提示：${e.message}`);
  console.log('服务仍会启动，可在电脑浏览器打开的页面里「刷新数据源」或选择 JSON 文件。');
}

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n端口 ${PORT} 已被占用，请换一个端口：node mobile/pc-sync.mjs --port 8788`);
  } else console.error(err);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  const urls = lanUrls();
  console.log(`\n云猫笔记同步服务已启动（端口 ${PORT}）`);
  console.log(`电脑本机页面：http://localhost:${PORT}`);
  if (urls.length) {
    console.log('手机端填写地址（手机和电脑连同一个 Wi-Fi）：');
    for (const u of urls) console.log(`  ${u.url}   (${u.name})`);
  } else {
    console.log('未检测到局域网 IP：请把电脑连接到 Wi-Fi 后重试，或在浏览器里选择 JSON 文件后直接在手机端导入。');
  }
  console.log('\n按 Ctrl+C 停止服务。\n');
});