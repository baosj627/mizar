cmake_minimum_required(VERSION 3.13)
project(mizar_image LANGUAGES CXX)

add_library(mizar_image SHARED mizar_image.cpp)
target_compile_features(mizar_image PRIVATE cxx_std_17)
target_compile_options(mizar_image PRIVATE -Wall -Wextra -Werror -fvisibility=hidden
  -Wno-error=unused-command-line-argument)
target_link_libraries(mizar_image PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/${OHOS_ARCH}/libmizar_image.a"
  libace_napi.z.so libpixelmap.so)
target_link_options(mizar_image PRIVATE -Wl,--no-undefined,--exclude-libs,ALL,--gc-sections
  -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,-z,relro -Wl,-z,now)
