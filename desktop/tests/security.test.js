'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const p=require('../security');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
test('canonical web navigation rejects privileged schemes and embedded credentials',()=>{
 for(const url of ['https://example.test/a','http://127.0.0.1:8000/test'])assert.ok(p.webUrl(url));
 for(const url of ['file:///C:/Users/data','javascript:alert(1)','data:text/html,error','mailto:x@y.test','https://u:p@example.test/','https://example.test/\n','https://example.test/\u202e','https://','https://x.test/'+'a'.repeat(8192)])assert.equal(p.webUrl(url),null,url.slice(0,40));
 const start='file:///opt/Nova/renderer/start.html';
 assert.equal(p.exactLocalPage(start+'?mode=incognito',start),true);
 assert.equal(p.exactLocalPage(start+'-evil',start),false);
 assert.equal(p.exactLocalPage('file:///opt/Nova/renderer/index.html',start),false);
});
test('partition cannot be reclassified by renderer MPSC',()=>{
 for(const [partition,mode] of [['persist:nova-main','normal'],['nova-incog-123456abcdef','incognito'],['persist:ultra-deadbeef1234','ultra']])assert.equal(p.partitionMode(partition),mode);
 for(const partition of ['persist:nova-incog-123456abcdef','nova-incog-x','persist:ultra-../evil','persist:ultra-123','normal',null])assert.equal(p.partitionMode(partition),null);
});
test('chrome IPC requires exact main frame and content object',()=>{
 const url='file:///opt/nova/renderer/index.html',frame={url},chrome={mainFrame:frame};
 assert.ok(p.trustedChrome(chrome,frame,chrome,url));
 assert.equal(p.trustedChrome(chrome,{url},chrome,url),false);
 assert.equal(p.trustedChrome({},frame,chrome,url),false);
 assert.equal(p.trustedChrome(chrome,frame,chrome,url+'?x'),false);
});
test('conservative host comparison prevents co.uk suffix bug',()=>{
 assert.equal(p.sameHost('https://alpha.co.uk/a','https://beta.co.uk/b'),false);
 assert.equal(p.sameHost('https://a.ex.test/a','https://ex.test/b'),false);
 assert.equal(p.sameHost('https://EXAMPLE.test/a','https://example.test/b'),true);
 assert.equal(p.sameHost('https://example.test/a','file:///tmp/x'),false);
});
test('permissions bound to real HTTPS document/main frame only',()=>{
 assert.equal(p.permissionOrigin('https://a.test/p',{isMainFrame:true,requestingUrl:'https://a.test/other'}),'https://a.test');
 for(const details of [null,{}, {isMainFrame:false,requestingUrl:'https://a.test'}, {isMainFrame:true,requestingUrl:'https://b.test'}, {isMainFrame:true,requestingUrl:'http://a.test'}])assert.equal(p.permissionOrigin('https://a.test/p',details),null);
});
test('safe native download filename cannot carry filesystem path',()=>{
 assert.equal(p.safeDownloadName('../../bad.txt'),'bad.txt');
 assert.equal(p.safeDownloadName('C:\\Windows\\CON'),'download-CON');
 assert.equal(p.safeDownloadName('test\u202e.txt'),'test_.txt');
});
test('guest credential bridge removed; existing explicit manager preserved',()=>{
 const main=read('main.js'),preload=read('preload.js'),renderer=read('renderer/app.js'),guest=read('webview-preload.js'),android=read('../android/app/src/main/java/app/nova/browser/MainActivity.kt');
 for(const s of [main,preload,renderer,guest,android]){
   assert.doesNotMatch(s,/pw-submit|pw-need|pw-fill|novaBridge|PW_JS|addWebMessageListener|addDocumentStartJavaScript/);
 }
 assert.doesNotMatch(main,/cookies\.on\('changed'|expirationDate: Date/);
 assert.doesNotMatch(main,/data\.vault\.items\s*=\s*data\.vault\.items\.filter\(\(x\)\s*=>\s*x\.env/);
 assert.match(main,/vault:reveal/);assert.match(android,/private fun passwordsDialog/);
 assert.match(main,/delete wp\.preload/);assert.match(main,/trustedChrome\(event\.sender/);
 assert.match(main,/certificate-error/);assert.match(android,/handler\?\.cancel\(\)/);
 assert.match(main,/event\.preventDefault\(\); return;/);
 assert.match(android,/onCreateWindow\(.*\) = false/);
});

test('legacy fingerprint migration preserves all other encrypted data and metadata',()=>{
 const fixture={history:[{url:'https://demo.test'}],envs:[{id:'sample'}],vault:{salt:'synthetic',items:[{id:'1',pw:'encrypted-fixture',fp:'obsolete-public-verifier',origin:'https://demo.test',env:'sample'},{id:'2',pw:'other-encrypted'}]}};
 const expected=JSON.parse(JSON.stringify(fixture));delete expected.vault.items[0].fp;
 assert.equal(p.stripLegacyFingerprint(fixture),true);assert.deepEqual(fixture,expected);
 assert.equal(p.stripLegacyFingerprint(fixture),false);
 assert.equal(p.stripLegacyFingerprint({vault:null}),false);
});
