# Codename Seven | 代号柒

A single-player tactical card expedition through a ruined winter city. Choose a character, fight through a route of encounters, and decide when to extract with your loot. The game interface is available in Simplified Chinese and English.

- [Play on itch.io](https://taping233.itch.io/codename-seven)
- [Browser build](https://taping233.github.io/codename-seven-game-off-2026/)

## Game Off 2026

Our interpretation of **SHIFT** is the moment an expedition shifts from looking for the next reward to getting out alive. Deeper routes offer more opportunities, while extracting lets you bring your haul home.

The project had a playable foundation before the jam. Most development of this Vite edition took place in November, including map presentation, expedition and battle interfaces, illustration, and scene audio. This repository is a standalone source snapshot of the edition prepared for submission.

Generative AI assisted code development and illustration. Local-only reference artwork was replaced or omitted, and several third-party sound cues were replaced with project audio.

**December 7 playability fix.** Map routes reappear after battle rewards close, and the action guide explains how to choose a destination and confirm it. Encounters that fail to load offer a retry or a return to the map. Map and reward controls show the selected language, and English card text now makes damage calculations clearer.

**December 7 English UI follow-up.** English now covers more controls and status messages in base facilities, storage, collection, loadout preparation, inventory, combat, and expedition rewards. This update addresses reports of mixed-language prompts during play.

## Run locally

Use Node.js 22 and npm.

```sh
npm ci
npm run dev
```

`npm run build` generates the browser build in `desktop-app/game`. Run `npm run perf:budget` to check the separate performance thresholds. Serve the build over HTTP for preview.

## Licensing and credits

The existing [MIT license](LICENSE) applies to our software. Artwork, music and audio remain subject to their respective rights and licenses. See [asset notices](game/assets/fonts/README.md) and the `SOURCES.md` or license files alongside third-party media. OtoLogic audio is used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and has been edited. Additional sounds use CC0 libraries including Kenney and OpenGameArt contributors, as documented alongside the audio.
