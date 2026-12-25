'use strict';
// Dedicated disposable Windows QA: exact real application/guest, synthetic
// loopback HTTP only. No account, external site, cert bypass or installed migration.
const {app,BrowserWindow,webContents}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
let stage='GUARD',done=false,watchdog,server;
const log=value=>{try{fs.writeSync(1,value+'\n')}catch{}};
function mark(value){stage=value;log('RACE_QA_STAGE_'+value)}
function finish(code){if(done)return;done=true;clearTimeout(watchdog);try{server?.closeAllConnections();server?.close();}catch{}log(code===0?'RACE_QA_PASS':'RACE_QA_FAIL_'+stage);app.exit(code);}
process.on('uncaughtException',()=>finish(1));process.on('unhandledRejection',()=>finish(1));
assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');assert.equal(process.versions.electron,'45.8.2');
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.RUNNER_OS,'Windows');assert.equal(process.env.RUNNER_ARCH,'X64');
assert.equal(process.env.GITHUB_REPOSITORY,'boxtimur003-collab/nova-browser');
assert.equal(process.env.GITHUB_REF,'refs/heads/qa/timurbrowser-combined-race-dec25');
assert.equal(process.env.GITHUB_EVENT_NAME,'push');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
assert.match(process.env.GITHUB_SHA||'',/^[a-f0-9]{40}$/);assert.equal(process.env.TIMUR_RACE_SOURCE_SHA,process.env.GITHUB_SHA);
assert.equal(process.env.TIMUR_RACE_GUARD,'reviewed-hosted-native-race-v1');
assert.ok(path.isAbsolute(process.env.RUNNER_TEMP||''));
const parent=path.resolve(process.env.RUNNER_TEMP),parentStat=fs.lstatSync(parent);
assert.ok(parentStat.isDirectory()&&!parentStat.isSymbolicLink());
const qaRoot=fs.mkdtempSync(path.join(parent,'timurbrowser-combined-race-'));
assert.equal(path.dirname(qaRoot).toLowerCase(),parent.toLowerCase());
assert.equal(fs.realpathSync.native(qaRoot).toLowerCase(),path.join(fs.realpathSync.native(parent),path.basename(qaRoot)).toLowerCase());
assert.equal(app.isReady(),false);app.setPath('appData',qaRoot);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
for(const forbidden of ['no-sandbox','ignore-certificate-errors','allow-insecure-localhost','disable-web-security'])assert.equal(app.commandLine.hasSwitch(forbidden),false);
mark('SYNTHETIC_ROOT');
let denied=0,offline=true,offlineRequests=0,rapidRequests=0,rapidFirstClosed=false,rapidLaterFinished=false,rapidBRequested=false,cancelRequests=0,cancelFirstClosed=false;
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'none'; img-src 'none'; connect-src 'none'; frame-src 'none'; style-src 'none'"};
server=http.createServer((req,res)=>{
 // Only origin-form requests for the exact local fixture are accepted.
 // Chromium's process-local proxy points here too; all external proxy traffic
 // (absolute-form or CONNECT) is rejected without DNS or forwarding.
 if(req.method!=='GET'||req.headers.host!=='127.0.0.1:'+server.address().port||!/^\/[a-z.\-]{1,80}$/.test(req.url||'')){denied++;res.writeHead(403,{'Connection':'close'});res.end();return;}
 if(!['/health','/page','/offline','/back-good','/redirect','/redirect-final','/rapid-a','/rapid-b','/cancel-a'].includes(req.url)){res.writeHead(404,headers);res.end();return;}
 if(req.url==='/health'){res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end('SYNTHETIC_HTTP_READY');return;}
 if(req.url==='/offline'){offlineRequests++;if(offline){res.destroy();return;}}
 if(req.url==='/redirect'){res.writeHead(302,{Location:'/redirect-final','Cache-Control':'no-store'});res.end();return;}
 if(req.url==='/cancel-a'){
  const n=++cancelRequests;if(n===1)res.once('close',()=>{cancelFirstClosed=true;});
  setTimeout(()=>{if(res.destroyed)return;if(n===1){res.destroy();return;}res.writeHead(200,headers);res.end('<title>Cancel retry response</title>');},n===1?1500:150);return;
 }
 if(req.url==='/rapid-b')rapidBRequested=true;
 if(req.url==='/rapid-a'){
  const n=++rapidRequests;if(n===1)res.once('close',()=>{rapidFirstClosed=true;});else res.once('finish',()=>{rapidLaterFinished=true;});
  setTimeout(()=>{if(res.destroyed)return;if(n===1){res.destroy();return;}res.writeHead(200,headers);res.end('<title>Rapid current A</title><p>Current local response</p>');},n===1?600:250);return;
 }
 res.writeHead(200,headers);res.end('<!doctype html><meta charset="utf-8"><title>Synthetic fixture</title><p>Synthetic local response</p>');
});
server.on('connect',(_req,socket)=>{denied++;socket.destroy();});
server.requestTimeout=3000;server.headersTimeout=5000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,timeout=14000){
 const end=Date.now()+timeout;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch{}await sleep(100);}throw Error('bounded stage timeout');
}
watchdog=setTimeout(()=>finish(1),125000);
async function run(){
 const win=await until(()=>BrowserWindow.getAllWindows()[0]);win.show();win.focus();
 assert.ok(path.resolve(app.getPath('userData')).startsWith(path.resolve(qaRoot)+path.sep));
 assert.equal(win.webContents.getLastWebPreferences().sandbox,true);
 const ui=src=>win.webContents.executeJavaScript(src,true);
 await until(()=>ui("!!document.querySelector('.tab.active')&&verifiedLive(cur())"));
 const base='http://127.0.0.1:'+server.address().port;
 const health=await new Promise((resolve,reject)=>{
  let text='';const req=http.get(base+'/health',res=>{res.setEncoding('utf8');res.on('data',x=>{text+=x;if(text.length>64)req.destroy(Error('response bound'));});res.on('end',()=>resolve(res.statusCode===200&&text==='SYNTHETIC_HTTP_READY'));});req.on('error',reject);req.setTimeout(3000,()=>req.destroy(Error('health timeout')));
 });assert.equal(health,true);
 const guest=async()=>{const id=await ui("cur()?.wv?.getWebContentsId()"),g=Number.isSafeInteger(id)?webContents.fromId(id):null;return g&&!g.isDestroyed()&&g.getType()==='webview'&&g.hostWebContents===win.webContents&&g.getLastWebPreferences().sandbox===true&&g.getLastWebPreferences().nodeIntegration===false?g:null;};
 const owned=await until(guest);
 async function go(url){
  return ui(`{const previous={committed:cur()?.committedUrl,pending:cur()?.mainPending,failed:cur()?.failed};const a=document.querySelector('#addr');a.focus();a.value=${JSON.stringify(url)};a.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));previous}`);
 }
 const chromeState=()=>ui("(()=>{const t=cur(),b=document.querySelector('#siteinfo');return {pending:t?.mainPending===true,failed:t?.failed===true,terminal:!!t?.provenFailure,verified:verifiedLive(t),bookmark:canBookmark(t),safe:b.classList.contains('safe'),insecure:b.classList.contains('insecure'),committed:t?.committedUrl,loading:t?.loading===true}})()");
 async function settled(url){
  const g=await guest();if(g!==owned||g.isLoadingMainFrame()||g.getURL()!==url)return false;
  const c=await chromeState();return !c.pending&&!c.failed&&!c.loading&&c.verified&&c.bookmark&&!c.safe&&c.insecure&&c.committed===url;
 }
 const failVisible=()=>ui("!document.querySelector('#load-error').hidden");
 const history=()=>ui("nova.history.list('')");
 const noHistory=async url=>assert.equal((await history()).some(entry=>entry.url===url),false);
 mark('REAL_LOCAL_HTTP');await go(base+'/page');await until(()=>settled(base+'/page'));
 mark('REAL_REDIRECT');await go(base+'/redirect');await until(()=>settled(base+'/redirect-final'));await noHistory(base+'/redirect');
 mark('TERMINAL_FAILURE');await go(base+'/offline');await until(async()=>await failVisible()&&(await chromeState()).terminal);
 let c=await chromeState();assert.equal(c.safe,false);assert.equal(c.verified,false);assert.equal(c.bookmark,false);await noHistory(base+'/offline');
 const before=offlineRequests;await sleep(450);assert.equal(offlineRequests,before);
 mark('REAL_RETRY');offline=false;await ui("document.querySelector('#error-retry').click()");await until(()=>settled(base+'/offline'));
 mark('BACK_PRIOR');await go(base+'/back-good');await until(()=>settled(base+'/back-good'));
 offline=true;await go(base+'/offline');await until(async()=>await failVisible()&&(await chromeState()).terminal);
 const nh=owned.navigationHistory,active=nh.getActiveIndex();
 if(!nh.canGoBack()||nh.getEntryAtIndex(active)?.url!==base+'/offline'||nh.getEntryAtIndex(active-1)?.url!==base+'/back-good'){
  mark('BACK_UNSUPPORTED_NATIVE_HISTORY');throw Error('native history cannot prove exact back destination');
 }
 mark('BACK_OWNERSHIP_NEGATIVES');
 assert.equal(await ui(`nova.recoverBack(0,${JSON.stringify(base+'/offline')},${JSON.stringify(base+'/back-good')})`),false);
 assert.equal(await ui(`nova.recoverBack(${owned.id},${JSON.stringify(base+'/offline')},${JSON.stringify(base+'/page')})`),false);
 assert.equal(await ui(`nova.recoverBack(${owned.id},${JSON.stringify(base+'/page')},${JSON.stringify(base+'/back-good')})`),false);
 win.hide();assert.equal(win.isVisible(),false);
 assert.equal(await ui(`nova.recoverBack(${owned.id},${JSON.stringify(base+'/offline')},${JSON.stringify(base+'/back-good')})`),false);
 win.show();win.focus();await until(()=>win.isVisible()&&win.isFocused());
 await ui("document.querySelector('#newtab').click()");await until(async()=>{const g=await guest();return g&&g!==owned;});
 assert.equal(await ui("syncFindGuest()"),true);
 assert.equal(await ui(`nova.recoverBack(${owned.id},${JSON.stringify(base+'/offline')},${JSON.stringify(base+'/back-good')})`),false);
 await ui("document.querySelector('.tab.active .tx').click()");await until(async()=>await guest()===owned);
 assert.equal(await ui("syncFindGuest()"),true);
 assert.equal(await failVisible(),true);assert.equal((await chromeState()).terminal,true);assert.equal(owned.getURL(),base+'/offline');
 mark('REAL_ERROR_BACK');assert.equal(await ui("document.querySelector('#error-back').disabled"),false);
 await ui("document.querySelector('#error-back').click()");await until(()=>settled(base+'/back-good'));offline=false;
 mark('CANCEL_PENDING_SAME_TARGET');
 const cancelled=base+'/cancel-a';await go(cancelled);await until(()=>cancelRequests>=1);
 const pending=await chromeState();assert(pending.pending&&!pending.verified&&!pending.bookmark&&!pending.safe);
 const beforeCancel=await ui("cur().navGeneration");await ui("cmd('back');cmd('forward');cmd('reload')");
 assert.equal(await ui("cur().navGeneration"),beforeCancel);
 await ui("document.querySelector('#reload').click()");await until(()=>failVisible());
 assert.equal((await chromeState()).safe,false);assert.equal((await chromeState()).bookmark,false);await noHistory(cancelled);
 await until(()=>cancelFirstClosed);
 // Do not guess whether old Promise was aborted: only a true native abort
 // receipt can permit same-target retry; otherwise the fixture reports failure.
 mark('CANCEL_RECEIPT_ABORT');
 await until(()=>ui(`cur()?.retiredExplicit?.some(r=>r.status==='aborted'&&r.targets.includes(${JSON.stringify(cancelled)}))===true`));
 await go(cancelled);await until(()=>settled(cancelled));
 mark('RAPID_PRIOR');await go(base+'/back-good');await until(()=>settled(base+'/back-good'));
 const A=base+'/rapid-a',B=base+'/rapid-b',prior=base+'/back-good';
 // Categorical native event observation only; no intercepted loadURL,
 // no synthetic event dispatch, no altered native Promise or renderer state.
 const rows=[];const cat=value=>value===A?'A':value===B?'B':value===prior?'PRIOR':'OTHER';
 const observe=(event,url,isInPlace,isMainFrame)=>{if(rows.length<40)rows.push(cat(url)+'_'+(isMainFrame===false?'SUB':'MAIN'));};
 owned.on('did-start-navigation',observe);owned.on('did-navigate',observe);
 mark('REAL_RAPID_A_B_A');
 try{
  await go(A);await until(()=>rapidRequests>=1);
  c=await chromeState();assert.equal(c.verified,false);assert.equal(c.bookmark,false);assert.equal(c.safe,false);
  await go(B);const previous=await go(A);
  await until(async()=>rapidRequests>=2&&rapidLaterFinished&&await settled(A));
  await sleep(4400);assert.equal(await settled(A),true);
  if(previous?.committed!==B||previous.pending||previous.failed)await noHistory(B);
  assert.equal((await history()).some(entry=>entry.url===A),true);
 }finally{
  owned.removeListener('did-start-navigation',observe);owned.removeListener('did-navigate',observe);
  for(const row of rows)log('RACE_QA_EVENT_'+row);
  log(rapidFirstClosed?'RACE_QA_FIRST_A_CLOSED':'RACE_QA_FIRST_A_NOT_CLOSED');
  log(rapidBRequested?'RACE_QA_B_REQUESTED':'RACE_QA_B_NOT_REQUESTED');
  log(rapidLaterFinished?'RACE_QA_LATER_A_FINISHED':'RACE_QA_LATER_A_NOT_FINISHED');
  const g=await guest();log(g===owned&&!g.isLoadingMainFrame()&&g.getURL()===A?'RACE_QA_NATIVE_FINAL_A':'RACE_QA_NATIVE_NOT_FINAL_A');
  const final=await chromeState();log(final.committed===A&&!final.pending&&!final.failed&&final.verified?'RACE_QA_RENDERER_FINAL_A':'RACE_QA_RENDERER_NOT_FINAL_A');
 }
 mark('LOCAL_NETWORK_BOUNDARY');assert.equal(denied,0);finish(0);
}
server.once('error',()=>finish(1));
server.listen(0,'127.0.0.1',()=>{
 try{
  // Fail closed rather than launching after the proxy switch would be late.
  assert.equal(app.isReady(),false);
  app.commandLine.appendSwitch('proxy-server','http://127.0.0.1:'+server.address().port);
  app.commandLine.appendSwitch('proxy-bypass-list','127.0.0.1');
  mark('LOCAL_PROXY_GUARD_READY');require('../main.js');
  app.whenReady().then(run).catch(()=>finish(1));
 }catch{finish(1);}
});
