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

    var form = document.getElementById('orderForm');
    if (form) {
      var once = false;
      form.addEventListener('focusin', function () {
        if (once) return; once = true;
        fbq('track', 'InitiateCheckout', { value: 229, currency: 'MAD', num_items: 1 });
      });
    }

    // Page de remerciement : un seul Purchase par commande, même si la page est rechargée.
    var m = /^\/merci/.test(location.pathname) && /[?&]ref=(BM-\d{4})/.exec(location.search);
    if (m) {
      var key = 'bm_fb_' + m[1];
      try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch (e) {}
      fbq('track', 'Purchase', { value: 229, currency: 'MAD', content_name: 'Body Magic' }, { eventID: m[1] });
    }
  }).catch(function () {});
})();
