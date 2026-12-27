/* 用 yunmao-logo-W2-100.svg 生成各尺寸 PNG（headless Chrome 渲染） */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const P = 9634;
const html = `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:transparent}img{width:1024px;height:1024px;display:block}</style></head><body><img src="file:///path/to/cloudcat/desktop/yunmao-logo-W2-100.svg"></body></html>`;
writeFileSync('/tmp/w2icon.html', html);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + P, '--window-size=1024,1024',
  '--user-data-dir=/tmp/w2ic' + P + '-' + Date.now(),
  'file:///tmp/w2icon.html'
], { stdio: 'ignore' });
let t = null;
for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page'); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pm = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
await send('Page.enable'); await sleep(1200);
const shot = await send('Page.captureScreenshot', { format: 'png', omitBackground: true, clip: { x: 0, y: 0, width: 1024, height: 1024, scale: 1 } });
writeFileSync('/path/to/cloudcat/desktop/.logo-1024.png', Buffer.from(shot.result.data, 'base64'));
console.log('rendered 1024');
ws.close(); chrome.kill(); process.exit(0);
