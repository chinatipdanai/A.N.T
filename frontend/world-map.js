const mapSvg = document.querySelector('#map-geography');
const fullMap = [0, 0, 1000, 500];
let mapBounds = fullMap;
let homeMapBounds = fullMap;
const minMapWidth = 12;
let mapDrag;
let suppressMapClick = false;
let zoomPins;
const zoomPinRequests = new Map();
const zoomPinWidth = 500;

function setMapBounds(bounds) {
 mapBounds = bounds;
 mapSvg.setAttribute('viewBox', bounds.join(' '));
 mapSvg.style.setProperty('--pin-radius', `${bounds[2] / 115}px`);
 $('#map-zoom-in').disabled = bounds[2] <= minMapWidth;
 $('#map-zoom-out').disabled = bounds[2] >= 1000;
 updateZoomPins();
}

function moveMap(x, y, width, height) {
 setMapBounds([
  Math.max(0, Math.min(1000 - width, x)),
  Math.max(0, Math.min(500 - height, y)),
  width, height
 ]);
}

function zoomMap(factor, center) {
 const [x, y, width, height] = mapBounds;
 const [cx, cy] = center || [x + width / 2, y + height / 2];
 const nextWidth = Math.min(1000, Math.max(minMapWidth, width * factor));
 const nextHeight = nextWidth / 2;
 moveMap(cx - nextWidth / 2, cy - nextHeight / 2, nextWidth, nextHeight);
}

mapSvg.addEventListener('pointerdown', event => {
 if (mapDrag || !event.isPrimary || event.button !== 0) return;
 suppressMapClick = false;
 if (mapBounds[2] === fullMap[2]) return;
 const screen = mapSvg.getScreenCTM();
 if (!screen) return;
 mapDrag = {id: event.pointerId, x: event.clientX, y: event.clientY, scale: screen.a, bounds: mapBounds};
});

mapSvg.addEventListener('pointermove', event => {
 if (mapDrag?.id !== event.pointerId) return;
 const dx = event.clientX - mapDrag.x, dy = event.clientY - mapDrag.y;
 if (!suppressMapClick) {
  if (Math.hypot(dx, dy) < 6) return;
  suppressMapClick = true;
  mapSvg.setPointerCapture(event.pointerId);
  mapSvg.classList.add('is-panning');
 }
 const [x, y, width, height] = mapDrag.bounds;
 moveMap(x - dx / mapDrag.scale, y - dy / mapDrag.scale, width, height);
});

function endMapDrag(event) {
 if (mapDrag?.id !== event.pointerId) return;
 mapDrag = undefined;
 mapSvg.classList.remove('is-panning');
}

for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
 mapSvg.addEventListener(event, endMapDrag);
}
mapSvg.addEventListener('pointerleave', event => {
 if (!mapSvg.hasPointerCapture(event.pointerId)) endMapDrag(event);
});
mapSvg.addEventListener('click', event => {
 if (suppressMapClick && event.detail) {
  event.preventDefault();
  event.stopPropagation();
 }
}, true);

mapSvg.addEventListener('keydown', event => {
 const directions = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
 const direction = directions[event.key];
 if (!direction || mapBounds[2] === fullMap[2]) return;
 event.preventDefault();
 const [x, y, width, height] = mapBounds;
 moveMap(x + direction[0] * width / 8, y + direction[1] * height / 8, width, height);
});

mapSvg.addEventListener('wheel', event => {
 event.preventDefault();
 const screen = mapSvg.getScreenCTM();
 if (!screen || mapDrag) return;
 const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(screen.inverse());
 const [x, y, width] = mapBounds;
 const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? mapSvg.clientHeight : 1);
 const nextWidth = Math.min(1000, Math.max(minMapWidth, width * Math.exp(delta * 0.002)));
 const ratio = nextWidth / width;
 moveMap(point.x - (point.x - x) * ratio, point.y - (point.y - y) * ratio, nextWidth, nextWidth / 2);
}, {passive: false});

function showMapRecords(visible) {
 const button = $('#map-toggle-records');
 $('#map-records').hidden = !visible;
 button.setAttribute('aria-expanded', String(visible));
 button.textContent = visible ? 'Hide list' : 'Show list';
}

function showExplorerLayout(layout) {
 const isMap = layout === 'map' || layout === 'globe';
 const isGraph = layout === 'graph';
 if (!isMap) zoomPins = undefined;
 document.body.dataset.layout = layout;
 document.body.classList.toggle('map-layout', isMap);
 $('#world-map').hidden = !isMap;
 mapSvg.toggleAttribute('hidden', layout === 'globe');
 globeCanvas.hidden = layout !== 'globe';
 $('#globe-layers').hidden = layout !== 'globe';
 $('#analytics').hidden = isGraph || isMap;
 $('#graph').toggleAttribute('hidden', !isGraph);
 $('#fit').hidden = !isGraph;
 $('#pause').hidden = !isGraph;
 document.querySelectorAll('[data-layout]').forEach(button => {
  button.setAttribute('aria-pressed', String(button.dataset.layout === layout));
 });
}

function clearWorldMap() {
 zoomPins = undefined;
 clearGlobe();
 $('#world-map').inert = true;
 $('#map-countries').replaceChildren();
 $('#map-markers').replaceChildren();
 $('#map-list').replaceChildren();
 $('#map-list-title').textContent = '';
 $('#map-show-all').hidden = true;
}

function mapAction(node, label, activate) {
 node.setAttribute('role', 'button');
 node.setAttribute('tabindex', '0');
 node.setAttribute('aria-label', label);
 el('title', {}, node).textContent = label;
 node.onclick = activate;
 node.onkeydown = event => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  activate();
 };
}

async function updateZoomPins() {
 const state = zoomPins;
 if (!state) return;
 const [x, y, width, height] = mapBounds;
 const layer = $('#map-markers');
 layer.toggleAttribute('hidden', width > zoomPinWidth);
 if (width > zoomPinWidth) return;
 if (!state.groups) {
  if (state.loading) return;
  state.loading = true;
  const {continent} = state;
  const request = new URLSearchParams({map_points: '1', all: '1'});
  if (continent) request.set('continent', continent);
  if (!zoomPinRequests.has(continent)) zoomPinRequests.set(continent, getJSON('/collaborations?' + request));
  try {
   const body = await zoomPinRequests.get(continent);
   state.groups = groupMapLocations(body.items.map(item => ({
    ...item, name: item.label, summary: `${item.publication_count} joint publications`,
    drill: {...state.scope, country: item.country, institution: item.id, institution_name: item.label}
   })));
  } catch (error) {
   zoomPinRequests.delete(continent);
   if (zoomPins === state) $('#network-caption').textContent = error.message;
   return;
  } finally {
   state.loading = false;
  }
  if (zoomPins === state) updateZoomPins();
  return;
 }
 const visible = [...state.groups.values()].filter(point => point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height);
 const signature = visible.map(point => `${point.x},${point.y}`).join(';');
 if (state.signature === signature) return;
 state.signature = signature;
 drawMapPins(visible, null, state.showRecords);
}

function groupMapLocations(records) {
 const groups = new Map();
 for (const record of records) {
  if (!record.location) continue;
  const {latitude, longitude} = record.location;
  const x = 500 + longitude * 25 / 9, y = 250 - latitude * 25 / 9;
  const key = `${x},${y}`;
  if (!groups.has(key)) groups.set(key, {x, y, records: []});
  groups.get(key).records.push(record);
 }
 return groups;
}

function drawMapPins(groups, institution, showRecords) {
 const markers = document.createDocumentFragment();
 for (const group of groups) {
  const pin = el('circle', {cx: group.x, cy: group.y, class: 'map-institution-pin'}, markers);
  const [first] = group.records;
  if (institution) {
   pin.classList.add('map-institution-selected');
   el('title', {}, pin).textContent = institution.label;
  } else {
   const label = group.records.length === 1 ? `${first.name} · ${first.summary}`
    : `${first.location.place} · ${group.records.length} institutions`;
   mapAction(pin, label, () => openMapGroup(group, showRecords));
  }
 }
 $('#map-markers').replaceChildren(markers);
}

function openMapGroup(group, showRecords) {
 const [first] = group.records;
 if (group.records.length === 1) return openPanel(first);
 showRecords(group.records, `${first.location.place} · ${group.records.length} institutions`);
 showMapRecords(true);
 $('#map-list button')?.focus();
}

function renderWorldMap(level, records, country, institution) {
 const destinations = new Map(records.filter(record => record.type === 'country').map(record => [record.id, record]));
 const countries = document.createDocumentFragment();
 let center;
 for (const [code, position, outline] of worldBoundaries) {
  const destination = destinations.get(code);
  const path = el('path', {d: outline, class: 'map-country'}, countries);
  if (destination) {
   path.classList.add('map-partner');
   path.dataset.country = code;
   mapAction(path, `${destination.name} · ${destination.summary}`, () => openPanel(destination));
  }
  if (code && code === country) {
   path.classList.add('map-selected');
   center = position;
  }
 }
 $('#map-countries').replaceChildren(countries);
 const titles = {
  countries: 'KMUTT partner countries',
  institution_types: 'Organization type',
  institutions: 'Partner institutions',
  publications: 'Joint publications',
  authors: 'Authors with verified affiliations'
 };
 const title = titles[level] || 'Collaborations';
 const showAll = $('#map-show-all');
 const groups = groupMapLocations(institution ? [institution] : records);
 function showRecords(items, heading) {
  $('#map-list-title').textContent = heading;
  showAll.textContent = level === 'countries' ? 'Back to country list' : 'Show all institutions';
  showAll.hidden = items === records;
  renderMapList(items);
 }
 showAll.onclick = () => {
  showRecords(records, title);
  $('#map-list button')?.focus();
 };
 $('#map-markers').removeAttribute('hidden');
 drawMapPins(groups.values(), institution, showRecords);
 if (level === 'countries' && currentLayout() === 'map') zoomPins = {continent: hierarchy.params.get('continent'), scope: geographyScope(hierarchy.params), showRecords};
 showRecords(records, title);
 if (institution) showMapRecords(true);
 $('#world-map').inert = false;
 if (groups.size) {
  const points = [...groups.values()];
  const xs = points.map(point => point.x), ys = points.map(point => point.y);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  const width = Math.max(right - left, (bottom - top) * 2, 24) * 1.3;
  zoomMap(width / mapBounds[2], [(left + right) / 2, (top + bottom) / 2]);
 } else if (center) zoomMap(250 / mapBounds[2], center);
 else setMapBounds(fullMap);
 homeMapBounds = mapBounds;
 $('#map-reset').textContent = center || country ? 'Fit map to view' : 'Fit world map';
 $('#map-back-world').hidden = !country && !hierarchy.params.has('continent');
 $('#map-back-world').textContent = currentLayout() === 'globe' ? 'Back to globe overview' : 'Back to world map';
 if (currentLayout() === 'globe') {
  renderGlobe(destinations, country, center, groups, institution, showRecords);
  $('#map-reset').textContent = 'Reset globe';
 }
}

function renderMapList(records) {
 const list = document.createDocumentFragment();
 for (const record of records) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'map-list-item';
  button.textContent = record.name;
  const summary = document.createElement('small');
  summary.textContent = record.type === 'institution'
   ? `${record.summary} · ${record.location?.place || 'No coordinates'}`
   : record.summary;
  button.append(summary);
  button.onclick = () => openPanel(record);
  list.append(button);
 }
 $('#map-list').replaceChildren(list);
}

document.querySelector('#map-zoom-in').onclick = () => currentLayout() === 'globe' ? zoomGlobe(1.3) : zoomMap(0.5);
document.querySelector('#map-zoom-out').onclick = () => currentLayout() === 'globe' ? zoomGlobe(1 / 1.3) : zoomMap(2);
document.querySelector('#map-reset').onclick = () => currentLayout() === 'globe' ? resetGlobe() : setMapBounds(homeMapBounds);
document.querySelector('#map-back-world').onclick = () => {
 const layout = currentLayout();
 navigateHierarchy({overview: 'countries'}, layout);
 $(`[data-layout="${layout}"]`).focus({preventScroll: true});
};
document.querySelector('#map-toggle-records').onclick = event => {
 showMapRecords(event.currentTarget.getAttribute('aria-expanded') !== 'true');
};
const explorerBar = document.querySelector('#explorer-bar');
new ResizeObserver(() => {
 document.body.style.setProperty('--map-top', `${explorerBar.getBoundingClientRect().bottom + 12}px`);
}).observe(explorerBar);
