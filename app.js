'use strict';
/* NARRATIVE RADAR app. Live chain: configured proxy (NR_CONFIG.apiBase, key
   server-side) -> browser-direct public CoinGecko -> bundled snapshot.
   Always labelled with the path that actually served data. No fabricated values. */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = (x) => (typeof x === 'number' && isFinite(x)) ? x : null;
const fmtUSD = (x) => num(x) == null ? 'n/a' : x >= 1e12 ? '$' + (x/1e12).toFixed(2) + 'T'
  : x >= 1e9 ? '$' + (x/1e9).toFixed(2) + 'B' : x >= 1e6 ? '$' + (x/1e6).toFixed(1) + 'M'
  : '$' + x.toLocaleString('en-US', {maximumFractionDigits: 2});
const fmtPrice = (x) => num(x) == null ? 'n/a' : '$' + x.toLocaleString('en-US',
  {minimumFractionDigits: x < 1 ? 4 : 2, maximumFractionDigits: x < 0.01 ? 6 : x < 1 ? 4 : 2});
const fmtPct = (x) => num(x) == null ? 'n/a' : (x >= 0 ? '+' : '') + x.toFixed(2) + '%';
const pctCls = (x) => num(x) == null ? '' : x >= 0 ? 'pos' : 'neg';
const bandCls = (b) => /Strong|Exceptional/.test(b) ? 'band-strong' : b === 'Neutral' ? 'band-neutral' : 'band-weak';
const timeAgo = (iso) => { const s = (Date.now() - new Date(iso)) / 1000;
  return s < 120 ? 'just now' : s < 3600 ? Math.round(s/60) + ' min ago'
  : s < 86400 ? (s/3600).toFixed(1) + ' h ago' : (s/86400).toFixed(1) + ' days ago'; };

let TAX = null, SNAP = null, SCORED = [], META = {}, compareSet = new Set(), currentReport = null;

function history() { try { return JSON.parse(localStorage.getItem('nr_history_v1') || '[]'); } catch { return []; } }
function recordHistory(observedAt) {
  const h = history();
  if (h.length && h[h.length-1].t === observedAt) return h;
  const scores = {}; SCORED.forEach(s => { if (s.score != null) scores[s.slug] = +s.score.toFixed(2); });
  h.push({ t: observedAt, scores }); while (h.length > 50) h.shift();
  try { localStorage.setItem('nr_history_v1', JSON.stringify(h)); } catch {}
  return h;
}
function priorScores(h) { // all but latest observation, per slug
  const out = {}; h.slice(0, -1).forEach(o => Object.entries(o.scores).forEach(([k,v]) => (out[k] ||= []).push(v)));
  return out;
}
async function fetchJSON(url, ms = 12000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json(); } finally { clearTimeout(t); }
}
async function tryLive(kind, urls, ids) {
  // Sequential (not parallel) to stay gentle on public rate limits.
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
  // Live chain, best first: (1) configured proxy (Worker with server-side key,
  // or local server.py on localhost), (2) browser-direct public CoinGecko
  // (CORS verified 2026-12-13), (3) bundled snapshot. Labels say which served.
  if (forceLive || location.protocol.startsWith('http')) {
    const apiBase = (window.NR_CONFIG && NR_CONFIG.apiBase) || '';
    const isLocal = ['localhost','127.0.0.1'].includes(location.hostname);
    const attempts = [];
    if (apiBase || isLocal) attempts.push(['live-proxy', {
      markets: apiBase + '/api/markets?ids=' + ids.join(','),
      global: apiBase + '/api/global', pools: apiBase + '/api/solana-pools' }]);
    attempts.push(['live-direct', {
      markets: 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=' + ids.join(',') +
        '&price_change_percentage=24h,7d,30d&sparkline=false&per_page=250',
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
  // score with prior browser history (excluding an identical-timestamp entry)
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
    el.textContent = (META.mode === 'live-proxy' ? '● LIVE via proxy · ' : '● LIVE direct CoinGecko · ')
      + new Date(META.observedAt).toLocaleTimeString(); }
  else { el.className = 'badge badge-warn';
    el.textContent = '◐ SNAPSHOT ' + timeAgo(META.observedAt) + ' · ' + META.observedAt.slice(0,16).replace('T',' ') + ' UTC (stale)'; }
}
function rankList(el, rows) {
  el.innerHTML = rows.map(s => `<div class="score-row" style="justify-content:space-between">
    <span><a href="#detail" data-detail="${s.slug}">${esc(s.name)}</a>
    <span class="meta">breadth ${s.factors.B?.toFixed(0) ?? 'n/a'}% · coverage ${s.coverage.toFixed(0)}%</span></span>
    <span class="score ${bandCls(s.band)}" style="font-size:22px">${s.score?.toFixed(1) ?? 'n/a'}</span></div>`).join('');
  el.querySelectorAll('[data-detail]').forEach(a => a.onclick = () => selectDetail(a.dataset.detail));
}
function renderOverview() {
  const g = META.global || {};
  const mcap = g.total_market_cap?.usd, vol = g.total_volume?.usd;
  const cards = [
    ['Total market cap', fmtUSD(mcap), '24h ' + fmtPct(g.market_cap_change_percentage_24h_usd)],
    ['24h volume', fmtUSD(vol), 'all tracked markets'],
    ['BTC dominance', num(g.market_cap_percentage?.btc)?.toFixed(1) + '%', 'ETH ' + num(g.market_cap_percentage?.eth)?.toFixed(1) + '%'],
    ['Active cryptos', (g.active_cryptocurrencies ?? 'n/a').toLocaleString?.() ?? 'n/a', (g.markets ?? 'n/a') + ' markets'],
    ['Narratives tracked', SCORED.length, TAX.narratives.reduce((s,n)=>s+n.assets.length,0) + ' memberships · ' + Object.keys(META.assets).length + ' assets with data'],
    ['Early signals', NRScoring.signals(SCORED, {history: META.prior}).length, 'rule-based, see Early Signals'],
  ];
  $('#globalCards').innerHTML = cards.map(([l,v,s]) =>
    `<div class="card"><div class="label">${l}</div><div class="value">${v}</div><div class="meta">${s}</div></div>`).join('');
  rankList($('#strongest'), SCORED.slice(0, 4));
  rankList($('#weakest'), SCORED.slice(-4).reverse());
  $('#dataStatus').innerHTML =
    `mode: ${META.mode}${META.liveError ? ' (live fetch failed: ' + esc(META.liveError) + ' — showing bundled snapshot)' : ''}<br>` +
    `observed_at: ${esc(META.observedAt)} (${timeAgo(META.observedAt)})<br>` +
    `source: ${META.mode === 'live-proxy' ? 'CoinGecko via configured proxy (API key stays server-side)' : META.mode === 'live-direct' ? 'CoinGecko public API, browser-direct (no key; category aggregates from bundled snapshot)' : 'CoinGecko public API snapshot captured at build time'}<br>` +
    `methodology: nr-v1 · coverage per narrative shown on cards · browser-collected observations: ${META.history.length} (localStorage, this browser only)`;
}
function prevScore(slug) {
  const h = META.history; if (h.length < 2) return null;
  return h[h.length-2].scores[slug] ?? null;
}
function renderDiscovery() {
  const q = $('#search').value.toLowerCase(), band = $('#bandFilter').value, sort = $('#sortBy').value;
  let rows = SCORED.filter(s => (!band || s.band === band) &&
    (!q || s.name.toLowerCase().includes(q) ||
      TAX.narratives.find(n => n.slug === s.slug).assets.some(a =>
        a.name.toLowerCase().includes(q) || a.symbol.toLowerCase() === q)));
  const key = { score: s => s.score ?? -1, mcap: s => s.aggregate.marketCap ?? 0,
    volume: s => s.aggregate.volume24h ?? 0, breadth: s => s.factors.B ?? -1 }[sort];
  rows = sort === 'name' ? rows.sort((a,b) => a.name.localeCompare(b.name))
                         : rows.sort((a,b) => key(b) - key(a));
  $('#narrativeGrid').innerHTML = rows.length ? rows.map(s => {
    const prev = prevScore(s.slug), d = (prev != null && s.score != null) ? s.score - prev : null;
    return `<article class="narr-card" data-slug="${s.slug}" tabindex="0">
      <h3>${esc(s.name)}</h3><div class="meta">${s.aggregate.tracked} tracked assets · coverage ${s.coverage.toFixed(0)}% (${s.reliability})</div>
      <div class="score-row"><span class="score ${bandCls(s.band)}">${s.score?.toFixed(1) ?? 'n/a'}</span>
      <span class="badge">${esc(s.band)}</span>
      ${d != null ? `<span class="meta ${pctCls(d)}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)} vs prev obs</span>` : '<span class="meta">no prior obs</span>'}</div>
      <div class="meta">Breadth 24h <b>${s.factors.B?.toFixed(0) ?? 'n/a'}%</b> (${s.aggregate.rising24h}/${s.aggregate.valid24h} rising) ·
      median 7d <span class="${pctCls(s.aggregate.median7d)}">${fmtPct(s.aggregate.median7d)}</span></div>
      <div class="meta">Mkt cap ${fmtUSD(s.aggregate.marketCap)} · Vol 24h ${fmtUSD(s.aggregate.volume24h)}</div>
      <label class="meta" onclick="event.stopPropagation()"><input type="checkbox" data-compare="${s.slug}"
        ${compareSet.has(s.slug) ? 'checked' : ''}> compare</label></article>`;
  }).join('') : '<div class="panel"><img src="public/icons/empty-state.svg" width="64" alt=""><p class="sub">No narratives match. Clear search/filter.</p></div>';
  document.querySelectorAll('.narr-card').forEach(c => {
    c.onclick = () => { selectDetail(c.dataset.slug); location.hash = '#detail'; };
    c.onkeydown = (e) => { if (e.key === 'Enter') c.onclick(); };
  });
  document.querySelectorAll('[data-compare]').forEach(cb => cb.onchange = () => {
    if (cb.checked && compareSet.size >= 3) { cb.checked = false; alert('Compare is limited to 3 narratives.'); return; }
    cb.checked ? compareSet.add(cb.dataset.compare) : compareSet.delete(cb.dataset.compare);
    renderCompare();
  });
  renderCompare();
}
function renderCompare() {
  const rows = SCORED.filter(s => compareSet.has(s.slug));
  $('#compareBox').hidden = rows.length < 2;
  if (rows.length < 2) return;
  const line = (label, f) => `<tr><td>${label}</td>${rows.map(f).join('')}</tr>`;
  $('#compareTable').innerHTML = `<table><tr><th></th>${rows.map(s => `<th>${esc(s.name)}</th>`).join('')}</tr>` +
    line('Score', s => `<td>${s.score?.toFixed(1)} (${esc(s.band)})</td>`) +
    line('P / V / B', s => `<td>${[s.factors.P, s.factors.V, s.factors.B].map(x => x?.toFixed(0) ?? '—').join(' / ')}</td>`) +
    line('Coverage', s => `<td>${s.coverage.toFixed(0)}%</td>`) +
    line('Median 24h / 7d / 30d', s => `<td>${[s.aggregate.median24h, s.aggregate.median7d, s.aggregate.median30d].map(fmtPct).join(' / ')}</td>`) +
    line('Mkt cap / Vol', s => `<td>${fmtUSD(s.aggregate.marketCap)} / ${fmtUSD(s.aggregate.volume24h)}</td>`) + '</table>';
}

function selectDetail(slug) { $('#detailSelect').value = slug; renderDetail(); }
function factorBar(label, v, note) {
  return `<div class="factor"><span>${label}</span>
    <span class="bar"><i style="width:${v == null ? 0 : v.toFixed(0)}%"></i></span>
    <span>${v == null ? '<span class="badge badge-warn">missing</span>' : v.toFixed(1)}</span></div>
    <div class="meta" style="margin:-6px 0 8px 180px">${note}</div>`;
}
function renderDetail() {
  const s = SCORED.find(x => x.slug === $('#detailSelect').value) || SCORED[0];
  if (!s) return;
  const n = TAX.narratives.find(x => x.slug === s.slug);
  const cat = META.categories?.[n.coingecko_category_id];
  const rows = [...s.aggregate.rows].sort((a,b) =>
    (b.asset.price_change_percentage_7d_in_currency ?? -1e9) - (a.asset.price_change_percentage_7d_in_currency ?? -1e9));
  $('#detailBody').innerHTML = `
  <div class="panel"><h2>${esc(s.name)} — <span class="${bandCls(s.band)}">${s.score?.toFixed(1) ?? 'n/a'} ${esc(s.band)}</span></h2>
    <p class="sub">${esc(n.description)} Curated seed taxonomy (editorial), reviewed ${esc(TAX.reviewed_at)}.
    Methodology <code>nr-v1</code> · coverage <b>${s.coverage.toFixed(0)}%</b> (${s.reliability}) ·
    available: ${s.available.join(', ') || 'none'} · missing: ${s.missing.join(', ') || 'none'} ·
    observed ${esc(META.observedAt)} (${META.mode})</p>
    ${factorBar('P performance (w .25)', s.factors.P, 'percentile of median 7d change (' + fmtPct(s.aggregate.median7d) + ') across 12 narratives')}
    ${factorBar('V volume intensity (w .25)', s.factors.V, 'percentile of Σvol/Σmcap = ' + (s.aggregate.turnover != null ? (s.aggregate.turnover*100).toFixed(2) + '%' : 'n/a') + ' — proxy, no rolling baseline yet')}
    ${factorBar('B breadth (w .20)', s.factors.B, s.aggregate.rising24h + '/' + s.aggregate.valid24h + ' tracked assets rising in 24h; 7d breadth ' + (s.aggregate.breadth7d?.toFixed(0) ?? 'n/a') + '%')}
    ${factorBar('O on-chain (w .20)', s.factors.O, 'no narrative-mapped on-chain evidence in v1 — excluded, not zero')}
    ${factorBar('C consistency (w .10)', s.factors.C, META.history.length >= 2 ? 'from ' + META.history.length + ' browser-collected observations' : 'needs ≥2 observations in this browser')}
    <p class="meta">Aggregate (unique assets, duplicates prevented): mkt cap ${fmtUSD(s.aggregate.marketCap)} · vol 24h ${fmtUSD(s.aggregate.volume24h)}
    ${cat ? `· CoinGecko category “${esc(cat.name)}”: mkt cap ${fmtUSD(cat.market_cap)}, 24h ${fmtPct(cat.market_cap_change_24h)}, vol ${fmtUSD(cat.volume_24h)} (updated ${esc(cat.updated_at ?? 'n/a')})` : '· CoinGecko category aggregate unavailable in snapshot'}
    </p></div>
  <div class="panel tablewrap"><h2>Contributing assets (sorted by 7d)</h2><table>
    <tr><th>Asset</th><th>Price</th><th>24h</th><th>7d</th><th>30d</th><th>Mkt cap</th><th>Vol 24h</th><th>Confidence</th><th>Why included</th></tr>
    ${rows.map(({member, asset}) => `<tr><td><b>${esc(asset.name)}</b> <span class="meta">${esc(asset.symbol.toUpperCase())} · ${esc(asset.id)}</span></td>
      <td>${fmtPrice(asset.current_price)}</td>
      <td class="${pctCls(asset.price_change_percentage_24h_in_currency)}">${fmtPct(asset.price_change_percentage_24h_in_currency)}</td>
      <td class="${pctCls(asset.price_change_percentage_7d_in_currency)}">${fmtPct(asset.price_change_percentage_7d_in_currency)}</td>
      <td class="${pctCls(asset.price_change_percentage_30d_in_currency)}">${fmtPct(asset.price_change_percentage_30d_in_currency)}</td>
      <td>${fmtUSD(asset.market_cap)}</td><td>${fmtUSD(asset.total_volume)}</td>
      <td>${member.confidence} (${esc(member.membership_type)})</td>
      <td style="white-space:normal;text-align:left" class="meta">${esc(member.rationale)}</td></tr>`).join('')}
  </table><p class="meta">Source: CoinGecko /coins/markets (${META.mode}, ${esc(META.observedAt)}). Classification source per asset: curated seed, ID verified live.</p></div>`;
}
function renderSignals() {
  const sigs = NRScoring.signals(SCORED, { history: META.prior });
  $('#signalList').innerHTML = sigs.length ? sigs.map(sg => `
    <div class="panel signal"><h2>${esc(sg.type)} — ${esc(sg.name)}
      <span class="badge badge-violet">${esc(sg.lifecycle)}</span></h2>
      <p><b>Why it fired:</b> ${esc(sg.why)}</p>
      <p class="meta">Score ${sg.score?.toFixed(1) ?? 'n/a'} · coverage ${sg.coverage.toFixed(0)}% · methodology ${sg.methodology_version} · observed ${esc(META.observedAt)}</p>
      <p class="meta">Limitations: ${esc(sg.limitations)}</p></div>`).join('')
    : '<div class="panel">No signals fired on the current evidence. That is a result, not an error.</div>';
}
function renderRotation() {
  const heat = (x) => num(x) == null ? 'n/a'
    : `<span class="heat" style="background:${x >= 0 ? 'rgba(34,197,94,.18)' : 'rgba(239,68,68,.18)'}">${fmtPct(x)}</span>`;
  $('#rotationTable').innerHTML = `<table><tr><th>Narrative</th><th>Score</th><th>Δ vs prev obs</th>
    <th>Median 24h</th><th>Median 7d</th><th>Median 30d</th><th>Breadth 24h</th><th>Turnover</th></tr>` +
    SCORED.map(s => { const p = prevScore(s.slug), d = (p != null && s.score != null) ? s.score - p : null;
      return `<tr><td>${esc(s.name)}</td><td><b>${s.score?.toFixed(1) ?? 'n/a'}</b> ${esc(s.band)}</td>
      <td>${d == null ? '<span class="meta">no prior obs</span>' : `<span class="${pctCls(d)}">${d >= 0 ? '+' : ''}${d.toFixed(1)}</span>`}</td>
      <td>${heat(s.aggregate.median24h)}</td><td>${heat(s.aggregate.median7d)}</td><td>${heat(s.aggregate.median30d)}</td>
      <td>${s.factors.B?.toFixed(0) ?? 'n/a'}%</td>
      <td>${s.aggregate.turnover != null ? (s.aggregate.turnover*100).toFixed(2) + '%' : 'n/a'}</td></tr>`; }).join('') +
    `</table><p class="meta">Relative narrative strength only. Δ uses browser-collected observations (${META.history.length} stored locally); a first visit has no prior observation and none is invented.</p>`;
}
function renderSolana() {
  const solIds = ['solana','jupiter-exchange-solana','bonk','dogwifcoin','popcat','pyth-network','raydium'];
  const rows = solIds.map(id => META.assets[id]).filter(Boolean);
  const cat = META.categories?.['solana-ecosystem'];
  const pools = META.pools;
  $('#solanaBody').innerHTML = `
  <div class="panel"><h2>Solana narrative assets (from taxonomy)</h2><div class="tablewrap"><table>
    <tr><th>Asset</th><th>Price</th><th>24h</th><th>7d</th><th>Mkt cap</th><th>Vol 24h</th></tr>
    ${rows.map(a => `<tr><td><b>${esc(a.name)}</b> <span class="meta">${esc(a.symbol.toUpperCase())}</span></td>
      <td>${fmtPrice(a.current_price)}</td>
      <td class="${pctCls(a.price_change_percentage_24h_in_currency)}">${fmtPct(a.price_change_percentage_24h_in_currency)}</td>
      <td class="${pctCls(a.price_change_percentage_7d_in_currency)}">${fmtPct(a.price_change_percentage_7d_in_currency)}</td>
      <td>${fmtUSD(a.market_cap)}</td><td>${fmtUSD(a.total_volume)}</td></tr>`).join('')}
    </table></div>
    <p class="meta">CoinGecko “Solana Ecosystem” category aggregate: ${cat && cat.market_cap != null
      ? fmtUSD(cat.market_cap) + ', 24h ' + fmtPct(cat.market_cap_change_24h)
      : 'returned null aggregates in the captured categories response — shown as unavailable, not estimated'}.</p></div>
  <div class="panel"><h2>Trending Solana DEX pools — GeckoTerminal</h2>
    ${pools?.pools?.length ? `<div class="tablewrap"><table>
      <tr><th>Pool</th><th>Reserve (liquidity)</th><th>Vol 24h</th><th>Price Δ 24h</th><th>Txns 24h (buy/sell)</th><th>Created</th></tr>
      ${pools.pools.map(p => `<tr><td><b>${esc(p.name)}</b></td><td>${fmtUSD(+p.reserve_in_usd)}</td>
        <td>${fmtUSD(+p.volume_usd_h24)}</td>
        <td class="${pctCls(+p.price_change_h24)}">${fmtPct(+p.price_change_h24)}</td>
        <td>${p.transactions_h24 ? p.transactions_h24.buys + ' / ' + p.transactions_h24.sells : 'n/a'}</td>
        <td class="meta">${esc((p.pool_created_at || '').slice(0,10))}</td></tr>`).join('')}</table></div>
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
function renderBrief() {
  const b = buildBrief($('#briefSelect').value);
  $('#briefBody').innerHTML = `<div class="panel"><h2>${esc(b.headline)}</h2><p>${esc(b.executive_summary)}</p>
    <h2>Key observations</h2><ul>${b.key_observations.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <h2>Risks & limitations</h2><ul>${[...b.risks, ...b.limitations].map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <p class="meta">Sources: ${b.sources.map(esc).join(' · ')} · generated ${esc(b.generated_at)} · ${esc(b.generator)}</p>
    <details><summary>Structured JSON (kit AI schema fields)</summary><pre>${esc(JSON.stringify(b, null, 2))}</pre></details></div>`;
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
  $('#reportBody').innerHTML =
    `report_id: ${esc(report.report_id)}<br>sha256(canonical): ${hash}<br>memo: ${esc(currentReport.memo)}<br>` +
    (hasWallet ? 'Injected Solana wallet detected — signing is Devnet-only and only on your click.'
               : 'No injected Solana wallet detected in this browser — copy the memo above to attest manually, or open this page in a wallet browser. Nothing was signed.') +
    `<details><summary>Canonical payload (${canonical.length} bytes)</summary><pre>${esc(canonical)}</pre></details>`;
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
    if (!currentReport) throw new Error('generate a report first');
    const provider = window.solana;
    const { publicKey } = await provider.connect();
    const { value } = await rpc('getLatestBlockhash', [{ commitment: 'finalized' }]);
    const txBytes = buildMemoTx(publicKey.toString(), value.blockhash, currentReport.memo);
    // Wallet adapters accept a serialized tx via signAndSendTransaction with a
    // Transaction-like object; Phantom also accepts {message} flows in some
    // versions. We try the standard path and report honestly if unsupported.
    if (typeof provider.signAndSendTransaction !== 'function')
      throw new Error('wallet does not expose signAndSendTransaction');
    out.textContent = 'Requesting wallet signature on Devnet… (check your wallet)';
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
    out.innerHTML = `Submitted on Devnet: <code>${esc(sig)}</code> — now click Verify; submission alone is not verification.`;
  } catch (e) { out.textContent = 'Signing not completed: ' + e.message; }
}
async function verifySig() {
  const sig = $('#verifySig').value.trim(), out = $('#verifyBody');
  if (!sig) { out.textContent = 'Paste a Devnet signature first.'; return; }
  out.textContent = 'Fetching transaction from Solana Devnet RPC…';
  try {
    const tx = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
    if (!tx) { out.textContent = 'Not found on Devnet (wrong cluster, not yet confirmed, or invalid signature).'; return; }
    const logs = (tx.meta?.logMessages || []).join('\n');
    const ixs = tx.transaction.message.instructions || [];
    const memoIx = ixs.filter(ix => ix.program === 'spl-memo' ||
      ix.programId === 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
    const memoText = memoIx.map(ix => ix.parsed || '').join(' ') || logs;
    const m = memoText.match(/NARRATIVE_RADAR\|V1\|([^|\s"]+)\|([0-9a-f]{64})/);
    if (!m) { out.innerHTML = `Transaction found on Devnet (slot ${tx.slot}) but no NARRATIVE_RADAR memo found. Status: <b>Invalid for this report</b>.`; return; }
    const [, reportId, hash] = m;
    let verdict = 'Memo found. ';
    if (currentReport) verdict += (hash === currentReport.hash && reportId === currentReport.report.report_id)
      ? '<b>VERIFIED</b> — memo hash matches the report generated in this session (recomputed from canonical payload).'
      : '<b>Invalid for current report</b> — memo hash/report_id do not match the report generated in this session.';
    else verdict += 'Generate the report in this session to compare its recomputed hash; memo alone is not yet verified against a payload.';
    out.innerHTML = `${verdict}<br>report_id: ${esc(reportId)}<br>hash: ${esc(hash)}<br>slot: ${tx.slot} · blockTime: ${tx.blockTime ? new Date(tx.blockTime*1000).toISOString() : 'n/a'} · err: ${tx.meta?.err ? JSON.stringify(tx.meta.err) : 'none'}`;
  } catch (e) { out.textContent = 'Verification failed (RPC/network): ' + e.message; }
}
function renderAll() {
  freshness(); renderOverview(); renderDiscovery(); renderDetail();
  renderSignals(); renderRotation(); renderSolana();
}
async function init() {
  try {
    await loadData(false);
    const opts = SCORED.map(s => `<option value="${s.slug}">${esc(s.name)}</option>`).join('');
    $('#detailSelect').innerHTML = opts; $('#briefSelect').innerHTML = opts;
    renderDetail();
  } catch (e) {
    $('#freshness').textContent = 'data failed to load';
    $('#dataStatus').textContent = 'Failed to load taxonomy/snapshot: ' + e.message +
      ' — serve over http (python3 server.py), not file://.';
  }
}
$('#refreshBtn').onclick = async () => { $('#freshness').textContent = 'fetching live…'; await loadData(true); };
$('#search').oninput = renderDiscovery;
$('#bandFilter').onchange = renderDiscovery;
$('#sortBy').onchange = renderDiscovery;
$('#detailSelect').onchange = renderDetail;
$('#briefBtn').onclick = renderBrief;
$('#reportBtn').onclick = generateReport;
$('#downloadBtn').onclick = () => {
  if (!currentReport) return;
  const blob = new Blob([JSON.stringify({ ...currentReport.report,
    _attestation: { canonical_sha256: currentReport.hash, memo: currentReport.memo } }, null, 2)],
    { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = currentReport.report.report_id + '.json'; a.click(); URL.revokeObjectURL(a.href);
};
$('#signBtn').onclick = signMemo;
$('#verifyBtn').onclick = verifySig;
init();
