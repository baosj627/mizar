// Copyright 2026 Mizar. All rights reserved.
// Loaded only through this application's fixed StoreConfig.pluginLibs path.
// SQLITE_CORE disables sqlite3ext.h's global sqlite3_api macros, not extension
// loading in the OS. Use the official ABI's supplied table directly so parallel
// Worker/connection initialization never writes shared extension state.
#define SQLITE_CORE 1
#include "sqlite3ext.h"

#if defined(MIZAR_TASK_DB_GUARD_SOURCE_SHA256) && defined(MIZAR_TASK_DB_GUARD_CMAKE_SHA256) && \
    defined(MIZAR_TASK_DB_GUARD_SQLITE_SHA256) && defined(MIZAR_TASK_DB_GUARD_EXT_SHA256)
__attribute__((visibility("default"), used))
const char MizarTaskDbGuardBuildIdentity[] =
    "mizar-task-db-guard-source:" MIZAR_TASK_DB_GUARD_SOURCE_SHA256
    ";cmake:" MIZAR_TASK_DB_GUARD_CMAKE_SHA256
    ";sqlite-header:" MIZAR_TASK_DB_GUARD_SQLITE_SHA256
    ";extension-header:" MIZAR_TASK_DB_GUARD_EXT_SHA256;
#endif

// OpenHarmony loads each configured extension while constructing the actual
// connection, before TransactionImpl::Begin. Never end/restart a transaction,
// register a callable SQL function, open another DB, or mutate another handle.
__attribute__((visibility("default")))
int sqlite3_extension_init(sqlite3 *database, char **error_message, const sqlite3_api_routines *api)
{
    if (error_message != 0) {
        *error_message = 0; // No SQL, path, arguments or native error text leaves this guard.
    }
    if (database == 0 || api == 0 || api->exec == 0 || api->get_autocommit == 0 ||
        api->prepare_v2 == 0 || api->step == 0 || api->column_int == 0 || api->finalize == 0) {
        return SQLITE_MISUSE;
    }
    if (api->get_autocommit(database) != 1) {
        return SQLITE_MISUSE; // foreign_keys=ON would silently do nothing after BEGIN.
    }
    int status = api->exec(database, "PRAGMA foreign_keys=ON", 0, 0, 0);
    if (status != SQLITE_OK) {
        return status;
    }
    sqlite3_stmt *statement = 0;
    status = api->prepare_v2(database, "PRAGMA foreign_keys", -1, &statement, 0);
    if (status != SQLITE_OK || statement == 0) {
        if (statement != 0) {
            api->finalize(statement);
        }
        return status != SQLITE_OK ? status : SQLITE_ERROR;
    }
    status = api->step(statement);
    if (status == SQLITE_ROW) {
        status = api->column_int(statement, 0) == 1 ? SQLITE_OK : SQLITE_ERROR;
    } else if (status == SQLITE_DONE) {
        status = SQLITE_ERROR; // Unsupported/omitted FK support must fail closed.
    }
    int finalized = api->finalize(statement);
    return status == SQLITE_OK ? finalized : status;
}
