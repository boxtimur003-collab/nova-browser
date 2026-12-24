'use strict';
// Actual Electron startup QA, disposable GitHub-hosted Windows only. All
// profile paths and data are created under a new synthetic RUNNER_TEMP child.
// This measures app-controlled startup, not Electron's pre-JS initialization.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {app,BrowserWindow,dialog,ipcMain}=require('electron');
const cases=['fresh','default','legacy-nova','both','junction-default','junction-legacy','dangling-legacy','junction-default-with-legacy'];
const name=process.env.TIMUR_ROOT_GATE_CASE||'';
let stage='GUARD',done=false,watchdog;
const originalExit=app.exit.bind(app);
function output(line){try{fs.writeSync(1,line+'\n')}catch{console.log(line)}}
function mark(s){stage=s;output('ROOT_GATE_STAGE_'+s);}
function finish(ok){if(done)return;done=true;clearTimeout(watchdog);output(ok?'PASS_ROOT_GATE_'+name:'FAIL_ROOT_GATE_STAGE_'+stage);originalExit(ok?0:1);}
process.on('uncaughtException',()=>finish(false));process.on('unhandledRejection',()=>finish(false));
mark('GUARD');
assert.ok(cases.includes(name));
assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');assert.equal(process.env.RUNNER_OS,'Windows');assert.equal(process.env.RUNNER_ARCH,'X64');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GITHUB_REPOSITORY,'boxtimur003-collab/nova-browser');assert.equal(process.env.GITHUB_REF,'refs/heads/qa/timurbrowser-v5-root-gate-dec24');assert.equal(process.env.GITHUB_EVENT_NAME,'push');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');assert.equal(app.commandLine.hasSwitch('no-sandbox'),false);
const temp=path.resolve(process.env.RUNNER_TEMP||'');const tempStat=fs.lstatSync(temp);
assert.ok(path.isAbsolute(process.env.RUNNER_TEMP||'')&&tempStat.isDirectory()&&!tempStat.isSymbolicLink());
const root=fs.mkdtempSync(path.join(temp,'timurbrowser-root-gate-'));
assert.equal(path.dirname(root).toLowerCase(),temp.toLowerCase());assert.equal(fs.realpathSync.native(root).toLowerCase(),path.join(fs.realpathSync.native(temp),path.basename(root)).toLowerCase());
const defaultDir=path.join(root,'nova-browser'),oldDir=path.join(root,'Nova');
const rejected=name.startsWith('junction')||name.startsWith('dangling');
function exists(p){try{fs.lstatSync(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
function makeProfile(dir){fs.mkdirSync(dir);const marker='synthetic metadata only';fs.writeFileSync(path.join(dir,'sentinel.txt'),marker);const data={history:[{url:'https://synthetic.invalid/retained',title:'Synthetic only',ts:1}],envs:[{id:'aabbccddeeff',name:'Synthetic Ultra',color:'#7c5cff',created:1,last:1}],envSeq:1,pin:null,vault:{salt:null,items:[{id:'synthetic-record',origin:'https://synthetic.invalid',username:'synthetic',pw:'not-real-ciphertext',fp:'obsolete-test',ts:1,env:null}]},qaSentinel:'synthetic metadata marker'};fs.writeFileSync(path.join(dir,'nova-data.json'),JSON.stringify(data));return data;}
let target=null,retained=null,ignoredBefore=null,selected=null,selectedBefore=null;
if(name==='fresh')selected=defaultDir;
else if(name==='default'||name==='both'){selected=defaultDir;selectedBefore=makeProfile(defaultDir);if(name==='both'){makeProfile(oldDir);ignoredBefore=fs.readFileSync(path.join(oldDir,'nova-data.json'));}}
else if(name==='legacy-nova'){selected=oldDir;selectedBefore=makeProfile(oldDir);}
else {
 target=path.join(root,'unrelated-synthetic-target');fs.mkdirSync(target);fs.writeFileSync(path.join(target,'sentinel.txt'),'target must stay untouched');retained=target;
 const link=(name==='junction-legacy'||name==='dangling-legacy')?oldDir:defaultDir;
 fs.symlinkSync(target,link,'junction');
 if(name==='dangling-legacy'){retained=path.join(root,'retained-target');fs.renameSync(target,retained);assert.equal(fs.existsSync(link),false);assert.equal(fs.lstatSync(link).isSymbolicLink(),true);}
 if(name==='junction-default-with-legacy'){makeProfile(oldDir);ignoredBefore=fs.readFileSync(path.join(oldDir,'nova-data.json'));}
}
mark('SYNTHETIC_READY');
app.setPath('appData',root);
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
const setPath=app.setPath.bind(app),lock=app.requestSingleInstanceLock.bind(app),handle=ipcMain.handle.bind(ipcMain);
let setterCalls=0,lockCalls=0,handlerCalls=0,genericError=false;
// Trap before any unsafe app-controlled setter/lock/runtime operation in a
// rejected case. In accepted cases allow actual operations only on synthetic path.
app.setPath=(key,value)=>{if(key==='userData'){setterCalls++;assert.equal(rejected,false);assert.equal(path.resolve(value).toLowerCase(),path.resolve(selected).toLowerCase());}return setPath(key,value);};
app.requestSingleInstanceLock=()=>{lockCalls++;assert.equal(rejected,false);return lock();};
ipcMain.handle=(channel,fn)=>{handlerCalls++;assert.equal(rejected,false);return handle(channel,fn);};
dialog.showErrorBox=(title,message)=>{genericError=title==='TimurBrowser'&&typeof message==='string'&&!message.includes(root)&&(!target||!message.includes(target));};
watchdog=setTimeout(()=>finish(false),25000);
app.exit=code=>{
 if(!rejected){finish(false);return;}
 try{
  assert.equal(code,1);assert.equal(setterCalls,0);assert.equal(lockCalls,0);assert.equal(handlerCalls,0);assert.equal(genericError,true);assert.equal(BrowserWindow.getAllWindows().length,0);
  assert.deepEqual(fs.readdirSync(retained),['sentinel.txt']);assert.equal(fs.readFileSync(path.join(retained,'sentinel.txt'),'utf8'),'target must stay untouched');
  const link=(name==='junction-legacy'||name==='dangling-legacy')?oldDir:defaultDir;assert.equal(fs.lstatSync(link).isSymbolicLink(),true);
  if(name==='junction-legacy'||name==='dangling-legacy')assert.equal(exists(defaultDir),false);
  else if(name==='junction-default')assert.equal(exists(oldDir),false);
  else {assert.deepEqual(fs.readFileSync(path.join(oldDir,'nova-data.json')),ignoredBefore);assert.deepEqual(fs.readdirSync(oldDir).sort(),['nova-data.json','sentinel.txt']);}
  assert.equal(exists(path.join(root,'TimurBrowser')),false);mark('REJECTED_BEFORE_SETTER_LOCK_RUNTIME');finish(true);
 }catch{finish(false);}
};
mark('REQUIRE_EXACT_PRODUCT');require('../../main.js');
if(!rejected){
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 app.whenReady().then(async()=>{
  const limit=Date.now()+14000;let win,ready=false;
  while(Date.now()<limit){win=BrowserWindow.getAllWindows()[0];if(win&&!win.isDestroyed()){try{ready=await win.webContents.executeJavaScript("!!document.querySelector('#tabs .tab.active')",true);}catch{}if(ready)break;}await sleep(100);}
  assert.ok(ready&&win);assert.equal(genericError,false);assert.equal(setterCalls,1);assert.equal(lockCalls,1);assert.ok(handlerCalls>0);
  assert.equal(path.resolve(app.getPath('userData')).toLowerCase(),path.resolve(selected).toLowerCase());const st=fs.lstatSync(selected);assert.ok(st.isDirectory()&&!st.isSymbolicLink());
  if(name==='legacy-nova')assert.equal(exists(defaultDir),false);if(name==='fresh'||name==='default')assert.equal(exists(oldDir),false);assert.equal(exists(path.join(root,'TimurBrowser')),false);
  if(selectedBefore){const after=JSON.parse(fs.readFileSync(path.join(selected,'nova-data.json'),'utf8'));assert.equal(after.qaSentinel,selectedBefore.qaSentinel);assert.deepEqual(after.history,selectedBefore.history);assert.deepEqual(after.envs,selectedBefore.envs);assert.equal(after.vault.items[0].pw,selectedBefore.vault.items[0].pw);assert.equal(Object.hasOwn(after.vault.items[0],'fp'),false);assert.equal(fs.readFileSync(path.join(selected,'sentinel.txt'),'utf8'),'synthetic metadata only');}
  if(name==='both'){assert.deepEqual(fs.readFileSync(path.join(oldDir,'nova-data.json')),ignoredBefore);assert.deepEqual(fs.readdirSync(oldDir).sort(),['nova-data.json','sentinel.txt']);}
  mark('ACTUAL_SELECTED_PROFILE_AND_CHROME');finish(true);
 }).catch(()=>finish(false));
}
