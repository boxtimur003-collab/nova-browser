'use strict';
// Separate hosted native visual proof. Synthetic profile, original local themes,
// local start and loopback HTML only. No user data or external site.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {fileURLToPath}=require('node:url');
const {app,BrowserWindow,webContents,nativeTheme,ipcMain}=require('electron');
const {palettes,options}=require('../renderer/themes');
let stage='GUARD',done=false,watchdog,server,originalTheme=null;
function output(line){try{fs.writeSync(1,line+'\n')}catch{console.log(line)}}
function mark(next){stage=next;output('PRODUCT_THEME_STAGE_'+next);}
function finish(code){if(done)return;done=true;clearTimeout(watchdog);try{if(originalTheme!==null)nativeTheme.themeSource=originalTheme;if(server){server.closeAllConnections();server.close();}}catch{}output(code===0?'PRODUCT_THEME_NATIVE_PASS':'PRODUCT_THEME_FAIL_STAGE_'+stage);app.exit(code);}
mark('GUARD');process.on('uncaughtException',()=>finish(1));process.on('unhandledRejection',()=>finish(1));
const guard={GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Windows',RUNNER_ARCH:'X64',GITHUB_REPOSITORY:'boxtimur003-collab/nova-browser',GITHUB_REF:'refs/heads/qa/timurbrowser-visual-vault-native-dec24',GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',TIMUR_PRODUCT_THEME_GUARD:'verified-hosted-product-theme-v1'};
assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');assert.equal(process.versions.electron,'45.8.2');
for(const [k,v] of Object.entries(guard))assert.equal(process.env[k],v);
assert.match(process.env.GITHUB_SHA||'',/^[0-9a-f]{40}$/);assert.equal(process.env.TIMUR_PRODUCT_THEME_SOURCE_SHA,process.env.GITHUB_SHA);
assert.ok(path.isAbsolute(process.env.RUNNER_TEMP||''));
const parent=path.resolve(process.env.RUNNER_TEMP),st=fs.lstatSync(parent);assert.ok(st.isDirectory()&&!st.isSymbolicLink());
const root=fs.mkdtempSync(path.join(parent,'timurbrowser-product-theme-'));
assert.equal(path.dirname(root).toLowerCase(),parent.toLowerCase());assert.equal(fs.realpathSync.native(root).toLowerCase(),path.join(fs.realpathSync.native(parent),path.basename(root)).toLowerCase());
mark('SYNTHETIC_ROOT');app.setPath('appData',root);originalTheme=nativeTheme.themeSource;
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');assert.equal(app.commandLine.hasSwitch('no-sandbox'),false);
// Observe successful exact trusted main IPC result; do not substitute titlebar
// behavior or weaken the product handler's origin checks.
let lastAccepted=null;
const handle=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,handler)=>{
 if(channel!=='chrome:theme')return handle(channel,handler);
 return handle(channel,(event,...args)=>{const out=handler(event,...args);if(out===true&&Object.hasOwn(palettes,args[0]))lastAccepted=args[0];return out;});
};
server=http.createServer((req,res)=>{
 if(req.url!=='/theme-page'){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
 res.end('<!doctype html><meta charset="utf-8"><title>Synthetic theme page</title><style>body{background:rgb(255,255,255);color:rgb(36,49,72)}</style><p>Local synthetic content</p>');
});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,timeout=14000){const limit=Date.now()+timeout;while(Date.now()<limit){try{const x=await fn();if(x)return x;}catch{}await sleep(100)}throw Error('bounded synthetic state timeout')}
watchdog=setTimeout(()=>finish(1),120000);
async function run(){
 mark('WINDOW');const win=await until(()=>BrowserWindow.getAllWindows()[0]);win.show();win.focus();await until(()=>win.isVisible()&&win.isFocused());
 assert.ok(path.resolve(app.getPath('userData')).toLowerCase().startsWith(path.resolve(root).toLowerCase()+path.sep));
 const chrome=win.webContents,ui=src=>chrome.executeJavaScript(src,true);
 await until(()=>ui("!!document.querySelector('.tab.active')&&cur()?.ready===true&&!cur()?.mainPending&&!cur()?.failed&&isStart(cur()?.committedUrl)"));
 async function guest(){const g=await until(async()=>{const id=await ui("document.querySelector('webview.active')?.getWebContentsId()"),wc=Number.isSafeInteger(id)?webContents.fromId(id):null;return wc&&!wc.isDestroyed()&&wc.getURL()?wc:null});assert.equal(g.hostWebContents,chrome);return g;}
 const expectedStart=path.resolve(__dirname,'../renderer/start.html').toLowerCase();
 async function startGuest(id,mode='normal'){
  return until(async()=>{
   const g=await guest();if(g.isLoadingMainFrame())return false;
   const u=new URL(g.getURL());if(u.protocol!=='file:'||path.resolve(fileURLToPath(u)).toLowerCase()!==expectedStart||u.searchParams.get('theme')!==id||u.searchParams.get('mode')!==mode)return false;
   if(!await ui("cur()?.ready===true&&!cur()?.mainPending&&!cur()?.failed&&isStart(cur()?.committedUrl)"))return false;
   const p=palettes[id].colors;
   const ok=await g.executeJavaScript(`(()=>{const root=document.documentElement,s=getComputedStyle(root),body=getComputedStyle(document.body),p=${JSON.stringify(p)},mode=${JSON.stringify(mode)};return root.dataset.theme===${JSON.stringify(id)}&&Object.entries(p).every(([k,v])=>s.getPropertyValue('--'+k).trim().toLowerCase()===v)&&(mode==='normal'||body.getPropertyValue('--acc').trim()===body.getPropertyValue(mode==='incognito'?'--incog':'--ultra').trim())})()`);
   return ok?g:false;
  });
 }
 async function settings(){await ui("document.querySelector('#mainmenu').click();[...document.querySelectorAll('.menu button')].find(x=>x.textContent.trim()==='Настройки').click()");await until(()=>ui("document.querySelectorAll('.theme-radio').length===11"))}
 async function closeSettings(){await ui("document.querySelector('#panel .panel-close').click()");await until(()=>ui("document.querySelector('#panel').hidden"))}
 async function pick(id,resolved=id,checkStart=true){
  assert.ok(options.some(x=>x.id===id));assert.ok(Object.hasOwn(palettes,resolved));
  await ui(`document.querySelector('.theme-card:has(input[value="'+${JSON.stringify(id)}+'"])').click()`);
  await until(()=>ui(`document.querySelector('.theme-radio:checked')?.value===${JSON.stringify(id)}&&document.documentElement.dataset.theme===${JSON.stringify(resolved)}`));
  await until(()=>lastAccepted===resolved);
  assert.equal(await ui(`(()=>{const p=TimurThemes.palettes[${JSON.stringify(resolved)}],s=getComputedStyle(document.documentElement);return Object.entries(p.colors).every(([k,v])=>s.getPropertyValue('--'+k).trim().toLowerCase()===v)})()`),true);
  if(checkStart)await startGuest(resolved);
 }
 mark('ALL_LOCAL_PALETTES');await settings();
 const initial=await ui("({engine:cfg.engine,ultraNewEnv:cfg.ultraNewEnv})");
 for(const id of ['ocean','forest','plum','graphite','linen','mint','mist','rose','dark','light'])await pick(id);
 mark('SYSTEM_PROCESS_THEME');nativeTheme.themeSource='dark';await pick('system','dark');nativeTheme.themeSource='light';
 await until(()=>ui("document.documentElement.dataset.theme==='light'"));await startGuest('light');await until(()=>lastAccepted==='light');await pick('forest');
 const cfg=await ui("JSON.parse(localStorage.getItem('nova.cfg'))");assert.equal(cfg.theme,'forest');assert.equal(cfg.engine,initial.engine);assert.equal(cfg.ultraNewEnv,initial.ultraNewEnv);
 await closeSettings();
 mark('LOOPBACK_SITE_UNCHANGED');
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const target='http://127.0.0.1:'+server.address().port+'/theme-page';
 await ui(`{const a=document.querySelector('#addr');a.focus();a.value=${JSON.stringify(target)};a.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}`);
 const page=await guest();await until(async()=>!page.isLoadingMainFrame()&&page.getURL()===target&&await ui("cur()?.ready===true&&!cur()?.mainPending&&!cur()?.failed"));
 const style=()=>page.executeJavaScript("[getComputedStyle(document.body).backgroundColor,getComputedStyle(document.body).color,document.documentElement.dataset.theme||null]");
 const before=await style();assert.deepEqual(before,['rgb(255, 255, 255)','rgb(36, 49, 72)',null]);await settings();await pick('linen','linen',false);await closeSettings();assert.equal(page.getURL(),target);assert.deepEqual(await style(),before);
 mark('PRIVATE_ULTRA_LOCAL_START');
 async function mode(label,name){await ui(`document.querySelector('#mainmenu').click();[...document.querySelectorAll('.menu button')].find(x=>x.textContent.trim()===${JSON.stringify(label)}).click()`);await until(()=>ui(`document.querySelector('.tab.active')?.classList.contains(${JSON.stringify(name)})`));await startGuest('linen',name);}
 await mode('Инкогнито','incognito');assert.equal(await ui("document.querySelector('#badge').textContent"),'Инкогнито');
 await mode('Новый профиль Ultra','ultra');assert.equal(await ui("document.querySelector('#badge').textContent.startsWith('Ultra')"),true);assert.equal(await ui("document.querySelector('#badge').style.getPropertyValue('--bc')"),'var(--ultra)');
 mark('COMPLETE');finish(0);
}
require('../main.js');
app.whenReady().then(run).catch(()=>finish(1));
