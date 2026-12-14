/* NARRATIVE RADAR scoring engine. nr-v1 baseline + nr-v2 (UI default).
   v2: relative performance vs BTC benchmark, stablecoins excluded from
   performance/breadth/turnover, low-liquidity excluded from breadth,
   Strength != Confidence != Coverage, classification labels.
   Shared by browser (window.NRScoring) and Node tests (module.exports).
   S = 0.25P + 0.25V + 0.20B + 0.20O + 0.10C. Missing factors are excluded
   and weights renormalized; coverage = sum of available weights (%).
   See docs/scoring-methodology.md for exact factor definitions. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NRScoring = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var METHODOLOGY_VERSION = 'nr-v1';
  var WEIGHTS = { P: 0.25, V: 0.25, B: 0.20, O: 0.20, C: 0.10 };

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function median(xs) {
    var a = xs.filter(isNum).slice().sort(function (x, y) { return x - y; });
    if (!a.length) return null;
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  /* Percentile rank 0-100 across values; ties get the average rank.
     Returns array aligned with input; null inputs stay null. */
  function percentileRanks(values) {
    var idx = values.map(function (v, i) { return [v, i]; }).filter(function (p) { return isNum(p[0]); });
    var out = values.map(function () { return null; });
    if (!idx.length) return out;
    if (idx.length === 1) { out[idx[0][1]] = 50; return out; }
    idx.sort(function (a, b) { return a[0] - b[0]; });
    var i = 0;
    while (i < idx.length) {
      var j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      var pct = ((i + j) / 2) / (idx.length - 1) * 100;
      for (var k = i; k <= j; k++) out[idx[k][1]] = pct;
      i = j + 1;
    }
    return out;
  }
  function band(score) {
    if (!isNum(score)) return 'Unavailable';
    if (score < 20) return 'Very Weak';
    if (score < 40) return 'Weak';
    if (score < 60) return 'Neutral';
    if (score < 75) return 'Strong';
    if (score < 90) return 'Very Strong';
    return 'Exceptional';
  }
  function combine(factors) {
    var avail = Object.keys(WEIGHTS).filter(function (k) { return isNum(factors[k]); });
    var coverage = avail.reduce(function (s, k) { return s + WEIGHTS[k]; }, 0);
    if (coverage < 0.40) return { score: null, coverage: coverage * 100, available: avail,
      missing: Object.keys(WEIGHTS).filter(function (k) { return avail.indexOf(k) < 0; }),
      band: 'Unavailable', reliability: 'insufficient' };
    var score = avail.reduce(function (s, k) { return s + WEIGHTS[k] * factors[k]; }, 0) / coverage;
    return { score: score, coverage: coverage * 100, available: avail,
      missing: Object.keys(WEIGHTS).filter(function (k) { return avail.indexOf(k) < 0; }),
      band: band(score),
      reliability: coverage >= 0.8 ? 'high' : coverage >= 0.6 ? 'medium' : 'low' };
  }
  /* Raw per-narrative aggregates from member assets (unique ids enforced). */
  function aggregate(members, assetsById) {
    var seen = {}, rows = [];
    (members || []).forEach(function (m) {
      var id = m.coingecko_id || m;
      if (seen[id]) return; seen[id] = true;
      var a = assetsById[id];
      if (a) rows.push({ member: m, asset: a });
    });
    var chg = function (f) { return rows.map(function (r) { return r.asset[f]; }).filter(isNum); };
    var c24 = chg('price_change_percentage_24h_in_currency');
    var c7 = chg('price_change_percentage_7d_in_currency');
    var mcap = rows.reduce(function (s, r) { return s + (isNum(r.asset.market_cap) ? r.asset.market_cap : 0); }, 0);
    var vol = rows.reduce(function (s, r) { return s + (isNum(r.asset.total_volume) ? r.asset.total_volume : 0); }, 0);
    var breadth = function (xs) { return xs.length ? xs.filter(function (x) { return x > 0; }).length / xs.length * 100 : null; };
    return {
      tracked: rows.length, rows: rows,
      median24h: median(c24), median7d: median(c7),
      median30d: median(chg('price_change_percentage_30d_in_currency')),
      breadth24h: breadth(c24), breadth7d: breadth(c7),
      rising24h: c24.filter(function (x) { return x > 0; }).length, valid24h: c24.length,
      marketCap: mcap || null, volume24h: vol || null,
      turnover: (mcap > 0 && vol > 0) ? vol / mcap : null
    };
  }
  /* history: {slug: [score,...]} prior browser-collected observations (oldest first).
     C needs >=2 observations total (prior + current provisional); computed from
     dispersion of prior scores plus current P/V/B-only provisional score. */
  function consistency(priorScores, provisional) {
    if (!priorScores || priorScores.length < 1 || !isNum(provisional)) return null;
    var xs = priorScores.filter(isNum).concat([provisional]);
    if (xs.length < 2) return null;
    var mean = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length;
    var sd = Math.sqrt(xs.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / xs.length);
    return Math.max(0, Math.min(100, 100 - 2 * sd));
  }
  /* narratives: taxonomy narratives; assetsById from snapshot/live; opts.history,
     opts.onchain: {slug: 0..100} only when real on-chain evidence exists. */
  function scoreAll(narratives, assetsById, opts) {
    opts = opts || {};
    var aggs = narratives.map(function (n) { return aggregate(n.assets, assetsById); });
    var pPct = percentileRanks(aggs.map(function (a) { return a.median7d; }));
    var vPct = percentileRanks(aggs.map(function (a) { return a.turnover; }));
    return narratives.map(function (n, i) {
      var a = aggs[i];
      var factors = { P: pPct[i], V: vPct[i], B: a.breadth24h,
        O: (opts.onchain && isNum(opts.onchain[n.slug])) ? opts.onchain[n.slug] : null, C: null };
      var provisional = combine(factors).score;
      var prior = opts.history && opts.history[n.slug];
      factors.C = consistency(prior, provisional);
      var r = combine(factors);
      return { slug: n.slug, name: n.name, factors: factors, score: r.score, band: r.band,
        coverage: r.coverage, available: r.available, missing: r.missing,
        reliability: r.reliability, aggregate: a, methodology_version: METHODOLOGY_VERSION };
    }).sort(function (x, y) { return (y.score == null ? -1 : y.score) - (x.score == null ? -1 : x.score); });
  }
  /* Rule-based early signals from evidence only. */
  function signals(scored, opts) {
    opts = opts || {};
    var out = [];
    scored.forEach(function (s) {
      var f = s.factors, a = s.aggregate, ev = [];
      var push = function (type, why) {
        out.push({ slug: s.slug, name: s.name, type: type, why: why, score: s.score,
          coverage: s.coverage, methodology_version: METHODOLOGY_VERSION,
          lifecycle: (opts.history && opts.history[s.slug] && opts.history[s.slug].length)
            ? 'active (vs browser-collected history)' : 'new — single observation, persistence unproven',
          limitations: 'Single-snapshot rules; no rolling baseline yet. Descriptive, not a trading signal.' });
      };
      if (isNum(s.score) && s.score >= 60 && isNum(f.B) && f.B >= 60)
        push('Broad strength', 'Score ' + s.score.toFixed(1) + ' with breadth ' + f.B.toFixed(0) + '% of tracked assets rising (24h).');
      if (isNum(f.V) && f.V >= 75 && isNum(f.B) && f.B < 50)
        push('Volume-led, narrow', 'Volume-intensity percentile ' + f.V.toFixed(0) + ' but only ' + f.B.toFixed(0) + '% of assets rising — concentrated, check contributors.');
      if (isNum(f.B) && f.B >= 70 && isNum(f.P) && f.P >= 60)
        push('Broad advance', f.B.toFixed(0) + '% rising (24h) and 7d performance percentile ' + f.P.toFixed(0) + '.');
      if (isNum(s.score) && s.score < 40 && isNum(f.P) && f.P <= 25)
        push('Weakening attention', 'Score ' + s.score.toFixed(1) + ', 7d performance percentile ' + f.P.toFixed(0) + ', median 7d ' + (isNum(a.median7d) ? a.median7d.toFixed(2) + '%' : 'n/a') + '.');
      if (isNum(a.median24h) && isNum(a.median7d) && a.median24h > 0 && a.median7d < 0 && isNum(f.B) && f.B >= 60)
        push('Possible turn', 'Median asset up ' + a.median24h.toFixed(2) + '% in 24h against a negative 7d median (' + a.median7d.toFixed(2) + '%), breadth ' + f.B.toFixed(0) + '%.');
    });
    return out;
  }

  /* Downsample a numeric series to at most n points (keeps first+last). */
  function downsample(xs, n) {
    var a = (xs || []).filter(isNum);
    if (a.length <= n) return a.slice();
    var out = [];
    for (var i = 0; i < n; i++) out.push(a[Math.round(i * (a.length - 1) / (n - 1))]);
    return out;
  }
  /* Narrative 7d sparkline index: each asset's CoinGecko sparkline_in_7d.price
     (or snapshot sparkline_7d) is resampled to `points`, normalized to 100 at
     its first point, then the per-point MEDIAN across assets is taken — so one
     outlier asset cannot dominate. Returns {points:[...], changePct, assets}
     or null when no asset carries a usable sparkline. Display only; the
     nr-v1 score does not use it. */
  function sparklineIndex(rows, points) {
    points = points || 28;
    var series = [];
    (rows || []).forEach(function (r) {
      var a = r.asset || r;
      var raw = (a.sparkline_in_7d && a.sparkline_in_7d.price) || a.sparkline_7d;
      if (!raw || raw.length < 2) return;
      var d = downsample(raw, points);
      if (d.length < 2 || !isNum(d[0]) || d[0] === 0) return;
      // pad short series by repeating last value so medians align
      while (d.length < points) d.push(d[d.length - 1]);
      series.push(d.map(function (v) { return v / d[0] * 100; }));
    });
    if (!series.length) return null;
    var pts = [];
    for (var i = 0; i < points; i++)
      pts.push(median(series.map(function (s) { return s[i]; })));
    return { points: pts, changePct: pts[pts.length - 1] - 100, assets: series.length };
  }
  /* Per-window relative strength: percentile rank + ordinal rank (1=strongest)
     of each narrative's median change in 24h/7d/30d windows. */
  function windowRanks(scored) {
    var windows = { h24: 'median24h', d7: 'median7d', d30: 'median30d' };
    var out = {};
    Object.keys(windows).forEach(function (w) {
      var vals = scored.map(function (s) { return s.aggregate[windows[w]]; });
      var pct = percentileRanks(vals);
      var order = vals.map(function (v, i) { return [v, i]; })
        .filter(function (p) { return isNum(p[0]); })
        .sort(function (a, b) { return b[0] - a[0]; });
      var rank = {};
      order.forEach(function (p, k) { rank[scored[p[1]].slug] = k + 1; });
      scored.forEach(function (s, i) {
        out[s.slug] = out[s.slug] || {};
        out[s.slug][w] = { pct: pct[i], rank: rank[s.slug] || null,
          value: isNum(vals[i]) ? vals[i] : null };
      });
    });
    return out;
  }

  /* ---------------- nr-v2 ---------------- */
  var METHODOLOGY_VERSION_V2 = 'nr-v2';
  var STABLECOIN_IDS = { tether:1, 'usd-coin':1, dai:1, 'first-digital-usd':1,
    'paypal-usd':1, 'ethena-usde':1, 'true-usd':1, frax:1 };
  var LOW_LIQUIDITY_TURNOVER = 0.001; // 24h volume < 0.1% of market cap
  function isStablecoin(member, asset) {
    return !!(member && member.stablecoin) || !!(asset && STABLECOIN_IDS[asset.id]);
  }
  function quantile(xs, q) {
    var a = xs.filter(isNum).slice().sort(function(x,y){return x-y;});
    if (!a.length) return null;
    var pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return lo === hi ? a[lo] : a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }
  function winsorize(xs, lo, hi) { // clamp extremes; medians already robust
    return xs.filter(isNum).map(function(x){ return Math.max(lo, Math.min(hi, x)); });
  }
  /* v2 aggregate: stablecoins excluded from medians/breadth/turnover (their
     ~0% moves and huge turnover distorted Payments in v1); reported
     separately via stableShare. Low-liquidity assets flagged and excluded
     from the breadth denominator only. Totals keep all members. */
  function aggregateV2(members, assetsById, benchmark) {
    var seen = {}, rows = [];
    (members || []).forEach(function (m) {
      var id = m.coingecko_id || m;
      if (seen[id]) return; seen[id] = true;
      var a = assetsById[id];
      if (a) rows.push({ member: m, asset: a, stablecoin: isStablecoin(m, a),
        lowLiquidity: isNum(a.total_volume) && isNum(a.market_cap) && a.market_cap > 0
          ? (a.total_volume / a.market_cap) < LOW_LIQUIDITY_TURNOVER : false });
    });
    var elig = rows.filter(function(r){ return !r.stablecoin; });
    var chg = function(list, f){ return list.map(function(r){return r.asset[f];}).filter(isNum); };
    var c24 = chg(elig,'price_change_percentage_24h_in_currency');
    var c7 = chg(elig,'price_change_percentage_7d_in_currency');
    var c30 = chg(elig,'price_change_percentage_30d_in_currency');
    var breadthRows = elig.filter(function(r){ return !r.lowLiquidity; });
    var b24 = chg(breadthRows,'price_change_percentage_24h_in_currency');
    var sum = function(list,f){ return list.reduce(function(s,r){return s+(isNum(r.asset[f])?r.asset[f]:0);},0); };
    var mcap = sum(rows,'market_cap'), vol = sum(rows,'total_volume');
    var mcapEx = sum(elig,'market_cap'), volEx = sum(elig,'total_volume');
    var bench = benchmark || {};
    var rel = function(med, b){ return (isNum(med) && isNum(b)) ? med - b : null; };
    var topShare = function(list,f,total){
      if (!total) return null;
      return Math.max.apply(null, list.map(function(r){return isNum(r.asset[f])?r.asset[f]:0;})) / total * 100;
    };
    var q1 = quantile(c7,0.25), q3 = quantile(c7,0.75);
    return {
      tracked: rows.length, eligible: elig.length, rows: rows,
      stablecoins: rows.length - elig.length,
      lowLiquidity: rows.filter(function(r){return r.lowLiquidity;}).length,
      median24h: median(c24), median7d: median(c7), median30d: median(c30),
      rel24h: rel(median(c24), bench.change24h), rel7d: rel(median(c7), bench.change7d),
      rel30d: rel(median(c30), bench.change30d),
      breadth24h: b24.length ? b24.filter(function(x){return x>0;}).length / b24.length * 100 : null,
      breadth7d: c7.length ? c7.filter(function(x){return x>0;}).length / c7.length * 100 : null,
      rising24h: b24.filter(function(x){return x>0;}).length, valid24h: b24.length,
      marketCap: mcap || null, volume24h: vol || null,
      marketCapExStable: mcapEx || null, volumeExStable: volEx || null,
      turnover: (mcap > 0 && vol > 0) ? vol / mcap : null,
      turnoverExStable: (mcapEx > 0 && volEx > 0) ? volEx / mcapEx : null,
      stableMcapShare: mcap > 0 ? (mcap - mcapEx) / mcap * 100 : null,
      stableVolumeShare: vol > 0 ? (vol - volEx) / vol * 100 : null,
      top1McapShare: topShare(rows,'market_cap',mcap),
      top1VolumeShare: topShare(rows,'total_volume',vol),
      dispersion7d: (isNum(q1) && isNum(q3)) ? q3 - q1 : null
    };
  }
  function benchmarkFromAssets(assetsById, id) {
    var a = assetsById[id || 'bitcoin'];
    if (!a) return null;
    return { id: a.id, name: a.name,
      change24h: a.price_change_percentage_24h_in_currency,
      change7d: a.price_change_percentage_7d_in_currency,
      change30d: a.price_change_percentage_30d_in_currency };
  }
  /* Confidence (0-100) is NOT strength and NOT coverage: how much to trust
     the score. 50% coverage + 20% constituent count + 15% freshness +
     15% dispersion (tight 7d IQR = more coherent narrative). */
  function confidenceScore(coveragePct, eligible, freshnessHours, dispersion7d) {
    var constituent = Math.min(eligible || 0, 8) / 8 * 100;
    var fresh = !isNum(freshnessHours) ? 50
      : freshnessHours <= 1 ? 100 : freshnessHours <= 6 ? 85
      : freshnessHours <= 24 ? 65 : freshnessHours <= 72 ? 40 : 20;
    var disp = isNum(dispersion7d) ? Math.max(0, Math.min(100, 100 - dispersion7d * 4)) : 50;
    return Math.round(0.50 * coveragePct + 0.20 * constituent + 0.15 * fresh + 0.15 * disp);
  }
  /* Classification from strength + window trend (24h percentile - 30d
     percentile of median change). Explicit thresholds; hysteresis comes
     from requiring both score band and trend, not trend alone. */
  function classify(score, coveragePct, trend, breadth) {
    if (!isNum(score) || coveragePct < 40) return 'Insufficient Data';
    var t = isNum(trend) ? trend : 0;
    if (score >= 45 && score < 68 && t >= 25 && isNum(breadth) && breadth >= 50) return 'Emerging';
    if (score >= 55 && t >= 15) return 'Accelerating';
    if (score < 40) return 'Declining';
    if ((t <= -20 && score < 62) || (t <= -35 && score < 70)) return 'Weakening';
    if (score >= 60) return 'Strong';
    return 'Stable';
  }
  function scoreAllV2(narratives, assetsById, opts) {
    opts = opts || {};
    var bench = opts.benchmark || benchmarkFromAssets(assetsById);
    var aggs = narratives.map(function(n){ return aggregateV2(n.assets, assetsById, bench); });
    var pBasis = aggs.map(function(a){ return isNum(a.rel7d) ? a.rel7d : a.median7d; });
    var pPct = percentileRanks(pBasis);
    var vPct = percentileRanks(aggs.map(function(a){ return a.turnoverExStable; }));
    var provisionalList = narratives.map(function(n,i){
      var a = aggs[i];
      var factors = { P:pPct[i], V:vPct[i], B:a.breadth24h,
        O:(opts.onchain && isNum(opts.onchain[n.slug])) ? opts.onchain[n.slug] : null, C:null };
      var provisional = combine(factors).score;
      factors.C = consistency(opts.history && opts.history[n.slug], provisional);
      var r = combine(factors);
      return { slug:n.slug, name:n.name, factors:factors, score:r.score, strength:r.score,
        band:r.band, coverage:r.coverage, available:r.available, missing:r.missing,
        reliability:r.reliability, aggregate:a, methodology_version:METHODOLOGY_VERSION_V2,
        benchmark: bench };
    });
    var ranks = windowRanks(provisionalList);
    provisionalList.forEach(function(s){
      var r = ranks[s.slug] || {};
      s.windowRanks = r;
      s.trend = (r.h24 && r.d30 && isNum(r.h24.pct) && isNum(r.d30.pct))
        ? r.h24.pct - r.d30.pct : null;
      s.classification = classify(s.score, s.coverage, s.trend, s.factors.B);
      s.confidence = confidenceScore(s.coverage, s.aggregate.eligible,
        opts.freshnessHours, s.aggregate.dispersion7d);
    });
    return provisionalList.sort(function(x,y){
      return (y.score==null?-1:y.score) - (x.score==null?-1:x.score); });
  }
  /* v2 signals grouped by category; on-chain/social are NOT generated
     (no provider) — UI labels them Unavailable instead of faking. */
  function signalsV2(scored, opts) {
    opts = opts || {};
    var out = [];
    scored.forEach(function(s){
      var f=s.factors, a=s.aggregate;
      var top = a.rows.filter(function(r){return !r.stablecoin;})
        .slice().sort(function(x,y){return (y.asset.price_change_percentage_7d_in_currency||-1e9)-(x.asset.price_change_percentage_7d_in_currency||-1e9);})
        .slice(0,3).map(function(r){return r.asset.symbol.toUpperCase();});
      var push=function(category,type,why){
        out.push({ slug:s.slug, name:s.name, category:category, type:type, why:why,
          score:s.score, coverage:s.coverage, confidence:s.confidence,
          classification:s.classification, assets:top,
          source:'CoinGecko /coins/markets', detected_at:opts.detectedAt||null,
          methodology_version:METHODOLOGY_VERSION_V2,
          lifecycle:(opts.history && opts.history[s.slug] && opts.history[s.slug].length)
            ? 'active' : 'new',
          limitations:'Single-observation rules; descriptive, not a trading signal.' });
      };
      if (s.classification==='Emerging' || s.classification==='Accelerating')
        push('momentum', s.classification, 'Trend '+(s.trend>=0?'+':'')+s.trend.toFixed(0)+' · score '+s.score.toFixed(1)+'.');
      if (isNum(s.score)&&s.score>=60&&isNum(f.B)&&f.B>=60)
        push('breadth','Broad strength','Score '+s.score.toFixed(1)+' · breadth '+f.B.toFixed(0)+'%.');
      if (isNum(f.V)&&f.V>=75&&isNum(f.B)&&f.B<50)
        push('volume','Volume-led, narrow','V '+f.V.toFixed(0)+' · breadth '+f.B.toFixed(0)+'%.');
      if (isNum(a.median24h)&&isNum(a.median7d)&&a.median24h>0&&a.median7d<0&&isNum(f.B)&&f.B>=60)
        push('momentum','Possible turn','+'+a.median24h.toFixed(2)+'% 24h vs '+a.median7d.toFixed(2)+'% 7d.');
      if (s.classification==='Weakening'||s.classification==='Declining')
        push('momentum',s.classification,'Score '+s.score.toFixed(1)+' · trend '+(isNum(s.trend)?s.trend.toFixed(0):'n/a')+' · rel BTC '+(isNum(a.rel7d)?a.rel7d.toFixed(2)+'%':'n/a')+'.');
      if (isNum(a.top1VolumeShare)&&a.top1VolumeShare>=70)
        push('anomaly','Volume concentration','Top-1 = '+a.top1VolumeShare.toFixed(0)+'% of volume.');
      if (isNum(a.dispersion7d)&&a.dispersion7d>=25)
        push('anomaly','High dispersion','7d IQR '+a.dispersion7d.toFixed(1)+' pts.');
    });
    return out;
  }


  /* ---- deterministic narrative language (no AI, evidence only) ----
     insightLine: ONE short sentence from P/V/B + classification + rel-BTC.
     Rules are threshold-based and unit-tested; never invents a driver. */
  function insightLine(s) {
    var f = s.factors || {}, a = s.aggregate || {};
    if (!isNum(s.score)) return 'Insufficient evidence — score withheld, not estimated.';
    var hi = function(v){ return isNum(v) && v >= 65; };
    var lo = function(v){ return isNum(v) && v <= 35; };
    if (s.classification === 'Emerging')
      return 'Rising fast — breadth ' + Math.round(f.B||0) + '%, trend +' + Math.round(s.trend||0) + '.';
    if (s.classification === 'Accelerating')
      return 'Momentum building — trend +' + Math.round(s.trend||0) + ', breadth ' + Math.round(f.B||0) + '%.';
    if (s.classification === 'Declining')
      return 'Weak overall — rel. BTC ' + (isNum(a.rel7d)?a.rel7d.toFixed(1)+'%':'n/a') + ', breadth ' + Math.round(f.B||0) + '%.';
    if (s.classification === 'Weakening')
      return 'Fading vs 30d rank — trend ' + Math.round(s.trend||0) + '.';
    if (hi(f.B) && lo(f.V)) return 'Breadth strong, volume quiet — broad, not crowded.';
    if (hi(f.V) && lo(f.B)) return 'Volume loud, breadth narrow — few assets carry it.';
    if (hi(f.P) && hi(f.B)) return 'Beating BTC, broadly — clean strength.';
    if (hi(f.P) && lo(f.B)) return 'Beating BTC, but narrowly — check the leaders.';
    if (lo(f.P) && hi(f.B)) return 'Lagging BTC despite broad green.';
    if (lo(f.P) && lo(f.V)) return 'Quiet, lagging BTC — no attention evidence.';
    if (hi(f.V) && hi(f.B)) return 'Active and broad — volume confirms it.';
    return 'Mixed — P ' + Math.round(f.P||0) + ' · V ' + Math.round(f.V||0) + ' · B ' + Math.round(f.B||0) + '.';
  }
  /* Why the classification label fired, in one deterministic sentence. */
  function classificationReason(s) {
    var t = isNum(s.trend) ? (s.trend>=0?'+':'') + s.trend.toFixed(0) : 'n/a';
    var sc = isNum(s.score) ? s.score.toFixed(1) : 'n/a';
    var b = isNum(s.factors.B) ? s.factors.B.toFixed(0)+'%' : 'n/a';
    switch (s.classification) {
      case 'Emerging': return 'Emerging: score ' + sc + ' · trend ' + t + ' · breadth ' + b + '.';
      case 'Accelerating': return 'Accelerating: score ' + sc + ' · trend ' + t + '.';
      case 'Weakening': return 'Weakening: trend ' + t + ' · score ' + sc + '.';
      case 'Declining': return 'Declining: score ' + sc + ' is below 40 with breadth ' + b + '.';
      case 'Strong': return 'Strong: score ' + sc + ' · trend ' + t + '.';
      case 'Insufficient Data': return 'Insufficient data: coverage below 40%, score withheld.';
      default: return 'Stable: score ' + sc + ' · trend ' + t + '.';
    }
  }
  /* 2-3 sentence deterministic story: evidence + counterevidence. */
  function storyParagraph(s) {
    var a = s.aggregate || {}, f = s.factors || {};
    var rel = isNum(a.rel7d) ? (a.rel7d>=0?'+':'') + a.rel7d.toFixed(2) + ' pts vs BTC (7d)' : 'rel. BTC n/a';
    var parts = [insightLine(s),
      'Median 7d ' + (isNum(a.median7d)?(a.median7d>=0?'+':'')+a.median7d.toFixed(2)+'%':'n/a') +
      ', ' + rel + '; ' + (a.rising24h||0) + '/' + (a.valid24h||0) + ' rising.'];
    if (isNum(a.top1VolumeShare) && a.top1VolumeShare >= 60)
      parts.push('Caution: top-1 = ' + a.top1VolumeShare.toFixed(0) + '% of volume.');
    else if (isNum(f.B) && f.B < 50)
      parts.push('Caution: breadth <50% — concentrated move.');
    else if (s.missing && s.missing.length)
      parts.push('Gap: ' + s.missing.join('/') + ' unavailable, excluded.');
    return parts.join(' ');
  }
  /* Overview "What to watch today": leader, biggest 30d->24h rank riser,
     breadth/weakest note. scored sorted desc; ranks = windowRanks output. */
  function quickInsights(scored, ranks) {
    if (!scored || !scored.length) return [];
    var top = scored[0], bottom = scored[scored.length-1];
    var out = ['Leader ' + top.name + ' ' + (isNum(top.score)?top.score.toFixed(1):'n/a') + '.'];
    var moves = scored.map(function(x){
      var r = ranks && ranks[x.slug];
      return { x:x, d:(r && r.d30.rank && r.h24.rank) ? r.d30.rank - r.h24.rank : null };
    }).filter(function(m){ return m.d != null; }).sort(function(a,b){ return b.d-a.d; });
    if (moves.length && moves[0].d > 0)
      out.push('Watch ' + moves[0].x.name + ' ▲' + moves[0].d + ' (30d→24h).');
    var avgB = scored.reduce(function(a,x){ return a+(x.factors.B||0); },0)/scored.length;
    out.push('Weakest ' + bottom.name + ' ' + (isNum(bottom.score)?bottom.score.toFixed(1):'n/a') +
      ' · breadth ' + Math.round(avgB) + '%.');
    return out;
  }

  /* ---- degen / runner selection (display only, NOT part of nr-v2 score) ----
     Goal: surface the mid/small-cap coin actually running inside a narrative
     instead of always spotlighting its largest bluechip.
     Pool: non-stablecoin, not low-liquidity, 24h volume >= $250k (floor tuned
     on the 2026-12-13 snapshot: every narrative keeps >=1 candidate, while
     sub-$250k illiquid pumps are excluded), numeric change + market cap.
     Tier 1 "degen": market cap < $1B. Tier 2 "mid": below the narrative's
     median eligible market cap (covers e.g. Payments, where every non-stable
     member is >$2B). Ranked by the selected timeframe change. If no tier
     qualifies, fall back to the top performer in the pool and flag it
     (fallback:true) so the UI labels it "Top", never "Runner". If the volume
     floor empties the pool, relax the floor only, still flagged fallback. */
  var RUNNER_VOLUME_FLOOR = 250000;
  var RUNNER_DEGEN_MCAP = 1e9;
  var TF_FIELD = { '24h': 'price_change_percentage_24h_in_currency',
    '7d': 'price_change_percentage_7d_in_currency',
    '30d': 'price_change_percentage_30d_in_currency' };
  function selectRunners(rows, timeframe, limit) {
    var tf = TF_FIELD[timeframe] ? timeframe : '24h';
    var field = TF_FIELD[tf];
    limit = limit || 3;
    var base = (rows || []).filter(function(r){
      return r && r.asset && !r.stablecoin && !r.lowLiquidity &&
        isNum(r.asset[field]) && isNum(r.asset.market_cap) && r.asset.market_cap > 0;
    });
    var medianMcap = median(base.map(function(r){ return r.asset.market_cap; }));
    var liquid = base.filter(function(r){
      return isNum(r.asset.total_volume) && r.asset.total_volume >= RUNNER_VOLUME_FLOOR; });
    var byChange = function(a, b){ return b.asset[field] - a.asset[field]; };
    var tier1 = liquid.filter(function(r){ return r.asset.market_cap < RUNNER_DEGEN_MCAP; }).sort(byChange);
    var tier2 = liquid.filter(function(r){
      return r.asset.market_cap >= RUNNER_DEGEN_MCAP && isNum(medianMcap) &&
        r.asset.market_cap < medianMcap; }).sort(byChange);
    var picked = tier1.concat(tier2).slice(0, limit).map(function(r){
      return { row: r, asset: r.asset, change: r.asset[field], timeframe: tf,
        tier: r.asset.market_cap < RUNNER_DEGEN_MCAP ? 'degen' : 'mid', fallback: false };
    });
    if (!picked.length) {
      var pool = (liquid.length ? liquid : base).slice().sort(byChange);
      picked = pool.slice(0, limit).map(function(r){
        return { row: r, asset: r.asset, change: r.asset[field], timeframe: tf,
          tier: 'top', fallback: true };
      });
    }
    return { runners: picked, timeframe: tf, medianMcap: medianMcap,
      volumeFloor: RUNNER_VOLUME_FLOOR, degenMcap: RUNNER_DEGEN_MCAP,
      eligible: tier1.length + tier2.length };
  }

  /* Canonical serialization: stable key order, JSON numbers/strings, UTF-8. */
  function canonicalize(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
    var keys = Object.keys(value).sort();
    return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + canonicalize(value[k]); }).join(',') + '}';
  }
  function memoString(reportId, hashHex) { return 'NARRATIVE_RADAR|V1|' + reportId + '|' + hashHex; }
  function validateTaxonomy(tax) {
    var errors = [], slugs = {};
    (tax.narratives || []).forEach(function (n) {
      if (slugs[n.slug]) errors.push('duplicate narrative slug ' + n.slug);
      slugs[n.slug] = true;
      var seen = {};
      (n.assets || []).forEach(function (a) {
        if (!a.coingecko_id) errors.push(n.slug + ': asset missing coingecko_id');
        if (seen[a.coingecko_id]) errors.push(n.slug + ': duplicate asset ' + a.coingecko_id);
        seen[a.coingecko_id] = true;
        if (!isNum(a.confidence) || a.confidence < 0 || a.confidence > 1)
          errors.push(n.slug + '/' + a.coingecko_id + ': confidence out of range');
        if (!a.classification_source || !a.reviewed_at)
          errors.push(n.slug + '/' + a.coingecko_id + ': missing source/reviewed_at');
      });
      if (!(n.assets || []).length) errors.push(n.slug + ': no assets');
    });
    return errors;
  }
  return { METHODOLOGY_VERSION: METHODOLOGY_VERSION, METHODOLOGY_VERSION_V2: METHODOLOGY_VERSION_V2,
    WEIGHTS: WEIGHTS, median: median, quantile: quantile, winsorize: winsorize,
    STABLECOIN_IDS: STABLECOIN_IDS, LOW_LIQUIDITY_TURNOVER: LOW_LIQUIDITY_TURNOVER,
    isStablecoin: isStablecoin, aggregateV2: aggregateV2,
    benchmarkFromAssets: benchmarkFromAssets, confidenceScore: confidenceScore,
    classify: classify, scoreAllV2: scoreAllV2, signalsV2: signalsV2,
    selectRunners: selectRunners, RUNNER_VOLUME_FLOOR: RUNNER_VOLUME_FLOOR,
    RUNNER_DEGEN_MCAP: RUNNER_DEGEN_MCAP,
    insightLine: insightLine, classificationReason: classificationReason,
    storyParagraph: storyParagraph, quickInsights: quickInsights,
    percentileRanks: percentileRanks, band: band, combine: combine, aggregate: aggregate,
    consistency: consistency, scoreAll: scoreAll, signals: signals,
    canonicalize: canonicalize, memoString: memoString, validateTaxonomy: validateTaxonomy,
    downsample: downsample, sparklineIndex: sparklineIndex, windowRanks: windowRanks };
});
