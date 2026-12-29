'use strict';
// Metadata only. Never sweep/unlink legacy temporary files or change the
// Chromium profile directory. Fail closed if our original file/root changed.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {TextDecoder}=require('node:util');
const MAX_BYTES = 64 * 1024 * 1024;
const BOOKMARK_MAX_BYTES=1024*1024;
// Only two internal fixed files. Never accept a path/name from IPC.
const FILES=Object.freeze({
  metadata:Object.freeze({name:'nova-data.json',temp:'.nova-data-',max:MAX_BYTES}),
  bookmarks:Object.freeze({name:'timurbrowser-bookmarks-v1.json',temp:'.timurbrowser-bookmarks-v1-',max:BOOKMARK_MAX_BYTES})
});
const statOptions = { bigint: true };
const sameId = (a,b) => !!a && !!b && a.ino !== 0n && a.dev === b.dev && a.ino === b.ino;
const sameVersion = (a,b) => sameId(a,b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
const pathKey = p => process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
const fail = () => { throw Error('Profile metadata unavailable'); };
// A redirected AppData parent can be legitimate (roaming profile). Resolve
// that parent once; the selected *fixed child* must be an ordinary directory
// directly inside it, never a link/junction to a different target.
function ordinaryDirectory(dir,allowMissing=false){
  let st;
  try{st=fs.lstatSync(dir,statOptions);}catch(e){if(allowMissing&&e?.code==='ENOENT')return null;throw e;}
  if(!st.isDirectory()||st.isSymbolicLink()||st.ino===0n||pathKey(fs.realpathSync.native(dir))!==pathKey(dir))fail();
  return st;
}
function verifyLegacyRoot(profile){
  if(!profile||!sameId(profile.parentId,ordinaryDirectory(profile.parent))||
    !sameId(profile.rootId,ordinaryDirectory(profile.root)))fail();
  if(pathKey(path.dirname(profile.root))!==pathKey(profile.parent))fail();
  return true;
}
function selectLegacyRoot(appData){
  const parent=fs.realpathSync.native(path.resolve(appData));
  const parentId=ordinaryDirectory(parent);
  const defaultDir=path.join(parent,'nova-browser'),oldDir=path.join(parent,'Nova');
  // lstat sees a dangling link too; never treat it as an absent directory.
  const exists=dir=>{try{fs.lstatSync(dir,statOptions);return true;}catch(e){if(e?.code==='ENOENT')return false;throw e;}};
  const hasDefault=exists(defaultDir),hasOld=!hasDefault&&exists(oldDir);
  const root=hasOld?oldDir:defaultDir;
  let rootId=ordinaryDirectory(root,!(hasDefault||hasOld));
  if(!rootId){
    if(!sameId(parentId,ordinaryDirectory(parent))||exists(defaultDir)||exists(oldDir))fail();
    fs.mkdirSync(root,{mode:0o700}); // exactly one absent fixed child, not recursive
    rootId=ordinaryDirectory(root);
  }
  const profile={parent,parentId,root,rootId};verifyLegacyRoot(profile);return profile;
}

class ProfileStore {
  constructor(root,rootId=null,kind='metadata') {
    if(typeof kind!=='string'||!Object.hasOwn(FILES,kind))fail();
    const spec=FILES[kind];
    this.root = path.resolve(root);
    this.file = path.join(this.root,spec.name);
    this.maxBytes=spec.max;this.tempPrefix=spec.temp;
    this.rootId = rootId;
    this.expected = undefined; // must read, even for first launch
  }
  checkRoot() {
    const st = fs.lstatSync(this.root,statOptions);
    if (!st.isDirectory() || st.isSymbolicLink() || st.ino===0n) fail();
    const expected = path.join(fs.realpathSync.native(path.dirname(this.root)),path.basename(this.root));
    if (pathKey(fs.realpathSync.native(this.root)) !== pathKey(expected)) fail();
    if (this.rootId && !sameId(this.rootId,st)) fail();
    this.rootId = st;
  }
  checkFile(file,missing=false) {
    this.checkRoot();
    let st;
    try { st = fs.lstatSync(file,statOptions); }
    catch (e) { if(missing && e?.code==='ENOENT') return null; throw e; }
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1n || st.size > BigInt(this.maxBytes)) fail();
    if (pathKey(fs.realpathSync.native(file)) !== pathKey(path.join(fs.realpathSync.native(this.root),path.basename(file)))) fail();
    return st;
  }
  read() {
    const st = this.checkFile(this.file,true);
    if (!st) { this.expected=null; return undefined; }
    const flags=fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
    const fd=fs.openSync(this.file,flags);
    try {
      const opened=fs.fstatSync(fd,statOptions);
      if(!opened.isFile() || opened.nlink!==1n || !sameVersion(st,opened)) fail();
      const len=Number(opened.size), bytes=Buffer.alloc(len+1);
      let n=0;
      while(n<bytes.length){const got=fs.readSync(fd,bytes,n,bytes.length-n,null);if(!got)break;n+=got;}
      if(n!==len || !sameVersion(opened,fs.fstatSync(fd,statOptions)) || !sameVersion(opened,this.checkFile(this.file))) fail();
      const value=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,n)));
      this.expected=opened;
      return value;
    } finally { fs.closeSync(fd); }
  }
  checkExpected() {
    const current=this.checkFile(this.file,true);
    if(this.expected===undefined || (this.expected===null ? current!==null : !sameVersion(this.expected,current))) fail();
  }
  write(value) {
    this.checkExpected();
    const bytes=Buffer.from(JSON.stringify(value),'utf8');
    if(bytes.length>this.maxBytes)fail();
    // Exclusive unpredictable temp in the checked same directory. A failed
    // write leaves only its own candidate file; never follow the old fixed
    // .tmp name and never remove a file at an untrusted/replaced path.
    const tmp=path.join(this.root,this.tempPrefix+crypto.randomBytes(16).toString('hex')+'.tmp');
    const fd=fs.openSync(tmp,'wx',0o600);
    let written;
    try {
      const opened=fs.fstatSync(fd,statOptions);
      if(!opened.isFile()||opened.nlink!==1n||!sameId(opened,this.checkFile(tmp)))fail();
      fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);
      written=fs.fstatSync(fd,statOptions);
      if(written.size!==BigInt(bytes.length)||!sameVersion(written,this.checkFile(tmp)))fail();
    } finally { fs.closeSync(fd); }
    this.checkExpected();
    if(!sameVersion(written,this.checkFile(tmp)))fail();
    fs.renameSync(tmp,this.file);
    const committed=this.checkFile(this.file);
    if(!sameId(written,committed)||committed.size!==written.size)fail();
    this.expected=committed;
  }
}
module.exports={ProfileStore,MAX_BYTES,BOOKMARK_MAX_BYTES,selectLegacyRoot,verifyLegacyRoot};
