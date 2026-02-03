const metricLabels = {
  clientes: 'Clientes',
  clientes_em_atraso: 'Clientes em Atraso',
  limite_total: 'Limite Total',
  limite_disponivel_total: 'Limite Disponivel',
  recebiveis_total: 'Recebiveis',
  saldo_total: 'Saldo Total',
  taxa_atraso: 'Taxa de Atraso',
  days_overdue_avg: 'Dias em Atraso (Media)',
};

const metricIsCurrency = (metric) => ['limite_total', 'saldo_total', 'limite_disponivel_total', 'recebiveis_total'].includes(metric);
const metricIsPercent = (metric) => ['taxa_atraso'].includes(metric);
const metricIsCount = (metric) => ['clientes', 'clientes_em_atraso'].includes(metric);

const numberFmt = new Intl.NumberFormat('pt-BR');
const currencyFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

function formatValue(metric, value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  if (metricIsPercent(metric)) return `${(value * 100).toFixed(1)}%`;
  if (metricIsCurrency(metric)) {
    // Tratar valores negativos de forma visualmente clara
    if (value < 0) return `(${currencyFmt.format(Math.abs(value))})`;
    return currencyFmt.format(value);
  }
  if (metric === 'days_overdue_avg') return value.toFixed(1);
  return numberFmt.format(value);
}

function computeBreaks(values, steps = 6) {
  const clean = values.filter((v) => v !== null && v !== undefined && !Number.isNaN(v));
  if (!clean.length) return [];
  clean.sort((a, b) => a - b);
  const breaks = [];
  for (let i = 1; i < steps; i += 1) {
    const idx = Math.floor((clean.length * i) / steps);
    breaks.push(clean[Math.min(idx, clean.length - 1)]);
  }
  return breaks;
}

function colorForValue(value, breaks) {
  const colors = ['#edf8fb', '#ccece6', '#99d8c9', '#66c2a4', '#2ca25f', '#006d2c'];
  if (value === null || value === undefined || Number.isNaN(value)) return '#e0e0e0';
  for (let i = 0; i < breaks.length; i += 1) {
    if (value <= breaks[i]) return colors[i];
  }
  return colors[colors.length - 1];
}

const state = {
  view: 'uf',
  metric: 'clientes',
  source: 'all',
  data: null,
  geo: null,
  map: null,
  geoLayer: null,
  dddLayer: null,
  legend: null,
};

function getActiveData() {
  if (!state.data) return null;
  if (state.source === 'all') return state.data;
  if (state.data.by_source && state.data.by_source[state.source]) {
    return state.data.by_source[state.source];
  }
  return state.data;
}

function initMap() {
  state.map = L.map('map', { zoomControl: true }).setView([-14.2, -51.9], 4);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: 'Map data © OpenStreetMap contributors',
    maxZoom: 18,
  }).addTo(state.map);

  state.legend = L.control({ position: 'bottomright' });
  state.legend.onAdd = function onAdd() {
    const div = L.DomUtil.create('div', 'legend');
    div.innerHTML = '<strong>Legenda</strong><div id="legendRows"></div>';
    return div;
  };
  state.legend.addTo(state.map);
}

function updateLegend(breaks, metric) {
  const legendRows = document.getElementById('legendRows');
  if (!legendRows) return;
  legendRows.innerHTML = '';

  const colors = ['#edf8fb', '#ccece6', '#99d8c9', '#66c2a4', '#2ca25f', '#006d2c'];
  const labels = [];

  if (!breaks.length) return;

  let prev = null;
  for (let i = 0; i < breaks.length; i += 1) {
    const current = breaks[i];
    const range = prev === null
      ? `<= ${formatValue(metric, current)}`
      : `${formatValue(metric, prev)} - ${formatValue(metric, current)}`;
    labels.push(range);
    prev = current;
  }
  labels.push(`> ${formatValue(metric, breaks[breaks.length - 1])}`);

  labels.forEach((label, idx) => {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<span class="swatch" style="background:${colors[idx]}"></span><span>${label}</span>`;
    legendRows.appendChild(row);
  });
}

function buildChoropleth() {
  if (state.geoLayer) {
    state.geoLayer.remove();
  }
  if (state.dddLayer) {
    state.dddLayer.remove();
  }

  const activeData = getActiveData();
  if (!activeData) return;

  const metric = state.metric;
  const values = state.geo.features.map((feature) => {
    const uf = feature.properties.uf;
    const regiao = feature.properties.regiao;
    return state.view === 'uf'
      ? activeData.uf[uf]?.[metric]
      : activeData.regiao[regiao]?.[metric];
  });
  const breaks = computeBreaks(values);

  state.geoLayer = L.geoJSON(state.geo, {
    style: (feature) => {
      const uf = feature.properties.uf;
      const regiao = feature.properties.regiao;
      const value = state.view === 'uf'
        ? activeData.uf[uf]?.[metric]
        : activeData.regiao[regiao]?.[metric];
      return {
        weight: 1,
        color: '#555',
        fillColor: colorForValue(value, breaks),
        fillOpacity: 0.75,
      };
    },
    onEachFeature: (feature, layer) => {
      const uf = feature.properties.uf;
      const regiao = feature.properties.regiao;
      const estado = feature.properties.estado;
      const value = state.view === 'uf'
        ? activeData.uf[uf]?.[metric]
        : activeData.regiao[regiao]?.[metric];
      const label = state.view === 'uf'
        ? `${estado} (${uf})`
        : `${regiao} - ${estado} (${uf})`;
      layer.bindTooltip(`${label}<br>${metricLabels[metric]}: ${formatValue(metric, value)}`);
    },
  });

  state.geoLayer.addTo(state.map);
  updateLegend(breaks, metric);
}

function buildDDD() {
  if (state.geoLayer) {
    state.geoLayer.remove();
  }
  if (state.dddLayer) {
    state.dddLayer.remove();
  }

  const activeData = getActiveData();
  if (!activeData) return;

  const metric = state.metric;
  const values = activeData.ddd
    .map((row) => row[metric])
    .filter((v) => v !== null && v !== undefined && !Number.isNaN(v));
  const min = Math.min(...values);
  const max = Math.max(...values);

  state.dddLayer = L.layerGroup();
  activeData.ddd.forEach((row) => {
    if (row.lat === null || row.lon === null) return;
    const val = row[metric] ?? 0;
    const radius = 4 + (max > min ? (val - min) / (max - min) * 16 : 4);
    const marker = L.circleMarker([row.lat, row.lon], {
      radius,
      color: '#0b7285',
      weight: 1,
      fillColor: '#0b7285',
      fillOpacity: 0.6,
    });
    const title = row.ddd_regiao_aprox || `DDD ${row.ddd}`;
    marker.bindTooltip(`${title}<br>${metricLabels[metric]}: ${formatValue(metric, val)}`);
    marker.addTo(state.dddLayer);
  });

  state.dddLayer.addTo(state.map);
  updateLegend(computeBreaks(values), metric);
}

function updateSummary() {
  const activeData = getActiveData();
  if (!activeData) return;

  const metric = state.metric;
  let items = [];
  if (state.view === 'uf') {
    items = Object.values(activeData.uf);
  } else if (state.view === 'regiao') {
    items = Object.values(activeData.regiao);
  } else {
    items = activeData.ddd;
  }

  const summary = document.getElementById('summary');

  // Para taxa de atraso e médias, calcular corretamente em vez de somar
  if (metric === 'taxa_atraso') {
    const totalClientes = items.reduce((acc, row) => acc + (row.clientes || 0), 0);
    const totalEmAtraso = items.reduce((acc, row) => acc + (row.clientes_em_atraso || 0), 0);
    const taxaReal = totalClientes > 0 ? totalEmAtraso / totalClientes : 0;
    summary.innerHTML = `Taxa de Atraso: <strong>${formatValue(metric, taxaReal)}</strong> (${totalEmAtraso} de ${totalClientes} clientes)`;
  } else if (metric === 'days_overdue_avg') {
    const totalClientes = items.reduce((acc, row) => acc + (row.clientes || 0), 0);
    const somaMediaPonderada = items.reduce((acc, row) => acc + (row[metric] || 0) * (row.clientes || 0), 0);
    const mediaReal = totalClientes > 0 ? somaMediaPonderada / totalClientes : 0;
    summary.innerHTML = `${metricLabels[metric]}: <strong>${formatValue(metric, mediaReal)}</strong>`;
  } else {
    const total = items.reduce((acc, row) => acc + (row[metric] || 0), 0);
    summary.innerHTML = `Total (${metricLabels[metric]}): <strong>${formatValue(metric, total)}</strong>`;
  }
}

function updateTable() {
  const activeData = getActiveData();
  if (!activeData) return;

  const metric = state.metric;
  let rows = [];
  if (state.view === 'uf') {
    rows = Object.values(activeData.uf).map((r) => ({
      label: `${r.estado} (${r.uf})`,
      value: r[metric] ?? 0,
    }));
  } else if (state.view === 'regiao') {
    rows = Object.values(activeData.regiao).map((r) => ({
      label: r.regiao,
      value: r[metric] ?? 0,
    }));
  } else {
    rows = activeData.ddd.map((r) => ({
      label: r.ddd_regiao_aprox || `DDD ${r.ddd}`,
      value: r[metric] ?? 0,
    }));
  }

  rows.sort((a, b) => b.value - a.value);
  const top = rows.slice(0, 10);

  const table = document.getElementById('table');
  table.innerHTML = `
    <thead>
      <tr>
        <th>Local</th>
        <th>${metricLabels[metric]}</th>
      </tr>
    </thead>
    <tbody>
      ${top.map((row) => `<tr><td>${row.label}</td><td>${formatValue(metric, row.value)}</td></tr>`).join('')}
    </tbody>
  `;
}

function updateView() {
  if (state.view === 'ddd') {
    buildDDD();
  } else {
    buildChoropleth();
  }
  updateSummary();
  updateTable();
}

async function boot() {
  initMap();
  if (window.MAPA_DATA && window.MAPA_GEO) {
    state.data = window.MAPA_DATA;
    state.geo = window.MAPA_GEO;
  } else {
    const [dataResp, geoResp] = await Promise.all([
      fetch('data.json'),
      fetch('ibge_estados.geojson'),
    ]);
    state.data = await dataResp.json();
    state.geo = await geoResp.json();
  }

  const sourceSelect = document.getElementById('sourceSelect');
  const sources = state.data.sources || Object.keys(state.data.by_source || {});
  const sortedSources = sources.slice().sort((a, b) => a.localeCompare(b));
  sourceSelect.innerHTML = ['<option value=\"all\">Todos</option>']
    .concat(sortedSources.map((s) => `<option value=\"${s}\">${s}</option>`))
    .join('');
  sourceSelect.addEventListener('change', (event) => {
    state.source = event.target.value;
    updateView();
  });

  document.getElementById('viewSelect').addEventListener('change', (event) => {
    state.view = event.target.value;
    updateView();
  });
  document.getElementById('metricSelect').addEventListener('change', (event) => {
    state.metric = event.target.value;
    updateView();
  });

  updateView();
}

boot();
