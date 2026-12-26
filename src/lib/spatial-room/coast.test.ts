import { describe, expect, it } from "vitest";

import { buildCoastBush, buildCoastCanopyTree, buildCoastPalm } from "./coast-flora";
import { COAST_GULL_COUNT, sampleCoastGullFlights } from "./coast-gulls";
import { buildCoastRock } from "./coast-rocks";
import { buildCoastTerrain, coastHeightAt, SEA_LEVEL } from "./coast-terrain";

describe("融合海岸地形与植被（Ultra Water 移植）", () => {
  it("别墅沙盘保持干沙滩平盘、前方坡面入海、后方升起山体", () => {
    expect(coastHeightAt(0, 0)).toBeGreaterThan(0.04);
    expect(coastHeightAt(0, 0)).toBeLessThanOrEqual(0.1);
    expect(coastHeightAt(0, 8)).toBeGreaterThan(0.04);
    // 沙盘延伸至别墅前方，坡面之后落入海水。
    expect(coastHeightAt(0, 20)).toBeGreaterThan(SEA_LEVEL + 0.05);
    expect(coastHeightAt(0, 30)).toBeLessThan(SEA_LEVEL + 0.05);
    expect(coastHeightAt(0, 60)).toBeLessThan(SEA_LEVEL - 3);
    // 别墅背后是真实的火山山体，而非平面背景。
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

    // 上游 v2.0.3 refineJoints：近景礁石沿层理/节理缝细分并叠加 refine 风化，
    // 三角形数提升且仍为有效闭合索引（无 NaN、无越界顶点）。
    const refined = buildCoastRock(12, true, true);
    const plain = buildCoastRock(12, true);
    expect(refined.indices.length / 3).toBeGreaterThan(plain.indices.length / 3);
    expect(refined.indices.length % 3).toBe(0);
    expect(Array.from(refined.positions).every(Number.isFinite)).toBe(true);
    expect(Array.from(refined.normals).every(Number.isFinite)).toBe(true);
    expect(Math.max(...refined.indices)).toBeLessThan(refined.positions.length / 3);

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

describe("字段材质与上游 v2.0.3 植被/栈桥/瀑布/音景", () => {
  it("FieldMaterial 输出可被引擎字段路径消费的手写 WGSL 与唯一 hash", async () => {
    const { FieldMaterial } = await import("./coast-materials");
    const plain = new FieldMaterial({ id: "plain", roughness: 0.7 });
    const detailed = new FieldMaterial({
      id: "detail",
      roughness: 0.86,
      metallic: 0.1,
      doubleSided: true,
      wind: 0.34,
      windFreq: 1.2,
      detail: { scale: 0.5, colorAmount: 0.2, roughness: 0.9, bump: 0.04, tint: [0.9, 0.8, 0.7] },
    });
    const a = plain.toGelatin();
    const b = detailed.toGelatin();
    expect(a.fieldGraph).toBeTruthy();
    expect(b.fieldGraph).toBeTruthy();
    expect((a.fieldGraph as { hash: string }).hash).not.toBe(
      (b.fieldGraph as { hash: string }).hash,
    );
    expect((b.fieldGraph as { wgsl: string }).wgsl).toContain("fn g4_eval_material");
    expect((b.fieldGraph as { wgsl: string }).wgsl).toContain("height: f32");
    expect((b.fieldGraph as { wgsl: string }).wgsl).toContain("0.9");
    expect(b.wind).toBe(0.34);
    expect(b.windFreq).toBe(1.2);
    expect(b.doubleSided).toBe(true);
    expect(b.roughness).toBe(0.86);
    expect(b.metallic).toBe(0.1);
    expect(plain.textureSlots()).toEqual([]);
  });

  it("完整植被模板：棕榈三级 LOD、滨岸灌丛/海葡萄/沙丘草/高地灌木/海岸树/云林 LOD", async () => {
    const flora = await import("./coast-flora");
    const meshes = {
      palmClose: flora.buildCoastPalm(true, true),
      palmMid: flora.buildCoastPalm(true, false),
      palmLow: flora.buildCoastPalm(false, false),
      bush: flora.buildCoastBush(true),
      seaGrape: flora.buildCoastSeaGrape(true),
      grassNear: flora.buildCoastDuneGrass(true),
      grassFar: flora.buildCoastDuneGrass(false),
      upland: flora.buildCoastUplandBrush(true),
      coastalNear: flora.buildCoastCoastalTree(true),
      cloud0: flora.buildCoastCloudForest(0),
      cloud1: flora.buildCoastCloudForest(1),
      cloud2: flora.buildCoastCloudForest(2),
    };
    const counts: Record<string, number> = {};
    for (const [name, mesh] of Object.entries(meshes)) {
      counts[name] = mesh.positions.length / 3;
      expect(mesh.positions.length % 3, name).toBe(0);
      expect(mesh.indices.length % 3, name).toBe(0);
      expect(mesh.sway, `${name} sway`).toBeTruthy();
      expect(mesh.sway!.length, `${name} sway length`).toBe(mesh.positions.length / 3);
      expect(mesh.colors.length).toBe(mesh.positions.length);
      for (let i = 0; i < mesh.positions.length; i += 1) {
        expect(Number.isFinite(mesh.positions[i]!), `${name} pos`).toBe(true);
        expect(Number.isFinite(mesh.normals[i]!), `${name} normal`).toBe(true);
        expect(mesh.colors[i]!, `${name} color`).toBeGreaterThanOrEqual(0);
        expect(mesh.colors[i]!, `${name} color`).toBeLessThanOrEqual(1);
      }
      for (let i = 1; i < mesh.sway!.length; i += 11) {
        expect(mesh.sway![i]!).toBeGreaterThanOrEqual(0);
        expect(mesh.sway![i]!).toBeLessThanOrEqual(1);
      }
    }
    expect(counts.palmClose!).toBeGreaterThan(counts.palmMid!);
    expect(counts.palmMid!).toBeGreaterThan(counts.palmLow!);
    expect(counts.cloud2!).toBeGreaterThan(counts.cloud1! * 10);
    expect(counts.cloud1!).toBeGreaterThan(counts.cloud0!);
    expect(counts.cloud2!).toBeGreaterThan(10_000);
  });

  it("钓鱼栈桥（上游 pier 移植）：简化/完整模式、正向色与弧形桥轴", async () => {
    const pier = await import("./coast-pier");
    const simple = pier.buildCoastPier(coastHeightAt, true);
    const full = pier.buildCoastPier(coastHeightAt, false);
    expect(simple.positions.length / 3).toBe(4454);
    expect(full.positions.length / 3).toBeGreaterThan(24_000);
    expect(full.indices.length % 3).toBe(0);
    for (const geometry of [simple, full]) {
      expect(Math.min(...geometry.colors)).toBeGreaterThan(0);
      expect(Math.max(...geometry.colors)).toBeLessThanOrEqual(1);
      expect(Array.from(geometry.positions.subarray(0, 300)).every(Number.isFinite)).toBe(true);
      expect(Math.min(...geometry.positions)).toBeGreaterThan(-30);
    }
    expect(pier.coastPierPiles.length).toBe(22);
    const start = pier.pierFrame(0);
    const end = pier.pierFrame(1);
    expect(start.z).toBe(pier.COAST_PIER.z0);
    expect(end.z).toBeCloseTo(pier.COAST_PIER.z0 + pier.COAST_PIER.dz, 6);
    expect(start.x).toBeGreaterThan(12);
    expect(end.x).toBeGreaterThan(start.x);
    expect(pier.coastPierDistance(end.x, end.z)).toBeCloseTo(0, 3);
    expect(pier.coastPierDistance(30, -10)).toBeGreaterThan(15);
  });

  it("瀑布水帘/水雾网格与着色器有效", async () => {
    const wf = await import("./coast-waterfall");
    const mesh = wf.buildCoastWaterfallMesh();
    expect(mesh.vertexCount).toBe(353);
    expect(mesh.triangleCount).toBe(548);
    expect(mesh.curtainTriangles).toBe(520);
    expect(mesh.mistTriangles).toBe(28);
    expect(mesh.indices.length).toBe(mesh.triangleCount * 3);
    for (let i = 0; i < mesh.indices.length; i += 1) {
      expect(mesh.indices[i]!).toBeLessThan(mesh.vertexCount);
    }
    for (const value of mesh.vertices) expect(Number.isFinite(value)).toBe(true);
    expect(mesh.bounds.min[0]).toBeGreaterThanOrEqual(wf.COAST_WATERFALL.centerX - 1.8);
    expect(mesh.bounds.max[0]).toBeLessThanOrEqual(wf.COAST_WATERFALL.centerX + 1.8);
    expect(mesh.bounds.min[1]).toBeGreaterThanOrEqual(wf.COAST_WATERFALL.baseY - 0.05);
    expect(mesh.bounds.max[1]).toBeLessThanOrEqual(wf.COAST_WATERFALL.lipY + 0.05);
    expect(mesh.bounds.max[2]).toBeLessThan(25.5);
    expect(wf.WATERFALL_WGSL).toContain("vs_wf");
    expect(wf.WATERFALL_WGSL).toContain("fs_wf");
    // 导览视角站位必须留在别墅露台允许范围内。
    expect(wf.COAST_WATERFALL.view.position[0]).toBeGreaterThanOrEqual(-11.15);
    expect(wf.COAST_WATERFALL.view.position[0]).toBeLessThanOrEqual(11.15);
    expect(wf.COAST_WATERFALL.view.position[2]).toBeLessThanOrEqual(13.6);
  });

  it("环境音五层循环确定性合成、有限且具有可闻能量", async () => {
    const audio = await import("./coast-ambient-audio");
    expect(audio.AMBIENT_LAYER_NAMES).toEqual(["surf", "wind", "grove", "gull", "falls"]);
    let totalSamples = 0;
    for (const name of audio.AMBIENT_LAYER_NAMES) {
      const [left, right] = audio.buildAmbientLayer(name);
      expect(left.length, name).toBe(right.length);
      expect(left.length).toBeGreaterThan(100_000);
      totalSamples += left.length;
      let sum = 0;
      let peak = 0;
      for (let i = 0; i < left.length; i += 13) {
        const l = left[i]!;
        const r = right[i]!;
        expect(Number.isFinite(l) && Number.isFinite(r), name).toBe(true);
        sum += l * l;
        peak = Math.max(peak, Math.abs(l), Math.abs(r));
      }
      const rms = Math.sqrt(sum / Math.ceil(left.length / 13));
      expect(rms, `${name} rms`).toBeGreaterThan(0.006);
      expect(peak, `${name} peak`).toBeLessThanOrEqual(1);
    }
    expect(totalSamples).toBeGreaterThan(800_000);
    const [a] = audio.buildAmbientLayer("grove");
    const [b] = audio.buildAmbientLayer("grove");
    expect(a[200]).toBe(b[200]);
    expect(a[50_000]).toBe(b[50_000]);
    const player = new audio.CoastAmbientAudio();
    expect(player.enabled).toBe(true);
    expect(player.state).toBe("locked");
    expect(player.toggle()).toBe(false);
    expect(player.state).toBe("off");
    player.unlock();
    expect(player.state).toBe("off");
    expect(player.toggle()).toBe(true);
    expect(player.enabled).toBe(true);
    player.dispose();
  });

  it("书页自定义 pass 含单 mip 采样与两点/四点足迹着色器", async () => {
    const pass = await import("./page-surface-pass");
    expect(pass.PAGE_SURFACE_WGSL).toContain("fn vs_page");
    expect(pass.PAGE_SURFACE_WGSL).toContain("fn fs_page");
    expect(pass.PAGE_SURFACE_WGSL.match(/textureSample\(/g)?.length).toBe(4);
    expect(pass.PAGE_SURFACE_WGSL).not.toContain("textureSampleLevel");
  });

  it("植被模板无退化三角形：棕榈/云林/海岸树/灌木几何完整", async () => {
    const degenerateCount = (mesh: {
      positions: Float32Array;
      indices: Uint32Array;
    }): { total: number; degenerate: number } => {
      const { positions: p, indices } = mesh;
      let degenerate = 0;
      const total = indices.length / 3;
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i]! * 3;
        const b = indices[i + 1]! * 3;
        const c = indices[i + 2]! * 3;
        const ux = p[b]! - p[a]!;
        const uy = p[b + 1]! - p[a + 1]!;
        const uz = p[b + 2]! - p[a + 2]!;
        const vx = p[c]! - p[a]!;
        const vy = p[c + 1]! - p[a + 1]!;
        const vz = p[c + 2]! - p[a + 2]!;
        const cx = uy * vz - uz * vy;
        const cy = uz * vx - ux * vz;
        const cz = ux * vy - uy * vx;
        if (Math.hypot(cx, cy, cz) < 1e-9) degenerate += 1;
      }
      return { total, degenerate };
    };
    const flora = await import("./coast-flora");
    const templates = {
      palmLow: flora.buildCoastPalm(false),
      palmMid: flora.buildCoastPalm(true),
      palmClose: flora.buildCoastPalm(true, true),
      coastalNear: flora.buildCoastCoastalTree(true),
      coastalFar: flora.buildCoastCoastalTree(false),
      cloud0: flora.buildCoastCloudForest(0),
      cloud1: flora.buildCoastCloudForest(1),
      cloud2: flora.buildCoastCloudForest(2),
      bush: flora.buildCoastBush(),
      bushNear: flora.buildCoastBush(true, true),
      seaGrape: flora.buildCoastSeaGrape(true),
      seaGrapeNear: flora.buildCoastSeaGrape(true, true),
      grass: flora.buildCoastDuneGrass(true),
      upland: flora.buildCoastUplandBrush(true),
    };
    for (const [name, mesh] of Object.entries(templates)) {
      const stats = degenerateCount(mesh);
      expect(stats.total, `${name} triangles`).toBeGreaterThan(0);
      expect(stats.degenerate, `${name} degenerate triangles`).toBe(0);
    }
    // 近景 detail=2 模板（密集分段 + 撕裂叶缘）显著密于标准 detail=1。
    const bush = flora.buildCoastBush(true);
    const bushNear = flora.buildCoastBush(true, true);
    expect(bushNear.indices.length).toBeGreaterThan(bush.indices.length * 4);
    expect(bushNear.positions.length).toBeGreaterThan(bush.positions.length * 3);
    const grape = flora.buildCoastSeaGrape(true);
    const grapeNear = flora.buildCoastSeaGrape(true, true);
    expect(grapeNear.indices.length).toBeGreaterThan(grape.indices.length * 6);
  });

  it("完整档地形 256 段（约 13.1 万三角形），软件档保持低分段", () => {
    expect(buildCoastTerrain(false).triangleCount).toBe(256 * 256 * 2);
    expect(buildCoastTerrain(true).triangleCount).toBe(112 * 112 * 2);
  });

  it("渲染画质基线显式开启影院档全部基础参数，且环境更新不丢画质字段", async () => {
    const quality = await import("./render-quality");
    expect(quality.ROOM_RENDER_QUALITY).toMatchObject({
      preferredBackend: "webgpu",
      strictBackend: true,
      quality: "cinema",
      antialias: true,
      msaa: 4,
      taa: false,
      ssao: true,
      ssgi: true,
      ssr: true,
      shadows: true,
      shadowSize: 2048,
      anisotropy: 16,
      compactTextures: true,
      maxDpr: 2,
      drs: false,
      toneMapping: "agx",
    });
    const env = quality.coastEnvironment({
      sun: { dir: [-0.343, 0.597, 0.727], color: [1, 0.93, 0.82], intensity: 2.55 },
      ambientIntensity: 0.8075,
      fogDensity: 0.0011,
      waterLevel: -0.62,
      exposure: 0.62,
    });
    expect(env).toMatchObject({
      preset: "coastal",
      ssrStrength: 0.95,
      ssaoStrength: 0.85,
      ssgiStrength: 0.35,
      shadowStrength: 1.05,
      shadowAutoUpdate: false,
      exposure: 0.62,
      ambientIntensity: 0.8075,
      cloudCoverage: 0.36,
      fogDensity: 0.0011,
      fogHeightFalloff: 0.035,
    });
    expect(env.shadowBounds).toMatchObject({
      center: [0, 1.2, 14],
      left: -30,
      right: 30,
      bottom: -30,
      top: 30,
      back: 42,
      near: 0.5,
      far: 96,
      singleCascade: true,
    });
    expect(env.softboxes).toEqual([]);
    expect(env.windSpeed).toBe(11.5);
    // 暗色主题更新环境（仅变曝光/环境强度/太阳强度）也必须保留同一套画质常量。
    const dark = quality.coastEnvironment({
      sun: { dir: [-0.343, 0.597, 0.727], color: [1, 0.93, 0.82], intensity: 1.15 },
      ambientIntensity: 0.306,
      fogDensity: 0.0011,
      waterLevel: -0.62,
      exposure: 0.62,
    });
    for (const key of [
      "ssrStrength",
      "ssaoStrength",
      "ssgiStrength",
      "shadowStrength",
      "shadowAutoUpdate",
      "shadowBounds",
      "cloudCoverage",
      "skyZenith",
      "skyHorizon",
      "groundColor",
      "windSpeed",
      "windDir",
    ]) {
      expect(dark[key], key).toEqual(env[key]);
    }
  });

  it("软件档海岸场景包含完整景观组且规模可控", async () => {
    const scene = await import("./coast-scene");
    const coast = scene.createCoastScene({ software: true });
    expect(coast.stats.rockCount).toBe(12);
    expect(coast.stats.palmCount).toBeGreaterThan(30);
    expect(coast.stats.bushCount).toBeGreaterThan(80);
    expect(coast.stats.treeCount).toBeGreaterThan(20);
    const names = coast.root.children.map((child) => child.name);
    expect(names).toContain("ultra-water-fishing-pier");
    expect(names).toContain("ultra-water-flora-near");
    expect(names).toContain("ultra-water-flora-far");
    let triangles = 0;
    for (const child of coast.root.children) {
      const mesh = child as unknown as {
        geometry?: {
          index?: { count: number };
          getAttribute?: (name: string) => { count: number };
        };
      };
      const geometry = mesh.geometry;
      if (!geometry?.getAttribute) continue;
      const index = geometry.index;
      triangles += index ? index.count / 3 : geometry.getAttribute("position").count / 3;
    }
    expect(triangles).toBeLessThan(160_000);
    coast.dispose();
  });

  it("海岸按区域分块，CPU 视锥剔除会关闭视野外分块的网格可见性", async () => {
    const scene = await import("./coast-scene");
    const { Matrix4, Vector3 } = await import("./gelatin-math");
    const { PerspectiveCamera } = await import("./gelatin-scene");
    const coast = scene.createCoastScene({ software: true });
    expect(coast.cull.chunkCount).toBeGreaterThan(20);
    expect(coast.cull.visibleChunks).toBe(coast.cull.chunkCount);
    expect(coast.cull.visibleTriangles).toBe(coast.cull.totalTriangles);
    const viewProjection = (eye: [number, number, number], target: [number, number, number]) => {
      const camera = new PerspectiveCamera(60, 16 / 9, 0.05, 200);
      camera.position.set(eye[0], eye[1], eye[2]);
      camera.lookAt(new Vector3(target[0], target[1], target[2]));
      camera.updateMatrixWorld(true);
      const vp = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      return new Float32Array(vp.elements);
    };
    // 默认机位（室内朝海 +Z）：大量地形/植被分块在视锥外被剔除。
    coast.updateCull(viewProjection([2.55, 4.18, -4.3], [0, 1.5, 30]), 1.2);
    expect(coast.cull.visibleChunks).toBeGreaterThan(0);
    expect(coast.cull.visibleChunks).toBeLessThan(coast.cull.chunkCount);
    expect(coast.cull.visibleTriangles).toBeGreaterThan(0);
    expect(coast.cull.visibleTriangles).toBeLessThan(coast.cull.totalTriangles);
    const seawardVisible = coast.cull.visibleChunks;
    let visibleMeshes = 0;
    for (const child of coast.root.children) {
      const mesh = child as unknown as { visible?: boolean };
      if (mesh.visible === true) visibleMeshes += 1;
    }
    expect(visibleMeshes).toBeGreaterThanOrEqual(seawardVisible);
    // 回头看山体（-Z）：可见集合变化且仍少于全部分块。
    coast.updateCull(viewProjection([2.55, 4.18, -4.3], [0, 8, -60]), 1.2);
    expect(coast.cull.visibleChunks).not.toBe(seawardVisible);
    expect(coast.cull.visibleChunks).toBeLessThan(coast.cull.chunkCount);
    coast.dispose();
  });
});
