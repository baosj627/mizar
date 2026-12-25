cmake_minimum_required(VERSION 3.13)
project(mizar_decimal LANGUAGES CXX)
add_library(mizar_decimal SHARED mizar_decimal.cpp)
target_compile_features(mizar_decimal PRIVATE cxx_std_17)
target_compile_options(mizar_decimal PRIVATE -Wall -Wextra -Werror -fvisibility=hidden -Wno-error=unused-command-line-argument)
target_link_libraries(mizar_decimal PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/${OHOS_ARCH}/libmizar_decimal.a" libace_napi.z.so)
target_link_options(mizar_decimal PRIVATE -Wl,--no-undefined,--exclude-libs,ALL,--gc-sections
  -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,-z,relro -Wl,-z,now)
