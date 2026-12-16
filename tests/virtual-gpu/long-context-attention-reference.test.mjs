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

// Host filesystem fixture: actual byte storage and fresh-process readback.
// Not canonical Storage Matrix, LDWMD or trained-model K/V.
import {mkdtemp,writeFile,readFile,rm,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {verifiedKvPagesReference} from '../../core/long-context-page-source-reference.mjs';
const shaBytes=b=>createHash('sha256').update(b).digest('hex');
const pageModuleUrl=new URL('../../core/long-context-page-source-reference.mjs',import.meta.url).href;
const manifestFor=(dimension,expectedPositions,pagePositions,pages)=>({schema:'leeway.gpu.kv-page-reference.v1',encoding:'FP32_LE_K_THEN_V',dimension,expectedPositions,pagePositions,pages});
const encodeManifest=m=>Buffer.from(JSON.stringify(m));
const markerPosition=543210;
test('one million 128-dimensional FP32 K/V positions persisted and read by fresh process', {timeout:240000}, async t=>{
 const dir=await mkdtemp(join(tmpdir(),'leeway-reference-kv-'));
 try{
   const started=performance.now(),n=1_000_000,d=128,size=4096,entries=[];
   let written=0,maxPageBytes=0;
   for(let start=0;start<n;start+=size){
     const count=Math.min(size,n-start),elements=count*d;
     const floats=new Float32Array(elements*2);
     for(let i=0;i<count;i++){
       const pos=start+i,score=pos===markerPosition?20:(pos%8)-4;
       for(let j=0;j<d;j++){
         floats[i*d+j]=(j%2===0?1:-1)*score/d;
         floats[elements+i*d+j]=pos+j/8;
       }
     }
     const bytes=Buffer.from(floats.buffer);
     const f=await open(join(dir,'page-'+entries.length+'.bin'),'wx');
     try{await f.writeFile(bytes);await f.sync();}finally{await f.close();}
     entries.push({start,count,sha256:shaBytes(bytes)});
     written+=bytes.byteLength;maxPageBytes=Math.max(maxPageBytes,bytes.byteLength);
   }
   const manifestBytes=encodeManifest(manifestFor(d,n,size,entries)),manifestSha256=shaBytes(manifestBytes);
   const mf=await open(join(dir,'manifest.json'),'wx');
   try{await mf.writeFile(manifestBytes);await mf.sync();}finally{await mf.close();}
   const writeMs=performance.now()-started;
   const childCode=`
     import {readFile} from 'node:fs/promises';
     import {join} from 'node:path';
     import {performance} from 'node:perf_hooks';
     const [dir,manifestSha256,pageUrl,attentionUrl]=process.argv.slice(1);
     const {verifiedKvPagesReference}=await import(pageUrl);
     const {attentionReference}=await import(attentionUrl);
     const query=Float64Array.from({length:128},(_,i)=>i%2===0?1:-1);
     // ROBERT: interrupt a real file-backed million-position scan midway,
     // then start a fresh verified scan from the same manifest. This is not a durable resume.
     const ctl=new AbortController();
     const manifestBytes=await readFile(join(dir,'manifest.json'));
     let interruptedBytes=0,interruptedReads=0,lateReject;
     const interruptedPages=verifiedKvPagesReference({manifestBytes,manifestSha256,signal:ctl.signal,
       readPage:async (index,entry)=>{
         const b=await readFile(join(dir,'page-'+index+'.bin'));
         interruptedReads++;interruptedBytes+=b.byteLength;
         if(index===122){
           if(entry.signal!==ctl.signal)throw new Error('SIGNAL_NOT_PROPAGATED');
           queueMicrotask(()=>ctl.abort());
           return new Promise((_resolve,reject)=>{lateReject=reject;});
         }
         return b;
       }});
     let interruptedOutput=false,interruptedCode;
     try{
       await attentionReference({query,pages:interruptedPages,expectedPositions:1000000,scale:1,signal:ctl.signal});
       interruptedOutput=true;
     }catch(e){interruptedCode=e.message;}
     if(interruptedCode!=='PAGE_SOURCE_CANCELLED'||interruptedOutput||interruptedReads!==123)
       throw new Error('MILLION_POSITION_INTERRUPTION_FAILED: '+interruptedCode);
     lateReject(new Error('late backing failure'));
     await new Promise(resolve=>setImmediate(resolve));
     if(!(await interruptedPages.next()).done)throw new Error('INTERRUPTED_READER_NOT_CLOSED');
     let bytesRead=0;
     const pages=verifiedKvPagesReference({manifestBytes:await readFile(join(dir,'manifest.json')),manifestSha256,
       readPage:async index=>{const b=await readFile(join(dir,'page-'+index+'.bin'));bytesRead+=b.byteLength;return b;}});
     const begin=performance.now();
     const result=await attentionReference({query,pages,expectedPositions:1000000,scale:1});
     console.log(JSON.stringify({pid:process.pid,bytesRead,readAndAttentionMs:performance.now()-begin,interruptedBytes,interruptedReads,interruptedCode,interruptedOutput,...result}));
   `;
   const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',childCode,dir,manifestSha256,pageModuleUrl,moduleUrl],{timeout:180000,maxBuffer:1024*1024});
   const result=JSON.parse(stdout.trim());
   // Independent closed-form oracle: aggregate each periodic residue, then replace one score.
   let denominator=0,numerator=0;
   for(let r=0;r<8;r++){
     const count=Math.floor((n-1-r)/8)+1,w=Math.exp(r-4-20);
     denominator+=count*w;numerator+=w*count*(r+4*(count-1));
   }
   const delta=1-Math.exp(markerPosition%8-4-20);
   denominator+=delta;numerator+=delta*markerPosition;
   const oracle=Array.from({length:d},(_,j)=>numerator/denominator+j/8);
   close(result.output,oracle,1e-9);
   assert.notEqual(result.pid,process.pid);assert.equal(result.positionsProcessed,n);
   assert.equal(written,1_024_000_000);assert.equal(result.bytesRead,written);
   assert.equal(result.pageCount,Math.ceil(n/size));assert.equal(result.largestPagePositions,size);
   assert.equal(result.interruptedReads,123);assert.equal(result.interruptedBytes,123*size*d*8);
   assert.equal(result.interruptedCode,'PAGE_SOURCE_CANCELLED');assert.equal(result.interruptedOutput,false);
   assert.equal(result.accumulatorBytes,1024);assert.equal(result.modelInferenceExecuted,false);
   t.diagnostic(JSON.stringify({classification:'HOST_FILE_BACKED_SINGLE_HEAD_REFERENCE_ONLY',
     positions:n,dimension:d,pages:entries.length,bytesWritten:written,bytesRead:result.bytesRead,
     maxPageBytes,accumulatorBytes:result.accumulatorBytes,manifestSha256,
     separateProcess:true,writeMs:Number(writeMs.toFixed(3)),readAndAttentionMs:Number(result.readAndAttentionMs.toFixed(3)),
     interruptedReads:result.interruptedReads,interruptedBytes:result.interruptedBytes,interruptedCode:result.interruptedCode,
     interruptedOutput:result.interruptedOutput,freshFullScanVerified:true,
     maxAbsoluteError:Math.max(...result.output.map((x,i)=>Math.abs(x-oracle[i]))),
     markerPosition,oracleFirst:oracle[0],observedFirst:result.output[0],
     modelInferenceExecuted:false,productionQualified:false}));
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('verified page source rejects altered page, manifest, index, length and cancellation',async()=>{
 const page=Buffer.from(new Float32Array([1,2,3,4]).buffer);
 const manifest=manifestFor(1,2,2,[{start:0,count:2,sha256:shaBytes(page)}]);
 const bytes=encodeManifest(manifest),manifestSha256=shaBytes(bytes);
 const scan=(options={})=>attentionReference({query:Float64Array.of(1),expectedPositions:2,
   pages:verifiedKvPagesReference({manifestBytes:bytes,manifestSha256,readPage:async()=>page,...options})});
 const ok=await scan();close(ok.output,dense([1],[1,2],[3,4],1));
 await assert.rejects(scan({manifestSha256:'0'.repeat(64)}),/PAGE_SOURCE_MANIFEST_HASH_MISMATCH/);
 const altered=Buffer.from(page);altered[0]^=1;
 await assert.rejects(scan({readPage:async()=>altered}),/PAGE_SOURCE_PAGE_HASH_MISMATCH/);
 await assert.rejects(scan({readPage:async()=>page.subarray(0,-1)}),/PAGE_SOURCE_BYTE_LENGTH_INVALID/);
 const badIndex=encodeManifest({...manifest,pages:[{...manifest.pages[0],start:1}]});
 await assert.rejects(scan({manifestBytes:badIndex,manifestSha256:shaBytes(badIndex)}),/PAGE_SOURCE_PAGE_INDEX_INVALID/);
 const ctl=new AbortController();ctl.abort();
 await assert.rejects(scan({signal:ctl.signal}),/PAGE_SOURCE_CANCELLED/);
});

 
// ROBERT: cancellation while a backing read remains unresolved.
// This regression uses no actual provider, lease, or model inference.
test('verified page source cancels a stalled backing read without yielding',async()=>{
 const bytes=Buffer.from(new Float32Array([1,2]).buffer);
 const manifestBytes=encodeManifest(manifestFor(1,1,1,[{start:0,count:1,sha256:shaBytes(bytes)}]));
 const ctl=new AbortController();
 let observedSignal,lateReject,timer,readCalls=0;
 const reader=verifiedKvPagesReference({manifestBytes,manifestSha256:shaBytes(manifestBytes),signal:ctl.signal,
   readPage:(_index,entry)=>{
     readCalls++;
     observedSignal=entry.signal;
     queueMicrotask(()=>ctl.abort());
     return new Promise((_resolve,reject)=>{lateReject=reject;});
   }});
 try{
   const pending=reader.next();
   const deadline=new Promise((_resolve,reject)=>{timer=setTimeout(()=>reject(new Error('REFERENCE_CANCEL_STALLED')),500);});
   await assert.rejects(Promise.race([pending,deadline]),/PAGE_SOURCE_CANCELLED/);
   assert.equal(observedSignal,ctl.signal);
   assert.equal(readCalls,1);
   lateReject(new Error('late backing failure'));
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal((await reader.next()).done,true);
 }finally{
   clearTimeout(timer);
   lateReject?.(new Error('test cleanup'));
 }
});
