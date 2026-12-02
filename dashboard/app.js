/* SIGNAL: offline UI. data.js carries the exact shared model function and sealed snapshot. */
(() => {
'use strict';
const D = window.RADAR, app = document.getElementById('app');
if (!D || !window.rebuildRadar) { app.textContent = 'Snapshot unavailable. Open the generated output/dashboard/index.html beside its data.js.'; return; }
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = (n, precise = false) => {
  if (n == null || !Number.isFinite(n)) return '—';
  const sign = n < 0 ? '−' : '', x = Math.abs(n);
  if (precise) return sign + '$' + x.toLocaleString('en-US', {minimumFractionDigits:2,maximumFractionDigits:2});
  return sign + '$' + (x >= 1e9 ? (x/1e9).toFixed(2)+'B' : x >= 1e6 ? (x/1e6).toFixed(1)+'M' : x >= 1e3 ? (x/1e3).toFixed(1)+'K' : x.toFixed(0));
};
const factor = (n, digits = 2) => Number.isFinite(n) ? '×' + n.toFixed(digits) : '—';
const pct = (n, digits = 0) => Number.isFinite(n) ? (n*100).toFixed(digits)+'%' : '—';
const age = d => d === null ? 'Undated' : d < 365 ? d+'d' : (d/365).toFixed(1)+'y';
const signed = (n, digits = 4) => (n < 0 ? '−' : '+') + Math.abs(n).toFixed(digits);
const initials = name => name.trim().split(/\s+/).slice(0,2).map(x => x[0]).join('').toUpperCase();
const chip = v => `<span class="verdict ${v.toLowerCase()}">${esc(v)}</span>`;
const m = D.model, A = D.assumptions, C = D.calibration;
const fitted = m.loo.n > 0, walked = m.walk.n > 0;
const split = m.walk_split;
const close = (a, b, tolerance) => a === b || (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) < tolerance);
const palette = ['#b4ca77','#7b919e','#afbbc2','#8da8a5','#9a9dba','#c3b697','#b7b1a7','#d1d5d8','#c5b7aa'];
const bySlug = new Map(D.protocols.map(p => [p.slug,p]));
let recomputed, rebuildError = null;
try { recomputed = window.rebuildRadar(D.snapshot); } catch(e) { rebuildError = String(e); }
const runtimeChecks = {
  ...D.checks,
  recomputed: !!recomputed && recomputed.board.length === D.board_size && recomputed.board.every(p => {
    const q=bySlug.get(p.slug); return q && q.rank===p.rank && q.implied_value_usd===p.implied_value_usd && q.value.low===p.implied_low_usd && q.value.high===p.implied_high_usd && close(q.odds.probability,p.launch_odds.probability,1e-9) && close(q.farm.hourly,p.farm.hourly,1e-7) && q.farm.verdict===p.farm.verdict;
  }) && JSON.stringify(recomputed.radar.lanes)===JSON.stringify(D.lanes),
  validation: !!recomputed && close(recomputed.radar.model.loo.median_factor,m.loo.median_factor,1e-9) && close(recomputed.radar.model.walk.median_factor,m.walk.median_factor,1e-9) && JSON.stringify(recomputed.radar.model.interval_coverage)===JSON.stringify(m.interval_coverage),
  calibration: !!recomputed && close(recomputed.radar.calibration.adjusted.brier,C.adjusted.brier,1e-9)
};
const allPass = Object.values(runtimeChecks).every(Boolean);
window.SIGNAL_CHECKS = runtimeChecks;
const state = {q:'',category:'all',chain:'all',verdict:'all',sort:'implied',lane:'all',page:0,tab:'radar'};
let lastBoard = 'radar', lastBoardHash = '#radar';
function sidebar(view) {
 return `<aside class="sidebar"><a href="#radar" class="brand" aria-label="SIGNAL home"><span class="brandmark" aria-hidden="true"></span>SIGNAL</a><div class="edition">TOKEN RADAR / 02</div><div class="navtitle">RESEARCH</div><nav class="nav" aria-label="Main navigation">
 <a href="#radar" class="${view==='radar'?'active':''}"><span class="navicon">◉</span>Launch radar<span class="num">${D.board_size}</span></a>
 <a href="#universe" class="${view==='universe'?'active':''}"><span class="navicon">⊞</span>Full universe<span class="num">${D.protocols.length}</span></a>
 <a href="#method" class="${view==='method'?'active':''}"><span class="navicon">≋</span>Method & evidence</a></nav>
 <div class="scope"><div class="navtitle">SNAPSHOT ACCOUNTING</div>${D.lanes.map((l,i)=>`<a class="lane-link" href="#universe?lane=${l.id}" title="${esc(l.reason)}"><span><i class="dot" style="color:${palette[i]};margin-right:7px"></i>${esc(l.label)}</span><span class="num">${l.count}</span></a>`).join('')}<div class="lane-link" style="border-top:1px solid #35444a;margin-top:10px;padding-top:12px;color:white"><span>Total scanned</span><span class="num">${D.protocols.length}</span></div></div>
 <div class="sidebar-bottom"><div class="offline"><i class="dot"></i>OFFLINE & REPRODUCIBLE</div><p class="side-note">One sealed snapshot.<br>No live prices. No promised drops.<br>Every assumption inspectable.</p></div></aside>`;
}
function shell(view, content) {
 app.innerHTML = sidebar(view)+`<div class="workspace"><header class="topbar"><span class="eyebrow">INDEPENDENT RESEARCH / TOKEN LAUNCHES</span><div class="top-actions"><span>${allPass?(walked?'✓ MODEL VERIFIED':'✓ REBUILD VERIFIED'):'⚠ CHECK FAILED'}</span><span class="snapshot-badge">SNAPSHOT · ${esc(D.as_of)}</span></div></header><main id="content" class="main" tabindex="-1">${content}</main></div>`;
 app.setAttribute('aria-busy','false');
}
function hero(title, subtitle) {
 return `<section class="hero"><div><h1>${title}</h1><p>${subtitle}</p></div><div class="hero-stamp">SEALED INPUT / ${D.protocols.length} PROTOCOLS<br>DEFILLAMA · ${esc(D.as_of)}</div></section>`;
}
function metrics() {
 const metric = (label, value, note, style = '') =>
  `<div class="metric"><div class="label">${label}</div><div class="metric-value">${value}</div><div class="note ${style}">${note}</div></div>`;
 const dates = walked ? `${split.train} older → ${split.test} newer · ${split.unknown_dates} undated excluded`
  : `Split unavailable · ${m.anchors-split.unknown_dates} dated anchors`;
 return `<section class="metrics" aria-label="Model and coverage summary">` + [
  metric('Pre-token protocols', `${D.board_size}<small> / ${D.protocols.length}</small>`, `${D.watchlist_size}/${D.watchlist_size} watchlist · ${D.early_size} additional`),
  metric('Median valuation error · LOO', factor(m.loo.median_factor), `${m.anchors} anchors · 80th percentile ${factor(m.loo.p80_factor)}`),
  metric('Median error · walk-forward', factor(m.walk.median_factor), dates),
  metric('Farming scenarios', `${D.verdicts[0].count}<small> ${chip('FARM')}</small>`, D.verdicts.slice(1).map(v=>`${v.count} ${chip(v.verdict)}`).join(' · '), 'verdict-counts')
 ].join('') + '</section>';
}
function trialRows() {
 return m.trials.map(t=>`<tr><td>${esc(t.term)}</td><td class="${t.kept?'positive':''}">${t.kept?'Keep':'Drop'}</td><td class="number">${factor(t.loo.median_factor,4)}</td><td class="number">${factor(t.walk.median_factor,4)}</td></tr>`).join('');
}
function integrity() {
 const coverage = D.lanes.map((l,i)=>`<a href="#universe?lane=${l.id}" title="${esc(l.reason)}"><i class="dot" style="color:${palette[i]}"></i>${l.count} ${esc(l.id==='ranked'?'ranked':l.id==='token'?'token recorded':l.id==='no_tvl'?'missing TVL':l.id==='small'?'below floor':l.id)}</a>`).join('');
 return `<section class="integrity panel" aria-label="Integrity and term selection"><div class="integrity-main"><div class="integrity-top"><b>${D.protocols.length} protocols accounted for</b><span class="pass ${allPass?'':'negative'}">${allPass?'✓ ALL CHECKS PASS':'⚠ CHECKS FAILED'}</span></div><div class="coverage-bar" aria-hidden="true">${D.lanes.map((l,i)=>l.count?`<span style="flex:${l.count};background:${palette[i]}"></span>`:'').join('')}</div><div class="lane-totals">${coverage}</div><p class="audit-note">${runtimeChecks.watchlist?'✓':'✗'} ${D.watchlist_size}/${D.watchlist_size} watchlist ranked · ${runtimeChecks.recomputed&&runtimeChecks.validation?'✓':'✗'} Board and tests rebuilt offline</p></div>
 <div class="term-strip">${m.note?`<b>${fitted?'Log-TVL baseline':'TVL ranking reference'}</b><p>${esc(m.note)}</p>`:`<header><b>Valuation terms</b><span>MEDIAN ERROR · LOO / WALK</span></header><p class="kept-terms">${esc(m.selected.join(' + ')||'Intercept only')}</p><table class="term-mini" aria-label="Baseline and selected valuation errors"><tbody><tr><th scope="row">v1 linear fit</th><td>${factor(m.baseline.loo.median_factor)}</td><td>${factor(m.baseline.walk.median_factor)}</td></tr><tr class="kept"><th scope="row">v2 selected fit</th><td>${factor(m.loo.median_factor)}</td><td>${factor(m.walk.median_factor)}</td></tr></tbody></table><details class="trial-details"><summary class="micro">${m.trials.filter(t=>!t.kept).length} rejected variants · paired scores</summary><table class="term-mini" aria-label="Trial errors">${tableHead('Trial on TVL fit', 'Result', 'LOO', 'Walk')}<tbody>${trialRows()}</tbody></table></details>`}</div></section>`;
}
function field(id, label, content) { return `<label for="${id}" class="${id==='search'?'search-wrap':''}"><span class="sr-only">${label}</span>${content}</label>`; }
function filterSelect(id, plural, values) {
 const options = values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
 return field(id, 'Filter by '+id, `<select id="${id}"><option value="all">All ${plural}</option>${options}</select>`);
}
function boardPage(tab, params) {
 state.tab=tab;lastBoard=tab;lastBoardHash=location.hash||'#radar';state.q=params.get('q')||'';state.category=params.get('category')||'all';state.chain=params.get('chain')||'all';state.verdict=params.get('verdict')||'all';state.sort=params.get('sort')||'implied';state.lane=params.get('lane')||'all';state.page=0;
 const base=tab==='radar'?D.protocols.filter(p=>p.lane==='ranked'):D.protocols;
 const categories=[...new Set(base.map(p=>p.category||'Uncategorized'))].sort(), chains=[...new Set(base.flatMap(p=>p.chains))].sort();
 const summary = fitted ? 'Compare implied circulating cap, peer launch odds and net farming return.' : 'Compare reported TVL and peer launch odds.';
 shell(tab, hero(tab==='radar'?'Token launch radar':'Protocol universe',tab==='radar'?summary:'Explore each protocol’s screening lane, exact snapshot fields and valuation evidence.')+metrics()+integrity()+
 `<section aria-label="Protocol research board"><header class="section-head"><div class="section-title"><h2>${tab==='radar'?'Ranked protocols':'Screening lanes'}</h2><span class="sub">${tab==='radar'?(fitted?'RANK REFLECTS IMPLIED CAP':'RANK REFLECTS REPORTED TVL'):'MUTUALLY EXCLUSIVE LANES'}</span></div><button class="button" id="export">↓ Export CSV</button></header>
 <div class="filterbar">${field('search','Search protocols',`<input id="search" type="search" placeholder="Search protocols…" value="${esc(state.q)}" autocomplete="off">`)}
 ${filterSelect('category','categories',categories)}${filterSelect('chain','chains',chains)}${filterSelect('verdict','verdicts',['FARM','THIN','SKIP'])}
 ${field('sort','Sort protocols',`<select id="sort"><option value="implied">Sort: ${fitted?'implied value':'TVL reference'} ↓</option><option value="expected">Sort: expected reward ↓</option><option value="hourly">Sort: net $ / hour ↓</option><option value="odds">Sort: launch odds ↓</option><option value="tvl">Sort: TVL ↓</option></select>`)}</div>
 ${tab==='universe'?`<div class="lane-filter"><label class="micro" for="lane">Screening lane</label><select id="lane" class="button"><option value="all">All ${D.protocols.length} protocols</option>${D.lanes.map(l=>`<option value="${l.id}"${state.lane===l.id?' selected':''}>${esc(l.label)} · ${l.count}</option>`).join('')}</select><span class="micro">Token metadata takes precedence, followed by category, name and size.</span></div>`:''}
 <div class="resultline"><span id="results" role="status"></span><button id="reset">Reset filters ↺</button></div><div class="table-panel panel"><div class="scroll-hint" id="scroll-hint">Scroll for more metrics. Open a protocol for all figures.</div><div class="table-scroll" id="table" tabindex="0" role="region" aria-label="Protocol results" aria-describedby="scroll-hint"></div><footer class="table-foot"><span>● Watchlist protocol · Empirical valuation ranges · Central farming scenario</span><div class="pagination"><button class="button small" id="prev" aria-label="Previous page">←</button><span id="page-count"></span><button class="button small" id="next" aria-label="Next page">→</button></div></footer></div></section>
 <p class="footnote">${tab==='radar'?'“Pre-token” means no token recorded in this snapshot. ':''}Implied values are circulating market-cap estimates conditional on a token, not FDV. Launch odds are cross-sectional proxies; FARM is a conditional scenario, not confirmed eligibility. The low reward scenario can lose money. <a href="#method" class="positive">Read the assumptions & evidence ↗</a></p>`);
 for (const key of ['category','chain','verdict','sort',...(tab==='universe'?['lane']:[])]) {
  const select=$('#'+key);
  select.value=state[key];
  state[key]=select.value||select.options[0].value;
  select.value=state[key];
  select.addEventListener('change',()=>{state[key]=select.value;state.page=0;syncFilters();updateTable();});
 }
 $('#search').addEventListener('input',e=>{state.q=e.target.value;state.page=0;syncFilters();updateTable();});
 $('#reset').onclick=()=>{location.hash=tab; if(location.hash==='#'+tab) boardPage(tab,new URLSearchParams());};
 $('#prev').onclick=()=>{state.page--;updateTable();};$('#next').onclick=()=>{state.page++;updateTable();};$('#export').onclick=exportCsv;
 updateTable();
}
function syncFilters() {
 const p=new URLSearchParams();for(const k of ['q','category','chain','verdict','sort','lane']) if(state[k]!==''&&state[k]!=='all'&&!(k==='sort'&&state[k]==='implied')) p.set(k,state[k]);
 history.replaceState(null,'','#'+state.tab+(p.size?'?'+p.toString():''));lastBoardHash=location.hash;
}
function filteredRows() {
 const q=state.q.trim().toLowerCase();
 const rows=D.protocols.filter(p=>(state.tab==='universe'||p.lane==='ranked')&&(!q||(p.name+' '+p.slug+' '+p.category+' '+p.chains.join(' ')).toLowerCase().includes(q))&&(state.category==='all'||(p.category||'Uncategorized')===state.category)&&(state.chain==='all'||p.chains.includes(state.chain))&&(state.verdict==='all'||p.farm.verdict===state.verdict)&&(state.tab!=='universe'||state.lane==='all'||p.lane===state.lane));
 const val=p=>state.sort==='hourly'?p.farm.hourly:state.sort==='expected'?p.farm.expected:state.sort==='odds'?p.odds.probability:state.sort==='tvl'?p.tvl_usd:p.lane==='token'?(p.mcap_usd||0):p.lane==='ranked'?p.value.point:0;
 return rows.sort((a,b)=>val(b)-val(a)||(a.slug<b.slug?-1:a.slug>b.slug?1:0));
}
function updateTable() {
 const rows=filteredRows(),n=rows.length,pages=Math.max(1,Math.ceil(n/20));state.page=Math.max(0,Math.min(state.page,pages-1));const displayed=rows.slice(state.page*20,state.page*20+20);
 const sorted = key => state.sort===key ? ' aria-sort="descending"' : '';
 $('#results').textContent=`${n} of ${state.tab==='radar'?D.board_size:D.protocols.length} protocols${state.category!=='all'?' · '+state.category:''}${state.chain!=='all'?' · '+state.chain:''}${state.verdict!=='all'?' · '+state.verdict:''} · $500 / 30-day scenario`;
 $('#page-count').textContent=`${state.page+1} / ${pages}`;$('#prev').disabled=state.page===0;$('#next').disabled=state.page===pages-1;
 if(!n){$('#table').innerHTML='<div class="empty"><h3>No protocols match.</h3><p>Try a broader chain, category or verdict.</p></div>';return;}
 $('#table').innerHTML=`<table class="board" data-sort="${esc(state.sort)}"><thead><tr><th scope="col" class="col-rank">#</th><th scope="col" class="col-protocol">Protocol / main chain</th><th scope="col" class="number col-tvl"${sorted('tvl')}>TVL</th><th scope="col" class="number col-value"${sorted('implied')}>${state.tab==='radar'?(fitted?'Implied cap / range':'TVL reference'):'Value / lane'}</th><th scope="col" class="col-odds"${sorted('odds')}>Peer odds</th><th scope="col" class="number col-expected"${sorted('expected')}>Expected reward</th><th scope="col" class="number col-hourly"${sorted('hourly')}>Net $ / hr</th><th scope="col" class="col-verdict">Verdict</th><th scope="col" class="col-open"><span class="sr-only">Open detail</span></th></tr></thead><tbody>${displayed.map(p=>{
 const ranked=p.lane==='ranked',recorded=p.lane==='token',lane=D.lanes.find(l=>l.id===p.lane);
 return `<tr data-slug="${esc(p.slug)}"><td class="rank col-rank">${ranked?String(p.rank).padStart(2,'0'):'—'}</td><td class="col-protocol"><div class="protocol-cell"><span class="avatar" aria-hidden="true">${esc(initials(p.name))}</span><div><a href="#protocol/${encodeURIComponent(p.slug)}" class="protocol-name">${esc(p.name)}${p.watchlist?'<i class="watch-mark" title="Watchlist"></i><span class="sr-only"> (watchlist)</span>':''}</a><div class="subline">${esc(p.category||'Uncategorized')} · ${esc(p.chains[0]||'Unknown')}${p.chains.length>1?' +'+(p.chains.length-1):''}</div>${ranked?`<div class="mobile-verdict"><span class="rank" aria-label="Rank ${p.rank}">#${p.rank}</span> ${chip(p.farm.verdict)}</div>`:''}</div></div></td>
 <td class="number num col-tvl">${money(p.tvl_usd)}</td><td class="number col-value"><div class="value-num">${ranked?money(p.value.point):recorded?money(p.mcap_usd):'—'}</div><div class="range-text">${ranked?(fitted?money(p.value.low)+' – '+money(p.value.high):'Unfitted reference'):esc(lane.label)}</div>${ranked&&p.value.confidence==='low'?'<small class="low-confidence">Low confidence</small>':''}</td>
 <td class="col-odds">${ranked?`<div class="odds-cell"><span class="num">${pct(p.odds.probability)}</span><span class="odds-track" aria-hidden="true"><i style="width:${p.odds.probability*100}%"></i></span></div><div class="subline odds-meta">${p.odds.sparse?'Sparse · ':''}${age(p.age_days)}</div>`:`<span class="micro">—</span>`}</td>
 <td class="number col-expected"><span class="num">${ranked?money(p.farm.expected,true):'—'}</span><div class="subline">${ranked?pct(A.share,3)+' assumed share':''}</div></td><td class="number"><span class="num ${ranked?(p.farm.hourly>0?'positive':'negative'):''}">${ranked?money(p.farm.hourly,true):'—'}</span><div class="subline">${ranked?money(p.farm.total_cost,true)+' costs':''}</div></td><td class="col-verdict">${ranked?chip(p.farm.verdict):'<span class="micro">SCREENED</span>'}</td><td class="col-open"><a href="#protocol/${encodeURIComponent(p.slug)}" class="row-arrow" aria-label="Open ${esc(p.name)}">↗</a></td></tr>`;
 }).join('')}</tbody></table>`;
}
function exportCsv() {
 const rows=filteredRows(),cell=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
 const lines=[['rank','slug','lane','category','main_chain',fitted?'implied_mcap_usd':'tvl_reference_usd','low_usd','high_usd','launch_odds','scenario_reward_usd','cost_usd','net_hourly_usd','break_even_share','verdict'],...rows.map(p=>[p.rank,p.slug,p.lane,p.category,p.chains[0],p.lane==='ranked'?p.value.point:'',p.lane==='ranked'?p.value.low:'',p.lane==='ranked'?p.value.high:'',p.odds.probability,p.farm.expected,p.farm.total_cost,p.farm.hourly,p.farm.break_even_share,p.farm.verdict])];
 const url=URL.createObjectURL(new Blob([lines.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv'}));const a=document.createElement('a');a.href=url;a.download='signal-'+D.as_of+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function valuationCard(p) {
 const v = p.value;
 if (!fitted) return `<section class="panel valuation-card" aria-label="Valuation"><h3>TVL ranking reference</h3><div class="detail-value">${money(v.point)}</div><p>${esc(m.note)}</p></section>`;
 const logWidth = v.log_high - v.log_low;
 const marker = logWidth ? -100 * v.log_low / logWidth : 50;
 const notes = [
  v.missing.tvl && `Missing TVL. The reference uses median anchor TVL and a ${v.range_scale}× wider band in log space.`,
  v.extrapolated && `TVL is outside the ${money(m.anchor_tvl[0])}–${money(m.anchor_tvl[1])} anchor span. The log band is ${v.range_scale}× wider.`,
  v.missing.change_7d && (m.selected_trial==='change' ? 'Missing 7-day change uses a zero input and widens the range.' : '7-day change is missing. The selected valuation omits it.'),
  v.missing.listed_at && (m.selected_trial==='age' ? 'Missing listing date uses a 365-day valuation input and widens the range.' : 'Listing date is missing. Valuation omits age. Peer odds use the broader prior.')
 ].filter(Boolean);
 const rows = v.decomposition.map(t=>`<tr><th scope="row">${esc(t.term)}<small>${esc(t.description)} · ${t.input.toFixed(4)}</small></th><td>${t.coefficient.toFixed(6)}</td><td>${signed(t.contribution)}</td></tr>`).join('');
 return `<section class="panel valuation-card" aria-label="Valuation">
  <div class="card-eyebrow"><span>${p.rank?'Conditional circulating cap':'Circulating cap reference'}</span><span>${m.anchors} ANCHORS</span></div>
  <div class="detail-value" title="${money(v.point,true)}">${money(v.point)}</div>
  <div class="detail-range"><strong>${money(v.low)} – ${money(v.high)}</strong><span>${v.range_scale===1?'P10–P90 prediction range':'Widened prediction range'}</span><span class="confidence ${v.confidence==='low'?'low-confidence':''}">${v.confidence==='low'?'Low confidence':'Within anchor TVL'}</span></div>
  <div class="range-viz" aria-hidden="true"><div class="range-line"><i style="left:${marker}%"></i></div><div class="range-labels"><span>${money(v.low)}</span><span>FITTED POINT · LOG SCALE</span><span>${money(v.high)}</span></div></div>
  <p class="micro">Held-out residuals give a ${factor(Math.exp(v.log_low),3)} to ${factor(Math.exp(v.log_high),3)} range around the fitted cap. The LOO median error is ${factor(m.loo.median_factor)}.</p>
  ${notes.length?`<ul class="input-notes">${notes.map(note=>`<li>${note}</li>`).join('')}</ul>`:''}
  <div class="decomp"><h3>How the fit adds up</h3><p class="micro">TVL used ${money(v.tvl_used,true)} · Each input is multiplied by its coefficient.</p>
  <table class="fit-table">${tableHead('Term / input', 'Coefficient', 'Log effect')}<tbody>${rows}</tbody></table>
  <p class="equation fit-total">ln(value) = ${v.log.toFixed(4)}<br>exp(${v.log.toFixed(4)}) → ${money(v.point,true)} fitted cap</p></div></section>`;
}
function oddsCard(p) {
 const o = p.odds;
 const moneyless = (label, value) => `<div class="decomp-row"><span>${label}</span><span>${value}</span></div>`;
 const peerLine = (label, peers, rate) => moneyless(label, `${peers.k} / ${peers.n}${rate==null?'':' → '+pct(rate,1)}`);
 return `<section class="panel odds-card" aria-label="Peer launch odds">
  <div class="card-eyebrow"><span>Peer launch odds</span><span>${o.sparse?'SPARSE EVIDENCE':'PEER ESTIMATE'}</span></div>
  <div class="big-odds">${pct(o.probability,1)}<small>calibrated token-status proxy</small></div>
  <div class="odds-full" aria-hidden="true"><i style="width:${o.probability*100}%"></i></div>
  <div class="peer-mini"><div><strong>${o.cohort?`${o.cohort.k} / ${o.cohort.n}`:'Prior only'}</strong>${o.cohort?'token-recorded / cohort':'dated cohort unavailable'}</div><div><strong>${o.age_discount.toFixed(2)}×</strong>odds multiplier · ${age(p.age_days)}</div></div>
  <p class="micro">${esc(p.category||'Uncategorized')} · ${esc(o.size_band??'TVL unavailable')} · ${esc(o.age_band)}. ${o.sparse?'Broader peers carry more weight.':'The subject’s fold is held out.'}</p>
  <details class="odds-details"><summary class="micro">Show peer counts and calibration</summary><div class="decomp">
  ${peerLine('All eligible peers',o.global_peers,o.global_rate)}
  ${peerLine('Exact category',o.category_peers,o.category_rate)}
  ${peerLine('Category and TVL band',o.size_peers,o.prior)}
  ${o.cohort?peerLine('Matching age band',o.cohort,o.cohort.posterior):''}
  ${moneyless('Monotone age rate',pct(o.monotone_rate,1))}
  ${moneyless('After age discount',pct(o.raw_probability,1))}
  ${moneyless('After calibration',pct(o.probability,1))}
  <p class="micro">Calibration applies ${o.calibration_slope.toFixed(3)} × logit(${pct(o.raw_probability,1)}) ${signed(o.calibration_offset,3)} and converts the result back to a probability.</p>
  ${o.cohorts.length?`<table class="method-table">${tableHead('Age', 'Tokens / peers', 'Smoothed')}<tbody>${o.cohorts.map(c=>`<tr><td>${esc(c.band)}</td><td>${c.k} / ${c.n}</td><td>${pct(c.posterior,1)}</td></tr>`).join('')}</tbody></table>`:''}</div></details>
  <p class="micro peer-caveat">Calibrated against tokens recorded in this snapshot. Future launches are unobserved.</p></section>`;
}
function farmCard(p) {
 const f = p.farm, v = p.value, o = p.odds;
 if (!fitted) return `<section class="panel farm-card" aria-label="Farm economics"><header><h3>Farming economics</h3>${chip(f.verdict)}</header><p>Reward and net return require a fitted market cap.</p><p>Modeled cost · ${money(f.total_cost,true)} over ${f.hours} active hours.</p></section>`;
 const amount = (label,n,cls='')=>`<div class="money-row ${cls}"><span>${label}</span><span>${money(n,true)}</span></div>`;
 return `<section class="panel farm-card" aria-label="Farm economics">
 <header><h3>Farming economics</h3>${chip(f.verdict)}</header>
 <div class="farm-hourly ${f.hourly>0?'positive':'negative'}">${money(f.hourly,true)}<small> / hr net</small></div>
 <p class="micro farm-reason">${esc(f.reason)}</p>
 <div class="costs">
 ${amount('Central expected reward',f.expected)}
 <p class="micro compact-equation">${money(v.point)} × ${pct(o.probability,1)} × ${pct(A.share,3)} share</p>
 <div class="money-row"><span>Low / high reward scenario</span><span>${money(f.low,true)} / ${money(f.high,true)}</span></div>
 ${amount(`Gas · ${A.transactions} tx · ${esc(f.chain)}`,f.gas)}
 ${amount('App fees · 0.25% of capital',f.fees)}
 ${amount('Capital opportunity · 5% APR',f.opportunity)}
 ${amount('Risk reserve · 1% of capital',f.risk)}
 ${amount('Total modeled cost',f.total_cost,'total')}
 ${amount(`Central net · ${f.hours} active hours`,f.net,'total')}</div>
 <div class="breakeven"><div><span>BREAK-EVEN SHARE</span><strong>${pct(f.break_even_share,5)}</strong></div><div><span>$15/HR HURDLE SHARE</span><strong>${pct(f.hurdle_share,5)}</strong></div></div>
 <details class="farm-disclosures"><summary class="micro">Scenario limits and fees</summary><p class="micro">Share ranges from ${pct(A.share_low,4)} to ${pct(A.share_high,3)} of circulating cap. At zero reward the modeled net is ${money(-f.total_cost,true)}. Capital losses can add to that cost.</p><p class="micro">Gas uses a fixed ${money(A.fee_tiers[f.fee_tier],true)} per transaction estimate${f.fee_tier==='unknown'?' for an unrecognized chain':''}. Access and eligibility require verification.</p></details></section>`;
}
function detailPage(slug) {
 const p = bySlug.get(slug);
 if (!p) {
  shell('radar',hero('Protocol unavailable','This slug is absent from the sealed snapshot.')+'<a class="button" href="#radar">← Back to radar</a>');
  return;
 }
 const ranked = p.rank !== null, lane = D.lanes.find(l=>l.id===p.lane);
 const chains = esc(p.chains[0]||'Unknown chain') + (p.chains.length>1?` +${p.chains.length-1} chains`:'');
 shell(lastBoard,`<div class="breadcrumb"><a href="${esc(lastBoardHash)}">← Back to ${lastBoard==='universe'?'universe':'radar'}</a><span aria-hidden="true">/</span><span>${esc(p.slug)}</span></div>
 <header class="detail-heading"><div class="detail-name"><span class="avatar" aria-hidden="true">${esc(initials(p.name))}</span><div><h1>${esc(p.name)}</h1><div class="subline">${esc(p.category||'Uncategorized')} · ${chains} · ${p.age_days===null?'Undated':'Listed '+age(p.age_days)+' ago'}</div></div></div><div class="detail-status"><span>${ranked?'RANK '+p.rank+' / '+D.board_size:esc(lane.label.toUpperCase())}</span>${ranked?chip(p.farm.verdict):''}</div></header>
 ${ranked?'':`<p class="notice lane-notice"><b>${esc(lane.label)}.</b> ${esc(p.lane_reason)} The fit, peer odds and farm arithmetic are reference scenarios.</p>`}
 <div class="detail-grid">${valuationCard(p)}<aside class="side-stack" aria-label="Odds and economics">${oddsCard(p)}${farmCard(p)}<a class="button method-link" href="#method">Method and evidence ↗</a></aside>
 <section class="panel steps-card"><header><h2>${ranked?'Farm plan':'Reference farm plan'}</h2><span class="micro">${money(A.capital)} · ${A.hold_days} DAYS · ${A.hours} HOURS</span></header><ol class="steps">${p.farm.steps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol></section>
 <section class="panel section-card raw-card"><h2>Raw snapshot record</h2><dl class="raw-fields">${Object.entries(p.raw).map(([k,val])=>`<dt>${esc(k)}</dt><dd>${esc(JSON.stringify(val))}</dd>`).join('')}</dl><div class="notice"><b>${esc(lane.label)}.</b> ${esc(p.lane_reason)}${p.watchlist?' Also on the sealed watchlist.':''}</div></section>
 <section class="panel section-card risks-card"><h2>Risks and open questions</h2><ul class="risk-list">${p.risks.map(s=>`<li>${esc(s)}</li>`).join('')}</ul></section></div>`);
}
function tableHead(...columns) {
 return `<thead><tr>${columns.map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>`;
}
function methodTable(label, columns, rows) {
 return `<div class="method-scroll" role="region" aria-label="${label}" tabindex="0"><table class="method-table">
 ${tableHead(...columns)}
 <tbody>${rows.map(([label,...cells])=>`<tr><th scope="row">${label}</th>${cells.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function methodPage() {
 const checkLabels = {
  coverage:'All protocols accounted for once', watchlist:'All watchlist slugs ranked',
  ranks:'Ranks continuous and ordered', finite:'Available values are finite',
  retained_terms:'Retained terms pass both removal tests', odds_age:'Peer odds are non-increasing with age',
  farm_math:'Rewards and costs reconcile', recomputed:'Board rebuilt from the embedded snapshot',
  validation:'Valuation tests and coverage recomputed', calibration:'Peer calibration recomputed'
 };
 const cv = m.interval_coverage;
 const scoreRows = [
  ['v1 linear · LOO',m.baseline.loo], ['v2 selected · LOO',m.loo],
  ['v1 linear · walk',m.baseline.walk], ['v2 selected · walk',m.walk]
 ].map(([name,s])=>[name,factor(s.median_factor,4),s.n?s.rms_log.toFixed(4):'—',factor(s.p80_factor,4)]);
 const bandRows = [['Derivation residuals',cv.loo],['Five-fold cross-fit',cv.cross_fit],['Walk-forward',cv.walk]]
  .map(([label,b])=>b.n?[label,`${b.inside}/${b.n} · ${pct(b.inside/b.n,1)}`,b.below,b.above]:[label,'Unavailable','—','—']);
 const peerRows = C.adjusted.bins.map(b=>[
  `${pct(b.low)}–${pct(b.high)}`, b.n, pct(b.predicted,1), pct(b.observed,1)
 ]);
 const peerScores = [['Raw peer estimate',C.raw],['Recalibrated',C.adjusted],['Prevalence only',C.prevalence]]
  .map(([label,d])=>[label,d.n?d.brier.toFixed(4):'—',pct(d.ece,1)]);
 shell('method',hero('Method and evidence','Valuation tests, prediction ranges, peer reliability and the farming assumptions behind each row.')+
 `<div class="method-grid">
 <section class="panel method-card"><h3>Screening and coverage</h3>
 <p>Of ${D.protocols.length} protocols in the ${esc(D.as_of)} snapshot, ${D.board_size} rank: ${D.watchlist_size} watchlist entries and ${D.early_size} others.</p>
 <p>A recorded cap, CoinGecko ID or symbol takes precedence. Category and name screens follow. Independent pre-token protocols need $5M TVL. Missing parent links can hide related products.</p>
 ${methodTable('Screening lane counts',['Lane','Protocols'],[...D.lanes.slice(1),D.lanes[0]].map(l=>[esc(l.label),l.count]))}</section>
 ${!fitted?`<section class="panel method-card"><h3>Market cap fit unavailable</h3><p>${esc(m.note)}</p></section>`:`
 <section class="panel method-card"><h3>Market cap fit</h3>
 <p>${m.anchors} anchors have positive TVL and cap. ${esc(m.method)} with reorthogonalized QR estimates circulating cap conditional on a token. That estimate sets rank.</p>
 <div class="equation">x = ln(TVL / $100M)<br>${m.labels.map((label,i)=>esc(label)+' · '+m.coefficients[i].toFixed(6)).join('<br>')}<br>Market cap = exp(sum of log effects)</div>
 ${methodTable('Validation scores',['Fit / test','Median factor','RMS log','P80 factor'],scoreRows)}
 <p>LOO holds out each of ${m.loo.n} anchors once. ${walked?`Walk-forward trains on ${split.train} through ${split.last_train} and tests ${split.test} from ${split.first_test}, using snapshot TVL and caps. LOO and the final fit include ${split.unknown_dates} undated anchors.`:esc(m.note)}</p>
 <p>Median factor = exp(median absolute log error). ${walked?'Model selection on these same tests can make errors look smaller.':''}</p></section>
 ${walked?`<section class="panel method-card full-width" id="term-ledger"><h3>Which terms survived both tests?</h3>
 <p>Each addition must lower both median log errors. The table shows both errors after removing each retained term.</p>
 ${methodTable('Retained term removal tests',['Term removed','LOO median','Walk median'],m.ablations.map(a=>[esc(a.term),factor(a.loo.median_factor,4),factor(a.walk.median_factor,4)]))}
 <p>Variants use the ${esc(m.tvl_shape)} TVL form. Each training fold sets its own clipping bounds, categories and weights.</p>
 <div class="method-scroll" role="region" aria-label="Valuation variant tests" tabindex="0"><table class="method-table">${tableHead('Variant', 'Decision', 'LOO median', 'Walk median')}<tbody>${trialRows()}</tbody></table></div></section>`:''}
 <section class="panel method-card"><h3>Prediction range and data gaps</h3>
 <p>P10–P90 residuals (actual minus predicted log cap) span ${factor(Math.exp(m.residualLow),3)} to ${factor(Math.exp(m.residualHigh),3)} of the fitted point. The range includes the point and stays within $1–$100T.</p>
 ${methodTable('Empirical interval coverage',['Range check','Inside','Below','Above'],bandRows)}
 <p>Derivation checks the residuals used to set the band. Cross-fit uses LOO residuals from the other four folds. Walk-forward uses those from older anchors.</p>
 <p>Missing TVL excludes a row from ranking. Its reference uses median anchor TVL (${money(m.fallback_tvl)}). Missing or out-of-span TVL widens the log band ${m.low_confidence_scale}×. ${m.selected_trial==='change'?'Missing 7-day change uses zero and widens the band.':'The fit omits 7-day change.'} ${m.selected_trial==='age'?'Missing age uses 365 days and widens the band.':'Missing age affects peer odds only.'}</p>
 <h4>Leverage in the final anchor fit</h4>
 <p>${m.leverage.flagged} anchors exceed twice mean leverage. The table pairs the highest leverage with signed LOO errors. Anchors include structural products whose valuations may transfer poorly to independent protocols.</p>
 ${methodTable('Highest-leverage anchors',['Anchor','Leverage','LOO log miss'],m.leverage.top.map(a=>[esc(a.name),a.leverage.toFixed(3),signed(a.signed_log_error,3)]))}</section>`}
 <section class="panel method-card"><h3>Peer odds and reliability</h3>
 <p>Comparable records pass the structural screens and have at least $5M TVL. Exact category and TVL band (under $50M, $50–250M, $250M+) set the prior. Age bands are under 180d, 180–364d, 1–2y, 2–4y and 4y+.</p>
 <div class="equation">Global rate = (tokens + 1) / (peers + 2)<br>Category rate = (k + 12 × global) / (n + 12)<br>Size prior = (k + 8 × category) / (n + 8)<br>Age posterior = (k + 8 × prior) / (n + 8)<br>r = lowest posterior through the current band<br>Raw odds = [r / (1 − r)] / (1 + age / 730)<br>Calibrated logit = slope × ln(raw odds) + offset</div>
 <p>Here k and n count tokens and peers at each level. Fewer than eight matching peers is sparse. Undated rows use the category/size prior with a 365-day discount reference. The age adjustment and a nonnegative calibration slope keep odds non-increasing at fixed category, size and peers.</p>
 <p>${C.folds}-fold evaluation holds each fold out of peer counts and calibration. LOO training predictions set the slope [0, 1] and intercept. The baseline uses smoothed training prevalence. ${C.adjusted.n?`Observed tokens: ${C.adjusted.tokens}/${C.adjusted.n} (${pct(C.adjusted.tokens/C.adjusted.n,1)}).`:'No eligible peers.'}</p>
 ${methodTable('Peer calibration errors',['Estimator','Brier ↓','Bin error ↓'],peerScores)}
 ${methodTable('Calibrated reliability bins',['Odds band','Peers','Predicted','Observed'],peerRows)}
 <p>Brier is mean squared probability error. Bin error is the peer-weighted absolute calibration gap. These checks target snapshot token status. Future outcomes, failures and token launch times are unobserved.</p></section>
 <section class="panel method-card"><h3>Farming scenario</h3>
 <p>Each row uses ${money(A.capital)} for ${A.hold_days} days, ${A.hours} active hours and ${A.transactions} transactions. The first listed chain sets the gas budget. Protocol actions depend on product type and verified access.</p>
 ${methodTable('Uniform farming assumptions',['Cost or reward','Rule'],[
  ['Ethereum / Bitcoin gas','$3.50 / $2.00 per tx'],['Low-fee / unknown chain gas','$0.03–$0.15 / $1.00 per tx'],
  ['App fees','0.25% of capital'],['Capital opportunity','5% APR × 30/365'],['Risk reserve','1% of capital'],
  ['Low / central / high share','0.0002% / 0.001% / 0.002%']
 ])}
 <div class="equation">Reward = cap × peer odds × share<br>Net/hr = (reward − modeled costs) / ${A.hours}<br>Break-even share = costs / (cap × peer odds)</div>
 <p>${chip('FARM')} clears ${money(A.minimum_hourly)}/hr. ${chip('THIN')} has positive net below the hurdle. ${chip('SKIP')} has zero or negative net, or unverified fit for the retail scenario. The reward range varies cap and share with fixed odds. Rewards can be zero and realized losses can exceed the reserve.</p></section>
 <section class="panel method-card"><h3>Recompute and verify</h3>
 <p>The browser executes the same scoring engine as the Node build. It recomputes the ranks, model tests, interval coverage and calibration directly from the embedded snapshot.</p>
 <div class="check-list">${Object.entries(runtimeChecks).map(([key,pass])=>`<div class="${pass?'positive':'negative'}">${pass?'✓':'✗'} ${esc(checkLabels[key]||key)}</div>`).join('')}</div>
 ${rebuildError?`<p>${esc(rebuildError)}</p>`:''}
 <details class="engine"><summary>Inspect shared scoring engine</summary><pre id="engine-source" class="code" tabindex="0"></pre></details>
 <p>The Node 22 selftest also independently fits the linear and quadratic models, verifies missing-input fallbacks and checks the serialized output.</p></section></div>`);
 $('#engine-source').textContent=window.rebuildRadar.toString();
}
function route() {
 const hash=location.hash.slice(1)||'radar',at=hash.indexOf('?'),path=at<0?hash:hash.slice(0,at),params=new URLSearchParams(at<0?'':hash.slice(at+1));
 if(path.startsWith('protocol/')) {
  let slug;
  try { slug=decodeURIComponent(path.slice(9)); } catch { slug=''; }
  detailPage(slug);
 }
 else if(path==='method')methodPage();else boardPage(path==='universe'?'universe':'radar',params);
 window.scrollTo(0,0);
}
$('.skip').addEventListener('click',event=>{event.preventDefault();$('#content')?.focus();});
window.addEventListener('hashchange',route);route();
})();
