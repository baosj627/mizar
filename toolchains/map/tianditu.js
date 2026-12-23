/* Browser-key integration: the official SDK performs map and service requests itself.
 * Never emulate its authorization headers or send browser credentials through native HTTP. */
(function (root) {
  'use strict';
  // H5's map iframe has an opaque origin: it cannot inspect parent storage or
  // escape its sandbox. The SDK's five source-cache entries use an isolated,
  // bounded, NON-persistent cache; this is not Mizar KV or a storage fallback.
  if (root.parent !== root) {
    try { void root.localStorage.length; }
    catch (_) {
      var allowed = ['TDT_version', 'TDT_style0', 'TDT_components0', 'TDT_components1', 'TDT_components2'], cache = new Map();
      var storage = { get length() { return cache.size; }, key: function (index) { return Array.from(cache.keys())[index] || null; }, getItem: function (key) { return cache.get(key) || null; },
        removeItem: function (key) { cache.delete(key); }, setItem: function (key, value) { if (!allowed.includes(key) || typeof value !== 'string' || value.length > 1048576) throw new Error('SDK cache limit'); var total = value.length; cache.forEach(function (entry, name) { if (name !== key) total += entry.length; }); if (total > 1048576) throw new Error('SDK cache limit'); cache.set(key, value); } };
      allowed.forEach(function (key) { Object.defineProperty(storage, key, { get: function () { return cache.get(key); }, set: function (value) { storage.setItem(key, String(value)); } }); });
      Object.defineProperty(root, 'localStorage', { value: storage });
    }
  }
  var loading;
  function load(config) {
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var url;
      try {
        url = new URL(config.sdkUrl);
        if (url.protocol !== 'https:' || url.hostname !== 'api.tianditu.gov.cn' || url.pathname !== '/api' ||
            url.username || url.password || url.port || url.search || url.hash) throw new Error();
      } catch (_) { reject(new Error('地图 SDK 配置无效')); return; }
      // SDK v4 requires storage, but replays cached module source as inline scripts on
      // re-entry. Keep our strict CSP: expire only its cache and load official scripts.
      try {
        ['TDT_version', 'TDT_style0', 'TDT_components0', 'TDT_components1', 'TDT_components2'].forEach(function (name) {
          root.localStorage.removeItem(name);
        });
      } catch (_) { reject(new Error('地图容器不支持网页存储，请更新应用')); return; }
      var timer, poll, finished = false, script = document.createElement('script');
      function end(error) {
        if (finished) return; finished = true; clearTimeout(timer); clearTimeout(poll);
        if (error) { script.remove(); reject(error); } else resolve();
      }
      function check() {
        // Map arrives first; Geocoder/LocalSearch/controls are separate asynchronous modules.
        if (root.T && typeof T.Map === 'function' && typeof T.Geocoder === 'function' &&
            typeof T.LocalSearch === 'function' && T.Control && T.Control.Zoom) end();
        else poll = setTimeout(check, 100);
      }
      timer = setTimeout(function () { end(new Error('地图 SDK 加载超时，请检查网络后重试')); }, 20000);
      script.onerror = function () { end(new Error('地图 SDK 加载失败，请重试')); };
      url.searchParams.set('v', '4.0'); url.searchParams.set('tk', config.key);
      script.src = url.href; document.head.appendChild(script); check();
    }).catch(function (error) { loading = undefined; throw error; });
    return loading;
  }
  function latlng(value) { return Array.isArray(value) ? new T.LngLat(value[1], value[0]) : new T.LngLat(value.lng ?? value.longitude, value.lat ?? value.latitude); }
  function create(id, center, zoom) {
    var element = document.getElementById(id), dead = false, slots = new Set(), markers = [], handlers = [];
    var nativeMap = new T.Map(id, { projection: 'EPSG:4326', minZoom: 1, maxZoom: 18 });
    nativeMap.centerAndZoom(latlng(center), zoom + 1);
    nativeMap.addControl(new T.Control.Zoom());
    var events = new Map();
    function emit(name, event) { if (!dead) (events.get(name) || []).forEach(function (fn) { fn(event); }); }
    function tileChanged(event) { if (!event || event.target.tagName === 'IMG') emit(event && event.type === 'error' ? 'tileerror' : 'tileschange'); }
    element.addEventListener('load', tileChanged, true); element.addEventListener('error', tileChanged, true);
    var observer = new MutationObserver(function () { emit('tileschange'); });
    observer.observe(element, { childList: true, subtree: true });
    function cancelQueries() { Array.from(slots).forEach(function (cancel) { cancel(); }); }
    var api = {
      on: function (types, fn) {
        types.split(' ').forEach(function (type) {
          if (type === 'tileschange' || type === 'tileerror') { var list = events.get(type) || []; list.push(fn); events.set(type, list); }
          else { var listener = function (e) { if (!dead) fn(type === 'click' ? { latlng: e.lnglat } : e); }; nativeMap.addEventListener(type, listener); handlers.push([type, listener]); }
        }); return api;
      },
      setView: function (value, level) { nativeMap.centerAndZoom(latlng(value), level + 1); return api; },
      getCenter: function () { return nativeMap.getCenter(); },
      getContainer: function () { return element; },
      getZoom: function () { return nativeMap.getZoom() - 1; },
      getBounds: function () { var b = nativeMap.getBounds(), sw = b.getSouthWest(), ne = b.getNorthEast(); return { getWest: function () { return sw.lng; }, getSouth: function () { return sw.lat; }, getEast: function () { return ne.lng; }, getNorth: function () { return ne.lat; } }; },
      tilesAvailable: function () {
        var rect = element.getBoundingClientRect(), x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
        return Array.from(element.querySelectorAll('img')).some(function (img) {
          if (!/\/vec_c\/wmts\?/.test(img.src) || !img.complete || img.naturalWidth < 1) return false;
          // Old zoom tiles can briefly cover the center while the new level is still
          // blank. They must not enable confirmation or satisfy the readiness check.
          if (Number(new URL(img.src).searchParams.get('TILEMATRIX')) !== nativeMap.getZoom()) return false;
          var box = img.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && box.left <= x && box.right > x && box.top <= y && box.bottom > y;
        });
      },
      retry: function () { Array.from(element.querySelectorAll('img')).forEach(function (img) { if (/\/(?:vec|cva)_c\/wmts\?/.test(img.src)) img.src = img.src; }); },
      marker: function (value, current) {
        var svg = current ? '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="9" fill="#4295ff" stroke="white" stroke-width="3"/></svg>' : '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="48" viewBox="0 0 40 48"><path d="M20 45C16 39 3 29 3 19a17 17 0 0 1 34 0c0 10-13 20-17 26Z" fill="#ef4361" stroke="white" stroke-width="2"/><circle cx="20" cy="19" r="6" fill="white"/></svg>';
        var marker = new T.Marker(latlng(value), { icon: new T.Icon({ iconUrl: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), iconSize: new T.Point(current ? 24 : 40, current ? 24 : 48), iconAnchor: new T.Point(current ? 12 : 20, current ? 12 : 48) }) });
        nativeMap.addOverLay(marker); markers.push(marker);
        return { setLatLng: function (point) { marker.setLngLat(latlng(point)); } };
      },
      request: function (operation, parameters) {
        return new Promise(function (resolve, reject) {
          if (dead) { reject(new Error('地图页面已关闭')); return; }
          var done = false, timer;
          function finish(error, value) { if (done) return; done = true; clearTimeout(timer); slots.delete(cancel); if (error) reject(error); else resolve(value); }
          function cancel() { finish(new Error('地点查询已更新')); }
          slots.add(cancel); timer = setTimeout(function () { finish(new Error('地图服务请求超时，请重试')); }, 10000);
          try {
            if (operation === 'reverse') {
              new T.Geocoder().getLocation(new T.LngLat(parameters.lon, parameters.lat), function (result) {
                if (!result || String(result.status) !== '0') { finish(new Error('地址查询暂不可用')); return; }
                finish(null, { status: '0', result: { formatted_address: result.getAddress(), addressComponent: result.addressComponent || {} } });
              });
            } else if (operation === 'search') {
              var search = new T.LocalSearch(nativeMap, { pageCapacity: parameters.count, onSearchComplete: function (result) {
                if (!result) { finish(new Error('地点搜索失败')); return; }
                var raw = result.result || {};
                if ((raw.code && Number(raw.code) !== 0) || (raw.status && raw.status.infocode !== undefined && Number(raw.status.infocode) !== 1000)) {
                  finish(new Error('地点搜索服务暂不可用，请检查地图授权或稍后重试')); return;
                }
                finish(null, { resultType: result.getResultType(), pois: result.getPois() || [], area: result.area, statistics: result.statistics, suggests: result.suggests });
              } });
              if (parameters.queryType === 3) {
                var parts = parameters.pointLonlat.split(',');
                search.searchNearby(parameters.keyWord, new T.LngLat(Number(parts[0]), Number(parts[1])), parameters.queryRadius);
              } else {
                if (parameters.queryType === 12) search.setSpecifyAdminCode(parameters.specify);
                search.search(parameters.keyWord, parameters.queryType);
              }
            } else finish(new Error('不支持的地图操作'));
          } catch (_) { finish(new Error('地图查询初始化失败，请重试')); }
        });
      },
      cancelQueries: cancelQueries,
      remove: function () {
        dead = true; cancelQueries(); observer.disconnect();
        element.removeEventListener('load', tileChanged, true); element.removeEventListener('error', tileChanged, true);
        handlers.forEach(function (entry) { nativeMap.removeEventListener(entry[0], entry[1]); });
        markers.forEach(function (marker) { nativeMap.removeOverLay(marker); });
        nativeMap.clearOverLays(); events.clear();
      }
    };
    // Owned vector overlays use the SAME official browser-key map. Presence,
    // coordinates and style are read from its actual current overlay objects.
    // An SDK lacking a required public getter has an unsupported branch; never
    // echo the constructor payload as a rendering receipt.
    function overlaySupport(Constructor, geometry, style) {
      return typeof nativeMap.getOverlays === 'function' && typeof Constructor === 'function' &&
        [geometry, 'addEventListener', 'removeEventListener'].concat(style || []).every(function (method) { return typeof Constructor.prototype[method] === 'function'; });
    }
    api.contextLayers = {
      capabilities: function () { return { markers: overlaySupport(T.Marker, 'getLngLat'), markerText: overlaySupport(T.Marker, 'getLngLat', ['getElement']), polylines: overlaySupport(T.Polyline, 'getLngLats', ['getColor', 'getWeight', 'getOpacity']), polygons: overlaySupport(T.Polygon, 'getLngLats', ['getColor', 'getWeight', 'getOpacity', 'getFillColor', 'getFillOpacity']) }; },
      create: function (kind, value) {
        if (kind === 'markers') {
          var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="9" fill="#FF4D5E" stroke="white" stroke-width="3"/></svg>';
          return new T.Marker(latlng(value), { icon: new T.Icon({ iconUrl: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), iconSize: new T.Point(24, 24), iconAnchor: new T.Point(12, 12) }) });
        }
        var options = { color: value.color, weight: value.width, opacity: value.opacity };
        if (kind === 'polygons') { options.fillColor = value.fillColor; options.fillOpacity = value.fillOpacity; }
        return new (kind === 'polygons' ? T.Polygon : T.Polyline)(value.points.map(latlng), options);
      },
      add: function (layer) { nativeMap.addOverLay(layer); },
      remove: function (layer) { nativeMap.removeOverLay(layer); },
      has: function (layer) { var actual = nativeMap.getOverlays(); return Array.isArray(actual) && actual.includes(layer); },
      read: function (kind, layer) {
        if (kind === 'markers') { var point = layer.getLngLat(); return { latitude: point.lat, longitude: point.lng }; }
        var actual = layer.getLngLats(), result = { points: actual.map(function (value) { return { latitude: value.lat, longitude: value.lng }; }), color: layer.getColor(), width: layer.getWeight(), opacity: layer.getOpacity() };
        if (kind === 'polygons') { result.fillColor = layer.getFillColor(); result.fillOpacity = layer.getFillOpacity(); }
        return result;
      },
      listen: function (layer, callback) { layer.addEventListener('click', callback); return function () { layer.removeEventListener('click', callback); }; },
      element: function (layer) { return layer.getElement(); }
    };
    return api;
  }
  root.MizarTianditu = { load: load, create: create };
})(window);
