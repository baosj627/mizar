#include <cerrno>
#include <climits>
#include <sys/stat.h>
#include <unistd.h>
#define MIZAR_FILE_TRANSFORMS
#include "mizar_file.h"
#include "mizar-rust-work.h"

namespace {
// All names come from the native owner, never from the page. The worker owns
// its own copies. No ArkTS references or environment calls on the worker.
struct TransformJob : mizar::Work {
    char inputs[32][PATH_MAX], target[PATH_MAX];
    const char* sources[32];
    uint32_t count = 0;
    int32_t op = -1, limit = 0, result = -1;

    static bool Path(napi_env env, napi_value value, char* dest) {
        size_t size = 0, actual = 0;
        return napi_get_value_string_utf8(env, value, nullptr, 0, &size) == napi_ok &&
            size > 0 && size < PATH_MAX &&
            napi_get_value_string_utf8(env, value, dest, PATH_MAX, &actual) == napi_ok &&
            size == actual && strlen(dest) == actual;
    }
    bool Bind(napi_env env, napi_value* args) {
        if (napi_get_value_int32(env, args[0], &op) != napi_ok || op < 0 || op > 2 ||
            napi_get_array_length(env, args[1], &count) != napi_ok || !count || count > 32 ||
            !Path(env, args[2], target) || napi_get_value_int32(env, args[3], &limit) != napi_ok ||
            limit < 1 || limit > 134217728) return false;
        for (uint32_t i = 0; i < count; ++i) {
            napi_value item;
            if (napi_get_element(env, args[1], i, &item) != napi_ok || !Path(env, item, inputs[i])) return false;
            sources[i] = inputs[i];
        }
        return true;
    }
    void Run() {
        result = mizar_transform_owned(op, sources, count, target, limit, nullptr, nullptr);
    }
    napi_value Finish(napi_env env, bool success) {
        napi_value value;
        return success && napi_create_int32(env, result, &value) == napi_ok ? value : nullptr;
    }
};

napi_value Transform(napi_env env, napi_callback_info info) {
    return mizar::Queue<TransformJob, 4>(env, info, "mizar_file_transform");
}

// Synchronous-only, while the checkpoint coordinator holds each 32 KiB buffer.
napi_value Prefix(napi_env env, napi_callback_info info) {
    napi_value args[3], value;
    size_t argc = 3, bytes = 0, size = 0;
    int32_t count = -2;
    void *ctx = nullptr, *data = nullptr;
    bool valid = napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) == napi_ok && argc == 3 &&
        napi_get_arraybuffer_info(env, args[0], &ctx, &bytes) == napi_ok && bytes == MIZAR_FILE_STATE_BYTES &&
        napi_get_arraybuffer_info(env, args[1], &data, &size) == napi_ok &&
        napi_get_value_int32(env, args[2], &count) == napi_ok;
    auto* state = static_cast<uint8_t*>(ctx);
    auto* part = static_cast<uint8_t*>(data);
    bool ok = valid && ((count == -1 && mizar_file_sha_init(state) == 0) ||
        (count == 0 && size == MIZAR_FILE_DIGEST_BYTES && mizar_file_finish(state, part) == 0) ||
        (count > 0 && static_cast<size_t>(count) <= size && count <= 32768 &&
         mizar_file_update(state, part, static_cast<size_t>(count)) == 0));
    return napi_get_boolean(env, ok, &value) == napi_ok ? value : nullptr;
}

struct HashJob : mizar::Work {
    int fd = -1;
    off_t size = 0;
    uint8_t digest[MIZAR_FILE_DIGEST_BYTES] = {};
    bool ok = false;

    bool Bind(napi_env env, napi_value* args) {
        double descriptor, bytes;
        if (napi_get_value_double(env, args[0], &descriptor) != napi_ok || !(descriptor >= 0 && descriptor <= INT_MAX) ||
            napi_get_value_double(env, args[1], &bytes) != napi_ok || !(bytes >= 0 && bytes <= 268435456)) return false;
        fd = static_cast<int>(descriptor);
        size = static_cast<off_t>(bytes);
        return descriptor == fd && bytes == size;
    }

    void Run() {
        struct stat before, after;
        uint8_t state[MIZAR_FILE_STATE_BYTES] = {};
        if (fstat(fd, &before) != 0 || !S_ISREG(before.st_mode) || before.st_size != size ||
            mizar_file_init(state) != 0) return;
        uint8_t chunk[64 * 1024];
        for (off_t offset = 0; offset < size;) {
            const size_t left = static_cast<size_t>(size - offset);
            const ssize_t count = pread(fd, chunk, left < sizeof(chunk) ? left : sizeof(chunk), offset);
            if (count < 0 && errno == EINTR) continue;
            if (count <= 0 || mizar_file_update(state, chunk, static_cast<size_t>(count)) != 0) return;
            offset += count;
        }
        ok = fstat(fd, &after) == 0 && before.st_dev == after.st_dev && before.st_ino == after.st_ino &&
            after.st_size == size && before.st_mtim.tv_sec == after.st_mtim.tv_sec &&
            before.st_mtim.tv_nsec == after.st_mtim.tv_nsec && mizar_file_finish(state, digest) == 0;
    }

    napi_value Finish(napi_env env, bool success) {
        if (!ok || !success) return nullptr;
        const char hex[] = "0123456789abcdef";
        char result[2 * sizeof(digest)];
        for (size_t i = 0; i < sizeof(digest); ++i) {
            result[2*i] = hex[digest[i] >> 4];
            result[2*i+1] = hex[digest[i] & 15];
        }
        napi_value value;
        return napi_create_string_utf8(env, result, sizeof(result), &value) == napi_ok ? value : nullptr;
    }
};

napi_value Hash(napi_env env, napi_callback_info info) {
    return mizar::Queue<HashJob, 2>(env, info, "mizar_file_hash");
}

napi_value Init(napi_env env, napi_value exports) {
    napi_property_descriptor methods[] = {
        {"hash", nullptr, Hash, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"transform", nullptr, Transform, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"prefix", nullptr, Prefix, nullptr, nullptr, nullptr, napi_default, nullptr}
    };
    return napi_define_properties(env, exports, 3, methods) == napi_ok ? exports : nullptr;
}
napi_module module = {1, 0, nullptr, Init, "mizar_file", nullptr, {0}};
} // namespace

extern "C" __attribute__((constructor)) void MizarFileRegister() {
    napi_module_register(&module);
}
