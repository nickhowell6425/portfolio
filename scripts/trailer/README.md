# Full Stack Technologies — trailer

A 47-second, movie-trailer-style brand video built from the site's own assets:
the brand kit (orange `#F7931A` on near-black, Inter + Manrope, the stacked-S
mark), the seven product showcases under `public/showcase/`, the Paradox demo build under
`public/demos/paradox/`, and the copy in `lib/content.ts`. Everything renders from code, so re-cutting it is an edit, not a
re-shoot.

| File           | What it is                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `trailer.html` | The composition: a 1920×1080 stage whose every motion is a Web Animation, scrubbable by ms.     |
| `capture.mjs`  | Runs the live site on a virtual clock and captures each fragment interaction as a 30 fps, 2× frame sequence. |
| `score.mjs`    | Synthesizes the soundtrack (drone, hits on the text beats, montage ticks, riser, pad) to WAV.   |
| `render.mjs`   | Serves the repo, scrubs the timeline frame by frame in headless Chromium, pipes PNGs to ffmpeg. |

## Render

```bash
pnpm build && pnpm start -p 3100        # the footage comes from the real site
node scripts/trailer/capture.mjs        # writes scripts/trailer/clips/<id>/NNNN.webp
node scripts/trailer/score.mjs          # writes scripts/trailer/score.wav
node scripts/trailer/render.mjs out.mp4 # 1920×1080, 30 fps, H.264 + AAC
```

Needs `ffmpeg` on PATH and `playwright` resolvable from the script (it is not a
project dependency; `npx playwright install chromium` after `pnpm add -D playwright`
if it isn't). Env: `FPS` (default 30), `START_MS` / `END_MS` to trim while iterating,
`STILLS=dir` to also keep one PNG per second.

## Preview in a browser

Serve the repo root (for example `npx serve .`) and open
`/scripts/trailer/trailer.html`. Click ▶ Play: the page plays the timeline live with
`score.wav`. Without `?render=1` it is just a preview; the renderer uses that flag to
skip the play button.

## Editing the cut

- Timings live in the `T` map near the top of the script in `trailer.html`; the beat
  times in `score.mjs` mirror them, so change both.
- The cut opens on `OPENING` (Timetrack's key sign-in typing itself out to ACCEPTED),
  blooms into the live Paradox galaxy and dives into a timeline, then runs `GROUPS`: each group is one caption (what we do for you) over one or
  two captured clips, named only by a small mono label. `use` trims a clip to its first
  N frames; the timeline (`T`) is derived from the clip lengths, and `score.mjs` mirrors
  the same frame counts.
- Clips come from `capture.mjs`: it installs the same virtual-clock shim into the running
  site before any page script, scrolls a product page to the fragment, mounts it, drives
  the interaction (clicks, typing) at fixed frame indices, and screenshots the card at 2×.
  Playwright's own main-world waits would hang under the frozen rAF, so the script polls
  from Node and clicks with `force`. Add a clip by adding an entry to `CLIPS` there.
- Paradox is not a screenshot: its real homepage demo runs in an iframe on a virtual
  clock. `buildLive()` injects a shim ahead of the demo's scripts so `performance.now`,
  `Date.now`, `requestAnimationFrame` and timers advance only when `seek()` steps the
  frame, patches the timeline engine to expose `flyTo`, and swaps the demo's Google Fonts
  for the self-hosted ones. `LIVE_CUES` drives the camera (fly to The Ninth Signal, then
  dive into the core). The demo cannot rewind, so the renderer always seeks forward.
- Base CSS is each element's hidden state and animations use `fill: "forwards"`, so an
  element appears only once its animation starts. Keep "in" and "out" as separate
  animations with that fill, or a later "out" will hold the element visible from frame 0.
- Film grain is seeded from the frame time, so renders are reproducible.

The generated `score.wav` and any `.mp4` are build outputs and are git-ignored.
