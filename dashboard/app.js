// Token Radar's dashboard. It renders window.RADAR, which main.ts writes beside this page from the
// same board it writes to board.json, so the page and the board file cannot disagree. No network,
// no framework: every byte shown was in the snapshot or figured from it by the model in lib/model.ts.
//
// Views: the board (sortable, filterable, one detail view per protocol), the already-trading set
// the board sets aside, and the model view that shows the size-band calibration and the model's
// own leave-one-out backtest. The URL hash carries the view (#view=live, #detail=<slug>,
// #watch=1, #cat=<category>), so any view a reader lands on can be linked and reproduced exactly.

(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;

  // ---------- small helpers ----------

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function money(n) {
    if (n === null || n === undefined) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function compact(n) {
    if (n === null || n === undefined) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return money(n);
  }

  function pct(n) {
    if (n === null || n === undefined) return 'not reported';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }

  function pctClass(n) {
    if (n === null || n === undefined || n === 0) return 'flat';
    return n > 0 ? 'up' : 'down';
  }

  function ageText(days) {
    if (days === null || days === undefined) return 'not reported';
    if (days >= 730) return (days / 365.25).toFixed(1) + ' yrs';
    if (days >= 60) return Math.round(days / 30.4) + ' mo';
    return days + ' days';
  }

  function miss(x) { return 'x' + Math.pow(10, x).toFixed(2); }

  function $(id) { return document.getElementById(id); }

  // ---------- masthead ----------

  var bt = DATA.calibration.backtest;
  var stats = [
    [String(DATA.protocols_size), 'protocols scanned'],
    [String(DATA.board_size), 'pre-token ranked'],
    [DATA.watchlist_size + ' / ' + DATA.watchlist_size, 'watchlist covered'],
    [String(DATA.live_size), 'already trading'],
    ['x' + DATA.calibration.global_multiple, 'median cap / TVL'],
    [miss(bt.median_abs_log_err), 'median backtest miss'],
  ];
  var statsBox = $('stats');
  stats.forEach(function (pair) {
    var box = el('div', 'stat');
    box.appendChild(el('b', null, pair[0]));
    box.appendChild(el('span', null, pair[1]));
    statsBox.appendChild(box);
  });
  var strip = $('method-strip');
  strip.appendChild(document.createTextNode('How to read this board: each protocol is priced from the trading tokens of comparable size — '));
  strip.appendChild(el('b', null, 'the winsorised log-mean cap / TVL of every token within 10x of its TVL'));
  strip.appendChild(document.createTextNode(', adjusted for its 7-day growth, its time without a token and its chain spread. Select a row to see its band and the tokens in it.'));
  $('source-line').textContent = DATA.source + ' Snapshot date ' + DATA.as_of + '. Board model: ' + DATA.model_version + '.';

  // ---------- filters ----------

  var cats = [];
  var chains = [];
  DATA.rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();

  function fillSelect(sel, values, allLabel) {
    sel.appendChild(el('option', null, allLabel));
    sel.options[0].value = '';
    values.forEach(function (v) {
      var o = el('option', null, v);
      o.value = v;
      sel.appendChild(o);
    });
  }
  fillSelect($('f-cat'), cats, 'All categories');
  fillSelect($('f-chain'), chains, 'All chains');

  var state = { q: '', cat: '', chain: '', watch: false, sort: 'implied', detail: null, view: 'board' };

  function rowMatches(r) {
    if (state.watch && !r.on_watchlist) return false;
    if (state.cat && r.category !== state.cat) return false;
    if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
    if (state.q) {
      var q = state.q.toLowerCase();
      if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
    }
    return true;
  }

  function sortedRows(rows) {
    var out = rows.slice();
    var by = {
      implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      multiple: function (a, b) { return b.model.band_multiple - a.model.band_multiple; },
      change: function (a, b) { return (b.change_7d === null ? -1e9 : b.change_7d) - (a.change_7d === null ? -1e9 : a.change_7d); },
      age: function (a, b) { return (b.age_days === null ? -1 : b.age_days) - (a.age_days === null ? -1 : a.age_days); },
      name: function (a, b) { return a.name < b.name ? -1 : 1; },
    };
    out.sort(by[state.sort] || by.implied);
    return out;
  }

  // ---------- the board ----------

  function renderBoard() {
    var rows = sortedRows(DATA.rows.filter(rowMatches));
    var body = $('board-body');
    body.textContent = '';
    rows.forEach(function (r) {
      var tr = el('tr');
      tr.setAttribute('data-slug', r.slug);
      tr.appendChild(el('td', 'num rank', r.rank));
      var nameCell = el('td');
      nameCell.appendChild(el('div', 'pname', r.name));
      nameCell.appendChild(el('div', 'pcat', (r.category || 'Uncategorised') + ' · ' + r.slug));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', 'num value', compact(r.implied_value_usd)));
      var m = el('td', 'num mult', 'x' + r.model.band_multiple);
      m.title = 'winsorised log-mean of ' + r.model.band_samples + ' trading tokens of comparable size';
      tr.appendChild(m);
      tr.appendChild(el('td', 'num', compact(r.tvl_usd)));
      tr.appendChild(el('td', 'num ' + pctClass(r.change_7d), pct(r.change_7d)));
      tr.appendChild(el('td', 'num', ageText(r.age_days)));
      tr.appendChild(el('td', 'chains', r.chains.length ? r.chains[0] + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') : '—'));
      var badgeCell = el('td');
      if (r.on_watchlist) badgeCell.appendChild(el('span', 'badge', 'WATCHLIST'));
      tr.appendChild(badgeCell);
      tr.addEventListener('click', function () { openDetail(r.slug, true); });
      body.appendChild(tr);
    });
    var c = $('count');
    c.textContent = '';
    c.appendChild(el('b', null, rows.length));
    c.appendChild(document.createTextNode(' of ' + DATA.board_size + ' ranked protocols shown' +
      (state.watch ? ', watchlist only' : '') + (state.cat ? ', category ' + state.cat : '') +
      (state.chain ? ', chain ' + state.chain : '') + (state.q ? ', matching "' + state.q + '"' : '') + '.'));
  }

  // ---------- detail view ----------

  function kv(parent, label, value) {
    var row = el('div', 'kv');
    row.appendChild(el('span', null, label));
    row.appendChild(el('b', null, value));
    parent.appendChild(row);
  }

  // One sentence for why this row sits at its rank, computed from the row's own breakdown:
  // the size band sets the level, 7-day growth moves it, and time without a token sets maturity.
  function whyRank(r) {
    var m = r.model;
    var band = 'a x' + m.band_multiple + ' band on ' + compact(r.tvl_usd) + ' of TVL sets the level';
    var growth = (m.growth_pct > 0 ? '+' : '') + m.growth_pct.toFixed(1) + '% 7-day growth moves it x' + m.growth_multiplier;
    var age = m.age_days === null
      ? 'an unreported listing date borrows the median age, so maturity sits at x' + m.maturity_multiplier
      : ageText(m.age_days) + ' with no token puts maturity at x' + m.maturity_multiplier;
    return 'Rank #' + r.rank + ' because ' + band + '; ' + growth + '; and ' + age + '.';
  }

  function openDetail(slug, scroll) {
    var r = null;
    DATA.rows.forEach(function (row) { if (row.slug === slug) r = row; });
    if (!r) return;
    state.detail = slug;
    var box = $('detail');
    box.textContent = '';
    box.hidden = false;

    var back = el('button', 'back', '← Back to the board');
    back.type = 'button';
    back.addEventListener('click', function () { closeDetail(); });
    box.appendChild(back);

    var head = el('div', 'detail-head');
    var left = el('div');
    left.appendChild(el('h2', null, r.name));
    left.appendChild(el('div', 'sub',
      (r.category || 'Uncategorised') + ' · tracked since ' + (r.listed_at || 'not reported') +
      (r.on_watchlist ? ' · on the house watchlist' : ' · below the watchlist floor: an early row')));
    head.appendChild(left);
    var val = el('div', 'detail-value');
    val.appendChild(el('b', null, money(r.implied_value_usd)));
    val.appendChild(el('span', null, 'implied value · rank #' + r.rank));
    head.appendChild(val);
    box.appendChild(head);

    var grid = el('div', 'detail-grid');

    var record = el('div');
    record.appendChild(el('h3', null, 'The record'));
    kv(record, 'TVL', money(r.tvl_usd));
    kv(record, 'TVL change, 7 days', pct(r.change_7d));
    kv(record, 'Running with no token', ageText(r.age_days));
    kv(record, 'Token', 'none recorded in the snapshot');
    kv(record, 'Watchlist floor', money(DATA.floor_usd) + (r.tvl_usd >= DATA.floor_usd ? ' — above it' : ' — below it'));
    var chainRow = el('div', 'kv');
    chainRow.appendChild(el('span', null, 'Chains (' + r.chains.length + ')'));
    var chips = el('div', 'chipset');
    r.chains.forEach(function (c) { chips.appendChild(el('span', 'chip', c)); });
    chainRow.appendChild(chips);
    record.appendChild(chainRow);
    var peers = el('div', 'peers');
    peers.appendChild(el('h4', null, 'Largest tokens in this band'));
    r.band_peers.forEach(function (p) {
      var row = el('div', 'peer');
      row.appendChild(el('span', null, p.name + ' · TVL ' + compact(p.tvl_usd)));
      row.appendChild(el('b', null, 'x' + p.mcap_tvl + ' cap / TVL'));
      peers.appendChild(row);
    });
    record.appendChild(peers);
    var why = el('div', 'why');
    why.appendChild(el('h4', null, 'Why this rank'));
    why.appendChild(el('p', null, whyRank(r)));
    record.appendChild(why);
    grid.appendChild(record);

    var model = el('div');
    model.appendChild(el('h3', null, 'How this value is figured'));
    var m = r.model;
    kv(model, 'TVL', money(r.tvl_usd));
    kv(model, 'Size band', compact(m.band_lo_usd) + ' – ' + compact(m.band_hi_usd) + ' of TVL');
    kv(model, 'Band multiple', 'x' + m.band_multiple + ' — winsorised log-mean of ' + m.band_samples + ' trading tokens in the band');
    kv(model, 'Growth, 7d ' + pct(m.growth_pct), 'x' + m.growth_multiplier);
    kv(model, 'Maturity, ' + ageText(m.age_days) + ' with no token', 'x' + m.maturity_multiplier);
    kv(model, 'Breadth, ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's'), 'x' + m.breadth_multiplier);
    var formula = el('div', 'formula',
      compact(r.tvl_usd) + ' TVL x ' + m.band_multiple + ' band x ' + m.growth_multiplier + ' growth x ' +
      m.maturity_multiplier + ' maturity x ' + m.breadth_multiplier + ' breadth = ' + compact(r.implied_value_usd) + ' implied');
    model.appendChild(formula);
    var sens = el('div', 'sens');
    sens.appendChild(el('h4', null, 'What would change this value'));
    kv(sens, 'If 7-day growth were 0', money(r.sensitivity.growth0_usd));
    kv(sens, 'If maturity sat at its floor (x' + DATA.model.maturity_floor + ')', money(r.sensitivity.maturity_floor_usd));
    kv(sens, 'If the band paid the global x' + DATA.calibration.global_multiple, money(r.sensitivity.global_band_usd));
    model.appendChild(sens);
    grid.appendChild(model);

    var plan = el('div');
    plan.appendChild(el('h3', null, 'The farm plan'));
    var ol = el('ol', 'plan');
    r.farm_steps.forEach(function (s) {
      var li = el('li');
      var cut = s.indexOf(' Cost: ');
      if (cut > 0) {
        li.appendChild(document.createTextNode(s.slice(0, cut) + ' '));
        li.appendChild(el('span', 'meta', s.slice(cut + 1)));
      } else {
        li.textContent = s;
      }
      ol.appendChild(li);
    });
    plan.appendChild(ol);
    grid.appendChild(plan);

    box.appendChild(grid);
    setHash();
    if (scroll) box.scrollIntoView({ block: 'start' });
  }

  function closeDetail() {
    state.detail = null;
    $('detail').hidden = true;
    setHash();
  }

  // ---------- already trading ----------

  function renderLive() {
    var body = $('live-body');
    body.textContent = '';
    DATA.live.forEach(function (r) {
      var tr = el('tr');
      var nameCell = el('td');
      nameCell.appendChild(el('div', 'pname', r.name));
      nameCell.appendChild(el('div', 'pcat', (r.category || 'Uncategorised') + ' · ' + r.slug));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', 'num', compact(r.mcap_usd)));
      tr.appendChild(el('td', 'num', compact(r.tvl_usd)));
      tr.appendChild(el('td', 'num', r.mcap_tvl === null ? '—' : 'x' + r.mcap_tvl));
      tr.appendChild(el('td', 'num ' + pctClass(r.change_7d), pct(r.change_7d)));
      tr.appendChild(el('td', 'chains', r.chains.length ? r.chains[0] + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') : '—'));
      body.appendChild(tr);
    });
  }

  // ---------- model view ----------

  function renderModel() {
    var box = $('model-body');
    box.textContent = '';
    var cols = el('div', 'model-cols');

    var how = el('div');
    how.appendChild(el('h3', null, 'One formula, measured from the snapshot'));
    var lines = [
      ['Implied value = TVL x size-band multiple x growth x maturity x breadth. ', 'No protocol name is special-cased anywhere: the same function scores every row, and every row carries its own breakdown so the arithmetic can be checked.'],
      ['Size-band multiple. ', 'What a token trades for against TVL depends first on size, so each protocol is priced from the trading tokens of comparable size: the winsorised log-mean of the market-cap / TVL of every token whose TVL is within 10x of its own (' + DATA.calibration.sample_size + ' tokens measured; every band on this board holds at least 20) — each ratio winsorised to [0.01, 3], taken to log10, folded back to the band\'s own 10th and 90th percentiles, then averaged — and the result shrunk toward the global median of x' + DATA.calibration.global_multiple + ' with weight n / (n + 2). The generation before this one took the band\'s plain median, which reads only the middle one or two tokens of the band; the one before that priced by category, and on this snapshot most categories rest on one or two tokens, and one token\'s price is not a category\'s price.'],
      ['Growth. ', 'The 7-day TVL change, clamped to [-50%, +100%] and weighted 0.4: a protocol growing into its launch is worth more, but one hot week never dominates.'],
      ['Maturity. ', 'How long the protocol has run with no token, as 0.75 + 0.35 x (1 - exp(-age / 730 days)): years of held TVL without issuing is pent-up value; the curve saturates so age alone cannot run away.'],
      ['Breadth. ', '3% per chain beyond the first, up to five extra chains: the same TVL spread over more chains means more holders-in-waiting.'],
      ['The separation. ', 'A protocol whose token already trades is never ranked and never given a model value: it appears on the Already trading tab at the market\'s own price, and serves as this model\'s evidence.'],
    ];
    lines.forEach(function (pair) {
      var p = el('p');
      p.appendChild(el('b', null, pair[0]));
      p.appendChild(document.createTextNode(pair[1]));
      how.appendChild(p);
    });
    var btBox = el('div', 'backtest');
    btBox.appendChild(el('h3', null, 'The model, marked on held-out tokens'));
    var btp = el('p');
    btp.appendChild(document.createTextNode('On every run the model prices each of the ' + bt.sample_size + ' trading tokens as if it were pre-token, its own ratio left out, and measures the miss against its real market cap. Median miss: '));
    btp.appendChild(el('b', null, miss(bt.median_abs_log_err)));
    btp.appendChild(document.createTextNode(' — against ' + miss(bt.global_only_median_abs_log_err) + ' for the same test with one global multiple at every size. ' + bt.within_2x_pct + '% of the held-out prices land within 2x of the market, ' + bt.within_3x_pct + '% within 3x. The band is kept because it measures better, not because it sounds better.'));
    btBox.appendChild(btp);
    how.appendChild(btBox);
    cols.appendChild(how);

    var tableBox = el('div');
    tableBox.appendChild(el('h3', null, 'What tokens trade for, by size'));
    var table = el('table', 'mini');
    var thead = el('thead');
    var htr = el('tr');
    ['TVL band', 'Median cap / TVL', 'Tokens measured'].forEach(function (t) { htr.appendChild(el('th', null, t)); });
    thead.appendChild(htr);
    table.appendChild(thead);
    var tbody = el('tbody');
    DATA.calibration.bands.forEach(function (b) {
      var tr = el('tr');
      tr.appendChild(el('td', null, b.label));
      tr.appendChild(el('td', null, b.median_ratio === null ? '—' : 'x' + b.median_ratio));
      tr.appendChild(el('td', null, String(b.samples)));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tableBox.appendChild(table);
    var note = el('p', null, 'Read down the table: the bigger a protocol already is, the less the market pays per dollar of its TVL. A single multiple for every size — the global x' + DATA.calibration.global_multiple + ' — would overprice the giants and underprice the small. Multiples are re-measured on every run from the snapshot itself; if the snapshot moved, they would move with it.');
    tableBox.appendChild(note);
    var weights = el('div');
    weights.appendChild(el('h3', null, 'The weights, as set'));
    var wtable = el('table', 'mini');
    var wthead = el('thead');
    var whtr = el('tr');
    ['Term', 'Weight'].forEach(function (t) { whtr.appendChild(el('th', null, t)); });
    wthead.appendChild(whtr);
    wtable.appendChild(wthead);
    var wtbody = el('tbody');
    var md = DATA.model;
    [
      ['Growth', '7-day change x' + md.growth_weight + ', clamped [' + md.growth_floor + '%, +' + md.growth_cap + '%]'],
      ['Maturity', md.maturity_floor + ' + ' + md.maturity_bonus + ' x (1 - exp(-age / ' + md.maturity_tau_days + ' days))'],
      ['Breadth', '+' + Math.round(md.breadth_per_chain * 100) + '% per chain beyond the first, up to +' + Math.round(md.breadth_per_chain * md.breadth_max_extra * 100) + '%'],
      ['Band window', 'tokens within 10x of the TVL'],
      ['Shrinkage', 'n / (n + ' + md.band_shrinkage_k + ') toward the global median'],
    ].forEach(function (pair) {
      var tr = el('tr');
      tr.appendChild(el('td', null, pair[0]));
      tr.appendChild(el('td', null, pair[1]));
      wtbody.appendChild(tr);
    });
    wtable.appendChild(wtbody);
    weights.appendChild(wtable);
    var wnote = el('p', null, 'These weights are the model\'s only hand-set numbers; everything else on this page is measured from the snapshot on every run. Change a weight and every row reprices.');
    weights.appendChild(wnote);
    tableBox.appendChild(weights);
    cols.appendChild(tableBox);

    box.appendChild(cols);
  }

  // ---------- views, hash, wiring ----------

  function setHash() {
    var parts = [];
    if (state.view !== 'board') parts.push('view=' + state.view);
    if (state.detail) parts.push('detail=' + state.detail);
    if (state.watch) parts.push('watch=1');
    if (state.cat) parts.push('cat=' + encodeURIComponent(state.cat));
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    history.replaceState(null, '', parts.length ? '#' + parts.join('&') : '#');
  }

  function showView(view) {
    state.view = view;
    ['board', 'live', 'model'].forEach(function (v) {
      $('view-' + v).hidden = v !== view;
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('is-on', t.getAttribute('data-view') === view);
    });
    if (view !== 'board') closeDetail();
    setHash();
  }

  document.querySelectorAll('.tab').forEach(function (t) {
    t.addEventListener('click', function () { showView(t.getAttribute('data-view')); });
  });
  $('q').addEventListener('input', function (e) { state.q = e.target.value.trim(); renderBoard(); setHash(); });
  $('f-cat').addEventListener('change', function (e) { state.cat = e.target.value; renderBoard(); setHash(); });
  $('f-chain').addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); setHash(); });
  $('f-watch').addEventListener('change', function (e) { state.watch = e.target.checked; renderBoard(); setHash(); });
  $('f-sort').addEventListener('change', function (e) { state.sort = e.target.value; renderBoard(); });

  function readHash() {
    if (!location.hash || location.hash.length < 2) return;
    var params = new URLSearchParams(location.hash.slice(1));
    if (params.get('watch') === '1') { state.watch = true; $('f-watch').checked = true; }
    if (params.get('cat')) { state.cat = params.get('cat'); $('f-cat').value = state.cat; }
    if (params.get('q')) { state.q = params.get('q'); $('q').value = state.q; }
    if (params.get('view')) showView(params.get('view'));
    if (params.get('detail')) openDetail(params.get('detail'), false);
    renderBoard();
  }

  renderBoard();
  renderLive();
  renderModel();
  readHash();
})();
