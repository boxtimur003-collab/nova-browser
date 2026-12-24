'use strict';
// Node wrapper starts two actual pinned Electron processes on one disposable
// synthetic profile. No product code/import, credentials, or external traffic.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
// Guard executes before mkdir or child launch. A local run is rejected, not a
// fallback. Exact workflow verifies checkout SHA/tree and every fixture hash.
const expected={GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Windows',RUNNER_ARCH:'X64',GITHUB_REPOSITORY:'boxtimur003-collab/nova-browser',GITHUB_REF:'refs/heads/qa/timurbrowser-zoom-isolation-dec24',GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',TIMUR_ZOOM_GUARD:'verified-hosted-zoom-v1'};
assert.equal(process.platform,'win32');
for(const [key,value] of Object.entries(expected))assert.equal(process.env[key],value,'hosted fixture guard '+key);
const sha=process.env.GITHUB_SHA;assert.match(sha||'',/^[0-9a-f]{40}$/);assert.equal(process.env.TIMUR_ZOOM_SOURCE_SHA,sha);
const runnerTemp=fs.realpathSync(process.env.RUNNER_TEMP);assert.ok(path.isAbsolute(runnerTemp)&&fs.lstatSync(runnerTemp).isDirectory());
const root=fs.mkdtempSync(path.join(runnerTemp,'timurbrowser-zoom-gate-'));
const token=crypto.randomBytes(24).toString('hex');
fs.writeFileSync(path.join(root,'fixture-token'),token,{flag:'wx'});
const electron=fs.realpathSync(require('electron')); // local pinned npm package
const expectedElectron=fs.realpathSync(path.join(__dirname,'..','node_modules','electron','dist','electron.exe'));
assert.equal(electron.toLowerCase(),expectedElectron.toLowerCase());
const synthetic={};for(const name of ['appdata','localappdata','home','temp']){synthetic[name]=path.join(root,name);fs.mkdirSync(synthetic[name]);}
const childEnv={...expected,GITHUB_SHA:sha,TIMUR_ZOOM_SOURCE_SHA:sha,RUNNER_TEMP:runnerTemp,
 APPDATA:synthetic.appdata,LOCALAPPDATA:synthetic.localappdata,USERPROFILE:synthetic.home,HOME:synthetic.home,TEMP:synthetic.temp,TMP:synthetic.temp};
for(const key of ['SystemRoot','WINDIR','SystemDrive','ComSpec','PATH','PATHEXT','OS','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS']){
 const actual=Object.keys(process.env).find(k=>k.toLowerCase()===key.toLowerCase());if(actual&&process.env[actual])childEnv[key]=process.env[actual];
}
// Only the allowlist above is inherited: no GitHub tokens, credentials,
// proxy variables, npm/runner credentials, or arbitrary parent environment.
for(const phase of ['isolation','restart']){
 console.log('Native zoom gate phase:',phase);
 const result=spawnSync(electron,[path.join(__dirname,'electron-zoom-isolation-gate.js')],{
  env:{...childEnv,TIMUR_ZOOM_PHASE:phase,TIMUR_ZOOM_FIXTURE_ROOT:root,TIMUR_ZOOM_FIXTURE_TOKEN:token},
  stdio:'inherit',timeout:145000,windowsHide:false
 });
 if(result.error||result.status!==0){console.error('Zoom gate phase failed; stop and discard hosted runner without retry or broad process cleanup:',phase,result.error?.code||result.status);process.exit(1);}
}
console.log('PASS complete isolated zoom capability gate. Synthetic profile only; no product zoom UI.');
