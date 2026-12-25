#include <jni.h>
#include <stdlib.h>
#include "mizar_decimal.h"

JNIEXPORT jstring JNICALL Java_org_mizar_playground_MizarDeviceFragment_decimalBatch(
    JNIEnv *env, jclass type, jstring input) {
    if (!input || (*env)->GetStringLength(env, input) > 131072) return NULL;
    jsize n = (*env)->GetStringUTFLength(env, input);
    if (!n || n > 131072) return NULL;
    const char *data = (*env)->GetStringUTFChars(env, input, NULL);
    if (!data) return NULL;
    uint8_t *buffer = malloc(32769);
    int32_t size = buffer ? mizar_decimal_batch((const uint8_t *)data, n, buffer, 32768) : -1;
    (*env)->ReleaseStringUTFChars(env, input, data);
    jstring result = NULL;
    if (size > 0 && size <= 32768) {
        buffer[size] = 0;
        result = (*env)->NewStringUTF(env, (const char *)buffer);
    }
    free(buffer);
    return result;
}
