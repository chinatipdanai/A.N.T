const globeCanvas = document.querySelector('#globe-canvas');
const globeContext = globeCanvas.getContext('2d');
const globeTexture = document.createElement('canvas');
globeTexture.width = 1000;
globeTexture.height = 500;
const textureContext = globeTexture.getContext('2d', {willReadFrequently: true});
const radians = Math.PI / 180;
const globeCountries = worldBoundaries.map(([code, center, outline]) => ({code, center, path: new Path2D(outline)}));
const globeBars = document.querySelector('#globe-bars');
const globeArcs = document.querySelector('#globe-arcs');
const globeLayerStatus = document.querySelector('#globe-layer-status');
const kmuttLocation = [100.495 * 25 / 9 + 500, 250 - 13.652 * 25 / 9];
let globeState, globeDrag, globeFrame;

function clearGlobe() {
 globeState = undefined;
 globeDrag = undefined;
 globeCanvas.classList.remove('is-rotating');
 globeContext.clearRect(0, 0, globeCanvas.width, globeCanvas.height);
}

function renderGlobe(destinations, country, center, groups, institution, showRecords) {
 textureContext.fillStyle = '#061124';
 textureContext.fillRect(0, 0, 1000, 500);
 textureContext.lineWidth = 0.85;
 textureContext.strokeStyle = '#214a80';
 for (const {code, path} of globeCountries) {
  textureContext.fillStyle = code && code === country ? '#194975' : destinations.has(code) ? '#102747' : '#0b1932';
  textureContext.fill(path);
  textureContext.stroke(path);
 }
 const place = institution?.location;
 const longitude = place ? place.longitude : center ? (center[0] - 500) * 0.36 : 50;
 const latitude = place ? place.latitude : center ? (250 - center[1]) * 0.36 : 24;
 const links = country
  ? (center && country !== 'TH' ? [globeLink(center, 1)] : [])
  : globeCountries.filter(item => item.code !== 'TH' && destinations.has(item.code))
   .map(item => globeLink(item.center, destinations.get(item.code).publication_count));
 globeState = {
  texture: textureContext.getImageData(0, 0, 1000, 500).data,
  destinations, groups: globeColumns(groups), links, longitude: longitude * radians, latitude: latitude * radians,
  institution, showRecords,
  zoom: country ? 1.5 : 1, pins: [],
  home: {longitude: longitude * radians, latitude: latitude * radians, zoom: country ? 1.5 : 1}
 };
 globeLayerStatus.textContent = 'Taller bars indicate more joint publications.';
 if (!country) loadGlobePartners(globeState);
 updateGlobeZoom();
}

function globeVector(x, y) {
 const longitude = (x - 500) * Math.PI / 500;
 const latitude = (250 - y) * Math.PI / 500;
 return [Math.cos(latitude)*Math.sin(longitude), Math.sin(latitude), Math.cos(latitude)*Math.cos(longitude)];
}

function globeColumns(groups) {
 return [...groups.values()].map(group => ({
  ...group, vector: globeVector(group.x, group.y),
  count: Math.max(...group.records.map(record => record.publication_count || 1))
 }));
}

async function loadGlobePartners(state) {
 const scope = geographyScope(hierarchy.params);
 const continent = scope.continent || null;
 const request = new URLSearchParams({map_points: '1', all: '1'});
 if (continent) request.set('continent', continent);
 if (!zoomPinRequests.has(continent)) zoomPinRequests.set(continent, getJSON('/collaborations?' + request));
 globeLayerStatus.textContent = 'Loading institution volume…';
 try {
  const {items} = await zoomPinRequests.get(continent);
  if (state !== globeState) return;
  state.groups = globeColumns(groupMapLocations(items.map(item => ({
   ...item, name: item.label, summary: `${item.publication_count} joint publications`,
   drill: {...scope, country: item.country, institution: item.id, institution_name: item.label}
  }))));
  globeLayerStatus.textContent = 'Taller bars indicate more joint publications.';
  requestGlobeFrame();
 } catch {
  zoomPinRequests.delete(continent);
  if (state === globeState) globeLayerStatus.textContent = 'Could not load institution volume. Reopen the globe to retry.';
 }
}

function globeLink(center, count) {
 const from = globeVector(...kmuttLocation), to = globeVector(...center);
 const dot = from.reduce((sum, value, index) => sum + value * to[index], 0);
 const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
 const denominator = Math.sin(angle);
 const points = Array.from({length: 25}, (_, index) => {
  const t = index / 24;
  const elevation = 1 + Math.sin(Math.PI*t) * Math.min(.24, .08 + angle * .07);
  const a = denominator > 1e-6 ? Math.sin((1-t)*angle) / denominator : 1-t;
  const b = denominator > 1e-6 ? Math.sin(t*angle) / denominator : t;
  return from.map((value, axis) => (a*value + b*to[axis]) * elevation);
 });
 return {points, count};
}

function requestGlobeFrame() {
 if (!globeFrame) globeFrame = requestAnimationFrame(() => {
  globeFrame = undefined;
  if (globeState && !globeCanvas.hidden) drawGlobe();
 });
}

function globeGeometry() {
 const {width, height} = globeCanvas;
 return {cx: width / 2, cy: height * .53, radius: Math.min(width, height) * .43 * globeState.zoom};
}

function globeSurface(x, y, sinLatitude, cosLatitude, longitude) {
 const depth = Math.sqrt(Math.max(0, 1 - x*x - y*y));
 const lat = Math.asin(Math.max(-1, Math.min(1, y*cosLatitude + depth*sinLatitude)));
 const lon = longitude + Math.atan2(x, depth*cosLatitude - y*sinLatitude);
 return [((500 + lon * 500 / Math.PI) % 1000 + 1000) % 1000, 250 - lat * 500 / Math.PI, depth];
}

function drawGlobe() {
 const rect = globeCanvas.getBoundingClientRect();
 if (!rect.width || !rect.height) return;
 const scale = Math.min(1, 640 / Math.max(rect.width, rect.height));
 const width = Math.round(rect.width * scale), height = Math.round(rect.height * scale);
 if (globeCanvas.width !== width || globeCanvas.height !== height) {
  globeCanvas.width = width;
  globeCanvas.height = height;
 }
 const {cx, cy, radius} = globeGeometry();
 const {texture, longitude, latitude, groups, links, showRecords, institution} = globeState;
 const sinLat = Math.sin(latitude), cosLat = Math.cos(latitude);
 const frame = globeContext.createImageData(width, height);
 for (let py = Math.max(0, Math.floor(cy - radius)); py < Math.min(height, Math.ceil(cy + radius)); py++) {
  const y = (cy - py) / radius;
  for (let px = Math.max(0, Math.floor(cx - radius)); px < Math.min(width, Math.ceil(cx + radius)); px++) {
   const x = (px - cx) / radius;
   if (x*x + y*y > 1) continue;
   const [tx, ty, depth] = globeSurface(x, y, sinLat, cosLat, longitude);
   const source = (Math.min(499, Math.floor(ty)) * 1000 + Math.floor(tx)) * 4;
   const target = (py * width + px) * 4;
   const light = .62 + .38 * Math.max(0, .88 * depth + .32 * y - .19 * x);
   const rim = (1 - depth) ** 7;
   for (let channel = 0; channel < 3; channel++) frame.data[target + channel] = texture[source + channel] * light;
   frame.data[target + 1] += rim * 36;
   frame.data[target + 2] += rim * 70;
   frame.data[target + 3] = 255;
  }
 }
 globeContext.putImageData(frame, 0, 0);
 const sinLon = Math.sin(longitude), cosLon = Math.cos(longitude);
 function project([vx, vy, vz]) {
  const planar = vx*sinLon + vz*cosLon;
  return {x: cx + radius*(vx*cosLon - vz*sinLon), y: cy - radius*(vy*cosLat - planar*sinLat), depth: vy*sinLat + planar*cosLat};
 }
 if (globeArcs.checked) {
  for (const link of links) {
   globeContext.beginPath();
   let visible = false;
   for (const vector of link.points) {
    const point = project(vector);
    if (point.depth <= 0) {visible = false; continue;}
    if (visible) globeContext.lineTo(point.x, point.y);
    else globeContext.moveTo(point.x, point.y);
    visible = true;
   }
   globeContext.strokeStyle = `rgba(67,221,255,${Math.min(.65, .16 + Math.log1p(link.count) * .04)})`;
   globeContext.lineWidth = .7;
   globeContext.stroke();
  }
  const hub = project(globeVector(...kmuttLocation));
  if (hub.depth > 0) {
   globeContext.beginPath();
   globeContext.arc(hub.x, hub.y, 3.8, 0, Math.PI * 2);
   globeContext.fillStyle = '#7ff5ff';
   globeContext.fill();
  }
 }
 globeState.pins = [];
 if (!globeBars.checked) return;
 for (const group of groups) {
  const {x, y, depth} = project(group.vector);
  if (depth <= 0) continue;
  const volume = Math.min(1, Math.log1p(group.count) / Math.log(501));
  const height = .014 + .37 * volume ** 2;
  const endX = x + (x-cx)*height, endY = y + (y-cy)*height;
  globeContext.beginPath();
  globeContext.moveTo(x, y);
  globeContext.lineTo(endX, endY);
  globeContext.strokeStyle = volume > .8 ? '#ff573b' : '#ff9c41';
  globeContext.lineWidth = volume > .55 ? 1.15 : .65;
  globeContext.stroke();
  globeContext.beginPath();
  globeContext.arc(x, y, institution ? 3 : 1.05, 0, Math.PI * 2);
  globeContext.fillStyle = '#ffcb87';
  globeContext.fill();
  if (!institution) globeState.pins.push({x, y, endX, endY, activate: () => openMapGroup(group, showRecords)});
 }
}

function rotateGlobe(dx, dy) {
 globeState.longitude -= dx;
 globeState.latitude = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, globeState.latitude + dy));
 requestGlobeFrame();
}

function updateGlobeZoom() {
 $('#map-zoom-in').disabled = globeState.zoom >= 5;
 $('#map-zoom-out').disabled = globeState.zoom <= .75;
 requestGlobeFrame();
}

function zoomGlobe(factor) {
 if (!globeState) return;
 globeState.zoom = Math.max(.75, Math.min(5, globeState.zoom * factor));
 updateGlobeZoom();
}

function resetGlobe() {
 if (!globeState) return;
 Object.assign(globeState, globeState.home);
 updateGlobeZoom();
}

function selectGlobe(event) {
 const rect = globeCanvas.getBoundingClientRect();
 const x = (event.clientX - rect.left) * globeCanvas.width / rect.width;
 const y = (event.clientY - rect.top) * globeCanvas.height / rect.height;
 const pin = globeState.pins.reduce((closest, candidate) => {
  const dx = candidate.endX - candidate.x, dy = candidate.endY - candidate.y;
  const t = Math.max(0, Math.min(1, ((x-candidate.x)*dx + (y-candidate.y)*dy) / (dx*dx + dy*dy || 1)));
  const distance = Math.hypot(candidate.x + dx*t - x, candidate.y + dy*t - y);
  return distance < closest.distance ? {distance, activate: candidate.activate} : closest;
 }, {distance: 8});
 if (pin.activate) return pin.activate();
 const {cx, cy, radius} = globeGeometry();
 const sx = (x - cx) / radius, sy = (cy - y) / radius;
 if (sx*sx + sy*sy > 1) return;
 const {latitude, longitude, destinations} = globeState;
 const [tx, ty] = globeSurface(sx, sy, Math.sin(latitude), Math.cos(latitude), longitude);
 const country = globeCountries.find(({code, path}) => destinations.has(code) && textureContext.isPointInPath(path, tx, ty));
 if (country) openPanel(destinations.get(country.code));
}

globeCanvas.addEventListener('pointerdown', event => {
 if (!globeState || !event.isPrimary || event.button !== 0) return;
 globeDrag = {id: event.pointerId, x: event.clientX, y: event.clientY, moved: false};
 globeCanvas.setPointerCapture(event.pointerId);
});
globeCanvas.addEventListener('pointermove', event => {
 if (!globeState || globeDrag?.id !== event.pointerId) return;
 const dx = event.clientX - globeDrag.x, dy = event.clientY - globeDrag.y;
 if (!globeDrag.moved && Math.hypot(dx, dy) < 5) return;
 globeDrag = {id: event.pointerId, x: event.clientX, y: event.clientY, moved: true};
 globeCanvas.classList.add('is-rotating');
 const speed = .007 / globeState.zoom;
 rotateGlobe(dx * speed, dy * speed);
});
globeCanvas.addEventListener('pointerup', event => {
 if (!globeState || globeDrag?.id !== event.pointerId) return;
 const moved = globeDrag.moved;
 globeDrag = undefined;
 globeCanvas.classList.remove('is-rotating');
 if (!moved) selectGlobe(event);
});
for (const type of ['pointercancel', 'lostpointercapture']) globeCanvas.addEventListener(type, () => {
 globeDrag = undefined;
 globeCanvas.classList.remove('is-rotating');
});
globeCanvas.addEventListener('wheel', event => {
 event.preventDefault();
 zoomGlobe(Math.exp(-event.deltaY * (event.deltaMode === 1 ? .025 : .002)));
}, {passive: false});
globeCanvas.addEventListener('keydown', event => {
 if (!globeState) return;
 const directions = {ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, -.15], ArrowDown: [0, .15]};
 if (!Object.hasOwn(directions, event.key)) return;
 event.preventDefault();
 rotateGlobe(...directions[event.key]);
});
new ResizeObserver(requestGlobeFrame).observe(globeCanvas);
for (const control of [globeBars, globeArcs]) control.addEventListener('change', requestGlobeFrame);
