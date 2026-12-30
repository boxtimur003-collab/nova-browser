'use strict';
// Ordinary bookmarks are a separate local metadata file. Missing is not
// created until the user explicitly confirms a valid bookmark. Invalid or
// conflicting data is read-only and never migrated/overwritten automatically.
const crypto=require('node:crypto');
const {webUrl}=require('./security');
const {ProfileStore,BOOKMARK_MAX_BYTES}=require('./state-store');
const LIMITS=Object.freeze({entries:500,url:4096,title:256,query:256});
const BAD=/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u;
function wellFormed(s){
 for(let i=0;i<s.length;i++){
  const n=s.charCodeAt(i);
  if(n>=0xd800&&n<=0xdbff){const next=s.charCodeAt(++i);if(!(next>=0xdc00&&next<=0xdfff))return false;}
  else if(n>=0xdc00&&n<=0xdfff)return false;
 }
 return true;
}
function canonicalBookmarkUrl(value){
 if(typeof value!=='string'||value.length>LIMITS.url||!wellFormed(value)||value!==value.trim())return null;
 const u=webUrl(value);
 return u&&u.href.length<=LIMITS.url&&!u.href.includes('\x00')?u.href:null;
}
function bookmarkTitle(value){
 return typeof value==='string'&&value.length<=LIMITS.title&&value.trim().length>0&&wellFormed(value)&&!BAD.test(value)?value.trim():null;
}
function titleFromPage(value,url){
 if(typeof value==='string'){
  const sample=value.slice(0,LIMITS.title*2);
  const s=sample.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/gu,' ').trim();
  let short=s.slice(0,LIMITS.title);if(short&&!wellFormed(short))short=short.slice(0,-1);
  const title=bookmarkTitle(short);if(title)return title;
 }
 try{return bookmarkTitle(new URL(url).hostname.slice(0,LIMITS.title))||'Без названия';}catch{return 'Без названия';}
}
const validId=value=>typeof value==='string'&&/^[0-9a-f]{24}$/.test(value);
const validTime=value=>Number.isSafeInteger(value)&&value>=0;
const exactKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
function validDocument(value){
 if(!exactKeys(value,['version','items'])||value.version!==1||!Array.isArray(value.items)||value.items.length>LIMITS.entries)return false;
 const ids=new Set(),urls=new Set();
 for(const it of value.items){
  if(!exactKeys(it,['id','url','title','created','updated'])||!validId(it.id)||canonicalBookmarkUrl(it.url)!==it.url||bookmarkTitle(it.title)!==it.title||!validTime(it.created)||!validTime(it.updated)||it.updated<it.created||ids.has(it.id)||urls.has(it.url))return false;
  ids.add(it.id);urls.add(it.url);
 }
 return true;
}
const fail=reason=>({ok:false,reason});
class BookmarkRepository{
 constructor(store){this.store=store;this.value={version:1,items:[]};this.readOnly=false;this.revision=0;this.loaded=false;}
 static forProfile(profile){return new BookmarkRepository(new ProfileStore(profile.root,profile.rootId,'bookmarks'));}
 load(){
  if(this.loaded)return;
  this.loaded=true;
  try{const value=this.store.read();if(value===undefined)return;if(!validDocument(value))throw Error('invalid bookmarks');this.value=value;}
  catch{this.readOnly=true;}
 }
 list(query=''){
  if(!this.loaded)return fail('unavailable');
  if(typeof query!=='string'||query.length>LIMITS.query||!wellFormed(query)||BAD.test(query))return fail('invalid');
  const q=query.trim().toLowerCase();
  const items=this.value.items.filter(x=>!q||x.title.toLowerCase().includes(q)||x.url.toLowerCase().includes(q)).slice().sort((a,b)=>b.updated-a.updated||b.created-a.created||a.id.localeCompare(b.id));
  return {ok:true,readOnly:this.readOnly,revision:this.revision,items:items.map(x=>({...x}))};
 }
 save(items){
  if(!this.loaded||this.readOnly)return fail('storage');
  const next={version:1,items};if(!validDocument(next))return fail('invalid');
  if(Buffer.byteLength(JSON.stringify(next),'utf8')>BOOKMARK_MAX_BYTES)return fail('capacity');
  try{this.store.write(next);}catch{this.readOnly=true;return fail('storage');}
  this.value=next;this.revision++;return {ok:true};
 }
 add(raw,title){
  if(!this.loaded||this.readOnly)return fail('storage');
  const url=canonicalBookmarkUrl(raw),name=bookmarkTitle(title);if(!url||!name)return fail('invalid');
  if(this.value.items.some(x=>x.url===url))return fail('duplicate');
  if(this.value.items.length>=LIMITS.entries)return fail('capacity');
  const id=crypto.randomBytes(12).toString('hex');if(this.value.items.some(x=>x.id===id))return fail('storage');
  const now=Date.now();return this.save([...this.value.items,{id,url,title:name,created:now,updated:now}]);
 }
 edit(id,revision,title){
  if(!this.loaded||this.readOnly)return fail('storage');
  if(!validId(id)||revision!==this.revision)return fail('stale');
  const old=this.value.items.find(x=>x.id===id),name=bookmarkTitle(title);
  if(!old)return fail('stale');if(!name)return fail('invalid');
  if(old.title===name)return {ok:true};
  return this.save(this.value.items.map(x=>x===old?{...old,title:name,updated:Math.max(Date.now(),old.updated)}:x));
 }
 remove(id,revision){
  if(!this.loaded||this.readOnly)return fail('storage');
  if(!validId(id)||revision!==this.revision)return fail('stale');
  if(!this.value.items.some(x=>x.id===id))return fail('stale');
  return this.save(this.value.items.filter(x=>x.id!==id));
 }
}
module.exports={BookmarkRepository,canonicalBookmarkUrl,bookmarkTitle,titleFromPage,validDocument,LIMITS};
