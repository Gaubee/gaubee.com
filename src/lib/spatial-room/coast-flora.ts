/**
 * 融合海岸热带植被（Ultra Water v2.0.3，MIT，src/scene/groves.js 移植）。
 * 模板几何体与上游一致：棕榈（远/中/近三级）、阔叶风栖灌丛（littoralLeaves：
 * 海葡萄 round / 厚丛 fan）、沙丘草（duneGrass/marram）、海岸树（coastalTree）、
 * 高地灌木（uplandBrush）与云林（cloudForest 0/1/2 三级 LOD）。
 *
 * 上游把云林的顶点色当作编码通道交给地形着色器解码；这里直接转成真实线性 RGB
 * （树皮棕色、绿色系叶片 + AO），从而能被通用顶点色字段材质直接渲染。
 * 保留 `leafUV`/`barkUV` 以外的全部颜色与法线，不输出 UV 通道（本场景不用纹理图集）。
 */
export interface CoastPlantGeometry {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  /** 风摆权重（0..1，按顶点高度推导）。 */
  sway?: Float32Array;
}

type Vec3 = [number, number, number];

function randomStream(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function createPlantBuilder(): {
  point(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    color: number[],
    light: number,
  ): number;
  quad(a: number, b: number, c: number, d: number): void;
  cap(a: number, b: number, c: number): void;
  mesh(): CoastPlantGeometry;
} {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const heights: number[] = [];
  function point(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    color: number[],
    light: number,
  ): number {
    const i = positions.length / 3;
    positions.push(x, y, z);
    const length = Math.hypot(nx, ny, nz) || 1;
    normals.push(nx / length, ny / length, nz / length);
    colors.push(color[0]! * light, color[1]! * light, color[2]! * light);
    heights.push(y);
    return i;
  }
  function quad(a: number, b: number, c: number, d: number): void {
    indices.push(a, b, c, c, d, a);
  }
  function mesh(): CoastPlantGeometry {
    const count = positions.length / 3;
    const sway = new Float32Array(count);
    let maxY = 0;
    for (let i = 0; i < count; i += 1) {
      const y = Math.max(0, heights[i]!);
      if (y > maxY) maxY = y;
    }
    for (let i = 0; i < count; i += 1) {
      const y = Math.max(0, heights[i]!) / Math.max(1e-3, maxY);
      sway[i] = Math.min(1, y * y * 0.92 + y * 0.08);
    }
    return {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      colors: new Float32Array(colors),
      indices: new Uint32Array(indices),
      sway,
    };
  }
  return {
    point,
    quad,
    cap: (a, b, c) => indices.push(a, b, c),
    mesh,
  };
}

/** 上游 palmBlade：每 5 段插入一次分叉（细节级），羽状叶随叶龄下垂并局部枯黄。 */
function palmBlade(
  geo: ReturnType<typeof createPlantBuilder>,
  blade: () => number,
  detailed: boolean,
  origin: number,
  age: number,
  dx: number,
  dz: number,
  size: number,
  lift: number,
  curl: number,
  twist: number,
  sweep: number,
  folded: number,
  width: number,
  green: number[],
): void {
  const count = detailed ? 30 - 5 * Math.round(2 * folded) : 8;
  const phase = 8.2 * age + 3.7 * dx;
  const fall = 0.18 + age * 0.71;
  const yellow = Math.max(0, age - 0.59);
  const bone = [green[0]! * 1.27, green[1]! * 1.04, green[2]! * 0.74];
  const widthScale = width * ((detailed ? 0.946 : 1.01) + 0.09 * dz + 0.13 * age);
  const downturn = 0.5 - age * 0.19;
  const joint = (t: number, side: number, sag: number, light: number, tip: number): number => {
    const fold = folded * (1 - 0.36 * t);
    const bow = Math.sin(t * Math.PI);
    const cross = side + sweep * t * t + 0.19 * bow * dz;
    const roll = twist * t + 0.17 * Math.sin(5 * t + phase);
    const height =
      11.14 -
      age * 0.43 +
      lift * t -
      curl * t * t -
      age * t ** 4 * 0.51 +
      side * roll +
      0.37 * fold * Math.abs(side) -
      sag;
    const sy = Math.sign(side) * (0.53 + 0.8 * fall - 0.93 * fold) - roll;
    const slope =
      (2 * curl * t +
        2.04 * age * t ** 3 -
        lift -
        (2 * sweep * t + 0.19 * Math.PI * dz * Math.cos(Math.PI * t)) * sy) /
      size;
    const dry = yellow * t * t * (0.35 + 0.65 * tip);
    const tint = !tip
      ? bone
      : [green[0]! + 0.145 * dry, green[1]! * (1 - dry * 0.5), green[2]! * (1 - 0.6 * dry)];
    const ao = (0.24 + 0.91 * Math.sqrt(t)) * (1 - 0.24 * age * (1 - t));
    return geo.point(
      origin + dx * size * t - dz * cross,
      height,
      dz * size * t + dx * cross,
      slope * dx - dz * sy,
      1,
      slope * dz + dx * sy,
      tint,
      ao * light,
    );
  };
  let prev = joint(0, 0, 0, 0.56, 0);
  let start = 0;
  for (let k = 1; k <= count; k += 1) {
    const t = k === count ? 1 : (k + (blade() - 0.5) * (detailed ? 0.56 : 0.23)) / count;
    const u = (start + t) * 0.5;
    const rib = joint(t, 0, 0, 0.82 + 0.19 * blade(), 0);
    const span = widthScale * Math.sin(Math.PI * u) ** (0.59 + 0.43 * folded);
    const axis = Math.sin(u * 16 + phase);
    for (const sign of [-1, 1]) {
      const tuft = Math.sin(u * 43 + phase + sign * 1.37);
      const split = detailed && k % 5 === (sign < 0 ? 2 : 4);
      const fraction = (0.87 + 0.24 * blade()) * (1 + 0.065 * axis * sign + 0.069 * tuft);
      const torn = detailed && age > 0.36 && blade() < age * 0.12;
      const w = span * fraction * (torn ? 0.31 + 0.32 * blade() : 1);
      const reach = Math.min(
        1.018 - u,
        w * (0.044 + 0.19 * u + 0.032 * axis * sign + 0.022 * tuft + 0.027 * blade()),
      );
      const droop =
        w *
        (downturn + 0.48 * fall + 0.18 * axis * sign + 0.31 * blade() + 0.071 * tuft) *
        (1 - folded);
      const value = 0.74 + 0.39 * blade() + 0.088 * tuft;
      const a = sign < 0 ? rib : prev;
      const b = sign < 0 ? prev : rib;
      if (split) {
        const f = 0.36 + 0.16 * blade();
        const half = (t - start) * (0.26 + 0.19 * blade());
        const fork = joint(u + reach * f, sign * w * f, droop * f * 0.87, value, f);
        const first = joint(u + reach - half, sign * w * 0.91, droop * 0.92, value * 0.89, 1);
        const last = joint(u + reach + half, sign * w, droop * 1.04, value, 1);
        geo.cap(a, b, fork);
        geo.cap(a, fork, sign < 0 ? last : first);
        geo.cap(fork, b, sign < 0 ? first : last);
      } else {
        geo.cap(a, b, joint(u + reach, sign * w, droop, value, 1));
      }
    }
    prev = rib;
    start = t;
  }
}

/** 细节级棕榈加强根系（18 条膝状根，从沙面隆起后向下扎入）。 */
function rootCollar(
  point: ReturnType<typeof createPlantBuilder>["point"],
  geo: ReturnType<typeof createPlantBuilder>,
  bend: (t: number) => number,
): void {
  const sides = 6;
  for (let i = 0; i < 18; i += 1) {
    const angle = i * 2.39996 + 0.13 * Math.sin(i * 7.7);
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const spread = 0.5 + 0.5 * Math.sin(7.99 * i);
    const curl = 0.049 * Math.cos(3.47 * i);
    const base = 0.063 + 0.03 * Math.cos(5.34 * i);
    const y0 = 0.068 + 0.103 * spread;
    const reach = 0.204 + 0.168 * spread;
    const rootX = bend((y0 + 0.5) / 11.5);
    let start: number | undefined;
    for (const t of [0, 0.26, 0.51, 0.74, 1]) {
      const s = 0.213 + reach * (t * (2 - t));
      const lateral = curl * Math.sin(5 * t);
      const y = y0 * (1 - 0.67 * t) - 0.74 * t * t * t;
      const r = base * (1 - 0.87 * t);
      const rise = 0.67 * y0 + 2.22 * t * t;
      const run = 2 * reach * (1 - t);
      const inv = 1 / Math.hypot(run, rise);
      const bright = (0.41 + 0.16 * spread) * (1 - 0.75 * t);
      let ring = 0;
      for (let k = 0; k <= sides; k += 1) {
        const a = (2 * Math.PI * (k % sides)) / sides;
        const cross = Math.sin(a);
        const radial = Math.cos(a);
        const u = radial * rise * inv;
        const ny = radial * run * inv;
        const nx = dx * u - dz * cross;
        const nz = dz * u + dx * cross;
        const p = point(
          rootX + dx * s - dz * lateral + r * nx,
          y + r * ny,
          dz * s + dx * lateral + r * nz,
          nx,
          ny,
          nz,
          [0.24, 0.186, 0.145],
          bright * (1 + 0.31 * radial),
        );
        if (k === 0) ring = p;
        else if (start !== undefined) geo.quad(start + k - 1, p - 1, p, start + k);
      }
      start = ring;
    }
    if (start !== undefined) {
      const capStart = start;
      for (let k = 1; k < sides - 1; k += 1) geo.cap(capStart, capStart + k, capStart + k + 1);
    }
  }
}

/** 上游 palmStem：弯曲树干、叶痕环与基部裙边。 */
function palmStem(
  geo: ReturnType<typeof createPlantBuilder>,
  bend: (t: number) => number,
  detailed: boolean,
  close: boolean,
): void {
  const sides = detailed ? 14 : 5;
  const heights = detailed
    ? [
        -0.59, 0.117, 0.432, 0.729, 0.773, 1.184, 1.23, 1.735, 1.778, 2.491, 2.534, 3.024, 3.065,
        3.818, 3.866, 4.904, 6.19, 7.605, 8.945, 10.06, 10.654, 11,
      ]
    : [-0.59, 0.36, 2.85, 5.97, 9.35, 11];
  const tone = [0.243, 0.189, 0.147];
  let prior = 0;
  for (let j = 0; j < heights.length; j += 1) {
    const h = heights[j]!;
    const t = Math.max(0, (h + 0.5) / 11.5);
    const old = detailed && j >= 3 && j <= 14;
    const scar = old ? Math.floor((j - 1) / 2) : j;
    const groove = old && j % 2 === 1;
    const lip = old && !groove;
    const radius = 0.245 - 0.118 * t + 0.2 * (1 - t) ** 10 + 0.19 * t ** 13;
    const taper = (0.118 + 2 * (1 - t) ** 9 - 2.47 * t ** 12) / 11.5;
    const axis =
      (3.45 - 2.68 * t + 1.351 * Math.cos(t * Math.PI) - 0.49 * Math.cos(t * 2 * Math.PI)) / 11.5;
    const light = j ? 0.82 + 0.177 * Math.min(1, h * 0.95) - 0.36 * t ** 7 : 0.28;
    const count = detailed && j < 2 ? 2 * sides : sides;
    let start = 0;
    for (let i = 0; i <= count; i += 1) {
      const a = (2 * Math.PI * (i % count)) / count;
      const x = Math.cos(a);
      const z = Math.sin(a);
      const swell = 0.039 * Math.cos(a * 2 + 0.28 * h) + 0.024 * Math.sin(3 * a - 0.59 * h);
      const flutes =
        Math.cos(5 * a + 0.38 * h) * (0.009 + 0.034 * (1 - t) ** 12) +
        0.091 * Math.cos(7 * a + 0.51 * h) * Math.max(0, 1 - Math.abs(h - 0.02) * 2.2);
      const chip =
        0.6 + 0.25 * Math.sin(a * 2 + scar * 1.87) + 0.14 * Math.cos(a * 5 - scar * 1.56);
      const r = radius * (1 + swell + flutes) + chip * (lip ? 0.006 : groove ? -0.005 : 0);
      const waviness = 0.024 * Math.sin(a + scar * 1.79) + 0.008 * Math.cos(3 * a - 0.7 * scar);
      const y = h + (j === 0 || j === heights.length - 1 ? 0 : waviness);
      const center = bend(Math.max(0, (y + 0.5) / 11.5));
      const ny = taper - x * axis + chip * (groove ? -0.128 : lip ? 0.048 : 0);
      const ageTone = 0.083 * Math.sin(a * 2.0 + 1.54 * h) + 0.061 * Math.cos(3 * a - 0.82 * h);
      const k = light * (1 - 0.24 * chip * Number(groove) + 0.073 * chip * Number(lip) + ageTone);
      const p = geo.point(center + x * r, y, z * r, x, ny, z, tone, k);
      if (i === 0) start = p;
      if (i && j) {
        if (detailed && j === 2) {
          const mid = prior + 2 * i - 1;
          geo.cap(mid - 1, p - 1, mid);
          geo.cap(p - 1, p, mid);
          geo.cap(mid, p, mid + 1);
        } else {
          geo.quad(prior + i - 1, p - 1, p, prior + i);
        }
      }
    }
    prior = start;
  }
  if (close) rootCollar(geo.point, geo, bend);
}

/**
 * 写实棕榈：上游 `palm(detailed, close)`。
 * - `buildCoastPalm(false)`：远景代理（486 顶点/338 三角形）
 * - `buildCoastPalm(true)`：中景细节（2352 顶点/2086 三角形）
 * - `buildCoastPalm(true, true)`：近景 + 根系（2982 顶点/3022 三角形）
 */
const PALM_BEND = (t: number): number =>
  3.45 * t - 1.34 * t * t + 0.43 * Math.sin(t * Math.PI) - 0.078 * Math.sin(t * Math.PI * 2);

/** 仅树干（阶段 1 写实叶片卡片替换旧多边形叶片后的棕榈骨架）。 */
export function buildCoastPalmTrunk(detailed = true, close = false): CoastPlantGeometry {
  const geo = createPlantBuilder();
  palmStem(geo, PALM_BEND, detailed, close);
  return geo.mesh();
}

/** 棕榈树冠卡片挂点（本地坐标，与 palmStem 的弯曲顶部一致）。 */
export function coastPalmCrownAnchor(): [number, number, number] {
  return [PALM_BEND(1), 11.14, 0];
}

export function buildCoastPalm(detailed = true, close = false): CoastPlantGeometry {
  const geo = createPlantBuilder();
  const random = randomStream(130);
  const blade = randomStream(239);
  const bend = PALM_BEND;
  palmStem(geo, bend, detailed, close);
  const fronds = 18;
  for (let j = 0; j < fronds; j += 1) {
    const age = j / (fronds - 1);
    const a = j * 2.39996 + random() * 0.39;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const size = 1.48 + 3.43 * Math.sin(age * 2.72) + random() * 0.39;
    const lift = 5.02 - 4.75 * age + random() * 0.93;
    const curl = 1.45 + 2.72 * age + random() * 0.85;
    const twist = (random() - 0.5) * 0.83;
    const sweep = (random() - 0.5) * 0.94;
    const folded = Math.max(0, 1 - age * 4.4);
    const width = (0.64 + random() * 0.27) * (1 - 0.6 * folded);
    const green =
      age > 0.95
        ? [0.163, 0.097, 0.032]
        : [
            0.029 + 0.042 * (1 - age) ** 2,
            0.074 + 0.064 * (1 - age) + 0.052 * random(),
            0.022 + 0.015 * age,
          ];
    palmBlade(
      geo,
      blade,
      detailed,
      bend(1),
      age,
      dx,
      dz,
      size,
      lift,
      curl,
      twist,
      sweep,
      folded,
      width,
      green,
    );
  }
  return geo.mesh();
}

/** 上游 leafTint：中脉暖色、叶缘偏冷、老叶带枯边。 */
function leafTint(color: number[], t: number, across: number, age: number): number[] {
  const edge = Math.min(1, Math.abs(across));
  const rib = (1 - edge) ** 4 * (1 - t * t);
  const wear = age * t ** 4;
  return [
    color[0]! * (1 + 0.68 * rib) + 0.061 * wear,
    color[1]! * (1 - 0.14 * edge - 0.22 * wear),
    color[2]! * (1 - 0.19 * rib - 0.26 * wear),
  ];
}

/** 上游 littoralLeaves：round=true 为海葡萄（宽圆叶），false 为滨岸扇叶厚丛。 */
function littoralLeaves(round: boolean, detail: number): CoastPlantGeometry {
  const geo = createPlantBuilder();
  const random = randomStream(round ? 2481 : 132);
  const colours = round
    ? [
        [0.034, 0.119, 0.046],
        [0.024, 0.085, 0.035],
        [0.071, 0.151, 0.051],
      ]
    : [
        [0.046, 0.136, 0.033],
        [0.084, 0.172, 0.045],
        [0.028, 0.088, 0.036],
      ];
  for (let j = 0; j < 3; j += 1) {
    const x = 0.37 * Math.cos(2.4 * j);
    const z = 0.37 * Math.sin(2.4 * j);
    const root = geo.point(x, -0.27, z, x, 0.4, z, colours[2]!, 0.09);
    for (let i = 0; i < (round ? 4 : 2); i += 1) {
      const age = (j + 0.66 * i) / 4;
      const a = round
        ? j * 2.13 + (i - 1.5) * 0.65 + random() * 0.22
        : j * 2.13 + (i - 0.5) * 1.09 + random() * 0.19;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const length = round ? 1.05 + 0.78 * random() + j * 0.12 : 1.22 + 0.27 * i + 0.77 * random();
      const tipY = round
        ? 0.58 + (1.12 - 0.22 * j) * random()
        : 1.63 - 0.24 * j - 0.77 * i + 0.53 * random();
      const arch = round ? 0.5 + 0.27 * random() : 0.64 + 0.3 * random();
      const width = round ? 0.162 + 0.102 * random() : 0.257 + 0.137 * random();
      const sweep = (random() - 0.5) * (round ? 0.38 : 0.61);
      const roll = (random() - 0.5) * 0.93;
      const seed = random();
      const ripple = seed * 6.28;
      const colour = colours[(i + 2 * j) % 3]!;
      const camber = round ? 0.24 : 0.33;
      const point = (t: number, side: number, torn = 0): number => {
        const v = Math.max(0, (t - 0.17) / 0.83);
        const fullness = Math.sin(Math.PI * v) ** (round ? 0.54 : 0.76);
        const w =
          side *
          width *
          Math.max((0.103 + 0.055 * seed) * (1 - t), fullness) *
          (1 +
            0.067 * Math.sin(12 * t + ripple + side * 2.4) +
            0.03 * Math.sin(27 * t - 2.11 * side));
        const offset = sweep * t * t + w;
        const tilt =
          roll * t +
          0.105 * Math.sin(7 * t + ripple) +
          0.115 * Math.sin(13 * t + ripple) * t +
          0.19 * torn;
        const hang = (0.067 + 0.24 * age) * t ** 4;
        const y =
          -0.27 +
          (tipY + 0.27) * t +
          4 * t * (1 - t) * arch +
          w * (tilt - (camber * w) / width) -
          hang;
        const across = (2 * camber * w) / width - tilt;
        const slope =
          ((8 * t - 4) * arch -
            tipY -
            0.27 +
            4 * (0.067 + 0.24 * age) * t ** 3 -
            w *
              (roll +
                0.735 * Math.cos(7 * t + ripple) +
                0.115 * Math.sin(13 * t + ripple) +
                1.495 * t * Math.cos(13 * t + ripple)) -
            2 * t * sweep * across) /
          length;
        const base = 0.11 + 0.89 * Math.min(1, t * 1.67);
        const occlusion = base * (0.85 + 0.21 * seed) * (1 - 0.19 * age) * (1 - 0.13 * side * side);
        const fray = Math.max(0, t - 0.65) * Math.abs(side) * (0.63 + age) + 0.91 * torn;
        const tint = [
          colour[0]! + age * 0.075 * t ** 5 + 0.105 * fray,
          colour[1]! * (1 - age * 0.42 * t ** 5 - 0.26 * fray),
          colour[2]! * (1 - 0.24 * fray),
        ];
        return geo.point(
          x + dx * t * length - dz * offset,
          y,
          z + dz * t * length + dx * offset,
          dx * slope - dz * across,
          1,
          dz * slope + dx * across,
          tint,
          occlusion,
        );
      };
      const tip = point(1, 0);
      if (detail === 2) {
        const rows = round
          ? [0.18, 0.25, 0.36, 0.47, 0.58, 0.69, 0.79, 0.89, 0.953]
          : [
              0.17, 0.2, 0.23, 0.265, 0.3, 0.35, 0.39, 0.435, 0.48, 0.525, 0.57, 0.616, 0.66, 0.705,
              0.75, 0.795, 0.84, 0.88, 0.92, 0.95, 0.973, 0.987,
            ];
        let l = root;
        let r = root;
        let m = root;
        for (let k = 0; k < rows.length; k += 1) {
          const t = rows[k]!;
          const mid = point(t, 0);
          const margin = (sign: number): number => {
            const nick = !round && k > 6 && k < 18 && (j * 4 + i + k + sign) % 13 === 0;
            return point(t, sign * (nick ? 0.805 : 1));
          };
          const left = margin(-1);
          const right = margin(1);
          if (k === 0) {
            geo.cap(root, left, mid);
            geo.cap(root, mid, right);
          } else {
            const tear = (side: number, from: number, to: number): boolean => {
              const open =
                !round &&
                k > 5 &&
                k < rows.length - 3 &&
                (k * 7 + i * 5 + j * 3 + side + 29) % 19 === 0;
              if (!open) return false;
              const prev = rows[k - 1]!;
              const span = t - prev;
              const base = prev + span * 0.26;
              const end = prev + span * 0.74;
              const cut = 0.18 + 0.29 * seed + 0.12 * age;
              const a = point(base, side, 0.36);
              const b = point(prev + span * 0.43, side * (1 - cut), 0.86);
              const c = point(end, side, 0.24);
              if (side < 0) {
                geo.cap(from, a, m);
                geo.cap(a, b, m);
                geo.cap(b, mid, m);
                geo.cap(b, c, mid);
                geo.cap(c, to, mid);
              } else {
                geo.cap(m, a, from);
                geo.cap(m, b, a);
                geo.cap(m, mid, b);
                geo.cap(mid, c, b);
                geo.cap(mid, to, c);
              }
              return true;
            };
            if (!tear(-1, l, left)) geo.quad(l, left, mid, m);
            if (!tear(1, r, right)) geo.quad(m, mid, right, r);
          }
          l = left;
          r = right;
          m = mid;
        }
        geo.cap(l, tip, m);
        geo.cap(m, tip, r);
      } else if (round) {
        const l = point(0.58, -1);
        const r = point(0.58, 1);
        geo.cap(root, l, r);
        if (detail === 0) geo.cap(l, tip, r);
        else {
          const a = point(0.89, -1);
          const b = point(0.89, 1);
          geo.quad(l, a, b, r);
          geo.cap(a, tip, b);
        }
      } else {
        const rows = detail ? [0.17, 0.3, 0.48, 0.57, 0.75, 0.84, 0.92] : [0.3, 0.57, 0.84];
        let l = root;
        let r = root;
        for (const t of rows) {
          const a = point(t, -1);
          const b = point(t, 1);
          if (l === root) geo.cap(root, a, b);
          else geo.quad(l, a, b, r);
          l = a;
          r = b;
        }
        geo.cap(l, tip, r);
      }
    }
  }
  return geo.mesh();
}

/** 滨岸扇叶厚丛（上游 thicket，detail true=1 / false=0；`dense` 为上游 photo 的 detail=2 近景版：密集分段 + 撕裂叶缘）。 */
export function buildCoastBush(detailed = true, dense = false): CoastPlantGeometry {
  return littoralLeaves(false, dense ? 2 : detailed ? 1 : 0);
}

/** 海葡萄（上游 seaGrape，detail true=1 / false=0；`dense` 为 detail=2 近景版）。 */
export function buildCoastSeaGrape(detailed = true, dense = false): CoastPlantGeometry {
  return littoralLeaves(true, dense ? 2 : detailed ? 1 : 0);
}

/** 沙丘草（上游 duneGrass(near) / marram）：细长叶片成簇微倾。 */
export function buildCoastDuneGrass(near = false): CoastPlantGeometry {
  const geo = createPlantBuilder();
  const random = randomStream(773);
  for (let i = 0; i < 16; i += 1) {
    const age = i / 15;
    const a = i * 2.39996 + random() * 0.43;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const h = 0.54 + random() * 0.29 - 0.19 * age;
    const root = 0.067 * age + 0.034 * random();
    const bend = 0.054 + 0.21 * age + 0.096 * random();
    const fall = 0.835 * age * age;
    const colour = random() > age * 0.56 ? [0.093, 0.174, 0.043] : [0.258, 0.217, 0.086];
    const twist = 1.44 * (random() - 0.5);
    const width = 0.006 + 0.008 * random();
    const seed = random();
    const rows = near ? 10 : 3;
    let left = 0;
    for (let j = 0; j <= rows; j += 1) {
      const t = j / rows;
      const r = root + bend * t * t;
      const angle = a + t * twist;
      const hh = h * (t + fall * t * (0.59 - t)) - 0.123;
      const w = width * (1 - t ** 1.4);
      const x = dx * r + 0.082 * t * t;
      const z = dz * r;
      const nx = Math.cos(angle);
      const nz = Math.sin(angle);
      const rise = h * (1 + fall * (0.59 - 2 * t));
      const sideSlope = -2 * t * (nx * (dx * bend + 0.082) + nz * dz * bend);
      const light = (0.81 + 0.33 * seed) * (0.032 + 1.13 * t * t * (2 - t));
      left = geo.point(x + nz * w, hh, z - nx * w, nx * rise, sideSlope, nz * rise, colour, light);
      if (j === rows) {
        geo.cap(left - 2, left - 1, left);
        break;
      }
      geo.point(x - nz * w, hh, z + nx * w, nx * rise, sideSlope, nz * rise, colour, light * 1.07);
      if (j) geo.quad(left - 2, left - 1, left + 1, left);
    }
  }
  return geo.mesh();
}

/** 高地灌木（上游 uplandBrush(detail)）。 */
export function buildCoastUplandBrush(detail = true): CoastPlantGeometry {
  const geo = createPlantBuilder();
  const rng = randomStream(73822);
  const green = [
    [0.012, 0.043, 0.014],
    [0.018, 0.056, 0.021],
    [0.046, 0.105, 0.026],
    [0.031, 0.083, 0.038],
  ];
  for (let j = 0; j < 11; j += 1) {
    const seed = rng();
    const a = j * 2.4 + 0.25 * seed;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const layer = j / 11;
    const reach = 0.63 + layer * 0.82 + 0.34 * rng();
    const top = 1.86 - 0.88 * layer + 0.42 * rng();
    const bend = 0.56 + 0.3 * seed;
    const shade = green[j % 4]!;
    const shift = 0.42 * (rng() - 0.5);
    const point = (t: number, w: number, h: number, turn: number, tone: number): number => {
      const u = t * reach;
      const v = w + shift * t * t;
      const y = -0.29 + t * (top * (2 - t) + 0.37) - bend * t * t * t + h;
      return geo.point(
        dx * u - dz * v,
        y,
        dz * u + dx * v,
        dx * (t - 0.4) - dz * turn,
        0.82,
        dz * (t - 0.4) + dx * turn,
        shade,
        tone,
      );
    };
    let m = point(0, 0, 0, 0, 0.18);
    const steps = detail ? 6 : 2;
    for (let k = 1; k <= steps; k += 1) {
      const t = k / steps;
      const branch = point(t, 0, 0, 0, 0.31 + 0.51 * t);
      for (const sign of [-1, 1]) {
        const spread = Math.cos(11 * j + 2 * k + sign);
        const w =
          sign * (0.16 + 0.33 * Math.sin(2.98 * t) + 0.086 * spread) * (detail ? 0.8 : 1.26);
        const h = 0.12 * spread;
        const tone = 0.31 + 0.62 * t + 0.08 * sign;
        const tip = point(t + 0.062, w, -0.11 + h, 0.64 * sign, tone);
        geo.cap(m, branch, tip);
        if (detail) {
          const flank = point(t - 0.047, w * 0.66, 0.01 + h, 0.34 * sign, tone - 0.18);
          geo.cap(m, tip, flank);
        }
      }
      m = branch;
    }
  }
  return geo.mesh();
}

/** 海岸树（上游 coastalTree(near)）：短干宽冠，叶簇贴近枝端。 */
export function buildCoastCoastalTree(near = true, foliage = true): CoastPlantGeometry {
  const geo = createPlantBuilder();
  const rng = randomStream(11021);
  const bark = [0.094, 0.064, 0.043];
  const stem: number[] = [];
  const ring = (
    x: number,
    y: number,
    z: number,
    r: number,
    axis: number | null,
    light: number,
  ): number => {
    const start = geo.point(x + r, y, z, 1, 0, 0, bark, light);
    for (let i = 1; i < 5; i += 1) {
      const a = i * 1.256637;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      geo.point(x + dx * r, y, z + dz * r, dx, 0.12, dz, bark, light);
    }
    if (axis !== null) {
      for (let i = 0; i < 5; i += 1) {
        const j = (i + 1) % 5;
        geo.quad(axis + i, axis + j, start + j, start + i);
      }
    }
    return start;
  };
  stem.push(ring(0, -0.47, 0, 0.186, null, 0.37));
  stem.push(ring(0.138, 0.49, 0.061, 0.116, stem[0]!, 0.57));
  stem.push(ring(0.047, 1.07, 0.139, 0.071, stem[1]!, 0.72));
  for (let k = 0; k < 9; k += 1) {
    const angle = k * 2.4;
    const reach = 0.48 + 0.66 * rng();
    const size = 0.63 + 0.39 * rng();
    const x = 0.18 + reach * Math.cos(angle);
    const z = reach * Math.sin(angle);
    const y = 1.42 + 0.74 * rng() - 0.42 * reach;
    const limb = near ? ring(0.38 * x + 0.16, 0.93, 0.51 * z, 0.059, stem[1]!, 0.43) : stem[1]!;
    ring(x, y, z, 0.035, limb, 0.67);
    if (!foliage) continue;
    const green = [
      [0.017, 0.071, 0.023],
      [0.063, 0.128, 0.026],
      [0.024, 0.09, 0.033],
      [0.048, 0.099, 0.017],
    ][k % 4]!;
    const base = geo.point(x, y - 0.093, z, 0, 1, 0, green, 0.17);
    for (let t = 0; t < (near ? 16 : 7); t += 1) {
      const a = angle + 2.4 * t;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const seed = 0.5 + 0.5 * Math.cos(a * 4.73);
      const h = (0.31 + 0.31 * seed) * size;
      const length = (0.62 + 0.41 * (1 - seed)) * size;
      const width = near ? 0.264 : 0.377;
      const light = 0.51 + 0.4 * seed;
      const leaf = (s: number, w: number, rise: number, c: number): number =>
        geo.point(
          x + dx * length * s - dz * width * w,
          y + h * rise,
          z + dz * length * s + dx * width * w,
          dx * (s - 0.35) - dz * w * 0.51,
          0.74,
          dz * (s - 0.35) + dx * w * 0.51,
          green,
          c,
        );
      const left = leaf(0.59, -1, 0.62, light);
      const right = leaf(0.68, 1, 0.51, light * 0.78);
      const tip = leaf(1, 0.17, 0.82 * seed - 0.32, light * 0.85);
      if (near) {
        const mid = leaf(0.66, 0, 1, light + 0.31);
        geo.quad(base, left, mid, right);
        geo.quad(mid, left, tip, right);
      } else {
        geo.quad(base, left, tip, right);
      }
    }
  }
  return geo.mesh();
}

// ---- 云林（上游 cloudForest，颜色由编码通道转为真实线性 RGB） ------------

function smooth01(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

/**
 * 把上游云林的编码顶点色转为真实线性 RGB（对齐上游 rainforest/leaf-light 的着色器解码）：
 * - 木本 `[-1-j/n, offset, -0.49]` → 深棕树皮（环向纤维与高度给出轻微明暗起伏）；
 * - 喷雾叶片 `[t, side-2, light*(0.57+0.54t)]` → 深绿到亮绿的活力映射 × 明度。
 */
function cloudForestColor(encoded: number[]): number[] {
  const [r, g, b] = encoded as [number, number, number];
  if (r < 0) {
    const fibre = -r - 1;
    const height = Math.max(0, g);
    // 树干基部略暗、越往上越受光；细枝（offset >= 2.4）稍亮。
    const tone = 0.62 + 0.3 * Math.min(1, height / 3.4);
    const fiber = 1 + 0.16 * Math.sin(fibre * Math.PI * 2) + 0.08 * Math.cos(fibre * 5.1);
    return [0.2 * tone * fiber, 0.148 * tone * fiber, 0.098 * tone * fiber];
  }
  const lightTerm = Math.max(0.05, Math.min(1.35, b));
  const vigor = smooth01((lightTerm - 0.41) / (1.42 - 0.41));
  return [
    (0.022 + (0.048 - 0.022) * vigor) * lightTerm,
    (0.08 + (0.132 - 0.08) * vigor) * lightTerm,
    (0.032 + (0.031 - 0.032) * vigor) * lightTerm,
  ];
}

/** 云林三层 LOD（上游 cloudForest(detail)：0=远景 198 三角形，1=中景 366，2=近景 10000）。 */
export function buildCoastCloudForest(detail: 0 | 1 | 2 = 1, foliage = true): CoastPlantGeometry {
  const g = createPlantBuilder();
  const close = detail === 2;
  const mid = detail >= 1;
  const rand = randomStream(17175);
  const botany = randomStream(11566);
  const tau = Math.PI * 2;
  function wood(
    a: Vec3,
    b: Vec3,
    ra: number,
    rb: number,
    n: number,
    offset = 0,
    flute = 0,
  ): number {
    const vx = b[0] - a[0];
    const vy = b[1] - a[1];
    const vz = b[2] - a[2];
    const length = Math.hypot(vx, vy, vz);
    const len = Math.hypot(vy, vx) || 1;
    const ux = vy / len;
    const uy = -vx / len;
    const wx = (uy * vz) / length;
    const wy = (-ux * vz) / length;
    const wz = len / length;
    let prev = 0;
    for (let j = 0; j <= n; j += 1) {
      const alpha = (j * tau) / n;
      const s = Math.sin(alpha);
      const c = Math.cos(alpha);
      const x = ux * c + wx * s;
      const y = uy * c + wy * s;
      const z = wz * s;
      const r = ra * (1 + flute * (0.5 + 0.5 * Math.cos(alpha * 5)));
      const ca = cloudForestColor([-1 - j / n, offset, -0.49]);
      const cb = cloudForestColor([-1 - j / n, offset + length, -0.68]);
      const i = g.point(a[0] + r * x, a[1] + r * y, a[2] + r * z, x, y, z, ca, 1);
      g.point(b[0] + rb * x, b[1] + rb * y, b[2] + rb * z, x, y, z, cb, 1);
      if (j) g.quad(prev, i, i + 1, prev + 1);
      prev = i;
    }
    return prev + 1 - 2 * n;
  }
  // 近景肩部弯曲枝干：沿二次曲线共享环，仰视也不露管端。
  function bough(p: Vec3, m: Vec3, q: Vec3): void {
    const sx = q[2] - p[2];
    const sz = p[0] - q[0];
    const s = Math.hypot(sx, sz) || 1;
    const ux = sx / s;
    const uz = sz / s;
    const c = m.map((v, j) => 2 * v - 0.5 * (p[j]! + q[j]!)) as Vec3;
    const n = 8;
    const steps = 6;
    let last = p;
    let v = 1.4;
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps;
      const h = 1 - t;
      const pos = p.map((a, j) => a * h * h + 2 * c[j]! * t * h + q[j]! * t * t) as Vec3;
      const tangent = p.map((a, j) => h * (c[j]! - a) + t * (q[j]! - c[j]!)) as Vec3;
      const [tx, ty, tz] = tangent;
      const bx = ty * uz;
      const by = tz * ux - tx * uz;
      const bz = -ty * ux;
      const norm = Math.hypot(bx, by, bz) || 1;
      const r = 0.019 + 0.037 * h * (1 + 0.28 * h) + 0.004 * Math.sin(t * Math.PI);
      v += Math.hypot(...(pos.map((a, j) => a - last[j]!) as Vec3));
      last = pos;
      for (let i = 0; i <= n; i += 1) {
        const angle = (tau * i) / n;
        const ca = Math.cos(angle);
        const sa = Math.sin(angle) / norm;
        const dx = ux * ca + bx * sa;
        const dy = by * sa;
        const dz = uz * ca + bz * sa;
        const col = cloudForestColor([-1 - i / n, v, -0.53 - 0.14 * t]);
        const index = g.point(
          pos[0] + r * dx,
          pos[1] + r * dy,
          pos[2] + r * dz,
          dx,
          dy,
          dz,
          col,
          1,
        );
        if (i && k) g.quad(index - n - 2, index - n - 1, index, index - 1);
      }
    }
  }
  const root: Vec3 = [0, -0.45, 0];
  const base: Vec3 = [0.019, 0.28, 0.017];
  const knuckle: Vec3 = [-0.102, 0.84, 0.036];
  const fork: Vec3 = [-0.084, 1.17, -0.114];
  let trunk = 0;
  if (!mid) trunk = wood(root, fork, 0.129, 0.072, 3);
  else {
    const n = close ? 15 : 5;
    wood(root, base, 0.174, 0.124, n, 0, 0.39);
    wood(base, knuckle, 0.124, 0.092, n, 0.72, 0.095);
    wood(knuckle, fork, 0.092, 0.075, n, 1.29);
    if (close) {
      for (let j = 0; j < 7; j += 1) {
        const a = (tau * j) / 7;
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        wood([0.07 * dx, 0.36, 0.07 * dz], [0.47 * dx, -0.51, 0.47 * dz], 0.075, 0.035, 5, 0.07);
      }
    }
  }
  function leaf(
    x: number,
    y: number,
    z: number,
    a: number,
    r: number,
    tan: number,
    light: number,
  ): void {
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const width = r * (0.19 + 0.095 * botany());
    const droop = 0.39 + 0.33 * botany();
    const hue: number[] = [
      0.018 + 0.018 * botany(),
      0.071 + 0.061 * botany(),
      0.021 + 0.026 * botany(),
    ];
    const seed = botany();
    const at = (t: number, side: number): number => {
      const bend = tan + droop * (0.5 - t);
      const u = width * side * (t < 0.5 ? 0.84 : 1);
      return g.point(
        x + r * dx * t - u * dz,
        y + r * (tan * t + droop * t * (1 - t) - 0.038 * Math.abs(side)),
        z + r * dz * t + u * dx,
        -dx * bend - 0.35 * side * dz,
        1,
        -dz * bend + 0.35 * side * dx,
        hue,
        light * (0.73 + 0.4 * t),
      );
    };
    const start = at(0, 0);
    const l = at(0.31, -1);
    const m = at(0.48, 0);
    const r0 = at(0.31, 1);
    const l1 = at(0.69, -0.83);
    const r1 = at(0.69, 0.83);
    const tip = at(1, 0);
    g.cap(start, l, m);
    g.cap(start, m, r0);
    g.cap(m, l, l1);
    g.cap(m, r1, r0);
    g.cap(m, l1, tip);
    g.cap(m, tip, r1);
    void seed;
  }
  function spray(
    origin: Vec3,
    a: number,
    length: number,
    tilt: number,
    light: number,
    width: number,
    count: number,
  ): void {
    const [x, y, z] = origin;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const slope = 0.35 + 0.19 * Math.cos(a * 5);
    const roll = 0.51 * Math.sin(a * 3.4);
    const rise = (t: number): number => length * t * (tilt + slope * (1 - t));
    const at = (t: number, side: number): number => {
      const bend = tilt + slope * (1 - 2 * t);
      const w = width * side;
      const enc = cloudForestColor([t, side - 2, light * (0.57 + 0.54 * t)]);
      return g.point(
        x + dx * length * t - dz * w,
        y + rise(t) + roll * w,
        z + dz * length * t + dx * w,
        dx * (0.44 - bend) - (0.4 * side - roll) * dz,
        0.72,
        dz * (0.44 - bend) + (0.4 * side - roll) * dx,
        enc,
        1,
      );
    };
    let left = at(0, -1);
    let right = at(0, 1);
    for (let i = 1; i <= count; i += 1) {
      const l = at(i / count, -1);
      const r = at(i / count, 1);
      g.quad(left, l, r, right);
      left = l;
      right = r;
    }
    if (close) {
      for (let i = 0; i < 8; i += 1) {
        const t = 0.09 + 0.104 * i + 0.073 * botany();
        const u = a + (i & 1 ? 1 : -1) * (0.49 + 0.84 * botany());
        const f = t * count;
        const atIdx = Math.floor(f);
        const a0 = rise(atIdx / count);
        const a1 = rise((atIdx + 1) / count);
        leaf(
          x + dx * length * t,
          y + a0 + (a1 - a0) * (f - atIdx),
          z + dz * length * t,
          u,
          (0.107 + 0.103 * botany()) * length,
          -0.64 + 0.99 * botany(),
          light * (0.63 + 0.45 * t),
        );
      }
    }
  }
  for (let i = 0; i < 6; i += 1) {
    const a = i * 2.39996 + 0.47 * rand();
    const reach = 0.19 + 0.16 * i + 0.16 * rand();
    const x = reach * Math.cos(a);
    const z = reach * Math.sin(a);
    const y = 2.55 - 0.15 * i + 0.24 * rand();
    const shoulder: Vec3 = [x * 0.62 - 0.117, y * 0.47 + 0.44, z * 0.57 - 0.12];
    const crown: Vec3 = [x, y, z];
    const start = i > 3 ? knuckle : fork;
    let end = 0;
    if (close) bough(start, shoulder, crown);
    else if (mid) {
      wood(start, shoulder, 0.056, 0.039, 3, 1.4);
      end = wood(shoulder, crown, 0.041, 0.019, 3, 2.08);
    } else {
      const anchor = trunk + 2 * (i % 3);
      const dx = Math.sin(a);
      const dz = -Math.cos(a);
      const edge = (p: Vec3, r: number, v: number): number => {
        const col = cloudForestColor([-1.5, v, -0.53]);
        return g.point(p[0] + dx * r, p[1], p[2] + dz * r, dz, 0.23, -dx, col, 1);
      };
      const elbow = edge(shoulder, -0.048, 2.08);
      edge(shoulder, 0.048, 2.08);
      end = edge(crown, -0.022, 2.65);
      edge(crown, 0.022, 2.65);
      g.quad(anchor, anchor + 2, elbow + 1, elbow);
      g.quad(elbow, elbow + 1, end + 1, end);
    }
    for (let j = 0; j < 4; j += 1) {
      if (!foliage) break;
      const az = a + 1.571 * j + 0.49 * rand();
      const d = 0.22 + 0.29 * rand();
      const point: Vec3 = [x + d * Math.cos(az), y + 0.54 * rand() - 0.32, z + d * Math.sin(az)];
      if (close) wood(crown, point, 0.023, 0.009, 4, 2.4);
      else {
        const k = mid ? end + 2 * (j % 3) : end;
        const tipCol = cloudForestColor([-1.5, 3.4, -0.57]);
        const tip = g.point(
          point[0],
          point[1],
          point[2],
          Math.cos(az),
          0.5,
          Math.sin(az),
          tipCol,
          1,
        );
        g.cap(k, k + (mid ? 2 : 1), tip);
      }
      for (let k = 0; k < 7; k += 1) {
        const phi = az + k * 2.39996 + 0.55 * rand();
        const span = 0.57 + 0.36 * rand();
        const tilt = 0.83 * rand() - 0.39 + 0.42 * Math.cos(4.53 * k);
        const reachLight = Math.min(
          1,
          Math.hypot(point[0] + 0.6 * Math.cos(phi), point[2] + 0.6 * Math.sin(phi)),
        );
        const exposure = Math.min(1.14, 0.33 + 0.56 * (point[1] - 1.77) + 0.31 * reachLight);
        const tone =
          (1.2 - 0.051 * i) * (0.49 + 0.77 * rand()) * (1 + 0.37 * tilt) * Math.max(0.38, exposure);
        const width = span * (0.28 + 0.17 * rand());
        if (k < (close ? 7 : mid ? 4 : 3))
          spray(point, phi, span, tilt, tone, width, close ? 3 : k === 3 ? 2 : 1);
      }
    }
  }
  return g.mesh();
}

/** 旧名保留兼容：冠层树映射到云林近景（含细节叶簇）。 */
export function buildCoastCanopyTree(detailed = true): CoastPlantGeometry {
  return buildCoastCloudForest(detailed ? 1 : 0);
}

export { leafTint };
