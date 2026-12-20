'use strict';
/**
 * Durabilité des données (mode local PGlite).
 *  1. Verrou : un seul serveur à la fois peut ouvrir data/pgdata (deux processus = base corrompue).
 *  2. Sauvegarde JSON atomique (écrire → fsync → renommer) après CHAQUE changement de commande,
 *     + sauvegarde périodique des statistiques ; rotation automatique.
 *  3. Récupération au démarrage : base illisible -> mise de côté (jamais supprimée) + restauration ;
 *     commandes manquantes -> réinjectées depuis la dernière sauvegarde valide.
 */
const fs = require('fs');
const path = require('path');

const ts = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function acquireLock(dir) {
  const file = path.join(dir, '.server.lock');
  for (let i = 0; i < 40; i++) { // jusqu'à ~10 s (redémarrage --watch)
    let pid = 0;
    try { pid = Number(fs.readFileSync(file, 'utf8')) || 0; } catch { /* pas de verrou */ }
    if (!pid || pid === process.pid || !alive(pid)) {
      fs.writeFileSync(file, String(process.pid));
      const release = () => { try { if (Number(fs.readFileSync(file, 'utf8')) === process.pid) fs.unlinkSync(file); } catch { /* ok */ } };
      process.on('exit', release);
      return release;
    }
    await sleep(250);
  }
  throw new Error('Un autre serveur Body Magic utilise déjà la base (processus ' + fs.readFileSync(file, 'utf8') + '). Fermez-le avant d\'en lancer un second, sinon les données risquent d\'être corrompues.');
}

function readJson(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    return j && j.app === 'body-magic' && Array.isArray(j.orders) ? j : null;
  } catch { return null; }
}
function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
function prune(dir, keep) {
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    files.slice(0, Math.max(0, files.length - keep)).forEach((f) => fs.unlinkSync(path.join(dir, f)));
  } catch { /* ok */ }
}
function newestValid(root) {
  const cands = [path.join(root, 'latest.json')];
  for (const sub of ['ring', 'hourly']) {
    try { fs.readdirSync(path.join(root, sub)).filter((f) => f.endsWith('.json')).sort().reverse().forEach((f) => cands.push(path.join(root, sub, f))); } catch { /* ok */ }
  }
  for (const f of cands) { const j = readJson(f); if (j) return { snap: j, file: f }; }
  return null;
}

/** Met de côté une base illisible (sans jamais l'effacer). */
function quarantine(dataDir) {
  const src = path.join(dataDir, 'pgdata');
  if (fs.existsSync(src)) fs.renameSync(src, path.join(dataDir, 'pgdata.corrupt-' + ts()));
}

async function attach(store, dataDir) {
  const root = path.join(dataDir, 'backups');
  ['ring', 'hourly', 'manual'].forEach((d) => fs.mkdirSync(path.join(root, d), { recursive: true }));
  const info = { lastBackupAt: 0, lastError: '', recovered: 0, backups: 0 };
  const deleted = new Set();
  const prev = newestValid(root);
  if (prev && Array.isArray(prev.snap.deletedIds)) prev.snap.deletedIds.forEach((i) => deleted.add(i));

  // récupération : réinjecte ce qui manque dans la base
  if (prev) {
    const before = (await store.health()).orders;
    const added = await store.importAll(prev.snap, [...deleted]);
    if (added) {
      info.recovered = added;
      console.warn(`  ⚠  Récupération : ${added} commande(s) restaurée(s) depuis ${path.basename(prev.file)} (base : ${before} → ${before + added}).`);
    }
  }

  let chain = Promise.resolve();
  function snapshot(kind) {
    chain = chain.then(async () => {
      try {
        const snap = await store.exportAll();
        snap.deletedIds = [...deleted].slice(-5000);
        const text = JSON.stringify(snap);
        writeAtomic(path.join(root, 'latest.json'), text);
        const stamp = ts() + '-' + String(Date.now() % 1000).padStart(3, '0');
        if (kind === 'order') { writeAtomic(path.join(root, 'ring', stamp + '.json'), text); prune(path.join(root, 'ring'), 200); }
        else { writeAtomic(path.join(root, 'hourly', ts().slice(0, 10) + '.json'), text); prune(path.join(root, 'hourly'), 168); }
        info.lastBackupAt = Date.now(); info.backups++; info.lastError = '';
      } catch (e) { info.lastError = e.message; console.error('[backup]', e.message); }
    });
    return chain;
  }

  // chaque changement de commande est sauvegardé AVANT de répondre au client
  for (const m of ['insertOrder', 'updateOrder', 'deleteOrder']) {
    const orig = store[m].bind(store);
    store[m] = async (...a) => {
      const r = await orig(...a);
      if (m === 'deleteOrder' && r) deleted.add(a[0]);
      await snapshot('order');
      return r;
    };
  }
  let dirty = false;
  for (const m of ['trackView', 'trackForm']) {
    const orig = store[m].bind(store);
    store[m] = async (...a) => { const r = await orig(...a); dirty = true; return r; };
  }
  const timer = setInterval(() => { if (dirty) { dirty = false; snapshot('stats'); } }, 20000);
  timer.unref();

  await snapshot('stats'); // état initial sain dès le démarrage
  const baseHealth = store.health.bind(store);
  store.health = async () => {
    let files = 0;
    try { files = fs.readdirSync(path.join(root, 'ring')).length + fs.readdirSync(path.join(root, 'hourly')).length; } catch { /* ok */ }
    return { ...(await baseHealth()), backupDir: root, lastBackupAt: info.lastBackupAt, backupFiles: files, backupError: info.lastError, recovered: info.recovered };
  };
  store.flushBackup = async () => { clearInterval(timer); await snapshot('stats'); };
  store.manualBackup = async () => { await snapshot('order'); fs.copyFileSync(path.join(root, 'latest.json'), path.join(root, 'manual', 'backup-' + ts() + '.json')); prune(path.join(root, 'manual'), 60); };
}

module.exports = { acquireLock, quarantine, attach };
