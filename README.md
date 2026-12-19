# Lantern Skyways

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/chenweibo751-blip/lantern-skyways-20261219/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/chenweibo751-blip/lantern-skyways-20261219/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

Dawn mail over the archipelago. You fly LS-7, a lantern-laden mail plane,
delivering one glowing lantern to each island before the daylight runs out —
then you have to land her back on the Home Isle strip.

The mechanisms interlock: **lantern cargo is weight**, so a full rack climbs
poorly and stalls sooner, and every delivery makes the next climb easier.
**Climbing hard cooks the engine**; overheating cuts your power until you
throttle back and dive to cool her, but diving builds speed you may not want
near a ring. **Gusts shove you sideways** — read them on the windsock, the
minimap and the streaks past the canopy. **Fuel** forces route planning:
land slow on the strip and the ground crew refuels and reloads you, at the
cost of daylight. Score is deliveries × ring precision, plus time and fuel
to spare on landing.

Three routes: Dawn Post (5 lanterns, gentle trade wind), Archipelago Run
(8 stops past Mistral Peak), and Storm Lantern (11 lanterns in a rising
gale). Chase and cockpit views with lit instruments, a compass tape with a
next-stop bug, a route manifest, minimap, and synthesised WebAudio — engine
pitch follows the throttle, wind rises with airspeed, rings chime brighter
the closer to centre you pass. No libraries, no network requests, all art
drawn in code: twelve named islands, a town with lit windows, lighthouses,
boats, clouds with sea shadows, and a dawn sky.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

Keyboard: A/D or ←/→ bank, W/S or ↑/↓ climb and dive, Shift/Ctrl throttle
(mouse wheel too), C cockpit/chase, P pause, R restart, 0 mute. Mouse:
move to steer, click a route card to fly it.

## Layout

- `game/` — the playable static game (`index.html` + ES modules in `game/src/`)
- `game/src/world.js` — the archipelago: islands, terrain, routes, scenery
- `game/src/render.js` — projected terrain, plane, cockpit, HUD, screens
- `game/src/main.js` — flight model, heat/fuel/wind, delivery, landing
- `game/src/audio.js` — synthesised engine, wind and chimes
- `screenshots/` — cover, cockpit, ring approach and win screen, real renders
- `main.ts` — hands the game in and writes the dossier

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
