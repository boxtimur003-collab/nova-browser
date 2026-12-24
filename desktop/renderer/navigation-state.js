'use strict';
// Trusted renderer tracks one main-frame attempt per tab. All URLs must already
// be validated by the caller. Native aborted/subframe/stale events are ignored;
// an error survives spinner events and unrelated commits.
(function(scope){
  function begin(t,target,explicit=false,awaitingMainStart=false){
    t.navGeneration=(t.navGeneration||0)+1;t.attemptedUrl=target||null;
    t.expectedStart=explicit?target:null;t.awaitingMainStart=awaitingMainStart;
    t.mainPending=true;t.loading=true;t.failed=false;t.failedUrl=null;
    if(target)t.url=target;
    return t.navGeneration;
  }
  function started(t,target){
    if(t.expectedStart){if(target!==t.expectedStart)return false;t.expectedStart=null;t.awaitingMainStart=false;return true;}
    begin(t,target);return true;
  }
  function redirect(t,target){
    if(!t.mainPending||t.expectedStart||t.awaitingMainStart)return false;
    t.attemptedUrl=target||null;if(target)t.url=target;return true;
  }
  function sameDocumentOrigin(a,b){try{return new URL(a).origin===new URL(b).origin;}catch{return false;}}
  function commit(t,target,inPage=false){
    if(!target||(!t.mainPending&&(t.failed||(!inPage&&t.committedUrl!==target))))return false;
    if(t.mainPending&&t.attemptedUrl&&target!==t.attemptedUrl)return false;
    if(!t.mainPending&&inPage&&!sameDocumentOrigin(t.committedUrl,target))return false;
    t.mainPending=false;t.expectedStart=null;t.awaitingMainStart=false;t.attemptedUrl=null;
    t.failed=false;t.failedUrl=null;t.url=target;t.committedUrl=target;if(inPage)t.loading=false;return true;
  }
  function fail(t,target,code){
    if(!t.mainPending||t.awaitingMainStart||!Number.isInteger(code)||code>=0||code===-3)return false;
    if(t.attemptedUrl&&target!==t.attemptedUrl)return false;
    t.mainPending=false;t.expectedStart=null;t.awaitingMainStart=false;t.attemptedUrl=null;
    t.loading=false;t.failed=true;t.failedUrl=target||null;t.url=target||'';return true;
  }
  function cancel(t){
    t.navGeneration=(t.navGeneration||0)+1;t.mainPending=false;t.expectedStart=null;t.awaitingMainStart=false;t.attemptedUrl=null;
    t.loading=false;if(!t.failed)t.url=t.committedUrl||'';
  }
  const api={begin,started,redirect,commit,fail,cancel};
  if(typeof module==='object'&&module.exports)module.exports=api;else scope.TimurNavigation=api;
})(typeof globalThis==='object'?globalThis:this);
