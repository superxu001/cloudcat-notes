// 把前端复制到 dist/ 供 Tauri 打包。
//
// 关键：桌面壳的入口必须直接是主程序本身。
// 之前把浏览器的 UA 跳转页（index.html）当入口，Tauri 加载后要 location.replace
// 到「%E4%BA%91...」这种百分号编码的中文路径，在 tauri 自定义协议下跳不过去，
// 结果停在跳转页 —— 表现就是"没有工具栏、目录树点不动"。
import { mkdirSync, copyFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)).replace(/\/scripts$/, '');
const DIST = join(ROOT, 'dist');

// [源文件, 目标文件名]
const MAP = [
  ['云猫笔记.html', 'index.html'],   // 主程序直接作为入口，避免中文路径跳转
  ['app.js', 'app.js'],               // 主脚本外置：Tauri 会阻止内联 script 执行
  ['qrcode.js', 'qrcode.js'],         // 同步二维码生成库（本地打包，离线可用）
  ['icon-180.png', 'icon-180.png'],
  ['icon-192.png', 'icon-192.png'],
  ['yunmao-logo-W2-bare-600.png', 'yunmao-logo-W2-bare-600.png'],
  ['icon-512.png', 'icon-512.png'],
  ['icon-cloudcat.png', 'icon-cloudcat.png'],
  ['manifest.webmanifest', 'manifest.webmanifest'],
  ['mindnote.html', 'mindnote.html'],
  ['feishu-board.html', 'feishu-board.html'],
  ['todo.html', 'todo.html'],
  ['memo.html', 'memo.html'],
  ['contacts.html', 'contacts.html'],   // 联系人模块（独立单文件，iframe 载入）
  ['projects.html', 'projects.html'],   // 项目模块（独立单文件，iframe 载入）
  ['board/index.html', 'board/index.html'],
  ['board/styles.css', 'board/styles.css'],
  ['board/js/util.js', 'board/js/util.js'],
  ['board/js/store.js', 'board/js/store.js'],
  ['board/js/layout.js', 'board/js/layout.js'],
  ['board/js/router.js', 'board/js/router.js'],
  ['board/js/render.js', 'board/js/render.js'],
  ['board/js/edit.js', 'board/js/edit.js'],
  ['board/js/interactions.js', 'board/js/interactions.js'],
  ['board/js/ui.js', 'board/js/ui.js'],
  ['board/js/app.js', 'board/js/app.js']
];

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
mkdirSync(join(DIST, 'board', 'js'), { recursive: true });

let n = 0;
for (const [src, dest] of MAP) {
  const from = join(ROOT, src);
  if (!existsSync(from)) { console.warn('  跳过（不存在）:', src); continue; }
  copyFileSync(from, join(DIST, dest));
  n++;
}

// 自检：入口必须包含主程序的标志性代码，不能是跳转页
const entry = join(DIST, 'index.html');
const head = existsSync(entry) ? readFileSync(entry, 'utf8') : '';
const looksLikeRedirect = !head.includes('docFmt') && head.includes('location.replace');
if (looksLikeRedirect || head.length < 20000) {
  console.error('✗ 入口文件不是主程序（可能是跳转页或复制失败），构建中止');
  process.exit(1);
}

console.log(`已准备前端 ${n} 个文件 -> dist/（入口 index.html = 主程序，${(head.length / 1024).toFixed(0)} KB）`);
