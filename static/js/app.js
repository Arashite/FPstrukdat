// app.js — Entry point: menghubungkan event UI ↔ state ↔ API ↔ peta/panel.

import * as S from './state.js';
import { fetchCompare, fetchRoute, searchLocation } from './api.js';
import {
  fitAll,
  getAnimState,
  initMap,
  panToLocation,
  pauseAnimation,
  playAnimation,
  renderMarkers,
  renderRoute,
  resetAnimation,
  setAnimSpeed,
} from './map.js';
import {
  renderAlgoPanel,
  renderAnimControls,
  renderComparePanel,
  renderInputs,
  renderRoutePanel,
  renderSearchResults,
  renderTabs,
} from './panels.js';

const $ = (id) => document.getElementById(id);

const animHandlers = {
  onPlay: () => playAnimation(),
  onPause: () => pauseAnimation(),
  onResetAnim: () => resetAnimation(),
  onSpeed: (sp) => setAnimSpeed(sp),
};

const routeHandlers = {
  ...animHandlers,
  onStartSim: () => {
    resetAnimation(false);
    S.startSimulation();
    render();
  },
  onStepSim: (delta) => {
    S.stepSimulation(delta);
    render();
  },
  onStopSim: () => {
    S.stopSimulation();
    render();
  },
};

/** Update khusus kotak kontrol animasi tanpa me-render ulang seluruh peta. */
function updateAnimUI() {
  renderAnimControls(S.state, getAnimState(), animHandlers);
}

/** Render ulang seluruh tampilan dari state. */
function render() {
  renderInputs(S.state, {
    onMove: (id, dir) => { S.moveDestination(id, dir); render(); },
    onRemove: (id) => { S.removeDestination(id); render(); },
    onRetry: () => runAction(S.state.lastAction || 'route'),
    onConfirmReset: () => { renderSearchResults([], null); S.reset(); render(); },
    onCancelReset: () => { S.cancelReset(); render(); },
  });
  renderMarkers(S.state);
  renderRoute(S.state);
  renderTabs(S.state);
  renderRoutePanel(S.state, getAnimState(), routeHandlers);
  renderComparePanel(S.state, {
    onShowMethod: (method) => { S.showCompareMethod(method); render(); fitAll(); },
    onStartSim: routeHandlers.onStartSim,
  });
  renderAlgoPanel(S.state);

  const can = S.canCalculate();
  $('btn-route').disabled = !can;
  $('btn-compare').disabled = !can;
  $('btn-fit').disabled = !S.state.start && S.state.destinations.length === 0;
  $('btn-reset').disabled = S.state.status === 'LOADING' || S.state.status === 'SIMULATING';
}

async function runAction(action) {
  if (!S.canCalculate()) return;
  renderSearchResults([], null);
  S.startLoading(action);
  render();
  try {
    if (action === 'compare') {
      S.setCompareResult(await fetchCompare(S.state));
    } else {
      S.setRouteResult(await fetchRoute(S.state));
    }
    render();
    fitAll();
  } catch (err) {
    S.setError(err.message);
    render();
  }
}

initMap(
  (lat, lng) => { S.handleMapClick(lat, lng); render(); },
  () => updateAnimUI(),
);

$('btn-change-start').onclick = () => { S.beginSelectStart(); render(); };
$('btn-route').onclick = () => runAction('route');
$('btn-compare').onclick = () => runAction('compare');
$('btn-fit').onclick = () => fitAll();
$('btn-reset').onclick = () => {
  if (S.requestReset()) renderSearchResults([], null);
  render();
};

// FR-20: Cari lokasi via Nominatim hanya saat tombol Cari ditekan (submit), bukan on-keypress.
$('search-form').onsubmit = async (e) => {
  e.preventDefault();
  if (S.state.status === 'LOADING' || S.state.status === 'SIMULATING') return;
  const btn = $('btn-search');
  btn.disabled = true;
  btn.textContent = '...';
  S.setNotice(null, null);
  try {
    const items = await searchLocation($('search-input').value);
    renderSearchResults(items, (picked) => {
      renderSearchResults([], null);
      panToLocation(picked.lat, picked.lng);
      S.handleMapClick(picked.lat, picked.lng);
      render();
    });
  } catch (err) {
    renderSearchResults([], null);
    S.setNotice('warning', err.message);
    render();
  } finally {
    btn.disabled = S.state.status === 'LOADING' || S.state.status === 'SIMULATING';
    btn.textContent = 'Cari';
  }
};

document.querySelectorAll('input[name="mode"]').forEach((r) => {
  r.onchange = () => S.setMode(r.value);
});
document.querySelectorAll('.tab').forEach((btn) => {
  btn.onclick = () => { S.setTab(btn.dataset.tab); render(); };
});

render();
