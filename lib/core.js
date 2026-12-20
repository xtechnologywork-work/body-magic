'use strict';
/**
 * Cœur de l'API, partagé par le serveur local (server.js) et la fonction Netlify.
 * handle({ method, path, headers, body, ip, https }) -> { status, headers, body }
 */
const crypto = require('crypto');
const { getStore } = require('./store');

const PRICE = 229; // DH, prix d'un flacon
// Offres. Le serveur est la seule source de vérité : le prix envoyé par le navigateur n'est jamais utilisé.
const OFFERS = {
  1: { qty: 1, total: 229, old: 350 },
  2: { qty: 2, total: 298, old: 460 },
  3: { qty: 3, total: 398, old: 687 },
};
const V2_OFFERS = {
  1: { qty: 1, total: 229, old: 249 },
  2: { qty: 2, total: 299, old: 498 },
  3: { qty: 3, total: 349, old: 747 },
};
const TZ = 'Africa/Casablanca';
const STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'returned'];
const MAX_BODY = 20 * 1024;
const MAX_BODY_ADMIN = 8 * 1024 * 1024;

/* ───────────── configuration (variables d'environnement) ───────────── */
const cfg = () => ({
  user: process.env.ADMIN_USER || 'superadmin',
  pass: process.env.ADMIN_PASSWORD || '',
});
const secret = () =>
  process.env.SESSION_SECRET ||
  crypto.createHash('sha256').update('bm|' + (process.env.ADMIN_PASSWORD || '') + '|' + (process.env.DATABASE_URL || '')).digest('hex');

/* ───────────── utilitaires ───────────── */
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayKey = (d) => dayFmt.format(d instanceof Date ? d : new Date(d));
function shiftDay(key, delta) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta, 12)).toISOString().slice(0, 10);
}

const hits = new Map();
function slot(bucket, ip, windowMs) {
  const k = bucket + '|' + ip;
  const now = Date.now();
  if (hits.size > 5000) for (const [kk, v] of hits) if (v.reset < now) hits.delete(kk);
  let v = hits.get(k);
  if (!v || v.reset < now) { v = { n: 0, reset: now + windowMs }; hits.set(k, v); }
  return v;
}
/** compte un appel et dit si la limite est dépassée */
function limited(bucket, ip, max, windowMs) { const v = slot(bucket, ip, windowMs); v.n++; return v.n > max; }
/** dit si la limite est atteinte, sans compter */
function full(bucket, ip, max, windowMs) { return slot(bucket, ip, windowMs).n >= max; }
function count(bucket, ip, windowMs) { slot(bucket, ip, windowMs).n++; }

const json = (status, obj, headers = {}) => ({
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  body: status === 204 ? '' : JSON.stringify(obj),
});

const clean = (s, max) => String(s == null ? '' : s)
  .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e]/g, ' ')
  .replace(/\s+/g, ' ').trim().slice(0, max);

/** Téléphone marocain : 05 / 06 / 07 + 8 chiffres ; accepte +212 / 00212 et chiffres arabes */
function normPhone(raw) {
  let s = String(raw == null ? '' : raw)
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/[\s.\-()]/g, '');
  if (s.startsWith('+212')) s = '0' + s.slice(4);
  else if (s.startsWith('00212')) s = '0' + s.slice(5);
  else if (s.startsWith('212') && s.length === 12) s = '0' + s.slice(3);
  return /^0[5-7]\d{8}$/.test(s) ? s : null;
}

/* ───────────── session admin ───────────── */
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
function checkLogin(user, password) {
  const c = cfg();
  if (!c.pass) return false; // pas de mot de passe configuré => accès fermé
  // on évalue toujours les deux pour garder un temps de réponse constant
  const okUser = safeEq(user, c.user);
  const okPass = safeEq(password, c.pass);
  return okUser && okPass;
}
const sign = (body) => crypto.createHmac('sha256', secret()).update(body).digest('hex');
const signToken = (expMs) => String(expMs) + '.' + sign(String(expMs));
function isAdmin(headers) {
  const m = /(?:^|;\s*)bm_admin=([^;]+)/.exec(headers.cookie || '');
  if (!m) return false;
  let v; try { v = decodeURIComponent(m[1]); } catch { return false; }
  const [exp, sig] = v.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = sign(exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
const cookie = (https, value, maxAge) =>
  `bm_admin=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${https ? '; Secure' : ''}`;

/* ───────────── suivi des visites ───────────── */
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|lighthouse|pingdom|uptime/i;

async function track(body, headers) {
  if (BOT.test(headers['user-agent'] || '')) return;
  const vid = String(body.vid || '');
  if (!/^[a-z0-9]{8,40}$/i.test(vid)) return;
  const store = await getStore();
  const day = dayKey(new Date());
  if (body.t === 'view') await store.trackView(day, vid);
  else if (body.t === 'ping') await store.ping(vid);
  else if (body.t === 'form') await store.trackForm(day, vid);
}

/* ───────────── commandes ───────────── */
// Deux envois quasi simultanés du même numéro (double clic) sont traités l'un après l'autre.
const phoneLock = new Map();
async function createOrder(b, ua) {
  const phone = normPhone(b.phone);
  if (!phone) return createOrderUnlocked(b, ua);
  const prev = phoneLock.get(phone) || Promise.resolve();
  const run = prev.then(() => createOrderUnlocked(b, ua), () => createOrderUnlocked(b, ua));
  const tail = run.catch(() => {});
  phoneLock.set(phone, tail);
  tail.then(() => { if (phoneLock.get(phone) === tail) phoneLock.delete(phone); });
  return run;
}
/* Origine du client : l'appareil vient du navigateur, la source de l'adresse d'arrivée (UTM, fbclid…). */
const SRC_ALIAS = { fb: 'facebook', meta: 'facebook', ig: 'instagram', tt: 'tiktok', yt: 'youtube', gg: 'google' };
function cleanTag(v, max) {
  const t = String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9 _.\-/|]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  return t;
}
function deviceOf(ua) {
  const u = String(ua || '');
  if (!u) return '';
  if (/ipad|tablet|kindle|playbook/i.test(u) || (/android/i.test(u) && !/mobile/i.test(u))) return 'tablet';
  if (/mobi|iphone|ipod|android|windows phone/i.test(u)) return 'mobile';
  return 'desktop';
}
async function createOrderUnlocked(b, ua) {
  const name = clean(b.name, 80);
  const city = clean(b.city, 60);
  const address = clean(b.address, 250);
  const phone = normPhone(b.phone);
  const phone2 = normPhone(b.phone2);
  const errors = {};

  if (name.length < 3 || !/\p{L}.*\p{L}/u.test(name)) errors.name = 'name';
  if (!phone) errors.phone = 'phone';
  if (!phone2 || phone2 !== phone) errors.phone2 = 'phone2';
  if (city.length < 2) errors.city = 'city';
  if (address.length < 3) errors.address = 'address';
  const offerMap = b.page === 'v2' ? V2_OFFERS : OFFERS;
  let qty = 1;
  if (b.offer !== undefined && b.offer !== null && b.offer !== '') {
    qty = Number(b.offer);
    if (!Number.isInteger(qty) || !offerMap[qty]) errors.offer = 'offer';
  }
  if (Object.keys(errors).length) return json(422, { ok: false, errors });

  const store = await getStore();
  // exactement la même commande dans les 15 dernières minutes (double clic) : même référence.
  // Un autre nom ou une autre adresse avec le même numéro = une nouvelle commande.
  const recent = await store.recentSame({ phone, name, address, qty, product: b.page === 'v2' ? 'v2' : 'v1' }, Date.now() - 15 * 60 * 1000);
  if (recent) return json(200, { ok: true, ref: recent.ref, qty: recent.qty, total: recent.total, duplicate: true });
  const offer = offerMap[qty];
  let source = cleanTag(b.source, 40) || 'direct';
  source = SRC_ALIAS[source] || source;
  const campaign = cleanTag(b.campaign, 60);
  const product = b.page === 'v2' ? 'v2' : 'v1';

  const ref = await store.nextRef();
  await store.insertOrder({
    id: crypto.randomBytes(6).toString('hex'),
    ref, name, phone, city, address,
    qty: offer.qty, price: Math.round(offer.total / offer.qty), total: offer.total,
    status: 'new', note: '',
    lang: b.lang === 'fr' ? 'fr' : 'ar',
    source, campaign, device: deviceOf(ua), product,
  });
  return json(201, { ok: true, ref, qty: offer.qty, total: offer.total, product });
}

/* ───────────── résumé du dashboard ───────────── */
async function summary() {
  const store = await getStore();
  const today = dayKey(new Date());
  const yest = shiftDay(today, -1);
  const from = shiftDay(today, -13);
  const [orders, st] = await Promise.all([store.listOrders(), store.statsRaw(from)]);
  const d = (k) => st.perDay[k] || { views: 0, visitors: 0, forms: 0 };

  const ordersByDay = {};
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const cities = {};
  const revByDay = {};
  const sources = {};
  const devices = { mobile: 0, desktop: 0, tablet: 0, unknown: 0 };
  const langs = { ar: 0, fr: 0 };
  let revenue = 0, delivered = 0, billable = 0, multi = 0;
  const byOffer = { 1: { n: 0, revenue: 0 }, 2: { n: 0, revenue: 0 }, 3: { n: 0, revenue: 0 } };
  for (const o of orders) {
    const k = dayKey(o.createdAt);
    ordersByDay[k] = (ordersByDay[k] || 0) + 1;
    byStatus[o.status] = (byStatus[o.status] || 0) + 1;
    const live = o.status !== 'cancelled' && o.status !== 'returned';
    if (live) { revenue += o.total; billable++; revByDay[k] = (revByDay[k] || 0) + o.total; }
    const sk = o.source || 'direct';
    sources[sk] = sources[sk] || { source: sk, n: 0, revenue: 0 };
    sources[sk].n++;
    if (live) sources[sk].revenue += o.total;
    devices[devices[o.device] !== undefined ? o.device : 'unknown']++;
    if (o.qty > 1) multi++;
    const bo = byOffer[o.qty];
    if (bo) { bo.n++; if (live) bo.revenue += o.total; }
    if (o.status === 'delivered') delivered += o.total;
    const c = o.city.toLowerCase();
    cities[c] = cities[c] || { city: o.city, n: 0 };
    cities[c].n++;
    langs[o.lang === 'fr' ? 'fr' : 'ar']++;
  }

  const series = [];
  for (let i = 13; i >= 0; i--) {
    const k = shiftDay(today, -i);
    series.push({ day: k, views: d(k).views, visitors: d(k).visitors, forms: d(k).forms, orders: ordersByDay[k] || 0, revenue: revByDay[k] || 0 });
  }
  const last7 = series.slice(-7);
  const sum = (arr, f) => arr.reduce((a, x) => a + x[f], 0);
  const rate = (o, v) => (v > 0 ? Math.min(100, Math.round((o / v) * 1000) / 10) : 0);

  const ordToday = ordersByDay[today] || 0;
  const ordYest = ordersByDay[yest] || 0;
  const visToday = d(today).visitors, visYest = d(yest).visitors;
  const ord7 = sum(last7, 'orders'), vis7 = sum(last7, 'visitors');
  const nonNew = orders.length - byStatus.new;
  const confirmedPlus = byStatus.confirmed + byStatus.shipped + byStatus.delivered;

  return {
    price: PRICE,
    today,
    live: st.live,
    views: { today: d(today).views, yesterday: d(yest).views, last7: sum(last7, 'views'), total: st.totalViews },
    visitors: { today: visToday, yesterday: visYest, last7: vis7, total: st.totalVisitors },
    orders: { today: ordToday, yesterday: ordYest, last7: ord7, total: orders.length },
    formStarts: { today: d(today).forms, last7: sum(last7, 'forms') },
    conversion: {
      today: rate(ordToday, visToday),
      yesterday: rate(ordYest, visYest),
      last7: rate(ord7, vis7),
      total: rate(orders.length, st.totalVisitors),
    },
    confirmRate: nonNew > 0 ? Math.round((confirmedPlus / nonNew) * 1000) / 10 : 0,
    revenue: { pipeline: revenue, delivered },
    aov: billable ? Math.round(revenue / billable) : 0,
    upsellRate: orders.length ? Math.round((multi / orders.length) * 1000) / 10 : 0,
    offers: [1, 2, 3].map((q) => ({
      qty: q, price: OFFERS[q].total, old: OFFERS[q].old,
      n: byOffer[q].n, revenue: byOffer[q].revenue,
      share: orders.length ? Math.round((byOffer[q].n / orders.length) * 1000) / 10 : 0,
    })),
    byStatus,
    topCities: Object.values(cities).sort((a, b) => b.n - a.n).slice(0, 6),
    langs,
    sources: Object.values(sources).sort((a, b) => b.n - a.n).slice(0, 8),
    devices,
    series,
  };
}

function csvCell(v) {
  let s = String(v == null ? '' : v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // anti injection de formule Excel
  return '"' + s.replace(/"/g, '""') + '"';
}
function exportCSV(orders) {
  const head = ['Ref', 'Date', 'Nom', 'Telephone', 'Ville', 'Adresse', 'Quantite', 'Offre', 'Total DH', 'Statut', 'Note', 'Langue', 'Source', 'Campagne', 'Appareil', 'Produit'];
  const rows = orders.map((o) => [
    o.ref, new Date(o.createdAt).toLocaleString('fr-FR', { timeZone: TZ }), o.name, o.phone, o.city,
    o.address, o.qty, o.qty + (o.qty > 1 ? ' flacons' : ' flacon'), o.total, o.status, o.note, o.lang, o.source, o.campaign, o.device, o.product === 'v2' ? 'Produit 2 (V2)' : 'Produit 1',
  ]);
  return '\ufeff' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
}

/* ───────────── routeur ───────────── */
function parseBody(raw, limit = MAX_BODY) {
  if (!raw) return {};
  if (raw.length > limit) { const e = new Error('too large'); e.http = 413; throw e; }
  try { return JSON.parse(raw); } catch { const e = new Error('bad json'); e.http = 400; throw e; }
}

async function handle(req) {
  const m = req.method;
  const p = req.path;
  const ip = req.ip || 'x';
  const headers = req.headers || {};
  const isJSON = /application\/json/i.test(headers['content-type'] || '');

  try {
    if (p === '/api/t' && m === 'POST') {
      if (limited('t', ip, 120, 60000)) return json(429, { ok: false });
      await track(parseBody(req.body), headers);
      return json(204, null);
    }

    if (p === '/api/orders' && m === 'POST') {
      if (!isJSON) return json(415, { ok: false });
      // Plusieurs clients peuvent partager une IP (réseau mobile) : limites larges, et seules
      // les commandes réellement créées comptent dans la limite « horaire ».
      if (limited('ov', ip, 120, 15 * 60000) || full('o', ip, 40, 3600000)) return json(429, { ok: false, error: 'rate' });
      const body = parseBody(req.body);
      if (body.website) return json(201, { ok: true, ref: 'BM-0000' }); // honeypot : robot
      const out = await createOrder(body, headers['user-agent']);
      if (out.status === 201) count('o', ip, 3600000);
      return out;
    }

    if (p === '/api/config' && m === 'GET') {
      const id = String(process.env.FB_PIXEL_ID || '1705167754572312').trim(); // ID public du pixel Meta
      return json(200, { pixel: /^\d{8,20}$/.test(id) ? id : '' }, { 'Cache-Control': 'public, max-age=300' });
    }

    if (p === '/api/admin/me' && m === 'GET') return json(200, { auth: isAdmin(headers) });

    if (p === '/api/admin/login' && m === 'POST') {
      if (!isJSON) return json(415, { ok: false });
      if (full('l', ip, 10, 15 * 60000)) return json(429, { ok: false, error: 'rate' }); // 10 échecs / 15 min
      const body = parseBody(req.body);
      if (!checkLogin(body.user, body.password)) { count('l', ip, 15 * 60000); return json(401, { ok: false }); }
      const maxAge = 7 * 24 * 3600;
      return json(200, { ok: true }, { 'Set-Cookie': cookie(req.https, encodeURIComponent(signToken(Date.now() + maxAge * 1000)), maxAge) });
    }
    if (p === '/api/admin/logout' && m === 'POST') {
      return json(200, { ok: true }, { 'Set-Cookie': cookie(req.https, '', 0) });
    }

    if (p.startsWith('/api/admin/')) {
      if (!isAdmin(headers)) return json(401, { ok: false });
      const store = await getStore();

      if (p === '/api/admin/summary' && m === 'GET') return json(200, await summary());
      if (p === '/api/admin/orders' && m === 'GET') return json(200, { items: await store.listOrders() });
      if (p === '/api/admin/export.csv' && m === 'GET') {
        return {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Disposition': `attachment; filename="commandes-body-magic-${dayKey(new Date())}.csv"`,
          },
          body: exportCSV(await store.listOrders()),
        };
      }
      if (p === '/api/admin/range' && m === 'POST') {
        const b = parseBody(req.body);
        const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s));
        if (!ok(b.from) || !ok(b.to) || b.from > b.to) return json(422, { ok: false });
        return json(200, await store.rangeStats(b.from, b.to));
      }
      if (p === '/api/admin/health' && m === 'GET') return json(200, await store.health());
      if (p === '/api/admin/backup.json' && m === 'GET') {
        return {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
            'Content-Disposition': `attachment; filename="body-magic-backup-${dayKey(new Date())}.json"`,
          },
          body: JSON.stringify(await store.exportAll()),
        };
      }
      if (p === '/api/admin/backup-now' && m === 'POST') {
        if (store.manualBackup) await store.manualBackup();
        return json(200, { ok: true, health: await store.health() });
      }
      if (p === '/api/admin/restore' && m === 'POST') {
        if (!isJSON) return json(415, { ok: false });
        const snap = parseBody(req.body, MAX_BODY_ADMIN);
        if (!snap || snap.app !== 'body-magic' || !Array.isArray(snap.orders)) return json(422, { ok: false, error: 'format' });
        const added = await store.importAll(snap);
        if (store.manualBackup) await store.manualBackup();
        return json(200, { ok: true, added });
      }
      const om = /^\/api\/admin\/orders\/([a-f0-9]{12})$/.exec(p);
      if (om) {
        if (m === 'PATCH') {
          if (!isJSON) return json(415, { ok: false });
          const body = parseBody(req.body);
          const patch = {};
          if (body.status !== undefined) {
            if (!STATUSES.includes(body.status)) return json(422, { ok: false });
            patch.status = body.status;
          }
          if (body.note !== undefined) patch.note = clean(body.note, 300);
          // Correction des informations client (faute de frappe, adresse précisée au téléphone…).
          const errs = {};
          if (body.name !== undefined) { const v = clean(body.name, 80); if (v.length >= 3 && /\p{L}.*\p{L}/u.test(v)) patch.name = v; else errs.name = 'name'; }
          if (body.phone !== undefined) { const v = normPhone(body.phone); if (v) patch.phone = v; else errs.phone = 'phone'; }
          if (body.city !== undefined) { const v = clean(body.city, 60); if (v.length >= 2) patch.city = v; else errs.city = 'city'; }
          if (body.address !== undefined) { const v = clean(body.address, 250); if (v.length >= 3) patch.address = v; else errs.address = 'address'; }
          if (Object.keys(errs).length) return json(422, { ok: false, errors: errs });
          const order = await store.updateOrder(om[1], patch);
          return order ? json(200, { ok: true, order }) : json(404, { ok: false });
        }
        if (m === 'DELETE') {
          return (await store.deleteOrder(om[1])) ? json(200, { ok: true }) : json(404, { ok: false });
        }
      }
    }
    return json(404, { ok: false });
  } catch (e) {
    if (e && e.http) return json(e.http, { ok: false });
    console.error('[api]', e && e.stack ? e.stack : e);
    return json(500, { ok: false });
  }
}

module.exports = { handle, normPhone, PRICE, OFFERS };
