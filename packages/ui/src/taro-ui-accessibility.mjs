// Conservative common interactive roles. Structural/live-region roles are intentionally not invented.
export const WEAPP_A11Y_ROLES = Object.freeze([
  'button', 'checkbox', 'combobox', 'gridcell', 'link', 'listbox', 'menuitem',
  'option', 'progressbar', 'radio', 'scrollbar', 'slider', 'spinbutton', 'switch', 'tab', 'textbox',
]);
const roles=new Set(WEAPP_A11Y_ROLES);
const aliases={
  'aria-role':['aria-role','ariaRole','role'],
  'aria-label':['aria-label','ariaLabel','accessibility-label','accessibilityLabel'],
  'aria-hidden':['aria-hidden','ariaHidden'],
  'aria-checked':['aria-checked','ariaChecked'],
  'aria-selected':['aria-selected','ariaSelected'],
  'aria-disabled':['aria-disabled','ariaDisabled'],
  'aria-roledescription':['aria-roledescription','ariaRoledescription'],
  'aria-valuemin':['aria-valuemin','ariaValuemin'],
  'aria-valuemax':['aria-valuemax','ariaValuemax'],
  'aria-valuenow':['aria-valuenow','ariaValuenow'],
  'aria-valuetext':['aria-valuetext','ariaValuetext'],
};
function first(source,names) { for(const name of names)if(Object.prototype.hasOwnProperty.call(source,name))return source[name]; }
function boolean(value) { return value===true||value==='true'?true:value===false||value==='false'?false:undefined; }
/** Called during each render: Vue attrs are not reactive computed dependencies. */
export function taroAccessibilityAttrs(attrs={}, defaults={}) {
  const result={};
  // Preserve class/style/events/id and all real component-specific attributes.
  for(const [name,value]of Object.entries(attrs)) {
    if(name==='role'||name==='tabindex'||name==='tabIndex'||name.startsWith('aria')||name.startsWith('accessibility'))continue;
    result[name]=value;
  }
  for(const [name,names]of Object.entries(aliases)) {
    let value=first(attrs,names);if(value===undefined)value=defaults[name];
    if(name==='aria-role') { if(typeof value==='string'&&roles.has(value))result[name]=value; }
    else if(['aria-label','aria-roledescription','aria-valuetext'].includes(name)) { if(typeof value==='string'&&value.length>0)result[name]=value; }
    else if(name.startsWith('aria-value')) {
      if(typeof value==='number'&&Number.isFinite(value))result[name]=String(value);
      else if(typeof value==='string'&&/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)&&Number.isFinite(Number(value)))result[name]=value;
    }
    else {value=boolean(value);if(value!==undefined)result[name]=value;}
  }
  // Existing decorative Native attributes get real WeChat hidden metadata, never fake focus APIs.
  if(result['aria-hidden']===undefined&&boolean(first(attrs,['accessibility-element','accessibilityElement']))===false)result['aria-hidden']=true;
  return result;
}
