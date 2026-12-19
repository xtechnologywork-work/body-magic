# Body Magic — landing page COD (AR/FR) + CRM

## Lancer en local
```bash
npm install
npm run dev          # http://localhost:3000   |   CRM : http://localhost:3000/admin
```
Réglages dans `.env` (modèle : `.env.example`). Connexion CRM : identifiant `ADMIN_USER`, mot de passe `ADMIN_PASSWORD`.
Sans `DATABASE_URL`, une vraie base PostgreSQL embarquée est utilisée (dossier `data/pgdata`, ignoré par git).

## Test complet de l'API
Dans un terminal : `PORT=3100 npm run dev`, dans un autre : `set -a; . ./.env; set +a; npm test -- http://localhost:3100`
(le test crée des commandes de démonstration : à lancer sur une base de test, jamais sur la production).

## Mise en ligne : GitHub puis Netlify
1. **Base de données** : créez un projet gratuit sur neon.tech, copiez l'URL de connexion (`postgresql://…`).
   Si la connexion échoue, retirez `&channel_binding=require` de l'URL.
2. **GitHub** : créez un dépôt vide, puis
   ```bash
   git init && git add . && git commit -m "Body Magic" && git branch -M main
   git remote add origin https://github.com/VOTRE-COMPTE/body-magic.git && git push -u origin main
   ```
   `.env` et `data/` ne sont pas envoyés (voir `.gitignore`).
3. **Netlify** : Add new site > Import from GitHub. Rien à régler (tout est dans `netlify.toml`).
   Puis Site configuration > Environment variables, ajoutez : `DATABASE_URL`, `ADMIN_USER`, `ADMIN_PASSWORD`,
   (facultatif) `SESSION_SECRET` et `FB_PIXEL_ID`, et relancez un déploiement.
4. Les tables se créent toutes seules à la première visite.

## Pixel Facebook
Mettez l'identifiant dans `FB_PIXEL_ID` (local : `.env`, Netlify : variables d'environnement). Événements envoyés :
`PageView`, `InitiateCheckout` (début du formulaire) et `Purchase` (page de remerciement, une seule fois par commande).

## Où modifier quoi
- Textes AR : `public/index.html` ; textes FR : attributs `data-fr`.
- Prix : `PRICE` dans `lib/core.js` et les textes « 229 ».
- Images : sources dans `assets-src/`, versions WebP dans `public/img/`.
- API : `lib/core.js` · Base : `lib/store-sql.js`, `lib/schema.js`.
