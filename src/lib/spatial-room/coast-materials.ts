/**
 * 海岸顶点色字段材质（2026-12-21）：
 * 引擎标准 PBR 材质会把 `bakedVertexLight` 从 normalizeMaterial 剥离，顶点色从未生效；
 * 字段材质（fieldGraph）路径的片元着色器则固定为 `fo.color * i.vCol.rgb`。
 * 这里直接提供手写小型 fieldGraph WGSL（不引入约 37KB gzip 的字段编译器，
 * 空间递归 gzip 预算只剩约 120KB），让地形/礁石/植被/码头的烘焙顶点色真正参与渲染，
 * 同时用程序化噪声补回地形细节、粗糙度变化与凹凸。
 */
import { DoubleSide, FrontSide, StandardMaterial, type MaterialLike } from "./gelatin-materials";

export interface FieldMaterialDetail {
  /** 噪声采样频率（1/米）。 */
  scale: number;
  /** 颜色调制幅度：0.2 表示 ±10% 亮度起伏。 */
  colorAmount: number;
  /** 粗糙度在噪声两极的取值。 */
  roughness?: number;
  /** 凹凸高度（米）；0/省略则关闭高度通道。 */
  bump?: number;
  /** 与顶点色相乘的固定色调（线性 RGB，默认白）。 */
  tint?: readonly [number, number, number];
}

export interface FieldMaterialOptions {
  id?: string;
  roughness?: number;
  metallic?: number;
  doubleSided?: boolean;
  /** 风摆幅度（0 关闭），由每个顶点的 attr.z 权重驱动。 */
  wind?: number;
  windFreq?: number;
  detail?: FieldMaterialDetail | null;
}

export interface CoastFieldGraph {
  readonly wgsl: string;
  readonly hash: string;
  readonly uniforms: readonly unknown[];
}

const HASH_NOISE = `fn g4_h3(p: vec3<f32>) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.zyx + 31.32);
  return fract((q.x + q.y) * q.z);
}
fn g4_n3(p: vec3<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(g4_h3(i), g4_h3(i + vec3<f32>(1.0, 0.0, 0.0)), u.x);
  let b = mix(g4_h3(i + vec3<f32>(0.0, 1.0, 0.0)), g4_h3(i + vec3<f32>(1.0, 1.0, 0.0)), u.x);
  let c = mix(g4_h3(i + vec3<f32>(0.0, 0.0, 1.0)), g4_h3(i + vec3<f32>(1.0, 0.0, 1.0)), u.x);
  let d = mix(g4_h3(i + vec3<f32>(0.0, 1.0, 1.0)), g4_h3(i + vec3<f32>(1.0, 1.0, 1.0)), u.x);
  return mix(mix(a, b, u.y), mix(c, d, u.y), u.z);
}
fn g4_f3(p: vec3<f32>) -> f32 {
  return (g4_n3(p) + 0.5 * g4_n3(p * 2.03 + vec3<f32>(17.13, 31.71, 47.29)) + 0.25 * g4_n3(p * 4.1 + vec3<f32>(9.2, 11.7, 23.3))) / 1.75;
}`;

function literal(value: number): string {
  const text = String(value);
  return text.includes(".") || text.includes("e") || text.includes("E") ? text : `${text}.0`;
}

export function coastFieldGraphWgsl(options: FieldMaterialOptions = {}): string {
  const rough = literal(options.roughness ?? 0.9);
  const metal = literal(options.metallic ?? 0);
  const detail = options.detail ?? null;
  if (!detail) {
    return `struct G4FieldInput {
  pos: vec3<f32>,
  normal: vec3<f32>,
};
struct G4MaterialOut {
  color: vec3<f32>,
  roughness: f32,
  metallic: f32,
};
fn g4_eval_material(inp: G4FieldInput) -> G4MaterialOut {
  return G4MaterialOut(vec3<f32>(1.0, 1.0, 1.0), ${rough}, ${metal});
}`;
  }
  const bump = detail.bump !== undefined && detail.bump > 0;
  const outStruct = bump
    ? `struct G4MaterialOut {
  color: vec3<f32>,
  roughness: f32,
  metallic: f32,
  height: f32,
};`
    : `struct G4MaterialOut {
  color: vec3<f32>,
  roughness: f32,
  metallic: f32,
};`;
  const tint = detail.tint ?? [1, 1, 1];
  const roughnessExpr =
    detail.roughness !== undefined ? `mix(${rough}, ${literal(detail.roughness)}, n)` : rough;
  const heightOut = bump ? `, n * ${literal(detail.bump!)}` : "";
  return `struct G4FieldInput {
  pos: vec3<f32>,
  normal: vec3<f32>,
};
${outStruct}
${HASH_NOISE}
fn g4_eval_material(inp: G4FieldInput) -> G4MaterialOut {
  let n = g4_f3(inp.pos * ${literal(detail.scale)});
  let shade = 1.0 + (n - 0.5) * ${literal(detail.colorAmount)};
  let col = vec3<f32>(${literal(tint[0])}, ${literal(tint[1])}, ${literal(tint[2])}) * shade;
  return G4MaterialOut(col, ${roughnessExpr}, ${metal}${heightOut});
}`;
}

/**
 * 顶点色字段材质：继承 StandardMaterial 复用 renderer 的原生材质适配（id/revision/dispose）。
 * `color` 保持白色；最终反照率 = 字段色 × 顶点色（引擎字段 PBR 片元固定相乘）。
 */
export class FieldMaterial extends StandardMaterial implements MaterialLike {
  readonly fieldGraph: CoastFieldGraph;
  readonly wind: number;
  readonly windFreq: number;

  constructor(options: FieldMaterialOptions = {}) {
    super({
      roughness: options.roughness ?? 0.9,
      metalness: options.metallic ?? 0,
      side: options.doubleSided ? DoubleSide : FrontSide,
      color: 0xffffff,
    });
    this.wind = options.wind ?? 0;
    this.windFreq = options.windFreq ?? 1.25;
    const detail = options.detail;
    const fingerprint = [
      options.id ?? "material",
      options.roughness ?? 0.9,
      options.metallic ?? 0,
      options.doubleSided ? "ds" : "ss",
      detail
        ? `d${detail.scale}-${detail.colorAmount}-${detail.roughness ?? "-"}-${detail.bump ?? 0}-${detail.tint?.join(",") ?? "t"}`
        : "plain",
    ]
      .join("-")
      .replace(/[^a-zA-Z0-9_.-]/g, "_");
    this.fieldGraph = {
      wgsl: coastFieldGraphWgsl(options),
      hash: `coast-vc-${fingerprint}`,
      uniforms: [],
    };
  }

  override toGelatin(): Record<string, unknown> {
    return {
      id: this.id,
      color: [1, 1, 1],
      roughness: this.roughness,
      metallic: this.metalness,
      doubleSided: this.side !== FrontSide,
      opacity: 1,
      wind: this.wind,
      windFreq: this.windFreq,
      fieldGraph: this.fieldGraph,
    };
  }

  override textureSlots(): [] {
    return [];
  }
}
