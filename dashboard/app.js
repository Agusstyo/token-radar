// Launch Radar V3 dashboard. Renders three hash-routed views from window.RADAR
// (data.js, written by main.ts from the same board as board.json): #board,
// #detail/<slug> and #method. No network: every byte shown is in data.js.
// The pricing arithmetic is recomputed here from each row's factors, so the page
// visibly agrees with the board it displays.
(function () {
  'use strict';
  var D = window.RADAR;
  var app = document.getElementById('app');
  if (!D || !app) return;

  var state = { q: '', cat: 'all', chain: 'all', sort: 'implied', watch: false, grow: false, farm: false };

  // ---------------------------------------------------------- formatting helpers
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var fullUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return fullUsd.format(n);
  }
  function fmtMoney(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    if (Math.abs(n) >= 100) return fullUsd.format(Math.round(n));
    return '$' + n.toFixed(2);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return '—';
    if (days < 90) return Math.round(days) + 'd';
    if (days < 730) return Math.round(days / 30.44) + ' mo';
    return (days / 365.25).toFixed(1) + ' yrs';
  }
  function fmtMult(n) { return '×' + n.toFixed(3); }
  function fmtFactor(n) { return '×' + n.toFixed(4); }
  function fmtNet(n) {
    var sign = n < 0 ? '-$' : '$';
    var v = Math.abs(n);
    return sign + (v >= 100 ? Math.round(v) : v.toFixed(1)) + '/h';
  }
  function catLabel(r) { return r.category || 'Uncategorised'; }
  function chainsText(r) {
    var head = r.chains.slice(0, 3).join(', ');
    return r.chains.length > 3 ? head + ' +' + (r.chains.length - 3) : head;
  }
  // Recompute a row's implied value from its printed factors: the page checks itself
  // against board.json on every detail view.
  function recompute(r) {
    return Math.max(1, Math.round(r.tvl_usd * r.multiple * r.momentum * r.maturity * r.breadth));
  }

  // ---------------------------------------------------------- shared chrome
  function topbar() {
    return '<div class="topbar"><div class="brand"><span class="mark"></span>Launch Radar</div>' +
      '<nav class="topnav"><a href="#board">Board</a><a href="#method">Method</a></nav></div>';
  }
  function coverageCount(key) {
    for (var i = 0; i < D.coverage.length; i++) if (D.coverage[i].key === key) return D.coverage[i].count;
    return 0;
  }
  function evidenceStrip() {
    var ranked = coverageCount('ranked');
    var launched = coverageCount('launched');
    var aside = D.total - ranked - launched;
    var v = D.validation;
    var sc = D.self_check;
    var checks = [
      ['ranks 1..' + D.board_size, sc.ranks_ok],
      ['values non-rising', sc.non_rising],
      ['watchlist ' + sc.watchlist_covered, sc.watchlist_covered === D.watchlist_size + '/' + D.watchlist_size],
      ['farm steps valid', sc.farm_ok],
      ['coverage sums to ' + D.total, sc.coverage_ok]
    ].map(function (c) { return c[0] + ' <span class="ok">' + (c[1] ? 'pass' : 'FAIL') + '</span>'; }).join(' · ');
    return '<section class="evidence" aria-label="Evidence summary">' +
      '<div><b>Coverage:</b> ' + D.total + ' protocols accounted: ' + ranked + ' ranked pre-token · ' + launched +
      ' launched peers priced the multiples · ' + aside + ' set aside with reasons (see <a href="#method">Method</a>)</div>' +
      '<div><b>Held-out validation</b> (' + v.splits + ' splits of ' + v.peers + ' launched peers): Model A Spearman ' + v.a.spearman.toFixed(3) +
      ' · top-10 ' + (v.a.top10 * 10).toFixed(1) + '/10 · mean |log error| ' + v.a.logerr.toFixed(2) + ' (×' + Math.exp(v.a.logerr).toFixed(1) +
      ') vs TVL-only Spearman ' + v.c.spearman.toFixed(3) + ' · |log error| ' + v.c.logerr.toFixed(2) + ' (×' + Math.exp(v.c.logerr).toFixed(1) + ')</div>' +
      '<div><b>Self-check:</b> ' + checks + '</div></section>';
  }

  // ---------------------------------------------------------- board view
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = D.rows.filter(function (r) {
      if (state.cat !== 'all' && catLabel(r) !== state.cat) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (state.watch && !r.watchlist) return false;
      if (state.grow && !(r.change_7d !== null && r.change_7d > 0)) return false;
      if (state.farm && r.verdict !== 'FARM') return false;
      if (!q) return true;
      var hay = (r.name + ' ' + r.slug + ' ' + catLabel(r) + ' ' + r.chains.join(' ')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      var av, bv;
      if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'change') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'launch') { av = a.launch_rate; bv = b.launch_rate; }
      else if (key === 'net') { av = a.net_per_hour; bv = b.net_per_hour; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av !== bv) return bv - av;
      return a.slug < b.slug ? -1 : 1;
    });
    return rows;
  }

  function boardRowsHtml(rows) {
    if (rows.length === 0) {
      return '<tr><td colspan="12"><div class="empty">No protocol matches those filters. Clear the search or a checkbox to see the board again.</div></td></tr>';
    }
    return rows.map(function (r) {
      var pctClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var chips = r.signals.map(function (s) {
        return '<span class="chip' + (s === 'Watchlist' ? ' watch' : '') + '">' + esc(s) + '</span>';
      }).join('');
      return '<tr tabindex="0" data-slug="' + esc(r.slug) + '" aria-label="' + esc(r.name) + ', rank ' + r.rank + '">' +
        '<td class="rank num"><b>' + r.rank + '</b><span class="range">' + r.rank_lo + '–' + r.rank_hi + '</span></td>' +
        '<td><div class="pname">' + esc(r.name) + '</div><div class="slug">' + esc(r.slug) + '</div></td>' +
        '<td>' + esc(catLabel(r)) + '</td>' +
        '<td>' + esc(chainsText(r)) + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + pctClass + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num">' + fmtMult(r.multiple) + '</td>' +
        '<td class="num"><b>' + fmtUsd(r.implied_value_usd) + '</b></td>' +
        '<td class="num">' + Math.round(r.launch_rate * 100) + '% · n=' + r.launch_n + '</td>' +
        '<td><span class="verdict ' + r.verdict.toLowerCase() + '">' + r.verdict + '</span><span class="net">' + fmtNet(r.net_per_hour) + '</span></td>' +
        '<td>' + chips + '</td></tr>';
    }).join('');
  }

  function renderBoard() {
    var catOptions = ['<option value="all">All categories</option>'].concat(D.categories.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    })).join('');
    var chainOptions = ['<option value="all">All chains</option>'].concat(D.chains.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    })).join('');
    var sortOptions = [
      ['implied', 'Implied value'], ['tvl', 'TVL'], ['change', '7-day change'], ['launch', 'Launch rate'], ['net', 'Farm net $/h']
    ].map(function (o) { return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    app.innerHTML = '<div class="shell">' + topbar() +
      '<div class="titleblock"><h1>Launch Radar</h1>' +
      '<p class="sub">Protocols with no token yet, ranked by what a launch would be worth — and what to do about each. ' +
      'Values are priced from the snapshot’s own launched peers, with held-out validation and bootstrap rank ranges on every row.</p>' +
      '<p class="snapline">DefiLlama snapshot ' + esc(D.as_of) + ' · ' + D.total + ' protocols · frozen input</p></div>' +
      evidenceStrip() +
      '<div class="stats">' +
      '<div class="stat"><span>Protocols scanned</span><b>' + D.total + '</b></div>' +
      '<div class="stat"><span>Pre-token ranked</span><b>' + D.board_size + '</b></div>' +
      '<div class="stat"><span>Watchlist covered</span><b>' + esc(D.self_check.watchlist_covered) + '</b></div>' +
      '<div class="stat"><span>Median multiple</span><b>' + fmtMult(D.median_multiple) + '</b></div>' +
      '<div class="stat"><span>Snapshot date</span><b>' + esc(D.as_of) + '</b></div></div>' +
      '<div class="controls">' +
      '<div class="field"><label for="q">Search</label><input type="search" id="q" placeholder="Name, category or chain" value="' + esc(state.q) + '"></div>' +
      '<div class="field"><label for="cat">Category</label><select id="cat">' + catOptions + '</select></div>' +
      '<div class="field"><label for="chain">Chain</label><select id="chain">' + chainOptions + '</select></div>' +
      '<div class="field"><label for="sort">Sort by</label><select id="sort">' + sortOptions + '</select></div>' +
      '<div class="checks">' +
      '<label><input type="checkbox" id="watch"' + (state.watch ? ' checked' : '') + '> Watchlist only</label>' +
      '<label><input type="checkbox" id="grow"' + (state.grow ? ' checked' : '') + '> Growing only</label>' +
      '<label><input type="checkbox" id="farm"' + (state.farm ? ' checked' : '') + '> FARM only</label></div>' +
      '<div class="showing" id="showing"></div></div>' +
      '<div class="panel tablepanel"><div class="tablewrap"><table>' +
      '<caption>Pre-token protocols ranked by implied launch value. Rank range is the 5–95% bootstrap band over 60 refits. Select a row for pricing, evidence and its farm plan.</caption>' +
      '<thead><tr><th scope="col">Rank</th><th scope="col">Protocol</th><th scope="col">Category</th><th scope="col">Chains</th>' +
      '<th scope="col">TVL</th><th scope="col">7D</th><th scope="col">Age</th><th scope="col">Multiple</th><th scope="col">Implied value</th>' +
      '<th scope="col">Launch rate</th><th scope="col">Farm verdict</th><th scope="col">Signals</th></tr></thead>' +
      '<tbody id="tbody"></tbody></table></div></div>' +
      '<div class="footer"><span>Method in short: shrunk peer multiples × momentum × maturity × breadth, validated on held-out launched peers. ' +
      'Implied value is the radar’s claim about launch worth, not a prediction that a token will issue.</span>' +
      '<a href="#method">Read the full method →</a></div></div>';

    var tbody = document.getElementById('tbody');
    var showing = document.getElementById('showing');
    function update() {
      var rows = filteredRows();
      tbody.innerHTML = boardRowsHtml(rows);
      showing.textContent = 'Showing ' + rows.length + ' of ' + D.board_size + ' ranked protocols';
      var trs = tbody.querySelectorAll('tr[data-slug]');
      trs.forEach(function (tr) {
        tr.addEventListener('click', function () { window.location.hash = '#detail/' + tr.getAttribute('data-slug'); });
        tr.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); window.location.hash = '#detail/' + tr.getAttribute('data-slug'); }
        });
      });
    }
    document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; update(); });
    document.getElementById('cat').addEventListener('change', function (e) { state.cat = e.target.value; update(); });
    document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; update(); });
    document.getElementById('sort').addEventListener('change', function (e) { state.sort = e.target.value; update(); });
    document.getElementById('watch').addEventListener('change', function (e) { state.watch = e.target.checked; update(); });
    document.getElementById('grow').addEventListener('change', function (e) { state.grow = e.target.checked; update(); });
    document.getElementById('farm').addEventListener('change', function (e) { state.farm = e.target.checked; update(); });
    update();
  }

  // ---------------------------------------------------------- detail view
  function scatterSvg(r) {
    var W = 580, H = 305, L = 58, R = 14, T = 14, B = 40;
    var pts = D.peers_all.map(function (p) { return { x: Math.log10(p.tvl_usd), y: Math.log10(p.mcap_usd) }; });
    var sx = Math.log10(r.tvl_usd), sy = Math.log10(r.implied_value_usd);
    var xs = pts.map(function (p) { return p.x; }).concat([sx]);
    var ys = pts.map(function (p) { return p.y; }).concat([sy]);
    var x0 = Math.floor(Math.min.apply(null, xs)), x1 = Math.ceil(Math.max.apply(null, xs));
    var y0 = Math.floor(Math.min.apply(null, ys)), y1 = Math.ceil(Math.max.apply(null, ys));
    function X(v) { return L + ((v - x0) / (x1 - x0)) * (W - L - R); }
    function Y(v) { return T + (1 - (v - y0) / (y1 - y0)) * (H - T - B); }
    var tick = function (e) { return e >= 9 ? '$' + Math.pow(10, e - 9) + 'B' : e >= 6 ? '$' + Math.pow(10, e - 6) + 'M' : '$' + Math.pow(10, e - 3) + 'K'; };
    var out = '';
    for (var gx = x0; gx <= x1; gx++) {
      out += '<line class="grid" x1="' + X(gx) + '" y1="' + T + '" x2="' + X(gx) + '" y2="' + (H - B) + '"/>' +
        '<text x="' + X(gx) + '" y="' + (H - B + 16) + '" text-anchor="middle">' + tick(gx) + '</text>';
    }
    for (var gy = y0; gy <= y1; gy++) {
      out += '<line class="grid" x1="' + L + '" y1="' + Y(gy) + '" x2="' + (W - R) + '" y2="' + Y(gy) + '"/>' +
        '<text x="' + (L - 6) + '" y="' + (Y(gy) + 4) + '" text-anchor="end">' + tick(gy) + '</text>';
    }
    out += '<line class="axis" x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - R) + '" y2="' + (H - B) + '"/>' +
      '<line class="axis" x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - B) + '"/>';
    var offset = (r.category && D.curve.offsets[r.category]) || 0;
    var curveY = function (lx) { return (D.curve.a + D.curve.b * (lx * Math.LN10) + offset) / Math.LN10; };
    out += '<line class="curve" x1="' + X(x0) + '" y1="' + Y(curveY(x0)) + '" x2="' + X(x1) + '" y2="' + Y(curveY(x1)) + '"/>';
    out += pts.map(function (p) { return '<circle class="peer" cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="2.6"/>'; }).join('');
    var labelX = Math.min(X(sx) + 9, W - 150);
    out += '<circle class="self" cx="' + X(sx) + '" cy="' + Y(sy) + '" r="5.5"/>' +
      '<text class="selflabel" x="' + labelX + '" y="' + (Y(sy) - 9) + '">' + esc(r.name) + '</text>';
    out += '<text x="' + ((L + W - R) / 2) + '" y="' + (H - 6) + '" text-anchor="middle">TVL (log scale)</text>' +
      '<text x="14" y="' + ((T + H - B) / 2) + '" text-anchor="middle" transform="rotate(-90 14 ' + ((T + H - B) / 2) + ')">Market cap / implied value (log)</text>';
    return '<svg class="scatter" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Size curve scatter: launched peers, fitted curve, and this protocol at its implied value">' + out + '</svg>';
  }

  function stepHtml(s) {
    var at = s.indexOf(' Cost: ');
    if (at === -1) return esc(s);
    return esc(s.slice(0, at)) + ' <span class="costtime">' + esc(s.slice(at + 1)) + '</span>';
  }

  function renderDetail(slug) {
    var r = null;
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === slug) r = D.rows[i];
    if (!r) {
      app.innerHTML = '<div class="shell">' + topbar() + '<p style="margin-top:20px">No ranked protocol with slug <span class="num">' + esc(slug) + '</span>. <a href="#board">Back to the board</a></p></div>';
      return;
    }
    var check = recompute(r);
    var offset = (r.category && D.curve.offsets[r.category]) || 0;
    var peersHtml = r.peers.length === 0
      ? '<p class="note">No launched peer in this category yet — the multiple leans entirely on family and market evidence.</p>'
      : '<table class="peertable"><thead><tr><th scope="col">Launched peer</th><th scope="col">Market cap</th><th scope="col">Cap / TVL</th></tr></thead><tbody>' +
        r.peers.map(function (p) {
          return '<tr><td>' + esc(p.name) + '</td><td class="num">' + fmtUsd(p.mcap_usd) + '</td><td class="num">×' + p.ratio.toFixed(2) + '</td></tr>';
        }).join('') + '</tbody></table>' +
        (r.cat_peers <= 2 ? '<p class="note">Thin evidence: only ' + r.cat_peers + ' launched peer' + (r.cat_peers === 1 ? '' : 's') + ' in this category, so the category median is heavily shrunk toward the family and market.</p>' : '');
    var evLine = 'EV = ' + r.launch_rate.toFixed(3) + ' × ' + fullUsd.format(r.implied_value_usd) + ' × 5% × √(' + r.deposit + ' / ' +
      r.tvl_usd.toLocaleString('en-US') + ') = ' + fmtMoney(r.ev);
    app.innerHTML = '<div class="shell">' + topbar() +
      '<p style="margin-top:10px"><a class="back" href="#board">← Back to the board</a></p>' +
      '<div class="detailhead"><div><h1>' + esc(r.name) + (r.watchlist ? ' <span class="chip watch">Watchlist</span>' : '') + '</h1>' +
      '<p class="headmeta">Rank #' + r.rank + ' of ' + D.board_size + ' · ' + esc(catLabel(r)) + ' · ' + esc(r.chains.join(', ')) + ' · records no token</p></div>' +
      '<div class="bigvalue"><span>Implied launch value</span><b>' + fullUsd.format(r.implied_value_usd) + '</b></div></div>' +
      '<div class="grid2"><div>' +
      '<section class="card"><h2>Pricing</h2><div class="kv">' +      '<div><span>TVL</span><b>' + fullUsd.format(r.tvl_usd) + '</b></div>' +
      '<div><span>Multiple (' + esc(r.basis) + ')</span><b>' + fmtFactor(r.multiple) + '</b></div>' +
      '<div><span>Confidence</span><b>' + esc(r.confidence) + ' · family ' + r.fam_peers + ' peers</b></div>' +
      '<div><span>Momentum (7d ' + fmtPct(r.change_7d) + ')</span><b>' + fmtFactor(r.momentum) + '</b></div>' +
      '<div><span>Maturity (age ' + fmtAge(r.age_days) + ')</span><b>' + fmtFactor(r.maturity) + '</b></div>' +
      '<div><span>Breadth (' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ')</span><b>' + fmtFactor(r.breadth) + '</b></div></div>' +
      '<div class="arith">' + fullUsd.format(r.tvl_usd) + ' × ' + r.multiple.toFixed(4) + ' × ' + r.momentum.toFixed(4) + ' × ' +
      r.maturity.toFixed(4) + ' × ' + r.breadth.toFixed(4) + ' = ' + fullUsd.format(r.implied_value_usd) + '</div>' +
      '<p class="note">Factors shown rounded; the value uses full precision. This page recomputes ' + fullUsd.format(check) + ' from the row’s factors — ' +
      (check === r.implied_value_usd ? 'the same number board.json carries.' : 'which differs from the board, so the data would be stale.') + '</p></section>' +
      '<div class="subgrid2"><section class="card"><h2>Uncertainty</h2><div class="kv">' +
      '<div><span>Rank range (60 refits, 5–95%)</span><b>#' + r.rank_lo + ' – #' + r.rank_hi + '</b></div>' +
      '<div><span>Implied range</span><b>' + fmtUsd(r.imp_lo) + ' – ' + fmtUsd(r.imp_hi) + '</b></div>' +
      '<div><span>Size-curve check (Model B)</span><b>' + fmtUsd(r.curve_pred) + '</b></div></div>' +
      '<p class="note">Refits of the multiple book on 60 resamples of the ' + D.peer_count + ' launched peers. Model B is an independent size fit, shown as a check, not blended into the rank.</p></section>' +
      '<section class="card"><h2>Record</h2><div class="kv">' +
      '<div><span>7-day TVL change</span><b>' + fmtPct(r.change_7d) + '</b></div>' +
      '<div><span>Tracked since</span><b>' + esc(r.listed_at || 'not recorded') + '</b></div>' +
      '<div><span>Time with no token</span><b>' + (r.age_days === null ? 'unknown' : fmtAge(r.age_days) + ' (' + r.age_days + 'd)') + '</b></div>' +
      '<div><span>Watchlist</span><b>' + (r.watchlist ? 'yes — ≥ $50M floor' : 'no — below floor') + '</b></div>' +
      '<div><span>Token</span><b>none recorded</b></div></div>' +
      '<p class="note">Chains: ' + esc(r.chains.join(', ')) + '</p></section></div></div>' +
      '<div><section class="card"><h2>Size-curve evidence</h2>' + scatterSvg(r) +
      '<p class="note">ln(cap) = ' + D.curve.a.toFixed(3) + ' + ' + D.curve.b.toFixed(3) + ' × ln(TVL) + ' + offset.toFixed(3) +
      ' (' + esc(catLabel(r)) + ' offset, shrunk k=6); ' + D.curve.peer_count + ' launched peers as dots, Huber fit as the line, ' +
      esc(r.name) + ' marked at its implied value.</p></section>' +
      '<section class="card" style="margin-top:12px"><h2>Launched peers in ' + esc(catLabel(r)) + '</h2>' + peersHtml + '</section></div></div>' +
      '<div class="farmgrid"><section class="card"><h2>Farm plan</h2><ol class="steps">' +
      r.farm_steps.map(function (s) { return '<li>' + stepHtml(s) + '</li>'; }).join('') +
      '</ol><p class="note">90-day holding period. Gas figures are estimates per transaction; the deposit principal is recoverable and excluded from cost.</p></section>' +
      '<section class="card econ"><h2>Farm economics</h2><div class="kv">' +
      '<div><span>Deposit (tier by TVL)</span><b>$' + r.deposit + ' on ' + esc(r.primary_chain) + (r.secondary_chain ? ' + ' + esc(r.secondary_chain) : '') + '</b></div>' +
      '<div><span>Total farm cost C (gas)</span><b>' + fmtMoney(r.farm_cost) + '</b></div>' +
      '<div><span>Active time H</span><b>' + r.farm_hours.toFixed(1) + ' h</b></div>' +
      '<div><span>Launch rate</span><b>' + Math.round(r.launch_rate * 100) + '% · n=' + r.launch_n + '</b></div></div>' +
      '<div class="arith">' + evLine + '<br>Net = (EV − C) / H = ' + fmtNet(r.net_per_hour) + '</div>' +
      '<p style="margin-top:10px"><span class="verdict ' + r.verdict.toLowerCase() + '">' + r.verdict + '</span></p>' +
      '<p class="note">Strict pro-rata share (deposit/TVL, no sqrt): EV ' + fmtMoney(r.ev_strict) + ', net ' +
      fmtNet((r.ev_strict - r.farm_cost) / r.farm_hours) + '. EV scales with sqrt(deposit) under the stated model, modelling points-style diminishing returns; verdicts: FARM ≥ $10/h, MAYBE ≥ $1/h.</p></section></div>' +
      '<div class="footer"><span>Snapshot ' + esc(D.as_of) + ' · frozen input. “Records no token” is DefiLlama’s record, not proof no token exists.</span><a href="#method">Method →</a></div></div>';
  }

  // ---------------------------------------------------------- method view
  function metricRow(name, m) {
    return '<tr><td>' + name + '</td><td class="num">' + m.spearman.toFixed(3) + '</td><td class="num">' + (m.top10 * 10).toFixed(1) + '/10</td>' +
      '<td class="num">' + m.ndcg.toFixed(3) + '</td><td class="num">' + m.logerr.toFixed(2) + ' (×' + Math.exp(m.logerr).toFixed(1) + ')</td></tr>';
  }

  function renderMethod() {
    var v = D.validation;
    var gasRows = Object.keys(D.gas).sort().map(function (k) {
      return '<div><span>' + esc(k) + '</span><b>$' + D.gas[k].toFixed(2) + '</b></div>';
    }).join('') + '<div><span>Any other chain</span><b>$1.00</b></div>';
    var coverageRows = D.coverage.map(function (c) {
      return '<tr><td>' + esc(c.label) + '</td><td class="num">' + c.count + '</td><td>' + esc(c.reason) + '</td></tr>';
    }).join('');
    app.innerHTML = '<div class="shell method">' + topbar() +
      '<div class="titleblock"><h1>Method</h1><p class="sub">How the radar prices a launch that has not happened, what the held-out evidence says, and where the numbers can mislead. ' +
      'Every figure below is computed by the shipped program from the frozen snapshot.</p></div>' +
      '<div class="methodgrid">' +
      '<section class="card"><h2>How the radar prices (Model A)</h2><ol>' +
      '<li><b>Peer multiples book.</b> For each of the ' + D.peer_count + ' launched peers (market cap and TVL both recorded), take r = ln(cap/TVL). ' +
      'A category’s log-multiple is the weighted mean of the market median (weight 5), its family median (weight 3, families: vaults, lending, trading, RWA, staking) ' +
      'and its category median (weight min(category peers, 8)); multiple = exp(that mean). Thin categories shrink toward wider evidence instead of trusting one peer.</li>' +
      '<li><b>Momentum.</b> 1 + 0.30 × tanh(change_7d / 25), bounded so a wild week cannot dominate; unreported change gives 1.</li>' +
      '<li><b>Maturity.</b> 0.82 + 0.33 × min(age_days / 1460, 1), age from first tracked to the snapshot date; unknown age gives 1. Longer no-token histories price slightly higher.</li>' +
      '<li><b>Breadth.</b> 1 + 0.04 × min(chains − 1, 5).</li>' +
      '<li><b>Ranking.</b> implied = TVL × multiple × momentum × maturity × breadth, rounded to whole dollars; rows sort by the unrounded value descending, slug ascending on ties.</li></ol>' +
      '<div class="formula">implied = TVL × exp(shrunk median ln(cap/TVL)) × (1 + 0.30·tanh(Δ7d/25)) × maturity × breadth</div></section>' +
      '<section class="card"><h2>Size-curve cross-check (Model B)</h2>' +
      '<div class="formula">ln(cap) = ' + D.curve.a.toFixed(3) + ' + ' + D.curve.b.toFixed(3) + ' × ln(TVL) + category offset</div>' +
      '<p>A Huber IRLS fit over the ' + D.curve.peer_count + ' launched peers (OLS start, 30 refits, weights min(1, 1.345·scale/|residual|), scale = 1.4826 × MAD). ' +
      'Category offsets are mean residuals shrunk by n/(n+6). The curve is plotted on every detail view as an independent check on the multiples: it prices size alone, ' +
      'so a row far from its curve deserves a second look. It never changes the rank.</p>' +
      '<h2 style="margin-top:14px">Launch rates</h2>' +
      '<div class="formula">rate = (L + 6 × base) / (L + P + 6), base = market L/(L+P)</div>' +
      '<p>L counts launched peers in the category, P counts records-no-token protocols with TVL. Held-out odds AUC is <b class="num">' + v.auc.toFixed(3) +
      '</b> (' + v.odds_seeds + ' splits; score = logit(rate) + 0.35·log1p(age years) + 0.25·(log10 TVL − 6)). That is a weak signal: launch rates are shown as context and farm input, never used to rank.</p></section>' +
      '<section class="card wide"><h2>Held-out validation</h2>' +
      '<table class="valtable"><thead><tr><th scope="col">Model</th><th scope="col">Spearman</th><th scope="col">Top-10 overlap</th><th scope="col">NDCG@10</th><th scope="col">Mean |log error|</th></tr></thead><tbody>' +
      metricRow('A — shipped multiples', v.a) + metricRow('B — size curve', v.b) + metricRow('TVL only', v.c) +
      '</tbody></table>' +
      '<p class="note">' + v.splits + ' seeded 50/50 splits of the ' + v.peers + ' launched peers; A and B refit on train halves only, metrics on held-out halves. ' +
      'Reading: the three rank similarly (Spearman ' + v.a.spearman.toFixed(2) + '–' + v.c.spearman.toFixed(2) + '; TVL alone is a hair ahead), A earns the best NDCG@10 (' + v.a.ndcg.toFixed(3) +
      '), and the multiples cut TVL-only’s typical mispricing from ×' + Math.exp(v.c.logerr).toFixed(1) + ' to ×' + Math.exp(v.a.logerr).toFixed(1) +
      '. B calibrates slightly better (×' + Math.exp(v.b.logerr).toFixed(1) + ') but ranks no better. The board therefore ranks with A — category-aware values with bootstrap ranges — and shows B as the check.</p></section>' +
      '<section class="card"><h2>Coverage accounting</h2>' +
      '<table><thead><tr><th scope="col">Bucket</th><th scope="col">Count</th><th scope="col">Reason</th></tr></thead><tbody>' + coverageRows + '</tbody></table>' +
      '<p class="note">Counts sum to ' + D.total + '. The watchlist is the house floor: TVL at or above $' + (D.floor_usd / 1e6) + 'M, records no token, and not a wrapped, staked, bridged, versioned or exchange product. ' +
      'The board covers all ' + D.watchlist_size + ' watchlist protocols and ranks ' + (D.board_size - D.watchlist_size) + ' more below the floor — the early rows the radar exists to find.</p></section>' +
      '<section class="card"><h2>Farm economics assumptions</h2>' +
      '<div class="formula">EV = launch_rate × implied × 5% × √(deposit / TVL); net $/h = (EV − C) / H</div>' +
      '<p>Assumes a 5% airdrop pool at launch and sqrt-scaled farmer share (points-style diminishing returns). Deposit tiers by TVL: $250 / $150 / $100 / $50. ' +
      'Cost C sums step gas over a 90-day holding period; the deposit principal is recoverable and excluded. Active time H counts 4 weekly and 3 monthly sessions. ' +
      'Verdicts: FARM at net ≥ $10/h, MAYBE at ≥ $1/h, else SKIP. Gas estimates per transaction:</p>' +
      '<div class="gastable">' + gasRows + '</div>' +
      '<h2 style="margin-top:14px">Limitations</h2><ul>' +
      '<li>Frozen snapshot (' + esc(D.as_of) + '): TVL, growth and token records do not move after the fetch.</li>' +
      '<li>Only ' + D.peer_count + ' launched peers price every multiple; thin categories are flagged “thin evidence” and shrunk, not hidden.</li>' +
      '<li>“Records no token” is DefiLlama’s record, not proof that no token exists.</li>' +
      '<li>Implied value is the radar’s claim about what a launch would be worth if the record held — not a prediction that a token will issue, and farm EV inherits every assumption above.</li></ul></section>' +
      '</div>' +
      '<div class="footer"><span>Self-check: ranks 1..' + D.board_size + ', values non-rising, watchlist ' + esc(D.self_check.watchlist_covered) + ', farm steps valid, coverage sums to ' + D.total + '.</span><a href="#board">Back to the board →</a></div></div>';
  }

  // ---------------------------------------------------------- routing
  function route() {
    var hash = window.location.hash || '#board';
    if (hash.indexOf('#detail/') === 0) {
      renderDetail(decodeURIComponent(hash.slice('#detail/'.length)));
    } else if (hash === '#method') {
      renderMethod();
    } else {
      renderBoard();
    }
    app.setAttribute('aria-busy', 'false');
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  route();
})();
