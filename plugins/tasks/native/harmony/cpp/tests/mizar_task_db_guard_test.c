// Local system-SQLite evidence, not Harmony loader/device acceptance.
#define SQLITE_CORE 1
#include "sqlite3ext.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int sqlite3_extension_init(sqlite3 *, char **, const sqlite3_api_routines *);

static int checks;
static int finalized_count;
static void expect(int passed, const char *label)
{
    ++checks;
    if (!passed) {
        fprintf(stderr, "FAIL: %s\n", label);
        exit(1);
    }
}
static void execute(sqlite3 *database, const char *sql)
{
    expect(sqlite3_exec(database, sql, 0, 0, 0) == SQLITE_OK, "test SQL executes");
}
static int scalar(sqlite3 *database, const char *sql)
{
    sqlite3_stmt *statement = 0;
    expect(sqlite3_prepare_v2(database, sql, -1, &statement, 0) == SQLITE_OK, "prepare scalar");
    expect(sqlite3_step(statement) == SQLITE_ROW, "scalar has a row");
    int value = sqlite3_column_int(statement, 0);
    expect(sqlite3_finalize(statement) == SQLITE_OK, "finalize scalar");
    return value;
}
static sqlite3 *open_database(void)
{
    sqlite3 *database = 0;
    expect(sqlite3_open(":memory:", &database) == SQLITE_OK, "open real system SQLite");
    execute(database, "PRAGMA foreign_keys=OFF");
    expect(scalar(database, "PRAGMA foreign_keys") == 0, "test starts with FK disabled");
    return database;
}
static int fail_exec(sqlite3 *database, const char *sql,
    int (*callback)(void *, int, char **, char **), void *context, char **message)
{
    (void)database; (void)sql; (void)callback; (void)context; (void)message;
    return SQLITE_NOMEM;
}
static int absent_flag(sqlite3_stmt *statement, int column)
{
    (void)statement; (void)column;
    return 0;
}
static int absent_row(sqlite3_stmt *statement)
{
    (void)statement;
    return SQLITE_DONE;
}
static int tracked_finalize(sqlite3_stmt *statement)
{
    ++finalized_count;
    return sqlite3_finalize(statement);
}
static int fail_finalize(sqlite3_stmt *statement)
{
    ++finalized_count;
    sqlite3_finalize(statement);
    return SQLITE_IOERR;
}
int main(void)
{
    // Designated fields in the unmodified official ABI, backed by the actual
    // OS SQLite functions. This fixture does not invent a function-table layout.
    sqlite3_api_routines api = { 0 };
    api.exec = sqlite3_exec;
    api.get_autocommit = sqlite3_get_autocommit;
    api.prepare_v2 = sqlite3_prepare_v2;
    api.step = sqlite3_step;
    api.column_int = sqlite3_column_int;
    api.finalize = sqlite3_finalize;
    sqlite3 *database = open_database();
    char *message = (char *)"must be cleared";
    expect(sqlite3_extension_init(database, &message, &api) == SQLITE_OK, "initialize real connection");
    expect(message == 0, "no private native message exposed");
    expect(scalar(database, "PRAGMA foreign_keys") == 1, "FK flag really enabled");
    execute(database, "CREATE TABLE parent(id INTEGER PRIMARY KEY)");
    execute(database, "CREATE TABLE child(id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES parent(id) ON DELETE CASCADE)");
    expect(sqlite3_exec(database, "INSERT INTO child VALUES(1,404)", 0, 0, 0) == SQLITE_CONSTRAINT,
        "invalid child fails real FK enforcement");

    execute(database, "BEGIN IMMEDIATE");
    execute(database, "INSERT INTO parent VALUES(1)");
    execute(database, "INSERT INTO child VALUES(1,1)");
    execute(database, "PRAGMA user_version=7");
    expect(scalar(database, "PRAGMA user_version") == 7, "uncommitted version readable on same connection");
    expect(scalar(database, "SELECT COUNT(*) FROM child") == 1, "read own uncommitted write");
    execute(database, "ROLLBACK");
    expect(scalar(database, "PRAGMA user_version") == 0, "rollback restores version");
    expect(scalar(database, "SELECT COUNT(*) FROM child") == 0, "rollback restores rows");
    execute(database, "BEGIN IMMEDIATE");
    execute(database, "INSERT INTO parent VALUES(1)");
    execute(database, "INSERT INTO child VALUES(1,1)");
    execute(database, "COMMIT");
    execute(database, "DELETE FROM parent WHERE id=1");
    expect(scalar(database, "SELECT COUNT(*) FROM child") == 0, "real ON DELETE CASCADE preserved");
    execute(database, "BEGIN IMMEDIATE");
    execute(database, "PRAGMA query_only=ON");
    expect(sqlite3_exec(database, "INSERT INTO parent VALUES(2)", 0, 0, 0) == SQLITE_READONLY,
        "logical readonly transaction still blocks writes");
    execute(database, "ROLLBACK");
    execute(database, "PRAGMA query_only=OFF");
    expect(sqlite3_close(database) == SQLITE_OK, "first connection closes");

    database = open_database();
    execute(database, "BEGIN");
    expect(sqlite3_extension_init(database, 0, &api) == SQLITE_MISUSE, "active transaction rejected without restart");
    expect(sqlite3_get_autocommit(database) == 0, "existing transaction remains active");
    expect(scalar(database, "PRAGMA foreign_keys") == 0, "active transaction cannot fake FK enablement");
    execute(database, "ROLLBACK");
    expect(sqlite3_extension_init(database, 0, &api) == SQLITE_OK, "second independent connection initialized");
    expect(scalar(database, "PRAGMA foreign_keys") == 1, "second connection owns its FK flag");
    expect(sqlite3_extension_init(0, 0, &api) == SQLITE_MISUSE, "null database rejected");
    expect(sqlite3_extension_init(database, 0, 0) == SQLITE_MISUSE, "null API table rejected");
    sqlite3_api_routines failing = api;
    failing.prepare_v2 = 0;
    expect(sqlite3_extension_init(database, 0, &failing) == SQLITE_MISUSE, "missing API rejected");
    failing = api; failing.exec = fail_exec;
    expect(sqlite3_extension_init(database, 0, &failing) == SQLITE_NOMEM, "actual configure failure propagated");
    failing = api; failing.column_int = absent_flag; failing.finalize = tracked_finalize;
    expect(sqlite3_extension_init(database, 0, &failing) == SQLITE_ERROR, "ineffective FK flag rejected");
    expect(finalized_count == 1, "ineffective flag statement closed");
    failing = api; failing.step = absent_row; failing.finalize = tracked_finalize;
    expect(sqlite3_extension_init(database, 0, &failing) == SQLITE_ERROR, "missing FK pragma row rejected");
    expect(finalized_count == 2, "absent row statement closed");
    failing = api; failing.finalize = fail_finalize;
    expect(sqlite3_extension_init(database, 0, &failing) == SQLITE_IOERR, "finalize failure is not success");
    expect(finalized_count == 3, "failed finalize still attempted once");
    expect(sqlite3_close(database) == SQLITE_OK, "all guard statements finalized");

    database = open_database();
    expect(sqlite3_extension_init(database, 0, &api) == SQLITE_OK, "quota connection initialized");
    execute(database, "PRAGMA page_size=4096");
    execute(database, "BEGIN IMMEDIATE");
    expect(scalar(database, "PRAGMA max_page_count=4") == 4, "connection quota can be set after BEGIN");
    execute(database, "CREATE TABLE bounded(value BLOB)");
    expect(sqlite3_exec(database, "INSERT INTO bounded VALUES(zeroblob(32768))", 0, 0, 0) == SQLITE_FULL,
        "same-connection page quota actually rejects growth");
    if (!sqlite3_get_autocommit(database)) execute(database, "ROLLBACK");
    expect(sqlite3_close(database) == SQLITE_OK, "quota connection closes");
    printf("mizar task DB guard: %d real-SQLite checks passed\n", checks);
    return 0;
}
