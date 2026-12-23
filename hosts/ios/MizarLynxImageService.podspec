# LynxService/Image 4.3.0 固定 SDWebImage 5.15.5。仅分离依赖声明；
# 沿用官方同版本源文件、私有头文件路径和服务注册，不改上游源码或 Specs。
Pod::Spec.new do |s|
  s.name = 'MizarLynxImageService'
  s.version = '4.3.0'
  s.summary = 'Mizar dependency adapter for the official Lynx image service.'
  s.author = 'The Lynx Authors'
  s.homepage = 'https://github.com/lynx-family/lynx'
  s.license = 'Apache-2.0'
  s.platform = :ios, '15.0'
  s.source = {
    :http => "https://github.com/lynx-family/lynx/releases/download/#{s.version}/LynxService-#{s.version}.zip",
    :sha256 => '00178eaf4e25ba2a34da59ff7781a5f9b14edee5cad7e54cb8264ee71d223360'
  }
  s.requires_arc = true
  s.header_dir = 'LynxService'
  image = 'platform/darwin/ios/lynx_service/image/LynxImageService'
  s.source_files = "#{image}.{h,m}"
  s.private_header_files = "#{image}.h"
  s.compiler_flags = '-Wall -Wextra -Wno-unused-parameter -Wshorten-64-to-32 -fno-rtti'
  s.pod_target_xcconfig = {
    'GCC_PREPROCESSOR_DEFINITIONS' => 'ENABLE_TRACE_PERFETTO=0 NDEBUG=1 OS_IOS=1'
  }
  s.dependency 'Lynx', s.version.to_s
  s.dependency 'LynxServiceAPI', s.version.to_s
  s.dependency 'SDWebImage', '5.21.7'
  s.dependency 'SDWebImageWebPCoder', '0.11.0'
end
