import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms)); const P = 9648;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--remote-debugging-port=' + P, '--window-size=1440,900', '--user-data-dir=/tmp/s54' + P + '-' + Date.now(), 'file:///path/to/cloudcat/desktop/dist/index.html'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page'); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
const shot = async path => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path, Buffer.from(s.result.data, 'base64')); };
await send('Runtime.enable'); await send('Page.enable'); await sleep(2200);

await ev(`(()=>{const ed=document.querySelector('#editor');ed.innerHTML='';
const mk=(name,size)=>{const fk=fileKind(name);const b=document.createElement('div');b.className='blk file-blk';b.dataset.href='data:text/plain;base64,aGk=';
b.innerHTML=btileHTML(fk.sym,fk.group)+'<div class="f-meta"><div class="f-name">'+name+'</div><div class="f-size">'+fk.label+' · '+size+' · 已存于本机</div></div><button class="f-act f-preview" data-fpreview data-no-preview>预览</button><a class="f-act" href="data:text/plain;base64,aGk=" download="x" data-no-preview>下载</a>';ed.appendChild(b);};
mk('角色功能管理-菜单与权限点梳理 副本.xlsx','54.6 KB');mk('产品发布会.mp4','18.2 MB');mk('会议录音.amr','2.1 MB');})()`);
await sleep(350); await shot('/tmp/ui-v34-files.png');

await ev(`(()=>{openFilePreview(document.querySelector('.file-blk'));})()`);
await sleep(300); await shot('/tmp/ui-v34-preview.png');
await ev(`(()=>{closeModal();})()`);

await ev(`(()=>{state.settings.calendarOn=false;state.settings.scheduleBoard=true;state.settings.quickNotesOn=true;state.settings.todoBoardOn=true;
renderSidebar();document.querySelector('.app').classList.add('collapsed');})()`);
await sleep(350); await shot('/tmp/ui-v34-rail.png');
console.log('saved 3 shots');
ws.close(); chrome.kill(); process.exit(0);
