'use strict';
const assert=require('node:assert/strict');const {test}=require('node:test');const n=require('../renderer/navigation-state');
const A='https://a.test/',B='https://b.test/',C='https://c.test/';
function fixture(){const t={url:A,committedUrl:A};return t;}
test('current main failure persists after stop and unrelated late commit, retry uses same target',()=>{
 const t=fixture(),g=n.begin(t,B,true);assert.equal(n.started(t,B),true);assert.equal(t.navGeneration,g);
 assert.equal(n.fail(t,B,-105),true);assert.equal(t.failed,true);assert.equal(t.failedUrl,B);assert.equal(t.committedUrl,A);
 t.loading=false;assert.equal(n.commit(t,A),false);assert.equal(n.commit(t,B),false);assert.equal(t.failed,true);
 n.begin(t,t.failedUrl,true);assert.equal(n.started(t,B),true);assert.equal(n.commit(t,B),true);assert.equal(t.failed,false);assert.equal(t.committedUrl,B);
});
test('stale different target, aborted event and late failure after commit ignored',()=>{
 const t=fixture();n.begin(t,B,true);n.begin(t,C,true);assert.equal(n.started(t,B),false);assert.equal(n.fail(t,B,-105),false);
 assert.equal(n.started(t,C),true);assert.equal(n.fail(t,C,-3),false);assert.equal(n.commit(t,C),true);assert.equal(n.fail(t,C,-105),false);assert.equal(n.commit(t,B),false);assert.equal(t.committedUrl,C);
});
test('redirected current attempt fails at final safe URL; unknown target no synthetic retry',()=>{
 const t=fixture();n.begin(t,B,true);n.started(t,B);assert.equal(n.redirect(t,C),true);assert.equal(n.fail(t,B,-105),false);assert.equal(n.fail(t,C,-202),true);assert.equal(t.failedUrl,C);
 n.begin(t,null,false);assert.equal(n.fail(t,null,-1),true);assert.equal(t.failedUrl,null);
});
test('history start clears failure only on next main attempt, cancellation never records failure',()=>{
 const t=fixture();n.begin(t,B,true);n.started(t,B);n.fail(t,B,-105);n.begin(t,null,false,true);
 assert.equal(n.fail(t,B,-105),false);n.started(t,A);n.commit(t,A);assert.equal(t.failed,false);
 n.begin(t,C,true);n.cancel(t);assert.equal(t.url,A);assert.equal(t.failed,false);assert.equal(n.fail(t,C,-105),false);
});
test('in-page committed same-origin updates clear wait without falsely accepting cross-origin stale',()=>{
 const t=fixture();assert.equal(n.commit(t,A+'#part',true),true);assert.equal(t.loading,false);assert.equal(n.commit(t,B,true),false);
});
const snap=(actual,guestId=7,loading=false,ready=true)=>({actual,guestId,loading,ready});
function startExplicit(t,target,live=A){const token=n.beginExplicit(t,target,7,live);assert.equal(n.explicitStart(t,token.generation,target),true);return token;}
function commitEvidence(t,token,target){return n.explicitCommitEvidence(t,token.generation,target);}
function final(t,token,observed){return n.explicitFinal(t,token.generation,observed);}
test('current explicit early commit is provisional until own Promise plus exact current guest and not loading',()=>{
 const t=fixture(),token=startExplicit(t,B);assert(commitEvidence(t,token,B));assert.equal(final(t,token,snap(B)),null);
 n.explicitPromise(token,'resolved');assert.equal(final(t,token,snap(A)),null);assert.equal(final(t,token,snap(B,8)),null);assert.equal(final(t,token,snap(B,7,true)),null);assert.equal(final(t,token,snap(B,7,false,false)),null);
 assert.equal(final(t,token,snap(B)),B);assert.equal(n.authorizeExplicitCommit(t,token.generation,snap(B)),B);assert(n.commit(t,B));n.clearExplicit(t);assert.equal(t.committedUrl,B);
});
test('rapid A/B/A requires matching older A explicit abort; stale same-A success cannot settle newest generation',()=>{
 const t=fixture(),first=startExplicit(t,B),middle=startExplicit(t,C),latest=startExplicit(t,B,C);
 assert.equal(n.explicitStart(t,latest.generation,C),false);assert.equal(t.navGeneration,latest.generation);
 assert.equal(commitEvidence(t,first,B),false);assert.equal(commitEvidence(t,middle,C),false);
 assert(commitEvidence(t,latest,B));n.explicitPromise(latest,'resolved');assert.equal(final(t,latest,snap(B)),null);
 n.explicitPromise(middle,'aborted');assert.equal(final(t,latest,snap(B)),null);n.explicitPromise(first,'aborted');assert.equal(final(t,latest,snap(B)),B);
 const other=fixture(),old=startExplicit(other,B),newest=startExplicit(other,B,B);n.explicitPromise(old,'resolved');n.explicitPromise(newest,'resolved');assert(commitEvidence(other,newest,B));assert.equal(final(other,newest,snap(B)),null);
});
test('commit while live is old retained provisionally; later exact final snapshot confirms without new event',()=>{
 const t=fixture(),token=startExplicit(t,B);assert(commitEvidence(t,token,B));n.explicitObserve(t,token.generation,A,true);n.explicitPromise(token,'resolved');assert.equal(final(t,token,snap(A)),null);
 assert.equal(final(t,token,snap(B,7,true)),null);assert.equal(final(t,token,snap(B)),B);
});
test('true redirect requires exact current start, redirect evidence, final matching native URL and own Promise',()=>{
 const t=fixture(),token=n.beginExplicit(t,B,7,A);assert.equal(n.explicitRedirect(t,token.generation,C),false);assert.equal(n.explicitStart(t,token.generation,B),true);
 assert(n.explicitRedirect(t,token.generation,C));assert.equal(commitEvidence(t,token,B),false);assert(commitEvidence(t,token,C));n.explicitPromise(token,'resolved');
 assert.equal(final(t,token,snap(B)),null);assert.equal(n.authorizeExplicitCommit(t,token.generation,snap(C)),C);assert(n.commit(t,C));n.clearExplicit(t);assert.equal(t.committedUrl,C);
});
test('same already-live URL remains ambiguous without a different live witness; cancel/replacement invalidates old events',()=>{
 const t=fixture(),token=startExplicit(t,A,A);n.explicitObserve(t,token.generation,A,true);assert(commitEvidence(t,token,A));n.explicitPromise(token,'resolved');assert.equal(final(t,token,snap(A)),null);
 n.cancel(t);n.clearExplicit(t);assert.equal(final(t,token,snap(A)),null);const next=startExplicit(t,B);assert.equal(commitEvidence(t,token,A),false);assert.equal(n.explicitStart(t,next.generation,A),false);assert.equal(t.navGeneration,next.generation);
 assert.equal(final(t,next,snap(B)),null);n.explicitPromise(next,'resolved');assert.equal(final(t,next,snap(B)),null);assert(commitEvidence(t,next,B));assert.equal(final(t,next,snap(B)),B);
});

 test('even a different obsolete pending Promise must settle before authorizing a replacement',()=>{
 const t=fixture(),old=startExplicit(t,B),next=startExplicit(t,C);assert(commitEvidence(t,next,C));n.explicitPromise(next,'resolved');assert.equal(final(t,next,snap(C)),null);
 n.explicitPromise(old,'aborted');assert.equal(final(t,next,snap(C)),C);
});

test('cancelled or timed-out explicit tombstone survives same target retry and late receipt',()=>{
 const t=fixture(),old=startExplicit(t,B);n.clearExplicit(t);n.fail(t,B,-1);
 assert.equal(n.rawAllowed(t),false);const next=startExplicit(t,B,A);assert(commitEvidence(t,next,B));
 n.explicitPromise(next,'resolved');assert.equal(final(t,next,snap(B)),null);
 n.explicitPromise(old,'resolved');assert.equal(final(t,next,snap(B)),null);
 n.clearExplicit(t);n.fail(t,B,-1);const different=startExplicit(t,C,A);assert(commitEvidence(t,different,C));n.explicitPromise(different,'resolved');
 assert.equal(n.authorizeExplicitCommit(t,different.generation,snap(C)),C);assert(n.commit(t,C));n.clearExplicit(t,true);assert.equal(n.rawAllowed(t),true);
});
test('raw history/reload cannot replace pending explicit; raw evidence requires consumed start and live idle exact guest',()=>{
 const t=fixture(),token=startExplicit(t,B);assert.equal(n.nativeCommandAllowed(t,snap(A),7),false);
 assert.equal(n.rawEvidence(t,A),false);n.explicitPromise(token,'aborted');n.clearExplicit(t);n.fail(t,B,-1);
 assert.equal(n.nativeCommandAllowed(t,snap(A),7),false);
 const raw=fixture();assert(n.nativeCommandAllowed(raw,snap(A),7));n.begin(raw,null,false,true);
 assert.equal(n.rawEvidence(raw,B),false);assert.equal(n.commit(raw,B),false);assert(n.started(raw,B));assert(n.rawEvidence(raw,B));
 assert.equal(n.rawFinal(raw,snap(A),7),null);assert.equal(n.rawFinal(raw,snap(B,8),7),null);assert.equal(n.rawFinal(raw,snap(B,7,true),7),null);assert.equal(n.rawFinal(raw,snap(B),7).target,B);
 n.retireRaw(raw);n.cancel(raw);assert.equal(n.rawAllowed(raw),false);assert.equal(n.rawFinal(raw,snap(B),7),null);
 const retry=startExplicit(raw,B,A);assert(commitEvidence(raw,retry,B));n.explicitPromise(retry,'resolved');assert.equal(final(raw,retry,snap(B)),null);
});
test('bounded tombstone overflow stays fail closed even after all late resolves',()=>{
 const t=fixture();for(let i=0;i<10;i++){const u='https://obsolete-'+i+'.test/',token=startExplicit(t,u);n.clearExplicit(t);n.fail(t,u,-1);n.explicitPromise(token,'aborted');}
 const latest=startExplicit(t,C,A);assert(commitEvidence(t,latest,C));n.explicitPromise(latest,'resolved');assert.equal(final(t,latest,snap(C)),null);assert(t.retiredOverflow);
});

test('verified committed chrome needs exact ready idle current guest, no pending, error or quarantine',()=>{
 const t={...fixture(),ready:true};assert(n.verifiedCommitted(t,snap(A),7));
 assert.equal(n.verifiedCommitted(t,snap(B),7),false);assert.equal(n.verifiedCommitted(t,snap(A,8),7),false);
 assert.equal(n.verifiedCommitted(t,snap(A,7,true),7),false);assert.equal(n.verifiedCommitted(t,null,7),false);
 t.loading=true;assert.equal(n.verifiedCommitted(t,snap(A),7),false);t.loading=false;
 assert(n.quarantineRawStop(t,snap(B)));assert(t.failed);assert.equal(t.failedUrl,null);assert.equal(n.rawAllowed(t),false);assert.equal(n.verifiedCommitted(t,snap(A),7),false);
 const x={...fixture(),ready:true};assert(n.quarantineRawStop(x,null));assert(x.retiredOverflow);assert(x.failed);
 const y={...fixture(),ready:true};const token=startExplicit(y,B);assert.equal(n.quarantineRawStop(y,null),false);assert(n.explicitCurrent(y,token.generation));
});

test('genuine exact owned rejection+native failure permits same-live retry with fresh loading and own success',()=>{
 const t=fixture(),old=startExplicit(t,B,A);assert(n.explicitFailureEvidence(t,old.generation,B,-105));n.explicitPromise(old,'failed',-105);
 assert.equal(n.provenTerminalFailure(t,old.generation,snap(B,8)),null);assert.equal(n.provenTerminalFailure(t,old.generation,snap(B,7,true)),null);
 const proof=n.provenTerminalFailure(t,old.generation,snap(B));assert.equal(proof.target,B);
 n.clearExplicit(t,true);assert(n.fail(t,B,-105));t.provenFailure={...proof,generation:old.generation};
 assert.equal(n.rawAllowed(t),false);assert.equal(n.rawEvidence(t,B),false);assert(n.nativeCommandAllowed(t,snap(B),7));
 const retry=startExplicit(t,B,B);assert(commitEvidence(t,retry,B));n.explicitPromise(retry,'resolved');
 assert.equal(final(t,retry,snap(B)),null);n.explicitObserve(t,retry.generation,B,true);assert.equal(final(t,retry,snap(B)),B);
});
test('unverified rejection or older unresolved same-target remains a tombstone; Back awaits exact acceptance',()=>{
 const t=fixture(),old=startExplicit(t,B,A);n.explicitPromise(old,'failed',-105);
 assert.equal(n.provenTerminalFailure(t,old.generation,snap(B)),null);
 assert(n.explicitFailureEvidence(t,old.generation,B,-106));assert.equal(n.provenTerminalFailure(t,old.generation,snap(B)),null);
 n.clearExplicit(t);n.fail(t,B,-105);const retry=startExplicit(t,B,B);assert(n.explicitFailureEvidence(t,retry.generation,B,-105));n.explicitPromise(retry,'failed',-105);
 assert.equal(n.provenTerminalFailure(t,retry.generation,snap(B)),null);
 const raw=fixture();const gen=n.begin(raw,B,true);raw.errorBackPending={generation:gen,accepted:false};assert(n.started(raw,B));assert(n.rawEvidence(raw,B));assert.equal(n.rawFinal(raw,snap(B),7),null);
 raw.errorBackPending.accepted=true;assert.equal(n.rawFinal(raw,snap(B),7).target,B);assert(n.commit(raw,B));assert.equal(raw.errorBackPending,null);
});
