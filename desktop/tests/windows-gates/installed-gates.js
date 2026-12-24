'use strict';
// Disposable Windows runner only. Exact old and candidate installers, fresh
// runner profile, synthetic local content. No remote site, actual user file,
// password, global debugging exposure, certificate bypass, or archive of keys.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const https=require('node:https');
const net=require('node:net');
const {spawn,execFileSync}=require('node:child_process');
const root=path.resolve(process.env.TIMUR_QA_ROOT||'.');
const appData=path.resolve(process.env.APPDATA||'.');
const legacyNames=['Nova','nova-browser','TimurBrowser'];
if(process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_OS!=='Windows'||!process.env.TIMUR_QA_ROOT||
 !root.toLowerCase().startsWith(path.resolve(process.env.RUNNER_TEMP).toLowerCase()+path.sep))throw Error('Disposable synthetic Windows runner only');
for(const name of legacyNames)if(fs.existsSync(path.join(appData,name)))throw Error('Existing browser profile found; no test permitted');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=20000){
 const end=Date.now()+timeout;let last;
 while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await sleep(100);}
 throw Error('Timed out: '+label+(last?': '+last.message:''));
}
function waitExit(child,timeout=60000){
 return new Promise((resolve,reject)=>{
  if(child.exitCode!==null)return resolve(child.exitCode);
  const t=setTimeout(()=>reject(Error('Synthetic child did not exit')),timeout);
  child.once('error',e=>{clearTimeout(t);reject(e);});
  child.once('exit',code=>{clearTimeout(t);resolve(code);});
 });
}
async function install(installer){
 assert.ok(fs.existsSync(installer),'verified QA artifact missing');
 const target=path.join(root,'installed');
 const child=spawn(installer,['/S','/D='+target],{windowsHide:true,stdio:'ignore'});
 assert.equal(await waitExit(child,120000),0,'installer exit');
 return target;
}
async function freePort(){
 const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));return port;
}
const fixtureBody='timurbrowser-synthetic-download\n';
function page(req,res){
 if(req.url.startsWith('/file')){res.writeHead(200,{'Content-Type':'text/plain','Content-Disposition':'attachment; filename="fixture.txt"','Cache-Control':'no-store'});res.end(fixtureBody);return;}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
 res.end('<!doctype html><meta charset="utf-8"><title>Synthetic migration</title><body><h1>Local synthetic fixture</h1><a id="download" href="/file" download>File</a><button id="permission" type="button">Permission</button></body>');
}
const migration=http.createServer(page),secure=https.createServer({pfx:fs.readFileSync(process.env.TIMUR_QA_PFX),passphrase:process.env.TIMUR_QA_PFX_PASSWORD},page);
// Do not inherit the fixture's ephemeral TLS key/passphrase into installers,
// Chromium or native-dialog automation processes.
delete process.env.TIMUR_QA_PFX;delete process.env.TIMUR_QA_PFX_PASSWORD;
function listen(s){return new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',()=>resolve(s.address().port));});}
class Cdp {
 constructor(ws){this.ws=ws;this.seq=0;this.pending=new Map();ws.addEventListener('message',e=>{
  let msg;try{msg=JSON.parse(e.data);}catch{return;}
  const p=this.pending.get(msg.id);if(!p)return;this.pending.delete(msg.id);
  if(msg.error)p.reject(Error(msg.error.message));else p.resolve(msg.result);
 });ws.addEventListener('close',()=>{for(const p of this.pending.values())p.reject(Error('Target closed'));this.pending.clear();});}
 static async connect(url,port){const target=new URL(url);assert.ok(target.protocol==='ws:'&&['127.0.0.1','localhost','[::1]'].includes(target.hostname)&&Number(target.port)===port&&!target.username&&!target.password,'exact verified loopback CDP only');const ws=new WebSocket(url);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});return new Cdp(ws);}
 call(method,params={}){return new Promise((resolve,reject)=>{const id=++this.seq;const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('CDP timeout: '+method));},45000);this.pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});this.ws.send(JSON.stringify({id,method,params}));});}
 async evaluate(expression,awaitPromise=true){const x=await this.call('Runtime.evaluate',{expression,awaitPromise,returnByValue:true,userGesture:true});if(x.exceptionDetails)throw Error('Synthetic evaluate failed');return x.result?.value;}
 close(){this.ws.close();}
}
function installedRegistration(dir){
 const code=`$dir=$env:TIMUR_QA_INSTALL_DIR;
 $roots=@('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall');
 $items=@(foreach($r in $roots){if(Test-Path $r){Get-ChildItem $r -ErrorAction SilentlyContinue|ForEach-Object{$x=Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue;$loc=$x.InstallLocation;if(-not $loc -and $x.UninstallString){$m=[regex]::Match($x.UninstallString,'^"([^"]+)"');if($m.Success){$loc=Split-Path -Parent $m.Groups[1].Value}};if($loc -and $loc.TrimEnd('\\') -eq $dir.TrimEnd('\\')){[pscustomobject]@{key=$_.PSChildName;name=$x.DisplayName;location=$loc}}}}});
 ConvertTo-Json -InputObject $items -Compress`;
 const raw=execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',code],{encoding:'utf8',windowsHide:true,env:{...process.env,TIMUR_QA_INSTALL_DIR:dir}});
 const items=JSON.parse(raw.trim());assert.equal(items.length,1,'expected one installation registry entry at synthetic path');
 return items[0];
}
async function verifyLoopbackListener(pid,port){
 const code=`$s=@(Get-NetTCPConnection -State Listen -LocalPort ([int]$env:TIMUR_GATE_PORT) -ErrorAction SilentlyContinue|Select-Object LocalAddress,LocalPort,OwningProcess); ConvertTo-Json -InputObject $s -Compress`;
 const end=Date.now()+15000;
 while(Date.now()<end){
   const raw=execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',code],{encoding:'utf8',windowsHide:true,env:{...process.env,TIMUR_GATE_PORT:String(port)}});
   const items=JSON.parse(raw.trim());
   if(items.length){
     // Never connect to a CDP listener that is open to the network or owned
     // by any process other than the exact launched synthetic browser.
     assert.ok(items.every(x=>Number(x.OwningProcess)===pid&&Number(x.LocalPort)===port&&['127.0.0.1','::1'].includes(x.LocalAddress)),'CDP listener must be exact PID and loopback only');
     console.log('Verified exact synthetic browser PID and loopback-only CDP listener');
     return;
   }
   await sleep(200);
 }
 throw Error('Verified loopback CDP listener unavailable');
}
let child=null;
async function launch(exe){
 assert.ok(fs.existsSync(exe),'expected installed executable missing');
 const port=await freePort();
 child=spawn(exe,[
  '--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,
  '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'
 ],{stdio:'ignore',windowsHide:false});
 await verifyLoopbackListener(child.pid,port);
 const addr='http://127.0.0.1:'+port;
 const list=()=>fetch(addr+'/json/list',{signal:AbortSignal.timeout(3000)}).then(r=>r.json());
 const chromeTarget=await until(async()=>{const targets=await list();return targets.find(t=>t.url?.includes('/renderer/index.html')&&t.webSocketDebuggerUrl);},'installed local chrome target');
 return {child,addr,port,list,chrome:await Cdp.connect(chromeTarget.webSocketDebuggerUrl,port)};
}
async function navigate(browser,url){
 await browser.chrome.evaluate(`{const a=document.querySelector('#addr');a.focus();a.value=${JSON.stringify(url)};a.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}`);
 const target=await until(async()=>{const t=await browser.list();return t.find(x=>x.url===url&&x.webSocketDebuggerUrl);},'synthetic page target');
 const guest=await Cdp.connect(target.webSocketDebuggerUrl,browser.port);
 await until(()=>guest.evaluate('document.readyState==="complete"'),'synthetic page complete');
 return guest;
}
async function quit(browser){
 browser.chrome.close();
 const v=await fetch(browser.addr+'/json/version',{signal:AbortSignal.timeout(4000)}).then(x=>x.json());
 const c=await Cdp.connect(v.webSocketDebuggerUrl,browser.port);
 const exited=waitExit(browser.child,25000);
 try{await c.call('Browser.close');}catch{/* browser target closes with request */}
 c.close();
 await exited;
 child=null;
}
function automate(browser,mode,expected,savePath='',markers=null){
 const args=['-NoProfile','-NonInteractive','-File',path.join(__dirname,'native-dialog.ps1'),'-TargetPid',String(browser.child.pid),'-Mode',mode,'-Expected',expected,'-QaRoot',root];
 if(savePath)args.push('-SavePath',savePath);
 if(markers)args.push('-ReadyPath',markers.ready,'-GoPath',markers.go);
 const p=spawn('pwsh',args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
 let output='';
 p.stdout.on('data',d=>output+=d);p.stderr.on('data',d=>output+=d);
 return waitExit(p,30000).then(code=>{assert.equal(code,0,'Native fixture UI unavailable: '+output.trim().slice(0,350));console.log(output.trim());});
}
async function focus(browser,guest){
 await automate(browser,'focus','TimurBrowser');
 await guest.call('Page.bringToFront');
 await browser.chrome.evaluate("document.querySelector('#views webview.active')?.focus();true");
}
async function download(browser,guest,mode,savePath=''){
 await focus(browser,guest);
 const action=automate(browser,mode,'Сохранить файл · localhost',savePath);
 await guest.evaluate("document.querySelector('#download').click();true");
 await action;
}
async function main(){
 const httpPort=await listen(migration),httpsPort=await listen(secure);
 const fixture='http://127.0.0.1:'+httpPort+'/migration';
 const origin='https://localhost:'+httpsPort;
 const secureUrl=origin+'/permission';
 let dir=await install(process.env.TIMUR_QA_LEGACY);
 const oldRegistration=installedRegistration(dir);assert.match(oldRegistration.name,/^Nova(?: 0\.1\.0)?$/);
 let old=await launch(path.join(dir,'Nova.exe'));
 let guest=await navigate(old,fixture);
 await guest.evaluate("localStorage.setItem('qa-migration-marker','legacy-synthetic');document.cookie='qa_migration=legacy_synthetic; Max-Age=3600; path=/';true");
 assert.equal(await guest.evaluate("localStorage.getItem('qa-migration-marker')"),'legacy-synthetic');
 guest.close();
 await quit(old);
 const candidates=['Nova','nova-browser'].map(n=>path.join(appData,n)).filter(p=>fs.existsSync(path.join(p,'nova-data.json')));
 assert.equal(candidates.length,1,'expected exactly one actual legacy profile');
 const legacyDir=candidates[0],file=path.join(legacyDir,'nova-data.json');
 const previous=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.ok(Array.isArray(previous.history)&&previous.history.some(x=>x.url===fixture),'legacy synthetic history');
 // Only data created by this fixture. A dummy ciphertext is never decrypted.
 const record={id:'synthetic-record',origin:'https://synthetic.invalid',username:'synthetic',pw:'not-real-encrypted-fixture',fp:'obsolete-test-verifier',ts:1,env:null};
 previous.vault.items=[record];previous.envs=[{id:'aabbccddeeff',name:'QA environment',color:'#7c5cff',created:1,last:1}];
 previous.qaSentinel='preserve-synthetic-record';
 fs.writeFileSync(file,JSON.stringify(previous));
 console.log('PASS exact legacy installed application created isolated profile and synthetic marker');
 dir=await install(process.env.TIMUR_QA_CANDIDATE);
 const newRegistration=installedRegistration(dir);assert.equal(newRegistration.key,oldRegistration.key,'same NSIS app registration identity');assert.match(newRegistration.name,/^TimurBrowser(?: 0\.1\.0)?$/);
 const candidate=await launch(path.join(dir,'TimurBrowser.exe'));
 guest=await navigate(candidate,fixture);
 assert.equal(await guest.evaluate("localStorage.getItem('qa-migration-marker')"),'legacy-synthetic');
 assert.equal(await guest.evaluate("document.cookie.includes('qa_migration=legacy_synthetic')"),true);
 const current=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(current.qaSentinel,previous.qaSentinel);
 assert.equal(current.vault.items[0].pw,record.pw);
 assert.equal(Object.hasOwn(current.vault.items[0],'fp'),false);
 assert.equal(current.envs[0].id,previous.envs[0].id);
 assert.ok(current.history.some(x=>x.url===fixture));
 assert.equal(fs.existsSync(path.join(appData,'TimurBrowser')),false,'no new renamed data directory');
 guest.close();
 console.log('PASS same NSIS registration identity; exact installed candidate preserved legacy storage, cookie, history, environment and ciphertext; removed only obsolete fingerprint');
 // Normal system TLS verification must succeed using the fixture-scoped CA.
 guest=await navigate(candidate,secureUrl);
 assert.equal(await candidate.chrome.evaluate("document.querySelector('#siteinfo').title.startsWith('HTTPS')"),true,'local legitimate trusted HTTPS commit');
 await focus(candidate,guest);
 const allow=automate(candidate,'permission-allow',origin+' запрашивает доступ');
 const result=await guest.evaluate('Notification.requestPermission()');
 await allow;
 assert.equal(result,'granted','real native positive permission');
 assert.equal(await guest.evaluate('Notification.permission'),'granted');
 guest.close();
 guest=await navigate(candidate,origin+'/next-document');
 assert.notEqual(await guest.evaluate('Notification.permission'),'granted','permission revoked on real navigation');
 console.log('PASS actual trusted HTTPS native permission grant and navigation revocation');
 // Navigate while an explicit, real native permission request is pending.
 // Only the exact verified modal can be clicked; if Chromium dismisses it,
 // the new document still must not inherit the grant.
 await focus(candidate,guest);
 const markers={ready:path.join(root,'modal-ready'),go:path.join(root,'modal-go')};
 const staleAction=automate(candidate,'permission-allow',origin+' запрашивает доступ','',markers);
 const pending=guest.evaluate('Notification.requestPermission()').catch(()=>null);
 await until(()=>fs.existsSync(markers.ready),'native permission modal visible');
 await guest.call('Page.navigate',{url:origin+'/pending-navigation'});
 await until(()=>guest.evaluate('location.pathname==="/pending-navigation" && document.readyState==="complete"'),'new document while native modal pending');
 fs.writeFileSync(markers.go,'navigation completed');
 await staleAction;await pending;
 assert.notEqual(await guest.evaluate('Notification.permission'),'granted','real stale native callback must not grant new page');
 console.log('PASS actual pending native permission cannot authorize new document');
 const defaultFixture=path.join(process.env.USERPROFILE,'Downloads','fixture.txt');
 assert.equal(fs.existsSync(defaultFixture),false,'preexisting default fixture path; no test permitted');
 const dest=path.join(root,'approved-fixture.txt');
 await download(candidate,guest,'download-save',dest);
 await until(()=>fs.existsSync(dest)&&fs.readFileSync(dest,'utf8')===fixtureBody,'exact synthetic downloaded bytes');
 await download(candidate,guest,'download-cancel');
 // Cancelled second save must not overwrite previously approved content.
 assert.equal(fs.readFileSync(dest,'utf8'),fixtureBody);assert.equal(fs.existsSync(defaultFixture),false,'cancelled save must not create default file');
 console.log('PASS actual native save dialog approved exact local file and cancelled second download');
 guest.close();
 await quit(candidate);
 console.log('PASS installed Windows migration and HTTPS native dialogs');
}
main().catch(e=>{console.error('Installed gate failed:',e.stack||e.message);process.exitCode=1;})
 .finally(()=>{if(child&&!child.killed)child.kill();migration.close();secure.close();});
