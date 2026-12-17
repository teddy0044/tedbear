# Admin du site Ted Bear — où il est, comment l'ouvrir

Depuis le 01/12, le site et son admin sont **dans ce dossier** : `site/` (copie de référence, voir `README.md`).
La copie du 29/11 (`2026-11-29 …/site`) est gardée en archive : ne plus la modifier.

- **Ouvrir l'admin** : double-cliquer `site/lancer-admin.command` → l'admin s'ouvre déjà connecté (http://127.0.0.1:8090/admin/), le site sur http://127.0.0.1:8090/.
- En ligne de commande : `cd site && npm run admin`
- Choisir son mot de passe : `cd site && node admin/server.mjs --reset-password` (ou `ADMIN_PASSWORD="…" npm run admin`, 10 caractères minimum).
- Tests : `cd site && npm test` (25 tests : rendu + admin de bout en bout).
- Mode d'emploi complet : `site/PRISE-EN-MAIN.md`, rubrique « Admin ».
