// Contenu du site (content/site.json) : lecture, validation, écriture sûre, historique, regénération de index.html.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { CUSTOM_ID, safeUrl } from "../src/render.js";

const run = promisify(execFile);
const HISTORY_MAX = 30;
const RESERVED = new Set(["home", "bio", "music", "live", "support", "about", "contact", "main", "nav", "stage", "admin"]);
const PHOTO_SLOTS = { hero: "Accueil", bio: "Bio", music: "Musique", live: "Live", support: "Support", identity: "Identité", contact: "Bookings" };
const LISTS = ["releases", "moreTracks", "support", "gigVenues", "upcomingGigs", "liveInternational", "liveFrance", "socials", "journal", "legalLinks", "customSections"];

export class HttpError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v : "");
const isBase = (p) => /^assets\/img\/[a-z0-9][a-z0-9._-]*$/i.test(p) && !p.includes("..");
const isFile = (p) => /^assets\/[a-z0-9/._-]+\.(webp|png|jpg|mp4)$/i.test(p) && !p.includes("..");

// Tous les médias référencés par le contenu, avec le libellé de l'endroit qui les utilise.
// kind « base » = photo en deux tailles (base-800.webp + base-1600.webp) ; « file » = fichier unique.
export function references(data) {
  const refs = [];
  const m = isObj(data?.media) ? data.media : {};
  const add = (path, kind, label) => { if (typeof path === "string" && path && !/^https?:/i.test(path)) refs.push({ path, kind, label }); };
  for (const k of ["logoFlat", "logoTrail", "logoWhite"]) add(m[k], "file", `Logo (${k})`);
  for (const [k, v] of Object.entries(isObj(m.photos) ? m.photos : {})) {
    if (Array.isArray(v)) v.forEach((p, i) => add(p, "base", `Galerie Live n°${i + 1}`));
    else add(v, "base", `Photo de la rubrique « ${PHOTO_SLOTS[k] || k} »`);
  }
  for (const v of Array.isArray(m.videos) ? m.videos : []) {
    add(v?.src, "file", `Vidéo « ${v?.id} »`);
    add(v?.poster, "file", `Image fixe de la vidéo « ${v?.id} »`);
  }
  for (const r of Array.isArray(data?.releases) ? data.releases : []) add(r?.cover, "file", `Pochette « ${r?.title} »`);
  for (const s of Array.isArray(data?.customSections) ? data.customSections : []) add(s?.photo, "base", `Rubrique « ${s?.title} »`);
  add(data?.seo?.ogImage, "file", "Image de partage (réseaux sociaux)");
  return refs;
}

// Fichiers réels derrière une référence.
export const filesOf = (ref) => (ref.kind === "base" ? [`${ref.path}-800.webp`, `${ref.path}-1600.webp`] : [ref.path]);

// Renvoie la liste des erreurs (vide si le contenu est valide). exists(chemin relatif) → booléen.
export function validate(data, exists) {
  const errors = [];
  if (!isObj(data)) return ["Le contenu doit être un objet JSON."];
  for (const k of ["seo", "artist", "media", "contacts"]) if (!isObj(data[k])) errors.push(`Bloc « ${k} » manquant.`);
  if (!Array.isArray(data.socials)) errors.push("Liste « socials » manquante.");
  if (errors.length) return errors;
  if (!str(data.seo.title).trim()) errors.push("Réglages : le titre de la page est vide.");
  if (!str(data.artist.realName).trim()) errors.push("Accueil : le nom de l'artiste est vide.");
  for (const k of LISTS) {
    if (data[k] !== undefined && (!Array.isArray(data[k]) || data[k].some((x) => !isObj(x)))) errors.push(`« ${k} » doit être une liste d'éléments.`);
  }
  for (const g of Array.isArray(data.upcomingGigs) ? data.upcomingGigs : []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str(g.date))) errors.push(`Date de concert invalide (« ${str(g.venue) || "?"} ») : format AAAA-MM-JJ attendu.`);
  }
  const ids = new Set();
  for (const [i, s] of (Array.isArray(data.customSections) ? data.customSections : []).entries()) {
    const n = `Rubrique ajoutée n°${i + 1}`;
    if (!CUSTOM_ID.test(str(s.id))) errors.push(`${n} : identifiant « ${str(s.id)} » invalide (minuscules, chiffres, tirets, 2 à 41 caractères, commence par une lettre).`);
    else if (RESERVED.has(s.id)) errors.push(`${n} : l'identifiant « ${s.id} » est réservé.`);
    else if (ids.has(s.id)) errors.push(`${n} : l'identifiant « ${s.id} » est déjà utilisé.`);
    ids.add(s.id);
    const title = str(s.title).trim();
    if (!title || title.length > 120) errors.push(`${n} : titre obligatoire (120 caractères max).`);
    if (str(s.body).length > 8000) errors.push(`${n} : texte trop long (8000 caractères max).`);
    if (s.photo && !isBase(str(s.photo))) errors.push(`${n} : photo invalide.`);
    if (s.linkUrl && !/^(https?:|mailto:|tel:)/i.test(safeUrl(s.linkUrl))) errors.push(`${n} : lien invalide (https://, mailto: ou tel:).`);
  }
  for (const ref of references(data)) {
    if (ref.kind === "base" ? !isBase(ref.path) : !isFile(ref.path)) { errors.push(`${ref.label} : chemin « ${ref.path} » refusé.`); continue; }
    const missing = filesOf(ref).filter((f) => !exists(f));
    if (missing.length) errors.push(`${ref.label} : fichier introuvable (${missing.join(", ")}).`);
  }
  return errors;
}

const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);

export function createStore(root) {
  const file = join(root, "content/site.json");
  const historyDir = join(root, "content/.history");
  let queue = Promise.resolve();
  const serial = (fn) => (queue = queue.then(fn, fn)); // une écriture à la fois

  async function read() {
    const text = await readFile(file, "utf8");
    return { text, data: JSON.parse(text), version: hash(text) };
  }

  async function history() {
    const names = (await readdir(historyDir).catch(() => [])).filter((n) => /^site-[\dTZ-]+\.json$/.test(n)).sort().reverse();
    // site-2026-12-01T14-42-49-699Z.json → date ISO (UTC), affichée à l'heure locale par l'interface.
    return names.map((name) => ({ name, date: name.slice(5, -5).replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, "T$1:$2:$3.$4Z") }));
  }

  async function backup(text) {
    await mkdir(historyDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await writeFile(join(historyDir, `site-${stamp}.json`), text);
    for (const old of (await history()).slice(HISTORY_MAX)) await unlink(join(historyDir, old.name)).catch(() => {});
  }

  const writeAtomic = async (text) => {
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, text);
    await rename(tmp, file);
  };

  const build = () => run(process.execPath, [join(root, "tools/build.mjs")], { cwd: root, timeout: 60_000 });

  // Remplace le contenu si la version correspond (sinon 409 : modifié ailleurs entre-temps).
  const save = (data, version) => serial(async () => {
    const current = await read();
    if (version !== current.version) throw new HttpError(409, "Le contenu a été modifié ailleurs depuis l'ouverture. Rechargez avant d'enregistrer.");
    const errors = validate(data, (p) => existsSync(join(root, p)));
    if (errors.length) throw new HttpError(422, "Contenu refusé.", errors);
    const next = { ...data, _meta: { ...(isObj(data._meta) ? data._meta : {}), updated: new Date().toISOString().slice(0, 10) } };
    const text = `${JSON.stringify(next, null, 2)}\n`;
    await backup(current.text);
    await writeAtomic(text);
    try {
      await build();
    } catch (err) {
      await writeAtomic(current.text); // la page reste cohérente avec le contenu
      await build().catch(() => {});
      throw new HttpError(500, "La page n'a pas pu être regénérée ; contenu précédent rétabli.", [String(err.stderr || err.message).slice(0, 600)]);
    }
    return { version: hash(text) };
  });

  const restore = async (name, version) => {
    if (!/^site-[\dTZ-]+\.json$/.test(name)) throw new HttpError(400, "Version inconnue.");
    const text = await readFile(join(historyDir, name), "utf8").catch(() => null);
    if (text === null) throw new HttpError(404, "Version introuvable.");
    return save(JSON.parse(text), version);
  };

  return { read, save, history, restore };
}
