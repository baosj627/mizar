// H5-only compatibility for @lynx-js/web-core 0.20.2. Its Web Elements
// Component decorator treats every attribute="false" as a removed attribute.
// ARIA states are enumerated strings, not HTML boolean attributes: "false"
// must remain present (notably switch/checkbox/radio checked and tab selected).
export const mizarAriaFalseAttributes = Object.freeze([
  'aria-atomic', 'aria-busy', 'aria-checked', 'aria-disabled', 'aria-expanded',
  'aria-grabbed', 'aria-hidden', 'aria-invalid', 'aria-modal', 'aria-multiline',
  'aria-multiselectable', 'aria-pressed', 'aria-readonly', 'aria-required', 'aria-selected',
]);

const inputSemanticsInstalled = Symbol('mizar-input-semantics');
const inputSemanticAttributes = new Set(['aria-label', 'accessibility-label', 'aria-description', 'aria-invalid', 'aria-required', 'inputmode', 'autocomplete']);

// Web Elements owns an inner native input. Labels on its custom-element host
// alone do not name that focused input. Decorate only these two element classes;
// no page scan, global DOM patch, geometry change, or native-runtime dependency.
export function installWebInputAccessibility(registry) {
  for (const [tag, id] of [['x-input', 'input'], ['x-textarea', 'textarea']]) {
    const Element = registry.get(tag);
    if (!Element || Element[inputSemanticsInstalled]) continue;
    if (typeof Element.registerPlugin !== 'function') throw new Error(`Mizar H5 input accessibility: unsupported ${tag}`);
    const sync = host => {
      const input = host.shadowRoot?.getElementById(id);
      if (!input) return;
      for (const name of ['aria-label', 'aria-description', 'aria-invalid', 'aria-required', 'inputmode', 'autocomplete']) {
        let value = name === 'aria-label' ? host.getAttribute(name) ?? host.getAttribute('accessibility-label') : host.getAttribute(name);
        if (name === 'inputmode' && value === null) value = ({ digit: 'numeric', number: 'decimal', email: 'email', tel: 'tel' })[host.getAttribute('type')] ?? 'text';
        if (value === null) input.removeAttribute(name);
        else input.setAttribute(name, value);
      }
    };
    const originalSet = Element.prototype.setAttribute;
    const originalRemove = Element.prototype.removeAttribute;
    Object.defineProperties(Element.prototype, {
      setAttribute: { configurable: true, writable: true, value(name, value) {
        originalSet.call(this, name, value);
        if (inputSemanticAttributes.has(name) || name === 'type') { sync(this); queueMicrotask(() => sync(this)); }
      } },
      removeAttribute: { configurable: true, writable: true, value(name) {
        originalRemove.call(this, name);
        if (inputSemanticAttributes.has(name)) sync(this);
      } },
    });
    // Also covers pre-existing attributes when a template instance connects.
    Element.registerPlugin(class {
      static observedAttributes = [];
      constructor(host) { this.host = host; }
      connectedCallback() { sync(this.host); }
    });
    const target = Object.getPrototypeOf(Element);
    target.notToFilterFalseAttributes = new Set([...(target.notToFilterFalseAttributes || []), 'aria-invalid', 'aria-required']);
    Object.defineProperty(Element, inputSemanticsInstalled, { value: true });
  }
}

export async function installWebUIAccessibility(registry, HTMLElementClass) {
  // All interactive Mz controls render through x-view. Wait before loading the
  // page bundle so initial attributes and later state updates share the fix.
  await registry.whenDefined('x-view');
  const decorated = registry.get('x-view');
  const target = Object.getPrototypeOf(decorated);
  // Component closes over the original class, not the returned decorated one.
  // Use its declared per-element whitelist; never patch HTMLElement/global DOM
  // methods, scan nodes, or change native boolean attributes such as disabled.
  if (!target || target === HTMLElementClass || typeof decorated.registerPlugin !== 'function') {
    throw new Error('Mizar H5 accessibility compatibility: unsupported Web Elements shape');
  }
  const previous = target.notToFilterFalseAttributes;
  if (!mizarAriaFalseAttributes.every(name => previous?.has(name))) {
    target.notToFilterFalseAttributes = new Set([
      ...(previous || []), ...mizarAriaFalseAttributes,
    ]);
  }
  installWebInputAccessibility(registry);
}
