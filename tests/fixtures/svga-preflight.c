#include "../../plugins/svga-processing/rust/include/mizar_svga.h"
#include <stdio.h>
#include <time.h>
#include <sys/resource.h>

static double now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1000. + ts.tv_nsec / 1e6;
}
static long rss_kib(void) {
    struct rusage usage;
    if (getrusage(RUSAGE_SELF, &usage) != 0) return 0;
#ifdef __APPLE__
    return usage.ru_maxrss / 1024;
#else
    return usage.ru_maxrss;
#endif
}
int main(int argc, char **argv) {
    char *src = malloc(11184813);
    if (!src) return 1;
    size_t n = fread(src, 1, 11184813, stdin);
    int loops = argc > 1 ? atoi(argv[1]) : 0;
    if (loops > 0) {
        long before = rss_kib();
        printf("{\"ms\":[");
        for (int i = 0; i < loops + 5; ++i) {
            double start = now_ms();
            MizarSvgaBytes packet = mizar_svga_prepare(src, n);
            if (!packet.data) return 2;
            free(packet.data);
            double elapsed = now_ms() - start;
            if (i >= 5) printf("%s%.6f", i == 5 ? "" : ",", elapsed);
        }
        printf("],\"rssDeltaKiB\":%ld}\n", rss_kib() - before);
    } else {
        MizarSvgaBytes packet = mizar_svga_prepare(src, n);
        if (packet.data) fwrite(packet.data, 1, packet.size, stdout);
        free(packet.data);
    }
    free(src);
    return 0;
}
