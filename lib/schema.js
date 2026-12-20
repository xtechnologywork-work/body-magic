'use strict';
// Schéma PostgreSQL (Neon, Supabase, Netlify DB…). Appliqué automatiquement au premier démarrage.
module.exports = `
-- Body Magic — schéma PostgreSQL (Neon, Supabase, Netlify DB…).
-- Il est appliqué automatiquement au premier démarrage ; vous pouvez aussi le lancer à la main.

create sequence if not exists order_ref_seq;

create table if not exists orders (
  id          text primary key,
  ref         text not null unique,
  created_at  timestamptz not null default now(),
  name        text not null,
  phone       text not null,
  city        text not null,
  address     text not null,
  qty         integer not null default 1,
  price       integer not null,
  total       integer not null,
  status      text not null default 'new'
              check (status in ('new','confirmed','shipped','delivered','cancelled','returned')),
  note        text not null default '',
  lang        text not null default 'ar'
);
alter table orders add column if not exists source   text not null default '';
alter table orders add column if not exists campaign text not null default '';
alter table orders add column if not exists device   text not null default '';
alter table orders add column if not exists product  text not null default 'v1';
create index if not exists orders_created_idx on orders (created_at desc);
create index if not exists orders_phone_idx   on orders (phone, created_at desc);

create table if not exists daily_views (
  day   date primary key,
  views integer not null default 0
);

create table if not exists visitors (
  day date not null,
  vid text not null,
  primary key (day, vid)
);

create table if not exists form_starts (
  day date not null,
  vid text not null,
  primary key (day, vid)
);

create table if not exists live_visitors (
  vid  text primary key,
  seen timestamptz not null default now()
);
`;
