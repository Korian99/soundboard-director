# Soundboard Director

An offline soundboard for theatre directors where every sound stays in time ("in compás") with the others, over a background theme, so nothing ever sounds out of time.

## What it is

- An installable, offline-first Progressive Web App (plain HTML, CSS and JavaScript with ES modules, no build step), built to run on an Android phone.
- A single master clock (BPM and beats per bar) drives everything. Loops all start together and are faded in and out on the beat grid, so they never drift.
- One-shot sounds (a hit, a door slam) are scheduled on the next beat or bar, or played instantly.
- Pads are grouped into schemes, each with its own tempo, metre and sounds, stored on the device.

## Status

Early prototype, work in progress. A native Android version (Kotlin + Oboe) is planned later, so the audio engine is kept separate from the UI.
