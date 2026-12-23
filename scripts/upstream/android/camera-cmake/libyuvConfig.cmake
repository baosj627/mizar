if(NOT TARGET libyuv::yuv)
  message(FATAL_ERROR "Pinned libyuv static target was not initialized")
endif()
set(libyuv_FOUND TRUE)
