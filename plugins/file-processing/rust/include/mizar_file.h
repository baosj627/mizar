#pragma once
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/* Caller owns an opaque, byte-aligned 128-byte state per operation. No aliasing.
 * Update accepts <=256 MiB cumulatively. Finish consumes the state, returns
 * SHA-256 then CRC-32/ISO-HDLC (big endian). 0 success; discard on error. */
#define MIZAR_FILE_STATE_BYTES 128
#define MIZAR_FILE_DIGEST_BYTES 36
int32_t mizar_file_init(uint8_t *state);
/* SHA-only mode avoids work on the checkpoint path. Finish still takes 36 bytes. */
int32_t mizar_file_sha_init(uint8_t *state);
int32_t mizar_file_update(uint8_t *state, const uint8_t *bytes, size_t len);
int32_t mizar_file_finish(uint8_t *state, uint8_t *out36);
int32_t mizar_file_stream(int32_t op, const uint32_t *sizes, size_t count, size_t limit, void *job,
    int32_t (*reader)(void *, size_t, uint8_t *, size_t),
    int32_t (*writer)(void *, const uint8_t *, size_t),
    int32_t (*step)(void *, const uint8_t *, uint32_t *, uint8_t *, uint32_t *, int32_t));
#ifdef __cplusplus
}
#endif

#ifdef MIZAR_FILE_TRANSFORMS
#include <errno.h>
#include <fcntl.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include <zlib.h>

typedef struct {
    int src[32], dest, op;
    z_stream codec;
    void *owner;
    int (*cancelled)(void *);
} MizarFileJob;

static inline int32_t mizar_read_part(void *ptr, size_t i, uint8_t *bytes, size_t n) {
    MizarFileJob *job = (MizarFileJob *)ptr;
    if (i >= 32 || (job->cancelled && job->cancelled(job->owner))) return -1;
    ssize_t got;
    do { got = read(job->src[i], bytes, n); } while (got < 0 && errno == EINTR);
    return (int32_t)got;
}

static inline int32_t mizar_write_part(void *ptr, const uint8_t *bytes, size_t n) {
    MizarFileJob *job = (MizarFileJob *)ptr;
    if (job->cancelled && job->cancelled(job->owner)) return -1;
    while (n) {
        ssize_t written = write(job->dest, bytes, n);
        if (written < 0 && errno == EINTR) continue;
        if (written <= 0) return -1;
        bytes += written;
        n -= (size_t)written;
    }
    return 0;
}

static inline int32_t mizar_codec_step(void *ptr, const uint8_t *src, uint32_t *used,
                                      uint8_t *dst, uint32_t *made, int32_t finish) {
    MizarFileJob *job = (MizarFileJob *)ptr;
    z_stream *z = &job->codec;
    z->next_in = (Bytef *)src; z->avail_in = *used;
    z->next_out = dst; z->avail_out = *made;
    int status = job->op == 1 ? deflate(z, finish ? Z_FINISH : Z_NO_FLUSH) : inflate(z, Z_NO_FLUSH);
    *used -= z->avail_in; *made -= z->avail_out;
    z->next_in = NULL; z->next_out = NULL;
    return status;
}

static inline int mizar_same_part(const struct stat *a, const struct stat *b) {
    if (!S_ISREG(b->st_mode) || b->st_nlink != 1 || b->st_ino != a->st_ino ||
        b->st_dev != a->st_dev || b->st_size != a->st_size) return 0;
#ifdef __APPLE__
    return b->st_mtimespec.tv_sec == a->st_mtimespec.tv_sec && b->st_mtimespec.tv_nsec == a->st_mtimespec.tv_nsec;
#else
    return b->st_mtim.tv_sec == a->st_mtim.tv_sec && b->st_mtim.tv_nsec == a->st_mtim.tv_nsec;
#endif
}

/* Private host paths only, held under transfer leases. No caller-selected
 * directory, output filename, replacement or archive member path. The host
 * must release the reservation on any negative return. */
static inline int mizar_transform_owned(int op, const char *const *sources, size_t count,
        const char *target, size_t limit, int (*cancelled)(void *), void *owner) {
    if (!sources || !count || count > 32 || !target || op < 0 || op > 2 ||
        (op && count != 1) || !limit || limit > 134217728) return -1;
    MizarFileJob job;
    memset(&job, 0, sizeof(job));
    job.op = op; job.dest = -1; job.cancelled = cancelled; job.owner = owner;
    struct stat before[32], actual, output;
    uint32_t sizes[32];
    size_t opened = 0;
    int result = -1;
    for (size_t i = 0; i < count; ++i) {
        if (!sources[i] || lstat(sources[i], &before[i]) || !S_ISREG(before[i].st_mode) ||
            before[i].st_nlink != 1 || before[i].st_size < 0) goto done;
        if (before[i].st_size > 268435456) { result = -2; goto done; }
        job.src[i] = open(sources[i], O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
        if (job.src[i] < 0) goto done;
        opened++;
        if (fstat(job.src[i], &actual) || !mizar_same_part(&before[i], &actual)) goto done;
        sizes[i] = (uint32_t)actual.st_size;
    }
    job.dest = open(target, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0600);
    if (job.dest < 0 || fstat(job.dest, &output) || !S_ISREG(output.st_mode) ||
        output.st_nlink != 1 || output.st_size) goto done;
    if (op == 1 && deflateInit2(&job.codec, 1, Z_DEFLATED, 31, 8, Z_DEFAULT_STRATEGY) != Z_OK) goto done;
    if (op == 2 && inflateInit2(&job.codec, 31) != Z_OK) goto done;
    result = mizar_file_stream(op, sizes, count, limit, &job, mizar_read_part, mizar_write_part, mizar_codec_step);
    if (op == 1 && deflateEnd(&job.codec) != Z_OK && result >= 0) result = -1;
    if (op == 2 && inflateEnd(&job.codec) != Z_OK && result >= 0) result = -1;
    if (result >= 0 && (fsync(job.dest) || fstat(job.dest, &actual) || actual.st_size != result ||
            actual.st_dev != output.st_dev || actual.st_ino != output.st_ino ||
            lstat(target, &output) || !mizar_same_part(&actual, &output))) result = -1;
done:
    if (job.dest >= 0 && close(job.dest)) result = -1;
    for (size_t i = 0; i < opened; ++i) {
        if (result >= 0 && (fstat(job.src[i], &actual) || !mizar_same_part(&before[i], &actual) ||
                lstat(sources[i], &actual) || !mizar_same_part(&before[i], &actual))) result = -1;
        if (close(job.src[i])) result = -1;
    }
    return result;
}
#endif
