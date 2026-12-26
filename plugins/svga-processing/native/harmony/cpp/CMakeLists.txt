cmake_minimum_required(VERSION 3.13)
project(mizar_svga LANGUAGES CXX)
add_library(mizar_svga SHARED mizar_svga.cpp)
target_compile_features(mizar_svga PRIVATE cxx_std_17)
target_compile_options(mizar_svga PRIVATE -Wall -Wextra -Werror -fvisibility=hidden -Wno-error=unused-command-line-argument)
target_link_libraries(mizar_svga PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/${OHOS_ARCH}/libmizar_svga.a" libace_napi.z.so libz.so)
target_link_options(mizar_svga PRIVATE -Wl,--no-undefined,--exclude-libs,ALL,--gc-sections
  -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,-z,relro -Wl,-z,now)
