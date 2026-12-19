(function () {
  var d = document.documentElement;
  d.classList.add('js');
  var l = 'ar';
  try {
    var q = new URLSearchParams(location.search).get('lang');
    l = (q === 'fr' || q === 'ar') ? q : (localStorage.getItem('bm_lang') || 'ar');
  } catch (e) {}
  if (l === 'fr') { d.lang = 'fr'; d.dir = 'ltr'; }
  // sécurité : si le script principal ne démarre pas, on montre tout le contenu
  setTimeout(function () { if (!window.__bm) d.classList.add('no-rv'); }, 3500);
})();
