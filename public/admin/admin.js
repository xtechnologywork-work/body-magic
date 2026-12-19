(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var TZ = 'Africa/Casablanca';
  var ST = { new: 'Nouveau', confirmed: 'Confirmé', shipped: 'Expédié', delivered: 'Livré', cancelled: 'Annulé', returned: 'Retourné' };
  var ORDER_ST = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'returned'];
  var nf = new Intl.NumberFormat('fr-FR');
  var dtf = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  var dtfFull = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, dateStyle: 'full', timeStyle: 'short' });
  var fmt = function (n) { return nf.format(n); };
  var pct = function (n) { return String(n).replace('.', ',') + ' %'; };
  var plural = function (n, one, many) { return fmt(n) + ' ' + (n > 1 ? many : one); };

  /* petit constructeur DOM : tout passe par textContent, jamais innerHTML */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === false || v == null) return;
      if (k === 'class') el.className = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  var state = { sig: '', sum: null, orders: [], filter: 'all', q: '', open: {}, range: 'today', lastTotal: null, timer: null };

  /* ───── API ───── */
  function api(method, url, body) {
    return fetch(url, {
      method: method, credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      if (r.status === 401) { showLogin(); throw new Error('401'); }
      return r.json();
    });
  }

  /* ───── Connexion ───── */
  function showLogin() {
    clearInterval(state.timer);
    $('#app').hidden = true; $('#login').hidden = false;
    setTimeout(function () { $('#pw').focus(); }, 50);
  }
  $('#loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('#loginErr'); err.hidden = true;
    fetch('/api/admin/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: $('#usr').value, password: $('#pw').value }) })
      .then(function (r) {
        if (r.ok) { $('#pw').value = ''; start(); return; }
        err.textContent = r.status === 429 ? 'Trop de tentatives. Réessayez dans quelques minutes.' : 'Identifiant ou mot de passe incorrect.';
        err.hidden = false;
      })
      .catch(function () { err.textContent = 'Connexion impossible au serveur.'; err.hidden = false; });
  });
  $('#logout').addEventListener('click', function () {
    fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' }).then(showLogin);
  });

  /* ───── Chargement ───── */
  function start() {
    $('#login').hidden = true; $('#app').hidden = false;
    refresh(true);
    clearInterval(state.timer);
    state.timer = setInterval(function () { if (!document.hidden) refresh(false); }, 8000);
  }
  function editing() { var a = document.activeElement; return !!(a && a.closest && a.closest('#rows') && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)); }

  function refresh(first) {
    return Promise.all([api('GET', '/api/admin/summary'), api('GET', '/api/admin/orders')]).then(function (r) {
      var sum = r[0], orders = r[1].items;
      if (state.lastTotal !== null && sum.orders.total > state.lastTotal) {
        var n = sum.orders.total - state.lastTotal;
        var t = $('#toast');
        t.textContent = n === 1 ? 'Nouvelle commande reçue.' : n + ' nouvelles commandes reçues.';
        t.hidden = false;
        setTimeout(function () { t.hidden = true; }, 8000);
      }
      state.lastTotal = sum.orders.total;
      var sig = JSON.stringify(orders);
      var changed = sig !== state.sig;
      state.sum = sum; state.orders = orders;
      renderSummary();
      if (first || (changed && !editing())) { state.sig = sig; renderOrders(); }
      document.title = (sum.byStatus.new ? '(' + sum.byStatus.new + ') ' : '') + 'Body Magic · Tableau de bord';
      $('#updated').textContent = 'Mis à jour à ' + new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date()) + ' · ' + dtfFull.format(new Date()).split(' à ')[0];
    }).catch(function (e) { if (e.message !== '401') $('#updated').textContent = 'Connexion au serveur perdue. Nouvelle tentative…'; });
  }

  /* ───── Résumé ───── */
  function delta(a, b) {
    if (!b) return null;
    var d = Math.round(((a - b) / b) * 100);
    return h('span', { class: d >= 0 ? 'up' : 'down' }, (d >= 0 ? '+' : '') + d + ' % vs hier');
  }
  function setSub(id) {
    var el = clear($(id));
    for (var i = 1; i < arguments.length; i++) { var p = arguments[i]; if (p) el.appendChild(typeof p === 'string' ? document.createTextNode(p) : p); }
  }

  function renderSummary() {
    var s = state.sum;
    $('#k-live').textContent = fmt(s.live);
    $('#liveDot').className = 'dot' + (s.live ? ' on' : '');
    $('#liveTxt').textContent = 'En direct : ' + s.live + (s.live > 1 ? ' visiteurs' : ' visiteur');

    $('#k-vt').textContent = fmt(s.views.today);
    setSub('#k-vt-s', delta(s.views.today, s.views.yesterday), (s.views.yesterday ? ' · ' : '') + plural(s.visitors.today, 'visiteur unique', 'visiteurs uniques'));
    $('#k-vy').textContent = fmt(s.views.yesterday);
    setSub('#k-vy-s', plural(s.visitors.yesterday, 'visiteur unique', 'visiteurs uniques'));
    $('#k-vtot').textContent = fmt(s.views.total);
    setSub('#k-vtot-s', plural(s.visitors.total, 'visiteur unique', 'visiteurs uniques') + ' · 7 jours : ' + plural(s.views.last7, 'vue', 'vues'));

    $('#k-o').textContent = fmt(s.orders.total);
    setSub('#k-o-s', 'Aujourd’hui ' + s.orders.today + ' · hier ' + s.orders.yesterday + ' · 7 jours ' + s.orders.last7);
    $('#k-cv').textContent = pct(s.conversion.today);
    setSub('#k-cv-s', 'Aujourd’hui. 7 jours : ' + pct(s.conversion.last7) + ' · depuis le début : ' + pct(s.conversion.total));
    $('#k-rev').textContent = fmt(s.revenue.pipeline) + ' DH';
    setSub('#k-rev-s', 'hors annulées et retournées · livré : ' + fmt(s.revenue.delivered) + ' DH');
    $('#k-conf').textContent = pct(s.confirmRate);
    $('#k-aov').textContent = fmt(s.aov) + ' DH';
    setSub('#k-aov-s', 'Commandes avec 2 flacons ou plus : ' + pct(s.upsellRate));

    barChart($('#ch-views'), s.series, 'views', '#a1a1aa');
    barChart($('#ch-orders'), s.series, 'orders', '#000000');
    renderFunnel();
    renderStatusBars();
    renderCities();
    renderOffers();
    renderSources();
    barChart($('#ch-rev'), s.series, 'revenue', '#2a7a76');
  }

  function svgEl(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }
  function barChart(host, series, key, color) {
    clear(host);
    var W = 640, H = 200, padB = 26, padT = 20;
    var max = Math.max.apply(null, series.map(function (d) { return d[key]; }).concat([1]));
    var slot = W / series.length, bw = Math.min(30, slot * 0.62);
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': key === 'views' ? 'Vues par jour' : key === 'revenue' ? 'Chiffre d’affaires par jour' : 'Commandes par jour' });
    svg.appendChild(svgEl('line', { x1: 0, x2: W, y1: H - padB, y2: H - padB, stroke: '#e4e4e7', 'stroke-width': 2 }));
    series.forEach(function (d, i) {
      var v = d[key];
      var bh = v ? Math.max(3, ((H - padB - padT) * v) / max) : 0;
      var x = i * slot + (slot - bw) / 2;
      var g = svgEl('g', { class: 'bar' });
      var title = svgEl('title'); title.textContent = d.day.split('-').reverse().join('/') + ' : ' + v + (key === 'views' ? ' vues, ' + d.visitors + ' visiteurs' : key === 'revenue' ? ' DH' : ' commande' + (v > 1 ? 's' : ''));
      g.appendChild(title);
      if (bh) g.appendChild(svgEl('rect', { x: x, y: H - padB - bh, width: bw, height: bh, fill: color }));
      else g.appendChild(svgEl('rect', { x: x, y: H - padB - 2, width: bw, height: 2, fill: '#e4e4e7' }));
      if (v) { var t = svgEl('text', { x: x + bw / 2, y: H - padB - bh - 6, 'text-anchor': 'middle' }); t.textContent = v; t.setAttribute('style', 'fill:#000;font-weight:600'); g.appendChild(t); }
      var lab = svgEl('text', { x: x + bw / 2, y: H - 8, 'text-anchor': 'middle' });
      lab.textContent = d.day.slice(8) + '/' + d.day.slice(5, 7);
      if (i === series.length - 1) lab.setAttribute('style', 'fill:#000;font-weight:600');
      g.appendChild(lab);
      svg.appendChild(g);
    });
    host.appendChild(svg);
  }

  function renderFunnel() {
    var s = state.sum, r = state.range;
    var vis = r === 'today' ? s.visitors.today : s.visitors.last7;
    var form = s.formStarts[r];
    var ord = s.orders[r];
    var steps = [['Visiteurs uniques', vis, null], ['Ont commencé le formulaire', form, vis], ['Commandes passées', ord, form]];
    var ul = clear($('#funnel'));
    steps.forEach(function (st, i) {
      var w = vis ? Math.min(100, (st[1] / vis) * 100) : 0;
      var sub = st[2] != null ? (st[2] ? pct(Math.min(100, Math.round((st[1] / st[2]) * 1000) / 10)) + ' de l’étape précédente' : '—') : null;
      ul.appendChild(h('li', null,
        h('div', { class: 'row' }, h('span', null, st[0]), h('b', null, fmt(st[1]))),
        h('div', { class: 'track' }, h('i', { style: 'width:' + w + '%' })),
        sub ? h('small', null, sub) : null));
    });
  }
  document.querySelectorAll('.seg button').forEach(function (b) {
    b.addEventListener('click', function () {
      state.range = b.dataset.range;
      document.querySelectorAll('.seg button').forEach(function (x) { x.classList.toggle('on', x === b); });
      renderFunnel();
    });
  });

  function renderStatusBars() {
    var s = state.sum, ul = clear($('#status-bars'));
    var max = Math.max.apply(null, ORDER_ST.map(function (k) { return s.byStatus[k] || 0; }).concat([1]));
    ORDER_ST.forEach(function (k) {
      var n = s.byStatus[k] || 0;
      ul.appendChild(h('li', null,
        h('button', { class: 'row', type: 'button', onclick: function () { state.filter = k; renderChips(); renderOrders(); $('#orders-h').scrollIntoView({ behavior: 'smooth' }); } }, h('span', null, ST[k]), h('b', null, n)),
        h('div', { class: 'track' }, h('i', { style: 'width:' + (n / max) * 100 + '%' }))));
    });
  }
  function renderOffers() {
    var s = state.sum, ul = clear($('#offer-bars'));
    var max = Math.max.apply(null, s.offers.map(function (o) { return o.n; }).concat([1]));
    s.offers.forEach(function (o) {
      ul.appendChild(h('li', null,
        h('button', { class: 'row', type: 'button', onclick: function () { F.offer = String(o.qty); $('#offerFilter').value = F.offer; state.page = 1; renderOrders(); $('#orders-h').scrollIntoView({ behavior: 'smooth' }); } },
          h('span', null, OFFER_NAME[o.qty] + ' · ' + o.price + ' DH' + (o.qty === 2 ? ' (best seller)' : '')),
          h('b', null, o.n + ' · ' + pct(o.share))),
        h('div', { class: 'track' }, h('i', { style: 'width:' + (o.n / max) * 100 + '%' })),
        h('p', { class: 'muted small' }, 'Chiffre d’affaires : ' + fmt(o.revenue) + ' DH')));
    });
    $('#offer-note').textContent = 'Le chiffre d’affaires exclut les commandes annulées et retournées.';
  }
  function renderSources() {
    var s = state.sum, ul = clear($('#sources'));
    if (!s.sources.length) ul.appendChild(h('li', { class: 'muted' }, 'Pas encore de commandes.'));
    var max = Math.max.apply(null, s.sources.map(function (c) { return c.n; }).concat([1]));
    s.sources.forEach(function (c) {
      ul.appendChild(h('li', null,
        h('button', { class: 'row', type: 'button', onclick: function () { F.source = c.source; state.page = 1; renderOrders(); $('#orders-h').scrollIntoView({ behavior: 'smooth' }); } },
          h('span', null, c.source), h('b', null, c.n + ' · ' + fmt(c.revenue) + ' DH')),
        h('div', { class: 'track' }, h('i', { style: 'width:' + (c.n / max) * 100 + '%' }))));
    });
    var d = s.devices, tot = d.mobile + d.desktop + d.tablet + d.unknown;
    var p = function (n) { return tot ? Math.round((n / tot) * 100) + ' %' : '0 %'; };
    $('#devices').textContent = 'Appareils : mobile ' + d.mobile + ' (' + p(d.mobile) + ') · ordinateur ' + d.desktop + ' (' + p(d.desktop) + ') · tablette ' + d.tablet + ' (' + p(d.tablet) + ')' + (d.unknown ? ' · inconnu ' + d.unknown : '');
  }
  function renderCities() {
    var s = state.sum, ul = clear($('#cities'));
    if (!s.topCities.length) ul.appendChild(h('li', { class: 'muted' }, 'Pas encore de commandes.'));
    var max = Math.max.apply(null, s.topCities.map(function (c) { return c.n; }).concat([1]));
    s.topCities.forEach(function (c) {
      ul.appendChild(h('li', null,
        h('div', { class: 'row' }, h('span', null, c.city), h('b', null, c.n)),
        h('div', { class: 'track' }, h('i', { style: 'width:' + (c.n / max) * 100 + '%' }))));
    });
    $('#langs').textContent = 'Langue des commandes : arabe ' + s.langs.ar + ' · français ' + s.langs.fr;
  }

  /* ───── Commandes : filtres, tri, pagination, actions groupées ───── */
  var dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  function dayKeyOf(ms) { return dayFmt.format(new Date(ms)); }
  function shiftDay(k, n) { var d = new Date(k + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  var OFFER_NAME = { 1: '1 flacon', 2: '2 flacons', 3: '3 flacons' };
  var DEVICE_NAME = { mobile: 'Mobile', desktop: 'Ordinateur', tablet: 'Tablette', '': 'Inconnu' };
  var F = { period: 'all', from: '', to: '', offer: 'all', city: 'all', lang: 'all', source: 'all', device: 'all', sort: 'new', repeat: false };
  state.page = 1; state.size = 25; state.sel = {};

  function periodRange() {
    var t = dayKeyOf(Date.now());
    switch (F.period) {
      case 'today': return [t, t];
      case 'yesterday': return [shiftDay(t, -1), shiftDay(t, -1)];
      case 'd7': return [shiftDay(t, -6), t];
      case 'd30': return [shiftDay(t, -29), t];
      case 'month': return [t.slice(0, 8) + '01', t];
      case 'custom': {
        var a = F.from || '0000-01-01', b = F.to || '9999-12-31';
        return a <= b ? [a, b] : [b, a];
      }
      default: return null;
    }
  }
  function phoneCounts() {
    var m = {};
    state.orders.forEach(function (o) { m[o.phone] = (m[o.phone] || 0) + 1; });
    return m;
  }
  function matches(o, skipStatus, pc, range) {
    if (!skipStatus && state.filter !== 'all' && o.status !== state.filter) return false;
    if (F.offer !== 'all' && String(o.qty) !== F.offer) return false;
    if (F.city !== 'all' && o.city.toLowerCase() !== F.city) return false;
    if (F.lang !== 'all' && (o.lang === 'fr' ? 'fr' : 'ar') !== F.lang) return false;
    if (F.source !== 'all' && (o.source || 'direct') !== F.source) return false;
    if (F.device !== 'all' && (o.device || '') !== (F.device === 'unknown' ? '' : F.device)) return false;
    if (F.repeat && !(pc[o.phone] > 1)) return false;
    if (range) { var k = dayKeyOf(o.createdAt); if (k < range[0] || k > range[1]) return false; }
    if (state.q) {
      var hay = (o.name + ' ' + o.phone + ' ' + intlPhone(o.phone) + ' ' + o.city + ' ' + o.ref + ' ' + o.address + ' ' + (o.note || '') + ' ' + (o.source || '') + ' ' + (o.campaign || '')).toLowerCase();
      if (hay.indexOf(state.q) === -1 && hay.replace(/\s+/g, '').indexOf(state.q.replace(/\s+/g, '')) === -1) return false;
    }
    return true;
  }
  function intlPhone(p) { return '+212' + p.slice(1); }
  function applyFilters(skipStatus) {
    var pc = phoneCounts(), range = periodRange();
    var list = state.orders.filter(function (o) { return matches(o, skipStatus, pc, range); });
    var cmp = {
      new: function (a, b) { return b.createdAt - a.createdAt || (a.ref < b.ref ? 1 : -1); },
      old: function (a, b) { return a.createdAt - b.createdAt || (a.ref < b.ref ? -1 : 1); },
      high: function (a, b) { return b.total - a.total || b.createdAt - a.createdAt; },
      low: function (a, b) { return a.total - b.total || b.createdAt - a.createdAt; },
      name: function (a, b) { return a.name.localeCompare(b.name, 'fr') || b.createdAt - a.createdAt; }
    }[F.sort] || null;
    if (cmp) list.sort(cmp);
    return list;
  }
  function filtered() { return applyFilters(false); }

  function activeFilterCount() {
    var n = 0;
    if (state.filter !== 'all') n++;
    if (state.q) n++;
    if (F.period !== 'all') n++;
    ['offer', 'city', 'lang', 'source', 'device'].forEach(function (k) { if (F[k] !== 'all') n++; });
    if (F.repeat) n++;
    return n;
  }

  function renderChips() {
    var box = clear($('#chips'));
    var base = applyFilters(true);
    var counts = { all: base.length };
    ORDER_ST.forEach(function (k) { counts[k] = 0; });
    base.forEach(function (o) { counts[o.status] = (counts[o.status] || 0) + 1; });
    var items = [['all', 'Toutes']].concat(ORDER_ST.map(function (k) { return [k, ST[k]]; }));
    items.forEach(function (it) {
      box.appendChild(h('button', { type: 'button', class: 'chip' + (state.filter === it[0] ? ' on' : ''), 'aria-pressed': state.filter === it[0] ? 'true' : 'false', onclick: function () { state.filter = it[0]; state.page = 1; renderOrders(); } },
        it[1], h('b', null, counts[it[0]] || 0)));
    });
  }

  /* listes déroulantes alimentées par les vraies données (reconstruites seulement si elles changent) */
  var selSig = {};
  function fillSelect(id, key, entries, allLabel) {
    var el = $(id), sig = JSON.stringify(entries);
    if (selSig[id] !== sig) {
      selSig[id] = sig;
      clear(el);
      el.appendChild(h('option', { value: 'all' }, allLabel));
      entries.forEach(function (e) { el.appendChild(h('option', { value: e[0] }, e[1])); });
    }
    if (!entries.some(function (e) { return e[0] === F[key]; }) && F[key] !== 'all') F[key] = 'all';
    el.value = F[key];
  }
  function refreshFilterOptions() {
    var cities = {}, sources = {}, devices = {};
    state.orders.forEach(function (o) {
      var c = o.city.toLowerCase(); cities[c] = cities[c] || { label: o.city, n: 0 }; cities[c].n++;
      var s = o.source || 'direct'; sources[s] = (sources[s] || 0) + 1;
      var d = o.device || 'unknown'; devices[d] = (devices[d] || 0) + 1;
    });
    fillSelect('#fCity', 'city', Object.keys(cities).sort(function (a, b) { return cities[b].n - cities[a].n || a.localeCompare(b); }).map(function (k) { return [k, cities[k].label + ' (' + cities[k].n + ')']; }), 'Toutes les villes');
    fillSelect('#fSource', 'source', Object.keys(sources).sort(function (a, b) { return sources[b] - sources[a] || a.localeCompare(b); }).map(function (k) { return [k, k + ' (' + sources[k] + ')']; }), 'Toutes les sources');
    fillSelect('#fDevice', 'device', Object.keys(devices).sort().map(function (k) { return [k, (DEVICE_NAME[k === 'unknown' ? '' : k] || k) + ' (' + devices[k] + ')']; }), 'Tous les appareils');
  }

  function bind(id, ev, fn) { $(id).addEventListener(ev, fn); }
  function onFilter(id, key) { bind(id, 'change', function (e) { F[key] = e.target.value; state.page = 1; renderOrders(); }); }
  onFilter('#offerFilter', 'offer'); onFilter('#fCity', 'city'); onFilter('#fLang', 'lang'); onFilter('#fSource', 'source'); onFilter('#fDevice', 'device'); onFilter('#fSort', 'sort');
  bind('#fPeriod', 'change', function (e) {
    F.period = e.target.value; state.page = 1;
    $('#fromW').hidden = $('#toW').hidden = F.period !== 'custom';
    renderOrders();
  });
  bind('#fFrom', 'change', function (e) { F.from = e.target.value; state.page = 1; renderOrders(); });
  bind('#fTo', 'change', function (e) { F.to = e.target.value; state.page = 1; renderOrders(); });
  bind('#fRepeat', 'change', function (e) { F.repeat = e.target.checked; state.page = 1; renderOrders(); });
  bind('#search', 'input', function (e) { state.q = e.target.value.trim().toLowerCase(); state.page = 1; renderOrders(); });
  bind('#fReset', 'click', function () {
    state.filter = 'all'; state.q = ''; state.page = 1;
    F.period = 'all'; F.from = ''; F.to = ''; F.offer = 'all'; F.city = 'all'; F.lang = 'all'; F.source = 'all'; F.device = 'all'; F.repeat = false; F.sort = 'new';
    $('#search').value = ''; $('#fPeriod').value = 'all'; $('#fFrom').value = ''; $('#fTo').value = ''; $('#fRepeat').checked = false;
    $('#fromW').hidden = $('#toW').hidden = true;
    renderOrders();
  });
  bind('#pgSize', 'change', function (e) { state.size = Number(e.target.value) || 25; state.page = 1; renderOrders(); });
  bind('#pgPrev', 'click', function () { state.page = Math.max(1, state.page - 1); renderOrders(); $('#orders-h').scrollIntoView({ behavior: 'smooth' }); });
  bind('#pgNext', 'click', function () { state.page++; renderOrders(); $('#orders-h').scrollIntoView({ behavior: 'smooth' }); });

  function intl(phone) { return '212' + phone.slice(1); }
  function prettyPhone(p) { return p.replace(/(\d{2})(?=\d)/g, '$1 '); }

  function patch(o, body) {
    return api('PATCH', '/api/admin/orders/' + o.id, body).then(function (r) {
      if (r.ok) { Object.assign(o, r.order); return refresh(false).then(function () { return r; }); }
      return r;
    });
  }

  /* ───── Export CSV (résultat filtré ou sélection), même format que l'export serveur ───── */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function downloadCSV(list, name) {
    var head = ['Ref', 'Date', 'Nom', 'Telephone', 'Ville', 'Adresse', 'Quantite', 'Offre', 'Total DH', 'Statut', 'Note', 'Langue', 'Source', 'Campagne', 'Appareil'];
    var rows = list.map(function (o) {
      return [o.ref, new Date(o.createdAt).toLocaleString('fr-FR', { timeZone: TZ }), o.name, o.phone, o.city, o.address, o.qty, o.qty + (o.qty > 1 ? ' flacons' : ' flacon'), o.total, ST[o.status] || o.status, o.note, o.lang, o.source, o.campaign, o.device];
    });
    var csv = '\ufeff' + [head].concat(rows).map(function (r) { return r.map(csvCell).join(';'); }).join('\r\n');
    var url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    var a = h('a', { href: url, download: name });
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function stamp() { return dayKeyOf(Date.now()); }
  bind('#btnExportView', 'click', function () { var l = filtered(); if (l.length) downloadCSV(l, 'commandes-filtrees-' + stamp() + '.csv'); });

  /* ───── Actions groupées ───── */
  function selectedOrders() { return state.orders.filter(function (o) { return state.sel[o.id]; }); }
  function flash(text) {
    var t = $('#toast'); t.textContent = text; t.hidden = false;
    clearTimeout(flash.t); flash.t = setTimeout(function () { t.hidden = true; }, 6000);
  }
  function renderBulk() {
    var n = selectedOrders().length;
    $('#bulk').hidden = n === 0;
    $('#bulkCount').textContent = n + (n > 1 ? ' commandes sélectionnées' : ' commande sélectionnée');
  }
  bind('#bulkClear', 'click', function () { state.sel = {}; renderOrders(); });
  bind('#bulkAll', 'click', function () { filtered().forEach(function (o) { state.sel[o.id] = true; }); renderOrders(); });
  bind('#bulkExport', 'click', function () { var l = selectedOrders(); if (l.length) downloadCSV(l, 'selection-' + stamp() + '.csv'); });
  bind('#bulkApply', 'click', function () {
    var st = $('#bulkStatus').value, list = selectedOrders();
    if (!st || !list.length) return;
    if (!confirm('Passer ' + list.length + ' commande' + (list.length > 1 ? 's' : '') + ' au statut « ' + ST[st] + ' » ?')) return;
    var btn = $('#bulkApply'); btn.disabled = true;
    var ok = 0, fail = 0, i = 0;
    function worker() {
      if (i >= list.length) return Promise.resolve();
      var o = list[i++];
      return api('PATCH', '/api/admin/orders/' + o.id, { status: st })
        .then(function (r) { if (r.ok) { Object.assign(o, r.order); ok++; } else fail++; }, function () { fail++; })
        .then(worker);
    }
    Promise.all([worker(), worker(), worker(), worker()]).then(function () {
      btn.disabled = false; state.sel = {};
      flash(ok + ' commande' + (ok > 1 ? 's' : '') + ' mise' + (ok > 1 ? 's' : '') + ' à jour' + (fail ? ' · ' + fail + ' échec' + (fail > 1 ? 's' : '') + ', réessayez.' : '.'));
      return refresh(true);
    });
  });

  /* ───── Tableau ───── */
  function renderOrders() {
    refreshFilterOptions();
    renderChips();
    var all = state.orders, list = filtered(), tb = clear($('#rows'));
    var pc = phoneCounts();
    // la sélection ne garde que des commandes qui existent encore
    var live = {}; all.forEach(function (o) { live[o.id] = 1; });
    Object.keys(state.sel).forEach(function (id) { if (!live[id]) delete state.sel[id]; });

    var pages = Math.max(1, Math.ceil(list.length / state.size));
    if (state.page > pages) state.page = pages;
    var from = (state.page - 1) * state.size, view = list.slice(from, from + state.size);

    // barre de résultat
    var rev = 0, bill = 0, flacons = 0;
    list.forEach(function (o) { flacons += o.qty; if (o.status !== 'cancelled' && o.status !== 'returned') { rev += o.total; bill++; } });
    var nf2 = activeFilterCount();
    $('#resultBar').textContent = list.length
      ? fmt(list.length) + ' commande' + (list.length > 1 ? 's' : '') + ' · ' + fmt(flacons) + ' flacon' + (flacons > 1 ? 's' : '') + ' · chiffre d’affaires ' + fmt(rev) + ' DH (hors annulées et retournées)' + (bill ? ' · panier moyen ' + fmt(Math.round(rev / bill)) + ' DH' : '') + (nf2 ? ' · ' + nf2 + ' filtre' + (nf2 > 1 ? 's' : '') + ' actif' + (nf2 > 1 ? 's' : '') : '')
      : 'Aucun résultat' + (nf2 ? ' · ' + nf2 + ' filtre' + (nf2 > 1 ? 's' : '') + ' actif' + (nf2 > 1 ? 's' : '') : '');
    $('#fReset').disabled = nf2 === 0 && F.sort === 'new';
    $('#btnExportView').disabled = list.length === 0;

    $('#empty').hidden = list.length > 0;
    $('#tbl').hidden = list.length === 0;
    $('#pager').hidden = list.length === 0;
    $('#empty').textContent = all.length ? 'Aucune commande ne correspond à ces filtres.' : 'Aucune commande pour le moment. Les commandes passées sur la page apparaîtront ici.';
    $('#pgInfo').textContent = list.length ? (from + 1) + '–' + (from + view.length) + ' sur ' + fmt(list.length) + ' · page ' + state.page + ' / ' + pages : '';
    $('#pgPrev').disabled = state.page <= 1;
    $('#pgNext').disabled = state.page >= pages;
    $('#pgSize').value = String(state.size);

    var allOnPage = view.length > 0 && view.every(function (o) { return state.sel[o.id]; });
    var master = $('#selPage'); master.checked = allOnPage;
    master.onchange = function () { view.forEach(function (o) { if (master.checked) state.sel[o.id] = true; else delete state.sel[o.id]; }); renderOrders(); };
    renderBulk();

    var now = Date.now();
    view.forEach(function (o) {
      var sel = h('select', { class: 'status s-' + o.status, 'aria-label': 'Statut de la commande ' + o.ref, onchange: function (e) {
        e.target.className = 'status s-' + e.target.value;
        patch(o, { status: e.target.value });
      } });
      ORDER_ST.forEach(function (k) { var op = h('option', { value: k }, ST[k]); if (k === o.status) op.selected = true; sel.appendChild(op); });

      var isOpen = !!state.open[o.id];
      var recur = pc[o.phone] > 1;
      var late = o.status === 'new' && now - o.createdAt > 2 * 3600000;
      var tr = h('tr', { class: 'order' + (o.status === 'new' && now - o.createdAt < 600000 ? ' new-row' : '') + (state.sel[o.id] ? ' picked' : '') },
        h('td', { class: 'chk' }, h('input', { type: 'checkbox', 'aria-label': 'Sélectionner ' + o.ref, checked: !!state.sel[o.id], onchange: function (e) { if (e.target.checked) state.sel[o.id] = true; else delete state.sel[o.id]; renderOrders(); } })),
        h('td', { class: 'ref' }, o.ref, late ? h('span', { class: 'tag warn', title: 'Nouvelle depuis plus de 2 heures' }, 'À traiter') : null),
        h('td', null, dtf.format(new Date(o.createdAt))),
        h('td', null, o.name, recur ? h('span', { class: 'tag' }, 'Client récurrent · ' + pc[o.phone] + ' commandes') : null, h('span', { class: 'sub' }, o.address.length > 46 ? o.address.slice(0, 46) + '…' : o.address)),
        h('td', null, h('span', { class: 'phone' }, prettyPhone(o.phone))),
        h('td', null, o.city),
        h('td', null, h('span', { class: 'offer-pill o-' + o.qty }, OFFER_NAME[o.qty] || (o.qty + ' flacons')), h('span', { class: 'sub' }, o.total + ' DH')),
        h('td', null, h('span', { class: 'src' }, o.source || 'direct'), h('span', { class: 'sub' }, DEVICE_NAME[o.device || ''] || o.device)),
        h('td', null, sel),
        h('td', null, h('div', { class: 'acts' },
          h('a', { class: 'act', href: 'tel:+' + intl(o.phone) }, 'Appeler'),
          h('a', { class: 'act wa', href: 'https://wa.me/' + intl(o.phone), target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp'),
          h('button', { class: 'act', type: 'button', 'aria-expanded': isOpen ? 'true' : 'false', onclick: function () { state.open[o.id] = !state.open[o.id]; renderOrders(); } }, isOpen ? 'Fermer' : 'Détails'))));
      tb.appendChild(tr);

      if (isOpen) tb.appendChild(detailRow(o, pc));
    });
  }

  function othersList(others) {
    var ul = h('ul', { class: 'others' });
    others.forEach(function (x) {
      ul.appendChild(h('li', null, h('b', null, x.ref), ' · ' + dtf.format(new Date(x.createdAt)) + ' · ' + (OFFER_NAME[x.qty] || x.qty + ' flacons') + ' · ' + x.total + ' DH · ', h('span', { class: 'mini s-' + x.status }, ST[x.status])));
    });
    return ul;
  }
  function metaList(meta) {
    var dl = h('dl', { class: 'meta' });
    meta.forEach(function (m) { dl.appendChild(h('div', null, h('dt', null, m[0]), h('dd', null, m[1]))); });
    return dl;
  }
  function detailRow(o, pc) {
    var fld = function (id, label, val, attrs) { return h('div', { class: 'df' }, h('label', { for: id + o.id }, label), h('input', Object.assign({ type: 'text', id: id + o.id, value: val }, attrs || {}))); };
    var iName = fld('dn-', 'Nom', o.name, { maxlength: '80' });
    var iPhone = fld('dp-', 'Téléphone', prettyPhone(o.phone), { inputmode: 'tel', dir: 'ltr' });
    var iCity = fld('dc-', 'Ville', o.city, { maxlength: '60' });
    var iAddr = fld('da-', 'Adresse', o.address, { maxlength: '250' });
    var err = h('p', { class: 'msg-err small', role: 'alert', hidden: true });
    var note = h('input', { type: 'text', id: 'note-' + o.id, maxlength: '300', value: o.note || '', placeholder: 'Ex. : client rappelé, livraison jeudi' });

    var others = state.orders.filter(function (x) { return x.phone === o.phone && x.id !== o.id; });
    var othersBox = others.length
      ? h('div', null, h('label', null, 'Autres commandes de ce client (' + others.length + ')'), othersList(others))
      : null;

    var meta = [
      ['Reçue le', dtfFull.format(new Date(o.createdAt))],
      ['Offre', (OFFER_NAME[o.qty] || o.qty + ' flacons') + ' · ' + o.total + ' DH'],
      ['Langue', o.lang === 'fr' ? 'français' : 'arabe'],
      ['Source', o.source || 'direct'],
      ['Campagne', o.campaign || '—'],
      ['Appareil', DEVICE_NAME[o.device || ''] || o.device]
    ];
    return h('tr', { class: 'detail' }, h('td', { colspan: '10' },
      h('div', { class: 'detail-grid' },
        h('div', null,
          h('div', { class: 'df-grid' }, iName, iPhone, iCity, iAddr),
          err,
          h('div', { class: 'btns' }, h('button', { class: 'btn', type: 'button', onclick: function () {
            var body = {}, v;
            v = iName.querySelector('input').value; if (v.trim() !== o.name) body.name = v;
            v = iPhone.querySelector('input').value; if (v.replace(/\s+/g, '') !== o.phone) body.phone = v;
            v = iCity.querySelector('input').value; if (v.trim() !== o.city) body.city = v;
            v = iAddr.querySelector('input').value; if (v.trim() !== o.address) body.address = v;
            if (!Object.keys(body).length) { err.textContent = 'Aucune modification.'; err.hidden = false; return; }
            patch(o, body).then(function (r) {
              if (r && r.ok) { flash('Informations de ' + o.ref + ' enregistrées.'); return; }
              var e = (r && r.errors) || {};
              var names = { name: 'nom', phone: 'téléphone (numéro marocain, ex. 0612345678)', city: 'ville', address: 'adresse' };
              err.textContent = 'Vérifiez : ' + Object.keys(e).map(function (k) { return names[k] || k; }).join(', ') + '.';
              err.hidden = false;
            });
          } }, 'Enregistrer les infos')),
          metaList(meta)),
        h('div', null,
          h('label', { for: 'note-' + o.id }, 'Note interne'), note,
          h('div', { class: 'btns' },
            h('button', { class: 'btn', type: 'button', onclick: function () { patch(o, { note: note.value }).then(function () { flash('Note de ' + o.ref + ' enregistrée.'); }); } }, 'Enregistrer la note'),
            h('button', { class: 'btn btn-danger', type: 'button', onclick: function () {
              if (confirm('Supprimer définitivement la commande ' + o.ref + ' ? Cette action est irréversible.')) {
                api('DELETE', '/api/admin/orders/' + o.id).then(function () { delete state.open[o.id]; delete state.sel[o.id]; return refresh(true); });
              }
            } }, 'Supprimer')),
          othersBox))));
  }

  /* ───── Démarrage : session existante ou connexion ───── */
  fetch('/api/admin/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) { if (j.auth) start(); else showLogin(); }).catch(showLogin);
})();
