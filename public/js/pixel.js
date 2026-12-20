(function () {
  'use strict';
  // Pixel Facebook : ne fait rien tant que FB_PIXEL_ID n'est pas défini côté serveur.
  fetch('/api/config', { credentials: 'omit' }).then(function (r) { return r.json(); }).then(function (c) {
    if (!c || !c.pixel) return;
    /* eslint-disable */
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
    /* eslint-enable */
    fbq('init', c.pixel);
    fbq('track', 'PageView');

    // Produit 1 = page d'accueil, produit 2 = /v2 (envoyé aussi dans content_ids pour séparer les audiences).
    var product = /^\/v2(\/|$)/.test(location.pathname) ? 'v2' : 'v1';
    var pid = 'body-magic-' + product;
    var form = document.getElementById('orderForm');
    if (form) {
      var first = window.__bmOffer || { qty: 1, total: 229 };
      fbq('track', 'ViewContent', { content_ids: [pid], content_type: 'product', content_name: 'Body Magic', value: first.total, currency: 'MAD' });
      var once = false;
      form.addEventListener('focusin', function () {
        if (once) return; once = true;
        var cur = window.__bmOffer || { qty: 1, total: 229 };
        fbq('track', 'InitiateCheckout', { value: cur.total, currency: 'MAD', num_items: cur.qty, content_ids: [pid], content_type: 'product' });
      });
    }

    // Page de remerciement : un seul Purchase par commande, même si la page est rechargée.
    var m = /^\/merci/.test(location.pathname) && /[?&]ref=(BM-\d{4})/.exec(location.search);
    if (m) {
      var key = 'bm_fb_' + m[1];
      try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch (e) {}
      var last = {};
      try { last = JSON.parse(sessionStorage.getItem('bm_last') || '{}'); } catch (e) {}
      if (last.ref !== m[1]) last = {};
      var lp = 'body-magic-' + (last.product === 'v2' ? 'v2' : 'v1');
      fbq('track', 'Purchase', { value: last.total || 229, currency: 'MAD', content_name: 'Body Magic', content_ids: [lp], content_type: 'product', num_items: last.qty || 1 }, { eventID: m[1] });
    }
  }).catch(function () {});
})();
