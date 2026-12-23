# Same bounded schema and stable order as toolchains/modules/config.cjs.
require 'json'
require 'digest'
require 'shellwords'
require 'yaml'

module MizarIOSModules
  NAMES = %w[faceDetection svga map nativeTasks lunar regionData database audio videoPlayer videoProcessing camera scan imageProcessing].freeze
  NATIVE = [
    ['faceDetection', 'MIZAR_MODULE_FACE_DETECTION', 'MizarFaceDetector.m'],
    ['svga', 'MIZAR_MODULE_SVGA', 'MizarSvgaUI.m'],
    ['map', 'MIZAR_MODULE_MAP', 'MizarMapOwner.m'],
    ['nativeTasks', 'MIZAR_MODULE_NATIVE_TASKS', nil],
    ['database', 'MIZAR_MODULE_DATABASE', nil],
    ['audio', 'MIZAR_MODULE_AUDIO', %w[MizarAudio.m MizarAudioRouting.m]],
    ['videoPlayer', 'MIZAR_MODULE_VIDEO_PLAYER', %w[MizarVideoPlayer.m MizarVideoUI.m]],
    ['videoProcessing', 'MIZAR_MODULE_VIDEO_PROCESSING', 'MizarVideoProcessing.m'],
    ['camera', 'MIZAR_MODULE_CAMERA', 'MizarCameraPolicy.m'],
    ['scan', 'MIZAR_MODULE_SCAN', nil],
    ['imageProcessing', 'MIZAR_MODULE_IMAGE_PROCESSING', 'MizarImagePixels.m']
  ].freeze

  def self.read_plan(root)
    path = File.join(root, 'mizar.modules.json')
    if File.exist?(path) || File.symlink?(path)
      info = File.lstat(path)
      raise 'mizar.modules.json must be an ordinary local file no larger than 64 KiB.' unless info.file? && info.nlink == 1 && info.size <= 65536
      configured = JSON.parse(File.read(path))
    else
      configured = { 'schema' => 1, 'modules' => {} }
    end
    unless configured.is_a?(Hash) && configured['schema'] == 1 && (configured.keys - %w[schema modules]).empty? && configured['modules'].is_a?(Hash)
      raise 'mizar.modules.json requires schema: 1 and a modules object.'
    end
    choices = configured['modules']
    unless (choices.keys - NAMES).empty? && choices.values.all? { |value| value == true || value == false }
      raise 'Unknown or non-boolean Mizar module.'
    end
    enabled = {}
    NAMES.each { |name| enabled[name] = choices.key?(name) ? choices[name] : true }
    enabled['database'] = false if choices['nativeTasks'] == false && !choices.key?('database')
    { 'schema' => 1, 'enabled' => enabled, 'fingerprint' => Digest::SHA256.hexdigest(JSON.generate({ 'schema' => 1, 'enabled' => enabled })) }
  end

  def self.files(plan)
    header = "// Generated from mizar.modules.json; run pnpm prepare:modules after changing modules.\n#ifndef MIZAR_MODULES_H\n#define MIZAR_MODULES_H\n#define MIZAR_MODULE_PLAN_FINGERPRINT \"#{plan.fetch('fingerprint')}\"\n"
    NATIVE.each { |name, macro, _file| header << "#define #{macro} #{plan.fetch('enabled').fetch(name) ? 1 : 0}\n" }
    header << "#endif\n"
    excluded = excluded_sources(plan)
    xcconfig = "// Generated from mizar.modules.json; do not edit.\nMIZAR_MODULE_PLAN_FINGERPRINT = #{plan.fetch('fingerprint')}\nEXCLUDED_SOURCE_FILE_NAMES = $(inherited)#{excluded.empty? ? '' : ' ' + excluded.join(' ')}\nOTHER_LDFLAGS = $(inherited)#{plan.fetch('enabled').fetch('database') ? ' -lsqlite3' : ''}\n"
    { 'MizarModules.h' => header, 'MizarModules.xcconfig' => xcconfig }
  end

  def self.excluded_sources(plan)
    choices = plan.fetch('enabled')
    files = NATIVE.select { |name, _macro, file| file && !choices.fetch(name) }.flat_map { |_name, _macro, file| file }
    files << 'MizarNativeTasks.m' unless choices.fetch('nativeTasks') || choices.fetch('database')
    files
  end

  def self.ensure_generated!(host)
    plan = read_plan(File.expand_path('../..', host))
    files(plan).each do |name, expected|
      path = File.join(host, name)
      info = File.lstat(path)
      raise "#{name} is stale or not an ordinary generated file." unless info.file? && info.nlink == 1 && File.read(path) == expected
    end
    plan
  end

  def self.verify_pods!(host, plan)
    path = File.join(host, 'Pods/Manifest.lock')
    # 仅允许 CocoaPods 本地插件和图片依赖描述使用的两个符号键；拒绝对象及别名。
    manifest = YAML.safe_load(File.read(path), permitted_classes: [Symbol], permitted_symbols: [:path, :podspec], aliases: false)
    raise 'Pods Manifest.lock has no dependency graph.' unless manifest.is_a?(Hash) && manifest['PODS'].is_a?(Array)
    names = manifest['PODS'].flat_map { |item| item.is_a?(Hash) ? item.keys : [item] }
    svga = names.any? { |name| name.is_a?(String) && name.match(/\ASVGAPlayerFork(?:\/|\s|\z)/) }
    raise 'SVGA CocoaPods graph does not match the selected modules; run pod install in hosts/ios.' unless svga == plan.fetch('enabled').fetch('svga')
    true
  end

  def self.validate!(host, environment)
    plan = ensure_generated!(host)
    raise 'Xcode resolved an old Mizar module configuration.' unless environment['MIZAR_MODULE_PLAN_FINGERPRINT'] == plan.fetch('fingerprint')
    actual = Shellwords.split(environment['EXCLUDED_SOURCE_FILE_NAMES'] || '')
    expected = excluded_sources(plan)
    raise 'Xcode source exclusion settings omit a disabled Mizar module.' unless (expected - actual).empty?
    [['faceDetection', 'mizar-face'], ['map', 'local-map']].each do |feature, directory|
      path = File.join(host, 'Mizar/MizarResources', directory)
      if !plan.fetch('enabled').fetch(feature) && (File.exist?(path) || File.symlink?(path))
        raise "Disabled #{feature} staged resources remain. Run pnpm build:app and pnpm stage:hosts from the framework root before building in Xcode."
      end
    end
    verify_pods!(host, plan)
    true
  end
end
