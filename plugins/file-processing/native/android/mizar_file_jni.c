#include <jni.h>
#define MIZAR_FILE_TRANSFORMS
#include "mizar_file.h"

typedef struct { JNIEnv *env; jobject owner; jmethodID poll; } FileOwner;

static int cancelled(void *ptr) {
    FileOwner *state = (FileOwner *)ptr;
    JNIEnv *env = state->env;
    return (*env)->CallBooleanMethod(env, state->owner, state->poll) || (*env)->ExceptionCheck(env);
}

JNIEXPORT jint JNICALL
Java_org_mizar_playground_MizarRustFile_transformOwned(JNIEnv *env, jobject self, jint op,
        jobjectArray paths, jstring target, jint limit, jobject owner) {
    (void)self;
    if (!paths || !owner || !target || limit < 1) return -1;
    jsize count = (*env)->GetArrayLength(env, paths);
    if (count < 1 || count > 32 || (*env)->EnsureLocalCapacity(env, 36) != JNI_OK) return -1;
    jclass type = (*env)->GetObjectClass(env, owner);
    if (!type) return -1;
    FileOwner check = {env, owner, (*env)->GetMethodID(env, type, "getAsBoolean", "()Z")};
    if (!check.poll) return -1;
    const char *dst = (*env)->GetStringUTFChars(env, target, NULL);
    if (!dst) return -1;
    jstring refs[32];
    const char *src[32];
    jsize i = 0;
    for (; i < count; ++i) {
        refs[i] = (*env)->GetObjectArrayElement(env, paths, i);
        if (!refs[i] || !(src[i] = (*env)->GetStringUTFChars(env, refs[i], NULL))) break;
    }
    int result = i == count ? mizar_transform_owned(op, src, (size_t)count, dst, (size_t)limit,
                                                    cancelled, &check) : -1;
    while (i) {
        --i;
        (*env)->ReleaseStringUTFChars(env, refs[i], src[i]);
    }
    (*env)->ReleaseStringUTFChars(env, target, dst);
    return result;
}

static uint8_t *buffer(JNIEnv *env, jobject object, jlong size) {
    if (!object || size <= 0 || (*env)->GetDirectBufferCapacity(env, object) < size) return NULL;
    return (*env)->GetDirectBufferAddress(env, object);
}

JNIEXPORT jboolean JNICALL
Java_org_mizar_playground_MizarRustFile_start(JNIEnv *env, jobject self, jobject state) {
    (void)self;
    uint8_t *ctx = buffer(env, state, 128);
    return ctx && mizar_file_init(ctx) == 0;
}

JNIEXPORT jboolean JNICALL
Java_org_mizar_playground_MizarRustFile_startSha(JNIEnv *env, jobject self, jobject state) {
    (void)self;
    uint8_t *ctx = buffer(env, state, 128);
    return ctx && mizar_file_sha_init(ctx) == 0;
}

JNIEXPORT jboolean JNICALL
Java_org_mizar_playground_MizarRustFile_update(JNIEnv *env, jobject self, jobject state,
                                              jobject bytes, jint count) {
    (void)self;
    uint8_t *ctx = buffer(env, state, 128);
    uint8_t *src = buffer(env, bytes, count);
    if (!ctx || !src || count > 65536) return JNI_FALSE;
    if ((uintptr_t)src < (uintptr_t)ctx + 128 && (uintptr_t)ctx < (uintptr_t)src + (size_t)count)
        return JNI_FALSE;
    return mizar_file_update(ctx, src, (size_t)count) == 0;
}

JNIEXPORT jboolean JNICALL
Java_org_mizar_playground_MizarRustFile_finish(JNIEnv *env, jobject self, jobject state, jbyteArray output) {
    (void)self;
    uint8_t *ctx = buffer(env, state, 128);
    uint8_t result[36];
    if (!ctx || !output || (*env)->GetArrayLength(env, output) != (jsize)sizeof(result) ||
        mizar_file_finish(ctx, result) != 0) return JNI_FALSE;
    (*env)->SetByteArrayRegion(env, output, 0, sizeof(result), (jbyte *)result);
    return JNI_TRUE;
}
