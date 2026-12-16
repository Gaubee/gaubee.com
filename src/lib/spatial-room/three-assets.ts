import {
  EquirectangularReflectionMapping,
  Group,
  LinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { PMREMGenerator, WebGPURenderer } from "three/webgpu";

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
  environment: Texture;
  environmentTarget: { texture: Texture; dispose(): void };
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

function repeatTexture(texture: Texture, anisotropy: number, srgb = false): Texture {
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

function tuneModel(
  root: Group,
  renderer: WebGPURenderer,
  castShadow: boolean,
  receiveShadow: boolean,
): void {
  const anisotropy = Math.min(8, renderer.getMaxAnisotropy());
  root.traverse((object) => {
    if (!(object as { isMesh?: boolean }).isMesh) return;
    const mesh = object as unknown as {
      castShadow: boolean;
      receiveShadow: boolean;
      frustumCulled: boolean;
      material: unknown;
    };
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = true;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!material || typeof material !== "object") continue;
      if ("envMapIntensity" in material) {
        (material as { envMapIntensity: number }).envMapIntensity = 1.0;
      }
      const standard = material as unknown as Record<string, unknown>;
      for (const key of ["map", "normalMap", "aoMap", "roughnessMap", "metalnessMap"]) {
        const value = standard[key];
        if (value && typeof value === "object" && "isTexture" in value) {
          const texture = value as Texture;
          texture.anisotropy = anisotropy;
          texture.needsUpdate = true;
        }
      }
    }
  });
}

export async function loadRoomAssets(
  renderer: WebGPURenderer,
  signal?: AbortSignal,
): Promise<RoomAssets> {
  abortIfNeeded(signal);
  const loader = new TextureLoader();
  const gltfLoader = new GLTFLoader();
  const anisotropy = Math.min(8, renderer.getMaxAnisotropy());

  const textureTask = (url: string, repeat?: "repeat" | "clamp", srgb = false): Promise<Texture> =>
    loader.loadAsync(url).then((texture) => {
      if (repeat === "repeat") repeatTexture(texture, anisotropy, srgb);
      else if (repeat === "clamp") texture.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
      return texture;
    });

  const modelTask = (key: ModelKey, options = { cast: true, receive: true }): Promise<Group> =>
    gltfLoader.loadAsync(MODEL_URLS[key]).then((gltf) => {
      const root = gltf.scene;
      tuneModel(root, renderer, options.cast, options.receive);
      return root;
    });

  const [
    background,
    deckDiff,
    deckNormal,
    deckArm,
    teakDiff,
    teakNormal,
    teakArm,
    rugDiff,
    rugNormal,
    rugArm,
    waterNormals,
    brandLogo,
    hdr,
    ...modelList
  ] = await Promise.all([
    textureTask("/reader-environment/hawaii_lava_beach_4k.avif", "clamp", true),
    textureTask("/reader3d/textures/deck_diff.avif", "repeat", true),
    textureTask("/reader3d/textures/deck_normal.avif", "repeat"),
    textureTask("/reader3d/textures/deck_arm.avif", "repeat"),
    textureTask("/reader3d/textures/teak_diff.avif", "repeat", true),
    textureTask("/reader3d/textures/teak_normal.avif", "repeat"),
    textureTask("/reader3d/textures/teak_arm.avif", "repeat"),
    textureTask("/reader3d/textures/rug_diff.avif", "repeat", true),
    textureTask("/reader3d/textures/rug_normal.avif", "repeat"),
    textureTask("/reader3d/textures/rug_arm.avif", "repeat"),
    textureTask("/reader3d/textures/waternormals.avif", "repeat"),
    textureTask("/logo.png", "clamp", true),
    new HDRLoader().loadAsync("/reader-environment/hawaii_lava_beach_1k.hdr"),
    modelTask("loungeChair"),
    modelTask("armChair"),
    modelTask("cabinet", { cast: true, receive: true }),
    modelTask("shelves"),
    modelTask("sideTable"),
    modelTask("plant", { cast: true, receive: true }),
    modelTask("fern", { cast: false, receive: true }),
    modelTask("seagull", { cast: false, receive: false }),
    modelTask("albatross", { cast: false, receive: false }),
    modelTask("windChime", { cast: false, receive: false }),
  ]);
  abortIfNeeded(signal);

  background.anisotropy = anisotropy;
  background.generateMipmaps = false;
  background.minFilter = LinearFilter;
  background.magFilter = LinearFilter;
  background.needsUpdate = true;
  waterNormals.wrapS = RepeatWrapping;
  waterNormals.wrapT = RepeatWrapping;
  waterNormals.colorSpace = NoColorSpace;
  waterNormals.anisotropy = anisotropy;
  waterNormals.needsUpdate = true;
  hdr.mapping = EquirectangularReflectionMapping;

  const pmrem = new PMREMGenerator(renderer);
  await pmrem.compileEquirectangularShader();
  const environmentTarget = pmrem.fromEquirectangular(hdr);
  const environment = environmentTarget.texture;
  pmrem.dispose();
  hdr.dispose();

  const modelKeys: ModelKey[] = [
    "loungeChair",
    "armChair",
    "cabinet",
    "shelves",
    "sideTable",
    "plant",
    "fern",
    "seagull",
    "albatross",
    "windChime",
  ];
  const models = Object.fromEntries(
    modelKeys.map((key, index) => [key, modelList[index] as Group]),
  ) as Record<ModelKey, Group>;

  return {
    background,
    environment,
    environmentTarget,
    deckDiff,
    deckNormal,
    deckArm,
    teakDiff,
    teakNormal,
    teakArm,
    rugDiff,
    rugNormal,
    rugArm,
    waterNormals,
    brandLogo,
    models,
    dispose() {
      for (const texture of [
        background,
        deckDiff,
        deckNormal,
        deckArm,
        teakDiff,
        teakNormal,
        teakArm,
        rugDiff,
        rugNormal,
        rugArm,
        waterNormals,
        brandLogo,
      ]) {
        texture.dispose();
      }
      environmentTarget.dispose();
      for (const model of Object.values(models)) {
        const disposedMaterials = new Set<unknown>();
        model.traverse((object) => {
          if (!(object as { isMesh?: boolean }).isMesh) return;
          const mesh = object as unknown as {
            geometry: { dispose(): void };
            material: unknown;
          };
          mesh.geometry.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const material of materials) {
            if (!material || disposedMaterials.has(material)) continue;
            disposedMaterials.add(material);
            const record = material as unknown as Record<string, unknown>;
            for (const key of ["map", "normalMap", "aoMap", "roughnessMap", "metalnessMap"]) {
              const texture = record[key];
              if (texture && typeof texture === "object" && "dispose" in texture) {
                (texture as Texture).dispose();
              }
            }
            if ("dispose" in material) (material as { dispose(): void }).dispose();
          }
        });
      }
    },
  };
}
