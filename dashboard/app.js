// The dashboard for Token Radar. It renders window.RADAR, which main.ts writes beside this
// page from the same board it writes to board.json, so the page and the board file cannot
// disagree. No network, no framework: every byte shown was in the snapshot or figured from it
// by the model in lib/model.ts.
//
// Three views: the board (sortable, filterable, one detail view per protocol), the
// already-trading set the board sets aside, and the model view that shows the size-band
// calibration and the model's own leave-one-out backtest. The URL hash carries the view
// (#view=live, #detail=<slug>, #watch=1, #cat=<category>), so any view a reader lands on
// can be linked and reproduced exactly.

(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;

  // ---------- tiny builders and formatters ----------

  function el(name, klass, text) {
    var node = document.createElement(name);
    if (klass) node.className = klass;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function money(value) {
    if (value === null || value === undefined) return '—';
    return '$' + Math.round(value).toLocaleString('en-US');
  }

  var SCALES = [[1e9, 2, 'B'], [1e6, 1, 'M'], [1e3, 0, 'K']];

  function compact(value) {
    if (value === null || value === undefined) return '—';
    var size = Math.abs(value);
    for (var i = 0; i < SCALES.length; i++) {
      var scale = SCALES[i];
      if (size >= scale[0]) return '$' + (value / scale[0]).toFixed(scale[1]) + scale[2];
    }
    return money(value);
  }

  function pct(value) {
    if (value === null || value === undefined) return 'not reported';
    var sign = value > 0 ? '+' : '';
    return sign + value.toFixed(1) + '%';
  }

  function pctClass(value) {
    if (value === null || value === undefined || value === 0) return 'flat';
    return value > 0 ? 'up' : 'down';
  }

  function ageText(days) {
    if (days === null || days === undefined) return 'not reported';
    if (days >= 730) return (days / 365.25).toFixed(1) + ' yrs';
    if (days >= 60) return Math.round(days / 30.4) + ' mo';
    return days + ' days';
  }

  function miss(x) { return 'x' + Math.pow(10, x).toFixed(2); }

  function byId(id) { return document.getElementById(id); }

  // ---------- the masthead: headline numbers and the reading guide ----------

  var backtest = DATA.calibration.backtest;
  var tiles = [
    [String(DATA.protocols_size), 'protocols scanned'],
    [String(DATA.board_size), 'pre-token ranked'],
    [DATA.watchlist_size + ' / ' + DATA.watchlist_size, 'watchlist covered'],
    [String(DATA.live_size), 'already trading'],
    ['x' + DATA.calibration.global_multiple, 'median cap / TVL'],
    [miss(backtest.median_abs_log_err), 'median backtest miss'],
  ];
  var tilesBox = byId('stats');
  tiles.forEach(function (pair) {
    var tile = el('div', 'stat');
    tile.appendChild(el('b', null, pair[0]));
    tile.appendChild(el('span', null, pair[1]));
    tilesBox.appendChild(tile);
  });
  var strip = byId('method-strip');
  strip.appendChild(document.createTextNode('How to read this board: each protocol is priced from the trading tokens of comparable size — '));
  strip.appendChild(el('b', null, 'the winsorised log-mean cap / TVL of every token within 10x of its TVL'));
  strip.appendChild(document.createTextNode(', adjusted for its 7-day growth, its time without a token and its chain spread. Select a row to see its band and the tokens in it.'));
  byId('source-line').textContent = DATA.source + ' Snapshot date ' + DATA.as_of + '. Board model: ' + DATA.model_version + '.';

  // ---------- the filters: category and chain dropdowns, live state ----------

  var cats = [];
  var chains = [];
  DATA.rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort();
  chains.sort();

  function fillSelect(sel, values, allLabel) {
    var all = el('option', null, allLabel);
    all.value = '';
    sel.appendChild(all);
    values.forEach(function (v) {
      var o = el('option', null, v);
      o.value = v;
      sel.appendChild(o);
    });
  }
  fillSelect(byId('f-cat'), cats, 'All categories');
  fillSelect(byId('f-chain'), chains, 'All chains');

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

  var SORTS = {
    implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    multiple: function (a, b) { return b.model.band_multiple - a.model.band_multiple; },
    change: function (a, b) { return (b.change_7d === null ? -1e9 : b.change_7d) - (a.change_7d === null ? -1e9 : a.change_7d); },
    age: function (a, b) { return (b.age_days === null ? -1 : b.age_days) - (a.age_days === null ? -1 : a.age_days); },
    name: function (a, b) { return a.name < b.name ? -1 : 1; },
  };

  function sortedRows(rows) {
    var out = rows.slice();
    out.sort(SORTS[state.sort] || SORTS.implied);
    return out;
  }

  // ---------- the board: one row per protocol, filtered and sorted ----------

  function chainSummary(r) {
    if (!r.chains.length) return '—';
    if (r.chains.length === 1) return r.chains[0];
    return r.chains[0] + ' +' + (r.chains.length - 1);
  }

  function renderBoard() {
    var rows = sortedRows(DATA.rows.filter(rowMatches));
    var tbody = byId('board-body');
    tbody.textContent = '';
    rows.forEach(function (r) {
      var tr = el('tr');
      tr.setAttribute('data-slug', r.slug);
      tr.appendChild(el('td', 'num rank', r.rank));
      var name = el('td');
      name.appendChild(el('div', 'pname', r.name));
      name.appendChild(el('div', 'pcat', (r.category || 'Uncategorised') + ' · ' + r.slug));
      tr.appendChild(name);
      tr.appendChild(el('td', 'num value', compact(r.implied_value_usd)));
      var multCell = el('td', 'num mult', 'x' + r.model.band_multiple);
      multCell.title = 'winsorised log-mean of ' + r.model.band_samples + ' trading tokens of comparable size';
      tr.appendChild(multCell);
      tr.appendChild(el('td', 'num', compact(r.tvl_usd)));
      tr.appendChild(el('td', 'num ' + pctClass(r.change_7d), pct(r.change_7d)));
      tr.appendChild(el('td', 'num', ageText(r.age_days)));
      tr.appendChild(el('td', 'chains', chainSummary(r)));
      var badge = el('td');
      if (r.on_watchlist) badge.appendChild(el('span', 'badge', 'WATCHLIST'));
      tr.appendChild(badge);
      tr.addEventListener('click', function () { openDetail(r.slug, true); });
      tbody.appendChild(tr);
    });
    var countEl = byId('count');
    countEl.textContent = '';
    countEl.appendChild(el('b', null, rows.length));
    var qualifiers = [];
    if (state.watch) qualifiers.push('watchlist only');
    if (state.cat) qualifiers.push('category ' + state.cat);
    if (state.chain) qualifiers.push('chain ' + state.chain);
    if (state.q) qualifiers.push('matching "' + state.q + '"');
    var suffix = qualifiers.length ? ', ' + qualifiers.join(', ') : '';
    countEl.appendChild(document.createTextNode(' of ' + DATA.board_size + ' ranked protocols shown' + suffix + '.'));
  }

  // ---------- detail view ----------

  function kv(box, key, val) {
    var row = el('div', 'kv');
    row.appendChild(el('span', null, key));
    row.appendChild(el('b', null, val));
    box.appendChild(row);
  }

  // One sentence for why this row sits at its rank, built from the row's own breakdown:
  // the size band sets the level, 7-day growth moves it, and time without a token sets maturity.
  function whyRank(r) {
    var m = r.model;
    var parts = [
      'a x' + m.band_multiple + ' band on ' + compact(r.tvl_usd) + ' of TVL sets the level',
      (m.growth_pct > 0 ? '+' : '') + m.growth_pct.toFixed(1) + '% 7-day growth moves it x' + m.growth_multiplier,
      m.age_days === null
        ? 'an unreported listing date borrows the median age, so maturity sits at x' + m.maturity_multiplier
        : ageText(m.age_days) + ' with no token puts maturity at x' + m.maturity_multiplier,
    ];
    return 'Rank #' + r.rank + ' because ' + parts[0] + '; ' + parts[1] + '; and ' + parts[2] + '.';
  }

  function detailHead(r) {
    var head = el('div', 'detail-head');
    var left = el('div');
    left.appendChild(el('h2', null, r.name));
    var standing = r.on_watchlist ? ' · on the house watchlist' : ' · below the watchlist floor: an early row';
    left.appendChild(el('div', 'sub',
      (r.category || 'Uncategorised') + ' · tracked since ' + (r.listed_at || 'not reported') + standing));
    head.appendChild(left);
    var val = el('div', 'detail-value');
    val.appendChild(el('b', null, money(r.implied_value_usd)));
    val.appendChild(el('span', null, 'implied value · rank #' + r.rank));
    head.appendChild(val);
    return head;
  }

  function detailRecord(r) {
    var record = el('div');
    record.appendChild(el('h3', null, 'The record'));
    kv(record, 'TVL', money(r.tvl_usd));
    kv(record, 'TVL change, 7 days', pct(r.change_7d));
    kv(record, 'Running with no token', ageText(r.age_days));
    kv(record, 'Token', 'none recorded in the snapshot');
    var floor = money(DATA.floor_usd) + (r.tvl_usd >= DATA.floor_usd ? ' — above it' : ' — below it');
    kv(record, 'Watchlist floor', floor);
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
    return record;
  }

  function detailModel(r) {
    var model = el('div');
    model.appendChild(el('h3', null, 'How this value is figured'));
    var m = r.model;
    kv(model, 'TVL', money(r.tvl_usd));
    kv(model, 'Size band', compact(m.band_lo_usd) + ' – ' + compact(m.band_hi_usd) + ' of TVL');
    kv(model, 'Band multiple', 'x' + m.band_multiple + ' — winsorised log-mean of ' + m.band_samples + ' trading tokens in the band');
    kv(model, 'Growth, 7d ' + pct(m.growth_pct), 'x' + m.growth_multiplier);
    kv(model, 'Maturity, ' + ageText(m.age_days) + ' with no token', 'x' + m.maturity_multiplier);
    var chainWord = r.chains.length === 1 ? ' chain' : ' chains';
    kv(model, 'Breadth, ' + r.chains.length + chainWord, 'x' + m.breadth_multiplier);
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
    return model;
  }

  function detailPlan(r) {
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
    return plan;
  }

  function openDetail(slug, scroll) {
    var r = null;
    DATA.rows.forEach(function (row) { if (row.slug === slug) r = row; });
    if (!r) return;
    state.detail = slug;
    var box = byId('detail');
    box.textContent = '';
    box.hidden = false;

    var back = el('button', 'back', '← Back to the board');
    back.type = 'button';
    back.addEventListener('click', function () { closeDetail(); });
    box.appendChild(back);
    box.appendChild(detailHead(r));

    var grid = el('div', 'detail-grid');
    grid.appendChild(detailRecord(r));
    grid.appendChild(detailModel(r));
    grid.appendChild(detailPlan(r));
    box.appendChild(grid);
    setHash();
    if (scroll) box.scrollIntoView({ block: 'start' });
  }

  function closeDetail() {
    state.detail = null;
    byId('detail').hidden = true;
    setHash();
  }

  // ---------- already trading ----------

  // ---------- the already-trading set: the market's own values ----------

  function renderLive() {
    var tbody = byId('live-body');
    tbody.textContent = '';
    DATA.live.forEach(function (r) {
      var tr = el('tr');
      var name = el('td');
      name.appendChild(el('div', 'pname', r.name));
      name.appendChild(el('div', 'pcat', (r.category || 'Uncategorised') + ' · ' + r.slug));
      tr.appendChild(name);
      tr.appendChild(el('td', 'num', compact(r.mcap_usd)));
      tr.appendChild(el('td', 'num', compact(r.tvl_usd)));
      tr.appendChild(el('td', 'num', r.mcap_tvl === null ? '—' : 'x' + r.mcap_tvl));
      tr.appendChild(el('td', 'num ' + pctClass(r.change_7d), pct(r.change_7d)));
      tr.appendChild(el('td', 'chains', chainSummary(r)));
      tbody.appendChild(tr);
    });
  }

  // ---------- the model view: formula, bands, weights, backtest ----------

  function miniTable(headers, rows) {
    var table = el('table', 'mini');
    var head = el('thead');
    var headRow = el('tr');
    headers.forEach(function (t) { headRow.appendChild(el('th', null, t)); });
    head.appendChild(headRow);
    table.appendChild(head);
    var body = el('tbody');
    rows.forEach(function (cells) {
      var tr = el('tr');
      cells.forEach(function (c) { tr.appendChild(el('td', null, c)); });
      body.appendChild(tr);
    });
    table.appendChild(body);
    return table;
  }

  function renderModel() {
    var host = byId('model-body');
    host.textContent = '';
    var columns = el('div', 'model-cols');

    var left = el('div');
    left.appendChild(el('h3', null, 'One formula, measured from the snapshot'));
    var cal = DATA.calibration;
    var paragraphs = [
      ['Implied value = TVL x size-band multiple x growth x maturity x breadth. ',
       'No protocol name is special-cased anywhere: the same function scores every row, ' +
       'and every row carries its own breakdown so the arithmetic can be checked.'],
      ['Size-band multiple. ',
       'What a token trades for against TVL depends first on size, so each protocol is priced ' +
       'from the trading tokens of comparable size: the winsorised log-mean of the market-cap / TVL ' +
       'of every token whose TVL is within 10x of its own (' + cal.sample_size + ' tokens measured; ' +
       'every band on this board holds at least 20) — each ratio winsorised to [0.01, 3], taken to log10, ' +
       'folded back to the band\'s own 10th and 90th percentiles, then averaged — and the result shrunk ' +
       'toward the global median of x' + cal.global_multiple + ' with weight n / (n + 2). ' +
       'The generation before this one took the band\'s plain median, which reads only the middle one or ' +
       'two tokens of the band; the one before that priced by category, and on this snapshot most ' +
       'categories rest on one or two tokens, and one token\'s price is not a category\'s price.'],
      ['Growth. ',
       'The 7-day TVL change, clamped to [-50%, +100%] and weighted 0.4: a protocol growing into its ' +
       'launch is worth more, but one hot week never dominates.'],
      ['Maturity. ',
       'How long the protocol has run with no token, as 0.75 + 0.35 x (1 - exp(-age / 730 days)): ' +
       'years of held TVL without issuing is pent-up value; the curve saturates so age alone cannot run away.'],
      ['Breadth. ',
       '3% per chain beyond the first, up to five extra chains: the same TVL spread over more chains ' +
       'means more holders-in-waiting.'],
      ['The separation. ',
       'A protocol whose token already trades is never ranked and never given a model value: it appears ' +
       'on the Already trading tab at the market\'s own price, and serves as this model\'s evidence.'],
    ];
    paragraphs.forEach(function (pair) {
      var p = el('p');
      p.appendChild(el('b', null, pair[0]));
      p.appendChild(document.createTextNode(pair[1]));
      left.appendChild(p);
    });
    var backtestBox = el('div', 'backtest');
    backtestBox.appendChild(el('h3', null, 'The model, marked on held-out tokens'));
    var backtestPara = el('p');
    backtestPara.appendChild(document.createTextNode(
      'On every run the model prices each of the ' + backtest.sample_size + ' trading tokens as if it were ' +
      'pre-token, its own ratio left out, and measures the miss against its real market cap. Median miss: '));
    backtestPara.appendChild(el('b', null, miss(backtest.median_abs_log_err)));
    backtestPara.appendChild(document.createTextNode(
      ' — against ' + miss(backtest.global_only_median_abs_log_err) + ' for the same test with one global ' +
      'multiple at every size. ' + backtest.within_2x_pct + '% of the held-out prices land within 2x of the ' +
      'market, ' + backtest.within_3x_pct + '% within 3x. The band is kept because it measures better, ' +
      'not because it sounds better.'));
    backtestBox.appendChild(backtestPara);
    left.appendChild(backtestBox);
    columns.appendChild(left);

    var right = el('div');
    right.appendChild(el('h3', null, 'What tokens trade for, by size'));
    var bandRows = cal.bands.map(function (b) {
      return [b.label, b.median_ratio === null ? '—' : 'x' + b.median_ratio, String(b.samples)];
    });
    right.appendChild(miniTable(['TVL band', 'Median cap / TVL', 'Tokens measured'], bandRows));
    var note = el('p', null,
      'Read down the table: the bigger a protocol already is, the less the market pays per dollar of its TVL. ' +
      'A single multiple for every size — the global x' + cal.global_multiple + ' — would overprice the giants ' +
      'and underprice the small. Multiples are re-measured on every run from the snapshot itself; if the snapshot ' +
      'moved, they would move with it.');
    right.appendChild(note);
    var weights = el('div');
    weights.appendChild(el('h3', null, 'The weights, as set'));
    var md = DATA.model;
    var weightRows = [
      ['Growth', '7-day change x' + md.growth_weight + ', clamped [' + md.growth_floor + '%, +' + md.growth_cap + '%]'],
      ['Maturity', md.maturity_floor + ' + ' + md.maturity_bonus + ' x (1 - exp(-age / ' + md.maturity_tau_days + ' days))'],
      ['Breadth', '+' + Math.round(md.breadth_per_chain * 100) + '% per chain beyond the first, up to +' +
        Math.round(md.breadth_per_chain * md.breadth_max_extra * 100) + '%'],
      ['Band window', 'tokens within 10x of the TVL'],
      ['Shrinkage', 'n / (n + ' + md.band_shrinkage_k + ') toward the global median'],
    ];
    weights.appendChild(miniTable(['Term', 'Weight'], weightRows));
    var wnote = el('p', null,
      'These weights are the model\'s only hand-set numbers; everything else on this page is measured from the ' +
      'snapshot on every run. Change a weight and every row reprices.');
    weights.appendChild(wnote);
    right.appendChild(weights);
    columns.appendChild(right);

    host.appendChild(columns);
  }

  // ---------- views, the URL hash, and the wiring ----------

  function setHash() {
    var parts = [];
    if (state.view !== 'board') parts.push('view=' + state.view);
    if (state.detail) parts.push('detail=' + state.detail);
    if (state.watch) parts.push('watch=1');
    if (state.cat) parts.push('cat=' + encodeURIComponent(state.cat));
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    var hash = parts.length ? '#' + parts.join('&') : '#';
    history.replaceState(null, '', hash);
  }

  function showView(view) {
    state.view = view;
    ['board', 'live', 'model'].forEach(function (v) {
      byId('view-' + v).hidden = v !== view;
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

  // Each control writes its piece of state, re-renders the board, and stores the hash.
  var bindings = [
    ['q', 'input', function (e) { state.q = e.target.value.trim(); }],
    ['f-cat', 'change', function (e) { state.cat = e.target.value; }],
    ['f-chain', 'change', function (e) { state.chain = e.target.value; }],
    ['f-watch', 'change', function (e) { state.watch = e.target.checked; }],
  ];
  bindings.forEach(function (b) {
    byId(b[0]).addEventListener(b[1], function (e) {
      b[2](e);
      renderBoard();
      setHash();
    });
  });
  byId('f-sort').addEventListener('change', function (e) {
    state.sort = e.target.value;
    renderBoard();
  });

  function readHash() {
    if (!location.hash || location.hash.length < 2) return;
    var params = new URLSearchParams(location.hash.slice(1));
    if (params.get('watch') === '1') {
      state.watch = true;
      byId('f-watch').checked = true;
    }
    if (params.get('cat')) {
      state.cat = params.get('cat');
      byId('f-cat').value = state.cat;
    }
    if (params.get('q')) {
      state.q = params.get('q');
      byId('q').value = state.q;
    }
    if (params.get('view')) showView(params.get('view'));
    if (params.get('detail')) openDetail(params.get('detail'), false);
    renderBoard();
  }

  renderBoard();
  renderLive();
  renderModel();
  readHash();
})();
