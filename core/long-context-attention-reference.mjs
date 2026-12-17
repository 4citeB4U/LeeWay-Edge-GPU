/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.EDGE_GPU.LONG_CONTEXT.REFERENCE
TAG: LEEWAY.DIRECTIVE061.P05.ONLINE_ATTENTION_REFERENCE.V1
5WH:
WHAT = Bounded-memory exact single-query attention over ordered K/V pages.
WHY = Validate the mathematical primitive required by million-position context.
WHO = ChatGPT outside engineering support, Creator-directed review candidate.
WHERE = core/long-context-attention-reference.mjs in LeeWay-Edge-GPU.
WHEN = 2026-12-16.
HOW = Numerically stable streaming softmax; no full cache allocation or provider admission.
LICENSE = Existing repository MIT terms.
AUTHORITY = REFERENCE ONLY; no Formula, grant, scheduler or production provider.
*/
const fail = code => { throw new Error(code); };
const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const vector = v => v instanceof Float32Array || v instanceof Float64Array;
const finiteVector = v => vector(v) && v.every(Number.isFinite);

// This consumes already-positioned keys/values for ONE query and ONE head.
// Caller-owned page source must enforce causal position, ownership and admission.
// No tokenizer, model, positional encoding, durable cache or grant is fabricated here.
async function scanPartition({query, pages, startPosition=0, expectedPositions, maxPagePositions=4096, scale, signal}={}) {
  if (!finiteVector(query) || !integer(query.length,1,256) ||
      !integer(expectedPositions,1,10_000_000) || !integer(startPosition,0,10_000_000-expectedPositions) || !integer(maxPagePositions,1,4096) ||
      !pages || typeof pages[Symbol.asyncIterator] !== 'function') fail('REFERENCE_PROFILE_INVALID');
  const dim = query.length;
  const q = Float64Array.from(query);
  const factor = scale === undefined ? 1/Math.sqrt(dim) : scale;
  if (!Number.isFinite(factor) || factor <= 0) fail('REFERENCE_SCALE_INVALID');
  const acc = new Float64Array(dim);
  let max = -Infinity, denominator = 0, positions = 0, pageCount = 0, largestPage = 0;
  const checkAbort = () => { if (signal?.aborted) fail('REFERENCE_CANCELLED'); };
  checkAbort();
  for await (const page of pages) {
    checkAbort();
    if (!page || page.start !== startPosition+positions || !integer(page.count,1,maxPagePositions) ||
        page.count > expectedPositions-positions || !vector(page.keys) || !vector(page.values) ||
        page.keys.length !== page.count*dim || page.values.length !== page.count*dim)
      fail('REFERENCE_PAGE_INVALID');
    const {keys, values, count} = page;
    largestPage = Math.max(largestPage, count);
    for (let i=0; i<count; i++) {
      if ((i & 255) === 0) checkAbort();
      const offset=i*dim;
      let score=0;
      for (let j=0;j<dim;j++) {
        const k=keys[offset+j], v=values[offset+j];
        if (!Number.isFinite(k) || !Number.isFinite(v)) fail('REFERENCE_NONFINITE');
        score += q[j]*k;
      }
      score *= factor;
      if (!Number.isFinite(score)) fail('REFERENCE_NONFINITE');
      const nextMax=Math.max(max,score);
      const priorWeight=Math.exp(max-nextMax), weight=Math.exp(score-nextMax);
      denominator=denominator*priorWeight+weight;
      for(let j=0;j<dim;j++) acc[j]=acc[j]*priorWeight+values[offset+j]*weight;
      max=nextMax;
    }
    positions+=count;pageCount++;
  }
  checkAbort();
  if (positions!==expectedPositions || !Number.isFinite(denominator) || denominator<=0)
    fail('REFERENCE_INCOMPLETE');
  return {start:startPosition,count:positions,query:Array.from(q),scale:factor,max,denominator,numerator:Array.from(acc),pageCount,largestPage,accumulatorBytes:acc.byteLength};
}

export async function attentionReference(options) {
  const {count:positions,denominator,numerator,pageCount,largestPage,accumulatorBytes}=await scanPartition({...options,startPosition:0});
  const output=numerator.map(v=>v/denominator);
  if(!output.every(Number.isFinite)) fail('REFERENCE_NONFINITE');
  return {classification:'SINGLE_QUERY_REFERENCE_ONLY',output,positionsProcessed:positions,pageCount,
    largestPagePositions:largestPage,accumulatorBytes,
    physicalGpuExecuted:false,modelInferenceExecuted:false,productionQualified:false};
}

// Mathematical reference state only. An actual worker result needs independent
// authentication and task/page/hash binding by the existing governed scheduler.
export async function attentionPartitionReference(options) {
  const state=await scanPartition(options);
  if (!state.numerator.every(Number.isFinite)) fail('REFERENCE_NONFINITE');
  return {classification:'ATTENTION_PARTITION_REFERENCE_ONLY',...state};
}

// Merge stable sufficient statistics, not per-partition normalized outputs.
// Partitions must cover each position exactly once in canonical order.
export function reduceAttentionPartitions({query,scale,expectedPositions,partitions,signal}={}) {
  if(!finiteVector(query)||!integer(query.length,1,256)||
     !integer(expectedPositions,1,10_000_000)||!Array.isArray(partitions)||
     !integer(partitions.length,1,4096)) fail('REFERENCE_REDUCTION_PROFILE_INVALID');
  const q=Array.from(query),factor=scale===undefined?1/Math.sqrt(q.length):scale;
  if(!Number.isFinite(factor)||factor<=0) fail('REFERENCE_SCALE_INVALID');
  let max=-Infinity,denominator=0,positions=0;
  const numerator=new Float64Array(q.length);
  for(const part of partitions){
    if(signal?.aborted)fail('REFERENCE_CANCELLED');
    if(part?.classification!=='ATTENTION_PARTITION_REFERENCE_ONLY'||
      part.start!==positions||!integer(part.count,1,expectedPositions-positions)||
      !Array.isArray(part.query)||part.query.length!==q.length||!part.query.every((x,i)=>x===q[i])||
      part.scale!==factor||!Number.isFinite(part.max)||
      !Number.isFinite(part.denominator)||part.denominator<1||part.denominator>part.count||
      !Array.isArray(part.numerator)||part.numerator.length!==q.length||
      !part.numerator.every(Number.isFinite)) fail('REFERENCE_PARTITION_INVALID');
    const nextMax=Math.max(max,part.max),a=Math.exp(max-nextMax),b=Math.exp(part.max-nextMax);
    denominator=denominator*a+part.denominator*b;
    for(let j=0;j<q.length;j++)numerator[j]=numerator[j]*a+part.numerator[j]*b;
    max=nextMax;positions+=part.count;
  }
  if(signal?.aborted)fail('REFERENCE_CANCELLED');
  if(positions!==expectedPositions||!Number.isFinite(denominator)||denominator<=0)fail('REFERENCE_INCOMPLETE');
  const output=Array.from(numerator,x=>x/denominator);
  if(!output.every(Number.isFinite))fail('REFERENCE_NONFINITE');
  return {classification:'PARTITIONED_SINGLE_QUERY_REFERENCE_ONLY',output,positionsProcessed:positions,
    partitionCount:partitions.length,accumulatorBytes:numerator.byteLength,
    physicalGpuExecuted:false,modelInferenceExecuted:false,productionQualified:false};
}
