// Captures de direction artistique sur GPU réel : node tools/shots.mjs [url] [dossier]
// Bureau et mobile, à plusieurs positions de scroll (y compris entre deux rubriques),
// + images/s, console, vidéos réellement chargées par la scène.
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || `${homedir()}/.claude/skills/gstack/node_modules/playwright`);
const URL_ = process.argv[2] || "http://127.0.0.1:8080/";
const OUT = process.argv[3] || "../captures/v2";
await mkdir(OUT, { recursive: true });

const report = [];
const log = (k, v) => { report.push(`${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`); console.log(k, v); };
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--autoplay-policy=no-user-gesture-required"] });

const STOPS = [0, 0.06, 0.13, 0.2, 0.27, 0.35, 0.42, 0.5, 0.58, 0.66, 0.75, 0.85, 1];

async function run(name, ctxOpts) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("response", (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(URL_, { waitUntil: "load" });
  const ok = await page.waitForFunction(() => document.documentElement.classList.contains("has-3d"), null, { timeout: 15000 }).then(() => true, () => false);
  log(`${name} 3D active`, ok);
  log(`${name} GPU`, await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "inconnu";
  }));
  await page.waitForTimeout(2500);
  const fpsDuring = [];
  for (let i = 0; i < STOPS.length; i++) {
    const f = STOPS[i];
    // Défilement progressif (comme une molette) pour mesurer la fluidité pendant le mouvement
    const fps = await page.evaluate((frac) => new Promise((res) => {
      const y0 = scrollY, y1 = frac * (document.documentElement.scrollHeight - innerHeight);
      let n = 0, worst = 0, last = performance.now();
      const t0 = last;
      const f = (now) => {
        n++; worst = Math.max(worst, now - last); last = now;
        const k = Math.min(1, (now - t0) / 1200);
        scrollTo(0, y0 + (y1 - y0) * k);
        if (now - t0 < 1800) requestAnimationFrame(f); else res({ fps: Math.round(n / ((now - t0) / 1000)), worstMs: Math.round(worst) });
      };
      requestAnimationFrame(f);
    }), f);
    fpsDuring.push(fps);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}/${name}-${String(i).padStart(2, "0")}-${Math.round(f * 100)}pc.png` });
  }
  log(`${name} images/s pendant le défilement`, fpsDuring);
  log(`${name} vidéos chargées par la scène`, await page.evaluate(() => [...new Set(performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.endsWith(".mp4")).map((u) => u.split("/").pop()))]));
  log(`${name} console`, errors.length ? errors : "aucune erreur ni avertissement");
  await ctx.close();
}

await run("bureau", { viewport: { width: 1440, height: 900 } });
await run("mobile", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
await browser.close();
await writeFile(`${OUT}/rapport-captures.txt`, report.join("\n") + "\n");
