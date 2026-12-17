// Génère index.html (page complète, lisible sans JavaScript) à partir de content/site.json.
// Usage : node tools/build.mjs
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { esc, renderMain, renderNav, renderFooter, renderJsonLd } from "../src/render.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(await readFile(join(root, "content/site.json"), "utf8"));

for (const key of ["seo", "artist", "media", "socials", "contacts"]) {
  if (!data[key]) throw new Error(`content/site.json : clé « ${key} » manquante`);
}

const today = new Date().toISOString().slice(0, 10);
const og = /^https?:/.test(data.seo.ogImage) ? data.seo.ogImage : new URL(data.seo.ogImage, data.seo.url).href;
const vars = {
  lang: esc(data.seo.lang || "en"),
  title: esc(data.seo.title),
  description: esc(data.seo.description),
  url: esc(data.seo.url),
  ogImage: esc(og),
  logoFlat: esc(data.media.logoFlat),
  logoWhite: esc(data.media.logoWhite),
  jsonld: renderJsonLd(data),
  nav: renderNav(data),
  main: renderMain(data, today),
  footer: renderFooter(data, new Date().getFullYear()),
};

const tpl = await readFile(join(root, "src/template.html"), "utf8");
const html = tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => {
  if (!(k in vars)) throw new Error(`Variable de gabarit inconnue : ${k}`);
  return vars[k];
});
await writeFile(join(root, "index.html"), html);
console.log(`index.html généré (${html.length} octets, rendu du ${today}).`);
