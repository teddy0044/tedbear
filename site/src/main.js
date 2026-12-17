import { renderGigs, renderMain, renderNav, renderFooter } from "./render.js";
import { BACKEND } from "./config.js";

const root = document.documentElement;
root.classList.replace("no-js", "js"); // seulement si ce module a vraiment chargé (menu mobile fonctionnel)
const rmq = matchMedia("(prefers-reduced-motion: reduce)");
const SENTINEL = "tb3d:building";
const today = () => new Date().toISOString().slice(0, 10);

// ---------- Contenu : fichier local, ou backend s'il est configuré ----------
async function loadContent() {
  const local = await fetch("content/site.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (BACKEND.provider === "supabase" && BACKEND.url && BACKEND.anonKey) {
    try {
      const u = `${BACKEND.url.replace(/\/$/, "")}/rest/v1/${encodeURIComponent(BACKEND.table)}?id=eq.${Number(BACKEND.id)}&select=data`;
      const res = await fetch(u, {
        headers: { apikey: BACKEND.anonKey, Authorization: `Bearer ${BACKEND.anonKey}` },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const [row] = await res.json();
        if (row?.data && local) {
          // Le backend gère les rubriques ; les médias locaux servent de valeur par défaut.
          return { data: { ...local, ...row.data, media: { ...local.media, ...(row.data.media || {}) } }, source: "backend" };
        }
      }
    } catch {
      /* backend injoignable : on garde le contenu local */
    }
  }
  return { data: local, source: "local" };
}

// ---------- Interface ----------
function bindNav() {
  const header = document.querySelector(".top");
  const btn = header.querySelector(".top__toggle");
  const close = () => {
    header.removeAttribute("data-open");
    btn.setAttribute("aria-expanded", "false");
  };
  btn.addEventListener("click", () => {
    const open = !header.hasAttribute("data-open");
    header.toggleAttribute("data-open", open);
    btn.setAttribute("aria-expanded", String(open));
    btn.textContent = open ? "Close" : "Menu";
    if (open) header.querySelector(".top__nav a")?.focus();
  });
  header.querySelectorAll(".top__nav a").forEach((a) => a.addEventListener("click", () => { close(); btn.textContent = "Menu"; }));
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && header.hasAttribute("data-open")) { close(); btn.textContent = "Menu"; btn.focus(); }
  });

  const links = new Map([...header.querySelectorAll(".top__nav a")].map((a) => [a.hash.slice(1), a]));
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        links.forEach((a) => a.removeAttribute("aria-current"));
        links.get(e.target.id)?.setAttribute("aria-current", "true");
      }
    },
    { rootMargin: "-45% 0px -50% 0px" }
  );
  document.querySelectorAll("main > section").forEach((s) => io.observe(s));

  // En-tête caché tant que l'accueil occupe le haut de l'écran, visible dès qu'on le quitte (et masqué à nouveau au retour).
  const home = document.getElementById("home");
  if (home) {
    new IntersectionObserver(([e]) => {
      header.toggleAttribute("data-shown", !e.isIntersecting);
      if (e.isIntersecting && header.hasAttribute("data-open")) { close(); btn.textContent = "Menu"; }
    }, { rootMargin: "-80px 0px 0px 0px" }).observe(home);
  } else header.setAttribute("data-shown", "");
}

function bindEmbeds() {
  document.querySelectorAll("[data-embed]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const box = btn.closest(".release__body").querySelector(".release__player");
      if (!box.firstChild) {
        const f = document.createElement("iframe");
        f.src = btn.dataset.embed;
        f.title = `Spotify player: ${btn.dataset.title}`;
        f.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
        f.loading = "lazy";
        box.append(f);
      }
      box.hidden = false;
      btn.disabled = true;
      btn.textContent = "Player open below";
    });
  });
}

// Page sans 3D : chaque vidéo ne joue que lorsqu'elle est à l'écran.
function bindDomVideo() {
  const io = new IntersectionObserver((entries) => {
    for (const { target: v, isIntersecting } of entries) {
      if (isIntersecting && !root.classList.contains("has-3d") && !rmq.matches) v.play().catch(() => {});
      else v.pause();
    }
  }, { rootMargin: "10% 0px" });
  document.querySelectorAll("video[data-autoplay]").forEach((v) => io.observe(v));
}

// ---------- Scène 3D : seulement si l'appareil peut, avec repli sur la page statique ----------
function canRun3D() {
  try {
    if (localStorage.getItem(SENTINEL)) {
      localStorage.removeItem(SENTINEL); // le dernier essai n'a pas abouti : on saute une visite
      return false;
    }
  } catch { /* stockage indisponible */ }
  if (navigator.connection?.saveData) return false;
  const c = document.createElement("canvas");
  return !!(c.getContext("webgl2") || c.getContext("webgl"));
}

async function boot3D(data) {
  if (!canRun3D()) return;
  const loader = document.querySelector(".loader");
  const canvas = document.getElementById("stage");
  const setP = (p) => {
    loader.setAttribute("aria-valuenow", String(p));
    loader.style.setProperty("--p", p);
  };
  loader.hidden = false;
  const deadline = setTimeout(() => (loader.hidden = true), 5000); // jamais d'attente au-delà de 5 s
  try { localStorage.setItem(SENTINEL, "1"); } catch {}
  try {
    const { startScene, pickTier } = await import("./scene.js");
    const params = new URLSearchParams(location.search);
    const tierName = params.get("tier") || pickTier();
    const media = data.media;
    const scene = await startScene({
      canvas,
      sections: [...document.querySelectorAll("main > section")],
      media,
      tierName: ["low", "mid", "high"].includes(tierName) ? tierName : pickTier(),
      reducedMotion: rmq.matches,
      forceDpr: params.has("bench") ? Number(params.get("dpr")) || 0 : 0,
      onProgress: setP,
      onFirstFrame: () => {
        root.classList.add("has-3d");
        root.dataset.tier = tierName;
        try { localStorage.removeItem(SENTINEL); } catch {}
        setP(100);
        clearTimeout(deadline);
        setTimeout(() => (loader.hidden = true), 400);
      },
    });
    rmq.addEventListener("change", (e) => scene.setReducedMotion(e.matches));
    if (params.has("bench")) import("./bench.js").then((m) => m.runBench(scene));
    canvas.addEventListener("webglcontextlost", () => {
      scene.dispose();
      root.classList.remove("has-3d");
    });
    addEventListener("pagehide", (e) => { if (!e.persisted) scene.dispose(); });
  } catch (err) {
    root.classList.remove("has-3d");
    loader.hidden = true;
    try { localStorage.removeItem(SENTINEL); } catch {}
    console.info("3D scene unavailable, static page shown.", err?.message || "");
  }
}

// ---------- Démarrage ----------
const { data, source } = await loadContent();
if (data && source === "backend") {
  document.getElementById("main").innerHTML = renderMain(data, today());
  document.querySelector(".top__nav ul").innerHTML = renderNav(data);
  document.querySelector(".foot").innerHTML = renderFooter(data, new Date().getFullYear());
}
if (data) {
  const gigs = document.querySelector("[data-gigs]");
  if (gigs) gigs.innerHTML = renderGigs(data, today()); // les dates passées disparaissent même sans nouveau build
}
root.dataset.content = source;
bindNav();
bindEmbeds();
bindDomVideo();
if (data) boot3D(data);
