// Interface d'admin : édite une copie du contenu (brouillon), puis « Enregistrer » l'envoie au serveur,
// qui valide, garde la version précédente dans l'historique et regénère la page du site.

// ---------- Outils ----------
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
};
const getAt = (o, path) => path.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
const setAt = (o, path, v) => {
  const keys = path.split(".");
  const last = keys.pop();
  const parent = keys.reduce((x, k) => (x[k] && typeof x[k] === "object" ? x[k] : (x[k] = {})), o);
  parent[last] = v;
};
const listAt = (o, path) => {
  const v = getAt(o, path);
  if (Array.isArray(v)) return v;
  setAt(o, path, []);
  return getAt(o, path);
};
const slugify = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const nextId = (list) => list.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
let uid = 0;
const fid = () => `f${++uid}`;

async function call(method, url, body, raw = false) {
  const opts = { method, headers: {}, credentials: "same-origin" };
  if (body !== undefined) {
    if (raw) { opts.body = body; opts.headers["Content-Type"] = "application/octet-stream"; }
    else { opts.body = JSON.stringify(body); opts.headers["Content-Type"] = "application/json"; }
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Erreur ${res.status}`);
    err.status = res.status;
    err.details = data.details || [];
    throw err;
  }
  return data;
}

const toastEl = () => document.getElementById("toast");
let toastTimer = 0;
function toast(msg, kind = "ok") {
  const t = toastEl();
  t.textContent = msg;
  t.className = `toast toast--${kind} toast--on`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = "toast"), 4500);
}

// ---------- État ----------
const S = { data: null, version: "", dirty: false, media: [], view: "Home", errors: null, conflict: false, open: "" };
function markDirty() {
  S.dirty = true;
  const s = document.querySelector("[data-status]");
  if (s) s.textContent = "Modifications non enregistrées";
  const b = document.querySelector("[data-save]");
  if (b) b.disabled = false;
}
addEventListener("beforeunload", (e) => { if (S.dirty) e.preventDefault(); });
addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); if (S.dirty) save(); }
});

// ---------- Description des rubriques ----------
const F = (path, label, type = "text", extra = {}) => ({ path, label, type, ...extra });
const vis = F("visible", "Affiché sur le site", "bool");
const FIXED = [
  { key: "Home", id: "home", label: "Accueil", fields: [
    F("artist.realName", "Nom affiché (logo, textes alternatifs)"),
    F("artist.genres", "Styles (séparés par des virgules)", "csv"),
    F("media.photos.hero", "Photo d'arrière-plan", "photo"),
    F("media.alts.hero", "Description de la photo (accessibilité)"),
  ], lists: [] },
  { key: "Bio", id: "bio", label: "Bio", fields: [
    F("artist.bio", "Texte (un paragraphe par bloc, séparés par une ligne vide)", "textarea"),
    F("media.photos.bio", "Photo", "photo"),
    F("media.alts.bio", "Description de la photo"),
  ], lists: [
    { path: "artist.stats", label: "Chiffres", title: (x) => `${x.value || "?"} — ${x.label || ""}`, make: () => ({ label: "", value: "", source: "" }),
      fields: [F("label", "Libellé"), F("value", "Valeur"), F("source", "Source du chiffre (non affichée)")] },
  ] },
  { key: "Music", id: "music", label: "Musique", fields: [
    F("media.photos.music", "Photo", "photo"),
    F("media.alts.music", "Description de la photo"),
    F("spotify.artistId", "Identifiant artiste Spotify (lien « Full discography »)"),
  ], lists: [
    { path: "releases", label: "Sorties", title: (x) => x.title || "(sans titre)", make: (l) => ({ id: nextId(l), title: "", subtitle: "", type: "", year: "", streams: "", downloads: null, description: "", featured: false, visible: true, cover: "", spotifyUrl: "", spotifyEmbedUrl: "", soundcloudUrl: "" }),
      fields: [F("title", "Titre"), F("subtitle", "Sous-titre (artistes)"), F("type", "Type (REMIX, ORIGINAL…)"), F("year", "Année"), F("streams", "Écoutes affichées"), F("downloads", "Téléchargements DJ affichés"), F("cover", "Pochette", "file"), F("spotifyUrl", "Lien Spotify", "url"), F("spotifyEmbedUrl", "Lecteur Spotify intégré (lien embed)", "url"), F("soundcloudUrl", "Lien SoundCloud", "url"), F("featured", "Mise en avant", "bool"), vis] },
    { path: "moreTracks", label: "Autres morceaux & remixes", title: (x) => x.title || "(sans titre)", make: () => ({ title: "", note: "", url: "" }),
      fields: [F("title", "Titre"), F("note", "Note (optionnelle)"), F("url", "Lien", "url")] },
  ] },
  { key: "Live", id: "live", label: "Live", fields: [
    F("media.photos.live", "Photo", "photo"),
    F("media.alts.live", "Description de la photo"),
  ], lists: [
    { path: "upcomingGigs", label: "Dates à venir (les dates passées disparaissent seules)", title: (x) => `${x.date || "?"} — ${x.venue || ""}`, make: (l) => ({ id: nextId(l), date: "", venue: "", city: "", country: "", ticketUrl: "", visible: true }),
      fields: [F("date", "Date", "date"), F("venue", "Lieu"), F("city", "Ville"), F("country", "Pays"), F("ticketUrl", "Billetterie", "url"), vis] },
    { path: "liveInternational", label: "Joué à l'international", title: (x) => [x.venue, x.city].filter(Boolean).join(", ") || "(vide)", make: (l) => ({ id: nextId(l), venue: "", city: "", country: "", note: "", visible: true }),
      fields: [F("venue", "Lieu"), F("city", "Ville (affichée)"), F("country", "Pays"), F("note", "Note"), vis] },
    { path: "liveFrance", label: "Joué en France", title: (x) => [x.venue, x.city].filter(Boolean).join(", ") || "(vide)", make: (l) => ({ id: nextId(l), venue: "", city: "", note: "", visible: true }),
      fields: [F("venue", "Lieu"), F("city", "Ville (affichée)"), F("note", "Note"), vis] },
    { label: "Galerie photos", title: (x) => x.photo || "(aucune photo)", make: () => ({ photo: "", alt: "" }),
      get: (d) => (d.media.photos?.gallery || []).map((photo, i) => ({ photo, alt: (d.media.alts?.gallery || [])[i] || "" })),
      commit: (d, items) => { setAt(d, "media.photos.gallery", items.map((x) => x.photo)); setAt(d, "media.alts.gallery", items.map((x) => x.alt)); },
      fields: [F("photo", "Photo", "photo"), F("alt", "Description")] },
  ] },
  { key: "Support", id: "support", label: "Support", fields: [
    F("media.photos.support", "Photo", "photo"),
    F("media.alts.support", "Description de la photo"),
  ], lists: [
    { path: "support", label: "Joué par", title: (x) => x.name || "(sans nom)", make: (l) => ({ id: nextId(l), name: "", tier: 2, visible: true }),
      fields: [F("name", "Nom"), F("tier", "Taille d'affichage", "select", { options: [[1, "Grand (1)"], [2, "Normal (2)"]], number: true }), vis] },
    { path: "gigVenues", label: "Clubs où il a joué", title: (x) => x.name || "(sans nom)", make: (l) => ({ id: nextId(l), name: "", city: "", country: "", visible: true }),
      fields: [F("name", "Nom"), F("city", "Ville"), F("country", "Pays"), vis] },
  ] },
  { key: "About", id: "about", label: "Identité", fields: [
    F("artist.identity", "Texte (paragraphes séparés par une ligne vide)", "textarea"),
    F("media.photos.identity", "Photo", "photo"),
    F("media.alts.identity", "Description de la photo"),
  ], lists: [
    { path: "journal", label: "Journal (articles)", title: (x) => x.title || "(sans titre)", make: () => ({ slug: "", title: "", excerpt: "", date: "", readingTime: "", url: "" }),
      fields: [F("title", "Titre"), F("excerpt", "Résumé", "textarea"), F("date", "Date", "date"), F("readingTime", "Temps de lecture"), F("url", "Lien de l'article", "url")] },
  ] },
  { key: "Contact", id: "contact", label: "Bookings", fields: [
    F("contacts.bookingNote", "Texte de présentation", "textarea"),
    F("contacts.demoUrl", "Lien « Send a demo or promo »", "url"),
    F("media.photos.contact", "Photo", "photo"),
    F("media.alts.contact", "Description de la photo"),
  ], lists: [
    { path: "contacts.bookingContacts", label: "Contacts booking", title: (x) => `${x.category || ""} — ${x.email || x.name || ""}`, make: (l) => ({ id: nextId(l), category: "", name: "", agency: "", email: "", phone: "", visible: true }),
      fields: [F("category", "Zone"), F("name", "Nom"), F("agency", "Agence"), F("email", "E-mail"), F("phone", "Téléphone"), vis] },
    { path: "socials", label: "Réseaux", title: (x) => x.name || "(sans nom)", make: (l) => ({ id: nextId(l), name: "", url: "", visible: true, showOnCover: false }),
      fields: [F("name", "Nom"), F("url", "Lien", "url"), F("showOnCover", "Aussi sur l'accueil", "bool"), vis] },
  ] },
];
const CUSTOM_FIELDS = [
  F("title", "Titre (aussi dans le menu)"),
  F("id", "Identifiant dans l'adresse (#…) : minuscules, chiffres, tirets", "slug"),
  F("body", "Texte (paragraphes séparés par une ligne vide)", "textarea"),
  F("photo", "Photo", "photo"),
  F("photoAlt", "Description de la photo"),
  F("linkLabel", "Texte du bouton (optionnel)"),
  F("linkUrl", "Lien du bouton (https://, mailto:)", "url"),
  F("source", "Source du contenu (non affichée : d'où viennent ces textes)"),
  vis,
];
const SETTINGS = {
  fields: [
    F("seo.title", "Titre de la page (onglet, Google)"),
    F("seo.description", "Description (Google, partages)", "textarea"),
    F("seo.ogImage", "Image de partage (réseaux sociaux)", "file"),
    F("bandsintown.enabled", "Renvoyer vers Bandsintown quand aucune date n'est annoncée", "bool"),
    F("bandsintown.url", "Lien Bandsintown", "url"),
    F("legalInfo.artistName", "Nom (pied de page)"),
    F("legalInfo.location", "Lieu (pied de page)"),
    F("legalInfo.email", "E-mail légal"),
  ],
  lists: [
    { path: "legalLinks", label: "Liens du pied de page", title: (x) => x.label || "(sans libellé)", make: () => ({ label: "", url: "" }),
      fields: [F("label", "Libellé"), F("url", "Lien", "url")] },
  ],
};
const sectionIds = () => [...FIXED.map((s) => s.id), ...(S.data.customSections || []).map((s) => s.id)];

// ---------- Champs ----------
function field(obj, f, onChange = markDirty) {
  const id = fid();
  const val = getAt(obj, f.path);
  const put = (v) => { setAt(obj, f.path, v); onChange(); };
  let input;
  switch (f.type) {
    case "textarea":
      input = h("textarea", { id, rows: 6, value: val ?? "", oninput: (e) => put(e.target.value) });
      break;
    case "bool":
      return h("div", { class: "field field--check" },
        h("input", { id, type: "checkbox", checked: val !== false && val !== undefined && val !== null, onchange: (e) => put(e.target.checked) }),
        h("label", { for: id }, f.label));
    case "csv":
      input = h("input", { id, value: (val || []).join(", "), oninput: (e) => put(e.target.value.split(",").map((x) => x.trim()).filter(Boolean)) });
      break;
    case "select":
      input = h("select", { id, onchange: (e) => put(f.number ? Number(e.target.value) : e.target.value) },
        f.options.map(([v, l]) => h("option", { value: String(v), selected: String(v) === String(val) }, l)));
      break;
    case "photo": case "file": case "video":
      return mediaField(id, f, val, put);
    default:
      input = h("input", { id, type: f.type === "url" ? "url" : f.type === "date" ? "date" : "text", value: val ?? "",
        oninput: (e) => put(f.type === "slug" ? slugify(e.target.value) : e.target.value),
        onblur: f.type === "slug" ? (e) => (e.target.value = getAt(obj, f.path) || "") : undefined });
  }
  return h("div", { class: "field" }, h("label", { for: id }, f.label), input);
}

// Choix d'un média de la bibliothèque, avec aperçu et import direct.
function mediaField(id, f, val, put) {
  const pool = S.media.filter((m) => (f.type === "photo" ? m.type === "photo" : f.type === "video" ? m.type === "video" : m.type !== "video"));
  const opts = f.type === "file"
    ? [...pool.filter((m) => m.type === "image").map((m) => m.path), ...pool.filter((m) => m.type === "photo").map((m) => m.files[0])]
    : pool.map((m) => m.path);
  if (val && !opts.includes(val)) opts.unshift(val);
  const thumbOf = (v) => (!v ? "" : f.type === "photo" ? `/${v}-800.webp` : f.type === "video" ? "" : `/${v}`);
  const preview = h("img", { class: "thumb", alt: "", src: thumbOf(val) || undefined, hidden: !thumbOf(val) });
  const select = h("select", { id, onchange: (e) => { put(e.target.value); preview.hidden = !thumbOf(e.target.value); if (thumbOf(e.target.value)) preview.src = thumbOf(e.target.value); } },
    h("option", { value: "" }, "— aucun —"), opts.map((p) => h("option", { value: p, selected: p === val }, p)));
  const upId = fid();
  const up = h("input", { id: upId, type: "file", class: "sr-only", accept: f.type === "video" ? "video/*" : "image/jpeg,image/png,image/webp,image/heic",
    onchange: async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const r = await upload(file);
      if (!r) return;
      const v = f.type === "file" ? (r.type === "photo" ? `${r.path}-800.webp` : r.path) : r.path;
      put(v);
      render();
    } });
  return h("div", { class: "field field--media" },
    h("label", { for: id }, f.label),
    h("div", { class: "media-pick" }, preview, h("div", { class: "media-pick__ctl" }, select,
      h("label", { for: upId, class: "btn btn--ghost btn--small" }, "Importer un fichier…"), up)));
}

async function upload(file, origin = "") {
  toast(`Import de « ${file.name} » (conversion en cours)…`, "info");
  try {
    const r = await call("POST", `/api/media?name=${encodeURIComponent(file.name)}`, file, true);
    if (origin.trim()) { (S.data.media.sources ||= {})[r.path] = origin.trim(); markDirty(); }
    await loadMedia();
    toast(`« ${file.name} » importé : ${r.path}`);
    return r;
  } catch (err) {
    toast(`Import refusé : ${err.message}`, "err");
    return null;
  }
}

// Liste éditable : ajouter, modifier, monter/descendre, supprimer (avec confirmation).
function listEditor(spec, data = S.data) {
  const items = spec.get ? spec.get(data) : listAt(data, spec.path);
  const commit = () => { spec.commit?.(data, items); markDirty(); };
  const box = h("section", { class: "list" }, h("h3", {}, spec.label, " ", h("span", { class: "count" }, `(${items.length})`)));
  items.forEach((item, i) => {
    const title = h("span", { class: "card__title" }, spec.title(item));
    const onChange = () => { title.textContent = spec.title(item); commit(); };
    const move = (d) => { const j = i + d; if (j < 0 || j >= items.length) return; [items[i], items[j]] = [items[j], items[i]]; commit(); render(); };
    box.append(h("details", { class: `card${item.visible === false ? " card--off" : ""}`, open: S.open === `${spec.label}:${i}` },
      h("summary", {}, title, item.visible === false ? h("span", { class: "tag" }, "masqué") : null),
      h("div", { class: "card__body" }, spec.fields.map((f) => field(item, f, onChange)),
        h("div", { class: "row" },
          h("button", { type: "button", class: "btn btn--ghost btn--small", disabled: i === 0, onclick: () => move(-1) }, "↑ Monter"),
          h("button", { type: "button", class: "btn btn--ghost btn--small", disabled: i === items.length - 1, onclick: () => move(1) }, "↓ Descendre"),
          confirmButton("Supprimer", () => { items.splice(i, 1); commit(); render(); })))));
  });
  box.append(h("button", { type: "button", class: "btn btn--small", onclick: () => { items.push(spec.make(items)); S.open = `${spec.label}:${items.length - 1}`; commit(); render(); } }, "+ Ajouter"));
  return box;
}

// Bouton de suppression en deux temps (pas de boîte de dialogue du navigateur).
function confirmButton(label, action, cls = "btn btn--danger btn--small") {
  const b = h("button", { type: "button", class: cls, onclick: () => {
    if (b.dataset.armed) return action();
    b.dataset.armed = "1";
    b.textContent = "Confirmer la suppression";
    setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = label; } }, 4000);
  } }, label);
  return b;
}

// ---------- Vues ----------
function viewFixed(def) {
  const visKey = `sectionVisibility.${def.key}`;
  const shown = getAt(S.data, visKey) !== false;
  return [
    h("div", { class: "field field--check field--big" },
      h("input", { id: "vis", type: "checkbox", checked: shown, onchange: (e) => { setAt(S.data, visKey, e.target.checked); markDirty(); render(); } }),
      h("label", { for: "vis" }, "Rubrique affichée sur le site (décocher pour la retirer du site et du menu)")),
    h("section", { class: "panel" }, def.fields.map((f) => field(S.data, f))),
    def.lists.map((l) => listEditor(l)),
  ];
}

function viewCustom(i) {
  const list = S.data.customSections;
  const s = list[i];
  const move = (d) => { const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; S.view = `custom:${j}`; markDirty(); render(); };
  return [
    h("p", { class: "hint" }, "Rubrique ajoutée : affichée avant « Bookings », avec son entrée dans le menu et sa photo dans la scène 3D."),
    h("section", { class: "panel" }, CUSTOM_FIELDS.map((f) => field(s, f, () => { markDirty(); const nav = document.querySelector(`[data-nav="custom:${i}"]`); if (nav) nav.textContent = s.title || "(sans titre)"; }))),
    h("div", { class: "row" },
      h("button", { type: "button", class: "btn btn--ghost btn--small", disabled: i === 0, onclick: () => move(-1) }, "↑ Monter dans le menu"),
      h("button", { type: "button", class: "btn btn--ghost btn--small", disabled: i === list.length - 1, onclick: () => move(1) }, "↓ Descendre"),
      confirmButton("Supprimer cette rubrique", () => { list.splice(i, 1); S.view = "Home"; markDirty(); render(); toast("Rubrique supprimée du brouillon. Enregistrez pour l'appliquer au site.", "info"); })),
  ];
}

function viewNew() {
  const id = fid();
  const input = h("input", { id, maxlength: 120, placeholder: "ex. Press" });
  const create = (e) => {
    e.preventDefault();
    const title = input.value.trim() || "Nouvelle rubrique";
    const list = listAt(S.data, "customSections");
    const taken = new Set([...sectionIds(), "main", "nav", "stage", "admin"]);
    let base = slugify(title);
    if (!/^[a-z]/.test(base)) base = `section-${base}`.replace(/-$/, "");
    if (base.length < 2) base = "section";
    let sid = base, n = 2;
    while (taken.has(sid)) sid = `${base}-${n++}`;
    // Créée masquée : elle n'apparaît sur le site qu'une fois cochée « Affiché sur le site ».
    list.push({ id: sid, title, body: "", photo: "", photoAlt: "", linkLabel: "", linkUrl: "", source: "", visible: false });
    S.view = `custom:${list.length - 1}`;
    markDirty();
    render();
  };
  return h("form", { class: "panel", onsubmit: create },
    h("div", { class: "field" }, h("label", { for: id }, "Titre de la nouvelle rubrique"), input),
    h("p", { class: "hint" }, "La rubrique est créée masquée : remplissez-la, cochez « Affiché sur le site », puis Enregistrer. N'y mettez que du contenu vérifié (site actuel, presskit, vos fichiers) et notez-en la source."),
    h("button", { class: "btn", type: "submit" }, "Créer la rubrique"));
}

function viewMedia() {
  const originId = fid(), filesId = fid();
  const origin = h("input", { id: originId, placeholder: "ex. Dropbox / Photos / Cherry Club" });
  const files = h("input", { id: filesId, type: "file", multiple: true, accept: "image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime,video/webm" });
  const form = h("form", { class: "panel", onsubmit: async (e) => {
    e.preventDefault();
    for (const f of files.files) await upload(f, origin.value);
    files.value = "";
    render();
  } },
    h("div", { class: "field" }, h("label", { for: filesId }, "Fichiers à importer (photos JPEG/PNG/WebP/HEIC, vidéos MP4/MOV/WebM)"), files),
    h("div", { class: "field" }, h("label", { for: originId }, "Origine des fichiers (traçabilité, non affichée)"), origin),
    h("p", { class: "hint" }, "Photos converties en WebP 800 et 1600 px (jamais agrandies, métadonnées retirées). Vidéos converties en MP4 sans son, 1280 px max, avec une image fixe."),
    h("button", { class: "btn", type: "submit" }, "Importer"));
  const sources = S.data.media?.sources || {};
  const grid = h("ul", { class: "grid" }, S.media.map((m) => h("li", { class: "tile" },
    m.thumb ? h("img", { src: `/${m.thumb}`, alt: "", loading: "lazy" }) : h("div", { class: "tile__video" }, "Vidéo"),
    h("p", { class: "tile__path" }, m.path, m.type === "photo" ? " (800 + 1600)" : ""),
    sources[m.path] ? h("p", { class: "tile__meta" }, "Origine : ", sources[m.path]) : null,
    m.usedBy.length ? h("p", { class: "tile__meta" }, "Utilisé : ", m.usedBy.join(" · ")) : h("p", { class: "tile__meta tile__meta--free" }, "Non utilisé"),
    m.usedBy.length ? null : confirmButton("Supprimer", async () => {
      try {
        await call("DELETE", `/api/media?path=${encodeURIComponent(m.path)}`);
        if (S.data.media?.sources?.[m.path]) { delete S.data.media.sources[m.path]; markDirty(); }
        await loadMedia();
        toast(`${m.path} supprimé.`);
        render();
      } catch (err) { toast(`${err.message} ${err.details.join(" · ")}`, "err"); }
    }))));
  return [
    form,
    listEditor({ path: "media.videos", label: "Vidéos affichées sur le site", title: (x) => `${x.id || "?"} — rubrique ${x.section || "?"}`,
      make: () => ({ id: `video-${Date.now().toString(36)}`, section: "live", src: "", poster: "", alt: "" }),
      fields: [F("id", "Identifiant", "slug"), F("section", "Rubrique", "select", { options: sectionIds().map((x) => [x, x]) }), F("src", "Vidéo", "video"), F("poster", "Image fixe", "file"), F("alt", "Description")] }),
    h("h3", {}, `Bibliothèque (${S.media.length} fichiers)`),
    grid,
  ];
}

function viewSettings() {
  return [h("section", { class: "panel" }, SETTINGS.fields.map((f) => field(S.data, f))), SETTINGS.lists.map((l) => listEditor(l))];
}

async function viewHistory() {
  const { items } = await call("GET", "/api/history");
  if (!items.length) return [h("p", { class: "hint" }, "Aucune version précédente pour l'instant : chaque enregistrement en ajoute une (30 gardées).")];
  return [
    h("p", { class: "hint" }, "Chaque enregistrement garde la version d'avant. Restaurer remplace le contenu actuel (qui est lui-même gardé)."),
    h("ul", { class: "history" }, items.map((v) => h("li", {}, h("span", {}, new Date(v.date).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "medium" })),
      confirmButton("Restaurer", async () => {
        if (S.dirty) return toast("Enregistrez ou rechargez d'abord vos modifications en cours.", "err");
        try { const r = await call("POST", "/api/history/restore", { name: v.name, version: S.version }); S.version = r.version; await loadContent(); toast("Version restaurée, page du site regénérée."); render(); }
        catch (err) { toast(`${err.message} ${err.details.join(" · ")}`, "err"); }
      }, "btn btn--ghost btn--small")))),
  ];
}

// ---------- Mise en page ----------
async function render() {
  const app = document.getElementById("app");
  app.className = "shell";
  const navBtn = (view, label, off) => h("li", {}, h("button", { type: "button", class: `nav__item${S.view === view ? " is-on" : ""}${off ? " is-off" : ""}`, "data-nav": view, "aria-current": S.view === view ? "page" : null, onclick: () => { S.view = view; render(); } }, label));
  const customs = S.data.customSections || [];
  const nav = h("nav", { class: "side", "aria-label": "Admin" },
    h("p", { class: "side__brand" }, "TED BEAR ", h("span", {}, "admin")),
    h("p", { class: "side__group" }, "Rubriques"),
    h("ul", {}, FIXED.map((d) => navBtn(d.key, d.label, getAt(S.data, `sectionVisibility.${d.key}`) === false)),
      customs.map((s, i) => navBtn(`custom:${i}`, s.title || "(sans titre)", s.visible === false)),
      navBtn("new", "+ Nouvelle rubrique")),
    h("p", { class: "side__group" }, "Site"),
    h("ul", {}, navBtn("media", "Médias"), navBtn("settings", "Réglages"), navBtn("history", "Historique")),
    h("p", { class: "side__foot" },
      h("a", { href: "/", target: "_blank", rel: "noopener" }, "Voir le site ↗"), " · ",
      h("button", { type: "button", class: "link", onclick: async () => { await call("POST", "/api/logout").catch(() => {}); S.dirty = false; location.reload(); } }, "Déconnexion")));

  let title, body;
  if (S.view.startsWith("custom:")) {
    const i = Number(S.view.slice(7));
    if (!customs[i]) { S.view = "Home"; return render(); }
    title = `Rubrique : ${customs[i].title || "(sans titre)"}`;
    body = viewCustom(i);
  } else if (S.view === "new") { title = "Nouvelle rubrique"; body = viewNew(); }
  else if (S.view === "media") { title = "Médias"; body = viewMedia(); }
  else if (S.view === "settings") { title = "Réglages"; body = viewSettings(); }
  else if (S.view === "history") { title = "Historique"; body = await viewHistory().catch((e) => [h("p", { class: "err" }, e.message)]); }
  else { const def = FIXED.find((d) => d.key === S.view) || FIXED[0]; title = `Rubrique : ${def.label}`; body = viewFixed(def); }

  const errors = S.errors ? h("div", { class: "alert", role: "alert" }, h("p", {}, S.errors.message), S.errors.details?.length ? h("ul", {}, S.errors.details.map((d) => h("li", {}, d))) : null,
    S.conflict ? h("button", { type: "button", class: "btn btn--small", onclick: async () => { S.dirty = false; S.errors = null; S.conflict = false; await loadContent(); render(); } }, "Recharger le contenu actuel (perd le brouillon)") : null) : null;
  const top = h("header", { class: "top" }, h("h1", {}, title),
    h("p", { class: "top__status", "data-status": "" }, S.dirty ? "Modifications non enregistrées" : "Tout est enregistré"),
    h("button", { type: "button", class: "btn", "data-save": "", disabled: !S.dirty, onclick: save }, "Enregistrer"));
  const scrollY = document.querySelector(".main")?.scrollTop || 0;
  app.replaceChildren(nav, h("main", { class: "main" }, top, errors, body));
  document.querySelector(".main").scrollTop = scrollY;
}

async function save() {
  const b = document.querySelector("[data-save]");
  if (b) { b.disabled = true; b.textContent = "Enregistrement…"; }
  try {
    const r = await call("PUT", "/api/content", { data: S.data, version: S.version });
    S.version = r.version;
    S.dirty = false;
    S.errors = null;
    S.conflict = false;
    await loadMedia();
    toast("Enregistré : la page du site a été regénérée.");
  } catch (err) {
    S.errors = { message: err.message, details: err.details };
    S.conflict = err.status === 409;
    toast(err.message, "err");
  }
  render();
}

async function loadContent() {
  const { data, version } = await call("GET", "/api/content");
  S.data = data;
  S.version = version;
}
async function loadMedia() { S.media = (await call("GET", "/api/media")).items; }

function login(message = "") {
  const app = document.getElementById("app");
  app.className = "login";
  const id = fid();
  const pw = h("input", { id, type: "password", autocomplete: "current-password", required: true });
  const msg = h("p", { class: "err", role: "alert" }, message);
  app.replaceChildren(h("form", { class: "login__box", onsubmit: async (e) => {
    e.preventDefault();
    try { await call("POST", "/api/login", { password: pw.value }); await start(); }
    catch (err) { msg.textContent = err.message; pw.select(); }
  } },
    h("h1", {}, "TED BEAR — admin"),
    h("div", { class: "field" }, h("label", { for: id }, "Mot de passe"), pw),
    msg,
    h("button", { class: "btn", type: "submit" }, "Se connecter")));
  pw.focus();
}

async function start() {
  try {
    await Promise.all([loadContent(), loadMedia()]);
    await render();
  } catch (err) {
    if (err.status === 401) return login(err.message);
    document.getElementById("app").textContent = `Erreur : ${err.message}`;
  }
}

const { authenticated } = await call("GET", "/api/session").catch(() => ({ authenticated: false }));
authenticated ? start() : login();
