const documents = new WeakMap();
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const snapshot = enabled => ({ enabled, scope: 'host-content', coversVideo: false });
/** Reuse CSS's real compositing; preserve previous author filters and their priority. */
export function createWebWindowGrey(browser) {
  const doc = browser?.document, style = doc?.body?.style;
  const supported = !!style?.getPropertyValue && !!style?.setProperty && !!style?.removeProperty && !!browser?.CSS?.supports?.('filter', 'grayscale(1)');
  const token = {}, owned = new Set(); let disposed = false;
  const entry = () => {
    let value = documents.get(doc);
    if (!value) { value = { owners: new Map(), previous: '', priority: '', installed: '' }; documents.set(doc, value); }
    return value;
  };
  const hasOwners = value => [...value.owners.values()].some(ids => ids.size > 0);
  const applied = value => hasOwners(value) && style.getPropertyValue('filter') === value.installed && style.getPropertyPriority('filter') === value.priority;
  const active = () => { if (disposed) fail('CANCELLED', 'Window grey runtime was disposed'); if (!supported) fail('UNSUPPORTED', 'Browser live grayscale is unavailable'); };
  const owner = value => { if (!value || typeof value !== 'object' || Object.keys(value).some(key => !['ownerId', 'enabled'].includes(key)) || typeof value.ownerId !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value.ownerId) || typeof value.enabled !== 'boolean') fail('INVALID_ARGUMENT', 'Invalid window grey lease'); return value.ownerId; };
  const remove = (value, id) => {
    owned.delete(id); value.owners.get(token)?.delete(id);
    if (hasOwners(value)) return;
    // Do not undo a filter written by unrelated application code after us.
    if (style.getPropertyValue('filter') === value.installed && style.getPropertyPriority('filter') === value.priority) {
      if (value.previous) style.setProperty('filter', value.previous, value.priority); else style.removeProperty('filter');
    }
    value.installed = ''; value.previous = ''; value.priority = '';
  };
  return {
    supported: { setWindowGrey: supported, getWindowGreyState: supported },
    methods: {
      setWindowGrey(payload) {
        active(); const id = owner(payload), value = entry();
        if (payload.enabled) {
          if (hasOwners(value) && !applied(value)) fail('SYSTEM_ERROR', 'Author code changed the active filter; existing filter was preserved');
          if (!hasOwners(value)) {
            value.previous = style.getPropertyValue('filter'); value.priority = style.getPropertyPriority('filter');
            value.installed = `${value.previous && value.previous !== 'none' ? value.previous + ' ' : ''}grayscale(1)`;
            style.setProperty('filter', value.installed, value.priority);
            // Read the actual CSS serialization rather than assume lexical identity.
            value.installed = style.getPropertyValue('filter');
          }
          if (owned.size >= 64 && !owned.has(id)) fail('RESOURCE_EXHAUSTED', 'Too many window grey leases');
          const ids = value.owners.get(token) ?? new Set(); ids.add(id); value.owners.set(token, ids); owned.add(id);
        } else remove(value, id);
        return snapshot(applied(value));
      },
      getWindowGreyState() { active(); return snapshot(applied(entry())); },
    },
    dispose() {
      if (disposed) return; disposed = true; if (!supported) return;
      const value = entry(); for (const id of [...owned]) remove(value, id); value.owners.delete(token);
      if (!hasOwners(value)) documents.delete(doc);
    },
  };
}
