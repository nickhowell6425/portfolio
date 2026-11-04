// Captures the live fragments from the running site as frame sequences.
//
//   pnpm build && pnpm start -p 3100          # in another terminal
//   node scripts/trailer/capture.mjs [clipId…] # writes scripts/trailer/clips/<id>/NNNN.webp
//
// The site runs on a virtual clock: an init script installed before any page
// script makes performance.now / Date.now / rAF / timers / CSS animations
// advance only when __setVT(ms) is called, so every clip is a deterministic
// 30 fps sequence, screenshotted at 3× so it can fill a 1080p frame.
// Interactions (clicks, keystrokes) fire at fixed frame indices and every
// pointer target is recorded in clip.json, so the trailer can draw the cursor
// that "does" them and zoom through the element that leads into the next app.
// Env: SITE (http://localhost:3100).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const HERE = resolve(fileURLToPath(new URL(".", import.meta.url)));
const SITE = process.env.SITE ?? "http://localhost:3100";
const FPS = 30;
const DPR = 3;

// ---- actions ----------------------------------------------------------------
// Each runs in the page's main world via element.click() / focus(): Playwright's
// locator waits poll with the page's rAF, which the shim freezes. Each returns
// the pointer target (viewport CSS px) so the trailer can animate a cursor to it.
const FIND = `(root, text, nth) => {
  const els = [...root.querySelectorAll("button, [role=button], a, [role=listitem], li")].filter((b) => b.textContent.replace(/\\s+/g, " ").trim().includes(text));
  if (!els[nth]) throw new Error('no element matching "' + text + '" (#' + nth + ")");
  const r = els[nth].getBoundingClientRect();
  return { el: els[nth], x: r.x + r.width / 2, y: r.y + r.height / 2 };
}`;
/** Click the nth element whose text includes `text`. */
const click = (text, nth = 0) => ({
  kind: "click",
  run: (page, secId) =>
    page.evaluate(
      ([id, text, nth, src]) => {
        const f = new Function("return " + src)();
        const { el, x, y } = f(document.querySelector(`#${id}`), text, nth);
        el.click();
        return { x, y };
      },
      [secId, text, nth, FIND],
    ),
});
/** Only locate an element (the cursor goes there and the trailer zooms through it). */
const look = (text, nth = 0) => ({
  kind: "look",
  run: (page, secId) =>
    page.evaluate(
      ([id, text, nth]) => {
        // any element: the smallest one whose text includes `text`; never fatal
        const root = document.querySelector(`#${id} .sc-live`);
        const els = [...root.querySelectorAll("*")]
          .filter((e) => e.children.length < 6 && e.textContent.replace(/\s+/g, " ").trim().includes(text))
          .map((e) => ({ e, r: e.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && r.height > 0)
          .sort((a, b) => a.r.width * a.r.height - b.r.width * b.r.height);
        const hit = els[nth];
        if (!hit) { console.warn("look: nothing matches", text); return null; }
        return { x: hit.r.x + hit.r.width / 2, y: hit.r.y + hit.r.height / 2 };
      },
      [secId, text, nth],
    ),
});
/** Click into a text field (css selector inside the section) so keystrokes land there. */
const focus = (sel) => ({
  kind: "click",
  run: (page, secId) =>
    page.evaluate(
      ([id, sel]) => {
        const el = document.querySelector(`#${id} ${sel}`);
        el.focus();
        el.click?.();
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      },
      [secId, sel],
    ),
});
/** One keystroke (no pointer). */
const key = (ch) => ({
  kind: "key",
  run: async (page) => {
    await page.keyboard.type(ch, { delay: 0 });
    return null;
  },
});
/** Spread a word's keystrokes over frames: one every `every` frames from `from`. */
const keys = (word, from, every) =>
  Object.fromEntries([...word].map((ch, i) => [from + i * every, key(ch)]));

// ---- the journey ------------------------------------------------------------
// frames: how many to capture. actions: frame → action (or [actions]).
// exit: which frame the trailer starts zooming out on (defaults to the last click/look).
export const CLIPS = [
  // 1. you type the key; ACCEPTED; the session opens
  {
    id: "tt-signin",
    ws: "timetrack",
    sec: "sign-in",
    frames: 150,
    warm: 800,
    actions: { 12: focus("input"), ...keys("northwind", 20, 5), 140: look("Command Center") },
  },
  // 3. inside the timeline: take the tour, then step into a chapter
  {
    id: "px-spine",
    ws: "paradox",
    sec: "interactive-data",
    frames: 110,
    warm: 1200,
    actions: { 12: click("tour the canon"), 100: look("universe overview") },
  },
  // 4. Timetrack's command center: switch to the week, click into a client
  {
    id: "tt-dial",
    ws: "timetrack",
    sec: "dashboard",
    frames: 80,
    warm: 1500,
    actions: { 14: click("Week"), 50: click("Northwind Co") },
  },
  // 5. that client's work in Constellation: re-rank, open the top issue
  {
    id: "cn-rank",
    ws: "constellation",
    sec: "queue",
    frames: 95,
    warm: 1200,
    actions: { 12: click("High", 1), 40: click("High", 2), 82: look("Ship SDK quickstart page") },
  },
  // 6. the issue lands in Helm: one decision at a time
  {
    id: "hm-deck",
    ws: "helm",
    sec: "deck",
    frames: 100,
    warm: 1200,
    actions: { 14: click("Send"), 56: click("Let Claude fix it") },
  },
  // 7. Claude needs context: assemble an identity in Nemo and launch it
  {
    id: "nm-launch",
    ws: "nemo",
    sec: "launch",
    frames: 115,
    warm: 1200,
    actions: {
      10: click("Business Strategy"),
      38: click("Launch into"),
      104: look("Update 1"),
    },
  },
  // 8. write to the client in their voice
  {
    id: "hm-voice",
    ws: "helm",
    sec: "voice",
    frames: 105,
    warm: 1200,
    actions: {
      10: focus("input"),
      ...keys("@jordan", 16, 4),
      62: click("Direct"),
      96: look("Formal"),
    },
  },
  // 9. a question across their policies
  {
    id: "cv-ask",
    ws: "coverly",
    sec: "ask",
    frames: 120,
    warm: 800,
    exit: 108,
    actions: { 10: click("kitchen sink") },
  },
  // 10. and a round of the game to close
  {
    id: "sn-grid",
    ws: "snakenfriends",
    sec: "grid",
    frames: 120,
    warm: 800,
    actions: { 8: click("PLAY"), 30: click("▲"), 56: click("▶"), 80: click("▼"), 104: click("◀") },
  },
];

const SHIM = `(function(){
  var vt = 0, rafQ = [], timers = [], id = 1, tracked = new Map();
  performance.now = function(){ return vt; };
  Date.now = function(){ return 1761000000000 + vt; };
  window.requestAnimationFrame = function(cb){ rafQ.push(cb); return ++id; };
  window.cancelAnimationFrame = function(){};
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
  deviceScaleFactor: DPR,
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
  await page.locator(`#${c.sec}`).first().scrollIntoViewIfNeeded();
  // the live fragment mounts when it nears the viewport; wait for the real thing
  // (not the poster). Polled from Node: the page's rAF is frozen by the shim, so
  // Playwright's own main-world waits (waitForFunction, locator.waitFor) would hang.
  const mounted = () =>
    page.evaluate((id) => {
      const l = document.querySelector(`#${id} .sc-live`);
      const first = l && l.firstElementChild && l.firstElementChild.firstElementChild;
      return !!(first && first.tagName !== "IMG" && l.querySelector("button, canvas, input"));
    }, c.sec);
  for (let tries = 0; !(await mounted()); tries++) {
    if (tries > 100) throw new Error(`${c.id}: live fragment never mounted`);
    await page.waitForTimeout(200);
  }
  await page.evaluate(
    (id) => document.querySelector(`#${id} .sc-live`).scrollIntoView({ block: "center" }),
    c.sec,
  );
  await page.mouse.move(5, 5);
  // the card is the fragment's root: first element child of the LiveFragment wrapper
  const card = page.locator(`#${c.sec} .sc-live > div > *`).first();
  const setVT = (ms) => page.evaluate((t) => window.__setVT(t), ms);
  for (let ms = 0; ms < c.warm; ms += 1000 / FPS) await setVT(ms);
  await page.waitForTimeout(300);
  const measure = async () => {
    const box = await card.boundingBox();
    return {
      x: Math.floor(box.x),
      y: Math.floor(box.y),
      width: Math.ceil(box.width),
      height: Math.ceil(box.height),
    };
  };
  let clip = await measure();
  console.log(`  card ${clip.width}×${clip.height}`);
  const sizes = [],
    clicks = []; // per frame device-pixel size; pointer targets in card CSS px
  for (let i = 0; i < c.frames; i++) {
    const acts = [].concat(c.actions[i] ?? []);
    for (const a of acts) {
      let pt;
      try {
        pt = await a.run(page, c.sec);
      } catch (e) {
        const dump = await page.evaluate(
          (id) =>
            [...document.querySelectorAll(`#${id} button`)].map((b) =>
              b.textContent.trim().slice(0, 30),
            ),
          c.sec,
        );
        console.log(`  action at frame ${i} failed; buttons in #${c.sec}:`, dump);
        throw e;
      }
      if (pt)
        clicks.push({
          frame: i,
          kind: a.kind,
          x: Math.round(pt.x - clip.x),
          y: Math.round(pt.y - clip.y),
        });
      await page.mouse.move(5, 5);
    }
    await setVT(c.warm + (i * 1000) / FPS);
    await page.evaluate(
      () =>
        new Promise((r) => {
          const ch = new MessageChannel();
          ch.port1.onmessage = () => r();
          ch.port2.postMessage(0);
        }),
    );
    clip = await measure();
    sizes.push([clip.width * DPR, clip.height * DPR]);
    const png = await page.screenshot({
      clip,
      scale: "device",
      type: "png",
      animations: "allow",
      caret: "hide",
    });
    writeFileSync(join(dir, `${String(i + 1).padStart(4, "0")}.png`), png);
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
  const pointer = clicks.filter((k) => k.kind !== "key");
  writeFileSync(
    join(dir, "clip.json"),
    JSON.stringify({
      id: c.id,
      frames: c.frames,
      fps: FPS,
      dpr: DPR,
      width: Math.max(...sizes.map((z) => z[0])),
      height: Math.max(...sizes.map((z) => z[1])),
      sizes,
      clicks: pointer,
      exit: c.exit ?? (pointer.length ? pointer[pointer.length - 1].frame : c.frames - 12),
    }),
  );
  console.log(`  ${c.frames} frames, ${pointer.length} pointer targets`);
}
await browser.close();
