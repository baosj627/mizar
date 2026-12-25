package org.mizar.playground;

import android.content.Context;
import android.util.AtomicFile;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;

/** 图片源文件池独立于 Fresco；同进程共享索引和 LRU，磁盘及网络均不占用 UI 线程。 */
final class MizarImageSourceCache {
    static final List<String> OPERATIONS = Arrays.asList("lookupImageSourceCache", "resolveImageSourceCache", "removeImageSourceCache");
    private static final Object LOCK = new Object();
    // 桥接准入只持有短锁，不能等待后台索引读取、目录扫描或 fsync。
    // 磁盘事务可短暂取得 LOCK 读取代次；反向顺序（LOCK -> DISK_LOCK）禁止使用。
    private static final Object DISK_LOCK = new Object();
    private static final int FILE_LIMIT = 16 * 1024 * 1024, INDEX_LIMIT = 12 * 1024 * 1024;
    private static final long AGE_LIMIT = 30L * 24 * 60 * 60 * 1000;
    private static final ThreadPoolExecutor IO = new ThreadPoolExecutor(4, 4, 30, TimeUnit.SECONDS,
            new SynchronousQueue<>(), runnable -> { Thread thread = new Thread(runnable, "mizar-image-source-cache"); thread.setDaemon(true); return thread; }, new ThreadPoolExecutor.AbortPolicy());
    // 本地查询/删除不占下载槽；最多 64 个本地等待者和一个合并写任务，队列不会无限增长。
    private static final ScheduledThreadPoolExecutor LOCAL = new ScheduledThreadPoolExecutor(1,
            runnable -> { Thread thread = new Thread(runnable, "mizar-image-source-local"); thread.setDaemon(true); return thread; });
    private static final Object FLUSH_LOCK = new Object();
    private static ScheduledFuture<?> flushTask;
    private static long flushAt, flushGeneration;
    private static final LinkedHashMap<String, PoolState> POOLS = new LinkedHashMap<>();
    static { LOCAL.setRemoveOnCancelPolicy(true); }
    private static final Map<String, List<Waiter>> FLIGHTS = new HashMap<>();
    private static final Map<String, Long> EPOCHS = new HashMap<>();
    private static final Set<String> TEMPORARIES = new HashSet<>();
    private static int waiters, localWaiters;
    private final File root;
    private final BooleanSupplier active;
    /** 仅复制渲染器已经取得的完整编码图片；0 为未命中，不能在此端口再次联网。 */
    interface EncodedSource { long copy(String url, File destination, int limit) throws Exception; }
    private final EncodedSource encodedSource;
    private volatile boolean disposed;
    private static final class Failure extends Exception { final String code; Failure(String code) { super(code); this.code = code; } }
    private static final class Options {
        final String url; final int count; final long age;
        Options(String url, int count, long age) { this.url = url; this.count = count; this.age = age; }
    }
    private static final class Record {
        final String url, name; final long createdAt, lastUsedAt, size;
        Record(String url, String name, long createdAt, long lastUsedAt, long size) { this.url = url; this.name = name; this.createdAt = createdAt; this.lastUsedAt = lastUsedAt; this.size = size; }
        JSONObject json() throws Exception { JSONObject value = new JSONObject(); value.put("url", url); value.put("name", name); value.put("createdAt", createdAt); value.put("lastUsedAt", lastUsedAt); value.put("size", size); return value; }
    }
    private static final class PoolState {
        final File directory;
        final LinkedHashMap<String, Record> records = new LinkedHashMap<>();
        boolean dirty;
        PoolState(File directory, List<Record> records) { this.directory = directory; replace(records); }
        void replace(List<Record> values) { records.clear(); for (Record record : values) records.put(record.url, record); dirty = false; }
        List<Record> snapshot() { return new ArrayList<>(records.values()); }
    }
    private static final class Waiter {
        final MizarImageSourceCache owner; final BridgeResult.Once done;
        Waiter(MizarImageSourceCache owner, BridgeResult.Once done) { this.owner = owner; this.done = done; }
        void complete(Map<String, Object> result) {
            try { done.complete(owner.disposed || !owner.active.getAsBoolean() ? BridgeResult.failure("CANCELLED", "Image source owner retired.") : result); } catch (RuntimeException ignored) { /* A retired consumer cannot retain admission. */ }
        }
    }
    MizarImageSourceCache(Context context, BooleanSupplier active) {
        this(context, active, (url, destination, limit) -> 0);
    }
    MizarImageSourceCache(Context context, BooleanSupplier active, EncodedSource encodedSource) {
        root = new File(context.getApplicationContext().getFilesDir(), "mizar-image-source-cache-v1"); this.active = active;
        this.encodedSource = encodedSource;
    }
    static boolean handles(String action) { return OPERATIONS.contains(action); }
    void dispose() {
        disposed = true;
        // 正常退出尽快保存访问时间；只调度共享任务，不在 UI 线程等磁盘或保留退役宿主。
        scheduleFlush(0);
    }
    void invoke(String action, String json, BridgeResult.Once done) {
        final Options input;
        try { if (disposed || !active.getAsBoolean()) throw new Failure("CANCELLED"); input = options(json); if (!handles(action)) throw new Failure("UNSUPPORTED"); }
        catch (Exception error) { done.complete(failure(error)); return; }
        final String key = flightKey(action, input), resolveKey = flightKey("resolveImageSourceCache", input);
        final boolean local = !"resolveImageSourceCache".equals(action);
        synchronized (LOCK) {
            if ((local ? localWaiters : waiters) >= 64) { done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Image-source cache callbacks are busy.")); return; }
            List<Waiter> existing = FLIGHTS.get(key);
            if (existing != null) { existing.add(new Waiter(this, done)); if (local) localWaiters++; else waiters++; return; }
            List<Waiter> accepted = new ArrayList<>(); accepted.add(new Waiter(this, done)); FLIGHTS.put(key, accepted);
            if (local) localWaiters++; else waiters++;
            if (!local && !EPOCHS.containsKey(resolveKey)) EPOCHS.put(resolveKey, 0L);
            // 在准入时捕获删除代次，排队期间发生的删除也不能被迟到下载回填。
            final long epoch = EPOCHS.getOrDefault(resolveKey, 0L);
            try { (local ? LOCAL : IO).execute(() -> {
                Map<String, Object> result;
                try { result = BridgeResult.success(!local ? resolve(input, epoch) : "lookupImageSourceCache".equals(action) ? lookup(input) : remove(input)); }
                catch (Exception error) { result = failure(error); }
                catch (OutOfMemoryError exhausted) { result = BridgeResult.failure("RESOURCE_EXHAUSTED", "Image-source cache memory exhausted."); }
                List<Waiter> callbacks;
                synchronized (LOCK) { callbacks = FLIGHTS.remove(key); if (callbacks != null) { if (local) localWaiters -= callbacks.size(); else waiters -= callbacks.size(); } if (!FLIGHTS.containsKey(resolveKey)) EPOCHS.remove(resolveKey); }
                if (callbacks != null) for (Waiter callback : callbacks) callback.complete(result);
            }); } catch (RejectedExecutionException busy) {
                FLIGHTS.remove(key); if (!FLIGHTS.containsKey(resolveKey)) EPOCHS.remove(resolveKey); if (local) localWaiters--; else waiters--; done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Image-source cache workers are busy."));
            }
        }
    }
    private String flightKey(String action, Options input) { return root.getAbsolutePath() + "/" + input.count + "-" + input.age + "/" + action + "/" + input.url; }
    private static Options options(String json) throws Exception {
        if (json == null || json.length() > 9000) throw new Failure("INVALID_ARGUMENT");
        JSONObject value = new JSONObject(json);
        if (value.length() != 3 || !value.has("url") || !value.has("maxCount") || !value.has("maxAge") || !(value.get("url") instanceof String)
                || !(value.get("maxCount") instanceof Number) || !(value.get("maxAge") instanceof Number)) throw new Failure("INVALID_ARGUMENT");
        String url = (String)value.get("url");
        if (url.isEmpty() || url.length() > 8192 || url.matches("(?s).*[\\\\\\s\\p{Cntrl}].*")) throw new Failure("INVALID_ARGUMENT");
        URI uri = new URI(url);
        if (!("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme())) || uri.getHost() == null || uri.getUserInfo() != null) throw new Failure("INVALID_ARGUMENT");
        double count = ((Number)value.get("maxCount")).doubleValue(), age = ((Number)value.get("maxAge")).doubleValue();
        if (!Double.isFinite(count) || count != Math.floor(count) || count < 1 || count > 1000 || !Double.isFinite(age) || age != Math.floor(age) || age < 1 || age > AGE_LIMIT) throw new Failure("INVALID_ARGUMENT");
        return new Options(url, (int)count, (long)age);
    }
    private File pool(Options input) throws Exception {
        // Android can alias the platform-owned files parent (/data/user/0 vs
        // /data/data). Resolve that parent, while rejecting links in our own
        // cache leaves rather than rejecting a legitimate application path.
        File base = new File(root.getParentFile().getCanonicalFile(), root.getName()); directory(base);
        File result = new File(base, input.count + "-" + input.age);
        if (!result.exists()) {
            File[] pools = base.listFiles(); if (pools == null) throw new Failure("STORAGE_ERROR");
            if (pools.length >= 32) throw new Failure("RESOURCE_EXHAUSTED");
            directory(result);
        }
        if (!result.isDirectory() || !result.getCanonicalFile().equals(result.getAbsoluteFile())) throw new Failure("STORAGE_ERROR");
        return result;
    }
    private static void directory(File directory) throws Exception {
        if (!directory.exists() && !directory.mkdirs() && !directory.isDirectory()) throw new Failure("STORAGE_ERROR");
        if (!directory.isDirectory() || !directory.getCanonicalFile().equals(directory.getAbsoluteFile())) throw new Failure("STORAGE_ERROR");
    }
    private static String hash(String url) throws Exception {
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(url.getBytes(StandardCharsets.UTF_8)); StringBuilder text = new StringBuilder(64);
        final String hex = "0123456789abcdef"; for (byte value : bytes) text.append(hex.charAt((value & 255) >>> 4)).append(hex.charAt(value & 15)); return text.toString();
    }
    private static File exactFile(File pool, String name) throws Exception {
        if (!name.matches("[a-f0-9]{64}-[a-f0-9-]{36}\\.image")) throw new Failure("STORAGE_ERROR");
        File file = new File(pool, name);
        if (!file.getCanonicalFile().equals(file.getAbsoluteFile())) throw new Failure("STORAGE_ERROR"); return file;
    }
    private static List<Record> index(File pool) throws Exception {
        AtomicFile source = new AtomicFile(new File(pool, "index.json"));
        if (!source.getBaseFile().exists() && !new File(pool, "index.json.bak").exists()) return new ArrayList<>();
        byte[] bytes;
        try (InputStream stream = source.openRead(); ByteArrayOutputStream body = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192]; int size; while ((size = stream.read(buffer)) != -1) { if (body.size() + size > INDEX_LIMIT) throw new Failure("STORAGE_ERROR"); body.write(buffer, 0, size); } bytes = body.toByteArray();
        }
        JSONObject value = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
        if (value.length() != 2 || value.optInt("version", 0) != 1) throw new Failure("STORAGE_ERROR");
        JSONArray entries = value.getJSONArray("entries"); if (entries.length() > 1000) throw new Failure("STORAGE_ERROR");
        List<Record> records = new ArrayList<>(); Set<String> urls = new HashSet<>(), names = new HashSet<>();
        for (int n = 0; n < entries.length(); n++) {
            JSONObject entry = entries.getJSONObject(n); String url = entry.getString("url"), name = entry.getString("name"); long created = entry.getLong("createdAt"), used = entry.getLong("lastUsedAt"), size = entry.getLong("size");
            if (entry.length() != 5 || url.isEmpty() || url.length() > 8192 || !name.startsWith(hash(url) + "-") || !urls.add(url) || !names.add(name) || created < 0 || used < created || size < 1 || size > FILE_LIMIT) throw new Failure("STORAGE_ERROR");
            exactFile(pool, name); records.add(new Record(url, name, created, used, size));
        }
        return records;
    }
    private static void commit(File pool, List<Record> records) throws Exception {
        JSONArray entries = new JSONArray(); for (Record record : records) entries.put(record.json()); JSONObject value = new JSONObject(); value.put("version", 1); value.put("entries", entries);
        AtomicFile destination = new AtomicFile(new File(pool, "index.json")); FileOutputStream stream = null;
        try { stream = destination.startWrite(); stream.write(value.toString().getBytes(StandardCharsets.UTF_8)); destination.finishWrite(stream); }
        catch (Exception error) { if (stream != null) destination.failWrite(stream); throw error; }
    }
    /** Only files named by a fully validated private manifest are eligible for deletion. */
    private static boolean pruneForInsert(List<Record> records, List<Record> removed, Options input, long now) {
        if (!MizarPolicy.available() || records.isEmpty() || records.size() > 1000) return false;
        // snapshot 按 LRU 由旧到新排列；只传相对时间和排名，为新记录预留一个位置。
        double[] rows = new double[records.size() * 2];
        for (int i = 0; i < records.size(); i++) {
            rows[2 * i] = now - records.get(i).lastUsedAt;
            rows[2 * i + 1] = i;
        }
        int count = MizarPolicy.cache(rows, input.age, 0, input.count - 1);
        if (count < 0) return false;
        if (count == 0) return true;
        int kept = 0;
        for (int i = 0; i < records.size(); i++) {
            Record record = records.get(i);
            if (rows[2 * i] == 1) removed.add(record);
            else records.set(kept++, record);
        }
        records.subList(kept, records.size()).clear();
        return true;
    }
    private static void prune(File pool, List<Record> records, Options input, long now) throws Exception {
        List<Record> removed = new ArrayList<>();
        for (Iterator<Record> iterator = records.iterator(); iterator.hasNext();) {
            Record record = iterator.next(); File file = exactFile(pool, record.name);
            if (now < record.lastUsedAt || now - record.lastUsedAt >= input.age || !file.isFile() || file.length() != record.size) { iterator.remove(); removed.add(record); }
        }
        while (records.size() > input.count) removed.add(records.remove(0));
        if (!removed.isEmpty()) { commit(pool, records); for (Record record : removed) erase(exactFile(pool, record.name)); }
    }
    private static void erase(File file) throws Exception { if (file.exists() && !file.delete()) throw new Failure("STORAGE_ERROR"); }
    private static void cleanOrphans(File pool, List<Record> records) throws Exception {
        Set<String> names = new HashSet<>(); for (Record record : records) names.add(record.name);
        File[] files = pool.listFiles(); if (files == null) throw new Failure("STORAGE_ERROR");
        for (File file : files) {
            String name = file.getName();
            if (name.matches("[a-f0-9]{64}-[a-f0-9-]{36}\\.image") && !names.contains(name)) erase(exactFile(pool, name));
            else if (name.matches("\\.incoming-[a-zA-Z0-9-]+\\.tmp") && !TEMPORARIES.contains(file.getAbsolutePath())) {
                if (!file.getCanonicalFile().equals(file.getAbsoluteFile())) throw new Failure("STORAGE_ERROR"); erase(file);
            }
        }
    }
    private static void scheduleFlush(long delayMillis) {
        synchronized (FLUSH_LOCK) {
            long due = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(delayMillis);
            if (flushTask != null && flushAt <= due) return;
            if (flushTask != null) flushTask.cancel(false);
            flushAt = due;
            final long generation = ++flushGeneration;
            flushTask = LOCAL.schedule(() -> {
                synchronized (FLUSH_LOCK) { if (generation != flushGeneration) return; flushTask = null; }
                synchronized (DISK_LOCK) {
                    for (PoolState state : POOLS.values()) if (state.dirty) {
                        try {
                            // 目录被外部清除时不因延后续期而重建它，更不能复活已删除图片。
                            if (!state.directory.isDirectory() || !state.directory.getCanonicalFile().equals(state.directory.getAbsoluteFile())) continue;
                            commit(state.directory, state.snapshot()); state.dirty = false;
                        } catch (Exception ignored) {
                            // 保留脏状态，后续访问或正常退出重试；不循环排队轰炸故障磁盘。
                        }
                    }
                }
            }, delayMillis, TimeUnit.MILLISECONDS);
        }
    }
    private PoolState state(Options input) throws Exception {
        File directory = pool(input); String key = directory.getAbsolutePath();
        PoolState known = POOLS.get(key);
        if (known != null) return known;
        List<Record> records = index(directory);
        // 兼容旧 FIFO 索引：首次载入按已有访问时间恢复 LRU，后续命中只移动内存条目。
        records.sort(Comparator.comparingLong(record -> record.lastUsedAt));
        prune(directory, records, input, System.currentTimeMillis()); cleanOrphans(directory, records);
        if (POOLS.size() >= 32) {
            Iterator<Map.Entry<String, PoolState>> iterator = POOLS.entrySet().iterator();
            PoolState retired = iterator.next().getValue();
            if (retired.dirty) commit(retired.directory, retired.snapshot());
            iterator.remove();
        }
        PoolState created = new PoolState(directory, records); POOLS.put(key, created); return created;
    }
    private static void save(PoolState state, List<Record> records) throws Exception {
        // 新增/删除必须真正原子落盘后才替换内存；写失败保留先前可用索引。
        commit(state.directory, records); state.replace(records);
    }
    private static Map<String, Object> hit(PoolState state, Options input, long now) throws Exception {
        Record record = state.records.get(input.url);
        if (record == null) return null;
        File file = exactFile(state.directory, record.name);
        if (now < record.lastUsedAt || now - record.lastUsedAt >= input.age || !file.isFile() || file.length() != record.size) {
            List<Record> next = state.snapshot(); next.remove(record); save(state, next); erase(file); return null;
        }
        state.records.remove(input.url);
        state.records.put(input.url, new Record(record.url, record.name, record.createdAt, now, record.size));
        state.dirty = true;
        // 最多约 50ms 合并一次访问时间；很短的 TTL 不跨越完整有效期才落盘。
        scheduleFlush(Math.min(50, Math.max(1, input.age / 4)));
        return source(file);
    }
    private static Map<String, Object> source(File file) { Map<String, Object> result = new LinkedHashMap<>(); result.put("src", file.toURI().toString()); result.put("token", null); return result; }
    private Map<String, Object> lookup(Options input) throws Exception {
        synchronized (DISK_LOCK) {
            Map<String, Object> cached = hit(state(input), input, System.currentTimeMillis());
            if (cached != null) return cached;
            Map<String, Object> missing = new LinkedHashMap<>(); missing.put("src", null); missing.put("token", null); return missing;
        }
    }
    private Map<String, Object> resolve(Options input, long epoch) throws Exception {
        File pool, temporary; final String epochKey = flightKey("resolveImageSourceCache", input);
        synchronized (DISK_LOCK) {
            synchronized (LOCK) { if (epoch != EPOCHS.getOrDefault(epochKey, 0L)) throw new Failure("CANCELLED"); }
            PoolState state = state(input); pool = state.directory;
            Map<String, Object> cached = hit(state, input, System.currentTimeMillis()); if (cached != null) return cached;
            temporary = File.createTempFile(".incoming-", ".tmp", pool); TEMPORARIES.add(temporary.getAbsolutePath());
        }
        try {
            long size = 0;
            // 此处已在受限 IO 工作线程，不占磁盘事务锁。命中渲染器缓存时不再下载同图。
            try { size = encodedSource.copy(input.url, temporary, FILE_LIMIT); }
            catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); throw new Failure("CANCELLED"); }
            catch (Exception unavailable) { /* 渲染器缓存是可选来源，故障不改变既有网络回落。 */ }
            if (size > FILE_LIMIT) throw new Failure("RESOURCE_EXHAUSTED");
            if (size <= 0) size = download(input.url, temporary);
            if (size < 1 || temporary.length() != size) throw new Failure("STORAGE_ERROR");
            synchronized (DISK_LOCK) {
                synchronized (LOCK) { if (epoch != EPOCHS.getOrDefault(epochKey, 0L)) throw new Failure("CANCELLED"); }
                PoolState state = state(input); long now = System.currentTimeMillis();
                Map<String, Object> cached = hit(state, input, now); if (cached != null) return cached;
                List<Record> records = state.snapshot();
                // 冷启动已完整校验索引与文件，热池只按内存时间戳淘汰过期项。
                // 每次访问仍实际校验目标，不能为新增一张图反复 stat 全池 200 个文件。
                List<Record> removed = new ArrayList<>();
                if (!pruneForInsert(records, removed, input, now)) {
                    for (Iterator<Record> iterator = records.iterator(); iterator.hasNext();) {
                        Record record = iterator.next();
                        if (now < record.lastUsedAt || now - record.lastUsedAt >= input.age) { iterator.remove(); removed.add(record); }
                    }
                }
                String name = hash(input.url) + "-" + UUID.randomUUID().toString() + ".image"; File target = exactFile(pool, name);
                records.add(new Record(input.url, name, now, now, size));
                while (records.size() > input.count) removed.add(records.remove(0));
                // 即将删除的叶子必须再次检查规范路径；不能沿着被替换的符号链接清理。
                // 在发布新索引之前先校验，故障时不遗漏旧记录，随后删除时仍再校验。
                for (Record record : removed) exactFile(pool, record.name);
                if (!temporary.renameTo(target)) throw new Failure("STORAGE_ERROR");
                try { save(state, records); } catch (Exception failure) { erase(target); throw failure; }
                for (Record record : removed) erase(exactFile(pool, record.name));
                return source(target);
            }
        } finally { synchronized (DISK_LOCK) { TEMPORARIES.remove(temporary.getAbsolutePath()); if (temporary.exists()) temporary.delete(); } }
    }
    private Map<String, Object> remove(Options input) throws Exception {
        synchronized (DISK_LOCK) {
            String epochKey = flightKey("resolveImageSourceCache", input);
            synchronized (LOCK) { if (EPOCHS.containsKey(epochKey)) EPOCHS.put(epochKey, EPOCHS.get(epochKey) + 1); }
            PoolState state = state(input); List<Record> records = state.snapshot(); boolean removed = false;
            for (Iterator<Record> iterator = records.iterator(); iterator.hasNext();) {
                Record record = iterator.next(); if (!record.url.equals(input.url)) continue;
                iterator.remove(); save(state, records); erase(exactFile(state.directory, record.name)); removed = true; break;
            }
            return Collections.singletonMap("removed", removed);
        }
    }
    private static long declaredLength(HttpURLConnection connection) {
        // getContentLengthLong 要求 API24，宿主最低 API23；直接解析头保留超过 int 的预检能力。
        String value = connection.getHeaderField("Content-Length");
        if (value == null) return -1;
        try { long length = Long.parseLong(value.trim()); return length >= 0 ? length : -1; }
        catch (NumberFormatException invalid) { return -1; }
    }
    private static long download(String url, File destination) throws Exception {
        HttpURLConnection connection = (HttpURLConnection)new URI(url).toURL().openConnection(); long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(15);
        try {
            connection.setConnectTimeout(15000); connection.setReadTimeout(15000); connection.setInstanceFollowRedirects(false); connection.setRequestProperty("Accept", "image/*"); connection.setRequestProperty("Cache-Control", "no-cache"); connection.setUseCaches(false);
            int status = connection.getResponseCode(); String type = connection.getContentType();
            if (status < 200 || status >= 300 || type == null || !type.toLowerCase(Locale.ROOT).startsWith("image/")) throw new Failure("NETWORK_ERROR");
            long declared = declaredLength(connection); if (declared > FILE_LIMIT) throw new Failure("RESOURCE_EXHAUSTED");
            long remainingBody = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()); if (remainingBody < 1) throw new Failure("TIMEOUT"); connection.setReadTimeout((int)Math.min(15000, remainingBody));
            long size = 0;
            try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(destination)) {
                byte[] buffer = new byte[16384];
                while (true) {
                    long remaining = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()); if (remaining < 1) throw new Failure("TIMEOUT"); connection.setReadTimeout((int)Math.min(15000, remaining));
                    int count = input.read(buffer); if (count == -1) break; size += count; if (size > FILE_LIMIT) throw new Failure("RESOURCE_EXHAUSTED"); output.write(buffer, 0, count);
                }
                output.getFD().sync();
            }
            if (size < 1 || declared >= 0 && declared != size) throw new Failure("NETWORK_ERROR"); return size;
        } finally { connection.disconnect(); }
    }
    private static Map<String, Object> failure(Exception error) {
        String code = error instanceof Failure ? ((Failure)error).code : error instanceof java.net.SocketTimeoutException ? "TIMEOUT" : error instanceof java.net.URISyntaxException || error instanceof org.json.JSONException ? "INVALID_ARGUMENT" : "STORAGE_ERROR";
        return BridgeResult.failure(code, "Image source cache operation did not complete.");
    }
}
