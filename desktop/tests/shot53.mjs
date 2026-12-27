import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms)); const P = 9646;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--remote-debugging-port=' + P, '--window-size=1440,900', '--user-data-dir=/tmp/s53' + P + '-' + Date.now(), 'file:///path/to/cloudcat/desktop/dist/index.html'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page'); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
const shot = async path => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path, Buffer.from(s.result.data, 'base64')); };
await send('Runtime.enable'); await send('Page.enable'); await sleep(2200);

await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='';const b=blockMindmap();ed.appendChild(b);initMindmap(b);})()`);
await sleep(350); await shot('/tmp/ui-v33-mindmap.png');

await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='';const b=blockFlow();ed.appendChild(b);initFlow(b);b._sel=fcData(b).nodes[0].id;b.querySelector('[data-fc="shape"]').click();})()`);
await sleep(350); await shot('/tmp/ui-v33-flow.png');

await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newMindNote(null);await wait(300);})()`);
await sleep(300); await shot('/tmp/ui-v33-mindnote-list.png');
await ev(`(()=>{document.querySelector('#mindnote [data-mnview="map"]').click();})()`);
await sleep(350); await shot('/tmp/ui-v33-mindnote-map.png');
console.log('saved 4 shots');
ws.close(); chrome.kill(); process.exit(0);
