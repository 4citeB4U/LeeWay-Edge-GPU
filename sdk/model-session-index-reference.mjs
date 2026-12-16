/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.EDGE_GPU.MODEL_SESSION_INDEX.REFERENCE
TAG: LEEWAY.DIRECTIVE061.MULTI_MODEL.SESSION_INDEX.V1
5WH:
WHAT = Candidate scoped session indexing for independently selected models.
WHY = Remove single-active-model eviction without granting execution authority.
WHO = ChatGPT outside engineering support, Creator-directed review candidate.
WHERE = Original LeeWay Edge GPU SDK, isolated review branch.
WHEN = 2026-12-16.
HOW = Bounded, atomic in-memory registration and exact scope/model/qualification lookup.
LICENSE = Existing MIT terms.
AUTHORITY = REFERENCE ONLY; no Runtime grant, qualification, scheduling, receipt or inference.
*/
// Trusted provider startup supplies verified client/tenant scope and qualification.
// Request JSON must never be used as the authority for these arguments.
// A caller must independently reverify qualification and resource admission before execution.
// This index is process-local; production persistence/revocation remain original owner responsibilities.
const fail=code=>{throw Object.assign(new Error(code),{code});};
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const scopeOk=s=>validId(s?.clientId)&&validId(s?.tenantId);
const sameScope=(a,b)=>a.clientId===b.clientId&&a.tenantId===b.tenantId;
const modelOk=m=>validId(m?.modelId)&&sha(m?.modelSha256)&&sha(m?.tokenizerSha256)&&sha(m?.implementationSha256)&&sha(m?.planSha256);
const sameModel=(a,b)=>['modelId','modelSha256','tokenizerSha256','implementationSha256','planSha256'].every(k=>a[k]===b[k]);
export function createModelSessionIndexReference({maxSessions=1024,maxPerScope=128,clock=()=>Date.now(),newId=()=>globalThis.crypto.randomUUID()}={}){
  if(!int(maxSessions,1,65536)||!int(maxPerScope,1,maxSessions)||typeof clock!=='function'||typeof newId!=='function')fail('SESSION_INDEX_CONFIG_INVALID');
  const sessions=new Map();
  const now=()=>{const t=clock();if(!int(t,0,Number.MAX_SAFE_INTEGER))fail('SESSION_CLOCK_INVALID');return t;};
  const sweep=t=>{for(const [id,s] of sessions)if(s.expiresAtMs<=t)sessions.delete(id);};
  function registerTeam({scope,models,qualificationId,expiresAtMs,parentTurnId}={}){
    const t=now();
    if(!scopeOk(scope)||!validId(qualificationId)||!validId(parentTurnId)||!int(expiresAtMs,t+1,Number.MAX_SAFE_INTEGER)||
      !Array.isArray(models)||!int(models.length,1,maxPerScope)||!models.every(modelOk)||
      new Set(models.map(m=>m.modelId)).size!==models.length)fail('SESSION_INDEX_PROFILE_INVALID');
    sweep(t);
    let existing=0;for(const s of sessions.values())if(sameScope(s,scope))existing++;
    if(sessions.size+models.length>maxSessions||existing+models.length>maxPerScope)fail('SESSION_INDEX_CAPACITY');
    // Prepare the entire selection before any write; collision leaves no partial team.
    const prepared=[],reserved=new Set();
    for(const m of models){
      const sessionId=newId();
      if(!validId(sessionId)||sessions.has(sessionId)||reserved.has(sessionId))fail('SESSION_INDEX_ID_COLLISION');
      reserved.add(sessionId);
      prepared.push(Object.freeze({classification:'SESSION_INDEX_REFERENCE_ONLY',sessionId,
        clientId:scope.clientId,tenantId:scope.tenantId,parentTurnId,qualificationId,expiresAtMs,
        ...Object.fromEntries(['modelId','modelSha256','tokenizerSha256','implementationSha256','planSha256'].map(k=>[k,m[k]]))}));
    }
    for(const s of prepared)sessions.set(s.sessionId,s);
    return Object.freeze(prepared);
  }
  function resolve({scope,sessionId,model,qualificationId,parentTurnId}={}){
    const t=now();sweep(t);
    if(!scopeOk(scope)||!validId(sessionId)||!modelOk(model)||!validId(qualificationId)||!validId(parentTurnId))fail('SESSION_INDEX_LOOKUP_INVALID');
    const s=sessions.get(sessionId);
    if(!s||!sameScope(s,scope)||!sameModel(s,model)||s.qualificationId!==qualificationId||s.parentTurnId!==parentTurnId)fail('SESSION_INDEX_SCOPE_MISMATCH');
    return s;
  }
  function revoke({scope,sessionId}={}){
    if(!scopeOk(scope)||!validId(sessionId))fail('SESSION_INDEX_LOOKUP_INVALID');
    const s=sessions.get(sessionId);
    if(!s||!sameScope(s,scope))fail('SESSION_INDEX_SCOPE_MISMATCH');
    sessions.delete(sessionId);
  }
  function count(){sweep(now());return sessions.size;}
  return Object.freeze({registerTeam,resolve,revoke,count});
}
