import { describe, expect, it } from "vitest";

import { buildCoastBush, buildCoastCanopyTree, buildCoastPalm } from "./coast-flora";
import { COAST_GULL_COUNT, sampleCoastGullFlights } from "./coast-gulls";
import { buildCoastRock } from "./coast-rocks";
import { buildCoastTerrain, coastHeightAt, SEA_LEVEL } from "./coast-terrain";

describe("融合海岸地形与植被（Ultra Water 移植）", () => {
  it("露台垫层低于甲板、前方有干沙滩、再往前落入海水、后方升起山体", () => {
    expect(coastHeightAt(0, 0)).toBeLessThan(-0.2);
    expect(coastHeightAt(0, 0)).toBeGreaterThanOrEqual(-0.29);
    // 甲板前到水线之间保留可步行的干沙滩。
    expect(coastHeightAt(0, 6.5)).toBeGreaterThan(SEA_LEVEL + 0.05);
    expect(coastHeightAt(0, 20)).toBeLessThan(SEA_LEVEL - 0.1);
    expect(coastHeightAt(0, 60)).toBeLessThan(SEA_LEVEL - 3);
    // 露台背后是真实的火山山体，而非平面背景。
    expect(coastHeightAt(0, -45)).toBeGreaterThan(4);
    expect(Number.isFinite(coastHeightAt(-260, 210))).toBe(true);
    expect(Number.isFinite(coastHeightAt(300, 300))).toBe(true);
  });

  it("海岸地形网格覆盖露台两侧与远景山脉且顶点颜色有效", () => {
    const terrain = buildCoastTerrain(true);
    const pos = terrain.geometry.getAttribute("position");
    const col = terrain.geometry.getAttribute("color");
    const nor = terrain.geometry.getAttribute("normal");
    expect(terrain.triangleCount).toBeGreaterThan(20_000);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
      expect(Number.isFinite(col.getX(i))).toBe(true);
      expect(nor.getY(i)).toBeGreaterThan(0.2);
    }
    expect(minX).toBeLessThan(-400);
    expect(maxX).toBeGreaterThan(400);
    expect(minZ).toBeLessThan(-120);
    expect(maxZ).toBeGreaterThan(340);
    expect(maxY).toBeGreaterThan(30);
    expect(minY).toBeLessThan(SEA_LEVEL - 2);
  });

  it("玄武岩礁石与棕榈/灌木几何确定有效、无 NaN", () => {
    const rock = buildCoastRock(5, true);
    expect(rock.positions.length).toBeGreaterThan(600);
    expect(rock.indices.length % 3).toBe(0);
    expect(Array.from(rock.positions).every(Number.isFinite)).toBe(true);
    expect(Array.from(rock.normals).every(Number.isFinite)).toBe(true);
    expect(Math.max(...rock.colors)).toBeGreaterThan(0.2);

    for (const palm of [buildCoastPalm(false), buildCoastPalm(true)]) {
      expect(palm.positions.length).toBeGreaterThan(600);
      expect(palm.positions.length % 3).toBe(0);
      expect(palm.indices.length % 3).toBe(0);
      expect(Array.from(palm.positions).every(Number.isFinite)).toBe(true);
      expect(Array.from(palm.colors).every(Number.isFinite)).toBe(true);
    }
    const detailed = buildCoastPalm(true);
    const low = buildCoastPalm(false);
    expect(detailed.positions.length).toBeGreaterThan(low.positions.length * 3);

    const bush = buildCoastBush();
    expect(bush.positions.length).toBeGreaterThan(100);
    expect(Array.from(bush.positions).every(Number.isFinite)).toBe(true);
  });

  it("雨林冠层树几何与上游海鸥翱翔路线确定有效", () => {
    const tree = buildCoastCanopyTree(true);
    expect(tree.positions.length).toBeGreaterThan(600);
    expect(tree.indices.length % 3).toBe(0);
    expect(Array.from(tree.positions).every(Number.isFinite)).toBe(true);
    expect(Math.max(...tree.colors)).toBeLessThanOrEqual(1);
    expect(Math.max(...tree.colors)).toBeGreaterThan(0.2);

    const a = sampleCoastGullFlights(12.5);
    const b = sampleCoastGullFlights(12.5);
    expect(a.length).toBe(COAST_GULL_COUNT * 16);
    expect(Array.from(a)).toEqual(Array.from(b));
    for (let i = 0; i < COAST_GULL_COUNT; i += 1) {
      const k = i * 16;
      expect(Number.isFinite(a[k]! + a[k + 1]! + a[k + 2]!)).toBe(true);
      const fl = Math.hypot(a[k + 4]!, a[k + 5]!, a[k + 6]!);
      expect(fl).toBeCloseTo(1, 3);
      const ul = Math.hypot(a[k + 8]!, a[k + 9]!, a[k + 10]!);
      expect(ul).toBeCloseTo(1, 3);
      expect(Number.isFinite(a[k + 15]!)).toBe(true);
    }
    const c = sampleCoastGullFlights(13.4);
    expect(c[0]).not.toBe(a[0]);
  });
});

describe("上游 v2.0.3 程序化海鸥与鱼群", () => {
  it("海鸥网格与鱼群网格规模、范围和索引有效", async () => {
    const { buildGullMesh } = await import("./coast-gull-mesh");
    const { buildShoalMesh } = await import("./coast-shoal");
    const gull = buildGullMesh();
    expect(gull.vertexCount).toBe(10647);
    expect(gull.triangleCount).toBe(17862);
    expect(gull.indices.length % 3).toBe(0);
    expect(gull.vertices.byteLength).toBe(gull.vertexCount * 20);
    let gullMax = 0;
    for (let i = 0; i < gull.indices.length; i += 1) gullMax = Math.max(gullMax, gull.indices[i]!);
    expect(gullMax).toBeLessThan(gull.vertexCount);

    const shoal = buildShoalMesh();
    expect(shoal.vertexCount).toBe(570);
    expect(shoal.triangleCount).toBe(932);
    expect(shoal.indices.length % 3).toBe(0);
    let fishMax = 0;
    for (let i = 0; i < shoal.indices.length; i += 1)
      fishMax = Math.max(fishMax, shoal.indices[i]!);
    expect(fishMax).toBeLessThan(shoal.vertexCount);
    for (const value of shoal.vertices) expect(Number.isFinite(value)).toBe(true);
  });

  it("鱼群采样覆盖 3 群 45 尾且确定性、位于海面下", async () => {
    const { sampleCoastShoal, COAST_SHOAL_COUNT, COAST_SHOAL_SCHOOLS, SHOAL_SCHOOL_FISH } =
      await import("./coast-shoal");
    expect(COAST_SHOAL_SCHOOLS.length).toBe(3);
    expect(COAST_SHOAL_COUNT).toBe(45);
    const a = sampleCoastShoal(7.25);
    const b = sampleCoastShoal(7.25);
    expect(a.length).toBe(COAST_SHOAL_COUNT * 8);
    expect(Array.from(a)).toEqual(Array.from(b));
    for (let i = 0; i < a.length; i += 8) {
      expect(Number.isFinite(a[i]! + a[i + 1]! + a[i + 2]! + a[i + 3]!)).toBe(true);
      expect(Math.abs(a[i + 3]!)).toBeGreaterThan(0.1);
      expect(a[i + 1]!).toBeLessThan(-0.6);
    }
    const c = sampleCoastShoal(8.4);
    expect(c[0]).not.toBe(a[0]);
    expect(COAST_SHOAL_COUNT).toBe(COAST_SHOAL_SCHOOLS.length * SHOAL_SCHOOL_FISH);
  });
});
