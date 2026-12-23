/* Persistent context for the SAME sealed map. No GPS/POI/URL/HTML operation.
 * Geometry/style receipts read current renderer objects, never saved requests. */
(function (root) {
  'use strict';
  function failure(code) { var error = new Error('Owned map renderer could not complete'); error.code = code; throw error; }
  function object(value, keys) { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(function (key) { return !keys.includes(key); })) failure('INVALID_ARGUMENT'); return value; }
  function id(value) { return typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_.:-]{0,159}$/.test(value); }
  function number(value, min, max) { return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max; }
  function point(value) { object(value, ['latitude', 'longitude']); if (!number(value.latitude, -90, 90) || !number(value.longitude, -180, 180)) failure('INVALID_ARGUMENT'); return { latitude: value.latitude, longitude: value.longitude }; }
  function actualPoint(value) { var actual = root.MizarLocalMapCore.point(value); if (!actual) failure('SYSTEM_ERROR'); return actual; }
  function color(value) { if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) failure('INVALID_ARGUMENT'); return value.toUpperCase(); }
  function text(value) { if (typeof value !== 'string' || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(value)) failure('INVALID_ARGUMENT'); try { if (encodeURIComponent(value).replace(/%[0-9A-F]{2}|./g, 'x').length > 128) failure('INVALID_ARGUMENT'); } catch (_) { failure('INVALID_ARGUMENT'); } return value; }
  function shapes(values, kind) {
    if (!Array.isArray(values) || values.length > 64) failure('INVALID_ARGUMENT'); var ids = new Set(), count = 0;
    return values.map(function (value) {
      object(value, kind === 'markers' ? ['id', 'latitude', 'longitude', 'title', 'label'] : ['id', 'points', 'color', 'width', 'opacity'].concat(kind === 'polygons' ? ['fillColor', 'fillOpacity'] : []));
      if (!id(value.id) || ids.has(value.id)) failure('INVALID_ARGUMENT'); ids.add(value.id);
      if (kind === 'markers') return Object.assign({ id: value.id }, point({ latitude: value.latitude, longitude: value.longitude }), value.title === undefined ? {} : { title: text(value.title) }, value.label === undefined ? {} : { label: text(value.label) });
      if (!Array.isArray(value.points) || value.points.length < (kind === 'polygons' ? 3 : 2) || (count += value.points.length) > 1024) failure('INVALID_ARGUMENT');
      if (!number(value.width, 1, 16) || !number(value.opacity, 0, 1) || kind === 'polygons' && !number(value.fillOpacity, 0, 1)) failure('INVALID_ARGUMENT');
      return Object.assign({ id: value.id, points: value.points.map(point), color: color(value.color), width: value.width, opacity: value.opacity }, kind === 'polygons' ? { fillColor: color(value.fillColor), fillOpacity: value.fillOpacity } : {});
    });
  }
  function equal(a, b) { return Math.abs(a.latitude - b.latitude) <= 1e-7 && Math.abs(a.longitude - b.longitude) <= 1e-7 && Math.abs(a.zoom - b.zoom) <= 1e-7; }
  function leafletPort(map) {
    var L = root.L;
    return {
      capabilities: function () { return { markers: typeof L.CircleMarker.prototype.getLatLng === 'function', markerText: typeof L.CircleMarker.prototype.getElement === 'function', polylines: typeof L.Polyline.prototype.getLatLngs === 'function', polygons: typeof L.Polygon.prototype.getLatLngs === 'function' }; },
      create: function (kind, value) { if (kind === 'markers') return L.circleMarker([value.latitude, value.longitude], { radius: 8, color: '#FFFFFF', weight: 2, fillColor: '#FF4D5E', fillOpacity: 1 }); var options = { color: value.color, weight: value.width, opacity: value.opacity }; if (kind === 'polygons') { options.fillColor = value.fillColor; options.fillOpacity = value.fillOpacity; } return L[kind === 'polygons' ? 'polygon' : 'polyline'](value.points.map(function (p) { return [p.latitude, p.longitude]; }), options); },
      add: function (layer) { map.addLayer(layer); }, remove: function (layer) { map.removeLayer(layer); }, has: function (layer) { return map.hasLayer(layer); },
      read: function (kind, layer) { if (kind === 'markers') return actualPoint(layer.getLatLng()); var points = layer.getLatLngs(); if (kind === 'polygons' && Array.isArray(points[0])) points = points[0]; var options = layer.options, result = { points: points.map(actualPoint), color: options.color, width: options.weight, opacity: options.opacity }; if (kind === 'polygons') { result.fillColor = options.fillColor; result.fillOpacity = options.fillOpacity; } return result; },
      listen: function (layer, callback) { layer.on('click', callback); return function () { layer.off('click', callback); }; }
      ,element: function (layer) { return layer.getElement(); }
    };
  }
  function attach(map, sdk, config, documentId, send, live, hasTiles) {
    var layers = new Map(), revision = 0, sequence = 0, ready = false, retired = false, pending, seen = new Set(), texts = new Map();
    var backend = sdk ? map.contextLayers : leafletPort(map), parts = backend ? backend.capabilities() : {};
    var capabilities = { view: typeof map.getCenter === 'function' && typeof map.getBounds === 'function' && typeof map.getZoom === 'function' && typeof map.setView === 'function', markers: parts.markers === true, polylines: parts.polylines === true, polygons: parts.polygons === true, events: typeof map.on === 'function' };
    var container = typeof map.getContainer === 'function' ? map.getContainer() : null;
    capabilities.fitBounds = capabilities.view;
    capabilities.markerText = capabilities.markers && parts.markerText === true && typeof backend.element === 'function' && container && container.ownerDocument === root.document && typeof container.contains === 'function' && typeof container.getBoundingClientRect === 'function' && root.document && typeof root.document.createElement === 'function' ? true : false;
    function textNode(layer) { var node = backend.element(layer); if (!node || node === container || node.ownerDocument !== root.document || !container.contains(node) || typeof node.getBoundingClientRect !== 'function' || typeof node.getAttribute !== 'function' || typeof node.setAttribute !== 'function') failure('UNSUPPORTED'); return node; }
    function positionText(binding) { if (!binding.label) return; if (!container.contains(binding.node) || !container.contains(binding.label)) failure('SYSTEM_ERROR'); var icon = binding.node.getBoundingClientRect(), box = container.getBoundingClientRect(), x = icon.left + icon.width / 2 - box.left, y = icon.top + icon.height - box.top + 4; if (!Number.isFinite(x) || !Number.isFinite(y)) failure('SYSTEM_ERROR'); binding.label.style.left = x + 'px'; binding.label.style.top = y + 'px'; }
    function clearText(layer) { var binding = texts.get(layer); if (!binding) return; texts.delete(layer); if (binding.label) binding.label.remove(); if (binding.titleNode) binding.titleNode.remove(); if (binding.hasTitle) { if (binding.previousTitle === null) binding.node.removeAttribute('title'); else binding.node.setAttribute('title', binding.previousTitle); } }
    function bindText(layer, value) {
      if (value.title === undefined && value.label === undefined) return;
      if (!capabilities.markerText) failure('UNSUPPORTED'); var node = textNode(layer), binding = { node: node, hasTitle: value.title !== undefined, previousTitle: node.getAttribute('title'), label: null, titleNode: null }; texts.set(layer, binding);
      if (value.title !== undefined) { node.setAttribute('title', value.title); if (node.namespaceURI === 'http://www.w3.org/2000/svg' && typeof root.document.createElementNS === 'function') { var title = root.document.createElementNS('http://www.w3.org/2000/svg', 'title'); binding.titleNode = title; title.textContent = value.title; node.appendChild(title); } }
      if (value.label !== undefined) { var label = root.document.createElement('span'); binding.label = label; label.textContent = value.label; label.className = 'mizar-context-marker-label'; container.appendChild(label); positionText(binding); }
    }
    function readText(layer) { var binding = texts.get(layer); if (!binding) return {}; if (textNode(layer) !== binding.node) failure('SYSTEM_ERROR'); var result = {}; if (binding.hasTitle) { if (binding.titleNode && !binding.node.contains(binding.titleNode)) failure('SYSTEM_ERROR'); result.title = text(binding.titleNode ? binding.titleNode.textContent : binding.node.getAttribute('title')); } if (binding.label) { positionText(binding); result.label = text(binding.label.textContent); } return result; }
    function active() { return !retired && live(); }
    function center() { if (!active()) failure('CANCELLED'); return Object.assign({}, actualPoint(map.getCenter()), { coordinateSystem: 'wgs84', timestamp: Date.now() }); }
    function region() { if (!active()) failure('CANCELLED'); var bounds = map.getBounds(), result = { west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth(), coordinateSystem: 'wgs84', timestamp: Date.now() }; if (!number(result.west, -1080, 1080) || !number(result.east, -1080, 1080) || !number(result.south, -180, 180) || !number(result.north, -180, 180) || result.south > result.north) failure('SYSTEM_ERROR'); return result; }
    function scale() { if (!active()) failure('CANCELLED'); var result = { scale: map.getZoom(), timestamp: Date.now() }; if (!number(result.scale, 0, 17)) failure('SYSTEM_ERROR'); return result; }
    function view() { var position = center(), bounds = region(), level = scale(); return { latitude: position.latitude, longitude: position.longitude, zoom: level.scale, bounds: { west: bounds.west, south: bounds.south, east: bounds.east, north: bounds.north }, coordinateSystem: 'wgs84', timestamp: Date.now() }; }
    function overlays() { var result = { markers: [], polylines: [], polygons: [], revision: revision, timestamp: Date.now() }; layers.forEach(function (entry, key) { if (!backend.has(entry.layer)) failure('SYSTEM_ERROR'); result[entry.kind].push(Object.assign({ id: key }, backend.read(entry.kind, entry.layer), entry.kind === 'markers' ? readText(entry.layer) : {})); }); ['markers', 'polylines', 'polygons'].forEach(function (kind) { result[kind] = shapes(result[kind], kind); }); return result; }
    function event(type, position, overlayId, code) { if (!active() || !ready) return; var actual = null; try { actual = view(); } catch (_) {} send({ type: 'map-context-event', requestId: config.requestId, documentId: documentId, sequence: ++sequence, payload: { type: type, view: actual, point: position || null, overlayId: overlayId || null, revision: revision, timestamp: Date.now(), errorCode: code || null } }); }
    function finish(code, result) { if (!pending) return; var command = pending; pending = undefined; clearTimeout(command.timer); if (active()) { var reply = { type: 'map-context-reply', requestId: config.requestId, documentId: documentId, commandId: command.commandId, operation: command.operation, ok: !code }; if (code) reply.errorCode = code; else reply.result = result; send(reply); } }
    function containsFit(actual, value) { var b = actual.bounds; return actual.zoom <= value.maxZoom + 1e-7 && value.points.every(function (point) { return point.latitude >= b.south - 1e-7 && point.latitude <= b.north + 1e-7 && point.longitude >= b.west - 1e-7 && point.longitude <= b.east + 1e-7; }); }
    function refresh() { if (!active()) return; texts.forEach(function (binding) { try { positionText(binding); } catch (_) {} }); if (!ready && hasTiles()) { try { var actual = view(); if (!equal(actual, config)) return; ready = true; send({ type: 'map-context-ready', requestId: config.requestId, documentId: documentId, payload: { capabilities: capabilities, view: actual } }); } catch (_) { return; } } if (ready) event('viewchange'); if (pending && (pending.operation === 'setView' || pending.operation === 'fitBounds')) { try { var current = view(); if (pending.operation === 'setView' ? equal(current, pending.payload) : containsFit(current, pending.payload)) finish(undefined, current); } catch (_) { finish('SYSTEM_ERROR'); } } }
    function replace(kind, values) {
      var requested = shapes(values, kind), old = [], candidates = [], combined = [];
      layers.forEach(function (entry, key) { if (entry.kind === kind) old.push([key, entry, entry.kind === 'markers' ? readText(entry.layer) : {}]); else combined.push(Object.assign({ id: key }, backend.read(entry.kind, entry.layer))); });
      combined = combined.concat(requested); if (combined.length > 64 || combined.reduce(function (sum, item) { return sum + (item.points ? item.points.length : 1); }, 0) > 1024 || new Set(combined.map(function (item) { return item.id; })).size !== combined.length) failure('RESOURCE_EXHAUSTED');
      try {
        // Remove this kind before adding replacements so the physical graph
        // never exceeds the declared 64 active overlay/1024 vertex budget.
        // Old objects remain bounded rollback references, not active layers.
        old.forEach(function (entry) { var binding = texts.get(entry[1].layer); if (binding && binding.label) binding.label.remove(); backend.remove(entry[1].layer); if (backend.has(entry[1].layer)) failure('SYSTEM_ERROR'); layers.delete(entry[0]); });
        requested.forEach(function (value) { var layer = backend.create(kind, value), entry = { kind: kind, layer: layer, off: function () {} }; candidates.push([value.id, entry]); backend.add(layer); if (!backend.has(layer)) failure('SYSTEM_ERROR'); if (kind === 'markers') bindText(layer, value); entry.off = backend.listen(layer, function (e) { var actual = root.MizarLocalMapCore.point(e && (e.latlng || e.lnglat)); if (actual) event('click', actual, value.id); }); });
        candidates.forEach(function (entry) { layers.set(entry[0], entry[1]); });
        var actual = overlays(); if (JSON.stringify(actual[kind]) !== JSON.stringify(requested)) failure('SYSTEM_ERROR'); old.forEach(function (entry) { clearText(entry[1].layer); entry[1].off(); }); revision++; actual.revision = revision; event('overlaychange'); return actual;
      } catch (error) { candidates.forEach(function (entry) { try { clearText(entry[1].layer); entry[1].off(); backend.remove(entry[1].layer); if (layers.get(entry[0]) === entry[1]) layers.delete(entry[0]); } catch (_) {} }); old.forEach(function (entry) { try { clearText(entry[1].layer); backend.add(entry[1].layer); layers.set(entry[0], entry[1]); if (entry[1].kind === 'markers') bindText(entry[1].layer, entry[2]); } catch (_) {} }); throw error; }
    }
    function receive(input) {
      if (!active() || !ready || !input || input.requestId !== config.requestId || input.documentId !== documentId || !id(input.commandId)) return;
      try { if (JSON.stringify(input).length > 65536) failure('INVALID_ARGUMENT'); object(input, ['requestId', 'documentId', 'commandId', 'operation', 'payload']); if (!['getCenter', 'getRegion', 'getScale', 'getView', 'setView', 'fitBounds', 'getOverlays', 'setMarkers', 'setPolylines', 'setPolygons'].includes(input.operation)) failure('INVALID_ARGUMENT'); if (seen.has(input.commandId)) return; if (pending || seen.size >= 4096) failure('RESOURCE_EXHAUSTED'); seen.add(input.commandId);
        pending = { commandId: input.commandId, operation: input.operation, payload: input.payload, timer: setTimeout(function () { finish('TIMEOUT'); send({ type: 'cancel', requestId: config.requestId, documentId: documentId }); }, 6000) };
        if (input.operation === 'getCenter' || input.operation === 'getRegion' || input.operation === 'getScale' || input.operation === 'getView') { if (input.payload !== null) failure('INVALID_ARGUMENT'); finish(undefined, input.operation === 'getCenter' ? center() : input.operation === 'getRegion' ? region() : input.operation === 'getScale' ? scale() : view()); }
        else if (input.operation === 'setView') { var value = object(input.payload, ['latitude', 'longitude', 'zoom']); point({ latitude: value.latitude, longitude: value.longitude }); if (!number(value.zoom, 0, 17)) failure('INVALID_ARGUMENT'); map.setView([value.latitude, value.longitude], value.zoom, { animate: false }); if (pending && equal(view(), value)) finish(undefined, view()); }
        else if (input.operation === 'fitBounds') {
          if (!capabilities.fitBounds) failure('UNSUPPORTED'); var fit = object(input.payload, ['points', 'maxZoom']); if (!Array.isArray(fit.points) || fit.points.length < 1 || fit.points.length > 64 || !Number.isInteger(fit.maxZoom) || !number(fit.maxZoom, 0, 17)) failure('INVALID_ARGUMENT'); fit.points = fit.points.map(point);
          var west = Math.min.apply(null, fit.points.map(function (p) { return p.longitude; })), east = Math.max.apply(null, fit.points.map(function (p) { return p.longitude; })), south = Math.min.apply(null, fit.points.map(function (p) { return p.latitude; })), north = Math.max.apply(null, fit.points.map(function (p) { return p.latitude; })); if (east - west > 180) failure('UNSUPPORTED');
          var before = view(), spanX = before.bounds.east - before.bounds.west, spanY = before.bounds.north - before.bounds.south; if (!(spanX > 0) || !(spanY > 0)) failure('UNSUPPORTED');
          var ratio = Math.max((east - west) / spanX, (north - south) / spanY), zoom = ratio > 0 ? Math.max(0, Math.min(fit.maxZoom, Math.floor(before.zoom - Math.log2(ratio * 1.05)))) : fit.maxZoom;
          map.setView([(south + north) / 2, (west + east) / 2], zoom, { animate: false }); if (pending && containsFit(view(), fit)) finish(undefined, view());
        }
        else if (input.operation === 'getOverlays') { if (input.payload !== null) failure('INVALID_ARGUMENT'); finish(undefined, overlays()); }
        else { var kind = input.operation.slice(3).toLowerCase(); if (!capabilities[kind]) failure('UNSUPPORTED'); finish(undefined, replace(kind, input.payload)); }
      } catch (error) { var code = ['INVALID_ARGUMENT', 'RESOURCE_EXHAUSTED', 'UNSUPPORTED', 'TIMEOUT', 'CANCELLED'].includes(error.code) ? error.code : 'SYSTEM_ERROR'; if (pending && pending.commandId === input.commandId) finish(code); else send({ type: 'map-context-reply', requestId: config.requestId, documentId: documentId, commandId: input.commandId, operation: input.operation, ok: false, errorCode: code }); if (code === 'SYSTEM_ERROR') { event('error', null, null, code); send({ type: 'cancel', requestId: config.requestId, documentId: documentId }); } }
    }
    map.on('move zoom', function () { if (active()) texts.forEach(function (binding) { try { positionText(binding); } catch (_) {} }); });
    map.on('moveend zoomend tileschange', refresh); map.on('click', function (e) { var actual = root.MizarLocalMapCore.point(e && (e.latlng || e.lnglat)); if (actual) event('click', actual); });
    return { refresh: refresh, receive: receive, dispose: function () { if (retired) return; retired = true; if (pending) clearTimeout(pending.timer); pending = undefined; layers.forEach(function (entry) { try { clearText(entry.layer); entry.off(); backend.remove(entry.layer); } catch (_) {} }); layers.clear(); texts.clear(); seen.clear(); } };
  }
  root.MizarOwnedMapRenderer = { attach: attach };
})(window);
