// Médias du site : liste (avec leurs usages), import converti au format du site, suppression protégée.
// Conversion : sips (macOS) + cwebp pour les images, ffmpeg pour les vidéos — commandes lancées sans shell.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, open, readdir, rm, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { HttpError, filesOf, references } from "./content.mjs";

const run = promisify(execFile);
const TOOL_TIMEOUT = 5 * 60_000;
export const LIMITS = { image: 40 * 1024 * 1024, video: 500 * 1024 * 1024 };

// Type réel d'après les premiers octets (jamais d'après le nom ou l'en-tête envoyé).
export function sniff(head) {
  const ascii = (a, b) => head.subarray(a, b).toString("latin1");
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: "image", ext: "jpg" };
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: "image", ext: "png" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { kind: "image", ext: "webp" };
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (/^(heic|heix|mif1|msf1|hevc)$/.test(brand)) return { kind: "image", ext: "heic" };
    if (/^(isom|iso2|mp41|mp42|avc1|M4V |qt  |dash)$/.test(brand)) return { kind: "video", ext: brand === "qt  " ? "mov" : "mp4" };
  }
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return { kind: "video", ext: "webm" };
  return null;
}

export const slugify = (name) =>
  String(name || "").replace(/\.[^.]*$/, "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "media";

export function createMedia(root, store) {
  const dir = { image: join(root, "assets/img"), video: join(root, "assets/video") };

  // Bibliothèque : photos en deux tailles regroupées sous leur « base », autres fichiers seuls.
  async function list() {
    const { data } = await store.read();
    const refs = references(data);
    const usedBy = (files) => refs.filter((r) => filesOf(r).some((f) => files.includes(f))).map((r) => r.label);
    const items = [];
    for (const folder of ["img", "video"]) {
      const names = (await readdir(join(root, "assets", folder)).catch(() => [])).filter((n) => !n.startsWith(".")).sort();
      const pairs = new Set();
      for (const n of names) {
        const m = /^(.+)-(800|1600)\.webp$/.exec(n);
        if (folder === "img" && m && names.includes(`${m[1]}-800.webp`) && names.includes(`${m[1]}-1600.webp`)) pairs.add(m[1]);
      }
      for (const b of pairs) {
        const files = [`assets/img/${b}-800.webp`, `assets/img/${b}-1600.webp`];
        items.push({ type: "photo", path: `assets/img/${b}`, files, thumb: files[0], usedBy: usedBy(files) });
      }
      for (const n of names) {
        const m = /^(.+)-(800|1600)\.webp$/.exec(n);
        if (folder === "img" && m && pairs.has(m[1])) continue;
        const path = `assets/${folder}/${n}`;
        const isVideo = /\.mp4$/i.test(n);
        if (!isVideo && !/\.(webp|png|jpg)$/i.test(n)) continue;
        const size = (await stat(join(root, path))).size;
        items.push({ type: isVideo ? "video" : "image", path, files: [path], thumb: isVideo ? null : path, size, usedBy: usedBy([path]) });
      }
    }
    return items;
  }

  const unique = (kind, slug) => {
    const taken = (s) => (kind === "image"
      ? [`${s}-800.webp`, `${s}-1600.webp`, `${s}.webp`].some((f) => existsSync(join(dir.image, f)))
      : [`${s}.mp4`, `${s}-poster.webp`].some((f) => existsSync(join(dir.video, f))));
    let s = slug, i = 2;
    while (taken(s)) s = `${slug}-${i++}`;
    return s;
  };

  // Reçoit le flux de la requête dans un fichier temporaire, avec limite de taille, puis convertit.
  async function importFrom(req, filename) {
    const work = await mkdtemp(join(tmpdir(), "tedbear-admin-"));
    try {
      const raw = join(work, "upload");
      const fh = await open(raw, "w");
      let size = 0, head = Buffer.alloc(0), type = null;
      try {
        for await (const chunk of req) {
          size += chunk.length;
          if (head.length < 16) {
            head = Buffer.concat([head, chunk]).subarray(0, 16);
            if (head.length >= 12 && !type) {
              type = sniff(head);
              if (!type) throw new HttpError(415, "Format non reconnu. Images : JPEG, PNG, WebP, HEIC. Vidéos : MP4, MOV, WebM.");
            }
          }
          if (size > (type ? LIMITS[type.kind] : LIMITS.image)) throw new HttpError(413, "Fichier trop lourd (images 40 Mo, vidéos 500 Mo max).");
          await fh.write(chunk);
        }
      } finally {
        await fh.close();
      }
      type ||= head.length ? sniff(Buffer.concat([head, Buffer.alloc(16)])) : null;
      if (!type) throw new HttpError(415, "Fichier vide ou format non reconnu.");
      const slug = unique(type.kind, slugify(filename));
      return type.kind === "image" ? await toPhoto(raw, slug, work) : await toVideo(raw, slug, work);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }

  // Photo → base-800.webp + base-1600.webp (bord le plus long), jamais agrandie, métadonnées retirées.
  async function toPhoto(raw, slug, work) {
    const { stdout } = await run("sips", ["-g", "pixelWidth", "-g", "pixelHeight", raw], { timeout: TOOL_TIMEOUT }).catch(() => {
      throw new HttpError(415, "Image illisible.");
    });
    const w = Number(/pixelWidth: (\d+)/.exec(stdout)?.[1]), h = Number(/pixelHeight: (\d+)/.exec(stdout)?.[1]);
    if (!w || !h) throw new HttpError(415, "Image illisible.");
    const made = [];
    try {
      for (const size of [800, 1600]) {
        const jpg = join(work, `${size}.jpg`), out = join(dir.image, `${slug}-${size}.webp`);
        await run("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "92", "-Z", String(Math.min(size, Math.max(w, h))), raw, "--out", jpg], { timeout: TOOL_TIMEOUT });
        await run("cwebp", ["-quiet", "-q", "74", "-metadata", "none", jpg, "-o", out], { timeout: TOOL_TIMEOUT });
        made.push(out);
      }
    } catch (err) {
      await Promise.all(made.map((f) => unlink(f).catch(() => {})));
      throw err instanceof HttpError ? err : new HttpError(500, "Conversion de l'image impossible.", [String(err.stderr || err.message).slice(0, 300)]);
    }
    return { type: "photo", path: `assets/img/${slug}`, width: w, height: h };
  }

  // Vidéo → MP4 H.264 sans son, bord long ≤ 1280 px, démarrage rapide, + image fixe WebP.
  async function toVideo(raw, slug, work) {
    const out = join(dir.video, `${slug}.mp4`), poster = join(dir.video, `${slug}-poster.webp`), png = join(work, "poster.png");
    try {
      await run("ffmpeg", ["-v", "error", "-y", "-i", raw, "-an", "-vf", "scale='if(gt(iw,ih),trunc(min(1280,iw)/2)*2,-2)':'if(gt(iw,ih),-2,trunc(min(1280,ih)/2)*2)'",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { timeout: TOOL_TIMEOUT });
      await run("ffmpeg", ["-v", "error", "-y", "-ss", "0.5", "-i", out, "-frames:v", "1", png], { timeout: TOOL_TIMEOUT });
      await run("cwebp", ["-quiet", "-q", "74", "-metadata", "none", png, "-o", poster], { timeout: TOOL_TIMEOUT });
    } catch (err) {
      await Promise.all([out, poster].map((f) => unlink(f).catch(() => {})));
      throw new HttpError(415, "Vidéo illisible ou conversion impossible.", [String(err.stderr || err.message).slice(0, 300)]);
    }
    return { type: "video", path: `assets/video/${slug}.mp4`, poster: `assets/video/${slug}-poster.webp` };
  }

  // Supprime un média s'il n'est utilisé nulle part dans le contenu enregistré.
  async function remove(path) {
    const item = (await list()).find((i) => i.path === path);
    if (!item) throw new HttpError(404, "Média introuvable.");
    if (item.usedBy.length) throw new HttpError(409, "Média encore utilisé : retirez-le de ces endroits et enregistrez avant de le supprimer.", item.usedBy);
    for (const f of item.files) await unlink(join(root, f));
    return { deleted: item.files };
  }

  return { list, importFrom, remove };
}
