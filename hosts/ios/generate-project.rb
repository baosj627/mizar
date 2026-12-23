# Generates an ordinary, editable Xcode project. Requires the xcodeproj gem
# already installed by CocoaPods. No account or signing team.
require 'xcodeproj'

root = File.expand_path(__dir__)
project = Xcodeproj::Project.new(File.join(root, 'Mizar.xcodeproj'))
target = project.new_target(:application, 'Mizar', :ios, '15.0')
# One native target, source list and CocoaPods graph serve both products.
# Keep Debug/Release and the Mizar scheme as the existing App entry points.
profiles = {
  'app' => {
    scheme: 'Mizar', debug: 'Debug', release: 'Release',
    identifier: '$(MIZAR_IOS_APP_BUNDLE_ID)', product: 'Mizar', display: 'Mizar · 开阳'
  },
  'explorer' => {
    scheme: 'MizarExplorer', debug: 'Debug-Explorer', release: 'Release-Explorer',
    identifier: '$(MIZAR_IOS_EXPLORER_BUNDLE_ID)', product: 'MizarExplorer', display: 'Mizar Explorer'
  }
}
profiles.each_value do |profile|
  { profile[:debug] => :debug, profile[:release] => :release }.each do |name, type|
    project.add_build_configuration(name, type)
    target.add_build_configuration(name, type)
  end
end
identity = project.main_group.new_file('MizarBuild.xcconfig')
['MizarIdentity.xcconfig', 'MizarModules.xcconfig', 'MizarModules.h', 'module-config.rb', 'validate-modules.rb'].each { |file| project.main_group.new_file(file) }
project.main_group.new_file('validate-identity.rb')
project.build_configurations.each { |configuration| configuration.base_configuration_reference = identity }
guard = target.new_shell_script_build_phase('[Mizar] Verify product identity')
guard.shell_script = '/usr/bin/ruby "${SRCROOT}/validate-identity.rb"' + "\n"
guard.input_paths = ['$(SRCROOT)/../../mizar.workspace.json', '$(SRCROOT)/MizarIdentity.xcconfig', '$(SRCROOT)/validate-identity.rb']
guard.always_out_of_date = '1'
guard.show_env_vars_in_log = '0'
target.build_phases.unshift(target.build_phases.delete(guard))
module_guard = target.new_shell_script_build_phase('[Mizar] Verify module selection')
module_guard.shell_script = '/usr/bin/ruby "${SRCROOT}/validate-modules.rb"' + "\n"
module_guard.input_paths = ['$(SRCROOT)/MizarModules.h', '$(SRCROOT)/MizarModules.xcconfig', '$(SRCROOT)/module-config.rb', '$(SRCROOT)/validate-modules.rb']
module_guard.always_out_of_date = '1'
module_guard.show_env_vars_in_log = '0'
target.build_phases.delete(module_guard)
target.build_phases.insert(1, module_guard)
group = project.main_group.new_group('Mizar', 'Mizar')
Dir.glob(File.join(root, 'Mizar', '*.{h,m}')).sort.each do |path|
  reference = group.new_file(File.basename(path))
  target.add_file_references([reference]) if File.extname(path) == '.m'
end
group.new_file('Info.plist')
resources = group.new_file('Resources')
resources.last_known_file_type = 'folder'
target.resources_build_phase.add_file_reference(resources)
['Assets.xcassets', 'LaunchScreen.storyboard'].each do |filename|
  target.resources_build_phase.add_file_reference(group.new_file(filename))
end
target.build_configurations.each do |config|
  profile_name, profile = profiles.find { |_name, item| [item[:debug], item[:release]].include?(config.name) }
  debug = config.name == profile[:debug]
  config.build_settings.merge!(
    'PRODUCT_BUNDLE_IDENTIFIER' => profile[:identifier],
    'PRODUCT_NAME' => profile[:product],
    'MIZAR_DISPLAY_NAME' => profile[:display],
    'MIZAR_PRODUCT_PROFILE' => profile_name,
    'INFOPLIST_FILE' => 'Mizar/Info.plist',
    'CLANG_ENABLE_OBJC_ARC' => 'YES',
    'TARGETED_DEVICE_FAMILY' => '1,2',
    'IPHONEOS_DEPLOYMENT_TARGET' => '15.0',
    'ENABLE_USER_SCRIPT_SANDBOXING' => 'NO',
    'CODE_SIGN_STYLE' => 'Automatic',
    'CURRENT_PROJECT_VERSION' => '1',
    'MARKETING_VERSION' => '0.1.0',
    'ASSETCATALOG_COMPILER_APPICON_NAME' => 'AppIcon',
    'ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME' => 'AccentColor',
    # Never infer debug behavior from an Explorer product name. Both Release
    # configurations exclude the development bundle loader at compile time.
    'GCC_PREPROCESSOR_DEFINITIONS' => ['$(inherited)', debug ? 'DEBUG=1' : 'DEBUG=0']
  )
end
project.save
profiles.each_value do |profile|
  scheme = Xcodeproj::XCScheme.new
  scheme.add_build_target(target)
  scheme.set_launch_target(target)
  scheme.test_action.build_configuration = profile[:debug]
  scheme.launch_action.build_configuration = profile[:debug]
  scheme.analyze_action.build_configuration = profile[:debug]
  scheme.profile_action.build_configuration = profile[:release]
  scheme.archive_action.build_configuration = profile[:release]
  scheme.doc.elements.each('//BuildableReference') do |reference|
    reference.attributes['BuildableName'] = "#{profile[:product]}.app"
  end
  scheme.save_as(File.join(root, 'Mizar.xcodeproj'), profile[:scheme], true)
end
