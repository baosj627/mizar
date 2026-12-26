#include <jni.h>
#include "mizar_svga.h"

JNIEXPORT jbyteArray JNICALL
Java_org_mizar_playground_MizarRustSvga_prepare(JNIEnv *env, jobject self, jstring encoded) {
    (void)self;
    if (!encoded) return NULL;
    jsize n = (*env)->GetStringLength(env, encoded);
    if (n < 8 || n > 11184812 || (n % 4) || n != (*env)->GetStringUTFLength(env, encoded)) return NULL;
    const char *src = (*env)->GetStringUTFChars(env, encoded, NULL);
    if (!src) return NULL;
    MizarSvgaBytes data = mizar_svga_prepare(src, (size_t)n);
    (*env)->ReleaseStringUTFChars(env, encoded, src);
    if (!data.data) return NULL;
    jbyteArray result = (*env)->NewByteArray(env, (jsize)data.size);
    if (result) (*env)->SetByteArrayRegion(env, result, 0, (jsize)data.size, (const jbyte *)data.data);
    free(data.data);
    return result;
}

JNIEXPORT jbyteArray JNICALL
Java_org_mizar_playground_MizarRustSvga_decode(JNIEnv *env, jobject self, jstring encoded) {
    (void)self;
    if (!encoded) return NULL;
    jsize n = (*env)->GetStringLength(env, encoded);
    if (n < 4 || n > 11184812 || (n % 4)) return NULL;
    // Modified UTF-8 is identical for canonical Base64. Non-ASCII input is
    // rejected by the decoder without permitting out-of-range reads.
    const char *src = (*env)->GetStringUTFChars(env, encoded, NULL);
    if (!src) return NULL;
    jsize length = n / 4 * 3 - (src[n - 1] == '=') - (src[n - 2] == '=');
    jbyteArray result = NULL;
    if (length <= 8388608) {
        jbyteArray output = (*env)->NewByteArray(env, length);
        jbyte *dst = output ? (*env)->GetByteArrayElements(env, output, NULL) : NULL;
        if (dst) {
            int32_t written = mizar_svga_decode((const uint8_t *)src, (size_t)n,
                                                (uint8_t *)dst, (size_t)length);
            (*env)->ReleaseByteArrayElements(env, output, dst, written == length ? 0 : JNI_ABORT);
            if (written == length) result = output;
        }
    }
    (*env)->ReleaseStringUTFChars(env, encoded, src);
    return result;
}
