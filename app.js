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
/* Distinct crops of the generated constellation artwork per narrative slug:
   [background-position-x %, y %, background-size %]. Decorative only. */
const ART_POS = { 'ai-agents':[6,16,270], 'depin':[32,74,310], 'rwa':[58,22,260],
  'defi':[84,64,300], 'meme':[18,88,330], 'gaming':[46,42,280], 'layer1':[72,10,250],
  'layer2':[94,86,320], 'infra-oracles':[40,8,290], 'payments':[64,92,270],
  'privacy':[12,52,300], 'storage':[88,34,260] };
const artStyle = (slug) => { const a = ART_POS[slug] || [50,50,280];
  return `background-position:${a[0]}% ${a[1]}%;background-size:${a[2]}% auto`; };
function scoreGauge(s) {
  const v = s.score == null ? 0 : Math.max(0, Math.min(100, s.score));
  const r = 38, c = 2 * Math.PI * r;
  return `<div class="gauge" role="img" aria-label="Momentum score ${s.score?.toFixed(1) ?? 'unavailable'} of 100, ${esc(s.band)}">
    <svg viewBox="0 0 92 92" aria-hidden="true">
      <circle class="g-track" cx="46" cy="46" r="${r}"/>
      <circle class="g-arc" cx="46" cy="46" r="${r}" stroke-dasharray="${(c * v / 100).toFixed(1)} ${c.toFixed(1)}"/>
    </svg>
    <div class="gauge-num"><b class="${bandCls(s.band)}">${s.score?.toFixed(1) ?? 'n/a'}</b></div>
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
  ? `<img class="coin-logo" src="${esc(a.image.replace('/large/', '/small/'))}" alt="" width="${size||20}" height="${size||20}" loading="lazy">` : '';
document.addEventListener('error', (e) => {
  if (e.target && e.target.tagName === 'IMG' && e.target.classList.contains('coin-logo')) e.target.remove();
}, true);
const heatCell = (x) => num(x) == null ? '<span class="meta">n/a</span>'
  : `<span class="heat ${pctCls(x)}" style="background:${x >= 0 ? 'rgba(34,197,94,.16)' : 'rgba(248,113,113,.16)'}">${fmtPct(x)}</span>`;

let TAX = null, SNAP = null, SCORED = [], META = {}, compareSet = new Set(),
    currentReport = null, currentBrief = null, signalFilter = '', detailSort = '7d', timeframe = '7d', signalShowAll = false;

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
async function fetchProviders(apiBase, isLocal) {
  const out = { defillama: null, fearGreed: null };
  const urls = (apiBase || isLocal)
    ? { defillama: apiBase + '/api/defillama-chains', fearGreed: apiBase + '/api/fear-greed' }
    : { defillama: 'https://api.llama.fi/v2/chains',
        fearGreed: 'https://api.alternative.me/fng/?limit=1' };
  const [llamaRes, fngRes] = await Promise.allSettled([
    fetchJSON(urls.defillama), fetchJSON(urls.fearGreed)]);
  try { const d = llamaRes.status === 'fulfilled' ? llamaRes.value : null;
    if (Array.isArray(d)) { const sol = d.find(c => c.name === 'Solana');
      out.defillama = { source: 'DeFiLlama api.llama.fi/v2/chains',
        captured_at: new Date().toISOString(), solana_tvl_usd: sol?.tvl ?? null,
        total_chain_tvl_usd: d.reduce((a,c) => a + (c.tvl || 0), 0), chains: d.length }; }
  } catch {}
  try { const d = fngRes.status === 'fulfilled' ? fngRes.value : null; const row = d?.data?.[0];
    if (row) out.fearGreed = { source: 'Alternative.me Fear & Greed Index',
      captured_at: new Date().toISOString(), value: +row.value,
      classification: row.value_classification, timestamp: +row.timestamp };
  } catch {}
  return out;
}
async function fetchSharedHistory() {
  try { const r = await fetch('data/history.jsonl'); if (!r.ok) return [];
    const txt = await r.text();
    return txt.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}
async function loadData(forceLive) {
  TAX = TAX || await fetchJSON('data/taxonomy.json');
  SNAP = SNAP || await fetchJSON('data/snapshot.json');
  const ids = [...new Set([...TAX.narratives.flatMap(n => n.assets.map(a => a.coingecko_id)), 'bitcoin', 'ethereum'])];
  let assets = SNAP.assets, global = SNAP.global, categories = SNAP.categories,
      pools = SNAP.solana_trending_pools, mode = 'snapshot', observedAt = SNAP.captured_at, liveError = null;
  if (!SCORED.length) { // render real snapshot immediately; live upgrades after
    META = { mode: 'snapshot', observedAt, global, categories, pools, liveError: null,
      assets, providers: { defillama: SNAP.defillama || null,
        fearGreed: SNAP.fear_greed || null, state: 'Snapshot · stale' },
      sharedHistory: [], history: history(), prior: {} };
    SCORED = NRScoring.scoreAllV2(TAX.narratives, assets,
      { history: {}, freshnessHours: Math.max(0, (Date.now()-new Date(observedAt))/3600000) });
    const opts = SCORED.map(x => `<option value="${x.slug}">${esc(x.name)}</option>`).join('');
    if (!$('#detailSelect').options.length) { $('#detailSelect').innerHTML = opts; $('#briefSelect').innerHTML = opts; }
    renderAll();
  }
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
  let providers = { defillama: SNAP.defillama || null, fearGreed: SNAP.fear_greed || null,
    state: 'Snapshot · stale' };
  if (location.protocol.startsWith('http')) {
    const apiBase2 = (window.NR_CONFIG && NR_CONFIG.apiBase) || '';
    const live = await fetchProviders(apiBase2, ['localhost','127.0.0.1'].includes(location.hostname));
    if (live.defillama || live.fearGreed) {
      providers = { defillama: live.defillama || providers.defillama,
        fearGreed: live.fearGreed || providers.fearGreed,
        state: (live.defillama && live.fearGreed) ? 'Live' : 'Partial' };
    }
  }
  const sharedHistory = await fetchSharedHistory();
  META = { mode, observedAt, global, categories, pools, liveError, assets, providers, sharedHistory };
  const h0 = history().filter(o => o.t !== observedAt);
  const prior = {}; h0.forEach(o => Object.entries(o.scores).forEach(([k,v]) => (prior[k] ||= []).push(v)));
  if (sharedHistory.length) TAX.narratives.forEach(n => {
    const vals = sharedHistory.map(h => h.narratives?.[n.slug]?.score).filter(v => v != null);
    if (vals.length) prior[n.slug] = vals;
  });
  const freshnessHours = mode === 'snapshot'
    ? Math.max(0, (Date.now() - new Date(observedAt)) / 3600000) : 0;
  SCORED = NRScoring.scoreAllV2(TAX.narratives, assets, { history: prior, freshnessHours });
  META.history = recordHistory(observedAt);
  META.prior = prior;
  renderAll();
}
function freshness() {
  const el = $('#freshness');
  if (META.mode !== 'snapshot') { el.className = 'badge badge-live';
    el.textContent = '● LIVE · CoinGecko'; }
  else { el.className = 'badge badge-warn';
    el.textContent = '◐ Snapshot · ' + timeAgo(META.observedAt) + ' · stale'; }
  const banner = $('#errorBanner');
  if (META.liveError) {
    banner.hidden = false;
    banner.innerHTML = `Live failed — snapshot (${timeAgo(META.observedAt)}, stale).` +
      `<button class="btn btn-ghost btn-small" type="button" id="retryBtn">Retry</button>`;
    $('#retryBtn').onclick = refresh;
  } else banner.hidden = true;
}
function sparkSVG(s, w, h) {
  const idx = NRScoring.sparklineIndex(s.aggregate.rows, 28);
  if (!idx) return '<p class="meta">7d —</p>';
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
    <div class="meta spark-cap">7d <span class="${pctCls(idx.changePct)}">${fmtPct(idx.changePct)}</span></div>`;
}
function bigChart(s) {
  const idx = NRScoring.sparklineIndex(s.aggregate.rows.filter(r => !r.stablecoin), 28);
  if (!idx) return '<p class="meta">7d index unavailable.</p>';
  const w = 680, h = 150, padL = 44, padR = 10, padT = 12, padB = 24;
  const pts = idx.points, min = Math.min(...pts), max = Math.max(...pts), span = (max-min) || 1;
  const X = i => padL + i/(pts.length-1)*(w-padL-padR);
  const Y = v => padT + (max-v)/span*(h-padT-padB);
  const line = pts.map((v,i)=>X(i).toFixed(1)+','+Y(v).toFixed(1)).join(' ');
  const col = idx.changePct >= 0 ? 'var(--pos)' : 'var(--neg)';
  return `<div class="chart-wrap"><svg class="big-chart" viewBox="0 0 ${w} ${h}" data-points="${pts.map(v=>v.toFixed(2)).join(',')}" role="img"
      aria-label="7 day median index, ${fmtPct(idx.changePct)}, ${idx.assets} assets">
    <line x1="${padL}" y1="${Y(100)}" x2="${w-padR}" y2="${Y(100)}" class="chart-base"/>
    <text x="2" y="${Y(max)+4}" class="chart-label">${max.toFixed(1)}</text>
    ${Math.abs(max-100) > span*0.18 && Math.abs(min-100) > span*0.18 ? `<text x="2" y="${Y(100)+4}" class="chart-label">100</text>` : ''}
    ${Math.abs(min-100) > span*0.18 ? `<text x="2" y="${Y(min)+4}" class="chart-label">${min.toFixed(1)}</text>` : ''}
    <polygon fill="${col}" opacity="0.14" points="${padL},${h-padB} ${line} ${w-padR},${h-padB}"/>
    <polyline fill="none" stroke="${col}" stroke-width="2.4" points="${line}"/>
    ${pts.map((v,i)=>`<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="7" fill="transparent"><title>index ${v.toFixed(2)}</title></circle>`).join('')}
    <text x="${padL}" y="${h-6}" class="chart-label">7d ago</text>
    <text x="${w-padR}" y="${h-6}" class="chart-label" text-anchor="end">now · ${fmtPct(idx.changePct)}</text></svg>
    <span class="chart-tip" hidden></span></div>
    <p class="meta">7d index · CoinGecko · ${META.mode === 'snapshot' ? 'Snapshot · stale' : 'Live'} · hover for values</p>`;
}
function rankList(el, rows) {
  el.innerHTML = rows.map(s => `<div class="score-row" style="justify-content:space-between;margin:4px 0">
    <span><a href="#detail" data-detail="${s.slug}">${esc(s.name)}</a></span>
    <span class="score ${bandCls(s.band)}" style="font-size:21px">${s.score?.toFixed(1) ?? 'n/a'}</span></div>
    <div class="mini-track" style="margin:-2px 0 8px"><div class="mini-fill" style="width:${s.score ?? 0}%"></div></div>`).join('');
  el.querySelectorAll('[data-detail]').forEach(a => a.onclick = () => selectDetail(a.dataset.detail));
}
function renderOverview() {
  const g = META.global || {};
  const top = SCORED[0], bottom = SCORED[SCORED.length - 1];
  $('#takeaway').innerHTML = top && bottom
    ? `<span class="${bandCls(top.band)}">${esc(top.name)}</span> leads at <b>${top.score?.toFixed(1)}</b>. ` +
      `<span class="${bandCls(bottom.band)}">${esc(bottom.name)}</span> trails at <b>${bottom.score?.toFixed(1)}</b>.`
    : '—';
  const mcapChg = g.market_cap_change_percentage_24h_usd;
  const cards = [
    ['Market cap', fmtUSD(g.total_market_cap?.usd),
      `<span class="${pctCls(mcapChg)}">${fmtPct(mcapChg)}</span> 24h`],
    ['Volume 24h', fmtUSD(g.total_volume?.usd), ''],
    ['BTC dominance', num(g.market_cap_percentage?.btc) != null ? g.market_cap_percentage.btc.toFixed(1) + '%' : 'n/a',
      'ETH ' + (num(g.market_cap_percentage?.eth)?.toFixed(1) ?? 'n/a') + '%'],
    ['Fear & Greed', META.providers?.fearGreed ? META.providers.fearGreed.value : 'Unavailable',
      META.providers?.fearGreed ? esc(META.providers.fearGreed.classification) : ''],
    ['Narratives', SCORED.length,
      'breadth ' +
      Math.round(SCORED.reduce((a,x)=>a+(x.factors.B||0),0)/SCORED.length) + '%'],
    ['Signals', NRScoring.signalsV2(SCORED, {history: META.prior}).length,
      ''],
  ];
  $('#globalCards').innerHTML = cards.map(([l,v,s]) =>
    `<div class="card"><div class="label">${l}</div><div class="value">${v}</div><div class="meta">${s}</div></div>`).join('');
  const ranksAll = NRScoring.windowRanks(SCORED);
  $('#rankBars').innerHTML = SCORED.map((s, i) => `
    <button class="rank-row" type="button" data-detail="${s.slug}" aria-label="${esc(s.name)}, score ${s.score?.toFixed(1)}, ${esc(s.band)}">
      <span class="rank-bg ${fillCls(s.band)}" style="width:${s.score ?? 0}%"></span>
      <span class="rank-num">${String(i + 1).padStart(2,'0')}</span>
      <span class="rank-main"><span class="rank-name">${esc(s.name)}</span>
        <span class="rank-track"><span class="rank-fill ${fillCls(s.band)}" style="display:block;width:${s.score ?? 0}%"></span></span></span>
      <span class="rank-score ${bandCls(s.band)}">${s.score?.toFixed(1) ?? 'n/a'}</span>
      <span class="rank-delta">${(() => { const r = ranksAll[s.slug];
        const d = (r?.d30.rank && r?.h24.rank) ? r.d30.rank - r.h24.rank : null;
        return d == null || d === 0 ? '<span class="meta">—</span>'
          : `<span class="${d > 0 ? 'pos' : 'neg'}" title="rank change 30d to 24h">${d > 0 ? '▲' : '▼'}${Math.abs(d)}</span>`; })()}</span></button>`).join('');
  document.querySelectorAll('#rankBars [data-detail]').forEach(b =>
    b.onclick = () => openDetail(b.dataset.detail));
  const emerging = SCORED.filter(x => ['Emerging','Accelerating'].includes(x.classification));
  const weakening = SCORED.filter(x => ['Weakening','Declining'].includes(x.classification));
  rankList($('#emerging'), emerging.length ? emerging.slice(0,3) : SCORED.slice(0,3));
  rankList($('#weakening'), weakening.length ? weakening.slice(0,3) : SCORED.slice(-3).reverse());
  $('#quickInsights').innerHTML = '<span class="qi-label">Watch</span>' +
    NRScoring.quickInsights(SCORED, ranksAll).map(t =>
      `<span class="qi-item">${esc(t)}</span>`).join('');
  const cov = SCORED.length ? Math.round(SCORED.reduce((a,x)=>a+x.coverage,0)/SCORED.length) : 0;
  const modeShort = META.mode === 'snapshot' ? 'Snapshot · stale' : 'Live';
  $('#dataStatus').innerHTML = `<details class="how data-strip"><summary>Data · ${modeShort} · CoinGecko · ${timeAgo(META.observedAt)} · ~${cov}% coverage</summary>
    <p class="meta">Mode ${esc(META.mode)} · observed ${esc(META.observedAt.slice(0,19).replace('T',' '))} UTC ·
    nr-v2 · taxonomy ${esc(TAX.version)} · ${META.history.length} local observations.<br>
    CoinGecko · GeckoTerminal · DeFiLlama/Alternative.me: ${esc(META.providers?.state || 'Unavailable')} ·
    shared history: ${META.sharedHistory?.length || 0} observations. Missing excluded, never zero.</p></details>`;
}

function topContributor(s) {
  return [...s.aggregate.rows].sort((a,b) =>
    (b.asset.price_change_percentage_7d_in_currency ?? -1e9) -
    (a.asset.price_change_percentage_7d_in_currency ?? -1e9))[0];
}
/* Degen/runner highlight: mid/small-cap top performer (see selectRunners).
   Falls back to top performer, labelled honestly as TOP, never RUNNER. */
function runnerBlock(s, tf) {
  const { runners } = NRScoring.selectRunners(s.aggregate.rows, tf, 1);
  const r = runners[0]; if (!r) return '';
  const a = r.asset;
  const ch24 = a.price_change_percentage_24h_in_currency;
  return `<div class="runner" title="${r.fallback
      ? 'No mid/small-cap runner passes the volume floor — top performer shown'
      : 'Mid/small-cap runner: non-stable, volume ≥ $250k, ranked by ' + tf + ' change'}">
    <span class="runner-chip${r.fallback ? ' runner-chip-top' : ''}">${r.fallback ? 'TOP' : 'RUNNER'} ${tf.toUpperCase()}</span>
    ${coinLogo(a)}<b title="${esc(a.name)}">${esc(a.name.length > 14 ? a.symbol.toUpperCase() : a.name)}</b>
    <span class="${pctCls(r.change)}">${fmtPct(r.change)}</span>
    <span class="meta runner-meta">${fmtUSD(a.market_cap)} cap${tf !== '24h' ? ' · 24h ' + fmtPct(ch24) : ''}</span></div>`;
}
function miniFactor(label, v) {
  const tips = { P:'Performance percentile vs BTC', V:'Volume intensity ex-stable (proxy)', B:'Breadth % rising 24h' };
  return `<div class="mini-factor"><div class="mf-label"><span title="${tips[label] || ''}">${label}</span>
    <span class="mf-val">${v == null ? '—' : v.toFixed(0)}</span></div>
    <div class="mini-track"><div class="mini-fill" style="width:${v ?? 0}%"></div></div></div>`;
}
function renderDiscovery() {
  const q = $('#search').value.toLowerCase(), band = $('#bandFilter').value, sort = $('#sortBy').value;
  const cls = $('#classFilter').value, minMcap = +$('#minMcap').value, minBreadth = +$('#minBreadth').value;
  timeframe = $('#timeframe').value;
  const tfMedian = (x) => timeframe === '24h' ? x.aggregate.median24h
    : timeframe === '30d' ? x.aggregate.median30d : x.aggregate.median7d;
  const tfRel = (x) => timeframe === '24h' ? x.aggregate.rel24h
    : timeframe === '30d' ? x.aggregate.rel30d : x.aggregate.rel7d;
  const rankOf = {}; SCORED.forEach((s, i) => rankOf[s.slug] = i + 1);
  let rows = SCORED.filter(s => (!band || s.band === band) && (!cls || s.classification === cls) &&
    (s.aggregate.marketCap || 0) >= minMcap && (s.factors.B || 0) >= minBreadth &&
    (!q || s.name.toLowerCase().includes(q) ||
      TAX.narratives.find(n => n.slug === s.slug).assets.some(a =>
        a.name.toLowerCase().includes(q) || a.symbol.toLowerCase() === q)));
  const key = { score: s => s.score ?? -1, confidence: s => s.confidence ?? -1,
    relperf: s => tfRel(s) ?? -1e9, mcap: s => s.aggregate.marketCap ?? 0,
    volume: s => s.aggregate.volume24h ?? 0, breadth: s => s.factors.B ?? -1 }[sort];
  rows = sort === 'name' ? [...rows].sort((a,b) => a.name.localeCompare(b.name))
                         : [...rows].sort((a,b) => key(b) - key(a));
  $('#discoveryCount').textContent = rows.length + '/' + SCORED.length + ' · ' + timeframe + ' vs BTC' +
    (compareSet.size ? ' · comparing ' + compareSet.size : '');
  $('#narrativeGrid').innerHTML = rows.length ? rows.map(s => {
    const prev = prevScore(s.slug), d = (prev != null && s.score != null) ? s.score - prev : null;
    return `<article class="narr-card ${accentCls(s.band)}" data-slug="${s.slug}" data-rank="${rankOf[s.slug]}" tabindex="0" role="button"
      aria-label="${esc(s.name)}, rank ${rankOf[s.slug]}, score ${s.score?.toFixed(1)}, ${esc(s.band)}. Activate for detail.">
      <div class="card-art" aria-hidden="true"><div class="card-art-img" style="${artStyle(s.slug)}"></div><div class="card-art-shade"></div></div>
      <div class="card-head card-head-art"><h3>${esc(s.name)}</h3><span class="card-rank">#${rankOf[s.slug]}</span></div>

      <div class="gauge-wrap">${scoreGauge(s)}
        <div class="gauge-side"><span class="${bandBadge(s.band)}">${esc(s.classification)}</span>
        <span class="meta">c${s.confidence}</span>
        ${d != null ? `<span class="meta ${pctCls(d)}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}</span>` : ''}</div></div>
      ${sparkSVG(s, 300, 44)}
      <p class="card-insight">${esc(NRScoring.insightLine(s))}</p>
      <div class="mini-factors">${miniFactor('P', s.factors.P)}${miniFactor('V', s.factors.V)}${miniFactor('B', s.factors.B)}</div>
      <div class="meta">${fmtUSD(s.aggregate.marketCap)} · ${timeframe} <span class="${pctCls(tfMedian(s))}">${fmtPct(tfMedian(s))}</span></div>
      ${runnerBlock(s, timeframe)}
      <div class="card-foot"><span class="foot-chips">
        <span class="foot-chip" title="Coverage: % factor weight available">${s.coverage.toFixed(0)}%</span>
        ${s.missing.length ? `<span class="foot-chip foot-chip-warn" title="Unavailable, excluded — never estimated">${s.missing.join('/')} n/a</span>` : ''}
        </span>
      <label class="compare-label" title="Compare (max 3)"><span aria-hidden="true">⇄</span><input type="checkbox" data-compare="${s.slug}"
        ${compareSet.has(s.slug) ? 'checked' : ''} aria-label="Compare ${esc(s.name)}"></label></div></article>`;
  }).join('') : `<div class="panel empty-state" style="grid-column:1/-1">
      <img src="public/icons/empty-state.svg" width="72" height="72" alt="">
      <p class="sub">No matches.</p>
      <button class="btn btn-ghost" type="button" id="clearFilters">Clear</button></div>`;
  const clear = $('#clearFilters');
  if (clear) clear.onclick = () => { $('#search').value = ''; $('#bandFilter').value = '';
    $('#classFilter').value = ''; $('#minMcap').value = '0'; $('#minBreadth').value = '0'; renderDiscovery(); };
  document.querySelectorAll('.narr-card').forEach(c => {
    c.onclick = (e) => { if (e.target.closest('label')) return;
      openDetail(c.dataset.slug); };
    c.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.onclick(e); } };
  });
  document.querySelectorAll('[data-compare]').forEach(cb => cb.onchange = () => {
    if (cb.checked && compareSet.size >= 3) { cb.checked = false;
      $('#discoveryCount').textContent = 'Max 3 to compare.'; return; }
    cb.checked ? compareSet.add(cb.dataset.compare) : compareSet.delete(cb.dataset.compare);
    renderCompare(); renderDiscoveryCountOnly();
  });
  renderCompare();
}
function renderDiscoveryCountOnly() {
  const el = $('#discoveryCount');
  el.textContent = el.textContent.replace(/ · comparing.*/, '') +
    (compareSet.size ? ' · comparing ' + compareSet.size : '');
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
    line('Class', s => `<td>${esc(s.classification)}</td>`) +
    line('Confidence', s => `<td>${s.confidence}</td>`) +
    line('Coverage', s => `<td>${s.coverage.toFixed(0)}% (${s.reliability})</td>`) +
    line('Rel 7d vs BTC', s => `<td>${heatCell(s.aggregate.rel7d)}</td>`) +
    line('Breadth', s => `<td>${s.factors.B?.toFixed(0) ?? 'n/a'}% (${s.aggregate.rising24h}/${s.aggregate.valid24h})</td>`) +
    line('Median 24h', s => `<td>${heatCell(s.aggregate.median24h)}</td>`) +
    line('Median 7d', s => `<td>${heatCell(s.aggregate.median7d)}</td>`) +
    line('Median 30d', s => `<td>${heatCell(s.aggregate.median30d)}</td>`) +
    line('Market cap', s => `<td>${fmtUSD(s.aggregate.marketCap)}</td>`) +
    line('Volume', s => `<td>${fmtUSD(s.aggregate.volume24h)}</td>`) +
    line('Runner ' + timeframe, s => { const r = NRScoring.selectRunners(s.aggregate.rows, timeframe, 1).runners[0];
      return `<td>${r ? esc(r.asset.name) + ' ' + fmtPct(r.change) + ' · ' + fmtUSD(r.asset.market_cap) : 'n/a'}</td>`; }) +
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
  const shared = (META.sharedHistory || [])
    .map(h => ({ t: h.observed_at, v: h.narratives?.[slug]?.score })).filter(p => p.v != null);
  const pts = shared.length >= 2 ? shared
    : (META.history || []).filter(o => o.scores[slug] != null)
      .map(o => ({ t: o.t, v: o.scores[slug] }));
  const srcLabel = shared.length >= 2 ? 'shared scheduled observations since ' + shared[0].t.slice(0,10)
    : 'local observations';
  if (pts.length < 2) return `<p class="meta">History starts ${META.sharedHistory?.length ? esc(META.sharedHistory[0].observed_at.slice(0,10)) : 'with scheduled snapshots'} (${pts.length}/2).</p>`;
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
    <p class="meta">${pts.length} ${srcLabel}.</p>`;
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
  <div class="panel detail-panel">
    <div class="detail-hero"><div class="detail-hero-img" aria-hidden="true" style="${artStyle(s.slug)}"></div>
    <div class="detail-hero-shade" aria-hidden="true"></div>
    <div class="detail-hero-text">
    <div class="card-head"><h2 style="font-size:20px">${esc(s.name)}</h2>
      <span><span class="${bandBadge(s.band)}">${esc(s.classification)}</span>
      <span class="badge">conf. ${s.confidence}</span>
      <span class="badge">${META.mode === 'snapshot' ? 'Snapshot · stale' : 'Live'}</span></span></div>
    <div class="score-row"><span class="score ${bandCls(s.band)}">${s.score?.toFixed(1) ?? 'n/a'}</span>
      <span class="meta">/ 100 · ${s.coverage.toFixed(0)}% coverage${s.missing.length ? ' · ' + s.missing.join('/') + ' missing' : ''}</span></div>
    </div></div>
    ${bigChart(s)}
    <p class="detail-story">${esc(NRScoring.storyParagraph(s))}</p>
    <p class="meta class-reason">${esc(NRScoring.classificationReason(s))}</p>
    ${(() => { const drivers = [['P',s.factors.P],['V',s.factors.V],['B',s.factors.B]]
        .filter(x=>x[1]!=null).sort((a,b)=>b[1]-a[1]);
      const sorted = [...s.aggregate.rows].filter(r=>!r.stablecoin)
        .sort((a,b)=>(b.asset.price_change_percentage_7d_in_currency??-1e9)-(a.asset.price_change_percentage_7d_in_currency??-1e9));
      const lead = sorted.slice(0,3), weak = sorted.slice(-3).reverse();
      const li = r => `<li>${esc(r.asset.name)} <span class="${pctCls(r.asset.price_change_percentage_7d_in_currency)}">${fmtPct(r.asset.price_change_percentage_7d_in_currency)}</span></li>`;
      return `<div class="grid2 why-grid"><div><h3>Leading</h3><ul class="tight">
        <li>${drivers.map(d=>d[0]+' '+d[1].toFixed(0)).join(' · ')}</li>
        <li>Rel BTC ${fmtPct(s.aggregate.rel7d)} · trend ${s.trend==null?'n/a':(s.trend>=0?'+':'')+s.trend.toFixed(0)}</li>
        ${lead.map(li).join('')}</ul></div>
        <div><h3>Weakening / counter</h3><ul class="tight">
        <li>Top-1 vol ${s.aggregate.top1VolumeShare?.toFixed(0) ?? 'n/a'}%</li>
        ${s.aggregate.stablecoins ? `<li>Stable vol ${s.aggregate.stableVolumeShare?.toFixed(0)}% excluded</li>` : ''}
        ${weak.map(li).join('')}</ul></div></div>`; })()}
    ${(() => { const sel = NRScoring.selectRunners(s.aggregate.rows, timeframe, 3);
      if (!sel.runners.length) return '';
      const anyFallback = sel.runners[0].fallback;
      return `<h3>${anyFallback ? 'Top performers' : 'Runners'} <span class="meta">· ${timeframe}</span></h3>
      <div class="runner-list">${sel.runners.map(r => { const a = r.asset;
        return `<div class="runner-row">
          <span class="runner-chip${r.fallback ? ' runner-chip-top' : ''}">${r.fallback ? 'TOP' : 'RUNNER'}</span>
          ${coinLogo(a, 24)}<span class="runner-name"><b>${esc(a.name)}</b>
            <span class="meta">${esc(a.symbol.toUpperCase())}</span></span>
          <span class="${pctCls(r.change)}"><b>${fmtPct(r.change)}</b> <span class="meta">${timeframe}</span></span>
          <span class="meta">${timeframe !== '24h' ? '24h ' + fmtPct(a.price_change_percentage_24h_in_currency) + ' · ' : ''}7d ${fmtPct(a.price_change_percentage_7d_in_currency)}</span>
          <span class="meta">${fmtUSD(a.market_cap)} cap · ${fmtUSD(a.total_volume)} vol</span></div>`; }).join('')}
      </div>
      <p class="meta">${anyFallback
        ? 'No mid/small-cap runner passes the $250k volume floor — top performers shown, labelled TOP.'
        : 'Mid/small-cap first (&lt;$1B, else below narrative median), volume ≥ $250k, stable/low-liq excluded. Observation, not advice.'}</p>`; })()}
    <div class="kv-grid">
      ${kv('Median 7d', `<span class="${pctCls(s.aggregate.median7d)}">${fmtPct(s.aggregate.median7d)}</span>`)}
      ${s.aggregate.stablecoins ? kv('Stable share', (s.aggregate.stableVolumeShare?.toFixed(0) ?? 'n/a') + '% vol · excluded') : ''}
      ${kv('Market cap', fmtUSD(s.aggregate.marketCap))}
      ${kv('Volume', fmtUSD(s.aggregate.volume24h))}
    </div>
    <h3>Components</h3>
    ${factorBar('P · 25%', s.factors.P, 'Median 7d rel. BTC ' + fmtPct(s.aggregate.rel7d))}
    ${factorBar('V · 25%', s.factors.V, 'Turnover ex-stable ' + (s.aggregate.turnoverExStable != null ? (s.aggregate.turnoverExStable*100).toFixed(2) + '%' : 'n/a') + ' · proxy')}
    ${factorBar('B · 20%', s.factors.B, '' + s.aggregate.rising24h + '/' + s.aggregate.valid24h + ' eligible assets rising 24h')}
    <div class="breadth-viz" role="img" aria-label="Breadth ${s.factors.B?.toFixed(0) ?? 'n/a'} percent rising">
      <i style="width:${s.factors.B ?? 0}%"></i></div>
    ${factorBar('O · 20%', s.factors.O, 'Unavailable — needs Helius/Dune key; excluded')}
    ${factorBar('C · 10%', s.factors.C, META.history.length + ' observations; needs ≥2')}
    <details class="how"><summary>Coverage &amp; confidence</summary>
      <p class="meta">Coverage ${s.coverage.toFixed(0)}% = factor weight available; missing excluded, renormalized (&lt;40% → no score).
      Confidence ${s.confidence} ≠ strength: coverage, constituent count, freshness, dispersion.${cat ? ` Category “${esc(cat.name)}”: ${fmtUSD(cat.market_cap)} · ${fmtPct(cat.market_cap_change_24h)} 24h.` : ''}</p></details>
    <h3>History</h3>${historyChart(s.slug)}
  </div>
  <div class="panel"><h2>Assets</h2>
    <div class="tablewrap"><table>
    <thead><tr><th>Asset</th><th>Price</th><th>${sortBtn('24h','24h')}</th><th>${sortBtn('7d','7d')}</th>
    <th>${sortBtn('30d','30d')}</th><th>${sortBtn('Market cap','mcap')}</th><th>${sortBtn('Volume','volume')}</th>
    <th>Conf.</th></tr></thead><tbody>
    ${rows.map(({member, asset}) => `<tr>
      <td><span class="asset-cell">${coinLogo(asset, 24)}
        <span><a href="https://www.coingecko.com/en/coins/${esc(asset.id)}" target="_blank" rel="noopener">${esc(asset.name)}</a>
        <span class="meta">${esc(asset.symbol.toUpperCase())}${s.aggregate.rows.find(r=>r.asset.id===asset.id)?.stablecoin ? ' · stable' : ''}${s.aggregate.rows.find(r=>r.asset.id===asset.id)?.lowLiquidity ? ' · low-liq' : ''}</span></span></span></td>
      <td>${fmtPrice(asset.current_price)}</td>
      <td>${heatCell(asset.price_change_percentage_24h_in_currency)}</td>
      <td>${heatCell(asset.price_change_percentage_7d_in_currency)}</td>
      <td>${heatCell(asset.price_change_percentage_30d_in_currency)}</td>
      <td>${fmtUSD(asset.market_cap)}</td><td>${fmtUSD(asset.total_volume)}</td>
      <td title="${esc(member.rationale)}">${member.confidence}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="meta">CoinGecko · ${META.mode === 'snapshot' ? 'snapshot, stale' : 'live'}</p></div>`;
  document.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => {
    detailSort = b.dataset.sort; renderDetail(); });
  const chart = $('#detailBody .big-chart'), tip = $('#detailBody .chart-tip');
  if (chart && tip) {
    const pts = chart.dataset.points.split(',').map(Number);
    chart.addEventListener('pointermove', (e) => {
      const r = chart.getBoundingClientRect();
      const i = Math.max(0, Math.min(pts.length - 1,
        Math.round((e.clientX - r.left) / r.width * (pts.length - 1))));
      tip.hidden = false;
      tip.textContent = 'index ' + pts[i].toFixed(2) + ' · day ' + (i / (pts.length - 1) * 7).toFixed(1) + '/7';
      tip.style.left = ((e.clientX - r.left) / r.width * 100) + '%';
    });
    chart.addEventListener('pointerleave', () => { tip.hidden = true; });
  }
}

const SIGNAL_SEVERITY = { 'Emerging': ['sev-high','Emerging'], 'Accelerating': ['sev-high','Accelerating'],
  'Weakening': ['sev-weak','Weakening'], 'Declining': ['sev-weak','Declining'],
  'Volume concentration': ['sev-watch','Caution'], 'High dispersion': ['sev-watch','Caution'],
  'Broad strength': ['sev-high', 'Strong'],
  'Broad advance': ['sev-high', 'Strong'], 'Possible turn': ['sev-watch', 'Watch'],
  'Volume-led, narrow': ['sev-watch', 'Caution'], 'Weakening attention': ['sev-weak', 'Weak'] };
function renderSignals() {
  const sigs = NRScoring.signalsV2(SCORED, { history: META.prior, detectedAt: META.observedAt });
  const types = ['momentum','volume','breadth','anomaly'].filter(t => sigs.some(s => s.category === t));
  $('#signalSummary').innerHTML =
    `<button class="chip${signalFilter === '' ? ' active' : ''}" type="button" data-sigfilter="">All (${sigs.length})</button>` +
    types.map(t => `<button class="chip${signalFilter === t ? ' active' : ''}" type="button"
      data-sigfilter="${esc(t)}">${esc(t)} (${sigs.filter(s => s.category === t).length})</button>`).join('') +
    '<span class="chip" aria-disabled="true">on-chain · Unavailable</span><span class="chip" aria-disabled="true">social · Unavailable</span>';
  document.querySelectorAll('[data-sigfilter]').forEach(b => b.onclick = () => {
    signalFilter = b.dataset.sigfilter; signalShowAll = false; renderSignals(); });
  const filtered = signalFilter ? sigs.filter(s => s.category === signalFilter) : sigs;
  const shown = signalShowAll ? filtered : filtered.slice(0, 6);
  const card = (sg) => {
    const s = SCORED.find(x => x.slug === sg.slug);
    const [sevCls, sevLabel] = SIGNAL_SEVERITY[sg.type] || ['', 'Signal'];
    const ev = (k, v) => `<div class="kv"><div class="k">${k}</div><div class="v" style="font-size:15px">${v}</div></div>`;
    return `<div class="panel signal ${sevCls}">
      <div class="signal-head"><span class="signal-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z"/></svg></span>
      <div style="flex:1;min-width:0"><div class="card-head"><h2>${esc(sg.type)} — <a href="#detail" data-detail="${sg.slug}">${esc(sg.name)}</a></h2>
      <span><span class="badge badge-violet">${sevLabel}</span> <span class="badge">${sg.lifecycle === 'active' ? 'Active' : 'New'}</span></span></div></div></div>
      <p>${esc(sg.why)}</p>
      <details class="how"><summary>Evidence</summary>
      <div class="evidence-grid">
        ${ev('Score', (sg.score?.toFixed(1) ?? 'n/a') + ' · ' + esc(s?.band ?? ''))}
        ${ev('Coverage', sg.coverage.toFixed(0) + '% · conf. ' + sg.confidence)}
        ${ev('Assets', esc(sg.assets.join(', ')))}
        ${ev('Source', esc(sg.source) + ' · ' + esc((sg.detected_at||'').slice(0,16).replace('T',' ')))}
        ${ev('Breadth', (s?.factors.B?.toFixed(0) ?? 'n/a') + '%')}
        ${ev('Median 7d', fmtPct(s?.aggregate.median7d))}
      </div>
      <p class="meta">${esc(sg.limitations)}</p></details></div>`;
  };
  const unavailable = `<div class="signal-unavailable">
    <div class="panel unavailable-card"><h3>On-chain · Unavailable</h3>
    <p class="meta">No Helius/Dune key yet — O factor excluded from the score, never estimated. A key unlocks active addresses, TVL and liquidity signals here.</p></div>
    <div class="panel unavailable-card"><h3>Social · Unavailable</h3>
    <p class="meta">No LunarCrush/Santiment key yet — mention/engagement signals stay off rather than being faked from price.</p></div></div>`;
  if (!shown.length) {
    $('#signalList').innerHTML = '<div class="panel empty-state"><img src="public/icons/empty-state.svg" width="72" height="72" alt="">' +
      '<p class="sub">No signals in this group right now.</p></div>' + unavailable;
  } else if (signalFilter) {
    $('#signalList').innerHTML = `<div class="signal-grid">${shown.map(card).join('')}</div>` + unavailable;
  } else {
    $('#signalList').innerHTML = ['momentum','volume','breadth','anomaly']
      .filter(t => shown.some(sg => sg.category === t))
      .map(t => `<h3 class="signal-group-h">${t} <span class="meta">(${sigs.filter(sg => sg.category === t).length})</span></h3>
        <div class="signal-grid">${shown.filter(sg => sg.category === t).map(card).join('')}</div>`).join('')
      + unavailable;
  }
  if (!signalShowAll && filtered.length > shown.length)
    $('#signalList').innerHTML += `<button class="btn btn-ghost" type="button" id="sigMore">Show all ${filtered.length}</button>`;
  const more = $('#sigMore'); if (more) more.onclick = () => { signalShowAll = true; renderSignals(); };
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
  // Bump chart: rank trajectory 30d -> 7d -> 24h (1 = strongest, top).
  (() => {
    const W = 720, H = 300, padL = 44, padR = 216, padT = 18, padB = 30;
    const xs = [padL, (padL + W - padR) / 2, W - padR];
    const Y = r => padT + (r - 1) / 11 * (H - padT - padB);
    const leader = SCORED[0]?.slug, laggard = SCORED[SCORED.length - 1]?.slug;
    const movesB = SCORED.map(x => ({ slug: x.slug,
      d: (ranks[x.slug].d30.rank && ranks[x.slug].h24.rank) ? ranks[x.slug].d30.rank - ranks[x.slug].h24.rank : 0 }))
      .sort((a2,b2) => b2.d - a2.d);
    const labelled = new Set([leader, laggard, movesB[0]?.slug, movesB[movesB.length-1]?.slug]);
    const lines = SCORED.map(s2 => {
      const r = ranks[s2.slug];
      if (!r.d30.rank || !r.d7.rank || !r.h24.rank) return '';
      const hot = s2.slug === leader ? 'var(--pos)' : s2.slug === laggard ? 'var(--neg)' : null;
      const pts = [[xs[0], Y(r.d30.rank)], [xs[1], Y(r.d7.rank)], [xs[2], Y(r.h24.rank)]];
      return `<g class="bump-line${hot ? ' bump-hot' : ''}">
        <polyline points="${pts.map(q => q.map(n => n.toFixed(1)).join(',')).join(' ')}"
          ${hot ? `stroke="${hot}"` : ''}><title>${esc(s2.name)}: #${r.d30.rank} → #${r.d7.rank} → #${r.h24.rank}</title></polyline>
        ${pts.map(q => `<circle cx="${q[0]}" cy="${q[1].toFixed(1)}" r="3.4" ${hot ? `fill="${hot}"` : ''}/>`).join('')}
        ${labelled.has(s2.slug) ? `<text x="${xs[2] + 10}" y="${(Y(r.h24.rank) + 4).toFixed(1)}" class="bump-label${hot ? ' bump-label-hot' : ''}">#${r.h24.rank} ${esc(s2.name)}</text>` : ''}</g>`;
    }).join('');
    $('#rotationBump').innerHTML = `<svg class="bump-chart" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Rank trajectory 30 days to 7 days to 24 hours; leader ${esc(SCORED[0]?.name || '')}">
      ${['30d','7d','24h'].map((t,i)=>`<text x="${xs[i]}" y="${H-8}" class="chart-label" text-anchor="middle">${t}</text>`).join('')}
      <text x="6" y="${Y(1)+4}" class="chart-label">#1</text>
      <text x="6" y="${Y(12)+4}" class="chart-label">#12</text>${lines}</svg>
`;
  })();
  $('#rotationTable').innerHTML = `<table><thead><tr><th>Narrative</th><th>Score</th>
    <th>24h</th><th>7d</th><th>30d</th></tr></thead><tbody>` +
    SCORED.map(s => { const p = prevScore(s.slug), d = (p != null && s.score != null) ? s.score - p : null;
      const r = ranks[s.slug];
      return `<tr><td><a href="#detail" data-detail="${s.slug}">${esc(s.name)}</a></td>
      <td><b class="${bandCls(s.band)}">${s.score?.toFixed(1) ?? 'n/a'}</b>${d == null ? '' : ` <span class="${pctCls(d)}">${d >= 0 ? '▲' : '▼'}${Math.abs(d).toFixed(1)}</span>`}</td>
      <td>${cell(r.h24, r.d7.rank)}</td><td>${cell(r.d7, r.d30.rank)}</td><td>${cell(r.d30, null)}</td></tr>`; }).join('') +
    `</tbody></table>`;
  $('#rotationTable').querySelectorAll('[data-detail]').forEach(a =>
    a.onclick = () => selectDetail(a.dataset.detail));
  const moves = SCORED.map(x => ({ x, d: (ranks[x.slug].d30.rank && ranks[x.slug].h24.rank)
    ? ranks[x.slug].d30.rank - ranks[x.slug].h24.rank : null })).filter(m => m.d != null)
    .sort((a,b) => b.d - a.d);
  const note = $('#rotationNote');
  if (note && moves.length) note.textContent = 'Leadership: ' + moves[0].x.name + ' ▲' + moves[0].d +
    ' (30d→24h) · ' + moves[moves.length-1].x.name + ' ▼' + Math.abs(moves[moves.length-1].d) + '.';
}
function renderSolana() {
  const solIds = ['solana','jupiter-exchange-solana','bonk','dogwifcoin','popcat','pyth-network','raydium'];
  const rows = solIds.map(id => META.assets[id]).filter(Boolean);
  const cat = META.categories?.['solana-ecosystem'];
  const pools = META.pools;
  const tvl = META.providers?.defillama;
  $('#solanaBody').innerHTML = `
  <div class="cards"><div class="card"><div class="label">Solana TVL · DeFiLlama</div>
    <div class="value">${tvl ? fmtUSD(tvl.solana_tvl_usd) : 'Unavailable'}</div>
    <div class="meta">${tvl ? esc(META.providers.state) + ' · ' + timeAgo(tvl.captured_at) : ''}</div></div>
    <div class="card"><div class="label">All-chain TVL</div>
    <div class="value">${tvl ? fmtUSD(tvl.total_chain_tvl_usd) : 'Unavailable'}</div>
    <div class="meta">${tvl ? tvl.chains + ' chains' : ''}</div></div></div>
  <div class="panel"><h2>Tokens · CoinGecko</h2><div class="tablewrap"><table>
    <thead><tr><th>Asset</th><th>Price</th><th>24h</th><th>7d</th><th>Market cap</th></tr></thead><tbody>
    ${rows.map(a => `<tr><td><span class="asset-cell">${coinLogo(a, 24)}
      <span><a href="https://www.coingecko.com/en/coins/${esc(a.id)}" target="_blank" rel="noopener">${esc(a.name)}</a>
      <span class="meta">${esc(a.symbol.toUpperCase())}</span></span></span></td>
      <td>${fmtPrice(a.current_price)}</td>
      <td>${heatCell(a.price_change_percentage_24h_in_currency)}</td>
      <td>${heatCell(a.price_change_percentage_7d_in_currency)}</td>
      <td>${fmtUSD(a.market_cap)}</td></tr>`).join('')}
    </tbody></table></div></div>
  <div class="panel"><h2>Pools · GeckoTerminal</h2>
    ${pools?.pools?.length ? `<div class="tablewrap"><table>
      <thead><tr><th>Pool</th><th>Reserve</th><th>Volume 24h</th><th>Δ 24h</th><th>Age</th></tr></thead><tbody>
      ${pools.pools.map(p => `<tr><td>${p.address
          ? `<a href="https://www.geckoterminal.com/solana/pools/${esc(p.address)}" target="_blank" rel="noopener"><b>${esc(p.name)}</b></a>`
          : `<b>${esc(p.name)}</b>`}</td>
        <td>${fmtUSD(+p.reserve_in_usd)}</td><td>${fmtUSD(+p.volume_usd_h24)}</td>
        <td>${heatCell(+p.price_change_h24)}</td>
        <td class="meta">${ageLabel(p.pool_created_at)}</td></tr>`).join('')}</tbody></table></div>
      <p class="meta">GeckoTerminal · ${timeAgo(pools.captured_at)} · thin pools skew new</p>`
    : '<p class="sub">Pools unavailable.</p>'}</div>`;
}
function buildBrief(slug) {
  const s = SCORED.find(x => x.slug === slug);
  const sigs = NRScoring.signalsV2([s], { history: META.prior, detectedAt: META.observedAt });
  const top = [...s.aggregate.rows].sort((a,b) =>
    (b.asset.price_change_percentage_7d_in_currency ?? -1e9) - (a.asset.price_change_percentage_7d_in_currency ?? -1e9));
  return {
    headline: `${s.name}: ${s.classification} (${s.score?.toFixed(1) ?? 'n/a'}/100, confidence ${s.confidence}, coverage ${s.coverage.toFixed(0)}%)`,
    executive_summary: `Median asset ${fmtPct(s.aggregate.median24h)} (24h), ${fmtPct(s.aggregate.median7d)} (7d). ` +
      `${s.aggregate.rising24h}/${s.aggregate.valid24h} rising. Market cap ${fmtUSD(s.aggregate.marketCap)}.`,
    key_observations: [
      `P ${s.factors.P?.toFixed(0) ?? '—'} · V ${s.factors.V?.toFixed(0) ?? '—'} · B ${s.factors.B?.toFixed(0) ?? '—'}`,
      `Top 7d: ${top[0]?.asset.name} ${fmtPct(top[0]?.asset.price_change_percentage_7d_in_currency)} · weakest: ${top[top.length-1]?.asset.name} ${fmtPct(top[top.length-1]?.asset.price_change_percentage_7d_in_currency)}`,
      (() => { const r = NRScoring.selectRunners(s.aggregate.rows, '24h', 1).runners[0];
        return r ? `${r.fallback ? 'Top' : 'Runner'} 24h: ${r.asset.name} ${fmtPct(r.change)} · ${fmtUSD(r.asset.market_cap)} cap`
                 : 'Runner 24h: none eligible'; })(),
      ...(sigs.length ? sigs.map(sg => `${sg.type} — ${sg.why}`) : ['No signal fired.'])],
    evidence: { score: s.score, band: s.band, factors: s.factors, coverage: s.coverage,
      median_24h: s.aggregate.median24h, median_7d: s.aggregate.median7d, median_30d: s.aggregate.median30d,
      market_cap: s.aggregate.marketCap, volume_24h: s.aggregate.volume24h, tracked_assets: s.aggregate.tracked },
    counterevidence: [
      `Weakest 7d: ${top[top.length-1]?.asset.name} ${fmtPct(top[top.length-1]?.asset.price_change_percentage_7d_in_currency)}`,
      `Top-1 volume share ${s.aggregate.top1VolumeShare?.toFixed(0) ?? 'n/a'}% · dispersion IQR ${s.aggregate.dispersion7d?.toFixed(1) ?? 'n/a'} pts`,
      ...(s.aggregate.stablecoins ? [`Stablecoins excluded from P/B/V (${s.aggregate.stableVolumeShare?.toFixed(0)}% of volume)`] : [])],
    watch_items: [
      s.classification === 'Emerging' || s.classification === 'Accelerating'
        ? 'Does breadth hold above 50% next observation?' : 'Does trend (' + (s.trend?.toFixed(0) ?? 'n/a') + ') reverse?',
      'Leader ' + (top[0]?.asset.name || 'n/a') + ' vs weakest ' + (top[top.length-1]?.asset.name || 'n/a') + ' spread.',
      'O/social still Unavailable — evidence gap unchanged.'],
    risks: ['Descriptive only — not a prediction.',
      ...(s.factors.B != null && s.factors.B < 50 ? ['Breadth <50%: concentrated move.'] : [])],
    limitations: [`Missing: ${s.missing.join(', ') || 'none'} · coverage ${s.coverage.toFixed(0)}%.`,
      'V is a proxy. Taxonomy is curated.'],
    sources: [`CoinGecko /coins/markets (${META.mode}, observed ${META.observedAt})`, 'Benchmark: BTC', 'Taxonomy taxonomy-v1 (curated seed)'],
    generated_at: new Date().toISOString(),
    generator: 'deterministic evidence summary — AI provider not configured, NOT AI-generated',
    methodology_version: 'nr-v2', confidence: s.confidence, classification: s.classification,
  };
}
function briefText(b) {
  return [b.headline, '', b.executive_summary, '', 'Key observations:',
    ...b.key_observations.map(x => '- ' + x), '', 'Risks:', ...b.risks.map(x => '- ' + x),
    '', 'Limitations:', ...b.limitations.map(x => '- ' + x), '',
    'Sources: ' + b.sources.join(' · '), 'Generated ' + b.generated_at + ' · ' + b.generator].join('\n');
}
function briefMarkdown(b) {
  return ['## ' + b.headline, '', b.executive_summary, '', '**Key observations**',
    ...b.key_observations.map(x => '- ' + x), '', '**Watch**',
    ...b.watch_items.map(x => '- ' + x), '', '**Risks & limits**',
    ...[...b.counterevidence, ...b.risks, ...b.limitations].map(x => '- ' + x), '',
    '_Sources: ' + b.sources.join(' · ') + ' · deterministic, no AI · nr-v2_'].join('\n');
}
function briefXPost(b) {
  const base = b.headline + ' — ' + b.key_observations[0] +
    '. Evidence shown, missing data labelled. Not financial advice.';
  return base.length <= 280 ? base : base.slice(0, 277).trimEnd() + '…';
}
function renderBrief() {
  const b = buildBrief($('#briefSelect').value);
  currentBrief = b;
  ['#briefCopyBtn','#briefMdBtn','#briefXBtn'].forEach(id => { $(id).disabled = false; });
  $('#briefCopyBtn').textContent = 'Copy';
  const ev = b.evidence;
  const kv = (k, v) => `<div class="kv"><div class="k">${k}</div><div class="v" style="font-size:15px">${v}</div></div>`;
  $('#briefBody').innerHTML = `<div class="panel">
    <p class="brief-headline">${esc(b.headline)}</p>
    <p>${esc(b.executive_summary)}</p>
    <ul>${b.key_observations.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3>Watch</h3><ul>${b.watch_items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3>Evidence</h3><div class="evidence-grid">
      ${kv('Score', (ev.score?.toFixed(1) ?? 'n/a') + ' · ' + esc(ev.band))}
      ${kv('P / V / B', [ev.factors.P, ev.factors.V, ev.factors.B].map(x => x?.toFixed(0) ?? '—').join(' / '))}
      ${kv('Coverage', ev.coverage.toFixed(0) + '%')}
      ${kv('Median 24h / 7d / 30d', [ev.median_24h, ev.median_7d, ev.median_30d].map(fmtPct).join(' / '))}
      ${kv('Market cap', fmtUSD(ev.market_cap))}${kv('Volume', fmtUSD(ev.volume_24h))}
      ${kv('Assets', ev.tracked_assets)}
    </div>
    <details class="how"><summary>Risks & limits</summary>
      <ul>${[...(b.counterevidence||[]), ...b.risks, ...b.limitations].map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="meta">CoinGecko · ${esc(b.generated_at.slice(0,16).replace('T',' '))} UTC · deterministic, no AI</p></details>
    <details class="how"><summary>JSON</summary><pre>${esc(JSON.stringify(b, null, 2))}</pre></details></div>`;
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
    methodology_version: 'nr-v2', taxonomy_version: TAX.version,
    observed_at: META.observedAt, data_mode: META.mode,
    source: 'CoinGecko /coins/markets + /coins/categories + /global',
    narratives: SCORED.map(s => ({ slug: s.slug, name: s.name,
      score: s.score == null ? null : +s.score.toFixed(4), band: s.band,
      classification: s.classification, confidence: s.confidence, trend_pct_pts: s.trend,
      rel_7d_vs_btc_pct: s.aggregate.rel7d,
      coverage: +s.coverage.toFixed(1), factors: Object.fromEntries(
        Object.entries(s.factors).map(([k, v]) => [k, v == null ? null : +v.toFixed(4)])),
      breadth_24h: s.factors.B == null ? null : +s.factors.B.toFixed(2),
      median_7d_pct: s.aggregate.median7d, market_cap_usd: s.aggregate.marketCap,
      volume_24h_usd: s.aggregate.volume24h, tracked_assets: s.aggregate.tracked })),
    signals: NRScoring.signalsV2(SCORED, { history: META.prior, detectedAt: META.observedAt })
      .map(sg => ({ slug: sg.slug, category: sg.category, type: sg.type, why: sg.why,
        confidence: sg.confidence, source: sg.source })),
    providers: { defillama: META.providers?.defillama || null,
      fear_greed: META.providers?.fearGreed || null, state: META.providers?.state || 'Unavailable' },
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
      <div class="kv"><div class="k">ID</div><div class="v mono" style="font-size:14px">${esc(report.report_id)}</div></div>
      <div class="kv"><div class="k">Observed</div><div class="v" style="font-size:14px">${esc(report.observed_at.slice(0,19).replace('T',' '))} UTC (${esc(report.data_mode)})</div></div>
      <div class="kv"><div class="k">Narratives</div><div class="v" style="font-size:14px">${report.narratives.length} · ${report.signals.length} signals</div></div>
    </div>
    <p class="meta" style="margin-bottom:2px">SHA-256</p>
    <div class="hash-row"><code>${hash}</code>
      <button class="btn btn-ghost btn-small" type="button" id="copyHashBtn">Copy</button></div>
    <p class="meta" style="margin-bottom:2px">Memo (Devnet)</p>
    <div class="hash-row"><code>${esc(currentReport.memo)}</code>
      <button class="btn btn-ghost btn-small" type="button" id="copyMemoBtn">Copy</button></div>
    ${hasWallet ? '' : '<p class="meta">No wallet detected — copy the memo to attest manually.</p>'}
    <details class="how"><summary>Payload</summary><pre>${esc(canonical)}</pre></details>`;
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
    out.innerHTML = '<div class="verdict warn">Check your wallet…</div>';
    let sig;
    try {
      const res = await provider.signAndSendTransaction(
        { serialize: () => txBytes, signatures: [] }, { preflightCommitment: 'confirmed' });
      sig = res.signature || res;
    } catch (e) {
      throw new Error('wallet could not sign (' + e.message + '). Memo: ' + currentReport.memo);
    }
    $('#verifySig').value = sig;
    $('#step2').classList.add('done');
    out.innerHTML = `<div class="verdict warn">Submitted: <code>${esc(sig)}</code> — now verify (step 3).</div>`;
  } catch (e) { out.innerHTML = `<div class="verdict bad">Signing not completed: ${esc(e.message)}</div>`; }
}
async function verifySig() {
  const sig = $('#verifySig').value.trim(), out = $('#verifyBody');
  if (!sig) { out.innerHTML = '<div class="verdict warn">Paste a signature first.</div>'; return; }
  out.innerHTML = '<div class="verdict">Fetching…</div>';
  try {
    const tx = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
    if (!tx) { out.innerHTML = '<div class="verdict warn"><b>Not found</b> on Devnet.</div>'; return; }
    const logs = (tx.meta?.logMessages || []).join('\n');
    const ixs = tx.transaction.message.instructions || [];
    const memoIx = ixs.filter(ix => ix.program === 'spl-memo' ||
      ix.programId === 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
    const memoText = memoIx.map(ix => ix.parsed || '').join(' ') || logs;
    const m = memoText.match(/NARRATIVE_RADAR\|V1\|([^|\s"]+)\|([0-9a-f]{64})/);
    if (!m) { out.innerHTML = `<div class="verdict bad">No NARRATIVE_RADAR memo in this tx. <b>Invalid.</b></div>`; return; }
    const [, reportId, hash] = m;
    let cls = 'warn', verdict;
    if (currentReport) {
      const match = hash === currentReport.hash && reportId === currentReport.report.report_id;
      cls = match ? 'ok' : 'bad';
      verdict = match ? '<b>VERIFIED</b> — hash matches this report.'
        : '<b>Invalid</b> — hash does not match this report.';
      if (match) $('#step3').classList.add('done');
    } else verdict = 'Memo found. Generate the report (step 1) to compare hashes.';
    out.innerHTML = `<div class="verdict ${cls}">${verdict}
      <div class="hash-row" style="margin-top:10px"><code>${esc(hash)}</code></div>
      <span class="meta">${esc(reportId)} · slot ${tx.slot}</span></div>`;
  } catch (e) { out.innerHTML = `<div class="verdict bad">Verification failed (RPC/network): ${esc(e.message)}</div>`; }
}
/* Precise in-page navigation: account for sticky chrome height, smooth
   unless reduced-motion, keep hash + active state in sync. */
function navOffset() {
  if (innerWidth > 900) return 78;                 // sticky topbar
  if (innerWidth > 720) return 70;                 // sticky chip nav
  return 14;                                       // bottom nav: no top chrome
}
function setActiveNav(id) {
  document.querySelectorAll('.sidenav a,.mobilenav a,.bottomnav a,.more-sheet a').forEach(a => {
    const on = a.getAttribute('href') === '#' + id;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    if (on && a.closest('.mobilenav')) a.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
}
let suppressHash = false;
function goToSection(id, push = true, behavior) {
  const el = document.getElementById(id); if (!el) return;
  const y = el.getBoundingClientRect().top + scrollY - navOffset();
  scrollTo({ top: Math.max(0, y),
    behavior: behavior || (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth') });
  if (push && location.hash !== '#' + id) { suppressHash = true; location.hash = id;
    setTimeout(() => { suppressHash = false; }, 50); }
  setActiveNav(id);
  const sheet = $('#moreSheet'); if (sheet) { sheet.hidden = true;
    $('#moreBtn')?.setAttribute('aria-expanded', 'false'); }
}
function openDetail(slug) { selectDetail(slug); goToSection('detail'); }
function initNavigation() {
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]'); if (!a) return;
    const id = a.getAttribute('href').slice(1);
    if (!document.getElementById(id)) return;
    e.preventDefault();
    if (a.dataset.detail) selectDetail(a.dataset.detail);
    goToSection(id);
  });
  const more = $('#moreBtn');
  if (more) more.onclick = () => { const sheet = $('#moreSheet');
    sheet.hidden = !sheet.hidden;
    more.setAttribute('aria-expanded', String(!sheet.hidden)); };
  addEventListener('hashchange', () => {
    if (suppressHash) return;
    const id = location.hash.slice(1);
    if (id && document.getElementById(id)) goToSection(id, false);
  });
}
function renderAll() {
  freshness(); renderOverview(); renderDiscovery(); renderDetail();
  renderSignals(); renderRotation(); renderSolana();
}
function showSkeletons() {
  $('#globalCards').innerHTML = '<div class="skeleton"></div>'.repeat(6);
  $('#narrativeGrid').innerHTML = '<div class="skeleton" style="min-height:260px"></div>'.repeat(6);
  $('#rankBars').innerHTML = '<div class="skeleton" style="min-height:220px"></div>';
  $('#signalList').innerHTML = '<div class="skeleton" style="min-height:120px"></div>'.repeat(3);
  $('#detailBody').innerHTML = '<div class="skeleton" style="min-height:280px"></div>';
  $('#quickInsights').innerHTML = '<span class="meta">Loading live evidence…</span>';
}
function initNavHighlight() {
  const links = document.querySelectorAll('.sidenav a, .mobilenav a, .bottomnav a, .more-sheet a');
  const byId = {};
  links.forEach(a => { (byId[a.getAttribute('href').slice(1)] ||= []).push(a); });
  const obs = new IntersectionObserver((entries) => {
    if (scrollY + innerHeight >= document.documentElement.scrollHeight - 4) {
      setActiveNav('method'); return;
    }
    entries.forEach(en => { if (en.isIntersecting) setActiveNav(en.target.id); });
  }, { rootMargin: '-18% 0px -68% 0px' });
  document.querySelectorAll('.panel-section').forEach(s => obs.observe(s));
  addEventListener('scroll', () => {
    if (scrollY + innerHeight >= document.documentElement.scrollHeight - 4)
      setActiveNav('method');
  }, { passive: true });
}
async function refresh() {
  const btn = $('#refreshBtn'), icon = btn.querySelector('.refresh-icon');
  btn.disabled = true; icon.classList.add('spinning');
  btn.setAttribute('aria-busy', 'true');
  /* Keep stale data visible (still labelled by the badge) with a shimmer
     overlay, rather than blanking to skeletons on refresh. */
  document.body.classList.add('refreshing');
  const prevBadge = $('#freshness').textContent;
  $('#freshness').textContent = 'Refreshing…';
  try { await loadData(true); }
  catch { $('#freshness').textContent = prevBadge; }
  finally { btn.disabled = false; icon.classList.remove('spinning');
    btn.removeAttribute('aria-busy'); document.body.classList.remove('refreshing'); }
}
function initArtMotion() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const banners = document.querySelectorAll('.reveal');
  if (reduced || !('IntersectionObserver' in window)) {
    banners.forEach(b => b.classList.add('in')); return;
  }
  const obs = new IntersectionObserver((entries) => {
    entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); obs.unobserve(en.target); } });
  }, { rootMargin: '0px 0px -8% 0px' });
  banners.forEach(b => obs.observe(b));
  const art = document.querySelector('.hero-art');
  if (art) {
    let ticking = false;
    addEventListener('scroll', () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => {
        const y = Math.min(scrollY, 600);
        art.style.transform = `scale(1.08) translateY(${y * 0.06}px)`;
        ticking = false;
      });
    }, { passive: true });
  }
}
async function init() {
  showSkeletons(); initNavigation(); initNavHighlight(); initArtMotion();
  try {
    await loadData(false);
    const opts = SCORED.map(s => `<option value="${s.slug}">${esc(s.name)}</option>`).join('');
    $('#detailSelect').innerHTML = opts; $('#briefSelect').innerHTML = opts;
    renderDetail();
    const deep = location.hash.slice(1);
    if (deep && document.getElementById(deep)) {
      /* Instant (not smooth) + one re-assert: on slow loads, late image/font
         layout shifts can strand a smooth scroll mid-page. */
      requestAnimationFrame(() => goToSection(deep, false, 'auto'));
      setTimeout(() => { if (location.hash === '#' + deep) {
        const top = document.getElementById(deep).getBoundingClientRect().top;
        if (Math.abs(top - navOffset()) > 24) goToSection(deep, false, 'auto');
      } }, 900);
    } else setActiveNav('overview');
  } catch (e) {
    $('#freshness').textContent = 'Load failed';
    $('#dataStatus').innerHTML = '<p class="sub">Load failed: ' + esc(e.message) + '</p>';
  }
}
$('#refreshBtn').onclick = refresh;
$('#search').oninput = renderDiscovery;
$('#bandFilter').onchange = renderDiscovery;
$('#classFilter').onchange = renderDiscovery;
$('#minMcap').onchange = renderDiscovery;
$('#minBreadth').onchange = renderDiscovery;
$('#timeframe').onchange = renderDiscovery;
$('#sortBy').onchange = renderDiscovery;
$('#detailSelect').onchange = renderDetail;
$('#briefBtn').onclick = renderBrief;
$('#briefCopyBtn').onclick = (e) => { if (currentBrief) copyText(briefText(currentBrief), e.currentTarget, 'Copied ✓'); };
$('#briefMdBtn').onclick = (e) => { if (currentBrief) copyText(briefMarkdown(currentBrief), e.currentTarget, 'Copied ✓'); };
$('#briefXBtn').onclick = (e) => { if (currentBrief) copyText(briefXPost(currentBrief), e.currentTarget, 'Copied ✓'); };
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
