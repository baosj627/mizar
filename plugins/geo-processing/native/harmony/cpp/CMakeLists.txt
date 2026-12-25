cmake_minimum_required(VERSION 3.13)
project(mizar_geo LANGUAGES CXX)
add_library(mizar_geo SHARED mizar_geo.cpp)
target_compile_features(mizar_geo PRIVATE cxx_std_17)
target_compile_options(mizar_geo PRIVATE -Wall -Wextra -Werror -fvisibility=hidden -Wno-error=unused-command-line-argument)
target_link_libraries(mizar_geo PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/${OHOS_ARCH}/libmizar_geo.a" libace_napi.z.so)
target_link_options(mizar_geo PRIVATE -Wl,--no-undefined,--exclude-libs,ALL,--gc-sections
  -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,-z,relro -Wl,-z,now)
