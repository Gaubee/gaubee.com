#!/usr/bin/env node
/**
 * Villa Nova（Lotlight Studio，Asset licence 1.0）运行时资产管线。
 *
 * 从原始 GLB（不提交到仓库；通过环境变量 VILLA_NOVA_GLB 或默认 /tmp 路径读取）生成：
 *   static/reader3d/villa/core-{solid,double}.g4pack   一层+露台（不含卧室套房）不透明对象 CLOD DAG（deflate-raw）
 *   static/reader3d/villa/annex-{solid,double}.g4pack  二层卧室/浴室套房（按需延迟加载）
 *   （solid=单面材质，保持背面/锥形剔除；double=双面布料/植物，meshlet 运行时关闭背面剔除）
 *   static/reader3d/villa/transparent.bin + transparent.json  15 个 BLEND 对象（玻璃/纱帘/泳池水）
 *   static/reader3d/villa/materials.json  opaque 材质定义（贴图指向 tex/<name>.avif）
 *   static/reader3d/villa/tex/*.avif     去重后的唯一贴图（AVIF q60）
 *   static/reader3d/villa/manifest.json  体积/三角/对象统计与许可标注
 *
 * 坐标：源模型海在 -Z、地面在 y=0；旋转 180° 后海在 +Z，并抬升 LIFT=2.63m
 * 使官方海平面（本地 -3.25）对齐场景 SEA_LEVEL=-0.62（地面 world y=2.63）。
 *
 * 用法：pnpm exec tsx scripts/build-villa-assets.ts
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { bakeSceneSnapshot } from "@gelatin/engine/bake";
import { loadGLB } from "@gelatin/engine/gltf";
import sharp from "sharp";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const GLB_PATH = resolve(process.env.VILLA_NOVA_GLB ?? "/tmp/villa-nova/Villa Nova/Villa Nova.glb");
const OUT_DIR = resolve(root, "static/reader3d/villa");
const TEX_DIR = resolve(OUT_DIR, "tex");
const LIFT = 2.63;

/** Lotlight Studio Asset licence 1.0（Villa Nova 1.3 原始 Licence.txt 全文）。 */
const LICENCE_TEXT = `Lotlight Studio    /    Asset licence    /    1.0

The recipient may use and modify these assets in any number of personal
or commercial games, applications, films and rendered works. Attribution
is welcome but optional. No additional royalties are due.

You may share the files privately with team members and contractors who
need them to work on your project. They may only use those copies for your
project and must remove them when their work on it ends.

You may distribute the models as integrated parts of a finished project.
You may not sell, share or sublicense them as standalone assets, include
them in a downloadable asset library or template, or make them available
for others to extract and reuse. These limits also apply to modified copies.

This licence is non-exclusive. It does not transfer ownership of the assets.
`;

const EXCLUDED_AREAS = new Set(["White sand cove"]);
/** White sand cove 里被我们保留的沙滩花箱道具（其余沙丘/植被/水面由融合海岸场景替代）。 */
const COVE_PROP_MATERIALS = new Set(["Coral blossom", "Bougainvillea"]);
const CORE_AREAS = new Set([
  "Foundations",
  "Seaside pavilion",
  "Cantilever and eaves",
  "Floating stair",
  "Living room",
  "Kitchen and dining",
  "Sundeck",
  "Infinity pool",
  "Sunset cabana",
  "Beach stair",
  "Arrival court",
  "Beach club",
]);
const ANNEX_AREAS = new Set(["Sunset suite", "Sunrise suite", "Sunset bath", "Sunrise bath"]);
const TRANSPARENT_MATERIALS = new Set(["Clear glass", "Sea silk", "Smoke glass", "Infinity water"]);

type Vec3 = [number, number, number];
interface RawMaterial {
  id?: string;
  name?: string;
  color?: number[];
  opacity?: number;
  metallic?: number;
  roughness?: number;
  emissive?: number[];
  emissiveIntensity?: number;
  alphaMode?: string;
  doubleSided?: boolean;
  baseColorTexture?: { textureName?: string; scale?: number };
  normalTexture?: { textureName?: string; scale?: number };
  metallicRoughnessTexture?: { textureName?: string };
  occlusionTexture?: { textureName?: string };
  emissiveTexture?: { textureName?: string };
}
interface RawObject {
  id?: string;
  name: string;
  material?: RawMaterial;
  materialIndex?: number;
  mesh: {
    positions: ArrayLike<number>;
    normals?: ArrayLike<number>;
    uvs?: ArrayLike<number>;
    indices?: ArrayLike<number>;
  };
  transform?: { pos?: number[]; rot?: number[]; scale?: number[] };
}
interface RawAsset {
  objects: RawObject[];
  materials: RawMaterial[];
  textures: Array<{
    index: number;
    name?: string;
    imageIndex?: number;
    bytes?: Uint8Array;
    mimeType?: string;
  }>;
  images: Array<{ index?: number; name?: string; bytes?: Uint8Array; mimeType?: string }>;
}

function areaOf(name: string): string {
  return name.split(" · ")[0] ?? name;
}

function transformPoint(pos: number[], p: number): Vec3 {
  const x = p[0] ?? 0;
  const y = p[1] ?? 0;
  const z = p[2] ?? 0;
  return [-(x + pos[0]!), y + pos[1]! + LIFT, -(z + pos[2]!)];
}

/** 烘焙后的世界变换：原始 GLB 对象均只有 translation；旋转 180° + 抬升 LIFT。 */
function rotatedTransform(transform: RawObject["transform"]): {
  pos: number[];
  rot: number[];
  scale: number[];
} {
  const pos = transform?.pos ?? [0, 0, 0];
  const scale = transform?.scale ?? [1, 1, 1];
  return { pos: [-pos[0]!, pos[1]! + LIFT, -pos[2]!], rot: [0, Math.PI, 0], scale: [...scale] };
}

function materialKeyOf(m: RawMaterial | undefined, fallbackIndex: number): string {
  return String(m?.id ?? m?.name ?? `material-${fallbackIndex}`);
}

async function main(): Promise<void> {
  await mkdir(TEX_DIR, { recursive: true });
  const buf = await readFile(GLB_PATH);
  const asset = (await loadGLB(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  )) as unknown as RawAsset;

  const included: RawObject[] = [];
  for (const object of asset.objects) {
    const area = areaOf(object.name);
    if (EXCLUDED_AREAS.has(area)) {
      // 白沙滩区的沙丘/棕榈林/海面由融合海岸（Ultra Water）替代；只保留沙盘花箱点缀。
      const matKey = materialKeyOf(
        object.material ?? asset.materials[object.materialIndex ?? 0],
        object.materialIndex ?? 0,
      );
      if (COVE_PROP_MATERIALS.has(matKey)) included.push(object);
      continue;
    }
    if (!CORE_AREAS.has(area) && !ANNEX_AREAS.has(area)) continue;
    included.push(object);
  }
  type PackName = "core-solid" | "core-double" | "annex-solid" | "annex-double";
  const opaqueByPack: Record<PackName, RawObject[]> = {
    "core-solid": [],
    "core-double": [],
    "annex-solid": [],
    "annex-double": [],
  };
  const opaqueCore: RawObject[] = [];
  const opaqueAnnex: RawObject[] = [];
  const transparent: RawObject[] = [];
  for (const object of included) {
    const mat = object.material ?? asset.materials[object.materialIndex ?? 0];
    const matKey = materialKeyOf(mat, object.materialIndex ?? 0);
    if (mat?.alphaMode === "BLEND" || TRANSPARENT_MATERIALS.has(matKey)) {
      if (TRANSPARENT_MATERIALS.has(matKey)) transparent.push(object);
      continue;
    }
    // 双面材质（布料/植物）单独打包：meshlet 运行时会为含双面材质的批次关闭背面/锥形剔除，
    // 单面批次保持 `cullMode:'back'` 以继续享受 cone cull 与背面剔除。
    const core = CORE_AREAS.has(areaOf(object.name)) || COVE_PROP_MATERIALS.has(matKey);
    if (mat?.doubleSided === true) opaqueByPack[core ? "core-double" : "annex-double"].push(object);
    else opaqueByPack[core ? "core-solid" : "annex-solid"].push(object);
    if (core) opaqueCore.push(object);
    else opaqueAnnex.push(object);
  }

  // ---- 贴图：按 textureName 去重，AVIF q60 ----
  const textureByName = new Map<string, { index: number; bytes?: Uint8Array; mimeType?: string }>();
  for (const texture of asset.textures) {
    if (!texture.name) continue;
    const image = texture.bytes ?? asset.images[texture.imageIndex ?? 0]?.bytes;
    if (!image) continue;
    if (!textureByName.has(texture.name)) {
      textureByName.set(texture.name, {
        index: texture.index,
        bytes: image,
        mimeType: texture.mimeType ?? asset.images[texture.imageIndex ?? 0]?.mimeType,
      });
    }
  }
  const usedTextureNames = new Set<string>();
  const collectTextures = (mat: RawMaterial): void => {
    for (const ref of [
      mat.baseColorTexture,
      mat.normalTexture,
      mat.metallicRoughnessTexture,
      mat.occlusionTexture,
      mat.emissiveTexture,
    ]) {
      if (ref?.textureName) usedTextureNames.add(ref.textureName);
    }
  };
  for (const object of [...opaqueCore, ...opaqueAnnex, ...transparent]) {
    const mat = object.material ?? asset.materials[object.materialIndex ?? 0];
    if (mat) collectTextures(mat);
  }
  const texStats: Array<{ name: string; file: string; bytes: number; sourceBytes: number }> = [];
  for (const name of [...usedTextureNames].sort()) {
    const source = textureByName.get(name);
    if (!source?.bytes) {
      console.warn(`[villa] texture ${name} not found in GLB`);
      continue;
    }
    const file = `${name.replace(/[^a-zA-Z0-9_.-]/g, "_")}.avif`;
    // sharp 的 avif 编码在 q60 已接近视觉无损；灰度 ORM / 法线贴图同样处理。
    const encoded = await sharp(Buffer.from(source.bytes))
      .avif({ quality: 60, effort: 3 })
      .toBuffer();
    await writeFile(resolve(TEX_DIR, file), encoded);
    texStats.push({ name, file, bytes: encoded.length, sourceBytes: source.bytes.byteLength });
  }
  const texUrl = (name: string | undefined): string | undefined =>
    name && usedTextureNames.has(name)
      ? `tex/${name.replace(/[^a-zA-Z0-9_.-]/g, "_")}.avif`
      : undefined;

  // ---- 材质 JSON（opaque 供 meshlet 自有材质；transparent 供主渲染器） ----
  const usedMaterialKeys = new Set<string>();
  const materialDefs: Record<string, Record<string, unknown>> = {};
  const toDefinition = (mat: RawMaterial, matKey: string): Record<string, unknown> => {
    const out: Record<string, unknown> = {
      id: matKey,
      name: matKey,
      color: [...(mat.color ?? [1, 1, 1])],
      roughness: mat.roughness ?? 1,
      metallic: mat.metallic ?? 0,
      doubleSided: mat.doubleSided === true,
    };
    if (mat.opacity != null && mat.opacity < 1) out.opacity = mat.opacity;
    if (mat.emissive && mat.emissive.some((v) => v > 0.0001)) {
      out.emissive = [...mat.emissive];
      out.emissiveIntensity = mat.emissiveIntensity ?? 1;
    }
    const base = texUrl(mat.baseColorTexture?.textureName);
    if (base) out.baseColorTexture = base;
    const normal = texUrl(mat.normalTexture?.textureName);
    if (normal) {
      // 引擎材质定义把 normalTexture 视作贴图源（URL 字符串或对象），法线强度走顶层 normalStrength。
      out.normalTexture = normal;
      const normalScale = mat.normalTexture?.scale;
      if (normalScale != null && normalScale !== 1) out.normalStrength = normalScale;
    }
    const mr = texUrl(mat.metallicRoughnessTexture?.textureName);
    if (mr) out.metallicRoughnessTexture = mr;
    const emissiveTex = texUrl(mat.emissiveTexture?.textureName);
    if (emissiveTex) out.emissiveTexture = emissiveTex;
    if (mat.alphaMode === "BLEND") {
      // 引擎的 REMOVED_MATERIAL_KEYS 包含 transparent（旧键会警告）；BLEND 只需 alphaMode + opacity。
      out.alphaMode = "BLEND";
      out.opacity = mat.opacity ?? 1;
      out.depthWrite = false;
    }
    return out;
  };
  const registerMaterial = (mat: RawMaterial, matKey: string): void => {
    if (materialDefs[matKey]) return;
    usedMaterialKeys.add(matKey);
    materialDefs[matKey] = toDefinition(mat, matKey);
  };
  for (const object of [...opaqueCore, ...opaqueAnnex, ...transparent]) {
    const mat = object.material ?? asset.materials[object.materialIndex ?? 0];
    if (!mat) continue;
    registerMaterial(mat, materialKeyOf(mat, object.materialIndex ?? 0));
  }
  // 透明材质不受 GLB 贴图引用策略影响：保留 Sea silk 贴图；泳池水用无贴图透明色。
  if (materialDefs["Infinity water"]) delete materialDefs["Infinity water"].baseColorTexture;
  if (materialDefs["Sea silk"]) {
    // 窗帘使用 linen/linenN/linenR；layer 数量 +1 仍在主场景 32 层以内。
    const silk = asset.materials.find((m) => materialKeyOf(m, 0) === "Sea silk");
    if (silk) materialDefs["Sea silk"] = toDefinition(silk, "Sea silk");
  }
  // materialOrder 保留 GLB 原始材质顺序（g4pack manifest.materials 同序），
  // 运行时据此用 scene.materials 下标直连 meshlet useSceneMaterials。
  const materialOrder = asset.materials.map((m, i) => materialKeyOf(m, i));
  await writeFile(
    resolve(OUT_DIR, "materials.json"),
    `${JSON.stringify({ format: 1, order: [...usedMaterialKeys], materialOrder, materials: materialDefs }, null, 1)}\n`,
  );

  // ---- 透明对象几何（烘焙到世界坐标，主渲染器以普通透明材质绘制） ----
  const transparentObjects: Array<{
    name: string;
    material: string;
    pack: "core" | "annex";
    vertexCount: number;
    indexCount: number;
    positionsOffset: number;
    normalsOffset: number;
    uvsOffset: number;
    indicesOffset: number;
  }> = [];
  const chunks: Buffer[] = [];
  let byteCursor = 0;
  const pushChunk = (typed: Float32Array | Uint32Array): number => {
    const offset = byteCursor;
    const bufChunk = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    // 4 字节对齐；float32/uint32 天然对齐，直接追加。
    chunks.push(bufChunk);
    byteCursor += bufChunk.byteLength;
    return offset;
  };
  for (const object of transparent) {
    const mat = object.material ?? asset.materials[object.materialIndex ?? 0];
    const matKey = materialKeyOf(mat, object.materialIndex ?? 0);
    const pack: "core" | "annex" = CORE_AREAS.has(areaOf(object.name)) ? "core" : "annex";
    const pos = object.transform?.pos ?? [0, 0, 0];
    const scale = object.transform?.scale ?? [1, 1, 1];
    const p = object.mesh.positions;
    const vertexCount = Math.floor(p.length / 3);
    const positions = new Float32Array(vertexCount * 3);
    for (let i = 0; i < vertexCount; i += 1) {
      const w = transformPoint(pos, [
        p[i * 3]! * scale[0]!,
        p[i * 3 + 1]! * scale[1]!,
        p[i * 3 + 2]! * scale[2]!,
      ]);
      positions[i * 3] = w[0];
      positions[i * 3 + 1] = w[1];
      positions[i * 3 + 2] = w[2];
    }
    let normals: Float32Array;
    if (object.mesh.normals && object.mesh.normals.length >= vertexCount * 3) {
      const n = object.mesh.normals;
      normals = new Float32Array(vertexCount * 3);
      for (let i = 0; i < vertexCount; i += 1) {
        normals[i * 3] = -n[i * 3]!;
        normals[i * 3 + 1] = n[i * 3 + 1]!;
        normals[i * 3 + 2] = -n[i * 3 + 2]!;
      }
    } else {
      normals = new Float32Array(vertexCount * 3);
      for (let i = 0; i < vertexCount; i += 1) normals[i * 3 + 1] = 1;
    }
    const sourceUvs = object.mesh.uvs;
    const uvs = new Float32Array(vertexCount * 2);
    for (let i = 0; i < vertexCount; i += 1) {
      uvs[i * 2] = sourceUvs?.[i * 2] ?? 0;
      uvs[i * 2 + 1] = sourceUvs?.[i * 2 + 1] ?? 0;
    }
    const sourceIndices = object.mesh.indices;
    const indexCount = sourceIndices ? sourceIndices.length : vertexCount;
    const indices = new Uint32Array(indexCount);
    for (let i = 0; i < indexCount; i += 1) {
      indices[i] = sourceIndices ? sourceIndices[i]! : i;
    }
    const positionsOffset = pushChunk(positions);
    const normalsOffset = pushChunk(normals);
    const uvsOffset = pushChunk(uvs);
    const indicesOffset = pushChunk(indices);
    transparentObjects.push({
      name: object.name,
      material: matKey,
      pack,
      vertexCount,
      indexCount,
      positionsOffset,
      normalsOffset,
      uvsOffset,
      indicesOffset,
    });
  }
  await writeFile(resolve(OUT_DIR, "transparent.bin"), Buffer.concat(chunks));
  await writeFile(
    resolve(OUT_DIR, "transparent.json"),
    `${JSON.stringify({ format: 1, objects: transparentObjects }, null, 1)}\n`,
  );

  // ---- CLOD g4pack：core / annex（含旋转+抬升后的世界变换） ----
  async function bakePack(
    name: PackName,
    objects: RawObject[],
  ): Promise<{
    objects: number;
    triangles: number;
    bytes: number;
    stats: Record<string, unknown>;
  }> {
    // 关键精度修复：meshlet 的 16-bit 量化按「局部网格包围盒」映射顶点；Villa 的对象网格是
    // 整栋建筑规模的坐标（如 Foundations 24×3.8×27m 的包围盒，高精度方向分辨率 27m/65536 ≈ 0.4mm，
    // 但地面/墙面若在 27m 范围里会丢到厘米~分米级）。把每个对象网格围绕其自身包围盒中心重定位
    // （顶点减去中心、平移加到 transform.pos），量化范围立即缩到对象自身尺寸，视觉精度大幅提升。
    const bakedObjects = objects.map((object) => {
      const mat = object.material ?? asset.materials[object.materialIndex ?? 0];
      const p = object.mesh.positions;
      let minX = Infinity,
        minY = Infinity,
        minZ = Infinity;
      let maxX = -Infinity,
        maxY = -Infinity,
        maxZ = -Infinity;
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i]!;
        const y = p[i + 1]!;
        const z = p[i + 2]!;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
      }
      const cx = Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
      const cy = Number.isFinite(minY) ? (minY + maxY) / 2 : 0;
      const cz = Number.isFinite(minZ) ? (minZ + maxZ) / 2 : 0;
      const centered = new Float32Array(p.length);
      for (let i = 0; i < p.length; i += 3) {
        centered[i] = p[i]! - cx;
        centered[i + 1] = p[i + 1]! - cy;
        centered[i + 2] = p[i + 2]! - cz;
      }
      const base = rotatedTransform(object.transform);
      // 原始网格坐标 p 先平移到局部中心 (p - c)，再施加旋转 180° 与平移。由于旋转为绕 Y 的
      // 180°（(x,y,z) -> (-x, y, -z)），中心在变换后的世界位移是 {pos: [-posX - cx? ...]}：
      // 世界点 = R * (p_centered + c) + pos，其中 R 为 180° Y 旋转；故 p_centered 顶点已按 R
      // 先烘焙到「旋转后坐标」？
      // 注意：bakeSceneSnapshot 会对网格应用 transform（R 旋转 + pos）。因此我们把顶点改为
      // R 前的局部中心化坐标 (p - c)，并把变换内平移更新为 R*c + pos。
      // R*c = (-cx, cy, -cz)，base.pos 是 [-posX, posY+LIFT, -posZ]，合并得 [-posX-cx, posY+LIFT+cy, -posZ-cz]。
      const shifted = {
        pos: [base.pos[0]! - cx, base.pos[1]! + cy, base.pos[2]! - cz],
        rot: base.rot,
        scale: base.scale,
      };
      return {
        id: object.name,
        name: object.name,
        mesh: { ...object.mesh, positions: centered },
        material: mat,
        transform: shifted,
        layer: "opaque",
        castShadow: true,
        receiveShadow: true,
      };
    });
    const baked = await bakeSceneSnapshot(
      {
        materials: asset.materials,
        objects: bakedObjects,
        lights: [],
        environment: {},
      } as never,
      {
        meshlets: true,
        includeGeometry: false,
        compress: "deflate-raw",
        loadWasm: true,
      } as never,
    );
    const bytes = baked.bytes as Uint8Array;
    await writeFile(resolve(OUT_DIR, `${name}.g4pack`), bytes);
    let triangles = 0;
    for (const object of objects) {
      const idx = object.mesh.indices;
      triangles += idx ? Math.floor(idx.length / 3) : Math.floor(object.mesh.positions.length / 9);
    }
    console.log(
      `[villa] ${name}: ${objects.length} objects, ${triangles} tris, ${(bytes.byteLength / 1048576).toFixed(2)} MiB, stats=${JSON.stringify(baked.stats)}`,
    );
    return {
      objects: objects.length,
      triangles,
      bytes: bytes.byteLength,
      stats: baked.stats as Record<string, unknown>,
    };
  }

  const packStats = {
    "core-solid": await bakePack("core-solid", opaqueByPack["core-solid"]),
    "core-double": await bakePack("core-double", opaqueByPack["core-double"]),
    "annex-solid": await bakePack("annex-solid", opaqueByPack["annex-solid"]),
    "annex-double": await bakePack("annex-double", opaqueByPack["annex-double"]),
  };
  const summarize = (names: PackName[]) => {
    const list = names.map((name) => packStats[name]);
    return {
      objects: list.reduce((sum, item) => sum + item.objects, 0),
      triangles: list.reduce((sum, item) => sum + item.triangles, 0),
      bytes: list.reduce((sum, item) => sum + item.bytes, 0),
    };
  };
  const coreStats = summarize(["core-solid", "core-double"]);
  const annexStats = summarize(["annex-solid", "annex-double"]);

  await writeFile(resolve(OUT_DIR, "LICENSE.txt"), LICENCE_TEXT);

  // ---- 资产内容版本号（URL ?v= 缓存失效用：不改文件名也能让旧包立即失效） ----
  const versionFiles = [
    "core-solid.g4pack",
    "core-double.g4pack",
    "annex-solid.g4pack",
    "annex-double.g4pack",
    "transparent.bin",
    "transparent.json",
    "materials.json",
    ...texStats.map((t) => `tex/${t.file}`),
  ].sort();
  const versionDigest = createHash("sha256");
  for (const rel of versionFiles) {
    versionDigest.update(rel);
    versionDigest.update(await readFile(resolve(OUT_DIR, rel)));
  }
  const assetVersion = versionDigest.digest("hex").slice(0, 12);

  // ---- manifest（体积/对象/许可说明） ----
  const manifest = {
    format: 1,
    version: assetVersion,
    source: "Lotlight Studio — Villa Nova 1.3 (Asset licence 1.0; integrated use only)",
    licence: "static/reader3d/villa/LICENSE.txt (Lotlight Studio Asset licence 1.0)",
    lift: LIFT,
    rotationY: Math.PI,
    areas: {
      excluded: [...EXCLUDED_AREAS],
      core: [...CORE_AREAS],
      annex: [...ANNEX_AREAS],
    },
    packs: { ...packStats, core: coreStats, annex: annexStats },
    transparent: {
      objects: transparentObjects.length,
      coreObjects: transparentObjects.filter((o) => o.pack === "core").length,
      annexObjects: transparentObjects.filter((o) => o.pack === "annex").length,
      triangles: Math.round(
        transparent.reduce((sum, o) => sum + (o.mesh.indices?.length ?? 0) / 3, 0),
      ),
      textureFree: ["Clear glass", "Smoke glass", "Infinity water"],
    },
    textures: texStats,
  };
  await writeFile(resolve(OUT_DIR, "manifest.json"), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(
    `[villa] textures ${texStats.length}: ${(texStats.reduce((s, t) => s + t.bytes, 0) / 1024).toFixed(0)} KiB AVIF (source ${(texStats.reduce((s, t) => s + t.sourceBytes, 0) / 1048576).toFixed(1)} MiB)`,
  );
  // 清理不再使用的旧贴图（例如 grit/sea almond 仅 mother cove 使用）
  const keepFiles = new Set(texStats.map((t) => t.file));
  const existing = await import("node:fs/promises").then((m) => m.readdir(TEX_DIR));
  for (const file of existing) {
    if (!keepFiles.has(file)) await rm(resolve(TEX_DIR, file), { force: true });
  }
}

await main();
