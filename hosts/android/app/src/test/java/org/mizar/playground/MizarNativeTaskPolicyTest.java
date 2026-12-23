package org.mizar.playground;

import org.junit.Test;
import org.mizar.tasks.TaskFailure;
import org.mizar.tasks.TaskPolicy;
import java.nio.charset.StandardCharsets;
import static org.junit.Assert.*;

/** Production validators, not a fake SQLite implementation or a device claim. */
public class MizarNativeTaskPolicyTest {
    private void rejected(String sql, String kind, int parameters, boolean readOnly) {
        try { TaskPolicy.validateSql(sql, kind, parameters, readOnly); fail(sql); }
        catch (TaskFailure expected) { assertEquals("INVALID_ARGUMENT", expected.code); }
    }
    @Test public void preparedStatementsCountOnlyRealQuestionMarks() throws Exception {
        assertEquals("select", TaskPolicy.validateSql("-- head\n SELECT '?' AS \"?\", ? /* ? ; */; -- tail", "query", 1, true));
        assertEquals("insert", TaskPolicy.validateSql("INSERT INTO items(value) VALUES (?)", "exec", 1, false));
        rejected("SELECT ?", "query", 0, true); rejected("SELECT ?1", "query", 1, true);
        rejected("SELECT :name", "query", 1, true); rejected("SELECT @name", "query", 1, true); rejected("SELECT $name", "query", 1, true);
    }
    @Test public void forbidsMultipleStatementsAndBrokenLexemes() {
        rejected("SELECT 1; DELETE FROM x", "query", 0, true);
        rejected("SELECT 1;;", "query", 0, true); rejected("SELECT 'unfinished", "query", 0, true);
        rejected("SELECT 1 /* unfinished", "query", 0, true); rejected("SELECT \"unfinished", "query", 0, true);
    }
    @Test public void quotedAndCommentSeparatedDangerousFunctionsCannotBypass() {
        for (String sql : new String[]{"SELECT load_extension(?)", "SELECT \"load_extension\"(?)", "SELECT [readfile](?)", "SELECT `writefile`(?)", "SELECT eval /*comment*/ (?)", "SELECT * FROM pragma_table_info(?)", "SELECT fts3_tokenizer(?)"}) rejected(sql, "query", 1, true);
        rejected("ATTACH DATABASE ? AS x", "exec", 1, false);
        rejected("PRAGMA writable_schema=1", "exec", 0, false);
        rejected("CREATE TRIGGER t AFTER INSERT ON x BEGIN SELECT 1; END", "exec", 0, false);
        rejected("CREATE VIRTUAL TABLE x USING fts3", "exec", 0, false);
        rejected("CREATE VIEW x AS SELECT 1", "exec", 0, false);
    }
    @Test public void stringsAreNotConfusedWithSqlCommands() throws Exception {
        assertEquals("select", TaskPolicy.validateSql("SELECT 'load_extension; ATTACH DATABASE'", "query", 0, true));
        assertEquals("select", TaskPolicy.validateSql("SELECT 'a''b;?'", "query", 0, true));
        assertEquals("create", TaskPolicy.validateSql("CREATE TABLE IF NOT EXISTS item (id INTEGER, value TEXT)", "exec", 0, false));
        assertEquals("create", TaskPolicy.validateSql("CREATE UNIQUE INDEX x ON item(id)", "exec", 0, false));
    }
    @Test public void readOnlyAndExecQueryClassificationAreExplicit() {
        rejected("INSERT INTO x VALUES (?)", "exec", 1, true);
        rejected("SELECT 1", "exec", 0, false); rejected("DELETE FROM x", "query", 0, false);
        rejected("WITH x AS (SELECT 1) SELECT * FROM x", "query", 0, true);
        rejected("BEGIN", "exec", 0, false); rejected("VACUUM", "exec", 0, false);
    }
    @Test public void enforcesByteLengthAndParameterLimit() {
        rejected("SELECT '" + "中".repeat(3000) + "'", "query", 0, true);
        rejected("SELECT ?", "query", 129, true); rejected("SELECT 1\u0000", "query", 0, true);
    }
    @Test public void base64CodecIsCanonicalAndBinaryPreserving() throws Exception {
        for (byte[] value : new byte[][]{new byte[0], {0}, {0, (byte)255}, {0, 1, (byte)255}, "中文😀".getBytes(StandardCharsets.UTF_8)}) {
            assertArrayEquals(value, TaskPolicy.decodeBase64(TaskPolicy.encodeBase64(value), 100));
        }
        for (String value : new String[]{"AB==", "AAB=", "AA", "====", "AA=A", "AA-_", "AA==\n", " AA=="}) {
            try { TaskPolicy.decodeBase64(value, 100); fail(value); } catch (TaskFailure expected) { assertEquals("INVALID_ARGUMENT", expected.code); }
        }
        try { TaskPolicy.decodeBase64("AAAA", 2); fail(); } catch (TaskFailure expected) { assertEquals("RESOURCE_EXHAUSTED", expected.code); }
    }
    @Test public void rejectsUnsafeNumbersAndNames() throws Exception {
        TaskPolicy.unicode("bound\u0000text"); // A prepared TEXT value is not SQL source.
        TaskPolicy.number(-9007199254740991L); TaskPolicy.number(0.5); TaskPolicy.databaseName("user_cache-01");
        for (Number value : new Number[]{9007199254740992L, Double.NaN, Double.POSITIVE_INFINITY}) {
            try { TaskPolicy.number(value); fail(); } catch (TaskFailure expected) { assertEquals("INVALID_ARGUMENT", expected.code); }
        }
        for (String name : new String[]{"../x", "/x", "file:x", "", "x".repeat(65), "中文"}) {
            try { TaskPolicy.databaseName(name); fail(name); } catch (TaskFailure expected) { assertEquals("INVALID_ARGUMENT", expected.code); }
        }
    }
    @Test public void ignoredInsertCannotReturnAStaleConnectionRowId() {
        assertFalse(TaskPolicy.insertionHasRowId("insert", 0));
        assertFalse(TaskPolicy.insertionHasRowId("replace", 0));
        assertTrue(TaskPolicy.insertionHasRowId("insert", 1));
        assertTrue(TaskPolicy.insertionHasRowId("replace", 1));
        assertFalse(TaskPolicy.insertionHasRowId("update", 1));
    }
    @Test public void cannotCreateWithoutRowIdButLiteralTextIsNotAClause() throws Exception {
        rejected("CREATE TABLE t(id PRIMARY KEY) WITHOUT ROWID", "exec", 0, false);
        rejected("CREATE TABLE t(id PRIMARY KEY) WITHOUT /* comment */ ROWID", "exec", 0, false);
        assertEquals("select", TaskPolicy.validateSql("SELECT 'WITHOUT ROWID'", "query", 0, true));
    }
}
