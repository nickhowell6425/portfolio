// Synthesizes the trailer's soundtrack: a low drone, cinematic hits on the
// text beats, ticks on the montage cuts, a riser into the logo, and a soft
// pad under the close. Pure math → 16-bit stereo WAV, no samples needed.
//
//   node scripts/trailer/score.mjs [out.wav]
import { writeFileSync } from "node:fs";

const SR = 48000;
const END = 50; // seconds — over T.end in trailer.html (ffmpeg -shortest trims)
const N = Math.ceil(END * SR);
const L = new Float64Array(N),
  R = new Float64Array(N);

// beats (seconds) — the same journey math as trailer.html, read from the clips
import { readFileSync } from "node:fs";
const FPS = 30, EXIT = 0.48;
const OPEN = 1.0;
const JOURNEY = ["tt-signin", "live", "px-spine", "tt-dial", "cn-rank", "hm-deck", "nm-launch", "hm-voice", "cv-ask", "sn-grid"];
const CAPTIONED = new Set(["live", "tt-dial", "hm-deck", "nm-launch", "cv-ask"]);
const STEPS = [];
let cursor = OPEN;
for (const id of JOURNEY) {
  let len = 5.6, clicks = [];
  if (id !== "live") {
    const m = JSON.parse(readFileSync(new URL(`./clips/${id}/clip.json`, import.meta.url), "utf8"));
    len = Math.round(((m.exit + 1) / FPS) * 1000) / 1000 + EXIT;
    clicks = m.clicks.map((k) => k.frame / FPS);
  }
  STEPS.push({ id, start: cursor, len, clicks, caption: CAPTIONED.has(id) });
  cursor += len;
}
const PARADOX = STEPS[1].start;
const STINGER = cursor;
const LOGO = STINGER + 1.8;
const URL_AT = LOGO + 1.8, CTA_AT = URL_AT + 1.2;
const FADE = [CTA_AT + 3.2, CTA_AT + 4.2];
const END_S = FADE[1];

const TAU = Math.PI * 2;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => {
  x = clamp01(x);
  return x * x * (3 - 2 * x);
};
let seed = 7;
const rnd = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return ((seed >>> 0) / 4294967296) * 2 - 1;
};

// ---------- drone: A1 + E2, slow tremolo, swells through the montage ----------
function droneEnv(t) {
  if (t < 0) return 0;
  let a = 0.08 * smooth(t / 1.2);
  if (t > PARADOX) a = 0.1 + 0.05 * smooth((t - PARADOX) / 3);
  if (t > STEPS[2].start) a = 0.15 + 0.05 * smooth((t - STEPS[2].start) / 8);
  if (t > STINGER) a = 0.2 + 0.1 * smooth((t - STINGER) / (LOGO - STINGER));
  if (t > LOGO) a = 0; // the final hit takes over
  return a;
}
// one-pole lowpass state for the drone's gentle saw layer
let lp = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const a = droneEnv(t);
  if (a === 0) continue;
  const trem = 0.85 + 0.15 * Math.sin(TAU * 0.37 * t);
  const saw = ((55 * t) % 1) * 2 - 1;
  lp += 0.01 * (saw - lp);
  const v =
    (Math.sin(TAU * 55 * t) * 0.55 +
      Math.sin(TAU * 82.41 * t) * 0.25 +
      Math.sin(TAU * 110.3 * t) * 0.1 +
      lp * 0.35) *
    a *
    trem;
  L[i] += v;
  R[i] += v * 0.96 + Math.sin(TAU * 54.6 * t) * a * 0.08;
}

// ---------- events ----------
function hit(at, { amp = 0.9, tau = 0.9, pitch = 90, drop = 40, noise = 0.35, braam = 0 } = {}) {
  const start = Math.floor(at * SR),
    len = Math.floor((tau * 6 + 0.5) * SR);
  let nlp = 0,
    phase = 0;
  for (let k = 0; k < len && start + k < N; k++) {
    const t = k / SR;
    const f = drop + (pitch - drop) * Math.exp(-t / 0.09);
    phase += (TAU * f) / SR;
    const env = Math.exp(-t / tau);
    let v = Math.sin(phase) * env * amp;
    // noise transient
    nlp += 0.25 * (rnd() - nlp);
    v += nlp * Math.exp(-t / 0.12) * noise * amp;
    if (braam) {
      const att = smooth(t / 0.35),
        dec = Math.exp(-t / (tau * 2.2));
      const s1 = ((41.2 * t) % 1) * 2 - 1,
        s2 = ((61.74 * t) % 1) * 2 - 1,
        s3 = ((41.5 * t) % 1) * 2 - 1;
      v += (s1 + s2 * 0.6 + s3) * 0.33 * att * dec * braam;
    }
    L[start + k] += v;
    R[start + k] += v;
  }
}
function tick(at, { amp = 0.5, thump = 0.35 } = {}) {
  const start = Math.floor(at * SR),
    len = Math.floor(0.5 * SR);
  let hp = 0,
    prev = 0,
    phase = 0;
  for (let k = 0; k < len && start + k < N; k++) {
    const t = k / SR;
    const n = rnd();
    hp = 0.92 * (hp + n - prev);
    prev = n; // crude highpass
    let v = hp * Math.exp(-t / 0.035) * amp;
    phase += (TAU * (70 + 50 * Math.exp(-t / 0.05))) / SR;
    v += Math.sin(phase) * Math.exp(-t / 0.18) * thump;
    L[start + k] += v * 0.9;
    R[start + k] += v * 1.1;
  }
}
function pulse(at, amp = 0.09) {
  const start = Math.floor(at * SR),
    len = Math.floor(0.12 * SR);
  let lpn = 0;
  for (let k = 0; k < len && start + k < N; k++) {
    const t = k / SR;
    lpn += 0.35 * (rnd() - lpn);
    const v = lpn * Math.exp(-t / 0.02) * amp;
    L[start + k] += v;
    R[start + k] += v;
  }
}
function riser(from, to) {
  const s = Math.floor(from * SR),
    e = Math.floor(to * SR);
  let lpn = 0,
    phase = 0;
  for (let i = s; i < e && i < N; i++) {
    const x = (i - s) / (e - s),
      t = i / SR;
    const cutoff = 0.004 + 0.25 * x * x; // one-pole coefficient ≈ opening filter
    lpn += cutoff * (rnd() - lpn);
    const amp = 0.02 + 0.33 * x * x;
    phase += (TAU * (50 + 420 * x * x)) / SR;
    const v =
      lpn * amp + Math.sin(phase) * 0.08 * x + Math.sin(TAU * 8 * t * (1 + 6 * x)) * 0.015 * x; // flutter
    L[i] += v;
    R[i] += v * 0.9;
  }
}
// a noise sweep that ends exactly at `to` (the cut), rising in pitch and level
function whoosh(to, dur, amp) {
  const s = Math.floor((to - dur) * SR), e = Math.floor(to * SR);
  let lpn = 0, phase = 0;
  for (let i = s; i < e && i < N; i++) {
    const x = (i - s) / (e - s);
    lpn += (0.01 + 0.3 * x * x) * (rnd() - lpn);
    phase += (TAU * (80 + 700 * x * x * x)) / SR;
    const v = lpn * amp * (0.1 + 0.9 * x * x) + Math.sin(phase) * 0.06 * amp * x;
    L[i] += v * (1 - 0.3 * x); R[i] += v * (0.7 + 0.3 * x);
  }
}
function pad(from, to) {
  const s = Math.floor(from * SR),
    e = Math.floor(to * SR);
  const notes = [110, 164.81, 220, 329.63, 440];
  for (let i = s; i < e && i < N; i++) {
    const t = i / SR;
    const env = 0.09 * smooth((t - from) / 2.5) * (1 - smooth((t - (to - 3)) / 3));
    let v = 0;
    notes.forEach((f, k) => {
      v += Math.sin(TAU * f * t + 0.3 * Math.sin(TAU * 0.2 * t + k)) * (1 / (k + 1));
    });
    L[i] += v * env * (0.9 + 0.1 * Math.sin(TAU * 0.15 * t));
    R[i] += v * env * (0.9 + 0.1 * Math.cos(TAU * 0.15 * t));
  }
}

tick(0.15, { amp: 0.25, thump: 0.3 });
STEPS.forEach((st, i) => {
  if (st.id === "live") {
    hit(st.start, { amp: 0.9, tau: 1.6, pitch: 80, drop: 42, noise: 0.3 }); // into the galaxy
    tick(st.start + 2.6, { amp: 0.3, thump: 0.3 }); // fly to The Ninth Signal
    hit(st.start + 3.1, { amp: 0.6, tau: 0.9 }); // "From idea to production."
    whoosh(st.start + st.len, 1.6, 0.45); // warp through the core
    return;
  }
  if (i === 0) tick(st.start, { amp: 0.35, thump: 0.3 });
  else hit(st.start, { amp: 0.8, tau: 0.7, pitch: 95, drop: 42, noise: 0.4 }); // we land in the next app
  if (st.caption) hit(st.start + 0.7, { amp: 0.45, tau: 0.6, pitch: 70, drop: 45, noise: 0.1 });
  if (st.id === "tt-signin") {
    for (let t = st.start + 0.7; t < st.start + 2.4; t += 0.165) pulse(t, 0.09); // keystrokes
    hit(st.start + 3.3, { amp: 0.7, tau: 0.9, pitch: 120, drop: 60, noise: 0.2 }); // ACCEPTED
  }
  st.clicks.forEach((c) => tick(st.start + c, { amp: 0.3, thump: 0.18 })); // each click
  whoosh(st.start + st.len, 0.6, 0.32); // through the doorway
});
hit(STINGER, { amp: 1.0, tau: 1.2, braam: 0.5 }); // "Let's build yours."
riser(STINGER + 0.3, LOGO);
hit(LOGO, { amp: 1.15, tau: 2.4, pitch: 110, drop: 36, noise: 0.5, braam: 0.9 });
tick(URL_AT, { amp: 0.25, thump: 0.2 });
tick(CTA_AT, { amp: 0.25, thump: 0.25 });
pad(LOGO + 0.3, END_S);

// ---------- master: fade, soft clip, normalize ----------
let peak = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const fade = 1 - smooth((t - FADE[0]) / (FADE[1] - FADE[0]));
  L[i] = Math.tanh(L[i] * 1.1) * fade;
  R[i] = Math.tanh(R[i] * 1.1) * fade;
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const g = 0.89 / (peak || 1);
const buf = Buffer.alloc(44 + N * 4);
buf.write("RIFF", 0);
buf.writeUInt32LE(36 + N * 4, 4);
buf.write("WAVE", 8);
buf.write("fmt ", 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36);
buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  buf.writeInt16LE(Math.round(L[i] * g * 32767), 44 + i * 4);
  buf.writeInt16LE(Math.round(R[i] * g * 32767), 46 + i * 4);
}
const out = process.argv[2] ?? new URL("./score.wav", import.meta.url).pathname;
writeFileSync(out, buf);
console.log(`wrote ${out} (${END}s, peak gain ×${g.toFixed(2)})`);
