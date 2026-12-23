cmake_minimum_required(VERSION 3.22.1)
project(mizar_camera_upstream LANGUAGES C CXX)
if(NOT DEFINED MIZAR_CAMERA_SOURCE OR NOT DEFINED MIZAR_LIBYUV_SOURCE)
  message(FATAL_ERROR "Pinned Camera and LibYUV source paths are required")
endif()
# Compile the SAME static yuv sources selected by the Camera 1.4.2 manifest.
# Do not package yuv_shared or replace JNI/Java SDK implementations.
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(UNIT_TEST OFF CACHE BOOL "" FORCE)
add_subdirectory("${MIZAR_LIBYUV_SOURCE}" libyuv EXCLUDE_FROM_ALL)
target_include_directories(yuv PUBLIC "${MIZAR_LIBYUV_SOURCE}/include")
add_library(libyuv::yuv ALIAS yuv)
set(libyuv_DIR "${CMAKE_CURRENT_SOURCE_DIR}")
add_subdirectory("${MIZAR_CAMERA_SOURCE}" camera)
foreach(target image_processing_util_jni surface_util_jni)
  target_link_options(${target} PRIVATE
    "-Wl,-z,max-page-size=16384" "-Wl,-z,common-page-size=16384"
    "-Wl,-z,relro" "-Wl,-z,now"
    "-Wl,--gc-sections" "-Wl,--build-id=sha1"
    "-Wl,--version-script=${MIZAR_CAMERA_SOURCE}/jni.lds")
endforeach()
