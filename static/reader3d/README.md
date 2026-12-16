# Reader 3D assets

All external models and PBR textures are CC0 from [Poly Haven](https://polyhaven.com/). Textures were converted to AVIF for reduced transfer size; the lounge chair, arm chair, potted plant, side table and fern use 2K AVIF maps, while the remaining pieces use 1K AVIF maps. Original CC0 metadata is preserved.

## Models (`models/`)

- `mid_century_lounge_chair` — https://polyhaven.com/a/mid_century_lounge_chair
- `modern_arm_chair_01` — https://polyhaven.com/a/modern_arm_chair_01
- `modern_wooden_cabinet` — https://polyhaven.com/a/modern_wooden_cabinet
- `wooden_display_shelves_01` — https://polyhaven.com/a/wooden_display_shelves_01
- `side_table_01` — https://polyhaven.com/a/side_table_01
- `potted_plant_02` — https://polyhaven.com/a/potted_plant_02
- `fern_02` — https://polyhaven.com/a/fern_02

## PBR textures (`textures/`)

- `wood_floor_deck` 2K (deck_diff / deck_normal / deck_arm) — https://polyhaven.com/a/wood_floor_deck
- `teak_veneer` 1K (teak_diff / teak_normal / teak_arm) — https://polyhaven.com/a/teak_veneer
- `hessian_230` 1K (rug_diff / rug_normal / rug_arm) — https://polyhaven.com/a/hessian_230
- `waternormals.avif` — Three.js examples water normal map (MIT project asset) — https://github.com/mrdoob/three.js/blob/dev/examples/textures/waternormals.jpg

## Procedural additions (2026-12-17)

No additional external assets are downloaded for these; all geometry/materials are generated in code:

- Procedural basalt bird islands (Mokulua-style twin sea stacks + distant stack), vertex-colored rock/vegetation/guano with a generated rock texture, foam rings and instanced scrub (`three-wildlife.ts`).
- Fallback procedural seabird flocks (only used when GLB models are absent; production uses Mint CC0 albatross/seagull GLBs below).
- Deck fishing gear (rod rack, two rods, tackle box, bucket, landing net), animated active rod/line/bobber/ripples/fish (`three-fishing.ts`).
- Wind-chime physics/audio (procedural visuals only used as fallback; production renders the Mint CC0 GLB below) with physically simulated clapper/tube collisions and synthesized Web Audio metal-bar tones (`three-chimes.ts`, `wind-chime-physics.ts`, `wind-chime-audio.ts`).

## Realistic bird & wind-chime models (2026-12-17)

Downloaded from Mint's free CC0 3D model library (CC0 1.0, no attribution required):

- `models/mint_seagull/mint_seagull.glb` — https://mint.gg/free-3d-models/seagull (18,824 tris, PBR diffuse/ORM/normal)
- `models/mint_albatross/mint_albatross.glb` — https://mint.gg/free-3d-models/wandering-albatross (18,642 tris, PBR diffuse/ORM/normal)
- `models/mint_wind_chimes/mint_wind_chimes.glb` — https://mint.gg/free-3d-models/wind-chimes (19,052 tris, PBR diffuse/ORM/normal)

The 3D room uses these as instanced perched/flock albatross & seagull visuals and as the hanging wind-chime visual, while collision sound remains driven by the physical clapper/tube simulation.
