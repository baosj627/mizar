#include "mizar_policy.h"
#include <jni.h>
#define API(name) JNIEXPORT jint JNICALL Java_org_mizar_playground_MizarPolicy_##name

API(storageJson)(JNIEnv *env, jclass cls, jstring text) {
    (void)cls;
    jsize n = text ? (*env)->GetStringLength(env, text) : 0;
    if (n < 4096 || n > 1048576) return 0;
    const jchar *units = (*env)->GetStringChars(env, text, NULL);
    if (!units) return 0;
    int valid = mizar_policy_storage_json(units, (size_t)n);
    (*env)->ReleaseStringChars(env, text, units);
    return valid;
}

API(plan)(JNIEnv *env, jclass cls, jint flags, jint timeout) {
    (void)env; (void)cls;
    return mizar_policy_network(flags, timeout);
}
API(versions)(JNIEnv *env, jclass cls, jstring left, jstring right) {
    (void)cls;
    if (!left || !right) return -2;
    jsize na = (*env)->GetStringUTFLength(env, left), nb = (*env)->GetStringUTFLength(env, right);
    if (na > 64 || nb > 64) return -2;
    const char *a = (*env)->GetStringUTFChars(env, left, NULL);
    if (!a) return -2;
    const char *b = (*env)->GetStringUTFChars(env, right, NULL);
    int result = b ? mizar_policy_compare(a, na, b, nb) : -2;
    if (b) (*env)->ReleaseStringUTFChars(env, right, b);
    (*env)->ReleaseStringUTFChars(env, left, a);
    return result;
}
API(segments)(JNIEnv *env, jclass cls, jintArray pairs, jint limit) {
    (void)cls;
    jsize n = pairs ? (*env)->GetArrayLength(env, pairs) : 0;
    if (n <= 0 || n > 256) return -1;
    jint values[256];
    (*env)->GetIntArrayRegion(env, pairs, 0, n, values);
    return (*env)->ExceptionCheck(env) ? -1 : mizar_policy_segments(values, n, limit);
}
API(cache)(JNIEnv *env, jclass cls, jdoubleArray records, jdouble ttl, jdouble skew, jint maximum) {
    (void)cls;
    jsize n = records ? (*env)->GetArrayLength(env, records) : 0;
    if (n <= 0 || n > 2002) return -1;
    jdouble *p = (*env)->GetDoubleArrayElements(env, records, NULL);
    if (!p) return -1;
    int result = mizar_policy_cache(p, n, ttl, skew, maximum);
    (*env)->ReleaseDoubleArrayElements(env, records, p, result < 0 ? JNI_ABORT : 0);
    return result;
}
