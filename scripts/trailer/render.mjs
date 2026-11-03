// Renders scripts/trailer/trailer.html to an MP4 by scrubbing its timeline
// frame by frame in headless Chromium and piping PNGs into ffmpeg.
//
//   node scripts/trailer/score.mjs                 # soundtrack (once)
//   node scripts/trailer/render.mjs [out.mp4]      # 1920×1080, 30 fps
//
// Env: FPS (30), START_MS/END_MS (trim), STILLS=dir (also keep a few PNGs).
// Needs `playwright` resolvable from this directory and `ffmpeg` on PATH.
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const HERE = resolve(fileURLToPath(new URL(".", import.meta.url)));
const OUT = resolve(process.argv[2] ?? join(HERE, "fst-trailer.mp4"));
const FPS = Number(process.env.FPS ?? 30);
const SCORE = join(HERE, "score.wav");
const STILLS = process.env.STILLS ? resolve(process.env.STILLS) : null;

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".wav": "audio/wav",
};
const server = createServer((req, res) => {
  const p = resolve(ROOT, "." + decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(ROOT) || !existsSync(p) || !statSync(p).isFile()) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, {
    "content-type": MIME[extname(p)] ?? "application/octet-stream",
    "access-control-allow-origin": "*",
  });
  createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
});
await page.goto(`http://127.0.0.1:${port}/scripts/trailer/trailer.html?render=1`);
await page.evaluate(() => window.__ready);
const END = Number(process.env.END_MS ?? (await page.evaluate(() => window.TRAILER_END)));
const START = Number(process.env.START_MS ?? 0);
const frames = Math.round(((END - START) / 1000) * FPS);

const args = [
  "-y",
  "-hide_banner",
  "-loglevel",
  "error",
  "-f",
  "image2pipe",
  "-framerate",
  String(FPS),
  "-i",
  "-",
];
if (existsSync(SCORE)) args.push("-ss", String(START / 1000), "-i", SCORE);
args.push(
  "-c:v",
  "libx264",
  "-preset",
  "slow",
  "-crf",
  "17",
  "-pix_fmt",
  "yuv420p",
  "-r",
  String(FPS),
);
if (existsSync(SCORE)) args.push("-c:a", "aac", "-b:a", "192k", "-shortest");
args.push("-movflags", "+faststart", OUT);
const ff = spawn("ffmpeg", args, { stdio: ["pipe", "inherit", "inherit"] });
const done = new Promise((res, rej) =>
  ff.on("close", (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exit ${c}`)))),
);
if (STILLS) mkdirSync(STILLS, { recursive: true });

const t0 = Date.now();
for (let i = 0; i < frames; i++) {
  const ms = START + (i * 1000) / FPS;
  await page.evaluate((t) => { window.seek(t); return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }, ms);
  const png = await page.screenshot({ type: "png", animations: "allow", caret: "hide" });
  if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
  if (STILLS && i % Math.round(FPS) === 0)
    writeFileSync(join(STILLS, `t${String(Math.round(ms / 1000)).padStart(2, "0")}s.png`), png);
  if (i % (FPS * 5) === 0)
    console.log(
      `frame ${i}/${frames}  t=${(ms / 1000).toFixed(1)}s  ${((Date.now() - t0) / 1000).toFixed(0)}s elapsed`,
    );
}
ff.stdin.end();
await done;
await browser.close();
server.close();
console.log(`wrote ${OUT} (${frames} frames @ ${FPS}fps)`);
