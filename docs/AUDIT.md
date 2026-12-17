# Audit de tedbearofc.com et inventaire des visuels — 29/11/2026

## 1. Le site actuel

**Technique** : application React générée avec Readdy.ai (une seule page `<div id="root">`, tout le contenu est injecté en JavaScript, bundle de 611 Ko). Langue : anglais (`lang="en"`). Police Space Grotesk, icônes Remix Icon + Font Awesome, statistiques Readdy.

**Pages (sitemap)** : `/` (press kit en une page), `/blog` + 3 articles, `/mentions-legales`, `/confidentialite`, `/admin` (exclu des robots).

**Rubriques de la page d'accueil** (ordre du menu) : Home, Bio, Music, Support (masquée par l'admin), Live, Contact, About.

| Rubrique | Contenu affiché |
|---|---|
| Home | Logo blanc, tagline « International DJ & Electronic Music Producer », genres, Bordeaux, liens Spotify / Instagram / SoundCloud |
| Bio | Biographie (3 paragraphes), 4 chiffres : 1M+ auditeurs mensuels, 30M+ streams, 30+ vols en 2025, 10+ pays |
| Music | 2 sorties : MESSY (Lola Young — Ted Bear Remix, 10M+ streams, 10 000+ téléchargements DJ), IN THE END (Ted Bear & Aden Lou, 8M+), lecteurs Spotify |
| Support | David Guetta, Keinemusik, Bob Sinclar, Levi, Alex Wann, Topic, Feder + 8 clubs joués |
| Live | Dates à venir (toutes en 2025, donc passées : la page affiche « No upcoming gigs ») + Bandsintown, listes International et France |
| Contact | Booking direct : tedbearofc@gmail.com, +33 7 50 80 22 75, réseaux |
| About | Texte SEO, liens vers le journal, mentions légales, confidentialité |
| Blog | 3 guides (oct. 2026) : construire un DJ set, melodic techno, afro house |

**Back-office (`/admin`)** : un panneau qui modifie une seule ligne JSON (`site_settings`, id = 1) dans Supabase, synchronisée en temps réel. Champs gérés : artiste (textes, chiffres, photo), sorties, soutiens, clubs, dates, lieux international/France, contacts, réseaux, visibilité des rubriques, Bandsintown, synchronisation Spotify, lien du press kit, mentions légales, bouton « Reset all data ».

## 2. Problèmes constatés sur le site en ligne

1. **Backend hors service** : l'adresse du projet Supabase ne résout plus (NXDOMAIN). Les visiteurs voient les valeurs par défaut du code ; les modifications de l'admin ne s'enregistrent plus nulle part. Ce projet n'existe pas dans le compte Supabase connecté (seul « Wavinbox » y figure).
2. **Mauvais liens Spotify** : l'ID artiste du site ouvre la page de **Tame Impala** ; le lecteur « In The End » joue **« Never Gonna Give You Up »** ; l'ID de « Messy » n'existe pas. Les bons liens viennent du Linktree officiel (artiste `6EAniunkALjznZaST9bmiZ`).
3. **Lien SoundCloud cassé** : `soundcloud.com/tedbear_ofc` → 404. Le bon compte est `soundcloud.com/tedbearofc`.
4. **Pochettes générées par IA** : les visuels de « MESSY » et « IN THE END » sont des images IA de Readdy, pas les vraies pochettes.
5. **Image de partage et favicon absents** : `og-image.jpg` et `favicon.png` → 404 (aperçus de liens vides sur les réseaux).
6. **Sécurité de l'admin** : l'identifiant et le mot de passe de l'admin sont **écrits dans le JavaScript public** (simplement encodés en base64, donc lisibles par n'importe qui) ; ils n'ont été ni décodés ni copiés ici. Les écritures se font avec la clé publique, donc la table accepte probablement les modifications de n'importe qui. Le modèle prévoit aussi d'y stocker le « client secret » Spotify, lisible publiquement. → **Changer ces identifiants** avant toute réutilisation.
7. **Chiffres dépassés** : le press kit du 04/11/2026 indique « In The End » à plus de 15M streams (site : 8M+), 120+ vols en 2026 (site : 30+ en 2025), et ajoute Adriatique aux soutiens.

## 3. Inventaire du Dropbox « TED BEAR BOOKINGS »

| Dossier | Contenu | Utilisé dans le nouveau site |
|---|---|---|
| `LOGO/` | Logo chrome (PNG 3679×4598, fond transparent), logo texte noir et blanc (PNG + SVG ; les SVG sont des tracés d'image avec fond noir, peu utiles) | Logo chrome (accueil 3D, repli), logo blanc (en-tête), favicon |
| `Photos/` | 107 images (85 JPG, 22 PNG) + 18 vidéos `.mov` ; sous-dossiers `PRESS SHOTS` (séances du 04/06/2026 et du 15/07/2025), `SHOWS` (clubs, écrans « TED BEAR »), `RANDOM` (lifestyle) — détail : `inventaire-photos-dropbox.csv`, planches `planche-photos-1..3.jpg` | 4 photos de shows + 1 portrait (voir ci-dessous) |
| `Videos/` | 16 vidéos `.mov` verticales 4K (≈ 4,2 Go, 200–520 Mo chacune) | `3.mov` : boucle de 8 s, 720p, 1,1 Mo (soirée La Cherry) |
| `PRESSKIT TEDBEAR 04_11_2026.pdf` | Press kit officiel (bio, musique, expérience, identité, soutiens, contact) | Source des textes Identity, Music et des chiffres récents |

**Visuels retenus** (tous convertis en WebP 800 et 1600 px, 2,6 Mo d'assets au total) : portrait principal (MAIN PRESS), portraits mains ouvertes / capuche / ombre (photos déjà publiées sur le site), portrait debout (PRESS SHOTS 15/07/2025), 4 photos de shows (SHOWS 28/09/2025 00:47 et 01:12 et 01:26, SHOWS 15/10/2025 « (3) »), vraies pochettes Spotify (Messy, In The End, Keep Me Waiting).

**Non téléchargé** : les 18 vidéos du dossier `Photos/SHOWS` (restées dans `_sources/dropbox/Photos.zip`) et 15 des 16 vidéos de `Videos/`.

## 4. Sources des textes du nouveau site

Tout vient de trois sources, sans ajout : le site actuel (valeurs du code), le press kit du 04/11/2026, le Linktree officiel (`linktr.ee/tedbear_ofc`) pour les liens et les titres de morceaux. Quand le site et le press kit se contredisent, c'est le press kit, plus récent, qui est retenu ; le détail est noté dans `site/content/site.json` (`_meta`, `stats[].source`).
