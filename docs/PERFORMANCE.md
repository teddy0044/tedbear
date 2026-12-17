# Fluidité de la scène 3D — mesures du 01/12/2026

## Méthode

Mode de mesure intégré au site : ajouter `?bench` à l'adresse (ex. `http://127.0.0.1:8080/?bench`).
Le module `site/src/bench.js` n'est chargé qu'avec ce paramètre : un visiteur normal ne le reçoit jamais.

1. Attend que la 3D soit lancée, puis 3,2 s (ouverture + chargement de toutes les images).
2. Fait défiler **tout le site** de haut en bas en 14 s (accélération puis freinage), au rythme de l'écran.
3. Note la durée de chaque image et affiche, en bas à gauche : images/s moyennes, fréquence de l'écran, p95/p99/pire durée,
   nombre d'images lentes (> 25 ms, donc au moins une image manquée à 60 Hz) et la rubrique où elles tombent,
   temps de calcul de la scène par image, palier, résolution réelle, appels de dessin, erreurs JS et fichiers en échec.
   Le même résultat est dans la console (`[bench]`) et dans `window.__bench`.

Options : `&tier=low|mid|high` force un palier, `&dpr=2` force la résolution (pour éprouver un écran Retina).
Verdict « 60 images/s tenues » si la moyenne est ≥ 58 im/s et le p95 ≤ 20 ms.

## Résultats

| Cas | Navigateur / appareil | Palier · résolution | Moyenne | p95 | Images lentes | Erreurs |
|---|---|---|---|---|---|---|
| Ordinateur, auto | Navigateur Lumi, Mac M4 Pro, écran 120 Hz, fenêtre 1294×1015 | high · DPR 0,9 · 1169×917 | **120,1 im/s** | 9,2 ms | 0 (pire 9,4 ms) | 0 JS, 0 fichier |
| Ordinateur, pire cas Retina | idem, `?tier=high&dpr=2` | high · DPR 2 · 2588×2030 | **120 im/s** | 9,2 ms | 0 (pire 9,4 ms) | — |
| Mobile, 1er passage (cache vide) | Safari, simulateur iPhone 17 Pro, 402×714 | low · DPR 1,5 · 603×1071 | **59,1 im/s** (écran 59 Hz) | 18 ms | 5 (pire 172 ms) | — |
| Mobile, 2e passage | idem | low · DPR 1,5 | **60 im/s** | 17 ms | 1 (27 ms, rubrique Support) | — |

Coût de la scène : 4 à 5 appels de dessin, 5 000 triangles (low) à 40 000 (high), 20 textures, 0,2 ms (Mac) à 1,8 ms (simulateur)
de calcul par image. L'échelle de qualité automatique (baisse de résolution si < 40 im/s pendant 1,5 s) ne s'est jamais déclenchée.

## Limites, à dire franchement

- **Pas de mesure sur un vrai téléphone.** Le simulateur iPhone utilise la carte graphique du Mac : il valide la mise en page mobile,
  le palier `low` et l'absence d'erreur, pas les performances d'un iPhone ou d'un Android d'entrée de gamme. À faire avant la mise en ligne :
  ouvrir l'adresse du site suivie de `?bench` sur un iPhone et sur un Android milieu de gamme, et noter le panneau. Le serveur local n'écoute que
  sur le Mac : il faut donc un hébergement de test, ou une option d'écoute réseau à ajouter au serveur.
- L'à-coup de 172 ms du premier passage sur simulateur (cache vide) n'a pas été rattaché à une rubrique : il n'est pas réapparu ensuite.
  Hypothèse non vérifiée : démarrage à froid d'une vidéo ou d'une texture.
- Le Mac de mesure est puissant (M4 Pro). Un ordinateur modeste n'a pas été testé.
- La mesure précédente de l'équipe (8 im/s) avait été prise avec un rendu logiciel sans carte graphique : elle ne reflétait pas le site.
