'use strict';
// Pure validation shared by main-process trust boundaries and synthetic tests.
const BAD=/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u;
const parse=(raw)=>{
  if(typeof raw!=='string'||raw.length>8192||raw.includes('\\')||BAD.test(raw))return null;
  try{return new URL(raw);}catch{return null;}
};
function webUrl(raw){
  const u=parse(raw);
  return u&&['https:','http:'].includes(u.protocol)&&u.hostname&&!u.username&&!u.password?u:null;
}
function exactLocalPage(raw,start){
  const u=parse(raw),base=parse(start);
  return !!u&&!!base&&u.protocol==='file:'&&u.host===base.host&&u.pathname===base.pathname;
}
function partitionMode(p){
  if(p==='persist:nova-main')return 'normal';
  if(typeof p==='string'&&/^nova-incog-[0-9a-f]{12}$/.test(p))return 'incognito';
  if(typeof p==='string'&&/^persist:ultra-[0-9a-f]{12}$/.test(p))return 'ultra';
  return null;
}
function trustedChrome(sender,frame,chrome,url){
  return !!chrome&&sender===chrome&&!!frame&&frame===chrome.mainFrame&&frame.url===url;
}
function sameHost(raw,top){
  const a=webUrl(raw),b=webUrl(top);
  return !!a&&!!b&&a.hostname===b.hostname;
}
function permissionOrigin(raw,details){
  if(details?.isMainFrame!==true)return null;
  const a=webUrl(raw),b=webUrl(details.requestingUrl);
  return a?.protocol==='https:'&&b?.origin===a.origin?a.origin:null;
}
function safeDownloadName(raw){
  const n=String(raw||'download').split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/gu,'_').replace(/[. ]+$/u,'').slice(0,120)||'download';
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(n)?'download-'+n:n;
}
// Legacy password equivalence HMAC used a public salt. Remove just this
// obsolete verifier; encrypted payload, identifier, metadata and all other
// storage must remain untouched. Operates only on already loaded local data.
function stripLegacyFingerprint(data){
  if(!Array.isArray(data?.vault?.items))return false;
  let changed=false;
  for(const entry of data.vault.items)if(entry&&typeof entry==='object'&&Object.hasOwn(entry,'fp')){
    delete entry.fp;changed=true;
  }
  return changed;
}
module.exports={stripLegacyFingerprint,webUrl,exactLocalPage,partitionMode,trustedChrome,sameHost,permissionOrigin,safeDownloadName};
