import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';
import {inspectElf,compareElf,sha256,inspectAndroidProviderSet,stripElfForDistribution} from './lynx-elf-audit.mjs';
import {auditTrackedSource} from './lynx-source-audit.mjs';
import crypto from 'node:crypto';
const root=fileURLToPath(new URL('../../../',import.meta.url)),cache=path.join(root,'.cache/upstream/android/lynx-4.3.0'),source=path.join(cache,'source');
const tag='4.3.0',commit='d2e1ad34870e694e823666276824ead235e904bf';
const sourceArchiveSha256='30057d642a5fbf659efb3e38bd5e036a43d1603e4662565bbc3604161ddb66df';
// The published 4.3.0 native baseline identifies r21b. Keep its compiler runtime
// and Maven release profile. See the audited linker and layout hook patches below.
const sdk=process.env.MIZAR_ANDROID_SDK||path.join(os.homedir(),'Library/Android/sdk'),ndk=process.env.MIZAR_ANDROID_NDK||path.join(sdk,'ndk/21.1.6352462');
const cmake=path.join(sdk,'cmake/3.22.1/bin/cmake'),ninja=path.join(sdk,'cmake/3.22.1/bin/ninja'),readelf=path.join(ndk,'toolchains/llvm/prebuilt/darwin-x86_64/bin/llvm-readelf');
const python=path.join(cache,'python/bin/python3'),hab=path.join(cache,'hab.pex'),gn=path.join(source,'buildtools/gn/gn');
const habitatSha256='863a8ec58b7eed76b41ef2200a84b9e7ca020bb35b2293147cc659dcbd6b0c9c';
const gnDarwinArm64Sha256='ea52bebc86400a5ddcf30962ce330383fb056ec6f78da4ae2a247d23d35da263';
const toolDirectory=path.join(ndk,'toolchains/llvm/prebuilt/darwin-x86_64/bin');
const env={...process.env,PATH:path.dirname(python)+path.delimiter+toolDirectory+path.delimiter+process.env.PATH,PEX_ROOT:path.join(cache,'pex-cache'),ANDROID_SDK:sdk,ANDROID_NDK:ndk};
const run=(command,args,cwd=source,options={})=>execFileSync(command,args,{cwd,env,stdio:'inherit',...options});
fs.mkdirSync(cache,{recursive:true});if(!fs.existsSync(source))run('git',['clone','--depth','1','--branch',tag,'https://github.com/lynx-family/lynx.git',source],root);
if(execFileSync('git',['rev-parse','HEAD'],{cwd:source,encoding:'utf8'}).trim()!==commit)throw new Error('Unexpected Lynx source commit');
const archive=path.join(cache,'source-official.tar.gz');if(!fs.existsSync(archive))run('curl',['-fsSL','https://codeload.github.com/lynx-family/lynx/tar.gz/'+commit,'-o',archive],root);if(sha256(archive)!==sourceArchiveSha256)throw new Error('Lynx official source archive SHA mismatch');
const patches=['lynx-strict-relro.patch','lynx-deps-profile.patch','lynx-preserve-v8-needed.patch','lynx-layout-ready-owner.patch'].map(name=>fileURLToPath(new URL('./'+name,import.meta.url)));
for(const patch of patches){try{execFileSync('git',['apply','--reverse','--check',patch],{cwd:source,stdio:'pipe'});}catch{run('git',['apply','--check',patch]);run('git',['apply',patch]);}}
fs.copyFileSync(fileURLToPath(new URL('./lynx-dependencies.py',import.meta.url)),path.join(source,'dependencies/DEPS.mizar-android'));
if(!fs.existsSync(python)){run('/usr/bin/python3',['-m','venv',path.join(cache,'python')],root);run(path.join(cache,'python/bin/pip'),['install','PyYAML==6.0.3'],root);}
if(!fs.existsSync(hab))run('curl',['-fsSL','https://github.com/lynx-family/habitat/releases/download/0.3.150/hab.pex','-o',hab],root);
if(sha256(hab)!==habitatSha256)throw new Error('Official Habitat 0.3.150 artifact SHA mismatch');
if(process.argv.includes('--sync')||!fs.existsSync(gn))run(python,[hab,'sync','--target','mizar-android','--target-only','--cache-dir',path.join(cache,'habitat-cache'),'.']);
if(process.platform==='darwin'&&process.arch==='arm64'&&sha256(gn)!==gnDarwinArm64Sha256)throw new Error('Official pinned Darwin arm64 GN artifact SHA mismatch');
const weakPackage=path.join(source,'third_party/weak-node-api/node_modules/@lynx-js/weak-node-api');
if(!fs.existsSync(weakPackage)){const file=path.join(cache,'weak-node-api-0.0.9.tgz');run('curl',['-fsSL','https://registry.npmjs.org/@lynx-js/weak-node-api/-/weak-node-api-0.0.9.tgz','-o',file],root);fs.mkdirSync(weakPackage,{recursive:true});run('tar',['-xzf',file,'--strip-components=1','-C',weakPackage],root);}
const weakArchive=path.join(cache,'weak-node-api-0.0.9.tgz'),weakIntegrity='sha512-s+UR4gBGxLKk/S1f7C8nEow/oxfgQ6pJQBR8fM4XOFYaecIHlgIj7/XujQw6f4wtk21VSP4BxrRWeomYjiEoJQ==';if(!fs.existsSync(weakArchive)||'sha512-'+crypto.createHash('sha512').update(fs.readFileSync(weakArchive)).digest('base64')!==weakIntegrity)throw new Error('Official weak-node-api lockfile integrity mismatch');
const gradleCache=path.join(os.homedir(),'.gradle/caches/modules-2/files-2.1/org.lynxsdk.lynx');
function aar(name,version=tag){const dir=path.join(gradleCache,name,version);for(const hash of fs.readdirSync(dir)){const file=path.join(dir,hash,name+'-'+version+'.aar');if(fs.existsSync(file))return file;}throw new Error('Pinned original AAR is not resolved: '+name+':'+version);}
const originalAars={};for(const name of['lynx','lynx-base','lynx-gfx','lynx-trace','service-api']){const file=aar(name),dir=path.join(cache,'original',name);fs.mkdirSync(dir,{recursive:true});run('unzip',['-q','-o',file,'jni/*','-d',dir],root);originalAars[name]={file,sha256:sha256(file)};}
for(const[name,version,folder]of[['primjs','4.3.0','primjs'],['v8so','11.1.277.4','v8so']]){const dir=path.join(source,'platform/android/lynx_android/build/jniLibs',folder);fs.mkdirSync(dir,{recursive:true});const file=aar(name,version);run('unzip',['-q','-o',file,'jni/*','-d',dir],root);originalAars[name]={file,sha256:sha256(file)};}
const modules=[['base','base/platform/android'],['trace','base/trace/android'],['gfx','gfx/platform/android'],['service','platform/android/service_api'],['main','platform/android/lynx_android']];
const auditOnly=process.argv.includes('--audit-only'),sourceAudits=[],buildConfigurations=[];
function generateWithContentRestat(generate){
 // Official CSS generators rewrite byte-identical headers. Apply normal build
 // restat semantics only when full SHA is unchanged; never alter source bytes.
 const files=execFileSync('git',['ls-files','-z'],{cwd:source,encoding:'utf8'}).split('\0').filter(name=>/^(core|base|gfx|starlight)\/.+\.(h|cc|cpp|inc)$/.test(name));
 const before=files.map(name=>{const file=path.join(source,name),stat=fs.statSync(file);return{file,mtime:stat.mtimeMs,atime:stat.atimeMs,sha256:sha256(file)};});
 generate();
 for(const item of before){const stat=fs.statSync(item.file);if(stat.mtimeMs!==item.mtime&&sha256(item.file)===item.sha256)fs.utimesSync(item.file,item.atime/1000,item.mtime/1000);}
}
const results=[];for(const[abi,cpu]of[['arm64-v8a','arm64'],['x86_64','x64']]){
 const args='target_os="android" target_cpu="'+cpu+'" is_debug=false use_ndk_cxx=true android_full_debug=true build_lepus_compile=false enable_16kb_align=true enable_packrel=false enable_lto=true enable_napi_binding=true enable_primjs_prebuilt_lib=true compiler_optimization_level="O3" enable_trace="none" lynx_in_debug=false disable_list_platform_implementation=true build_version="4.3.0"';
 buildConfigurations.push({abi,gnArgs:args});
 if(!auditOnly)generateWithContentRestat(()=>run(gn,['gen','out/mizar-strict/'+abi,'--args='+args,'--ide=json','--json-ide-script=//build/util/gn_to_cmake_script.py']));
 sourceAudits.push({abi,trackedChanges:auditTrackedSource(source,'lynx',path.join(sdk,'ndk/25.0.8775105/toolchains/llvm/prebuilt/darwin-x86_64/bin/clang'))});
 const output=path.join(cache,'binaries',abi);fs.mkdirSync(output,{recursive:true});
 if(!auditOnly)for(const[name,module]of modules){const build=path.join(cache,'build-r21b',abi,name);run(cmake,['-S',path.join(source,module),'-B',build,'-G','Ninja','-DCMAKE_MAKE_PROGRAM='+ninja,'-DCMAKE_TOOLCHAIN_FILE='+path.join(ndk,'build/cmake/android.toolchain.cmake'),'-DANDROID_ABI='+abi,'-DANDROID_PLATFORM=android-22','-DANDROID_STL=c++_static','-DCMAKE_BUILD_TYPE=Release','-DFLAVOR_NAME=','-DBUILD_TYPE=','-DCMAKE_LIBRARY_OUTPUT_DIRECTORY='+output]);run(cmake,['--build',build,'--parallel','4']);}
 const stripping=new Map();for(const name of fs.readdirSync(output).filter(name=>name.endsWith('.so')))stripping.set(name,stripElfForDistribution(path.join(output,name),path.join(cache,'symbols',abi),path.join(toolDirectory,'llvm-strip'),readelf));
 const providerFiles=fs.readdirSync(output).filter(name=>name.endsWith('.so')).map(name=>path.join(output,name));
 for(const folder of['primjs','v8so']){const directory=path.join(source,'platform/android/lynx_android/build/jniLibs',folder,'jni',abi);providerFiles.push(...fs.readdirSync(directory).filter(name=>name.endsWith('.so')).map(name=>path.join(directory,name)));}
 const providerSet=inspectAndroidProviderSet(providerFiles,readelf,{ndk,abi,minSdk:23,description:'Recompiled fixed Lynx4.3.0 six-library family, retained original PrimJS4.3.0 and optional V8 SDK providers, plus fixed r21b API23 system stubs; optional V8 remains outside packaged runtime activation acceptance'});
 for(const[name,module]of[['liblynxbase.so','lynx-base'],['liblynxtrace.so','lynx-trace'],['liblynxgfx.so','lynx-gfx'],['liblynx_service_api.so','service-api'],['liblynx.so','lynx'],['liblynx_v8_bridge.so','lynx']]){
  const original=inspectElf(path.join(cache,'original',module,'jni',abi,name),readelf),compiled=inspectElf(path.join(output,name),readelf);results.push({abi,name,module,stripping:stripping.get(name),original,compiled,comparison:compareElf(original,compiled,providerSet)});
 }
}
const report={tag,commit,sourceURL:'https://github.com/lynx-family/lynx',sourceArchiveSha256,sourceAudits,buildConfigurations,sourceCompileExecuted:!auditOnly,tools:{habitat:{version:'0.3.150',sha256:habitatSha256},gn:{revision:'cc28efe6',sha256:sha256(gn)},cmake:{file:cmake,sha256:sha256(cmake)},ninja:{file:ninja,sha256:sha256(ninja)}},weakIntegrity,patches:patches.map(file=>({file:path.basename(file),sha256:sha256(file)})),originalAars,ndk:fs.readFileSync(path.join(ndk,'source.properties'),'utf8'),cmake,ninja,legacy32Unchanged:true,originalJavaUnchanged:true,actualProductBuild:false,results,passed:results.every(x=>x.comparison.compatible)};
fs.writeFileSync(path.join(cache,'build-report.json'),JSON.stringify(report,null,2)+'\n');console.log('[Lynx] report',path.join(cache,'build-report.json'),'passed',report.passed);if(!report.passed)process.exitCode=1;
