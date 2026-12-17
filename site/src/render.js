// Rendu HTML des rubriques à partir du contenu (site.json ou backend).
// Module pur (sans DOM) : utilisé par tools/build.mjs (pré-rendu statique)
// et par src/main.js (mise à jour si un backend renvoie un contenu plus récent).

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

// N'accepte que des liens sûrs : http(s), mailto, tel, ou chemin relatif d'asset.
export function safeUrl(u) {
  const s = String(u ?? "").trim();
  if (!s) return "";
  if (/^(https?:|mailto:|tel:)/i.test(s)) return s;
  if (/^[a-z0-9_./-]+$/i.test(s) && !s.startsWith("//")) return s;
  return "";
}

const visible = (list) => (Array.isArray(list) ? list.filter((x) => x && x.visible !== false) : []);
const paras = (text) =>
  String(text ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join("");

const ext = (url, label, cls = "") => {
  const u = safeUrl(url);
  if (!u) return "";
  const external = /^https?:/i.test(u);
  return `<a class="${cls}" href="${esc(u)}"${external ? ' target="_blank" rel="noopener"' : ""}>${esc(label)}${
    external ? '<span class="sr-only"> (opens in a new tab)</span>' : ""
  }</a>`;
};

const picture = (base, alt, cls, sizes = "(min-width: 900px) 50vw, 100vw", eager = false) =>
  base
    ? `<img class="${cls}" src="${esc(base)}-800.webp" srcset="${esc(base)}-800.webp 800w, ${esc(base)}-1600.webp 1600w" sizes="${sizes}" alt="${esc(alt)}" ${
        eager ? 'fetchpriority="high"' : 'loading="lazy"'
      } decoding="async">`
    : "";

const alt = (d, key, i) => {
  const a = d.media?.alts?.[key];
  return (Array.isArray(a) ? a[i] : a) || "Ted Bear";
};

const DATE_FMT = { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" };
const fmtDate = (iso) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? esc(iso) : d.toLocaleDateString("en-GB", DATE_FMT);
};

export function upcoming(data, today) {
  const t = today.slice(0, 10);
  return visible(data.upcomingGigs)
    .filter((g) => typeof g.date === "string" && g.date >= t)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function renderGigs(data, today) {
  const gigs = upcoming(data, today);
  const bit = data.bandsintown?.enabled ? safeUrl(data.bandsintown.url) : "";
  if (!gigs.length) {
    return `<p class="empty">No dates announced right now. ${
      bit ? `Follow Ted Bear on ${ext(bit, "Bandsintown", "inline")} to hear about the next ones.` : ""
    }</p>`;
  }
  return `<ol class="gigs">${gigs
    .map(
      (g) => `<li class="gig"><time datetime="${esc(g.date)}">${fmtDate(g.date)}</time>
      <span class="gig__venue">${esc(g.venue)}</span><span class="gig__city">${esc(g.city)}, ${esc(g.country)}</span>
      ${ext(g.ticketUrl, "Tickets", "btn btn--ghost")}</li>`
    )
    .join("")}</ol>`;
}

// Vidéos d'une rubrique (page sans 3D) : même traitement que les photos, lecture à l'écran seulement.
const videos = (d, section) =>
  (d.media?.videos || [])
    .filter((v) => v && v.section === section && safeUrl(v.src))
    .map(
      (v) => `<video class="sec__video" src="${esc(safeUrl(v.src))}"${v.poster ? ` poster="${esc(safeUrl(v.poster))}"` : ""} muted loop playsinline preload="none" aria-label="${esc(v.alt || "Ted Bear live")}" data-autoplay></video>`
    )
    .join("");

// Bloc visuel d'une rubrique, masqué quand la scène 3D prend le relais.
const visuals = (inner, cls = "") => (inner.trim() ? `<div class="media-dom sec__media${cls}">${inner}</div>` : "");

// Premier paragraphe visible, la suite repliée : le texte reste complet sans charger l'écran.
const prose = (text) => {
  const [head, ...rest] = String(text ?? "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (!head) return "";
  return `<div class="prose"><p>${esc(head)}</p>${
    rest.length ? `<details class="more"><summary>Read more</summary>${paras(rest.join("\n\n"))}</details>` : ""
  }</div>`;
};

const SECTIONS = {
  Home: (d) => {
    const a = d.artist;
    const cover = visible(d.socials).filter((s) => s.showOnCover && safeUrl(s.url));
    return `<section id="home" class="sec sec--hero" data-station="0" aria-labelledby="home-title">
  ${visuals(picture(d.media.photos.hero, alt(d, "hero"), "hero__photo", "100vw"), " hero__bg")}
  <h1 id="home-title" class="hero__logo">
    <span class="media-dom hero__mark">
      ${d.media.logoTrail ? `<img class="hero__trail" src="${esc(d.media.logoTrail)}" width="2560" height="520" alt="" aria-hidden="true">` : ""}
      <img class="hero__flat" src="${esc(d.media.logoFlat)}" width="2048" height="296" alt="${esc(a.realName)}" fetchpriority="high">
    </span>
    <span class="sr-only has-3d-only">${esc(a.realName)}</span>
  </h1>
  <div class="hero__meta">
    <p class="hero__genres">${(a.genres || []).map((g) => `<span>${esc(g)}</span>`).join("")}</p>
    <div class="hero__cta">
      <a class="btn" href="#contact">Book Ted Bear</a>
      <a class="btn btn--ghost" href="#music">Listen</a>
    </div>
    <ul class="hero__socials">${cover.map((s) => `<li>${ext(s.url, s.name)}</li>`).join("")}</ul>
  </div>
</section>`;
  },

  Bio: (d) => {
    const a = d.artist;
    return `<section id="bio" class="sec sec--left" data-station="1" aria-labelledby="bio-title">
  <div class="sec__col">
    <h2 id="bio-title" class="display" data-text="Bio">Bio</h2>
    ${prose(a.bio)}
    <dl class="stats">${(a.stats || [])
      .map((s) => `<div class="stat"><dt>${esc(s.label)}</dt><dd>${esc(s.value)}</dd></div>`)
      .join("")}</dl>
  </div>
  ${visuals(picture(d.media.photos.bio, alt(d, "bio"), "sec__photo"))}
</section>`;
  },

  Music: (d) => {
    const rel = visible(d.releases);
    return `<section id="music" class="sec sec--right" data-station="2" aria-labelledby="music-title">
  <div class="sec__col">
    <h2 id="music-title" class="display" data-text="His music">His music</h2>
  </div>
  <ul class="releases">${rel
    .map(
      (r) => `<li class="release${r.featured ? " release--featured" : ""}">
      <img class="release__cover" src="${esc(safeUrl(r.cover))}" width="640" height="640" alt="Cover of ${esc(r.title)}" loading="lazy" decoding="async">
      <div class="release__body">
        <h3 class="release__title">${esc(r.title)}</h3>
        <p class="release__sub">${esc(r.subtitle)}</p>
        ${r.streams ? `<p class="release__streams"><strong>${esc(r.streams)}</strong> streams${r.downloads ? `, <strong>${esc(r.downloads)}</strong> DJ downloads` : ""}</p>` : ""}
        <div class="release__links">
          ${safeUrl(r.spotifyEmbedUrl) ? `<button class="btn btn--small" type="button" data-embed="${esc(safeUrl(r.spotifyEmbedUrl))}" data-title="${esc(r.title)}">Play preview</button>` : ""}
          ${ext(r.spotifyUrl, "Spotify", "btn btn--ghost btn--small")}
          ${ext(r.soundcloudUrl, "SoundCloud", "btn btn--ghost btn--small")}
        </div>
        <div class="release__player" hidden></div>
      </div>
    </li>`
    )
    .join("")}</ul>
  <div class="sec__col sec__col--wide">
    <details class="more more--tracks">
      <summary>More tracks &amp; remixes</summary>
      <ul class="tracklist">${(d.moreTracks || [])
        .filter((t) => safeUrl(t.url))
        .map((t) => `<li>${ext(t.url, t.title)}${t.note ? ` <span class="note">${esc(t.note)}</span>` : ""}</li>`)
        .join("")}</ul>
    </details>
    ${d.spotify?.artistId ? `<p>${ext(`https://open.spotify.com/artist/${encodeURIComponent(d.spotify.artistId)}`, "Full discography on Spotify", "btn btn--ghost")}</p>` : ""}
  </div>
  ${visuals(picture(d.media.photos.music, alt(d, "music"), "sec__photo") + videos(d, "music"))}
</section>`;
  },

  Live: (d, today) => {
    const cities = (list) => visible(list).map((p) => `<li>${esc(p.city)}</li>`).join("");
    return `<section id="live" class="sec sec--left" data-station="3" aria-labelledby="live-title">
  <div class="sec__col">
    <h2 id="live-title" class="display" data-text="Live">Live</h2>
    <div class="gigs-wrap" data-gigs>${renderGigs(d, today)}</div>
    <h3 class="minor">International</h3>
    <ul class="places">${cities(d.liveInternational)}</ul>
    <h3 class="minor">France</h3>
    <ul class="places">${cities(d.liveFrance)}</ul>
  </div>
  ${visuals(
    videos(d, "live") +
      picture(d.media.photos.live, alt(d, "live"), "sec__photo") +
      (d.media.photos.gallery || []).map((g, i) => picture(g, alt(d, "gallery", i), "sec__photo")).join(""),
    " sec__media--color"
  )}
</section>`;
  },

  Support: (d) => {
    const sup = visible(d.support);
    const venues = visible(d.gigVenues);
    return `<section id="support" class="sec sec--right" data-station="4" aria-labelledby="support-title">
  <div class="sec__col">
    <h2 id="support-title" class="display" data-text="Support">Support</h2>
    <p class="minor">Played by</p>
    ${[1, 2].map((t) => sup.filter((s) => (Number(s.tier) === 1 ? 1 : 2) === t)).filter((g) => g.length)
      .map((g, i) => `<ul class="names${i ? " names--minor" : ""}">${g.map((s) => `<li class="names__item tier-${Number(s.tier) === 1 ? 1 : 2}">${esc(s.name)}</li>`).join("")}</ul>`).join("")}
    <h3 class="minor">Played at</h3>
    <ul class="places">${venues.map((v) => `<li>${esc(v.name)}</li>`).join("")}</ul>
  </div>
  ${visuals(picture(d.media.photos.support, alt(d, "support"), "sec__photo") + videos(d, "support"), " sec__media--color")}
</section>`;
  },

  About: (d) => {
    const j = d.journal || [];
    return `<section id="about" class="sec sec--left" data-station="5" aria-labelledby="about-title">
  <div class="sec__col">
    <h2 id="about-title" class="display" data-text="Identity">Identity</h2>
    ${prose(d.artist.identity)}
    <h3 class="minor">Journal</h3>
    <ul class="journal">${j
      .filter((p) => safeUrl(p.url))
      .map(
        (p) => `<li class="post"><a href="${esc(safeUrl(p.url))}" target="_blank" rel="noopener">
        <span class="post__title">${esc(p.title)}</span>
        <span class="post__meta"><time datetime="${esc(p.date)}">${fmtDate(p.date)}</time></span>
        <span class="sr-only"> (opens in a new tab)</span></a></li>`
      )
      .join("")}</ul>
  </div>
  ${visuals(picture(d.media.photos.identity, alt(d, "identity"), "sec__photo") + videos(d, "about"))}
</section>`;
  },

  Contact: (d) => {
    const c = visible(d.contacts?.bookingContacts);
    const socials = visible(d.socials).filter((s) => safeUrl(s.url));
    return `<section id="contact" class="sec sec--right" data-station="6" aria-labelledby="contact-title">
  <div class="sec__col">
    <h2 id="contact-title" class="display" data-text="Bookings">Bookings</h2>
    ${
      c.length
        ? c
            .map(
              (b) => `<div class="booking">
        ${b.email ? `<a class="booking__line" href="mailto:${esc(b.email)}">${esc(b.email)}</a>` : ""}
        ${b.phone ? `<a class="booking__line booking__line--small" href="tel:${esc(b.phone.replace(/[^+\d]/g, ""))}">${esc(b.phone)}</a>` : ""}
      </div>`
            )
            .join("")
        : `<p class="empty">No booking contact available. Write through the links below.</p>`
    }
    <p class="lede">${esc(d.contacts?.bookingNote || "")}</p>
    <ul class="socials">${socials.map((s) => `<li>${ext(s.url, s.name)}</li>`).join("")}</ul>
    ${d.contacts?.demoUrl ? `<p>${ext(d.contacts.demoUrl, "Send a demo or promo", "btn btn--ghost")}</p>` : ""}
  </div>
  ${visuals(picture(d.media.photos.contact, alt(d, "contact"), "sec__photo"))}
</section>`;
  },
};

export const ORDER = ["Home", "Bio", "Music", "Live", "Support", "About", "Contact"];

// Rubriques créées depuis l'admin (data.customSections), insérées avant Bookings.
export const CUSTOM_ID = /^[a-z][a-z0-9-]{1,40}$/;
const customs = (d) => visible(d.customSections).filter((s) => CUSTOM_ID.test(s.id || "") && String(s.title ?? "").trim());
const custom = (s, i) => {
  const id = esc(s.id), photo = safeUrl(s.photo);
  return `<section id="${id}" class="sec sec--${i % 2 ? "left" : "right"}" data-custom${photo ? ` data-photo="${esc(photo)}"` : ""} aria-labelledby="${id}-title">
  <div class="sec__col">
    <h2 id="${id}-title" class="display" data-text="${esc(s.title)}">${esc(s.title)}</h2>
    ${prose(s.body)}
    ${safeUrl(s.linkUrl) ? `<p>${ext(s.linkUrl, s.linkLabel || s.title, "btn btn--ghost")}</p>` : ""}
  </div>
  ${visuals(picture(photo, s.photoAlt || s.title, "sec__photo"))}
</section>`;
};

export function renderMain(data, today) {
  const vis = data.sectionVisibility || {};
  const parts = ORDER.filter((k) => k !== "Contact" && vis[k] !== false).map((k) => SECTIONS[k](data, today));
  parts.push(...customs(data).map(custom));
  if (vis.Contact !== false) parts.push(SECTIONS.Contact(data, today));
  return parts.join("\n");
}

export function renderNav(data) {
  const vis = data.sectionVisibility || {};
  const labels = { Bio: "Bio", Music: "Music", Live: "Live", Support: "Support", About: "Identity" };
  const link = (hash, label) => `<li><a href="#${esc(hash)}">${esc(label)}</a></li>`;
  return [
    ...Object.entries(labels).filter(([k]) => vis[k] !== false).map(([k, l]) => link(k.toLowerCase(), l)),
    ...customs(data).map((s) => link(s.id, s.title)),
    vis.Contact !== false ? link("contact", "Bookings") : "",
  ].join("");
}

export function renderFooter(data, year) {
  return `<p>© ${esc(year)} ${esc(data.legalInfo?.artistName || data.artist.realName)}. ${esc(data.legalInfo?.location || "")}</p>
  <ul>${(data.legalLinks || []).map((l) => `<li>${ext(l.url, l.label)}</li>`).join("")}</ul>`;
}

export function renderJsonLd(data) {
  const sameAs = visible(data.socials).map((s) => safeUrl(s.url)).filter((u) => /^https?:/.test(u));
  const ld = {
    "@context": "https://schema.org",
    "@type": "MusicGroup",
    name: data.artist.realName,
    url: data.seo.url,
    genre: data.artist.genres,
    description: data.seo.description,
    foundingLocation: data.artist.origin,
    email: data.legalInfo?.email,
    sameAs,
  };
  return JSON.stringify(ld).replace(/</g, "\\u003c");
}
