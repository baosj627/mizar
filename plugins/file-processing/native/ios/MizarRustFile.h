#pragma once
#import <Foundation/Foundation.h>
#include <errno.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#include "../../rust/include/mizar_file.h"

#ifdef MIZAR_FILE_TRANSFORMS
static inline int MizarFileCancelled(void *owner) {
  BOOL (^cancelled)(void) = (__bridge BOOL (^)(void))owner;
  return cancelled();
}
#endif

static inline BOOL MizarSameHashFile(struct stat a, struct stat b) {
  return S_ISREG(b.st_mode) && b.st_nlink == 1 && a.st_dev == b.st_dev && a.st_ino == b.st_ino
      && a.st_size == b.st_size && a.st_mtimespec.tv_sec == b.st_mtimespec.tv_sec
      && a.st_mtimespec.tv_nsec == b.st_mtimespec.tv_nsec && a.st_ctimespec.tv_sec == b.st_ctimespec.tv_sec
      && a.st_ctimespec.tv_nsec == b.st_ctimespec.tv_nsec;
}

static inline NSString *MizarDigestHex(const uint8_t *bytes, size_t length) {
  static const char digits[] = "0123456789abcdef";
  char hex[64];
  if (length > sizeof(hex)/2) return nil;
  for (size_t i = 0; i < length; i++) {
    hex[2*i] = digits[bytes[i] >> 4];
    hex[2*i+1] = digits[bytes[i] & 15];
  }
  return [[NSString alloc] initWithBytes:hex length:length*2 encoding:NSASCIIStringEncoding];
}

// URL 必须由宿主用 fileId 取得并持有租约；后台仅读同一普通文件，不解析外部路径。
static inline NSDictionary *MizarRustHashManagedFile(NSURL *url, BOOL (^cancelled)(void), NSString **error) {
  *error = @"MEDIA_ERROR";
  struct stat original, opened, after;
  if (!url.isFileURL || lstat(url.fileSystemRepresentation, &original) != 0 || !S_ISREG(original.st_mode)
      || original.st_nlink != 1 || original.st_size < 0) return nil;
  if (original.st_size > 256LL * 1024 * 1024) { *error = @"RESOURCE_EXHAUSTED"; return nil; }
  int fd = open(url.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
  if (fd < 0) return nil;
  uint8_t state[MIZAR_FILE_STATE_BYTES] = {0}, digest[MIZAR_FILE_DIGEST_BYTES], bytes[65536];
  BOOL ok = fstat(fd, &opened) == 0 && MizarSameHashFile(original, opened) && mizar_file_init(state) == 0;
  off_t remaining = original.st_size;
  while (ok && remaining) {
    if (cancelled()) { *error = @"CANCELLED"; ok = NO; break; }
    ssize_t count = read(fd, bytes, MIN((size_t)remaining, sizeof(bytes)));
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0 || mizar_file_update(state, bytes, (size_t)count) != 0) { ok = NO; break; }
    remaining -= count;
  }
  ok = ok && read(fd, bytes, 1) == 0 && fstat(fd, &after) == 0 && MizarSameHashFile(original, after)
      && lstat(url.fileSystemRepresentation, &after) == 0 && MizarSameHashFile(original, after)
      && mizar_file_finish(state, digest) == 0;
  if (close(fd) != 0 || !ok) return nil;
  *error = nil;
  return @{@"sha256": MizarDigestHex(digest, 32), @"crc32": MizarDigestHex(digest+32, 4), @"size": @(original.st_size)};
}
