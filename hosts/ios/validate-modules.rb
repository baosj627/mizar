# Do not synchronize here: the Xcode build graph already exists.
require_relative 'module-config'
begin
  MizarIOSModules.validate!(File.expand_path(ENV.fetch('SRCROOT', __dir__)), ENV)
  puts '[Mizar] iOS module sources and CocoaPods graph match mizar.modules.json.'
rescue StandardError => error
  warn "error: #{error.message} Run pnpm prepare:modules from the framework root, then pod install in hosts/ios and build again. No build settings were modified."
  exit 1
end
