/** Native Gelatin material/texture wrappers for the spatial room. */
import { Color, Vector2 } from "./gelatin-math";

export const RepeatWrapping = 1000;
export const ClampToEdgeWrapping = 1001;
export const LinearFilter = 1006;
export const NoColorSpace = "";
export const SRGBColorSpace = "srgb";
export const FrontSide = 0;
export const BackSide = 1;
export const DoubleSide = 2;
export const ACESFilmicToneMapping = 4;
export const VSMShadowMap = 2;

let textureCounter = 0;
let materialCounter = 0;

export type TextureSource =
  | HTMLCanvasElement
  | HTMLImageElement
  | ImageBitmap
  | { url?: string; bytes?: Uint8Array; mimeType?: string }
  | string;

export class Texture {
  readonly _rid = ++textureCounter;
  image: TextureSource | null = null;
  sourceUrl: string | null = null;
  colorSpace: string = NoColorSpace;
  wrapS: number = ClampToEdgeWrapping;
  wrapT: number = ClampToEdgeWrapping;
  repeat = new Vector2(1, 1);
  offset = new Vector2(0, 0);
  anisotropy = 1;
  minFilter: number = LinearFilter;
  magFilter: number = LinearFilter;
  generateMipmaps = true;
  private _version = 0;
  private _needsUpdate = false;

  constructor(image?: TextureSource | null) {
    if (image !== undefined) this.image = image;
  }

  get version(): number {
    return this._version;
  }

  set needsUpdate(value: boolean) {
    if (value) this._version += 1;
    this._needsUpdate = value;
  }
  get needsUpdate(): boolean {
    return this._needsUpdate;
  }

  dispose(): void {
    this.image = null;
    this._version += 1;
  }
}

export class CanvasTexture extends Texture {
  declare image: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement) {
    super(canvas);
    this.image = canvas;
    // Ensure the canvas owns a 2D rendering context before GPU upload.
    canvas.getContext("2d");
  }
}

export function textureVersionSource(texture: Texture | null | undefined): string {
  if (!texture) return "none";
  const img = texture.image as { width?: number; height?: number } | null;
  return `${texture._rid}:${texture.version}:${img?.width ?? 0}x${img?.height ?? 0}`;
}

function textureInput(texture: Texture): TextureSource {
  return texture.image ?? (texture.sourceUrl as TextureSource);
}

function wrapName(value: number): "repeat" | "clamp" {
  return value === RepeatWrapping ? "repeat" : "clamp";
}

export interface MaterialLike {
  readonly id: string;
  readonly revision: number;
  readonly _rid: number;
  readonly isNativeMaterial: true;
  toGelatin(): Record<string, unknown>;
  textureSlots(): Array<{ slot: string; texture: Texture }>;
}

export class StandardMaterial implements MaterialLike {
  readonly _rid = ++materialCounter;
  readonly isNativeMaterial = true as const;
  readonly isMeshStandardMaterial: boolean = true;
  isMeshLambertMaterial = false;
  isMeshBasicMaterial = false;
  isLineBasicMaterial = false;

  color = new Color(0xffffff);
  roughness = 1;
  metalness = 0;
  map: Texture | null = null;
  normalMap: Texture | null = null;
  roughnessMap: Texture | null = null;
  metalnessMap: Texture | null = null;
  aoMap: Texture | null = null;
  emissiveMap: Texture | null = null;
  emissive = new Color(0x000000);
  emissiveIntensity = 1;
  opacity = 1;
  transparent = false;
  side: number = FrontSide;
  depthWrite = true;
  depthTest = true;
  alphaTest = 0;
  normalScale = new Vector2(1, 1);
  envMapIntensity = 1;
  roughnessEnvelope = false;
  layer: string | null = null;
  ior: number | null = null;

  private _revision = 0;
  private _needsUpdate = false;

  constructor(params: Record<string, unknown> = {}) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue;
      if (key === "color")
        this.color = value instanceof Color ? value.clone() : new Color(value as never);
      else if (key === "normalScale") {
        if (value instanceof Vector2) this.normalScale = value.clone();
        else if (typeof value === "number") this.normalScale = new Vector2(value, value);
      } else if (key in this) {
        (this as unknown as Record<string, unknown>)[key] = value;
      }
    }
  }

  get id(): string {
    return `rm-${this._rid}`;
  }
  get revision(): number {
    let rev = this._revision;
    for (const slot of this.textureSlots()) rev += slot.texture.version * 0.000001;
    if (this.map) rev += this.map.repeat.x * 0.00000001 + this.map.repeat.y * 0.00000002;
    return rev;
  }
  set needsUpdate(value: boolean) {
    if (value) this._revision += 1;
    this._needsUpdate = value;
  }
  get needsUpdate(): boolean {
    return this._needsUpdate;
  }

  textureSlots(): Array<{ slot: string; texture: Texture }> {
    const slots: Array<{ slot: string; texture: Texture }> = [];
    if (this.map) slots.push({ slot: "baseColorTexture", texture: this.map });
    if (this.normalMap) slots.push({ slot: "normalTexture", texture: this.normalMap });
    if (this.roughnessMap)
      slots.push({ slot: "metallicRoughnessTexture", texture: this.roughnessMap });
    if (this.metalnessMap && this.metalnessMap !== this.roughnessMap) {
      slots.push({ slot: "metallicRoughnessTexture", texture: this.metalnessMap });
    }
    if (this.emissiveMap) slots.push({ slot: "emissiveTexture", texture: this.emissiveMap });
    return slots;
  }

  toGelatin(): Record<string, unknown> {
    const out: Record<string, unknown> = {
      id: this.id,
      color: this.color.toArray(),
      roughness: this.roughnessEnvelope ? 1 : this.roughness,
      metallic: this.metalness,
      doubleSided: this.side !== FrontSide,
      opacity: this.opacity,
    };
    if (this.isMeshLambertMaterial) {
      out.metallic = 0;
      out.roughness = 1;
    }
    if (this.emissiveMap) {
      out.emissive = this.emissive.toArray();
      out.emissiveIntensity = this.emissiveIntensity;
    }
    if (this.transparent || this.opacity < 1) {
      out.alphaMode = "BLEND";
      out.depthWrite = false;
    } else if (!this.depthWrite) {
      out.depthWrite = false;
    }
    if (this.alphaTest > 0) {
      out.alphaMode = "MASK";
      out.alphaCutoff = this.alphaTest;
    }
    const map = this.map;
    if (map) {
      out.baseColorTexture = textureInput(map);
      out.uvScale = [map.repeat.x, map.repeat.y];
      if (map.offset.x !== 0 || map.offset.y !== 0) out.uvOffset = [map.offset.x, map.offset.y];
      out.wrapS = wrapName(map.wrapS);
      out.wrapT = wrapName(map.wrapT);
    }
    if (this.normalMap) {
      out.normalTexture = textureInput(this.normalMap);
      out.normalStrength = this.normalScale.x;
    }
    const mr = this.roughnessMap ?? this.metalnessMap;
    if (mr) {
      out.metallicRoughnessTexture = textureInput(mr);
      out.occlusionTexture = textureInput(mr);
    }
    if (this.emissiveMap) out.emissiveTexture = textureInput(this.emissiveMap);
    if (this.layer) out.layer = this.layer;
    if (this.ior != null) out.ior = this.ior;
    return out;
  }

  dispose(): void {
    this.map = null;
    this.normalMap = null;
    this.roughnessMap = null;
    this.metalnessMap = null;
    this.aoMap = null;
    this.emissiveMap = null;
  }
}

export class MeshStandardMaterial extends StandardMaterial {
  override isMeshLambertMaterial = false;
}

export class MeshLambertMaterial extends StandardMaterial {
  override isMeshStandardMaterial = false;
  override isMeshLambertMaterial = true;
  constructor(params: Record<string, unknown> = {}) {
    super({ ...params, roughness: 1, metalness: 0 });
  }
}

export class MeshBasicMaterial implements MaterialLike {
  readonly _rid = ++materialCounter;
  readonly isNativeMaterial = true as const;
  readonly isMeshBasicMaterial = true;
  readonly isMeshStandardMaterial = false;
  readonly isMeshLambertMaterial = false;
  readonly isLineBasicMaterial = false;

  color = new Color(0xffffff);
  map: Texture | null = null;
  opacity = 1;
  transparent = false;
  side: number = FrontSide;
  depthWrite = true;
  depthTest = true;
  alphaTest = 0;
  toneMapped = true;
  fog = true;
  private _revision = 0;
  private _needsUpdate = false;

  constructor(params: Record<string, unknown> = {}) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue;
      if (key === "color")
        this.color = value instanceof Color ? value.clone() : new Color(value as never);
      else if (key in this) (this as unknown as Record<string, unknown>)[key] = value;
    }
  }

  get id(): string {
    return `rm-${this._rid}`;
  }
  get revision(): number {
    let rev = this._revision;
    if (this.map) rev += this.map.version * 0.000001 + this.map.repeat.x * 0.00000001;
    return rev;
  }
  set needsUpdate(value: boolean) {
    if (value) this._revision += 1;
    this._needsUpdate = value;
  }
  get needsUpdate(): boolean {
    return this._needsUpdate;
  }
  textureSlots(): Array<{ slot: string; texture: Texture }> {
    return this.map ? [{ slot: "baseColorTexture", texture: this.map }] : [];
  }
  toGelatin(): Record<string, unknown> {
    const out: Record<string, unknown> = {
      id: this.id,
      unlit: true,
      color: this.color.toArray(),
      opacity: this.opacity,
      doubleSided: this.side !== FrontSide,
    };
    if (!this.depthWrite) out.depthWrite = false;
    if (this.transparent || this.opacity < 1) {
      out.alphaMode = "BLEND";
      out.depthWrite = false;
    }
    if (this.alphaTest > 0) {
      out.alphaMode = "MASK";
      out.alphaCutoff = this.alphaTest;
    }
    if (this.map) {
      out.baseColorTexture = textureInput(this.map);
      out.uvScale = [this.map.repeat.x, this.map.repeat.y];
      if (this.map.offset.x !== 0 || this.map.offset.y !== 0)
        out.uvOffset = [this.map.offset.x, this.map.offset.y];
      out.wrapS = wrapName(this.map.wrapS);
      out.wrapT = wrapName(this.map.wrapT);
    }
    return out;
  }
  dispose(): void {
    this.map = null;
  }
}

export class LineBasicMaterial {
  readonly isLineBasicMaterial = true;
  color = new Color(0xffffff);
  opacity = 1;
  transparent = false;
  private _revision = 0;
  constructor(params: Record<string, unknown> = {}) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue;
      if (key === "color")
        this.color = value instanceof Color ? value.clone() : new Color(value as never);
      else if (key in this) (this as unknown as Record<string, unknown>)[key] = value;
    }
  }
  get revision(): number {
    return this._revision + this.opacity;
  }
  set needsUpdate(value: boolean) {
    if (value) this._revision += 1;
  }
  dispose(): void {}
}

/** Wraps a glTF material + its decoded asset textures as a native Gelatin material. */
export class GltfModelMaterial implements MaterialLike {
  readonly _rid = ++materialCounter;
  readonly isNativeMaterial = true as const;
  private readonly raw: Record<string, unknown>;
  private readonly textures: Array<Record<string, unknown>>;
  private cached: Record<string, unknown> | null = null;
  private readonly slots: Array<{ slot: string; index: number }> = [];

  constructor(raw: Record<string, unknown>, textures: Array<Record<string, unknown>>) {
    this.raw = raw;
    this.textures = textures;
    for (const slot of [
      "baseColorTexture",
      "normalTexture",
      "metallicRoughnessTexture",
      "occlusionTexture",
      "emissiveTexture",
      "transmissionTexture",
    ]) {
      const ref = raw[slot] as { index?: number } | undefined;
      if (ref && typeof ref.index === "number") this.slots.push({ slot, index: ref.index });
    }
  }
  get id(): string {
    return `rm-${this._rid}`;
  }
  get revision(): number {
    return 1;
  }
  textureSlots(): Array<{ slot: string; texture: Texture }> {
    return [];
  }
  toGelatin(): Record<string, unknown> {
    if (this.cached) return this.cached;
    const out: Record<string, unknown> = { ...this.raw, id: this.id };
    for (const slot of [
      "baseColorTexture",
      "normalTexture",
      "metallicRoughnessTexture",
      "occlusionTexture",
      "emissiveTexture",
      "transmissionTexture",
      "thicknessTexture",
      "anisotropyTexture",
      "clearcoatNormalTexture",
      "clearcoatRoughnessTexture",
      "clearcoatTexture",
      "sheenColorTexture",
      "sheenRoughnessTexture",
      "iridescenceTexture",
      "iridescenceThicknessTexture",
      "specularTexture",
      "specularColorTexture",
      "diffuseTransmissionTexture",
    ]) {
      const ref = out[slot] as
        | {
            index?: number;
            texCoord?: number;
            scale?: number;
            strength?: number;
            uvOffset?: number[];
            uvScale?: number[];
            uvRotation?: number;
          }
        | undefined;
      if (!ref || typeof ref !== "object" || typeof ref.index !== "number") continue;
      const resolved = this.textures[ref.index];
      if (!resolved) {
        delete out[slot];
        continue;
      }
      const clone = { ...ref };
      delete clone.index;
      out[slot] = { ...resolved, ...clone };
    }
    this.cached = out;
    return out;
  }
  dispose(): void {}
}
