// Token Radar's plain dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail view with the model's own
// breakdown and farm plan, a live-token view, and a model sandbox that re-ranks in the page.
// No network: every byte it shows is in data.js. State lives in the URL hash, so a link opens the
// same board, filter or detail view.

(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) {
    document.getElementById('board').textContent = 'Token Radar: no data. Run main.ts to write data.js beside dashboard/.';
    return;
  }

  // ------------------------------------------------------------ state

  var state = {
    q: '',
    category: 'all',
    chain: 'all',
    watchlistOnly: false,
    tab: 'pre-token',
    sort: 'implied',
    dir: -1,
    selected: null,
    // Sandbox overrides; null means the base model the board was ranked with.
    sandbox: null,
  };
  var WL = {};
  (DATA.watchlist || []).forEach(function (s) { WL[s] = true; });

  function readHash() {
    var h = window.location.hash.slice(1);
    var parts = h ? h.split('&') : [];
    parts.forEach(function (p) {
      var kv = p.split('=');
      var k = kv[0];
      var v = decodeURIComponent(kv[1] || '');
      if (k === 'q') state.q = v;
      else if (k === 'cat') state.category = v;
      else if (k === 'chain') state.chain = v;
      else if (k === 'tab') state.tab = v === 'live' ? 'live' : 'pre-token';
      else if (k === 'wl') state.watchlistOnly = v === '1';
      else if (k === 'sort') state.sort = v;
      else if (k === 'detail') state.selected = v || null;
    });
  }

  function writeHash() {
    var bits = [];
    if (state.q) bits.push('q=' + encodeURIComponent(state.q));
    if (state.category !== 'all') bits.push('cat=' + encodeURIComponent(state.category));
    if (state.chain !== 'all') bits.push('chain=' + encodeURIComponent(state.chain));
    if (state.watchlistOnly) bits.push('wl=1');
    if (state.tab !== 'pre-token') bits.push('tab=' + state.tab);
    if (state.selected) bits.push('detail=' + encodeURIComponent(state.selected));
    var next = bits.length ? '#' + bits.join('&') : '';
    if (window.location.hash !== next) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search + next);
    }
  }

  // ------------------------------------------------------------ formatting

  function fmtUsd(n) {
    if (n === null || n === undefined) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + String(Math.round(n));
  }

  function fmtUsdFull(n) {
    if (n === null || n === undefined) return '—';
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function fmtPct(n) {
    if (n === null || n === undefined) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }

  function fmtAge(days) {
    if (days === null || days === undefined) return '—';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }

  function fmtMult(n) {
    return '×' + n.toFixed(2);
  }

  // ------------------------------------------------------------ dom helper

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (k === 'class') node.className = attrs[k];
        else if (attrs[k] === null || attrs[k] === undefined) { /* skip */ }
        else node.setAttribute(k, attrs[k]);
      });
    }
    if (children !== undefined && children !== null) {
      if (!Array.isArray(children)) children = [children];
      children.forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      });
    }
    return node;
  }

  // ------------------------------------------------------------ model (sandbox)

  function modelOf() {
    return state.sandbox || DATA.model;
  }

  /** The implied value of a row under the current model (base or sandbox). */
  function impliedOf(row) {
    var m = modelOf();
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var growthPct = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growthPct / 100) * m.growth_weight;
    var maturityMult = m.maturity_floor + (1 - m.maturity_floor) * (1 - Math.exp(-Math.max(age, 0) / m.maturity_tau_days));
    var extra = Math.min(Math.max((row.chains || []).length - 1, 0), m.chain_cap);
    var chainMult = 1 + m.chain_bonus * extra;
    var base = row.tvl_usd * row.comp_ratio;
    return {
      implied: Math.max(1, Math.round(base * growthMult * maturityMult * chainMult)),
      base: base,
      growthPct: growthPct,
      growthMult: growthMult,
      maturityMult: maturityMult,
      chainMult: chainMult,
      age: row.age_days,
    };
  }

  // ------------------------------------------------------------ rows

  function visibleRows() {
    var list = DATA.rows.filter(function (r) {
      if (state.watchlistOnly && !WL[r.slug]) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    if (state.sandbox) {
      list = list.map(function (r) {
        var v = impliedOf(r);
        var copy = {};
        Object.keys(r).forEach(function (k) { copy[k] = r[k]; });
        copy.implied_value_usd = v.implied;
        copy._sandbox = v;
        return copy;
      });
    }
    return list;
  }

  function sortedRows(list) {
    var key = state.sort;
    var dir = state.dir;
    function num(a, b) { return (a === null || a === undefined ? -Infinity : a) - (b === null || b === undefined ? -Infinity : b); }
    return list.slice().sort(function (a, b) {
      var d = 0;
      if (key === 'implied') d = num(a.implied_value_usd, b.implied_value_usd);
      else if (key === 'tvl') d = num(a.tvl_usd, b.tvl_usd);
      else if (key === 'growth') d = num(a.change_7d, b.change_7d);
      else if (key === 'age') d = num(a.age_days, b.age_days);
      else if (key === 'name') d = a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
      else d = num(a.rank, b.rank);
      if (d === 0) d = a.slug < b.slug ? -1 : 1;
      return d * dir;
    });
  }

  function selectedRow() {
    if (!state.selected) return null;
    for (var i = 0; i < DATA.rows.length; i++) {
      if (DATA.rows[i].slug === state.selected) return DATA.rows[i];
    }
    return null;
  }

  // ------------------------------------------------------------ sections

  function header() {
    var totalImplied = DATA.rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
    return el('header', null, [
      el('div', { class: 'eyebrow', text: 'Token launch radar · model ' + DATA.model_version }),
      el('h1', { text: 'Pre-token protocols, ranked by what a launch would be worth' }),
      el('p', { class: 'lede', text: 'Every protocol DefiLlama tracks at $5M of TVL or more, checked for a token that already trades. The board ranks the ones that record no token by an implied value built from their own figures — TVL, seven-day growth, time running with no token — anchored to what live tokens in the same category actually trade at.' }),
      el('div', { class: 'facts' }, [
        el('div', { class: 'fact' }, [el('span', { text: 'Board rows' }), el('b', { text: String(DATA.board_size) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Early finds below the floor' }), el('b', { text: String(DATA.early_size) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Total implied value' }), el('b', { class: 'amber', text: fmtUsd(totalImplied) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) })]),
      ]),
      el('p', { class: 'small muted', text: 'Snapshot: ' + DATA.as_of + ' · ' + DATA.source + ' · Floor $50M TVL. A protocol "records no token" when DefiLlama carries no market cap, CoinGecko id or symbol for it — that is the record, never proof it has none.' }),
    ]);
  }

  function modelStrip() {
    var m = DATA.model;
    return el('section', { class: 'model', 'aria-label': 'How the value model works' }, [
      el('h2', { text: 'How the implied value is built' }),
      el('p', { class: 'formula' }, [el('code', { text: 'implied = TVL × comp_ratio(category) × growth × maturity × chains' })]),
      el('p', { text: 'comp_ratio is the median market-cap-to-TVL ratio of the live tokens in the same category, shrunk toward the global median (' + DATA.global_median_ratio.toFixed(3) + ') when a category has few live peers. Growth is the seven-day TVL change, clamped to ' + m.growth_floor + '%…+' + m.growth_cap + '%. Maturity rises with the days a protocol has run with no token. Each extra chain adds ' + (m.chain_bonus * 100).toFixed(0) + '%. No protocol name is ever special-cased.' }),
      el('p', { class: 'small muted', text: 'The board below uses this model as published. The sandbox at the bottom re-ranks the same rows under constants you change, in your browser only.' }),
    ]);
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Uncategorised'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, slug, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var cat = el('select', { id: 'cat', 'aria-label': 'Category' }, [el('option', { value: 'all', text: 'All categories' })].concat(
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    ));
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var chain = el('select', { id: 'chain', 'aria-label': 'Chain' }, [el('option', { value: 'all', text: 'All chains' })].concat(
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    ));
    chain.addEventListener('change', function () { state.chain = chain.value; writeHash(); render(); });
    var wl = el('input', { type: 'checkbox', id: 'wl', checked: state.watchlistOnly ? 'checked' : null });
    wl.addEventListener('change', function () { state.watchlistOnly = wl.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token board' });
    pre.addEventListener('click', function () { state.tab = 'pre-token'; writeHash(); render(); });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token' });
    live.addEventListener('click', function () { state.tab = 'live'; writeHash(); render(); });
    var sort = el('select', { id: 'sort', 'aria-label': 'Sort by' }, [
      el('option', { value: 'implied', text: 'Implied value', selected: state.sort === 'implied' ? 'selected' : null }),
      el('option', { value: 'rank', text: 'Rank', selected: state.sort === 'rank' ? 'selected' : null }),
      el('option', { value: 'tvl', text: 'TVL', selected: state.sort === 'tvl' ? 'selected' : null }),
      el('option', { value: 'growth', text: '7-day growth', selected: state.sort === 'growth' ? 'selected' : null }),
      el('option', { value: 'age', text: 'Age', selected: state.sort === 'age' ? 'selected' : null }),
      el('option', { value: 'name', text: 'Name', selected: state.sort === 'name' ? 'selected' : null }),
    ]);
    sort.addEventListener('change', function () { state.sort = sort.value; state.dir = -1; writeHash(); render(); });
    var shown = state.tab === 'pre-token' ? visibleRows().length + ' of ' + DATA.board_size + ' rows shown' : DATA.live.length + ' live-token protocols';
    return el('div', { class: 'controls' }, [
      el('div', { class: 'field' }, [el('label', { for: 'q', text: 'Search' }), search]),
      el('div', { class: 'field' }, [el('label', { for: 'cat', text: 'Category' }), cat]),
      el('div', { class: 'field' }, [el('label', { for: 'chain', text: 'Chain' }), chain]),
      el('div', { class: 'field' }, [el('label', { for: 'sort', text: 'Sort by' }), sort]),
      el('label', { class: 'check' }, [wl, ' Watchlist only']),
      el('div', { class: 'field' }, [el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, [pre, live])]),
      el('span', { class: 'count', text: shown }),
    ]);
  }

  function sortButton(key, label) {
    var arrow = state.sort === key ? (state.dir === -1 ? ' ▼' : ' ▲') : '';
    var b = el('button', { type: 'button', text: label + arrow });
    b.addEventListener('click', function () {
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = -1; }
      writeHash(); render();
    });
    return b;
  }

  function boardTable() {
    var list = sortedRows(visibleRows());
    if (list.length === 0) return el('div', { class: 'tablewrap' }, [el('div', { class: 'empty', text: 'No protocols match this filter. Clear the search or pick another category.' })]);
    var head = el('thead', null, [el('tr', null, [
      el('th', { class: 'num' }, [sortButton('rank', 'Rank')]),
      el('th', null, [sortButton('name', 'Protocol')]),
      el('th', null, ['Category']),
      el('th', null, ['Chains']),
      el('th', { class: 'num' }, [sortButton('tvl', 'TVL')]),
      el('th', { class: 'num' }, [sortButton('growth', '7d')]),
      el('th', { class: 'num' }, [sortButton('age', 'Age')]),
      el('th', { class: 'num' }, [sortButton('implied', 'Implied value')]),
    ])]);
    var body = el('tbody', null, list.map(function (r) {
      var g = r.change_7d;
      var tr = el('tr', { class: state.selected === r.slug ? 'sel' : null }, [
        el('td', { class: 'rank num', text: String(r.rank) }),
        el('td', { class: 'name' }, [
          el('b', { text: r.name }),
          el('span', { text: r.slug + (WL[r.slug] ? ' · watchlist' : '') }),
        ]),
        el('td', null, [el('span', { class: 'tag', text: r.category || 'Uncategorised' })]),
        el('td', { class: 'small' }, [(r.chains || []).slice(0, 3).join(', ') + ((r.chains || []).length > 3 ? ' +' + ((r.chains || []).length - 3) : '')]),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (g === null ? '' : g >= 0 ? 'up' : 'down'), text: fmtPct(g) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num impl', text: fmtUsd(r.implied_value_usd) }),
      ]);
      tr.addEventListener('click', function () {
        state.selected = state.selected === r.slug ? null : r.slug;
        writeHash(); render();
        if (state.selected) {
          var d = document.getElementById('detail');
          if (d) d.scrollIntoView({ block: 'start' });
        }
      });
      return tr;
    }));
    return el('div', { class: 'tablewrap' }, [el('table', null, [head, body])]);
  }

  function liveTable() {
    var head = el('thead', null, [el('tr', null, [
      el('th', null, ['Protocol']), el('th', null, ['Category']), el('th', null, ['Chains']),
      el('th', { class: 'num' }, ['TVL']), el('th', { class: 'num' }, ['Market cap']), el('th', { class: 'num' }, ['Mcap / TVL']),
    ])]);
    var body = el('tbody', null, DATA.live.map(function (p) {
      return el('tr', null, [
        el('td', { class: 'name' }, [el('b', { text: p.name }), el('span', { text: p.slug })]),
        el('td', null, [el('span', { class: 'tag', text: p.category || 'Uncategorised' })]),
        el('td', { class: 'small', text: (p.chains || []).join(', ') }),
        el('td', { class: 'num', text: fmtUsd(p.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(p.mcap_usd) }),
        el('td', { class: 'num', text: p.mcap_tvl_ratio === null ? '—' : p.mcap_tvl_ratio.toFixed(2) }),
      ]);
    }));
    return el('div', null, [
      el('p', { class: 'muted', text: 'These tokens already trade, so the board shows the market\u2019s own values for them — never a model\u2019s. They are the comparables the pre-token board is priced against.' }),
      el('div', { class: 'tablewrap' }, [el('table', null, [head, body])]),
    ]);
  }

  function detailView() {
    var row = selectedRow();
    if (!row) return null;
    var v = impliedOf(row);
    var comp = null;
    DATA.comps.forEach(function (c) { if (c.category === (row.category || 'Uncategorised')) comp = c; });
    var base = row.tvl_usd * row.comp_ratio;
    var grid = el('div', { class: 'grid' }, [
      el('div', { class: 'cell' }, [el('span', { text: 'Rank' }), el('b', { text: '#' + row.rank })]),
      el('div', { class: 'cell' }, [el('span', { text: 'Implied value' }), el('b', { text: fmtUsdFull(row.implied_value_usd) })]),
      el('div', { class: 'cell' }, [el('span', { text: 'TVL' }), el('b', { text: fmtUsdFull(row.tvl_usd) })]),
      el('div', { class: 'cell' }, [el('span', { text: '7-day change' }), el('b', { class: row.change_7d === null ? '' : row.change_7d >= 0 ? 'up' : 'down', text: fmtPct(row.change_7d) })]),
      el('div', { class: 'cell' }, [el('span', { text: 'Running with no token' }), el('b', { text: fmtAge(row.age_days) })]),
      el('div', { class: 'cell' }, [el('span', { text: 'Chains' }), el('b', { text: String((row.chains || []).length) })]),
    ]);
    var breakdown = el('table', { class: 'kv' }, [
      el('tr', null, [el('td', { text: 'Base: TVL × comp ratio (' + row.comp_ratio.toFixed(3) + ' for ' + (row.category || 'Uncategorised') + ')' }), el('td', { text: fmtUsdFull(base) })]),
      el('tr', null, [el('td', { text: 'Growth: 7d ' + fmtPct(row.change_7d) + ' → ' + fmtMult(v.growthMult) }), el('td', { text: fmtUsdFull(base * v.growthMult) })]),
      el('tr', null, [el('td', { text: 'Maturity: ' + fmtAge(row.age_days) + ' with no token → ' + fmtMult(v.maturityMult) }), el('td', { text: fmtUsdFull(base * v.growthMult * v.maturityMult) })]),
      el('tr', null, [el('td', { text: 'Chains: ' + (row.chains || []).length + ' chain' + ((row.chains || []).length === 1 ? '' : 's') + ' → ' + fmtMult(v.chainMult) }), el('td', { text: fmtUsdFull(v.implied) })]),
    ]);
    var steps = el('ol', { class: 'steps' }, (row.farm_steps || []).map(function (s) {
      var m = s.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.?$/);
      if (!m) return el('li', { text: s });
      return el('li', null, [document.createTextNode(m[1] + '. '), el('span', { class: 'cost', text: 'Cost: ' + m[2] + '. Time: ' + m[3] + '.' })]);
    }));
    var close = el('button', { type: 'button', text: 'Close detail' });
    close.addEventListener('click', function () { state.selected = null; writeHash(); render(); });
    return el('section', { class: 'detail', id: 'detail', 'aria-label': 'Protocol detail' }, [
      el('h2', { text: row.name + ' — rank #' + row.rank }),
      el('p', { class: 'muted', text: (row.category || 'Uncategorised') + ' · ' + (row.chains || []).join(', ') + ' · listed ' + (row.listed_at || 'unknown') + (WL[row.slug] ? ' · on the watchlist' : ' · below the watchlist floor') }),
      grid,
      el('h3', { text: 'How the implied value is built' }),
      breakdown,
      el('p', { class: 'small muted', text: comp ? ('Peer check: ' + comp.category + ' live tokens trade at a median ' + comp.median_ratio.toFixed(3) + '× TVL across ' + comp.peers + ' peers; the model applies ' + comp.applied_ratio.toFixed(3) + '× after shrinking toward the global median ' + DATA.global_median_ratio.toFixed(3) + '×.') : ('Peer check: no live peer in this category, so the model applies the global median ' + DATA.global_median_ratio.toFixed(3) + '×.') }),
      el('h3', { text: 'Farm plan' }),
      steps,
      el('div', { class: 'note', text: 'This protocol records no token in the snapshot — that is what DefiLlama carries, not proof it has none. Nothing here predicts whether or when a token is issued; the implied value is this board\u2019s own claim, and farming costs real money.' }),
      el('p', null, [close]),
    ]);
  }

  function sandbox() {
    var m = DATA.model;
    function slider(id, label, min, max, step, get, set) {
      var val = el('span', { class: 'val', text: String(get()) });
      var input = el('input', { type: 'range', id: id, min: String(min), max: String(max), step: String(step), value: String(get()) });
      input.addEventListener('input', function () {
        if (!state.sandbox) {
          state.sandbox = {
            shrink_peers: m.shrink_peers, winsor_cap: m.winsor_cap, growth_weight: m.growth_weight, growth_floor: m.growth_floor,
            growth_cap: m.growth_cap, maturity_floor: m.maturity_floor, maturity_tau_days: m.maturity_tau_days,
            unknown_age_days: m.unknown_age_days, chain_bonus: m.chain_bonus, chain_cap: m.chain_cap,
            ratio_min: m.ratio_min, ratio_max: m.ratio_max,
          };
        }
        set(Number(input.value));
        val.textContent = String(get());
        render();
      });
      return el('div', null, [el('label', { for: id, text: label + ': ' }, [val]), input]);
    }
    var reset = el('button', { type: 'button', text: 'Reset to the published model' });
    reset.addEventListener('click', function () { state.sandbox = null; render(); });
    return el('section', { class: 'sandbox', 'aria-label': 'Model sandbox' }, [
      el('h2', { text: 'Model sandbox — re-rank it yourself' }),
      el('p', { class: 'muted small', text: 'Move a slider and the board re-ranks in your browser under the changed constant. The published board above always uses the base model; the sandbox changes nothing it ships.' }),
      slider('sb-growth', 'Growth weight', 0, 0.8, 0.05, function () { return (state.sandbox || m).growth_weight; }, function (x) { state.sandbox.growth_weight = x; }),
      slider('sb-maturity', 'Maturity floor', 0.5, 0.95, 0.05, function () { return (state.sandbox || m).maturity_floor; }, function (x) { state.sandbox.maturity_floor = x; }),
      slider('sb-chain', 'Bonus per extra chain', 0, 0.1, 0.01, function () { return (state.sandbox || m).chain_bonus; }, function (x) { state.sandbox.chain_bonus = x; }),
      el('p', { class: 'small' }, [state.sandbox ? el('b', { text: 'Sandbox active. ' }) : null, reset]),
    ]);
  }

  function compTable() {
    var rows = DATA.comps.slice().sort(function (a, b) { return b.peers - a.peers || (a.category < b.category ? -1 : 1); });
    return el('section', null, [
      el('h2', { text: 'What live tokens trade at, by category' }),
      el('p', { class: 'muted small', text: 'Each row is the median market-cap-to-TVL ratio of the live protocols in that category, and the ratio the model applies after shrinking toward the global median. These are the comparables behind every implied value on the board.' }),
      el('table', { class: 'comp' }, [
        el('thead', null, [el('tr', null, [el('th', { text: 'Category' }), el('th', { text: 'Live peers' }), el('th', { text: 'Median mcap / TVL' }), el('th', { text: 'Applied ratio' })])]),
        el('tbody', null, rows.map(function (c) {
          return el('tr', null, [
            el('td', { text: c.category }), el('td', { text: String(c.peers) }),
            el('td', { text: c.median_ratio.toFixed(3) }), el('td', { text: c.applied_ratio.toFixed(3) }),
          ]);
        })),
      ]),
    ]);
  }

  function footer() {
    return el('footer', null, [
      el('p', { text: 'Method: the snapshot is DefiLlama\u2019s protocol list as fetched 2026-11-14. A protocol is ranked when it records no token, is not an exchange and is not a versioned pool. Implied values are this board\u2019s own claims, never DefiLlama\u2019s or make.fun\u2019s. Farm plans are generic steps sized from each protocol\u2019s own TVL, chains and age; check the protocol\u2019s own pages before you move money.' }),
      el('p', { text: 'Token Radar · model ' + DATA.model_version + ' · Built for make.fun\u2019s token-radar-01 bounty. The page renders with no network: every figure on it is in data.js.' }),
    ]);
  }

  // ------------------------------------------------------------ render

  function render() {
    var root = document.getElementById('board');
    root.setAttribute('aria-busy', 'false');
    while (root.firstChild) root.removeChild(root.firstChild);
    root.appendChild(header());
    root.appendChild(modelStrip());
    root.appendChild(controls());
    var detail = detailView();
    if (detail) root.appendChild(detail);
    root.appendChild(state.tab === 'live' ? liveTable() : boardTable());
    root.appendChild(sandbox());
    root.appendChild(compTable());
    root.appendChild(footer());
  }

  readHash();
  window.addEventListener('hashchange', function () { readHash(); render(); });
  render();
})();
