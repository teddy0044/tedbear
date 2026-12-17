// Mesure de fluidité, chargée seulement avec ?bench dans l'adresse (jamais pour un visiteur).
// Défile tout le site de haut en bas (accélération puis freinage), note la durée de chaque image,
// puis affiche le résultat dans un panneau en bas de page et dans la console (window.__bench).
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runBench(scene, { seconds = 14 } = {}) {
  const out = document.createElement("output");
  out.id = "bench";
  out.setAttribute("aria-live", "polite");
  out.style.cssText =
    "position:fixed;left:12px;bottom:12px;z-index:60;max-width:min(92vw,420px);padding:10px 12px;background:rgb(0 0 0/.88);" +
    "color:#fff;font:12px/1.45 ui-monospace,Menlo,monospace;white-space:pre-wrap;border:1px solid #555;pointer-events:none";
  out.textContent = "Mesure : attente de la 3D…";
  document.body.append(out);

  let errors = 0; // erreurs JS et fichiers introuvables pendant la mesure (la console n'est pas toujours lisible)
  addEventListener("error", () => errors++, true);
  addEventListener("unhandledrejection", () => errors++);
  const root = document.documentElement;
  for (let i = 0; i < 80 && !root.classList.contains("has-3d"); i++) await sleep(100);
  if (!root.classList.contains("has-3d")) {
    out.textContent = "Mesure impossible : la 3D ne s'est pas lancée (page sans 3D affichée).";
    return;
  }
  out.textContent = "Mesure : ouverture et chargement des images…";
  await sleep(3200); // ouverture (2,4 s) + étape 2 du chargement
  root.style.scrollBehavior = "auto";
  scrollTo(0, 0);
  await nextFrame();
  await nextFrame();
  const max = root.scrollHeight - innerHeight;
  const dprDepart = +scene.stats(true).dpr.toFixed(2);
  out.textContent = `Mesure : défilement complet en ${seconds} s…`;

  const dts = [], where = [];
  const tops = [...document.querySelectorAll("main > section")].map((el) => [el.offsetTop, el.id]); // lu une fois, pas à chaque image
  const secAt = () => (tops.filter(([t]) => t <= scrollY + innerHeight / 2).pop() || tops[0])?.[1];
  const t0 = performance.now();
  let last = t0;
  await new Promise((done) => {
    const step = (now) => {
      dts.push(now - last);
      where.push(secAt());
      last = now;
      const p = Math.min(1, (now - t0) / (seconds * 1000));
      const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      scrollTo(0, e * max);
      if (p < 1) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
  dts.shift(); // la première valeur mesure l'attente avant la boucle
  where.shift();
  root.style.scrollBehavior = "";

  const sorted = [...dts].sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const mean = dts.reduce((a, b) => a + b, 0) / dts.length;
  const hz = Math.round(1000 / q(0.5)); // fréquence de l'écran (images au rythme de l'affichage)
  const budget = 1000 / 60;
  const s = scene.stats();
  const r = {
    images: dts.length,
    fpsMoyen: +(1000 / mean).toFixed(1),
    ecranHz: hz,
    p95ms: +q(0.95).toFixed(1),
    p99ms: +q(0.99).toFixed(1),
    pireMs: +sorted[sorted.length - 1].toFixed(1),
    imagesLentes: dts.filter((d) => d > budget * 1.5).length, // > 25 ms : au moins une image de 60 Hz manquée
    ...s,
    dpr: +s.dpr.toFixed(2),
    dprDepart,
    viewport: `${innerWidth}×${innerHeight}`,
    erreurs: errors,
    fichiersEnEchec: performance.getEntriesByType("resource").filter((e) => e.responseStatus >= 400).map((e) => e.name),
    lentesOu: dts.map((d, i) => [d, where[i]]).filter(([d]) => d > budget * 1.5).map(([d, id]) => `${id} ${Math.round(d)} ms`),
  };
  r.verdict = r.fpsMoyen >= 58 && r.p95ms <= 20 ? "60 images/s tenues" : "sous 60 images/s";
  window.__bench = r;
  console.info("[bench]", JSON.stringify(r));
  out.dataset.done = "1";
  out.textContent =
    `${r.verdict}\n` +
    `moyenne ${r.fpsMoyen} im/s (écran ${r.ecranHz} Hz) sur ${r.images} images\n` +
    `p95 ${r.p95ms} ms · p99 ${r.p99ms} ms · pire ${r.pireMs} ms · lentes (>25 ms) ${r.imagesLentes}\n` +
    `calcul scène ${r.workMs} ms/image · palier ${r.tier} · DPR ${r.dprDepart} → ${r.dpr} · ${r.canvas}\n` +
    (r.lentesOu.length ? `images lentes : ${r.lentesOu.join(", ")}\n` : "") +
    `${r.calls} appels de dessin · ${r.triangles} triangles · ${r.textures} textures\n` +
    `erreurs JS ${r.erreurs} · fichiers en échec ${r.fichiersEnEchec.length ? r.fichiersEnEchec.join(", ") : "aucun"}\n` +
    `fenêtre ${r.viewport} · GPU ${r.gpu}`;
}
