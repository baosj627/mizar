#import <Foundation/Foundation.h>
#import "../MizarNativeTasks.h"
#import "../../../../../hosts/ios/Mizar/MizarSandboxFiles.h"
#import <sqlite3.h>

// Runs production GCD workers, system libsqlite3 and production sandbox record
// code on an isolated temporary root. This is not device/performance evidence.
@interface MizarNativeTasks (Tests)
- (instancetype)initWithRootURL:(NSURL *)root;
@end
@interface MizarSandboxFiles (Tests)
+ (id)run:(NSString *)action args:(NSDictionary *)args error:(NSError **)error;
@end
static NSURL *TestRoot;
@interface MizarTestFiles : MizarSandboxFiles
@end
@implementation MizarTestFiles
+ (NSURL *)supportURL { return TestRoot; }
@end
static void Check(BOOL ok, NSString *message) { if (!ok) { fprintf(stderr, "%s\n", message.UTF8String); exit(1); } }
static void Wait(BOOL (^ready)(void)) {
  NSDate *until = [NSDate dateWithTimeIntervalSinceNow:8];
  while (!ready() && until.timeIntervalSinceNow > 0) [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.005]];
  Check(ready(), @"Native focused test timed out.");
}
static NSDictionary *Call(MizarNativeTasks *engine, NSString *action, NSDictionary *args) {
  __block NSDictionary *result = nil; __block NSUInteger replies = 0;
  [engine invoke:action args:args reply:^(NSDictionary *value) { Check(NSThread.isMainThread, @"Replies must use the main thread."); replies++; result = value; }];
  Wait(^BOOL { return result != nil; }); Check(replies == 1, @"Each operation must settle once."); return result;
}
static NSDictionary *Statement(NSString *kind, NSString *sql, NSArray *values) { return @{@"kind":kind, @"sql":sql, @"parameters":values}; }
static NSMutableDictionary *DB(NSString *identifier, NSString *name, NSArray *statements) {
  return [@{@"taskId":identifier, @"namespace":@"mizar:test:focused", @"database":name, @"readOnly":@NO, @"timeout":@0, @"statements":statements} mutableCopy];
}
static NSArray *Rows(MizarNativeTasks *engine, NSString *name, NSString *sql) {
  NSMutableDictionary *args = DB(NSUUID.UUID.UUIDString, name, @[Statement(@"query", sql, @[])]); args[@"readOnly"] = @YES;
  NSDictionary *result = Call(engine, @"executeDatabase", args); Check(result[@"error"] == nil, [NSString stringWithFormat:@"Expected rows, received %@", result]); return result[@"data"][@"results"][0][@"rows"];
}
static NSString *Code(NSDictionary *result) { return result[@"error"][@"code"]; }
static NSString *LongQuery = @"SELECT sum(n) FROM (WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<100000000) SELECT n FROM c)";

int main(void) {
  @autoreleasepool {
    NSString *path = [NSTemporaryDirectory() stringByAppendingPathComponent:[@"mizar-ios-tasks-" stringByAppendingString:NSUUID.UUID.UUIDString]];
    Check([NSFileManager.defaultManager createDirectoryAtPath:path withIntermediateDirectories:NO attributes:nil error:NULL], @"Temporary test directory must exist.");
    TestRoot = [NSURL fileURLWithPath:path isDirectory:YES].URLByResolvingSymlinksInPath;
    MizarNativeTasks *engine = [[MizarNativeTasks alloc] initWithRootURL:[TestRoot URLByAppendingPathComponent:@"dbs"]];
    NSDictionary *hash = Call(engine, @"runNativeTask", @{@"taskId":@"hash", @"type":@"sha256", @"encoding":@"base64", @"data":@"YWJj", @"timeout":@0});
    Check([hash[@"data"][@"hash"] isEqual:@"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"], @"Actual SHA256 must match the standard vector.");
    Check([hash[@"data"][@"size"] isEqual:@3] && [hash[@"data"][@"backend"] isEqual:@"ios-gcd"], @"Hash metadata must describe native work.");
    Check([Code(Call(engine, @"runNativeTask", @{@"taskId":@"bad64", @"type":@"sha256", @"encoding":@"base64", @"data":@"YR==", @"timeout":@0})) isEqual:@"INVALID_ARGUMENT"], @"Noncanonical base64 must fail.");
    NSString *oversizedDigest = [[NSMutableData dataWithLength:2 * 1024 * 1024 + 1] base64EncodedStringWithOptions:0];
    Check([Code(Call(engine, @"runNativeTask", @{@"taskId":@"digest-quota", @"type":@"sha256", @"encoding":@"base64", @"data":oversizedDigest, @"timeout":@0})) isEqual:@"RESOURCE_EXHAUSTED"], @"Canonical SHA payload beyond two MiB must report quota, not schema failure.");
    NSMutableString *malformedDigest = [oversizedDigest mutableCopy]; [malformedDigest replaceCharactersInRange:NSMakeRange(0, 1) withString:@"!"];
    Check([Code(Call(engine, @"runNativeTask", @{@"taskId":@"digest-malformed", @"type":@"sha256", @"encoding":@"base64", @"data":malformedDigest, @"timeout":@0})) isEqual:@"INVALID_ARGUMENT"], @"Oversized malformed base64 remains an invalid argument.");
    NSString *largeParameter = [@"x" stringByPaddingToLength:1024 * 1024 withString:@"x" startingAtIndex:0];
    Check([Code(Call(engine, @"executeDatabase", DB(@"database-wire-quota", @"main", @[Statement(@"query", @"SELECT ?", @[largeParameter])]))) isEqual:@"RESOURCE_EXHAUSTED"], @"The full native database wire beyond one MiB must report RESOURCE_EXHAUSTED.");

    NSDictionary *batch = Call(engine, @"executeDatabase", DB(@"initial", @"main", @[
      Statement(@"exec", @"CREATE TABLE samples(id INTEGER PRIMARY KEY, text TEXT, amount REAL, body BLOB, empty TEXT)", @[]),
      Statement(@"exec", @"INSERT INTO samples(text,amount,body,empty) VALUES(?,?,?,?)", @[@"quote' ; private", @1.25, @{@"type":@"blob", @"data":@"AAH/"}, NSNull.null]),
      Statement(@"query", @"SELECT id,text,amount,body,empty FROM samples", @[])]));
    Check(batch[@"error"] == nil, [NSString stringWithFormat:@"Initial batch failed: %@", batch]);
    NSString *slashes = [@"/" stringByPaddingToLength:600000 withString:@"/" startingAtIndex:0];
    NSDictionary *slashResult = Call(engine, @"executeDatabase", DB(@"slashes", @"main", @[Statement(@"query", @"SELECT ? AS slashes", @[slashes])]));
    Check([slashResult[@"data"][@"results"][0][@"rows"][0][0] isEqual:slashes], @"Slash-heavy parameter/result JSON must use the same UTF-8 budget as JSON.stringify, not doubled slash escapes.");
    NSArray *results = batch[@"data"][@"results"];
    Check([results[0][@"rowsAffected"] isEqual:@0] && [results[1][@"rowsAffected"] isEqual:@1] && [results[1][@"lastInsertRowId"] isEqual:@"1"], @"DDL/DML affected rows and decimal ID must normalize.");
    NSArray *row = results[2][@"rows"][0]; Check([row[1] isEqual:@"quote' ; private"] && [row[2] isEqual:@1.25] && [row[3][@"data"] isEqual:@"AAH/"] && row[4] == NSNull.null, @"Prepared bindings and result values must round trip.");
    NSDictionary *emptyValues = Call(engine, @"executeDatabase", DB(@"empty-values", @"main", @[Statement(@"query", @"SELECT ?,?", @[@"", @{@"type":@"blob", @"data":@""}])]));
    Check([emptyValues[@"data"][@"results"][0][@"rows"][0][0] isEqual:@""], @"Empty TEXT must not turn into null.");
    Check([emptyValues[@"data"][@"results"][0][@"rows"][0][1][@"data"] isEqual:@""], @"Empty BLOB must not turn into null.");
    NSDictionary *ignored = Call(engine, @"executeDatabase", DB(@"ignored-insert", @"main", @[Statement(@"exec", @"INSERT OR IGNORE INTO samples(id) VALUES(?)", @[@1])]));
    Check([ignored[@"data"][@"results"][0][@"rowsAffected"] isEqual:@0] && ignored[@"data"][@"results"][0][@"lastInsertRowId"] == NSNull.null, @"INSERT OR IGNORE must not return a previous insert ID when no row was inserted.");
    for (NSString *sql in @[@"SELECT ?2", @"SELECT :named", @"SELECT @named", @"SELECT $named"]) Check([Code(Call(engine, @"executeDatabase", DB(NSUUID.UUID.UUIDString, @"main", @[Statement(@"query", sql, @[@1])]))) isEqual:@"INVALID_ARGUMENT"], @"Only exactly counted anonymous positional parameters are supported.");
    MizarNativeTasks *second = [[MizarNativeTasks alloc] initWithRootURL:[TestRoot URLByAppendingPathComponent:@"dbs"]];
    Check(Rows(second, @"main", @"SELECT count(*) FROM samples")[0][0] != nil, @"Data must persist across runtime instances."); [second dispose];

    NSDictionary *failedBatch = Call(engine, @"executeDatabase", DB(@"rollback", @"main", @[
      Statement(@"exec", @"INSERT INTO samples(text) VALUES(?)", @[@"must roll back"]),
      Statement(@"exec", @"INSERT INTO samples(no_such_column) VALUES(?)", @[@"never commit"])]));
    Check(failedBatch[@"error"] != nil && [Rows(engine, @"main", @"SELECT count(*) FROM samples")[0][0] isEqual:@1], @"Failed batch must roll back prior writes.");
    Check([Code(Call(engine, @"executeDatabase", DB(@"missing-table", @"main", @[Statement(@"query", @"SELECT * FROM missing_table", @[])]))) isEqual:@"STORAGE_ERROR"], @"An engine/schema prepare failure uses STORAGE_ERROR across all native backends.");
    NSDictionary *largeInteger = Call(engine, @"executeDatabase", DB(@"bigint", @"main", @[Statement(@"query", @"SELECT 9223372036854775807", @[])]));
    Check([Code(largeInteger) isEqual:@"STORAGE_ERROR"], @"Unsafe SQLite integer must not be silently rounded.");
    Check([Rows(engine, @"main", @"SELECT CAST(9223372036854775807 AS TEXT)")[0][0] isEqual:@"9223372036854775807"], @"Explicit CAST preserves large integer text.");
    NSDictionary *unsafeReal = Call(engine, @"executeDatabase", DB(@"unsafe-real", @"main", @[
      Statement(@"exec", @"INSERT INTO samples(text) VALUES('REAL output must roll back')", @[]),
      Statement(@"query", @"SELECT 1e20", @[])]));
    Check([Code(unsafeReal) isEqual:@"STORAGE_ERROR"] && [Rows(engine, @"main", @"SELECT count(*) FROM samples")[0][0] isEqual:@1], @"Integral REAL beyond JS safe range must reject before COMMIT and roll the batch back.");
    Check(Call(engine, @"executeDatabase", DB(@"foreign-schema", @"relations", @[
      Statement(@"exec", @"CREATE TABLE parent(id INTEGER PRIMARY KEY)", @[]),
      Statement(@"exec", @"CREATE TABLE child(id INTEGER PRIMARY KEY,pid INTEGER REFERENCES parent(id))", @[]),
      Statement(@"exec", @"INSERT INTO parent VALUES(1)", @[]),
      Statement(@"exec", @"INSERT INTO child VALUES(1,1)", @[])]))[@"error"] == nil, @"Valid foreign-key relations remain supported.");
    NSDictionary *orphan = Call(engine, @"executeDatabase", DB(@"foreign-rollback", @"relations", @[
      Statement(@"exec", @"INSERT INTO parent VALUES(2)", @[]),
      Statement(@"exec", @"INSERT INTO child VALUES(2,99)", @[])]));
    Check([Code(orphan) isEqual:@"STORAGE_ERROR"] && [Rows(engine, @"relations", @"SELECT count(*) FROM parent")[0][0] isEqual:@1] && [Rows(engine, @"relations", @"SELECT count(*) FROM child")[0][0] isEqual:@1], @"Foreign-key rejection rolls back every earlier write in the batch.");

    for (NSString *sql in @[@"ATTACH DATABASE '/private/secret' AS leaked", @"PRAGMA journal_mode=WAL", @"BEGIN", @"WITH c AS (SELECT 1) SELECT * FROM c", @"SELECT 1; DELETE FROM samples", @"SELECT load_extension('private')", @"SELECT \"readfile\"('/private/secret')", @"SELECT * FROM pragma_database_list", @"CREATE TRIGGER t AFTER INSERT ON samples BEGIN DELETE FROM samples; END", @"CREATE VIRTUAL TABLE v USING fts5(x)"]) {
      NSString *kind = [sql hasPrefix:@"SELECT"] || [sql hasPrefix:@"WITH"] ? @"query" : @"exec";
      NSDictionary *failure = Call(engine, @"executeDatabase", DB(NSUUID.UUID.UUIDString, @"main", @[Statement(kind, sql, @[])]));
      Check([Code(failure) isEqual:@"INVALID_ARGUMENT"], [NSString stringWithFormat:@"SQL escape must fail: %@", sql]);
      Check(![[failure description] containsString:@"private/secret"], @"Errors must not disclose SQL or paths.");
    }
    NSDictionary *commented = Call(engine, @"executeDatabase", DB(@"comments", @"main", @[Statement(@"query", @"/* SELECT is literal; */ -- prefix\n SELECT '; ATTACH' AS safe; /* tail */", @[])]));
    Check(commented[@"error"] == nil, @"Quoted literals and harmless SQL comments must not be false positive escapes.");
    for (NSString *sql in @[@"CREATE TABLE noid(id INTEGER PRIMARY KEY) WITHOUT ROWID", @"CREATE TABLE noid(id INTEGER PRIMARY KEY) without/* harmless separator */rowid"]) Check([Code(Call(engine, @"executeDatabase", DB(NSUUID.UUID.UUIDString, @"main", @[Statement(@"exec", sql, @[])]))) isEqual:@"INVALID_ARGUMENT"], @"WITHOUT ROWID tables must not expose a stale last insert ID.");
    Check([Rows(engine, @"main", @"SELECT 'WITHOUT ROWID', 'x''WITHOUT ROWID', 1 /* WITHOUT ROWID */")[0][0] isEqual:@"WITHOUT ROWID"], @"Keyword text inside quoted literals and comments remains valid.");
    for (id invalid in @[@YES, @1.5, @(-1), @2147483648LL]) { NSMutableDictionary *args = DB(NSUUID.UUID.UUIDString, @"main", @[Statement(@"query", @"SELECT 1", @[])]); args[@"timeout"] = invalid; Check([Code(Call(engine, @"executeDatabase", args)) isEqual:@"INVALID_ARGUMENT"], @"Invalid native deadline must fail."); }
    for (NSString *name in @[@"../escape", @"/private/path", @"file:test", @"space name"]) Check([Code(Call(engine, @"executeDatabase", DB(NSUUID.UUID.UUIDString, name, @[Statement(@"query", @"SELECT 1", @[])]))) isEqual:@"INVALID_ARGUMENT"], @"Only logical database names are accepted.");
    NSMutableDictionary *readOnly = DB(@"readonly-write", @"main", @[Statement(@"exec", @"DELETE FROM samples", @[])]); readOnly[@"readOnly"] = @YES;
    Check([Code(Call(engine, @"executeDatabase", readOnly)) isEqual:@"INVALID_ARGUMENT"], @"Read-only batches cannot write.");
    readOnly = DB(@"readonly-missing", @"missing", @[Statement(@"query", @"SELECT 1", @[])]); readOnly[@"readOnly"] = @YES;
    Check([Code(Call(engine, @"executeDatabase", readOnly)) isEqual:@"STORAGE_ERROR"], @"Read-only opening must not create a missing database.");
    NSDictionary *manyRows = Call(engine, @"executeDatabase", DB(@"row-limit", @"main", @[
      Statement(@"exec", @"INSERT INTO samples(text) VALUES('not committed')", @[]),
      Statement(@"query", @"SELECT n FROM (WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<1001) SELECT n FROM c)", @[])]));
    Check([Code(manyRows) isEqual:@"RESOURCE_EXHAUSTED"] && [Rows(engine, @"main", @"SELECT count(*) FROM samples")[0][0] isEqual:@1], [NSString stringWithFormat:@"Row quota must reject and roll back, never truncate: %@", manyRows]);
    NSDictionary *largeResult = Call(engine, @"executeDatabase", DB(@"result-limit", @"main", @[Statement(@"query", @"SELECT hex(zeroblob(600000))", @[])]));
    Check([Code(largeResult) isEqual:@"RESOURCE_EXHAUSTED"], @"Result bytes must be bounded.");

    NSMutableDictionary *deadline = DB(@"deadline", @"main", @[Statement(@"exec", @"INSERT INTO samples(text) VALUES('timeout rollback')", @[]), Statement(@"query", LongQuery, @[])]); deadline[@"timeout"] = @30;
    Check([Code(Call(engine, @"executeDatabase", deadline)) isEqual:@"TIMEOUT"] && [Rows(engine, @"main", @"SELECT count(*) FROM samples")[0][0] isEqual:@1], @"Native deadline interrupts and rolls back the active transaction.");
    __block NSDictionary *cancelled = nil; __block NSUInteger replies = 0;
    [engine invoke:@"executeDatabase" args:DB(@"cancelled", @"main", @[Statement(@"exec", @"INSERT INTO samples(text) VALUES('cancel rollback')", @[]), Statement(@"query", LongQuery, @[])]) reply:^(NSDictionary *value) { cancelled = value; replies++; }];
    Wait(^BOOL { return [Call(engine, @"getNativeTaskStats", @{})[@"data"][@"running"] integerValue] == 1; });
    Check([Code(Call(engine, @"executeDatabase", DB(@"cancelled", @"main", @[Statement(@"query", @"SELECT 1", @[])]))) isEqual:@"INVALID_ARGUMENT"], @"Duplicate IDs must reject without touching the running task.");
    Check(Call(engine, @"cancelNativeTask", @{@"taskId":@"cancelled"})[@"data"] == NSNull.null, @"Cancellation acknowledgement must be null.");
    Wait(^BOOL { return cancelled != nil; }); Check([Code(cancelled) isEqual:@"CANCELLED"] && replies == 1, @"Cancelled task settles exactly once after worker cleanup.");
    Check([Rows(engine, @"main", @"SELECT count(*) FROM samples")[0][0] isEqual:@1], @"Cancelled batch must roll back.");
    Check(Call(engine, @"cancelNativeTask", @{@"taskId":@"cancelled"})[@"data"] == NSNull.null, @"Cancellation is idempotent.");

    // Real system-SQLite version checks and changes share the exact transaction
    // with each migration batch. Nothing is read in JS before acquiring it.
    NSMutableDictionary *versionArgs = DB(@"migration-missing", @"migration", @[]); versionArgs[@"readOnly"] = @YES;
    Check([Code(Call(engine, @"getDatabaseVersion", versionArgs)) isEqual:@"STORAGE_ERROR"], @"Version reads must not create a missing database.");
    NSMutableDictionary *migration = DB(@"migration-first", @"migration", @[Statement(@"exec", @"CREATE TABLE migrated(value TEXT)", @[])]);
    migration[@"fromVersion"] = @0; migration[@"toVersion"] = @1;
    NSDictionary *migrationReply = Call(engine, @"migrateDatabase", migration);
    Check(!Code(migrationReply) && [migrationReply[@"data"][@"fromVersion"] isEqual:@0] && [migrationReply[@"data"][@"toVersion"] isEqual:@1], @"Migration returns only actually committed versions.");
    versionArgs[@"taskId"] = @"migration-read";
    Check([Call(engine, @"getDatabaseVersion", versionArgs)[@"data"][@"version"] isEqual:@1], @"Version read reports the persistent SQLite header.");
    migration = DB(@"migration-failed", @"migration", @[Statement(@"exec", @"INSERT INTO migrated VALUES(?)", @[@"rollback"]), Statement(@"query", @"SELECT value FROM missing_migration_table", @[])]);
    migration[@"fromVersion"] = @1; migration[@"toVersion"] = @2;
    Check([Code(Call(engine, @"migrateDatabase", migration)) isEqual:@"STORAGE_ERROR"], @"A failing SQL statement rejects migration.");
    Check([Rows(engine, @"migration", @"SELECT count(*) FROM migrated")[0][0] isEqual:@0] && [Call(engine, @"getDatabaseVersion", versionArgs)[@"data"][@"version"] isEqual:@1], @"Failed schema/data and version changes roll back together.");
    for (id invalid in @[@YES, @(-1), @1.5, @2147483648LL]) { NSMutableDictionary *args = [migration mutableCopy]; args[@"taskId"] = NSUUID.UUID.UUIDString; args[@"fromVersion"] = invalid; Check([Code(Call(engine, @"migrateDatabase", args)) isEqual:@"INVALID_ARGUMENT"], @"Only signed nonnegative integral schema versions are allowed."); }
    __block NSMutableArray<NSDictionary *> *raceReplies = [NSMutableArray new];
    for (NSUInteger i = 0; i < 2; i++) {
      NSMutableDictionary *args = DB(NSUUID.UUID.UUIDString, @"migration", @[Statement(@"exec", @"INSERT INTO migrated VALUES(?)", @[[NSString stringWithFormat:@"racer-%lu", (unsigned long)i]])]); args[@"fromVersion"] = @1; args[@"toVersion"] = @(2 + i);
      [engine invoke:@"migrateDatabase" args:args reply:^(NSDictionary *value) { [raceReplies addObject:value]; }];
    }
    Wait(^BOOL { return raceReplies.count == 2; }); NSUInteger successes = 0;
    for (NSDictionary *reply in raceReplies) { if (!Code(reply)) successes++; else Check([Code(reply) isEqual:@"STORAGE_ERROR"], @"Concurrent stale versions fail at the native transaction check."); }
    Check(successes == 1 && [Rows(engine, @"migration", @"SELECT count(*) FROM migrated")[0][0] isEqual:@1], @"Two concurrent migrations from one version cannot both commit.");
    NSNumber *committedVersion = Call(engine, @"getDatabaseVersion", versionArgs)[@"data"][@"version"];
    Check([@[@2, @3] containsObject:committedVersion], @"Final version belongs to the sole committed batch.");

    MizarNativeTasks *quota = [[MizarNativeTasks alloc] initWithRootURL:[TestRoot URLByAppendingPathComponent:@"quota"]];
    for (NSUInteger i = 0; i < 8; i++) Check(Call(quota, @"executeDatabase", DB(NSUUID.UUID.UUIDString, [NSString stringWithFormat:@"db%lu", (unsigned long)i], @[Statement(@"exec", @"CREATE TABLE a(x)", @[])]))[@"error"] == nil, @"Eight logical databases are permitted.");
    Check([Code(Call(quota, @"executeDatabase", DB(@"ninth", @"ninth", @[Statement(@"exec", @"CREATE TABLE a(x)", @[])]))) isEqual:@"RESOURCE_EXHAUSTED"], @"Ninth database must reject."); [quota dispose];
    MizarNativeTasks *capacity = [[MizarNativeTasks alloc] initWithRootURL:[TestRoot URLByAppendingPathComponent:@"capacity"]];
    Check(Call(capacity, @"executeDatabase", DB(@"capacity-table", @"bounded", @[Statement(@"exec", @"CREATE TABLE body(value BLOB)", @[])]))[@"error"] == nil, @"Capacity fixture table must exist.");
    NSMutableArray *writes = [NSMutableArray new];
    for (NSUInteger i = 0; i < 24; i++) [writes addObject:Statement(@"exec", @"INSERT INTO body VALUES(zeroblob(800000))", @[])];
    Check([Code(Call(capacity, @"executeDatabase", DB(@"capacity-limit", @"bounded", writes))) isEqual:@"RESOURCE_EXHAUSTED"], @"SQLite internal page quota must enforce sixteen MiB.");
    Check([Rows(capacity, @"bounded", @"SELECT count(*) FROM body")[0][0] isEqual:@0], @"Database page exhaustion rolls the whole batch back."); [capacity dispose];

    // Freeze the actual production worker queue so cancellation cannot race an
    // extremely fast hash and conceal early slot release. State scheduling is
    // still the real production implementation, not a fake task queue.
    MizarNativeTasks *pool = [[MizarNativeTasks alloc] initWithRootURL:[TestRoot URLByAppendingPathComponent:@"pool"]];
    dispatch_queue_t workers = [pool valueForKey:@"workQueue"]; dispatch_suspend(workers);
    __block NSUInteger poolReplies = 0;
    for (NSUInteger i = 0; i < 36; i++) {
      [pool invoke:@"runNativeTask" args:@{@"taskId":[NSString stringWithFormat:@"pool-%lu", (unsigned long)i], @"type":@"sha256", @"encoding":@"base64", @"data":@"", @"timeout":@0} reply:^(NSDictionary *result) { Check([Code(result) isEqual:@"CANCELLED"], @"Disposal/cancellation must not report frozen work as successful."); poolReplies++; }];
    }
    NSDictionary *stats = Call(pool, @"getNativeTaskStats", @{})[@"data"];
    Check([stats[@"running"] isEqual:@4] && [stats[@"pending"] isEqual:@32], @"Native budget is four running plus thirty-two FIFO pending.");
    Check([Code(Call(pool, @"runNativeTask", @{@"taskId":@"overflow", @"type":@"sha256", @"encoding":@"base64", @"data":@"", @"timeout":@0})) isEqual:@"RESOURCE_EXHAUSTED"], @"Queue overflow must reject before accepting work.");
    Call(pool, @"cancelNativeTask", @{@"taskId":@"pool-0"}); stats = Call(pool, @"getNativeTaskStats", @{})[@"data"];
    Check([stats[@"running"] isEqual:@4] && poolReplies == 0, @"A running cancellation retains its slot and callback until actual finally.");
    Call(pool, @"cancelNativeTask", @{@"taskId":@"pool-4"}); stats = Call(pool, @"getNativeTaskStats", @{})[@"data"];
    Check([stats[@"pending"] isEqual:@31] && poolReplies == 1, @"A queued cancellation does not execute the job.");
    __block NSDictionary *expiredQueued = nil;
    [pool invoke:@"runNativeTask" args:@{@"taskId":@"queued-timeout", @"type":@"sha256", @"encoding":@"base64", @"data":@"", @"timeout":@20} reply:^(NSDictionary *result) { expiredQueued = result; }];
    Wait(^BOOL { return expiredQueued != nil; }); Check([Code(expiredQueued) isEqual:@"TIMEOUT"], @"Native deadline includes queue waiting.");
    [pool dispose]; stats = Call(pool, @"getNativeTaskStats", @{})[@"data"];
    Check([stats[@"running"] isEqual:@4] && [stats[@"pending"] isEqual:@0] && poolReplies == 32, @"Dispose cancels pending work but retains running work until finally.");
    dispatch_resume(workers); Wait(^BOOL { return poolReplies == 36; });
    Check([Call(pool, @"getNativeTaskStats", @{})[@"data"][@"running"] isEqual:@0], @"Finally releases every running slot.");

    [engine dispose]; [engine dispose];
    Check([Code(Call(engine, @"runNativeTask", @{@"taskId":@"after-dispose", @"type":@"sha256", @"encoding":@"base64", @"data":@"", @"timeout":@0})) isEqual:@"CANCELLED"], @"Disposed engines cannot accept work.");
    Check([Call(engine, @"getNativeTaskStats", @{})[@"data"][@"disposed"] boolValue], @"Stats reflect disposal.");
    MizarNativeTasks *reopened = [[MizarNativeTasks alloc] initWithRootURL:[TestRoot URLByAppendingPathComponent:@"dbs"]];
    Check([Rows(reopened, @"main", @"SELECT count(*) FROM samples")[0][0] isEqual:@1], @"Runtime disposal closes resources but never deletes committed databases."); [reopened dispose];
    MizarNativeTasks *versionReopened = [[MizarNativeTasks alloc] initWithRootURL:[TestRoot URLByAppendingPathComponent:@"dbs"]];
    Check([Call(versionReopened, @"getDatabaseVersion", versionArgs)[@"data"][@"version"] isEqual:committedVersion], @"A new runtime reads the committed version, not runtime-local metadata."); [versionReopened dispose];

    NSError *error = nil; NSString *space = @"focused:append";
    Check([MizarTestFiles run:@"appendFile" args:@{@"namespace":space, @"path":@"one", @"encoding":@"base64", @"data":@"YQ=="} error:&error] != nil && !error, @"Append creates a missing logical file.");
    Check([MizarTestFiles run:@"appendFile" args:@{@"namespace":space, @"path":@"one", @"encoding":@"base64", @"data":@"Yg=="} error:&error] != nil && !error, @"Append adds bytes under the serial record lock.");
    Check([[MizarTestFiles run:@"readFile" args:@{@"namespace":space, @"path":@"one", @"encoding":@"base64"} error:&error][@"data"] isEqual:@"YWI="], @"Append preserves the existing JSON record format and combined bytes.");
    NSString *tooLarge = [[NSMutableData dataWithLength:2 * 1024 * 1024] base64EncodedStringWithOptions:0];
    Check([MizarTestFiles run:@"appendFile" args:@{@"namespace":space, @"path":@"one", @"encoding":@"base64", @"data":tooLarge} error:&error] == nil && [error.domain isEqual:@"RESOURCE_EXHAUSTED"], @"Oversized append rejects before replacement."); error = nil;
    Check([[MizarTestFiles run:@"readFile" args:@{@"namespace":space, @"path":@"one", @"encoding":@"base64"} error:&error][@"data"] isEqual:@"YWI="], @"Failed append retains original data.");
    __block NSUInteger appendReplies = 0;
    for (NSUInteger i = 0; i < 16; i++) [MizarTestFiles invoke:@"appendFile" args:@{@"namespace":space, @"path":@"parallel", @"encoding":@"base64", @"data":@"eA=="} disposed:^BOOL { return NO; } reply:^(NSDictionary *result) { Check(result[@"error"] == nil, @"Concurrent append must not fail."); @synchronized(MizarTestFiles.class) { appendReplies++; } }];
    Wait(^BOOL { @synchronized(MizarTestFiles.class) { return appendReplies == 16; } });
    error = nil; NSDictionary *parallel = [MizarTestFiles run:@"readFile" args:@{@"namespace":space, @"path":@"parallel", @"encoding":@"base64"} error:&error];
    Check([parallel[@"size"] isEqual:@16], @"The shared serial file queue prevents lost append updates.");
    Check([NSFileManager.defaultManager removeItemAtURL:TestRoot error:NULL], @"Only the generated test temporary root is cleaned up.");
    puts("Mizar iOS native tasks passed (GCD, system SQLite, sandbox append, atomic migrations; 29 groups).");
  }
  return 0;
}
