'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

// Exercise the actual renderer's address parser, not a copied implementation.
const app=fs.readFileSync(path.join(__dirname,'../renderer/app.js'),'utf8');
const start=app.indexOf('function safeWebUrl(');
const end=app.indexOf('/* ============ мелкие UI-помощники',start);
assert.ok(start>=0&&end>start,'address parser source not found');
const ENG={google:['Google','https://search.invalid/?q='],other:['Other','https://other.invalid/?q=']};
const cfg={engine:'google'};
const context=vm.createContext({URL,ENG,cfg});
const toUrl=vm.runInContext(app.slice(start,end)+'\ntoUrl;',context);
const search=t=>ENG[cfg.engine][1]+encodeURIComponent(t);
test('bare internationalized domain opens the same canonical site as explicit HTTPS',()=>{
 for(const value of ['пример.рф','яндекс.рф','пример.рф:8443/path?q=один#два','test.рф','例子.测试','münchen.de']){
   assert.equal(toUrl(value),toUrl('https://'+value));
   assert.equal(toUrl(value),new URL('https://'+value).href);
 }
});
test('existing ordinary ASCII and localhost input remains unchanged',()=>{
 for(const value of ['example.com','example.com:8443/path','127.0.0.1:8080/a','localhost','localhost:3000/a','https://example.com','http://localhost:3000/']){
   const expected=value.startsWith('http')?new URL(value).href:value.startsWith('localhost')?'http://'+value:'https://'+value;
   assert.equal(toUrl(value),expected);
 }
});
test('plain text, malformed or ambiguous Unicode addresses stay ordinary searches',()=>{
 for(const value of ['поиск на русском','пример..рф','пример.рф:99999','пример.рф:abc','пример. рф','пример.рф/hello world','foo_бар.рф','user@пример.рф','пример.рф\\path']){
   assert.equal(toUrl(value),search(value));
 }
 cfg.engine='other';try{assert.equal(toUrl('поиск на русском'),search('поиск на русском'));}finally{cfg.engine='google';}
});
test('explicit disallowed protocols and credentials remain rejected',()=>{
 for(const value of ['javascript:alert(1)','file:///tmp/a','data:text/plain,x','ftp://пример.рф','custom:abc','https://user:pass@пример.рф/','https://user@пример.рф','https://пример.рф\\@example.invalid','https://пример.рф/\u202e']){
   assert.equal(toUrl(value),null);
 }
 assert.equal(toUrl(''),null);
});

test('ordinary address Enter calls navigation with canonical IDNA; rejects credentials and disallowed schemes',()=>{
 const from=app.indexOf('  addr.onkeydown = (e) => {');
 const to=app.indexOf('  addr.onblur = () => setAddr(cur());',from);
 assert.ok(from>=0&&to>from,'address field keyboard handler not found');
 const calls=[];
 const addr={value:'',blur(){calls.push('blur')}};
 Object.assign(context,{addr,cur:()=>({mode:'normal'}),navigate:u=>calls.push(u)});
 vm.runInContext(app.slice(from,to),context);
 addr.value='пример.рф:8443/path';addr.onkeydown({key:'Enter'});
 assert.deepEqual(calls,['blur','https://xn--e1afmkfd.xn--p1ai:8443/path']);
 for(const value of ['javascript:alert(1)','https://user:pass@пример.рф']){
   calls.length=0;addr.value=value;addr.onkeydown({key:'Enter'});assert.deepEqual(calls,['blur']);
 }
});

function installAddressFixture(){
 const from=app.indexOf('  addr.onkeydown = (e) => {');
 const to=app.indexOf('  addr.onblur = () => setAddr(cur());',from);
 assert.ok(from>=0&&to>from,'address field keyboard handler not found');
 const calls=[];
 const current={mode:'normal'};
 const addr={value:'пример.рф',blur(){calls.push('blur')}};
 Object.assign(context,{addr,cur:()=>current,navigate:u=>calls.push(['navigate',u]),
   setAddr:t=>calls.push(['reset',t.mode]),focusActiveSurface:()=>calls.push('focus')});
 vm.runInContext(app.slice(from,to),context);
 function key(key,extra={}){
  calls.length=0;
  addr.onkeydown({key,isComposing:false,keyCode:0,preventDefault:()=>calls.push('prevent'),
    stopPropagation:()=>calls.push('stop'),...extra});
  return [...calls];
 }
 return {key};
}
test('IME composition confirmation and cancellation stay in the address editor',()=>{
 const {key}=installAddressFixture();
 assert.deepEqual(['Enter','Escape'].map(button=>key(button,{isComposing:true})),[['stop'],['stop']]);
});
test('legacy IME key code 229 does not submit or blur the address editor',()=>{
 const {key}=installAddressFixture();
 assert.deepEqual(['Enter','Escape'].map(button=>key(button,{keyCode:229})),[['stop'],['stop']]);
});
test('ordinary Enter and Escape still navigate or restore focus',()=>{
 const {key}=installAddressFixture();
 assert.deepEqual(key('Enter'),['blur',['navigate','https://xn--e1afmkfd.xn--p1ai/']]);
 assert.deepEqual(key('Escape'),['prevent','blur',['reset','normal'],'focus']);
 assert.deepEqual(key('ArrowDown'),[]);
});
