// map.js — Leaflet full-screen: marker, garis berwarna per ruas, label jarak, & animasi titik kurir.

const ITS_CENTER = [-7.2819, 112.7951]; // Kampus ITS Sukolilo [lat, lng]

export const LEG_COLORS = ['#2563EB', '#DB2777', '#16A34A', '#EA580C', '#7C3AED', '#0D9488', '#DC2626', '#4F46E5', '#CA8A04', '#0284C7'];

let map;
const routeLayer = L.layerGroup();
const labelLayer = L.layerGroup();
const markerLayer = L.layerGroup();
const courierLayer = L.layerGroup();

const courier = { pts: [], lens: [], total: 0, dist: 0, pause: 0, lastTs: null, rafId: null, marker: null, key: '' };

/** KONVERSI KOORDINAT (satu-satunya di frontend): OSRM/GeoJSON [lng, lat] → Leaflet [lat, lng]. */
const toLatLngs = (coords) => coords.map(([lng, lat]) => [lat, lng]);
const fmtDist = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`);

export function initMap(onClick) {
  map = L.map('map', { zoomControl: false }).setView(ITS_CENTER, 16);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  [routeLayer, labelLayer, markerLayer, courierLayer].forEach((l) => l.addTo(map));
  map.on('click', (e) => onClick(e.latlng.lat, e.latlng.lng));
}

function pinIcon(text, cls = '') {
  return L.divIcon({ className: '', html: `<div class="pin ${cls}">${text}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] });
}

/** Gambar marker Start (S) dan tujuan bernomor sesuai urutan kunjungan aktual. */
export function renderMarkers(state) {
  markerLayer.clearLayers();
  if (state.start) {
    L.marker([state.start.lat, state.start.lng], { icon: pinIcon('S', 'start'), title: 'Titik awal (S)', zIndexOffset: 200 }).addTo(markerLayer);
  }
  const order = state.result && !state.isStale ? state.result.visit_order : null;
  state.destinations.forEach((d, i) => {
    const num = order ? order.indexOf(d.id) + 1 : i + 1;
    L.marker([d.lat, d.lng], { icon: pinIcon(num), title: `Tujuan ${d.label}`, zIndexOffset: 150 }).addTo(markerLayer);
  });
}

/** Hitung panjang tiap segmen & interpolasi titik pada jarak tertentu sepanjang garis. */
function segmentLens(pts) {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  return { lens, total: lens.reduce((a, b) => a + b, 0) };
}

function pointAt(pts, lens, dist) {
  let acc = 0;
  for (let i = 0; i < lens.length; i += 1) {
    if (acc + lens[i] >= dist && lens[i] > 0) {
      const t = (dist - acc) / lens[i];
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
    }
    acc += lens[i];
  }
  return pts[pts.length - 1];
}

/** Gambar polyline berwarna per ruas + badge jarak di tengah ruas + animasi kurir otomatis. */
export function renderRoute(state) {
  routeLayer.clearLayers();
  labelLayer.clearLayers();
  if (!state.result) { stopCourier(); courier.key = ''; return; }

  const legPaths = state.result.legs.map((leg) => toLatLngs(leg.coordinates));
  const fullPath = legPaths.flat();

  if (state.isStale) {
    L.polyline(fullPath, { color: '#94A3B8', weight: 4, dashArray: '6 8' }).addTo(routeLayer);
    stopCourier();
    courier.key = '';
    return;
  }

  state.result.legs.forEach((leg, i) => {
    const pts = legPaths[i];
    if (pts.length < 2) return;
    const color = LEG_COLORS[i % LEG_COLORS.length];
    L.polyline(pts, { color: '#FFF', weight: 8, opacity: 0.9, lineCap: 'round' }).addTo(routeLayer);
    L.polyline(pts, { color, weight: 5, opacity: 0.92, lineCap: 'round' }).addTo(routeLayer);

    const { lens, total } = segmentLens(pts);
    const mid = pointAt(pts, lens, total / 2);
    const tag = fmtDist(leg.distance_m);
    const tip = `${state.labels[leg.from_id] ?? leg.from_id} → ${state.labels[leg.to_id] ?? leg.to_id}: ${tag}`;
    const icon = L.divIcon({ className: '', html: `<span class="dist-tag" title="${tip}">${tag}</span>`, iconSize: [0, 0] });
    L.marker(mid, { icon, interactive: false, zIndexOffset: 50 }).addTo(labelLayer);
  });

  const key = `${state.result.mode}:${state.result.profile}:${state.result.total_distance_m}:${state.result.visit_order}`;
  if (key !== courier.key) {
    courier.key = key;
    startCourier(fullPath);
  }
}

export function fitAll() {
  const bounds = L.featureGroup([...markerLayer.getLayers(), ...routeLayer.getLayers()]).getBounds();
  if (!bounds.isValid()) return;
  const open = window.innerWidth > 720 && !document.getElementById('panel-shell')?.classList.contains('collapsed');
  map.fitBounds(bounds, { paddingTopLeft: [open ? 405 : 40, 40], paddingBottomRight: [56, 40] });
}

export const panToLocation = (lat, lng) => map.setView([lat, lng], 16);

/** Batas area peta saat ini (west,north,east,south) untuk memprioritaskan saran pencarian sekitar peta. */
export function getViewbox() {
  const b = map.getBounds();
  return `${b.getWest().toFixed(4)},${b.getNorth().toFixed(4)},${b.getEast().toFixed(4)},${b.getSouth().toFixed(4)}`;
}

// --- Animasi titik kurir otomatis (ala Contoh.gif) ---
function stopCourier() {
  if (courier.rafId != null) cancelAnimationFrame(courier.rafId);
  courier.rafId = courier.lastTs = courier.marker = null;
  courierLayer.clearLayers();
}

function tickCourier(ts) {
  if (courier.lastTs != null) {
    const dt = Math.min((ts - courier.lastTs) / 1000, 0.1);
    if (courier.pause > 0) {
      if ((courier.pause -= dt) <= 0) courier.dist = 0;
    } else if ((courier.dist += (courier.total / 8) * dt) >= courier.total) {
      courier.dist = courier.total;
      courier.pause = 1.0;
    }
    courier.marker?.setLatLng(pointAt(courier.pts, courier.lens, courier.dist));
  }
  courier.lastTs = ts;
  courier.rafId = requestAnimationFrame(tickCourier);
}

function startCourier(pts) {
  stopCourier();
  const { lens, total } = segmentLens(pts);
  if (pts.length < 2 || total <= 0) return;
  Object.assign(courier, { pts, lens, total, dist: 0, pause: 0 });
  const icon = L.divIcon({ className: '', html: '<div class="courier-dot"></div>', iconSize: [14, 14], iconAnchor: [7, 7] });
  courier.marker = L.marker(pts[0], { icon, interactive: false, zIndexOffset: 900 }).addTo(courierLayer);
  courier.rafId = requestAnimationFrame(tickCourier);
}
