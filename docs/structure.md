# Project Structure

## Main folders

| Folder | Purpose |
| --- | --- |
| `dev/` | Helper tools for development (not part of the game). See `dev/README.md` |
| `docs/` | Project documentation |
| `public/textures/` | Texture images, grouped by category |
| `public/models/` | 3D models (machinery and other non-block objects), grouped by category |
| `public/images/` | Full-screen UI images such as the menu background (JPEG, about 150 KB, used by CSS as `/images/<name>.jpg`) |
| `src/` | Source root |
| `src/scripts/` | Game scripts |
| `src/shaders/` | GLSL shaders |
| `src/shaders/lib/` | Optional. Shared GLSL code used by more than one shader |
| `src/material/` | Shader materials: each joins a vertex and a fragment shader (plus its uniforms and render state) |
| `src/configs/` | Configurable game settings (JSON) |

## Adding files

### Textures

Path: `public/textures/<category-name>/<texture-name>.png`

Categories so far: `block/` (every block texture, whatever the material) and `character/` (skins).

#### Block textures

All block textures go in `public/textures/block/`, with no sub-folders for materials. They are pixel art at 16x16. A block texture's name in `src/scripts/blocks.js` is its path under `public/textures/` without `.png`, for example `block/grass-top`.

Faces:

| Block type | Files |
| --- | --- |
| Same texture on every face | `<block-name>.png` |
| Different texture per face | `<block-name>-top.png`, `<block-name>-side.png`, `<block-name>-bottom.png` |

Examples:
- `public/textures/block/stone.png` (one texture on all faces)
- `public/textures/block/grass-top.png`, `grass-side.png`, `grass-bottom.png` (a different texture on each face group)

`side` is used for all four side faces.

Blocks that are not plain cubes are marked in `src/scripts/blocks.js`: `plant: true` draws the texture on two crossing quads with no collision (short and tall grass), and `liquid: true` makes a block you can walk into that hides faces against its own kind (water). Water uses `water-still` for the top and bottom and `water-flow` for the sides.

### Generated environment blocks

`node dev/make-textures.mjs` regenerates the deterministic 16x16 pixel textures, including the roads and chest faces. `node dev/make-building-textures.mjs` creates configurable brick, stucco, concrete, timber, metal, roof, hospital-panel, school-brick, facility-sign, roll-up-door, and school-field textures from `dev/building-textures.json`. Buildings are generated as terrain blocks by `src/scripts/buildings.js`; residential, industrial, and civic lots use normal block meshing and collision. Houses and rowhouses use shaped stair blocks for their gable roofs. The school has a marked outdoor field, an indoor cafeteria, and an assembly hall. Site checks reject water across the full building footprint, and exterior porches and loading aprons are suppressed on water-edge columns. Hospital and school plans get covered entrances; schools also get a raised roof section, while factories and warehouses get loading bays and a small dry loading apron. Road blocks include sidewalks, lane dashes, junction markings, debris, and street furniture. Openable chests remain building props; cars are generated as GLB models and placed on road segments.

### Character skin

Path: `public/textures/character/<skin-name>.png`

Size is 64x32, the classic Minecraft skin layout. The left arm and leg reuse the right ones, mirrored. The skin in use is set by `skin` in `src/configs/player.json`, so a new skin only needs a new file and that one setting.

### Models

Path: `public/models/<category-name>/<model-name>.glb`

Example: `public/models/machinery/generator.glb`

Used for 3D objects such as machinery and vehicles. The car generator command is `node dev/generate-cars.mjs`; it reads `dev/car-models.json` and writes color variants plus a manifest into `public/models/vehicles/`. The game loads those variants and places them on dry road segments as chunks stream. Blocks are not models. They use the 16x16 textures above.

### Scripts

Path: `src/scripts/<script-name>.js`

Example: `src/scripts/player.js`

### Shaders

| Type | Path |
| --- | --- |
| Fragment shader | `src/shaders/<shader-name>Fragment.glsl` |
| Vertex shader | `src/shaders/<shader-name>Vertex.glsl` |
| Shared GLSL code (optional) | `src/shaders/lib/<shaderlib-name>.glsl` |

Examples: `src/shaders/waterFragment.glsl`, `src/shaders/waterVertex.glsl`, `src/shaders/lib/noise.glsl`

Shader names say what they draw, not a file format: `voxel*` for blocks, `entity*` for textured models (character, machinery, weapons, mobs), `prop*` for lit props (cars, chests), `sky*` for the sky dome. Include shared code with `#include ./lib/<name>.glsl;`.

#### Sun lens flare

The sky no longer draws its own sun disc or glow. The sun is a **screen-space lens flare** that moves with the camera: `src/scripts/sunflare.js` projects the sun's direction (`atmosphereUniforms.uSunDir`, shared with the sky) through the camera each frame, and draws a glow, a horizontal streak, a ring and a few ghost discs along the line through the middle of the screen (`src/shaders/flareVertex.glsl`, `flareFragment.glsl`, `src/material/flareMaterial.js`). It is one mesh of small quads, one draw call, additive blending, no textures and no render target. It fades out when the sun is behind the camera or past the edge of the screen, and when terrain is in the way (a few rays marched through the terrain ten times a second, smoothed so it fades instead of popping). Strength, parts and occlusion settings are in `src/configs/sunflare.json` (`"enabled": false` turns it off).

#### Atmosphere (sky and lighting)

The sky and the terrain lighting come from a port of p1's atmosphere. The heavy maths runs **once at load**, not per frame, and writes small lookup textures. Per pixel, the live shaders then only read those textures. This keeps the cost of the sky and the lighting to a few texture reads per pixel.

| Piece | Path |
| --- | --- |
| Baker: makes the lookup textures, sky view and sky probe once, then reads back the sun colour and the 6 ambient colours | `src/scripts/atmosphere.js` |
| Sky dome and the shared uniforms (`atmosphereUniforms`, `createSky`) | `src/scripts/sky.js` |
| Cloud weather map (copied from p1's noise code) | `src/scripts/cloudNoise.js` |
| Materials for the bake passes (transmittance, multi-scattering, sky view, sky probe, irradiance, sun) | `src/material/atmosphereMaterials.js` |
| Shared look used by the sky and the terrain: lighting, haze and colour grade | `src/shaders/lib/look.glsl` |
| p1's own scattering shaders, copied: transmittance, multi-scattering, sky view, irradiance, plus the sky probe and sun passes | `src/shaders/atmosphere/*.glsl` and `src/shaders/atmosphere/lib/*.glsl` |
| Settings: sun, atmosphere, bake sizes, clouds, smoke, haze, grade | `src/configs/atmosphere.json` |

The sky and the terrain materials spread the **same** `atmosphereUniforms` object from `sky.js`, by reference, never cloned, so they always agree. Add a new shared uniform there and every material gets it. p1's cloud raymarch, water and shadows are deliberately not included, for performance.

After changing shaders or configs, run `node dev/boot-check.mjs "<project root>"`: a build cannot see a missing config key or an unset uniform, and that mistake once stopped the game from starting.

### Materials

Path: `src/material/<shader-name>Material.js` (or `<shader-name>Materials.js` when it builds several variants)

A material is a `ShaderMaterial` that connects a vertex shader to a fragment shader. Scripts import it from here and do not create `ShaderMaterial`s themselves. Examples: `voxelMaterials.js` (opaque, cutout, plant and water terrain materials), `entityMaterial.js` (one material per character skin), `skyMaterial.js` (the sky dome), `atmosphereMaterials.js` (the load-time bake passes for the atmosphere lookup textures), `propMaterial.js` (cars and chests, lit by the same sun, sky light and haze as the terrain; it works on instanced meshes too). `entityMaterial.js` (characters and zombies) is lit and fogged the same way, so a zombie in the distance fades into the haze like the terrain does. `flareMaterial.js` (the sun's lens flare, additive, drawn last). Anything that is drawn in the world should use one of these lit materials, so it belongs to the scene and does not look pasted on. A plain `MeshBasicMaterial` ignores the lighting, so use it only for things that should glow or be flat (effects, tracers).

### Who owns what

- **Gameplay UI** (HUD, bag and chest panel, pause and start menus, cutscene, rescue screens, mobile and touch controls, how the game looks on small screens): the coordinator session. Other sessions ask for on-screen changes instead of adding DOM elements themselves.
- **Combat and zombies** (weapons, combat, zombies, audio, effects, character, player): the combat session.
- **Items, inventory data, survival rules, rendering, shaders and atmosphere**: the rendering session.
- **`src/material/`, this file, the save system, rescue and the opening cutscene**: the coordinator session.

Shared files (`main.js`, `controls.js`) get small additive hooks only, and the editor re-reads the file just before changing it.

### Working in parallel: a broken build

When `npx vite build` fails, exactly one session fixes it. The session whose change caused the break is the fixer, and if the cause is unclear the coordinator picks one. Everyone else leaves the broken files alone (no workarounds, no parallel fixes) and keeps working on their own files. The fixer reports when the build passes. Always build into a temp folder (`--outDir "$TEMP/<name>-check" --emptyOutDir`), never `dist/`.

### UI and window size

All UI must follow the window size. Do not use fixed pixel sizes for text, padding or panels.

- Size text, gaps and padding with `clamp(min, Nvmin, max)`. `vmin` is 1% of the smaller window side, so it shrinks on a phone in either orientation, and `clamp` keeps it readable on small screens and not huge on big ones.
- Size widths with `min(Npx, Mvw)` or `max-width: calc(100vw - 16px)`, never a bare pixel width.
- Full-screen overlays use `overflow-y: auto` with `justify-content: safe center`, so a short window scrolls instead of cutting off the top.
- Check every new screen at 1920x1080, 1280x720, 800x600, 390x844, 844x390, 320x568 and 568x320: nothing sticks out sideways, the top is visible, and the smallest text is at least about 12px. `node dev/ui-shots.mjs` takes screenshots at several sizes.

### Configs

Use `src/configs/` for any configurable game setting. Files must be JSON.

Example: `src/configs/player.json`. Group one thing's settings in one file (everything about the player lives in `player.json`) and not one file per aspect.

### City layout

The street grid has wide avenues (every second road, `roads.avenueWidth`) and narrower streets (`roads.width`); both are set in `src/configs/world.json`. Roads that meet a river cross it on a bridge (`bridgeBlock` in `terrain.js`). The centre of the city stands on a level plateau (`core` in `world.json`) with a dense downtown of towers around it, a mixed low-rise ring, and the districts beyond. Residential districts also get churches and squares on the lots in the middle of a road block.

Open-air lots (plaza, fuel station, market) have no walls and are built by `flatBlock` in `buildings.js`. Churches use `gableRoofBlock` with a steeple (`towerBlock`). Shops have an awning, apartments balcony ledges and the hospital a helipad.

Traffic: two lanes per road, one per direction, in a `28`-block grid (`CELL` in `structures.js`). Vehicle styles are sedan, hatchback, van, pickup and bus; `dev/car-models.json` lists the variants and `node dev/generate-cars.mjs` builds them.

