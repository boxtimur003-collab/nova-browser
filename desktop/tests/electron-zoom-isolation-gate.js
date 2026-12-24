'use strict';
// Native-only capability gate. Does not load the product, change real profiles,
// reach external hosts, or add zoom UI. Run on disposable Electron 45.8.2.
const {app,BrowserWindow,webContents,session}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{pathToFileURL}=require('node:url');
// No standalone mode: exact disposable hosted workflow -> wrapper ->
// two guarded child processes. Reject before creating/changing profiles.
const expected={GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Windows',RUNNER_ARCH:'X64',GITHUB_REPOSITORY:'boxtimur003-collab/nova-browser',GITHUB_REF:'refs/heads/qa/timurbrowser-zoom-isolation-dec24',GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',TIMUR_ZOOM_GUARD:'verified-hosted-zoom-v1'};
assert.equal(process.platform,'win32');assert.equal(process.versions.electron,'45.8.2');
for(const [key,value] of Object.entries(expected))assert.equal(process.env[key],value,'hosted fixture guard '+key);
assert.match(process.env.GITHUB_SHA||'',/^[0-9a-f]{40}$/);assert.equal(process.env.TIMUR_ZOOM_SOURCE_SHA,process.env.GITHUB_SHA);
const phase=process.env.TIMUR_ZOOM_PHASE,supplied=process.env.TIMUR_ZOOM_FIXTURE_ROOT,token=process.env.TIMUR_ZOOM_FIXTURE_TOKEN;
assert.ok(['isolation','restart'].includes(phase));assert.match(token||'',/^[0-9a-f]{48}$/);assert.ok(path.isAbsolute(supplied||''));
const parent=fs.realpathSync(process.env.RUNNER_TEMP),qaRoot=path.resolve(supplied);
assert.equal(fs.realpathSync(path.dirname(qaRoot)).toLowerCase(),parent.toLowerCase());
assert.match(path.basename(qaRoot),/^timurbrowser-zoom-gate-[A-Za-z0-9]+$/);
const rootStat=fs.lstatSync(qaRoot);assert.ok(rootStat.isDirectory()&&!rootStat.isSymbolicLink());
assert.equal(fs.realpathSync(qaRoot).toLowerCase(),qaRoot.toLowerCase());
for(const [key,name] of [['APPDATA','appdata'],['LOCALAPPDATA','localappdata'],['USERPROFILE','home'],['HOME','home'],['TEMP','temp'],['TMP','temp']]){
 const target=path.join(qaRoot,name);assert.equal(process.env[key]?.toLowerCase(),target.toLowerCase());assert.equal(fs.realpathSync(target).toLowerCase(),target.toLowerCase());
}
const marker=path.join(qaRoot,'fixture-token'),markerStat=fs.lstatSync(marker);
assert.ok(markerStat.isFile()&&!markerStat.isSymbolicLink()&&markerStat.nlink===1&&markerStat.size===48);
assert.equal(fs.readFileSync(marker,'utf8'),token);
const profile=path.join(qaRoot,'profile');
if(phase==='isolation')fs.mkdirSync(profile);else assert.ok(fs.lstatSync(profile).isDirectory()&&!fs.lstatSync(profile).isSymbolicLink());
app.setPath('appData',qaRoot);app.setPath('userData',profile);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
assert.equal(app.commandLine.hasSwitch('no-sandbox'),false);
const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end('<!doctype html><meta charset="utf-8"><title>Zoom fixture</title><p>Local synthetic zoom check</p>');});
const alternate=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end('<!doctype html><title>Alternate loopback origin</title><p>Local synthetic zoom check</p>');});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=14000){
 const end=Date.now()+timeout;let last;
 while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await sleep(100);}
 throw Error('Timed out: '+label+(last?': '+last.message:''));
}
function listen(s,port=0){return new Promise((resolve,reject)=>{s.once('error',reject);s.listen(port,'127.0.0.1',()=>resolve('http://127.0.0.1:'+s.address().port));});}
let done=false;const watchdog=setTimeout(()=>{console.error('Zoom gate watchdog');finish(1);},120000);
function finish(code){if(done)return;done=true;clearTimeout(watchdog);server.close();alternate.close();if(code)app.exit(code);else{for(const win of BrowserWindow.getAllWindows())win.destroy();app.quit();}}
const same=(actual,expected)=>Math.abs(actual-expected)<0.001;
async function run(){
 assert.equal(process.versions.electron,'45.8.2','exact pinned runtime only');
 let prior=null;const originFile=path.join(qaRoot,'fixture-origin.json');
 if(phase==='restart'){
  const st=fs.lstatSync(originFile);assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.size<256);
  prior=JSON.parse(fs.readFileSync(originFile,'utf8'));assert.ok([prior.primary,prior.alternate].every(x=>Number.isSafeInteger(x)&&x>=1024&&x<=65535));
 }
 const base=await listen(server,prior?.primary),other=await listen(alternate,prior?.alternate);
 if(phase==='isolation')fs.writeFileSync(originFile,JSON.stringify({primary:server.address().port,alternate:alternate.address().port}),{flag:'wx'});

 const partitions=new Set(['persist:zoom-normal','zoom-incognito','persist:zoom-ultra']);
 const file=path.join(qaRoot,'chrome.html');fs.writeFileSync(file,'<!doctype html><meta charset="utf-8"><title>Isolated zoom synthetic host</title><style>body{display:grid;grid-template-columns:repeat(2,1fr);margin:0}webview{display:flex;height:200px;width:100%}</style>');
 const allowed=new Set([pathToFileURL(file).href,base+'/page',other+'/page']);
 for(const ses of [session.defaultSession,...[...partitions].map(p=>session.fromPartition(p))]){
  ses.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!allowed.has(details.url)}));
 }
 const win=new BrowserWindow({width:900,height:700,show:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:true}});
 win.webContents.on('will-attach-webview',(event,prefs,params)=>{
  if(!partitions.has(params.partition)||![base+'/page',other+'/page'].includes(params.src)){event.preventDefault();return;}
  delete prefs.preload;delete prefs.preloadURL;delete params.allowpopups;
  Object.assign(prefs,{sandbox:true,contextIsolation:true,nodeIntegration:false,nodeIntegrationInSubFrames:false,webSecurity:true,allowRunningInsecureContent:false,zoomMode:phase==='restart'?'default':'isolated'});
  // Restart check intentionally does not override factor: any persisted
  // origin-level zoom would show up in the default-mode guest.
  if(phase==='isolation')prefs.zoomFactor=1;else delete prefs.zoomFactor;
 });
 win.webContents.on('did-attach-webview',(_event,wc)=>{wc.setWindowOpenHandler(()=>({action:'deny'}));});
 await win.loadFile(file);const chrome=win.webContents;
 async function make(label,partition){
  const guestId=await chrome.executeJavaScript(`new Promise((resolve,reject)=>{const w=document.createElement('webview');w.id=${JSON.stringify(label)};w.partition=${JSON.stringify(partition)};w.src=${JSON.stringify(base+'/page')};w.addEventListener('dom-ready',()=>resolve(w.getWebContentsId()),{once:true});w.addEventListener('did-fail-load',()=>reject(Error('loopback failed')),{once:true});document.body.appendChild(w)})`,true);
  const wc=webContents.fromId(guestId);assert.ok(wc&&!wc.isDestroyed());
  await until(()=>!wc.isLoading()&&wc.getURL()===base+'/page','guest commit');
  assert.equal(wc.getZoomMode(),phase==='restart'?'default':'isolated');assert.ok(same(wc.getZoomFactor(),1));
  assert.equal(wc.getLastWebPreferences().sandbox,true);
  return wc;
 }
 const list=[];
 for(const [partition,prefix] of [['persist:zoom-normal','normal'],['zoom-incognito','incog'],['persist:zoom-ultra','ultra']]){
  list.push(await make(prefix+'1',partition),await make(prefix+'2',partition));
 }
 if(phase==='restart'){
  for(const wc of list){await wc.loadURL(other+'/page');assert.ok(same(wc.getZoomFactor(),1),'no persisted origin zoom in second process');}
  console.log('PASS native full-process restart: previously zoomed persistent partitions/default mode remained 100% on both origins, private recreated.');
  finish(0);return;
 }
 for(let i=0;i<list.length;i+=2){
  const wc=list[i],peer=list[i+1];const before=await wc.executeJavaScript('devicePixelRatio');
  wc.setZoomFactor(1.5);
  await until(()=>same(wc.getZoomFactor(),1.5),'native factor');
  await until(async()=>Math.abs((await wc.executeJavaScript('devicePixelRatio'))/before-1.5)<0.02,'actual rendered page zoom');
  assert.ok(same(peer.getZoomFactor(),1),'same partition/origin peer unchanged');
  for(const x of list)if(x!==wc)assert.ok(same(x.getZoomFactor(),1),'other profile unchanged');
  await wc.loadURL(other+'/page');await until(()=>!wc.isLoading()&&wc.getURL()===other+'/page','cross-origin commit');
  assert.equal(wc.getZoomMode(),'isolated');assert.ok(same(wc.getZoomFactor(),1.5));
  await wc.loadURL(base+'/page');assert.ok(same(wc.getZoomFactor(),1.5));
  wc.setZoomFactor(1);await until(()=>same(wc.getZoomFactor(),1),'reset');
  await until(async()=>Math.abs((await wc.executeJavaScript('devicePixelRatio'))/before-1)<0.02,'actual reset');
  // Destroy zoomed guest without a reset, and re-create the same persistent or
  // temporary partition at the exact same origin. No sibling/default mutation.
  wc.setZoomFactor(1.75);const id=wc.id;
  const label=['normal1','incog1','ultra1'][i/2];
  await chrome.executeJavaScript(`document.getElementById(${JSON.stringify(label)}).remove()`,true);
  await until(()=>!webContents.fromId(id),'destroy isolated guest');
  const replacement=await make(label,[...partitions][i/2]);list[i]=replacement;
  for(const x of list)assert.ok(same(x.getZoomFactor(),1),'new guest must not inherit closed guest zoom');
 }
 assert.ok(same(chrome.getZoomFactor(),1),'host chrome unchanged');
 console.log('PASS actual native same-origin/same-partition isolation, different profile isolation, navigation, reset, destruction/recreation, chrome unchanged; external traffic not needed.');
 // End with unreverted isolated factors in persistent and temporary
 // partitions; graceful shutdown followed by wrapper's fresh process tests
 // whether those changes were ever written into per-origin preferences.
 for(const i of [0,2,4]){list[i].setZoomFactor(1.5);assert.ok(same(list[i].getZoomFactor(),1.5));await list[i].loadURL(other+'/page');assert.ok(same(list[i].getZoomFactor(),1.5));}
 console.log('READY for second-process persistence gate.');
 finish(0);
}
app.whenReady().then(run).catch(e=>{console.error('Zoom isolation gate:',e.stack||e.message);finish(1);});
