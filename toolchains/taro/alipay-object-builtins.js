"use strict";
// Raw service-entry prelude: do not use imports, browser globals or newer syntax.
(function () {
  function isObject(value) {
    return value !== null && (typeof value === 'object' || typeof value === 'function');
  }
  function addEntry(target, entry) {
    if (!isObject(entry)) throw new TypeError('Expected a key/value entry');
    // Define a data property even for "__proto__"; preserve symbol keys.
    Object.defineProperty(target, entry[0], {
      value: entry[1], configurable: true, enumerable: true, writable: true
    });
  }
  if (typeof Object.fromEntries !== 'function') {
    Object.defineProperty(Object, 'fromEntries', {
      configurable: true, writable: true,
      value: function fromEntries(entries) {
        var result = {}, key = typeof Symbol === 'function' && Symbol.iterator;
        if (!key && Array.isArray(entries)) {
          for (var i = 0; i < entries.length; i++) addEntry(result, entries[i]);
          return result;
        }
        var method = key && entries != null && entries[key];
        if (typeof method !== 'function') throw new TypeError('Expected iterable entries');
        var iterator = method.call(entries);
        if (!isObject(iterator)) throw new TypeError('Invalid iterator');
        var next = iterator.next;
        while (true) {
          var step = next.call(iterator);
          if (!isObject(step)) throw new TypeError('Invalid iterator result');
          if (step.done) return result;
          var entry = step.value;
          try { addEntry(result, entry); }
          catch (error) {
            // IteratorClose: keep the original entry error even if return() throws.
            try {
              var close = iterator.return;
              if (typeof close === 'function') close.call(iterator);
            } catch (_) {}
            throw error;
          }
        }
      }
    });
  }
  if (typeof Object.hasOwn !== 'function') {
    Object.defineProperty(Object, 'hasOwn', {
      configurable: true, writable: true,
      value: function hasOwn(object, key) {
        if (object == null) throw new TypeError('Expected a non-null object');
        return Object.prototype.hasOwnProperty.call(object, key);
      }
    });
  }
})();
