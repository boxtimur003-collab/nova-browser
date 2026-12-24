'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const F=require('../renderer/vault-fields');
test('manual vault origin is strictly canonical HTTPS authority, not a URL path',()=>{
 for(const [raw,expected] of [
  ['HTTPS://EXAMPLE.TEST:443/','https://example.test'],
  ['https://example.test:8443','https://example.test:8443'],
  ['https://пример.рф','https://xn--e1afmkfd.xn--p1ai'],
  ['https://[::1]:443/','https://[::1]']
 ])assert.equal(F.canonicalOrigin(raw),expected);
 for(const bad of ['http://example.test','http://localhost:3000','https://example.test/path','https://example.test/?','https://example.test/#','https://user:pass@example.test','https://@example.test','https://%65xample.test','https://example.test\\path','https://example.test\n',' https://example.test','file:///tmp/x','javascript:alert(1)','https://','https://example.test:99999',{},null])assert.equal(F.canonicalOrigin(bad),null,String(bad));
});
test('manual values capped, password never normalized and malformed display controls rejected',()=>{
 const secret='  🔒Пароль с пробелами  ';const result=F.validate('https://example.test','Имя',secret);
 assert.equal(result.ok,true);assert.equal(result.password,secret);
 assert.equal(F.validate('https://example.test','',secret).ok,true);
 for(const value of ['x'.repeat(257),'a\u202eb','a\nb','\ud800'])assert.equal(F.validate('https://example.test',value,secret).reason,'username');
 for(const value of ['', 'x'.repeat(1025),'a\x00b','a\nb','\ud800'])assert.equal(F.validate('https://example.test','x',value).reason,'password');
 assert.equal(F.displayText('https://old.test',2048),'https://old.test');assert.equal(F.validId('legacy'),true);assert.equal(F.validId('x\x00'),false);
});
