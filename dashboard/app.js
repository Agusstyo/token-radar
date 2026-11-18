'use strict';
/* Launch Radar dashboard: renders window.RADAR_DATA (written by main.ts beside this page).
   No network, no framework: the board, its filters, a detail view per protocol, the method
   and the launched yardsticks, all from the one data file. */

const D = window.RADAR_DATA;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function money(n) {
  if (n === null || n === undefined) return '—';
  const a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
  return '$' + n;
}
function pct(n) {
  if (n === null || n === undefined) return '<span class="age">—</span>';
  const cls = n > 0 ? 'pos' : n < 0 ? 'neg' : '';
  return `<span class="${cls}">${n > 0 ? '+' : ''}${n.toFixed(1)}%</span>`;
}
function ageText(days) {
  if (days === null || days === undefined) return '—';
  if (days < 90) return days + 'd';
  if (days < 730) return Math.round(days / 30.4) + ' mo';
  return (days / 365.25).toFixed(1) + ' yrs';
}
function badges(r) {
  const out = [];
  if (r.watchlist) out.push('<span class="badge wl">Watchlist</span>');
  if (r.change_7d !== null && r.change_7d >= 10) out.push('<span class="badge hot">Fast-growing</span>');
  if (r.chains.length >= 4) out.push(`<span class="badge multi">${r.chains.length} chains</span>`);
  if (r.age_days !== null && r.age_days >= 730) out.push('<span class="badge vet">2+ yrs, no token</span>');
  return out.join('');
}

/* ---------- masthead + footer ---------- */
$('mast-stats').innerHTML = [
  [D.scanned, 'protocols scanned'],
  [D.board_size, 'pre-token, ranked'],
  [`${D.watchlist_size}/${D.watchlist_size}`, 'watchlist covered'],
  ['×' + D.global_multiple.toFixed(2), 'market cap / TVL'],
  [D.as_of, 'snapshot date'],
].map(([b, s]) => `<div class="stat"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
$('foot-note').textContent =
  `Data: ${D.source}. Model ${D.model_version}: implied value is this board's own claim about a launch that has not happened; ` +
  `a protocol here records no token on DefiLlama's record, which is not proof it has none. Nothing here is financial advice.`;

/* ---------- method ---------- */
$('method-body').innerHTML = `
  <div><h3>1 · Start from the launched</h3><p>Every protocol whose token already trades carries a market cap and a TVL in the same snapshot. The ratio of the two is what the market pays for a dollar of TVL in that line of business — about ×${D.global_multiple.toFixed(2)} across the whole market, far less for lending, far more for trading venues.</p></div>
  <div><h3>2 · Shrink thin evidence</h3><p>Each category's multiple is the median of its launched peers' ratios, in log space so one outlier cannot drag it. A category with few peers is shrunk toward its family — vaults and curators, lending and credit, trading venues — and then toward the market, weighted by how much evidence each level holds. Every row states its multiple's confidence, so a price built on one peer reads as one.</p></div>
  <div><h3>3 · Adjust for the protocol itself</h3><p>Three factors from the protocol's own record: momentum from its 7-day TVL change, saturating so one wild week cannot dominate; maturity, rising from ×0.82 to ×1.15 over four years run with no token; and breadth, +4% per extra chain it is live on, capped at five.</p></div>
  <div><h3>4 · Rank everything rankable</h3><p>The board ranks every pre-token protocol in the snapshot that is not a wrapped, staked, bridged or versioned product of something else — ${D.board_size} of them. The house watchlist of ${D.watchlist_size} is the floor, not the ceiling: the other ${D.board_size - D.watchlist_size} rows are the early finds below it.</p></div>
  <div class="formula"><code>implied value = TVL × category multiple × momentum × maturity × breadth</code><p>Rounded to whole dollars and capped at 2.5× TVL, a level no sane launch clears against its own peers. Open any protocol to see its own arithmetic, its launched peers, and its farm plan.</p></div>`;

/* ---------- board ---------- */
const rows = D.rows;
const catSel = $('f-cat');
const chainSel = $('f-chain');
catSel.innerHTML = '<option value="">All categories</option>' + [...new Set(rows.map((r) => r.category).filter(Boolean))].sort().map((c) => `<option>${esc(c)}</option>`).join('');
chainSel.innerHTML = '<option value="">All chains</option>' + [...new Set(rows.flatMap((r) => r.chains))].sort().map((c) => `<option>${esc(c)}</option>`).join('');

function currentRows() {
  const q = $('q').value.trim().toLowerCase();
  const cat = catSel.value;
  const chain = chainSel.value;
  const watchOnly = $('f-watch').checked;
  const growOnly = $('f-grow').checked;
  let out = rows.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || (r.category || '').toLowerCase().includes(q) || r.slug.includes(q) || r.chains.some((c) => c.toLowerCase().includes(q))) &&
    (!cat || r.category === cat) &&
    (!chain || r.chains.includes(chain)) &&
    (!watchOnly || r.watchlist) &&
    (!growOnly || (r.change_7d !== null && r.change_7d > 0)));
  const sort = $('f-sort').value;
  const by = {
    rank: (a, b) => a.rank - b.rank,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    change: (a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity),
    age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1),
    multiple: (a, b) => b.multiple - a.multiple || a.rank - b.rank,
  }[sort];
  return out.sort(by);
}

function renderBoard() {
  const out = currentRows();
  $('board-note').innerHTML =
    `Showing <b>${out.length}</b> of ${D.board_size} ranked protocols. Rank is the model's claim: the protocol whose launch would be worth most, first. Select any row for its arithmetic and farm plan.`;
  $('board-empty').hidden = out.length > 0;
  $('board-body').innerHTML = out.map((r) => `
    <tr data-slug="${esc(r.slug)}" class="${r.rank <= 10 ? 'top' : ''}">
      <td class="num rank">${r.rank}</td>
      <td><span class="pname">${esc(r.name)}</span><br><span class="pslug">${esc(r.slug)}</span></td>
      <td>${esc(r.category ?? '—')}</td>
      <td class="chains">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>
      <td class="num">${money(r.tvl_usd)}</td>
      <td class="num">${pct(r.change_7d)}</td>
      <td class="num age">${ageText(r.age_days)}</td>
      <td class="num">×${r.multiple.toFixed(2)}</td>
      <td class="num implied">${money(r.implied_value_usd)}</td>
      <td>${badges(r)}</td>
    </tr>`).join('');
  for (const tr of document.querySelectorAll('#board-body tr')) {
    tr.addEventListener('click', () => showDetail(tr.dataset.slug));
  }
}
for (const id of ['q', 'f-cat', 'f-chain', 'f-sort', 'f-watch', 'f-grow']) {
  $(id).addEventListener('input', renderBoard);
  $(id).addEventListener('change', renderBoard);
}

/* ---------- live yardsticks ---------- */
$('live-body').innerHTML = D.live.map((p) => `
  <tr><td><span class="pname">${esc(p.name)}</span> <span class="pslug">${esc(p.symbol ?? '')}</span></td>
  <td>${esc(p.category ?? '—')}</td><td class="num">${money(p.tvl_usd)}</td>
  <td class="num">${money(p.mcap_usd)}</td><td class="num">×${p.ratio.toFixed(2)}</td></tr>`).join('');

/* ---------- detail ---------- */
function showDetail(slug) {
  const r = rows.find((x) => x.slug === slug);
  if (!r) return;
  history.replaceState(null, '', '#p=' + slug);
  const peers = (D.peers[r.category] || []);
  const mult = (label, v) => `<div class="kv"><span>${label}</span><b>×${v.toFixed(3)}</b></div>`;
  $('detail-body').innerHTML = `
    <div class="detail-head">
      <div>
        <h2>${esc(r.name)} ${r.watchlist ? '<span class="badge wl">Watchlist</span>' : ''}</h2>
        <p class="detail-sub">Rank #${r.rank} of ${D.board_size} · ${esc(r.category ?? 'Uncategorised')} · ${esc(r.chains.join(', ') || 'no chains recorded')} · records no token</p>
      </div>
      <div class="detail-value"><span>Implied launch value</span><b>${money(r.implied_value_usd)}</b></div>
    </div>
    <div class="detail-grid">
      <div class="card">
        <h3>How the radar prices it</h3>
        <div class="kv"><span>Total value locked</span><b>${money(r.tvl_usd)}</b></div>
        <div class="kv"><span>Category multiple (${esc(r.basis)}, ${r.peers} launched peer${r.peers === 1 ? '' : 's'})</span><b>×${r.multiple.toFixed(3)}</b></div>
        <div class="kv"><span>Multiple confidence</span><b>${r.confidence}${r.confidence === 'low' ? ' — mostly family + market' : r.confidence === 'medium' ? ' — category + family' : ' — its category speaks'}</b></div>
        ${mult('Momentum (7-day TVL)', r.momentum_multiplier)}
        ${mult('Maturity (time with no token)', r.maturity_multiplier)}
        ${mult('Breadth (chains live)', r.breadth_multiplier)}
        <div class="arith">${money(r.tvl_usd)} × ${r.multiple.toFixed(3)} × ${r.momentum_multiplier.toFixed(3)} × ${r.maturity_multiplier.toFixed(3)} × ${r.breadth_multiplier.toFixed(3)} = <b>$${r.implied_value_usd.toLocaleString('en-US')}</b></div>
      </div>
      <div class="card">
        <h3>Its record in the snapshot</h3>
        <div class="kv"><span>TVL change, 7 days</span><b>${r.change_7d === null ? 'not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%'}</b></div>
        <div class="kv"><span>Tracked since</span><b>${esc(r.listed_at ?? 'not reported')}</b></div>
        <div class="kv"><span>Time with no token</span><b>${r.age_days === null ? 'unknown' : ageText(r.age_days) + ' (' + r.age_days + ' days)'}</b></div>
        <div class="kv"><span>Chains</span><b>${r.chains.length}</b></div>
        <div class="kv"><span>On the house watchlist</span><b>${r.watchlist ? 'yes, above the floor' : 'no — an early find'}</b></div>
        <div class="kv"><span>Token</span><b>none recorded</b></div>
      </div>
      <div class="card">
        <h3>Launched peers in ${esc(r.category ?? 'its category')}</h3>
        ${peers.length ? `<table><thead><tr><th>Protocol</th><th class="num">Cap</th><th class="num">Cap / TVL</th></tr></thead><tbody>
          ${peers.map((p) => `<tr><td>${esc(p.name)} <span class="pslug">${esc(p.symbol ?? '')}</span></td><td class="num">${money(p.mcap_usd)}</td><td class="num">×${p.ratio.toFixed(2)}</td></tr>`).join('')}
          </tbody></table>
          <p class="peers-note">The multiple is the median of every launched peer's ratio in the category, shrunk toward its family and the market by the evidence at each level; the table shows the largest peers.${peers.length <= 2 ? ' This category has very few launched peers, so its multiple leans on the family and the market — the confidence line above says how much.' : ''}</p>`
        : '<p class="peers-note">No launched peer in this exact category carries a market cap in the snapshot, so its multiple comes from its family and the market as a whole.</p>'}
      </div>
    </div>
    <div class="card" style="margin-top:16px">
      <h3>The farm plan — what to do about ${esc(r.name)}</h3>
      <ol class="plan">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    </div>`;
  $('view-board').hidden = true;
  $('view-detail').hidden = false;
  window.scrollTo(0, 0);
}
function showBoard() {
  history.replaceState(null, '', '#board');
  $('view-detail').hidden = true;
  $('view-board').hidden = false;
}
$('back-link').addEventListener('click', (e) => { e.preventDefault(); showBoard(); });

/* ---------- first paint, honouring the hash (the screenshots are taken this way) ---------- */
renderBoard();
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('p')) {
  showDetail(hash.get('p'));
} else if (hash.has('watchlist')) {
  $('f-watch').checked = true;
  renderBoard();
} else if (hash.get('cat')) {
  catSel.value = hash.get('cat');
  renderBoard();
}
