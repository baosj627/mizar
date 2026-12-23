package org.mizar.playground;

import java.io.File;
import java.nio.file.Files;
import java.util.HashMap;
import java.util.Map;
import okhttp3.MultipartBody;
import okio.Buffer;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import static org.junit.Assert.*;

public class MizarImageUploadPartTest {
    @Rule public TemporaryFolder folder = new TemporaryFolder();
    private String writtenPart(String name, Map<String, String> platformTypes) throws Exception {
        return writtenPart(name, platformTypes, false);
    }
    private String writtenPart(String name, Map<String, String> platformTypes, boolean classicFormat) throws Exception {
        File cover = folder.newFile(name);
        Files.write(cover.toPath(), new byte[]{65, 66, 67});
        MultipartBody.Builder parts = new MultipartBody.Builder("test-boundary").setType(MultipartBody.FORM);
        MizarTransferService.addOwnedUploadPart(parts, "file", cover, platformTypes::get, null, classicFormat);
        Buffer wire = new Buffer();
        parts.build().writeTo(wire);
        String body = wire.readUtf8();
        assertTrue(body.contains("name=\"file\"; filename=\"" + name + "\"\r\n"));
        assertFalse(body.contains(folder.getRoot().getAbsolutePath()));
        assertTrue(body.contains("\r\n\r\nABC\r\n"));
        return body;
    }
    @Test public void croppedCoverKeepsImageNameAndType() throws Exception {
        Map<String, String> types = new HashMap<>();
        types.put("jpg", "image/jpeg");
        types.put("png", "image/png");
        assertTrue(writtenPart("mizar-image-test.JPG", types).contains("Content-Type: image/jpeg\r\n"));
        assertTrue(writtenPart("mizar-media-test.png", types).contains("Content-Type: image/png\r\n"));
    }
    @Test public void nonRasterAndUnknownFilesKeepBinaryContract() throws Exception {
        Map<String, String> types = new HashMap<>();
        types.put("svg", "image/svg+xml");
        types.put("html", "text/html");
        for (String file : new String[]{"untitled", "unknown.dct", "vector.svg", "page.html"})
            assertTrue(writtenPart(file, types).contains("Content-Type: application/octet-stream\r\n"));
    }
    @Test public void classicVideoAndInvoiceKeepTheirTypesWithoutChangingGenericUploads() throws Exception {
        Map<String, String> types = new HashMap<>();
        types.put("mp4", "video/mp4"); types.put("pdf", "application/pdf"); types.put("html", "text/html");
        assertTrue(writtenPart("meeting.mp4", types, true).contains("Content-Type: video/mp4\r\n"));
        assertTrue(writtenPart("invoice.pdf", types, true).contains("Content-Type: application/pdf\r\n"));
        assertTrue(writtenPart("normal.mp4", types).contains("Content-Type: application/octet-stream\r\n"));
        assertTrue(writtenPart("active.html", types, true).contains("Content-Type: application/octet-stream\r\n"));
    }
}
