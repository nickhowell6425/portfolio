// Captures the live fragments from the running site as frame sequences.
//
//   pnpm build && pnpm start -p 3100          # in another terminal
//   node scripts/trailer/capture.mjs [clipId…] # writes scripts/trailer/clips/<id>/NNNN.webp
//
// The site runs on a virtual clock: an init script installed before any page
// script makes performance.now / Date.now / rAF / timers / CSS animations
// advance only when __setVT(ms) is called, so every clip is a deterministic
// 30 fps sequence, screenshotted at 2× for crispness. Interactions (clicks,
// typing) fire at fixed frame indices. Env: SITE (http://localhost:3100).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const HERE = resolve(fileURLToPath(new URL(".", import.meta.url)));
const SITE = process.env.SITE ?? "http://localhost:3100";
const FPS = 30;

// Interactions run in the page's main world via element.click() / focus():
// Playwright's locator waits poll with the page's rAF, which the shim freezes.
const find = (root, text, nth) => {
  const els = [...root.querySelectorAll("button, [role=button]")].filter((b) => b.textContent.replace(/\s+/g, " ").trim().includes(text));
  if (!els[nth]) throw new Error(`no button matching "${text}" (#${nth})`);
  return els[nth];
};
const click = (text, nth = 0) => async (page, secId) =>
  page.evaluate(([id, text, nth, src]) => { const find = new Function("return " + src)(); find(document.querySelector(`#${id}`), text, nth).click(); }, [secId, text, nth, find.toString()]);
const type = (sel, text) => async (page, secId) => {
  await page.evaluate(([id, sel]) => document.querySelector(`#${id} ${sel}`).focus(), [secId, sel]);
  await page.keyboard.type(text, { delay: 0 });
};

export const CLIPS = [
  {
    id: "paradox-spine",
    ws: "paradox",
    sec: "interactive-data",
    frames: 120,
    warm: 1200,
    actions: { 14: click("tour the canon") },
  },
  {
    id: "timetrack-flap",
    ws: "timetrack",
    sec: "sign-in",
    frames: 110,
    warm: 800,
    actions: { 10: click("Type it for me") },
  },
  {
    id: "timetrack-dial",
    ws: "timetrack",
    sec: "dashboard",
    frames: 80,
    warm: 1500,
    actions: { 18: click("Week") },
  },
  {
    id: "constellation-rank",
    ws: "constellation",
    sec: "queue",
    frames: 95,
    warm: 1200,
    actions: { 14: click("High", 1), 52: click("High", 2) },
  },
  {
    id: "helm-deck",
    ws: "helm",
    sec: "deck",
    frames: 110,
    warm: 1200,
    actions: { 16: click("Send"), 62: click("Let Claude fix it") },
  },
  {
    id: "nemo-launch",
    ws: "nemo",
    sec: "launch",
    frames: 120,
    warm: 1200,
    actions: {
      10: click("Business Strategy"),
      40: click("Launch into"),
    },
  },
  {
    id: "snake-grid",
    ws: "snakenfriends",
    sec: "grid",
    frames: 125,
    warm: 800,
    actions: {
      8: click("PLAY"),
      32: click("▲"),
      58: click("▶"),
      84: click("▼"),
      108: click("◀"),
    },
  },
  {
    id: "coverly-ask",
    ws: "coverly",
    sec: "ask",
    frames: 125,
    warm: 800,
    actions: { 10: click("kitchen sink") },
  },
  {
    id: "helm-voice",
    ws: "helm",
    sec: "voice",
    frames: 110,
    warm: 1200,
    actions: { 12: type("input", "@jordan"), 70: click("Direct") },
  },
];

const SHIM = `(function(){
  var vt = 0, rafQ = [], timers = [], id = 1, tracked = new Map();
  performance.now = function(){ return vt; };
  Date.now = function(){ return 1761000000000 + vt; };
  window.requestAnimationFrame = function(cb){ rafQ.push(cb); return ++id; };
  window.cancelAnimationFrame = function(h){ };
  window.setTimeout = function(fn, ms){ var i = ++id; timers.push({ id: i, due: vt + (ms || 0), fn: fn, args: [].slice.call(arguments, 2) }); return i; };
  window.setInterval = function(fn, ms){ var i = ++id; timers.push({ id: i, due: vt + (ms || 1), fn: fn, every: ms || 1 }); return i; };
  window.clearTimeout = window.clearInterval = function(i){ timers = timers.filter(function(t){ return t.id !== i; }); };
  window.__setVT = function(t){
    vt = t;
    var due = timers.filter(function(x){ return x.due <= vt; }).sort(function(a, b){ return a.due - b.due; });
    timers = timers.filter(function(x){ return x.due > vt; });
    due.forEach(function(x){ try { typeof x.fn === "function" && x.fn.apply(null, x.args || []); } catch (e) { console.error(e); } if (x.every) { x.due = vt + x.every; timers.push(x); } });
    var q = rafQ; rafQ = [];
    for (var i = 0; i < q.length; i++) { try { q[i](vt); } catch (e) { console.error(e); } }
    document.getAnimations().forEach(function(a){ if (!tracked.has(a)) { tracked.set(a, vt); a.pause(); } a.currentTime = Math.max(0, vt - tracked.get(a)); });
  };
})();`;

const only = process.argv.slice(2);
const clips = only.length ? CLIPS.filter((c) => only.includes(c.id)) : CLIPS;
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 2,
  colorScheme: "dark",
  reducedMotion: "no-preference",
});
await ctx.addInitScript(SHIM);
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("  pageerror:", e.message));

for (const c of clips) {
  const dir = join(HERE, "clips", c.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  console.log(`▶ ${c.id}`);
  await page.goto(`${SITE}/${c.ws}/overview?brand=fst`, { waitUntil: "load" });
  const sec = page.locator(`#${c.sec}`).first();
  await sec.scrollIntoViewIfNeeded();
  // the live fragment mounts when it nears the viewport; wait for the real thing
  // (not the poster). Polled from Node: the page's rAF is frozen by the shim, so
  // Playwright's own main-world waits (waitForFunction, locator.waitFor) would hang.
  const mounted = (id) => page.evaluate((id) => {
    const l = document.querySelector(`#${id} .sc-live`);
    const first = l && l.firstElementChild && l.firstElementChild.firstElementChild;
    return !!(first && first.tagName !== "IMG" && l.querySelector("button, canvas, input"));
  }, id);
  for (let tries = 0; !(await mounted(c.sec)); tries++) {
    if (tries > 100) throw new Error(`${c.id}: live fragment never mounted`);
    await page.waitForTimeout(200);
  }
  await page.evaluate((id) => {
    const el = document.querySelector(`#${id} .sc-live`);
    el.scrollIntoView({ block: "center" });
  }, c.sec);
  await page.mouse.move(5, 5);
  // the card is the fragment's root: first element child of the LiveFragment wrapper
  const card = page.locator(`#${c.sec} .sc-live > div > *`).first();
  let step = 0;
  const setVT = (ms) => page.evaluate((t) => window.__setVT(t), ms);
  for (let ms = 0; ms < c.warm; ms += 1000 / FPS) await setVT(ms);
  const t0 = c.warm;
  await page.waitForTimeout(300);
  const measure = async () => {
    const box = await card.boundingBox();
    return { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.width), height: Math.ceil(box.height) };
  };
  let clip = await measure();
  console.log(`  card ${clip.width}×${clip.height}`);
  const sizes = []; // per frame, in device pixels: the card may change size mid-clip
  for (let i = 0; i < c.frames; i++) {
    if (c.actions[i]) {
      try {
        await c.actions[i](page, c.sec);
      } catch (e) {
        const dump = await page.evaluate((id) => [...document.querySelectorAll(`#${id} button`)].map((b) => b.textContent.trim().slice(0, 30)), c.sec);
        console.log(`  action at frame ${i} failed; buttons in #${c.sec}:`, dump);
        throw e;
      }
      await page.mouse.move(5, 5);
    }
    await setVT(t0 + (i * 1000) / FPS);
    await page.evaluate(
      () =>
        new Promise((r) => {
          const ch = new MessageChannel();
          ch.port1.onmessage = () => r();
          ch.port2.postMessage(0);
        }),
    );
    clip = await measure();
    sizes.push([clip.width * 2, clip.height * 2]);
    const png = await page.screenshot({
      clip,
      scale: "device",
      type: "png",
      animations: "allow",
      caret: "hide",
    });
    writeFileSync(join(dir, `${String(i + 1).padStart(4, "0")}.png`), png);
    step++;
  }
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-framerate",
    String(FPS),
    "-i",
    join(dir, "%04d.png"),
    "-c:v",
    "libwebp",
    "-quality",
    "92",
    "-f",
    "image2",
    join(dir, "%04d.webp"),
  ]);
  for (let i = 1; i <= c.frames; i++) rmSync(join(dir, `${String(i).padStart(4, "0")}.png`));
  writeFileSync(
    join(dir, "clip.json"),
    JSON.stringify({
      id: c.id,
      frames: c.frames,
      fps: FPS,
      width: Math.max(...sizes.map((z) => z[0])),
      height: Math.max(...sizes.map((z) => z[1])),
      sizes,
    }),
  );
  console.log(`  ${step} frames`);
}
await browser.close();
