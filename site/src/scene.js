// Scène 3D pilotée par le scroll. La page possède le scroll et le DOM ; la scène ne fait que dessiner.
import * as THREE from "three";
import { RoomEnvironment } from "../vendor/three/addons/RoomEnvironment.js";

// ---- Table des appareils : une ligne par build, tous les réglages au même endroit ----
export const TIERS = {
  low: { maxDpr: 1.5, minDpr: 1, antialias: false, tubes: 1, tubeSeg: 420, radialSeg: 6, particles: 380, photo: 800, taps: 3 },
  mid: { maxDpr: 1.5, minDpr: 1, antialias: true, tubes: 2, tubeSeg: 700, radialSeg: 8, particles: 900, photo: 1600, taps: 5 },
  high: { maxDpr: 2, minDpr: 1, antialias: true, tubes: 2, tubeSeg: 1000, radialSeg: 10, particles: 1600, photo: 1600, taps: 5 },
};

export function pickTier() {
  const coarse = matchMedia("(pointer: coarse)").matches;
  const minEdge = Math.min(screen.width, screen.height);
  if (coarse && minEdge < 600) return "low";
  if (coarse) return "mid";
  return "high";
}

const STEP = 16; // distance entre deux « stations » (une par rubrique)

// ---- Direction artistique : où flotte chaque image / vidéo, par rubrique ----
// x est donné pour le côté opposé au texte (inversé automatiquement), z vers l'avant de la caméra.
// gray : 1 = noir et blanc (portraits), ~0.3 = couleur de show étalonnée comme le reste.
const SHOW = 0.3;
const LAYOUT = {
  home: [{ photo: "hero", h: 9.2, x: 0, y: 0.2, z: -5, gray: 0, op: 0.85 }],
  bio: [{ photo: "bio", h: 4.8, x: 2.9, y: 0.1, z: -1.6, gray: 0 }],
  music: [
    { photo: "music", h: 5.4, x: 3.4, y: 0.4, z: -2.4, gray: 0, op: 0.6 },
    { video: "hands", h: 5, x: 3.3, y: -0.5, z: -8.5, gray: SHOW, rot: -0.12 },
  ],
  live: [
    { video: "cherry", h: 7, x: 2.7, y: 0, z: -1.4, gray: SHOW },
    { video: "decks", h: 5, x: 3.4, y: 0.3, z: -9, gray: SHOW, rot: -0.12 },
  ],
  support: [
    { photo: "support", h: 4.6, x: 2.9, y: 0, z: -1.6, gray: SHOW },
    { video: "crowd", h: 5, x: 3.5, y: -0.3, z: -8.5, gray: SHOW, rot: -0.12 },
  ],
  about: [
    { photo: "identity", h: 4.8, x: 2.9, y: 0, z: -1.6, gray: 0 },
    { video: "booth", h: 5, x: 3.4, y: 0.2, z: -8.5, gray: SHOW, rot: -0.12 },
  ],
  contact: [{ photo: "contact", h: 5.2, x: 2.9, y: 0, z: -1.6, gray: 0 }],
};

const MEDIA_VS = /* glsl */ `
varying vec2 vUv;
varying float vDepth;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

// Un seul traitement pour toutes les photos et vidéos : traînée de vitesse, étalonnage commun,
// grain d'écran, masque ovale à bord irrégulier (jamais de rectangle), dissolution au bruit.
const MEDIA_FS = /* glsl */ `
uniform sampler2D map;
uniform float uOpacity, uGray, uTime, uSmear, uSeed, uEdge, uIntro;
uniform vec2 uFog;
varying vec2 vUv;
varying float vDepth;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
}
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < TAPS; i++) {
    float o = (float(i) / float(TAPS - 1) - 0.5) * uSmear;
    c += texture2D(map, vUv + vec2(o, 0.0)).rgb;
  }
  c /= float(TAPS);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = sqrt(mix(c, vec3(l), uGray));                       // espace perceptif pour l'étalonnage
  c = mix(c, smoothstep(0.04, 0.96, c), 0.7);             // courbe en S : noirs écrasés, contraste press kit
  c += (hash(gl_FragCoord.xy + fract(uTime * 7.0) * 311.0) - 0.5) * 0.07; // même grain partout
  c = max(c, 0.0);
  c *= c;
  vec2 q = (vUv - 0.5) * 2.0;
  float r = length(q) + (vnoise(vUv * 3.0 + uSeed) - 0.5) * 0.16;
  float mask = 1.0 - smoothstep(0.12, 0.9, r);            // ovale très doux, nul sur tout le bord du plan
  mask *= smoothstep(0.0, uEdge, vUv.x) * smoothstep(1.0, 1.0 - uEdge, vUv.x) * smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.8, vUv.y);
  mask *= mix(0.6, 1.0, smoothstep(0.02, 0.3, l));        // les ombres se mélangent au noir
  float fade = (1.0 - smoothstep(uFog.x, uFog.y, vDepth)) * smoothstep(2.0, 6.5, vDepth);
  float n = vnoise(vUv * 6.0 - uSeed) * 0.55;
  float dissolve = smoothstep(n, n + 0.45, fade * uIntro); // entrée / sortie en dissolution, pas en fondu plat (ouverture comprise)
  gl_FragColor = vec4(c, mask * dissolve * uOpacity);
  #include <colorspace_fragment>
}`;

const LOGO_AR = 296 / 2048; // logo plat (logo-flat.webp)
const TRAIL_W = 2560 / 2048, TRAIL_H = 520 / 296; // traînée floue : même logo, marges pour le flou

export async function startScene({ canvas, sections, media, tierName, reducedMotion, onProgress, onFirstFrame, forceDpr = 0 }) {
  const tier = TIERS[tierName];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: tier.antialias, powerPreference: "high-performance", alpha: false });
  renderer.setClearColor(0x090f15, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  // forceDpr : seulement pour la mesure (?bench&dpr=2), afin d'éprouver un écran Retina ; l'échelle auto reste active.
  let dpr = forceDpr > 0 ? Math.min(forceDpr, 3) : Math.min(devicePixelRatio || 1, tier.maxDpr);
  renderer.setPixelRatio(dpr);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x090f15, 8, 21); // la station suivante n'apparaît qu'en s'approchant
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 80);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  const manager = new THREE.LoadingManager();
  manager.onProgress = (_u, loaded, total) => onProgress?.(Math.round((loaded / total) * 100));
  const loader = new THREE.TextureLoader(manager);
  const disposables = [envTex];
  const loadTex = (url) =>
    new Promise((resolve) => {
      if (!url) return resolve(null);
      loader.load(
        url,
        (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
          disposables.push(t);
          renderer.initTexture(t); // envoi au GPU maintenant, pas au milieu d'un défilement
          resolve(t);
        },
        undefined,
        () => resolve(null) // une image manquante ne bloque pas la scène
      );
    });

  // ---- Matériaux ----
  // Uniformes partagés par toutes les images : une seule mise à jour par image affichée.
  const shared = { uTime: { value: 0 }, uSmear: { value: 0 }, uIntro: { value: reducedMotion ? 1 : 0 }, uFog: { value: new THREE.Vector2(scene.fog.near, scene.fog.far) } };
  let seedN = 0;
  // edge : largeur du fondu latéral ; plus large pour les vidéos de show, lumineuses jusqu'au bord du cadre.
  const mediaMat = (tex, { gray = 1, op = 0.9, video = null } = {}) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...shared, map: { value: tex }, uOpacity: { value: op }, uGray: { value: gray }, uSeed: { value: 11.3 * ++seedN }, uEdge: { value: video ? 0.46 : 0.3 } },
      defines: { TAPS: tier.taps },
      vertexShader: MEDIA_VS,
      fragmentShader: MEDIA_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending, // sur fond noir : les images se superposent en double exposition, sans ordre de tri
    });
    m.userData.op = op;
    disposables.push(m);
    return m;
  };
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(planeGeo);
  const plane = (mat, w, h) => {
    const mesh = new THREE.Mesh(planeGeo, mat);
    mesh.scale.set(w, h, 1);
    return mesh;
  };

  // ---- Deux fils chromés fins, loin du centre : un rappel du press kit, pas un décor chargé ----
  const tubes = new THREE.Group();
  const total = (sections.length - 1) * STEP + 22;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const wire = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 1, roughness: 0.3 });
  disposables.push(wire);
  for (let k = 0; k < tier.tubes; k++) {
    const pts = [];
    const R = 5.6 + rnd() * 2, a = (k % 2 ? -1 : 1) * (0.08 + rnd() * 0.08), b = 0.2 + rnd() * 0.2, ph = rnd() * Math.PI * 2;
    for (let z = 10; z > -total; z -= 2.2) {
      const th = z * a + ph, r = R + Math.sin(z * b + k) * 0.9;
      pts.push(new THREE.Vector3(Math.cos(th) * r, Math.sin(th) * r * 0.66, z + Math.sin(z * 0.5 + k) * 1.2));
    }
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "centripetal"), tier.tubeSeg, 0.008 + rnd() * 0.01, tier.radialSeg, false);
    disposables.push(geo);
    tubes.add(new THREE.Mesh(geo, wire));
  }
  scene.add(tubes);

  // ---- Poussière (profondeur), un seul draw ----
  {
    const n = tier.particles, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (rnd() - 0.5) * 22;
      pos[i * 3 + 1] = (rnd() - 0.5) * 14;
      pos[i * 3 + 2] = 10 - rnd() * total;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    // Disque doux dessiné une fois : des points ronds, jamais des carrés près de la caméra.
    const dot = document.createElement("canvas");
    dot.width = dot.height = 32;
    const cx = dot.getContext("2d"), grd = cx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    cx.fillStyle = grd;
    cx.fillRect(0, 0, 32, 32);
    const dotTex = new THREE.CanvasTexture(dot);
    const m = new THREE.PointsMaterial({ color: 0x8a8c90, map: dotTex, size: 0.03, sizeAttenuation: true, transparent: true, opacity: 0.5, depthWrite: false });
    disposables.push(g, m, dotTex);
    scene.add(new THREE.Points(g, m));
  }

  // ---- Stations : un groupe par rubrique, placé selon le côté du texte ----
  const stations = sections.map((el, i) => {
    const g = new THREE.Group();
    g.position.z = -i * STEP;
    g.userData.side = el.classList.contains("sec--right") ? -1 : el.classList.contains("sec--left") ? 1 : 0;
    g.userData.id = el.id;
    scene.add(g);
    return g;
  });
  const byId = Object.fromEntries(stations.map((g) => [g.userData.id, g]));
  const suffix = `-${tier.photo}.webp`;
  const photoOf = (key) => key.split(".").reduce((o, k) => o?.[k], media.photos);
  const videoOf = Object.fromEntries((media.videos || []).filter((v) => v?.id && v.src).map((v) => [v.id, v]));
  const mediaMeshes = [];
  const clips = []; // vidéos : démarrées à l'approche de leur rubrique, en pause ailleurs
  let narrow = false;

  const layoutMesh = (m) => {
    const b = m.userData.base;
    m.position.set(narrow ? b.x * 0.3 : b.x, b.y, b.z);
    m.material.uniforms.uOpacity.value = m.material.userData.op * (narrow ? 0.75 : 1);
  };
  const place = (st, slot, mat, aspect) => {
    const m = plane(mat, slot.h * aspect, slot.h);
    m.userData.base = new THREE.Vector3(slot.x * st.userData.side, slot.y, slot.z);
    m.rotation.y = (slot.rot || 0) * st.userData.side;
    st.add(m);
    mediaMeshes.push(m);
    layoutMesh(m);
    return m;
  };
  const addSlot = async (id, slot) => {
    const st = byId[id];
    if (!st) return;
    if (slot.photo || slot.base) {
      const base = slot.base || photoOf(slot.photo);
      const tex = base && (await loadTex(base + suffix));
      if (tex) place(st, slot, mediaMat(tex, slot), tex.image.width / tex.image.height);
    } else if (slot.video && videoOf[slot.video]) {
      const v = videoOf[slot.video];
      const poster = await loadTex(v.poster); // image fixe tant que la vidéo n'a pas démarré (et en mouvement réduit)
      const aspect = poster ? poster.image.width / poster.image.height : 9 / 16;
      clips.push({ mesh: place(st, slot, mediaMat(poster, slot), aspect), src: v.src, idx: stations.indexOf(st), el: null });
    }
  };
  // Rubrique créée dans l'admin (sans ligne dans LAYOUT) : sa photo (data-photo) placée comme un portrait.
  const customSlots = (id) => {
    const base = sections.find((el) => el.id === id)?.dataset.photo;
    return base ? [{ base, h: 4.8, x: 2.9, y: 0, z: -1.6, gray: 0 }] : [];
  };
  const loadSection = (id) => Promise.all((LAYOUT[id] || customSlots(id)).map((slot) => addSlot(id, slot)));

  // Étape 1 : ce que le visiteur voit d'abord (logo plat + portrait d'accueil). Publiée seule.
  let logoMesh = null, trailMesh = null;
  const [logoTex, trailTex] = await Promise.all([loadTex(media.logoFlat), loadTex(media.logoTrail), loadSection("home")]);
  if (byId.home) {
    const flat = (tex, opacity) => {
      const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, toneMapped: false });
      m.userData.op = opacity;
      disposables.push(m);
      const mesh = plane(m, 1, 1);
      byId.home.add(mesh);
      return mesh;
    };
    if (trailTex) trailMesh = flat(trailTex, 0.42);
    if (logoTex) logoMesh = flat(logoTex, 1);
  }
  // Le logo 3D se pose exactement sur le logo HTML (gardé invisible dans la page) : le passage à la 3D ne fait aucun saut.
  const homeEl = sections.find((el) => el.id === "home");
  const markEl = homeEl?.querySelector(".hero__flat");
  const LOGO_D = 7.2; // distance caméra → logo, à l'accueil
  let logoW = 5.2, logoX = 0, logoY = 0.35;
  const layoutLogo = () => {
    logoW = narrow ? 3 : 5.2;
    logoX = 0;
    logoY = narrow ? 0.9 : 0.35;
    const r = markEl?.getBoundingClientRect(), h = homeEl?.getBoundingClientRect();
    if (r?.width && h) {
      const wpp = (2 * LOGO_D * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / innerHeight; // unités 3D par pixel
      logoW = r.width * wpp;
      logoX = (r.left + r.width / 2 - innerWidth / 2) * wpp;
      logoY = (innerHeight / 2 - (r.top - h.top + r.height / 2)) * wpp;
    }
    logoMesh?.scale.set(logoW, logoW * LOGO_AR, 1);
    logoMesh?.position.set(logoX, logoY, 0);
    trailMesh?.scale.set(logoW * TRAIL_W, logoW * LOGO_AR * TRAIL_H, 1);
    trailMesh?.position.set(logoX - logoW * 0.07, logoY, -0.05);
  };

  // ---- Caméra, scroll, pointeur ----
  let tops = [];
  const measure = () => {
    tops = sections.map((el) => el.getBoundingClientRect().top + scrollY);
  };
  const stationFromScroll = () => {
    const y = scrollY;
    for (let i = 0; i < tops.length - 1; i++) {
      if (y < tops[i + 1]) return i + Math.max(0, (y - tops[i]) / (tops[i + 1] - tops[i]));
    }
    return tops.length - 1;
  };
  const resize = () => {
    const w = innerWidth, h = innerHeight;
    narrow = w < 760;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = narrow ? 58 : 45;
    camera.updateProjectionMatrix();
    mediaMeshes.forEach(layoutMesh);
    layoutLogo();
    measure();
    dirty = true;
  };

  let s = 0, prevS = 0, target = 0, mx = 0, my = 0, pmx = 0, pmy = 0, dirty = true, rm = reducedMotion, raf = 0, alive = true, stage2 = false;
  const onScroll = () => { target = stationFromScroll(); dirty = true; };
  const onPointer = (e) => { if (e.pointerType === "mouse") { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; dirty = true; } };
  addEventListener("resize", resize, { passive: true });
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("pointermove", onPointer, { passive: true });
  const ro = new ResizeObserver(() => { measure(); layoutLogo(); onScroll(); });
  ro.observe(document.body);
  resize();
  onScroll();
  s = prevS = target;

  // Étape 2 : le reste, après le premier rendu (on rend la main au navigateur entre les deux).
  const loadStage2 = async () => {
    stage2 = true;
    await new Promise((r) => setTimeout(r, 0));
    await Promise.all(stations.map((g) => g.userData.id).filter((id) => id !== "home").map(loadSection));
    // Shaders compilés d'avance sans bloquer, si le navigateur sait le faire (sinon : au premier affichage).
    if (renderer.extensions.has("KHR_parallel_shader_compile")) await renderer.compileAsync(scene, camera).catch(() => {});
    if (alive) resize();
  };

  // La texture vidéo ne remplace l'image fixe qu'une fois la première image décodée : jamais de noir.
  const startClip = (c) => {
    const v = document.createElement("video");
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = "auto";
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    v.src = c.src;
    v.addEventListener(
      "loadeddata",
      () => {
        if (!alive) return;
        const tex = new THREE.VideoTexture(v);
        tex.colorSpace = THREE.SRGBColorSpace;
        disposables.push(tex);
        c.mesh.material.uniforms.map.value = tex;
        dirty = true;
      },
      { once: true }
    );
    c.el = v;
    v.play().catch(() => {});
  };
  const driveClips = () => {
    for (const c of clips) {
      const d = Math.abs(s - c.idx);
      if (!c.el && !rm && d < 1.6) startClip(c);
      if (!c.el) continue;
      const want = !rm && d < 1.3;
      if (want && c.el.paused) c.el.play().catch(() => {});
      else if (!want && !c.el.paused) c.el.pause();
    }
  };

  // ---- Boucle : délai amorti, échelle de qualité qui ne fait que descendre ----
  const clock = new THREE.Clock();
  let ema = 1 / 60, slow = 0, first = true, t = 0, work = 0, workN = 0;
  // Ouverture (2,4 s) : la caméra avance, le logo glisse en place avec sa traînée, les images naissent en dissolution.
  const INTRO = 2.4;
  let intro = reducedMotion ? 1 : 0;
  const easeOut = (x) => 1 - (1 - x) ** 4;
  const camPos = new THREE.Vector3(), look = new THREE.Vector3();
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    const w0 = performance.now();
    const dt = Math.min(clock.getDelta(), 0.1);
    if (!rm) {
      if (intro < 1) intro = Math.min(1, intro + dt / INTRO);
      t += dt;
      ema += (dt - ema) * 0.05;
      if (ema > 1 / 40) { if (++slow > 90 && dpr > tier.minDpr) { dpr = Math.max(tier.minDpr, dpr - 0.25); renderer.setPixelRatio(dpr); resize(); slow = 0; } } else slow = 0;
    }
    const k = rm ? 1 : 1 - Math.exp(-dt * 3.2);
    const goal = rm ? Math.round(target) : target;
    const moving = Math.abs(goal - s) > 1e-4 || Math.abs(mx - pmx) > 1e-4 || Math.abs(my - pmy) > 1e-4;
    if (rm && !moving && !dirty && !first) return; // au repos : rien à dessiner
    s += (goal - s) * k;
    pmx += ((rm ? 0 : mx) - pmx) * k;
    pmy += ((rm ? 0 : my) - pmy) * k;
    const vel = dt > 0 ? (s - prevS) / dt : 0;
    prevS = s;
    driveClips();

    const sway = Math.sin(s * Math.PI) * (narrow ? 0.25 : 0.7);
    const ci = easeOut(intro), li = easeOut(Math.min(1, intro / 0.7));
    camPos.set(sway + pmx * 0.6, -pmy * 0.35, -s * STEP + 7.2 + (1 - ci) * 3.2);
    camera.position.copy(camPos);
    look.set(sway * 0.35, 0, camPos.z - 10);
    camera.lookAt(look);
    shared.uIntro.value = THREE.MathUtils.smoothstep(intro, 0.15, 1);

    // Logo : s'efface en dissolution dès qu'on quitte l'accueil (la caméra ne le traverse jamais net).
    // Pendant l'ouverture il avance avec la caméra : il reste fixe à l'écran, seul le décor arrive derrière lui.
    const logoFade = 1 - THREE.MathUtils.smoothstep(s, 0.1, 0.4);
    const dolly = (1 - ci) * 3.2;
    if (logoMesh) {
      logoMesh.material.opacity = logoFade;
      logoMesh.position.z = dolly;
    }
    if (trailMesh) {
      trailMesh.material.opacity = trailMesh.material.userData.op * logoFade * li;
      trailMesh.position.z = dolly - 0.05;
    }
    if (!rm) {
      shared.uTime.value = t;
      // Effet vitesse du press kit : la traînée s'allonge quand on défile vite.
      shared.uSmear.value += (Math.min(Math.abs(vel) * 0.025, 0.05) - shared.uSmear.value) * Math.min(1, dt * 8);
      tubes.rotation.z = t * 0.02;
      if (logoMesh) logoMesh.rotation.y = pmx * 0.25;
      // Pendant l'ouverture, la traînée arrive de la gauche et se resserre sur le logo.
      if (trailMesh) trailMesh.position.x = logoX - logoW * (0.07 + Math.sin(t * 0.7) * 0.015 + (1 - li) * 0.9) - Math.min(Math.abs(vel), 1) * 0.5;
    } else shared.uSmear.value = 0;
    renderer.render(scene, camera);
    work += performance.now() - w0;
    workN++;
    dirty = false;
    if (first) {
      first = false;
      onFirstFrame?.();
      if (!stage2) loadStage2();
    }
  };
  raf = requestAnimationFrame(frame);

  return {
    setReducedMotion(v) { rm = v; dirty = true; if (v) { intro = 1; clips.forEach((c) => c.el?.pause()); } },
    // Pour la mesure de fluidité (?bench) : palier, résolution, coût GPU et temps de calcul moyen par image.
    stats(reset = false) {
      const gl = renderer.getContext(), dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const r = {
        tier: tierName, dpr, canvas: `${canvas.width}×${canvas.height}`, calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures,
        workMs: workN ? +(work / workN).toFixed(2) : 0, gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "inconnu",
      };
      if (reset) work = workN = 0;
      return r;
    },
    dispose() {
      if (!alive) return;
      alive = false;
      cancelAnimationFrame(raf);
      removeEventListener("resize", resize);
      removeEventListener("scroll", onScroll);
      removeEventListener("pointermove", onPointer);
      ro.disconnect();
      for (const c of clips) if (c.el) { c.el.pause(); c.el.removeAttribute("src"); c.el.load(); }
      for (const d of disposables) d.dispose?.();
      renderer.dispose();
    },
  };
}
