// Tests du rendu : node --test tools/test-render.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { esc, safeUrl, upcoming, renderGigs, renderMain, renderNav } from "../src/render.js";

const data = JSON.parse(await readFile(new URL("../content/site.json", import.meta.url), "utf8"));

test("échappe le HTML", () => {
  assert.equal(esc(`<img src=x onerror="a">`), "&lt;img src=x onerror=&quot;a&quot;&gt;");
});

test("refuse les liens dangereux", () => {
  assert.equal(safeUrl("javascript:alert(1)"), "");
  assert.equal(safeUrl("//evil.example"), "");
  assert.equal(safeUrl("https://ra.co"), "https://ra.co");
  assert.equal(safeUrl("assets/img/a.webp"), "assets/img/a.webp");
});

test("ne garde que les dates à venir, triées", () => {
  const d = { upcomingGigs: [
    { date: "2027-03-01", venue: "B", visible: true },
    { date: "2025-01-01", venue: "Old", visible: true },
    { date: "2027-01-15", venue: "A", visible: true },
    { date: "2027-02-01", venue: "Hidden", visible: false },
  ] };
  assert.deepEqual(upcoming(d, "2026-11-29").map((g) => g.venue), ["A", "B"]);
});

test("message clair quand aucune date n'est annoncée", () => {
  assert.match(renderGigs(data, "2026-11-29"), /No dates announced right now/);
});

test("une rubrique masquée disparaît de la page et du menu", () => {
  const d = { ...data, sectionVisibility: { ...data.sectionVisibility, Support: false } };
  assert.doesNotMatch(renderMain(d, "2026-11-29"), /id="support"/);
  assert.doesNotMatch(renderNav(d), /#support/);
});

test("le contenu du backend est échappé", () => {
  const d = { ...data, artist: { ...data.artist, bio: "<script>alert(1)</script>" } };
  assert.doesNotMatch(renderMain(d, "2026-11-29"), /<script>alert/);
});

test("toutes les rubriques de l'ancien site sont présentes", () => {
  const html = renderMain(data, "2026-11-29");
  for (const id of ["home", "bio", "music", "live", "support", "about", "contact"]) assert.match(html, new RegExp(`id="${id}"`));
});

test("le logo de l'accueil est la version plate, plus le chrome", () => {
  const html = renderMain(data, "2026-11-29");
  assert.match(html, /logo-flat\.webp/);
  assert.doesNotMatch(html, /logo-chrome/);
});

test("la page sans 3D contient plusieurs vidéos distinctes, sûres", () => {
  const html = renderMain(data, "2026-11-29");
  const srcs = [...html.matchAll(/<video[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(new Set(srcs).size >= 2, `vidéos trouvées : ${srcs}`);
  const d = { ...data, media: { ...data.media, videos: [{ id: "x", section: "live", src: "javascript:alert(1)" }] } };
  assert.doesNotMatch(renderMain(d, "2026-11-29"), /javascript:/);
});

test("une rubrique créée dans l'admin s'affiche avant Bookings, avec son entrée de menu", () => {
  const d = { ...data, customSections: [{ id: "press", title: "Press", body: "Un.\n\nDeux.", photo: "assets/img/show-blue", photoAlt: "Scène", linkLabel: "Lire", linkUrl: "https://example.org", visible: true }] };
  const html = renderMain(d, "2026-11-29");
  assert.match(html, /<section id="press"[^>]+data-photo="assets\/img\/show-blue"/);
  assert.ok(html.indexOf('id="press"') < html.indexOf('id="contact"'));
  assert.match(html, /show-blue-800\.webp/);
  assert.match(renderNav(d), /href="#press">Press<\/a><\/li><li><a href="#contact"/);
});

test("rubrique ajoutée masquée, sans titre ou à l'identifiant invalide : ignorée et échappée", () => {
  const d = { ...data, customSections: [
    { id: "hidden", title: "Hidden", visible: false },
    { id: "notitle", title: "" },
    { id: "Bad id\"", title: "X" },
    { id: "xss", title: "<script>x</script>", body: "", linkUrl: "javascript:alert(1)", photo: "javascript:1" },
  ] };
  const html = renderMain(d, "2026-11-29");
  assert.doesNotMatch(html, /id="hidden"|id="notitle"|Bad id/);
  assert.match(html, /id="xss"/);
  assert.doesNotMatch(html, /<script>x|javascript:/);
});
