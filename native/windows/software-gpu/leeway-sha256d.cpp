/*
LEEWAY HEADER — DO NOT REMOVE
REGION: LEEWAY.LCE.NATIVE.SHA256D
TAG: LEEWAY_SHA256D_BATCH_V1
WHAT: First-party bounded SHA256d batch mathematics.
WHY: Reuse invariant header computation and borrowed memory.
WHO: Creator-authorized LeeWay engineering.
WHERE: Existing LCE native source.
WHEN: 2026-12-01.
HOW: Exact unsigned arithmetic and cached SHA256 midstate.
AUTHORITY: Computational candidate only; no execution grant.
LICENSE: Existing LeeWay repository terms.
*/

#include <cstdint>
#include <cstddef>
#include <cstring>

#if defined(_WIN32)
#define LW_EXPORT __declspec(dllexport)
#else
#define LW_EXPORT __attribute__((visibility("default")))
#endif

namespace {

constexpr uint32_t K[64] = {
0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
0x983e5152,
0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,
0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,
0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,
0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,
0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
};
constexpr uint32_t IV[8] = {0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19};
uint32_t rr(uint32_t x,unsigned n){return(x>>n)|(x<<(32-n));}
uint32_t load(const uint8_t*p){return(uint32_t(p[0])<<24)|(uint32_t(p[1])<<16)|(uint32_t(p[2])<<8)|uint32_t(p[3]);}
void store(uint8_t*p,uint32_t x){for(unsigned i=0;i<4;++i)p[i]=static_cast<uint8_t>(x>>(24-8*i));}
uint32_t swap(uint32_t x){return(x>>24)|((x>>8)&0xff00u)|((x<<8)&0xff0000u)|(x<<24);}
void compress(uint32_t*s,const uint32_t*input){
 uint32_t w[16];std::memcpy(w,input,sizeof w);uint32_t a=s[0],b=s[1],c=s[2],d=s[3],e=s[4],f=s[5],g=s[6],h=s[7];
 for(unsigned i=0;i<64;++i){unsigned j=i&15u;if(i>=16){uint32_t x=w[(i-15)&15u],y=w[(i-2)&15u];w[j]+=(rr(x,7)^rr(x,18)^(x>>3))+w[(i-7)&15u]+(rr(y,17)^rr(y,19)^(y>>10));}uint32_t t1=h+(rr(e,6)^rr(e,11)^rr(e,25))+((e&f)^(~e&g))+K[i]+w[j],t2=(rr(a,2)^rr(a,13)^rr(a,22))+((a&b)^(a&c)^(b&c));h=g;g=f;f=e;e=d+t1;d=c;c=b;b=a;a=t1+t2;}s[0]+=a;s[1]+=b;s[2]+=c;s[3]+=d;s[4]+=e;s[5]+=f;s[6]+=g;s[7]+=h;
}
}

extern "C" LW_EXPORT int leeway_sha256d_batch_v1(const uint8_t*header,size_t header_bytes,uint32_t start,uint32_t count,uint8_t*output,size_t output_bytes){
 if(!header||!output||header_bytes!=80||count==0||count>65536u||uint64_t(start)+count>0x100000000ULL||output_bytes<size_t(count)*32u)return 1;
 const auto in=reinterpret_cast<std::uintptr_t>(header),out=reinterpret_cast<std::uintptr_t>(output);const size_t used=size_t(count)*32u;if((out>=in&&out-in<80u)||(in>out&&in-out<used))return 1;
 uint32_t mid[8],first[16],tail[16]={},second[16]={};std::memcpy(mid,IV,sizeof mid);for(unsigned i=0;i<16;++i)first[i]=load(header+4*i);compress(mid,first);for(unsigned i=0;i<3;++i)tail[i]=load(header+64+4*i);tail[4]=0x80000000u;tail[15]=640u;second[8]=0x80000000u;second[15]=256u;
 for(uint32_t i=0;i<count;++i){uint32_t state[8];std::memcpy(state,mid,sizeof state);tail[3]=swap(start+i);compress(state,tail);std::memcpy(second,state,sizeof state);std::memcpy(state,IV,sizeof state);compress(state,second);for(unsigned j=0;j<8;++j)store(output+size_t(i)*32u+4*j,state[j]);}
 return 0;
}
