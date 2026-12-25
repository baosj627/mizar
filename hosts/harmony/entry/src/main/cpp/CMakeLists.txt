cmake_minimum_required(VERSION 3.5.0)
project(mizarfontglue LANGUAGES C CXX)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/mizar_font_glue.cpp")
file(SHA256 "${CMAKE_CURRENT_SOURCE_DIR}/mizar_font_glue.cpp" MIZAR_FONT_GLUE_SOURCE_SHA256)
file(SHA256 "${CMAKE_CURRENT_SOURCE_DIR}/CMakeLists.txt" MIZAR_FONT_GLUE_CMAKE_SHA256)
add_library(mizarfontglue SHARED mizar_font_glue.cpp)
target_compile_definitions(mizarfontglue PRIVATE MIZAR_FONT_GLUE_SOURCE_SHA256="${MIZAR_FONT_GLUE_SOURCE_SHA256}" MIZAR_FONT_GLUE_CMAKE_SHA256="${MIZAR_FONT_GLUE_CMAKE_SHA256}")
target_compile_features(mizarfontglue PRIVATE cxx_std_17)
target_compile_options(mizarfontglue PRIVATE -Wall -Wextra -Werror -fvisibility=hidden
  # Hvigor's official toolchain adds --gcc-toolchain even though this Clang
  # target uses its own sysroot. Keep the diagnostic visible, but do not turn
  # that SDK driver-only warning into a source compilation error.
  -Wno-error=unused-command-line-argument)
target_link_libraries(mizarfontglue PUBLIC libace_napi.z.so libnative_drawing.so)
# This is additional glue, not a replacement/repack of a Lynx SDK library.
target_link_options(mizarfontglue PRIVATE -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,-z,relro -Wl,-z,now)

# Both canonical entry/ and staged .generated/mizar-entry/ build from this file.
# Locate only an ancestor carrying the workspace identity, with a finite bound;
# never copy plugin sources into staging or hard-code a checkout's absolute path.
set(MIZAR_TASK_DB_GUARD_WORKSPACE "${CMAKE_CURRENT_SOURCE_DIR}")
foreach(MIZAR_TASK_DB_GUARD_DEPTH RANGE 0 10)
  if(EXISTS "${MIZAR_TASK_DB_GUARD_WORKSPACE}/mizar.workspace.json")
    break()
  endif()
  get_filename_component(MIZAR_TASK_DB_GUARD_WORKSPACE "${MIZAR_TASK_DB_GUARD_WORKSPACE}" DIRECTORY)
endforeach()
set(MIZAR_TASK_DB_GUARD_CANONICAL "${MIZAR_TASK_DB_GUARD_WORKSPACE}/plugins/tasks/native/harmony/cpp")
if(NOT EXISTS "${MIZAR_TASK_DB_GUARD_WORKSPACE}/mizar.workspace.json"
    OR NOT EXISTS "${MIZAR_TASK_DB_GUARD_CANONICAL}/CMakeLists.txt"
    OR NOT EXISTS "${MIZAR_TASK_DB_GUARD_CANONICAL}/mizar_task_db_guard.c")
  message(FATAL_ERROR "Canonical Mizar task database guard source is unavailable")
endif()
add_subdirectory("${MIZAR_TASK_DB_GUARD_CANONICAL}" "${CMAKE_CURRENT_BINARY_DIR}/mizar-task-db-guard")

# Present only in a module projection that opted into Rust. Reconfigure when
# toggling the plugin, including incremental builds in DevEco Studio.
foreach(MIZAR_RUST_PLUGIN IN ITEMS image svga file policy decimal geo)
  file(GLOB MIZAR_RUST_INPUT CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/mizar-${MIZAR_RUST_PLUGIN}/CMakeLists.txt")
  if(MIZAR_RUST_INPUT)
    add_subdirectory(mizar-${MIZAR_RUST_PLUGIN})
  endif()
endforeach()
