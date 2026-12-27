#!/usr/bin/env node
/**
 * 将 Android APK 发布到云猫笔记 OSS 同步目录的 app/ 子目录，并写入 app/latest.json，
 * 供手机端「设置 → 关于 → 检查更新」下载并覆盖安装。
 *
 * 用法：
 *   node publish-update.mjs --apk ./云猫笔记-Android-v1.1.0.apk --notes "更新说明"
 *   可选：--config <oss-config.json>  --endpoint ...  --bucket ...  --prefix ...  --sync-prefix ...
 * 默认读取 ~/.config/cloudcat/oss-config.json，也可用 --config 指定
 * 凭证只在本机内存中使用，不会写入产物或打印。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import http from 'node:http';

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
if (!args.apk) {
  console.error('用法：node publish-update.mjs --apk <apk路径> [--notes "更新说明"]');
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

// 版本信息：优先参数，其次从 android/app/build.gradle 读取
let versionCode = Number(args['version-code'] || 0);
let versionName = String(args['version-name'] || '');
if (!versionCode || !versionName) {
  const gradle = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'android/app/build.gradle'), 'utf8');
  if (!versionCode) versionCode = Number((gradle.match(/versionCode\s+(\d+)/) || [])[1] || 0);
  if (!versionName) versionName = (gradle.match(/versionName\s+['"]([^'"]+)['"]/) || [])[1] || '';
}
if (!versionCode || !versionName) {
  console.error('无法确定 versionCode / versionName，请通过参数传入');
  process.exit(1);
}
const apkPath = path.resolve(args.apk);
const apkBuf = fs.readFileSync(apkPath);
if (apkBuf.length < 100 * 1024 || apkBuf.slice(0, 2).toString() !== 'PK') {
  console.error('APK 文件无效：' + apkPath);
  process.exit(1);
}
const sha256 = crypto.createHash('sha256').update(apkBuf).digest('hex');
const apkName = 'yunmao-notes-' + versionName + '.apk';
const apkKey = 'app/' + apkName;
const manifestKey = 'app/latest.json';
const fullApkKey = prefix + apkKey;
const fullManifestKey = prefix + manifestKey;
const manifest = {
  versionCode,
  versionName,
  apkKey,
  sha256,
  size: apkBuf.length,
  notes: String(args.notes || ''),
  publishedAt: new Date().toISOString()
};

function encPath(key) {
  return key.split('/').map(s => encodeURIComponent(s)).join('/');
}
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

try {
  console.log('==> 上传 APK：' + fullApkKey + '（' + (apkBuf.length / 1024 / 1024).toFixed(2) + ' MB）');
  await putObject(fullApkKey, apkBuf, 'application/vnd.android.package-archive');
  const mBuf = Buffer.from(JSON.stringify(manifest, null, 2));
  console.log('==> 发布更新清单：' + fullManifestKey);
  await putObject(fullManifestKey, mBuf, 'application/json; charset=utf-8');
  console.log('==> 发布完成');
  console.log(JSON.stringify(manifest, null, 2));
} catch (e) {
  console.error('发布失败：' + e.message);
  process.exit(1);
}
