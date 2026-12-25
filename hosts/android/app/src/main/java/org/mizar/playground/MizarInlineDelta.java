package org.mizar.playground;

import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** 仅在更新工作线程重组临时文件；完整模板的 SHA 校验、发布与整包回退由 updater 统一处理。 */
final class MizarInlineDelta {
  interface Asset { InputStream open() throws IOException; }
  interface Fetch { void download(String relativeFile, String sha, long size, File dest) throws Exception; }

  private static final int MAX_BYTES = 64 * 1024 * 1024;
  private static final Pattern SHA = Pattern.compile("[0-9a-f]{64}");

  private static int integer(Object value) throws IOException {
    if (value instanceof Number) {
      double n = ((Number) value).doubleValue();
      if (n >= 0 && n <= MAX_BYTES && n == (int) n) return (int) n;
    }
    throw new IOException("Invalid inline range");
  }

  private static String hash(Object value) throws IOException {
    if (!(value instanceof String) || !SHA.matcher((String) value).matches()) throw new IOException("Invalid inline hash");
    return (String) value;
  }

  private static final class Segment {
    final int offset, size;
    final String sha;
    Segment(JSONObject value) throws IOException {
      offset = integer(value.opt("offset"));
      size = integer(value.opt("size"));
      sha = hash(value.opt("sha256"));
    }
  }

  private static List<Segment> parse(JSONArray table, long limit) throws IOException {
    List<Segment> entries = new ArrayList<>();
    if (table == null) return entries;
    if (table.length() > 128 || limit > MAX_BYTES) throw new IOException("Inline index too large");
    int[] ranges = MizarPolicy.available() && table.length() > 0 ? new int[table.length() * 2] : null;
    int end = 0;
    for (int i = 0; i < table.length(); i++) {
      JSONObject row = table.optJSONObject(i);
      if (row == null) throw new IOException("Missing inline entry");
      Segment s = new Segment(row);
      if (ranges != null) {
        ranges[2*i] = s.offset;
        ranges[2*i+1] = s.size;
      } else if (s.size < 16384 || s.offset < end || s.offset + s.size > limit) throw new IOException("Invalid inline range");
      entries.add(s);
      end = s.offset + s.size;
    }
    if (ranges != null && MizarPolicy.segments(ranges, (int) limit) < 0) throw new IOException("Invalid inline range");
    return entries;
  }

  static void validateSegments(JSONArray table, long size) throws IOException {
    parse(table, size);
  }

  static boolean assemble(JSONObject delta, String fullSha, long fullSize, File output,
      File currentBundle, JSONArray currentSegments, JSONArray builtinSegments,
      Asset builtin, Fetch fetch) throws Exception {
    if (delta == null || fullSize <= 0 || fullSize > MAX_BYTES) return false;
    String lite = "main." + hash(fullSha).substring(0, 12) + ".lite.bundle";
    if (!lite.equals(delta.opt("file"))) return false;
    String liteSha = hash(delta.opt("sha256"));
    int liteSize = integer(delta.opt("size"));
    List<Segment> target = parse(delta.optJSONArray("segments"), fullSize);
    if (target.isEmpty() || liteSize == 0) return false;

    // 同一图片可出现在多个位置，只读一次。先按当前包、再按内置包的源顺序确定复用范围。
    Map<String, List<Segment>> needed = new LinkedHashMap<>();
    long total = liteSize;
    for (Segment s : target) {
      List<Segment> positions = needed.get(s.sha);
      if (positions == null) {
        positions = new ArrayList<>();
        needed.put(s.sha, positions);
      } else if (positions.get(0).size != s.size) return false;
      positions.add(s);
      total += s.size;
    }
    if (total != fullSize) return false;
    Map<String, List<Segment>> missing = new LinkedHashMap<>(needed);
    List<Segment> installed = currentBundle != null && currentBundle.isFile()
        ? select(parse(currentSegments, currentBundle.length()), missing) : new ArrayList<>();
    List<Segment> embedded = builtin != null && !missing.isEmpty()
        ? select(parse(builtinSegments, MAX_BYTES), missing) : new ArrayList<>();
    if (missing.size() > 4) return false;
    long transfer = liteSize;
    for (List<Segment> positions : missing.values()) transfer += positions.get(0).size;
    if (transfer >= fullSize || !output.createNewFile()) return false;

    boolean complete = false;
    try {
      try (RandomAccessFile out = new RandomAccessFile(output, "rw")) {
        Writer writer = new Writer(out);
        if (!installed.isEmpty()) try (InputStream stream = new FileInputStream(currentBundle)) {
          writer.reuse(stream, installed, needed);
        }
        if (!embedded.isEmpty()) try (InputStream stream = builtin.open()) {
          writer.reuse(stream, embedded, needed);
        }
        File part = File.createTempFile("inline-", ".part", output.getAbsoluteFile().getParentFile());
        try {
          fetch.download(lite, liteSha, liteSize, part);
          if (part.length() != liteSize) throw new IOException("Invalid lite size");
          try (InputStream stream = new FileInputStream(part)) {
            int offset = 0;
            for (Segment s : target) {
              writer.copy(stream, offset, s.offset - offset, null);
              offset = s.offset + s.size;
            }
            writer.copy(stream, offset, (int) fullSize - offset, null);
            writer.check(liteSha);
          }
          for (List<Segment> positions : missing.values()) {
            Segment s = positions.get(0);
            fetch.download("static/inline/" + s.sha + ".bundle", s.sha, s.size, part);
            if (part.length() != s.size) throw new IOException("Invalid inline size");
            try (InputStream stream = new FileInputStream(part)) {
              writer.copy(stream, 0, s.size, positions);
              writer.check(s.sha);
            }
          }
        } finally {
          if (!part.delete() && part.exists()) throw new IOException("Inline staging cleanup failed");
        }
        if (out.length() != fullSize) throw new IOException("Incomplete inline assembly");
        out.getFD().sync();
      }
      complete = true;
      return true;
    } finally {
      if (!complete && !output.delete() && output.exists()) throw new IOException("Inline output cleanup failed");
    }
  }

  private static List<Segment> select(List<Segment> entries, Map<String, List<Segment>> missing) {
    List<Segment> selected = new ArrayList<>();
    for (Segment s : entries) {
      List<Segment> positions = missing.get(s.sha);
      if (positions != null && positions.get(0).size == s.size) {
        selected.add(s);
        missing.remove(s.sha);
      }
    }
    return selected;
  }

  private static final class Writer {
    final byte[] buffer = new byte[64 * 1024];
    final MessageDigest digest;
    final RandomAccessFile output;
    Writer(RandomAccessFile output) throws Exception {
      this.output = output;
      digest = MessageDigest.getInstance("SHA-256");
    }

    void reuse(InputStream input, List<Segment> source, Map<String, List<Segment>> needed) throws IOException {
      int cursor = 0;
      for (Segment s : source) {
        while (cursor < s.offset) {
          long skipped = input.skip(s.offset - cursor);
          if (skipped > 0) cursor += (int) skipped;
          else if (input.read() < 0) throw new EOFException();
          else cursor++;
        }
        copy(input, 0, s.size, needed.get(s.sha));
        check(s.sha);
        cursor = s.offset + s.size;
      }
    }

    void copy(InputStream input, int offset, int length, List<Segment> positions) throws IOException {
      for (int done = 0; done < length;) {
        int count = input.read(buffer, 0, Math.min(buffer.length, length - done));
        if (count <= 0) throw new EOFException();
        digest.update(buffer, 0, count);
        if (positions == null) write(offset + done, count);
        else for (Segment position : positions) write(position.offset + done, count);
        done += count;
      }
    }

    void write(int offset, int count) throws IOException {
      output.seek(offset);
      output.write(buffer, 0, count);
    }

    void check(String expected) throws IOException {
      byte[] actual = digest.digest();
      for (int i = 0; i < actual.length; i++) {
        int n = Character.digit(expected.charAt(2 * i), 16) * 16 + Character.digit(expected.charAt(2 * i + 1), 16);
        if (n != (actual[i] & 255)) throw new IOException("Inline checksum mismatch");
      }
    }
  }
}
