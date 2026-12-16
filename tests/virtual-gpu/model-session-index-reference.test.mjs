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

async function currentProvider(){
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
     throw new Error('DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION');}});
 return {provider,dispatch};
}
const principal=clientId=>({client:{clientId}});
const request=(modelId,sessionId)=>({modelId,prompt:'a',maxNewTokens:1,sessionId});
test('current original provider reproduces one-client activation eviction',async t=>{
 const {provider,dispatch}=await currentProvider(),client=principal('fixture-client');
 await provider.activateModel({modelId:'fixture-0'},client);
 await provider.activateModel({modelId:'fixture-1'},client);
 await assert.rejects(provider.generate(request('fixture-0','diagnostic-session'),client),/GPU_PROVIDER_MODEL_NOT_ACTIVE/);
 await assert.rejects(provider.generate(request('fixture-1','diagnostic-session'),client),/DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION/);
 assert.equal(dispatch.length,1);
 t.diagnostic('CURRENT_LIMIT_REPRODUCED: second model activation evicts first for same client');
});
test('current original provider forwards caller-selected session before deeper execution boundary',async t=>{
 const {provider,dispatch}=await currentProvider(),client=principal('fixture-client');
 const selected=await provider.activateModel({modelId:'fixture-0'},client);
 assert.equal(selected.sessionId,undefined);
 await assert.rejects(provider.generate(request('fixture-0','caller-chosen-session'),client),/DIAGNOSTIC_STOP_BEFORE_MODEL_EXECUTION/);
 assert.equal(dispatch[0].sessionId,'caller-chosen-session');
 t.diagnostic('CURRENT_LIMIT_REPRODUCED: provider activation does not return its internal session; caller value reaches executor boundary; deeper admission NOT TESTED');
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
