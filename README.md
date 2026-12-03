# Open Skies

An original space-conquest adventure across the Wanderlight system, built with React and Babylon.js and packaged
for iPhone/iPad and Android with Capacitor.

- `npm run dev`: play in the browser
- `npm run sync`: build the game and update the native `ios/` and `android/` projects

**Publishing:** see [STORE_RELEASE_GUIDE.md](STORE_RELEASE_GUIDE.md) for the App Store and Google Play steps.
Privacy policy: [PRIVACY.md](PRIVACY.md). Asset licenses: [LICENSES.md](LICENSES.md).

## The game

Win by conquering **five of the eight worlds** before the Vorthak fleet claims five.

| World | Features | How you take it |
| --- | --- | --- |
| **Aurelia** | Airless moon, a wrecked ship, a big blue neighbour in the sky | Recover three drive cells, install them, raise the flag |
| **55AX44-B** | Storm planet, crystal canyon | Deploy three shield braces, then hold off the swarm |
| **55TGHT5-B** | Dusky basin | Destroy six hostile creatures |
| **Thalassa** | **Ocean world.** The friendly **Lumen** civilization: towers, domes, skyways, hover traffic, an Envoy | Find three resonance cores and offer them to the Envoy |
| **Nereid** | **Ice moon with open water leads** | Plant three relay beacons, then hold them against a Vorthak raiding party |
| **Verdance** | **Living ocean world**: forests, meadows, herds of browsers and runners, gliders, whales | Scan three native species |
| **Pelagia** | **Tropical ocean world**: an atoll, a coral lagoon, sea turtles, frigatebirds, whales | Recover three pearls from the tide pools |
| **Kyros** | Volcanic homeworld of the hostile **Vorthak**: fortress, turrets, a shipyard building a warship | Destroy the three reactors that power the forge |

**The rival fleet.** The Vorthak start with Kyros and keep playing while you are on a planet. Their flagship flies to a
free world and claims it from orbit. Their shipyard launches raiders every ~75 seconds while they hold Kyros. They
attack your ship. You can block a claim by holding orbit beside the world, shoot their ships down, and free a world
they hold. Conquering Kyros stops the shipyard. A world you conquer by landing is safe from them.

**Landing.** Press **E** next to a world to watch the whole descent: orbit, retrograde deorbit burn, atmospheric entry
with plasma and a hull-temperature readout, a burst through the clouds, a glide to the surface, flare, landing gear
and a dusty touchdown, then the cargo ramp opens. Takeoff plays in reverse. Tap or press E / Space to skip.

**Touch controls (iPhone, iPad, Android tablets):**
- **Drag anywhere on the left half** to move: a thumbstick appears under your thumb, and pushing further moves faster.
- **Tap a planet**, or its dot at the top, and the autopilot flies you there.
- **Tap the ground** to walk to that spot. A glowing arrow at your feet points to the next objective.
- **The big orange button** always shows what you can do right now (LAND, SCAN, BOARD…) and pulses when an action is available.
- **Hold FIRE** to keep shooting (it auto-aims). The small button is BOOST in space and SCAN on the ground.
- In the iOS and Android apps, the phone vibrates for hits, landings and conquests.

Keyboard (desktop testing): WASD / arrows move, **E** interact, **Space** fire, **P** boost / scan, click a planet or the ground to travel.

## Code map

| File | What it does |
| --- | --- |
| `client/src/game/scene.ts` | The game: modes, HUD, cinematics, missions, space combat |
| `client/src/game/conquest.ts` | Conquest rules and the Vorthak fleet AI (pure logic, no rendering) |
| `client/src/game/ship.ts` | Procedural spacecraft: Kestrel, Vorthak flagship/raider, Lumen craft |
| `client/src/game/worlds.ts` | The six surface environments |
| `client/src/game/civ.ts` | Lumen city and Vorthak fortress/shipyard, inhabitants and troopers |
| `client/src/game/planets.ts` | Procedural planet textures seen from orbit |
| `client/src/game/water.ts` | Ocean and lava shaders |
| `client/src/game/realism.ts` | Lighting, shadows, tone mapping, terrain, textures |
| `client/src/game/fx.ts` | Engine plumes, entry plasma trail, dust, explosions, embers |

## Testing helpers

- `?demo=space`, `?demo=surface&world=kyros`, `?demo=descent&world=thalassa&t=6`, `?demo=ground&world=aurelia&t=9`,
  `?demo=takeoff&world=nereid&t=3` jump straight into a scene (add `&ff=60` to let the Vorthak play 60 s ahead).
- `window.__openSkies.world.debugState()` returns the current mode, world owners and rival ships.
- `client/dev/viewer.html` is a model viewer used while building the ships (not part of the shipped build).
