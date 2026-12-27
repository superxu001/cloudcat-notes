import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9049;
const ROOT = resolve(DIR, '..');
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9636;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r48e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 200) : '')); };

// T8 版本与更新日志
const t8 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(220);
const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();
return{v:v?v.textContent.trim():'',has:log&&log.textContent.includes('V4.5.30')};})()`);
ok('T8 版本 V4.5.30 且日志已记录', t8 && t8.v === 'V4.5.30' && t8.has, JSON.stringify(t8));

// T9 图标：600 源图、RGBA 透明角、托盘空白方块已移除
const conf = JSON.parse(readFileSync(resolve(ROOT, 'src-tauri/tauri.conf.json'), 'utf8'));
const ic = resolve(ROOT, 'src-tauri/icons');
const py = spawn('python3', ['-c', `from PIL import Image;import json;im=Image.open('${ic}/1024x1024.png').convert('RGBA');print(json.dumps({'mode':im.mode,'size':list(im.size),'cornerAlpha':im.getpixel((0,0))[3],'center':list(im.getpixel((512,512)))}))`]);
let po = ''; py.stdout.on('data', d => po += d); await new Promise(r => py.on('close', r));
let px = {}; try { px = JSON.parse(po.trim()); } catch (e) { }
const t9 = { tray: conf.app.trayIcon, iconFiles: ['32x32.png', '128x128.png', 'icon.icns', 'icon.ico', 'bare/bare-128.png', 'bare/yunmao-logo-W2-bare-600.png'].every(f => existsSync(resolve(ic, f))), px, version: conf.version };
ok('T9 新图标 RGBA 透明角/无托盘空白', !t9.tray && t9.iconFiles && t9.px.mode === 'RGBA' && t9.px.cornerAlpha === 0 && t9.px.center[3] === 255 && t9.version.startsWith('3.'), JSON.stringify(t9));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none'); console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
