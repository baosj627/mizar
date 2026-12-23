# Mizar's narrow Android profile evaluates the official pinned Lynx DEPS.
# Apache-2.0 upstream definitions remain authoritative for URLs and revisions.
import os
original = os.path.join(root_dir, 'dependencies', 'DEPS')
exec(compile(open(original, encoding='utf-8').read(), original, 'exec'))
required = {
    'build', 'buildtools/gn', 'buildtools/ninja', 'third_party/gyp',
    'third_party/modp_b64', 'third_party/zlib', 'third_party/quickjs/src',
    'third_party/perfetto', 'third_party/xhook', 'third_party/debug_router/src',
    'third_party/httplib', 'third_party/boringssl/src',
    'third_party/v8/11.1.277/include', './tools_shared',
    'gen_feature_count', 'gen_error_code', 'gen_lynx_perfromance_entry',
    'change_executable_permission',
}
deps = {key: value for key, value in deps.items() if key in required}
