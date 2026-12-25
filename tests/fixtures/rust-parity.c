// Local ABI harness only. Reads deterministic test vectors on stdin.
#include "../../plugins/image-processing/rust/include/mizar_image.h"
#include "../../plugins/file-processing/rust/include/mizar_file.h"
#include "../../plugins/svga-processing/rust/include/mizar_svga.h"
#include "../../plugins/decimal-processing/rust/include/mizar_decimal.h"
#include "../../plugins/geo-processing/rust/include/mizar_geo.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static uint8_t data[3 * 1024 * 1024], decoded[2 * 1024 * 1024];

int main(int argc, char **argv) {
    if (argc < 2) return 1;
    size_t n = fread(data, 1, sizeof data, stdin);
    if (!feof(stdin) || ferror(stdin)) return 2;
    if (strcmp(argv[1], "decimal") == 0 || strcmp(argv[1], "geo") == 0) {
        int32_t written = (strcmp(argv[1], "geo") == 0 ? mizar_geo_batch : mizar_decimal_batch)(data, n, decoded, 32768);
        if (written < 1 || written > 32768) return 8;
        return fwrite(decoded, 1, written, stdout) != (size_t)written;
    }
    if (strcmp(argv[1], "svga") == 0) {
        if ((n / 4) * 3 > sizeof decoded) return 3;
        int32_t written = mizar_svga_decode(data, n, decoded, (n / 4) * 3);
        if (written < 1) return 3;
        return fwrite(decoded, 1, written, stdout) != (size_t)written;
    }
    if (strcmp(argv[1], "hash") == 0) {
        uint8_t state[MIZAR_FILE_STATE_BYTES], output[MIZAR_FILE_DIGEST_BYTES];
        if (mizar_file_init(state)) return 4;
        for (size_t pos = 0; pos < n; pos += 65536) {
            size_t chunk = n - pos > 65536 ? 65536 : n - pos;
            if (mizar_file_update(state, data + pos, chunk)) return 5;
        }
        if (mizar_file_finish(state, output)) return 6;
        return fwrite(output, 1, sizeof output, stdout) != sizeof output;
    }
    if (argc != 3 || mizar_image_filter_rgba8(data, n, atoi(argv[1]), strtod(argv[2], NULL))) return 7;
    return fwrite(data, 1, n, stdout) != n;
}
