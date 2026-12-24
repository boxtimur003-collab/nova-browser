'use strict';
// QA-only: exact installed Nova -> TimurBrowser migration with synthetic HTTP
// on loopback. No CA, public site, real profile/password, TLS bypass, uploads,
// or persistent modifications outside a disposable GitHub-hosted runner.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const net=require('node:net');
const crypto=require('node:crypto');
const {spawn,execFileSync}=require('node:child_process');
const REPO='boxtimur003-collab/nova-browser';
const REF='refs/heads/qa/timurbrowser-v5-migration-only-dec24';
const codes=new Set(['GUARD','PREFLIGHT','SERVER_LISTEN','LEGACY_INSTALL_START','LEGACY_INSTALL_EXIT','LEGACY_REGISTRY','LEGACY_LAUNCH','LEGACY_LISTENER','LEGACY_CHROME','LEGACY_GUEST','LEGACY_MARKERS','LEGACY_QUIT','LEGACY_PROFILE','CANDIDATE_INSTALL_START','CANDIDATE_INSTALL_EXIT','CANDIDATE_REGISTRY','CANDIDATE_LAUNCH','CANDIDATE_LISTENER','CANDIDATE_CHROME','CANDIDATE_GUEST','CANDIDATE_MARKERS','CANDIDATE_QUIT','COMPLETE']);
let stage='GUARD';
function mark(next){assert.ok(codes.has(next));stage=next;fs.writeSync(1,'MIGRATION_STAGE_'+next+'\n');}
mark('GUARD');
let fatalHandler=null;function fatal(){if(fatalHandler){fatalHandler();return}console.error('FAIL_MIGRATION_STAGE_'+stage);process.exit(1)};process.on('uncaughtException',fatal);process.on('unhandledRejection',fatal);
const fail=()=>{throw Error('migration guard');};
if(process.platform!=='win32'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_OS!=='Windows'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.env.RUNNER_ARCH!=='X64'||process.env.GITHUB_REPOSITORY!==REPO||process.env.GITHUB_REF!==REF||process.env.GITHUB_EVENT_NAME!=='push'||process.env.GITHUB_RUN_ATTEMPT!=='1')fail();
function required(k){const v=process.env[k];if(typeof v!=='string'||!v.trim()||!path.isAbsolute(v))fail();return path.resolve(v);}
const parent=required('RUNNER_TEMP'),appData=required('APPDATA'),workspace=required('GITHUB_WORKSPACE');
const root=required('TIMUR_MIGRATION_ROOT'),legacyArtifact=required('TIMUR_MIGRATION_LEGACY_INSTALLER'),candidateArtifact=required('TIMUR_MIGRATION_CANDIDATE_INSTALLER'),helper=required('TIMUR_MIGRATION_HELPER');
const pathKey=p=>path.resolve(p).toLowerCase();
const under=(p,a)=>pathKey(p).startsWith(pathKey(a)+path.sep);
function lstatMaybe(p){try{return fs.lstatSync(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
function ordinaryDir(p){const s=fs.lstatSync(p);assert.ok(s.isDirectory()&&!s.isSymbolicLink());assert.equal(pathKey(fs.realpathSync.native(p)),pathKey(path.join(fs.realpathSync.native(path.dirname(p)),path.basename(p))));return p;}
function ordinaryFile(p){const s=fs.lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1);assert.equal(pathKey(fs.realpathSync.native(p)),pathKey(path.join(fs.realpathSync.native(path.dirname(p)),path.basename(p))));return p;}
mark('PREFLIGHT');
const oldDir=path.join(parent,'tb-legacy'),newDir=path.join(workspace,'desktop','dist');
const LEGACY_SHA='07e368fbde1ca8297072169db1fdda0a9d42c852773883618404310481261c4f',LEGACY_BYTES=81936291;
const candidateSha='0afbeeabd8790282203bdd8b022ed848e99a3f6e1c2ecb92fdac88861ca35f64',CANDIDATE_BYTES=121978924;assert.equal(process.env.TIMUR_MIGRATION_CANDIDATE_SHA256,candidateSha);
function verifyHash(file,expected,size){ordinaryFile(file);const fd=fs.openSync(file,'r');try{const st=fs.fstatSync(fd),length=st.size;assert.ok(length>0&&length<256*1024*1024&&(!size||length===size));const hash=crypto.createHash('sha256'),buf=Buffer.alloc(1024*1024);let n=0;while(n<length){const got=fs.readSync(fd,buf,0,Math.min(buf.length,length-n),null);assert.ok(got>0);hash.update(buf.subarray(0,got));n+=got;}assert.equal(fs.fstatSync(fd).size,length);assert.equal(hash.digest('hex'),expected);}finally{fs.closeSync(fd)}}
assert.ok(under(root,parent)&&path.dirname(root).toLowerCase()===parent.toLowerCase()&&/^tb-migration-[a-f0-9]{32}$/i.test(path.basename(root)));
assert.ok(under(legacyArtifact,oldDir)&&path.basename(legacyArtifact)==='Nova-Setup-0.1.0.exe');
assert.ok(under(candidateArtifact,newDir)&&path.basename(candidateArtifact)==='TimurBrowser-Setup-0.1.0.exe');
assert.ok(pathKey(path.dirname(helper))===pathKey(parent)&&path.basename(helper)==='TimurBrowserMigrationOwned.exe');ordinaryFile(helper);
assert.equal(ordinaryDir(parent),parent);assert.equal(ordinaryDir(appData),appData);
assert.ok(under(fs.realpathSync.native(ordinaryFile(legacyArtifact)),fs.realpathSync.native(ordinaryDir(oldDir))));
assert.ok(under(fs.realpathSync.native(ordinaryFile(candidateArtifact)),fs.realpathSync.native(ordinaryDir(newDir))));
const names=['Nova','nova-browser','TimurBrowser'];
for(const n of names)assert.equal(lstatMaybe(path.join(appData,n)),null,'no preexisting profile may be used');
verifyHash(legacyArtifact,LEGACY_SHA,LEGACY_BYTES);verifyHash(candidateArtifact,candidateSha,CANDIDATE_BYTES);console.log('MIGRATION_INSTALLERS_HASH_VERIFIED');
assert.equal(lstatMaybe(root),null);fs.mkdirSync(root);ordinaryDir(root);
const target=path.join(root,'installed');
const childEnv={};for(const k of ['SystemRoot','WINDIR','PATH','PATHEXT','COMSPEC','TEMP','TMP','APPDATA','LOCALAPPDATA','USERPROFILE','USERNAME','USERDOMAIN','HOMEDRIVE','HOMEPATH','PROGRAMDATA','ProgramFiles','ProgramFiles(x86)','CommonProgramFiles','CommonProgramFiles(x86)','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE'])if(process.env[k])childEnv[k]=process.env[k];
childEnv.NO_PROXY='127.0.0.1,localhost';childEnv.NODE_USE_ENV_PROXY='0';
function pwsh(code,more={}){return execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',code],{encoding:'utf8',windowsHide:true,env:{...childEnv,...more},timeout:6000,maxBuffer:16384}).trim();}
const regRoots=`$roots=@('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall')`;
function preflightRegistry(){const code=regRoots+`; $hits=@(foreach($r in $roots){if(Test-Path $r){Get-ChildItem $r -ErrorAction Stop|ForEach-Object{$x=Get-ItemProperty $_.PSPath -ErrorAction Stop;if($x.DisplayName -match '^(Nova|TimurBrowser)( 0\\.1\\.0)?$'){'hit'}}}}); $hits.Count`;assert.equal(Number(pwsh(code)),0,'no preexisting registration');}
function registered(){const code=regRoots+`; $d=$env:TB_INSTALL_DIR; $hits=@(foreach($r in $roots){if(Test-Path $r){Get-ChildItem $r -ErrorAction Stop|ForEach-Object{$x=Get-ItemProperty $_.PSPath -ErrorAction Stop;$loc=$x.InstallLocation;if(-not $loc -and $x.UninstallString){$m=[regex]::Match($x.UninstallString,'^"([^"]+)"');if($m.Success){$loc=Split-Path -Parent $m.Groups[1].Value}};if($loc -and $loc.TrimEnd('\\') -eq $d.TrimEnd('\\')){[pscustomobject]@{key=$_.PSChildName;name=$x.DisplayName}}}}}); ConvertTo-Json -InputObject $hits -Compress`;const a=JSON.parse(pwsh(code,{TB_INSTALL_DIR:target}));assert.ok(Array.isArray(a)&&a.length===1&&typeof a[0].key==='string');return a[0];}
// Limit all waits; fixed native helper establishes non-inherited kill-on-close
// Job Object before any installer/browser code runs, and proves no owned descendants remain.
let owned=null;const sockets=new Set();let server;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function bounded(p,ms){return new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('bounded timeout')),ms);p.then(v=>{clearTimeout(t);resolve(v)},e=>{clearTimeout(t);reject(e)});});}
async function until(fn,ms=12000){const limit=Date.now()+ms;while(Date.now()<limit){const v=await bounded(Promise.resolve().then(fn),Math.min(6500,Math.max(1,limit-Date.now())));if(v)return v;await sleep(100);}throw Error('deadline');}
const helperEnv={...childEnv};for(const k of ['GITHUB_ACTIONS','RUNNER_OS','RUNNER_ARCH','RUNNER_ENVIRONMENT','GITHUB_REPOSITORY','GITHUB_REF','GITHUB_EVENT_NAME','GITHUB_RUN_ATTEMPT','RUNNER_TEMP','GITHUB_WORKSPACE','TIMUR_MIGRATION_ROOT','TIMUR_MIGRATION_LEGACY_INSTALLER','TIMUR_MIGRATION_CANDIDATE_INSTALLER','TIMUR_MIGRATION_CANDIDATE_SHA256'])helperEnv[k]=process.env[k];
async function spawnOwned(phase,port){assert.equal(owned,null);ordinaryFile(helper);const args=port?[phase,String(port)]:[phase];const child=spawn(helper,args,{env:helperEnv,stdio:['ignore','pipe','ignore'],windowsHide:true});
 let proof='',resolvePid;const pidReady=new Promise(r=>resolvePid=r);const completion=new Promise(resolve=>{child.once('error',()=>resolve({error:true}));child.once('close',(code,signal)=>resolve({code,signal}));});
 const o={child,completion,pid:null,proof:()=>proof};owned=o;
 child.stdout.on('data',d=>{proof+=d.toString('utf8');if(proof.length>256){child.kill();return;}const m=proof.match(/^OWNED_PID=(\d+)\r?\n/);if(m&&!o.pid){o.pid=Number(m[1]);resolvePid(o.pid);}});
 const pid=await bounded(Promise.race([pidReady,completion.then(()=>{throw Error('helper terminated before owned PID')} )]),6000);assert.ok(Number.isInteger(pid)&&pid>0);return o;}
async function waitOwned(o,ms){const result=await bounded(o.completion,ms);assert.equal(o,owned);assert.equal(result.error,undefined);assert.equal(result.signal,null);assert.equal(result.code,0);assert.match(o.proof(),/^OWNED_PID=\d+\r?\nOWNED_TREE_CLEAN\r?\n$/);owned=null;}
function cleanupOwned(){if(!owned)return true;const {child}=owned;try{if(child.exitCode===null&&child.signalCode===null)child.kill();}catch{}return false; /* forced or uncertain is never proof */}
async function install(prefix){mark(prefix+'_INSTALL_START');if(prefix==='LEGACY')verifyHash(legacyArtifact,LEGACY_SHA,LEGACY_BYTES);else verifyHash(candidateArtifact,candidateSha,CANDIDATE_BYTES);const c=await spawnOwned(prefix==='LEGACY'?'legacy-install':'candidate-install');await waitOwned(c,102000);mark(prefix+'_INSTALL_EXIT');ordinaryDir(target);}
function listen(s){return bounded(new Promise((resolve,reject)=>{s.once('error',reject);s.listen({host:'127.0.0.1',port:0,exclusive:true},()=>resolve(s.address().port));}),5000);}
async function unusedPort(){const s=net.createServer();const p=await listen(s);await bounded(new Promise((r,j)=>s.close(e=>e?j(e):r())),5000);return p;}
async function verifyListener(o,port){const code=`$a=@(Get-NetTCPConnection -State Listen -LocalPort ([int]$env:TB_GATE_PORT) -ErrorAction SilentlyContinue | Select-Object LocalAddress,LocalPort,OwningProcess); ConvertTo-Json -InputObject $a -Compress`;
 await until(()=>{assert.equal(o.child.exitCode,null);const items=JSON.parse(pwsh(code,{TB_GATE_PORT:String(port)}));assert.ok(Array.isArray(items));if(!items.length)return false;assert.ok(items.every(x=>Number(x.OwningProcess)===o.pid&&Number(x.LocalPort)===port&&['127.0.0.1','::1'].includes(x.LocalAddress)));return true;},18000);}
class Cdp{
 constructor(ws){this.ws=ws;this.seq=0;this.pending=new Map();sockets.add(this);ws.addEventListener('message',e=>{let m;try{m=JSON.parse(e.data)}catch{return}const p=this.pending.get(m.id);if(!p)return;this.pending.delete(m.id);if(m.error)p.reject(Error('CDP failure'));else p.resolve(m.result);});ws.addEventListener('close',()=>{sockets.delete(this);for(const p of this.pending.values())p.reject(Error('target closed'));this.pending.clear();});}
 static async connect(raw,port){const u=new URL(raw);assert.ok(u.protocol==='ws:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&Number(u.port)===port&&!u.username&&!u.password);const ws=new WebSocket(raw);try{await bounded(new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});}),5000);return new Cdp(ws);}catch(e){ws.close();throw e;}}
 call(method,params={}){return new Promise((resolve,reject)=>{const id=++this.seq;const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('CDP deadline'));},7000);this.pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}});try{this.ws.send(JSON.stringify({id,method,params}))}catch(e){clearTimeout(timer);this.pending.delete(id);reject(e)}});}
 async eval(expression){const x=await this.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(x.exceptionDetails)throw Error('synthetic evaluate failure');return x.result?.value;}
 close(){this.ws.close();}
}
async function launch(exe,prefix){mark(prefix+'_LAUNCH');const port=await unusedPort();ordinaryFile(exe);const o=await spawnOwned(prefix==='LEGACY'?'legacy-browser':'candidate-browser',port);await verifyListener(o,port);mark(prefix+'_LISTENER');
 const addr='http://127.0.0.1:'+port;const list=()=>fetch(addr+'/json/list',{signal:AbortSignal.timeout(2500),redirect:'error'}).then(r=>{assert.equal(r.status,200);return r.json()});
 const chrome=await until(async()=>{try{const t=await list();return t.find(x=>typeof x.url==='string'&&x.url.startsWith('file:')&&x.url.endsWith('/renderer/index.html')&&x.webSocketDebuggerUrl)}catch{return false}});
 const c=await Cdp.connect(chrome.webSocketDebuggerUrl,port);await until(()=>c.eval("!!document.querySelector('#tabs .tab.active')"));mark(prefix+'_CHROME');return {o,port,list,chrome:c};}
async function navigate(b,url,prefix){await b.chrome.eval(`{const a=document.querySelector('#addr');a.focus();a.value=${JSON.stringify(url)};a.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}`);
 const t=await until(async()=>(await b.list()).find(x=>x.url===url&&x.webSocketDebuggerUrl));const g=await Cdp.connect(t.webSocketDebuggerUrl,b.port);await until(()=>g.eval('document.readyState==="complete"'));mark(prefix+'_GUEST');return g;}
async function quit(b,prefix){try{await b.chrome.eval('window.close();true')}catch{/* expected only if target closes; clean process exit is mandatory */}b.chrome.close();await waitOwned(b.o,25000);mark(prefix+'_QUIT');}
function metadata(file){ordinaryFile(file);const st=fs.statSync(file);assert.ok(st.size>0&&st.size<1024*1024);return JSON.parse(fs.readFileSync(file,'utf8'));}
async function main(){preflightRegistry();server=http.createServer((req,res)=>{if(req.url!=='/migration'){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end('<!doctype html><meta charset="utf-8"><title>Synthetic migration</title><h1>Local synthetic migration only</h1>');});server.requestTimeout=3000;server.headersTimeout=3000;const port=await listen(server);const fixture='http://127.0.0.1:'+port+'/migration';mark('SERVER_LISTEN');
 await install('LEGACY');const oldReg=registered();assert.match(oldReg.name,/^Nova(?: 0\.1\.0)?$/);mark('LEGACY_REGISTRY');
 let old=await launch(path.join(target,'Nova.exe'),'LEGACY'),g=await navigate(old,fixture,'LEGACY');await g.eval("localStorage.setItem('qa-migration-marker','legacy-synthetic');document.cookie='qa_migration=legacy_synthetic; Max-Age=3600; path=/';true");assert.equal(await g.eval("localStorage.getItem('qa-migration-marker')"),'legacy-synthetic');assert.equal(await g.eval("document.cookie.includes('qa_migration=legacy_synthetic')"),true);mark('LEGACY_MARKERS');g.close();await quit(old,'LEGACY');
 const roots=['Nova','nova-browser'].map(n=>path.join(appData,n)).filter(p=>lstatMaybe(p));assert.equal(roots.length,1);const legacy=ordinaryDir(roots[0]),file=path.join(legacy,'nova-data.json');const before=metadata(file);assert.ok(Array.isArray(before.history)&&before.history.some(x=>x.url===fixture)&&Array.isArray(before.vault.items));
 const record={id:'synthetic-record',origin:'https://synthetic.invalid',username:'synthetic',pw:'not-real-encrypted-fixture',fp:'obsolete-test-verifier',ts:1,env:null};before.vault.items=[record];before.envs=[{id:'aabbccddeeff',name:'QA environment',color:'#7c5cff',created:1,last:1}];before.qaSentinel='preserve-synthetic-record';ordinaryFile(file);fs.writeFileSync(file,JSON.stringify(before));mark('LEGACY_PROFILE');
 await install('CANDIDATE');const newReg=registered();assert.equal(newReg.key,oldReg.key);assert.match(newReg.name,/^TimurBrowser(?: 0\.1\.0)?$/);mark('CANDIDATE_REGISTRY');
 const candidate=await launch(path.join(target,'TimurBrowser.exe'),'CANDIDATE');g=await navigate(candidate,fixture,'CANDIDATE');assert.equal(await g.eval("localStorage.getItem('qa-migration-marker')"),'legacy-synthetic');assert.equal(await g.eval("document.cookie.includes('qa_migration=legacy_synthetic')"),true);const current=metadata(file);assert.equal(current.qaSentinel,before.qaSentinel);assert.equal(current.vault.salt,before.vault.salt);assert.equal(current.vault.items[0].pw,record.pw);assert.equal(Object.hasOwn(current.vault.items[0],'fp'),false);assert.equal(current.envs[0].id,before.envs[0].id);assert.ok(current.history.some(x=>x.url===fixture));assert.equal(lstatMaybe(path.join(appData,'TimurBrowser')),null);assert.equal(['Nova','nova-browser'].filter(n=>lstatMaybe(path.join(appData,n))).length,1);mark('CANDIDATE_MARKERS');g.close();await quit(candidate,'CANDIDATE');mark('COMPLETE');}
let completed=false;function finish(ok){if(completed)return;completed=true;clearTimeout(watchdog);for(const c of [...sockets])try{c.close()}catch{};if(server){server.closeAllConnections();server.close();}const cleanup=cleanupOwned();console.log(cleanup?'MIGRATION_OWNED_CHILDREN_CLOSED':'MIGRATION_CLEANUP_UNVERIFIED_DISCARD_RUNNER');if(ok&&cleanup&&stage==='COMPLETE'){console.log('PASS_MIGRATION_ONLY');process.exit(0);}console.error('FAIL_MIGRATION_STAGE_'+stage);process.exit(1);}
const watchdog=setTimeout(()=>finish(false),360000);fatalHandler=()=>finish(false);
main().then(()=>finish(true),()=>finish(false));
