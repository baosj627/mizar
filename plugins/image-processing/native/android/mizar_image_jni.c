#include <android/bitmap.h>
#include "mizar_image.h"

// The worker owns tight, oriented, straight sRGB pixels, never a shared bitmap.
JNIEXPORT jboolean JNICALL
Java_org_mizar_playground_MizarRustImage_filter(JNIEnv *env, jobject self, jbyteArray pixels,
                                               jint kind, jdouble amount) {
    (void)self;
    if (!pixels) return JNI_FALSE;
    jsize len = (*env)->GetArrayLength(env, pixels);
    if (len <= 0 || len > 2097152 || len % 4 != 0) return JNI_FALSE;
    // Pure, bounded arithmetic only in the critical section: no allocation, blocking or JNI.
    void *bytes = (*env)->GetPrimitiveArrayCritical(env, pixels, NULL);
    if (!bytes) return JNI_FALSE;
    int32_t status = mizar_image_filter_rgba8((uint8_t *)bytes, (size_t)len, (uint32_t)kind, amount);
    (*env)->ReleasePrimitiveArrayCritical(env, pixels, bytes, status ? JNI_ABORT : 0);
    return status == 0;
}

static int rgba8(JNIEnv *env, jobject bitmap, AndroidBitmapInfo *info) {
    return AndroidBitmap_getInfo(env, bitmap, info) == ANDROID_BITMAP_RESULT_SUCCESS &&
           info->format == ANDROID_BITMAP_FORMAT_RGBA_8888 &&
           info->width && info->height && info->width <= 8192 && info->height <= 8192 &&
           info->stride >= info->width * 4 && info->stride <= SIZE_MAX / info->height;
}

JNIEXPORT jint JNICALL
Java_org_mizar_playground_MizarRustImage_qr(JNIEnv *env, jobject self, jobject output,
    jstring cells, jint modules, jint x, jint y, jint size) {
    (void)self;
    AndroidBitmapInfo dst;
    if (!output || !cells || modules < 1 || modules > 185 ||
        (*env)->GetStringUTFLength(env, cells) != modules * modules || !rgba8(env, output, &dst)) return 1;
    const char *matrix = (*env)->GetStringUTFChars(env, cells, NULL);
    if (!matrix) return 1;
    jint status = 1;
    void *bytes = NULL;
    if (AndroidBitmap_lockPixels(env, output, &bytes) == ANDROID_BITMAP_RESULT_SUCCESS) {
        status = mizar_image_qr_rgba8((const uint8_t *)matrix, modules * modules, modules,
            bytes, (size_t)dst.stride * dst.height, dst.width, dst.height, dst.stride, x, y, size);
        if (AndroidBitmap_unlockPixels(env, output) != ANDROID_BITMAP_RESULT_SUCCESS) status = -1;
    }
    (*env)->ReleaseStringUTFChars(env, cells, matrix);
    return status;
}

JNIEXPORT jint JNICALL
Java_org_mizar_playground_MizarRustImage_blit(JNIEnv *env, jobject self, jobject source, jobject output,
    jdouble x, jdouble y, jdouble width, jdouble height, jdouble opacity, jdoubleArray matrix,
    jboolean crop, jboolean opaque) {
    (void)self;
    AndroidBitmapInfo src, dst;
    if (!source || !output || (*env)->IsSameObject(env, source, output) ||
        !rgba8(env, source, &src) || !rgba8(env, output, &dst)) return 1;
    jdouble m[6] = {1,0,0,1,0,0};
    if (matrix) {
        if ((*env)->GetArrayLength(env, matrix) != 6) return 1;
        (*env)->GetDoubleArrayRegion(env, matrix, 0, 6, m);
        if ((*env)->ExceptionCheck(env)) return 1;
    }
    MizarImageBlit spec = {x,y,width,height,opacity,m[0],m[1],m[2],m[3],m[4],m[5],crop,opaque ? 2u : 0u};
    void *input = NULL, *result = NULL;
    if (AndroidBitmap_lockPixels(env, source, &input) != ANDROID_BITMAP_RESULT_SUCCESS) return 1;
    jint status = 1;
    if (AndroidBitmap_lockPixels(env, output, &result) == ANDROID_BITMAP_RESULT_SUCCESS) {
        if (input && result) status = mizar_image_blit_rgba8(
            input, (size_t)src.stride * src.height, src.width, src.height, src.stride,
            result, (size_t)dst.stride * dst.height, dst.width, dst.height, dst.stride, spec);
        if (AndroidBitmap_unlockPixels(env, output) != ANDROID_BITMAP_RESULT_SUCCESS) status = -1;
    }
    if (AndroidBitmap_unlockPixels(env, source) != ANDROID_BITMAP_RESULT_SUCCESS) status = -1;
    return status;
}

// Android's Canvas beats the general scalar loop. Only hand off to Rust
// when the decoded image actually matches an ARM64 vector kernel.
static int accelerated(AndroidBitmapInfo src, AndroidBitmapInfo dst) {
    return (dst.width >= 8 && src.width * 2 == dst.width * 3 && src.height * 2 == dst.height * 3) ||
           (dst.width >= 12 && src.width * 3 == dst.width * 4 && src.height * 3 == dst.height * 4) ||
           (dst.width >= 4 && src.width == dst.width * 2 && src.height == dst.height * 2);
}

// Both bitmaps are private to the image worker; never retain their pointers across JNI calls.
JNIEXPORT jboolean JNICALL
Java_org_mizar_playground_MizarRustImage_resize(JNIEnv *env, jobject self, jobject source, jobject output) {
    (void)self;
#if defined(__ANDROID__) && !defined(__aarch64__)
    return JNI_FALSE;
#endif
    AndroidBitmapInfo src, dst;
    if (!source || !output || (*env)->IsSameObject(env, source, output) ||
        !rgba8(env, source, &src) || !rgba8(env, output, &dst) ||
        !accelerated(src, dst)) return JNI_FALSE;

    void *input = NULL, *result = NULL;
    if (AndroidBitmap_lockPixels(env, source, &input) != ANDROID_BITMAP_RESULT_SUCCESS) return JNI_FALSE;
    jboolean success = JNI_FALSE;
    if (AndroidBitmap_lockPixels(env, output, &result) == ANDROID_BITMAP_RESULT_SUCCESS) {
        if (input && result && !mizar_image_resize_rgba8(
                input, (size_t)src.stride * src.height, src.width, src.height, src.stride,
                result, (size_t)dst.stride * dst.height, dst.width, dst.height, dst.stride)) {
            success = JNI_TRUE;
        }
        if (AndroidBitmap_unlockPixels(env, output) != ANDROID_BITMAP_RESULT_SUCCESS) success = JNI_FALSE;
    }
    if (AndroidBitmap_unlockPixels(env, source) != ANDROID_BITMAP_RESULT_SUCCESS) success = JNI_FALSE;
    return success;
}
