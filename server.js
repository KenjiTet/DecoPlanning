const express = require('express');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

if (!process.env.ADMIN_PASSWORD) { console.error('ADMIN_PASSWORD manquant'); process.exit(1); }

// Dossier des données : le volume Railway (variable fournie automatiquement par Railway)
const dataDir = process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_DIR || path.join(__dirname, 'data');
if (process.env.RAILWAY_ENVIRONMENT && !process.env.RAILWAY_VOLUME_MOUNT_PATH) {
  console.error('Aucun volume Railway attaché : les formulaires seraient perdus. Ajoutez un volume au service.');
  process.exit(1);
}
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'deco.db'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = FULL');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS projets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cree_le TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projet_id INTEGER NOT NULL REFERENCES projets(id) ON DELETE CASCADE,
    categorie TEXT NOT NULL,
    mime TEXT NOT NULL,
    contenu BLOB NOT NULL
  );
`);
console.log('Base de données : ' + path.join(dataDir, 'deco.db'));

const insertProjet = db.prepare('INSERT INTO projets (data) VALUES (?)');
const insertPhoto = db.prepare('INSERT INTO photos (projet_id, categorie, mime, contenu) VALUES (?,?,?,?)');
const enregistrer = db.transaction((data, photos) => {
  const id = insertProjet.run(JSON.stringify(data)).lastInsertRowid;
  for (const p of photos) {
    const m = /^data:(image\/[\w.+-]+);base64,(.+)$/.exec(p.src || '');
    if (!m) continue;
    insertPhoto.run(id, p.categorie === 'inspi' ? 'inspi' : 'piece', m[1], Buffer.from(m[2], 'base64'));
  }
  return Number(id);
});

const app = express();
app.use(express.json({ limit: '60mb' }));

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Public ----------
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'formulaire.html')));
app.get('/zoom.js', (req, res) => res.sendFile(path.join(__dirname, 'public', 'zoom.js')));

app.post('/api/projets', (req, res) => {
  const { data, photos } = req.body || {};
  if (!data || typeof data !== 'object') return res.status(400).json({ error: 'Données manquantes' });
  try {
    const id = enregistrer(data, Array.isArray(photos) ? photos : []);
    res.json({ ok: true, id });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur lors de l'enregistrement" });
  }
});

// ---------- Admin (mot de passe) ----------
function auth(req, res, next) {
  const [type, b64] = (req.headers.authorization || '').split(' ');
  if (type === 'Basic' && b64) {
    const pass = Buffer.from(b64, 'base64').toString().split(':').slice(1).join(':');
    if (pass === process.env.ADMIN_PASSWORD) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Admin"').status(401).send('Accès refusé');
}

const page = (title, body) => `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>
body{margin:0;background:#f6f1ea;color:#2b2622;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.5}
.wrap{max-width:800px;margin:0 auto;padding:24px 16px 48px}
h1{font-family:Georgia,serif;font-weight:normal}
a{color:#b5653f}
.card{display:flex;align-items:center;gap:12px;background:#fff;border:1px solid #e6ddd2;border-radius:12px;padding:14px 18px;margin-bottom:10px;text-decoration:none;color:inherit}
.card small{color:#7a6f66}
section{background:#fff;border:1px solid #e6ddd2;border-radius:12px;padding:18px;margin-bottom:14px}
dt{font-weight:600;font-size:14px;margin-top:10px} dd{margin:0;white-space:pre-wrap}
.photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.photos img{width:100%;border-radius:8px}
.card a.lien{flex:1;text-decoration:none;color:inherit}
.del{border:1px solid #d9b3a3;background:#fff;color:#a33;border-radius:8px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer}
.del:hover{background:#a33;color:#fff}
.copy{background:#fff;border:1px solid #e6ddd2;border-radius:12px;padding:12px 16px;margin-bottom:20px;font-size:14px}
</style></head><body><div class="wrap">${body}</div><script src="/zoom.js"></script></body></html>`;

app.get('/admin', auth, (req, res) => {
  const rows = db.prepare('SELECT id, cree_le, data FROM projets ORDER BY id DESC').all().map(r => ({ ...r, data: JSON.parse(r.data) }));
  const lien = `${req.protocol}://${req.get('host')}/`;
  const list = rows.map(r => `<div class="card"><a class="lien" href="/admin/projet/${r.id}">
    <strong>${esc(titreProjet(r.data))}</strong><br>
    <small>${esc(client(r.data))}${r.data.piece ? ' — ' + esc(r.data.piece) : ''} · ${date(r.cree_le)}</small></a>
    ${boutonSupprimer(r.id, r.data)}</div>`).join('');
  res.send(page('Projets', `<h1>Projets reçus (${rows.length})</h1>
    <div class="copy">Lien à envoyer : <a href="${esc(lien)}">${esc(lien)}</a></div>
    ${list || '<p>Aucun projet pour le moment.</p>'}`));
});

const client = d => [d.prenom, d.nom].filter(Boolean).join(' ') || 'Sans nom';
const titreProjet = d => d.projet || client(d);
const date = s => new Date(s).toLocaleString('fr-CH', { timeZone: 'Europe/Zurich' });
const boutonSupprimer = (id, d) => `<form method="post" action="/admin/projet/${id}/supprimer"
  onsubmit="return confirm(${esc(JSON.stringify('Supprimer définitivement le projet « ' + titreProjet(d) + ' » et ses photos ?'))})">
  <button class="del">Supprimer</button></form>`;

app.post('/admin/projet/:id/supprimer', auth, (req, res) => {
  db.prepare('DELETE FROM projets WHERE id=?').run(parseInt(req.params.id, 10));
  res.redirect('/admin');
});

const LABELS = [
  ['Projet', [['projet', 'Nom du projet']]],
  ['Coordonnées', [['prenom', 'Prénom'], ['nom', 'Nom'], ['adresse', 'Adresse'], ['email', 'E-mail'], ['tel', 'Téléphone']]],
  ['Logement', [['statut', 'Statut'], ['trous', 'Peut-on percer ?'], ['peinture', 'Peut-on peindre ?']]],
  ['La pièce', [['piece', 'Pièce'], ['type', 'Type de modification'], ['commentaires', 'Ce qui ne va pas / manque / fonctionne'],
    ['personnes', 'Nombre de personnes'], ['animaux', 'Animaux'], ['garder', 'Meubles à garder'], ['pasGarder', 'Meubles à ne pas garder']]],
  ['Budget', [['budget', 'Budget (CHF)']]],
  ['Inspirations', [['lien', 'Lien']]],
];

app.get('/admin/projet/:id', auth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const rows = [db.prepare('SELECT * FROM projets WHERE id=?').get(id)];
  if (!rows[0]) return res.status(404).send('Introuvable');
  const d = JSON.parse(rows[0].data);
  const ph = db.prepare('SELECT id, categorie FROM photos WHERE projet_id=? ORDER BY id').all(id);
  const gal = cat => {
    const l = ph.filter(p => p.categorie === cat);
    return l.length ? `<div class="photos">${l.map(p => `<img src="/admin/photo/${p.id}" loading="lazy">`).join('')}</div>` : '<p><small>Aucune photo</small></p>';
  };
  const sections = LABELS.map(([titre, champs]) => `<section><h2>${titre}</h2><dl>${champs.map(([k, l]) => {
    const v = Array.isArray(d[k]) ? d[k].join(', ') : d[k];
    return `<dt>${l}</dt><dd>${esc(v) || '—'}</dd>`;
  }).join('')}</dl>${titre === 'La pièce' ? '<h3>Photos de la pièce</h3>' + gal('piece') : ''}${titre === 'Inspirations' ? '<h3>Images</h3>' + gal('inspi') : ''}</section>`).join('');
  res.send(page('Projet', `<p><a href="/admin">← Tous les projets</a></p>
    <h1>${esc(titreProjet(d))}</h1>
    <p><small>${esc(client(d))} · reçu le ${date(rows[0].cree_le)}</small></p>${sections}
    ${boutonSupprimer(id, d)}`));
});

app.get('/admin/photo/:id', auth, (req, res) => {
  const rows = [db.prepare('SELECT mime, contenu FROM photos WHERE id=?').get(parseInt(req.params.id, 10))];
  if (!rows[0]) return res.status(404).end();
  res.type(rows[0].mime).set('Cache-Control', 'private, max-age=86400').send(rows[0].contenu);
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log('Serveur sur le port ' + port));
