// Tests de l'admin, sur une copie temporaire du site : node --test admin/test/
// Lance le vrai serveur (admin/server.mjs) et passe par l'API HTTP comme l'interface.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sniff, slugify } from "../media.mjs";
import { validate } from "../content.mjs";

const site = fileURLToPath(new URL("../..", import.meta.url));
const PASSWORD = "test-password-123";
const port = 20000 + Math.floor(Math.random() * 20000);
let tmp, root, server, cookie = "", out = "";

function http(method, path, { body, headers = {}, raw = false, origin = true } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : raw ? body : Buffer.from(JSON.stringify(body));
    const h = { Host: `127.0.0.1:${port}`, ...(cookie ? { Cookie: cookie } : {}), ...headers };
    if (origin && method !== "GET") h.Origin ||= `http://${h.Host}`;
    if (payload) { h["Content-Type"] ||= raw ? "application/octet-stream" : "application/json"; h["Content-Length"] = payload.length; }
    const r = request({ host: "127.0.0.1", port, method, path, headers: h }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    r.on("error", reject);
    if (payload) r.write(payload);
    r.end();
  });
}
const content = async () => (await http("GET", "/api/content")).json;
const page = () => readFile(join(root, "index.html"), "utf8");

before(async () => {
  tmp = await mkdtemp(join(tmpdir(), "tedbear-admin-test-"));
  root = join(tmp, "site");
  for (const d of ["content", "src", "tools", "assets", "vendor"]) await cp(join(site, d), join(root, d), { recursive: true });
  await rm(join(root, "content/.history"), { recursive: true, force: true });
  for (const f of ["styles.css", "index.html"]) await cp(join(site, f), join(root, f));
  server = spawn(process.execPath, [join(site, "admin/server.mjs")], {
    env: { ...process.env, SITE_ROOT: root, ADMIN_PORT: String(port), ADMIN_PASSWORD: PASSWORD, ADMIN_CREDENTIALS: join(tmp, "creds.json") },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((ok, ko) => {
    server.stdout.on("data", (d) => { out += d; if (/Connexion directe/.test(out)) ok(); });
    server.on("exit", (c) => ko(new Error(`serveur arrêté (${c})`)));
  });
});
after(async () => {
  server?.kill();
  await rm(tmp, { recursive: true, force: true });
});

test("l'API refuse sans session, avec un mauvais mot de passe, une autre origine ou un autre hôte", async () => {
  assert.equal((await http("GET", "/api/content")).status, 401);
  assert.equal((await http("POST", "/api/login", { body: { password: "nope" } })).status, 401);
  assert.equal((await http("POST", "/api/login", { body: { password: PASSWORD }, origin: false })).status, 403);
  assert.equal((await http("POST", "/api/login", { body: { password: PASSWORD }, headers: { Origin: "http://evil.example" } })).status, 403);
  assert.equal((await http("GET", "/", { headers: { Host: "evil.example" } })).status, 421);
});

test("lien de connexion affiché au lancement : ouvre une session une seule fois", async () => {
  const path = /http:\/\/127\.0\.0\.1:\d+(\/admin\/\?login=[\w-]+)/.exec(out)[1];
  assert.equal((await http("GET", "/admin/?login=faux")).headers["set-cookie"], undefined);
  const first = await http("GET", path);
  assert.equal(first.status, 302);
  assert.match(first.headers["set-cookie"][0], /tb_admin=.+HttpOnly; SameSite=Strict/);
  const again = await http("GET", path);
  assert.equal(again.headers["set-cookie"], undefined, "usage unique");
});

test("connexion : cookie de session HttpOnly + SameSite=Strict", async () => {
  const r = await http("POST", "/api/login", { body: { password: PASSWORD } });
  assert.equal(r.status, 200);
  const set = r.headers["set-cookie"][0];
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Strict/);
  cookie = set.split(";")[0];
  assert.equal((await http("GET", "/api/session")).json.authenticated, true);
});

test("le site et l'admin sont servis, jamais le code de l'admin ni les fichiers cachés", async () => {
  assert.equal((await http("GET", "/")).status, 200);
  assert.match((await http("GET", "/admin/")).headers["content-security-policy"], /default-src 'self'/);
  assert.equal((await http("GET", "/admin/server.mjs")).status, 404);
  assert.equal((await http("GET", "/tools/build.mjs")).status, 404);
  assert.equal((await http("GET", "/content/.history/x.json")).status, 404);
});

test("rubrique : créer, modifier, supprimer → la page du site est regénérée à chaque fois", async () => {
  let { data, version } = await content();
  data.customSections = [{ id: "press", title: "Press test", body: "Premier.\n\nSecond.", photo: "assets/img/show-blue", photoAlt: "Écran bleu", linkLabel: "", linkUrl: "", visible: true }];
  let r = await http("PUT", "/api/content", { body: { data, version } });
  assert.equal(r.status, 200, r.text);
  let html = await page();
  assert.match(html, /<section id="press"/);
  assert.match(html, /href="#press">Press test</);

  ({ data, version } = await content());
  data.customSections[0].title = "Press modifié";
  r = await http("PUT", "/api/content", { body: { data, version } });
  assert.equal(r.status, 200, r.text);
  assert.match(await page(), /Press modifié/);

  // Ancienne version : refusée (le contenu a changé entre-temps), rien n'est écrasé.
  assert.equal((await http("PUT", "/api/content", { body: { data, version } })).status, 409);

  ({ data, version } = await content());
  data.customSections = [];
  r = await http("PUT", "/api/content", { body: { data, version } });
  assert.equal(r.status, 200, r.text);
  html = await page();
  assert.doesNotMatch(html, /id="press"/);
  assert.match(html, /id="contact"/);
  assert.equal((await http("GET", "/api/history")).json.items.length, 3);
});

test("rubrique fixe masquée puis réaffichée", async () => {
  let { data, version } = await content();
  data.sectionVisibility.Support = false;
  assert.equal((await http("PUT", "/api/content", { body: { data, version } })).status, 200);
  assert.doesNotMatch(await page(), /id="support"/);
  ({ data, version } = await content());
  data.sectionVisibility.Support = true;
  assert.equal((await http("PUT", "/api/content", { body: { data, version } })).status, 200);
  assert.match(await page(), /id="support"/);
});

test("contenu invalide refusé avec la liste des erreurs, fichier inchangé", async () => {
  const before = await readFile(join(root, "content/site.json"), "utf8");
  const { data, version } = await content();
  data.media.photos.bio = "assets/img/absente";
  data.customSections = [{ id: "bio", title: "" }, { id: "x y", title: "A" }];
  const r = await http("PUT", "/api/content", { body: { data, version } });
  assert.equal(r.status, 422);
  assert.ok(r.json.details.some((d) => /absente-800\.webp/.test(d)));
  assert.ok(r.json.details.some((d) => /réservé/.test(d)));
  assert.ok(r.json.details.some((d) => /invalide/.test(d)));
  assert.equal(await readFile(join(root, "content/site.json"), "utf8"), before);
});

test("médias : importer une photo, l'utiliser, suppression refusée, puis retirée et supprimée", async () => {
  const jpg = join(tmp, "Photo Test É.jpg");
  execFileSync("sips", ["-s", "format", "jpeg", join(site, "assets/img/show-blue-800.webp"), "--out", jpg], { stdio: "ignore" });
  let r = await http("POST", `/api/media?name=${encodeURIComponent("Photo Test É.jpg")}`, { body: await readFile(jpg), raw: true });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.path, "assets/img/photo-test-e");
  for (const s of [800, 1600]) assert.ok(existsSync(join(root, `assets/img/photo-test-e-${s}.webp`)));
  const w = Number(/pixelWidth: (\d+)/.exec(execFileSync("sips", ["-g", "pixelWidth", join(root, "assets/img/photo-test-e-1600.webp")]).toString())[1]);
  assert.ok(w <= 800, "jamais agrandie au-delà de l'original");

  let lib = (await http("GET", "/api/media")).json.items.find((i) => i.path === "assets/img/photo-test-e");
  assert.deepEqual(lib.usedBy, []);

  let { data, version } = await content();
  data.media.photos.contact = "assets/img/photo-test-e";
  assert.equal((await http("PUT", "/api/content", { body: { data, version } })).status, 200);
  assert.match(await page(), /photo-test-e-800\.webp/);
  r = await http("DELETE", `/api/media?path=${encodeURIComponent("assets/img/photo-test-e")}`);
  assert.equal(r.status, 409);
  assert.ok(r.json.details.some((d) => /Bookings/.test(d)));

  ({ data, version } = await content());
  data.media.photos.contact = "assets/img/portrait-standing";
  assert.equal((await http("PUT", "/api/content", { body: { data, version } })).status, 200);
  r = await http("DELETE", `/api/media?path=${encodeURIComponent("assets/img/photo-test-e")}`);
  assert.equal(r.status, 200, r.text);
  assert.ok(!existsSync(join(root, "assets/img/photo-test-e-800.webp")));
});

test("médias : fichier non reconnu refusé, chemin hors bibliothèque introuvable", async () => {
  const r = await http("POST", "/api/media?name=evil.jpg", { body: Buffer.from("<?php echo 1; ?> pas une image"), raw: true });
  assert.equal(r.status, 415);
  assert.equal((await readdir(join(root, "assets/img"))).filter((n) => n.startsWith("evil")).length, 0);
  assert.equal((await http("DELETE", `/api/media?path=${encodeURIComponent("../content/site.json")}`)).status, 404);
});

test("médias : importer une vidéo → MP4 + image fixe", async () => {
  const mov = join(tmp, "clip.mov");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=25", "-t", "1", "-pix_fmt", "yuv420p", mov]);
  const r = await http("POST", "/api/media?name=clip.mov", { body: await readFile(mov), raw: true });
  assert.equal(r.status, 201, r.text);
  assert.ok(existsSync(join(root, r.json.path)) && existsSync(join(root, r.json.poster)));
  const probe = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,codec_name", "-of", "csv=p=0", join(root, r.json.path)]).toString().trim();
  assert.equal(probe, "h264,1280");
});

test("historique : restaurer une version précédente", async () => {
  const { items } = (await http("GET", "/api/history")).json;
  const oldest = items.at(-1);
  const { version } = await content();
  const r = await http("POST", "/api/history/restore", { body: { name: oldest.name, version } });
  assert.equal(r.status, 200, r.text);
  assert.doesNotMatch(await page(), /id="press"/);
});

test("trop d'essais de connexion → 429", async () => {
  let last;
  for (let i = 0; i < 6; i++) last = await http("POST", "/api/login", { body: { password: "faux" } });
  assert.equal(last.status, 429);
});

test("unitaires : reconnaissance des formats et noms de fichiers", async () => {
  assert.equal(sniff(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])).ext, "jpg");
  assert.equal(sniff(Buffer.from("....ftypheic....", "latin1")).ext, "heic");
  assert.equal(sniff(Buffer.from("GIF89a..........", "latin1")), null);
  assert.equal(slugify("Ted Bear — Live @ Cherry.JPG"), "ted-bear-live-cherry");
  assert.equal(slugify("..."), "media");
  assert.deepEqual(validate({}, () => true).length > 0, true);
  const data = JSON.parse(await readFile(join(site, "content/site.json"), "utf8"));
  assert.deepEqual(validate(data, (p) => existsSync(join(site, p))), [], "le contenu actuel du site est valide");
});

test("fichier de contenu écrit lisible et cohérent avec la page", async () => {
  const saved = JSON.parse(await readFile(join(root, "content/site.json"), "utf8"));
  assert.equal(saved._meta.updated, new Date().toISOString().slice(0, 10));
});
