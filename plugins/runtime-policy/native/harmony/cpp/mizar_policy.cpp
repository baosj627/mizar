#include "mizar_policy.h"
#include "napi/native_api.h"
#include <memory>

namespace {
napi_value Number(napi_env env, int result) {
    napi_value value = nullptr;
    napi_create_int32(env, result, &value);
    return value;
}
template<size_t N>
bool Args(napi_env env, napi_callback_info info, napi_value (&args)[N]) {
    size_t n = N;
    return napi_get_cb_info(env, info, &n, args, nullptr, nullptr) == napi_ok && n == N;
}
napi_value StorageJson(napi_env env, napi_callback_info info) {
    napi_value args[1]; size_t n = 0, actual = 0;
    if (!Args(env,info,args) || napi_get_value_string_utf16(env,args[0],nullptr,0,&n) != napi_ok ||
        n < 4096 || n > 1048576) return Number(env,0);
    std::unique_ptr<char16_t[]> units(new(std::nothrow) char16_t[n+1]);
    if (!units || napi_get_value_string_utf16(env,args[0],units.get(),n+1,&actual) != napi_ok ||
        actual != n) return Number(env,0);
    return Number(env,mizar_policy_storage_json(reinterpret_cast<const uint16_t*>(units.get()),n));
}
napi_value Network(napi_env env, napi_callback_info info) {
    napi_value args[2]; int32_t flags, timeout;
    if (!Args(env,info,args) || napi_get_value_int32(env,args[0],&flags) != napi_ok ||
        napi_get_value_int32(env,args[1],&timeout) != napi_ok) return Number(env,-1);
    return Number(env, mizar_policy_network(flags,timeout));
}
napi_value Compare(napi_env env, napi_callback_info info) {
    napi_value args[2]; size_t n, m; char a[66], b[66];
    if (!Args(env,info,args) || napi_get_value_string_utf8(env,args[0],a,sizeof(a),&n) != napi_ok ||
        napi_get_value_string_utf8(env,args[1],b,sizeof(b),&m) != napi_ok) return Number(env,-2);
    return Number(env,mizar_policy_compare(a,n,b,m));
}
// 仅接受本插件创建的整块视图。部分 Ark 运行时返回字节数，不能直接当作 Rust 切片的元素数。
template<typename T>
bool Array(napi_env env, napi_value v, napi_typedarray_type want, void **data, size_t *count) {
    napi_typedarray_type type;
    napi_value backing = nullptr;
    size_t reported = 0, offset = 0, bytes = 0;
    void *view = nullptr;
    if (napi_get_typedarray_info(env,v,&type,&reported,&view,&backing,&offset) != napi_ok ||
        type != want || !view || !backing || offset != 0 ||
        napi_get_arraybuffer_info(env,backing,data,&bytes) != napi_ok || *data != view ||
        !bytes || bytes % sizeof(T) != 0) return false;
    *count = bytes / sizeof(T);
    return reported == *count || reported == bytes;
}
napi_value Segments(napi_env env, napi_callback_info info) {
    napi_value args[2]; int32_t limit; void *data; size_t count;
    if (!Args(env,info,args) || napi_get_value_int32(env,args[1],&limit) != napi_ok ||
        !Array<int32_t>(env,args[0],napi_int32_array,&data,&count)) return Number(env,-1);
    return Number(env,mizar_policy_segments(static_cast<int32_t*>(data),count,limit));
}
napi_value Cache(napi_env env, napi_callback_info info) {
    napi_value args[4]; int32_t maximum; double ttl, skew; void *data; size_t count;
    if (!Args(env,info,args) || napi_get_value_double(env,args[1],&ttl) != napi_ok ||
        napi_get_value_double(env,args[2],&skew) != napi_ok || napi_get_value_int32(env,args[3],&maximum) != napi_ok ||
        !Array<double>(env,args[0],napi_float64_array,&data,&count)) return Number(env,-1);
    return Number(env,mizar_policy_cache(static_cast<double*>(data),count,ttl,skew,maximum));
}
napi_value Init(napi_env env, napi_value exports) {
    napi_property_descriptor methods[] = {
        {"storageJson",nullptr,StorageJson,nullptr,nullptr,nullptr,napi_default,nullptr},
        {"network",nullptr,Network,nullptr,nullptr,nullptr,napi_default,nullptr},
        {"compare",nullptr,Compare,nullptr,nullptr,nullptr,napi_default,nullptr},
        {"segments",nullptr,Segments,nullptr,nullptr,nullptr,napi_default,nullptr},
        {"cache",nullptr,Cache,nullptr,nullptr,nullptr,napi_default,nullptr}
    };
    return napi_define_properties(env,exports,sizeof(methods)/sizeof(methods[0]),methods) == napi_ok ? exports : nullptr;
}
napi_module module = {1,0,nullptr,Init,"mizar_policy",nullptr,{0}};
}
extern "C" __attribute__((constructor)) void MizarPolicyRegister() {
    napi_module_register(&module);
}
