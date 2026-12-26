#include <multimedia/image_framework/image/pixelmap_native.h>
#include <napi/native_api.h>
#include <new>
#include "mizar_image.h"
#include "mizar-rust-work.h"

namespace {
constexpr int kFallback = 1;
constexpr int kCleanupUnknown = -1;

// These private PixelMaps never cross the Mizar JS bridge. Retain the ArkTS
// input owner until the worker unlocks it; allocate output on the worker.
struct Pixels {
    napi_ref owner = nullptr;
    OH_PixelmapNative* map = nullptr;
    void* bytes = nullptr;
    uint32_t width = 0, height = 0, stride = 0, capacity = 0;
    int32_t alpha = PIXELMAP_ALPHA_TYPE_UNKNOWN;
    bool locked = false, cleanupUnknown = false;

    bool Bind(napi_env env, napi_value value) {
        return napi_create_reference(env, value, 1, &owner) == napi_ok &&
            OH_PixelmapNative_ConvertPixelmapNativeFromNapi(env, value, &map) == IMAGE_SUCCESS && map;
    }

    bool Allocate(uint32_t w, uint32_t h, int32_t type = PIXELMAP_ALPHA_TYPE_OPAQUE) {
        OH_Pixelmap_InitializationOptions* opts = nullptr;
        if (OH_PixelmapInitializationOptions_Create(&opts) != IMAGE_SUCCESS || !opts) return false;
        // Both hosts require API 20. Use shared storage to avoid GPU readback.
        const bool ok = OH_PixelmapInitializationOptions_SetWidth(opts, w) == IMAGE_SUCCESS &&
            OH_PixelmapInitializationOptions_SetHeight(opts, h) == IMAGE_SUCCESS &&
            OH_PixelmapInitializationOptions_SetPixelFormat(opts, PIXEL_FORMAT_RGBA_8888) == IMAGE_SUCCESS &&
            OH_PixelmapInitializationOptions_SetAlphaType(opts, type) == IMAGE_SUCCESS &&
            OH_PixelmapInitializationOptions_SetEditable(opts, true) == IMAGE_SUCCESS &&
            OH_PixelmapNative_CreateEmptyPixelmapUsingAllocator(opts, IMAGE_ALLOCATOR_MODE_SHARED_MEMORY,
                &map) == IMAGE_SUCCESS && map;
        if (OH_PixelmapInitializationOptions_Release(opts) != IMAGE_SUCCESS) cleanupUnknown = true;
        return ok && !cleanupUnknown;
    }

    bool Lock() {
        OH_Pixelmap_ImageInfo* info = nullptr;
        if (OH_PixelmapImageInfo_Create(&info) != IMAGE_SUCCESS || !info) return false;
        int32_t format = 0;
        bool valid = OH_PixelmapNative_GetImageInfo(map, info) == IMAGE_SUCCESS &&
            OH_PixelmapImageInfo_GetWidth(info, &width) == IMAGE_SUCCESS &&
            OH_PixelmapImageInfo_GetHeight(info, &height) == IMAGE_SUCCESS &&
            OH_PixelmapImageInfo_GetPixelFormat(info, &format) == IMAGE_SUCCESS &&
            OH_PixelmapImageInfo_GetAlphaType(info, &alpha) == IMAGE_SUCCESS &&
            OH_PixelmapImageInfo_GetRowStride(info, &stride) == IMAGE_SUCCESS &&
            OH_PixelmapNative_GetAllocationByteCount(map, &capacity) == IMAGE_SUCCESS;
        if (OH_PixelmapImageInfo_Release(info) != IMAGE_SUCCESS) {
            cleanupUnknown = true;
            return false;
        }
        if (!valid || format != PIXEL_FORMAT_RGBA_8888 || !width || !height ||
            width > 8192 || height > 8192 || width * height > 24000000 ||
            stride < width * 4 || stride > capacity / height) return false;
        locked = OH_PixelmapNative_AccessPixels(map, &bytes) == IMAGE_SUCCESS;
        return locked && bytes;
    }

    bool Unlock() {
        return !locked || OH_PixelmapNative_UnaccessPixels(map) == IMAGE_SUCCESS;
    }

    bool Release(napi_env env) {
        const bool released = !map || OH_PixelmapNative_Destroy(&map) == IMAGE_SUCCESS;
        const bool dropped = !owner || napi_delete_reference(env, owner) == napi_ok;
        return released && dropped && !cleanupUnknown;
    }
};

struct Job {
    napi_async_work work = nullptr;
    napi_deferred deferred = nullptr;
    Pixels src, dst;
    uint32_t width = 0, height = 0;
    int status = kFallback;
};

void Run(napi_env, void* data) {
    auto& job = *static_cast<Job*>(data);
    auto& src = job.src;
    auto& dst = job.dst;
    if (src.Lock() && job.width <= src.width && job.height <= src.height &&
        uint64_t(src.capacity) + uint64_t(job.width) * job.height * 4 + 52428800 <= 268435456 &&
        dst.Allocate(job.width, job.height) && dst.Lock() &&
        dst.width == job.width && dst.height == job.height &&
        uint64_t(src.capacity) + dst.capacity + 52428800 <= 268435456 &&
        mizar_image_resize_rgba8(static_cast<const uint8_t*>(src.bytes), src.capacity,
            src.width, src.height, src.stride, static_cast<uint8_t*>(dst.bytes), dst.capacity,
            dst.width, dst.height, dst.stride) == 0) job.status = 0;
    if (!dst.Unlock()) job.status = kCleanupUnknown;
    if (!src.Unlock()) job.status = kCleanupUnknown;
}

void Complete(napi_env env, napi_status status, void* data) {
    auto* job = static_cast<Job*>(data);
    if (status != napi_ok && job->status == 0) job->status = kFallback;
    if (job->work && napi_delete_async_work(env, job->work) != napi_ok) job->status = kCleanupUnknown;
    if (!job->src.Release(env)) job->status = kCleanupUnknown;
    napi_value value = nullptr;
    if (job->status == 0 && (OH_PixelmapNative_ConvertPixelmapNativeToNapi(env, job->dst.map, &value)
            != IMAGE_SUCCESS || !value)) job->status = kFallback;
    if (!job->dst.Release(env)) job->status = kCleanupUnknown;
    if (job->status == kCleanupUnknown) napi_get_null(env, &value);
    else if (job->status != 0) napi_get_undefined(env, &value);
    napi_resolve_deferred(env, job->deferred, value);
    delete job;
}

bool Dimension(napi_env env, napi_value value, uint32_t& out) {
    double number = 0;
    if (napi_get_value_double(env, value, &number) != napi_ok || !(number >= 1 && number <= 8192)) return false;
    out = static_cast<uint32_t>(number);
    return out == number;
}

napi_value Resize(napi_env env, napi_callback_info info) {
    auto* job = new (std::nothrow) Job();
    napi_value promise, name, args[3];
    if (!job || napi_create_promise(env, &job->deferred, &promise) != napi_ok) {
        delete job;
        napi_throw_error(env, nullptr, "Could not allocate resize work");
        return nullptr;
    }
    size_t count = 3;
    if (napi_get_cb_info(env, info, &count, args, nullptr, nullptr) != napi_ok || count != 3 ||
        !Dimension(env, args[1], job->width) || !Dimension(env, args[2], job->height) ||
        job->width * job->height > 24000000 || !job->src.Bind(env, args[0]) ||
        napi_create_string_utf8(env, "mizar_image_resize", NAPI_AUTO_LENGTH, &name) != napi_ok ||
        napi_create_async_work(env, nullptr, name, Run, Complete, job, &job->work) != napi_ok ||
        napi_queue_async_work(env, job->work) != napi_ok) Complete(env, napi_generic_failure, job);
    return promise;
}

// On crop, create a fresh map on this worker. On composition, write directly
// to the caller's private canvas while ArkTS awaits this single layer.
struct BlitJob : mizar::Work {
    Pixels src, dst;
    MizarImageBlit spec{};
    uint32_t w = 0, h = 0;
    int status = kFallback;

    bool Bind(napi_env env, napi_value* args) {
        napi_valuetype type;
        uint32_t count = 0;
        if (napi_typeof(env, args[1], &type) != napi_ok ||
            napi_get_array_length(env, args[2], &count) != napi_ok || count != 11) return false;
        double m[11];
        for (uint32_t i = 0; i < count; i++) {
            napi_value item;
            if (napi_get_element(env, args[2], i, &item) != napi_ok ||
                napi_get_value_double(env, item, &m[i]) != napi_ok) return false;
        }
        if (!(m[2] >= 1 && m[2] <= 8192 && m[3] >= 1 && m[3] <= 8192)) return false;
        w = static_cast<uint32_t>(m[2]);
        h = static_cast<uint32_t>(m[3]);
        if (w != m[2] || h != m[3] || w * h > 24000000) return false;
        spec = {m[0],m[1],m[2],m[3],m[4],m[5],m[6],m[7],m[8],m[9],m[10],type == napi_undefined ? 1u : 0u,0};
        bool same = false;
        return src.Bind(env, args[0]) && (spec.crop ||
            (napi_strict_equals(env, args[0], args[1], &same) == napi_ok && !same && dst.Bind(env, args[1])));
    }

    void Run() {
        if (src.Lock() && (src.alpha == PIXELMAP_ALPHA_TYPE_PREMULTIPLIED || src.alpha == PIXELMAP_ALPHA_TYPE_OPAQUE) &&
            (!spec.crop || (uint64_t(src.capacity) + uint64_t(w) * h * 4 + 52428800 <= 268435456 &&
                dst.Allocate(w, h, PIXELMAP_ALPHA_TYPE_PREMULTIPLIED))) &&
            dst.Lock() && dst.alpha == PIXELMAP_ALPHA_TYPE_PREMULTIPLIED &&
            uint64_t(src.capacity) + dst.capacity + 52428800 <= 268435456) {
            spec.opaque = src.alpha == PIXELMAP_ALPHA_TYPE_OPAQUE ? 1 : 0;
            status = mizar_image_blit_rgba8(static_cast<const uint8_t*>(src.bytes), src.capacity,
                src.width, src.height, src.stride, static_cast<uint8_t*>(dst.bytes), dst.capacity,
                dst.width, dst.height, dst.stride, spec);
        }
        if (!dst.Unlock()) status = kCleanupUnknown;
        if (!src.Unlock()) status = kCleanupUnknown;
    }

    napi_value Finish(napi_env env, bool success) {
        napi_value value = nullptr;
        if (!src.Release(env) || (!success && status == 0)) status = kCleanupUnknown;
        if (status == 0 && spec.crop && (OH_PixelmapNative_ConvertPixelmapNativeToNapi(env, dst.map, &value)
                != IMAGE_SUCCESS || !value)) status = kFallback;
        if (!dst.Release(env)) status = kCleanupUnknown;
        if (status == kCleanupUnknown) napi_get_null(env, &value);
        else if (!spec.crop || status != 0) napi_get_boolean(env, status == 0, &value);
        return value;
    }
};

napi_value Blit(napi_env env, napi_callback_info info) {
    return mizar::Queue<BlitJob, 3>(env, info, "mizar_image_blit");
}

struct QrJob : mizar::Work {
    Pixels dst;
    char cells[185 * 185 + 1];
    size_t length = 0;
    uint32_t modules = 0, x = 0, y = 0, size = 0;
    int status = kFallback;

    bool Bind(napi_env env, napi_value* args) {
        double left, top;
        return Dimension(env, args[2], modules) && modules <= 185 &&
            Dimension(env, args[5], size) && size <= 1024 &&
            napi_get_value_double(env, args[3], &left) == napi_ok && left >= 0 && left <= 4096 &&
            napi_get_value_double(env, args[4], &top) == napi_ok && top >= 0 && top <= 4096 &&
            (x = static_cast<uint32_t>(left)) == left && (y = static_cast<uint32_t>(top)) == top &&
            napi_get_value_string_utf8(env, args[1], nullptr, 0, &length) == napi_ok &&
            length == modules * modules &&
            napi_get_value_string_utf8(env, args[1], cells, sizeof(cells), &length) == napi_ok &&
            dst.Bind(env, args[0]);
    }

    void Run() {
        if (dst.Lock() && dst.alpha == PIXELMAP_ALPHA_TYPE_PREMULTIPLIED) {
            status = mizar_image_qr_rgba8(reinterpret_cast<const uint8_t*>(cells), length, modules,
                static_cast<uint8_t*>(dst.bytes), dst.capacity, dst.width, dst.height, dst.stride, x, y, size);
        }
        if (!dst.Unlock()) status = kCleanupUnknown;
    }

    napi_value Finish(napi_env env, bool success) {
        if (!dst.Release(env) || (!success && status == 0)) status = kCleanupUnknown;
        napi_value value = nullptr;
        if (status == kCleanupUnknown) napi_get_null(env, &value);
        else napi_get_boolean(env, status == 0, &value);
        return value;
    }
};

napi_value Qr(napi_env env, napi_callback_info info) {
    return mizar::Queue<QrJob, 6>(env, info, "mizar_image_qr");
}

// Match the existing PixelMap EXIF and unpremultiplication rules. A private,
// tightly packed result avoids the ArkTS per-channel loop and base64 roundtrip.
struct FilterJob : mizar::Work {
    napi_ref srcRef = nullptr, dstRef = nullptr;
    uint8_t *src = nullptr, *dst = nullptr;
    uint32_t w = 0, h = 0, stride = 0, orientation = 0, alpha = 0, kind = 0;
    size_t length = 0;
    double amount = 0;
    bool ok = false;

    bool Bind(napi_env env, napi_value* args) {
        double row;
        size_t size;
        void *in, *out;
        if (!Dimension(env, args[2], w) || !Dimension(env, args[3], h) || w > 4096 || h > 4096 ||
            w * h > 524288 || napi_get_value_double(env, args[4], &row) != napi_ok ||
            !(row >= w * 4 && row <= 2097152 / h) || (stride = static_cast<uint32_t>(row)) != row || stride % 4 ||
            !Dimension(env, args[5], orientation) || orientation > 8 || !Dimension(env, args[6], alpha) || alpha > 3 ||
            !Dimension(env, args[7], kind) || kind > 5 || napi_get_value_double(env, args[8], &amount) != napi_ok ||
            napi_get_arraybuffer_info(env, args[0], &in, &size) != napi_ok || !in || size < stride * h || size > 2097152 ||
            napi_get_arraybuffer_info(env, args[1], &out, &length) != napi_ok || !out || in == out || length != w * h * 4 ||
            napi_create_reference(env, args[0], 1, &srcRef) != napi_ok ||
            napi_create_reference(env, args[1], 1, &dstRef) != napi_ok) return false;
        src = static_cast<uint8_t*>(in);
        dst = static_cast<uint8_t*>(out);
        return true;
    }

    void Run() {
        const bool swap = orientation >= 5;
        const bool mirrorX = orientation == 2 || orientation == 3 || orientation == 7 || orientation == 8;
        const bool mirrorY = orientation == 3 || orientation == 4 || orientation == 6 || orientation == 7;
        const uint32_t width = swap ? h : w;
        for (uint32_t y = 0; y < h; ++y) {
            for (uint32_t x = 0; x < w; ++x) {
                const auto* from = src + y * stride + x * 4;
                const uint32_t u = mirrorX ? w - 1 - x : x;
                const uint32_t v = mirrorY ? h - 1 - y : y;
                auto* to = dst + (swap ? u * width + v : v * width + u) * 4;
                const unsigned a = alpha == 1 ? 255 : from[3];
                to[3] = a;
                for (int c = 0; c < 3; ++c) {
                    const unsigned value = a == 0 ? 0 : alpha == 2 ? (from[c] * 255 + a / 2) / a : from[c];
                    to[c] = value > 255 ? 255 : value;
                }
            }
        }
        ok = mizar_image_filter_rgba8(dst, length, kind, amount) == 0;
    }

    napi_value Finish(napi_env env, bool success) {
        if (srcRef && napi_delete_reference(env, srcRef) != napi_ok) ok = false;
        if (dstRef && napi_delete_reference(env, dstRef) != napi_ok) ok = false;
        napi_value result = nullptr;
        napi_get_boolean(env, success && ok, &result);
        return result;
    }
};

napi_value Filter(napi_env env, napi_callback_info info) {
    return mizar::Queue<FilterJob, 9>(env, info, "mizar_image_filter");
}

napi_value Init(napi_env env, napi_value exports) {
    napi_property_descriptor methods[] = {
        {"resize", nullptr, Resize, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"blit", nullptr, Blit, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"qr", nullptr, Qr, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"filter", nullptr, Filter, nullptr, nullptr, nullptr, napi_default, nullptr}
    };
    return napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods) == napi_ok ? exports : nullptr;
}
napi_module module = {1, 0, nullptr, Init, "mizar_image", nullptr, {0}};
} // namespace

extern "C" __attribute__((constructor)) void MizarImageRegister() {
    napi_module_register(&module);
}
