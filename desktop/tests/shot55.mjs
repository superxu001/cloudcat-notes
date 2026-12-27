import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms)); const P = 9651;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--remote-debugging-port=' + P, '--window-size=1440,900', '--user-data-dir=/tmp/s55' + P + '-' + Date.now(), 'file:///path/to/cloudcat/desktop/dist/index.html'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page'); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
const shot = async path => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path, Buffer.from(s.result.data, 'base64')); };
await send('Runtime.enable'); await send('Page.enable'); await sleep(2200);

await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newMindNote(null);await wait(1400);
const w=document.querySelector('#mindnote iframe').contentWindow;
w.MindNote.setData({title:'产品构想 · 思维笔记',root:{text:'产品构想',children:[
{text:'目标用户',children:[{text:'中小企业',children:[]},{text:'个人用户',children:[]}]},
{text:'核心功能',children:[{text:'大纲与脑图同步',children:[]},{text:'本地离线',children:[]}]},
{text:'下一步',children:[{text:'可用性测试',children:[]}]}]}});w.MindNote.setView('split');await wait(600);})()`);
await sleep(400); await shot('/tmp/ui-v36-mindnote.png');

await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newBoardDoc(null);await wait(1600);})()`);
await sleep(500); await shot('/tmp/ui-v36-board.png');

await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');ed.innerHTML='';const b=blockCallout('tip');ed.appendChild(b);initCallout(b);await wait(120);
b.querySelector('.c-emoji').click();await wait(300);})()`);
await sleep(300); await shot('/tmp/ui-v36-callout.png');
console.log('saved 3 shots');
ws.close(); chrome.kill(); process.exit(0);
