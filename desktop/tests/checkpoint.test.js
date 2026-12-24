'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {decode}=require('../renderer/checkpoint');const {webUrl}=require('../security');
const normalize=u=>webUrl(u)?.href||null;
const env='123456abcdef',ids=new Set([env]),parse=raw=>decode(raw,ids,24,normalize);
const json=(list,active=0)=>JSON.stringify({list,active});
test('first launch or complete valid session permits checkpoint save; selection mapped to source index',()=>{
 assert.deepEqual(parse(null),{entries:[],active:0,writable:true});
 const out=parse(json([{mode:'normal',url:null},{mode:'ultra',env,url:'https://synthetic.test'}],1));
 assert.equal(out.writable,true);assert.equal(out.active,1);assert.deepEqual(out.entries,[{mode:'normal',env:null,url:null,source:0},{mode:'ultra',env,url:'https://synthetic.test/',source:1}]);
});
test('malformed, incomplete or oversized checkpoints remain protected, never restore private entries',()=>{
 for(const val of ['{','null','{}','[]','x'.repeat(1024*1024+1)])assert.equal(parse(val).writable,false);
 const out=parse(json([null,{mode:'incognito',url:'https://private.test'},{mode:'ultra',env:'missing',url:null},{mode:'normal',url:'file:///sensitive'},{mode:'normal',url:'https://safe.test'}],4));
 assert.equal(out.writable,false);assert.equal(out.active,4);assert.deepEqual(out.entries,[{mode:'normal',env:null,url:'https://safe.test/',source:4}]);
 const cap=parse(json(Array.from({length:25},()=>({mode:'normal',url:null})),24));assert.equal(cap.writable,false);assert.equal(cap.entries.length,24);
 assert.equal(parse(json([{mode:'normal',url:null}],-1)).writable,false);
});
