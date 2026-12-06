// KMUTT -> country -> institution -> publications / affiliated authors.
const hierarchy={params:new URLSearchParams(),cache:new Map(),active:false,current:null,cacheKey:null,navigationVersion:0};
const countryNames=new Intl.DisplayNames(['en'],{type:'region'});
const continentNames={AS:'Asia (international)',EU:'Europe',AF:'Africa',NA:'North America',SA:'South America',OC:'Oceania',AN:'Antarctica',UNKNOWN:'Unknown country or continent'};
function continentName(code){return continentNames[code]||continentNames.UNKNOWN;}
function rootScope(p){return p.get('overview')==='countries'?{overview:'countries'}:{};}
function geographyScope(p){return {...rootScope(p),...(p.get('continent')?{continent:p.get('continent')}:{})};}
const institutionTypeNames={education:'University / Education',company:'Company',government:'Government',nonprofit:'Nonprofit',facility:'Facility / Specialized organization',healthcare:'Healthcare',archive:'Archive',funder:'Funder',other:'Other type',unknown:'Unspecified type'};
function institutionTypeName(code){return institutionTypeNames[code]||institutionTypeNames.unknown;}
function countryScope(p){return {...geographyScope(p),country:p.get('country'),...(p.get('group_by')==='type'||p.get('institution_type')?{group_by:'type'}:{})};}
function parentInstitutionScope(p){return {...countryScope(p),...(p.get('institution_type')?{institution_type:p.get('institution_type')}:{})};}
function countryName(code){return code==='ZZ'?'Unknown country':countryNames.of(code)||code;}
function scopeParams(params){const p=new URLSearchParams(params);for(const k of ['type','id','page','limit','all','layout'])p.delete(k);return p;}
function currentLayout(){return document.body.dataset.layout||'graph';}
function hierarchyURL(params,layout=currentLayout()){const p=new URLSearchParams(params);if(layout!=='graph')p.set('layout',layout);const s=p.toString();return 'index.html'+(s?'?'+s:'');}
function saveHierarchyView(){
 if(currentLayout()!=='graph'||!hierarchy.active||!hierarchy.current)return;
 const state=hierarchy.cache.get(hierarchy.cacheKey);
 if(state)state.view={positions:data.map(n=>({id:key(n),x:n.x,y:n.y})),scale,tx,ty};
}
function hierarchyLink(label,params){
 const a=document.createElement('a');a.textContent=label;a.href=hierarchyURL(params);
 a.onclick=e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();navigateHierarchy(params);};return a;
}
function renderBreadcrumb(record=null){
 const p=hierarchy.params,breadcrumb=$('#breadcrumbs');breadcrumb.replaceChildren(hierarchyLink('KMUTT',rootScope(p)));
 const add=(label,params)=>{const separator=document.createElement('span');separator.textContent='›';separator.setAttribute('aria-hidden','true');breadcrumb.append(separator,hierarchyLink(label,params));};
 if(p.get('continent'))add(continentName(p.get('continent')),geographyScope(p));
 if(p.get('country'))add(countryName(p.get('country')),countryScope(p));
 if(p.get('institution_type'))add(institutionTypeName(p.get('institution_type')),parentInstitutionScope(p));
 if(p.get('institution'))add(p.get('institution_name')||hierarchy.current?.scope.institution?.label||'Institution',Object.fromEntries(p));
 if(record){const s=document.createElement('span');s.textContent='› '+record.name;breadcrumb.append(s);}
 const last=breadcrumb.lastElementChild;if(last)last.setAttribute('aria-current','page');
}
function navigateHierarchy(params,layout=currentLayout()){
 ++hierarchy.navigationVersion;const next=new URLSearchParams(params);
 if(layout!=='graph')next.set('layout',layout);
 history.pushState(null,'',hierarchyURL(next,layout));loadHierarchy(next);
}
async function loadHierarchy(params=new URLSearchParams(location.search)){
 saveHierarchyView();
 const layout=params.get('layout');
 if(Object.hasOwn(analyticsViews,layout))return loadAnalytics(layout,scopeParams(params));
 const isMap=layout==='map'||layout==='globe',p=scopeParams(params);
 if(isMap&&!p.has('continent')&&!p.has('country'))p.set('overview','countries');
 showExplorerLayout(isMap?layout:'graph');
 if(isMap)clearWorldMap();
 hierarchy.params=p;hierarchy.active=true;
 const version=++graphVersion;closePanel(false);$('#empty').hidden=false;$('#graph-status').textContent='Loading collaborations…';$('#reset').disabled=true;
 $('#search-results').hidden=true;$('#institution-views').hidden=true;$('#country-grouping').hidden=true;$('#overview-mode').hidden=true;
 $('#kind').value='all';kind='all';paused=true;pauseLabel();renderBreadcrumb();$('#scope-summary').textContent='Loading…';
 try{
  const cacheKey=p.toString(),cached=hierarchy.cache.get(cacheKey),request=new URLSearchParams(p);request.delete('institution_name');request.set('all','1');request.set('overview',p.get('overview')||'continents');
  const body=cached?.body||await getJSON('/collaborations?'+request);
  if(version!==graphVersion)return;
  if(body.items.length!==body.meta.total)throw new Error('Restart the backend to load the current graph API');
  if(request.get('overview')==='continents'&&body.scope.overview!=='continents')throw new Error('Restart the backend to enable continent groups');
  if((p.get('group_by')==='type'||p.get('institution_type'))&&body.scope.group_by==null)throw new Error('Restart the backend to enable organization groups');
  hierarchy.current=body;hierarchy.cacheKey=cacheKey;
  const records=[],relations=[],scope=body.scope;
  const center={id:'root',type:'institution',name:scope.institution?.label||'KMUTT',summary:'Select a continent, country, organization type, or institution to explore joint publications',drill:p.get('institution')?parentInstitutionScope(p):rootScope(p),primary:true};
  records.push(center);
  for(const item of body.items){
   const name=item.type==='continent'?continentName(item.id):item.type==='country'?countryName(item.id):item.type==='institution_type'?institutionTypeName(item.id):item.label;
   const drill=item.type==='continent'?{...rootScope(p),continent:item.id}:item.type==='country'?{...geographyScope(p),country:item.id,...(body.level==='continents'&&item.id==='TH'?{group_by:'type'}:{})}:item.type==='institution_type'?{...countryScope(p),institution_type:item.id}:item.type==='institution'?{...parentInstitutionScope(p),institution:item.id,institution_name:item.label}:null;
   const typeDescription=item.type==='institution_type'?item.id:item.institution_type;
   records.push({...item,name,summary:`${item.publication_count??1} joint publications${item.institution_count!=null?' · '+item.institution_count+' institutions':''}${item.country_count!=null?' · '+item.country_count+' countries / groups':''}${typeDescription?' · '+institutionTypeName(typeDescription):''}${typeDescription==='facility'?' (Source classification)':''}`,drill,aggregate:true});
   relations.push({a:key(center),b:`${item.type}:${item.id}`,label:item.publication_count?`${item.publication_count} joint publications`:'joint publications',status:'confirmed'});
  }
  if(isMap)renderWorldMap(body.level,records.slice(1),p.get('country'),scope.institution);
  else {
  installGraph(records,relations);
  let ring=1,slot=0;
  data.forEach((n,i)=>{
   if(!i){n.x=n.y=0;return;}
   const capacity=Math.min(16*ring,data.length-1-(8*(ring-1)*ring));
   const angle=slot/Math.max(1,capacity)*Math.PI*2-Math.PI/2,radius=240*ring;
   n.x=Math.cos(angle)*radius;n.y=Math.sin(angle)*radius*.85;
   if(++slot>=capacity){ring++;slot=0;}
  });
  if(cached?.view){const v=cached.view,map=new Map(v.positions.map(n=>[n.id,n]));data.forEach(n=>{const pos=map.get(key(n));if(pos){n.x=pos.x;n.y=pos.y;}});scale=v.scale;tx=v.tx;ty=v.ty;}
  else fit();
  }
  hierarchy.cache.set(cacheKey,{body,view:cached?.view});
  renderBreadcrumb();
  const summary=body.summary;
  $('#scope-summary').textContent=`${summary.publications.toLocaleString()} joint publications · ${summary.institutions.toLocaleString()} institutions${!p.get('country')?' · '+summary.countries+' countries / groups':''}`;
  $('#network-caption').textContent=body.level==='continents'?'Circle counts show joint publications. Thailand is shown separately. Groups can share publications.':'Counts represent unique publications · Countries indicate institutional affiliations';
  if(isMap&&body.level==='institutions')$('#network-caption').textContent='Pins show institution cities from ROR and GeoNames. Select a pin to see joint publications.';
  $('#overview-mode').hidden=isMap||!!p.get('country')||!!p.get('continent')||!!scope.institution;
  document.querySelectorAll('[data-overview]').forEach(b=>{const active=b.dataset.overview===(p.get('overview')||'continents');b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
  $('#institution-views').hidden=!scope.institution;
  $('#country-grouping').hidden=!p.get('country')||!!scope.institution;
  document.querySelectorAll('[data-country-grouping]').forEach(b=>{const active=b.dataset.countryGrouping===(p.get('institution_type')?'type':p.get('group_by')||'none');b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
  document.querySelectorAll('[data-institution-view]').forEach(b=>{const active=b.dataset.institutionView===(p.get('view')||'publications');b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
  $('#scope-summary').textContent+=` · Showing all ${body.items.length.toLocaleString()} ${body.level==='continents'?'continents / groups':body.level==='countries'?'countries / groups':body.level==='institution_types'?'organization types':body.level==='institutions'?'institutions':body.level==='authors'?'authors':'publications'}`;
  $('#empty').hidden=body.items.length>0;
  if(!body.items.length)$('#graph-status').textContent=body.level==='authors'?'No verified author affiliations for these joint publications':'No joint publications in this group';
  if(!isMap)paint();
 }catch(error){if(version!==graphVersion)return;$('#graph-status').textContent=error.message;$('#scope-summary').textContent='Could not load collaborations';$('#empty').hidden=false;}
 finally{if(version===graphVersion)$('#reset').disabled=false;}
}
function enterRecordView(n){
 saveHierarchyView();showExplorerLayout('graph');hierarchy.active=false;paused=matchMedia('(prefers-reduced-motion: reduce)').matches;pauseLabel();$('#institution-views').hidden=true;$('#country-grouping').hidden=true;$('#overview-mode').hidden=true;
 renderBreadcrumb(n);$('#scope-summary').textContent='Relationships for '+n.name;
 const params=new URLSearchParams(hierarchy.params);params.set('type',n.type);params.set('id',n.id);
 if(location.search!=='?'+params.toString())history.pushState(null,'',hierarchyURL(params));
}
window.addEventListener('popstate',()=>initialize());
document.querySelectorAll('[data-institution-view]').forEach(b=>b.onclick=()=>{const p=new URLSearchParams(hierarchy.params);p.set('view',b.dataset.institutionView);p.delete('page');navigateHierarchy(p);});
document.querySelectorAll('[data-country-grouping]').forEach(b=>b.onclick=()=>{const p=countryScope(hierarchy.params);if(b.dataset.countryGrouping==='type')p.group_by='type';else delete p.group_by;navigateHierarchy(p);});
document.querySelectorAll('[data-overview]').forEach(b=>b.onclick=()=>navigateHierarchy(b.dataset.overview==='countries'?{overview:'countries'}:{}));
document.querySelectorAll('[data-layout]').forEach(button=>button.onclick=()=>{
 const layout=button.dataset.layout;
 if(layout!==currentLayout())navigateHierarchy(hierarchy.params,layout);
});
