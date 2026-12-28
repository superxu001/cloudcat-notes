#!/usr/bin/env node
// 云猫笔记 · 云电脑开源版 · 基线快照（参考 Native 的 _历史版本 约定）
//
// 用法：
//   node scripts/baseline.mjs                 # 用当前 VERSION + 今天日期生成/更新基线
//   node scripts/baseline.mjs --date 20261227 # 指定日期
//   node scripts/baseline.mjs --no-zip        # 不生成同名 zip
//
// 产物：_历史版本/V<版本>-baseline-<YYYYMMDD>/
//   ├── cloudcat-desktop-<版本>/desktop/   desktop 源码快照（排除 node_modules / dist / src-tauri/target）
//   ├── cloudcat-mobile-<版本>/mobile/     mobile 源码快照（排除 android 构建缓存）
//   ├── artifacts/                         该版本已有的桌面安装包（如已放入）
//   ├── baseline-manifest.json
//   └── VERSION / README.md
// 以及同级 zip：_历史版本/云猫笔记-OpenSource-V<版本>-baseline-<YYYYMMDD>.zip
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawVersion = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(); // v1.2.0
const bare = rawVersion.replace(/^v/i, ''); // 1.2.0
const tag = 'V' + bare; // V1.2.0

const argv = process.argv.slice(2);
const now = new Date();
let date = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
const di = argv.indexOf('--date');
if (di >= 0 && argv[di + 1]) date = argv[di + 1];
const makeZip = !argv.includes('--no-zip');

const historyDir = path.join(root, '_历史版本');
const baseName = `${tag}-baseline-${date}`;
const outDir = path.join(historyDir, baseName);

function copyTree(src, dst, excludes = []) {
  fs.cpSync(src, dst, {
    recursive: true,
    filter(s) {
      const rel = path.relative(src, s).split(path.sep).join('/');
      if (rel === '') return true;
      if (rel.endsWith('.DS_Store')) return false;
      return !excludes.some(ex => rel === ex || rel.startsWith(ex + '/'));
    }
  });
}

console.log(`==> 生成基线：${outDir}`);
// 重跑基线时保留已放入的 artifacts/（安装包）
const artifactsDir = path.join(outDir, 'artifacts');
let savedArtifacts = '';
if (fs.existsSync(artifactsDir) && fs.readdirSync(artifactsDir).length) {
  savedArtifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'cloudcat-baseline-artifacts-'));
  fs.cpSync(artifactsDir, savedArtifacts, { recursive: true });
}
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const desktopDest = path.join(outDir, `cloudcat-desktop-${bare}`, 'desktop');
const mobileDest = path.join(outDir, `cloudcat-mobile-${bare}`, 'mobile');
copyTree(path.join(root, 'desktop'), desktopDest, ['node_modules', 'dist', 'src-tauri/target']);
copyTree(path.join(root, 'mobile'), mobileDest, [
  'android/.gradle',
  'android/build',
  'android/app/build',
  'android/.idea',
  'android/local.properties'
]);
fs.copyFileSync(path.join(root, 'VERSION'), path.join(outDir, 'VERSION'));
fs.copyFileSync(path.join(root, 'README.md'), path.join(outDir, 'README.md'));

if (savedArtifacts) {
  fs.cpSync(savedArtifacts, artifactsDir, { recursive: true });
  fs.rmSync(savedArtifacts, { recursive: true, force: true });
}
const artifacts = fs.existsSync(artifactsDir) ? fs.readdirSync(artifactsDir).filter(n => !n.startsWith('.')) : [];

const manifest = {
  version: rawVersion,
  date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
  desktop_source: `cloudcat-desktop-${bare}/desktop`,
  mobile_source: `cloudcat-mobile-${bare}/mobile`,
  artifacts: artifacts.map(n => `artifacts/${n}`),
  release_url: `https://github.com/superxu001/cloudcat-notes/releases/tag/${rawVersion}`,
  zip: `云猫笔记-OpenSource-${baseName}.zip`
};
fs.writeFileSync(path.join(outDir, 'baseline-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

if (makeZip) {
  const zipPath = path.join(historyDir, `云猫笔记-OpenSource-${baseName}.zip`);
  fs.rmSync(zipPath, { force: true });
  execFileSync('ditto', ['-c', '-k', '--keepParent', outDir, zipPath]);
  console.log(`==> 已生成 zip：${zipPath}`);
}

console.log(`==> 完成：${outDir}`);
console.log(`    源码快照：cloudcat-desktop-${bare} / cloudcat-mobile-${bare}`);
if (artifacts.length) console.log(`    安装包：${artifacts.length} 个`);