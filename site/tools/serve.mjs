// Serveur statique local : node tools/serve.mjs [port]
// Sert le dossier site/ uniquement, sur 127.0.0.1, avec les requêtes partielles (vidéo).
// serveStatic() est aussi utilisé par l'admin (admin/server.mjs).
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".webp": "image/webp",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".mp4": "video/mp4", ".md": "text/plain; charset=utf-8",
};

export async function serveStatic(req, res, root) {
  try {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    // Jamais de fichier caché (.history, identifiants…).
    if (path.split("/").some((seg) => seg.startsWith("."))) return send(res, 404, "Introuvable");
    let file = normalize(join(root, path));
    if (file !== root && !file.startsWith(root + sep)) return send(res, 403, "Interdit");
    let info = await stat(file).catch(() => null);
    if (info?.isDirectory()) { file = join(file, "index.html"); info = await stat(file).catch(() => null); }
    if (!info) return send(res, 404, "Introuvable");
    const headers = { "Content-Type": TYPES[extname(file).toLowerCase()] || "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": "no-cache" };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (range) {
      const start = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1;
      if (start > end || start >= info.size) return send(res, 416, "Plage invalide");
      res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${info.size}`, "Content-Length": end - start + 1 });
      return createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, "Content-Length": info.size });
    if (req.method === "HEAD") return res.end();
    createReadStream(file).pipe(res);
  } catch {
    send(res, 400, "Requête invalide");
  }
}
function send(res, code, msg) { res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" }); res.end(msg); }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  const port = Number(process.argv[2]) || 8080;
  createServer((req, res) => serveStatic(req, res, root))
    .listen({ port, host: "127.0.0.1", backlog: 511 }, () => console.log(`Site lancé sur http://127.0.0.1:${port} (Ctrl+C pour arrêter)`));
}
