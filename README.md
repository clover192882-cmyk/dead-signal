# Dead Signal

![Dead Signal cover](public/images/cover-1360x850.jpg)

A single-player, first-person zombie survival game that runs in the browser (voxel terrain, Three.js).

You wake beside your wrecked delivery truck at the edge of a fallen river town. Search chests for food, water and
weapons, stay alive, and when the countdown ends, reach the helicopter's green light before it leaves.

**Play it:** https://clover192882-cmyk.github.io/dead-signal/

## Controls

| Input | Action |
| --- | --- |
| W A S D | move (double-tap to sprint) |
| Mouse | look; left button fires or swings |
| Hold left mouse | use the food, drink or medicine in your hand |
| R | reload |
| E | open chests |
| Tab / I | inventory |
| 1 - 5 | choose a hotbar slot |
| Esc / P | pause |

On a phone or tablet the on-screen controls appear by themselves (a stick, drag to look, and buttons).

## Develop

```
npm install
npm run dev      # start the dev server
npm run build    # production build into dist/
```

## Install

### Android

The game can be installed from its hosted site as a web app. Open the site in Chrome on Android, then choose **Install app** (or **Add to Home screen**) from the browser menu. The game files are cached after the first visit, so it can start offline; the first install needs an internet connection. This creates an Android app shortcut, not a standalone APK.

Project layout and conventions are in `docs/structure.md`; the game design is in `docs/game-design.md`.

## Artwork

- Game icon (256x256, transparent corners): `public/images/icon-256.png`
- Cover (1360x850): `public/images/cover-1360x850.jpg`
