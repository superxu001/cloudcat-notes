import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9082;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9717;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,960', '--user-data-dir=/tmp/r82e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 450) : '')); };
const reset = html => `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(420);
const ed=document.querySelector('#editor');ed.innerHTML=${JSON.stringify(html)};initAllBlocks(ed);await w(230);})()`;

// T1 查找条 fixed，滚动正文后位置不变
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
let html='';for(let i=0;i<60;i++)html+='<p>项目进展第 '+i+' 行，项目风险与项目验收。</p>';
${reset('')}
const ed=document.querySelector('#editor');ed.innerHTML=html;initAllBlocks(ed);await w(260);
openNoteFind();await w(180);const inp=document.querySelector('#docFindInput');
inp.value='项目';inp.dispatchEvent(new Event('input',{bubbles:true}));await w(260);
document.querySelector('#docWrap').scrollTop=600;await w(260);})()`);
const t1 = await ev(`(()=>{const f=document.querySelector('#docFind');const r=f.getBoundingClientRect();
return{pos:getComputedStyle(f).position,y:Math.round(r.y),hidden:f.hidden,scroll:Math.round(document.querySelector('#docWrap').scrollTop)};})()`);
ok('T1 查找条固定不随滚动', t1 && t1.pos === 'fixed' && !t1.hidden && t1.y >= 0 && t1.y <= 120 && t1.scroll > 0, JSON.stringify(t1));
await ev(`closeNoteFind()`);

// T2 联系人页无外框
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='contacts';renderSidebar();await w(1900);})()`);
const t2 = await ev(`(()=>{const f=document.querySelector('#contactsFrame');
try{const d=f.contentWindow.document;const b=d.querySelector('.board'),ws=d.querySelector('.workspace');
const cb=getComputedStyle(b),cw=getComputedStyle(ws);
return{border:cb.borderTopWidth,radius:cb.borderTopLeftRadius,shadow:cb.boxShadow,pad:cw.paddingLeft,maxW:cw.maxWidth};}catch(e){return{err:String(e)}}})()`);
ok('T2 联系人页去掉外框', t2 && parseFloat(t2.border) === 0 && parseFloat(t2.radius) === 0 && /none|^$/.test(t2.shadow) && parseFloat(t2.pad) === 0, JSON.stringify(t2));

// T3 笔记新增联系人回流模块，并能关联相关笔记
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.view='all';renderSidebar();await w(300);
newDoc(null);await w(420);
state.people=state.people||[];if(!state.people.includes('新同事甲'))state.people.push('新同事甲');
state.peopleInfo=state.peopleInfo||{};state.peopleInfo['新同事甲']={dept:'产品部'};
const ed=document.querySelector('#editor');
ed.innerHTML='<p>和 <span class="cc-person" contenteditable="false" data-name="新同事甲">新同事甲</span> 过了一下需求。</p>';
initAllBlocks(ed);await w(200);markDirty();await w(1700);
state.view='contacts';renderSidebar();await w(2600);   // 回流会 reload iframe
const f=document.querySelector('#contactsFrame');const fw=f.contentWindow;
const list=fw.contactsApp.getData().contacts.map(c=>c.name);
fw.contactsApp.openContact(list.includes('新同事甲')?fw.contactsApp.getData().contacts.find(c=>c.name==='新同事甲').id:'');await w(400);
return{inModule:list.includes('新同事甲'),cards:fw.document.querySelectorAll('.note-card').length};})()`);
ok('T3 新增联系人可关联相关笔记', t3 && t3.inModule && t3.cards >= 1, JSON.stringify(t3));

// T4 折叠三角不再常显（无 fold-collapsed 常显规则，caret-here 规则存在）
await ev(`(${reset('<p>前言</p><h2>标题一</h2><p>内容</p>')})`);
const t4 = await ev(`(()=>{const h=document.querySelector('#editor h2');const b=h.querySelector('.hfold');
const def=getComputedStyle(b).opacity;
let collapsedRule=false, caretRule=false;
for(const sh of document.styleSheets){let rs;try{rs=sh.cssRules}catch(e){continue}
  for(const r of rs){if(!r.selectorText||!r.style)continue;
    if(/fold-collapsed[^,]*>\\s*\\.hfold/.test(r.selectorText)&&r.style.opacity==='1')collapsedRule=true;
    if(/caret-here[^,]*>\\s*\\.hfold/.test(r.selectorText)&&r.style.opacity==='1')caretRule=true;}}
return{def,collapsedRule,caretRule};})()`);
ok('T4 折叠三角展开态默认隐藏/收起态常显', t4 && t4.def === '0' && t4.collapsedRule && t4.caretRule, JSON.stringify(t4));

// T5 版本
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='all';renderSidebar();openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T5 版本 V4.5.30', t5 && t5.v === 'V4.5.30', JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
