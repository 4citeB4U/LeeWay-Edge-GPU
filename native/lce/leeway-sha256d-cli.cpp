#include "leeway-sha256d.h"
#include <array>
#include <charconv>
#include <cstdint>
#include <iostream>
#include <string_view>
#include <vector>

namespace {
int hex(char c) { if(c>='0'&&c<='9')return c-'0'; if(c>='a'&&c<='f')return c-'a'+10; if(c>='A'&&c<='F')return c-'A'+10; return -1; }
bool number(std::string_view text,uint32_t& value){auto r=std::from_chars(text.data(),text.data()+text.size(),value);return r.ec==std::errc{}&&r.ptr==text.data()+text.size();}
}
int main(int argc,char** argv){
 if(argc!=4){std::cerr<<"SHA256D_CLI_ARGUMENTS_REQUIRED\n";return 2;}
 std::string_view hexHeader(argv[1]); if(hexHeader.size()!=160){std::cerr<<"SHA256D_HEADER_80_BYTES_REQUIRED\n";return 3;}
 std::array<uint8_t,80> header{}; for(size_t i=0;i<header.size();++i){int hi=hex(hexHeader[i*2]),lo=hex(hexHeader[i*2+1]);if(hi<0||lo<0){std::cerr<<"SHA256D_HEADER_HEX_INVALID\n";return 3;}header[i]=static_cast<uint8_t>((hi<<4)|lo);}
 uint32_t start=0,count=0; if(!number(argv[2],start)||!number(argv[3],count)||count==0||count>65536u||uint64_t(start)+count>0x100000000ULL){std::cerr<<"SHA256D_RANGE_INVALID\n";return 3;}
 std::vector<uint8_t> out(size_t(count)*32u); if(leeway_sha256d_batch_v1(header.data(),header.size(),start,count,out.data(),out.size())!=0){std::cerr<<"SHA256D_KERNEL_REJECTED\n";return 4;}
 static constexpr char digits[]="0123456789abcdef"; std::cout<<"{\"startNonce\":"<<start<<",\"count\":"<<count<<",\"digestsHex\":\""; for(uint8_t b:out)std::cout<<digits[b>>4]<<digits[b&15u]; std::cout<<"\"}\n";
}
