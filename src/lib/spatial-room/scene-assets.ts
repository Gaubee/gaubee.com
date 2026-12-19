/** Native Gelatin room assets (textures via browser image decode, models via @gelatin/engine/gltf). */
import type { Texture } from "./gelatin-materials";
import { loadModelGroup } from "./gelatin-renderer";
import type { Group } from "./gelatin-scene";

export type ModelKey =
  | "loungeChair"
  | "armChair"
  | "cabinet"
  | "shelves"
  | "sideTable"
  | "plant"
  | "fern"
  | "seagull"
  | "albatross"
  | "windChime";

export interface RoomAssets {
  background: Texture;
  deckDiff: Texture;
  deckNormal: Texture;
  deckArm: Texture;
  teakDiff: Texture;
  teakNormal: Texture;
  teakArm: Texture;
  rugDiff: Texture;
  rugNormal: Texture;
  rugArm: Texture;
  waterNormals: Texture;
  brandLogo: Texture;
  models: Record<ModelKey, Group>;
  dispose(): void;
}

const MODEL_URLS: Record<ModelKey, string> = {
  loungeChair: "/reader3d/models/mid_century_lounge_chair/mid_century_lounge_chair.gltf",
  armChair: "/reader3d/models/modern_arm_chair_01/modern_arm_chair_01.gltf",
  cabinet: "/reader3d/models/modern_wooden_cabinet/modern_wooden_cabinet.gltf",
  shelves: "/reader3d/models/wooden_display_shelves_01/wooden_display_shelves_01.gltf",
  sideTable: "/reader3d/models/side_table_01/side_table_01.gltf",
  plant: "/reader3d/models/potted_plant_02/potted_plant_02.gltf",
  fern: "/reader3d/models/fern_02/fern_02.gltf",
  seagull: "/reader3d/models/mint_seagull/mint_seagull.glb",
  albatross: "/reader3d/models/mint_albatross/mint_albatross.glb",
  windChime: "/reader3d/models/mint_wind_chimes/mint_wind_chimes.glb",
};

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Room asset load aborted", "AbortError");
}

async function loadImageTexture(url: string): Promise<Texture> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Room texture failed: ${url}`));
    img.src = url;
  });
  const { Texture } = await import("./gelatin-materials");
  const texture = new Texture(image);
  texture.sourceUrl = url;
  return texture;
}

export async function loadRoomAssets(
  _renderer?: unknown,
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<RoomAssets> {
  abortIfNeeded(signal);
  const textureUrls = {
    background: "/reader-environment/hawaii_lava_beach_4k.avif",
    deckDiff: "/reader3d/textures/deck_diff.avif",
    deckNormal: "/reader3d/textures/deck_normal.avif",
    deckArm: "/reader3d/textures/deck_arm.avif",
    teakDiff: "/reader3d/textures/teak_diff.avif",
    teakNormal: "/reader3d/textures/teak_normal.avif",
    teakArm: "/reader3d/textures/teak_arm.avif",
    rugDiff: "/reader3d/textures/rug_diff.avif",
    rugNormal: "/reader3d/textures/rug_normal.avif",
    rugArm: "/reader3d/textures/rug_arm.avif",
    waterNormals: "/reader3d/textures/waternormals.avif",
    brandLogo: "/logo.png",
  } as const;
  const textureEntries = Object.entries(textureUrls) as Array<[keyof typeof textureUrls, string]>;
  const modelEntries = Object.entries(MODEL_URLS) as Array<[ModelKey, string]>;
  const total = textureEntries.length + modelEntries.length;
  let done = 0;
  const tick = (): void => {
    done += 1;
    onProgress?.(done, total);
  };
  onProgress?.(0, total);
  const [loadedTextures, loadedModels] = await Promise.all([
    Promise.all(
      textureEntries.map(async ([key, url]) => {
        const loaded = await loadImageTexture(url);
        tick();
        return [key, loaded] as const;
      }),
    ),
    Promise.all(
      modelEntries.map(async ([key, url]) => {
        const loaded = await loadModelGroup(url);
        tick();
        return [key, loaded] as const;
      }),
    ),
  ]);
  abortIfNeeded(signal);
  const textures = Object.fromEntries(loadedTextures) as Record<keyof typeof textureUrls, Texture>;
  const models = Object.fromEntries(loadedModels) as Record<ModelKey, Group>;
  return {
    ...textures,
    models,
    dispose() {
      for (const texture of Object.values(textures)) texture.dispose();
    },
  };
}
