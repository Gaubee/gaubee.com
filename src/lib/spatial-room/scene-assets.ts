/** Native Gelatin room assets (brand logo via browser image decode, models via @gelatin/engine/gltf). */
import type { Texture } from "./gelatin-materials";
import { loadModelGroup } from "./gelatin-renderer";
import type { Group } from "./gelatin-scene";

/** 交互家具模型：书架、阅读躺椅、边桌、书桌椅与风铃（房屋壳体与其它家具改由 Villa Nova 烘焙）。 */
export type ModelKey = "loungeChair" | "armChair" | "shelves" | "sideTable" | "windChime";

export interface RoomAssets {
  brandLogo: Texture;
  models: Record<ModelKey, Group>;
  dispose(): void;
}

const MODEL_URLS: Record<ModelKey, string> = {
  loungeChair: "/reader3d/models/mid_century_lounge_chair/mid_century_lounge_chair.gltf",
  armChair: "/reader3d/models/modern_arm_chair_01/modern_arm_chair_01.gltf",
  shelves: "/reader3d/models/wooden_display_shelves_01/wooden_display_shelves_01.gltf",
  sideTable: "/reader3d/models/side_table_01/side_table_01.gltf",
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
  const textureEntries: Array<["brandLogo", string]> = [["brandLogo", "/logo.png"]];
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
  const textures = Object.fromEntries(loadedTextures) as Record<"brandLogo", Texture>;
  const models = Object.fromEntries(loadedModels) as Record<ModelKey, Group>;
  return {
    ...textures,
    models,
    dispose() {
      for (const texture of Object.values(textures)) texture.dispose();
    },
  };
}
