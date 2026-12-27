import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const PORT = 9011;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(1200);
const P = 9561;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r18' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null;
for (let i = 0; i < 50; i++) {
  await sleep(300);
  try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { }
}
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || '');
});
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => {
  const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description || 'eval error' };
  return r.result?.result?.value;
};
await send('Runtime.enable'); await sleep(3200);
const R = [];
const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 105) : '')); };

// T1 手柄尺寸与行对齐
const t1 = await ev(`(async () => {
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const ed=document.querySelector('#editor');
  ed.innerHTML='<p>第一行</p><p>第二行</p>'; initAllBlocks(ed); await wait(150);
  const p=ed.querySelectorAll('p')[1];
  const r=p.getBoundingClientRect();
  p.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:r.left+30,clientY:r.top+r.height/2}));
  await wait(120);
  const h=document.querySelector('#blkHandle');
  const hr=h.getBoundingClientRect();
  const svg=h.querySelector('svg').getBoundingClientRect();
  return { show:h.classList.contains('show'), svgW:Math.round(svg.width), hTop:Math.round(hr.top),
           lineTop:Math.round(r.top), lineBottom:Math.round(r.bottom), hBottom:Math.round(hr.bottom) };
})()`);
ok('T1 块手柄收窄且与文字行对齐', t1 && t1.show && t1.svgW >= 11 && t1.hTop >= t1.lineTop - 10 && t1.hBottom <= t1.lineBottom + 10, JSON.stringify(t1));

// T2 内部链接绑定内联跳转
const t2 = await ev(`(async () => {
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const ed=document.querySelector('#editor');
  let html='<p>点 <span class="wiki-link-inline">链接</span></p>';
  for(let i=0;i<25;i++) html+='<p>填充 '+i+'</p>';
  html+='<p id="jumpTarget">目标区块</p>';
  ed.innerHTML=html; initAllBlocks(ed); await wait(150);
  const tgt=ed.querySelector('#jumpTarget'); const bid=blockBid(tgt);
  const holder=ed.querySelector('.wiki-link-inline');
  const a=document.createElement('a'); a.className='wiki-link'; a.dataset.bid=bid; a.textContent='跳转';
  holder.replaceWith(a); bindWikiJump(a,{type:'block',id:bid});
  return { hasInline: typeof a.onclick === 'function' && typeof a.onmousedown === 'function', ce: a.getAttribute('contenteditable') };
})()`);
ok('T2 内部链接有内联点击处理', t2 && t2.hasInline && t2.ce === 'false', JSON.stringify(t2));

// T3 粘贴图片原尺寸且无 image 图注
const t3 = await ev(`(async () => {
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const ed=document.querySelector('#editor');
  ed.innerHTML='<p>前</p>'; initAllBlocks(ed);
  const p=ed.querySelector('p'); const rr=document.createRange(); rr.selectNodeContents(p); rr.collapse(true);
  const ss=getSelection(); ss.removeAllRanges(); ss.addRange(rr);
  const dt=new DataTransfer();
  dt.setData('text/html','<p>x</p><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="image">');
  ed.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
  await wait(300);
  const f=ed.querySelector('.img-blk');
  return { exists:!!f, orig: f && f.dataset.w==='orig', cap: f ? (f.querySelector('figcaption')?f.querySelector('figcaption').textContent:'') : '' };
})()`);
ok('T3 粘贴图片原尺寸且无默认图注', t3 && t3.exists && t3.orig && t3.cap === '', JSON.stringify(t3));

// T4 表格行列手柄与删除行
const t4 = await ev(`(async () => {
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const ed=document.querySelector('#editor');
  const tbl=blockTable(4,3); ed.innerHTML=''; ed.appendChild(tbl);
  initAllBlocks(ed); await wait(500);
  const rh=ed.querySelectorAll('.tbl-rh'), ch=ed.querySelectorAll('.tbl-ch');
  const before=ed.querySelectorAll('tbody tr').length;
  if(rh[1]) rh[1].click(); await wait(120);
  const sel=ed.querySelectorAll('td.tbl-sel,th.tbl-sel').length;
  const del=document.querySelector('#tblBar [data-op="rowdel"]');
  if(del) del.click(); await wait(150);
  const after=ed.querySelectorAll('tbody tr').length;
  return { rows:rh.length, cols:ch.length, before, selected:sel, after, bar:!!del };
})()`);
ok('T4 表格行列手柄与删除行生效', t4 && t4.rows === 4 && t4.cols === 3 && t4.selected === 3 && t4.after === t4.before - 1, JSON.stringify(t4));

// T5 工具栏单元格颜色按钮
const t5 = await ev(`(() => {
  const b=document.querySelector('#dfInner [data-f="cellcolor"]');
  return { exists:!!b, total:document.querySelectorAll('#dfInner button').length };
})()`);
ok('T5 工具栏有单元格颜色按钮', t5 && t5.exists && t5.total === 25, JSON.stringify(t5));

// T6 账号区 + 个人中心设置
const t6 = await ev(`(async () => {
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const acc=document.querySelector('#btnAccount');
  const name=document.querySelector('.account-name');
  const avatar=document.querySelector('.account .avatar');
  openSettings(); await wait(300);
  const un=document.querySelector('#setUserName');
  if(un){ un.value='测试名字'; un.dispatchEvent(new Event('change')); }
  await wait(150); closeModal(); await wait(150);
  return { hasAcc:!!acc, hasAvatar:!!avatar, before:name?name.textContent.trim():'', after:name?name.textContent.trim():'', hasSetting:!!un };
})()`);
ok('T6 账号区与个人中心可改名称', t6 && t6.hasAcc && t6.hasAvatar && t6.after === '测试名字', JSON.stringify(t6));

// T7 浏览器端回退 data URI（桌面端才外置）
const t7 = await ev(`(async () => {
  const src='data:image/gif;base64,R0lGODlhAQABAAAAACw=A';
  const out=await saveAssetIfDesktop(src,'x.png');
  return { same: out===src };
})()`);
ok('T7 浏览器端保持内联 data URI', t7 && t7.same, JSON.stringify(t7));

console.log('\n页面错误:', errs.length ? errs.slice(0, 3) : 'none');
console.log('结果: ' + R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill(); process.exit(0);
