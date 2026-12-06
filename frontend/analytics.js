let analyticsSelection = 0;
const analyticsViews = {
 treemap: ['Research Topic Treemap', 'All topics with confirmed publication links. Tile area shows the number of topic–publication links. Select Other Topics to browse smaller topics.'],
 heatmap: ['Collaboration Heatmap', 'All publication years in this selection. Select a cell to see joint publications.'],
 timeline: ['Collaboration Timeline', 'Distinct joint publications across the entire selection, grouped by publication year. Select a bar to see the publications.'],
 ranking: ['Partner Ranking', 'Every country or institution in this selection, ranked by joint publications. Select a country to see its institutions.']
};

async function loadAnalytics(layout, params) {
 const version = ++graphVersion;
 closePanel(false);
 hierarchy.active = false;
 hierarchy.params = params;
 paused = true;
 pauseLabel();
 showExplorerLayout(layout);
 renderBreadcrumb();
 for (const id of ['overview-mode', 'country-grouping', 'institution-views', 'empty']) $('#' + id).hidden = true;
 $('#scope-summary').textContent = '';
 $('#network-caption').textContent = '';
 $('#analytics-works').hidden = true;
 const content = $('#analytics-content');
 content.textContent = 'Loading data…';
 const treemap = layout === 'treemap';
 [$('#analytics-title').textContent, $('#analytics-note').textContent] = analyticsViews[layout];
 if (layout === 'heatmap' && !params.has('country')) {
  $('#analytics-note').textContent += ' Select a country name to see its institutions.';
 }
 const query = new URLSearchParams(params);
 if (layout === 'heatmap' || layout === 'timeline') query.set('analytics', layout);
 else if (layout === 'ranking') {
  query.set('overview', 'countries');
  query.set('all', '1');
  query.delete('institution');
 }
 query.delete('group_by');
 query.delete('view');
 try {
  const {items} = await getJSON(treemap ? '/topic-treemap' : '/collaborations?' + query);
  if (version !== graphVersion) return;
  content.replaceChildren();
  if (!items.length) content.textContent = 'No data for this view';
  else if (treemap) renderTreemap(content, items);
  else if (layout === 'heatmap') renderHeatmap(content, items, params.has('country'));
  else if (layout === 'timeline') renderTimelineBars(content, items);
  else renderPartnerRanking(content, items);
 } catch (error) {
  if (version !== graphVersion) return;
  const retry = document.createElement('button');
  retry.textContent = 'Retry';
  retry.onclick = () => loadAnalytics(layout, params);
  content.replaceChildren(document.createTextNode(error.message + ' '), retry);
 }
}

function renderTreemap(content, items) {
 const smaller = items.slice(12);
 const tiles = items.slice(0, 12);
 if (smaller.length) tiles.push({
  label: 'Other Topics', publication_count: smaller.reduce((sum, topic) => sum + topic.publication_count, 0),
  topics: smaller
 });
 const chart = document.createElement('div');
 chart.className = 'topic-treemap';
 function tile(rows, x, y, width, height) {
  if (rows.length === 1) {
   const topic = rows[0];
   const button = document.createElement('button');
   const label = `${topic.label} · ${topic.publication_count.toLocaleString()} ${topic.topics ? 'topic–publication links' : 'publications'}`;
   button.className = 'topic-tile';
   button.style.cssText = `left:${x}%;top:${y}%;width:${width}%;height:${height}%`;
   if (width < 12 || height < 11) button.classList.add('small-tile');
   button.title = label;
   button.setAttribute('aria-label', label);
   const name = document.createElement('strong');
   const count = document.createElement('span');
   name.textContent = topic.label;
   count.textContent = topic.publication_count.toLocaleString();
   button.append(name, count);
   button.onclick = () => {
    if (!topic.topics) return openPanel(record('topic', topic));
    showWorksHeading(`Other Topics · ${topic.topics.length.toLocaleString()}`);
    renderAnalyticsWorks(topic.topics, 'topic');
   };
   chart.append(button);
   return;
  }
  const total = rows.reduce((sum, row) => sum + row.publication_count, 0);
  let split = 1, subtotal = rows[0].publication_count;
  while (split < rows.length - 1 && subtotal + rows[split].publication_count / 2 < total / 2) {
   subtotal += rows[split++].publication_count;
  }
  const fraction = subtotal / total;
  if (width * chart.clientWidth >= height * chart.clientHeight) {
   tile(rows.slice(0, split), x, y, width * fraction, height);
   tile(rows.slice(split), x + width * fraction, y, width * (1 - fraction), height);
  } else {
   tile(rows.slice(0, split), x, y, width, height * fraction);
   tile(rows.slice(split), x, y + height * fraction, width, height * (1 - fraction));
  }
 }
 content.append(chart);
 tile(tiles, 0, 0, 100, 100);
}

function renderHeatmap(content, items, byInstitution) {
 const years = [...new Set(items.map(row => row.year))].sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
 const institutions = new Map();
 for (const row of items) {
  if (!institutions.has(row.id)) institutions.set(row.id, {label: byInstitution ? row.label : countryName(row.country), total: 0, years: new Map()});
  const institution = institutions.get(row.id);
  institution.years.set(row.year, row);
  institution.total += row.publication_count;
 }
 const maximum = Math.max(...items.map(row => row.publication_count));
 const table = document.createElement('table');
 table.className = 'collaboration-heatmap';
 const headings = table.createTHead().insertRow();
 for (const heading of [byInstitution ? 'Partner institutions' : 'Partner countries', ...years.map(year => year ?? 'Unknown year')]) {
  const header = document.createElement('th');
  header.scope = 'col';
  header.textContent = heading;
  headings.append(header);
 }
 const body = table.createTBody();
 for (const institution of [...institutions.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label))) {
  const row = body.insertRow();
  const header = document.createElement('th');
  header.scope = 'row';
  if (byInstitution) header.textContent = institution.label;
  else {
   const button = document.createElement('button');
   button.className = 'heatmap-country';
   button.textContent = institution.label;
   button.onclick = () => {
    const scope = new URLSearchParams(hierarchy.params);
    scope.set('country', institution.years.values().next().value.country);
    navigateHierarchy(scope, 'heatmap');
   };
   header.append(button);
  }
  row.append(header);
  for (const year of years) {
   const cell = row.insertCell();
   const entry = institution.years.get(year);
   if (!entry) {
    cell.textContent = '0';
    continue;
   }
   const button = document.createElement('button');
   button.textContent = entry.publication_count;
   button.setAttribute('aria-label', `${institution.label} · ${year ?? 'Unknown year'} · ${entry.publication_count} joint publications`);
   button.style.setProperty('--heat', Math.ceil(entry.publication_count / maximum * 5));
   button.onclick = () => loadAnalyticsWorks({...entry, id: byInstitution ? entry.id : null, label: institution.label});
   cell.append(button);
  }
 }
 content.append(table);
}

function partnerWorksURL(entry) {
 const query = new URLSearchParams(hierarchy.params);
 query.set('analytics', 'works');
 for (const key of ['view', 'group_by']) query.delete(key);
 if (entry.country) query.set('country', entry.country);
 if (entry.id) query.set('institution', entry.id);
 else if (entry.country) query.delete('institution');
 if (entry.year != null) {
  query.set('year_from', entry.year);
  query.set('year_to', entry.year);
 }
 if (entry.year === null) query.set('undated', '1');
 return '/collaborations?' + query;
}

function renderAnalyticsWorks(items, type = 'publication') {
 const list = $('#analytics-works-list');
 list.replaceChildren();
 function appendPage(start) {
 for (const item of items.slice(start, start + 50)) {
  const button = document.createElement('button');
  button.className = 'relation';
  button.textContent = item.label;
  button.onclick = () => openPanel(record(type, item));
  list.append(button);
 }
 if (start + 50 < items.length) {
  const more = document.createElement('button');
  more.textContent = 'Show more';
  more.onclick = () => {
   more.remove();
   appendPage(start + 50);
  };
  list.append(more);
 }
 }
 appendPage(0);
 if (!items.length) list.textContent = 'No publications in this selection';
}

function showWorksHeading(title) {
 const heading = $('#analytics-works-title');
 heading.textContent = title;
 $('#analytics-works').hidden = false;
 heading.focus();
}

function renderPartnerRanking(content, partners) {
 const list = document.createElement('ol');
 list.className = 'partner-ranking';
 const maximum = partners[0].publication_count;
 for (const partner of partners) {
  const row = document.createElement('li');
  const button = document.createElement('button');
  button.className = 'ranking-bar';
  button.style.setProperty('--bar', `${100 * partner.publication_count / maximum}%`);
  const name = document.createElement('span');
  const count = document.createElement('strong');
  name.textContent = partner.type === 'country' ? countryName(partner.id) : partner.label;
  count.textContent = partner.publication_count.toLocaleString();
  button.append(name, count);
  button.onclick = () => {
   if (partner.type !== 'country') return loadAnalyticsWorks(partner);
   const scope = new URLSearchParams(hierarchy.params);
   scope.set('country', partner.id);
   navigateHierarchy(scope, 'ranking');
  };
  row.append(button);
  list.append(row);
 }
 content.append(list);
}

function renderTimelineBars(content, items) {
 const maximum = Math.max(...items.map(entry => entry.publication_count));
 const bars = document.createElement('div');
 bars.className = 'timeline-bars';
 for (const entry of [...items].sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity))) {
  const period = entry.year ?? 'Unknown year';
  const button = document.createElement('button');
  button.className = 'timeline-bar';
  button.style.setProperty('--bar', `${100 * entry.publication_count / maximum}%`);
  button.setAttribute('aria-label', `${period} · ${entry.publication_count} joint publications`);
  const count = document.createElement('strong'), label = document.createElement('span');
  count.textContent = entry.publication_count.toLocaleString();
  label.textContent = period;
  button.append(count, label);
  button.onclick = () => loadAnalyticsWorks({label: entry.label, year: entry.year});
  bars.append(button);
 }
 content.append(bars);
}

async function loadAnalyticsWorks(entry) {
 const selection = ++analyticsSelection, version = graphVersion;
 const list = $('#analytics-works-list');
 showWorksHeading(entry.year === undefined ? entry.label : `${entry.label} · ${entry.year ?? 'Unknown year'}`);
 list.textContent = 'Loading publications…';
 try {
  const {items} = await getJSON(partnerWorksURL(entry));
  if (version !== graphVersion || selection !== analyticsSelection) return;
  renderAnalyticsWorks(items);
 } catch (error) {
  if (version === graphVersion && selection === analyticsSelection) {
   const retry = document.createElement('button');
   retry.textContent = 'Retry';
   retry.onclick = () => loadAnalyticsWorks(entry);
   list.replaceChildren(document.createTextNode(error.message + ' '), retry);
  }
 }
}
