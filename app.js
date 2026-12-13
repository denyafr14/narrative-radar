'use strict';
/* NARRATIVE RADAR app. Live chain: configured proxy (NR_CONFIG.apiBase, key
   server-side) -> browser-direct public CoinGecko -> bundled snapshot.
   Always labelled with the path that actually served data. No fabricated values. */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = (x) => (typeof x === 'number' && isFinite(x)) ? x : null;
const fmtUSD = (x) => num(x) == null ? 'n/a' : x >= 1e12 ? '$' + (x/1e12).toFixed(2) + 'T'
  : x >= 1e9 ? '$' + (x/1e9).toFixed(2) + 'B' : x >= 1e6 ? '$' + (x/1e6).toFixed(1) + 'M'
  : x >= 1e3 ? '$' + (x/1e3).toFixed(1) + 'K'
  : '$' + x.toLocaleString('en-US', {maximumFractionDigits: 2});
const fmtPrice = (x) => num(x) == null ? 'n/a' : '$' + x.toLocaleString('en-US',
  {minimumFractionDigits: x < 1 ? 4 : 2, maximumFractionDigits: x < 0.01 ? 6 : x < 1 ? 4 : 2});
const fmtPct = (x) => num(x) == null ? 'n/a' : (x >= 0 ? '+' : '') + x.toFixed(2) + '%';
const pctCls = (x) => num(x) == null ? '' : x >= 0 ? 'pos' : 'neg';
const bandCls = (b) => /Strong|Exceptional/.test(b) ? 'band-strong' : b === 'Neutral' ? 'band-neutral' : 'band-weak';
const fillCls = (b) => /Strong|Exceptional/.test(b) ? 'fill-strong' : b === 'Neutral' ? 'fill-neutral' : 'fill-weak';
const bandBadge = (b) => 'badge badge-' + bandCls(b);
const accentCls = (b) => 'accent-' + bandCls(b).replace('band-','');
function scoreGauge(s) {
  const v = s.score == null ? 0 : Math.max(0, Math.min(100, s.score));
  const r = 38, c = 2 * Math.PI * r;
  return `<div class="gauge" role="img" aria-label="Momentum score ${s.score?.toFixed(1) ?? 'unavailable'} of 100, ${esc(s.band)}">
    <svg viewBox="0 0 92 92" aria-hidden="true">
      <circle class="g-track" cx="46" cy="46" r="${r}"/>
      <circle class="g-arc" cx="46" cy="46" r="${r}" stroke-dasharray="${(c * v / 100).toFixed(1)} ${c.toFixed(1)}"/>
    </svg>
    <div class="gauge-num"><b class="${bandCls(s.band)}">${s.score?.toFixed(1) ?? 'n/a'}</b><span>OF 100</span></div>
  </div>`;
}
const timeAgo = (iso) => { const s = (Date.now() - new Date(iso)) / 1000;
  return s < 120 ? 'just now' : s < 3600 ? Math.round(s/60) + ' min ago'
  : s < 86400 ? (s/3600).toFixed(1) + ' h ago' : (s/86400).toFixed(1) + ' days ago'; };
const ageLabel = (iso) => { if (!iso) return 'n/a';
  const d = (Date.now() - new Date(iso)) / 86400000;
  return d < 1 ? Math.max(1, Math.round(d*24)) + 'h old' : d < 90 ? Math.round(d) + 'd old'
    : (d/365).toFixed(1) + 'y old'; };
const coinLogo = (a, size) => a && a.image
  ? `<img class="coin-logo" src="${esc(a.image.replace('/large/', '/small/'))}" alt="" width="${size||20}" height="${size||20}" onerror="this.remove()">` : '';
const heatCell = (x) => num(x) == null ? '<span class="meta">n/a</span>'
  : `<span class="heat ${pctCls(x)}" style="background:${x >= 0 ? 'rgba(34,197,94,.16)' : 'rgba(248,113,113,.16)'}">${fmtPct(x)}</span>`;

let TAX = null, SNAP = null, SCORED = [], META = {}, compareSet = new Set(),
    currentReport = null, currentBrief = null, signalFilter = '', detailSort = '7d';

function history() { try { return JSON.parse(localStorage.getItem('nr_history_v1') || '[]'); } catch { return []; } }
function recordHistory(observedAt) {
  const h = history();
  if (h.length && h[h.length-1].t === observedAt) return h;
  const scores = {}; SCORED.forEach(s => { if (s.score != null) scores[s.slug] = +s.score.toFixed(2); });
  h.push({ t: observedAt, scores }); while (h.length > 50) h.shift();
  try { localStorage.setItem('nr_history_v1', JSON.stringify(h)); } catch {}
  return h;
}
function prevScore(slug) {
  const h = META.history || []; if (h.length < 2) return null;
  return h[h.length-2].scores[slug] ?? null;
}
async function fetchJSON(url, ms = 14000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json(); } finally { clearTimeout(t); }
}
async function tryLive(kind, urls, ids) {
  const markets = await fetchJSON(urls.markets);
  if (!Array.isArray(markets) || markets.length < ids.length * 0.8)
    throw new Error('incomplete markets response');
  const assets = {}; markets.forEach(m => assets[m.id] = m);
  let global = null;
  try { const glob = await fetchJSON(urls.global); global = glob.data || null; } catch {}
  let pools = null;
  try { const gt = await fetchJSON(urls.pools);
    if (gt && gt.data) pools = { source: kind === 'live-proxy'
        ? 'GeckoTerminal via proxy (live)' : 'GeckoTerminal public API, browser-direct (live)',
      captured_at: new Date().toISOString(),
      pools: gt.data.slice(0,10).map(p => ({ name: p.attributes.name, address: p.attributes.address,
        reserve_in_usd: p.attributes.reserve_in_usd, fdv_usd: p.attributes.fdv_usd,
        pool_created_at: p.attributes.pool_created_at,
        volume_usd_h24: p.attributes.volume_usd?.h24,
        price_change_h24: p.attributes.price_change_percentage?.h24,
        transactions_h24: p.attributes.transactions?.h24 })) };
  } catch { /* keep snapshot pools, labelled with their capture time */ }
  return { assets, global, pools };
}
async function loadData(forceLive) {
  TAX = TAX || await fetchJSON('data/taxonomy.json');
  SNAP = SNAP || await fetchJSON('data/snapshot.json');
  const ids = [...new Set(TAX.narratives.flatMap(n => n.assets.map(a => a.coingecko_id)))];
  let assets = SNAP.assets, global = SNAP.global, categories = SNAP.categories,
      pools = SNAP.solana_trending_pools, mode = 'snapshot', observedAt = SNAP.captured_at, liveError = null;
  if (forceLive || location.protocol.startsWith('http')) {
    const apiBase = (window.NR_CONFIG && NR_CONFIG.apiBase) || '';
    const isLocal = ['localhost','127.0.0.1'].includes(location.hostname);
    const attempts = [];
    if (apiBase || isLocal) attempts.push(['live-proxy', {
      markets: apiBase + '/api/markets?ids=' + ids.join(','),
      global: apiBase + '/api/global', pools: apiBase + '/api/solana-pools' }]);
    attempts.push(['live-direct', {
      markets: 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=' + ids.join(',') +
        '&price_change_percentage=24h,7d,30d&sparkline=true&per_page=250',
      global: 'https://api.coingecko.com/api/v3/global',
      pools: 'https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1' }]);
    const errors = [];
    for (const [kind, urls] of attempts) {
      try {
        const r = await tryLive(kind, urls, ids);
        assets = r.assets; if (r.global) global = r.global; if (r.pools) pools = r.pools;
        mode = kind; observedAt = new Date().toISOString(); liveError = null;
        break;
      } catch (e) { errors.push(kind + ': ' + e.message); }
    }
    if (mode === 'snapshot') liveError = errors.join('; ');
  }
  META = { mode, observedAt, global, categories, pools, liveError, assets };
  const h0 = history().filter(o => o.t !== observedAt);
  const prior = {}; h0.forEach(o => Object.entries(o.scores).forEach(([k,v]) => (prior[k] ||= []).push(v)));
  SCORED = NRScoring.scoreAll(TAX.narratives, assets, { history: prior });
  META.history = recordHistory(observedAt);
  META.prior = prior;
  renderAll();
}
function freshness() {
  const el = $('#freshness');
  if (META.mode !== 'snapshot') { el.className = 'badge badge-live';
    el.textContent = (META.mode === 'live-proxy' ? '● LIVE via proxy · updated ' : '● LIVE direct CoinGecko · updated ')
      + timeAgo(META.observedAt); }
  else { el.className = 'badge badge-warn';
    el.textContent = '◐ SNAPSHOT ' + timeAgo(META.observedAt) + ' · ' + META.observedAt.slice(0,16).replace('T',' ') + ' UTC (stale)'; }
  const banner = $('#errorBanner');
  if (META.liveError) {
    banner.hidden = false;
    banner.innerHTML = `Live fetch failed (${esc(META.liveError)}) — showing the bundled snapshot from ` +
      `${esc(META.observedAt.slice(0,16).replace('T',' '))} UTC, labelled stale.` +
      `<button class="btn btn-ghost btn-small" type="button" id="retryBtn">Retry live</button>`;
    $('#retryBtn').onclick = refresh;
  } else banner.hidden = true;
}
function sparkSVG(s, w, h) {
  const idx = NRScoring.sparklineIndex(s.aggregate.rows, 28);
  if (!idx) return '<p class="meta">7d sparkline unavailable for tracked assets.</p>';
  const pts = idx.points, min = Math.min(...pts), max = Math.max(...pts), span = (max - min) || 1;
  const xy = pts.map((v, i) => [i / (pts.length - 1) * w, h - 4 - (v - min) / span * (h - 8)]);
  const line = xy.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
  const col = idx.changePct >= 0 ? 'var(--pos)' : 'var(--neg)';
  const gid = 'spark-' + s.slug;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img"
    aria-label="7 day median index ${fmtPct(idx.changePct)}">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${col}" stop-opacity=".38"/>
      <stop offset="100%" stop-color="${col}" stop-opacity="0"/>
    </linearGradient></defs>
    <polygon class="area" fill="url(#${gid})" points="0,${h} ${line} ${w},${h}"/>
    <polyline stroke="${col}" points="${line}"/></svg>
    <div class="meta">7d median index <span class="${pctCls(idx.changePct)}">${fmtPct(idx.changePct)}</span>
    · ${idx.assets} assets · normalized to 100</div>`;
}
function rankList(el, rows) {
  el.innerHTML = rows.map(s => `<div class="score-row" style="justify-content:space-between;margin:4px 0">
    <span><a href="#detail" data-detail="${s.slug}">${esc(s.name)}</a>
    <span class="meta">breadth ${s.factors.B?.toFixed(0) ?? 'n/a'}% · coverage ${s.coverage.toFixed(0)}%</span></span>
    <span class="score ${bandCls(s.band)}" style="font-size:21px">${s.score?.toFixed(1) ?? 'n/a'}</span></div>`).join('');
  el.querySelectorAll('[data-detail]').forEach(a => a.onclick = () => selectDetail(a.dataset.detail));
}
function renderOverview() {
  const g = META.global || {};
  const top = SCORED[0], bottom = SCORED[SCORED.length - 1];
  const broad = [...SCORED].sort((a,b) => (b.factors.B ?? -1) - (a.factors.B ?? -1))[0];
  $('#takeaway').innerHTML = top && bottom
    ? `Right now <span class="${bandCls(top.band)}">${esc(top.name)}</span> leads at <b>${top.score?.toFixed(1)}</b> ` +
      `(${esc(top.band)}, breadth ${top.factors.B?.toFixed(0)}%), <span class="${bandCls(bottom.band)}">${esc(bottom.name)}</span> ` +
      `trails at <b>${bottom.score?.toFixed(1)}</b>, and the broadest advance is ${esc(broad.name)} ` +
      `(${broad.factors.B?.toFixed(0)}% of tracked assets rising in 24h).`
    : 'No scored narratives in this observation.';
  const mcapChg = g.market_cap_change_percentage_24h_usd;
  const cards = [
    ['Total market cap', fmtUSD(g.total_market_cap?.usd),
      `<span class="${pctCls(mcapChg)}">${fmtPct(mcapChg)}</span> in 24h`],
    ['24h volume', fmtUSD(g.total_volume?.usd), 'all tracked markets'],
    ['BTC dominance', num(g.market_cap_percentage?.btc) != null ? g.market_cap_percentage.btc.toFixed(1) + '%' : 'n/a',
      'ETH ' + (num(g.market_cap_percentage?.eth)?.toFixed(1) ?? 'n/a') + '%'],
    ['Active cryptos', g.active_cryptocurrencies != null ? g.active_cryptocurrencies.toLocaleString('en-US') : 'n/a',
      (g.markets ?? 'n/a') + ' markets'],
    ['Narratives tracked', SCORED.length,
      TAX.narratives.reduce((s,n)=>s+n.assets.length,0) + ' memberships · ' + Object.keys(META.assets).length + ' assets with data'],
    ['Early signals', NRScoring.signals(SCORED, {history: META.prior}).length,
      '<a href="#signals">rule-based, with evidence</a>'],
  ];
  $('#globalCards').innerHTML = cards.map(([l,v,s]) =>
    `<div class="card"><div class="label">${l}</div><div class="value">${v}</div><div class="meta">${s}</div></div>`).join('');
  $('#rankBars').innerHTML = SCORED.map((s, i) => `
    <button class="rank-row" type="button" data-detail="${s.slug}" aria-label="${esc(s.name)}, score ${s.score?.toFixed(1)}, ${esc(s.band)}">
      <span class="rank-bg ${fillCls(s.band)}" style="width:${s.score ?? 0}%"></span>
      <span class="rank-num">${String(i + 1).padStart(2,'0')}</span>
      <span class="rank-main"><span class="rank-name">${esc(s.name)}
        <span class="meta">· breadth ${s.factors.B?.toFixed(0) ?? 'n/a'}% · coverage ${s.coverage.toFixed(0)}%</span></span>
        <span class="rank-track"><span class="rank-fill ${fillCls(s.band)}" style="display:block;width:${s.score ?? 0}%"></span></span></span>
      <span class="rank-score ${bandCls(s.band)}">${s.score?.toFixed(1) ?? 'n/a'}</span></button>`).join('');
  document.querySelectorAll('#rankBars [data-detail]').forEach(b =>
    b.onclick = () => { selectDetail(b.dataset.detail); location.hash = '#detail'; });
  rankList($('#strongest'), SCORED.slice(0, 3));
  rankList($('#weakest'), SCORED.slice(-3).reverse());
  const modeLabel = META.mode === 'live-proxy' ? 'Live via configured proxy (API key stays server-side)'
    : META.mode === 'live-direct' ? 'Live, browser-direct to CoinGecko public API (no key; category aggregates from bundled snapshot)'
    : 'Bundled snapshot captured at build time (stale)';
  const kv = (k, v) => `<div class="kv"><div class="k">${k}</div><div class="v" style="font-size:14.5px">${v}</div></div>`;
  $('#dataStatus').innerHTML = `<div class="kv-grid" style="margin:0">
    ${kv('Mode', esc(modeLabel))}
    ${kv('Observed', esc(META.observedAt.slice(0,19).replace('T',' ')) + ' UTC · ' + timeAgo(META.observedAt))}
    ${kv('Methodology', 'nr-v1 · taxonomy ' + esc(TAX.version))}
    ${kv('Browser observations', META.history.length + ' stored locally (this browser only)')}
    </div>
    <p class="meta">Sources: CoinGecko /coins/markets (24h/7d/30d + 7d sparkline), /coins/categories, /global;
    GeckoTerminal trending Solana pools. Missing factors are excluded and weights renormalized — coverage is
    printed on every card. Nothing on this page is estimated to fill a gap.</p>`;
}

function topContributor(s) {
  return [...s.aggregate.rows].sort((a,b) =>
    (b.asset.price_change_percentage_7d_in_currency ?? -1e9) -
    (a.asset.price_change_percentage_7d_in_currency ?? -1e9))[0];
}
function miniFactor(label, v) {
  return `<div class="mini-factor"><div class="mf-label"><span>${label}</span>
    <span class="mf-val">${v == null ? '—' : v.toFixed(0)}</span></div>
    <div class="mini-track"><div class="mini-fill" style="width:${v ?? 0}%"></div></div></div>`;
}
function renderDiscovery() {
  const q = $('#search').value.toLowerCase(), band = $('#bandFilter').value, sort = $('#sortBy').value;
  const rankOf = {}; SCORED.forEach((s, i) => rankOf[s.slug] = i + 1);
  let rows = SCORED.filter(s => (!band || s.band === band) &&
    (!q || s.name.toLowerCase().includes(q) ||
      TAX.narratives.find(n => n.slug === s.slug).assets.some(a =>
        a.name.toLowerCase().includes(q) || a.symbol.toLowerCase() === q)));
  const key = { score: s => s.score ?? -1, mcap: s => s.aggregate.marketCap ?? 0,
    volume: s => s.aggregate.volume24h ?? 0, breadth: s => s.factors.B ?? -1 }[sort];
  rows = sort === 'name' ? [...rows].sort((a,b) => a.name.localeCompare(b.name))
                         : [...rows].sort((a,b) => key(b) - key(a));
  $('#discoveryCount').textContent = rows.length + ' of ' + SCORED.length + ' narratives' +
    (compareSet.size ? ' · comparing ' + compareSet.size + ' (tick up to 3)' : ' · tick “compare” on up to 3');
  $('#narrativeGrid').innerHTML = rows.length ? rows.map(s => {
    const prev = prevScore(s.slug), d = (prev != null && s.score != null) ? s.score - prev : null;
    const tc = topContributor(s);
    return `<article class="narr-card ${accentCls(s.band)}" data-slug="${s.slug}" data-rank="${rankOf[s.slug]}" tabindex="0" role="button"
      aria-label="${esc(s.name)}, rank ${rankOf[s.slug]}, score ${s.score?.toFixed(1)}, ${esc(s.band)}. Activate for detail.">
      <div class="card-head"><h3>${esc(s.name)}</h3><span class="card-rank">#${rankOf[s.slug]}</span></div>
      <div class="meta">${s.aggregate.tracked} tracked assets · coverage ${s.coverage.toFixed(0)}% (${s.reliability})</div>
      <div class="gauge-wrap">${scoreGauge(s)}
        <div class="gauge-side"><span class="${bandBadge(s.band)}">${esc(s.band)}</span>
        ${d != null ? `<span class="meta ${pctCls(d)}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)} vs prev obs</span>` : '<span class="meta">no prior obs</span>'}
        <span class="meta">coverage ${s.coverage.toFixed(0)}% · ${s.reliability}</span></div></div>
      ${sparkSVG(s, 300, 44)}
      <div class="mini-factors">${miniFactor('P perf', s.factors.P)}${miniFactor('V volume', s.factors.V)}${miniFactor('B breadth', s.factors.B)}</div>
      <div class="meta">Breadth 24h <b>${s.factors.B?.toFixed(0) ?? 'n/a'}%</b> (${s.aggregate.rising24h}/${s.aggregate.valid24h} rising) ·
      median 7d <span class="${pctCls(s.aggregate.median7d)}">${fmtPct(s.aggregate.median7d)}</span></div>
      <div class="meta">Mkt cap ${fmtUSD(s.aggregate.marketCap)} · Vol 24h ${fmtUSD(s.aggregate.volume24h)}</div>
      ${tc ? `<div class="meta top-contrib" style="margin-top:10px"><span>Top 7d</span> ${coinLogo(tc.asset)}
        <b>${esc(tc.asset.name)}</b> <span class="${pctCls(tc.asset.price_change_percentage_7d_in_currency)}">${fmtPct(tc.asset.price_change_percentage_7d_in_currency)}</span></div>` : ''}
      <div class="card-foot"><span class="meta">O/C ${s.missing.length ? 'missing: ' + s.missing.join(', ') : 'complete'}</span>
      <label class="compare-label"><input type="checkbox" data-compare="${s.slug}"
        ${compareSet.has(s.slug) ? 'checked' : ''} aria-label="Compare ${esc(s.name)}"> compare</label></div></article>`;
  }).join('') : `<div class="panel empty-state" style="grid-column:1/-1">
      <img src="public/icons/empty-state.svg" width="72" height="72" alt="">
      <p class="sub">No narratives match that search/filter.</p>
      <button class="btn btn-ghost" type="button" id="clearFilters">Clear search & filters</button></div>`;
  const clear = $('#clearFilters');
  if (clear) clear.onclick = () => { $('#search').value = ''; $('#bandFilter').value = ''; renderDiscovery(); };
  document.querySelectorAll('.narr-card').forEach(c => {
    c.onclick = (e) => { if (e.target.closest('label')) return;
      selectDetail(c.dataset.slug); location.hash = '#detail'; };
    c.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.onclick(e); } };
  });
  document.querySelectorAll('[data-compare]').forEach(cb => cb.onchange = () => {
    if (cb.checked && compareSet.size >= 3) { cb.checked = false;
      $('#discoveryCount').textContent = 'Compare is limited to 3 narratives — untick one first.'; return; }
    cb.checked ? compareSet.add(cb.dataset.compare) : compareSet.delete(cb.dataset.compare);
    renderCompare(); renderDiscoveryCountOnly();
  });
  renderCompare();
}
function renderDiscoveryCountOnly() {
  const el = $('#discoveryCount');
  el.textContent = el.textContent.replace(/ · comparing.*| · tick.*/, '') +
    (compareSet.size ? ' · comparing ' + compareSet.size + ' (tick up to 3)' : ' · tick “compare” on up to 3');
}
function renderCompare() {
  const rows = SCORED.filter(s => compareSet.has(s.slug));
  $('#compareBox').hidden = rows.length < 2;
  if (rows.length < 2) return;
  const line = (label, f) => `<tr><td>${label}</td>${rows.map(f).join('')}</tr>`;
  $('#compareTable').innerHTML = `<table><thead><tr><th></th>${rows.map(s =>
      `<th><a href="#detail" data-detail="${s.slug}">${esc(s.name)}</a></th>`).join('')}</tr></thead><tbody>` +
    line('Score', s => `<td><b class="${bandCls(s.band)}">${s.score?.toFixed(1)}</b> <span class="${bandBadge(s.band)}">${esc(s.band)}</span></td>`) +
    line('P / V / B', s => `<td>${[s.factors.P, s.factors.V, s.factors.B].map(x => x?.toFixed(0) ?? '—').join(' / ')}</td>`) +
    line('Coverage', s => `<td>${s.coverage.toFixed(0)}% (${s.reliability})</td>`) +
    line('Breadth 24h', s => `<td>${s.factors.B?.toFixed(0) ?? 'n/a'}% (${s.aggregate.rising24h}/${s.aggregate.valid24h})</td>`) +
    line('Median 24h', s => `<td>${heatCell(s.aggregate.median24h)}</td>`) +
    line('Median 7d', s => `<td>${heatCell(s.aggregate.median7d)}</td>`) +
    line('Median 30d', s => `<td>${heatCell(s.aggregate.median30d)}</td>`) +
    line('Mkt cap', s => `<td>${fmtUSD(s.aggregate.marketCap)}</td>`) +
    line('Vol 24h', s => `<td>${fmtUSD(s.aggregate.volume24h)}</td>`) +
    line('Top 7d asset', s => { const tc = topContributor(s);
      return `<td>${tc ? esc(tc.asset.name) + ' ' + fmtPct(tc.asset.price_change_percentage_7d_in_currency) : 'n/a'}</td>`; }) +
    '</tbody></table>';
  $('#compareTable').querySelectorAll('[data-detail]').forEach(a =>
    a.onclick = () => selectDetail(a.dataset.detail));
}

function selectDetail(slug) { $('#detailSelect').value = slug; renderDetail(); }
function factorBar(label, v, note) {
  return `<div class="factor"><span>${label}</span>
    <span class="bar${v == null ? ' missing' : ''}"><i style="width:${v == null ? 100 : v.toFixed(0)}%"></i></span>
    <span>${v == null ? '<span class="badge badge-warn">missing</span>' : '<b>' + v.toFixed(1) + '</b> / 100'}</span></div>
    <div class="meta factor-note">${note}</div>`;
}
function historyChart(slug) {
  const pts = (META.history || []).filter(o => o.scores[slug] != null)
    .map(o => ({ t: o.t, v: o.scores[slug] }));
  if (pts.length < 2) return `<p class="meta">Score history needs ≥2 observations in this browser
    (currently ${pts.length}). Refresh on a later visit and the line appears — no history is invented.</p>`;
  const w = 640, h = 120, pad = 26;
  const vs = pts.map(p => p.v), min = Math.min(...vs, 0), max = Math.max(...vs, 100);
  const xy = pts.map((p, i) => [pad + i / (pts.length - 1) * (w - pad * 2),
    h - 18 - (p.v - min) / ((max - min) || 1) * (h - 40)]);
  return `<svg class="history-chart" viewBox="0 0 ${w} ${h}" role="img"
      aria-label="Score history, ${pts.length} observations, latest ${vs[vs.length-1].toFixed(1)}">
    <polyline points="${xy.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ')}"/>
    ${xy.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.2"><title>${esc(pts[i].t)} — ${pts[i].v.toFixed(1)}</title></circle>`).join('')}
    <text x="${pad}" y="${h - 2}" fill="var(--muted)" font-size="11">${esc(pts[0].t.slice(0,10))}</text>
    <text x="${w - pad}" y="${h - 2}" fill="var(--muted)" font-size="11" text-anchor="end">${esc(pts[pts.length-1].t.slice(0,10))} · ${vs[vs.length-1].toFixed(1)}</text></svg>
    <p class="meta">${pts.length} browser-collected observations (localStorage, this browser only).</p>`;
}
function renderDetail() {
  const s = SCORED.find(x => x.slug === $('#detailSelect').value) || SCORED[0];
  if (!s) return;
  const n = TAX.narratives.find(x => x.slug === s.slug);
  const cat = META.categories?.[n.coingecko_category_id];
  const sortKey = { '24h': 'price_change_percentage_24h_in_currency',
    '7d': 'price_change_percentage_7d_in_currency', '30d': 'price_change_percentage_30d_in_currency',
    'mcap': 'market_cap', 'volume': 'total_volume' }[detailSort];
  const rows = [...s.aggregate.rows].sort((a,b) => (b.asset[sortKey] ?? -1e18) - (a.asset[sortKey] ?? -1e18));
  const sortBtn = (label, k) => `<button class="sort-btn" type="button" data-sort="${k}"
    aria-label="Sort by ${label}">${label}${detailSort === k ? ' ↓' : ''}</button>`;
  const kv = (k, v) => `<div class="kv"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  $('#detailBody').innerHTML = `
  <div class="panel">
    <div class="card-head"><h2 style="font-size:20px">${esc(s.name)}</h2>
      <span class="${bandBadge(s.band)}">${esc(s.band)}</span></div>
    <p class="sub">${esc(n.description)} Curated seed taxonomy (editorial), reviewed ${esc(TAX.reviewed_at)}.</p>
    <div class="score-row"><span class="score ${bandCls(s.band)}">${s.score?.toFixed(1) ?? 'n/a'}</span>
      <span class="meta">/ 100 · coverage <b>${s.coverage.toFixed(0)}%</b> (${s.reliability}) ·
      available ${s.available.join(', ') || 'none'} · missing ${s.missing.join(', ') || 'none'} ·
      methodology nr-v1 · observed ${timeAgo(META.observedAt)} (${META.mode})</span></div>
    ${sparkSVG(s, 640, 64)}
    <div class="kv-grid">
      ${kv('Median 24h', `<span class="${pctCls(s.aggregate.median24h)}">${fmtPct(s.aggregate.median24h)}</span>`)}
      ${kv('Median 7d', `<span class="${pctCls(s.aggregate.median7d)}">${fmtPct(s.aggregate.median7d)}</span>`)}
      ${kv('Median 30d', `<span class="${pctCls(s.aggregate.median30d)}">${fmtPct(s.aggregate.median30d)}</span>`)}
      ${kv('Aggregate mkt cap', fmtUSD(s.aggregate.marketCap))}
      ${kv('Volume 24h', fmtUSD(s.aggregate.volume24h))}
      ${kv('Turnover', s.aggregate.turnover != null ? (s.aggregate.turnover*100).toFixed(2) + '%' : 'n/a')}
    </div>
    <h3>Score components</h3>
    ${factorBar('P performance · weight 25%', s.factors.P, 'Percentile of median 7d change (' + fmtPct(s.aggregate.median7d) + ') across the 12 narratives.')}
    ${factorBar('V volume intensity · weight 25%', s.factors.V, 'Percentile of Σvol/Σmcap = ' + (s.aggregate.turnover != null ? (s.aggregate.turnover*100).toFixed(2) + '%' : 'n/a') + '. Proxy — no rolling baseline yet, not true acceleration.')}
    ${factorBar('B breadth · weight 20%', s.factors.B, s.aggregate.rising24h + '/' + s.aggregate.valid24h + ' tracked assets rising in 24h; 7d breadth ' + (s.aggregate.breadth7d?.toFixed(0) ?? 'n/a') + '%.')}
    <div class="breadth-viz" role="img" aria-label="Breadth ${s.factors.B?.toFixed(0) ?? 'n/a'} percent rising">
      <i style="width:${s.factors.B ?? 0}%"></i></div>
    <p class="meta">Green = share rising (24h). A high score on narrow breadth is concentration, not broad strength.</p>
    ${factorBar('O on-chain · weight 20%', s.factors.O, 'No narrative-mapped on-chain evidence in v1 — excluded and weights renormalized, never counted as zero.')}
    ${factorBar('C consistency · weight 10%', s.factors.C, (META.history.length >= 2 ? 'From ' + META.history.length + ' browser-collected observations.' : 'Needs ≥2 observations in this browser.'))}
    <p class="meta">Coverage ${s.coverage.toFixed(0)}% = sum of available factor weights. Below 40% the score
    would be shown unavailable instead of pretending precision.
    ${cat ? `CoinGecko category “${esc(cat.name)}”: mkt cap ${fmtUSD(cat.market_cap)}, 24h ${fmtPct(cat.market_cap_change_24h)}, vol ${fmtUSD(cat.volume_24h)} (updated ${esc(cat.updated_at ?? 'n/a')}).`
          : 'CoinGecko category aggregate unavailable in the captured snapshot — not estimated.'}</p>
    <h3>Score history (this browser)</h3>${historyChart(s.slug)}
  </div>
  <div class="panel"><h2>Contributing assets</h2>
    <p class="meta">Click a column to sort. Asset links open CoinGecko. Confidence/rationale are the curated-seed classification.</p>
    <div class="tablewrap"><table>
    <thead><tr><th>Asset</th><th>Price</th><th>${sortBtn('24h','24h')}</th><th>${sortBtn('7d','7d')}</th>
    <th>${sortBtn('30d','30d')}</th><th>${sortBtn('Mkt cap','mcap')}</th><th>${sortBtn('Vol 24h','volume')}</th>
    <th>Confidence</th><th style="text-align:left">Why included</th></tr></thead><tbody>
    ${rows.map(({member, asset}) => `<tr>
      <td><span class="asset-cell">${coinLogo(asset, 24)}
        <span><a href="https://www.coingecko.com/en/coins/${esc(asset.id)}" target="_blank" rel="noopener">${esc(asset.name)}</a>
        <span class="meta">${esc(asset.symbol.toUpperCase())}</span></span></span></td>
      <td>${fmtPrice(asset.current_price)}</td>
      <td>${heatCell(asset.price_change_percentage_24h_in_currency)}</td>
      <td>${heatCell(asset.price_change_percentage_7d_in_currency)}</td>
      <td>${heatCell(asset.price_change_percentage_30d_in_currency)}</td>
      <td>${fmtUSD(asset.market_cap)}</td><td>${fmtUSD(asset.total_volume)}</td>
      <td>${member.confidence} <span class="meta">(${esc(member.membership_type)})</span></td>
      <td style="white-space:normal;text-align:left;min-width:190px" class="meta">${esc(member.rationale)}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="meta">Source: CoinGecko /coins/markets (${META.mode}, observed ${esc(META.observedAt)}).
    Unique assets only — duplicate membership never inflates aggregates.</p></div>`;
  document.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => {
    detailSort = b.dataset.sort; renderDetail(); });
}

const SIGNAL_SEVERITY = { 'Broad strength': ['sev-high', 'Strong'],
  'Broad advance': ['sev-high', 'Strong'], 'Possible turn': ['sev-watch', 'Watch'],
  'Volume-led, narrow': ['sev-watch', 'Caution'], 'Weakening attention': ['sev-weak', 'Weak'] };
function renderSignals() {
  const sigs = NRScoring.signals(SCORED, { history: META.prior });
  const types = [...new Set(sigs.map(s => s.type))];
  $('#signalSummary').innerHTML =
    `<button class="chip${signalFilter === '' ? ' active' : ''}" type="button" data-sigfilter="">All (${sigs.length})</button>` +
    types.map(t => `<button class="chip${signalFilter === t ? ' active' : ''}" type="button"
      data-sigfilter="${esc(t)}">${esc(t)} (${sigs.filter(s => s.type === t).length})</button>`).join('');
  document.querySelectorAll('[data-sigfilter]').forEach(b => b.onclick = () => {
    signalFilter = b.dataset.sigfilter; renderSignals(); });
  const shown = signalFilter ? sigs.filter(s => s.type === signalFilter) : sigs;
  $('#signalList').innerHTML = shown.length ? shown.map(sg => {
    const s = SCORED.find(x => x.slug === sg.slug);
    const [sevCls, sevLabel] = SIGNAL_SEVERITY[sg.type] || ['', 'Signal'];
    const ev = (k, v) => `<div class="kv"><div class="k">${k}</div><div class="v" style="font-size:15px">${v}</div></div>`;
    return `<div class="panel signal ${sevCls}">
      <div class="signal-head"><span class="signal-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z"/></svg></span>
      <div style="flex:1;min-width:0"><div class="card-head"><h2>${esc(sg.type)} — <a href="#detail" data-detail="${sg.slug}">${esc(sg.name)}</a></h2>
      <span><span class="badge badge-violet">${sevLabel}</span> <span class="badge">${esc(sg.lifecycle)}</span></span></div></div></div>
      <p><b>Why it fired:</b> ${esc(sg.why)}</p>
      <div class="evidence-grid">
        ${ev('Score', (sg.score?.toFixed(1) ?? 'n/a') + ' · ' + esc(s?.band ?? ''))}
        ${ev('Coverage', sg.coverage.toFixed(0) + '%')}
        ${ev('Breadth 24h', (s?.factors.B?.toFixed(0) ?? 'n/a') + '%')}
        ${ev('Median 7d', fmtPct(s?.aggregate.median7d))}
        ${ev('Methodology', sg.methodology_version)}
        ${ev('Observed', timeAgo(META.observedAt))}
      </div>
      <p class="meta">Limitations: ${esc(sg.limitations)}</p></div>`;
  }).join('')
    : '<div class="panel empty-state"><img src="public/icons/empty-state.svg" width="72" height="72" alt="">' +
      '<p class="sub">No signals of this type fired on the current evidence. That is a result, not an error.</p></div>';
  $('#signalList').querySelectorAll('[data-detail]').forEach(a =>
    a.onclick = () => selectDetail(a.dataset.detail));
}
function renderRotation() {
  const ranks = NRScoring.windowRanks(SCORED);
  const cell = (r, prevRank) => {
    if (!r || r.pct == null) return '<span class="meta">n/a</span>';
    const bg = r.pct >= 50 ? `rgba(34,197,94,${0.08 + r.pct / 100 * 0.30})`
                           : `rgba(248,113,113,${0.38 - r.pct / 100 * 0.30})`;
    const arrow = prevRank == null || r.rank == null || prevRank === r.rank ? ''
      : r.rank < prevRank ? ` <span class="pos" title="rank improved vs previous window">▲${prevRank - r.rank}</span>`
                          : ` <span class="neg" title="rank fell vs previous window">▼${r.rank - prevRank}</span>`;
    return `<span class="heat" style="background:${bg}" title="median ${fmtPct(r.value)}">${r.pct.toFixed(0)} · #${r.rank}</span>${arrow}`;
  };
  $('#rotationTable').innerHTML = `<table><thead><tr><th>Narrative</th><th>Score</th><th>Δ vs prev obs</th>
    <th>24h percentile</th><th>7d percentile</th><th>30d percentile</th><th>Breadth 24h</th><th>Turnover</th></tr></thead><tbody>` +
    SCORED.map(s => { const p = prevScore(s.slug), d = (p != null && s.score != null) ? s.score - p : null;
      const r = ranks[s.slug];
      return `<tr><td><a href="#detail" data-detail="${s.slug}">${esc(s.name)}</a></td>
      <td><b class="${bandCls(s.band)}">${s.score?.toFixed(1) ?? 'n/a'}</b> <span class="meta">${esc(s.band)}</span></td>
      <td>${d == null ? '<span class="meta">no prior obs</span>' : `<span class="${pctCls(d)}">${d >= 0 ? '▲ +' : '▼ '}${d.toFixed(1)}</span>`}</td>
      <td>${cell(r.h24, r.d7.rank)}</td><td>${cell(r.d7, r.d30.rank)}</td><td>${cell(r.d30, null)}</td>
      <td>${s.factors.B?.toFixed(0) ?? 'n/a'}%</td>
      <td>${s.aggregate.turnover != null ? (s.aggregate.turnover*100).toFixed(2) + '%' : 'n/a'}</td></tr>`; }).join('') +
    `</tbody></table><p class="meta">Relative narrative strength only — percentile of median asset change across the 12 narratives.
    Δ vs prev obs uses browser-collected observations (${META.history.length} stored locally); a first visit has no prior observation and none is invented.</p>`;
  $('#rotationTable').querySelectorAll('[data-detail]').forEach(a =>
    a.onclick = () => selectDetail(a.dataset.detail));
}
function renderSolana() {
  const solIds = ['solana','jupiter-exchange-solana','bonk','dogwifcoin','popcat','pyth-network','raydium'];
  const rows = solIds.map(id => META.assets[id]).filter(Boolean);
  const cat = META.categories?.['solana-ecosystem'];
  const pools = META.pools;
  $('#solanaBody').innerHTML = `
  <div class="panel"><h2>Solana narrative assets (from taxonomy)</h2><div class="tablewrap"><table>
    <thead><tr><th>Asset</th><th>Price</th><th>24h</th><th>7d</th><th>30d</th><th>Mkt cap</th><th>Vol 24h</th></tr></thead><tbody>
    ${rows.map(a => `<tr><td><span class="asset-cell">${coinLogo(a, 24)}
      <span><a href="https://www.coingecko.com/en/coins/${esc(a.id)}" target="_blank" rel="noopener">${esc(a.name)}</a>
      <span class="meta">${esc(a.symbol.toUpperCase())}</span></span></span></td>
      <td>${fmtPrice(a.current_price)}</td>
      <td>${heatCell(a.price_change_percentage_24h_in_currency)}</td>
      <td>${heatCell(a.price_change_percentage_7d_in_currency)}</td>
      <td>${heatCell(a.price_change_percentage_30d_in_currency)}</td>
      <td>${fmtUSD(a.market_cap)}</td><td>${fmtUSD(a.total_volume)}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="meta">CoinGecko “Solana Ecosystem” category aggregate: ${cat && cat.market_cap != null
      ? fmtUSD(cat.market_cap) + ', 24h ' + fmtPct(cat.market_cap_change_24h)
      : 'returned null aggregates in the captured categories response — shown as unavailable, not estimated'}.</p></div>
  <div class="panel"><h2>Trending Solana DEX pools — GeckoTerminal</h2>
    ${pools?.pools?.length ? `<div class="tablewrap"><table>
      <thead><tr><th>Pool</th><th>Reserve (liquidity)</th><th>Vol 24h</th><th>Price Δ 24h</th>
      <th>Txns 24h (buy/sell)</th><th>Age</th><th>FDV</th></tr></thead><tbody>
      ${pools.pools.map(p => `<tr><td>${p.address
          ? `<a href="https://www.geckoterminal.com/solana/pools/${esc(p.address)}" target="_blank" rel="noopener"><b>${esc(p.name)}</b></a>`
          : `<b>${esc(p.name)}</b>`}</td>
        <td>${fmtUSD(+p.reserve_in_usd)}</td><td>${fmtUSD(+p.volume_usd_h24)}</td>
        <td>${heatCell(+p.price_change_h24)}</td>
        <td>${p.transactions_h24 ? p.transactions_h24.buys + ' / ' + p.transactions_h24.sells : 'n/a'}</td>
        <td class="meta">${ageLabel(p.pool_created_at)}<br>${esc((p.pool_created_at || '').slice(0,10))}</td>
        <td>${fmtUSD(+p.fdv_usd)}</td></tr>`).join('')}</tbody></table></div>
      <p class="meta">Source: ${esc(pools.source)} · captured ${esc(pools.captured_at)} (${timeAgo(pools.captured_at)}).
      Trending pools skew to new, thin-liquidity pairs — treat as attention evidence, not quality. Not mapped into narrative O factor in v1.</p>`
    : '<p class="sub">Pool data unavailable in this snapshot.</p>'}</div>`;
}
function buildBrief(slug) {
  const s = SCORED.find(x => x.slug === slug);
  const sigs = NRScoring.signals([s], { history: META.prior });
  const top = [...s.aggregate.rows].sort((a,b) =>
    (b.asset.price_change_percentage_7d_in_currency ?? -1e9) - (a.asset.price_change_percentage_7d_in_currency ?? -1e9));
  return {
    headline: `${s.name}: ${s.band} (${s.score?.toFixed(1) ?? 'n/a'}/100, coverage ${s.coverage.toFixed(0)}%)`,
    executive_summary: `Median tracked asset moved ${fmtPct(s.aggregate.median24h)} in 24h and ${fmtPct(s.aggregate.median7d)} in 7d; ` +
      `${s.aggregate.rising24h}/${s.aggregate.valid24h} assets are rising (breadth ${s.factors.B?.toFixed(0)}%). ` +
      `Aggregate market cap ${fmtUSD(s.aggregate.marketCap)}, 24h volume ${fmtUSD(s.aggregate.volume24h)}.`,
    key_observations: [
      `P (7d performance percentile) = ${s.factors.P?.toFixed(1) ?? 'missing'}; V (volume-intensity percentile) = ${s.factors.V?.toFixed(1) ?? 'missing'}; B (breadth) = ${s.factors.B?.toFixed(1) ?? 'missing'}.`,
      `Strongest 7d contributor: ${top[0]?.asset.name} (${fmtPct(top[0]?.asset.price_change_percentage_7d_in_currency)}); weakest: ${top[top.length-1]?.asset.name} (${fmtPct(top[top.length-1]?.asset.price_change_percentage_7d_in_currency)}).`,
      ...(sigs.length ? sigs.map(sg => `Signal: ${sg.type} — ${sg.why}`) : ['No early-signal rule fired for this narrative on current evidence.'])],
    evidence: { score: s.score, band: s.band, factors: s.factors, coverage: s.coverage,
      median_24h: s.aggregate.median24h, median_7d: s.aggregate.median7d, median_30d: s.aggregate.median30d,
      market_cap: s.aggregate.marketCap, volume_24h: s.aggregate.volume24h, tracked_assets: s.aggregate.tracked },
    risks: ['Relative-strength description only; not a prediction or trading recommendation.',
      s.factors.B != null && s.factors.B < 50 ? 'Breadth below 50%: move is concentrated in a minority of tracked assets.' : 'Breadth is not the limiting factor in this observation.'],
    limitations: [`Missing factors: ${s.missing.join(', ') || 'none'} (excluded + renormalized, coverage ${s.coverage.toFixed(0)}%).`,
      'V is volume intensity, not acceleration vs a rolling baseline. O (on-chain) is not mapped per narrative in v1.',
      'Taxonomy is a curated seed; membership is editorial.'],
    sources: [`CoinGecko /coins/markets (${META.mode}, observed ${META.observedAt})`, 'Taxonomy taxonomy-v1 (curated seed)'],
    generated_at: new Date().toISOString(),
    generator: 'deterministic evidence summary — AI provider not configured, NOT AI-generated',
    methodology_version: 'nr-v1',
  };
}
function briefText(b) {
  return [b.headline, '', b.executive_summary, '', 'Key observations:',
    ...b.key_observations.map(x => '- ' + x), '', 'Risks:', ...b.risks.map(x => '- ' + x),
    '', 'Limitations:', ...b.limitations.map(x => '- ' + x), '',
    'Sources: ' + b.sources.join(' · '), 'Generated ' + b.generated_at + ' · ' + b.generator].join('\n');
}
function renderBrief() {
  const b = buildBrief($('#briefSelect').value);
  currentBrief = b;
  $('#briefCopyBtn').disabled = false;
  $('#briefCopyBtn').textContent = 'Copy brief';
  const ev = b.evidence;
  const kv = (k, v) => `<div class="kv"><div class="k">${k}</div><div class="v" style="font-size:15px">${v}</div></div>`;
  $('#briefBody').innerHTML = `<div class="panel">
    <p class="brief-headline">${esc(b.headline)}</p>
    <h3>Executive summary</h3><p>${esc(b.executive_summary)}</p>
    <h3>Key observations</h3><ul>${b.key_observations.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3>Evidence</h3><div class="evidence-grid">
      ${kv('Score', (ev.score?.toFixed(1) ?? 'n/a') + ' · ' + esc(ev.band))}
      ${kv('P / V / B', [ev.factors.P, ev.factors.V, ev.factors.B].map(x => x?.toFixed(0) ?? '—').join(' / '))}
      ${kv('Coverage', ev.coverage.toFixed(0) + '%')}
      ${kv('Median 24h / 7d / 30d', [ev.median_24h, ev.median_7d, ev.median_30d].map(fmtPct).join(' / '))}
      ${kv('Mkt cap', fmtUSD(ev.market_cap))}${kv('Vol 24h', fmtUSD(ev.volume_24h))}
      ${kv('Tracked assets', ev.tracked_assets)}
    </div>
    <h3>Risks</h3><ul>${b.risks.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3>Limitations</h3><ul>${b.limitations.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <p class="meta">Sources: ${b.sources.map(esc).join(' · ')} · generated ${esc(b.generated_at)} · ${esc(b.generator)}</p>
    <details><summary>Structured JSON (kit AI schema fields)</summary><pre>${esc(JSON.stringify(b, null, 2))}</pre></details></div>`;
}
async function copyText(text, btn, doneLabel) {
  try { await navigator.clipboard.writeText(text); }
  catch { const ta = document.createElement('textarea'); ta.value = text;
    document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  if (btn) { const old = btn.textContent; btn.textContent = doneLabel || 'Copied ✓';
    setTimeout(() => { btn.textContent = old; }, 1800); }
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function generateReport() {
  const report = {
    report_id: 'nr-' + META.observedAt.slice(0, 10) + '-' + Math.random().toString(36).slice(2, 8),
    title: 'NARRATIVE RADAR narrative momentum report',
    methodology_version: 'nr-v1', taxonomy_version: TAX.version,
    observed_at: META.observedAt, data_mode: META.mode,
    source: 'CoinGecko /coins/markets + /coins/categories + /global',
    narratives: SCORED.map(s => ({ slug: s.slug, name: s.name,
      score: s.score == null ? null : +s.score.toFixed(4), band: s.band,
      coverage: +s.coverage.toFixed(1), factors: Object.fromEntries(
        Object.entries(s.factors).map(([k, v]) => [k, v == null ? null : +v.toFixed(4)])),
      breadth_24h: s.factors.B == null ? null : +s.factors.B.toFixed(2),
      median_7d_pct: s.aggregate.median7d, market_cap_usd: s.aggregate.marketCap,
      volume_24h_usd: s.aggregate.volume24h, tracked_assets: s.aggregate.tracked })),
    signals: NRScoring.signals(SCORED, { history: META.prior })
      .map(sg => ({ slug: sg.slug, type: sg.type, why: sg.why })),
    disclaimer: 'Descriptive analytics, not financial advice. Missing factors excluded + renormalized.',
  };
  const canonical = NRScoring.canonicalize(report);
  const hash = await sha256Hex(canonical);
  currentReport = { report, canonical, hash, memo: NRScoring.memoString(report.report_id, hash) };
  $('#downloadBtn').disabled = false;
  const hasWallet = !!(window.solana && window.solana.isPhantom) || !!window.solana;
  $('#signBtn').disabled = !hasWallet;
  $('#step1').classList.add('done');
  $('#reportBody').innerHTML = `
    <div class="kv-grid">
      <div class="kv"><div class="k">Report ID</div><div class="v mono" style="font-size:14px">${esc(report.report_id)}</div></div>
      <div class="kv"><div class="k">Observed</div><div class="v" style="font-size:14px">${esc(report.observed_at.slice(0,19).replace('T',' '))} UTC (${esc(report.data_mode)})</div></div>
      <div class="kv"><div class="k">Narratives</div><div class="v" style="font-size:14px">${report.narratives.length} scored · ${report.signals.length} signals</div></div>
    </div>
    <p class="meta" style="margin-bottom:2px">SHA-256 of canonical payload</p>
    <div class="hash-row"><code>${hash}</code>
      <button class="btn btn-ghost btn-small" type="button" id="copyHashBtn">Copy hash</button></div>
    <p class="meta" style="margin-bottom:2px">Solana Memo to attest (Devnet)</p>
    <div class="hash-row"><code>${esc(currentReport.memo)}</code>
      <button class="btn btn-ghost btn-small" type="button" id="copyMemoBtn">Copy memo</button></div>
    <p class="meta">${hasWallet
      ? 'Injected Solana wallet detected — signing is Devnet-only and only on your click (step 2).'
      : 'No injected Solana wallet detected in this browser — copy the memo to attest manually, or open this page in a wallet browser. Nothing was signed.'}</p>
    <details><summary>Canonical payload (${canonical.length} bytes)</summary><pre>${esc(canonical)}</pre></details>`;
  $('#copyHashBtn').onclick = (e) => copyText(hash, e.currentTarget);
  $('#copyMemoBtn').onclick = (e) => copyText(currentReport.memo, e.currentTarget);
}
/* --- Minimal legacy Solana tx serialization for a Memo instruction (no SDK). --- */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58decode(s) { let n = 0n; for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  const bytes = []; while (n > 0n) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
  let pad = 0; while (s[pad] === '1') pad++;
  return new Uint8Array([...Array(pad).fill(0), ...bytes]); }
function compactU16(n) { const out = []; let v = n;
  do { let b = v & 0x7f; v >>= 7; if (v) b |= 0x80; out.push(b); } while (v); return out; }
function buildMemoTx(feePayerB58, blockhashB58, memo) {
  const payer = b58decode(feePayerB58), bh = b58decode(blockhashB58);
  const memoProg = b58decode('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
  const data = new TextEncoder().encode(memo);
  const msg = [1, 0, 1, ...compactU16(2), ...payer, ...memoProg, ...bh,
    ...compactU16(1), 1, ...compactU16(0), ...compactU16(data.length), ...data];
  return new Uint8Array([...compactU16(1), ...new Uint8Array(64), ...msg]);
}
async function rpc(method, params) {
  const r = await fetch('https://api.devnet.solana.com', { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
}
async function signMemo() {
  const out = $('#verifyBody');
  try {
    if (!currentReport) throw new Error('generate a report first (step 1)');
    const provider = window.solana;
    const { publicKey } = await provider.connect();
    const { value } = await rpc('getLatestBlockhash', [{ commitment: 'finalized' }]);
    const txBytes = buildMemoTx(publicKey.toString(), value.blockhash, currentReport.memo);
    if (typeof provider.signAndSendTransaction !== 'function')
      throw new Error('wallet does not expose signAndSendTransaction');
    out.innerHTML = '<div class="verdict warn">Requesting wallet signature on Devnet… check your wallet.</div>';
    let sig;
    try {
      const res = await provider.signAndSendTransaction(
        { serialize: () => txBytes, signatures: [] }, { preflightCommitment: 'confirmed' });
      sig = res.signature || res;
    } catch (e) {
      throw new Error('wallet rejected or cannot sign a raw serialized transaction in this browser (' +
        e.message + '). Memo to attest manually: ' + currentReport.memo);
    }
    $('#verifySig').value = sig;
    $('#step2').classList.add('done');
    out.innerHTML = `<div class="verdict warn">Submitted on Devnet: <code>${esc(sig)}</code><br>
      Submission alone is not verification — run step 3.</div>`;
  } catch (e) { out.innerHTML = `<div class="verdict bad">Signing not completed: ${esc(e.message)}</div>`; }
}
async function verifySig() {
  const sig = $('#verifySig').value.trim(), out = $('#verifyBody');
  if (!sig) { out.innerHTML = '<div class="verdict warn">Paste a Devnet signature first.</div>'; return; }
  out.innerHTML = '<div class="verdict">Fetching transaction from Solana Devnet RPC…</div>';
  try {
    const tx = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
    if (!tx) { out.innerHTML = '<div class="verdict warn"><b>Not found</b> on Devnet — wrong cluster, not yet confirmed, or invalid signature.</div>'; return; }
    const logs = (tx.meta?.logMessages || []).join('\n');
    const ixs = tx.transaction.message.instructions || [];
    const memoIx = ixs.filter(ix => ix.program === 'spl-memo' ||
      ix.programId === 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
    const memoText = memoIx.map(ix => ix.parsed || '').join(' ') || logs;
    const m = memoText.match(/NARRATIVE_RADAR\|V1\|([^|\s"]+)\|([0-9a-f]{64})/);
    if (!m) { out.innerHTML = `<div class="verdict bad">Transaction found on Devnet (slot ${tx.slot}) but no
      NARRATIVE_RADAR memo in it. Status: <b>Invalid for this report</b>.</div>`; return; }
    const [, reportId, hash] = m;
    let cls = 'warn', verdict;
    if (currentReport) {
      const match = hash === currentReport.hash && reportId === currentReport.report.report_id;
      cls = match ? 'ok' : 'bad';
      verdict = match
        ? '<b>VERIFIED</b> — memo hash matches the report generated in this session (recomputed from its canonical payload).'
        : '<b>Invalid for current report</b> — memo hash/report_id do not match the report generated in this session.';
      if (match) $('#step3').classList.add('done');
    } else verdict = 'Memo found. Generate the report in this session (step 1) to compare its recomputed hash — a memo alone is not yet verified against a payload.';
    out.innerHTML = `<div class="verdict ${cls}">${verdict}
      <div class="hash-row" style="margin-top:10px"><code>${esc(hash)}</code></div>
      <span class="meta">report_id ${esc(reportId)} · slot ${tx.slot} ·
      blockTime ${tx.blockTime ? new Date(tx.blockTime*1000).toISOString() : 'n/a'} ·
      err ${tx.meta?.err ? esc(JSON.stringify(tx.meta.err)) : 'none'}</span></div>`;
  } catch (e) { out.innerHTML = `<div class="verdict bad">Verification failed (RPC/network): ${esc(e.message)}</div>`; }
}
function renderAll() {
  freshness(); renderOverview(); renderDiscovery(); renderDetail();
  renderSignals(); renderRotation(); renderSolana();
}
function showSkeletons() {
  $('#globalCards').innerHTML = '<div class="skeleton"></div>'.repeat(6);
  $('#narrativeGrid').innerHTML = '<div class="skeleton" style="min-height:260px"></div>'.repeat(6);
  $('#rankBars').innerHTML = '<div class="skeleton" style="min-height:220px"></div>';
}
function initNavHighlight() {
  const links = document.querySelectorAll('.sidenav a, .mobilenav a');
  const byId = {};
  links.forEach(a => { (byId[a.getAttribute('href').slice(1)] ||= []).push(a); });
  const obs = new IntersectionObserver((entries) => {
    entries.forEach(en => { if (en.isIntersecting) {
      links.forEach(a => a.classList.remove('active'));
      (byId[en.target.id] || []).forEach(a => {
        a.classList.add('active');
        if (a.closest('.mobilenav')) a.scrollIntoView({ block: 'nearest', inline: 'center' });
      });
    }});
  }, { rootMargin: '-30% 0px -60% 0px' });
  document.querySelectorAll('.panel-section').forEach(s => obs.observe(s));
}
async function refresh() {
  const btn = $('#refreshBtn'), icon = btn.querySelector('.refresh-icon');
  btn.disabled = true; icon.classList.add('spinning');
  $('#freshness').textContent = 'fetching live…';
  try { await loadData(true); } finally { btn.disabled = false; icon.classList.remove('spinning'); }
}
async function init() {
  showSkeletons(); initNavHighlight();
  try {
    await loadData(false);
    const opts = SCORED.map(s => `<option value="${s.slug}">${esc(s.name)}</option>`).join('');
    $('#detailSelect').innerHTML = opts; $('#briefSelect').innerHTML = opts;
    renderDetail();
  } catch (e) {
    $('#freshness').textContent = 'data failed to load';
    $('#dataStatus').innerHTML = '<p class="sub">Failed to load taxonomy/snapshot: ' + esc(e.message) +
      ' — serve over http (python3 server.py), not file://.</p>';
  }
}
$('#refreshBtn').onclick = refresh;
$('#search').oninput = renderDiscovery;
$('#bandFilter').onchange = renderDiscovery;
$('#sortBy').onchange = renderDiscovery;
$('#detailSelect').onchange = renderDetail;
$('#briefBtn').onclick = renderBrief;
$('#briefCopyBtn').onclick = (e) => { if (currentBrief) copyText(briefText(currentBrief), e.currentTarget, 'Copied ✓'); };
$('#reportBtn').onclick = generateReport;
$('#downloadBtn').onclick = () => {
  if (!currentReport) return;
  const blob = new Blob([JSON.stringify({ ...currentReport.report,
    _attestation: { canonical_sha256: currentReport.hash, memo: currentReport.memo } }, null, 2)],
    { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = currentReport.report.report_id + '.json'; a.click(); URL.revokeObjectURL(a.href);
  $('#step2').classList.add('done');
};
$('#signBtn').onclick = signMemo;
$('#verifyBtn').onclick = verifySig;
init();
