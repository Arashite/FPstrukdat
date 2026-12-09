// app.js — Entry point: menghubungkan event UI ↔ state ↔ API ↔ peta/panel.

import * as S from './state.js';
import { fetchCompare, fetchRoute, searchLocation } from './api.js';
import { fitAll, initMap, panToLocation, renderMarkers, renderRoute } from './map.js';
import { renderInputs, renderResultPanel, renderSearchResults } from './panels.js';

const $ = (id) => document.getElementById(id);

function render() {
  renderInputs(S.state, {
    onMove: (id, dir) => { S.moveDestination(id, dir); render(); },
    onRemove: (id) => { S.removeDestination(id); render(); },
    onRetry: () => runAction(S.state.lastAction || 'greedy'),
    onConfirmReset: () => { renderSearchResults([], null); S.reset(); render(); },
    onCancelReset: () => { S.cancelReset(); render(); },
  });
  renderMarkers(S.state);
  renderRoute(S.state);
  renderResultPanel(S.state, {
    onShowMethod: (method) => { S.showCompareMethod(method); render(); fitAll(); },
  });

  const can = S.canCalculate();
  $('btn-ordered').disabled = !can;
  $('btn-greedy').disabled = !can;
  $('btn-compare').disabled = !can;
  $('btn-fit').disabled = !S.state.start && S.state.destinations.length === 0;
  $('btn-reset').disabled = S.state.status === 'LOADING';

  const activeMethod = !S.state.isStale && S.state.result ? S.state.result.method : null;
  $('btn-ordered').classList.toggle('active-action', !S.state.compare && activeMethod === 'ordered');
  $('btn-greedy').classList.toggle('active-action', !S.state.compare && activeMethod === 'greedy');
  $('btn-compare').classList.toggle('active-action', Boolean(S.state.compare && !S.state.isStale));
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
      S.setRouteResult(await fetchRoute(S.state, action));
    }
    render();
    fitAll();
  } catch (err) {
    S.setError(err.message);
    render();
  }
}

initMap((lat, lng) => { S.handleMapClick(lat, lng); render(); });

$('btn-change-start').onclick = () => { S.beginSelectStart(); render(); };
$('btn-ordered').onclick = () => runAction('ordered');
$('btn-greedy').onclick = () => runAction('greedy');
$('btn-compare').onclick = () => runAction('compare');
$('btn-fit').onclick = () => fitAll();
$('btn-reset').onclick = () => {
  if (S.requestReset()) renderSearchResults([], null);
  render();
};

// Lipat / buka panel kiri ala Google Maps
$('btn-toggle-panel').onclick = () => {
  const collapsed = $('panel-shell').classList.toggle('collapsed');
  $('btn-toggle-panel').textContent = collapsed ? '›' : '‹';
};

// Ganti moda kampus (Motor/Sepeda ↔ Pejalan Kaki); jika hasil sudah ada, otomatis hitung ulang!
document.querySelectorAll('.pill[data-profile]').forEach((btn) => {
  btn.onclick = () => {
    const hadResult = Boolean((S.state.result || S.state.compare) && !S.state.isStale);
    const prevAction = S.state.lastAction;
    if (!S.setProfile(btn.dataset.profile)) return;
    render();
    if (hadResult && prevAction && S.canCalculate()) {
      runAction(prevAction);
    }
  };
});

// Cari lokasi via Nominatim hanya saat tombol Cari ditekan (submit), bukan on-keypress.
$('search-form').onsubmit = async (e) => {
  e.preventDefault();
  if (S.state.status === 'LOADING') return;
  const btn = $('btn-search');
  btn.disabled = true;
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
    btn.disabled = S.state.status === 'LOADING';
  }
};

render();
