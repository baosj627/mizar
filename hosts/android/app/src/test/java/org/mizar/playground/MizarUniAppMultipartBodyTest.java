package org.mizar.playground;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.*;
import okhttp3.*;
import okio.*;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import static org.junit.Assert.*;

public class MizarUniAppMultipartBodyTest {
    @Rule public TemporaryFolder directory = new TemporaryFolder();

    static MultipartBody example(File source, String uploadName) {
        MultipartBody.Builder form = new MultipartBody.Builder("offline-boundary").setType(MultipartBody.FORM);
        form.addFormDataPart("title", "测试 & + %= 符");
        form.addFormDataPart("isCrosswise", "1");
        form.addFormDataPart("clientType", "1");
        MizarTransferService.addOwnedUploadPart(form, "file", source, ext -> "image/jpeg", uploadName);
        return form.build();
    }

    @Test public void outputMatchesClassicAndroidSdk() throws Exception {
        File source = directory.newFile("mizar-image-test.jpg"); Files.write(source.toPath(), new byte[] {65, 66, 67});
        MultipartBody form = example(source, "cropped_0.jpg");
        Request.Builder request = new Request.Builder().url("https://fixture.invalid/start");
        RequestBody body = MizarUniAppMultipartBody.configure(request, form, true);
        Buffer wire = new Buffer(); body.writeTo(wire);
        assertEquals("UTF-8", request.post(body).build().header("Charset"));
        assertEquals("multipart/form-data; boundary=offline-boundary", body.contentType().toString());
        assertTrue(body.isOneShot());
        assertEquals(wire.size(), body.contentLength());
        assertEquals(386L, body.contentLength());
        // 经典 App Android 上传器对相同的三个表单字段和假 JPEG（字节 ABC）实际写出的原始请求体。
        assertEquals("a2f1aa18ec283aad75670c4ba45e6eb38e26dc3c122c36996d2c1a3aeac896c5",
            ByteString.of(MessageDigest.getInstance("SHA-256").digest(wire.readByteArray())).hex());
    }

    @Test public void standardFormatRemainsUnchanged() throws Exception {
        File source = directory.newFile("mizar-image-existing.jpg");
        MultipartBody form = example(source, null);
        Request.Builder request = new Request.Builder().url("https://fixture.invalid/start");
        assertSame(form, MizarUniAppMultipartBody.configure(request, form, false));
        assertNull(request.post(form).build().header("Charset"));
        Buffer wire = new Buffer(); form.writeTo(wire);
        assertTrue(wire.readUtf8().contains("Content-Length:"));
    }

    @Test public void onlyCompleteNonduplicateFieldOrderIsAccepted() {
        Set<String> expected = new HashSet<>(Arrays.asList("z", "a", "b"));
        List<String> order = Arrays.asList("b","z","a");
        assertEquals(order, MizarUniAppMultipartBody.orderedFields(expected, order));
        for (List<String> invalid : Arrays.asList(Arrays.asList("a","a","b"), Arrays.asList("a","b"),
                                                  Arrays.asList("a","b","x"))) {
            try { MizarUniAppMultipartBody.orderedFields(expected, invalid); fail(); }
            catch (IllegalArgumentException accepted) { }
        }
    }

    @Test public void multipartFilenameNeverChangesFileTypeOrInjectsHeaders() throws Exception {
        File source = directory.newFile("mizar-image-test.jpg");
        for (String name : Arrays.asList("../outside.jpg","a\r\nx: bad.jpg","seal\".jpg","not-a-photo.png")) {
            try { example(source, name); fail(); } catch (IllegalArgumentException accepted) { }
        }
        try { example(directory.newFile("mizar-image-paper.pdf"), "fake.jpg"); fail(); }
        catch (IllegalArgumentException accepted) { }
        MultipartBody.Builder form = new MultipartBody.Builder().setType(MultipartBody.FORM);
        try { MizarTransferService.addOwnedUploadPart(form, "file", source, ext -> "image/png", "fake.jpg"); fail(); }
        catch (IllegalArgumentException accepted) { }
    }

    @Test public void computingFixedSizeDoesNotReadSourcesAndWriteErrorsPropagate() throws Exception {
        int[] writes = {0};
        RequestBody failing = new RequestBody() {
            public long contentLength() { return 1024; }
            public MediaType contentType() { return MediaType.get("image/jpeg"); }
            public void writeTo(BufferedSink sink) throws IOException { writes[0]++; throw new IOException("cancelled"); }
        };
        RequestBody body = new MizarUniAppMultipartBody(new MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("file","safe.jpg", failing).build());
        assertTrue(body.contentLength() > 1024); assertEquals(0, writes[0]);
        try { body.writeTo(new Buffer()); fail(); } catch (IOException expected) { assertEquals("cancelled", expected.getMessage()); }
        assertEquals(1, writes[0]);
    }
}
