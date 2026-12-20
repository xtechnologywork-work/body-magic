'use strict';
// Scan complet de l'API : node test/e2e.js [http://localhost:3100]
const BASE = process.argv[2] || 'http://localhost:3100';
const USER = process.env.ADMIN_USER || 'superadmin';
const PASS = process.env.ADMIN_PASSWORD || '';
if (!PASS) { console.error('Définissez ADMIN_PASSWORD (ex. : set -a; . ./.env; set +a)'); process.exit(2); }
let pass = 0, fail = 0, cookie = '';
const ok = (c, m, extra) => { if (c) pass++; else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); } };
const J = { 'Content-Type': 'application/json' };
async function call(method, path, body, headers = {}) {
  const r = await fetch(BASE + path, { method, headers: { ...(body !== undefined ? J : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined, redirect: 'manual' });
  let j = null; const t = await r.text(); try { j = JSON.parse(t); } catch {}
  return { s: r.status, j, t, h: r.headers };
}
const rnd = () => '06' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const good = (o = {}) => { const p = rnd(); return { name: 'Salma El Idrissi', phone: p, phone2: p, city: 'Casablanca', address: 'Rue 5 numero 12 Maarif', lang: 'ar', ...o }; };

(async () => {
  console.log('→ Pages');
  for (const p of ['/', '/merci?ref=BM-0001', '/admin', '/css/site.css', '/js/site.js', '/js/merci.js', '/js/pixel.js', '/img/mint-640.8bee4308.webp', '/og.jpg', '/fonts/inter-latin.woff2']) {
    const r = await call('GET', p); ok(r.s === 200, 'GET ' + p, r.s);
  }
  ok((await call('GET', '/../server.js')).s !== 200, 'traversal');
  ok((await call('GET', '/%2e%2e/server.js')).s !== 200, 'traversal encoded');
  ok((await call('GET', '/.env')).s === 404, '.env non servi');
  ok((await call('GET', '/data/secret.key')).s === 404, 'data non servi');

  console.log('→ Sécurité admin');
  ok((await call('GET', '/api/admin/summary')).s === 401, 'summary sans login = 401');
  ok((await call('GET', '/api/admin/orders')).s === 401, 'orders sans login = 401');
  ok((await call('GET', '/api/admin/export.csv')).s === 401, 'csv sans login = 401');
  ok((await call('DELETE', '/api/admin/orders/aaaaaaaaaaaa')).s === 401, 'delete sans login = 401');
  ok((await call('POST', '/api/admin/login', { user: USER, password: 'faux' })).s === 401, 'mauvais mdp = 401');
  ok((await call('POST', '/api/admin/login', { user: 'root', password: PASS })).s === 401, 'mauvais user = 401');
  ok((await call('POST', '/api/admin/login', { password: PASS })).s === 401, 'sans user = 401');
  ok((await call('GET', '/api/admin/me')).j.auth === false, 'me = false avant login');
  const lg = await fetch(BASE + '/api/admin/login', { method: 'POST', headers: J, body: JSON.stringify({ user: USER, password: PASS }) });
  ok(lg.status === 200, 'login ok', lg.status);
  cookie = (lg.headers.get('set-cookie') || '').split(';')[0];
  ok(/HttpOnly/i.test(lg.headers.get('set-cookie') || ''), 'cookie HttpOnly');
  ok((await call('GET', '/api/admin/me')).j.auth === true, 'me = true après login');
  const forged = cookie; cookie = 'bm_admin=' + encodeURIComponent('9999999999999.deadbeef');
  ok((await call('GET', '/api/admin/summary')).s === 401, 'cookie falsifié refusé'); cookie = forged;

  console.log('→ Commande valide');
  const before = (await call('GET', '/api/admin/summary')).j;
  const o1 = good();
  const r1 = await call('POST', '/api/orders', o1);
  ok(r1.s === 201 && /^BM-\d{4}$/.test(r1.j.ref), 'création 201', r1);
  const list = (await call('GET', '/api/admin/orders')).j.items;
  const mine = list.find((o) => o.ref === r1.j.ref);
  ok(!!mine, 'la commande apparaît dans le dashboard');
  ok(mine && mine.name === o1.name && mine.phone === o1.phone && mine.city === o1.city && mine.address === o1.address && mine.total === 229 && mine.status === 'new', 'données exactes', mine);
  const after = (await call('GET', '/api/admin/summary')).j;
  ok(after.orders.total === before.orders.total + 1, 'compteur total +1', [before.orders.total, after.orders.total]);
  ok(after.orders.today === before.orders.today + 1, 'compteur aujourd\'hui +1');
  ok(after.byStatus.new === before.byStatus.new + 1, 'statut new +1');

  console.log('→ Anti double envoi');
  const r2 = await call('POST', '/api/orders', o1);
  ok(r2.s === 200 && r2.j.duplicate && r2.j.ref === r1.j.ref, 'doublon = même ref', r2);
  const other = await call('POST', '/api/orders', { ...o1, name: 'Autre Personne', address: 'Autre adresse 25 Agdal' });
  ok(other.s === 201 && other.j.ref !== r1.j.ref, 'même téléphone, autre client = NOUVELLE commande', other);
  const par = await Promise.all([1, 2, 3, 4].map(() => call('POST', '/api/orders', good({ phone: '0677000011', phone2: '0677000011' }))));
  const refs = new Set(par.map((x) => x.j.ref));
  ok(refs.size === 1, 'requêtes simultanées = 1 seule commande', [...refs]);

  console.log('→ Offres (1 / 2 / 3 flacons)');
  const sum0 = (await call('GET', '/api/admin/summary')).j;
  const ofr = async (offer, extra) => call('POST', '/api/orders', good({ offer, ...(extra || {}) }));
  const a1 = await ofr(undefined);
  ok(a1.s === 201 && a1.j.qty === 1 && a1.j.total === 229, 'sans offre = 1 flacon 229', a1);
  const a2 = await ofr(2);
  ok(a2.s === 201 && a2.j.qty === 2 && a2.j.total === 298, 'offre 2 = 298 DH', a2);
  const a3 = await ofr('3');
  ok(a3.s === 201 && a3.j.qty === 3 && a3.j.total === 398, 'offre 3 = 398 DH', a3);
  const forgedP = await ofr(2, { total: 1, price: 1, qty: 3 });
  ok(forgedP.s === 201 && forgedP.j.total === 298 && forgedP.j.qty === 2, 'prix envoyé par le navigateur ignoré', forgedP);
  for (const badOffer of [0, 4, 7, -1, 1.5, 'abc', {}]) {
    const r = await ofr(badOffer);
    ok(r.s === 422 && r.j.errors && r.j.errors.offer, 'offre invalide refusée : ' + JSON.stringify(badOffer), r);
  }
  const lst = (await call('GET', '/api/admin/orders')).j.items;
  const f2 = lst.find((o) => o.ref === a2.j.ref), f3 = lst.find((o) => o.ref === a3.j.ref);
  ok(f2 && f2.qty === 2 && f2.total === 298 && f2.price === 149, 'CRM : commande 2 flacons (qty, total)', f2);
  ok(f3 && f3.qty === 3 && f3.total === 398, 'CRM : commande 3 flacons (qty, total)', f3);
  const dup = { ...good({ phone: '0677000022', phone2: '0677000022' }) };
  const d1 = await call('POST', '/api/orders', { ...dup, offer: 2 });
  const d2 = await call('POST', '/api/orders', { ...dup, offer: 2 });
  const d3 = await call('POST', '/api/orders', { ...dup, offer: 3 });
  ok(d1.s === 201 && d2.j.duplicate && d2.j.ref === d1.j.ref, 'même offre renvoyée = doublon');
  ok(d3.s === 201 && d3.j.ref !== d1.j.ref && d3.j.total === 398, 'même client, autre offre = nouvelle commande', d3);
  const sum1 = (await call('GET', '/api/admin/summary')).j;
  const offN = (sm, q) => sm.offers.find((x) => x.qty === q).n;
  ok(offN(sum1, 2) >= offN(sum0, 2) + 3 && offN(sum1, 3) >= offN(sum0, 3) + 2, 'stats par offre mises à jour', sum1.offers);
  ok(sum1.aov > 0 && sum1.upsellRate > 0, 'panier moyen et taux 2+ flacons', [sum1.aov, sum1.upsellRate]);
  console.log('→ Produit 1 / Produit 2 (/v2)');
  const pv1 = await ofr(2);
  const pv2 = await call('POST', '/api/orders', good({ offer: 2, page: 'v2' }));
  const pv3 = await call('POST', '/api/orders', good({ offer: 3, page: 'v2' }));
  ok(pv1.s === 201 && pv1.j.product === 'v1' && pv1.j.total === 298, 'page d\'accueil = produit v1', pv1);
  ok(pv2.s === 201 && pv2.j.product === 'v2' && pv2.j.total === 299, '/v2 offre 2 = 299 DH, produit v2', pv2);
  ok(pv3.s === 201 && pv3.j.product === 'v2' && pv3.j.total === 349, '/v2 offre 3 = 349 DH, produit v2', pv3);
  const lstP = (await call('GET', '/api/admin/orders')).j.items;
  const gp = (r) => lstP.find((o) => o.ref === r.j.ref);
  ok(gp(pv1) && gp(pv1).product === 'v1', 'CRM : commande accueil marquée v1', gp(pv1));
  ok(gp(pv2) && gp(pv2).product === 'v2', 'CRM : commande /v2 marquée v2', gp(pv2));
  ok(lstP.filter((o) => o.product !== 'v1' && o.product !== 'v2').length === 0, 'CRM : toute commande a un produit v1 ou v2');
  const fakeP = await call('POST', '/api/orders', good({ offer: 1, page: 'autre', product: 'v2' }));
  ok(fakeP.s === 201 && fakeP.j.product === 'v1', 'page inconnue = v1 (champ product ignoré)', fakeP);
  const dupP = good({ phone: '0677000033', phone2: '0677000033' });
  const dp1 = await call('POST', '/api/orders', { ...dupP, offer: 1 });
  const dp2 = await call('POST', '/api/orders', { ...dupP, offer: 1, page: 'v2' });
  ok(dp1.s === 201 && dp2.s === 201 && dp2.j.ref !== dp1.j.ref && dp2.j.product === 'v2', 'même client, accueil puis /v2 = 2 commandes', [dp1.j, dp2.j]);
  const csvP = await call('GET', '/api/admin/export.csv');
  ok(csvP.t.includes('Produit') && csvP.t.includes('Produit 2 (V2)') && csvP.t.includes('Produit 1'), 'CSV contient la colonne Produit');
  const csvO = await call('GET', '/api/admin/export.csv');
  ok(csvO.t.includes('2 flacons') && csvO.t.includes('3 flacons') && csvO.t.includes('Offre'), 'CSV contient l\'offre');

  console.log('→ CRM : origine, appareil, modification');
  const IPH = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
  const o_m = await call('POST', '/api/orders', good({ source: 'FB', campaign: 'Promo Ete 2026!!' }), { 'User-Agent': IPH });
  const o_t = await call('POST', '/api/orders', good({ source: 'TikTok' }), { 'User-Agent': 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15' });
  const o_d = await call('POST', '/api/orders', good(), { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120' });
  const o_x = await call('POST', '/api/orders', good({ source: '<script>alert(1)</script>', campaign: 'x'.repeat(500) }));
  const L = (await call('GET', '/api/admin/orders')).j.items;
  const gm = L.find((o) => o.ref === o_m.j.ref), gt = L.find((o) => o.ref === o_t.j.ref), gd = L.find((o) => o.ref === o_d.j.ref), gx = L.find((o) => o.ref === o_x.j.ref);
  ok(gm && gm.source === 'facebook' && gm.device === 'mobile', 'source fb -> facebook, appareil mobile', gm);
  ok(gm && gm.campaign === 'promo ete 2026', 'campagne nettoyée', gm && gm.campaign);
  ok(gt && gt.source === 'tiktok' && gt.device === 'tablet', 'tiktok + tablette', gt);
  ok(gd && gd.source === 'direct' && gd.device === 'desktop', 'sans source = direct, ordinateur', gd);
  ok(gx && !/[<>()]/.test(gx.source) && gx.campaign.length <= 60, 'source / campagne : pas de HTML, longueur limitée', gx);
  const smx = (await call('GET', '/api/admin/summary')).j;
  ok(Array.isArray(smx.sources) && smx.sources.some((x) => x.source === 'facebook') && smx.devices.mobile >= 1 && smx.devices.tablet >= 1, 'stats par source et appareil', [smx.sources, smx.devices]);
  ok(smx.series.every((x) => typeof x.revenue === 'number') && smx.series[smx.series.length - 1].revenue > 0, 'chiffre d\'affaires par jour');
  const ed = await call('PATCH', '/api/admin/orders/' + gm.id, { name: 'Nouveau Nom Client', phone: '+212 6 12 34 56 78', city: 'Rabat', address: 'Avenue Mohammed V numero 4' });
  ok(ed.s === 200 && ed.j.order.name === 'Nouveau Nom Client' && ed.j.order.phone === '0612345678' && ed.j.order.city === 'Rabat' && ed.j.order.address === 'Avenue Mohammed V numero 4', 'modification des infos client', ed);
  ok(ed.j.order.total === gm.total && ed.j.order.qty === gm.qty && ed.j.order.source === 'facebook', 'la modification ne touche pas le prix ni la source');
  for (const [bad, key] of [[{ phone: '12345' }, 'phone'], [{ name: 'ab' }, 'name'], [{ city: 'x' }, 'city'], [{ address: 'ab' }, 'address']]) {
    const r = await call('PATCH', '/api/admin/orders/' + gm.id, bad);
    ok(r.s === 422 && r.j.errors[key], 'modification invalide refusée : ' + key, r);
  }
  const still = (await call('GET', '/api/admin/orders')).j.items.find((o) => o.id === gm.id);
  ok(still.name === 'Nouveau Nom Client' && still.phone === '0612345678', 'une modification refusée ne change rien');
  const csvS = await call('GET', '/api/admin/export.csv');
  ok(/Source;"?Campagne"?;"?Appareil/.test(csvS.t.replace(/"/g, '')) && csvS.t.includes('facebook') && csvS.t.includes('mobile'), 'CSV : source, campagne, appareil');

  console.log('→ Validation');
  const bad = async (m, patch, key) => { const r = await call('POST', '/api/orders', good(patch)); ok(r.s === 422 && (!key || r.j.errors[key]), m, r); };
  await bad('nom vide', { name: '' }, 'name');
  await bad('nom trop court', { name: 'ab' }, 'name');
  await bad('nom chiffres', { name: '12345' }, 'name');
  await bad('tél invalide', { phone: '12345', phone2: '12345' }, 'phone');
  await bad('tél lettres', { phone: 'abcdefghij', phone2: 'abcdefghij' }, 'phone');
  await bad('2 numéros différents', { phone2: '0612345678', phone: '0698765432' }, 'phone2');
  await bad('confirmation vide', { phone2: '' }, 'phone2');
  await bad('ville vide', { city: '' }, 'city');
  await bad('adresse vide', { address: '' }, 'address');
  const { s: noType } = await call('POST', '/api/orders', JSON.stringify(good()), { 'Content-Type': 'text/plain' });
  ok(noType === 415, 'sans content-type JSON = 415', noType);
  ok((await call('POST', '/api/orders', '{pas du json')).s === 400, 'JSON cassé = 400');
  ok((await call('POST', '/api/orders', { ...good(), name: 'x'.repeat(30000) })).s === 413, 'corps énorme = 413');
  const hp = await call('POST', '/api/orders', good({ website: 'http://spam' }));
  ok(hp.s === 201 && hp.j.ref === 'BM-0000', 'honeypot piégé');
  ok(!(await call('GET', '/api/admin/orders')).j.items.some((o) => o.ref === 'BM-0000'), 'honeypot non enregistré');

  console.log('→ Formats de téléphone & texte');
  const pa = '+212 6 ' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const norm = (s) => '0' + s.replace(/\D/g, '').slice(3);
  const rp = await call('POST', '/api/orders', good({ phone: pa, phone2: norm(pa) }));
  ok(rp.s === 201, '+212 accepté et comparé', rp);
  const latin = rnd();
  const arabic = latin.replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)));
  const rar = await call('POST', '/api/orders', good({ phone: arabic, phone2: latin }));
  ok(rar.s === 201, 'chiffres arabes acceptés', rar);
  const xss = await call('POST', '/api/orders', good({ name: '<script>alert(1)</script> Ali', address: '=HYPERLINK("http://x") rue 12 maarif' }));
  ok(xss.s === 201, 'texte avec HTML accepté (échappé à l\'affichage)');
  const sql = await call('POST', '/api/orders', good({ name: "Robert'); DROP TABLE orders;-- X", city: "O'Fallon" }));
  ok(sql.s === 201, 'injection SQL neutralisée', sql);
  ok((await call('GET', '/api/admin/orders')).s === 200, 'table orders toujours là');
  const ar2 = await call('POST', '/api/orders', good({ name: 'سلمى الإدريسي', city: 'الدار البيضاء', address: 'شارع 5 رقم 12 المعاريف', lang: 'ar' }));
  ok(ar2.s === 201, 'saisie arabe');
  const got = (await call('GET', '/api/admin/orders')).j.items.find((o) => o.ref === ar2.j.ref);
  ok(got && got.name === 'سلمى الإدريسي' && got.city === 'الدار البيضاء', 'arabe stocké sans perte', got);
  const fr = await call('POST', '/api/orders', good({ name: 'Zoé Hélène', lang: 'fr' }));
  const gf = (await call('GET', '/api/admin/orders')).j.items.find((o) => o.ref === fr.j.ref);
  ok(gf && gf.lang === 'fr' && gf.name === 'Zoé Hélène', 'français + accents');

  console.log('→ CRM : actions');
  const target = mine;
  let u = await call('PATCH', '/api/admin/orders/' + target.id, { status: 'confirmed' });
  ok(u.s === 200 && u.j.order.status === 'confirmed', 'statut confirmé', u);
  u = await call('PATCH', '/api/admin/orders/' + target.id, { note: 'Client rappelé, livraison demain' });
  ok(u.s === 200 && u.j.order.note.includes('rappelé') && u.j.order.status === 'confirmed', 'note sans perdre le statut', u);
  ok((await call('PATCH', '/api/admin/orders/' + target.id, { status: 'pirate' })).s === 422, 'statut inconnu refusé');
  ok((await call('PATCH', '/api/admin/orders/ffffffffffff', { status: 'shipped' })).s === 404, 'id inconnu = 404');
  ok((await call('PATCH', '/api/admin/orders/zzz', { status: 'shipped' })).s === 404, 'id mal formé = 404');
  for (const st of ['shipped', 'delivered', 'cancelled', 'returned', 'new']) {
    const x = await call('PATCH', '/api/admin/orders/' + target.id, { status: st }); ok(x.s === 200 && x.j.order.status === st, 'statut ' + st);
  }
  const csv = await call('GET', '/api/admin/export.csv');
  ok(csv.s === 200 && /text\/csv/.test(csv.h.get('content-type')) && csv.t.includes(target.ref), 'export CSV');
  ok(!/^"=HYPERLINK/m.test(csv.t) && csv.t.includes("\"'=HYPERLINK"), 'CSV : formule neutralisée');
  const del = await call('DELETE', '/api/admin/orders/' + target.id);
  ok(del.s === 200, 'suppression');
  ok(!(await call('GET', '/api/admin/orders')).j.items.some((o) => o.id === target.id), 'supprimée du dashboard');
  ok((await call('DELETE', '/api/admin/orders/' + target.id)).s === 404, 'double suppression = 404');

  console.log('→ Statistiques');
  const vid = 'testvisitor' + Math.floor(Math.random() * 1e6);
  const s0 = (await call('GET', '/api/admin/summary')).j;
  ok((await call('POST', '/api/t', { t: 'view', vid })).s === 204, 'view 204');
  ok((await call('POST', '/api/t', { t: 'view', vid })).s === 204, 'view bis');
  ok((await call('POST', '/api/t', { t: 'form', vid })).s === 204, 'form');
  ok((await call('POST', '/api/t', { t: 'form', vid })).s === 204, 'form bis (dédupliqué)');
  ok((await call('POST', '/api/t', { t: 'ping', vid })).s === 204, 'ping');
  ok((await call('POST', '/api/t', { t: 'view', vid: '!!' })).s === 204, 'vid invalide ignoré');
  ok((await call('POST', '/api/t', { t: 'view', vid: 'googlebotvisitor1' }, { 'User-Agent': 'Googlebot/2.1' })).s === 204, 'bot ignoré');
  const s1 = (await call('GET', '/api/admin/summary')).j;
  ok(s1.views.today === s0.views.today + 2, 'vues +2', [s0.views.today, s1.views.today]);
  ok(s1.views.total === s0.views.total + 2, 'vues totales +2');
  ok(s1.visitors.today === s0.visitors.today + 1, 'visiteur unique +1');
  ok(s1.formStarts.today === s0.formStarts.today + 1, 'début de formulaire +1 (une fois)');
  ok(s1.live >= 1, 'visiteurs en direct ≥ 1', s1.live);
  ok(s1.series.length === 14 && s1.conversion.total <= 100, 'série 14 jours, conversion ≤ 100%');
  ok(typeof s1.confirmRate === 'number' && s1.topCities.length >= 1, 'champs dashboard');

  console.log('→ Config pixel');
  const cfg = await call('GET', '/api/config');
  ok(cfg.s === 200 && typeof cfg.j.pixel === 'string', 'config pixel', cfg.j);

  console.log('→ Limites de débit');
  let got429 = false;
  for (let i = 0; i < 12; i++) { const r = await call('POST', '/api/admin/login', { user: USER, password: 'x' + i }); if (r.s === 429) { got429 = true; break; } }
  ok(got429, 'bruteforce login bloqué (429)');

  console.log(`\n${fail ? '✗' : '✓'} ${pass} OK, ${fail} échec(s)`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERREUR TEST', e); process.exit(2); });
