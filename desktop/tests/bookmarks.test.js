'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const B=require('../bookmarks'),{ProfileStore,BOOKMARK_MAX_BYTES}=require('../state-store');
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'timurbrowser-bookmark-fixture-'));
 try{fn(root);}finally{fs.rmSync(root,{recursive:true,force:true});}
}
const file=root=>path.join(root,'timurbrowser-bookmarks-v1.json');
const record=(i,url='https://fixture.test/'+i)=>({id:i.toString(16).padStart(24,'0'),url,title:'Fixture '+i,created:1,updated:1});
const repo=root=>new B.BookmarkRepository(new ProfileStore(root,null,'bookmarks'));
test('ordinary bookmark URL/title validation is bounded, canonical and rejects credentials/control/privileged schemes',()=>{
 assert.equal(B.canonicalBookmarkUrl('HTTPS://FIXTURE.TEST:443/a?x=1#b'),'https://fixture.test/a?x=1#b');
 for(const raw of ['file:///tmp/x','javascript:alert(1)','https://u:p@fixture.test','https://fixture.test\\a',' https://fixture.test/','https://fixture.test/\n','https://fixture.test/'+ 'x'.repeat(4096),null,{}])assert.equal(B.canonicalBookmarkUrl(raw),null);
 assert.equal(B.bookmarkTitle('  Title  '),'Title');for(const value of ['',' ', 'x'.repeat(257),'a\u202eb','a\nb'])assert.equal(B.bookmarkTitle(value),null);
 assert.equal(B.titleFromPage('a\u202eb','https://fixture.test/'),'a b');assert.equal(B.titleFromPage('x'.repeat(100000),'https://fixture.test/').length,256);
});
test('separate bookmark file is created only on explicit write and old metadata untouched; reopen, edit and delete',()=>fixture(root=>{
 assert.throws(()=>new ProfileStore(root,null,'../../bad'),/metadata unavailable/);
 const legacy=path.join(root,'nova-data.json'),sentinel='{"history":["legacy"],"vault":{"items":[]}}';fs.writeFileSync(legacy,sentinel);
 const a=repo(root);a.load();assert.equal(fs.existsSync(file(root)),false);assert.equal(a.list().items.length,0);
 assert.equal(a.add('https://fixture.test/','First').ok,true);assert.equal(a.add('https://fixture.test/','Duplicate').reason,'duplicate');assert.equal(fs.readFileSync(legacy,'utf8'),sentinel);
 const b=repo(root);b.load();const item=b.list('first').items[0];assert.equal(item.title,'First');assert.equal(item.url,'https://fixture.test/');
 assert.equal(b.edit(item.id,0,'Changed').ok,true);assert.equal(b.remove(item.id,0).reason,'stale');assert.equal(b.list('changed').items.length,1);
 assert.equal(b.remove(item.id,1).ok,true);assert.equal(b.list().items.length,0);assert.equal(fs.readFileSync(legacy,'utf8'),sentinel);
 assert.equal(fs.readFileSync(file(root),'utf8'),'{"version":1,"items":[]}');
}));
test('malformed, future, duplicate, noncanonical and oversized stored data is read-only and preserved exactly',()=>{
 const a=record(1),b=record(2);
 for(const malformed of ['{broken',JSON.stringify({version:2,items:[]}),JSON.stringify({version:1,items:[a,{...b,id:a.id}]}),JSON.stringify({version:1,items:[a,{...b,url:a.url}]}),JSON.stringify({version:1,items:[{...a,url:'https://u:p@fixture.test/'}]}),JSON.stringify({version:1,items:[{...a,url:'HTTPS://FIXTURE.TEST/'}]}),JSON.stringify({version:1,items:[{...a,title:'a\u202eb'}]}),JSON.stringify({version:1,items:[{...a,extra:true}]}),JSON.stringify({version:1,items:Array.from({length:501},(_,i)=>record(i))})]){
  fixture(root=>{fs.writeFileSync(file(root),malformed);const r=repo(root);r.load();assert.equal(r.list().readOnly,true);assert.equal(r.list().items.length,0);assert.equal(r.add('https://new.test/','New').reason,'storage');assert.equal(fs.readFileSync(file(root),'utf8'),malformed);});
 }
 fixture(root=>{const oversized=Buffer.alloc(BOOKMARK_MAX_BYTES+1,32);fs.writeFileSync(file(root),oversized);const r=repo(root);r.load();assert.equal(r.list().readOnly,true);assert.equal(r.add('https://new.test/','New').reason,'storage');assert.deepEqual(fs.readFileSync(file(root)),oversized);});
});
test('atomic conflicts and write failure preserve previous bookmark bytes/memory and legacy link targets',()=>{
 fixture(root=>{
  const r=repo(root);r.load();const external='{"version":1,"items":[]}';fs.writeFileSync(file(root),external);
  assert.equal(r.add('https://new.test/','New').reason,'storage');assert.equal(r.list().readOnly,true);assert.equal(r.list().items.length,0);assert.equal(fs.readFileSync(file(root),'utf8'),external);
 });
 fixture(root=>{
  const target=path.join(root,'nova-data.json');fs.writeFileSync(target,'legacy sentinel');fs.linkSync(target,file(root));
  const r=repo(root);r.load();assert.equal(r.list().readOnly,true);assert.equal(r.add('https://new.test/','New').reason,'storage');assert.equal(fs.readFileSync(target,'utf8'),'legacy sentinel');
 });
 fixture(root=>{
  const r=repo(root);r.load();assert.equal(r.add('https://fixture.test/','First').ok,true);const old=fs.readFileSync(file(root),'utf8'),item=r.list().items[0];
  const changed=JSON.stringify({version:1,items:[{...item,title:'External'}]});fs.writeFileSync(file(root),changed);
  assert.equal(r.edit(item.id,1,'Unsafe overwrite').reason,'storage');assert.equal(r.list().items[0].title,'First');assert.equal(fs.readFileSync(file(root),'utf8'),changed);assert.notEqual(changed,old);
 });
});
test('entry and byte caps refuse new data without forcing read-only or silently dropping existing records',()=>{
 const items=Array.from({length:B.LIMITS.entries},(_,i)=>record(i));let writes=0;
 const r=new B.BookmarkRepository({read:()=>({version:1,items}),write:()=>{writes++;}});r.load();
 assert.equal(r.add('https://new.test/','New').reason,'capacity');assert.equal(r.list().readOnly,false);assert.equal(writes,0);assert.equal(r.edit(items[0].id,0,'Changed').ok,true);
 const long=[];for(let i=0;i<500;i++){const it=record(i,'https://fixture.test/'+i+'/'+ 'x'.repeat(4000));if(Buffer.byteLength(JSON.stringify({version:1,items:[...long,it]}))>BOOKMARK_MAX_BYTES)break;long.push(it);}
 const near=new B.BookmarkRepository({read:()=>({version:1,items:long}),write:()=>{throw Error('must not write oversized');}});near.load();
 assert.equal(near.add('https://new.test/'+ 'x'.repeat(4050),'x'.repeat(256)).reason,'capacity');assert.equal(near.list().readOnly,false);assert.equal(near.list().items.length,long.length);
});
