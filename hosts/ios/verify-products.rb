# Static product/security contract check. This is not a native build or device test.
require 'xcodeproj'
require_relative 'validate-identity'
require_relative 'module-config'

root = File.expand_path(__dir__)
project = Xcodeproj::Project.open(File.join(root, 'Mizar.xcodeproj'))
def check(condition, message)
  raise message unless condition
end

check(project.targets.map(&:name) == ['Mizar'], 'Both products must share the single Mizar target.')
target = project.targets.first
identities = MizarIOSIdentity.ensure_generated!(root)
identity_references = project.build_configurations.map(&:base_configuration_reference)
check(identity_references.length == 4 && identity_references.all? { |reference| reference && reference.path == 'MizarBuild.xcconfig' } && identity_references.map(&:uuid).uniq.length == 1,
  'All four project configurations must share the identity/modules wrapper.')
check(File.read(File.join(root, 'MizarBuild.xcconfig')).include?('#include "MizarIdentity.xcconfig"') && File.read(File.join(root, 'MizarBuild.xcconfig')).include?('#include "MizarModules.xcconfig"'), 'Project wrapper must preserve both identity and module settings.')
module_plan = MizarIOSModules.ensure_generated!(root)
MizarIOSModules.verify_pods!(root, module_plan)
module_guard = target.shell_script_build_phases.find { |phase| phase.name == '[Mizar] Verify module selection' }
check(module_guard && target.build_phases.index(module_guard) < target.build_phases.index(target.source_build_phase), 'Module freshness guard must run before Sources.')
check(module_guard.always_out_of_date == '1' && module_guard.show_env_vars_in_log == '0' && module_guard.shell_script == '/usr/bin/ruby "${SRCROOT}/validate-modules.rb"' + "\n", 'Module guard must validate without mutation, Node or environment logging.')
guard = target.shell_script_build_phases.find { |phase| phase.name == '[Mizar] Verify product identity' }
check(guard && target.build_phases.index(guard) < target.build_phases.index(target.source_build_phase), 'Identity guard must run before compiling Sources.')
check(guard.always_out_of_date == '1' && guard.show_env_vars_in_log == '0', 'Identity guard must always run without logging the build environment.')
check(guard.shell_script == '/usr/bin/ruby "${SRCROOT}/validate-identity.rb"' + "\n", 'Identity guard must only validate, without regenerating settings or requiring Node.')
products = {
  'Mizar' => ['app', 'Debug', 'Release', '$(MIZAR_IOS_APP_BUNDLE_ID)', 'Mizar', 'Mizar · 开阳'],
  'MizarExplorer' => ['explorer', 'Debug-Explorer', 'Release-Explorer', '$(MIZAR_IOS_EXPLORER_BUNDLE_ID)', 'MizarExplorer', 'Mizar Explorer']
}
products.each do |scheme_name, (profile, debug, release, identifier, product, display)|
  [debug, release].each do |name|
    configuration = target.build_configurations.find { |item| item.name == name }
    check(configuration, "Missing #{name} configuration.")
    settings = configuration.build_settings
    check(configuration.base_configuration_reference && configuration.base_configuration_reference.path == "Target Support Files/Pods-Mizar/Pods-Mizar.#{name.downcase}.xcconfig", "#{name}: original CocoaPods target config must remain intact.")
    MizarIOSIdentity.validate!(root, { 'CONFIGURATION' => name, 'MIZAR_PRODUCT_PROFILE' => profile, 'PRODUCT_BUNDLE_IDENTIFIER' => identities.fetch(profile) })
    expected = {
      'PRODUCT_BUNDLE_IDENTIFIER' => identifier, 'PRODUCT_NAME' => product,
      'MIZAR_DISPLAY_NAME' => display, 'MIZAR_PRODUCT_PROFILE' => profile,
      'INFOPLIST_FILE' => 'Mizar/Info.plist'
    }
    expected.each { |key, value| check(settings[key] == value, "#{name}: incorrect #{key}.") }
    expected_debug = name == debug ? 'DEBUG=1' : 'DEBUG=0'
    check(settings['GCC_PREPROCESSOR_DEFINITIONS'] == ['$(inherited)', expected_debug], "#{name}: incorrect Debug guard.")
    inherited = project.build_configurations.find { |item| item.name == name }.build_settings
    check(!Array(inherited['GCC_PREPROCESSOR_DEFINITIONS']).include?('DEBUG=1'), "#{name}: Release inherits Debug.") if name == release
  end
  scheme = Xcodeproj::XCScheme.new(File.join(root, 'Mizar.xcodeproj', 'xcshareddata', 'xcschemes', "#{scheme_name}.xcscheme"))
  %w[TestAction LaunchAction AnalyzeAction].each do |action|
    check(scheme.doc.elements["Scheme/#{action}"].attributes['buildConfiguration'] == debug, "#{scheme_name}: incorrect #{action} configuration.")
  end
  %w[ProfileAction ArchiveAction].each do |action|
    check(scheme.doc.elements["Scheme/#{action}"].attributes['buildConfiguration'] == release, "#{scheme_name}: incorrect #{action} configuration.")
  end
  scheme.doc.elements.each('//BuildableReference') do |reference|
    check(reference.attributes['BlueprintIdentifier'] == target.uuid, "#{scheme_name}: target source duplication.")
    check(reference.attributes['BuildableName'] == "#{product}.app", "#{scheme_name}: incorrect buildable product.")
  end
end

plist = Xcodeproj::Plist.read_from_path(File.join(root, 'Mizar', 'Info.plist'))
check(plist['CFBundleDisplayName'] == '$(MIZAR_DISPLAY_NAME)', 'Display name must come from the selected product configuration.')
check(plist['CFBundleIdentifier'] == '$(PRODUCT_BUNDLE_IDENTIFIER)', 'Bundle ID must come from the selected product configuration.')
check(plist['MizarProductProfile'] == '$(MIZAR_PRODUCT_PROFILE)', 'Product profile metadata must match the configuration.')
check(plist.fetch('NSAppTransportSecurity', {})['NSAllowsArbitraryLoads'] != true, 'Unrestricted HTTP ATS exception is forbidden.')
check(plist['UILaunchStoryboardName'] == 'LaunchScreen', 'White centered brand launch storyboard must be active.')
resources = target.resources_build_phase.files_references.map(&:path)
check(resources.include?('Assets.xcassets'), 'Brand asset catalog must be part of Copy Bundle Resources.')
check(resources.include?('LaunchScreen.storyboard'), 'Launch storyboard must be part of Copy Bundle Resources.')

# Both products use these exact native implementations. Remote bundle selection
# and download must remain inside compile-time Debug blocks, including Explorer.
{
  'MizarViewController.m' => 'MIZAR_DEV_BUNDLE_URL',
  'MizarTemplateProvider.m' => '[MizarBundleHTTP fetch:'
}.each do |file, token|
  source = File.read(File.join(root, 'Mizar', file))
  debug_blocks = source.scan(/^#if DEBUG\s*\n(.*?)^#endif/m).flatten.join("\n")
  check(source.scan(token).length > 0 && source.scan(token).length == debug_blocks.scan(token).length,
    "#{file}: development bundle behavior must be guarded by #if DEBUG.")
end
puts 'App/Explorer single-target identities, schemes, Release flags and Debug-only bundle loader contracts passed.'
puts 'Static checks only; no simulator launch, device interaction, signing or publication was performed.'
