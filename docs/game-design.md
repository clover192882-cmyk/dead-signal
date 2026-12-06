# Game Design

## Concept

A single-player, first-person survival game set in a zombie apocalypse. The player explores a ruined area, searches buildings and chests for supplies, and fights or avoids zombies while waiting for help to arrive. The goal is to stay alive until the rescue countdown expires.

The game uses voxel terrain and pixel-art textures, with a first-person shooter presentation. Survival systems take inspiration from games such as Once Human, while the game keeps its own setting, items, and scope.

## Core game loop

1. Begin in the ruined area with a limited time to survive.
2. Explore buildings and the surrounding environment.
3. Open chests and collect weapons, food, and survival supplies.
4. Manage the player's condition and use collected items when needed.
5. Fight or avoid zombies and survive until help arrives.

The player wins when rescue arrives at the end of the timer. Dying before then ends the run.

## Scope

- Single-player only; no multiplayer.
- First-person gameplay centered on exploration, scavenging, survival, and zombie combat.
- A timed survival objective: stay alive until rescue arrives.
- A procedurally generated, chunked world with ruined buildings, roads, abandoned vehicles, and chests.
- The run in progress is saved locally, so the player can quit and continue (see "Saving and continuing").

## Tech

| Area | Choice |
| --- | --- |
| Rendering | Three.js |
| Build | Vite, with `vite-plugin-glsl` for `.glsl` imports |
| Saves | Dexie (IndexedDB), see `src/scripts/save.js` |
| Language | JavaScript (ES modules) |

## World and setting

The setting is a post-apocalyptic settlement and its surrounding landscape. The environment should contain varied damaged buildings, roads, abandoned vehicles, and chests for scavenging. Buildings and props should be placed by the world generator so exploration offers different routes and loot locations.

### Current terrain prototype

- Terrain is generated from a seed (`terrain.seed` in `src/configs/world.json`) using layered value noise in `src/scripts/noise.js`.
- The current landscape has rolling hills, seeded trees, rivers, and low basins that fill with water. Beaches use sand; dry ground has grass and dirt.
- Short and tall grass are see-through crossed quads and do not block movement.
- Water uses separate still and flowing textures. Its surface is inset by one texture pixel and rendered at 55% opacity. The player can walk into water; swimming, buoyancy, and an underwater color effect are not implemented.
- Terrain generation is deterministic: the same seed and coordinates produce the same world. Use seeded randomness, never `Math.random()`.
- Chunks stream around the player, nearest first, within the per-frame time budget in `world.json`. The initial view is also built across frames to avoid a single large startup stall.
- Spawn has a small level clearing; the movement-test stone walls have been removed.

### Environment prototype status

The world generator places block-built neighborhoods in residential, industrial, and civic districts. Residential areas contain houses and apartments; industrial areas contain factories and warehouses; civic districts contain a hospital and a school campus with a marked field, cafeteria, and assembly hall. Offices, shops, roads, colored low-poly cars, and openable chests fill mixed areas. Cars are generated as GLB assets by `dev/generate-cars.mjs` from `dev/car-models.json`, then placed along dry road segments. Building placement is seeded, follows dry terrain, and skips any footprint that touches water. `dev/make-building-textures.mjs` generates configurable 16x16 texture variants from `dev/building-textures.json`.

## Player survival

The player's condition is inspired by survival games such as Once Human. Planned state includes health, hydration, hunger, and sanity. These values should create pressure to explore for supplies while staying alive through the countdown; their exact rates and effects are not decided yet.

Collectible supplies may include:

- Water bottles for hydration.
- Medical kits for health.
- Sanity gummies for sanity.
- Food for hunger.
- Other survival items that support the player's condition.

Chests are a primary loot source and can contain supplies, weapons, and other useful items. Item effects, inventory capacity, rarity, and loot tables still need design.

## Combat

- The player can use guns and melee weapons against zombies.
- Zombies threaten the player during exploration and while waiting for rescue.
- Implemented: 5 guns (pistol, revolver, SMG, shotgun, rifle) and 3 melee weapons (bat low, crowbar medium, katana high; damage and rarity in `src/configs/items.json`). The held hotbar item is shown in the character's hand. Left mouse fires or swings (hold for the SMG), R reloads from ammo in the bag, headshots do double damage.
- Implemented: 4 procedural zombie types (walker, runner, brute, crawler; `src/configs/zombies.json`) that spawn on a ring around the player from a seeded hash, wander, chase when the player is near or a shot is heard, wind up and strike. Gunfire and melee alert nearby zombies.
- Not decided yet: balance of damage and spawn density, ranged zombie types, and zombies inside buildings.

## Rescue objective

Each run has a time limit. Surviving it is not enough on its own: when help arrives, the player has to get to it.

Implemented in `src/scripts/rescue.js`, with its settings in `src/configs/rescue.json`. A run has two phases:

1. **Survive** (`durationSeconds`, currently 900): a timer at the top centre counts down, and turns red for the last `warningSeconds`.
2. **Extract** (`extraction.seconds`, currently 120): when the countdown hits zero, a helicopter landing zone appears 50-80 blocks away on dry, open ground, marked by a tall green light beam. The top-centre text shows the distance and the time left. The player must reach the zone (`radius` 6 blocks) and stay inside for `holdSeconds` (3) to board.

Endings:
- **Rescued!** The player boarded in time. The screen shows time survived and zombies killed, with "Play again".
- **Left behind**: the extraction time ran out first. Same stats, with "Try again".
- **You died**: health reached zero at any point (the existing death screen). During extraction the beam and helicopter text are hidden when this happens.

All three end the run, delete the save, and restart through the same `restart` function in `main.js`. The extraction phase and landing zone are part of the save, so quitting during extraction continues from the same spot. The zone is chosen without `Math.random()`.

## Character, camera, and controls

- First-person is the intended gameplay view. The current prototype also has a third-person toggle for inspection.
- The camera sits at eye level (1.62 blocks above the feet), slightly in front of the player's eyes. Its near plane is 0.05 blocks to reduce wall clipping.
- WASD moves, the mouse looks around, and Space jumps. Double-tapping a movement key sprints. These movement features are currently implemented.
- Player movement, camera, and key settings live in `src/configs/player.json`.
- The current player model uses a 64x32 skin and a Minecraft-style blocky body. The final character presentation may change as the first-person game develops.

## Visual direction

- Post-apocalyptic, damaged environments with a readable first-person view.
- Blocks use 16x16 pixel-art textures.
- Buildings use voxel blocks and 16x16 pixel textures; cars use low-poly 3D models with configurable paint colors. Weapons, chests, and zombies can use matching pixel-style art.
- Blocks and entities use separate shaders. Shared shader output handles transparent pixels and color conversion.

## Development status

The prototype currently has seeded terrain, chunk streaming, water, roads, block-built buildings, abandoned vehicles, openable chests, basic collision, first- and third-person camera modes, sprinting, and a level spawn area. Chests with random loot, a hotbar and bag, survival meters, weapons, combat, and zombies are implemented. The rescue countdown (with a win screen) and local saves (quit and continue) are implemented.

## Using items

Food, drink and medicine are used from the hotbar. Pick the item (keys 1-5, or tap its slot), then **hold the left mouse button** (on touch, hold Fire). A ring fills around the crosshair and the item is used when it is full (`holdSeconds` in `src/configs/useitem.json`, 0.9 s). Letting go early, switching slot, opening a menu or dying cancels it, so a tap in a fight never wastes a medkit. It does nothing when it would not help (every stat the item restores is already full). While one of these items is in hand the button does not punch; an empty hand still punches, and guns and melee weapons work as before. The inventory window's **Use** button still works too. Implemented in `src/scripts/useItem.js`.

## Opening cutscene

After **New game** a short animated cutscene plays (`src/scripts/cutscene.js`, timing, captions and truck placement in `src/configs/cutscene.json`). The player can skip it at any time with Esc, Space, Enter or the Skip button (top right). Continue does not play it.

It runs in the real game world, with the game frozen behind it. Black bars frame the picture, the HUD is covered, and the captions use the bottom bar. In about 11 seconds:
1. The screen fades up from black. The player lies in the grass at the edge of town, looking at the sky, dazed.
2. The player sits up and gets to their feet, then turns round.
3. Their truck lies wrecked a few steps away, tilted and half sunk in the ground, with delivery crates spilled behind it. The player walks to it.
4. A caption quotes the radio: "Last helicopter out of Hollow Creek. 15 minutes to the valley. We wait 2 minutes." The times come from `rescue.json`, so they always agree with the game.

When it ends (or is skipped) the player stands beside the truck and the run starts, with the countdown beginning then. The truck stays there for the whole run, is solid (the player cannot walk through it), and is also there after Continue.

**Backstory the cutscene refers to.** The player was a delivery driver carrying sealed crates for the Halcyon plant, upstream of the river town of Hollow Creek. A fever came down the river: people who drank the water stopped sleeping, then stopped speaking, then got up again as the **Hollow** (the zombies). The hospital filled in one night, the school shelter became a grave, and the army sealed the valley and pulled out when the radios died. The player's truck was stuck behind the barricade, and now the player has woken beside it with only a cracked radio.

## Saving and continuing

`src/scripts/save.js` keeps one saved run in IndexedDB (Dexie database `p2-save`; settings in `src/configs/save.json`). It autosaves every `autosaveSeconds` and when the tab is hidden or closed, so the player can quit and continue. The run is restored when the player chooses Continue in the start menu, and saving stays off on the title screen so a fresh state never overwrites a saved run.

Saved: player position and view, health, hunger, hydration and sanity, hotbar and bag, the rescue countdown, opened chest contents, which zombies are dead, and ammo in each gun. Not saved: live zombies (respawned from a hash of the map cell) and terrain (generated from the seed). A save made with a different world seed is ignored. The save is deleted when the run ends (death or rescue), so continuing never loads a finished run.

## Start menu and pause

`src/scripts/menu.js` (title and wording in `src/configs/menu.json`) shows a start menu when the page loads. The game is frozen behind it, and nothing is saved until the player picks an option:

- **Continue** appears only when there is a saved run, and shows the rescue time left (or "extraction in progress"). It restores the run.
- **New game** deletes the save, plays the opening cutscene (see "Opening cutscene"), then starts a fresh run.
- **How to play** lists the controls.

Pressing Esc in game releases the mouse and opens the pause menu, with **Resume**, **How to play** and **Save and quit to menu**. The game is frozen while it is open, but saving stays on, so closing the tab keeps the run. Esc does not open it when a bag or chest panel is open, or after death or rescue, which have their own screens.

## Open design decisions

- Final countdown and extraction lengths (900 s and 120 s are placeholders), and whether zombies should be drawn toward the landing zone.
- Zombie behavior, numbers, and variety.
- Which survival meters are required and how quickly they change.
- Inventory size, item effects, loot rarity, and chest contents.
- Gun selection, ammunition, and melee behavior.
- The exact city district layout, building damage patterns, and distribution of vehicles and loot.
- What progress should be saved between runs.
