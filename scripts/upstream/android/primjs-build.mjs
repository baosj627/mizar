import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';
import {inspectElf,compareElf,sha256,inspectAndroidProviderSet,stripElfForDistribution} from './lynx-elf-audit.mjs';
import {auditTrackedSource} from './lynx-source-audit.mjs';
const root=fileURLToPath(new URL('../../../',import.meta.url)),cache=path.join(root,'.cache/upstream/android/primjs-4.3.0'),source=path.join(cache,'source');
const tag='4.3.0',commit='2dfe901006e82f8aa2288f5dd49e10982faf93f7';
const sourceArchiveSha256='e4de2a296d23b1a58ecf8efdfdf06395f25779d0e24b86051ee060484ba18ca7';
const sdk=process.env.MIZAR_ANDROID_SDK||path.join(os.homedir(),'Library/Android/sdk');
const ndk=process.env.MIZAR_ANDROID_NDK||path.join(sdk,'ndk/25.0.8775105'),cmake=path.join(sdk,'cmake/3.22.1/bin/cmake'),ninja=path.join(sdk,'cmake/3.22.1/bin/ninja'),readelf=path.join(ndk,'toolchains/llvm/prebuilt/darwin-x86_64/bin/llvm-readelf');
const patch=fileURLToPath(new URL('./primjs-strict-relro.patch',import.meta.url));
const run=(command,args,cwd=source,options={})=>execFileSync(command,args,{cwd,stdio:'inherit',...options});
fs.mkdirSync(cache,{recursive:true});if(!fs.existsSync(source))run('git',['clone','--depth','1','--branch',tag,'https://github.com/lynx-family/primjs.git',source],root);
if(execFileSync('git',['rev-parse','HEAD'],{cwd:source,encoding:'utf8'}).trim()!==commit)throw new Error('Unexpected PrimJS source commit');
const archive=path.join(cache,'source-official.tar.gz');if(!fs.existsSync(archive))run('curl',['-fsSL','https://codeload.github.com/lynx-family/primjs/tar.gz/'+commit,'-o',archive],root);if(sha256(archive)!==sourceArchiveSha256)throw new Error('PrimJS official source archive SHA mismatch');
try{execFileSync('git',['apply','--reverse','--check',patch],{cwd:source,stdio:'pipe'});}catch{run('git',['apply','--check',patch]);run('git',['apply',patch]);}
const gradleCache=path.join(os.homedir(),'.gradle/caches/modules-2/files-2.1/org.lynxsdk.lynx');
function aar(name){const directory=path.join(gradleCache,name,tag);const hashes=fs.readdirSync(directory);for(const hash of hashes){const file=path.join(directory,hash,name+'-'+tag+'.aar');if(fs.existsSync(file))return file;}throw new Error('Resolve the original pinned AAR before source build: '+name);}
const primjs=aar('primjs'),wasm=aar('primjsWasm');
for(const [name,file]of[['original',primjs],['original-wasm',wasm]]){const dir=path.join(cache,name);fs.mkdirSync(dir,{recursive:true});run('unzip',['-q','-o',file,'jni/*','-d',dir],root);}
const sourceAudit=auditTrackedSource(source,'primjs');
const results=[];for(const abi of['arm64-v8a','x86_64']){
 const inputs=path.join(source,'Android/PrimjsWasm/libs',abi),build=path.join(cache,'build',abi);fs.mkdirSync(inputs,{recursive:true});fs.copyFileSync(path.join(cache,'original/jni',abi,'libquick.so'),path.join(inputs,'libquick.so'));
 const options=['-S',path.join(source,'Android/PrimjsWasm'),'-B',build,'-G','Ninja','-DCMAKE_MAKE_PROGRAM='+ninja,'-DCMAKE_TOOLCHAIN_FILE='+path.join(ndk,'build/cmake/android.toolchain.cmake'),'-DANDROID_ABI='+abi,'-DANDROID_PLATFORM=android-21','-DANDROID_STL=c++_static','-DCMAKE_BUILD_TYPE=Release','-DENABLE_BUILD_AAR=TRUE','-DENABLE_LEPUSNG=TRUE','-DENABLE_CODECACHE=TRUE','-DENABLE_QUICKJS_DEBUGGER=TRUE','-DENABLE_PRIMJS_SNAPSHOT=TRUE','-DENABLE_COMPATIBLE_MM=TRUE','-DDISABLE_NANBOX=FALSE'];
 run(cmake,options);run(cmake,['--build',build,'--target','wasm','--parallel','4']);
 const stripping=stripElfForDistribution(path.join(build,'libwasm.so'),path.join(cache,'symbols',abi),path.join(ndk,'toolchains/llvm/prebuilt/darwin-x86_64/bin/llvm-strip'),readelf);
 const original=inspectElf(path.join(cache,'original-wasm/jni',abi,'libwasm.so'),readelf),compiled=inspectElf(path.join(build,'libwasm.so'),readelf);
 const providerFiles=[path.join(build,'libwasm.so'),...fs.readdirSync(path.join(cache,'original/jni',abi)).filter(name=>name.endsWith('.so')).map(name=>path.join(cache,'original/jni',abi,name))];
 const providerSet=inspectAndroidProviderSet(providerFiles,readelf,{ndk:path.join(sdk,'ndk/21.1.6352462'),abi,minSdk:23,description:'Recompiled PrimJS 4.3.0 WASM plus retained actual PrimJS 4.3.0 JNI providers and original r21b API23 system stubs'});
 const comparison=compareElf(original,compiled,providerSet);
 results.push({abi,stripping,original,compiled,comparison});
}
const report={tag,commit,sourceURL:'https://github.com/lynx-family/primjs',sourceArchiveSha256,sourceAudit,sourceCompileExecuted:true,patchSha256:sha256(patch),originalAars:{primjs:{file:primjs,sha256:sha256(primjs)},wasm:{file:wasm,sha256:sha256(wasm)}},ndk:fs.readFileSync(path.join(ndk,'source.properties'),'utf8'),cmake,ninja,originalJavaAndOtherNativeLibrariesUnchanged:true,actualProductBuild:false,results,passed:results.every(value=>value.comparison.compatible)};
fs.writeFileSync(path.join(cache,'build-report.json'),JSON.stringify(report,null,2)+'\n');console.log('[PrimJS] report',path.join(cache,'build-report.json'),'passed',report.passed);if(!report.passed)process.exitCode=1;
