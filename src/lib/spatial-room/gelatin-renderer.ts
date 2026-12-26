/** Native Gelatin/WebGPU renderer + scene sync for the spatial room (replaces Three.js). */
import { loadGLB, loadGLTF } from "@gelatin/engine/gltf";
import { mountViewer } from "@gelatin/engine/viewer";
import type { ViewerHandle } from "@gelatin/engine/viewer";

import { BufferAttribute, BufferGeometry, Float32BufferAttribute } from "./gelatin-geometry";
import { GltfModelMaterial, Texture, textureVersionSource } from "./gelatin-materials";
import { Color, Euler, Matrix4, Quaternion, Vector3 } from "./gelatin-math";
import {
  DirectionalLight,
  InstancedMesh,
  Line,
  LineSegments,
  Mesh,
  PointLight,
  Scene,
  type AnyMaterial,
  type Object3D,
  type PerspectiveCamera,
} from "./gelatin-scene";
import { ROOM_RENDER_QUALITY, coastEnvironment } from "./render-quality";

interface ScanEntry {
  id: string;
  object: Mesh | Line;
  instanceIndex: number | null;
  worldMatrix: Float32Array;
  visible: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
}

interface ActiveEntry {
  id: string;
  object: Mesh | Line;
  material: AnyMaterial | null;
  geometry: BufferGeometry | null;
  instanceIndex: number | null;
  matrix: Float32Array;
  visible: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  added: boolean;
  geometrySignature: string;
  meshData: GelatinMeshData | null;
  lineVisible: boolean;
}

interface GelatinMeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  attributes: Float32Array;
  indices: Uint32Array;
  bounds: { min: [number, number, number]; max: [number, number, number] };
  vertexCount: number;
  indexCount: number;
  colors?: Float32Array;
}

interface MaterialState {
  input: Record<string, unknown>;
  signature: string;
  textureVersions: Map<string, string>;
}

const UP = new Vector3(0, 1, 0);

export interface OceanMountOptions {
  waterLevel: number;
  heightAt: (x: number, z: number) => number;
  ifft?: Record<string, unknown>;
  shoreExtent?: number;
  shoreResolution?: number;
  shoreCenter?: [number, number];
}

export interface RoomRendererMountOptions {
  ocean?: OceanMountOptions;
  /** 额外全局材质（声明在引擎 scene.materials 中，供 meshlet 运行时的 useSceneMaterials 按 index 引用）。 */
  materials?: Record<string, unknown>[];
  /** 注册额外自定义渲染通道（鱼群/海鸥），在管线预热前调用。 */
  attachPasses?: (viewer: ViewerHandle) => void;
  onContextLost?: () => void;
  signal?: AbortSignal;
}

interface SceneSun {
  dir: [number, number, number];
  color: [number, number, number];
  intensity: number;
}

const BASE_AMBIENT = 0.85;
const DEFAULT_SUN_DIR: [number, number, number] = [-0.343, 0.597, 0.727];

export class RoomRenderer {
  private viewer: ViewerHandle | null = null;
  private mounted = false;
  private disposed = false;
  private canvas: HTMLCanvasElement | null = null;
  private wrapperScene: Scene | null = null;
  private wrapperCamera: PerspectiveCamera | null = null;
  private active = new Map<string, ActiveEntry>();
  private materials = new Map<AnyMaterial, MaterialState>();
  private lightsSignature = "";
  private cameraSignature = "";
  private environmentSignature = "";
  private lastWarnings = new Set<string>();
  private oceanReady = false;
  private waterLevel = -0.62;

  toneMapping = 0;
  toneMappingExposure = 1;
  outputColorSpace = "srgb";
  readonly shadowMap = { enabled: true, type: 2, needsUpdate: false };
  private dpr = 1;
  private cssWidth = 1;
  private cssHeight = 1;

  getMaxAnisotropy(): number {
    return typeof ROOM_RENDER_QUALITY.anisotropy === "number" ? ROOM_RENDER_QUALITY.anisotropy : 8;
  }

  get backendWebGpu(): boolean {
    return this.viewer?.backend === "webgpu";
  }

  /** 底层 viewer 句柄：供 meshlet runtime 等后挂载子系统使用（dispose 后为 null）。 */
  getViewer(): ViewerHandle | null {
    return this.viewer;
  }

  get oceanBackend(): string {
    return this.oceanReady ? "webgpu-iffth-shore" : "none";
  }

  /** 运行时真实抗锯齿档：读取 viewer 的 MSAA 采样数（4× → "msaa"，1× → "off"）。 */
  get antialias(): "msaa" | "off" {
    const viewer = this.viewer as unknown as { getMsaaCount?: () => number } | null;
    return (viewer?.getMsaaCount?.() ?? 1) >= 2 ? "msaa" : "off";
  }

  get msaaCount(): number {
    const viewer = this.viewer as unknown as { getMsaaCount?: () => number } | null;
    return viewer?.getMsaaCount?.() ?? 1;
  }

  setPixelRatio(ratio: number): void {
    this.dpr = Math.max(0.5, ratio);
    this.applySize();
  }

  setSize(width: number, height: number, _updateStyle?: boolean): void {
    this.cssWidth = Math.max(1, width);
    this.cssHeight = Math.max(1, height);
    this.applySize();
  }

  private applySize(): void {
    if (!this.viewer || !this.canvas) return;
    const w = Math.max(1, Math.round(this.cssWidth * this.dpr));
    const h = Math.max(1, Math.round(this.cssHeight * this.dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    const renderer = this.viewer.renderer as unknown as {
      resize?: (w: number, h: number, dpr?: number) => void;
    };
    renderer.resize?.(w, h, this.dpr);
  }

  async mount(
    canvas: HTMLCanvasElement,
    scene: Scene,
    camera: PerspectiveCamera,
    options: RoomRendererMountOptions = {},
  ): Promise<void> {
    this.canvas = canvas;
    this.wrapperScene = scene;
    this.wrapperCamera = camera;
    this.waterLevel = options.ocean?.waterLevel ?? -0.62;
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const scan = this.scanScene(scene);
    const source = this.buildInitialScene(scene, scan, camera, options);
    const width = canvas.clientWidth || 1440;
    const height = canvas.clientHeight || 900;
    this.cssWidth = width;
    this.cssHeight = height;

    const viewer: ViewerHandle = await mountViewer(
      canvas,
      source as never,
      {
        ...ROOM_RENDER_QUALITY,
        environment: source.environment as never,
        camera: {
          eye: camera.position.toArray(),
          target: camera.position
            .clone()
            .add(new Vector3(0, 0, -1))
            .toArray(),
          fovDeg: camera.fov,
          near: camera.near,
          far: camera.far,
        },
        signal: options.signal,
        onDeviceLost: () => {
          options.onContextLost?.();
        },
        ariaLabel: "海景书房 WebGPU",
      } as never,
    );
    this.viewer = viewer;
    (viewer as unknown as { setAutoRender?: (enabled: boolean) => void }).setAutoRender?.(false);
    // 渲染分辨率与设备 DPR 精确对齐：mount 后按真实 canvas 像素重设一次，
    // 避免与 viewer 内部 DPR 追踪出现 1.75/2 的错位。
    this.applySize();
    this.environmentSignature = this.environmentSignatureFor(scene);
    this.mounted = true;
    if (options.ocean) {
      try {
        const ocean = options.ocean;
        await viewer.setOceanIfft({
          size: 256,
          cascades: 3,
          windSpeed: 11.5,
          windDir: [0.85, 0.52],
          choppiness: 1.5,
          swellStrength: 0.62,
          foamThreshold: 0.46,
          foamDecay: 0.9,
          foamScale: 1.15,
          shoreFoamBand: 3.4,
          shoreWaveAmp: 0.55,
          shoreWetness: 1.2,
          speed: 1,
          absorption: [0.255, 0.082, 0.051],
          scatterColor: [0.003, 0.037, 0.059],
          foamTint: [0.82, 0.89, 0.92],
          sssStrength: 1.15,
          glintStrength: 0.85,
          causticStrength: 1.35,
          ...ocean.ifft,
          waterLevel: ocean.waterLevel,
        } as never);
        await viewer.bakeShoreBathymetry(ocean.heightAt, {
          extent: ocean.shoreExtent ?? 460,
          resolution: ocean.shoreResolution ?? 256,
          waterLevel: ocean.waterLevel,
          center: ocean.shoreCenter ?? [0, 42],
        } as never);
        this.oceanReady = true;
      } catch (error) {
        console.warn("[spatial-room] iFFT ocean setup failed", error);
      }
    }
    if (options.attachPasses) {
      try {
        options.attachPasses(viewer);
      } catch (error) {
        console.warn("[spatial-room] custom render pass registration failed", error);
      }
    }
    try {
      await viewer.whenReady();
    } catch {
      // rendering still proceeds once pipelines settle
    }
    const active = new Map<string, ActiveEntry>();
    for (const entry of scan) {
      if (entry.object instanceof Line) continue;
      const mesh = entry.object as Mesh;
      const geometry = mesh.geometry;
      const meshData = this.meshDataFor(geometry);
      active.set(entry.id, {
        id: entry.id,
        object: mesh,
        material: mesh.material,
        geometry,
        instanceIndex: entry.instanceIndex,
        matrix: new Float32Array(entry.worldMatrix),
        visible: entry.visible,
        castShadow: entry.castShadow,
        receiveShadow: entry.receiveShadow,
        renderOrder: entry.renderOrder,
        added: true,
        geometrySignature: this.geometrySignature(geometry),
        meshData,
        lineVisible: false,
      });
    }
    this.active = active;
    // Draw initial line objects (selection outline, fishing line).
    this.syncLines(scan);
    this.lastWarnings.clear();
  }

  private scanScene(scene: Scene): ScanEntry[] {
    const entries: ScanEntry[] = [];
    const visit = (object: Object3D, visible: boolean): void => {
      const effectiveVisible = visible && object.visible;
      if (object.isMesh) {
        const mesh = object as Mesh;
        // 书页由 page-surface-pass 自绘（绕过引擎材质纹理数组的三线性 mip 降采样）。
        if (mesh.userData.gelatinSkipRender === true) {
          // skip
        } else if (mesh.isInstancedMesh) {
          const instanced = mesh as InstancedMesh;
          for (let index = 0; index < instanced.count; index += 1) {
            const world = new Matrix4().multiplyMatrices(
              mesh.matrixWorld,
              instanced.matrices[index]!,
            );
            entries.push({
              id: `m${mesh._renderId}i${index}`,
              object: mesh,
              instanceIndex: index,
              worldMatrix: world.elements,
              visible: effectiveVisible,
              castShadow: mesh.castShadow,
              receiveShadow: mesh.receiveShadow,
              renderOrder: mesh.renderOrder,
            });
          }
        } else {
          entries.push({
            id: `m${mesh._renderId}`,
            object: mesh,
            instanceIndex: null,
            worldMatrix: mesh.matrixWorld.elements,
            visible: effectiveVisible,
            castShadow: mesh.castShadow,
            receiveShadow: mesh.receiveShadow,
            renderOrder: mesh.renderOrder,
          });
        }
      } else if (object.isLine) {
        const line = object as Line;
        entries.push({
          id: `l${line._renderId}`,
          object: line,
          instanceIndex: null,
          worldMatrix: line.matrixWorld.elements,
          visible: effectiveVisible,
          castShadow: false,
          receiveShadow: false,
          renderOrder: line.renderOrder,
        });
      }
      for (const child of object.children) visit(child, effectiveVisible);
    };
    for (const child of scene.children) visit(child, scene.visible);
    return entries;
  }

  private buildInitialScene(
    scene: Scene,
    scan: ScanEntry[],
    _camera: PerspectiveCamera,
    options: RoomRendererMountOptions = {},
  ): Record<string, unknown> {
    const objects: Record<string, unknown>[] = [];
    for (const entry of scan) {
      if (entry.object instanceof Line) continue;
      const mesh = entry.object as Mesh;
      const material = mesh.material;
      const materialInput = this.materialInput(material, true);
      if (!materialInput) continue;
      objects.push({
        id: entry.id,
        mesh: this.meshDataFor(mesh.geometry),
        material: materialInput,
        matrix: Array.from(entry.worldMatrix),
        visible: entry.visible,
        castShadow: entry.castShadow,
        receiveShadow: entry.receiveShadow,
        renderOrder: entry.renderOrder,
      });
    }
    const lights = this.buildLights(scene);
    const sun = this.sceneSun(scene);
    const environment = coastEnvironment({
      sun,
      ambientIntensity: BASE_AMBIENT * (scene.environmentIntensity ?? 1),
      fogDensity: 0.0011,
      waterLevel: options.ocean?.waterLevel ?? -0.62,
      exposure: this.toneMappingExposure,
    });
    // 写实叶片散射层（由海岸场景挂在对象 userData.gelatinScatterLayers 上，静态一次性传入）。
    const scatterLayers: Record<string, unknown>[] = [];
    scene.traverse((object) => {
      const layers = (object.userData as { gelatinScatterLayers?: unknown }).gelatinScatterLayers;
      if (Array.isArray(layers)) scatterLayers.push(...(layers as Record<string, unknown>[]));
    });
    return {
      objects,
      materials: options.materials ? [...options.materials] : [],
      scatterLayers,
      lights,
      environment,
    };
  }

  /** 书房 DirectionalLight 是引擎内唯一太阳：方向取指向太阳的单位向量（-lightDir），
   * 颜色/强度直接驱动引擎的 PBR 直射光、CSM 阴影、天空与水面高光。 */
  private sceneSun(scene: Scene): SceneSun {
    let found: {
      dir: [number, number, number];
      color: [number, number, number];
      intensity: number;
    } | null = null;
    const sunPos = new Vector3();
    const targetPos = new Vector3();
    scene.traverse((object) => {
      if (found || !(object instanceof DirectionalLight)) return;
      const light = object as DirectionalLight;
      sunPos.setFromMatrixPosition(light.matrixWorld);
      if (light.target) {
        light.target.updateWorldMatrix(true, false);
        targetPos.setFromMatrixPosition(light.target.matrixWorld);
      } else {
        targetPos.set(0, 0, 0);
      }
      const travel = targetPos.clone().sub(sunPos).normalize().multiplyScalar(-1);
      const c = light.color.toArray();
      found = {
        dir: [travel.x, travel.y, travel.z],
        color: [c[0], c[1], c[2]],
        intensity: light.intensity,
      };
    });
    return found ?? { dir: DEFAULT_SUN_DIR, color: [1, 0.93, 0.82], intensity: 2.55 };
  }

  private buildLights(scene: Scene): Record<string, unknown>[] {
    const lights: Record<string, unknown>[] = [];
    scene.traverse((object) => {
      if (object instanceof DirectionalLight) return;
      if (object instanceof PointLight) {
        const light = object as PointLight;
        const pos = new Vector3().setFromMatrixPosition(light.matrixWorld);
        lights.push({
          id: `pt${light._renderId}`,
          type: "point",
          pos: pos.toArray(),
          color: light.color.toArray(),
          intensity: light.intensity,
          range: light.distance || 10,
          radius: 0.18,
        });
      }
    });
    return lights;
  }

  private environmentSignatureFor(scene: Scene): string {
    const sun = this.sceneSun(scene);
    const fog = (scene.fog as { density?: number } | null)?.density ?? 0.0012;
    return [
      (scene.environmentIntensity ?? 1).toFixed(4),
      this.toneMappingExposure.toFixed(4),
      sun.dir.map((v) => v.toFixed(4)).join(","),
      sun.color.map((v) => v.toFixed(4)).join(","),
      sun.intensity.toFixed(4),
      fog.toFixed(6),
    ].join("|");
  }

  private applySceneEnvironment(scene: Scene): void {
    if (!this.viewer) return;
    const signature = this.environmentSignatureFor(scene);
    if (signature === this.environmentSignature) return;
    this.environmentSignature = signature;
    const sun = this.sceneSun(scene);
    const fog = (scene.fog as { density?: number } | null)?.density ?? 0.0012;
    // 每次写环境都必须带全量画质字段：引擎的 setEnvironment 不传的字段会按 coastal 预设重置。
    this.viewer.setEnvironment(
      coastEnvironment({
        sun,
        ambientIntensity: BASE_AMBIENT * (scene.environmentIntensity ?? 1),
        fogDensity: fog,
        waterLevel: this.waterLevel,
        exposure: this.toneMappingExposure,
      }) as never,
    );
  }

  private materialInput(material: AnyMaterial, create = false): Record<string, unknown> | null {
    const native = material as {
      id?: string;
      toGelatin?: () => Record<string, unknown>;
      revision?: number;
      color?: Color;
      map?: Texture | null;
      normalMap?: Texture | null;
      roughnessMap?: Texture | null;
      metalnessMap?: Texture | null;
      transparent?: boolean;
      opacity?: number;
      side?: number;
      depthWrite?: boolean;
      alphaTest?: number;
      roughness?: number;
      metalness?: number;
      normalScale?: { x: number };
      emissive?: Color;
      emissiveIntensity?: number;
      emissiveMap?: Texture | null;
      isMeshLambertMaterial?: boolean;
    };
    if (!native || typeof native.toGelatin !== "function") return null;
    const signature = this.materialSignature(material as never);
    const existing = this.materials.get(material as never);
    if (!create && existing && existing.signature === signature) return existing.input;
    if (existing) {
      if (existing.signature === signature) return existing.input;
      const next = native.toGelatin!.call(native);
      const patch: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(next)) {
        if (key === "id") continue;
        if (JSON.stringify(value) !== JSON.stringify(existing.input[key])) patch[key] = value;
      }
      if (Object.keys(patch).length > 0 && this.viewer) {
        this.viewer.updateMaterial(next.id as string, patch as never);
      }
      const nextVersions = this.materialTextureVersions(material as never);
      for (const [slot, version] of nextVersions) {
        if (existing.textureVersions.get(slot) === version) continue;
        const slotProvider = (
          material as unknown as { textureSlots?: () => Array<{ slot: string; texture: Texture }> }
        ).textureSlots;
        const tex = slotProvider?.call(material)?.find((item) => item.slot === slot)?.texture;
        const source = tex?.image ?? tex?.sourceUrl;
        if (source && this.viewer) this.viewer.setTexture(next.id as string, slot, source as never);
      }
      existing.input = next;
      existing.signature = signature;
      existing.textureVersions = nextVersions;
      return existing.input;
    }
    const input = native.toGelatin!.call(native);
    this.materials.set(material as never, {
      input,
      signature,
      textureVersions: this.materialTextureVersions(material as never),
    });
    return input;
  }

  private materialTextureVersions(material: AnyMaterial): Map<string, string> {
    const map = new Map<string, string>();
    const native = material as { textureSlots?: () => Array<{ slot: string; texture: Texture }> };
    if (typeof native.textureSlots === "function") {
      for (const slot of native.textureSlots()) {
        map.set(slot.slot, textureVersionSource(slot.texture));
      }
    }
    return map;
  }

  private materialSignature(material: AnyMaterial): string {
    const m = material as unknown as Record<string, unknown>;
    if (typeof (m as { isNativeMaterial?: boolean }).isNativeMaterial !== "boolean") return "raw";
    if (
      typeof m.toGelatin === "function" &&
      !m.map &&
      !m.normalMap &&
      !m.roughnessMap &&
      !m.metalnessMap &&
      !m.emissiveMap &&
      !m.color
    ) {
      // GltfModelMaterial-like static wrapper.
      if (!("roughness" in m)) return `gltf:${(m as { id?: string }).id ?? ""}`;
    }
    const tex = (t: unknown): string => {
      if (!t) return "";
      const tx = t as Texture;
      return `${tx._rid}:${tx.version}:${tx.repeat.x},${tx.repeat.y}:${tx.offset.x},${tx.offset.y}:${tx.wrapS},${tx.wrapT}`;
    };
    const color = (c: unknown): string =>
      c && typeof c === "object" && "getHex" in c ? `${(c as Color).getHex()}` : String(c);
    return [
      color(m.color),
      m.roughness,
      m.metalness,
      m.opacity,
      m.transparent,
      m.side,
      m.depthWrite,
      m.alphaTest,
      m.normalScale && typeof m.normalScale === "object"
        ? `${(m.normalScale as { x: number }).x}`
        : "",
      color(m.emissive),
      m.emissiveIntensity,
      tex(m.map),
      tex(m.normalMap),
      tex(m.roughnessMap),
      tex(m.metalnessMap),
      tex(m.emissiveMap),
      m.needsUpdate,
      (m as { fieldGraph?: { hash?: string } }).fieldGraph?.hash ?? "",
      m.wind ?? "",
      m.windFreq ?? "",
    ].join("|");
  }

  private meshDataFor(geometry: BufferGeometry): GelatinMeshData {
    if (geometry.gelatinMesh) return geometry.gelatinMesh as GelatinMeshData;
    const posAttr = geometry.getAttribute("position");
    const positions = posAttr
      ? new Float32Array(posAttr.array as Float32Array)
      : new Float32Array();
    const vertexCount = posAttr?.count ?? 0;
    const normalAttr = geometry.getAttribute("normal");
    let normals: Float32Array;
    if (normalAttr) normals = new Float32Array(normalAttr.array as Float32Array);
    else if (!geometry.gelatinNative && geometry.getAttribute("position")) {
      geometry.computeVertexNormals();
      normals = new Float32Array(geometry.getAttribute("normal")!.array as Float32Array);
    } else {
      normals = new Float32Array(vertexCount * 3);
      for (let i = 0; i < vertexCount; i += 1) normals[i * 3 + 1] = 1;
    }
    const uvAttr = geometry.getAttribute("uv");
    let uvs: Float32Array;
    if (uvAttr) {
      const source = uvAttr.array as Float32Array;
      if (geometry.gelatinNative) {
        uvs = new Float32Array(source);
      } else {
        uvs = new Float32Array(source.length);
        for (let i = 0; i < uvAttr.count; i += 1) {
          uvs[i * 2] = source[i * 2]!;
          uvs[i * 2 + 1] = 1 - source[i * 2 + 1]!;
        }
      }
    } else {
      uvs = new Float32Array(vertexCount * 2);
    }
    let indices: Uint32Array;
    if (geometry.index) {
      indices = new Uint32Array(geometry.index.array as ArrayLike<number>);
    } else {
      indices = new Uint32Array(vertexCount);
      for (let i = 0; i < vertexCount; i += 1) indices[i] = i;
    }
    const attributes = new Float32Array(vertexCount * 4);
    // attr.y 保持 1（无 cavity 压暗）；attr.z 读取 `sway` 属性驱动引擎 wSway 风摆权重。
    const swayAttr = geometry.getAttribute("sway");
    for (let i = 0; i < vertexCount; i += 1) {
      attributes[i * 4 + 1] = 1;
      attributes[i * 4 + 3] = 1;
      if (swayAttr) attributes[i * 4 + 2] = swayAttr.getX(i);
    }
    let colors: Float32Array | undefined;
    const colorAttr = geometry.getAttribute("color");
    if (colorAttr) {
      const source = colorAttr.array as Float32Array;
      if (colorAttr.itemSize === 3) {
        colors = new Float32Array(vertexCount * 3);
        colors.set(source.subarray(0, vertexCount * 3));
      } else if (colorAttr.itemSize === 4) {
        colors = new Float32Array(vertexCount * 4);
        colors.set(source.subarray(0, vertexCount * 4));
      }
    }
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < vertexCount; i += 1) {
      for (let axis = 0; axis < 3; axis += 1) {
        const value = positions[i * 3 + axis]!;
        if (value < min[axis]!) min[axis] = value;
        if (value > max[axis]!) max[axis] = value;
      }
    }
    if (vertexCount === 0) {
      min[0] = min[1] = min[2] = 0;
      max[0] = max[1] = max[2] = 0;
    }
    return {
      positions,
      normals,
      uvs,
      attributes,
      indices,
      colors,
      bounds: { min, max },
      vertexCount,
      indexCount: indices.length,
    };
  }

  private geometrySignature(geometry: BufferGeometry): string {
    if (geometry.gelatinMesh)
      return `g:${(geometry as { _modelVersion?: number })._modelVersion ?? 1}`;
    const pos = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const uv = geometry.getAttribute("uv");
    const color = geometry.getAttribute("color");
    const sway = geometry.getAttribute("sway");
    return `${geometry.version}:${pos?.version ?? -1}:${normal?.version ?? -1}:${uv?.version ?? -1}:${color?.version ?? -1}:${sway?.version ?? -1}`;
  }

  private addEntry(entry: ScanEntry, target: Map<string, ActiveEntry>): boolean {
    if (!this.viewer) return false;
    const mesh = entry.object as Mesh;
    const geometry = mesh.geometry;
    const materialInput = this.materialInput(mesh.material, false);
    if (!materialInput) return false;
    const meshData = this.meshDataFor(geometry);
    const ok = this.viewer.add({
      id: entry.id,
      mesh: meshData as never,
      material: materialInput as never,
      matrix: Array.from(entry.worldMatrix),
      visible: entry.visible,
      castShadow: entry.castShadow,
      receiveShadow: entry.receiveShadow,
      renderOrder: entry.renderOrder,
    } as never);
    if (!ok) {
      if (!this.lastWarnings.has(entry.id)) {
        this.lastWarnings.add(entry.id);
        console.warn("[spatial-room] Gelatin add failed", entry.id, entry.object.name);
      }
      return false;
    }
    target.set(entry.id, {
      id: entry.id,
      object: mesh,
      material: mesh.material,
      geometry,
      instanceIndex: entry.instanceIndex,
      matrix: new Float32Array(entry.worldMatrix),
      visible: entry.visible,
      castShadow: entry.castShadow,
      receiveShadow: entry.receiveShadow,
      renderOrder: entry.renderOrder,
      added: true,
      geometrySignature: this.geometrySignature(geometry),
      meshData,
      lineVisible: false,
    });
    return true;
  }

  private syncScene(scene: Scene): void {
    if (!this.viewer) return;
    scene.updateMatrixWorld(true);
    const scan = this.scanScene(scene);
    const seen = new Set<string>();
    const transforms: Array<{ id: string; matrix: Float32Array }> = [];
    const materialsToCheck = new Map<AnyMaterial, null>();
    const geometryChanges: Array<{ id: string; geometry: BufferGeometry }> = [];
    const visibilityUpdates: Array<{ id: string; visible: boolean }> = [];

    for (const entry of scan) {
      if (entry.object instanceof Line) continue;
      seen.add(entry.id);
      let active = this.active.get(entry.id);
      if (!active) {
        this.addEntry(entry, this.active);
        active = this.active.get(entry.id);
        if (!active) continue;
      }
      if (active.visible !== entry.visible) {
        active.visible = entry.visible;
        visibilityUpdates.push({ id: entry.id, visible: entry.visible });
      }
      let changed = false;
      const m = active.matrix;
      const n = entry.worldMatrix;
      for (let i = 0; i < 16; i += 1) {
        if (m[i] !== n[i]) {
          changed = true;
          m[i] = n[i]!;
        }
      }
      if (changed) transforms.push({ id: entry.id, matrix: active.matrix });
      if (active.castShadow !== entry.castShadow || active.receiveShadow !== entry.receiveShadow) {
        active.castShadow = entry.castShadow;
        active.receiveShadow = entry.receiveShadow;
      }
      // material updates
      if (active.object.material) materialsToCheck.set(active.object.material as AnyMaterial, null);
      const mesh = entry.object as Mesh;
      const sig = this.geometrySignature(mesh.geometry);
      if (sig !== active.geometrySignature) {
        active.geometrySignature = sig;
        geometryChanges.push({ id: entry.id, geometry: mesh.geometry });
      }
    }

    for (const [id, active] of [...this.active.entries()]) {
      if (!seen.has(id)) {
        if (active.added) this.viewer.remove(id);
        this.active.delete(id);
      }
    }
    if (transforms.length > 0) {
      const edits = transforms.map((t) => ({ id: t.id, matrix: t.matrix }));
      const moved = this.viewer.updateTransforms(edits as never);
      if (!moved) {
        for (const t of transforms) this.viewer.updateTransform(t.id, t.matrix as never);
      }
    }
    for (const update of visibilityUpdates) {
      this.viewer.setVisible(update.id, update.visible);
    }
    for (const change of geometryChanges) {
      const active = this.active.get(change.id);
      if (!active) continue;
      const next = this.meshDataFor(change.geometry);
      if (
        active.meshData &&
        active.meshData.vertexCount === next.vertexCount &&
        active.meshData.indexCount === next.indexCount
      ) {
        this.viewer.updateMeshVertices(
          change.id,
          {
            positions: next.positions,
            normals: next.normals,
            uvs: next.uvs,
            bounds: next.bounds,
          } as never,
          { tightBounds: true },
        );
      } else {
        this.viewer.setMesh(change.id, next as never);
      }
      active.meshData = next;
    }
    for (const material of materialsToCheck.keys()) {
      const before = this.materials.get(material);
      const signature = this.materialSignature(material);
      if (before && before.signature === signature) {
        // Texture version changes may occur without scalar changes; handle below.
        const versions = this.materialTextureVersions(material);
        for (const [slot, version] of versions) {
          if (before.textureVersions.get(slot) !== version) {
            before.textureVersions.set(slot, version);
            const slotProvider = (
              material as unknown as {
                textureSlots?: () => Array<{ slot: string; texture: Texture }>;
              }
            ).textureSlots;
            const tex = slotProvider?.call(material)?.find((s) => s.slot === slot)?.texture;
            if (tex) {
              const source = tex.image ?? tex.sourceUrl;
              if (source) this.viewer.setTexture(before.input.id as string, slot, source as never);
            }
          }
        }
        continue;
      }
      this.materialInput(material, false);
    }

    // Lights
    const lights = this.buildLights(scene);
    const lightSig = JSON.stringify(lights);
    if (lightSig !== this.lightsSignature) {
      this.lightsSignature = lightSig;
      this.viewer.setLights(lights as never);
    }
    // 太阳/环境强度/曝光/雾统一由 coastal 环境驱动。
    this.applySceneEnvironment(scene);
    this.syncLines(scan);
  }

  private syncLines(scan: ScanEntry[]): void {
    if (!this.viewer) return;
    for (const entry of scan) {
      if (!(entry.object instanceof Line)) continue;
      const line = entry.object as Line;
      const geometry = line.geometry;
      const pos = geometry.getAttribute("position");
      if (!entry.visible || !pos) {
        const active = this.active.get(entry.id);
        if (active) {
          this.viewer.remove(entry.id);
          active.lineVisible = false;
        }
        continue;
      }
      const arr = pos.array as Float32Array;
      const points = new Float32Array(pos.count * 3);
      const m = entry.worldMatrix;
      for (let i = 0; i < pos.count; i += 1) {
        const x = arr[i * 3]!,
          y = arr[i * 3 + 1]!,
          z = arr[i * 3 + 2]!;
        points[i * 3] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        points[i * 3 + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        points[i * 3 + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      }
      const mat = line.material as unknown as {
        color?: Color;
        opacity?: number;
        transparent?: boolean;
      };
      const color = mat.color ? `#${mat.color.getHexString()}` : "#ffffff";
      const opts: Record<string, unknown> = {
        color,
        opacity: mat.opacity ?? 1,
        width: 1,
        depthTest: true,
        pairs: Boolean((line as LineSegments).isLineSegments) || geometry.index == null,
      };
      this.viewer.drawLines(entry.id, points as never, opts as never);
      this.active.set(entry.id, {
        id: entry.id,
        object: line,
        material: line.material as unknown as AnyMaterial,
        geometry,
        instanceIndex: null,
        matrix: new Float32Array(m),
        visible: entry.visible,
        castShadow: false,
        receiveShadow: false,
        renderOrder: entry.renderOrder,
        added: true,
        geometrySignature: this.geometrySignature(geometry),
        meshData: null,
        lineVisible: true,
      });
    }
  }

  private updateCamera(camera: PerspectiveCamera): void {
    if (!this.viewer) return;
    camera.updateMatrixWorld(true);
    const eye = camera.position;
    const forward = camera.getWorldDirection(new Vector3());
    const target = eye.clone().add(forward.multiplyScalar(10));
    const sig = `${eye.x.toFixed(4)},${eye.y.toFixed(4)},${eye.z.toFixed(4)}|${target.x.toFixed(4)},${target.y.toFixed(4)},${target.z.toFixed(4)}|${camera.fov.toFixed(3)}|${camera.near}|${camera.far}`;
    if (sig === this.cameraSignature) return;
    this.cameraSignature = sig;
    this.viewer.setCamera(
      {
        eye: eye.toArray(),
        target: target.toArray(),
        fovDeg: camera.fov,
        near: camera.near,
        far: camera.far,
        roll: 0,
      },
      { immediate: true },
    );
  }

  render(scene: Scene, camera: PerspectiveCamera, dt = 0): void {
    if (!this.viewer || this.disposed) return;
    this.wrapperScene = scene;
    this.wrapperCamera = camera;
    this.updateCamera(camera);
    this.syncScene(scene);
    // 把真实帧间隔推进到 viewer 时钟：iFFT 海面、焦散、天空云与自定义动物 pass
    // 都以 ctx.time 为唯一时间源，dt=0（暂停/静止重绘）时画面保持不变。
    const step = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
    void this.viewer.advance(step, { waitGpu: false, resumeRealtime: false });
  }

  setOceanOptions(options?: Record<string, unknown>): void {
    if (!this.viewer) return;
    void this.viewer.setOceanIfft(
      (options ?? { size: 256, windSpeed: 8, choppiness: 1.15, swellStrength: 0.35 }) as never,
    );
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mounted = false;
    this.active.clear();
    this.materials.clear();
    try {
      this.viewer?.dispose();
    } catch {
      // ignore
    }
    this.viewer = null;
  }
}

/** Load an image URL into a Texture wrapper. */
export async function loadTexture(url: string): Promise<Texture> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Texture failed: ${url}`));
    img.src = url;
  });
  const texture = new Texture(image);
  texture.sourceUrl = url;
  return texture;
}

function transformMatrix(t: Record<string, unknown> | null | undefined): Matrix4 {
  const matrix = new Matrix4();
  if (!t) return matrix;
  if (Array.isArray(t) && t.length === 16) {
    matrix.elements.set(t as number[]);
    return matrix;
  }
  if (t.matrix && (t.matrix as ArrayLike<number>).length === 16) {
    matrix.elements.set(t.matrix as ArrayLike<number>);
    return matrix;
  }
  const pos = (t.pos as number[] | undefined) ?? [0, 0, 0];
  const scaleRaw = t.scale ?? 1;
  const scale =
    typeof scaleRaw === "number" ? [scaleRaw, scaleRaw, scaleRaw] : (scaleRaw as number[]);
  let quat: Quaternion;
  if (t.quat && (t.quat as ArrayLike<number>).length === 4) {
    const q = t.quat as ArrayLike<number>;
    quat = new Quaternion(q[0], q[1], q[2], q[3]).normalize();
  } else {
    const rot = (t.rot as number[] | undefined) ?? [0, 0, 0];
    quat = new Quaternion().setFromEuler(new Euler(rot[0] ?? 0, rot[1] ?? 0, rot[2] ?? 0, "YXZ"));
  }
  return matrix.compose(
    new Vector3(pos[0] ?? 0, pos[1] ?? 0, pos[2] ?? 0),
    quat,
    new Vector3(scale[0] ?? 1, scale[1] ?? 1, scale[2] ?? 1),
  );
}

function geometryFromGelatinMesh(mesh: {
  positions: ArrayLike<number>;
  normals?: ArrayLike<number>;
  uvs?: ArrayLike<number>;
  indices?: ArrayLike<number>;
  colors?: ArrayLike<number>;
}): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.gelatinNative = true;
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(new Float32Array(mesh.positions), 3),
  );
  if (mesh.normals)
    geometry.setAttribute("normal", new Float32BufferAttribute(new Float32Array(mesh.normals), 3));
  if (mesh.uvs)
    geometry.setAttribute("uv", new Float32BufferAttribute(new Float32Array(mesh.uvs), 2));
  if (mesh.colors) {
    const colors = new Float32Array(mesh.colors);
    geometry.setAttribute(
      "color",
      new Float32BufferAttribute(colors, colors.length / (mesh.positions.length / 3)),
    );
  }
  if (mesh.indices) geometry.setIndex(new BufferAttribute(new Uint32Array(mesh.indices), 1));
  else {
    const count = mesh.positions.length / 3;
    const idx = new Uint32Array(count);
    for (let i = 0; i < count; i += 1) idx[i] = i;
    geometry.setIndex(idx);
  }
  if (!mesh.normals) geometry.computeVertexNormals();
  return geometry;
}

/** Load a glTF/GLB model from the site's static assets into a wrapper Group. */
export async function loadModelGroup(url: string): Promise<import("./gelatin-scene").Group> {
  const { Group } = await import("./gelatin-scene");
  const absolute = new URL(url, location.href).href;
  const isGlb = /\.glb(?:$|\?)/i.test(url);
  let asset;
  if (isGlb) {
    asset = await loadGLB(absolute);
  } else {
    const response = await fetch(absolute);
    if (!response.ok) throw new Error(`Model fetch failed: ${url} (${response.status})`);
    const json = (await response.json()) as {
      images?: Array<{ uri?: string; mimeType?: string }>;
      [key: string]: unknown;
    };
    for (const image of json.images ?? []) {
      if (!image.uri) continue;
      if (/\.avif$/i.test(image.uri)) image.mimeType = "image/avif";
      else if (/\.png$/i.test(image.uri)) image.mimeType = "image/png";
      else if (/\.webp$/i.test(image.uri)) image.mimeType = "image/webp";
      else if (/\.jpe?g$/i.test(image.uri)) image.mimeType = "image/jpeg";
    }
    const base = absolute.slice(0, absolute.lastIndexOf("/") + 1);
    asset = await loadGLTF(json, [], { baseUrl: base });
  }
  const group = new Group();
  const textures = asset.textures as unknown as Array<Record<string, unknown>>;
  const materials = new Map<Record<string, unknown>, GltfModelMaterial>();
  for (const gltfObject of asset.objects) {
    const meshData = gltfObject.mesh as unknown as {
      positions: ArrayLike<number>;
      normals?: ArrayLike<number>;
      uvs?: ArrayLike<number>;
      indices?: ArrayLike<number>;
      colors?: ArrayLike<number>;
    };
    if (!meshData?.positions?.length) continue;
    const geometry = geometryFromGelatinMesh(meshData);
    const rawMaterial =
      gltfObject.material && typeof gltfObject.material === "object"
        ? (gltfObject.material as unknown as Record<string, unknown>)
        : ((asset.materials[gltfObject.materialIndex] as unknown as Record<string, unknown>) ??
          (asset.materials[0] as unknown as Record<string, unknown>) ??
          {});
    let material = materials.get(rawMaterial);
    if (!material) {
      material = new GltfModelMaterial(rawMaterial, textures);
      materials.set(rawMaterial, material);
    }
    const mesh = new Mesh(geometry, material as never);
    mesh.name = gltfObject.name ?? gltfObject.id ?? "";
    mesh.matrixAutoUpdate = false;
    const transform = (gltfObject as unknown as { transform?: Record<string, unknown> }).transform;
    mesh.matrix.copy(transformMatrix(transform));
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  }
  return group;
}
