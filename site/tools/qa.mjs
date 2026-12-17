// Contrôle qualité : node tools/qa.mjs [url] [dossierCaptures]
// Nécessite Playwright (module résolu via PLAYWRIGHT_PATH ou le dossier gstack).
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || `${homedir()}/.claude/skills/gstack/node_modules/playwright`);
const URL_ = process.argv[2] || "http://127.0.0.1:8765/";
const OUT = process.argv[3] || "../captures";
await mkdir(OUT, { recursive: true });

const report = [];
const log = (k, v) => { report.push(`${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`); console.log(k, v); };

const BASE = { channel: "chrome" };
const browser = await chromium.launch({ ...BASE, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });

async function run(name, ctxOpts, fn, launchArgs) {
  const b = launchArgs ? await chromium.launch({ ...BASE, args: launchArgs }) : browser;
  const ctx = await b.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [], failed = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => failed.push(`${r.url()} ${r.failure()?.errorText}`));
  page.on("response", (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  try {
    await fn(page);
  } finally {
    log(`${name} console`, errors.length ? errors : "aucune erreur ni avertissement");
    log(`${name} requêtes en échec`, failed.length ? failed : "aucune");
    await ctx.close();
    if (launchArgs) await b.close();
  }
}

const sections = ["home", "bio", "music", "live", "support", "about", "contact"];
async function tour(page, prefix, settle = 1600) {
  for (const id of sections) {
    await page.evaluate((i) => document.getElementById(i).scrollIntoView({ behavior: "instant" }), id);
    await page.waitForTimeout(settle);
    await page.screenshot({ path: `${OUT}/${prefix}-${id}.png` });
  }
}

// 1. Bureau, 3D
await run("bureau", { viewport: { width: 1440, height: 900 } }, async (page) => {
  await page.goto(URL_, { waitUntil: "load" });
  const ok = await page.waitForFunction(() => document.documentElement.classList.contains("has-3d"), null, { timeout: 15000 }).then(() => true, () => false);
  log("bureau 3D active", ok);
  log("bureau tier", await page.evaluate(() => document.documentElement.dataset.tier));
  await page.waitForTimeout(2500);
  const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else r(Math.round(n / 3)); }; requestAnimationFrame(f); }));
  log("bureau images/s (rAF, swiftshader logiciel)", fps);
  await tour(page, "bureau");
});

// 2. Mobile (pointeur tactile -> palier « low »)
await run("mobile", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, async (page) => {
  await page.goto(URL_, { waitUntil: "load" });
  const ok = await page.waitForFunction(() => document.documentElement.classList.contains("has-3d"), null, { timeout: 15000 }).then(() => true, () => false);
  log("mobile 3D active", ok);
  log("mobile tier", await page.evaluate(() => document.documentElement.dataset.tier));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  log("mobile débordement horizontal (px)", overflow);
  await tour(page, "mobile", 1400);
  await page.evaluate(() => scrollTo(0, 0));
  await page.click(".top__toggle");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/mobile-menu.png` });
  log("mobile menu aria-expanded", await page.getAttribute(".top__toggle", "aria-expanded"));
});

// 3. Mouvement réduit
await run("mouvement-reduit", { viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" }, async (page) => {
  await page.goto(URL_, { waitUntil: "load" });
  await page.waitForFunction(() => document.documentElement.classList.contains("has-3d"), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const a = await page.screenshot();
  await page.waitForTimeout(1200);
  const b = await page.screenshot();
  log("mouvement réduit : image identique au repos", Buffer.compare(a, b) === 0);
  await page.evaluate(() => document.getElementById("live").scrollIntoView({ behavior: "instant" }));
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/reduit-live.png` });
});

// 4. Sans WebGL
await run("sans-webgl", { viewport: { width: 1280, height: 800 } }, async (page) => {
  await page.goto(URL_, { waitUntil: "load" });
  await page.waitForTimeout(2500);
  log("sans WebGL : has-3d", await page.evaluate(() => document.documentElement.classList.contains("has-3d")));
  log("sans WebGL : images visibles", await page.evaluate(() => [...document.querySelectorAll("img.media-dom, .media-dom img")].filter((i) => i.offsetWidth > 0).length));
  await page.screenshot({ path: `${OUT}/sans-webgl-page.png`, fullPage: true });
}, ["--disable-webgl", "--disable-webgl2", "--disable-3d-apis"]);

// 5. Sans JavaScript
await run("sans-js", { viewport: { width: 1280, height: 800 }, javaScriptEnabled: false }, async (page) => {
  await page.goto(URL_, { waitUntil: "load" });
  const info = await page.evaluate(() => ({
    sections: document.querySelectorAll("main > section").length,
    bioChars: document.querySelector("#bio .prose")?.textContent.length || 0,
    releases: document.querySelectorAll(".release").length,
    email: !!document.querySelector('a[href="mailto:tedbearofc@gmail.com"]'),
  }));
  log("sans JS : contenu", info);
  await page.screenshot({ path: `${OUT}/sans-js-haut.png` });
});

// 6. Liens
await run("liens", { viewport: { width: 1280, height: 800 } }, async (page) => {
  await page.goto(URL_, { waitUntil: "load" });
  const hrefs = await page.evaluate(() => [...new Set([...document.querySelectorAll("a[href]")].map((a) => a.href))]);
  const bad = [];
  for (const h of hrefs) {
    if (!h.startsWith("http")) continue;
    if (h.includes("#") && h.startsWith(new URL(URL_).origin)) continue;
    try {
      const r = await fetch(h, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/130 Safari/537.36" }, signal: AbortSignal.timeout(12000) });
      if (r.status >= 400) bad.push(`${r.status} ${h}`);
    } catch (e) { bad.push(`ERR ${h} ${e.message}`); }
  }
  log("liens testés", hrefs.length);
  log("liens en erreur", bad.length ? bad : "aucun");
  const ids = await page.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].map((a) => a.hash).filter((h) => h.length > 1 && !document.querySelector(h)));
  log("ancres internes cassées", ids.length ? ids : "aucune");
});

await browser.close();
await writeFile(`${OUT}/rapport-qa.txt`, report.join("\n") + "\n");
