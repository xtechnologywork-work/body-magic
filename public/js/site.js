(function () {
  'use strict';
  window.__bm = 1;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var root = document.documentElement;
  var lang = root.lang === 'fr' ? 'fr' : 'ar';

  /* ───── Langue ───── */
  var TITLE = {
    ar: document.title,
    fr: 'Body Magic | Gélules de chlorophylle, paiement à la livraison'
  };
  var metaDesc = $('meta[name="description"]');
  var DESC = {
    ar: metaDesc.getAttribute('content'),
    fr: 'Body Magic : 30 gélules végétales à la chlorophylline, au persil et à la menthe poivrée. 229 DH, livraison gratuite partout au Maroc, paiement à la livraison.'
  };

  function applyLang(l) {
    lang = l;
    root.lang = l;
    root.dir = l === 'fr' ? 'ltr' : 'rtl';
    $$('[data-fr]').forEach(function (el) {
      if (el.dataset.ar === undefined) el.dataset.ar = el.textContent;
      el.textContent = l === 'fr' ? el.dataset.fr : el.dataset.ar;
    });
    [['frAlt', 'alt'], ['frPlaceholder', 'placeholder'], ['frAria', 'aria-label']].forEach(function (p) {
      var attrData = p[0], attr = p[1];
      $$('[data-' + attrData.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); }) + ']').forEach(function (el) {
        if (!el.dataset['orig' + attrData]) el.dataset['orig' + attrData] = el.getAttribute(attr) || '';
        el.setAttribute(attr, l === 'fr' ? el.dataset[attrData] : el.dataset['orig' + attrData]);
      });
    });
    document.title = TITLE[l];
    metaDesc.setAttribute('content', DESC[l]);
    $('#langBtn').textContent = l === 'fr' ? 'العربية' : 'Français';
    try { localStorage.setItem('bm_lang', l); } catch (e) {}
    // messages d'erreur visibles : retraduire
    $$('.err[data-msg],.ok[data-msg]').forEach(function (el) { if (!el.hidden) el.textContent = msg(el); });
  }
  function msg(el) { return lang === 'fr' ? el.dataset.frMsg : el.dataset.msg; }
  $('#langBtn').addEventListener('click', function () { applyLang(lang === 'fr' ? 'ar' : 'fr'); });
  applyLang(lang);

  /* ───── Apparition au scroll ───── */
  var rv = $$('.rv');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    rv.forEach(function (el) { io.observe(el); });
  } else rv.forEach(function (el) { el.classList.add('in'); });

  /* ───── Barre collante (mobile) ───── */
  var sticky = $('#sticky'), heroBtn = $('.hero .btn'), orderSec = $('#commander');
  var heroSeen = true, orderSeen = false;
  function updSticky() { sticky.classList.toggle('show', !heroSeen && !orderSeen); }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { heroSeen = es[0].isIntersecting; updSticky(); }).observe(heroBtn);
    new IntersectionObserver(function (es) { orderSeen = es[0].isIntersecting; updSticky(); }, { threshold: 0.05 }).observe(orderSec);
  }

  /* ───── Origine de la visite (pub Meta, TikTok, Google…), gardée pour la session ───── */
  var attr = (function () {
    var saved = {};
    try { saved = JSON.parse(sessionStorage.getItem('bm_attr') || '{}'); } catch (e) {}
    var q = new URLSearchParams(location.search), src = q.get('utm_source') || '';
    if (!src) src = q.get('fbclid') ? 'facebook' : q.get('ttclid') ? 'tiktok' : q.get('gclid') ? 'google' : '';
    if (!src && document.referrer) {
      try {
        var rh = new URL(document.referrer).hostname.replace(/^www\./, '');
        if (rh && rh !== location.hostname) src = /(^|\.)facebook\.com$/.test(rh) ? 'facebook' : /(^|\.)instagram\.com$/.test(rh) ? 'instagram' : /(^|\.)tiktok\.com$/.test(rh) ? 'tiktok' : /(^|\.)google\./.test(rh) ? 'google' : rh;
      } catch (e) {}
    }
    var cur = { source: src || 'direct', campaign: q.get('utm_campaign') || '' };
    var out = (cur.source === 'direct' && saved.source) ? saved : cur;
    try { sessionStorage.setItem('bm_attr', JSON.stringify(out)); } catch (e) {}
    return out;
  })();

  /* ───── Suivi des visites ───── */
  var vid;
  try { vid = localStorage.getItem('bm_vid'); } catch (e) {}
  if (!vid) {
    vid = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(12)), function (b) { return (b % 36).toString(36); }).join('');
    try { localStorage.setItem('bm_vid', vid); } catch (e) {}
  }
  function track(t) {
    try {
      var body = JSON.stringify({ t: t, vid: vid, lang: lang });
      if (navigator.sendBeacon) navigator.sendBeacon('/api/t', new Blob([body], { type: 'application/json' }));
      else fetch('/api/t', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true });
    } catch (e) {}
  }
  track('view');
  setInterval(function () { if (!document.hidden) track('ping'); }, 15000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) track('ping'); });

  /* ───── Offres (le serveur recalcule toujours le prix) ───── */
  var OFFERS = {
    1: { total: 229, old: 350, ar: 'بودي ماجيك · قارورة واحدة (30 كبسولة)', fr: 'Body Magic · 1 flacon (30 gélules)' },
    2: { total: 298, old: 460, ar: 'بودي ماجيك · قارورتان (60 كبسولة)', fr: 'Body Magic · 2 flacons (60 gélules)' },
    3: { total: 398, old: 687, ar: 'بودي ماجيك · 3 قارورات (90 كبسولة)', fr: 'Body Magic · 3 flacons (90 gélules)' }
  };
  var qty = 1, busy = false;
  function setText(el, ar, fr) {
    el.dataset.ar = ar; el.setAttribute('data-fr', fr);
    el.textContent = lang === 'fr' ? fr : ar;
  }
  function submitText() {
    var t = OFFERS[qty].total;
    return { ar: 'تأكيد الطلب · ' + t + ' درهم', fr: 'Confirmer la commande · ' + t + ' DH' };
  }
  function renderOffer() {
    var o = OFFERS[qty];
    window.__bmOffer = { qty: qty, total: o.total };
    $$('input[name="offer"]').forEach(function (r) { r.checked = Number(r.value) === qty; });
    setText($('#sumName'), o.ar, o.fr);
    $('#sumOld').textContent = o.old;
    $('#sumNew').textContent = o.total;
    var st = submitText();
    if (!busy) setText($('#submitBtn').firstElementChild, st.ar, st.fr);
    var up = $('#upsell'), next = OFFERS[qty + 1];
    if (next) {
      var diff = next.total - o.total;
      up.hidden = false;
      setText($('#upsellTxt'),
        qty === 1 ? 'أضيفي قارورة ثانية بـ ' + diff + ' درهم فقط' : 'أضيفي قارورة ثالثة بـ ' + diff + ' درهم فقط',
        qty === 1 ? 'Ajoutez un 2e flacon pour seulement ' + diff + ' DH' : 'Ajoutez un 3e flacon pour seulement ' + diff + ' DH');
    } else up.hidden = true;
    var sp = $('.summary'); sp.classList.remove('pop'); void sp.offsetWidth; sp.classList.add('pop');
  }
  function pick(n) { if (OFFERS[n]) { qty = n; renderOffer(); } }
  $$('input[name="offer"]').forEach(function (r) { r.addEventListener('change', function () { pick(Number(r.value)); }); });
  $('#upsell').addEventListener('click', function () { pick(qty + 1); });
  $$('[data-pick]').forEach(function (a) { a.addEventListener('click', function () { pick(Number(a.dataset.pick)); }); });

  /* ───── Formulaire ───── */
  var form = $('#orderForm');
  var F = {
    name: $('#f-name'), phone: $('#f-phone'), phone2: $('#f-phone2'),
    city: $('#f-city'), address: $('#f-address')
  };
  var started = false;
  $$('input,textarea', form).forEach(function (el) {
    el.addEventListener('focus', function () { if (!started) { started = true; track('form'); } });
  });

  function normPhone(raw) {
    var s = String(raw || '')
      .replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x660); })
      .replace(/[\u06f0-\u06f9]/g, function (c) { return String(c.charCodeAt(0) - 0x6f0); })
      .replace(/[\s.\-()]/g, '');
    if (s.indexOf('+212') === 0) s = '0' + s.slice(4);
    else if (s.indexOf('00212') === 0) s = '0' + s.slice(5);
    else if (s.indexOf('212') === 0 && s.length === 12) s = '0' + s.slice(3);
    return /^0[5-7]\d{8}$/.test(s) ? s : null;
  }
  var tidy = function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); };

  function setErr(key, on) {
    var el = $('#e-' + key);
    var field = el.closest('.field');
    el.hidden = !on;
    if (on) el.textContent = msg(el);
    field.classList.toggle('bad', on);
    var input = F[key];
    if (on) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  }
  function setOk(on) {
    var el = $('#ok-phone2');
    el.hidden = !on;
    if (on) el.textContent = msg(el);
    F.phone2.closest('.field').classList.toggle('good', on);
  }

  var checks = {
    name: function () { var v = tidy(F.name.value); return v.length >= 3 && /\p{L}.*\p{L}/u.test(v); },
    phone: function () { return !!normPhone(F.phone.value); },
    phone2: function () { var a = normPhone(F.phone.value), b = normPhone(F.phone2.value); return !!b && a === b; },
    city: function () { return tidy(F.city.value).length >= 2; },
    address: function () { return tidy(F.address.value).length >= 3; }
  };
  var order = ['name', 'phone', 'phone2', 'city', 'address'];

  function validate(key) {
    var okk = checks[key]();
    setErr(key, !okk);
    if (key === 'phone2') setOk(okk);
    return okk;
  }
  order.forEach(function (k) {
    F[k].addEventListener('blur', function () { if (F[k].value !== '' || F[k].dataset.touched) { F[k].dataset.touched = '1'; validate(k); } });
    F[k].addEventListener('input', function () { if (F[k].dataset.touched) validate(k); });
  });

  // phone2 : contrôle en direct, sans coller
  ['paste', 'drop'].forEach(function (ev) { F.phone2.addEventListener(ev, function (e) { e.preventDefault(); }); });
  F.phone2.addEventListener('input', function () {
    var a = normPhone(F.phone.value), b = normPhone(F.phone2.value);
    if (!F.phone2.value) { setErr('phone2', false); setOk(false); return; }
    if (b && a === b) { setErr('phone2', false); setOk(true); }
    else if (F.phone2.value.replace(/\D/g, '').length >= 10) { F.phone2.dataset.touched = '1'; setErr('phone2', true); setOk(false); }
    else { setErr('phone2', false); setOk(false); }
  });
  F.phone.addEventListener('input', function () { if (F.phone2.value) F.phone2.dispatchEvent(new Event('input')); });

  var btn = $('#submitBtn'), eForm = $('#e-form');
  renderOffer();
  var lastDone = null;
  var T = {
    sending: { ar: 'جارٍ الإرسال…', fr: 'Envoi en cours…' },
    net: { ar: 'تعذّر إرسال الطلب. تحققي من الاتصال وحاولي مرة أخرى.', fr: 'Envoi impossible. Vérifiez votre connexion et réessayez.' },
    rate: { ar: 'محاولات كثيرة. حاولي مرة أخرى بعد قليل.', fr: 'Trop de tentatives. Réessayez dans un instant.' }
  };

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) return;
    eForm.hidden = true;
    var firstBad = null;
    order.forEach(function (k) { F[k].dataset.touched = '1'; if (!validate(k) && !firstBad) firstBad = F[k]; });
    if (firstBad) { firstBad.focus(); return; }

    busy = true;
    btn.disabled = true;
    var label = btn.firstElementChild;
    var prev = label.textContent;
    label.removeAttribute('data-fr');
    label.textContent = T.sending[lang];

    var payload = {
      name: tidy(F.name.value), phone: F.phone.value, phone2: F.phone2.value,
      city: tidy(F.city.value), address: tidy(F.address.value),
      website: form.elements.website.value, lang: lang, offer: qty,
      source: attr.source, campaign: attr.campaign
    };
    fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); })
      .then(function (res) {
        if (res.s === 200 || res.s === 201) {
          lastDone = { name: payload.name, phone: normPhone(payload.phone), ref: res.j.ref, qty: res.j.qty || qty, total: res.j.total || OFFERS[qty].total };
          showDone();
        } else if (res.s === 422 && res.j.errors) {
          Object.keys(res.j.errors).forEach(function (k) { if (F[k]) { F[k].dataset.touched = '1'; setErr(k, true); } });
          var k0 = order.filter(function (k) { return res.j.errors[k]; })[0];
          if (k0) F[k0].focus();
        } else {
          eForm.textContent = res.s === 429 ? T.rate[lang] : T.net[lang];
          eForm.hidden = false;
        }
      })
      .catch(function () { eForm.textContent = T.net[lang]; eForm.hidden = false; })
      .then(function () {
        busy = false; btn.disabled = false;
        var st = submitText();
        setText(label, st.ar, st.fr);
      });
  });

  function showDone() {
    // Page de remerciement dédiée. Nom et téléphone passent par sessionStorage, jamais par l'URL.
    try { sessionStorage.setItem('bm_last', JSON.stringify(lastDone)); } catch (e) {}
    location.href = '/merci?ref=' + encodeURIComponent(lastDone.ref);
  }
})();


/* bm-gallery : vignettes du produit */
(function () {
  var main = document.querySelector('.hero-pic > img');
  var ths = document.querySelectorAll('.thumbs .th');
  if (!main || !ths.length) return;
  Array.prototype.forEach.call(ths, function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(ths, function (x) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
      b.classList.add('on'); b.setAttribute('aria-pressed', 'true');
      main.removeAttribute('srcset'); main.removeAttribute('sizes');
      main.src = b.getAttribute('data-src');
    });
  });
})();
