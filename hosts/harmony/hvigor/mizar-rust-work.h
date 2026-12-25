#pragma once

#include <napi/native_api.h>
#include <new>

namespace mizar {
// A private job owns its native buffers and any ArkTS references until the
// worker settles. Never invoke N-API from Execute, including on error paths.
template <class Job>
void Execute(napi_env, void* data) {
    static_cast<Job*>(data)->Run();
}

template <class Job>
void Complete(napi_env env, napi_status status, void* data) {
    auto* job = static_cast<Job*>(data);
    if (job->work && napi_delete_async_work(env, job->work) != napi_ok) status = napi_generic_failure;
    napi_value value = job->Finish(env, status == napi_ok);
    if (!value) napi_get_undefined(env, &value);
    napi_resolve_deferred(env, job->deferred, value);
    delete job;
}

struct Work {
    napi_async_work work = nullptr;
    napi_deferred deferred = nullptr;
};

template <class Job, size_t N>
napi_value Queue(napi_env env, napi_callback_info info, const char* label) {
    auto* job = new (std::nothrow) Job();
    napi_value promise, name, args[N];
    if (!job || napi_create_promise(env, &job->deferred, &promise) != napi_ok) {
        delete job;
        napi_throw_error(env, nullptr, "Cannot allocate native worker");
        return nullptr;
    }
    size_t count = N;
    if (napi_get_cb_info(env, info, &count, args, nullptr, nullptr) != napi_ok || count != N ||
        !job->Bind(env, args) || napi_create_string_utf8(env, label, NAPI_AUTO_LENGTH, &name) != napi_ok ||
        napi_create_async_work(env, nullptr, name, Execute<Job>, Complete<Job>, job, &job->work) != napi_ok ||
        napi_queue_async_work(env, job->work) != napi_ok) Complete<Job>(env, napi_generic_failure, job);
    return promise;
}
} // namespace mizar
