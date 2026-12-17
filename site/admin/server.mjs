// Admin du site Ted Bear : node admin/server.mjs [port]  (ou npm run admin)
// Sert le site (/) et l'admin (/admin/) sur 127.0.0.1 ; l'API (/api/…) exige une session.
// Variables : ADMIN_PORT, ADMIN_PASSWORD (sinon mot de passe généré au premier lancement),
// ADMIN_CREDENTIALS (fichier des identifiants, par défaut ../.admin/credentials.json, hors du site publié),
// SITE_ROOT (dossier du site, par défaut le parent de admin/ ; utilisé par les tests).
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serveStatic } from "../tools/serve.mjs";
import { HttpError, createStore } from "./content.mjs";
import { createMedia } from "./media.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.env.SITE_ROOT || join(here, ".."));
const port = Number(process.env.ADMIN_PORT || process.argv[2]) || 8090;
const credsFile = resolve(process.env.ADMIN_CREDENTIALS || join(root, "..", ".admin", "credentials.json"));
const SESSION_MS = 8 * 3600_000;
const JSON_LIMIT = 2 * 1024 * 1024;

// ---------- Mot de passe (haché scrypt, jamais stocké en clair) ----------
const hashPw = (pw, salt) => scryptSync(pw, salt, 32);
function loadPassword() {
  if (process.env.ADMIN_PASSWORD) {
    if (process.env.ADMIN_PASSWORD.length < 10) throw new Error("ADMIN_PASSWORD : 10 caractères minimum.");
    const salt = randomBytes(16);
    return { salt, hash: hashPw(process.env.ADMIN_PASSWORD, salt), from: "variable ADMIN_PASSWORD" };
  }
  if (!process.argv.includes("--reset-password")) {
    try {
      const c = JSON.parse(readFileSync(credsFile, "utf8"));
      return { salt: Buffer.from(c.salt, "hex"), hash: Buffer.from(c.hash, "hex"), from: credsFile };
    } catch { /* premier lancement */ }
  }
  const pw = randomBytes(12).toString("base64url");
  const salt = randomBytes(16);
  const hash = hashPw(pw, salt);
  mkdirSync(dirname(credsFile), { recursive: true, mode: 0o700 });
  writeFileSync(credsFile, JSON.stringify({ salt: salt.toString("hex"), hash: hash.toString("hex") }), { mode: 0o600 });
  console.log(`\n  Mot de passe de l'admin (notez-le, il ne sera plus affiché) :  ${pw}\n  Perdu ? relancer avec --reset-password.\n`);
  return { salt, hash, from: credsFile };
}
const password = loadPassword();
const checkPw = (pw) => typeof pw === "string" && pw.length <= 200 && timingSafeEqual(hashPw(pw, password.salt), password.hash);

// ---------- Sessions et protections ----------
const sessions = new Map(); // jeton → expiration
// Lien de connexion à usage unique, affiché dans le terminal au lancement (valable 15 min).
let loginLink = { token: randomBytes(24).toString("base64url"), exp: Date.now() + 15 * 60_000 };
const openSession = () => {
  const token = randomBytes(24).toString("base64url");
  sessions.set(token, Date.now() + SESSION_MS);
  return `tb_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`;
};
const attempts = new Map(); // ip → horodatages des essais de connexion
const cookieOf = (req) => /(?:^|;\s*)tb_admin=([A-Za-z0-9_-]{20,})/.exec(req.headers.cookie || "")?.[1];
function authed(req) {
  const t = cookieOf(req), exp = t && sessions.get(t);
  if (!exp || exp < Date.now()) { if (t) sessions.delete(t); return false; }
  sessions.set(t, Date.now() + SESSION_MS);
  return true;
}
const allowedHosts = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
function tooMany(ip) {
  const now = Date.now(), list = (attempts.get(ip) || []).filter((t) => now - t < 60_000);
  list.push(now);
  attempts.set(ip, list);
  return list.length > 5;
}

async function readJson(req) {
  if (!/^application\/json\b/.test(req.headers["content-type"] || "")) throw new HttpError(415, "JSON attendu.");
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > JSON_LIMIT) throw new HttpError(413, "Contenu trop volumineux.");
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new HttpError(400, "JSON invalide."); }
}

const API_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const json = (res, status, body, extra = {}) => { res.writeHead(status, { ...API_HEADERS, ...extra }); res.end(JSON.stringify(body)); };

const store = createStore(root);
const media = createMedia(root, store);

// ---------- API ----------
async function api(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  if (req.method !== "GET") {
    // Anti-CSRF : la requête doit venir de cette page (même origine) ; les cookies sont en SameSite=Strict.
    if (req.headers.origin !== `http://${req.headers.host}`) throw new HttpError(403, "Origine refusée.");
  }
  if (route === "POST /api/login") {
    if (tooMany(req.socket.remoteAddress)) throw new HttpError(429, "Trop d'essais. Réessayez dans une minute.");
    const { password: pw } = await readJson(req);
    if (!checkPw(pw)) throw new HttpError(401, "Mot de passe incorrect.");
    return json(res, 200, { ok: true }, { "Set-Cookie": openSession() });
  }
  if (route === "GET /api/session") return json(res, 200, { authenticated: authed(req) });
  if (!authed(req)) throw new HttpError(401, "Session expirée : reconnectez-vous.");

  switch (route) {
    case "POST /api/logout":
      sessions.delete(cookieOf(req));
      return json(res, 200, { ok: true }, { "Set-Cookie": "tb_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0" });
    case "GET /api/content": {
      const { data, version } = await store.read();
      return json(res, 200, { data, version });
    }
    case "PUT /api/content": {
      const body = await readJson(req);
      return json(res, 200, await store.save(body.data, body.version));
    }
    case "GET /api/media":
      return json(res, 200, { items: await media.list() });
    case "POST /api/media": {
      const name = url.searchParams.get("name") || "media";
      return json(res, 201, await media.importFrom(req, name.slice(0, 120)));
    }
    case "DELETE /api/media":
      return json(res, 200, await media.remove(url.searchParams.get("path") || ""));
    case "GET /api/history":
      return json(res, 200, { items: await store.history() });
    case "POST /api/history/restore": {
      const body = await readJson(req);
      return json(res, 200, await store.restore(String(body.name || ""), body.version));
    }
  }
  throw new HttpError(404, "Route inconnue.");
}

// ---------- Fichiers de l'interface d'admin ----------
const UI = { "/admin/": ["index.html", "text/html; charset=utf-8"], "/admin/app.js": ["app.js", "text/javascript; charset=utf-8"], "/admin/admin.css": ["admin.css", "text/css; charset=utf-8"] };
const UI_CSP = "default-src 'self'; img-src 'self' data: blob:; media-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";

const server = createServer(async (req, res) => {
  try {
    // Garde contre le « DNS rebinding » : seules les adresses locales attendues sont servies.
    if (!allowedHosts().has(req.headers.host || "")) throw new HttpError(421, "Hôte refusé.");
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/")) return await api(req, res, url);
    if (url.pathname === "/admin") { res.writeHead(302, { Location: "/admin/" }); return res.end(); }
    const link = url.pathname === "/admin/" && url.searchParams.get("login");
    if (link) {
      const ok = loginLink && loginLink.exp > Date.now() && link.length === loginLink.token.length
        && timingSafeEqual(Buffer.from(link), Buffer.from(loginLink.token));
      if (ok) loginLink = null; // usage unique
      res.writeHead(302, { Location: "/admin/", "Referrer-Policy": "no-referrer", ...(ok ? { "Set-Cookie": openSession() } : {}) });
      return res.end();
    }
    if (UI[url.pathname]) {
      const [file, type] = UI[url.pathname];
      const body = await readFile(join(here, "ui", file));
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache", "Content-Security-Policy": UI_CSP, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
      return res.end(body);
    }
    // Le code de l'admin et les outils ne sont jamais servis.
    if (/^\/(admin|tools)(\/|$)/.test(url.pathname)) throw new HttpError(404, "Introuvable");
    return await serveStatic(req, res, root);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500 && !(err instanceof HttpError)) console.error(err);
    if (res.headersSent) return res.destroy();
    // Le corps envoyé n'a pas été lu en entier (refus en cours d'envoi) : on ferme la connexion.
    json(res, status, { error: err instanceof HttpError ? err.message : "Erreur interne.", details: err.details }, { Connection: "close" });
  }
});

server.listen({ port, host: "127.0.0.1" }, () => {
  console.log(`Admin : http://127.0.0.1:${port}/admin/   ·   Site : http://127.0.0.1:${port}/   (Ctrl+C pour arrêter)`);
  console.log(`Identifiants : ${password.from}`);
  const link = `http://127.0.0.1:${port}/admin/?login=${loginLink.token}`;
  console.log(`Connexion directe (une fois, 15 min) : ${link}`);
  // --open (lanceur double-clic) : ouvre l'admin déjà connecté dans le navigateur par défaut.
  if (process.argv.includes("--open") && process.platform === "darwin") execFile("open", [link], () => {});
});
