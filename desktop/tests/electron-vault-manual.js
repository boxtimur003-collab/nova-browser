'use strict';
// Future guarded Windows native proof only. No local execution, real profiles,
// external URLs, user accounts, clipboard or guest credential injection.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {app,BrowserWindow,webContents,safeStorage}=require('electron');
let stage='GUARD',done=false,watchdog;
function output(line){try{fs.writeSync(1,line+'\n')}catch{console.log(line)}}
function mark(next){stage=next;output('VAULT_MANUAL_STAGE_'+next);}
function finish(code){if(done)return;done=true;clearTimeout(watchdog);output(code===0?'VAULT_MANUAL_NATIVE_PASS':'VAULT_MANUAL_FAIL_STAGE_'+stage);app.exit(code);}
mark('GUARD');process.on('uncaughtException',()=>finish(1));process.on('unhandledRejection',()=>finish(1));
const guard={GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Windows',RUNNER_ARCH:'X64',GITHUB_REPOSITORY:'boxtimur003-collab/nova-browser',GITHUB_REF:'refs/heads/qa/timurbrowser-visual-vault-native-dec24',GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',TIMUR_VAULT_MANUAL_GUARD:'verified-hosted-vault-manual-v1'};
assert.equal(process.platform,'win32');assert.equal(process.versions.electron,'45.8.2');
for(const [key,value] of Object.entries(guard))assert.equal(process.env[key],value,'hosted fixture guard '+key);
assert.match(process.env.GITHUB_SHA||'',/^[0-9a-f]{40}$/);assert.equal(process.env.TIMUR_VAULT_MANUAL_SOURCE_SHA,process.env.GITHUB_SHA);
assert.ok(path.isAbsolute(process.env.RUNNER_TEMP||''));
const parent=path.resolve(process.env.RUNNER_TEMP),parentStat=fs.lstatSync(parent);
assert.ok(parentStat.isDirectory()&&!parentStat.isSymbolicLink());
const qaRoot=fs.mkdtempSync(path.join(parent,'timurbrowser-vault-manual-'));
assert.equal(path.dirname(qaRoot).toLowerCase(),parent.toLowerCase());
assert.equal(fs.realpathSync.native(qaRoot).toLowerCase(),path.join(fs.realpathSync.native(parent),path.basename(qaRoot)).toLowerCase());
mark('SYNTHETIC_ROOT');
app.setPath('appData',qaRoot);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
assert.equal(app.commandLine.hasSwitch('no-sandbox'),false);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=14000){
 const end=Date.now()+timeout;let last;
 while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await sleep(100);}
 throw Error('Timed out: '+label+(last?': '+last.message:''));
}
watchdog=setTimeout(()=>finish(1),120000);
async function run(){
 mark('FOCUS');
 const win=await until(()=>BrowserWindow.getAllWindows()[0],'main window');win.show();win.focus();
 await until(()=>win.isVisible()&&win.isFocused(),'visible focused window');
 const profile=path.resolve(app.getPath('userData'));assert.ok(profile.toLowerCase().startsWith(path.resolve(qaRoot).toLowerCase()+path.sep));
 assert.equal(safeStorage.isEncryptionAvailable(),true,'actual Windows OS protected storage');
 const file=path.join(profile,'nova-data.json');const chrome=win.webContents,ui=src=>chrome.executeJavaScript(src,true);
 await until(()=>ui("!!document.querySelector('.tab.active')"),'chrome');
 const guestId=await until(()=>ui("document.querySelector('webview.active')?.getWebContentsId()"),'guest');
 const guest=webContents.fromId(guestId);assert.ok(guest);
 await until(()=>!guest.isLoading(),'local start guest');
 assert.equal(await guest.executeJavaScript("typeof window.nova==='undefined' && typeof require==='undefined'"),true);
 async function button(label,scope='body'){
  await ui(`{const b=[...document.querySelectorAll(${JSON.stringify(scope+' button')})].find(x=>x.textContent.trim()===${JSON.stringify(label)});if(!b)throw Error('button absent');b.click()}`);
 }
 async function waitText(needle,selector='body'){
  await until(()=>ui(`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(needle)})`),'expected UI state');
 }
 async function fill(index,value){
  await ui(`{const i=document.querySelectorAll('.modal input')[${index}];if(!i)throw Error('field absent');i.value=${JSON.stringify(value)};i.dispatchEvent(new Event('input',{bubbles:true}));}`);
 }
 async function openVault(){
  await ui("document.querySelector('#mainmenu').click()");await button('Сохранённые пароли','.menu');
 }
 // Wait for the same synthetic mutation to be reflected by the actual vault
 // UI, not just its disk write. Prior list node is retained only until the
 // confirmed UI rerender, then released. No passwords in the observer.
 async function markPriorList(){assert.equal(await ui("!!(window.__qaVaultPriorList=document.querySelector('#vb'))"),true);}
 async function waitRows(hosts,replaced=false){
  const wanted=hosts.map(x=>'Редактировать пароль для '+x);
  await until(()=>ui(`(()=>{
   const list=document.querySelector('#vb');if(!list||document.querySelector('#panel').hidden||document.querySelector('.modal')||!list.querySelector('.vault-toolbar'))return false;
   if(${replaced}&&list===window.__qaVaultPriorList)return false;
   const rows=[...list.querySelectorAll('.row')];if(rows.length!==${wanted.length})return false;
   const labels=rows.map(r=>r.querySelector('button[aria-label^="Редактировать пароль для "]')?.getAttribute('aria-label'));
   return ${JSON.stringify(wanted)}.every(x=>labels.includes(x));
  })()`),'vault UI rerender matches synthetic rows');
  if(replaced)await ui('delete window.__qaVaultPriorList');
 }
 async function revealFixture(){
  await ui(`document.querySelector('[aria-label="Редактировать пароль для fixture.test"]').closest('.row').querySelector('.actions .btn').click()`);
 }
 async function unlock(){
  await openVault();await waitText('Разблокировать','#panel');await button('Разблокировать','#panel');await fill(0,'fixture-pin-only');await button('Разблокировать','.modal');await waitText('Добавить пароль','#panel');
 }
 function data(){
  const stats=fs.lstatSync(file);assert.ok(stats.isFile()&&!stats.isSymbolicLink()&&stats.nlink===1);
  return {raw:fs.readFileSync(file,'utf8'),parsed:JSON.parse(fs.readFileSync(file,'utf8'))};
 }
 const first='SYNTHETIC_DPAPI_ONLY_1',second='SYNTHETIC_DPAPI_ONLY_2',changed='SYNTHETIC_DPAPI_REPLACEMENT';
 mark('PIN');
 await openVault();await waitText('Создать PIN','#panel');await button('Создать PIN','#panel');await fill(0,'fixture-pin-only');await fill(1,'fixture-pin-only');await button('Создать','.modal');await waitText('Добавить пароль','#panel');
 async function entry(origin,user,password,edit=false,confirm=true){
  if(edit)await ui("document.querySelector('[aria-label=\"Редактировать пароль для fixture.test\"]').click()");
  else await button('Добавить пароль','#panel');
  if(edit)assert.equal(await ui("document.querySelector('.modal input[type=password]').value"),'');
  await fill(0,origin);await fill(1,user);await fill(2,password);await button('Продолжить','.modal');
  await waitText(edit?'Заменить запись?':'Добавить запись?','.modal');
  assert.equal(await ui("document.activeElement.textContent"),'Отмена');
  assert.equal(await ui(`document.querySelector('.modal').textContent.includes(${JSON.stringify(password)})`),false);
  if(confirm)await markPriorList();await button(confirm?(edit?'Заменить':'Добавить'):'Отмена','.modal');
 }
 mark('ADD');
 await entry('HTTPS://FIXTURE.TEST:443/','account',first,false,false);
 await waitRows([]);assert.equal(data().parsed.vault.items.length,0);
 await entry('HTTPS://FIXTURE.TEST:443/','account',first);
 await until(()=>data().parsed.vault.items.length===1,'first encrypted record');await waitRows(['fixture.test'],true);
 let one=data();assert.equal(one.parsed.vault.items[0].origin,'https://fixture.test');assert.ok(!one.raw.includes(first));assert.ok(safeStorage.decryptString(Buffer.from(one.parsed.vault.items[0].pw,'base64'))===first,'first OS cipher roundtrip');
 await entry('https://second.test','other',second);await until(()=>data().parsed.vault.items.length===2,'second encrypted record');await waitRows(['fixture.test','second.test'],true);
 let two=data();const stable=JSON.stringify(two.parsed.vault.items[1]);assert.ok(!two.raw.includes(first)&&!two.raw.includes(second));assert.ok(safeStorage.decryptString(Buffer.from(two.parsed.vault.items[1].pw,'base64'))===second,'second OS cipher roundtrip');
 mark('REPLACE');
 await entry('https://fixture.test','account',changed,true);
 await until(()=>{const x=data().parsed.vault.items[0];return safeStorage.decryptString(Buffer.from(x.pw,'base64'))===changed;},'replacement encrypted');await waitRows(['fixture.test','second.test'],true);
 const after=data();assert.equal(after.parsed.vault.items[0].id,one.parsed.vault.items[0].id);assert.equal(JSON.stringify(after.parsed.vault.items[1]),stable);
 assert.ok(!after.raw.includes(changed)&&!after.raw.includes(first)&&!after.raw.includes(second));
 mark('REVEAL');
 await revealFixture();
 await waitText(changed,'.modal');
 await until(()=>ui("!document.querySelector('.modal')"),'15 second reveal expiry',18000);
 assert.equal(await ui(`document.body.textContent.includes(${JSON.stringify(changed)})`),false);
 mark('MINIMIZE');
 await revealFixture();await waitText(changed,'.modal');
 win.minimize();await until(()=>win.isMinimized(),'actual minimize');await until(()=>ui("!document.querySelector('.modal')&&document.querySelector('#panel').hidden"),'secret cleared on minimize');
 win.restore();win.focus();await until(()=>win.isFocused()&&win.isVisible(),'restored focused window');
 await unlock();await waitRows(['fixture.test','second.test']);
 mark('REMOVE');
 await ui("document.querySelector('[aria-label=\"Удалить пароль для fixture.test\"]').click()");await waitText('Удалить пароль?','.modal');await button('Отмена','.modal');await waitRows(['fixture.test','second.test']);assert.equal(data().parsed.vault.items.length,2);
 await ui("document.querySelector('[aria-label=\"Удалить пароль для fixture.test\"]').click()");await waitText('Удалить пароль?','.modal');await markPriorList();await button('Удалить','.modal');
 await until(()=>data().parsed.vault.items.length===1,'confirmed removal');await waitRows(['second.test'],true);assert.equal(JSON.stringify(data().parsed.vault.items[0]),stable);
 mark('COMPLETE');
 finish(0);
}
require('../main.js');
app.whenReady().then(run).catch(()=>finish(1));
