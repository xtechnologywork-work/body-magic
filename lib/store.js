'use strict';
/**
 * Choix de la base :
 *  - DATABASE_URL défini  -> PostgreSQL hébergé (Neon, Supabase…) via `pg`   (production / Netlify)
 *  - sinon                -> PGlite : vrai PostgreSQL embarqué, fichiers dans ./data/pgdata (développement local)
 * Le même code SQL (lib/store-sql.js) tourne dans les deux cas.
 */
const fs = require('fs');
const path = require('path');
const makeStore = require('./store-sql');
const durability = require('./durability');

let ready;

async function openDb() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = require('pg');
    const local = /@(localhost|127\.0\.0\.1)(:|\/)/.test(url);
    const pool = new Pool({
      connectionString: url,
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 8000,
      ssl: local ? undefined : { rejectUnauthorized: false },
    });
    pool.on('error', (e) => console.error('pg pool error', e.message));
    return {
      kind: 'postgres',
      query: (text, params) => pool.query(text, params),
      exec: (sql) => pool.query(sql),
    };
  }
  if (process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    throw new Error('DATABASE_URL manquant : ajoutez-le dans Netlify > Site configuration > Environment variables.');
  }
  // chargé dynamiquement pour ne pas être embarqué dans la fonction Netlify
  const mod = ['@electric-sql', 'pglite'].join('/');
  let PGlite;
  try { ({ PGlite } = require(mod)); }
  catch { throw new Error('Base locale introuvable : lancez "npm install" (ou définissez DATABASE_URL).'); }
  const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const release = await durability.acquireLock(dataDir);
  const open = async () => {
    const dir = path.join(dataDir, 'pgdata');
    fs.mkdirSync(dir, { recursive: true });
    const db = new PGlite(dir);
    await db.waitReady;
    await db.query('select 1');
    return db;
  };
  let db;
  try { db = await open(); }
  catch (e) {
    // base illisible : on la met de côté (jamais supprimée) et on repart d'une base saine, restaurée ensuite depuis les sauvegardes
    console.error('\n  ⚠  Base locale illisible (' + e.message + '). Mise de côté et restauration depuis la dernière sauvegarde…\n');
    durability.quarantine(dataDir);
    db = await open();
  }
  return {
    kind: 'pglite', dataDir,
    query: (t, p) => db.query(t, p), exec: (s) => db.exec(s),
    close: async () => { try { await db.close(); } catch { /* déjà fermée */ } release(); },
  };
}

function getStore() {
  if (!ready) {
    ready = (async () => {
      const db = await openDb();
      const store = makeStore(db);
      await store.init();
      if (db.kind === 'pglite') {
        await durability.attach(store, db.dataDir);
        store.close = async () => { await store.flushBackup(); await db.close(); };
      }
      return store;
    })();
    ready.catch(() => { ready = null; }); // permet de réessayer après une erreur
  }
  return ready;
}

module.exports = { getStore, openDb };
