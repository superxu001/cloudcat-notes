#!/usr/bin/env node
/**
 * 将 mobile/www 打成 Web 页面包（zip）发布到云猫笔记 OSS 同步目录的 app/ 子目录，
 * 并写入 app/web-latest.json，供 Android 客户端「设置 → 关于 → 检查更新」热更新页面，
 * 无需重新安装 APK（仅 Web 资源改动时适用；原生改动仍发 APK）。
 *
 * 用法：
 *   node publish-web-update.mjs --web-version v1.1.0-web.1 --web-code 2 --notes "更新说明"
 *   可选：--min-native 10100  --www ./www  --config <oss-config.json>
 *        --endpoint ...  --bucket ...  --prefix ...  --sync-prefix ...
 * 默认读取 ~/.config/cloudcat/oss-config.json，也可用 --config 指定
 * 凭证只在本机内存中使用，不会写入产物或打印。
 *
 * 注意：webCode 必须比客户端当前页面包 webCode 大才会触发更新（内置页面包为 1，之后依次 +1）。
 *       minNativeVersionCode 表示新页面包要求的 APK versionCode，低版本客户端会自动改为检查 APK 更新。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import http from 'node:http';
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
const args = parseArgs(process.argv);
const here = path.dirname(new URL(import.meta.url).pathname);
const wwwDir = path.resolve(args.www || path.join(here, 'www'));
if (!fs.existsSync(path.join(wwwDir, 'index.html'))) {
  console.error('未找到页面包入口：' + path.join(wwwDir, 'index.html'));
  process.exit(1);
}
const webVersion = String(args['web-version'] || 'v1.1.0-web.1').trim();
const webCode = Number(args['web-code'] || 2);
let minNativeVersionCode = Number(args['min-native'] || 0);
if (!minNativeVersionCode) {
  try {
    const gradle = fs.readFileSync(path.join(here, 'android/app/build.gradle'), 'utf8');
    minNativeVersionCode = Number((gradle.match(/versionCode\s+(\d+)/) || [])[1] || 0);
  } catch (e) { minNativeVersionCode = 0; }
}
if (!webVersion || !webCode || webCode < 2) {
  console.error('参数无效：--web-version 必填，--web-code 必须 >= 2（内置页面包为 1）');
  process.exit(2);
}
if (!minNativeVersionCode) {
  console.error('无法确定 minNativeVersionCode，请通过 --min-native 传入');
  process.exit(2);
}

const cfgPath = args.config || process.env.CLOUDCAT_OSS_CONFIG || path.join(os.homedir(), '.config', 'cloudcat', 'oss-config.json');
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (e) {
  console.error('读取 OSS 配置失败：' + cfgPath + '（' + e.message + '）');
  process.exit(1);
}
const endpoint = String(args.endpoint || cfg.endpoint || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
const bucket = String(args.bucket || cfg.bucket || '').trim();
const ak = String(cfg.accessKeyId || '').trim();
const sk = String(cfg.accessKeySecret || '').trim();
if (!endpoint || !bucket || !ak || !sk) {
  console.error('OSS 配置不完整（需要 endpoint、bucket、accessKeyId、accessKeySecret）');
  process.exit(1);
}
const rawSync = String(args['sync-prefix'] || cfg.syncPrefix || '').trim().replace(/^\/+/, '');
let prefix;
if (rawSync) prefix = rawSync.endsWith('/') ? rawSync : rawSync + '/';
else {
  let p = String(args.prefix || cfg.prefix || 'cloudcat/').trim() || 'cloudcat/';
  if (!p.endsWith('/')) p += '/';
  prefix = p + 'sync/v1/';
}

function encPath(key) { return key.split('/').map(s => encodeURIComponent(s)).join('/'); }
function putObject(key, buf, contentType) {
  return new Promise((resolve, reject) => {
    const ep = endpoint.startsWith('http://') || endpoint.startsWith('https://') ? endpoint : 'https://' + endpoint;
    const isLocal = /^http:\/\//.test(ep) || /localhost|127\.0\.0\.1/.test(ep);
    const base = new URL(ep);
    let url, hostHeader;
    if (isLocal) {
      url = new URL(base.protocol + '//' + base.host + '/' + encodeURIComponent(bucket) + '/' + encPath(key));
      hostHeader = base.host;
    } else {
      url = new URL(base.protocol + '//' + bucket + '.' + base.host + '/' + encPath(key));
      hostHeader = bucket + '.' + base.host;
    }
    const date = new Date().toUTCString();
    const toSign = 'PUT\n\n' + contentType + '\n' + date + '\n/' + bucket + '/' + key;
    const sig = crypto.createHmac('sha1', sk).update(toSign, 'utf8').digest('base64');
    const lib = url.protocol === 'http:' ? http : https;
    const req = lib.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || undefined,
      path: url.pathname + url.search,
      method: 'PUT',
      headers: {
        'Host': hostHeader,
        'Date': date,
        'Content-Type': contentType,
        'Content-Length': buf.length,
        'Authorization': 'OSS ' + ak + ':' + sig,
        'Connection': 'close'
      }
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.statusCode);
        else reject(new Error('OSS PUT HTTP ' + res.statusCode + '：' + body.slice(0, 300)));
      });
    });
    req.on('error', reject);
    req.setTimeout(180000, () => req.destroy(new Error('上传超时')));
    req.end(buf);
  });
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ym-web-bundle-'));
const zipPath = path.join(tmpDir, 'web.zip');
try {
  const zipRun = spawnSync('zip', ['-r', '-q', '-X', zipPath, '.', '-x', '*.DS_Store', '-x', '__MACOSX/*'], { cwd: wwwDir, encoding: 'utf8' });
  if (zipRun.error || zipRun.status !== 0) {
    throw new Error('打包 zip 失败：' + (zipRun.error ? zipRun.error.message : (zipRun.stderr || ('exit ' + zipRun.status))));
  }
  const zipBuf = fs.readFileSync(zipPath);
  if (zipBuf.length < 20 * 1024 || zipBuf.slice(0, 2).toString() !== 'PK') throw new Error('生成的页面包无效');
  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
  const safeVersion = webVersion.replace(/[^A-Za-z0-9._-]/g, '_');
  const bundleKey = 'app/yunmao-web-' + safeVersion + '.zip';
  const fullBundleKey = prefix + bundleKey;
  const manifestKey = 'app/web-latest.json';
  const fullManifestKey = prefix + manifestKey;
  const manifest = {
    webCode,
    webVersion,
    minNativeVersionCode,
    bundleKey,
    sha256,
    size: zipBuf.length,
    notes: String(args.notes || ''),
    publishedAt: new Date().toISOString()
  };
  console.log('==> 上传页面包：' + fullBundleKey + '（' + (zipBuf.length / 1024 / 1024).toFixed(2) + ' MB）');
  await putObject(fullBundleKey, zipBuf, 'application/zip');
  console.log('==> 发布页面包清单：' + fullManifestKey);
  await putObject(fullManifestKey, Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json; charset=utf-8');
  console.log('==> 发布完成');
  console.log(JSON.stringify(manifest, null, 2));
} catch (e) {
  console.error('发布失败：' + e.message);
  process.exitCode = 1;
} finally {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { }
}