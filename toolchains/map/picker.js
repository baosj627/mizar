/* Page-owned selection/GPS lifecycle. Browser-key maps use the official SDK adapter. */
(function () {
  'use strict';
  var C = window.MizarLocalMapCore;
  var locationState = window.__mizarPickerLocationState;
  if (!locationState) {
    locationState = { documentId: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2), sequence: 0, pending: false, queue: [] };
    window.__mizarPickerLocationState = locationState;
  }
  var documentId = locationState.documentId;
  var parentOrigin = new URLSearchParams(location.hash.slice(1)).get('origin');
  window.addEventListener('message', function (event) { if (event.source !== window.parent || event.origin !== parentOrigin || !event.data || event.data.nonce !== new URLSearchParams(location.hash.slice(1)).get('nonce')) return; var reply = event.data; if (reply.type === 'init') window.__mizarLocalMapInit(reply.config); else if (reply.type === 'location') window.__mizarMapLocationReply(reply); else if (reply.type === 'map-context-command') window.__mizarMapContextCommand(reply.command); });
  var config, map, currentMarker, openMarker, ownedContext;
  window.__mizarMapContextCommand = function (value) { if (ownedContext) ownedContext.receive(value); };
  var disposed = false, completed = false, ready = false, tilesAvailable = false, userMoved = false, dragging = false, locating = false;
  var center, selected, currentPosition, items = [], activeCategory = '', keyword = '', composing = false;
  var epoch = 0, querySequence = 0, searchTimer, tileTimer, readyTimer, readyAttempts = 0;
  var pending = new Map(), tileLayers = [], loadedVectorTiles = new Set();
  var navigationId = '', navigationTimer;
  var openZoom = 15; // Official SDK level 16: show surrounding roads, not only building outlines.
  function $(id) { return document.getElementById(id); }
  // Only local constant geometry enters SVG; provider text still uses textContent.
  function createIcon(kind) {
    var shapes = {
      pin: [['path', { d: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z' }], ['circle', { cx: 12, cy: 10, r: 2.5 }]],
      location: [['circle', { cx: 12, cy: 12, r: 6.5 }], ['circle', { cx: 12, cy: 12, r: 2.5 }], ['path', { d: 'M12 2v3M12 19v3M2 12h3M19 12h3' }]],
      check: [['path', { d: 'm5 12 4.5 4.5L19 7' }]],
      plus: [['path', { d: 'M5 12h14M12 5v14' }]],
      minus: [['path', { d: 'M5 12h14' }]],
      marker: [['path', { d: 'M20 45C16 39 3 29 3 19a17 17 0 0 1 34 0c0 10-13 20-17 26Z' }], ['circle', { cx: 20, cy: 19, r: 6 }]]
    };
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', kind === 'marker' ? '0 0 40 48' : '0 0 24 24');
    svg.setAttribute('class', kind === 'marker' ? 'map-pin' : 'icon');
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    shapes[kind].forEach(function (shape) {
      var node = document.createElementNS('http://www.w3.org/2000/svg', shape[0]);
      Object.keys(shape[1]).forEach(function (key) { node.setAttribute(key, String(shape[1][key])); });
      svg.appendChild(node);
    });
    return svg;
  }
  function transport(message) {
    if (disposed) return false;
    try {
      var serialized = JSON.stringify(message);
      if (window.MizarLocationPicker && typeof window.MizarLocationPicker.postMessage === 'function') window.MizarLocationPicker.postMessage(serialized);
      else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.MizarLocationPicker) window.webkit.messageHandlers.MizarLocationPicker.postMessage(serialized);
      else if (window.parent !== window && /^https?:\/\//.test(parentOrigin || '')) window.parent.postMessage({ mizarLocalMap: true, nonce: new URLSearchParams(location.hash.slice(1)).get('nonce'), message: message }, parentOrigin);
      else return false;
      return true;
    } catch (_) { return false; }
  }
  function request(operation, parameters) {
    if (map && config.sdkUrl) return map.request(operation, parameters);
    return new Promise(function (resolve, reject) {
      if (disposed || completed || !config) { reject(new Error('地图页面已关闭')); return; }
      var queryId = String(++querySequence);
      var timeout = setTimeout(function () {
        pending.delete(queryId);
        transport({ type: 'map-cancel', requestId: config.requestId, documentId: documentId, queryIds: [queryId] });
        reject(new Error('地图服务请求超时，请检查网络'));
      }, 8500);
      pending.set(queryId, { resolve: resolve, reject: reject, timeout: timeout });
      if (!transport({ type: 'map-request', requestId: config.requestId, documentId: documentId, queryId: queryId, operation: operation, parameters: parameters })) {
        clearTimeout(timeout); pending.delete(queryId); reject(new Error('当前宿主未提供地图数据服务'));
      }
    });
  }
  window.__mizarLocalMapReply = function (reply) {
    if (disposed || completed || !reply || reply.documentId !== documentId) return;
    var item = pending.get(String(reply.queryId));
    if (!item) return;
    pending.delete(String(reply.queryId)); clearTimeout(item.timeout);
    if (reply.ok === true) item.resolve(reply.data);
    else item.reject(new Error(typeof reply.error === 'string' ? reply.error.slice(0, 160) : '地图服务暂不可用'));
  };
  function invalidate() {
    ++epoch; clearTimeout(searchTimer); searchTimer = undefined;
    if (map && map.cancelQueries) map.cancelQueries();
    var queryIds = Array.from(pending.keys());
    for (var index = 0; config && index < queryIds.length; index += 16) transport({ type: 'map-cancel', requestId: config.requestId, documentId: documentId, queryIds: queryIds.slice(index, index + 16) });
    pending.forEach(function (item) { clearTimeout(item.timeout); item.reject(new Error('地点查询已更新')); });
    pending.clear();
    return epoch;
  }
  function isCurrent(ticket) { return !disposed && !completed && ticket === epoch; }
  function status(title, message, retry) {
    document.body.dataset.mapStatus = 'visible';
    $('mapStatus').hidden = false; $('mapStatusTitle').textContent = title; $('mapStatusDesc').textContent = message; $('retryBtn').hidden = !retry;
  }
  function selectionEqual(a, b) { return a && b && a.latitude === b.latitude && a.longitude === b.longitude && a.source === b.source && a.name === b.name; }
  function coordinateText(value) { return value.latitude.toFixed(6) + ', ' + value.longitude.toFixed(6); }
  function updateCoordinate() {
    $('coordChip').textContent = selected ? coordinateText(selected) : '请手动选点';
    $('confirmBtn').disabled = !selected || !tilesAvailable || completed;
  }
  function baseItems() {
    // Recentring makes these the same choice; keep one row and its resolved address.
    if (currentPosition && selectionEqual(currentPosition, center)) return [center];
    return (currentPosition ? [currentPosition] : []).concat(selected && center ? [center] : []);
  }
  function render() {
    updateCoordinate();
    var list = $('resultList'); list.replaceChildren();
    if (!items.length) { var empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = keyword ? '没有找到相关地点，换个关键词试试' : '点击或拖动地图选择地点，或搜索地点'; list.appendChild(empty); return; }
    items.forEach(function (item) {
      var row = document.createElement('button'); row.type = 'button'; row.className = 'result-item';
      var checked = selectionEqual(item, selected); row.classList.toggle('active', !!checked); row.setAttribute('aria-pressed', checked ? 'true' : 'false');
      var icon = document.createElement('span'); icon.className = 'result-icon'; icon.setAttribute('aria-hidden', 'true');
      icon.appendChild(createIcon(item.source === 'current-location' ? 'location' : 'pin'));
      var main = document.createElement('span'); main.className = 'result-main';
      var title = document.createElement('span'); title.className = 'result-title'; title.textContent = item.name;
      var desc = document.createElement('span'); desc.className = 'result-address';
      var meters = center ? C.distance(center, item) : 0;
      var distance = meters < 1 ? '' : (meters < 1000 ? Math.round(meters) + 'm' : (meters / 1000).toFixed(1) + 'km') + ' · ';
      desc.textContent = distance + (item.address || ('经纬度：' + coordinateText(item)));
      var check = document.createElement('span'); check.className = 'result-check'; check.setAttribute('aria-hidden', 'true');
      if (checked) check.appendChild(createIcon('check'));
      main.append(title, desc); row.append(icon, main, check);
      row.addEventListener('click', function () {
        invalidate(); userMoved = true; selected = item; center = C.selection(item, { name: item.name, address: item.address, source: 'map-center' });
        map.setView([item.latitude, item.longitude], map.getZoom(), { animate: false }); $('searchStatus').textContent = ''; render();
      });
      list.appendChild(row);
    });
  }
  function viewState() {
    var bounds = map.getBounds();
    return { center: center, zoom: map.getZoom(), bounds: [Math.max(-180, bounds.getWest()), Math.max(-90, bounds.getSouth()), Math.min(180, bounds.getEast()), Math.min(90, bounds.getNorth())] };
  }
  async function reverseSelection(target, ticket) {
    try {
      var data = await request('reverse', { lon: target.longitude, lat: target.latitude, ver: 1 });
      if (!isCurrent(ticket) || target !== center || C.apiError(data)) return;
      if (String(data.status) !== '0' || !data.result) return;
      var component = data.result.addressComponent || {};
      target.address = String(data.result.formatted_address || component.address || '');
      if (target.source !== 'current-location') target.name = String(component.poi || target.name);
      render();
    } catch (_) { /* Keep a truthful coordinate-only selection when reverse lookup fails. */ }
  }
  async function searchAround(explicit, ticket) {
    if (!map || config.mode === 'open') return;
    var view = viewState(), word = keyword, category = activeCategory;
    $('searchStatus').textContent = word ? '正在搜索地点…' : '正在搜索附近地点…';
    try {
      var outcome = await C.search(function (operation, parameters) {
        return isCurrent(ticket) ? request(operation, parameters) : Promise.reject(new Error('地点查询已更新'));
      }, word, category, view);
      if (!isCurrent(ticket)) return;
      $('searchStatus').textContent = '';
      if (outcome.area) {
        var areaPoint = C.point(outcome.area);
        if (!areaPoint) return;
        keyword = ''; $('keywordInput').value = ''; setCategory('');
        var nextZoom = Math.max(3, Math.min(17, Number(outcome.area.level) - 1 || 10));
        map.setView([areaPoint.latitude, areaPoint.longitude], nextZoom, { animate: false });
        selectPoint(areaPoint, 'area-jump', String(outcome.area.name || '目标区域'));
        return;
      }
      items = word ? outcome.items : baseItems().concat(outcome.items);
      if (word && explicit && items.length) {
        selected = items[0]; center = C.selection(selected, { name: selected.name, address: selected.address });
        map.setView([selected.latitude, selected.longitude], map.getZoom(), { animate: false });
      }
      // Debounced suggestions never silently replace a user's selected coordinate.
      if (!word && selected && !items.some(function (item) { return selectionEqual(item, selected); })) selected = center;
      render();
    } catch (error) {
      if (!isCurrent(ticket)) return;
      $('searchStatus').textContent = String(error.message || '地点搜索失败，请稍后重试').slice(0, 160);
      items = baseItems(); render();
    }
  }
  function setCategory(value) {
    activeCategory = value;
    Array.from($('categoryTabs').children).forEach(function (node) { var active = node.dataset.keyword === value; node.classList.toggle('active', active); node.setAttribute('aria-pressed', active ? 'true' : 'false'); });
  }
  function selectPoint(point, source, name) {
    if (disposed || completed || config.mode !== 'choose') return;
    var ticket = invalidate();
    center = C.selection(point, { source: source || 'map-center', name: name || (source === 'map-click' ? '地图点击位置' : '地图中心位置') });
    if (!center) return;
    selected = center; items = baseItems(); render();
    reverseSelection(center, ticket); searchAround(false, ticket);
  }
  function clearSearch() { keyword = ''; $('keywordInput').value = ''; setCategory(''); }
  function updateCurrentPosition(value) {
    var point = C.point(value); if (!point) return;
    currentPosition = C.selection(point, { id: 'current-position', name: '我的当前位置', source: 'current-location' });
    if (currentMarker) currentMarker.setLatLng([point.latitude, point.longitude]);
    else currentMarker = config.sdkUrl ? map.marker(point, true) : L.marker([point.latitude, point.longitude], { interactive: false, icon: L.divIcon({ className: 'current-location-dot', iconSize: [20, 20], iconAnchor: [10, 10] }) }).addTo(map);
    if (!keyword && config.mode === 'choose') { items = baseItems().concat(items.filter(function (item) { return item.source === 'poi'; })); render(); }
  }
  function setLocating(value) {
    locating = value; $('locateBtn').disabled = value;
    $('locateBtn').setAttribute('aria-busy', value ? 'true' : 'false');
    $('locateLabel').textContent = value ? '定位中…' : '回到当前位置';
  }
  var locationQuery = '', locationTimer, locationTicket = 0, locationMove = false;
  window.__mizarMapLocationReply = function (reply) {
    if (!reply || disposed || completed || !config || reply.documentId !== documentId || reply.requestId !== config.requestId || reply.queryId !== locationQuery) return;
    locationQuery = ''; clearTimeout(locationTimer); setLocating(false);
    var point = reply.ok && C.point(reply.data);
    if (!point || reply.data.coordinateSystem !== 'wgs84') { if (locationMove) $('searchStatus').textContent = '定位失败，请检查权限；仍可手动选点'; return; }
    updateCurrentPosition(point);
    if (locationMove && locationTicket === epoch && config.mode === 'choose') {
      clearSearch(); map.setView([point.latitude, point.longitude], map.getZoom(), { animate: false });
      var next = invalidate();
      // 回显和确认共用同一个选点，避免反查地址只更新了地图列表。
      center = currentPosition; selected = center; items = baseItems(); render();
      reverseSelection(center, next); searchAround(false, next);
    }
  };
  function locate(move) {
    if (locating || disposed || completed || !ready || !config) return;
    setLocating(true); locationTicket = epoch; locationMove = move; locationQuery = String(++querySequence);
    var query = locationQuery;
    locationTimer = setTimeout(function () { if (locationQuery !== query) return; locationQuery = ''; setLocating(false); if (move) $('searchStatus').textContent = '定位超时，仍可手动选点'; transport({ type: 'location-cancel', requestId: config.requestId, documentId: documentId, queryId: query }); }, 13000);
    if (!transport({ type: 'locate', requestId: config.requestId, documentId: documentId, queryId: query })) { clearTimeout(locationTimer); locationQuery = ''; setLocating(false); $('searchStatus').textContent = '当前宿主未提供定位能力'; }
  }
  function tileId(coords) { return coords.x + ':' + coords.y + ':' + coords.z; }
  function refreshVisibleTile() {
    if (disposed || completed) return;
    if (config.sdkUrl) tilesAvailable = map.tilesAvailable();
    else {
      var pixel = map.project(map.getCenter(), map.getZoom());
      tilesAvailable = loadedVectorTiles.has(tileId({ x: Math.floor(pixel.x / 256), y: Math.floor(pixel.y / 256), z: map.getZoom() }));
    }
    if (tilesAvailable) { clearTimeout(tileTimer); $('mapStatus').hidden = true; document.body.dataset.mapStatus = 'hidden'; }
    if (ownedContext) ownedContext.refresh();
    updateCoordinate();
  }
  function retryTiles() {
    if (!map) { if (config && config.sdkUrl) startMap(config); else announceReady(); return; }
    loadedVectorTiles.clear(); tilesAvailable = false; updateCoordinate();
    $('tileNotice').hidden = true; status('地图加载中', '正在加载地图底图', false);
    tileLayers.forEach(function (layer) { layer.redraw(); });
    if (map.retry) map.retry();
    clearTimeout(tileTimer); tileTimer = setTimeout(function () { if (!disposed) status('地图暂时无法加载', '请检查网络或地图服务授权后重试', true); }, 10000);
  }
  window.__mizarLocalMapInit = function (value) {
    if (disposed || completed || ready || !value || value.version !== 1 || value.coordinateSystem !== 'WGS84' || value.projection !== 'EPSG:4326' || value.provider !== 'tianditu') return;
    if (typeof value.requestId !== 'string' || !value.requestId || !['choose', 'open', 'context'].includes(value.mode)) { status('地图配置不完整', '请返回后重试', false); return; }
    clearTimeout(readyTimer); config = value;
    $('pageTitle').textContent = String(value.title || (value.mode === 'open' ? '位置信息' : '选择位置')).slice(0, 80);
    document.title = $('pageTitle').textContent;
    document.body.dataset.mode = value.mode;
    $('storeBtn').hidden = value.mode !== 'open';
    $('choosePanel').hidden = value.mode !== 'choose'; $('openPanel').hidden = value.mode !== 'open'; $('centerPin').hidden = value.mode !== 'choose'; $('locateBtn').hidden = value.mode !== 'choose';
    $('openName').textContent = String(value.name || '位置信息'); $('openAddress').textContent = String(value.address || '');
    var initial = C.point(value);
    if (!initial && value.mode === 'open') { status('位置坐标无效', '请返回重新选择位置', false); return; }
    if (typeof value.key !== 'string' || !value.key.trim()) { status('地图服务未配置', '请配置有效地图服务后重试', false); return; }
    startMap(value);
  };
  var starting = false;
  function startMap(value) {
    if (starting || disposed || completed || map) return;
    if (!value.sdkUrl) { initializeMap(value); return; }
    starting = true; status('地图加载中', '正在加载天地图服务', false);
    window.MizarTianditu.load(value).then(function () {
      starting = false; if (!disposed && !completed) initializeMap(value);
    }).catch(function (error) {
      starting = false; if (!disposed && !completed) status('地图服务暂不可用', error.message, true);
    });
  }
  function initializeMap(value) {
    var initial = C.point(value);
    try {
      var vector = C.tileUrl(value.vectorTileUrl, value.key, 'vec'), labels = C.tileUrl(value.labelTileUrl, value.key, 'cva');
      // 默认视口仅用于绘图，不能作为用户的位置或可提交的选点。
      center = C.selection(initial || { longitude: 116.397428, latitude: 39.90923 }, { name: String(value.name || '地图中心位置'), address: String(value.address || '') });
      selected = initial ? center : null;
      if (value.sdkUrl) {
        map = window.MizarTianditu.create('map', center, value.mode === 'context' ? value.zoom : value.mode === 'open' ? openZoom : 16);
        map.on('tileschange', refreshVisibleTile);
        map.on('tileerror', function () {
          refreshVisibleTile();
          if (!tilesAvailable) status('地图服务暂不可用', '请检查网络或地图服务授权后重试', true);
        });
      } else {
      map = L.map('map', { crs: L.CRS.EPSG4326, minZoom: 0, maxZoom: 17, maxBounds: [[-90, -180], [90, 180]], maxBoundsViscosity: 1, inertia: false, zoomAnimation: false, fadeAnimation: false, attributionControl: true }).setView([center.latitude, center.longitude], value.mode === 'context' ? value.zoom : value.mode === 'open' ? openZoom : 16);
      map.attributionControl.setPrefix('Leaflet');
      if (map.zoomControl) {
        var zoomControls = map.zoomControl.getContainer();
        [['.leaflet-control-zoom-in', 'plus', '放大地图'], ['.leaflet-control-zoom-out', 'minus', '缩小地图']].forEach(function (entry) {
          var control = zoomControls.querySelector(entry[0]);
          if (control) { control.replaceChildren(createIcon(entry[1])); control.setAttribute('aria-label', entry[2]); control.setAttribute('title', entry[2]); }
        });
      }
      [{ url: vector, attribution: '© 天地图' }, { url: labels }].forEach(function (entry) {
        var layer = L.tileLayer(entry.url, { tileSize: 256, minZoom: 0, maxZoom: 17, zoomOffset: C.tileZoomOffset, noWrap: true, bounds: [[-90, -180], [90, 180]], attribution: entry.attribution });
        if (entry.url === vector) {
          layer.on('tileload', function (event) { loadedVectorTiles.add(tileId(event.coords)); refreshVisibleTile(); });
          layer.on('tileunload', function (event) { loadedVectorTiles.delete(tileId(event.coords)); });
        }
        layer.on('tileerror', function () {
          if (disposed) return;
          refreshVisibleTile(); $('tileNotice').textContent = '地图数据加载失败，请检查网络或地图服务授权'; $('tileNotice').hidden = false;
          if (!tilesAvailable) status('地图服务暂不可用', '请检查网络或地图服务授权后重试；可以返回，不能在空白底图上确认选点', true);
        });
        tileLayers.push(layer); layer.addTo(map);
      });
      }
      ready = true; items = baseItems(); render();
      map.on('movestart zoomstart', function () { tilesAvailable = false; updateCoordinate(); });
      map.on('moveend zoomend', refreshVisibleTile);
      status('地图加载中', '正在加载地图底图', false);
      tileTimer = setTimeout(function () { if (!disposed && !tilesAvailable) status('地图暂时无法加载', '请检查网络或地图服务授权后重试', true); }, 10000);
      if (value.mode === 'context') {
        ownedContext = window.MizarOwnedMapRenderer.attach(map, !!value.sdkUrl, value, documentId, transport, function () { return !disposed && !completed; }, function () { return tilesAvailable; });
        refreshVisibleTile(); return;
      }
      if (value.mode === 'open') {
        openMarker = value.sdkUrl ? map.marker(center, false) : L.marker([center.latitude, center.longitude], { interactive: false, icon: L.divIcon({ className: 'open-marker', html: createIcon('marker'), iconSize: [44, 52], iconAnchor: [22, 52] }) }).addTo(map);
        return;
      }
      map.on('dragstart', function () { dragging = true; userMoved = true; invalidate(); });
      map.on('moveend', function () {
        if (!dragging) return; dragging = false; clearSearch(); selectPoint(map.getCenter());
      });
      map.on('click', function (event) {
        if (dragging) return; userMoved = true; clearSearch(); map.setView(event.latlng, map.getZoom(), { animate: false }); selectPoint(event.latlng, 'map-click');
      });
      if (initial) { reverseSelection(center, epoch); searchAround(false, epoch); }
      // 原生宿主只在已有定位权限时自动定位；用户仍可主动点击“回到当前位置”。
      if (value.locateOnOpen !== false) locate(!initial && !userMoved);
    } catch (_) { status('地图初始化失败', '本地地图资源或服务配置不可用，请返回重试', false); }
  }
  function finish(type) {
    if (disposed || completed || !config) return;
    if (type === 'success' && (!selected || !tilesAvailable)) return;
    var message = { type: type, requestId: config.requestId, documentId: documentId };
    if (type === 'success') message.payload = C.selection(selected, { name: selected.name, address: selected.address, source: selected.source });
    if (transport(message)) { completed = true; invalidate(); $('confirmBtn').disabled = true; }
  }
  $('confirmBtn').addEventListener('click', function () { finish('success'); });
  $('backBtn').addEventListener('click', function () { finish('cancel'); });
  $('storeBtn').addEventListener('click', function () {
    var destination = config && C.point(config);
    if (!disposed && !completed && map && destination && config.mode === 'open') map.setView([destination.latitude, destination.longitude], openZoom, { animate: false });
  });
  function endNavigation(message) {
    navigationId = ''; clearTimeout(navigationTimer);
    $('navigateBtn').disabled = false; $('navigateBtn').setAttribute('aria-busy', 'false');
    $('navigateLabel').textContent = '导航'; $('navigationStatus').textContent = message;
  }
  window.__mizarLocalMapNavigationReply = function (reply) {
    if (disposed || completed || !config || !navigationId || !reply || reply.documentId !== documentId ||
        reply.requestId !== config.requestId || reply.queryId !== navigationId) return;
    endNavigation(reply.ok ? '已打开地图，返回后可继续查看门店' : (reply.cancelled ? '已取消，可重新选择地图' : String(reply.error || '地图应用未能打开，请重试').slice(0, 160)));
  };
  $('navigateBtn').addEventListener('click', function () {
    if (disposed || completed || navigationId || !config || config.mode !== 'open') return;
    if (!C.point(config)) { endNavigation('门店坐标无效，暂不能导航'); return; }
    if (config.navigationSupported !== true) { endNavigation('请更新应用后使用本机地图导航'); return; }
    navigationId = String(++querySequence);
    $('navigateBtn').disabled = true; $('navigateBtn').setAttribute('aria-busy', 'true');
    $('navigateLabel').textContent = '正在打开…'; $('navigationStatus').textContent = '请选择要使用的地图应用';
    navigationTimer = setTimeout(function () { if (!disposed && !completed && navigationId) endNavigation('未收到地图响应，请返回后重试'); }, 60000);
    // No URL, scheme or mutable map center crosses the bridge: the host uses its original destination.
    if (!transport({ type: 'map-navigate', requestId: config.requestId, documentId: documentId, queryId: navigationId })) endNavigation('当前无法打开地图应用，请重试');
  });
  $('locateBtn').addEventListener('click', function () { locate(true); });
  $('retryBtn').addEventListener('click', retryTiles);
  $('clearSearch').addEventListener('click', function () { if (!ready) return; clearSearch(); var ticket = invalidate(); if (selected) selected = center; items = baseItems(); render(); searchAround(false, ticket); });
  $('searchForm').addEventListener('submit', function (event) { event.preventDefault(); if (!ready) return; keyword = $('keywordInput').value.trim(); setCategory(''); var ticket = invalidate(); $('keywordInput').blur(); searchAround(true, ticket); });
  function inputChanged() {
    if (!ready) return;
    keyword = $('keywordInput').value.trim(); setCategory(''); var ticket = invalidate();
    searchTimer = setTimeout(function () { searchAround(false, ticket); }, 320);
  }
  $('keywordInput').addEventListener('compositionstart', function () { composing = true; });
  $('keywordInput').addEventListener('compositionend', function () { composing = false; inputChanged(); });
  $('keywordInput').addEventListener('input', function () { if (!composing) inputChanged(); });
  Array.from($('categoryTabs').children).forEach(function (node) { node.addEventListener('click', function () { if (!ready) return; keyword = ''; $('keywordInput').value = ''; setCategory(node.dataset.keyword); var ticket = invalidate(); items = baseItems(); render(); searchAround(false, ticket); }); });
  function announceReady() {
    if (disposed || ready || config) return;
    transport({ type: 'map-ready', documentId: documentId });
    if (!ready && ++readyAttempts < 12) readyTimer = setTimeout(announceReady, 400);
    else if (!ready && !config) status('地图连接失败', '当前宿主未完成本地地图初始化，请返回后重试', false);
  }
  function dispose() {
    if (disposed) return; if (locationQuery && config) transport({ type: 'location-cancel', requestId: config.requestId, documentId: documentId, queryId: locationQuery }); clearTimeout(locationTimer); locationQuery = ''; disposed = true; invalidate(); clearTimeout(tileTimer); clearTimeout(readyTimer); clearTimeout(navigationTimer);
    if (ownedContext) ownedContext.dispose();
    if (map) map.remove();
  }
  window.addEventListener('pagehide', dispose, { once: true });
  window.addEventListener('beforeunload', dispose, { once: true });
  announceReady();
})();
