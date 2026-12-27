// 开发用静态服务器：给 tauri dev 提供 devUrl，前端改动不触发 Rust 重编译。
// 额外提供 SSE 热重载：保存 app.js / HTML 后 WebView 自动刷新，不用手动 Cmd+R。
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { watch } from 'node:fs';
import { join, extname, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)).replace(/\/scripts$/, '');
const PORT = Number(process.env.DEV_PORT || 5180);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

/* ---------- 热重载：SSE 广播 ---------- */
const clients = new Set();
let debounce = null;

function broadcast() {
  for (const res of clients) {
    try { res.write('data: reload\n\n'); } catch (e) { clients.delete(res); }
  }
}

// 只关心前端源文件；dist / node_modules / src-tauri 的变化一律忽略（否则会自己触发自己）
watch(ROOT, { recursive: true }, (_evt, file) => {
  if (!file) return;
  if (/^(dist|node_modules|src-tauri|\.git)(\/|$)/.test(file)) return;
  if (!/\.(html|js|css|webmanifest)$/.test(file)) return;
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    console.log('[dev] 变更 ->', file);
    broadcast();
  }, 150);
});

/* ---------- HTTP ---------- */
const server = createServer(async (req, res) => {
  try {
    let path = decodeURIComponent((req.url || '/').split('?')[0]);

    // 热重载通道
    if (path === '/__reload') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive'
      });
      res.write(': connected\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    if (path === '/' || path === '') path = '/云猫笔记.html';   // 桌面壳入口直接是主程序

    const file = join(ROOT, path);
    if (!file.startsWith(ROOT)) {
      res.writeHead(403).end('forbidden');
      return;
    }

    const info = await stat(file).catch(() => null);
    if (!info || !info.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('404 ' + path);
      return;
    }

    let body = await readFile(file);
    const type = MIME[extname(file).toLowerCase()] || 'application/octet-stream';

    // 给 HTML 注入热重载客户端（只影响 dev，不动源文件）
    if (extname(file) === '.html') {
      const inject = `<script>try{new EventSource('/__reload').onmessage=function(){location.reload()}}catch(e){}</script>`;
      body = Buffer.from(body.toString('utf8').replace('</body>', inject + '</body>'), 'utf8');
    }

    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
  } catch (e) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('500 ' + e.message);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[dev] http://127.0.0.1:${PORT}  ->  ${basename(ROOT)}/`);
  console.log('[dev] 保存前端文件后自动刷新，Rust 改动才需要重编译');
});
