(function () {
  'use strict';
  window.__bm = 1;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ───── 1. Mobile Gallery & Thumbnails Sync ───── */
  var slider = $('#bmSlides');
  var slides = $$('.bm-slide', slider);
  var thumbs = $$('.bm-thumb');
  var thumbsWrap = $('#bmThumbsWrap');

  function setActiveThumb(idx) {
    thumbs.forEach(function (t, i) {
      var on = i === idx;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on && thumbsWrap) {
        var targetLeft = t.offsetLeft - (thumbsWrap.clientWidth / 2) + (t.clientWidth / 2);
        thumbsWrap.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
      }
    });
  }

  thumbs.forEach(function (btn, idx) {
    btn.addEventListener('click', function () {
      if (!slider || !slides[idx]) return;
      slider.scrollTo({ left: slides[idx].offsetLeft, behavior: 'smooth' });
      setActiveThumb(idx);
    });
  });

  if (slider && slides.length) {
    var scrollTimer = null;
    slider.addEventListener('scroll', function () {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(function () {
        var w = slider.clientWidth || 1;
        var idx = Math.round(slider.scrollLeft / w);
        if (idx >= 0 && idx < thumbs.length) setActiveThumb(idx);
      }, 60);
    }, { passive: true });
  }

  /* ───── 2. Scroll Reveal Sections (Comparison, Study Bars, FAQ) ───── */
  var revealTargets = $$('.js-reveal');
  if ('IntersectionObserver' in window) {
    var revealIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealIO.unobserve(entry.target);
        }
      });
    }, { threshold: 0.14 });
    revealTargets.forEach(function (el) { revealIO.observe(el); });
  } else {
    revealTargets.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ───── 3. Sticky Bottom CTA Bar ───── */
  var sticky = $('#esSticky');
  var formBox = $('#easysell');
  if (sticky && formBox && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      var visible = entries[0].isIntersecting;
      sticky.classList.toggle('is-shown', !visible);
    }, { threshold: 0.08 }).observe(formBox);
  }
  var stickyBtn = $('#esStickyBtn');
  if (stickyBtn && formBox) {
    stickyBtn.addEventListener('click', function (e) {
      e.preventDefault();
      formBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /* ───── 4. Review Form Toggle ───── */
  var reviewToggle = $('#toggleReviewBtn');
  var reviewForm = $('#ma-review-form');
  var reviewSubmit = $('#submitReviewBtn');
  var reviewThanks = $('#reviewThanks');
  if (reviewToggle && reviewForm) {
    reviewToggle.addEventListener('click', function () {
      reviewForm.hidden = !reviewForm.hidden;
    });
  }
  if (reviewSubmit && reviewThanks) {
    reviewSubmit.addEventListener('click', function () {
      reviewThanks.hidden = false;
    });
  }

  /* ───── 5. Ad Attribution & Analytics (/api/t) ───── */
  var attr = (function () {
    var saved = {};
    try { saved = JSON.parse(sessionStorage.getItem('bm_attr') || '{}'); } catch (e) {}
    var q = new URLSearchParams(location.search), src = q.get('utm_source') || '';
    if (!src) src = q.get('fbclid') ? 'facebook' : q.get('ttclid') ? 'tiktok' : q.get('gclid') ? 'google' : '';
    if (!src && document.referrer) {
      try {
        var rh = new URL(document.referrer).hostname.replace(/^www\./, '');
        if (rh && rh !== location.hostname) {
          src = /(^|\.)facebook\.com$/.test(rh) ? 'facebook'
            : /(^|\.)instagram\.com$/.test(rh) ? 'instagram'
            : /(^|\.)tiktok\.com$/.test(rh) ? 'tiktok'
            : /(^|\.)google\./.test(rh) ? 'google' : rh;
        }
      } catch (e) {}
    }
    var cur = { source: src || 'direct', campaign: q.get('utm_campaign') || '' };
    var out = (cur.source === 'direct' && saved.source) ? saved : cur;
    try { sessionStorage.setItem('bm_attr', JSON.stringify(out)); } catch (e) {}
    return out;
  })();

  var vid;
  try { vid = localStorage.getItem('bm_vid'); } catch (e) {}
  if (!vid) {
    vid = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(12)), function (b) { return (b % 36).toString(36); }).join('');
    try { localStorage.setItem('bm_vid', vid); } catch (e) {}
  }
  function track(t) {
    try {
      var body = JSON.stringify({ t: t, vid: vid, lang: 'ar' });
      if (navigator.sendBeacon) navigator.sendBeacon('/api/t', new Blob([body], { type: 'application/json' }));
      else fetch('/api/t', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true });
    } catch (e) {}
  }
  track('view');
  setInterval(function () { if (!document.hidden) track('ping'); }, 15000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) track('ping'); });

  /* ───── 6. EasySell Quantity Offers (3 preselected, just like original) ───── */
  var OFFERS = {
    1: { qty: 1, total: 229, old: 249 },
    2: { qty: 2, total: 299, old: 498 },
    3: { qty: 3, total: 349, old: 747 }
  };
  var qty = 3;
  var cards = $$('.es-qo-card');

  function selectOffer(n) {
    if (!OFFERS[n]) return;
    qty = n;
    window.__bmOffer = { qty: qty, total: OFFERS[qty].total };
    cards.forEach(function (card) {
      var r = $('input[type="radio"]', card);
      var on = Number(r.value) === qty;
      r.checked = on;
      card.classList.toggle('is-selected', on);
    });
  }

  cards.forEach(function (card) {
    card.addEventListener('click', function () {
      var r = $('input[type="radio"]', card);
      if (r) selectOffer(Number(r.value));
    });
  });
  selectOffer(3);

  /* ───── 7. COD Order Form Validation & Submission (/api/orders) ───── */
  var form = $('#orderForm');
  var F = {
    name: $('#f-name'),
    city: $('#f-city'),
    address: $('#f-address'),
    phone: $('#f-phone')
  };
  var order = ['name', 'city', 'address', 'phone'];
  var started = false;
  var busy = false;

  $$('input', form).forEach(function (el) {
    el.addEventListener('focus', function () {
      if (!started) { started = true; track('form'); }
    });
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

  function tidy(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  var checks = {
    name: function () { var v = tidy(F.name.value); return v.length >= 3 && /\p{L}.*\p{L}/u.test(v); },
    city: function () { return tidy(F.city.value).length >= 2; },
    address: function () { return tidy(F.address.value).length >= 3; },
    phone: function () { return !!normPhone(F.phone.value); }
  };

  function setErr(key, on) {
    var errEl = $('#e-' + key);
    var group = F[key].closest('.es-field-group');
    if (errEl) errEl.hidden = !on;
    if (group) group.classList.toggle('has-error', on);
    if (on) F[key].setAttribute('aria-invalid', 'true');
    else F[key].removeAttribute('aria-invalid');
  }

  function validate(key) {
    var ok = checks[key]();
    setErr(key, !ok);
    return ok;
  }

  order.forEach(function (k) {
    F[k].addEventListener('blur', function () {
      if (F[k].value !== '' || F[k].dataset.touched) {
        F[k].dataset.touched = '1';
        validate(k);
      }
    });
    F[k].addEventListener('input', function () {
      if (F[k].dataset.touched) validate(k);
    });
  });

  var submitBtn = $('#submitBtn');
  var submitTxt = $('#submitBtnTxt');
  var eForm = $('#e-form');

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) return;
    eForm.hidden = true;

    var firstBad = null;
    order.forEach(function (k) {
      F[k].dataset.touched = '1';
      if (!validate(k) && !firstBad) firstBad = F[k];
    });
    if (firstBad) { firstBad.focus(); return; }

    busy = true;
    submitBtn.disabled = true;
    submitTxt.textContent = 'جارٍ تسجيل الطلب...';

    var cleanPhone = normPhone(F.phone.value) || F.phone.value;
    var payload = {
      name: tidy(F.name.value),
      phone: cleanPhone,
      phone2: cleanPhone,
      city: tidy(F.city.value),
      address: tidy(F.address.value),
      website: form.elements.website ? form.elements.website.value : '',
      lang: 'ar',
      offer: qty,
      page: 'v2',
      source: attr.source,
      campaign: attr.campaign
    };

    fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; });
      })
      .then(function (res) {
        if (res.s === 200 || res.s === 201) {
          var lastDone = {
            name: payload.name,
            phone: cleanPhone,
            ref: res.j.ref,
            qty: res.j.qty || qty,
            total: res.j.total || OFFERS[qty].total,
            product: 'v2'
          };
          try {
            localStorage.setItem('bm_lang', 'ar');
            sessionStorage.setItem('bm_last', JSON.stringify(lastDone));
          } catch (err) {}
          location.href = '/merci?ref=' + encodeURIComponent(lastDone.ref);
        } else if (res.s === 422 && res.j.errors) {
          Object.keys(res.j.errors).forEach(function (k) {
            var fk = k === 'phone2' ? 'phone' : k;
            if (F[fk]) { F[fk].dataset.touched = '1'; setErr(fk, true); }
          });
          var firstKey = order.filter(function (k) { return res.j.errors[k] || (k === 'phone' && res.j.errors.phone2); })[0];
          if (firstKey) F[firstKey].focus();
        } else {
          eForm.textContent = res.s === 429
            ? 'محاولات كثيرة. يرجى الانتظار قليلاً والمحاولة مرة أخرى.'
            : 'تعذّر إرسال الطلب. تحقق من الاتصال وحاول مرة أخرى.';
          eForm.hidden = false;
        }
      })
      .catch(function () {
        eForm.textContent = 'تعذّر إرسال الطلب. تحقق من الاتصال وحاول مرة أخرى.';
        eForm.hidden = false;
      })
      .then(function () {
        busy = false;
        submitBtn.disabled = false;
        submitTxt.textContent = 'اطلب الآن — الدفع عند الاستلام';
      });
  });
})();
