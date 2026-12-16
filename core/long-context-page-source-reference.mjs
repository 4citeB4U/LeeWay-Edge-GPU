/*
ROBERT — outside ChatGPT support; bounded cancellation review, 2026-12-16.
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.EDGE_GPU.LONG_CONTEXT.PAGE_SOURCE.REFERENCE
TAG: LEEWAY.DIRECTIVE061.P05.VERIFIED_KV_PAGES.V1
5WH:
WHAT = Read hash-bound FP32 K/V pages through an injected backing reader.
WHY = Qualify bounded byte movement and long-context reference math.
WHO = ChatGPT outside support, Creator-directed review candidate.
WHERE = Original LeeWay-Edge-GPU.
WHEN = 2026-12-16.
HOW = Verify a caller-pinned manifest and each page before yielding data.
LICENSE = Existing MIT terms.
AUTHORITY = REFERENCE ONLY; not Storage Matrix, LDWMD, Runtime or Veritas.
*/
const fail=code=>{throw new Error(code);};
const integer=(v,lo,hi)=>Number.isSafeInteger(v)&&v>=lo&&v<=hi;
const validHash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const littleEndian=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
// The expected digest must originate outside the data store. This reference
// verifies integrity, not authenticity, ownership, authorization or freshness.
export async function* verifiedKvPagesReference({manifestBytes,manifestSha256,readPage,signal}={}){
  const abort=()=>{if(signal?.aborted)fail('PAGE_SOURCE_CANCELLED');};
  abort();
  if(!(manifestBytes instanceof Uint8Array)||!integer(manifestBytes.byteLength,1,2*1024*1024)||
     !validHash(manifestSha256)||typeof readPage!=='function')fail('PAGE_SOURCE_PROFILE_INVALID');
  const snapshot=Uint8Array.from(manifestBytes);
  if(await digest(snapshot)!==manifestSha256)fail('PAGE_SOURCE_MANIFEST_HASH_MISMATCH');
  let manifest;
  try{manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(snapshot));}
  catch{fail('PAGE_SOURCE_MANIFEST_INVALID');}
  const {dimension,expectedPositions,pagePositions,pages}=manifest??{};
  if(manifest?.schema!=='leeway.gpu.kv-page-reference.v1'||manifest.encoding!=='FP32_LE_K_THEN_V'||
    !integer(dimension,1,256)||!integer(expectedPositions,1,10_000_000)||
    !integer(pagePositions,1,4096)||!Array.isArray(pages)||
    pages.length!==Math.ceil(expectedPositions/pagePositions)||pages.length>10000)fail('PAGE_SOURCE_MANIFEST_INVALID');
  let next=0;
  for(const entry of pages){
    if(entry?.start!==next||entry.count!==Math.min(pagePositions,expectedPositions-next)||
       !validHash(entry.sha256))fail('PAGE_SOURCE_PAGE_INDEX_INVALID');
    next+=entry.count;
  }
  if(next!==expectedPositions)fail('PAGE_SOURCE_PAGE_INDEX_INVALID');
  if(!littleEndian)fail('PAGE_SOURCE_HOST_ENDIAN_UNSUPPORTED');
  for(let index=0;index<pages.length;index++){
    abort();
    const entry=pages[index],elements=entry.count*dimension;
    // Cancellation stops this consumer's wait, not necessarily the provider's I/O.
    // The original provider must independently confirm cancellation and lease release.
    const read=()=>{abort();return readPage(index,{...entry,expectedBytes:elements*8,signal});};
    let source;
    if(signal){
      let onAbort;
      try{
        source=await new Promise((resolve,reject)=>{
          onAbort=()=>reject(new Error('PAGE_SOURCE_CANCELLED'));
          signal.addEventListener('abort',onAbort,{once:true});
          if(signal.aborted){onAbort();return;}
          // Keep rejection handling attached even if the provider settles after abort.
          Promise.resolve().then(read).then(resolve,reject);
        });
      }finally{
        if(onAbort)signal.removeEventListener('abort',onAbort);
      }
    }else{
      source=await read();
    }
    abort();
    if(!(source instanceof Uint8Array)||source.byteLength!==elements*8)fail('PAGE_SOURCE_BYTE_LENGTH_INVALID');
    // Own a stable bounded snapshot across asynchronous digest validation.
    const bytes=Uint8Array.from(source);
    if(await digest(bytes)!==entry.sha256)fail('PAGE_SOURCE_PAGE_HASH_MISMATCH');
    abort();
    const floats=new Float32Array(bytes.buffer);
    yield {start:entry.start,count:entry.count,keys:floats.subarray(0,elements),values:floats.subarray(elements)};
  }
}
