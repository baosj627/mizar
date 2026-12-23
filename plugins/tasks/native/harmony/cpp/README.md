# Harmony task database connection guard

`libmizartaskdbguard.so` is a small locally authored SQLite loadable extension,
not a SQLite engine or an alternative database backend. The tasks plugin owns
the source; the host CMake references it once for both application variants.
It is pure C and uses only the SQLite API table passed by the OS loader: no
private OS library, N-API, C++ runtime, global API pointer or SQL-callable helper.

The runtime uses only a fixed path in its own installed package:
`context.bundleCodeDir + '/libs/<runtime ABI directory>/libmizartaskdbguard.so'`.
The ABI directories are `arm64`, `arm`, and `x86_64` for `arm64-v8a`,
`armeabi-v7a`, and `x86_64`, respectively. Business arguments cannot select it.
The inherited Harmony toolchain builds the target for its current ABI.

OpenHarmony's `SqliteConnection::Configure` calls `LoadExtension` during
connection creation, before `TransactionImpl::Begin`. Initialization requires
autocommit, enables foreign keys on that supplied connection and reads the
flag back. Missing APIs, an active transaction or an ineffective flag fail
initialization; it never commits/restarts a transaction to change settings.
ArkTS must still verify the transaction's FK flag and install/check its own
16 MiB `max_page_count` before executing user SQL.

Sources: [official pluginLibs contract](https://github.com/openharmony/docs/blob/master/zh-cn/application-dev/reference/apis-arkdata/arkts-apis-data-relationalStore-i.md#pluginlibs的使用约束和示例),
[connection initialization](https://github.com/openharmony/distributeddatamgr_relational_store/blob/master/frameworks/native/rdb/src/sqlite_connection.cpp),
[SQLite extension ABI](https://www.sqlite.org/loadext.html).

CMake emits a build identity containing the source, CMake and both header
SHA256s. Isolated SDK compilation and local system-SQLite tests do not prove
HAP packaging, loader behavior or real-device operation. Verify the final HAP
contains the expected ABI library, matching identity, 16 KiB load/RELRO
alignment and no SQLite/C++ dependency, then exercise actual device startup,
FK rejection/cascade, atomic migration, read-your-writes and rollback.

The header source and public-domain notices are recorded in
[sqlite-headers/PROVENANCE.md](sqlite-headers/PROVENANCE.md). No engine source
is vendored. This directory grants no license for locally authored framework
code and does not modify existing upstream SDK notices.
