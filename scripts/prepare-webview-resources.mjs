import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parse} from '@vue/compiler-dom';
import {snapshotWebViewConfiguration} from '../packages/core/src/webview-context-validation.mjs';
import {snapshotEditorCompiledConfiguration} from '../packages/core/src/editor-resources.mjs';
export const PACKAGED_WEBVIEW_CSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
/** Generated resources only. Never deletes directories, reads external business
 * projects, or makes the supplied runtime wire into an authorization manifest. */
export async function prepareWebViewResources({sourceDir,outputDir,configuration,compiledEditor=false}){
  const source=await fs.realpath(sourceDir),output=path.resolve(outputDir),config=compiledEditor?snapshotEditorCompiledConfiguration(configuration):snapshotWebViewConfiguration(configuration);
  if(output===source||source.startsWith(output+path.sep)||output.startsWith(source+path.sep))throw Error('Separate generated output directory required');
  const resources=new Set(config.targets.flatMap(target=>target.resources)),prepared=new Map(),digests={};let total=0;
  for(const relative of resources){const file=path.join(source,relative),stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2097152)throw Error('Bounded ordinary packaged resource required');const real=await fs.realpath(file);if(!real.startsWith(source+path.sep))throw Error('Packaged resource must remain in its source root');let bytes=await fs.readFile(real);
    if(relative==='channel.js'){const fixed=await fs.readFile(new URL('../toolchains/webview/channel.js',import.meta.url));if(!bytes.equals(fixed))throw Error('The packaged channel must be the framework fixed source');}
    if(relative.endsWith('.html')){let html=bytes.toString('utf8');if(Buffer.from(html).length!==bytes.length||!Buffer.from(html).equals(bytes))throw Error('HTML must be valid UTF8');const ast=parse(html,{comments:true,parseMode:'html'}),roots=ast.children.filter(node=>node.type===1&&node.tag.toLowerCase()==='html');if(roots.length!==1)throw Error('One ordinary HTML document required');const heads=roots[0].children.filter(node=>node.type===1&&node.tag.toLowerCase()==='head');if(heads.length!==1)throw Error('One real document head required');const head=heads[0],attributesEnd=Math.max(head.loc.start.offset+5,...head.props.map(prop=>prop.loc.end.offset)),end=html.indexOf('>',attributesEnd);if(end<0)throw Error('Ordinary HTML head required');html=html.slice(0,end+1)+'\n<meta http-equiv="Content-Security-Policy" content="'+PACKAGED_WEBVIEW_CSP+'">'+html.slice(end+1);bytes=Buffer.from(html);}
    if(bytes.length>2097152||(total+=bytes.length)>16777216)throw Error('Packaged resource quota exceeded');prepared.set(relative,bytes);digests[relative]=createHash('sha256').update(bytes).digest('hex');
  }
  const manifest={version:1,targets:config.targets,digests},manifestBytes=JSON.stringify(manifest);if(Buffer.byteLength(manifestBytes)>65536)throw Error('Packaged manifest quota exceeded');
  // Check all inputs before any write; do not follow pre-existing output symlinks.
  await fs.mkdir(output,{recursive:true});const outputReal=await fs.realpath(output);if(outputReal!==output)throw Error('Generated output must not be a symlink');
  for(const [relative,bytes] of prepared){const file=path.join(output,relative),parts=relative.split('/');let folder=output;for(const segment of parts.slice(0,-1)){folder=path.join(folder,segment);try{const stat=await fs.lstat(folder);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('Unsafe generated resource directory');}catch(error){if(error.code!=='ENOENT')throw error;await fs.mkdir(folder);}}try{if((await fs.lstat(file)).isSymbolicLink())throw Error('Unsafe generated resource file');}catch(error){if(error.code!=='ENOENT')throw error;}await fs.writeFile(file,bytes);}
  const file=path.join(output,'manifest.json');try{if((await fs.lstat(file)).isSymbolicLink())throw Error('Unsafe generated manifest');}catch(error){if(error.code!=='ENOENT')throw error;}await fs.writeFile(file,manifestBytes);return manifest;
}
