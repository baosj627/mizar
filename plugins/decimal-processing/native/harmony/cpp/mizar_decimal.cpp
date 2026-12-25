#include "mizar_decimal.h"
#include "mizar-calculation.h"

namespace {
napi_value Batch(napi_env env, napi_callback_info info) {
    return mizar::Queue<mizar::CalculationJob<mizar_decimal_batch>, 1>(env, info, "decimalBatch");
}
napi_value Init(napi_env env, napi_value exports) {
    napi_property_descriptor method = {"decimalBatch", nullptr, Batch, nullptr, nullptr, nullptr, napi_default, nullptr};
    return napi_define_properties(env, exports, 1, &method) == napi_ok ? exports : nullptr;
}
napi_module module = {1,0,nullptr,Init,"mizar_decimal",nullptr,{0}};
}
extern "C" __attribute__((constructor)) void MizarDecimalRegister() {
    napi_module_register(&module);
}
