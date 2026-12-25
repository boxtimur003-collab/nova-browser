'use strict';
// Trusted renderer tracks one main-frame attempt per tab. All URLs must already
// be validated by the caller. Native aborted/subframe/stale events are ignored;
// an error survives spinner events and unrelated commits.
(function(scope){
  function begin(t,target,explicit=false,awaitingMainStart=false){
    t.navGeneration=(t.navGeneration||0)+1;t.rawEvidence=null;t.provenFailure=null;t.errorBackPending=null;t.attemptedUrl=target||null;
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
    if(t.mainPending&&(t.awaitingMainStart||t.expectedStart||t.attemptedUrl&&target!==t.attemptedUrl))return false;
    if(!t.mainPending&&inPage&&!sameDocumentOrigin(t.committedUrl,target))return false;
    t.mainPending=false;t.expectedStart=null;t.awaitingMainStart=false;t.attemptedUrl=null;t.rawEvidence=null;t.errorBackPending=null;
    t.failed=false;t.failedUrl=null;t.url=target;t.committedUrl=target;if(inPage)t.loading=false;return true;
  }
  function fail(t,target,code){
    if(!t.mainPending||t.awaitingMainStart||!Number.isInteger(code)||code>=0||code===-3)return false;
    if(t.attemptedUrl&&target!==t.attemptedUrl)return false;
    t.mainPending=false;t.expectedStart=null;t.awaitingMainStart=false;t.attemptedUrl=null;t.rawEvidence=null;t.errorBackPending=null;
    t.loading=false;t.failed=true;t.failedUrl=target||null;t.url=target||'';return true;
  }
  function cancel(t){
    t.navGeneration=(t.navGeneration||0)+1;t.mainPending=false;t.expectedStart=null;t.awaitingMainStart=false;t.attemptedUrl=null;t.rawEvidence=null;t.errorBackPending=null;
    t.loading=false;if(!t.failed)t.url=t.committedUrl||'';
  }
  // Explicit loadURL: native events carry no navigation ID, so evidence is
  // provisional until the exact owned Promise AND live final main frame agree.
  const MAX_PRIOR=8;
  function explicitCurrent(t,generation){return t.mainPending===true&&t.navGeneration===generation&&t.explicitLoadGeneration===generation&&t.explicitAttempt?.generation===generation;}
  function beginExplicit(t,target,guestId,liveBefore){
    const old=t.explicitAttempt,active=!!old&&explicitCurrent(t,old.generation);
    if(!active&&t.mainPending)retireRaw(t);
    const chain=active?[...old.prior,old.receipt]:[...(t.retiredExplicit||[])],overlap=active||chain.length>0;
    let overflow=!!(active?old.overflow:t.retiredOverflow)||chain.length>MAX_PRIOR;
    // Electron 45.8.2 aborts an older loadURL with the replacement URL.
    // Remember only bounded, actually requested replacement targets on this guest.
    for(const prior of chain){
      if(prior.status!=='pending'||prior.guestId!==guestId)continue;
      if(!prior.replacements.includes(target)){
        if(prior.replacements.length>=MAX_PRIOR){overflow=true;prior.replacementOverflow=true;}
        else prior.replacements.push(target);
      }
    }
    const retryProof=t.failed===true&&t.provenFailure?.generation===t.navGeneration&&t.provenFailure?.target===target&&t.provenFailure?.guestId===guestId&&t.provenFailure?.actual===liveBefore;
    const generation=begin(t,target,true),receipt={status:'pending',targets:[target],guestId,replacements:[],replacementOverflow:false};
    const token={generation,guestId,requested:target,candidate:target,started:false,committedEvidence:null,failureEvidence:null,rejectionCode:null,rejectionTarget:null,receipt,prior:chain.slice(-MAX_PRIOR),overflow,overlap,retryProof,liveBefore:liveBefore||null,liveSeen:liveBefore?[liveBefore]:[],loadingSeen:false};
    t.explicitAttempt=token;t.explicitLoadGeneration=generation;t.explicitLoadGuestId=guestId;return token;
  }
  function retireRaw(t){
    if(!t.mainPending)return;
    const prior=t.retiredExplicit||[];
    if(!t.attemptedUrl){t.retiredOverflow=true;return;} // unknown raw destination cannot be attributed
    const chain=[...prior,{status:'failed',targets:[t.attemptedUrl]}];
    t.retiredExplicit=chain.slice(-MAX_PRIOR);t.retiredOverflow=!!t.retiredOverflow||chain.length>MAX_PRIOR;
  }
  function clearExplicit(t,verified=false){
    const old=t.explicitAttempt;
    if(verified){t.retiredExplicit=[];t.retiredOverflow=false;}
    else if(old){const chain=[...old.prior,old.receipt];t.retiredExplicit=chain.slice(-MAX_PRIOR);t.retiredOverflow=!!old.overflow||chain.length>MAX_PRIOR;}
    t.explicitAttempt=null;t.explicitLoadGeneration=null;t.explicitLoadGuestId=null;t.rawEvidence=null;
  }
  function rawUnquarantined(t){return !t.explicitAttempt&&!t.retiredOverflow&&!(t.retiredExplicit||[]).length;}
  function rawAllowed(t){return rawUnquarantined(t)&&!t.provenFailure;}
  function rawEvidence(t,target,inPage=false){
    if(!rawAllowed(t)||!target||t.failed||t.expectedStart||t.awaitingMainStart)return false;
    if(t.mainPending?t.attemptedUrl!==target:(!inPage?t.committedUrl!==target:!sameDocumentOrigin(t.committedUrl,target)))return false;
    t.rawEvidence={generation:t.navGeneration,target,inPage};return true;
  }
  function rawFinal(t,observed,guestId){
    if(t.errorBackPending?.accepted===false)return null;
    const ev=t.rawEvidence;
    if(!rawAllowed(t)||!ev||ev.generation!==t.navGeneration||t.failed||!observed||observed.ready!==true||observed.loading!==false||!Number.isSafeInteger(guestId)||guestId<=0||observed.guestId!==guestId||observed.actual!==ev.target)return null;
    return ev;
  }
  function verifiedCommitted(t,observed,guestId){
    return rawAllowed(t)&&!t.mainPending&&!t.failed&&!t.loading&&!!observed&&observed.ready===true&&observed.loading===false&&Number.isSafeInteger(guestId)&&guestId>0&&observed.guestId===guestId&&!!t.committedUrl&&observed.actual===t.committedUrl;
  }
  function quarantineRawStop(t,observed){
    if(!rawAllowed(t)||t.failed||!t.ready)return false;
    if(observed&&observed.loading!==false)return false;
    if(observed&&observed.actual&&observed.actual===t.committedUrl)return false;
    const target=t.attemptedUrl||null;
    if(t.mainPending)retireRaw(t);
    if(!observed?.actual)t.retiredOverflow=true;
    else if(observed.actual!==target){
      const chain=[...(t.retiredExplicit||[]),{status:'failed',targets:[observed.actual]}];
      t.retiredExplicit=chain.slice(-MAX_PRIOR);t.retiredOverflow=!!t.retiredOverflow||chain.length>MAX_PRIOR;
    }
    cancel(t);begin(t,null);fail(t,null,-1); // unowned URL never becomes a retry target
    return true;
  }
  // A generic ERR_FAILED after stop is not cancellation proof. Never make
  // its old guest safe by clearing receipts. The explicit retry button may
  // instead create a fresh guest in the very same privacy scope.
  function retryDisposition(t,target,observed,guestId){
    if(!t||t.failed!==true||t.mainPending||!target||t.failedUrl!==target||t.explicitAttempt)return 'unavailable';
    if(t.retiredOverflow||!observed||observed.ready!==true||observed.loading!==false||!Number.isSafeInteger(guestId)||guestId<=0||observed.guestId!==guestId)return 'fresh';
    const prior=t.retiredExplicit||[];
    if(prior.some(p=>p.status==='pending'||p.replacementOverflow||p.targets.includes(target)&&p.status!=='aborted'&&p.status!=='terminal-failed'))return 'fresh';
    const proof=t.provenFailure;
    if(observed.actual===target&&(prior.length||!proof||proof.generation!==t.navGeneration||proof.guestId!==guestId||proof.target!==target||proof.actual!==observed.actual))return 'fresh';
    return 'same';
  }
  function nativeCommandAllowed(t,observed,guestId){
    return rawUnquarantined(t)&&!t.mainPending&&!!observed&&observed.ready===true&&observed.loading===false&&Number.isSafeInteger(guestId)&&guestId>0&&observed.guestId===guestId&&(t.failed?!!t.provenFailure&&t.provenFailure.generation===t.navGeneration&&t.provenFailure.guestId===guestId&&t.provenFailure.actual===observed.actual:observed.actual===t.committedUrl);
  }
  function explicitStart(t,generation,target){
    if(!explicitCurrent(t,generation))return false;const token=t.explicitAttempt;
    // Never let a duplicate or unrelated native start replace this explicit generation.
    if(token.started||target!==token.requested)return false;
    token.started=true;t.expectedStart=null;t.awaitingMainStart=false;return true;
  }
  function explicitRedirect(t,generation,target){
    if(!explicitCurrent(t,generation)||!target)return false;const token=t.explicitAttempt;
    if(!token.started)return false;
    if(!token.receipt.targets.includes(target)){if(token.receipt.targets.length>=MAX_PRIOR){token.overflow=true;return false;}token.receipt.targets.push(target);}
    if(token.candidate!==target){token.candidate=target;token.committedEvidence=null;}return true;
  }
  function explicitObserve(t,generation,actual,loading){
    if(!explicitCurrent(t,generation))return false;const token=t.explicitAttempt;
    if(actual&&!token.liveSeen.includes(actual)){if(token.liveSeen.length>=MAX_PRIOR){token.overflow=true;return false;}token.liveSeen.push(actual);}
    if(token.started&&loading===true)token.loadingSeen=true;return true;
  }
  function explicitCommitEvidence(t,generation,target){
    if(!explicitCurrent(t,generation))return false;const token=t.explicitAttempt;
    if(!token.started||!target||token.candidate!==target)return false;
    // Early event or temporarily old live URL can be retained; evidence alone never commits.
    token.committedEvidence=target;return true;
  }
  function explicitFailureEvidence(t,generation,target,code){
    if(!explicitCurrent(t,generation)||!Number.isInteger(code)||code>=0||code===-3)return false;
    const token=t.explicitAttempt;
    if(!token.started||!target||token.candidate!==target||token.committedEvidence)return false;
    if(token.failureEvidence&&(token.failureEvidence.target!==target||token.failureEvidence.code!==code)){token.overflow=true;return false;}
    token.failureEvidence={target,code};return true;
  }
  // The pinned Electron 45.8.2 WebView internal IPC drops custom Error
  // properties. Decode ONLY its exact native loadURL wrapper, with the entire
  // URL already bound to this token; a truncated/foreign message proves nothing.
  // Non-abort rejection still needs independent did-fail-load + owned idle
  // guest + no ambiguous predecessors before it can become terminal.
  function decodeGuestLoadFailure(token,error){
    if(!token?.receipt||!error||typeof error!=='object')return null;
    const receipt=token.receipt,allowed=receipt.targets,knownAbort=receipt.targets.concat(receipt.replacements||[]);
    const prefix="Error invoking remote method 'GUEST_VIEW_MANAGER_CALL': Error: ";
    const message=error.message;
    if(typeof message!=='string'||message.length>prefix.length+2140||!message.startsWith(prefix)||!message.endsWith("'")||/[\r\n\u0000-\u001f]/.test(message))return null;
    const rest=message.slice(prefix.length),header=/^(ERR_[A-Z0-9_]{1,80}|) \((-[1-9][0-9]{0,5})\) loading '/.exec(rest);
    if(!header)return null;
    const name=header[1],numeric=Number(header[2]),url=rest.slice(header[0].length,-1);
    if(!url||url.length>=2048)return null; // native log URL truncated at 2048; ambiguous boundary refused
    if(numeric===-3){
      if(name!=='ERR_ABORTED'||receipt.replacementOverflow||!knownAbort.includes(url))return null;
    }else if(name==='ERR_ABORTED'||!allowed.includes(url))return null;
    return {code:numeric,target:url};
  }
  function explicitPromise(token,status,code=null,target=null){if(!token||!['resolved','aborted','failed'].includes(status)||token.receipt.status!=='pending')return false;token.receipt.status=status;if(status==='failed'&&Number.isInteger(code)&&code<0&&code!==-3&&token.receipt.targets.includes(target)){token.rejectionCode=code;token.rejectionTarget=target;token.receipt.rejectionCode=code;token.receipt.rejectionTarget=target;}return true;}
  function provenTerminalFailure(t,generation,observed){
    if(!explicitCurrent(t,generation)||!observed||observed.ready!==true||observed.loading!==false)return null;
    const token=t.explicitAttempt,ev=token.failureEvidence;
    if(token.overflow||!token.started||token.committedEvidence||token.receipt.status!=='failed'||!ev||ev.code!==token.rejectionCode||ev.target!==token.rejectionTarget||ev.target!==token.candidate||observed.guestId!==token.guestId||!Number.isSafeInteger(token.guestId)||token.guestId<=0)return null;
    if(token.prior.some(p=>p.status!=='aborted'&&p.status!=='terminal-failed'))return null;
    if(observed.actual!==ev.target&&observed.actual!==token.liveBefore)return null;
    token.receipt.status='terminal-failed';return {target:ev.target,code:ev.code,guestId:token.guestId,actual:observed.actual};
  }
  function awaitingExplicit(t){return explicitCurrent(t,t.navGeneration)&&t.explicitAttempt.receipt.status==='resolved';}
  function explicitFinal(t,generation,observed){
    if(!explicitCurrent(t,generation)||!awaitingExplicit(t)||!observed||observed.ready!==true||observed.loading!==false)return null;
    const token=t.explicitAttempt,actual=observed.actual;
    if(!Number.isSafeInteger(token.guestId)||token.guestId<=0||observed.guestId!==token.guestId||!token.started||token.overflow||!actual||actual!==token.candidate||actual!==token.committedEvidence)return null;
    // An older overlapping same-target Promise must have explicitly aborted;
    // a stale resolved A is NOT evidence for the newest A. Require a live
    // transition away from the destination in overlapping attempts as well.
    if(token.prior.some(p=>p.status==='pending'||p.targets.includes(actual)&&p.status!=='aborted'&&p.status!=='terminal-failed'))return null;
    const sawDifferent=token.liveSeen.some(url=>url!==actual);
    if((token.overlap||token.liveBefore===actual)&&!sawDifferent&&!(token.retryProof&&!token.overlap&&token.loadingSeen))return null;
    if(!token.overlap&&!sawDifferent&&!token.loadingSeen)return null;
    return actual;
  }
  function authorizeExplicitCommit(t,generation,observed){const target=explicitFinal(t,generation,observed);if(!target)return null;t.attemptedUrl=target;t.url=target;return target;}
  const api={begin,started,redirect,commit,fail,cancel,beginExplicit,clearExplicit,explicitCurrent,explicitStart,explicitRedirect,explicitObserve,explicitCommitEvidence,explicitPromise,awaitingExplicit,explicitFinal,authorizeExplicitCommit,retireRaw,rawAllowed,rawEvidence,rawFinal,nativeCommandAllowed,verifiedCommitted,quarantineRawStop,explicitFailureEvidence,provenTerminalFailure,decodeGuestLoadFailure,retryDisposition};
  if(typeof module==='object'&&module.exports)module.exports=api;else scope.TimurNavigation=api;
})(typeof globalThis==='object'?globalThis:this);
