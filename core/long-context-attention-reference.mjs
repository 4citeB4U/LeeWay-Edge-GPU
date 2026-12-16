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
export async function attentionReference({query, pages, expectedPositions, maxPagePositions=4096, scale, signal}={}) {
  if (!finiteVector(query) || !integer(query.length,1,256) ||
      !integer(expectedPositions,1,10_000_000) || !integer(maxPagePositions,1,4096) ||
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
    if (!page || page.start !== positions || !integer(page.count,1,maxPagePositions) ||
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
  const output=Array.from(acc,v=>v/denominator);
  if(!output.every(Number.isFinite)) fail('REFERENCE_NONFINITE');
  return {classification:'SINGLE_QUERY_REFERENCE_ONLY',output,positionsProcessed:positions,pageCount,
    largestPagePositions:largestPage,accumulatorBytes:acc.byteLength,
    physicalGpuExecuted:false,modelInferenceExecuted:false,productionQualified:false};
}
