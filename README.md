# Squishaboo

An original, no-build HTML5 casual game for YouTube Playables: four satisfying toys in one cozy pastel studio.

## Toys (bottom bar)

1. **Bubbles** (fidget bubbles): a round rainbow silicone board. Tap or drag across it to press bubbles, each with a pop, squash animation and sparkles. When the board is full it flips over (tap, or wait) and resets.
2. **Slime**: drag from the edge to stretch it, tap or hold inside to poke it, and watch it jiggle back with a soft-body spring feel. The star button changes its color.
3. **Bubble Wrap**: tap or drag to pop the bubbles. Pop the whole sheet and a fresh one scrolls in.
4. **Soap Cut**: swipe across the soap cube to slice off curls that fall and crumble. The star button gives you a fresh bar.

## Controls

- Touch or mouse: tap and drag on the toy.
- Bottom bar: note button = sound on/off, star = toy action (flip / recolor / new sheet / new soap), gear = settings.
- Keyboard: 1-4 choose a toy, Space = toy action, M = mute, S = settings, Esc = close settings, Left/Right = switch toy.

## Progress

- **Sound packs**: Classic, Crunchy, Bubbly, Retro (synthesized live with WebAudio, no audio files). A new pack unlocks every 40 satisfying actions (presses, pops, slices, pokes, stretches); the bar at the top shows progress. Pick a pack in Settings.
- **Daily streak**: days played in a row, shown with the flame badge.
- **Haptics**: `navigator.vibrate` where supported (toggle in Settings).
- **Settings**: sound on/off, haptics, sound pack.

## Technical notes

- Files: `index.html`, `game.js` (about 80 KB, plain JS, canvas 2D). No build step, no external assets, fonts or CDNs. The only external script is the official YouTube Playables SDK (`https://www.youtube.com/game_api/v1`), a no-op outside YouTube.
- All art is drawn in code (canvas gradients and shapes).
- SDK integration: `firstFrameReady` after the first frame, `gameReady` once save data has loaded, `onPause`/`onResume` stop and restart the loop and audio, `onAudioEnabledChange` / `isAudioEnabled` respected (only trusted inside Playables), save data through `ytgame.game.saveData/loadData` with a `localStorage` fallback, `health.logError` on uncaught errors.
- Layouts: portrait (phones) and landscape/desktop. The page never scrolls or zooms.
- Run locally: serve this folder with any static server, for example `python3 -m http.server`, and open `index.html`. On localhost, `?debug` exposes a small `window.__SQ` hook used by the test script.
