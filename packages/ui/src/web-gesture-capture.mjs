// Private H5 adapter: keep browser-generated compatibility mouse events on
// the marked Web Elements host while dragging across its children or bounds.
// Native gesture dispatch and business pages never depend on this module.
const installed = Symbol('mizar-web-gesture-capture');
const marker = 'data-mizar-gesture-surface';

// A touchscreen may synthesize a click on the element that appeared UNDER a
// held finger, not the element where the press started. Consume that release
// only. A new press inside the popup (even immediately) is always actionable.
export function guardWebPressOverlays(view) {
  let startedOn;
  const overlay = event => event.composedPath?.().find(node => node.classList?.contains('mz-press-overlay'));
  const start = event => { startedOn = overlay(event); };
  const end = event => {
    const target = overlay(event);
    if (target && target !== startedOn && event.detail !== 0) {
      event.stopImmediatePropagation();
    }
    startedOn = undefined;
  };
  view.addEventListener('pointerdown', start, true);
  view.addEventListener('touchstart', start, { capture: true, passive: true });
  view.addEventListener('click', end, true);
}

export async function installWebGestureCapture(registry, HTMLElementClass) {
  await registry.whenDefined('x-view');
  const Element = registry.get('x-view'), target = Element && Object.getPrototypeOf(Element);
  if (!target || target === HTMLElementClass || typeof Element.registerPlugin !== 'function') {
    throw new Error('Mizar H5 gesture capture: unsupported Web Elements shape');
  }
  if (Element[installed]) return;
  const instances = new WeakMap();
  Element.registerPlugin(class {
    static observedAttributes = [marker];
    constructor(host) {
      this.host = host; this.connected = false; this.listening = false;
      this.down = event => {
        if (host.getAttribute(marker) !== 'true' || event.pointerType !== 'mouse' || event.button !== 0 || !Number.isInteger(event.pointerId) || event.pointerId < 0 || this.capture || typeof host.setPointerCapture !== 'function') return;
        const nearest = event.composedPath?.().find(node => node.getAttribute?.(marker) === 'true');
        if (nearest && nearest !== host) return;
        const capture = { id: event.pointerId, window: host.ownerDocument?.defaultView, ending: false };
        this.capture = capture;
        try { host.setPointerCapture(capture.id); }
        catch { this.capture = undefined; return; }
        if (this.capture === capture) capture.window?.addEventListener('blur', this.blur);
      };
      // Do not release at pointerup before the browser dispatches mouseup.
      // The browser's implicit release or that real mouseup completes capture.
      this.up = event => { if (event.pointerId === this.capture?.id) this.capture.ending = true; };
      this.mouseup = event => { if (event.button === 0 && this.capture) this.clear(false); };
      this.cancel = event => { if (event.pointerId === this.capture?.id) this.clear(true); };
      this.lost = event => { if (event.pointerId === this.capture?.id) this.clear(!this.capture.ending, false); };
      this.blur = () => this.clear(true);
      this.attributeChangedHandler = { [marker]: { noDomMeasure: true, handler: () => this.sync() } };
      instances.set(host, this);
    }
    clear(cancel, release = true) {
      const capture = this.capture;
      if (!capture) return;
      // Clear first: releasePointerCapture may synchronously report lost capture.
      this.capture = undefined;
      capture.window?.removeEventListener('blur', this.blur);
      if (release) {
        try { if (!this.host.hasPointerCapture || this.host.hasPointerCapture(capture.id)) this.host.releasePointerCapture?.(capture.id); }
        catch { /* The host may already be detached or the pointer retired. */ }
      }
      if (cancel) {
        const EventClass = capture.window?.MouseEvent ?? capture.window?.Event;
        if (EventClass) this.host.dispatchEvent(new EventClass('mouseleave', { bubbles: false }));
      }
    }
    sync() {
      const enabled = this.connected && this.host.getAttribute(marker) === 'true';
      if (enabled === this.listening) return;
      this.listening = enabled;
      const method = enabled ? 'addEventListener' : 'removeEventListener';
      if (!enabled) this.clear(true);
      for (const [type, handler] of [['pointerdown', this.down], ['pointerup', this.up], ['mouseup', this.mouseup], ['pointercancel', this.cancel], ['lostpointercapture', this.lost]]) this.host[method](type, handler, true);
    }
    connectedCallback() { this.connected = true; this.sync(); }
    dispose() { this.connected = false; this.clear(true); this.sync(); }
  });
  // Web Elements has already been defined when registerPlugin runs. Browsers
  // may have frozen observedAttributes; watch only this host's private marker
  // through its class, as the existing input accessibility adapter does.
  const originalSet = Element.prototype.setAttribute, originalRemove = Element.prototype.removeAttribute;
  Object.defineProperties(Element.prototype, {
    setAttribute: { configurable: true, writable: true, value(name, value) {
      originalSet.call(this, name, value);
      if (name === marker) instances.get(this)?.sync();
    } },
    removeAttribute: { configurable: true, writable: true, value(name) {
      originalRemove.call(this, name);
      if (name === marker) instances.get(this)?.sync();
    } },
  });
  Object.defineProperty(Element, installed, { value: true });
}
