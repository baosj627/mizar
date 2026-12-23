package org.mizar.playground;

import android.net.Uri;
import android.os.Looper;
import com.facebook.common.executors.CallerThreadExecutor;
import com.facebook.common.memory.PooledByteBuffer;
import com.facebook.common.memory.PooledByteBufferInputStream;
import com.facebook.common.references.CloseableReference;
import com.facebook.datasource.DataSource;
import com.facebook.datasource.DataSubscriber;
import com.facebook.drawee.backends.pipeline.Fresco;
import com.facebook.imageformat.ImageFormat;
import com.facebook.imageformat.ImageFormatChecker;
import com.facebook.imagepipeline.common.Priority;
import com.facebook.imagepipeline.core.ImagePipelineFactory;
import com.facebook.imagepipeline.request.ImageRequest;
import com.facebook.imagepipeline.request.ImageRequestBuilder;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** 复用真实 Fresco 管线的编码缓存，不解码位图、不联网、不改动 SDK 缓存所有权。 */
final class MizarFrescoEncodedSource {
    private static final long LOOKUP_TIMEOUT_MILLIS = 1500;
    private MizarFrescoEncodedSource() {}

    static long copy(String url, File destination, int limit) throws IOException, InterruptedException {
        return copy(url, destination, limit, LOOKUP_TIMEOUT_MILLIS);
    }

    static long copy(String url, File destination, int limit, long timeoutMillis) throws IOException, InterruptedException {
        // 该方法仅由文件池 IO 队列调用；即使误接入主线程也绝不等待或读取缓存。
        if (Looper.myLooper() == Looper.getMainLooper() || !ImagePipelineFactory.hasBeenInitialized()) return 0;
        ImageRequest request = ImageRequestBuilder.newBuilderWithSource(Uri.parse(url))
                .setLowestPermittedRequestLevel(ImageRequest.RequestLevel.DISK_CACHE)
                .setRequestPriority(Priority.LOW).build();
        DataSource<CloseableReference<PooledByteBuffer>> source = Fresco.getImagePipeline().fetchEncodedImage(request, null);
        CloseableReference<PooledByteBuffer> reference = null;
        try {
            CountDownLatch completed = new CountDownLatch(1);
            source.subscribe(new DataSubscriber<CloseableReference<PooledByteBuffer>>() {
                @Override public void onNewResult(DataSource<CloseableReference<PooledByteBuffer>> value) { if (value.isFinished()) completed.countDown(); }
                @Override public void onFailure(DataSource<CloseableReference<PooledByteBuffer>> value) { completed.countDown(); }
                @Override public void onCancellation(DataSource<CloseableReference<PooledByteBuffer>> value) { completed.countDown(); }
                @Override public void onProgressUpdate(DataSource<CloseableReference<PooledByteBuffer>> value) {}
            }, CallerThreadExecutor.getInstance());
            if (!completed.await(timeoutMillis, TimeUnit.MILLISECONDS) || source.isClosed() || !source.isFinished() || source.hasFailed()) return 0;
            reference = source.getResult();
            if (!CloseableReference.isValid(reference)) return 0;
            PooledByteBuffer buffer = reference.get();
            int expected = buffer.size();
            if (expected <= 0 || expected > limit) return Math.max(0, expected);
            // 只有完整回执且确认为图片格式的编码数据才入库，不缓存部分流或未知内容。
            try (PooledByteBufferInputStream header = new PooledByteBufferInputStream(buffer)) {
                if (ImageFormat.UNKNOWN.equals(ImageFormatChecker.getImageFormat(header))) return 0;
            }
            long written = 0;
            try (PooledByteBufferInputStream input = new PooledByteBufferInputStream(buffer);
                 FileOutputStream output = new FileOutputStream(destination)) {
                byte[] bytes = new byte[16384];
                int count;
                while ((count = input.read(bytes)) != -1) {
                    if (Thread.currentThread().isInterrupted()) throw new InterruptedException("图片缓存复制已取消");
                    written += count;
                    if (written > limit || written > expected) throw new IOException("编码图片超出完整长度");
                    output.write(bytes, 0, count);
                }
                if (written != expected) throw new IOException("编码图片未完整复制");
                output.getFD().sync();
            }
            return written;
        } finally {
            CloseableReference.closeSafely(reference);
            source.close();
        }
    }
}
