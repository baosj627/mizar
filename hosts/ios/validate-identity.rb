# Build-phase guard uses only macOS Ruby's standard library. It never generates
# build settings: Xcode has already resolved the configuration before this phase.
require 'json'

module MizarIOSIdentity
  PLATFORMS = %w[android ios harmony].freeze
  CONFIGURATIONS = { 'Debug' => 'app', 'Release' => 'app', 'Debug-Explorer' => 'explorer', 'Release-Explorer' => 'explorer' }.freeze
  HEADER = '// Generated from mizar.workspace.json; run pnpm prepare:native-identities after editing iOS identities.'.freeze
  PATTERN = /\A[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*)+\z/

  def self.shared_identity?(host)
    workspace = JSON.parse(File.read(File.expand_path('../../mizar.workspace.json', host)))
    raise 'Invalid native workspace.' unless workspace.is_a?(Hash)
    if workspace.key?('sharedNativeIdentity') && ![true, false].include?(workspace['sharedNativeIdentity'])
      raise 'sharedNativeIdentity must be an explicit boolean.'
    end
    workspace['sharedNativeIdentity'] == true
  end

  def self.identities(host)
    shared = shared_identity?(host)
    workspace = JSON.parse(File.read(File.expand_path('../../mizar.workspace.json', host)))
    profiles = workspace.is_a?(Hash) && workspace['profiles']
    raise 'Missing native profiles in mizar.workspace.json.' unless profiles.is_a?(Hash)
    result = {}
    %w[app explorer].each do |profile|
      product = profiles[profile]
      raise "Missing native profile: #{profile}." unless product.is_a?(Hash)
      configured = product['bundleId']
      if configured.is_a?(Hash)
        raise "Unknown bundleId platform in #{profile}." unless (configured.keys - PLATFORMS).empty?
        identifier = configured['ios'] # Never borrow another platform's ID.
      else
        identifier = configured
      end
      unless identifier.is_a?(String) && identifier.length <= 255 && PATTERN.match(identifier)
        raise "Invalid ios bundleId in #{profile}."
      end
      result[profile] = identifier
    end
    raise 'App and Explorer must have different ios bundleId values unless sharedNativeIdentity is explicitly enabled.' if result['app'] == result['explorer'] && !shared
    result
  end

  def self.config(result)
    "#{HEADER}\nMIZAR_IOS_APP_BUNDLE_ID = #{result.fetch('app')}\nMIZAR_IOS_EXPLORER_BUNDLE_ID = #{result.fetch('explorer')}\n"
  end

  # Machine-local overrides do not belong in the checked-in identity config.
  # Keep this guard independent of Node so direct Xcode builds also check them.
  def self.local_identities(host, base)
    path = File.expand_path('../../.mizar.native.local.json', host)
    return base unless File.exist?(path) || File.symlink?(path)
    info = File.lstat(path)
    raise 'Invalid native local configuration file.' unless info.file? && info.nlink == 1 && info.size <= 65_536
    local = JSON.parse(File.read(path))
    raise 'Invalid native local configuration.' unless local.is_a?(Hash) && (local.keys - %w[schema profiles]).empty? && local['schema'] == 1
    profiles = local['profiles']
    raise 'Invalid native local profiles.' unless profiles.is_a?(Hash) && (profiles.keys - %w[app explorer]).empty?
    result = base.dup
    profiles.each do |profile, platforms|
      raise 'Invalid native local platforms.' unless platforms.is_a?(Hash) && (platforms.keys - %w[ios harmony]).empty?
      platforms.each do |platform, entry|
        raise 'Invalid native local platform configuration.' unless entry.is_a?(Hash) && (entry.keys - %w[bundleId signing]).empty?
        if entry.key?('bundleId')
          identifier = entry['bundleId']
          pattern = platform == 'ios' ? PATTERN : /\A[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+\z/
          raise 'Invalid native local Bundle Identifier.' unless identifier.is_a?(String) && identifier.length <= 255 && pattern.match(identifier)
          result[profile] = identifier if platform == 'ios'
        end
        next unless entry.key?('signing')
        signing = entry['signing']
        if platform == 'ios' && signing.is_a?(Hash) && !signing.key?('sourceProject')
          raise 'Invalid direct iOS signing configuration.' unless signing.keys.sort == %w[teamId debug release].sort && /\A[A-Za-z0-9]{10}\z/.match(signing['teamId'].to_s)
          %w[debug release].each do |name|
            entry = signing[name]
            raise 'Invalid direct iOS signing configuration.' unless entry.is_a?(Hash) && entry.keys.sort == %w[identity provisioningProfilePath].sort
            entry.each do |key, value|
              raise 'Invalid direct iOS signing reference.' unless value.is_a?(String) && !value.empty? && !/[\u0000-\u001f\u007f-\u009f]/.match(value)
              raise 'iOS signing profile paths must be absolute.' if key == 'provisioningProfilePath' && !value.start_with?('/')
            end
          end
          next
        elsif platform == 'harmony' && signing.is_a?(Hash) && signing.key?('material')
          fields = %w[storeFile certpath profile keyAlias signAlg keyPassword storePassword]
          material = signing['material']
          raise 'Invalid direct Harmony signing configuration.' unless signing.keys == ['material'] && material.is_a?(Hash) && material.keys.sort == fields.sort
          material.each do |key, value|
            raise 'Invalid direct Harmony signing material.' unless value.is_a?(String) && !value.empty? && value.length <= 16_384 && !/[\u0000-\u001f\u007f-\u009f]/.match(value)
            raise 'Harmony signing paths must be absolute.' if %w[storeFile certpath profile].include?(key) && !value.start_with?('/')
          end
          raise 'Unsupported Harmony signing algorithm.' unless material['signAlg'] == 'SHA256withECDSA'
          next
        end
        expected = platform == 'ios' ? %w[sourceProject] : %w[buildProfilePath signingConfigName localEnvPath]
        raise 'Invalid native local signing reference.' unless signing.is_a?(Hash) && signing.keys.sort == expected.sort
        signing.each do |key, value|
          raise 'Invalid native local signing reference.' unless value.is_a?(String) && !value.empty? && !/[\u0000-\u001f\u007f-\u009f]/.match(value)
          raise 'Native local signing paths must be absolute.' unless key == 'signingConfigName' || value.start_with?('/')
        end
      end
    end
    raise 'App and Explorer must have different ios bundleId values unless sharedNativeIdentity is explicitly enabled.' if result['app'] == result['explorer'] && !shared_identity?(host)
    result
  rescue JSON::ParserError
    raise 'Invalid JSON in native local configuration.'
  end

  def self.ensure_generated!(host)
    result = identities(host)
    path = File.join(host, 'MizarIdentity.xcconfig')
    info = File.lstat(path)
    unless info.file? && info.nlink == 1 && File.read(path) == config(result)
      raise 'iOS identity configuration is stale or not an ordinary generated file.'
    end
    result
  end

  def self.validate!(host, environment)
    result = local_identities(host, ensure_generated!(host))
    profile = CONFIGURATIONS[environment['CONFIGURATION']]
    raise 'Unknown iOS product configuration.' unless profile
    raise 'Selected iOS product profile does not match its configuration.' unless environment['MIZAR_PRODUCT_PROFILE'] == profile
    unless environment['PRODUCT_BUNDLE_IDENTIFIER'] == result.fetch(profile)
      raise 'Resolved iOS Bundle Identifier does not match workspace/local configuration.'
    end
    true
  end
end

if $PROGRAM_NAME == __FILE__
  begin
    MizarIOSIdentity.validate!(File.expand_path(ENV.fetch('SRCROOT', __dir__)), ENV)
    puts '[Mizar] iOS product identity matches mizar.workspace.json.'
  rescue StandardError => error
    warn "error: #{error.message} Run pnpm prepare:native-identities from the framework root, then build again. No build settings were modified."
    exit 1
  end
end
