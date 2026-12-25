// Exercise the exact POSIX host / Rust streaming ABI on private test inputs.
#define MIZAR_FILE_TRANSFORMS
#include "../../plugins/file-processing/rust/include/mizar_file.h"
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

static int cancel(void *owner) { return ++*(int *)owner >= 3; }

int main(int argc, char **argv) {
    if (argc < 5 || argc > 36) return 1;
    int checks = 0;
    struct timespec before, after;
    clock_gettime(CLOCK_MONOTONIC, &before);
    int result = mizar_transform_owned(atoi(argv[1]), (const char *const *)&argv[4],
        (size_t)argc - 4, argv[3], (size_t)atoi(argv[2]), getenv("MIZAR_TEST_CANCEL") ? cancel : NULL, &checks);
    clock_gettime(CLOCK_MONOTONIC, &after);
    double ms = (after.tv_sec - before.tv_sec) * 1000.0 + (after.tv_nsec - before.tv_nsec) / 1e6;
    printf("{\"result\":%d,\"elapsedMs\":%.3f}\n", result, ms);
    return 0;
}
