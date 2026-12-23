/** Build-time app-launcher contract. This file never queries installed apps or
 * accepts a runtime package/scheme/Want. Native helpers consume only the same
 * validated, packaged target table; a hot-updated JS table is not authority.
 */
const platforms = Object.freeze(['android', 'ios', 'harmony']);
const own = (value,key) => Object.prototype.hasOwnProperty.call(value,key);
const keyPattern = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const packagePattern = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
const abilityPattern = /^[A-Za-z][A-Za-z0-9_.]{0,126}$/;
const schemePattern = /^[a-z][a-z0-9+.-]{0,63}$/;
const reservedSchemes = new Set(['http','https','file','content','intent','data','javascript','about','blob','tel','telprompt','sms','smsto','mms','mmsto','mailto','facetime','facetime-audio','app-settings','prefs','app-prefs']);
export class AppLauncherConfigError extends TypeError {
  constructor(code, message) { super(message); this.name = 'AppLauncherConfigError'; this.code = code; }
}
function invalid(message) { throw new AppLauncherConfigError('INVALID_CONFIG', message); }
function record(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value))) invalid(`Invalid ${label} object`);
  for (const name of Reflect.ownKeys(value)) {
    if (typeof name !== 'string' || !allowed.includes(name) || !own(Object.getOwnPropertyDescriptor(value,name),'value')) invalid(`Unknown or non-data ${label} field`);
  }
  return value;
}
function text(value, maximum, label) {
  if (typeof value !== 'string' || !value.length || value.length > maximum) invalid(`Invalid ${label}`);
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) { const next = value.charCodeAt(++index); if (!(next >= 0xdc00 && next <= 0xdfff)) invalid(`Invalid ${label} Unicode`); }
    else if (unit >= 0xdc00 && unit <= 0xdfff) invalid(`Invalid ${label} Unicode`);
  }
  if (new TextEncoder().encode(value).length > maximum) invalid(`${label} exceeds its UTF-8 bound`); return value;
}
function name(value, pattern, maximum, label) { const result=text(value,maximum,label); if (!pattern.test(result)) invalid(`Invalid ${label} grammar`); return result; }
function fixedURL(value) {
  const result=text(value,2048,'fixed app URL');
  if (/[\s\p{Z}\p{Cc}\p{Cf}\\"<>^`{}|]/u.test(result) || /%(?![0-9a-f]{2})/i.test(result)) invalid('Unsafe fixed app URL');
  let decoded; try { decoded=decodeURIComponent(result); } catch { invalid('Invalid fixed app URL encoding'); }
  // Check decoded Unicode, not isolated 0x80..0x9f bytes: valid UTF-8 Chinese
  // characters also contain continuation bytes in that range.
  if (/[\p{Cc}\p{Cf}\\]/u.test(decoded)) invalid('Unsafe encoded fixed app URL');
  const match=/^([A-Za-z][A-Za-z0-9+.-]{0,63}):/.exec(result); if (!match) invalid('An absolute custom-scheme URL is required');
  const scheme=match[1].toLowerCase(); if (reservedSchemes.has(scheme)) invalid('System/browser/file schemes are not app-launcher targets');
  let parsed; try { parsed=new URL(result); } catch { invalid('Invalid fixed app URL'); }
  if (parsed.username || parsed.password) invalid('Fixed app URLs cannot contain credentials');
  // Canonicalize only the scheme; query/path bytes are developer-owned constants.
  return scheme+result.slice(match[1].length);
}
function scheme(url) { return url.slice(0,url.indexOf(':')); }
function android(value) { const source=record(value,['packageName','url'],'Android target'); if (!own(source,'packageName')) invalid('Android target requires its declared package'); const result={packageName:name(source.packageName,packagePattern,255,'Android package')}; if (own(source,'url')) result.url=fixedURL(source.url); return Object.freeze(result); }
function ios(value) { const source=record(value,['url'],'iOS target'); if (!own(source,'url')) invalid('iOS target requires a fixed URL'); return Object.freeze({url:fixedURL(source.url)}); }
function harmony(value) {
  const source=record(value,['url','bundleName','abilityName'],'Harmony target');
  if (own(source,'url')) { if (Object.keys(source).length!==1) invalid('Harmony target must choose URL or explicit Ability, not both'); return Object.freeze({url:fixedURL(source.url)}); }
  if (Object.keys(source).length!==2 || !own(source,'bundleName') || !own(source,'abilityName')) invalid('Harmony explicit target requires bundleName and abilityName');
  return Object.freeze({bundleName:name(source.bundleName,packagePattern,255,'Harmony bundle'),abilityName:name(source.abilityName,abilityPattern,127,'Harmony Ability')});
}
/** undefined means no native launcher configuration; explicit null/malformed
 * data is an error. Input is never mutated and output is deeply frozen.
 */
export function validateAppLauncherConfig(input) {
  if (input===undefined) return Object.freeze({schema:1,targets:Object.freeze([])});
  const source=record(input,['targets'],'app-launcher config'); if (!Array.isArray(source.targets) || Object.getPrototypeOf(source.targets)!==Array.prototype || source.targets.length>16) invalid('App launcher requires a targets array with at most 16 targets');
  for (const property of Reflect.ownKeys(source.targets)) if (property!=='length' && (typeof property!=='string' || !/^(?:0|[1-9][0-9]*)$/.test(property) || !own(Object.getOwnPropertyDescriptor(source.targets,property),'value'))) invalid('Targets must be a plain dense data array');
  const keys=new Set(),targets=[];
  for (const target of source.targets) {
    const item=record(target,['key',...platforms],'app target'),key=name(item.key,keyPattern,64,'target key'); if (keys.has(key)) invalid('App target keys must be unique'); keys.add(key);
    const output={key}; let count=0;
    for (const platform of platforms) if (own(item,platform)) { output[platform]=({android,ios,harmony})[platform](item[platform]); count++; }
    if (!count) invalid('An app target requires at least one native platform definition'); targets.push(Object.freeze(output));
  }
  return Object.freeze({schema:1,targets:Object.freeze(targets)});
}
function canonical(config) {
  // A packaged schema is distinct from authoring configuration and is not
  // accepted merely because it says schema:1; revalidate every target.
  record(config,['schema','targets'],'normalized app-launcher config'); if (config.schema!==1) invalid('Unsupported app-launcher schema'); return validateAppLauncherConfig({targets:config.targets});
}
/** Required OS metadata is narrow and deterministic. Explicit Harmony Ability
 * launching deliberately has no install-query permission requirement.
 */
export function appLauncherRequirements(config) {
  const value=canonical(config),packages=new Set(),iosSchemes=new Set(),harmonySchemes=new Set();
  for (const target of value.targets) { if (target.android) packages.add(target.android.packageName); if (target.ios) iosSchemes.add(scheme(target.ios.url)); if (target.harmony?.url) harmonySchemes.add(scheme(target.harmony.url)); }
  return Object.freeze({androidPackages:Object.freeze([...packages].sort()),iosSchemes:Object.freeze([...iosSchemes].sort()),harmonySchemes:Object.freeze([...harmonySchemes].sort())});
}
/** Immutable per-platform table for a signed/native package resource. Omitted
 * platform definitions stay omitted, not guessed from a different OS target.
 */
export function appLauncherPlatformTable(config, platform) {
  if (!platforms.includes(platform)) invalid('Unknown app-launcher platform'); const value=canonical(config);
  return Object.freeze({schema:1,platform,keys:Object.freeze(value.targets.map(target=>target.key)),targets:Object.freeze(value.targets.filter(target=>target[platform]).map(target=>Object.freeze({key:target.key,...target[platform]})))});
}
function declarations(value, pattern, maximum, label) { if (!Array.isArray(value) || Object.getPrototypeOf(value)!==Array.prototype) invalid(`Invalid ${label} declarations`); const output=[]; for(let index=0;index<value.length;index++){const descriptor=Object.getOwnPropertyDescriptor(value,String(index));if(!descriptor||!own(descriptor,'value'))invalid(`Invalid ${label} declaration data`);output.push(name(descriptor.value,pattern,maximum,label));}return output; }
/** Stage-time verification only: caller reads the real native manifests/plist.
 * This never adds metadata, rewrites tracked source, or returns a fake installed
 * status. A missing declaration is an actionable build failure.
 */
export function verifyAppLauncherDeclarations(config, native) {
  const requirements=appLauncherRequirements(config),source=record(native,['android','ios','harmony'],'native declaration input');
  const supplied={androidPackages:[],iosSchemes:[],harmonySchemes:[]};
  if (source.android!==undefined) { const value=record(source.android,['packages','queryAllPackages'],'Android declarations'); if (value.queryAllPackages!==undefined && typeof value.queryAllPackages!=='boolean') invalid('Invalid Android visibility marker'); if (value.queryAllPackages) throw new AppLauncherConfigError('BROAD_VISIBILITY','App launcher must not request QUERY_ALL_PACKAGES'); supplied.androidPackages=declarations(value.packages,packagePattern,255,'Android package'); }
  if (source.ios!==undefined) { const value=record(source.ios,['schemes','maxSchemes'],'iOS declarations'); const maximum=own(value,'maxSchemes')?value.maxSchemes:50; if (!Number.isSafeInteger(maximum)||maximum<1||maximum>50) invalid('Invalid iOS linked-SDK query limit'); supplied.iosSchemes=declarations(value.schemes,schemePattern,64,'iOS scheme'); if (supplied.iosSchemes.length>maximum) throw new AppLauncherConfigError('QUERY_LIMIT','Final LSApplicationQueriesSchemes exceeds the linked-SDK limit'); }
  if (source.harmony!==undefined) { const value=record(source.harmony,['schemes'],'Harmony declarations'); supplied.harmonySchemes=declarations(value.schemes,schemePattern,64,'Harmony scheme'); if(new Set(supplied.harmonySchemes).size!==supplied.harmonySchemes.length)invalid('Harmony querySchemes must be unique');if (supplied.harmonySchemes.length>200) throw new AppLauncherConfigError('QUERY_LIMIT','Final Harmony querySchemes exceeds the actual SDK schema limit'); }
  for (const [field,label] of [['androidPackages','Android <queries><package>'],['iosSchemes','iOS LSApplicationQueriesSchemes'],['harmonySchemes','Harmony module.querySchemes']]) for (const needed of requirements[field]) if (!supplied[field].includes(needed)) throw new AppLauncherConfigError('MISSING_DECLARATION',`Configured app launcher requires ${label}; add the narrow declaration before building`);
  return Object.freeze({verified:true,requirements});
}
