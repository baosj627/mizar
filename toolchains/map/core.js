/* Shared, dependency-free map contract. Kept separate for executable regression tests. */
(function (root) {
  'use strict';
  var CATEGORIES = ['商务楼宇', '银行', '加油站'];
  function number(value) {
    return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value)) ? Number(value) : NaN;
  }
  function point(value) {
    if (!value || typeof value !== 'object') return null;
    var pair = value.lonlat || value.lnglat;
    var source = value.point || value.location || value;
    var lng = pair ? number(String(pair).split(',')[0]) : number(source.longitude ?? source.lng ?? source.lon ?? source.x);
    var lat = pair ? number(String(pair).split(',')[1]) : number(source.latitude ?? source.lat ?? source.y);
    return Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90 ? { longitude: lng, latitude: lat } : null;
  }
  function selection(value, extra) {
    var p = point(value);
    if (!p) return null;
    var result = Object.assign({ id: '', name: '地图选点', address: '', source: 'map-center' }, extra || {}, {
      longitude: p.longitude, latitude: p.latitude,
      wgs84Longitude: p.longitude, wgs84Latitude: p.latitude,
      coordinateSystem: 'WGS84', projection: 'EPSG:4326', provider: 'tianditu'
    });
    if (!['map-center', 'map-click', 'area-jump', 'current-location', 'poi'].includes(result.source)) result.source = 'map-center';
    return result;
  }
  function distance(a, b) {
    var rad = Math.PI / 180;
    var dlat = (a.latitude - b.latitude) * rad;
    var dlng = (a.longitude - b.longitude) * rad;
    var h = Math.sin(dlat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dlng / 2) ** 2;
    return 6378137 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
  }
  function pois(data, center) {
    var seen = new Set();
    return (Array.isArray(data) ? data : []).map(function (item) {
      if (!item || typeof item !== 'object') return null;
      return selection(item, { id: String(item.hotPointID || item.id || ''), name: String(item.name || item.title || item.poiName || '未命名地点'), address: String(item.address || item.addr || item.addressDetail || ''), source: 'poi' });
    }).filter(function (item) {
      if (!item) return false;
      var id = (item.id || item.name) + '|' + item.longitude.toFixed(5) + ',' + item.latitude.toFixed(5);
      if (seen.has(id)) return false;
      seen.add(id); return true;
    }).sort(function (a, b) { return distance(center, a) - distance(center, b); });
  }
  function apiError(data) {
    if (!data || typeof data !== 'object') return '地图服务返回为空';
    if (data.code && data.msg) return String(data.msg).slice(0, 160);
    if (data.status && typeof data.status === 'object' && data.status.infocode !== undefined && Number(data.status.infocode) !== 1000) return String(data.status.cndesc || '地图服务暂不可用').slice(0, 160);
    return '';
  }
  function tileUrl(endpoint, key, layer) {
    var url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || !/^t[0-7]\.tianditu\.gov\.cn$/.test(url.hostname) || url.pathname !== '/' + layer + '_c/wmts' || url.search || url.hash || !['vec', 'cva'].includes(layer)) throw new Error('地图瓦片配置无效');
    return url.href + '?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=' + layer + '&STYLE=default&TILEMATRIXSET=c&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=' + encodeURIComponent(key);
  }
  function searchPost(keyword, view, opts) {
    var post = { keyWord: String(keyword).trim().slice(0, 100), level: Math.max(1, Math.min(18, Math.round(view.zoom + 1))), mapBound: view.bounds.join(','), queryType: opts.type, start: 0, count: opts.count || 20 };
    if (opts.type === 3) { post.pointLonlat = view.center.longitude.toFixed(6) + ',' + view.center.latitude.toFixed(6); post.queryRadius = opts.radius || 5000; }
    if (opts.type === 12) post.specify = String(opts.specify);
    return post;
  }
  async function search(request, keyword, category, view) {
    async function query(word, opts) {
      var data = await request('search', searchPost(word, view, opts));
      var error = apiError(data); if (error) throw new Error(error); return data;
    }
    function safe(promise) { return promise.then(function (data) { return { data: data }; }, function (error) { return { error: error }; }); }
    async function strategies(word, depth) {
      var pair = await Promise.all([safe(query(word, { type: 3, radius: keyword ? 10000 : 5000 })), safe(query(word, { type: 1 }))]);
      var nearby = pair[0].data; var city = pair[1].data;
      if (keyword && city && Number(city.resultType) === 3 && point(city.area)) return { area: city.area };
      // The live nearby service can return generic surrounding POIs even when a
      // keyword is supplied. Prefer the actual keyword/category search results.
      var rows = pois(city && city.pois, view.center);
      if (rows.length) return { items: rows };
      rows = pois(nearby && nearby.pois, view.center).filter(function (item) { return item.name.includes(word) || item.address.includes(word); });
      if (rows.length) return { items: rows };
      if (city && Number(city.resultType) === 2) {
        var first = city.statistics && city.statistics.priorityCitys && city.statistics.priorityCitys[0];
        if (first && /^\d{1,12}$/.test(String(first.adminCode))) return { items: pois((await query(word, { type: 12, specify: first.adminCode })).pois, view.center) };
      }
      var suggests = city && (city.suggests || city.result && city.result.suggests);
      if (depth < 1 && Array.isArray(suggests) && suggests[0] && suggests[0].name && String(suggests[0].name) !== word) return strategies(String(suggests[0].name), depth + 1);
      if (!city && !nearby) throw pair[1].error || pair[0].error || new Error('地点搜索失败');
      return { items: [] };
    }
    if (keyword || category) return strategies(keyword || category, 0);
    var results = await Promise.all(CATEGORIES.map(function (word) { return safe(query(word, { type: 3, count: 10 })); }));
    var items = pois(results.flatMap(function (item) { return item.data && Array.isArray(item.data.pois) ? item.data.pois : []; }), view.center);
    if (!items.length && results.every(function (item) { return item.error; })) throw results[0].error;
    return { items: items };
  }
  root.MizarLocalMapCore = { point: point, selection: selection, distance: distance, pois: pois, apiError: apiError, tileUrl: tileUrl, searchPost: searchPost, search: search, categories: CATEGORIES, tileZoomOffset: 1 };
})(typeof window === 'undefined' ? globalThis : window);
