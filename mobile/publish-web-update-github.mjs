#!/usr/bin/env node
/**
 * 云猫笔记（开源版）· Web 页面包发布到 GitHub Release
 *
 * 将 mobile/www 打成 Web 页面包 zip，上传为 GitHub Release 资产
 *   cloudcat-notes-<tag>-web.zip
 * 供 Android 客户端「设置 → 关于 → 检查更新」从 GitHub 拉取并应用内热更新（免重装 APK）。
 *
 * 用法：
 *   node publish-web-update-github.mjs --tag v1.2.0 [--notes "更新说明"] [--dry-run]
 *   可选：--www ./www  --repo superxu001/cloudcat-notes  --out <输出目录>
 *        --web-code 10200  --min-native 10200
 *        --token <github token>（或环境变量 GITHUB_TOKEN / GH_TOKEN）
 *        --no-clobber（同名资产已存在时报错退出，不覆盖）
 *
 * 约定：
 *   - 包根目录附带 web-bundle.json：{ webCode, webVersion, minNativeVersionCode, builtAt }
 *     客户端安装页面包前会校验 minNativeVersionCode：当前 APK 版本更低时提示先更新客户端
 *   - webCode / minNativeVersionCode 默认等于该 tag 对应的 versionCode：主*10000 + 次*100 + 修订
 *     若页面包兼容旧版客户端（仅 Web 改动），可传 --min-native <旧客户端 versionCode> 或 --min-native 0，
 *     让旧版 APK 直接热更新页面而不必重装 APK；不传时旧客户端会提示需要新版客户端并转为 APK 更新
 *   - 没有 token 或传入 --dry-run 时只生成 zip 并打印 gh 上传命令，不访问网络
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
    out[k] = v;
  }
  return out;
}
function versionCodeOfTag(t) {
  const m = String(t || '').match(/^v?(\d+)\.(\d+)\.(\d+)/i);
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : 0;
}

const args = parseArgs(process.argv);
const here = path.dirname(new URL(import.meta.url).pathname);
const wwwDir = path.resolve(args.www || path.join(here, 'www'));
if (!fs.existsSync(path.join(wwwDir, 'index.html'))) {
  console.error('未找到页面包入口：' + path.join(wwwDir, 'index.html'));
  process.exit(1);
}
let tag = String(args.tag || '').trim();
if (!tag) {
  try { tag = fs.readFileSync(path.join(here, '..', 'VERSION'), 'utf8').trim(); } catch (e) { tag = ''; }
}
if (!/^v?\d+\.\d+\.\d+/.test(tag)) {
  console.error('参数无效：--tag 需形如 v1.2.0（或先写入 VERSION 文件）');
  process.exit(2);
}
if (!tag.startsWith('v')) tag = 'v' + tag;
const codeAtTag = versionCodeOfTag(tag);
const webCode = Number(args['web-code'] || codeAtTag);
// --min-native 0 表示不限制；未传时默认等于本 tag 的 versionCode（旧客户端会走 APK 更新）
const minNativeArg = args['min-native'];
const minNativeVersionCode = (minNativeArg !== undefined && minNativeArg !== '' && minNativeArg !== 'true')
  ? Number(minNativeArg)
  : codeAtTag;
if (!codeAtTag || !webCode) {
  console.error('无法确定版本号：tag=' + tag);
  process.exit(2);
}
const repo = String(args.repo || 'superxu001/cloudcat-notes').trim();
const dryRun = args['dry-run'] === 'true' || args.dryRun === 'true';
const noClobber = args['no-clobber'] === 'true' || args.noClobber === 'true';
const token = String(args.token || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
const assetName = 'cloudcat-notes-' + tag.replace(/[^A-Za-z0-9._-]/g, '_') + '-web.zip';
const outDir = path.resolve(args.out || path.join(here, '..', 'release', tag));
const outZip = path.join(outDir, assetName);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ym-web-bundle-'));
const stageDir = path.join(tmpRoot, 'bundle');
let exitCode = 0;
try {
  fs.mkdirSync(stageDir, { recursive: true });
  // 复制 www（跳过系统垃圾文件），再写入包清单
  fs.cpSync(wwwDir, stageDir, {
    recursive: true,
    filter: src => {
      const base = path.basename(src);
      return base !== '.DS_Store' && base !== '__MACOSX' && base !== '.git';
    }
  });
  const manifest = {
    webCode,
    webVersion: tag,
    minNativeVersionCode,
    builtAt: new Date().toISOString(),
    notes: String(args.notes || '')
  };
  fs.writeFileSync(path.join(stageDir, 'web-bundle.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  fs.mkdirSync(outDir, { recursive: true });
  try { fs.rmSync(outZip, { force: true }); } catch (e) { }
  const zipRun = spawnSync('zip', ['-r', '-q', '-X', outZip, '.', '-x', '*.DS_Store', '-x', '__MACOSX/*'], { cwd: stageDir, encoding: 'utf8' });
  if (zipRun.error || zipRun.status !== 0) {
    throw new Error('打包 zip 失败：' + (zipRun.error ? zipRun.error.message : (zipRun.stderr || ('exit ' + zipRun.status))));
  }
  const zipBuf = fs.readFileSync(outZip);
  if (zipBuf.length < 20 * 1024 || zipBuf.slice(0, 2).toString() !== 'PK') throw new Error('生成的页面包无效');
  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
  console.log('==> 页面包已生成：' + outZip + '（' + (zipBuf.length / 1024).toFixed(1) + ' KB）');
  console.log('    资产名：' + assetName);
  console.log('    webCode=' + webCode + '  minNativeVersionCode=' + minNativeVersionCode);
  console.log('    sha256=' + sha256);

  if (dryRun || !token) {
    console.log('==> 未上传' + (dryRun ? '（--dry-run）' : '（未提供 GITHUB_TOKEN / GH_TOKEN）') + '。可执行：');
    console.log('    gh release upload ' + tag + ' "' + outZip + '" --repo ' + repo + ' --clobber');
    process.exitCode = 0;
  } else {
    const gh = async (method, url, headers, body) => {
      const res = await fetch(url, {
        method,
        headers: {
          'User-Agent': 'cloudcat-notes-release-script',
          'Accept': 'application/vnd.github+json',
          'Authorization': 'Bearer ' + token,
          ...(headers || {})
        },
        body
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch (e) { json = null; }
      return { status: res.status, json, text };
    };
    console.log('==> 查询 GitHub Release ' + tag + ' …');
    const rel = await gh('GET', 'https://api.github.com/repos/' + repo + '/releases/tags/' + encodeURIComponent(tag));
    if (rel.status === 404) {
      console.error('未找到 GitHub Release ' + tag + '。请先创建 Release 并上传安装包，例如：');
      console.error('  gh release create ' + tag + ' release/' + tag + '/* --repo ' + repo + ' --title "' + tag + '" --notes "..."');
      process.exitCode = 1;
    } else if (rel.status !== 200 || !rel.json || !rel.json.id) {
      console.error('读取 Release 失败：HTTP ' + rel.status + ' ' + String(rel.text || '').slice(0, 200));
      process.exitCode = 1;
    } else {
      const existing = (rel.json.assets || []).find(a => a && a.name === assetName);
      if (existing) {
        if (noClobber) {
          console.error('Release ' + tag + ' 已存在同名资产：' + assetName + '（--no-clobber）');
          process.exitCode = 1;
        } else {
          console.log('==> 删除已有同名资产：' + assetName);
          const del = await gh('DELETE', 'https://api.github.com/repos/' + repo + '/releases/assets/' + existing.id);
          if (del.status !== 204 && del.status !== 200) {
            console.error('删除旧资产失败：HTTP ' + del.status + ' ' + String(del.text || '').slice(0, 200));
            process.exitCode = 1;
          }
        }
      }
      if (!process.exitCode) {
        console.log('==> 上传页面包到 Release ' + tag + ' …');
        const up = await gh(
          'POST',
          'https://uploads.github.com/repos/' + repo + '/releases/' + rel.json.id + '/assets?name=' + encodeURIComponent(assetName),
          { 'Content-Type': 'application/zip', 'Content-Length': String(zipBuf.length) },
          zipBuf
        );
        if (up.status === 201 && up.json) {
          console.log('==> 上传完成：' + (up.json.browser_download_url || ''));
          console.log('    size=' + up.json.size + '  sha256=' + sha256);
        } else {
          console.error('上传失败：HTTP ' + up.status + ' ' + String(up.text || '').slice(0, 300));
          process.exitCode = 1;
        }
      }
    }
  }
} catch (e) {
  console.error('发布失败：' + e.message);
  exitCode = 1;
} finally {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { }
}
if (exitCode) process.exit(exitCode);