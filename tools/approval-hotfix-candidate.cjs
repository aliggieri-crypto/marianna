// Incremental approval hotfix. Exact anchors; no network, no release.
const assert=require('node:assert/strict');
function slice(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return s.slice(i,j);}
function exact(s,a,b,count=1){assert.equal(s.split(a).length-1,count,a);return s.split(a).join(b);}
function pair(s,dev,a,b,count=1){assert.ok(dev.includes(b),b);return exact(s,a,b,count);}
const notifGuard="if(!r||r.test!==true||!Array.isArray(r.entries)||!Number.isSafeInteger(r.unread))throw Error('Risposta notifiche non valida.');\n  const count=el('notifCount');";
const oldGuard="!fresh||fresh.test!==true||!Array.isArray(fresh.pending)||!sameReviewItem_(fresh.pending.find(x=>x.id===p.id),p)";
function patchAdmin(target,admin){
 let out=exact(target,slice(target,'function adminSamePrestazione_(','function setBusy('),slice(admin,'function adminEqualPrestazioneData_(','function setBusy('));
out=exact(out,"function adminReadForget_(name){adminSessionReads_.delete(name);}",slice(admin,'function adminReadForget_(','function adminInvalidateSession_(').trimEnd());
out=pair(out,admin,"function load(){\n if(scrittureVisteEconomicheAdmin_)return;\n shiftCardFeedback_=null;","function load(){\n if(scrittureVisteEconomicheAdmin_)return;\n adminApprovalRefreshPending_=false;\n shiftCardFeedback_=null;");
out=pair(out,admin,"function clear(){version++;busy=false;lastListAttempt=null;bell.hidden=true;","function clear(){version++;busy=false;lastListAttempt=null;adminApprovalSeen_=null;bell.hidden=true;");
out=pair(out,admin,notifGuard,notifGuard.replace("  const count","  adminObserveApprovals_(r.entries);adminApprovalTryRefresh_();\n  const count"));
out=pair(out,admin,"dialog.close();if(e.correction){adminReadForget_('prestazioni');","dialog.close();if(adminApprovalNotice_(e))adminApprovalInvalidate_();if(e.correction){adminReadForget_('prestazioni');",2);
out=pair(out,admin,"bell.hidden=false;\n  if(notifAutoConsentitaAdmin_","bell.hidden=false;adminApprovalTryRefresh_();\n  if(notifAutoConsentitaAdmin_");
 return out;
}
function patchPersonal(target,personal){
 let out=exact(target,slice(target,'function sameReviewItem_(','function samePaymentItems_('),slice(personal,'function mariannaEqualReviewData_(','function samePaymentItems_('));
 out=pair(out,personal,oldGuard,'!mariannaSamePendingReview_(fresh,p)');
out=exact(out,"const mariannaReadViews=new Map();",slice(personal,'const mariannaReadViews=new Map();','function mariannaInvalidateReads_(').trimEnd());
out=pair(out,personal,"function mariannaRemember_(view,key,epoch){if(!mariannaWrites&&epoch===mariannaReadEpoch&&key===mariannaReadKey_(view))","function mariannaRemember_(view,key,epoch){if(!mariannaWrites&&!(mariannaApprovalRefreshPending_&&['home','review'].includes(view))&&epoch===mariannaReadEpoch&&key===mariannaReadKey_(view))");
out=pair(out,personal,"const current=tab,seq=++simpleSeq;if(!['home','review'].includes(current))return;\n const readEpoch=","const current=tab,seq=++simpleSeq;if(!['home','review'].includes(current))return;\n mariannaApprovalRefreshPending_=false;\n const readEpoch=");
out=pair(out,personal,"function clear(){version++;busy=false;bell.hidden=true;","function clear(){version++;busy=false;mariannaApprovalSeen_=null;bell.hidden=true;");
out=pair(out,personal,notifGuard,notifGuard.replace("  const count","  mariannaObserveApprovals_(r.entries);mariannaApprovalTryRefresh_();\n  const count"));
out=pair(out,personal,"const open=()=>{dialog.close();if(e.correction)mariannaInvalidateReads_();","const open=()=>{dialog.close();if(mariannaApprovalNotice_(e))mariannaApprovalInvalidate_();if(e.correction)mariannaInvalidateReads_();");
out=pair(out,personal,"function tick(){if(!ready()){if(!bell.hidden)clear();return;}bell.hidden=false;if(!document.hidden&&!dialog.open)request();}","function tick(){if(!ready()){if(!bell.hidden)clear();return;}bell.hidden=false;mariannaApprovalTryRefresh_();if(!document.hidden&&!dialog.open)request();}");
 return out;
}
module.exports={patchAdmin,patchPersonal};
