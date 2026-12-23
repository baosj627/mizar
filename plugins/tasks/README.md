# Mizar native tasks

Internal implementation of `mz.executeDatabase`, `mz.runNativeTask` and
`mz.getNativeTaskStats`. Business pages do not import this plugin directly.

Sources are owned once here, not copied between App and Explorer products:
Android sourceSets include native/android; iOS PBX links native/ios and system
libsqlite3; root staging installs Harmony modules and its explicit Worker entrypoint.

Android/Harmony executor/database foundations and iOS scheduling are adapted
from the original Mizar coroutine modules, retaining source notices.
Old iOS SQLite was unsupported; its system SQLite implementation is new.
