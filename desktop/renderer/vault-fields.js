'use strict';
// Pure allowlist shared by trusted chrome form and main IPC. No storage,
// networking or guest code. Password text is never normalized or fingerprinted.
(function(scope){
  const LIMITS=Object.freeze({origin:2048,username:256,password:1024,entries:1000,id:128});
  const BAD=/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u;
  function wellFormed(s){
    for(let i=0;i<s.length;i++){
      const n=s.charCodeAt(i);
      if(n>=0xd800&&n<=0xdbff){const next=s.charCodeAt(++i);if(!(next>=0xdc00&&next<=0xdfff))return false;}
      else if(n>=0xdc00&&n<=0xdfff)return false;
    }
    return true;
  }
  function canonicalOrigin(raw){
    if(typeof raw!=='string'||raw.length>LIMITS.origin||!wellFormed(raw)||BAD.test(raw)||/[\s\\@%?#]/u.test(raw)||!/^https:\/\/[^/]+\/?$/i.test(raw))return null;
    try{
      const u=new URL(raw);
      return u.protocol==='https:'&&u.hostname&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash?u.origin:null;
    }catch{return null;}
  }
  function validUsername(value){
    return typeof value==='string'&&value.length<=LIMITS.username&&wellFormed(value)&&!BAD.test(value);
  }
  function validPassword(value){
    return typeof value==='string'&&value.length>0&&value.length<=LIMITS.password&&wellFormed(value)&&!/[\x00\r\n]/u.test(value);
  }
  function validId(value){
    return typeof value==='string'&&value.length>0&&value.length<=LIMITS.id&&wellFormed(value)&&!BAD.test(value);
  }
  function displayText(value,limit){
    return typeof value==='string'&&value.length<=limit&&wellFormed(value)&&!BAD.test(value)?value:null;
  }
  function validate(origin,username,password){
    const canonical=canonicalOrigin(origin);if(!canonical)return {ok:false,reason:'origin'};
    if(!validUsername(username))return {ok:false,reason:'username'};
    if(!validPassword(password))return {ok:false,reason:'password'};
    return {ok:true,origin:canonical,username,password};
  }
  const api=Object.freeze({LIMITS,canonicalOrigin,validUsername,validPassword,validId,displayText,validate});
  if(typeof module==='object'&&module.exports)module.exports=api;else scope.TimurVaultFields=api;
})(typeof globalThis==='object'?globalThis:this);
