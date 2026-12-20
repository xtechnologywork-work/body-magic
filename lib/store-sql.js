'use strict';
const SCHEMA = require('./schema');

const rowToOrder = (r) => ({
  id: r.id,
  ref: r.ref,
  createdAt: Number(r.created_ms),
  name: r.name,
  phone: r.phone,
  city: r.city,
  address: r.address,
  qty: Number(r.qty),
  price: Number(r.price),
  total: Number(r.total),
  status: r.status,
  note: r.note,
  lang: r.lang,
  source: r.source || '',
  campaign: r.campaign || '',
  device: r.device || '',
  product: r.product === 'v2' ? 'v2' : 'v1',
});
const COLS = `id, ref, (extract(epoch from created_at)*1000)::bigint as created_ms, name, phone, city, address, qty, price, total, status, note, lang, source, campaign, device, product`;

module.exports = function makeStore(db) {
  const q = async (text, params) => (await db.query(text, params)).rows;

  return {
    kind: db.kind,

    async init() {
      // Plusieurs instances serverless peuvent créer les tables en même temps : on réessaie.
      for (let i = 0; ; i++) {
        try { await db.exec(SCHEMA); return; }
        catch (e) { if (i >= 3) throw e; await new Promise((r) => setTimeout(r, 300 * (i + 1))); }
      }
    },

    /* ───── commandes ───── */
    async nextRef() {
      const [r] = await q(`select nextval('order_ref_seq')::int as n`);
      return 'BM-' + String(r.n).padStart(4, '0');
    },
    async insertOrder(o) {
      await q(
        `insert into orders (id, ref, name, phone, city, address, qty, price, total, status, note, lang, source, campaign, device, product)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [o.id, o.ref, o.name, o.phone, o.city, o.address, o.qty, o.price, o.total, o.status, o.note, o.lang, o.source || '', o.campaign || '', o.device || '', o.product === 'v2' ? 'v2' : 'v1']
      );
    },
    /** Même commande renvoyée (double clic) : même téléphone, même nom, même adresse, récente. */
    async recentSame(o, sinceMs) {
      const rows = await q(
        `select ${COLS} from orders
          where phone = $1 and lower(name) = lower($2) and lower(address) = lower($3)
            and qty = $5 and product = $6
            and created_at > to_timestamp($4::double precision / 1000.0)
          order by created_at desc limit 1`,
        [o.phone, o.name, o.address, sinceMs, o.qty || 1, o.product === 'v2' ? 'v2' : 'v1']
      );
      return rows[0] ? rowToOrder(rows[0]) : null;
    },
    async listOrders() {
      return (await q(`select ${COLS} from orders order by created_at desc, ref desc`)).map(rowToOrder);
    },
    async updateOrder(id, patch) {
      const sets = [], vals = [];
      if (patch.status !== undefined) { vals.push(patch.status); sets.push(`status = $${vals.length}`); }
      if (patch.note !== undefined) { vals.push(patch.note); sets.push(`note = $${vals.length}`); }
      for (const k of ['name', 'phone', 'city', 'address']) {
        if (patch[k] !== undefined) { vals.push(patch[k]); sets.push(`${k} = $${vals.length}`); }
      }
      if (!sets.length) return this.getOrder(id);
      vals.push(id);
      const rows = await q(`update orders set ${sets.join(', ')} where id = $${vals.length} returning ${COLS}`, vals);
      return rows[0] ? rowToOrder(rows[0]) : null;
    },
    async getOrder(id) {
      const rows = await q(`select ${COLS} from orders where id = $1`, [id]);
      return rows[0] ? rowToOrder(rows[0]) : null;
    },
    async deleteOrder(id) {
      const rows = await q(`delete from orders where id = $1 returning id`, [id]);
      return rows.length > 0;
    },

    /* ───── visites ───── */
    async trackView(day, vid) {
      await q(`insert into daily_views (day, views) values ($1::date, 1)
               on conflict (day) do update set views = daily_views.views + 1`, [day]);
      await q(`insert into visitors (day, vid) values ($1::date, $2) on conflict do nothing`, [day, vid]);
      await this.ping(vid);
    },
    async trackForm(day, vid) {
      await q(`insert into form_starts (day, vid) values ($1::date, $2) on conflict do nothing`, [day, vid]);
    },
    async ping(vid) {
      await q(`insert into live_visitors (vid, seen) values ($1, now())
               on conflict (vid) do update set seen = now()`, [vid]);
      // ménage occasionnel
      if (Math.random() < 0.02) await q(`delete from live_visitors where seen < now() - interval '10 minutes'`);
    },

    /** Statistiques brutes : par jour + totaux + visiteurs en direct */
    async statsRaw(fromDay) {
      const [views, vis, forms, totals, live] = await Promise.all([
        q(`select to_char(day,'YYYY-MM-DD') as day, views from daily_views where day >= $1::date`, [fromDay]),
        q(`select to_char(day,'YYYY-MM-DD') as day, count(*)::int as n from visitors where day >= $1::date group by day`, [fromDay]),
        q(`select to_char(day,'YYYY-MM-DD') as day, count(*)::int as n from form_starts where day >= $1::date group by day`, [fromDay]),
        q(`select (select coalesce(sum(views),0)::bigint from daily_views) as views,
                  (select count(distinct vid)::int from visitors) as visitors`),
        q(`select count(*)::int as n from live_visitors where seen > now() - interval '45 seconds'`),
      ]);
      const perDay = {};
      const d = (k) => (perDay[k] = perDay[k] || { views: 0, visitors: 0, forms: 0 });
      views.forEach((r) => { d(r.day).views = Number(r.views); });
      vis.forEach((r) => { d(r.day).visitors = Number(r.n); });
      forms.forEach((r) => { d(r.day).forms = Number(r.n); });
      return {
        perDay,
        totalViews: Number(totals[0].views),
        totalVisitors: Number(totals[0].visitors),
        live: Number(live[0].n),
      };
    },

    /* ───── sauvegarde / restauration complètes (utilisées par lib/durability.js et le CRM) ───── */
    async exportAll() {
      const [orders, views, vis, forms, seq] = await Promise.all([
        q(`select ${COLS} from orders order by created_at asc, ref asc`),
        q(`select to_char(day,'YYYY-MM-DD') as day, views from daily_views order by day`),
        q(`select to_char(day,'YYYY-MM-DD') as day, vid from visitors`),
        q(`select to_char(day,'YYYY-MM-DD') as day, vid from form_starts`),
        q(`select case when is_called then last_value::int else 0 end as n from order_ref_seq`),
      ]);
      return {
        app: 'body-magic', version: 2, exportedAt: Date.now(),
        seq: Number(seq[0].n),
        orders: orders.map(rowToOrder),
        dailyViews: views.map((r) => ({ day: r.day, views: Number(r.views) })),
        visitors: vis, formStarts: forms,
      };
    },
    /** Fusionne une sauvegarde : n'écrase jamais l'existant, ajoute seulement ce qui manque. */
    async importAll(snap, skipIds) {
      const skip = new Set(skipIds || []);
      let added = 0;
      for (const o of snap.orders || []) {
        if (!o || !o.id || skip.has(o.id)) continue;
        const r = await q(
          `insert into orders (id, ref, created_at, name, phone, city, address, qty, price, total, status, note, lang, source, campaign, device, product)
           values ($1,$2,to_timestamp($3::double precision / 1000.0),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
           on conflict do nothing returning id`,
          [o.id, o.ref, o.createdAt, o.name, o.phone, o.city, o.address, o.qty, o.price, o.total,
            o.status || 'new', o.note || '', o.lang || 'ar', o.source || '', o.campaign || '', o.device || '', o.product === 'v2' ? 'v2' : 'v1']
        );
        added += r.length;
      }
      for (const d of snap.dailyViews || []) {
        await q(`insert into daily_views (day, views) values ($1::date, $2)
                 on conflict (day) do update set views = greatest(daily_views.views, excluded.views)`, [d.day, d.views]);
      }
      for (const v of snap.visitors || []) await q(`insert into visitors (day, vid) values ($1::date,$2) on conflict do nothing`, [v.day, v.vid]);
      for (const v of snap.formStarts || []) await q(`insert into form_starts (day, vid) values ($1::date,$2) on conflict do nothing`, [v.day, v.vid]);
      const maxRef = (await q(`select coalesce(max(substring(ref from 4)::int),0) as n from orders`))[0].n;
      const top = Math.max(Number(snap.seq) || 0, Number(maxRef) || 0);
      if (top >= 1) {
        await q(
          `select setval('order_ref_seq', greatest($1::bigint, case when (select is_called from order_ref_seq) then (select last_value from order_ref_seq) else 1 end), true)`,
          [top]
        );
      }
      return added;
    },
    /** Statistiques sur une période [from, to] (jours inclus) : vues par jour + visiteurs uniques sur toute la période */
    async rangeStats(from, to) {
      const w = `day between $1::date and $2::date`;
      const [views, vis, forms, uv, uf] = await Promise.all([
        q(`select to_char(day,'YYYY-MM-DD') as day, views from daily_views where ${w}`, [from, to]),
        q(`select to_char(day,'YYYY-MM-DD') as day, count(*)::int as n from visitors where ${w} group by day`, [from, to]),
        q(`select to_char(day,'YYYY-MM-DD') as day, count(*)::int as n from form_starts where ${w} group by day`, [from, to]),
        q(`select count(distinct vid)::int as n from visitors where ${w}`, [from, to]),
        q(`select count(distinct vid)::int as n from form_starts where ${w}`, [from, to]),
      ]);
      const perDay = {};
      const d = (k) => (perDay[k] = perDay[k] || { views: 0, visitors: 0, forms: 0 });
      views.forEach((r) => { d(r.day).views = Number(r.views); });
      vis.forEach((r) => { d(r.day).visitors = Number(r.n); });
      forms.forEach((r) => { d(r.day).forms = Number(r.n); });
      return { perDay, uniqueVisitors: Number(uv[0].n), uniqueForms: Number(uf[0].n) };
    },
    async health() {
      const [o, n] = await Promise.all([
        q(`select count(*)::int as n from orders`),
        q(`select count(*)::int as n from orders where status = 'new'`),
      ]);
      return { db: db.kind, orders: o[0].n, newOrders: n[0].n };
    },
  };
};
