# Site Ted Bear — prise en main

## Lancer le site

Double-cliquer sur **`lancer.command`** (dans ce dossier). Le script génère la page, choisit un port libre (8080 ou le suivant) et ouvre le navigateur sur http://127.0.0.1:PORT.
En ligne de commande : `cd site && npm start`, puis ouvrir l'adresse affichée.

Le site doit passer par ce petit serveur local : ouvert directement en double-cliquant `index.html`, le navigateur bloque la 3D (la page reste lisible, sans 3D).

Besoin : Node.js (déjà installé sur ce Mac) pour générer la page et la servir (`tools/serve.mjs`). Sans Node, le lanceur se rabat sur Python 3 avec la dernière page générée.

## Admin : gérer le contenu sans toucher au code

Double-cliquer sur **`lancer-admin.command`**. L'admin s'ouvre **déjà connecté** dans le navigateur (lien à usage unique, valable 15 min), sur http://127.0.0.1:8090/admin/ ; le site est sur http://127.0.0.1:8090/.
En ligne de commande : `cd site && npm run admin`, puis ouvrir le lien « Connexion directe » affiché.

- **Mot de passe** : généré et affiché dans le terminal au premier lancement (notez-le), pour les connexions suivantes. Il est stocké haché dans `../.admin/credentials.json` (hors du dossier `site/` publié). Perdu : `node admin/server.mjs --reset-password`. Ou imposer le sien : `ADMIN_PASSWORD="…" npm run admin` (10 caractères min.).
- **Rubriques** : modifier les 7 rubriques (textes, photos, listes : sorties, dates, soutiens, lieux, réseaux, contacts, journal…), les masquer/réafficher ; **+ Nouvelle rubrique** pour en créer (créée masquée, affichée avant Bookings, avec son entrée de menu et sa photo dans la 3D), la réordonner ou la supprimer.
- **Médias** : importer photos (JPEG/PNG/WebP/HEIC → WebP 800 + 1600 px, jamais agrandies, métadonnées retirées) et vidéos (→ MP4 sans son 1280 px + image fixe), voir où chaque fichier est utilisé, supprimer ceux qui ne servent plus (refusé tant qu'un fichier est utilisé).
- **Enregistrer** (ou Cmd+S) : le contenu est vérifié (champs, liens, fichiers existants), la version précédente est gardée (**Historique**, 30 versions, restaurables) et `index.html` est regénéré aussitôt. Si `site.json` a été modifié ailleurs entre-temps, l'enregistrement est refusé plutôt que d'écraser.
- Sécurité : l'admin n'écoute que sur 127.0.0.1, session en cookie HttpOnly/SameSite=Strict, contrôle d'origine et d'hôte, 5 essais de connexion par minute, le code de l'admin et les fichiers cachés ne sont jamais servis.
- Tests : `npm test` (rendu + admin de bout en bout sur une copie temporaire du site).

Pour mettre en ligne : publier `index.html`, `styles.css`, `src/`, `vendor/`, `assets/`, `content/site.json` ; l'admin reste un outil local (pas de dossier `admin/` ni `content/.history/` sur l'hébergeur).

## Modifier le contenu à la main (sans l'admin)

Tout le contenu est dans **`content/site.json`** : textes, chiffres, sorties, dates, lieux, soutiens, réseaux, contact, articles, photos. Même structure que la table `site_settings` de l'ancien admin.

1. Modifier `content/site.json` (un éditeur de texte suffit ; garder les guillemets et les virgules).
2. Relancer `lancer.command`, ou `node tools/build.mjs`. La page `index.html` est regénérée (elle reste lisible sans JavaScript, ce qui est bon pour Google).

Repères :
- **Ajouter une date** : dans `upcomingGigs`, une ligne `{ "id": 6, "date": "2027-02-14", "venue": "…", "city": "…", "country": "…", "ticketUrl": "https://…", "visible": true }`. Les dates passées disparaissent toutes seules ; sans date à venir, le site renvoie vers Bandsintown.
- **Masquer une rubrique** : `sectionVisibility` → `"Support": false` (la rubrique et son entrée de menu disparaissent).
- **Masquer un élément** : `"visible": false` sur la ligne concernée.
- **Ajouter une sortie** : copier un bloc de `releases`, changer titre, pochette (`assets/img/…webp`) et liens Spotify.
- Seuls les liens `https://`, `mailto:`, `tel:` et les chemins `assets/…` sont acceptés ; le reste est ignoré par sécurité.

## Ajouter ou changer des visuels

Photos : déposer deux versions WebP dans `assets/img/` nommées `nom-800.webp` et `nom-1600.webp`, puis indiquer `assets/img/nom` (sans suffixe) dans `media.photos` et une description dans `media.alts`. Conversion depuis un JPEG sur Mac :

```
sips -s format jpeg -Z 1600 photo.jpg --out /tmp/a.jpg && cwebp -q 74 /tmp/a.jpg -o assets/img/nom-1600.webp
sips -s format jpeg -Z 800  photo.jpg --out /tmp/b.jpg && cwebp -q 74 /tmp/b.jpg -o assets/img/nom-800.webp
```

Vidéo live : remplacer `assets/video/live-loop.mp4` (vertical 720×1280, ~8 s, sans son, H.264) et `live-poster.webp`.

## Brancher un backend (contenu modifiable en ligne)

Le site lit `content/site.json` par défaut. Pour retrouver un admin en ligne comme avant, renseigner `src/config.js` :

```js
export const BACKEND = { provider: "supabase", url: "https://VOTRE-PROJET.supabase.co", anonKey: "clé anon publique", table: "site_settings", id: 1 };
```

La table attendue : `site_settings (id int primary key, data jsonb, updated_at timestamptz)`, avec la ligne `id = 1` dont `data` contient le même JSON que `content/site.json`. Si le backend ne répond pas en 4 s, le site garde le contenu local.

**Reste à raccorder (option en ligne)** : l'admin local ci-dessus écrit `content/site.json`. Pour éditer en ligne, il faudrait créer ce projet Supabase (l'ancien n'existe plus), avec une règle de lecture publique et une écriture réservée à un compte authentifié, et y faire écrire l'admin (l'ancien admin Readdy ne peut pas être réutilisé tel quel, et ses identifiants sont exposés, voir `docs/AUDIT.md`).

## 3D, accessibilité et repli

- Le menu, les textes, les liens et les photos existent dans la page HTML ; la scène 3D (`src/scene.js`) n'est qu'un décor (`aria-hidden`).
- Qualité selon l'appareil, réglée dans le tableau `TIERS` de `src/scene.js` (`low` téléphones, `mid` tablettes, `high` ordinateurs). Pour forcer un palier lors d'un test : `?tier=low`.
- Si la 3D est indisponible (pas de WebGL, mode économie de données, plantage à la visite précédente), la page s'affiche avec ses photos, sans 3D.
- « Réduire les animations » activé dans le système : la caméra passe d'une rubrique à l'autre sans mouvement, rien ne bouge au repos, la vidéo reste sur son image fixe.

## Contrôles

- **Fluidité** : ouvrir `http://127.0.0.1:PORT/?bench` (options `&tier=low|mid|high`, `&dpr=2`). Le site défile tout seul en 14 s, puis un panneau affiche les images/s, les images lentes et la rubrique où elles tombent, ainsi que les erreurs JS et les fichiers en échec. Méthode et résultats : `../docs/PERFORMANCE.md`. Le serveur fourni n'écoute que sur ce Mac (127.0.0.1) : pour mesurer sur un vrai téléphone, il faut publier le site sur un hébergement de test, ou ajouter au serveur une option d'écoute sur le réseau local (non fournie aujourd'hui).

- `node --test tools/test-render.mjs` : tests du rendu (sécurité des liens, dates, rubriques masquées).
- `node tools/qa.mjs http://127.0.0.1:PORT/ ../captures` : captures bureau/mobile, mouvement réduit, sans WebGL, sans JavaScript, erreurs console, vérification des liens (nécessite Playwright).

## Mise en ligne

Rien n'a été mis en ligne. Le dossier `site/` est statique : il peut être hébergé tel quel (Netlify, Vercel, OVH…) une fois validé. À prévoir avant : remplacer l'ancien site, rediriger ou recréer `/blog/…`, `/mentions-legales` et `/confidentialite` (aujourd'hui, le nouveau site renvoie vers ces pages de l'ancien).
