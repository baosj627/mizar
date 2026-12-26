#include <memory>
#include "mizar_svga.h"
#include "mizar-rust-work.h"

namespace {
constexpr size_t kLimit = 8 * 1024 * 1024;
struct DecodeJob : mizar::Work {
    std::unique_ptr<char[]> encoded;
    std::unique_ptr<uint8_t[]> decoded;
    size_t length = 0;
    int32_t written = 0;
    bool prepare = false;
    std::unique_ptr<uint8_t, decltype(&free)> packet{nullptr, free};

    bool Bind(napi_env env, napi_value* args) {
        if (napi_get_value_string_utf8(env, args[0], nullptr, 0, &length) != napi_ok ||
            length < 4 || length % 4 != 0 || length > 4 * ((kLimit + 2) / 3)) return false;
        // N-API strings must be accessed on their owner thread. The worker
        // takes a single UTF-8 snapshot, never a pointer into the JS heap.
        encoded.reset(new (std::nothrow) char[length + 1]);
        size_t copied = 0;
        return encoded && napi_get_value_string_utf8(env, args[0], encoded.get(), length + 1,
            &copied) == napi_ok && copied == length;
    }

    void Run() {
        if (prepare) {
            auto result = mizar_svga_prepare(encoded.get(), length);
            packet.reset(result.data);
            written = static_cast<int32_t>(result.size);
            encoded.reset();
            return;
        }
        size_t capacity = length / 4 * 3;
        if (capacity > kLimit) capacity = kLimit;
        decoded.reset(new (std::nothrow) uint8_t[capacity]);
        if (decoded) written = mizar_svga_decode(reinterpret_cast<const uint8_t*>(encoded.get()),
            length, decoded.get(), capacity);
        if (written <= 0 || static_cast<size_t>(written) > capacity) written = 0;
        encoded.reset();
    }

    static void Free(napi_env, void* bytes, void*) {
        delete[] static_cast<uint8_t*>(bytes);
    }
    static void FreePacket(napi_env, void* bytes, void*) { free(bytes); }

    napi_value Finish(napi_env env, bool success) {
        napi_value buffer, view;
        if (!success || !written || napi_create_external_arraybuffer(env,
            prepare ? packet.get() : decoded.get(), written, prepare ? FreePacket : Free,
            nullptr, &buffer) != napi_ok) return nullptr;
        if (prepare) packet.release(); else decoded.release();
        return napi_create_typedarray(env, napi_uint8_array, written, buffer, 0, &view) == napi_ok ? view : nullptr;
    }
};

napi_value Decode(napi_env env, napi_callback_info info) {
    return mizar::Queue<DecodeJob, 1>(env, info, "mizar_svga_decode");
}

struct PrepareJob : DecodeJob { PrepareJob() { prepare = true; } };
napi_value Prepare(napi_env env, napi_callback_info info) {
    return mizar::Queue<PrepareJob, 1>(env, info, "mizar_svga_prepare");
}

napi_value Init(napi_env env, napi_value exports) {
    napi_property_descriptor methods[] = {
        {"decode", nullptr, Decode, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"prepare", nullptr, Prepare, nullptr, nullptr, nullptr, napi_default, nullptr}
    };
    return napi_define_properties(env, exports, 2, methods) == napi_ok ? exports : nullptr;
}
napi_module module = {1, 0, nullptr, Init, "mizar_svga", nullptr, {0}};
} // namespace

extern "C" __attribute__((constructor)) void MizarSvgaRegister() {
    napi_module_register(&module);
}
