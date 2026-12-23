/**
 * Villa Nova（Lotlight Studio，Asset licence 1.0）运行时接入：
 * - 材质定义在 mount 前读取并注入 scene.materials（与 GLB 原材质顺序一致），
 *   由 meshlet runtime `useSceneMaterials: true` 按材质索引直接复用（贴图异步加载，不阻塞首帧）；
 * - g4pack（CLOD DAG / meshlet）按 core / annex 分包加载：core 首屏必需，annex 延迟加载；
 * - 透明对象（玻璃/纱帘/泳池水）烘焙到世界坐标，作为主渲染器的普通 BLEND 网格绘制。
 */
import { loadSceneSnapshot } from "@gelatin/engine/bake";
import { attachMeshletRuntime } from "@gelatin/engine/meshlet";
import type { ViewerHandle } from "@gelatin/engine/viewer";

import { BufferAttribute, BufferGeometry, Float32BufferAttribute } from "./gelatin-geometry";
import { Group, Mesh } from "./gelatin-scene";

export const VILLA_BASE_URL = "/reader3d/villa/";
const CORE_PACKS = ["core-solid", "core-double"] as const;
const ANNEX_PACKS = ["annex-solid", "annex-double"] as const;
type PackName = (typeof CORE_PACKS)[number] | (typeof ANNEX_PACKS)[number];

interface VillaMaterialsJson {
  order?: string[];
  materialOrder: string[];
  materials: Record<string, Record<string, unknown>>;
}

interface VillaTransparentObject {
  name: string;
  material: string;
  pack: "core" | "annex";
  vertexCount: number;
  indexCount: number;
  positionsOffset: number;
  normalsOffset: number;
  uvsOffset: number;
  indicesOffset: number;
}

interface VillaTransparentJson {
  objects: VillaTransparentObject[];
}

export interface VillaSceneMaterials {
  /** 与 g4pack manifest.materials 下标一一对应（GLB 原材质顺序）的引擎材质定义。 */
  ordered: Record<string, unknown>[];
  /** 透明对象可用的材质定义（按 key）。 */
  byKey: Record<string, Record<string, unknown>>;
}

let villaMaterialCounter = 0;

/** 透明对象材质包装：直接输出引擎材质输入（BLEND 网格，贴图使用绝对 URL 异步加载）。 */
class VillaTransparentMaterial {
  readonly _rid = ++villaMaterialCounter;
  readonly isNativeMaterial = false as const;
  private readonly input: Record<string, unknown>;
  constructor(definition: Record<string, unknown>, baseUrl: string) {
    const out: Record<string, unknown> = {
      id: `villa-transparent:${String(definition.id ?? definition.name ?? "material")}`,
      color: Array.isArray(definition.color) ? [...(definition.color as number[])] : [1, 1, 1],
      roughness: typeof definition.roughness === "number" ? definition.roughness : 0.5,
      metallic: typeof definition.metallic === "number" ? definition.metallic : 0,
      doubleSided: definition.doubleSided === true,
      opacity: typeof definition.opacity === "number" ? definition.opacity : 1,
      alphaMode: "BLEND",
      depthWrite: false,
    };
    for (const key of [
      "baseColorTexture",
      "normalTexture",
      "metallicRoughnessTexture",
      "emissiveTexture",
    ]) {
      const value = definition[key];
      if (typeof value === "string") out[key] = resolveVillaUrl(value, baseUrl);
    }
    if (typeof definition.normalStrength === "number") {
      out.normalStrength = definition.normalStrength;
    }
    if (Array.isArray(definition.emissive)) {
      out.emissive = [...(definition.emissive as number[])];
      out.emissiveIntensity =
        typeof definition.emissiveIntensity === "number" ? definition.emissiveIntensity : 1;
    }
    this.input = out;
  }
  get id(): string {
    return String(this.input.id);
  }
  toGelatin(): Record<string, unknown> {
    return this.input;
  }
  textureSlots(): Array<{ slot: string; texture: unknown }> {
    return [];
  }
  dispose(): void {}
}

export function resolveVillaUrl(url: string, baseUrl: string = VILLA_BASE_URL): string {
  if (/^(?:https?:)?\//.test(url)) return url;
  return `${baseUrl}${url.replace(/^\.?\//, "")}`;
}

function resolveMaterialDefinition(
  definition: Record<string, unknown>,
  baseUrl: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...definition };
  for (const slot of [
    "baseColorTexture",
    "normalTexture",
    "metallicRoughnessTexture",
    "emissiveTexture",
  ]) {
    const value = out[slot];
    if (typeof value === "string") out[slot] = resolveVillaUrl(value, baseUrl);
  }
  return out;
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Villa asset ${url} HTTP ${response.status}`);
  return (await response.json()) as T;
}

async function fetchArrayBuffer(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Villa asset ${url} HTTP ${response.status}`);
  return response.arrayBuffer();
}

/**
 * mount 前读取材质定义：把 53 个 GLB 顺序的材质填进 scene.materials（下标与 g4pack 一致）。
 * 未被任何 pack 使用的槽位给纯色定义，避免生成多余贴图层。
 */
export async function loadVillaSceneMaterials(
  baseUrl: string = VILLA_BASE_URL,
  signal?: AbortSignal,
): Promise<VillaSceneMaterials> {
  const json = await fetchJson<VillaMaterialsJson>(`${baseUrl}materials.json`, signal);
  const used = new Set(json.order ?? []);
  const ordered = json.materialOrder.map((key, index) => {
    if (used.has(key)) {
      const definition = json.materials[key] ?? {};
      return {
        ...resolveMaterialDefinition(definition, baseUrl),
        id: `villa:${key}`,
        name: key,
      };
    }
    return {
      id: `villa-unused:${index}:${key}`,
      name: key,
      color: [0.01, 0.01, 0.01],
      roughness: 1,
      metallic: 0,
    };
  });
  return { ordered, byKey: json.materials };
}

/** 把透明对象从烘焙 buffer 构建成普通网格（世界坐标、单位矩阵）。 */
function buildTransparentMeshes(
  group: Group,
  source: VillaTransparentJson,
  bin: ArrayBuffer,
  byKey: Record<string, Record<string, unknown>>,
  baseUrl: string,
  pack: "core" | "annex",
): number {
  let added = 0;
  for (const object of source.objects) {
    if (object.pack !== pack) continue;
    const definition = byKey[object.material] ?? {
      id: object.material,
      name: object.material,
      color: [1, 1, 1],
      opacity: 0.3,
      roughness: 0.1,
      doubleSided: true,
    };
    const material = new VillaTransparentMaterial(definition, baseUrl) as unknown as never;
    const geometry = new BufferGeometry();
    geometry.gelatinNative = true;
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute(
        new Float32Array(bin, object.positionsOffset, object.vertexCount * 3).slice(),
        3,
      ),
    );
    geometry.setAttribute(
      "normal",
      new Float32BufferAttribute(
        new Float32Array(bin, object.normalsOffset, object.vertexCount * 3).slice(),
        3,
      ),
    );
    geometry.setAttribute(
      "uv",
      new Float32BufferAttribute(
        new Float32Array(bin, object.uvsOffset, object.vertexCount * 2).slice(),
        2,
      ),
    );
    geometry.setIndex(
      new BufferAttribute(new Uint32Array(bin, object.indicesOffset, object.indexCount).slice(), 1),
    );
    geometry.computeBoundingSphere();
    const mesh = new Mesh(geometry, material);
    mesh.name = `villa-transparent:${object.name}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    group.add(mesh);
    added += 1;
  }
  return added;
}

export interface VillaRuntimeStats {
  visibleClusters: number;
  visibleTriangles: number;
  cullPercent: number;
  culledFrustum?: number;
  culledCone?: number;
  culledLod?: number;
  culledOcclusion?: number;
  perLodVisible?: number[];
  overflow?: number;
  droppedTiles?: number;
  statsScope?: string;
}

export interface VillaDiagnostics {
  coreLoaded: boolean;
  annexLoaded: boolean;
  packs: Array<{
    name: PackName;
    attached: boolean;
    renderPath: string;
    useBvhTraversal: boolean;
    twoPassHiZ: boolean;
    instanceCount: number;
    totalClusters: number;
    virtualTriangles: number;
    stats: VillaRuntimeStats | null;
    errors: unknown[];
  }>;
  visibleTriangles: number;
  virtualTriangles: number;
  cullPercent: number;
}

export interface VillaSceneHandle {
  readonly root: Group;
  /** 加载 core 包（g4pack fetch + parse + attach）、建透明网格；不等待贴图。 */
  attachCore(): Promise<void>;
  /** 延迟加载 annex 包和 annex 透明对象（幂等）。 */
  loadAnnex(): Promise<void>;
  /** 重放一次 CLOD cull compute 并读回可见三角/裁剪统计（有 GPU 读回开销，仅诊断/验收时用）。 */
  readDiagnostics(): Promise<VillaDiagnostics>;
  readonly loaded: { core: boolean; annex: boolean };
  dispose(): void;
}

export function createVillaScene(options: {
  viewer: ViewerHandle;
  materials: VillaSceneMaterials;
  baseUrl?: string;
  signal?: AbortSignal;
}): VillaSceneHandle {
  const { viewer, materials, signal } = options;
  const baseUrl = options.baseUrl ?? VILLA_BASE_URL;
  const root = new Group();
  root.name = "villa-nova";
  const transparentRoot = new Group();
  transparentRoot.name = "villa-nova-transparent";
  root.add(transparentRoot);

  const packs: Array<{ name: PackName; runtime: ReturnType<typeof attachMeshletRuntime> | null }> =
    [];
  let transparentJson: VillaTransparentJson | null = null;
  let transparentBin: ArrayBuffer | null = null;
  let coreLoaded = false;
  let annexLoaded = false;
  let disposed = false;
  let annexPromise: Promise<void> | null = null;
  const statsByPack = new Map<PackName, VillaRuntimeStats | null>();

  const attachPack = async (name: PackName): Promise<void> => {
    if (disposed || signal?.aborted) return;
    const buffer = await fetchArrayBuffer(`${baseUrl}${name}.g4pack`, signal);
    if (disposed || signal?.aborted) return;
    const snapshot = (await loadSceneSnapshot(buffer)) as unknown as {
      clodAssets: Array<{ meshIndex?: number }>;
      manifest: {
        objects: Array<{
          name: string;
          meshIndex: number;
          materialIndex: number;
          pos: number[];
          rot: number[];
          scale: number[];
        }>;
      };
    };
    if (disposed || signal?.aborted) return;
    const assetByMesh = new Map<number, number>();
    snapshot.clodAssets.forEach((asset, index) => {
      if (typeof asset.meshIndex === "number") assetByMesh.set(asset.meshIndex, index);
    });
    const instances = snapshot.manifest.objects.map((object) => ({
      id: object.name,
      assetIndex: assetByMesh.get(object.meshIndex) ?? 0,
      pos: object.pos,
      rot: object.rot,
      scale: object.scale,
      materialIndex: object.materialIndex,
    }));
    let runtime: ReturnType<typeof attachMeshletRuntime> | null = null;
    try {
      runtime = attachMeshletRuntime(viewer, {
        id: `villa_${name}`,
        assets: snapshot.clodAssets,
        instances,
        useSceneMaterials: true,
        errorThresholdPx: 1.5,
        castShadow: true,
        occlusionCulling: true,
        enableConeCull: true,
        enableLodCut: true,
        enableFrustumCull: true,
        enableStats: false,
      } as never);
    } catch (error) {
      console.warn(`[spatial-room] villa ${name} meshlet runtime failed`, error);
    }
    packs.push({ name, runtime });
  };

  const loadPackGroup = async (names: readonly PackName[]): Promise<void> => {
    await Promise.all(names.map((name) => attachPack(name)));
  };

  const attachCore = async (): Promise<void> => {
    if (coreLoaded || disposed) return;
    try {
      const [transparent, bin] = await Promise.all([
        fetchJson<VillaTransparentJson>(`${baseUrl}transparent.json`, signal),
        fetchArrayBuffer(`${baseUrl}transparent.bin`, signal),
      ]);
      if (disposed || signal?.aborted) return;
      transparentJson = transparent;
      transparentBin = bin;
      buildTransparentMeshes(transparentRoot, transparent, bin, materials.byKey, baseUrl, "core");
      await loadPackGroup(CORE_PACKS);
      if (disposed || signal?.aborted) return;
      coreLoaded = true;
    } catch (error) {
      if (!signal?.aborted) console.warn("[spatial-room] villa core load failed", error);
      throw error;
    }
  };

  const loadAnnex = (): Promise<void> => {
    if (annexPromise) return annexPromise;
    annexPromise = (async () => {
      if (disposed || signal?.aborted || !coreLoaded) return;
      await loadPackGroup(ANNEX_PACKS);
      if (disposed || signal?.aborted || !transparentJson || !transparentBin) return;
      buildTransparentMeshes(
        transparentRoot,
        transparentJson,
        transparentBin,
        materials.byKey,
        baseUrl,
        "annex",
      );
      annexLoaded = true;
    })().catch((error) => {
      if (!signal?.aborted) console.warn("[spatial-room] villa annex load failed", error);
    });
    return annexPromise;
  };

  const readDiagnostics = async (): Promise<VillaDiagnostics> => {
    const packRows: VillaDiagnostics["packs"] = [];
    let visibleTriangles = 0;
    let totalVirtual = 0;
    for (const pack of packs) {
      let stats = statsByPack.get(pack.name) ?? null;
      if (!stats && pack.runtime && !disposed) {
        try {
          stats = (await pack.runtime.readStats()) as unknown as VillaRuntimeStats;
          statsByPack.set(pack.name, stats);
        } catch {
          stats = null;
        }
      }
      const state = pack.runtime?.getState?.() as
        | {
            renderPath?: string;
            useBvhTraversal?: boolean;
            twoPassHiZ?: boolean;
            instanceCount?: number;
            totalClusters?: number;
            virtualTriangles?: number;
          }
        | undefined;
      const packVirtual = state?.virtualTriangles ?? 0;
      totalVirtual += packVirtual;
      if (stats) visibleTriangles += stats.visibleTriangles;
      packRows.push({
        name: pack.name,
        attached: Boolean(pack.runtime?.supported),
        renderPath: state?.renderPath ?? "unattached",
        useBvhTraversal: Boolean(state?.useBvhTraversal),
        twoPassHiZ: Boolean(state?.twoPassHiZ),
        instanceCount: state?.instanceCount ?? 0,
        totalClusters: state?.totalClusters ?? 0,
        virtualTriangles: packVirtual,
        stats,
        errors: (pack.runtime?.getLoadErrors?.() as unknown[]) ?? [],
      });
    }
    const cullPercent =
      totalVirtual > 0
        ? Math.round(((totalVirtual - visibleTriangles) / totalVirtual) * 10000) / 100
        : 0;
    return {
      coreLoaded,
      annexLoaded,
      packs: packRows,
      visibleTriangles,
      virtualTriangles: totalVirtual,
      cullPercent,
    };
  };

  return {
    root,
    attachCore,
    loadAnnex,
    readDiagnostics,
    get loaded() {
      return { core: coreLoaded, annex: annexLoaded };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const pack of packs) {
        try {
          pack.runtime?.dispose();
        } catch {
          // ignore
        }
      }
      packs.length = 0;
      statsByPack.clear();
      for (const child of [...transparentRoot.children]) {
        const mesh = child as Mesh;
        mesh.geometry?.dispose?.();
        (mesh.material as { dispose?: () => void })?.dispose?.();
        transparentRoot.remove(child);
      }
      root.removeFromParent();
    },
  };
}
