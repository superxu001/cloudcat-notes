import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9120;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9772;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1400,900', '--user-data-dir=/tmp/r119e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 760) : '')); };

// T1 设置项：自动压缩开关 + 质量选择，联动禁用与持久化
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
openSettings();await wait(280);const b=document.querySelector('#modalBox')||document.querySelector('.modal');const root=document.querySelector('#modalMask');
const sw=root.querySelector('#pasteImgCompress'), q=root.querySelector('#pasteImgQuality');
const exists=!!sw&&!!q, defOn=sw&&sw.checked, defQ=q&&q.value, defEnabled=q&&!q.disabled, title=[...root.querySelectorAll('.set-sec h4')].map(x=>x.textContent.trim()).includes('粘贴');
if(sw){sw.checked=false;sw.dispatchEvent(new Event('change',{bubbles:true}));await wait(50);}
const offState={sw:sw&&sw.checked,qDisabled:q&&q.disabled,st:state.settings.pasteImageCompress};
if(sw){sw.checked=true;sw.dispatchEvent(new Event('change',{bubbles:true}));await wait(50);}
if(q){q.value='60';q.dispatchEvent(new Event('change',{bubbles:true}));await wait(50);}
const onState={sw:sw&&sw.checked,qDisabled:q&&q.disabled,qVal:q&&q.value,st:state.settings.pasteImageQuality};
closeModal();await wait(80);
return{exists,defOn,defQ,defEnabled,title,offState,onState};})()`);
ok('T1 设置新增「粘贴」区：外部文档图片自动压缩开关 + 质量设置',
  t1 && t1.exists && t1.defOn && t1.defQ === '80' && t1.defEnabled && t1.title && t1.offState.sw === false && t1.offState.qDisabled === true && t1.offState.st === false && t1.onState.sw === true && t1.onState.qDisabled === false && t1.onState.qVal === '60' && t1.onState.st === 60, JSON.stringify(t1));

// T2 压缩核心：超大图片缩到最长边 1920，质量越高体积越大，透明图保留透明格式，GIF/SVG 不动
const t2 = await ev(`(async()=>{
const mk=(w,h,alpha)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');const d=x.createImageData(w,h);let sd=123456789;for(let i=0;i<d.data.length;i+=4){sd=(sd*1664525+1013904223)>>>0;const v=(sd>>>24)&255;d.data[i]=v;d.data[i+1]=(v*3)&255;d.data[i+2]=(v*7)&255;d.data[i+3]=alpha?((i/4)%7===0?0:255):255;}x.putImageData(d,0,0);return c.toDataURL('image/png');};
const src=mk(2400,1200,false);
const low=await compressPastedImageDataUrl(src,60), high=await compressPastedImageDataUrl(src,90);
const sz=u=>u.length;const dims=u=>new Promise(r=>{const im=new Image();im.onload=()=>r([im.naturalWidth,im.naturalHeight]);im.onerror=()=>r([0,0]);im.src=u;});
const dl=await dims(low), dh=await dims(high);
const alphaSrc=mk(2400,1200,true);const alphaOut=await compressPastedImageDataUrl(alphaSrc,70);const da=await dims(alphaOut);
const gif='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
const gifOut=await compressPastedImageDataUrl(gif,50);
return{srcLen:sz(src),lowLen:sz(low),highLen:sz(high),lowType:low.slice(0,22),highType:high.slice(0,22),dl,dh,lowSmaller:sz(low)<sz(src),qOrder:sz(low)<sz(high),alphaType:alphaOut.slice(0,22),da,gifSame:gifOut===gif};})()`);
ok('T2 粘贴图片按设置缩放压缩（最长边 1920、质量生效、透明保留、GIF 跳过）',
  t2 && t2.lowSmaller && t2.qOrder && t2.dl.join('x') === '1920x960' && t2.dh.join('x') === '1920x960' && /image\/(jpeg|webp)/.test(t2.lowType) && /image\/(webp|png)/.test(t2.alphaType) && t2.da.join('x') === '1920x960' && t2.gifSame, JSON.stringify(t2));

// T3 粘贴转存端到端：开启时 HTML 粘贴图片（含表格内图片）自动压缩；关闭时保留原图
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const c=document.createElement('canvas');c.width=2400;c.height=1200;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,2400,1200);g.addColorStop(0,'#f33');g.addColorStop(0.5,'#3f3');g.addColorStop(1,'#33f');x.fillStyle=g;x.fillRect(0,0,2400,1200);x.fillStyle='#fff';for(let i=0;i<250;i++)x.fillRect((i*97)%2400,(i*53)%1200,60,40);const big=c.toDataURL('image/png');
newDoc(null);await wait(320);const ed=document.querySelector('#editor');
state.settings.pasteImageCompress=true;state.settings.pasteImageQuality=60;
ed.innerHTML='<figure class="blk img-blk"><img data-paste-img="1" src="'+big+'" alt=""></figure><div class="table-blk"><table><tbody><tr><td><img data-paste-img="1" src="'+big+'" alt=""></td></tr></tbody></table></div>';
const saved=await localizePastedImages(ed);
const imgs=[...ed.querySelectorAll('img')];const dims=u=>new Promise(r=>{const im=new Image();im.onload=()=>r([im.naturalWidth,im.naturalHeight]);im.onerror=()=>r([0,0]);im.src=u;});
const d0=await dims(imgs[0].getAttribute('src')),d1=await dims(imgs[1].getAttribute('src'));
const onOk=imgs.every(i=>(i.getAttribute('src')||'').length<big.length)&&d0.join('x')==='1920x960'&&d1.join('x')==='1920x960';
// 关闭压缩：原样保留
newDoc(null);await wait(300);const ed2=document.querySelector('#editor');
state.settings.pasteImageCompress=false;
ed2.innerHTML='<figure class="blk img-blk"><img data-paste-img="1" src="'+big+'" alt=""></figure>';
const savedOff=await localizePastedImages(ed2);const offSame=ed2.querySelector('img').getAttribute('src')===big;
state.settings.pasteImageCompress=true;state.settings.pasteImageQuality=80;
return{saved,onOk,d0,d1,savedOff,offSame};})()`);
ok('T3 粘贴外部文档图片转存：开启自动压缩（正文+表格内），关闭保留原图',
  t3 && t3.saved === 2 && t3.onOk && t3.savedOff === 0 && t3.offSame, JSON.stringify(t3));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
