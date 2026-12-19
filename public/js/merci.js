(function () {
  'use strict';
  window.__bm = 1;
  var $ = function (s) { return document.querySelector(s); };
  var root = document.documentElement;
  var lang = root.lang === 'fr' ? 'fr' : 'ar';

  // Sans référence valide, la page n'a pas de raison d'être : retour à l'accueil.
  var ref = new URLSearchParams(location.search).get('ref') || '';
  if (!/^BM-\d{4}$/.test(ref)) { location.replace('/'); return; }
  $('#tRef').textContent = ref;

  var info = {};
  try { info = JSON.parse(sessionStorage.getItem('bm_last') || '{}'); } catch (e) {}
  if (info.ref !== ref) info = {};
  var iso = function (t) { return '\u2068' + t + '\u2069'; };
  var first = info.name ? String(info.name).split(' ')[0] : '';

  if (info.name) $('#sName').textContent = info.name;
  if (info.phone) $('#sPhone').textContent = info.phone;
  var OFFER_TXT = {
    1: { ar: 'قارورة واحدة (30 كبسولة)', fr: '1 flacon (30 gélules)' },
    2: { ar: 'قارورتان (60 كبسولة)', fr: '2 flacons (60 gélules)' },
    3: { ar: '3 قارورات (90 كبسولة)', fr: '3 flacons (90 gélules)' }
  };
  var offerTxt = OFFER_TXT[info.qty];
  if (offerTxt) { $('#rOffer').hidden = false; }
  // Le total vient de la réponse du serveur ; sans lui (autre appareil), on ne montre pas un montant faux.
  if (info.total) $('#sTotal').textContent = info.total;
  else $('.total').hidden = true;

  var TITLE = { ar: 'شكرًا لطلبك | بودي ماجيك', fr: 'Merci pour votre commande | Body Magic' };
  function apply(l) {
    lang = l;
    root.lang = l; root.dir = l === 'fr' ? 'ltr' : 'rtl';
    document.querySelectorAll('[data-fr]').forEach(function (el) {
      if (el.dataset.ar === undefined) el.dataset.ar = el.textContent;
      el.textContent = l === 'fr' ? el.dataset.fr : el.dataset.ar;
    });
    if (first) {
      $('#tTitle').textContent = l === 'fr' ? 'Merci ' + iso(first) + ', votre commande est reçue' : 'شكرًا ' + iso(first) + '، تم استلام طلبك';
    }
    if (offerTxt) $('#sOffer').textContent = offerTxt[l];
    document.title = TITLE[l];
    $('#langBtn').textContent = l === 'fr' ? 'العربية' : 'Français';
    try { localStorage.setItem('bm_lang', l); } catch (e) {}
  }
  $('#langBtn').addEventListener('click', function () { apply(lang === 'fr' ? 'ar' : 'fr'); });
  apply(lang);
  // Conversion : ajoutez ici votre événement Pixel / TikTok (ex. fbq('track','Purchase',{value:229,currency:'MAD'}))
})();
