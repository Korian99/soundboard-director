# Soundboard Director

An offline soundboard for theatre directors where every sound stays in time ("in compás") with the others, over a background theme, so nothing ever sounds out of time.

## What it is

- An installable, offline-first Progressive Web App (plain HTML, CSS and JavaScript with ES modules, no build step), built to run on an Android phone.
- A single master clock (BPM and beats per bar) drives everything. Loops all start together and are faded in and out on the beat grid, so they never drift.
- One-shot sounds (a hit, a door slam) are scheduled on the next beat or bar, or played instantly.
- Pads are grouped into schemes, each with its own tempo, metre and sounds, stored on the device.

## Status

Early prototype, work in progress. A native Android version (Kotlin + Oboe) is planned later, so the audio engine is kept separate from the UI.

## Run it locally

Any static file server works (a service worker needs `http://localhost` or HTTPS, not `file://`):

```
python -m http.server 8000
```

Then open http://localhost:8000 and press **Load demo scheme**.

## How it keeps time

- The bar length is rounded to a whole number of samples at the device sample rate, and every loop is padded or trimmed to an exact whole number of bars (with a warning if it was more than 2% off). Loops of 1, 2 or 3 bars therefore stay sample-aligned forever.
- Pressing Play starts every loop at the same instant, muted. Pads only fade their volume in or out (15 ms), ending exactly on the next bar or beat, so the downbeat is never cut.
- One-shots start a new sound on the next bar or beat (or instantly).
- Hold mode: the sound is scheduled on press and stops immediately on release. Toggle one-shots: a second press stops the sound.
- A loop pressed while stopped is armed and comes in on the first downbeat after Play. One-shots pressed while stopped play instantly.
- Pressing a pending pad again cancels its pending change.

## Layout

| Path | What |
| --- | --- |
| `js/engine/` | Audio only, no DOM: `engine.js` (transport, pads, quantize), `fit.js` (fit loops to bars), `wav.js`, `demo.js` (demo synthesis). This is what gets ported to Oboe. |
| `js/storage/db.js` | IndexedDB: schemes and audio files. |
| `js/ui/` | Screens: `perform.js`, `editor.js`, and `i18n.js` (all text in one place). |
| `js/app.js` | App shell, screens, scheme list, service worker registration. |
| `sw.js` | Offline cache. Bump `VERSION` when files change. |
