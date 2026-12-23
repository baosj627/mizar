// Adapted from Mizar's MizarCoroutineModule native executor and SQLite
// operations (Copyright 2026 Mizar). Mizar adds prepared values,
// bounded transactional results, private namespaces and explicit cancellation.
package org.mizar.tasks;

import android.database.Cursor;
import android.database.sqlite.SQLiteCursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteProgram;
import android.database.sqlite.SQLiteStatement;
import android.os.CancellationSignal;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONObject;

final class AndroidDatabaseBackend {
    static final List<String> OPERATIONS = Collections.unmodifiableList(Arrays.asList("executeDatabase", "getDatabaseVersion", "migrateDatabase"));
    private static final long DATABASE_LIMIT = 16L * 1024 * 1024;
    private static final ConcurrentHashMap<String, Object> DATABASE_LOCKS = new ConcurrentHashMap<>();
    private final NativeTaskCoordinator tasks;
    private final File appFiles;
    AndroidDatabaseBackend(File appFiles, NativeTaskCoordinator tasks) { this.appFiles = appFiles; this.tasks = tasks; }
    void invoke(String action, JSONObject args, String id, long timeout, String json, Consumer<Map<String,Object>> callback) throws Exception {
            boolean migration = "migrateDatabase".equals(action), versionRead = "getDatabaseVersion".equals(action);
            if (!"executeDatabase".equals(action) && !migration && !versionRead) throw new TaskFailure("UNSUPPORTED", "Native task operation is unavailable.");
            if (migration) keys(args, "taskId", "namespace", "database", "readOnly", "statements", "timeout", "fromVersion", "toVersion");
            else keys(args, "taskId", "namespace", "database", "readOnly", "statements", "timeout");
            if (json.getBytes(StandardCharsets.UTF_8).length > TaskPolicy.INPUT_LIMIT) throw TaskFailure.quota();
            String namespace = string(args.opt("namespace")), database = string(args.opt("database"));
            TaskPolicy.namespace(namespace); TaskPolicy.databaseName(database);
            Object read = args.opt("readOnly"); if (!(read instanceof Boolean)) throw TaskFailure.invalid();
            boolean readOnly = (Boolean)read;
            JSONArray statements = args.optJSONArray("statements");
            if (statements == null || statements.length() > 32 || (versionRead ? statements.length() != 0 || !readOnly : statements.length() == 0)) throw TaskFailure.invalid();
            int fromVersion = migration ? TaskPolicy.migrationVersion(args.opt("fromVersion")) : -1, toVersion = migration ? TaskPolicy.migrationVersion(args.opt("toVersion")) : -1;
            if (migration && (readOnly || toVersion <= fromVersion)) throw TaskFailure.invalid();
            List<Statement> snapshot = new ArrayList<>();
            for (int i = 0; i < statements.length(); i++) {
                JSONObject item = statements.optJSONObject(i); if (item == null) throw TaskFailure.invalid();
                keys(item, "kind", "sql", "parameters");
                String kind = string(item.opt("kind")), sql = string(item.opt("sql")); JSONArray parameters = item.optJSONArray("parameters");
                if (parameters == null || parameters.length() > 128) throw TaskFailure.invalid();
                String command = TaskPolicy.validateSql(sql, kind, parameters.length(), readOnly);
                List<Object> values = new ArrayList<>();
                for (int p = 0; p < parameters.length(); p++) values.add(value(parameters.opt(p)));
                snapshot.add(new Statement(kind, sql, command, values));
            }
            tasks.submit(id, timeout, control -> execute(namespace, database, readOnly, snapshot, versionRead, fromVersion, toVersion, control), callback);
    }
    private Object execute(String namespace, String database, boolean readOnly, List<Statement> statements, boolean versionRead, int fromVersion, int toVersion, NativeTaskCoordinator.Control control) throws Exception {
        String namespaceHash = hash(namespace), databaseHash = hash(database);
        Object lock = DATABASE_LOCKS.get(namespaceHash);
        if (lock == null) { Object created = new Object(); Object existing = DATABASE_LOCKS.putIfAbsent(namespaceHash, created); lock = existing == null ? created : existing; }
        synchronized (lock) {
            control.check(); File root = new File(appFiles, "mizar-databases-v1"); directory(root);
            File folder = new File(root, namespaceHash); directory(folder);
            File file = new File(folder, databaseHash + ".sqlite");
            inspectFolder(folder, file, readOnly); control.check();
            SQLiteDatabase db = null; boolean transaction = false;
            CancellationSignal cancellation = new CancellationSignal(); control.bindCancellation(cancellation::cancel);
            try {
                // readOnly is a logical SQL restriction, not an OS promise:
                // normal public Android transactions may acquire journal/locks.
                // Never create a missing database for a read-only batch.
                db = SQLiteDatabase.openDatabase(file.getPath(), null, SQLiteDatabase.OPEN_READWRITE | (readOnly ? 0 : SQLiteDatabase.CREATE_IF_NECESSARY));
                db.enableWriteAheadLogging();
                db.setForeignKeyConstraintsEnabled(true);
                if (!readOnly) {
                    long applied = db.setMaximumSize(DATABASE_LIMIT);
                    if (applied > DATABASE_LIMIT || db.getPageSize() > DATABASE_LIMIT) throw TaskFailure.quota();
                }
                control.check();
                // The API-23 public transaction API owns one consistent snapshot.
                // User SQL is query-only; turn the connection read guard on AFTER
                // BEGIN (query_only before BEGIN IMMEDIATE can prevent BEGIN).
                db.beginTransactionNonExclusive();
                transaction = true;
                if (readOnly) db.execSQL("PRAGMA query_only=ON");
                int currentVersion = 0;
                if (versionRead || fromVersion >= 0) {
                    try (SQLiteStatement version = db.compileStatement("PRAGMA user_version")) { long raw = version.simpleQueryForLong(); if (raw < 0 || raw > Integer.MAX_VALUE) throw TaskFailure.storage(); currentVersion = (int)raw; }
                    if (fromVersion >= 0 && currentVersion != fromVersion) throw TaskFailure.storage();
                }
                List<Map<String, Object>> results = new ArrayList<>(); int rowCount = 0;
                int outputBytes = 15; // {"results":[]} plus the one-million-byte bound below.
                for (Statement statement : statements) {
                    control.check(); Map<String, Object> result = new LinkedHashMap<>();
                    List<String> columns = new ArrayList<>(); List<List<Object>> rows = new ArrayList<>();
                    long affected = 0; String inserted = null;
                    if ("query".equals(statement.kind)) {
                        final SQLiteDatabase target = db;
                        try (Cursor cursor = target.rawQueryWithFactory((ignored, driver, table, query) -> { bind(query, statement.values); return new SQLiteCursor(driver, table, query); }, statement.sql, null, null, cancellation)) {
                            int count = cursor.getColumnCount(); if (count > 128) throw TaskFailure.quota();
                            for (String column : cursor.getColumnNames()) { TaskPolicy.unicode(column); columns.add(column); }
                            while (cursor.moveToNext()) {
                                control.check(); if (++rowCount > 1000) throw TaskFailure.quota(); List<Object> row = new ArrayList<>();
                                for (int c = 0; c < count; c++) row.add(column(cursor, c));
                                // Bound each materialized row before a whole result is allocated.
                                outputBytes += new JSONArray(row).toString().getBytes(StandardCharsets.UTF_8).length + 1;
                                if (outputBytes > TaskPolicy.INPUT_LIMIT) throw TaskFailure.quota(); rows.add(row);
                            }
                        }
                    } else {
                        try (SQLiteStatement prepared = db.compileStatement(statement.sql)) { bind(prepared, statement.values); control.check(); prepared.execute(); }
                        if (Arrays.asList("insert", "update", "delete", "replace").contains(statement.command)) {
                            try (SQLiteStatement changes = db.compileStatement("SELECT changes()")) { affected = changes.simpleQueryForLong(); }
                        }
                        if (TaskPolicy.insertionHasRowId(statement.command, affected)) {
                            try (SQLiteStatement rowId = db.compileStatement("SELECT last_insert_rowid()")) { inserted = Long.toString(rowId.simpleQueryForLong()); }
                        }
                    }
                    result.put("columns", columns); result.put("rows", rows); result.put("rowsAffected", affected); result.put("lastInsertRowId", inserted); results.add(result);
                    if (new JSONObject(NativeTaskCoordinator.success(Collections.singletonMap("results", results))).toString().getBytes(StandardCharsets.UTF_8).length > TaskPolicy.INPUT_LIMIT) throw TaskFailure.quota();
                }
                Map<String, Object> result = new LinkedHashMap<>(); result.put("results", results);
                if (fromVersion >= 0) {
                    control.check(); db.execSQL("PRAGMA user_version=" + toVersion);
                    try (SQLiteStatement version = db.compileStatement("PRAGMA user_version")) { if (version.simpleQueryForLong() != toVersion) throw TaskFailure.storage(); }
                    result.put("fromVersion", fromVersion); result.put("toVersion", toVersion);
                } else if (versionRead) { result.clear(); result.put("version", currentVersion); }
                final SQLiteDatabase committing = db;
                control.commit(() -> {
                    committing.setTransactionSuccessful(); committing.endTransaction();
                });
                transaction = false; return result;
            } catch (TaskFailure error) { throw error; }
            catch (android.os.OperationCanceledException error) { control.check(); throw new TaskFailure("CANCELLED", "Native database query cancelled."); }
            catch (android.database.sqlite.SQLiteFullException error) { throw TaskFailure.quota(); }
            catch (Exception error) { control.check(); throw TaskFailure.storage(); }
            finally {
                control.unbindCancellation();
                if (db != null) {
                    if (transaction) { try { db.endTransaction(); } catch (RuntimeException ignored) {} }
                    try { db.close(); } catch (RuntimeException ignored) {}
                }
            }
        }
    }
    private static Object column(Cursor cursor, int column) throws TaskFailure {
        switch (cursor.getType(column)) {
            case Cursor.FIELD_TYPE_NULL: return null;
            case Cursor.FIELD_TYPE_INTEGER: { long value = cursor.getLong(column); if (value < -9007199254740991L || value > 9007199254740991L) throw new TaskFailure("STORAGE_ERROR", "Database integer exceeds the safe range; CAST it to TEXT."); return value; }
            case Cursor.FIELD_TYPE_FLOAT: return TaskPolicy.outputNumber(cursor.getDouble(column));
            case Cursor.FIELD_TYPE_STRING: { String value = cursor.getString(column); TaskPolicy.unicode(value); if (value.getBytes(StandardCharsets.UTF_8).length > TaskPolicy.INPUT_LIMIT) throw TaskFailure.quota(); return value; }
            case Cursor.FIELD_TYPE_BLOB: { byte[] bytes = cursor.getBlob(column); if (bytes.length > TaskPolicy.INPUT_LIMIT) throw TaskFailure.quota(); Map<String, Object> value = new LinkedHashMap<>(); value.put("type", "blob"); value.put("data", TaskPolicy.encodeBase64(bytes)); return value; }
            default: throw TaskFailure.storage();
        }
    }
    private static void bind(SQLiteProgram program, List<Object> values) {
        for (int index = 0; index < values.size(); index++) {
            Object value = values.get(index); int column = index + 1;
            if (value == null) program.bindNull(column);
            else if (value instanceof String) program.bindString(column, (String)value);
            else if (value instanceof byte[]) program.bindBlob(column, (byte[])value);
            else { double number = ((Number)value).doubleValue(); if (number == Math.floor(number)) program.bindLong(column, ((Number)value).longValue()); else program.bindDouble(column, number); }
        }
    }
    private static Object value(Object value) throws Exception {
        if (value == null || value == JSONObject.NULL) return null;
        if (value instanceof String) { TaskPolicy.unicode((String)value); return value; }
        if (value instanceof Number) { TaskPolicy.number((Number)value); return value; }
        if (value instanceof JSONObject) {
            JSONObject blob = (JSONObject)value; keys(blob, "type", "data"); if (!"blob".equals(blob.opt("type"))) throw TaskFailure.invalid();
            return TaskPolicy.decodeBase64(string(blob.opt("data")), TaskPolicy.INPUT_LIMIT);
        }
        throw TaskFailure.invalid();
    }
    private static long timeout(Object raw) throws TaskFailure {
        if (!(raw instanceof Number)) throw TaskFailure.invalid(); double value = ((Number)raw).doubleValue();
        if (Double.isNaN(value) || Double.isInfinite(value) || value < 0 || value > Integer.MAX_VALUE || value != Math.floor(value)) throw TaskFailure.invalid(); return ((Number)raw).longValue();
    }
    private static String string(Object value) throws TaskFailure { if (!(value instanceof String)) throw TaskFailure.invalid(); return (String)value; }
    private static void keys(JSONObject object, String... allowed) throws TaskFailure { List<String> accepted = Arrays.asList(allowed); for (Iterator<String> names = object.keys(); names.hasNext();) if (!accepted.contains(names.next())) throw TaskFailure.invalid(); }
    private static String hash(String text) throws Exception { return hex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8))); }
    private static String hex(byte[] bytes) { StringBuilder result = new StringBuilder(bytes.length * 2); for (byte value : bytes) { int n = value & 255; result.append("0123456789abcdef".charAt(n >>> 4)).append("0123456789abcdef".charAt(n & 15)); } return result.toString(); }
    private static StructStat stat(File file) throws Exception { try { return Os.lstat(file.getPath()); } catch (ErrnoException error) { if (error.errno == OsConstants.ENOENT) return null; throw error; } }
    private static void directory(File file) throws Exception { StructStat value = stat(file); if (value == null) { Os.mkdir(file.getPath(), 0700); value = Os.lstat(file.getPath()); } if (!OsConstants.S_ISDIR(value.st_mode)) throw TaskFailure.storage(); }
    private static void inspectFolder(File directory, File target, boolean readOnly) throws Exception {
        File[] entries = directory.listFiles(); if (entries == null) throw TaskFailure.storage(); int databases = 0;
        for (File entry : entries) {
            String name = entry.getName();
            if (!name.matches("[0-9a-f]{64}\\.sqlite(?:-wal|-shm|-journal)?")) throw TaskFailure.storage();
            StructStat value = Os.lstat(entry.getPath());
            // SQLite's max_page_count constrains the main database. Journal/WAL
            // overhead is transient and must not lock out a valid database.
            if (!OsConstants.S_ISREG(value.st_mode) || value.st_nlink != 1 || value.st_size < 0 || (name.endsWith(".sqlite") && value.st_size > DATABASE_LIMIT)) throw TaskFailure.storage();
            if (name.endsWith(".sqlite")) databases++;
        }
        StructStat present = stat(target);
        if (present == null && readOnly) throw TaskFailure.storage();
        if (present == null && databases >= 8) throw TaskFailure.quota();
        if (databases > 8) throw TaskFailure.storage();
    }
    private static final class Statement {
        final String kind, sql, command; final List<Object> values;
        Statement(String kind, String sql, String command, List<Object> values) { this.kind = kind; this.sql = sql; this.command = command; this.values = values; }
    }
}
