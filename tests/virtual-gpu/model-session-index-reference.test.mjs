/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.EDGE_GPU.MODEL_SESSION_INDEX.TEST
TAG: LEEWAY.DIRECTIVE061.MULTI_MODEL.SESSION_INDEX.REGRESSION.V1
WHO: ChatGPT outside support; WHAT: reproduce current routing and test scoped session candidate.
WHEN: 2026-12-16; WHERE: existing GPU repository, isolated review branch.
HOW: original provider with synthetic plan/qualification fixtures; reference index tests.
WHY: distinguish concurrent selection/session correctness from actual model execution.
LICENSE: Existing MIT terms. No physical model, production grant or canonical receipt.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {createLeeWayGpuInferenceProvider} from '../../sdk/inference-provider.mjs';
import {createModelSessionIndexReference} from '../../sdk/model-session-index-reference.mjs';
import {canonicalGpuSigningBytes} from '../../sdk/signing-json.mjs';
import {inferenceHash} from '../../core/inference-contract.mjs';
import {syntheticModelPlan} from '../fixtures/portable-model-plan.mjs';

async function currentProvider({execute}={}){
 const models=Array.from({length:2},(_,i)=>({modelId:'fixture-'+i,plan:{...syntheticModelPlan(),modelSha256:String(i+1).repeat(64)}}));
 const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
 const body={serviceId:'leeway.gpu.service',deviceId:'diagnostic-device',platform:'LINUX',
   receiptId:'diagnostic-fixture-only',expiresAtMs:Date.now()+60000,
   models:await Promise.all(models.map(async({modelId,plan})=>({modelId,modelSha256:plan.modelSha256,
    tokenizerSha256:plan.tokenizerSha256,implementationSha256:plan.implementationSha256,planSha256:await inferenceHash(plan)})))};
 const qualification={publicKeySpki:new Uint8Array(await crypto.subtle.exportKey('spki',pair.publicKey)),
   envelope:{schema:'leeway.gpu.provider-qualification.v1',body,
   signature:new Uint8Array(await crypto.subtle.sign('Ed25519',pair.privateKey,canonicalGpuSigningBytes(body)))}};
 const dispatch=[];
 const provider=createLeeWayGpuInferenceProvider({models,platform:'linux',deviceId:'diagnostic-device',qualification,
   bindingProvider:{readiness:async()=>({state:'BOUND'}),forClient:async client=>({fixtureOnly:true,client})},
   deviceProvider:{getDevice:async()=>({fixtureOnly:true})},
   executeModel:async input=>{dispatch.push({sessionId:input.sessionId,modelSha256:input.plan.modelSha256});
     if(execute)return execute(input);
     throw new Error('DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION');}});
 return {provider,dispatch};
}
const principal=clientId=>({client:{clientId,tenantId:'fixture-tenant'}});
const request=(modelId,sessionId)=>({modelId,prompt:'a',maxNewTokens:1,sessionId});
test('legacy selection remains single-model; team API is separate and explicit',async()=>{
 const {provider,dispatch}=await currentProvider(),client=principal('fixture-client');
 const a=await provider.activateModel({modelId:'fixture-0'},client);
 const b=await provider.activateModel({modelId:'fixture-1'},client);
 await assert.rejects(provider.generate(request('fixture-0',a.sessionId),client),/GPU_PROVIDER_MODEL_NOT_ACTIVE/);
 await assert.rejects(provider.generate(request('fixture-1',b.sessionId),client),/DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION/);
 assert.equal(dispatch.length,1);
});
test('legacy activation returns provider-issued session and rejects caller-supplied mismatch before executor',async()=>{
 const {provider,dispatch}=await currentProvider(),client=principal('fixture-client');
 const selected=await provider.activateModel({modelId:'fixture-0'},client);
 assert.equal(typeof selected.sessionId,'string');
 await assert.rejects(provider.generate(request('fixture-0','caller-chosen-session'),client),/GPU_PROVIDER_SESSION_MISMATCH/);
 assert.equal(dispatch.length,0);
 await assert.rejects(provider.generate(request('fixture-0',selected.sessionId),client),/DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION/);
 assert.equal(dispatch[0].sessionId,selected.sessionId);
});
const model=i=>({modelId:'model-'+i,modelSha256:'1'.repeat(64),tokenizerSha256:'2'.repeat(64),
 implementationSha256:'3'.repeat(64),planSha256:'4'.repeat(64)});
const scope={clientId:'client-a',tenantId:'tenant-a'},other={...scope,tenantId:'tenant-b'};
const base={scope,models:[model(0),model(1)],qualificationId:'fixture-qualification',expiresAtMs:200,parentTurnId:'turn-a'};
function fixture(options={}){let time=100,id=0;
 const index=createModelSessionIndexReference({clock:()=>time,newId:()=>('session-'+(++id)),...options});
 return {index,setTime:v=>{time=v;}};
}
const lookup=(s,m,overrides={})=>({scope,sessionId:s.sessionId,model:m,qualificationId:base.qualificationId,parentTurnId:base.parentTurnId,...overrides});
test('single, selected team, and six-model full-matrix session selection without eviction',()=>{
 for(const count of [1,2,6]){
   const {index}=fixture(),models=Array.from({length:count},(_,i)=>model(i));
   const sessions=index.registerTeam({...base,models});
   assert.equal(new Set(sessions.map(s=>s.sessionId)).size,count);
   assert.equal(index.count(),count);
   for(let i=0;i<count;i++)assert.equal(index.resolve(lookup(sessions[i],models[i])).modelId,models[i].modelId);
 }
});
test('session lookup binds exact tenant, client, model hashes, turn and qualification',()=>{
 const {index}=fixture(),[a,b]=index.registerTeam(base);
 for(const o of [{scope:other},{scope:{...scope,clientId:'client-b'}},{model:model(1)},
   {model:{...model(0),tokenizerSha256:'5'.repeat(64)}},{qualificationId:'other-qualification'},
   {parentTurnId:'other-turn'},{sessionId:b.sessionId}]){
   assert.throws(()=>index.resolve(lookup(a,model(0),o)),/SESSION_INDEX_SCOPE_MISMATCH/);
 }
 assert.equal(index.resolve(lookup(a,model(0))).sessionId,a.sessionId);
});
test('duplicate selection, capacity and ID collisions never partially register a team',()=>{
 const {index}=fixture({maxSessions:3,maxPerScope:2});
 index.registerTeam(base);
 assert.throws(()=>index.registerTeam({...base,models:[model(2)]}),/SESSION_INDEX_CAPACITY/);
 assert.equal(index.count(),2);
 const d=fixture().index;
 assert.throws(()=>d.registerTeam({...base,models:[model(0),model(0)]}),/SESSION_INDEX_PROFILE_INVALID/);
 assert.equal(d.count(),0);
 const c=fixture({newId:()=> 'duplicate-id'}).index;
 assert.throws(()=>c.registerTeam(base),/SESSION_INDEX_ID_COLLISION/);
 assert.equal(c.count(),0);
});
test('revoke and expiry isolate individual model sessions',()=>{
 const {index,setTime}=fixture(),[a,b]=index.registerTeam(base);
 assert.throws(()=>index.revoke({scope:other,sessionId:a.sessionId}),/SESSION_INDEX_SCOPE_MISMATCH/);
 index.revoke({scope,sessionId:a.sessionId});
 assert.throws(()=>index.resolve(lookup(a,model(0))),/SESSION_INDEX_SCOPE_MISMATCH/);
 assert.equal(index.resolve(lookup(b,model(1))).sessionId,b.sessionId);
 setTime(200);assert.equal(index.count(),0);
 assert.throws(()=>index.resolve(lookup(b,model(1))),/SESSION_INDEX_SCOPE_MISMATCH/);
});
test('parallel independent session lookups retain their model identities',async()=>{
 const {index}=fixture(),models=Array.from({length:6},(_,i)=>model(i)),sessions=index.registerTeam({...base,models});
 let active=0,peak=0;
 const result=await Promise.all(sessions.map(async(s,i)=>{
   const before=index.resolve(lookup(s,models[i]));active++;peak=Math.max(peak,active);
   await new Promise(resolve=>setImmediate(resolve));
   active--;return index.resolve(lookup(before,models[i])).modelId;
 }));
 assert.equal(peak,6);assert.deepEqual(result,models.map(m=>m.modelId));
 // Overlap is asynchronous reference lookup only, not model execution.
});

const teamClient={client:{clientId:'fixture-client',tenantId:'fixture-tenant'}};
const teamRequest={modelIds:['fixture-0','fixture-1'],parentTurnId:'fixture-turn'};
const teamGenerate=(s,overrides={})=>({...request(s.modelId,s.sessionId),parentTurnId:teamRequest.parentTurnId,...overrides});
test('original provider candidate activates two independent qualified sessions and dispatches both concurrently to existing executor boundary',async t=>{
 let active=0,peak=0,release;
 const barrier=new Promise(resolve=>{release=resolve;});
 const {provider,dispatch}=await currentProvider({execute:async()=>{
   active++;peak=Math.max(active,peak);if(active===2)release();
   let timer;try{await Promise.race([barrier,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('TEAM_OVERLAP_NOT_OBSERVED')),1000);})]);}
   finally{clearTimeout(timer);active--;}
   throw new Error('DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION');
 }});
 const team=await provider.activateTeam(teamRequest,teamClient);
 assert.equal(team.activation,'SELECTED_NO_MODEL_EXECUTION');assert.equal(team.productionAccepted,false);
 assert.equal(new Set(team.sessions.map(s=>s.sessionId)).size,2);
 const results=await Promise.allSettled(team.sessions.map(s=>provider.generate(teamGenerate(s),teamClient)));
 assert.ok(results.every(r=>r.status==='rejected'&&r.reason.message==='DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION'));
 assert.equal(peak,2);assert.equal(dispatch.length,2);
 assert.deepEqual(dispatch.map(s=>s.sessionId).sort(),team.sessions.map(s=>s.sessionId).sort());
 t.diagnostic('Two provider-issued model sessions reached overlapping synthetic executor calls. Real model inference NOT_EXECUTED.');
});
test('team activation fails closed without authenticated tenant or qualified complete selection',async()=>{
 const {provider,dispatch}=await currentProvider();
 await assert.rejects(provider.activateTeam(teamRequest,{client:{clientId:'fixture-client'}}),/AUTHENTICATED_TENANT_REQUIRED/);
 await assert.rejects(provider.activateTeam({...teamRequest,modelIds:['fixture-0','missing-model']},teamClient),/MODEL_NOT_QUALIFIED/);
 await assert.rejects(provider.activateTeam({...teamRequest,modelIds:['fixture-0','fixture-0']},teamClient),/TEAM_INVALID/);
 assert.equal(dispatch.length,0);
});
test('team generation rejects wrong tenant, client, model, turn or session and preserves valid member',async()=>{
 const {provider,dispatch}=await currentProvider(),{sessions:[a,b]}=await provider.activateTeam(teamRequest,teamClient);
 for(const [req,client] of [
  [teamGenerate(a),{client:{...teamClient.client,tenantId:'other-tenant'}}],
  [teamGenerate(a),{client:{...teamClient.client,clientId:'other-client'}}],
  [teamGenerate(a,{modelId:b.modelId}),teamClient],
  [teamGenerate(a,{parentTurnId:'other-turn'}),teamClient],
  [teamGenerate(a,{sessionId:'invented-session'}),teamClient]]){
   await assert.rejects(provider.generate(req,client),/SESSION_INDEX_SCOPE_MISMATCH/);
 }
 assert.equal(dispatch.length,0);
 await assert.rejects(provider.generate(teamGenerate(b),teamClient),/DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION/);
 assert.equal(dispatch.length,1);
});
test('revocation and cancellation prevent stale team output',async()=>{
 let provider,session;
 const f=await currentProvider({execute:async()=>{provider.revokeTeamSession({sessionId:session.sessionId},teamClient);return {};}});
 provider=f.provider;
 session=(await provider.activateTeam(teamRequest,teamClient)).sessions[0];
 await assert.rejects(provider.generate(teamGenerate(session),teamClient),/SESSION_INDEX_SCOPE_MISMATCH/);
 assert.equal(f.dispatch.length,1);
 await assert.rejects(provider.generate(teamGenerate(session),teamClient),/SESSION_INDEX_SCOPE_MISMATCH/);
 const ctl=new AbortController();ctl.abort();
 await assert.rejects(provider.activateTeam(teamRequest,{...teamClient,signal:ctl.signal}),/GPU_PROVIDER_CANCELLED/);
});

test('single-model selection requires tenant and isolates same client across tenants',async()=>{
 const {provider,dispatch}=await currentProvider(),a=principal('shared-client'),b={client:{clientId:'shared-client',tenantId:'tenant-b'}};
 await assert.rejects(provider.activateModel({modelId:'fixture-0'},{client:{clientId:'shared-client'}}),/AUTHENTICATED_TENANT_REQUIRED/);
 const sa=await provider.activateModel({modelId:'fixture-0'},a);
 await assert.rejects(provider.generate(request('fixture-0',sa.sessionId),b),/MODEL_NOT_ACTIVE/);
 const sb=await provider.activateModel({modelId:'fixture-0'},b);
 assert.notEqual(sa.sessionId,sb.sessionId);
 await assert.rejects(provider.generate(request('fixture-0',sa.sessionId),b),/SESSION_MISMATCH/);
 await assert.rejects(provider.generate(request('fixture-0',sa.sessionId),{client:{clientId:'shared-client'}}),/AUTHENTICATED_TENANT_REQUIRED/);
 assert.equal(dispatch.length,0);
 await assert.rejects(provider.generate(request('fixture-0',sa.sessionId),a),/DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION/);
 await assert.rejects(provider.generate(request('fixture-0',sb.sessionId),b),/DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION/);
 assert.deepEqual(dispatch.map(x=>x.sessionId),[sa.sessionId,sb.sessionId]);
});
