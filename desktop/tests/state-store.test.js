'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {ProfileStore,MAX_BYTES,selectLegacyRoot,verifyLegacyRoot}=require('../state-store');
function fixture(t){const base=fs.mkdtempSync(path.join(os.tmpdir(),'timur-metadata-fixture-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));const root=path.join(base,'nova-browser');fs.mkdirSync(root);return {base,root,file:path.join(root,'nova-data.json')};}
test('ordinary first run and repeated metadata save preserve unrelated fixed temp and fields',t=>{
 const f=fixture(t),s=new ProfileStore(f.root),sentinel=path.join(f.root,'nova-data.json.tmp');
 fs.writeFileSync(sentinel,'old-temp');assert.equal(s.read(),undefined);
 s.write({history:[],unknown:'legacy'});assert.deepEqual(JSON.parse(fs.readFileSync(f.file)),{history:[],unknown:'legacy'});
 s.write({history:[{url:'https://synthetic.test'}],unknown:'legacy'});assert.equal(fs.readFileSync(sentinel,'utf8'),'old-temp');
 assert.equal(new ProfileStore(f.root).read().unknown,'legacy');assert.equal(fs.readdirSync(f.root).length,2);
});
test('existing symlink or hardlink is not read or overwritten',t=>{
 const f=fixture(t),target=path.join(f.base,'other');fs.writeFileSync(target,'{"sentinel":true}');
 fs.linkSync(target,f.file);assert.throws(()=>new ProfileStore(f.root).read());assert.equal(fs.readFileSync(target,'utf8'),'{"sentinel":true}');
 fs.unlinkSync(f.file);
 try{fs.symlinkSync(target,f.file,'file');}catch(e){if(process.platform==='win32'&&e.code==='EPERM')return;throw e;}
 assert.throws(()=>new ProfileStore(f.root).read());assert.equal(fs.readFileSync(target,'utf8'),'{"sentinel":true}');
});
test('existing and swapped profile junction/symlink never redirect metadata writes',t=>{
 const f=fixture(t),external=path.join(f.base,'external');fs.mkdirSync(external);fs.writeFileSync(path.join(external,'nova-data.json'),'{"sentinel":true}');
 const s=new ProfileStore(f.root);assert.equal(s.read(),undefined);fs.renameSync(f.root,f.root+'-old');
 fs.symlinkSync(external,f.root,process.platform==='win32'?'junction':'dir');
 assert.throws(()=>s.write({changed:true}));assert.throws(()=>new ProfileStore(f.root).read());
 assert.equal(fs.readFileSync(path.join(external,'nova-data.json'),'utf8'),'{"sentinel":true}');assert.deepEqual(fs.readdirSync(external),['nova-data.json']);
});
test('external replacement, hardlink swap or in-place write cannot be overwritten by stale state',t=>{
 const f=fixture(t);fs.writeFileSync(f.file,'{"first":1}');const s=new ProfileStore(f.root);assert.deepEqual(s.read(),{first:1});
 fs.writeFileSync(f.file,'{"new":2,"other":"x"}');assert.throws(()=>s.write({old:true}));assert.equal(fs.readFileSync(f.file,'utf8'),'{"new":2,"other":"x"}');
 const s2=new ProfileStore(f.root);s2.read();fs.renameSync(f.file,f.file+'.saved');fs.linkSync(f.file+'.saved',f.file);
 assert.throws(()=>s2.write({no:true}));assert.equal(fs.readFileSync(f.file,'utf8'),'{"new":2,"other":"x"}');
});
test('oversize or malformed metadata is never rewritten, including literal null distinguished from missing',t=>{
 const f=fixture(t);fs.writeFileSync(f.file,'null');assert.equal(new ProfileStore(f.root).read(),null);
 fs.writeFileSync(f.file,Buffer.from([123,34,120,34,58,34,0xff,34,125]));const s=new ProfileStore(f.root);assert.throws(()=>s.read());assert.throws(()=>s.write({changed:true}));
 fs.truncateSync(f.file,MAX_BYTES+1);assert.throws(()=>new ProfileStore(f.root).read());assert.equal(fs.statSync(f.file).size,MAX_BYTES+1);
});


test('legacy directory selection retains existing sole Nova profile, defaults to existing nova-browser, creates only absent child',t=>{
 const f=fixture(t),old=path.join(f.base,'Nova');fs.renameSync(f.root,old);fs.writeFileSync(path.join(old,'sentinel'),'old');
 let chosen=selectLegacyRoot(f.base);assert.equal(chosen.root,fs.realpathSync.native(old));assert.equal(verifyLegacyRoot(chosen),true);assert.equal(fs.existsSync(f.root),false);
 fs.mkdirSync(f.root);fs.writeFileSync(path.join(f.root,'sentinel'),'new');chosen=selectLegacyRoot(f.base);assert.equal(chosen.root,fs.realpathSync.native(f.root));
 assert.equal(fs.readFileSync(path.join(old,'sentinel'),'utf8'),'old');assert.equal(fs.readFileSync(path.join(f.root,'sentinel'),'utf8'),'new');
 const clean=path.join(f.base,'clean');fs.mkdirSync(clean);chosen=selectLegacyRoot(clean);assert.equal(chosen.root,path.join(fs.realpathSync.native(clean),'nova-browser'));assert.deepEqual(fs.readdirSync(clean),['nova-browser']);
});
test('redirected selected child fails closed even when other legacy directory exists; target sentinel untouched',t=>{
 const f=fixture(t),external=path.join(f.base,'outside'),old=path.join(f.base,'Nova');fs.mkdirSync(external);fs.writeFileSync(path.join(external,'sentinel'),'outside');fs.mkdirSync(old);fs.writeFileSync(path.join(old,'sentinel'),'old');
 fs.renameSync(f.root,f.root+'-old');fs.symlinkSync(external,f.root,process.platform==='win32'?'junction':'dir');
 assert.throws(()=>selectLegacyRoot(f.base));assert.deepEqual(fs.readdirSync(external),['sentinel']);assert.equal(fs.readFileSync(path.join(external,'sentinel'),'utf8'),'outside');assert.equal(fs.readFileSync(path.join(old,'sentinel'),'utf8'),'old');
});
test('profile identity recheck blocks directory replacement and redirected old-only profile without creating default',t=>{
 const f=fixture(t),chosen=selectLegacyRoot(f.base),external=path.join(f.base,'outside');fs.mkdirSync(external);fs.writeFileSync(path.join(external,'sentinel'),'outside');
 fs.renameSync(f.root,f.root+'-old');fs.mkdirSync(f.root);assert.throws(()=>verifyLegacyRoot(chosen));
 fs.rmdirSync(f.root);fs.symlinkSync(external,path.join(f.base,'Nova'),process.platform==='win32'?'junction':'dir');assert.throws(()=>selectLegacyRoot(f.base));assert.equal(fs.existsSync(f.root),false);assert.deepEqual(fs.readdirSync(external),['sentinel']);
});
