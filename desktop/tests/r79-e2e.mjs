import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9079;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9711;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r79e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 460) : '')); };
const reset = html => `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
const ed=document.querySelector('#editor');ed.innerHTML=${JSON.stringify(html)};initAllBlocks(ed);await w(230);})()`;

// T1 @ 面板尺寸 700
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.people=['云猫'];openWikiPicker();await w(320);})()`);
const t1 = await ev(`(()=>{const m=document.querySelector('.modal.wk-modal');const sc=document.querySelector('.wk-scroll');
return{w:m?Math.round(m.getBoundingClientRect().width):0,scrollH:sc?Math.round(sc.getBoundingClientRect().height):0};})()`);
ok('T1 @面板为窄小面板', t1 && t1.w === 312 && t1.scrollH >= 220, JSON.stringify(t1));
await ev(`closeModal()`);

// T2 旧格式 chip（remind 带时间）打开弹窗后：时间正确且勾选
await ev(`(${reset('<p><span class="cc-chip cc-date" contenteditable="false" data-date="2026-12-14" data-remind="2026-12-14 10:00">今天 10:00</span></p>')})`);
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const c=document.querySelector('#editor .cc-date');refreshDateChip(c);openDatePicker(c);await w(340);})()`);
const t2 = await ev(`(()=>{const chip=document.querySelector('#editor .cc-date');const st=document.querySelector('#dpSetTime'),tm=document.querySelector('#dpRemindTime'),rm=document.querySelector('#dpRemind');
return{checked:st?st.checked:null,time:tm?tm.value:'',remindOn:rm?rm.checked:null,dataTime:chip.dataset.time||'',dataRemind:chip.dataset.remind||'',txt:chip.textContent.trim()};})()`);
ok('T2 已有时间时开关与时间正确', t2 && t2.checked === true && t2.time === '10:00' && t2.dataTime === '10:00' && t2.remindOn === true && /10:00/.test(t2.txt), JSON.stringify(t2));
await ev(`closeChipPop&&closeChipPop()`);

// T3 联系人模块（单文件版 iframe）
await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='contacts';renderSidebar();await w(1600);})()`);
const t3a = await ev(`(()=>{const f=document.querySelector('#contactsFrame');
let inner=false,people=0;
try{inner=!!f.contentWindow.document.querySelector('.board');people=f.contentWindow.contactsApp.getData().contacts.length}catch(e){}
return{shown:!document.querySelector('#contactsPage').hidden,inner,people};})()`);
const t3b = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const f=document.querySelector('#contactsFrame');
f.contentWindow.contactsApp.search('刘');await w(260);
const rows=[...f.contentWindow.document.querySelectorAll('.person-row')].map(x=>x.textContent.trim());
return{rows};})()`);
ok('T3 联系人模块已替换', t3a && t3a.shown && t3a.inner && t3a.people >= 5
  && t3b && t3b.rows.length === 1 && /顾清和/.test(t3b.rows[0]), JSON.stringify({ t3a, t3b }));

// T4 附件下载按钮无下划线/背景
await ev(`(${reset('<div class="blk file-blk" contenteditable="false" data-href="#"><span class="btile"><svg viewBox="0 0 24 24"><use href="#b-attachment"/></svg></span><div class="f-meta"><div class="f-name">a.xlsx</div><div class="f-size">电子表格</div></div><button class="f-act f-preview" data-fpreview>预览</button><a class="f-act" href="#" download="a.xlsx">下载</a></div>')})`);
const t4 = await ev(`(()=>{const a=document.querySelector('#editor .file-blk a.f-act'),b=document.querySelector('#editor .file-blk button.f-act');
const ca=getComputedStyle(a),cb=getComputedStyle(b);
return{aBorder:ca.borderBottomWidth,aBg:ca.backgroundColor,aColor:ca.color,bBorder:cb.borderBottomWidth,bColor:cb.color,aFont:ca.fontSize,bFont:cb.fontSize};})()`);
ok('T4 下载与预览样式一致', t4 && t4.aBorder === '0px' && t4.aBg === t4.bBg || (t4 && t4.aBorder === '0px')
  && t4.aColor === t4.bColor && t4.aFont === t4.bFont, JSON.stringify(t4));

// T5 附件上传：pickFile 会把 input 挂到 DOM 再点击
const t5 = await ev(`(()=>{const before=document.querySelectorAll('body > input[type=file]').length;
try{pickFile();}catch(e){return{err:String(e)}}
const during=document.querySelectorAll('body > input[type=file]').length;
return{before,during};})()`);
ok('T5 附件选择器可唤起', t5 && !t5.err && t5.during === t5.before + 1, JSON.stringify(t5));

// T6 版本
const t6 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));state.view='all';renderSidebar();openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T6 版本 V4.5.30', t6 && t6.v === 'V4.5.30', JSON.stringify(t6));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
