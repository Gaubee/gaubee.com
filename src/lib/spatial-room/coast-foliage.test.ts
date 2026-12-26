import { unpackCompactScatter } from "@gelatin/engine/core";
import { describe, expect, it } from "vitest";

import {
  buildFoliageTemplates,
  buildPalmCrownLods,
  foliageMaterialInput,
  foliageScatterLayer,
  packFoliageInstances,
  quatAxisAngle,
  quatEulerYawTilt,
  quatMul,
  quatNormalize,
  quatRotate,
} from "./coast-foliage";
import { createCoastFoliageAtlas, foliageAtlasTextureSource } from "./coast-foliage-atlas";
import { createCoastScene } from "./coast-scene";

describe("海岸写实植被图集与叶片卡片（阶段 1）", () => {
  it("程序化 512² RGBA 图集确定性、alpha 覆盖有效且透明区 RGB 填基色", () => {
    const a = createCoastFoliageAtlas();
    const b = createCoastFoliageAtlas();
    expect(a.width).toBe(512);
    expect(a.height).toBe(512);
    expect(Array.from(a.rgba)).toEqual(Array.from(b.rgba));
    // 棕榈羽状叶单元：细窄羽片在每行形成多段独立 alpha（不是整片宽叶），
    // 且中部覆盖率达到细长椰叶的留缝特征（0.30–0.64）。
    const palmCell = a.cells.palmFrond;
    let palmLit = 0;
    let rowRuns = 0;
    for (let y = 0; y < 256; y += 1) {
      let runs = 0;
      let solid = false;
      for (let x = 0; x < 128; x += 1) {
        const alpha = a.rgba[((palmCell.row * 256 + y) * 512 + palmCell.col * 128 + x) * 4 + 3]!;
        if (alpha > 128) palmLit += 1;
        if (alpha > 128 && !solid) runs += 1;
        solid = alpha > 128;
      }
      rowRuns += runs;
    }
    expect(palmLit / (128 * 256)).toBeGreaterThan(0.3);
    expect(palmLit / (128 * 256)).toBeLessThan(0.64);
    // 约 22 对羽片意味着中等高度的扫描行至少出现 5 段独立叶片（叶轴 + 两侧羽片间隙）。
    expect(rowRuns / 256).toBeGreaterThan(4);
    let opaque = 0;
    let partial = 0;
    let empty = 0;
    for (let i = 3; i < a.rgba.length; i += 4) {
      const alpha = a.rgba[i]!;
      if (alpha > 200) opaque += 1;
      else if (alpha > 16) partial += 1;
      else empty += 1;
      // 透明区域不出现黑边（RGB 已用单元格基色填充）。
      if (alpha === 0) {
        const r = a.rgba[i - 3]!;
        const g = a.rgba[i - 2]!;
        const bl = a.rgba[i - 1]!;
        expect(r + g + bl).toBeGreaterThan(20);
      }
    }
    expect(opaque).toBeGreaterThan(20_000);
    expect(partial).toBeGreaterThan(2_000);
    expect(empty).toBeGreaterThan(50_000);
    const coverage = (opaque + partial) / (512 * 512);
    expect(coverage).toBeGreaterThan(0.1);
    expect(coverage).toBeLessThan(0.7);
    // 8 个单元 UV 互不重叠且完整覆盖 4×2 网格。
    const cells = Object.values(a.cells);
    expect(cells.length).toBe(8);
    const seen = new Set<string>();
    for (const cell of cells) {
      expect(cell.u1).toBeGreaterThan(cell.u0);
      expect(cell.v1).toBeGreaterThan(cell.v0);
      seen.add(`${cell.col},${cell.row}`);
    }
    expect(seen.size).toBe(8);
    const source = foliageAtlasTextureSource(a);
    expect(source).toMatchObject({ width: 512, height: 512, srgb: true });
  });

  it("棕榈冠层与叶簇模板顶点/索引有效、无退化三角形且远景模板更轻", () => {
    const atlas = createCoastFoliageAtlas();
    const palm = buildPalmCrownLods(atlas);
    expect(palm.near.indexCount / 3).toBeGreaterThan(palm.far.indexCount / 3);
    expect(palm.near.vertexCount % 2).toBe(0);
    const templates = buildFoliageTemplates(atlas);
    for (const [name, mesh] of Object.entries({ ...palm, ...templates })) {
      expect(mesh.positions.length % 3, `${name} positions`).toBe(0);
      expect(mesh.normals.length).toBe(mesh.positions.length);
      expect(mesh.uvs.length / 2).toBe(mesh.vertexCount);
      expect(mesh.attributes.length).toBe(mesh.vertexCount * 4);
      expect(mesh.colors.length).toBe(mesh.vertexCount * 4);
      expect(mesh.indices.length % 3, `${name} index`).toBe(0);
      expect(mesh.vertexCount).toBe(mesh.positions.length / 3);
      expect(mesh.indexCount).toBe(mesh.indices.length);
      for (const v of mesh.positions) expect(Number.isFinite(v)).toBe(true);
      for (const v of mesh.uvs) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      let maxIndex = 0;
      for (const i of mesh.indices) maxIndex = Math.max(maxIndex, i);
      expect(maxIndex).toBeLessThan(mesh.vertexCount);
      // 无退化三角形（重复顶点）。
      let degenerate = 0;
      for (let t = 0; t < mesh.indices.length; t += 3) {
        const [a, b, c] = [mesh.indices[t]!, mesh.indices[t + 1]!, mesh.indices[t + 2]!];
        if (a === b || b === c || a === c) degenerate += 1;
      }
      expect(degenerate, `${name} degenerate`).toBe(0);
      // attributes[2] 是风摆权重，须随高度非递减且根部近 0、顶端近 1。
      let minSway = Infinity;
      let maxSway = -Infinity;
      for (let v = 0; v < mesh.vertexCount; v += 1) {
        const sway = mesh.attributes[v * 4 + 2]!;
        minSway = Math.min(minSway, sway);
        maxSway = Math.max(maxSway, sway);
        expect(mesh.attributes[v * 4 + 1]).toBe(1);
      }
      expect(minSway).toBeLessThan(0.2);
      expect(maxSway).toBeGreaterThan(0.8);
    }
    expect(templates.bushNear.indexCount / 3).toBeGreaterThan(templates.bushFar.indexCount / 3);
    expect(templates.seaGrapeNear.indexCount / 3).toBeGreaterThan(
      templates.seaGrapeFar.indexCount / 3,
    );
    expect(templates.canopyNear.indexCount / 3).toBeGreaterThan(templates.canopyFar.indexCount / 3);
  });

  it("四元数工具方向正确：yaw 旋转 +X 到 -Z（与引擎 qRot 同一右手约定），tilt 绕 X 抬升 +Z 上的叶尖", () => {
    const yaw = quatAxisAngle(0, 1, 0, Math.PI / 2);
    const rotated = quatRotate(yaw, [1, 0, 0]);
    expect(rotated[0]).toBeCloseTo(0, 5);
    expect(rotated[2]).toBeCloseTo(-1, 5);
    // qRot(q, v) 与引擎 WGSL: v + w*t + cross(q.xyz, t), t = 2*cross(q.xyz, v) 一致。
    const engineRot = (q: number[], v: number[]): number[] => {
      const [x, y, z, w] = q as [number, number, number, number];
      const [vx, vy, vz] = v as [number, number, number];
      const tx = 2 * (y * vz - z * vy);
      const ty = 2 * (z * vx - x * vz);
      const tz = 2 * (x * vy - y * vx);
      return [
        vx + w * tx + (y * tz - z * ty),
        vy + w * ty + (z * tx - x * tz),
        vz + w * tz + (x * ty - y * tx),
      ];
    };
    expect(quatRotate(yaw, [0.3, 0.5, -0.2])).toEqual(engineRot(yaw, [0.3, 0.5, -0.2]));
    const tilt = quatEulerYawTilt(Math.PI / 2, Math.PI / 2);
    const up = quatRotate(tilt, [0, 1, 0]);
    // 先绕本地 X 倾 +90°：+Y 指向 +Z（叶片外倾）；再绕世界 Y (+90°)：+Z 指向 +X。
    expect(up[0]).toBeCloseTo(1, 5);
    expect(up[1]).toBeCloseTo(0, 5);
    expect(up[2]).toBeCloseTo(0, 5);
    const composed = quatMul(quatNormalize(yaw), quatNormalize(tilt));
    expect(Math.hypot(...composed)).toBeCloseTo(1, 6);
    // 局部 +Z（叶片前弯方向）在倾角下朝下（叶尖下垂），与 addCard 的 forwardBend 约定一致。
    const forward = quatRotate(quatEulerYawTilt(0, Math.PI / 4), [0, 0, 1]);
    expect(forward[1]).toBeCloseTo(-Math.SQRT1_2, 5);
    expect(forward[2]).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it("compact scatter 打包保留位置/缩放/旋转/bend/seed/tint 并可按 32B 记录解包", () => {
    const positions = [1.5, 2.25, -3.5, -7.0, 0.5, 4.0];
    const scales = [0.8, 1.35];
    const quats = [...quatEulerYawTilt(0.7, 0), ...quatEulerYawTilt(2.1, 0.1)];
    const bends = [0.1, 0.24];
    const seeds = [0.25, 0.75];
    const tints = [0.9, 0.95, 0.8, 0.85, 0.9, 6.0];
    const packed = packFoliageInstances({ positions, scales, quats, bends, seeds, tints });
    expect(packed.count).toBe(2);
    expect(packed.records.byteLength).toBe(2 * 32);
    const records = unpackCompactScatter(packed.records);
    expect(records.length).toBe(2);
    expect(records[0]!.pos[0]).toBeCloseTo(1.5, 2);
    expect(records[0]!.pos[1]).toBeCloseTo(2.25, 2);
    expect(records[0]!.pos[2]).toBeCloseTo(-3.5, 2);
    expect(records[0]!.scale).toBeCloseTo(0.8, 2);
    expect(records[1]!.pos[0]).toBeCloseTo(-7.0, 2);
    expect(records[1]!.scale).toBeCloseTo(1.35, 2);
    // 8-bit bend/seed 量化（unpack 的 seed 是原始整数，着色器 scSeed 再除以 255），容差 1/255 量级。
    expect(records[0]!.bend).toBeCloseTo(0.1, 1);
    expect(records[1]!.bend).toBeCloseTo(0.24, 1);
    expect(records[0]!.seed / 255).toBeCloseTo(0.25, 2);
    expect(records[1]!.seed / 255).toBeCloseTo(0.75, 2);
    // RGB555 tint 量化。
    expect(records[0]!.tint![0]).toBeCloseTo(0.9, 1);
    expect(records[0]!.tint![2]).toBeCloseTo(0.8, 1);
    expect(records[1]!.tint![1]).toBeCloseTo(0.9, 1);
    // 空输入安全。
    const empty = packFoliageInstances({ positions: [], scales: [], quats: [] });
    expect(empty.count).toBe(0);
    expect(empty.records.byteLength).toBe(0);
  });

  it("叶片材质输入声明 alpha-cutout 双面 + 图集纹理 + 风摆，并保留 maxDistance=0 语义", () => {
    const atlas = createCoastFoliageAtlas();
    const input = foliageMaterialInput(atlas, { id: "leaf-test", wind: 0.4, windFreq: 1.2 });
    expect(input).toMatchObject({
      id: "leaf-test",
      alphaMode: "MASK",
      doubleSided: true,
      wind: 0.4,
      windFreq: 1.2,
      color: [1, 1, 1],
    });
    expect((input as { alphaCutoff: number }).alphaCutoff).toBeGreaterThan(0.2);
    expect((input as { baseColorTexture: { width: number } }).baseColorTexture.width).toBe(512);
    const layerAll = foliageScatterLayer({
      id: "far-all",
      mesh: buildPalmCrownLods(atlas).far,
      material: input,
      records: new ArrayBuffer(32),
      count: 1,
      castShadow: false,
      maxDistance: 0,
      leafLighting: true,
      receiveSkyMap: false,
    });
    expect(layerAll).toMatchObject({
      id: "far-all",
      maxDistance: 0,
      castShadow: false,
      leafLighting: true,
      receiveSkyMap: false,
    });
    expect("minDistance" in layerAll).toBe(false);
    expect("rangeFromOrigin" in layerAll).toBe(false);
    const layerRing = foliageScatterLayer({
      id: "far-ring",
      mesh: buildPalmCrownLods(atlas).far,
      material: input,
      records: new ArrayBuffer(32),
      count: 1,
      castShadow: false,
      minDistance: 38,
      rangeFromOrigin: true,
    });
    expect(layerRing).toMatchObject({ minDistance: 38, rangeFromOrigin: true });
  });

  it("海岸场景输出近/远距离环 LOD 散射层：同记录精确切换、无重复实例、统计与实际桶一致", () => {
    const coast = createCoastScene({ software: false });
    expect(coast.scatterLayers.length).toBe(17);
    const layers = new Map(coast.scatterLayers.map((layer) => [String(layer.id), layer]));
    const near = layers.get("coast-palm-crown-near")!;
    const far = layers.get("coast-palm-crown-far")!;
    const farAll = layers.get("coast-palm-crown-far-all")!;
    expect(near.maxDistance).toBe(38);
    expect(near.rangeFromOrigin).toBe(true);
    expect(near.castShadow).toBe(true);
    expect(far.minDistance).toBe(38);
    expect(far.rangeFromOrigin).toBe(true);
    expect(far.castShadow).toBe(false);
    expect(far.receiveSkyMap).toBe(false);
    expect(farAll.maxDistance).toBe(0);
    expect(farAll.rangeFromOrigin).toBeUndefined();
    for (const layer of coast.scatterLayers) {
      expect(layer.leafLighting).toBe(true);
      expect(layer.material).toBeDefined();
      expect(Number(layer.count)).toBeGreaterThan(0);
      const records = unpackCompactScatter(layer.records as ArrayBuffer);
      expect(records.length).toBe(layer.count);
    }
    // 17 层：7 个物种中灌木/海葡萄/三角梅没有远景独立桶（只有近桶距离环），因此没有 *-far-all 层。
    expect([...layers.keys()]).toEqual([
      "coast-palm-crown-near",
      "coast-palm-crown-far",
      "coast-palm-crown-far-all",
      "coast-bush-near",
      "coast-bush-far",
      "coast-sea-grape-near",
      "coast-sea-grape-far",
      "coast-bougainvillea-near",
      "coast-bougainvillea-far",
      "coast-dune-grass-near",
      "coast-dune-grass-far",
      "coast-dune-grass-far-all",
      "coast-upland-brush-near",
      "coast-upland-brush-far",
      "coast-canopy-near",
      "coast-canopy-far",
      "coast-canopy-far-all",
    ]);
    // 远景桶（maxDistance=0 的全量层 + upland-far 环）与统计 farInstances 一致，近/远环不重复计数。
    const farBucketLayers = [
      "coast-palm-crown-far-all",
      "coast-dune-grass-far-all",
      "coast-upland-brush-far",
      "coast-canopy-far-all",
    ];
    let countedFar = 0;
    for (const id of farBucketLayers) countedFar += Number(layers.get(id)!.count);
    expect(coast.foliage.farInstances).toBe(countedFar);
    expect(coast.foliage.nearInstances).toBe(
      Number(near.count) +
        Number(layers.get("coast-bush-near")!.count) +
        Number(layers.get("coast-sea-grape-near")!.count) +
        Number(layers.get("coast-bougainvillea-near")!.count) +
        Number(layers.get("coast-dune-grass-near")!.count) +
        Number(layers.get("coast-canopy-near")!.count),
    );
    // 每个近层都有一个同 records 的 far 环（min=38），保证 38m 处无缝切换。
    for (const [nearId, farId] of [
      ["coast-palm-crown-near", "coast-palm-crown-far"],
      ["coast-bush-near", "coast-bush-far"],
      ["coast-sea-grape-near", "coast-sea-grape-far"],
      ["coast-bougainvillea-near", "coast-bougainvillea-far"],
      ["coast-dune-grass-near", "coast-dune-grass-far"],
      ["coast-canopy-near", "coast-canopy-far"],
    ] as const) {
      expect(layers.get(farId)!.records, farId).toBe(layers.get(nearId)!.records);
      expect(layers.get(farId)!.count, farId).toBe(layers.get(nearId)!.count);
      expect(layers.get(farId)!.minDistance, farId).toBe(38);
    }
    expect(coast.foliage.instances).toBe(coast.foliage.nearInstances + coast.foliage.farInstances);
    expect(coast.foliage.triangles).toBeGreaterThan(100);
    expect(coast.foliage.species.split(",").length).toBe(7);
    // 确定性：再次构建统计与层配置一致。
    const again = createCoastScene({ software: false });
    expect(again.foliage).toEqual(coast.foliage);
    expect(again.scatterLayers.map((l) => `${String(l.id)}:${String(l.count)}`)).toEqual(
      coast.scatterLayers.map((l) => `${String(l.id)}:${String(l.count)}`),
    );
    coast.dispose();
    again.dispose();
  });
});
