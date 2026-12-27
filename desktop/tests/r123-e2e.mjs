import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9126;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9779;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,950', '--user-data-dir=/tmp/r123e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 1000) : '')); };

// 准备：新建笔记 + mock Tauri icon_search
const setup = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const oldT=window.__TAURI__;
window.__iconCalls=[]; window.__failIcon=false;
const svg=(body)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="'+body+'"/></svg>';
const iconifyData=[
 {id:'iconify:mdi:home',name:'home',source:'iconify',svg:svg('M10 20v-6h4v6h5v-8h3L12 3L2 12h3v8z')},
 {id:'iconify:mdi:cat',name:'cat',source:'iconify',svg:svg('M12 2l3 4h-6z')},
 {id:'iconify:mdi:star',name:'star',source:'iconify',svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" d="M12 3l3 6 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1z"/></svg>'}
];
const iconfontData=[
 {id:'iconfont:79895',name:'首页',source:'iconfont',svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><path fill="#272636" d="M0 0h100v100H0z"/></svg>'},
 {id:'iconfont:10086',name:'猫',source:'iconfont',svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><script>window.__xss=1</script><path fill="#333333" d="M10 10h200v200H10z"/></svg>'}
];
window.__TAURI__={core:{invoke:async(cmd,args)=>{
 if(cmd==='icon_search'){window.__iconCalls.push(args);
  if(window.__failIcon && args.query==='fail') throw new Error('网络错误');
  if(args.source==='iconify'){
   if(args.query==='star') return {items:iconifyData.filter(x=>x.name==='star'),hasMore:false,page:1};
   if(args.query==='fail') return {items:iconifyData.slice(0,1),hasMore:false,page:1};
   if((args.page||1)>1) return {items:[iconifyData[2]],hasMore:false,page:2};
   return {items:iconifyData.slice(0,2),hasMore:true,page:1};
  }
  if(args.source==='iconfont'){
   if(String(args.query||'').includes('猫')) return {items:iconfontData.filter(x=>x.name==='猫'),hasMore:false,page:1};
   return {items:iconfontData.slice(0,2),hasMore:false,page:1};
  }
 }
 if(oldT&&oldT.core&&oldT.core.invoke) return oldT.core.invoke(cmd,args);
 return {ok:true};
}}};
state.docs=state.docs.filter(d=>d.id!=='d_icon_t');state.docs.unshift({id:'d_icon_t',title:'图标功能测试',folderId:null,star:false,created:Date.now(),updated:Date.now(),content:'<p>x/图标</p>'});
openDoc('d_icon_t');await wait(500);
editor().innerHTML='<p>x/图标</p>';
const p=editor().querySelector('p');const tn=p.firstChild;const r=document.createRange();r.setStart(tn,tn.nodeValue.length);r.collapse(true);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
openSlash();handleSlashInput();await wait(120);
const slashItem=!!document.querySelector('[data-cmd="icon"]');
const slashText=(slashEl()||{}).textContent||'';
runCommand('icon');await wait(350);
return {slashItem,slashTitle:(document.querySelector('[data-cmd="icon"]')||{}).textContent||'',slashText:slashText.slice(0,80),modal:!!document.querySelector('#modalMask.show'),calls:window.__iconCalls.slice(),pText:editor().querySelector('p')?.textContent||'',chips:document.querySelectorAll('.cc-icon-chip').length};})()`);
ok('T1 「/」面板新增图标命令，点击唤起可搜索图标面板（默认 Iconify 加载常用图标）',
  setup && setup.slashItem && setup.slashTitle.includes('图标') && setup.modal && setup.calls.length >= 1 && setup.calls[0].source === 'iconify' && setup.calls[0].query === '' && setup.calls[0].page === 1 && setup.calls[0].pageSize === 48 && setup.pText === 'x', JSON.stringify(setup));

// T2 面板结构：5 个标签页 + 搜索框 + Iconify 网格 + 加载更多
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const m=document.querySelector('#modalMask.show');if(!m)return {missing:true};
const tabs=[...m.querySelectorAll('[data-tab]')].map(x=>x.dataset.tab+':'+x.textContent.trim());
const onTab=(m.querySelector('[data-tab].on')||{}).dataset?.tab;
const input=!!m.querySelector('#cipSearch');
const btns=m.querySelectorAll('.cip-grid-x [data-xico]').length;
const svgN=m.querySelectorAll('.cip-grid-x [data-xico] svg.xsvg').length;
const more=m.querySelector('[data-more="iconify"]');
const callN=window.__iconCalls.length;
if(more){more.click();await wait(350);}
const btns2=m.querySelectorAll('.cip-grid-x [data-xico]').length;
const lastCall=window.__iconCalls[window.__iconCalls.length-1];
const hasStar=!!m.querySelector('[data-xico="iconify:mdi:star"]');
return{tabs,onTab,input,btns,svgN,callN,btns2,lastCall,hasStar,searchPlaceholder:(m.querySelector('#cipSearch')||{}).placeholder||''};})()`);
ok('T2 图标面板含推荐/表情/图标/Iconify/iconfont 五页签与搜索框，支持加载更多',
  t2 && t2.tabs.length === 5 && t2.tabs.join('|').includes('iconify:Iconify') && t2.tabs.join('|').includes('iconfont:iconfont') && t2.onTab === 'iconify' && t2.input && t2.btns === 2 && t2.svgN === 2 && t2.btns2 === 3 && t2.lastCall && t2.lastCall.page === 2 && t2.lastCall.source === 'iconify' && t2.hasStar && /搜索图标/.test(t2.searchPlaceholder), JSON.stringify(t2));

// T3 选择 Iconify 图标插入正文（行内 chip），写入缓存并能读取 SVG
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const m=document.querySelector('#modalMask.show');
m.querySelector('[data-xico="iconify:mdi:home"]').click();await wait(300);
const chip=document.querySelector('.cc-icon-chip');
const p=editor().querySelector('p');
const cache=JSON.parse(localStorage.getItem('ym_ext_icons_v1')||'{}');
return{modalClosed:!document.querySelector('#modalMask.show'),chips:document.querySelectorAll('.cc-icon-chip').length,id:chip?chip.dataset.extIcon:'',svg:!!(chip&&chip.querySelector('svg.xsvg')),ce:chip?chip.getAttribute('contenteditable'):'',pText:p?p.textContent:'',pHasChip:!!(p&&p.querySelector('.cc-icon-chip')),cache:!!cache['iconify:mdi:home'],title:chip?chip.title:''};})()`);
ok('T3 选择 Iconify 图标后插入行内图标并缓存 SVG',
  t3 && t3.modalClosed && t3.chips === 1 && t3.id === 'iconify:mdi:home' && t3.svg && t3.ce === 'false' && t3.pText.trim() === 'x' && t3.pHasChip && t3.cache && t3.title.includes('更换'), JSON.stringify(t3));

// T4 点击已插入的行内图标可重新打开面板（切换到 iconfont 标签，搜索并替换）
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const chip=document.querySelector('.cc-icon-chip');chip.click();await wait(250);
let m=document.querySelector('#modalMask.show');
const opened=!!m;const tabNow=(m.querySelector('[data-tab].on')||{}).dataset?.tab;
const btnIco=m.querySelector('[data-tab="iconfont"]');btnIco.click();await wait(350);
const icBtn=!!m.querySelector('[data-xico="iconfont:79895"]');
const icSvg=m.querySelector('[data-xico="iconfont:79895"] svg');
const fill=(icSvg&&icSvg.querySelector('path')||{}).getAttribute?icSvg.querySelector('path').getAttribute('fill'):'';
const inp=m.querySelector('#cipSearch');inp.value='猫';inp.dispatchEvent(new Event('input',{bubbles:true}));await wait(600);
const calls=window.__iconCalls.filter(x=>x.source==='iconfont').map(x=>x.query);
const catBtn=!!m.querySelector('[data-xico="iconfont:10086"]');
const scriptInPanel=!!m.querySelector('[data-xico="iconfont:10086"] script');
if(m.querySelector('[data-xico="iconfont:10086"]'))m.querySelector('[data-xico="iconfont:10086"]').click();
await wait(300);
const chip2=document.querySelector('.cc-icon-chip');
const cache=JSON.parse(localStorage.getItem('ym_ext_icons_v1')||'{}');
const catSvg=chip2?chip2.querySelector('svg'):null;
return{opened,tabNow,icBtn,fill,scriptInPanel,calls,catBtn,chips:document.querySelectorAll('.cc-icon-chip').length,id:chip2?chip2.dataset.extIcon:'',hasSvg:!!catSvg,rootFill:catSvg?catSvg.getAttribute('fill'):'',pathFill:catSvg&&catSvg.querySelector('path')?catSvg.querySelector('path').getAttribute('fill'):'',scriptLeft:!!(catSvg&&catSvg.querySelector('script')),xss:!!window.__xss,cached:!!cache['iconfont:10086'],modalClosed:!document.querySelector('#modalMask.show')};})()`);
ok('T4 点击行内图标重新唤起面板，iconfont 标签可搜索、选中后替换图标且 SVG 清洗（去脚本/改 currentColor）',
  t4 && t4.opened && t4.tabNow === 'iconify' && t4.icBtn && t4.fill === 'currentColor' && !t4.scriptInPanel && t4.calls.includes('猫') && t4.catBtn && t4.chips === 1 && t4.id === 'iconfont:10086' && t4.hasSvg && t4.rootFill === 'currentColor' && t4.pathFill === 'currentColor' && !t4.scriptLeft && !t4.xss && t4.cached && t4.modalClosed, JSON.stringify(t4));

// T5 再次点击行内图标默认定位到 iconfont 标签，且可点移除按钮删除节点
const t5 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const chip=document.querySelector('.cc-icon-chip');chip.click();await wait(300);
const m=document.querySelector('#modalMask.show');const tab=(m.querySelector('[data-tab].on')||{}).dataset?.tab;
const onItem=!!m.querySelector('[data-xico="iconfont:10086"].on');
const rm=m.querySelector('[data-remove]');if(rm)rm.click();await wait(200);
return{opened:!!m,tab,onItem,chips:document.querySelectorAll('.cc-icon-chip').length,modalClosed:!document.querySelector('#modalMask.show')};})()`);
ok('T5 重开面板定位当前图标所在库，点击「移除」可删除行内图标',
  t5 && t5.opened && t5.tab === 'iconfont' && t5.onItem && t5.chips === 0 && t5.modalClosed, JSON.stringify(t5));

// T6 高亮提示块：图标面板支持 Iconify / iconfont，选用后渲染并保存 SVG（离线 fallback 可恢复）
const t6 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
insertBlock(blockCallout());await wait(350);
const co=editor().querySelector('.callout');if(!co)return {noCallout:true};
const em=co.querySelector('.c-emoji');em.click();await wait(200);
let m=document.querySelector('#modalMask.show');
const hasTabs=!!m.querySelector('[data-tab="iconify"]')&&!!m.querySelector('[data-tab="iconfont"]');
m.querySelector('[data-tab="iconify"]').click();await wait(350);
const catBtn=m.querySelector('[data-xico="iconify:mdi:cat"]');
const fill=(catBtn&&catBtn.querySelector('path')||{}).getAttribute?catBtn.querySelector('path').getAttribute('fill'):'';
if(catBtn)catBtn.click();await wait(350);
const em2=co.querySelector('.c-emoji');
const r1={emoji:co.dataset.emoji||'',svgAttr:!!co.dataset.emojiSvg,rendered:!!em2.querySelector('.x-ico svg.xsvg'),fill};
// 清空内存缓存并重新初始化：应使用 data-emoji-svg 回退，仍能渲染
const savedCache=EXT_ICON_CACHE;EXT_ICON_CACHE={};em2.innerHTML='';initCallout(co);
const offline=!!em2.querySelector('.x-ico svg');
EXT_ICON_CACHE=savedCache;
// 重新打开 -> 切 iconfont -> 搜索猫 -> 选择
em2.click();await wait(250);
m=document.querySelector('#modalMask.show');m.querySelector('[data-tab="iconfont"]').click();await wait(300);
const inp=m.querySelector('#cipSearch');inp.value='猫';inp.dispatchEvent(new Event('input',{bubbles:true}));await wait(550);
const btn2=m.querySelector('[data-xico="iconfont:10086"]');if(btn2)btn2.click();await wait(300);
const r2={emoji:co.dataset.emoji||'',svgAttr:!!co.dataset.emojiSvg,rendered:!!co.querySelector('.c-emoji svg.xsvg')};
// 再打开点移除 -> 恢复 💡
co.querySelector('.c-emoji').click();await wait(200);
m=document.querySelector('#modalMask.show');m.querySelector('[data-remove]').click();await wait(250);
const r3={emoji:co.dataset.emoji||'',svgAttr:!!co.dataset.emojiSvg,text:co.querySelector('.c-emoji').textContent.trim()};
// 再打开选表情 -> 仍兼容原有 emoji
co.querySelector('.c-emoji').click();await wait(200);
m=document.querySelector('#modalMask.show');m.querySelector('[data-tab="recommend"]').click();await wait(150);
const firstEmoji=m.querySelector('.cip-grid [data-ico]');const ev1=firstEmoji?firstEmoji.dataset.ico:'';if(firstEmoji)firstEmoji.click();await wait(250);
const r4={emoji:co.dataset.emoji||'',svgAttr:!!co.dataset.emojiSvg,text:co.querySelector('.c-emoji').textContent.trim(),ev1};
return{hasTabs,r1,offline,r2,r3,r4,modalClosed:!document.querySelector('#modalMask.show')};})()`);
ok('T6 高亮提示块支持 Iconify / iconfont 图标并可离线回退，移除恢复 💡，原有表情选择仍可用',
  t6 && t6.hasTabs && t6.r1.emoji === 'iconify:mdi:cat' && t6.r1.svgAttr && t6.r1.rendered && t6.r1.fill === 'currentColor' && t6.offline && t6.r2.emoji === 'iconfont:10086' && t6.r2.svgAttr && t6.r2.rendered && t6.r3.emoji === '' && !t6.r3.svgAttr && t6.r3.text === '💡' && t6.r4.emoji === t6.r4.ev1 && t6.r4.ev1 && !t6.r4.svgAttr && t6.r4.text === t6.r4.ev1 && t6.modalClosed, JSON.stringify(t6));

// T7 搜索：本地标签筛选 + 无结果时引导去 Iconify/iconfont；在线错误提示与重试
const t7 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const co=editor().querySelector('.callout');co.querySelector('.c-emoji').click();await wait(200);
let m=document.querySelector('#modalMask.show');
m.querySelector('[data-tab="icon"]').click();await wait(120);
let inp=m.querySelector('#cipSearch');inp.value='提示';inp.dispatchEvent(new Event('input',{bubbles:true}));await wait(120);
const filtered=[...m.querySelectorAll('.cip-grid [data-ico]')].map(x=>x.getAttribute('title'));
m.querySelector('[data-tab="recommend"]').click();await wait(100);
inp.value='zzzz';inp.dispatchEvent(new Event('input',{bubbles:true}));await wait(120);
const hintBtns=[...m.querySelectorAll('.cip-hint [data-go-tab]')].map(x=>x.dataset.goTab);
const goBtn=m.querySelector('.cip-hint [data-go-tab="iconify"]');if(goBtn){window.__failIcon=true;goBtn.click();}await wait(350);
const tabNow=(m.querySelector('[data-tab].on')||{}).dataset?.tab;
inp=m.querySelector('#cipSearch');
// 触发失败查询
inp.value='fail';inp.dispatchEvent(new Event('input',{bubbles:true}));await wait(650);
const errText=(m.querySelector('.cip-remote-msg')||{}).textContent||'';
const retry=!!m.querySelector('[data-retry="iconify"]');
window.__failIcon=false;if(retry)m.querySelector('[data-retry="iconify"]').click();await wait(350);
const recovered=m.querySelectorAll('.cip-grid-x [data-xico]').length;
// 关闭
const close=m.querySelector('[data-close]');if(close)close.click();await wait(150);
return{filtered,hintBtns,tabNow,errText,retry,recovered,closed:!document.querySelector('#modalMask.show')};})()`);
ok('T7 本地图标筛选与在线搜索引导、失败重试均正常',
  t7 && t7.filtered.length === 1 && t7.hintBtns.includes('iconify') && t7.hintBtns.includes('iconfont') && t7.tabNow === 'iconify' && t7.errText.includes('网络错误') && t7.retry && t7.recovered === 1 && t7.closed, JSON.stringify(t7));

// T8 版本与更新日志 V4.5.30
const t8 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');const has=log&&log.textContent.includes('V4.5.30')&&log.textContent.includes('Iconify')&&log.textContent.includes('iconfont');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,has};})()`);
ok('T8 版本 V4.5.30 且更新日志记录图标库功能', t8 && t8.v === 'V4.5.30' && t8.appVer === 'V4.5.30' && t8.has, JSON.stringify(t8));

const fails = R.filter(x => !x.p).length;
console.log('\\n=== 结果: ' + (R.length - fails) + '/' + R.length + ' 通过 ===');
if (errs.length) console.log('PAGE ERRORS:', errs.slice(0, 5).join(' | '));
ws.close(); chrome.kill(); server.kill();
process.exit(fails ? 1 : 0);