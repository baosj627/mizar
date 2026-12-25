#pragma once
#include "mizar-rust-work.h"

namespace mizar {
template<int32_t (*RunBatch)(const uint8_t *, size_t, uint8_t *, size_t)>
struct CalculationJob : Work {
    char input[131073];
    char result[32768];
    size_t length = 0;
    int32_t written = -1;

    bool Bind(napi_env env, napi_value* args) {
        size_t bytes = 0;
        return napi_get_value_string_utf8(env, args[0], nullptr, 0, &bytes) == napi_ok &&
            bytes > 0 && bytes < sizeof(input) &&
            napi_get_value_string_utf8(env, args[0], input, sizeof(input), &length) == napi_ok &&
            length == bytes;
    }
    void Run() {
        written = RunBatch(reinterpret_cast<const uint8_t*>(input), length,
                           reinterpret_cast<uint8_t*>(result), sizeof(result));
    }
    napi_value Finish(napi_env env, bool ok) {
        napi_value out;
        if (!ok || written <= 0 || static_cast<size_t>(written) > sizeof(result)) written = 0;
        return napi_create_string_utf8(env, result, written, &out) == napi_ok ? out : nullptr;
    }
};
}
