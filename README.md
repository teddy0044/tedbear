# Site Ted Bear — refonte 3D + admin

Copie de référence du site, depuis le 01/12/2026 (reprise du travail du 29/11, dossier `2026-11-29 …/site`, gardé en archive).
Tout se trouve dans `site/`. Le mode d'emploi détaillé est dans `site/PRISE-EN-MAIN.md`.

## Lancer

| Quoi | Double-clic | En ligne de commande |
|---|---|---|
| Le site | `site/lancer.command` | `cd site && npm start` → http://127.0.0.1:8080/ |
| L'admin (+ le site) | `site/lancer-admin.command` (s'ouvre déjà connecté) | `cd site && npm run admin` → lien « Connexion directe » affiché |
| Les tests | — | `cd site && npm test` (25 tests : rendu + admin de bout en bout) |
| La mesure de fluidité | — | ouvrir `http://127.0.0.1:8080/?bench` (voir `docs/PERFORMANCE.md`) |

Il faut Node.js, déjà installé sur ce Mac. Ouvert en double-cliquant directement `index.html`, le navigateur bloque la 3D : la page reste lisible, mais sans 3D.

**Mot de passe de l'admin** : un mot de passe a déjà été créé ici lors d'une vérification, le 01/12, et n'a été montré à personne. Pour en avoir un à vous :
`cd site && node admin/server.mjs --reset-password` (il s'affiche une fois), ou bien `ADMIN_PASSWORD="votre-mot-de-passe" npm run admin`.
Le double-clic sur `lancer-admin.command` reste le plus simple : il vous connecte sans mot de passe.

## Ce que contient le dossier

- `site/` : le site statique (HTML lisible sans JavaScript, scène 3D Three.js dans `src/scene.js`), l'admin local (`admin/`) et le contenu (`content/site.json`).
- `site/assets/` : visuels optimisés en WebP 800 et 1600 px, plus des vidéos courtes, tous tirés du dossier Dropbox fourni.
- `docs/AUDIT.md` : audit de l'ancien site et origine de chaque texte (site actuel, press kit du 04/11/2026, Linktree). `docs/inventaire-photos-dropbox.csv` : inventaire des photos.
- `docs/PERFORMANCE.md` : méthode et résultats de la mesure des images par seconde (ordinateur et mobile).
- Les sources brutes (Dropbox, 11 Go) sont restées dans `2026-11-29 …/_sources/`.

## Finitions du 01/12

- **Ouverture** : le logo 3D se pose exactement à la place du logo HTML, qui reste dans la page, invisible. Le passage à la 3D se fait donc sans aucun saut. Ensuite, sur 2,4 s, la caméra avance vers le portrait, qui apparaît en dissolution, et la traînée floue se resserre sur le logo. Pas d'ouverture quand « Réduire les animations » est activé.
- **Mesure intégrée** (`?bench`) : défilement automatique de tout le site et rapport chiffré, chargé seulement avec ce paramètre.

## Pas encore fait

- Mesure sur un vrai iPhone ou Android : seul le simulateur iPhone a été mesuré (voir `docs/PERFORMANCE.md`).
- Rien n'est mis en ligne. Les liens `/blog/…`, `/mentions-legales` et `/confidentialite` pointent encore vers l'ancien site.
