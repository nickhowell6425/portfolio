// Synthesizes the trailer's soundtrack: a low drone, cinematic hits on the
// text beats, ticks on the montage cuts, a riser into the logo, and a soft
// pad under the close. Pure math → 16-bit stereo WAV, no samples needed.
//
//   node scripts/trailer/score.mjs [out.wav]
import { writeFileSync } from "node:fs";

const SR = 48000;
const END = 54.6; // seconds — keep in sync with T.end in trailer.html
const N = Math.ceil(END * SR);
const L = new Float64Array(N),
  R = new Float64Array(N);

// beats (seconds) — mirror the T map in trailer.html
const LINES = [2.6, 4.4, 6.2, 8.2];
const PARADOX = 9.8, PARADOX_LEN = 7.4;
const PRODUCTS = PARADOX + PARADOX_LEN, SHOT = 1.7, PRODUCT_LEN = SHOT * 2, N_PRODUCTS = 6; // 17.2
const MONTAGE_END = PRODUCTS + N_PRODUCTS * PRODUCT_LEN; // 37.6
const STINGERS = [MONTAGE_END, MONTAGE_END + 1.8, MONTAGE_END + 3.8]; // 37.6, 39.4, 41.4
const RISER = [STINGERS[2] + 2.6, STINGERS[2] + 5.6]; // 44.0, 47.0
const LOGO = RISER[1];
const URL_AT = LOGO + 1.8, CTA_AT = URL_AT + 1.2;
const FADE = [CTA_AT + 3.6, CTA_AT + 4.6];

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
  let a = 0.1 * smooth(t / 2.2);
  if (t > PARADOX) a = 0.1 + 0.05 * smooth((t - PARADOX) / 3);
  if (t > STINGERS[0]) a = 0.15 + 0.04 * smooth((t - STINGERS[0]) / 2);
  if (t > RISER[0]) a = 0.19 + 0.12 * smooth((t - RISER[0]) / (RISER[1] - RISER[0]));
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
// the four text beats; the last one ("The work speaks first.") gets the braam
hit(LINES[0], { amp: 0.8, tau: 0.8 });
hit(LINES[1], { amp: 0.8, tau: 0.8 });
hit(LINES[2], { amp: 0.85, tau: 0.9 });
hit(LINES[3], { amp: 1.0, tau: 1.3, braam: 0.5 });
// Paradox: arrive, drift through the galaxy, then warp into the core
hit(PARADOX, { amp: 0.7, tau: 1.6, pitch: 70, drop: 45, noise: 0.2 });
tick(PARADOX + 3.7, { amp: 0.3, thump: 0.3 }); // fly to The Ninth Signal
whoosh(PARADOX + PARADOX_LEN, 1.9, 0.45); // the core dive
// six products: land with a hit, cut the second screen with a tick, whoosh out
for (let k = 0; k < N_PRODUCTS; k++) {
  const at = PRODUCTS + k * PRODUCT_LEN;
  hit(at, { amp: 0.85, tau: 0.7, pitch: 95, drop: 42, noise: 0.45 });
  tick(at + SHOT, { amp: 0.5, thump: 0.35 });
  pulse(at + SHOT / 2, 0.12); pulse(at + SHOT * 1.5, 0.12);
  whoosh(at + PRODUCT_LEN, 0.55, 0.3);
}
hit(STINGERS[0], { amp: 0.9, tau: 0.9 });
hit(STINGERS[1], { amp: 0.9, tau: 1.0 });
tick(STINGERS[2], { amp: 0.4, thump: 0.3 });
[0.08, 0.34, 0.6].forEach((d) => pulse(STINGERS[2] + d, 0.14));
riser(RISER[0], RISER[1]);
hit(LOGO, { amp: 1.15, tau: 2.4, pitch: 110, drop: 36, noise: 0.5, braam: 0.9 });
tick(URL_AT, { amp: 0.25, thump: 0.2 });
tick(CTA_AT, { amp: 0.25, thump: 0.25 });
pad(LOGO + 0.3, END);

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
