/* NARRATIVE RADAR scoring engine, methodology nr-v1.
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
  return { METHODOLOGY_VERSION: METHODOLOGY_VERSION, WEIGHTS: WEIGHTS, median: median,
    percentileRanks: percentileRanks, band: band, combine: combine, aggregate: aggregate,
    consistency: consistency, scoreAll: scoreAll, signals: signals,
    canonicalize: canonicalize, memoString: memoString, validateTaxonomy: validateTaxonomy,
    downsample: downsample, sparklineIndex: sparklineIndex, windowRanks: windowRanks };
});
