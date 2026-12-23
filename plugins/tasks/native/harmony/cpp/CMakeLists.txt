cmake_minimum_required(VERSION 3.13)
project(mizartaskdbguard LANGUAGES C)

set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
  "${CMAKE_CURRENT_SOURCE_DIR}/mizar_task_db_guard.c"
  "${CMAKE_CURRENT_SOURCE_DIR}/sqlite-headers/sqlite3.h"
  "${CMAKE_CURRENT_SOURCE_DIR}/sqlite-headers/sqlite3ext.h")
file(SHA256 "${CMAKE_CURRENT_SOURCE_DIR}/mizar_task_db_guard.c" MIZAR_TASK_DB_GUARD_SOURCE_SHA256)
file(SHA256 "${CMAKE_CURRENT_SOURCE_DIR}/CMakeLists.txt" MIZAR_TASK_DB_GUARD_CMAKE_SHA256)
file(SHA256 "${CMAKE_CURRENT_SOURCE_DIR}/sqlite-headers/sqlite3.h" MIZAR_TASK_DB_GUARD_SQLITE_SHA256)
file(SHA256 "${CMAKE_CURRENT_SOURCE_DIR}/sqlite-headers/sqlite3ext.h" MIZAR_TASK_DB_GUARD_EXT_SHA256)

add_library(mizartaskdbguard SHARED mizar_task_db_guard.c)
target_compile_features(mizartaskdbguard PRIVATE c_std_11)
target_include_directories(mizartaskdbguard PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/sqlite-headers")
target_compile_definitions(mizartaskdbguard PRIVATE
  MIZAR_TASK_DB_GUARD_SOURCE_SHA256="${MIZAR_TASK_DB_GUARD_SOURCE_SHA256}"
  MIZAR_TASK_DB_GUARD_CMAKE_SHA256="${MIZAR_TASK_DB_GUARD_CMAKE_SHA256}"
  MIZAR_TASK_DB_GUARD_SQLITE_SHA256="${MIZAR_TASK_DB_GUARD_SQLITE_SHA256}"
  MIZAR_TASK_DB_GUARD_EXT_SHA256="${MIZAR_TASK_DB_GUARD_EXT_SHA256}")
target_compile_options(mizartaskdbguard PRIVATE -Wall -Wextra -Werror -fvisibility=hidden
  -Wno-error=unused-command-line-argument)
# No SQLite engine, private OS library, N-API or C++ runtime dependency.
if(CMAKE_SYSTEM_NAME STREQUAL "OHOS")
  target_link_options(mizartaskdbguard PRIVATE -Wl,--no-undefined
    -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,-z,relro -Wl,-z,now)
endif()
