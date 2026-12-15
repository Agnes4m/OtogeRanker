#include <jni.h>
#include <dlfcn.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

/**
 * Bridges to the bundled libmaimai_tech.so (ABI v1):
 *   request  = UTF-8 JSON {"op":"save","code":"SGWCMAID..."}
 *   response = UTF-8 JSON {error?, logout_confirmed?, player?, scores?}
 * dlopen keeps the app usable when the parser library is missing or its
 * dependencies fail to resolve — we surface that as a JSON error instead.
 */
JNIEXPORT jbyteArray JNICALL
Java_com_otogeranker_or_MaimaiSavePlugin_nativeRead(JNIEnv *env, jobject instance, jbyteArray input) {
    (void)instance;
    void *library = dlopen("libmaimai_tech.so", RTLD_NOW | RTLD_LOCAL);
    if (!library) return NULL;
    uint32_t (*version)(void) = dlsym(library, "maimai_abi_version");
    char *(*call)(const char *) = dlsym(library, "maimai_call");
    void (*release)(char *) = dlsym(library, "maimai_string_free");
    jbyteArray output = NULL;
    if (version && call && release && version() == 1) {
        jsize length = (*env)->GetArrayLength(env, input);
        char *request = malloc((size_t)length + 1);
        if (request) {
            (*env)->GetByteArrayRegion(env, input, 0, length, (jbyte *)request);
            request[length] = '\0';
            if (!(*env)->ExceptionCheck(env)) {
                char *result = call(request);
                if (result) {
                    size_t size = strlen(result);
                    if (size <= INT32_MAX) {
                        output = (*env)->NewByteArray(env, (jsize)size);
                        if (output) (*env)->SetByteArrayRegion(env, output, 0, (jsize)size, (const jbyte *)result);
                    }
                    release(result);
                }
            }
            free(request);
        }
    }
    dlclose(library);
    return output;
}
