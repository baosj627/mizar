package org.mizar.playground;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;
import okhttp3.*;
import okio.BufferedSink;

/** 经典 Android 上传协议：分片不带 Content-Length，但 HTTP 请求始终有准确的总长度。 */
final class MizarUniAppMultipartBody extends RequestBody {
    private final MultipartBody form;
    private final List<byte[]> prefixes = new ArrayList<>();
    private final byte[] end;
    private final long length;

    MizarUniAppMultipartBody(MultipartBody form) throws IOException {
        this.form = form;
        end = bytes("--" + form.boundary() + "--\r\n");
        long total = end.length;
        for (MultipartBody.Part part : form.parts()) {
            // 字段名和文件名已经由宿主校验并由 OkHttp 转义，只复用它生成的 Content-Disposition。
            String disposition = part.headers().get("Content-Disposition");
            if (disposition == null) throw new IOException("Missing form disposition");
            MediaType type = part.body().contentType();
            byte[] prefix = bytes("--" + form.boundary() + "\r\nContent-Disposition: " + disposition
                + "\r\n" + (type == null ? "" : "Content-Type: " + type + "\r\n") + "\r\n");
            prefixes.add(prefix);
            long size = part.body().contentLength();
            if (size < 0) throw new IOException("Upload part length is required");
            total += prefix.length + size + 2;
        }
        length = total;
    }

    private static byte[] bytes(String value) { return value.getBytes(StandardCharsets.UTF_8); }

    /** 在桥上按键显式保序，不依赖 JSONObject.keys() 的实现是否有序。 */
    static List<String> orderedFields(Set<String> fields, List<String> order) {
        if (fields.size() != order.size() || !fields.equals(new HashSet<>(order)))
            throw new IllegalArgumentException("Invalid multipart field order");
        return order;
    }

    static RequestBody configure(Request.Builder request, MultipartBody form, boolean useLegacyFormat) throws IOException {
        if (!useLegacyFormat) return form;
        request.header("Charset", "UTF-8");
        return new MizarUniAppMultipartBody(form);
    }

    @Override public MediaType contentType() { return form.contentType(); }
    @Override public long contentLength() { return length; }
    @Override public boolean isOneShot() { return true; }

    @Override public void writeTo(BufferedSink sink) throws IOException {
        for (int i = 0; i < form.size(); i++) {
            sink.write(prefixes.get(i));
            form.part(i).body().writeTo(sink);
            sink.writeUtf8("\r\n");
        }
        sink.write(end);
    }
}
