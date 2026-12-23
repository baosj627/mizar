# Official SQLite public headers (no engine)

Unmodified headers from the official OpenHarmony `third_party_sqlite` repository,
fixed commit `f73f9b5812f3f0d41c1fe28186f79f132dd24458`. Header version: SQLite
3.44.4; source ID `2025-02-19 00:18:53 f1e31fd9961ac82535a5d0702b127d84de8ca21d4df1c51c73e078ea0ad4afa8`.

| File | Upstream file | SHA256 |
| --- | --- | --- |
| sqlite3.h | [official header](https://github.com/openharmony/third_party_sqlite/blob/f73f9b5812f3f0d41c1fe28186f79f132dd24458/include/sqlite3.h) | `90a3468912dff746a06d7445d0b1074d09b751cb25861f64c7b3cd7707c17f00` |
| sqlite3ext.h | [official extension ABI](https://github.com/openharmony/third_party_sqlite/blob/f73f9b5812f3f0d41c1fe28186f79f132dd24458/include/sqlite3ext.h) | `c069c0c519ca5f1114cf7e8db0edfbdd8da4e8854356dd5b7ab5eba6eaba3a11` |

Both headers retain the authors' copyright disclaimers/public-domain dedication
at their beginnings. See also [SQLite copyright/public-domain policy](https://www.sqlite.org/copyright.html).
Only these headers are included; no SQLite implementation, binary or new runtime
is included. The published function-table definition is used as supplied, never
hand-recreated or offset-guessed.

Local Apple SDK headers were inspected first but its `sqlite3ext.h` defines
`SQLITE_OMIT_LOAD_EXTENSION`, so those platform-modified headers were not used.
