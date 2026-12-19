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

  var state = { sig: '', sum: null, orders: [], filter: 'all', offer: 'all', q: '', open: {}, range: 'today', lastTotal: null, timer: null };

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
    renderChips();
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
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': key === 'views' ? 'Vues par jour' : 'Commandes par jour' });
    svg.appendChild(svgEl('line', { x1: 0, x2: W, y1: H - padB, y2: H - padB, stroke: '#e4e4e7', 'stroke-width': 2 }));
    series.forEach(function (d, i) {
      var v = d[key];
      var bh = v ? Math.max(3, ((H - padB - padT) * v) / max) : 0;
      var x = i * slot + (slot - bw) / 2;
      var g = svgEl('g', { class: 'bar' });
      var title = svgEl('title'); title.textContent = d.day.split('-').reverse().join('/') + ' : ' + v + (key === 'views' ? ' vues, ' + d.visitors + ' visiteurs' : ' commande' + (v > 1 ? 's' : ''));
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
  var OFFER_NAME = { 1: '1 flacon', 2: '2 flacons', 3: '3 flacons' };
  function renderOffers() {
    var s = state.sum, ul = clear($('#offer-bars'));
    var max = Math.max.apply(null, s.offers.map(function (o) { return o.n; }).concat([1]));
    s.offers.forEach(function (o) {
      ul.appendChild(h('li', null,
        h('button', { class: 'row', type: 'button', onclick: function () { state.offer = String(o.qty); $('#offerFilter').value = state.offer; renderOrders(); $('#orders-h').scrollIntoView({ behavior: 'smooth' }); } },
          h('span', null, OFFER_NAME[o.qty] + ' · ' + o.price + ' DH' + (o.qty === 2 ? ' (best seller)' : '')),
          h('b', null, o.n + ' · ' + pct(o.share))),
        h('div', { class: 'track' }, h('i', { style: 'width:' + (o.n / max) * 100 + '%' })),
        h('p', { class: 'muted small' }, 'Chiffre d’affaires : ' + fmt(o.revenue) + ' DH')));
    });
    $('#offer-note').textContent = 'Le chiffre d’affaires exclut les commandes annulées et retournées.';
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

  /* ───── Commandes ───── */
  function renderChips() {
    var s = state.sum, box = clear($('#chips'));
    var items = [['all', 'Toutes', s.orders.total]].concat(ORDER_ST.map(function (k) { return [k, ST[k], s.byStatus[k] || 0]; }));
    items.forEach(function (it) {
      box.appendChild(h('button', { type: 'button', class: 'chip' + (state.filter === it[0] ? ' on' : ''), 'aria-pressed': state.filter === it[0] ? 'true' : 'false', onclick: function () { state.filter = it[0]; renderChips(); renderOrders(); } },
        it[1], h('b', null, it[2])));
    });
  }
  $('#offerFilter').addEventListener('change', function (e) { state.offer = e.target.value; renderOrders(); });
  $('#search').addEventListener('input', function (e) { state.q = e.target.value.trim().toLowerCase(); renderOrders(); });

  function filtered() {
    return state.orders.filter(function (o) {
      if (state.filter !== 'all' && o.status !== state.filter) return false;
      if (state.offer !== 'all' && String(o.qty) !== state.offer) return false;
      if (!state.q) return true;
      return (o.name + ' ' + o.phone + ' ' + o.city + ' ' + o.ref + ' ' + o.address).toLowerCase().indexOf(state.q) !== -1;
    });
  }
  function intl(phone) { return '212' + phone.slice(1); }
  function prettyPhone(p) { return p.replace(/(\d{2})(?=\d)/g, '$1 '); }

  function patch(o, body) {
    return api('PATCH', '/api/admin/orders/' + o.id, body).then(function (r) {
      if (r.ok) { Object.assign(o, r.order); return refresh(false); }
    });
  }

  function renderOrders() {
    var list = filtered(), tb = clear($('#rows'));
    $('#empty').hidden = list.length > 0;
    $('#tbl').hidden = list.length === 0;
    if (!list.length && state.orders.length) $('#empty').textContent = 'Aucune commande ne correspond à ce filtre.';
    else $('#empty').textContent = 'Aucune commande pour le moment. Les commandes passées sur la page apparaîtront ici.';
    var now = Date.now();

    list.forEach(function (o) {
      var sel = h('select', { class: 'status s-' + o.status, 'aria-label': 'Statut de la commande ' + o.ref, onchange: function (e) {
        e.target.className = 'status s-' + e.target.value;
        patch(o, { status: e.target.value });
      } });
      ORDER_ST.forEach(function (k) { var op = h('option', { value: k }, ST[k]); if (k === o.status) op.selected = true; sel.appendChild(op); });

      var isOpen = !!state.open[o.id];
      var tr = h('tr', { class: 'order' + (o.status === 'new' && now - o.createdAt < 600000 ? ' new-row' : '') },
        h('td', { class: 'ref' }, o.ref),
        h('td', null, dtf.format(new Date(o.createdAt))),
        h('td', null, o.name, h('span', { class: 'sub' }, o.address.length > 46 ? o.address.slice(0, 46) + '…' : o.address)),
        h('td', null, h('span', { class: 'phone' }, prettyPhone(o.phone))),
        h('td', null, o.city),
        h('td', null, h('span', { class: 'offer-pill o-' + o.qty }, OFFER_NAME[o.qty] || (o.qty + ' flacons')), h('span', { class: 'sub' }, o.total + ' DH')),
        h('td', null, sel),
        h('td', null, h('div', { class: 'acts' },
          h('a', { class: 'act', href: 'tel:+' + intl(o.phone) }, 'Appeler'),
          h('a', { class: 'act wa', href: 'https://wa.me/' + intl(o.phone), target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp'),
          h('button', { class: 'act', type: 'button', 'aria-expanded': isOpen ? 'true' : 'false', onclick: function () { state.open[o.id] = !state.open[o.id]; renderOrders(); } }, isOpen ? 'Fermer' : 'Détails'))));
      tb.appendChild(tr);

      if (isOpen) {
        var note = h('input', { type: 'text', id: 'note-' + o.id, maxlength: '300', value: o.note || '', placeholder: 'Ex. : client rappelé, livraison jeudi' });
        tb.appendChild(h('tr', { class: 'detail' }, h('td', { colspan: '8' },
          h('div', { class: 'detail-grid' },
            h('div', null,
              h('label', null, 'Adresse complète'), h('p', null, o.address),
              h('p', { class: 'muted small' }, 'Commande reçue le ' + dtfFull.format(new Date(o.createdAt)) + ' · langue : ' + (o.lang === 'fr' ? 'français' : 'arabe') + ' · offre : ' + (OFFER_NAME[o.qty] || o.qty + ' flacons') + ' · total : ' + o.total + ' DH')),
            h('div', null,
              h('label', { for: 'note-' + o.id }, 'Note interne'), note,
              h('div', { class: 'btns' },
                h('button', { class: 'btn', type: 'button', onclick: function () { patch(o, { note: note.value }); } }, 'Enregistrer la note'),
                h('button', { class: 'btn btn-danger', type: 'button', onclick: function () {
                  if (confirm('Supprimer définitivement la commande ' + o.ref + ' ? Cette action est irréversible.')) {
                    api('DELETE', '/api/admin/orders/' + o.id).then(function () { delete state.open[o.id]; return refresh(true); });
                  }
                } }, 'Supprimer')))))));
      }
    });
  }

  /* ───── Démarrage : session existante ou connexion ───── */
  fetch('/api/admin/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) { if (j.auth) start(); else showLogin(); }).catch(showLogin);
})();
