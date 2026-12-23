// Local Mizar host glue. Not a replacement or copy of a Lynx SDK library.
// Distribution licensing is a project-owner decision; see this directory README.
#include <napi/native_api.h>
#include <native_drawing/drawing_font_collection.h>
#include <native_drawing/drawing_register_font.h>
#include <cstdint>
#include <cstring>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <vector>
#if defined(MIZAR_FONT_GLUE_SOURCE_SHA256) && defined(MIZAR_FONT_GLUE_CMAKE_SHA256)
// Only CMake's hashes of the actual build inputs can emit production identity.
// Standalone syntax/model compilation intentionally does not fabricate one.
extern "C" __attribute__((used,visibility("default"))) const char MizarFontGlueBuildIdentity[]=
    "mizar-font-glue-source:" MIZAR_FONT_GLUE_SOURCE_SHA256 ";cmake:" MIZAR_FONT_GLUE_CMAKE_SHA256;
#endif
namespace {
constexpr size_t kMaxBytes=2097152,kMaxFonts=32,kMaxProcessBytes=67108864;
std::mutex gate;
// The OS header does not promise buffer-copy ownership. Keep our own immutable
// native backing after EVERY OS registration attempt (including unknown failure)
// until process exit; never expose a JS buffer or free an in-use font buffer.
std::map<std::string,std::vector<uint8_t>> retained;
size_t retainedBytes=0;
uint16_t U16(const uint8_t* b,size_t i){return uint16_t(b[i])*256+b[i+1];}
uint32_t U32(const uint8_t* b,size_t i){return (uint32_t(b[i])<<24)|(uint32_t(b[i+1])<<16)|(uint32_t(b[i+2])<<8)|b[i+3];}
bool Alias(const std::string& value){if(value.size()<17||value.size()>64||value.compare(0,7,"mzfont_")!=0||value[15]!='_')return false;for(size_t i=7;i<15;i++)if(!((value[i]>='0'&&value[i]<='9')||(value[i]>='a'&&value[i]<='f')))return false;for(size_t i=16;i<value.size();i++){const char c=value[i];if(!((c>='0'&&c<='9')||(c>='a'&&c<='z')||(c>='A'&&c<='Z')||(i>16&&c=='-')))return false;}return true;}
bool Directory(const uint8_t* b,size_t length){if(length<12||length>kMaxBytes||(U32(b,0)!=65536&&U32(b,0)!=0x4f54544f))return false;size_t count=U16(b,4),end=12+16*count;if(!count||count>128||end>length)return false;std::map<uint32_t,std::pair<size_t,size_t>> ranges;for(size_t i=0;i<count;i++){const size_t base=12+16*i,offset=U32(b,base+8),size=U32(b,base+12);const uint32_t tag=U32(b,base);if(!size||offset<end||offset%4||offset>length||size>length-offset||ranges.count(tag))return false;for(const auto& before:ranges)if(offset<before.second.first+before.second.second&&before.second.first<offset+size)return false;ranges.emplace(tag,std::make_pair(offset,size));}for(uint32_t tag:{0x68656164u,0x6d617870u,0x636d6170u,0x6e616d65u,0x68686561u,0x686d7478u})if(!ranges.count(tag))return false;return true;}
napi_value Number(napi_env env,double value){napi_value result=nullptr;if(napi_create_double(env,value,&result)!=napi_ok)return nullptr;return result;}
napi_value Available(napi_env env,napi_callback_info info){size_t count=0;if(napi_get_cb_info(env,info,&count,nullptr,nullptr,nullptr)!=napi_ok)return nullptr;napi_value result=nullptr;napi_get_boolean(env,OH_Drawing_GetFontCollectionGlobalInstance()!=nullptr,&result);return result;}
napi_value Register(napi_env env,napi_callback_info info){size_t count=3;napi_value args[3];if(napi_get_cb_info(env,info,&count,args,nullptr,nullptr)!=napi_ok||count!=2)return Number(env,-3);size_t chars=0;if(napi_get_value_string_utf8(env,args[0],nullptr,0,&chars)!=napi_ok||chars>64)return Number(env,-3);std::vector<char> label(chars+1);size_t actual=0;if(napi_get_value_string_utf8(env,args[0],label.data(),label.size(),&actual)!=napi_ok||actual!=chars)return Number(env,-3);std::string alias(label.data(),chars);void* raw=nullptr;size_t length=0;bool isBuffer=false;if(!Alias(alias)||napi_is_arraybuffer(env,args[1],&isBuffer)!=napi_ok||!isBuffer||napi_get_arraybuffer_info(env,args[1],&raw,&length)!=napi_ok||!raw||!Directory(static_cast<uint8_t*>(raw),length))return Number(env,-3);
  std::lock_guard<std::mutex> lock(gate);auto* collection=OH_Drawing_GetFontCollectionGlobalInstance();if(!collection)return Number(env,-1);if(retained.size()>=kMaxFonts||length>kMaxProcessBytes-retainedBytes||retained.count(alias))return Number(env,-2);
  try{std::vector<uint8_t> copy(static_cast<uint8_t*>(raw),static_cast<uint8_t*>(raw)+length);auto inserted=retained.emplace(alias,std::move(copy));if(!inserted.second)return Number(env,-2);retainedBytes+=length;const uint32_t status=OH_Drawing_RegisterFontBuffer(collection,alias.c_str(),inserted.first->second.data(),length);return Number(env,status);}catch(const std::bad_alloc&){return Number(env,retained.count(alias)?4294967295.0:-2.0);}
}
napi_value Init(napi_env env,napi_value exports){napi_property_descriptor methods[]={{"available",nullptr,Available,nullptr,nullptr,nullptr,napi_default,nullptr},{"registerFont",nullptr,Register,nullptr,nullptr,nullptr,napi_default,nullptr}};if(napi_define_properties(env,exports,sizeof(methods)/sizeof(methods[0]),methods)!=napi_ok)return nullptr;return exports;}
} // namespace
static napi_module module={1,0,nullptr,Init,"mizarfontglue",nullptr,{0}};
extern "C" __attribute__((constructor)) void MizarFontGlueRegister(){napi_module_register(&module);}
