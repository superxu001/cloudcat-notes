import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9124;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9777;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,950', '--user-data-dir=/tmp/r121e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 800) : '')); };

// T1 设置 → 飞书画板：默认开启自动转图片开关，可持久化，含 App ID/Secret 与授权入口
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
openSettings();await wait(260);
const sw=document.querySelector('#feishuBoardAuto'),aid=document.querySelector('#feishuAppId'),sec=document.querySelector('#feishuAppSecret'),btn=document.querySelector('#feishuAuthBtn'),st=document.querySelector('#feishuAuthState');
const init={def:state.settings.feishuBoardAuto,checked:sw?.checked,authState:st?.textContent||'',hasInputs:!!aid&&!!sec,hasBtn:!!btn};
if(sw){sw.checked=false;sw.dispatchEvent(new Event('change',{bubbles:true}));await wait(120);}const off=state.settings.feishuBoardAuto;
if(sw){sw.checked=true;sw.dispatchEvent(new Event('change',{bubbles:true}));await wait(120);}const on=state.settings.feishuBoardAuto;
closeModal();await wait(80);
return{init,off,on,saved:state.settings.feishuBoardAuto};})()`);
ok('T1 设置新增「飞书画板」：自动转图片开关默认开启且持久化，提供 App 凭据与授权入口',
  t1 && t1.init.def === true && t1.init.checked === true && t1.init.hasInputs && t1.init.hasBtn && t1.init.authState.includes('未配置') && t1.off === false && t1.on === true && t1.saved === true, JSON.stringify(t1));

// T2 剪贴板 Token 提取：兼容 <whiteboard token>、data-whiteboard-id、data-lark-data JSON，并生成带重试按钮的占位块
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(300);const ed=document.querySelector('#editor');
const html='<p>飞书文档</p><whiteboard token="WbToken_12345678"></whiteboard>'+
 '<div class="lark-board-wrap" data-whiteboard-id="WbData_12345678"></div>'+
 '<div class="lark-whiteboard" data-lark-data=\\'{"id":"x","token":"WbJson_12345678"}\\'></div>'+
 '<div class="docx-board" data-token="WbAttr_12345678"></div>';
const clean=sanitizeHTML(html);ed.innerHTML=clean;initAllBlocks(ed);await wait(120);
const phs=[...ed.querySelectorAll('.feishu-board-ph')];
return{cleanHasWhiteboard:/whiteboard|feishu-board-ph/.test(clean),count:phs.length,tokens:phs.map(p=>p.dataset.boardToken||''),retry:phs.filter(p=>p.querySelector('[data-board-fetch]')).length,del:phs.filter(p=>p.querySelector('[data-board-del]')).length};})()`);
ok('T2 飞书画板 Token 提取：支持 whiteboard 标签与多种 data 属性/JSON，占位块带「转图片」与删除按钮',
  t2 && t2.count === 4 && t2.tokens.includes('WbToken_12345678') && t2.tokens.includes('WbData_12345678') && t2.tokens.includes('WbJson_12345678') && t2.tokens.includes('WbAttr_12345678') && t2.retry === 4 && t2.del === 4, JSON.stringify(t2));

// T3 设置中模拟桌面壳：授权流程（等待回调 → 打开授权页 → 换取 token），保存用户令牌
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
window.__feishuCalls=[];window.__feishuFailBoard=false;
window.__TAURI__={core:{invoke:async(cmd,args)=>{window.__feishuCalls.push({cmd,args});
 if(cmd==='wait_feishu_oauth')return{code:'auth_code_1',error:''};
 if(cmd==='open_url')return null;
 if(cmd==='feishu_oauth_exchange'){if(args.code!=='auth_code_1')throw new Error('bad code');return{access_token:'u_tok_1',expires_in:7200,refresh_token:'r_tok_1',refresh_token_expires_in:2592000};}
 if(cmd==='feishu_whiteboard_image'){
   if(window.__feishuFailBoard)throw new Error('飞书接口错误（HTTP 403）：forbidden');
   if(args.whiteboardId==='WbToken_12345678')return 'data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#3370FF"/></svg>');
   if(args.whiteboardId==='WbFail_12345678')throw new Error('飞书接口错误（HTTP 403）：forbidden');
   throw new Error('bad board');
 }
 if(cmd==='save_asset')return 'asset://localhost/feishu-test.svg';
 throw new Error('unexpected '+cmd);
}}};
state.settings.feishuBoardAuto=true;persist();
openSettings();await wait(240);
const aid=document.querySelector('#feishuAppId'),sec=document.querySelector('#feishuAppSecret');aid.value='cli_test';sec.value='sec_test';
document.querySelector('#feishuAuthBtn').click();await wait(450);
const auth={...state.settings.feishuAuth};const st=document.querySelector('#feishuAuthState')?.textContent||'';
closeModal();await wait(80);
const cmds=window.__feishuCalls.map(c=>c.cmd);const openUrl=(window.__feishuCalls.find(c=>c.cmd==='open_url')||{}).args?.url||'';
const exArgs=(window.__feishuCalls.find(c=>c.cmd==='feishu_oauth_exchange')||{}).args||{};
return{cmds,openUrl,exArgs,token:auth.accessToken,refresh:auth.refreshToken,expiresOk:(auth.expiresAt||0)>Date.now()+6000000,appId:state.settings.feishuAppId,st};})()`);
ok('T3 设置中授权飞书账号：打开授权页并回调换取 user_access_token 保存（含 scope 与重定向参数）',
  t3 && t3.cmds.includes('wait_feishu_oauth') && t3.cmds.includes('open_url') && t3.cmds.includes('feishu_oauth_exchange')
  && t3.openUrl.includes('accounts.feishu.cn/open-apis/authen/v1/authorize') && t3.openUrl.includes('cli_test') && t3.openUrl.includes('127.0.0.1%3A17832%2Ffeishu-callback') && t3.openUrl.includes('board%3Awhiteboard%3Anode%3Aread')
  && t3.exArgs.redirectUri === 'http://127.0.0.1:17832/feishu-callback' && t3.token === 'u_tok_1' && t3.refresh === 'r_tok_1' && t3.expiresOk && t3.appId === 'cli_test' && t3.st.includes('已授权'), JSON.stringify(t3));

// T4 粘贴含画板 Token 的飞书文档 → 自动调用导出接口并把占位块替换为图片块
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(300);const ed=document.querySelector('#editor');
window.__feishuCalls=[];
const clean=sanitizeHTML('<p>正文</p><whiteboard token="WbToken_12345678"></whiteboard><p>结尾</p>');
ed.innerHTML=clean;initAllBlocks(ed);await wait(80);
const before={ph:ed.querySelectorAll('.feishu-board-ph').length,img:ed.querySelectorAll('.img-blk').length};
await autoConvertFeishuBoardPlaceholders(ed);await wait(420);
const fig=ed.querySelector('.img-blk img');const calls=window.__feishuCalls.map(c=>c.cmd);
const boardCall=(window.__feishuCalls.find(c=>c.cmd==='feishu_whiteboard_image')||{}).args||{};
return{before,phAfter:ed.querySelectorAll('.feishu-board-ph').length,imgAfter:ed.querySelectorAll('.img-blk').length,src:fig?fig.getAttribute('src'):'',text:ed.textContent.includes('正文')&&ed.textContent.includes('结尾'),calls,boardId:boardCall.whiteboardId,access:boardCall.accessToken};})()`);
ok('T4 粘贴飞书画板 Token 后自动转图片：调用导出接口并替换为图片块，前后正文保留',
  t4 && t4.before.ph === 1 && t4.before.img === 0 && t4.phAfter === 0 && t4.imgAfter === 1 && t4.src === 'asset://localhost/feishu-test.svg' && t4.text
  && t4.calls.includes('feishu_whiteboard_image') && t4.boardId === 'WbToken_12345678' && t4.access === 'u_tok_1', JSON.stringify(t4));

// T5 自动转图片失败（如权限不足）：保留占位与错误说明，提供重试按钮，不丢内容
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await wait(300);const ed=document.querySelector('#editor');
window.__feishuCalls=[];
const clean=sanitizeHTML('<p>前文</p><whiteboard token="WbFail_12345678"></whiteboard><p>后文</p>');
ed.innerHTML=clean;initAllBlocks(ed);await wait(80);
await autoConvertFeishuBoardPlaceholders(ed);await wait(360);
const ph=ed.querySelector('.feishu-board-ph');
return{ph:!!ph,title:ph?.querySelector('.fbp-title')?.textContent||'',desc:ph?.querySelector('.fbp-desc')?.textContent||'',retry:ph?.querySelector('[data-board-fetch]')?.textContent||'',pick:!!ph?.querySelector('[data-board-pick]'),del:!!ph?.querySelector('[data-board-del]'),token:ph?.dataset.boardToken||'',keep:ed.textContent.includes('前文')&&ed.textContent.includes('后文')};})()`);
ok('T5 自动转图片失败时保留占位块并展示原因/重试/手动选图/删除入口，不丢前后内容',
  t5 && t5.ph && t5.title.includes('未成功') && t5.desc.includes('403') && t5.desc.includes('权限') && t5.retry === '重试' && t5.pick && t5.del && t5.token === 'WbFail_12345678' && t5.keep, JSON.stringify(t5));

// T6 关闭自动转图片开关后粘贴不调用导出接口；手动点「转图片」仍可转换
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
state.settings.feishuBoardAuto=false;persist();
newDoc(null);await wait(300);const ed=document.querySelector('#editor');
window.__feishuCalls=[];
const clean=sanitizeHTML('<whiteboard token="WbToken_12345678"></whiteboard>');
ed.innerHTML=clean;initAllBlocks(ed);autoConvertFeishuBoardPlaceholders(ed);await wait(180);
const autoCalls=window.__feishuCalls.filter(c=>c.cmd==='feishu_whiteboard_image').length;
const ph=ed.querySelector('.feishu-board-ph');
ph?.querySelector('[data-board-fetch]')?.click();await wait(480);
const img=ed.querySelector('.img-blk img');
state.settings.feishuBoardAuto=true;persist();
return{autoCalls,phAfter:!!ed.querySelector('.feishu-board-ph'),src:img?img.getAttribute('src'):'',manualCalls:window.__feishuCalls.filter(c=>c.cmd==='feishu_whiteboard_image').length};})()`);
ok('T6 关闭自动转图片开关后不自动调用接口，手动点击「转图片」仍可正常转换',
  t6 && t6.autoCalls === 0 && t6.phAfter === false && t6.src === 'asset://localhost/feishu-test.svg' && t6.manualCalls === 1, JSON.stringify(t6));

console.log('errors:', errs.length, errs.slice(0, 3));
console.log('RESULT', R.filter(x => x.p).length + '/' + R.length);
ws.close(); chrome.kill(); server.kill();
process.exit(R.every(x => x.p) && errs.length === 0 ? 0 : 1);
