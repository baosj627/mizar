import JSON5 from 'json5';
import { validateAppLauncherConfig, appLauncherPlatformTable, verifyAppLauncherDeclarations, appLauncherRequirements, AppLauncherConfigError } from '../packages/core/app-launcher-config.mjs';
const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
const androidNamespace='http://schemas.android.com/apk/res/android',toolsNamespace='http://schemas.android.com/tools';
function fail(message){throw new AppLauncherConfigError('INVALID_NATIVE_DECLARATION',message);}
function bounded(source,label){if(typeof source!=='string'||source.length<1||new TextEncoder().encode(source).length>524288)fail(`Invalid ${label} source`);return source;}
function entities(value){return value.replace(/&([^;]*);/g,(_all,name)=>{const known={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};if(own(known,name))return known[name];let code;if(/^#x[0-9a-f]+$/i.test(name))code=parseInt(name.slice(2),16);else if(/^#[0-9]+$/.test(name))code=Number(name.slice(1));else fail('External/unknown XML entities are not app-launcher declarations');if(!Number.isSafeInteger(code)||code<1||code>0x10ffff||code>=0xd800&&code<=0xdfff)fail('Invalid XML character entity');return String.fromCodePoint(code);});}
/** Small strict local XML reader, not a browser DOM or an external DTD loader.
 * Namespace-aware attributes, comments/CDATA and quoted > are handled so text
 * which merely resembles a query declaration cannot prove OS visibility.
 */
function xml(source,label){
  const text=bounded(source,label),stack=[],roots=[];let index=0,nodes=0;
  while(index<text.length){
    if(text[index]!=='<'){const end=text.indexOf('<',index),next=end<0?text.length:end,content=entities(text.slice(index,next));if(stack.length)stack[stack.length-1].text+=content;else if(content.trim())fail('Unexpected XML root text');index=next;continue;}
    if(text.startsWith('<!--',index)){const end=text.indexOf('-->',index+4);if(end<0||text.slice(index+4,end).includes('--'))fail('Malformed XML comment');index=end+3;continue;}
    if(text.startsWith('<![CDATA[',index)){const end=text.indexOf(']]>',index+9);if(end<0||!stack.length)fail('Malformed XML CDATA');stack[stack.length-1].text+=text.slice(index+9,end);index=end+3;continue;}
    if(text.startsWith('<?',index)){const end=text.indexOf('?>',index+2);if(end<0)fail('Malformed XML instruction');index=end+2;continue;}
    if(text.startsWith('<!DOCTYPE',index)){const end=text.indexOf('>',index+9),body=text.slice(index,end+1);if(end<0||stack.length||roots.length||!/^[<]!DOCTYPE\s+plist\s+PUBLIC\s+(["'])-\/\/Apple\/\/DTD PLIST 1\.0\/\/EN\1\s+(["'])https?:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd\2\s*>$/.test(body))fail('Only the standard, non-fetched Apple plist DTD is supported');index=end+1;continue;}
    if(text.startsWith('<!',index))fail('Unsupported XML declaration');
    let end=index+1,quote='';for(;end<text.length;end++){const char=text[end];if(quote){if(char===quote)quote='';}else if(char==='"'||char==="'")quote=char;else if(char==='>')break;}if(end>=text.length||quote)fail('Malformed XML tag');
    let body=text.slice(index+1,end).trim();index=end+1;if(body.startsWith('/')){const name=body.slice(1).trim();if(!/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(name)||!stack.length||stack.pop().name!==name)fail('Mismatched XML close tag');continue;}
    const closed=body.endsWith('/');if(closed)body=body.slice(0,-1).trim();const match=/^([A-Za-z_][A-Za-z0-9_.:-]*)([\s\S]*)$/.exec(body);if(!match)fail('Invalid XML element');const attributes=Object.create(null);let rest=match[2];
    while(rest.trim()){const attr=/^\s+([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*(["'])([\s\S]*?)\2/.exec(rest);if(!attr||own(attributes,attr[1])||attr[3].includes('<'))fail('Invalid XML attribute');attributes[attr[1]]=entities(attr[3]);rest=rest.slice(attr[0].length);}
    const namespace=Object.assign(Object.create(null),stack.length?stack[stack.length-1].namespace:null);for(const [name,value]of Object.entries(attributes)){if(name==='xmlns')namespace['']=value;else if(name.startsWith('xmlns:'))namespace[name.slice(6)]=value;}
    // Native manifest/plist element names are unqualified; an unrelated default
    // namespace must not turn a lookalike <queries>/<key> into a declaration.
    if(namespace[''])fail('Native declaration element namespace must be empty');
    const node={name:match[1],attributes,namespace,children:[],text:''};if(++nodes>8192||stack.length>32)fail('Native XML declaration exceeds structural bound');if(stack.length)stack[stack.length-1].children.push(node);else roots.push(node);if(!closed)stack.push(node);
  }if(stack.length||roots.length!==1)fail('Native XML requires one complete root');return roots[0];
}
function attribute(node,namespace,name){for(const [key,value]of Object.entries(node.attributes)){const split=key.indexOf(':');if(split>0&&key.slice(split+1)===name&&node.namespace[key.slice(0,split)]===namespace)return value;}return undefined;}
// Shared read-only metadata reader; no external entity fetch or source mutation.
export { xml as parseNativeDeclarationXML, attribute as nativeDeclarationAttribute };
function removed(node){return ['remove','removeAll'].includes(attribute(node,toolsNamespace,'node'));}
export function appLauncherSourceDeclarations({androidManifest,iosPlist,harmonyModule,iosMaxSchemes=25}){
  const manifest=xml(androidManifest,'Android manifest');if(manifest.name!=='manifest')fail('Expected Android manifest root');const packages=[];let queryAllPackages=false;
  for(const node of manifest.children){if(['uses-permission','uses-permission-sdk-23'].includes(node.name)&&!removed(node)&&attribute(node,androidNamespace,'name')==='android.permission.QUERY_ALL_PACKAGES')queryAllPackages=true;
    if(node.name==='queries'&&!removed(node))for(const child of node.children)if(child.name==='package'&&!removed(child)){const name=attribute(child,androidNamespace,'name');if(typeof name!=='string')fail('Package visibility requires its real Android namespace');packages.push(name);}}
  const plist=xml(iosPlist,'iOS plist');if(plist.name!=='plist'||plist.children.length!==1||plist.children[0].name!=='dict')fail('Expected iOS root plist dictionary');const values=plist.children[0].children;let schemes=[];let seen=false;
  if(values.length%2)fail('Invalid iOS plist dictionary pairs');for(let index=0;index<values.length;index+=2){const key=values[index],value=values[index+1];if(key.name!=='key'||key.children.length)fail('Invalid iOS plist dictionary key');if(key.text==='LSApplicationQueriesSchemes'){if(seen||value.name!=='array'||value.children.some(child=>child.name!=='string'||child.children.length))fail('Expected one actual LSApplicationQueriesSchemes string array');seen=true;schemes=value.children.map(child=>child.text);}}
  let harmony;try{harmony=JSON5.parse(bounded(harmonyModule,'Harmony module'));}catch(error){if(error instanceof AppLauncherConfigError)throw error;fail('Invalid Harmony module.json5');}if(!harmony||typeof harmony!=='object'||Array.isArray(harmony)||!harmony.module||typeof harmony.module!=='object'||Array.isArray(harmony.module))fail('Expected Harmony module object');
  return {android:{packages,queryAllPackages},ios:{schemes,maxSchemes:iosMaxSchemes},harmony:{schemes:harmony.module.querySchemes??[]}};
}
/** Called before any host staging mutation. It only proves literal declarations
 * in checked-in native metadata; packaging still needs its own compiled audit.
 */
export function prepareAppLauncherTables(input,sources){
  const config=validateAppLauncherConfig(input),declarations=appLauncherSourceDeclarations(sources);verifyAppLauncherDeclarations(config,declarations);const requirements=appLauncherRequirements(config),output=Object.create(null);
  for(const platform of ['android','ios','harmony']){const table=appLauncherPlatformTable(config,platform);const value=platform==='android'?{...table,queryPackages:requirements.androidPackages}:table;const json=JSON.stringify(value);if(new TextEncoder().encode(json).length>65536)fail('Packaged app-launcher table exceeds 64 KiB');output[platform]=json;}return Object.freeze(output);
}
