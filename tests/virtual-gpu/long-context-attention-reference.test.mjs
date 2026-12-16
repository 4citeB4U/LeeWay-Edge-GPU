/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.EDGE_GPU.LONG_CONTEXT.REFERENCE.TEST
TAG: LEEWAY.DIRECTIVE061.P05.ONLINE_ATTENTION_REFERENCE.TEST.V1
5WH: WHAT = Exercise ordered paged single-query attention including 1M and 10M positions.
WHY = Establish bounded mathematical evidence, not model context qualification.
WHO = ChatGPT outside engineering support; WHERE = original LeeWay-Edge-GPU.
WHEN = 2026-12-16; HOW = Node test runner, independent dense oracle and synthetic streams.
LICENSE = Existing MIT terms.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {attentionReference} from '../../core/long-context-attention-reference.mjs';

async function* pages(keys,values,dim,size) {
  const n=keys.length/dim;
  for(let start=0;start<n;start+=size){
    const count=Math.min(size,n-start);
    yield {start,count,keys:Float64Array.from(keys.slice(start*dim,(start+count)*dim)),
      values:Float64Array.from(values.slice(start*dim,(start+count)*dim))};
  }
}
function dense(query,keys,values,scale) {
  const d=query.length,n=keys.length/d,scores=Array.from({length:n},(_,i)=>
    query.reduce((s,q,j)=>s+q*keys[i*d+j],0)*scale);
  const m=Math.max(...scores),w=scores.map(s=>Math.exp(s-m));
  const sum=w.reduce((a,b)=>a+b,0);
  return Array.from({length:d},(_,j)=>w.reduce((a,x,i)=>a+x*values[i*d+j],0)/sum);
}
function close(a,b,tol=1e-11){assert.equal(a.length,b.length);a.forEach((x,i)=>assert.ok(Math.abs(x-b[i])<=tol*Math.max(1,Math.abs(b[i])),`dimension ${i}: ${x} != ${b[i]}`));}
const q=Float64Array.of(1,-2,0.5),k=Array.from({length:99},(_,i)=>Math.sin(i)*8),v=Array.from({length:99},(_,i)=>Math.cos(i)*3);
test('dense stable oracle, page partition invariance, nonuniform scores',async()=>{
  const oracle=dense(q,k,v,1/Math.sqrt(3));
  for(const size of [1,2,7,16,33]){
    const r=await attentionReference({query:q,pages:pages(k,v,3,size),expectedPositions:33,maxPagePositions:size});
    close(r.output,oracle);assert.equal(r.positionsProcessed,33);
    assert.equal(r.pageCount,Math.ceil(33/size));assert.equal(r.productionQualified,false);
  }
});
test('numerical stability at extreme score spread',async()=>{
 const query=Float64Array.of(1),keys=[-10000,10000,9999],values=[1,2,4];
 const r=await attentionReference({query,pages:pages(keys,values,1,1),expectedPositions:3});
 close(r.output,dense(query,keys,values,1));
});
for(const n of [1_000_000,10_000_000]){
 test(`synthetic single-query scan of ${n} positions with bounded pages`,async t=>{
   const size=4096,keys=new Float64Array(size),values=new Float64Array(size);
   async function* stream(){
     for(let start=0;start<n;start+=size){
       const count=Math.min(size,n-start);
       // All scores equal: oracle is arithmetic mean of the known sequence.
       for(let j=0;j<count;j++)values[j]=start+j;
       yield {start,count,keys:keys.subarray(0,count),values:values.subarray(0,count)};
     }
   }
   const started=performance.now();
   const r=await attentionReference({query:Float64Array.of(1),pages:stream(),expectedPositions:n});
   close(r.output,[(n-1)/2]);assert.equal(r.positionsProcessed,n);
   assert.equal(r.pageCount,Math.ceil(n/size));assert.equal(r.largestPagePositions,size);
   assert.equal(r.accumulatorBytes,8);assert.equal(r.modelInferenceExecuted,false);
   assert.equal(r.physicalGpuExecuted,false);assert.equal(r.productionQualified,false);
   t.diagnostic(JSON.stringify({classification:r.classification,positions:r.positionsProcessed,
     pages:r.pageCount,syntheticPageBufferBytes:keys.byteLength+values.byteLength,
     accumulatorBytes:r.accumulatorBytes,elapsedMs:Number((performance.now()-started).toFixed(3)),
     modelInferenceExecuted:false,productionQualified:false}));
 });
}
async function* bad(start=0,key=1,count=1){yield {start,count,keys:Float64Array.of(key),values:Float64Array.of(2)};}
test('reject gap or reorder',async()=>{await assert.rejects(attentionReference({query:Float64Array.of(1),pages:bad(1),expectedPositions:1}),/REFERENCE_PAGE_INVALID/);});
test('reject incomplete stream',async()=>{await assert.rejects(attentionReference({query:Float64Array.of(1),pages:bad(),expectedPositions:2}),/REFERENCE_INCOMPLETE/);});
test('reject nonfinite data',async()=>{await assert.rejects(attentionReference({query:Float64Array.of(1),pages:bad(0,NaN),expectedPositions:1}),/REFERENCE_NONFINITE/);});
test('reject shape mismatch',async()=>{await assert.rejects(attentionReference({query:Float64Array.of(1),pages:bad(0,1,2),expectedPositions:2}),/REFERENCE_PAGE_INVALID/);});
test('reject capacity beyond candidate profile',async()=>{await assert.rejects(attentionReference({query:Float64Array.of(1),pages:bad(),expectedPositions:10_000_001}),/REFERENCE_PROFILE_INVALID/);});
test('reject cancellation between pages',async()=>{
 const ctl=new AbortController();
 async function* stream(){yield {start:0,count:1,keys:Float64Array.of(1),values:Float64Array.of(2)};ctl.abort();yield {start:1,count:1,keys:Float64Array.of(1),values:Float64Array.of(3)};}
 await assert.rejects(attentionReference({query:Float64Array.of(1),pages:stream(),expectedPositions:2,signal:ctl.signal}),/REFERENCE_CANCELLED/);
});

// Partitioned reference extension: actual worker threads on a hosted runner,
// not enrolled CPU Matrix resources or production execution.
import {Worker} from 'node:worker_threads';
import {attentionPartitionReference,reduceAttentionPartitions} from '../../core/long-context-attention-reference.mjs';
const moduleUrl=new URL('../../core/long-context-attention-reference.mjs',import.meta.url).href;
const workerCode=`
const {parentPort,workerData,threadId}=require('node:worker_threads');
(async()=>{
 const {attentionPartitionReference}=await import(workerData.moduleUrl);
 const {start,count}=workerData,size=4096;
 const keys=new Float64Array(size),values=new Float64Array(size);
 async function* pages(){
   for(let offset=0;offset<count;offset+=size){
     const n=Math.min(size,count-offset),p=start+offset;
     for(let j=0;j<n;j++){keys[j]=[-100,0,1,100][(p+j)%4];values[j]=p+j;}
     yield {start:p,count:n,keys:keys.subarray(0,n),values:values.subarray(0,n)};
   }
 }
 const partial=await attentionPartitionReference({query:Float64Array.of(1),startPosition:start,expectedPositions:count,pages:pages()});
 parentPort.postMessage({partial,threadId,pageBufferBytes:keys.byteLength+values.byteLength});
})().catch(e=>{throw e;});`;
async function runWorker(start,count){
 const worker=new Worker(workerCode,{eval:true,workerData:{moduleUrl,start,count}});
 try{return await new Promise((resolve,reject)=>{
   worker.once('message',resolve);worker.once('error',reject);
   worker.once('exit',code=>reject(new Error('Worker exited before result: '+code)));
 });}finally{await worker.terminate();}
}
function periodicOracle(n){
 let denominator=0,numerator=0;
 for(let residue=0;residue<4;residue++){
   const count=Math.max(0,Math.floor((n-1-residue)/4)+1),w=Math.exp([-100,0,1,100][residue]-100);
   denominator+=count*w;
   numerator+=w*count*(residue+2*(count-1));
 }
 return numerator/denominator;
}
for(const n of [1_000_000,10_000_000]){
 test('four actual hosted worker threads reduce '+n+' synthetic positions',async t=>{
   const started=performance.now(),width=n/4;
   const result=await Promise.all(Array.from({length:4},(_,i)=>runWorker(i*width,width)));
   assert.equal(new Set(result.map(x=>x.threadId)).size,4);
   const reduced=reduceAttentionPartitions({query:Float64Array.of(1),expectedPositions:n,partitions:result.map(x=>x.partial)});
   close(reduced.output,[periodicOracle(n)]);
   assert.equal(reduced.positionsProcessed,n);assert.equal(reduced.partitionCount,4);
   assert.equal(reduced.productionQualified,false);assert.equal(reduced.modelInferenceExecuted,false);
   assert.ok(result.every(x=>x.pageBufferBytes===65536));
   t.diagnostic(JSON.stringify({classification:reduced.classification,positions:n,workerThreads:4,
    pages:result.reduce((a,x)=>a+x.partial.pageCount,0),pageBuffersBytesTotal:result.reduce((a,x)=>a+x.pageBufferBytes,0),
    elapsedMs:Number((performance.now()-started).toFixed(3)),oracle:periodicOracle(n),observed:reduced.output[0],
    modelInferenceExecuted:false,productionQualified:false}));
 });
}
test('partition reduction agrees with multidimensional dense oracle',async()=>{
 const states=[];
 for(const [start,count] of [[0,5],[5,13],[18,15]]){
   async function* partPages(){
     for await(const page of pages(k.slice(start*3,(start+count)*3),v.slice(start*3,(start+count)*3),3,4))yield {...page,start:page.start+start};
   }
   states.push(await attentionPartitionReference({query:q,startPosition:start,expectedPositions:count,pages:partPages()}));
 }
 close(reduceAttentionPartitions({query:q,expectedPositions:33,partitions:states}).output,dense(q,k,v,1/Math.sqrt(3)));
});
async function twoParts(){
 return Promise.all([0,1].map(start=>attentionPartitionReference({query:Float64Array.of(1),startPosition:start,expectedPositions:1,pages:bad(start)})));
}
test('reduction rejects duplicate, reordered, missing and invalid statistics',async()=>{
 const [a,b]=await twoParts(),run=partitions=>reduceAttentionPartitions({query:Float64Array.of(1),expectedPositions:2,partitions});
 for(const candidate of [[a,a],[b,a],[a,{...b,query:[2]}],[a,{...b,scale:2}],[a,{...b,denominator:0}],[a,{...b,numerator:[Infinity]}]])
   assert.throws(()=>run(candidate),/REFERENCE_PARTITION_INVALID/);
 assert.throws(()=>run([a]),/REFERENCE_INCOMPLETE/);
});
test('reduction rejects cancelled execution',async()=>{
 const partitions=await twoParts(),ctl=new AbortController();ctl.abort();
 assert.throws(()=>reduceAttentionPartitions({query:Float64Array.of(1),expectedPositions:2,partitions,signal:ctl.signal}),/REFERENCE_CANCELLED/);
});
