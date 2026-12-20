/**
 * 程序化海鸥网格（移植并改编自 Ultra Water v2.0.3 MIT `scripts/island/gull-body.mjs`
 * 与 `gull-wing.mjs`）：成年银鸥沿 `+X` 朝前、背侧 `+Y`、双翼沿 `±Z`；
 * 顶点 20 B（sint16x4 量化位置+材质、snorm16x4 法线+seed、unorm16x2 UV），索引 uint16。
 * 双翼在顶点着色器里由肩—肘—腕关节链弯曲，羽毛材质 id 0–20 驱动片元光照。
 */
type Tuple3 = [number, number, number];
type Row = [number, number, number, number];

const TWO_PI = Math.PI * 2;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// ---- body (millimetres -> metres) -----------------------------------------
const BODY: Row[] = [
  [-218, 1, 1, 2],
  [-207, 1, 6, 14],
  [-187, 1, 12, 25],
  [-161, 0, 19, 34],
  [-135, -1, 29, 42],
  [-109, -2, 42, 51],
  [-88, -3, 53, 59],
  [-62, -5, 63, 65],
  [-31, -6, 70, 69],
  [0, -7, 73, 71],
  [28, -8, 72, 69],
  [52, -9, 69, 65],
  [73, -9, 64, 60],
  [87, -8, 59, 55],
  [100, -4, 53, 49],
  [112, 5, 46, 43],
  [121, 16, 43, 39],
  [130, 27, 42, 37.5],
  [141, 35, 42.5, 39],
  [152, 41, 42.6, 40],
  [164, 44, 41, 39],
  [176, 45, 38, 35.5],
  [187, 45, 32, 30],
  [197, 45, 24, 23],
  [205, 44, 16, 15],
  [210, 43, 8, 7],
  [212, 43, 1, 1],
];
const UPPER: Row[] = [
  [191, 43, 10, 12],
  [202, 42.8, 8.6, 10.7],
  [210, 42.6, 7.7, 9.8],
  [220, 41.5, 6, 8.4],
  [232, 40.9, 5.6, 7.3],
  [241, 40, 5.7, 6.6],
  [247, 38.6, 6, 5.6],
  [252, 36, 6.4, 4.3],
  [255, 32.5, 6.4, 3.3],
  [257.2, 29.2, 5.1, 2.1],
  [258, 27, 2.8, 1],
  [258.2, 26.2, 0.7, 0.43],
];
const LOWER: Row[] = [
  [192, 29, 6.1, 11.6],
  [204, 29.5, 5.4, 10.4],
  [215, 30.5, 4.8, 9.3],
  [227, 30.1, 4.9, 7.8],
  [234, 28.4, 6.1, 7.4],
  [240, 27.7, 6.4, 6.5],
  [245, 28, 5.2, 5.8],
  [250, 28.5, 3.4, 4.2],
  [254, 28.7, 1.1, 2],
];
const SEAM: Row[] = [
  [193, 34, 0.81, 11.8],
  [205, 34.5, 0.84, 10.7],
  [216, 35.4, 0.81, 9.36],
  [228, 35.14, 0.76, 7.94],
  [237, 34.4, 0.73, 7.22],
  [244, 33.55, 0.68, 6.27],
  [250, 31.79, 0.67, 4.68],
  [254, 29.6, 0.39, 2.45],
];

const add = (a: Tuple3, b: Tuple3, k = 1): Tuple3 => [
  a[0] + k * b[0],
  a[1] + k * b[1],
  a[2] + k * b[2],
];
const sub = (a: Tuple3, b: Tuple3): Tuple3 => add(a, b, -1);
const cross = (a: Tuple3, b: Tuple3): Tuple3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v: Tuple3): Tuple3 => {
  const m = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / m, v[1] / m, v[2] / m];
};

function section(rows: Row[], x: number): Tuple3 {
  let k = 1;
  while (k < rows.length - 1 && rows[k]![0] < x) k += 1;
  const a = rows[Math.max(0, k - 1)]!;
  const b = rows[k]!;
  const l = rows[Math.max(0, k - 2)]!;
  const r = rows[Math.min(k + 1, rows.length - 1)]!;
  const h = b[0] - a[0];
  const t = clamp01((x - a[0]) / h);
  const s = 1 - t;
  const out: Tuple3 = [0, 0, 0];
  for (let i = 0; i < 3; i += 1) {
    out[i] =
      a[i + 1]! +
      (b[i + 1]! - a[i + 1]!) * t * t * (3 - 2 * t) +
      h *
        t *
        s *
        (((b[i + 1]! - l[i + 1]!) * s) / (b[0] - l[0]) -
          ((r[i + 1]! - a[i + 1]!) * t) / (r[0] - a[0]));
  }
  return out;
}

function surface(rows: Row[], x: number, a: number): Tuple3 {
  const [y, ry, rz] = section(rows, x);
  return [x, y + ry * Math.cos(a), rz * Math.sin(a)];
}

function skin(rows: Row[], x: number, a: number): [Tuple3, Tuple3] {
  const [, ry, rz] = section(rows, x);
  const v: Tuple3 = [0, -ry * Math.sin(a), rz * Math.cos(a)];
  const u = sub(
    surface(rows, Math.min(rows[rows.length - 1]![0], x + 0.12), a),
    surface(rows, Math.max(rows[0]![0], x - 0.12), a),
  );
  return [surface(rows, x, a), unit(cross(v, u))];
}

function profile(rows: Row[], x: number, y: number, side: number): [Tuple3, Tuple3] {
  const [cy, h] = section(rows, x);
  return skin(rows, x, side * Math.acos(Math.max(-1, Math.min(1, (y - cy) / h))));
}

// ---- wings ----------------------------------------------------------------
// z, leading edge, trailing edge of the arm, section half-thickness.
const BONES: Row[] = [
  [0.024, 0.095, -0.095, 0.021],
  [0.064, 0.089, -0.088, 0.021],
  [0.114, 0.074, -0.079, 0.02],
  [0.163, 0.066, -0.071, 0.018],
  [0.204, 0.07, -0.062, 0.016],
  [0.255, 0.087, -0.053, 0.014],
  [0.316, 0.116, -0.039, 0.013],
  [0.365, 0.135, -0.026, 0.011],
  [0.401, 0.141, -0.012, 0.01],
  [0.442, 0.132, -0.004, 0.008],
  [0.487, 0.112, 0.002, 0.006],
  [0.534, 0.083, 0.007, 0.004],
  [0.578, 0.049, 0.01, 0.0022],
  [0.609, 0.018, 0.013, 0.001],
];
function chord(z: number): [number, number, number] {
  let i = 1;
  while (i < BONES.length - 1 && z > BONES[i]![0]) i += 1;
  const a = BONES[i - 1]!;
  const b = BONES[i]!;
  const t = clamp01((z - a[0]) / (b[0] - a[0]));
  return [mix(a[1], b[1], t), mix(a[2], b[2], t), mix(a[3], b[3], t)];
}
function arch(x: number, z: number, side: number): number {
  const rise = 0.02 + 0.056 * Math.sin((Math.PI * z) / 0.756);
  const twist = 0.089 - 0.17 * clamp01((z - 0.37) * 3.05);
  return (
    rise + twist * x + side * 0.0031 * Math.sin(6.39 * z) + 0.008 * Math.sin((TWO_PI * z) / 0.79)
  );
}
function thickness(t: number, h: number): number {
  return 0.0003 + h * Math.sqrt(Math.max(0, 4 * t * (1 - t))) * (1.18 - 0.46 * t);
}
const HANDS: Row[] = [
  [-0.015, 0.328, -0.127, 0.423],
  [0.006, 0.341, -0.133, 0.452],
  [0.022, 0.353, -0.142, 0.486],
  [0.038, 0.365, -0.149, 0.522],
  [0.054, 0.377, -0.153, 0.565],
  [0.07, 0.39, -0.152, 0.611],
  [0.087, 0.401, -0.144, 0.657],
  [0.103, 0.412, -0.122, 0.696],
  [0.115, 0.424, -0.087, 0.714],
  [0.124, 0.436, -0.048, 0.703],
];

type VertexFn = (
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  material: number,
  u: number,
  v: number,
  seed: number,
) => number;
type TriangleFn = (i: number, j: number, k: number) => void;

export interface GullMeshData {
  vertices: Uint8Array;
  indices: Uint16Array;
  vertexCount: number;
  triangleCount: number;
  indexCount: number;
}

export function buildGullMesh(): GullMeshData {
  const STRIDE = 20;
  const HEADER = 20;
  const INSTANCE_FLOATS = 16;
  const budget = Math.floor(0.6 * 1024 * 1024);
  const raw = new ArrayBuffer(budget & ~3);
  const pos = new Int16Array(raw);
  const tags = new Uint16Array(raw);
  const corners = new Uint16Array(budget >> 1);
  let count = 0;
  let indices = 0;
  const quant = (v: number): number => Math.max(-32767, Math.min(32767, Math.round(v * 32767)));
  const un = (v: number): number => Math.max(0, Math.min(65535, Math.round(v * 65535)));
  const vertex: VertexFn = (x, y, z, nx, ny, nz, material, u, v, seed) => {
    if (
      !Number.isFinite(x + y + z + nx + ny + nz + material + u + v + seed) ||
      Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 1 ||
      !Number.isInteger(material) ||
      material < 0 ||
      material > 255 ||
      (count + 1) * STRIDE > raw.byteLength
    ) {
      throw new Error("Invalid gull vertex " + count);
    }
    const p = count * (STRIDE >> 1);
    pos[p] = quant(x);
    pos[p + 1] = quant(y);
    pos[p + 2] = quant(z);
    pos[p + 3] = material;
    pos[p + 4] = quant(nx);
    pos[p + 5] = quant(ny);
    pos[p + 6] = quant(nz);
    pos[p + 7] = quant(seed);
    tags[p + 8] = un(u);
    tags[p + 9] = un(v);
    count += 1;
    return count - 1;
  };
  const triangle: TriangleFn = (i, j, k) => {
    if ((i | j | k) < 0 || Math.max(i, j, k) >= count || indices + 3 > corners.length) {
      throw new Error("Invalid gull triangle " + indices / 3);
    }
    corners[indices++] = i;
    corners[indices++] = j;
    corners[indices++] = k;
  };

  buildGullBody(vertex, triangle);
  buildGullWings(vertex, triangle);
  if (!count || !indices) throw new Error("Empty gull mesh");
  void HEADER;
  void INSTANCE_FLOATS;
  return {
    vertices: new Uint8Array(raw.slice(0, STRIDE * count)),
    indices: corners.slice(0, (indices + 1) & ~1),
    vertexCount: count,
    triangleCount: Math.floor(indices / 3),
    indexCount: indices,
  };
}

function buildGullBody(vertex: VertexFn, triangle: TriangleFn): void {
  let seed = 0xa0641;
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const emit = (p: Tuple3, n: Tuple3, id: number, u: number, v: number, tone: number): number =>
    vertex(
      p[0] * 0.001,
      p[1] * 0.001,
      p[2] * 0.001,
      n[0],
      n[1],
      n[2],
      id,
      clamp01(u),
      clamp01(v),
      tone,
    );
  const quad = (a: number, b: number, c: number, d: number): void => {
    triangle(a, b, c);
    triangle(a, c, d);
  };
  const loft = (rows: Row[], columnCount: number, id: number): void => {
    const cache = new Map<number, number>();
    const first = rows[0]![0];
    const last = rows[rows.length - 1]![0];
    const tone = rand();
    const point = (i: number, j: number, material: number): number => {
      const key = (i * 64 + j) * 32 + material;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const x = rows[i]![0];
      let a = (TWO_PI * j) / columnCount;
      if (rows === BODY) {
        const reach = 0.23 + 1.22 * clamp01((107 - x) / 52) * clamp01((x + 206) / 60);
        const k = Math.min(j, columnCount - j);
        const sign = j > columnCount / 2 ? -1 : 1;
        a =
          sign *
          (k <= 6
            ? (reach * k) / 6
            : reach + ((Math.PI - reach) * (k - 6)) / (columnCount / 2 - 6));
      }
      const [p, n] = skin(rows, x, a);
      const u = (x - first) / (last - first);
      const index = emit(p, n, material, rows === BODY ? 1 - u : u, j / columnCount, tone);
      cache.set(key, index);
      return index;
    };
    for (let i = 1; i < rows.length; i += 1) {
      for (let j = 0; j < columnCount; j += 1) {
        const x = rows[i]![0];
        const mantle = x > -187 && x <= 100 && (j < 6 || j >= columnCount - 6);
        const m = rows === BODY ? (mantle ? 1 : x > 100 ? 12 : 0) : id;
        quad(point(i - 1, j, m), point(i - 1, j + 1, m), point(i, j + 1, m), point(i, j, m));
      }
    }
    for (const i of [0, rows.length - 1]) {
      const x = rows[i]![0];
      const y = rows[i]![1];
      const m = rows === BODY ? (i ? 12 : 0) : id;
      const cap = emit([x, y, 0], [i ? 1 : -1, 0, 0], m, i ? 1 : 0, 0.5, tone);
      for (let j = 0; j < columnCount; j += 1) {
        const a = point(i, j, m);
        const b = point(i, j + 1, m);
        if (i) triangle(cap, a, b);
        else triangle(cap, b, a);
      }
    }
  };
  loft(BODY, 32, 0);
  loft(UPPER, 16, 6);
  loft(LOWER, 14, 6);
  loft(SEAM, 10, 5);

  const oval = (
    rows: Row[],
    side: number,
    x: number,
    y: number,
    w: number,
    h: number,
    tilt: number,
    material: number,
    r0: number,
    r1: number,
    lift: number,
    bulge: number,
    samples = 16,
  ): void => {
    const tone = rand();
    const sample = (a: number, r: number): number => {
      const dx = w * r * Math.cos(a);
      const dy = h * r * Math.sin(a);
      const [p, n] = profile(rows, x + dx, y + dy + tilt * dx, side);
      const normal = unit(add(n, [r * Math.cos(a), r * Math.sin(a), 0], bulge * 0.32));
      return emit(
        add(p, n, lift + bulge * (1 - r * r)),
        normal,
        material,
        0.5 + 0.5 * r * Math.cos(a),
        0.5 + 0.5 * r * Math.sin(a),
        tone,
      );
    };
    const inside = r0
      ? Array.from({ length: samples }, (_, j) => sample((side * TWO_PI * j) / samples, r0))
      : null;
    const outside = Array.from({ length: samples }, (_, j) =>
      sample((side * TWO_PI * j) / samples, r1),
    );
    const centre = inside ? null : sample(0, 0);
    for (let i = 0; i < samples; i += 1) {
      const k = (i + 1) % samples;
      if (inside) quad(inside[i]!, outside[i]!, outside[k]!, inside[k]!);
      else triangle(centre!, outside[i]!, outside[k]!);
    }
  };
  for (const side of [-1, 1]) {
    const eye = (m: number, r0: number, r1: number): void =>
      oval(BODY, side, 173.6, 53.2, 7.46, 6.77, -0.018, m, r0, r1, 0.74, 1.51, 20);
    eye(5, 0.91, 1);
    eye(3, 0.763, 0.91);
    eye(2, 0.453, 0.763);
    eye(4, 0, 0.453);
    oval(BODY, side, 174.72, 54.83, 0.96, 1.16, 0, 9, 0, 1, 2.56, 0.23, 9);
    oval(UPPER, side, 215.9, 42.3, 4.27, 1.13, -0.077, 5, 0, 1, 0.24, 0.11);
    oval(LOWER, side, 240.9, 26.19, 6.51, 3.44, 0.14, 7, 0, 1, 0.31, 0.38);
  }

  const sheet = (
    stops: number[],
    across: number,
    material: number,
    sample: (t: number, v: number) => Tuple3,
  ): void => {
    const tone = rand();
    const points = stops.map((t) =>
      Array.from({ length: across + 1 }, (_, j) => sample(t, (2 * j) / across - 1)),
    );
    const grid = points.map((row, i) =>
      row.map((p, j) => {
        const along = sub(
          points[Math.min(stops.length - 1, i + 1)]![j]!,
          points[Math.max(i - 1, 0)]![j]!,
        );
        const span = sub(row[Math.min(j + 1, across)]!, row[Math.max(j - 1, 0)]!);
        return emit(p, unit(cross(along, span)), material, stops[i]!, j / across, tone);
      }),
    );
    for (let i = 1; i < grid.length; i += 1) {
      for (let j = 1; j <= across; j += 1) {
        quad(grid[i - 1]![j - 1]!, grid[i]![j - 1]!, grid[i]![j]!, grid[i - 1]![j]!);
      }
    }
  };
  // Twelve overlapping white rectrices; central pair reach farther aft.
  for (let i = 0; i < 12; i += 1) {
    const span = (i - 5.5) / 5.5;
    const outer = Math.abs(span);
    const width = 10.78 + 1.28 * rand();
    const reach = 181 - 21 * outer ** 1.65 + 2.62 * rand();
    const rise = 3.05 * rand() - 1.24;
    sheet([0, 0.19, 0.46, 0.71, 0.87, 0.946, 0.986, 1], 6, 10, (u, v) => {
      const shaft = span * (16 + u * (71 + 2.61 * Math.sin(Math.PI * u)));
      const shape = 0.48 + 0.52 * Math.sin(0.23 + 1.94 * u) - 0.6 * clamp01((u - 0.94) / 0.06);
      const edge = v * width * shape;
      const x = -149 - reach * u + 0.23 * edge * span;
      const y =
        3.6 -
        6.4 * outer -
        7.13 * u +
        4.2 * outer * u * u +
        rise * u +
        (1.15 - 1.92 * v * v + 0.53 * v * span) * u;
      return [x, y, shaft + edge];
    });
  }
  // White rump and upper tail coverts hide the bases of long feathers.
  for (const face of [-1, 1]) {
    for (let i = -4; i <= 4; i += 1) {
      const span = i / 4;
      const outer = Math.abs(span);
      const reach = 112 + 14 * rand() - 17 * outer;
      sheet([0, 0.43, 0.76, 0.93, 1], 4, 14, (u, v) => {
        const z =
          span * (23 + 23 * u) +
          face * v * (7 + 2.4 * Math.sin(u * Math.PI) - 5 * clamp01((u - 0.86) / 0.14));
        const y = face * (16 + 6.4 * (1 - u) - 11 * u + 1.9 * (1 - v * v) - 4.1 * outer) - 1.1;
        return [-132 - u * reach, y, z];
      });
    }
  }
  // Scapulars and feathered sides follow the body surface.
  for (const side of [-1, 1]) {
    for (let layer = 0; layer < 5; layer += 1) {
      const root = 76 - 41 * layer;
      for (let j = 0; j < 10; j += 1) {
        const angle = 0.105 + 0.259 * j + 0.042 * (rand() - 0.5);
        const start = root - 12.6 * rand() + 7.4 * Math.sin(j * 1.53 + layer);
        const length = 48 + 19 * rand() + 9 * (1 - j / 10);
        const span = 0.161 + 0.041 * rand();
        const material = j < 5 && layer < 4 ? 13 : 14;
        sheet([0, 0.54, 0.86, 1], 3, material, (u, v) => {
          const w =
            span * (0.66 + 0.34 * Math.sin(u * Math.PI) - 0.37 * clamp01((u - 0.82) / 0.18));
          const a = side * (angle + 0.058 * u - 0.084 * u * u) + w * v;
          const [p, n] = skin(BODY, start - length * u, a);
          const nap = j < 5 ? 1 : 0.45;
          return add(p, n, -1.96 * (1 - u) + nap * u * (1.13 + 0.83 * (1 - v * v)));
        });
      }
    }
  }

  type ToePoint = [number, number, number, number];
  const toe = (path: ToePoint[], material: number, ringCount = 6): void => {
    const tone = rand();
    const rings = path.map(([x, y, z, r], i) => {
      const axis = unit(
        sub(
          [
            path[Math.min(i + 1, path.length - 1)]![0],
            path[Math.min(i + 1, path.length - 1)]![1],
            path[Math.min(i + 1, path.length - 1)]![2],
          ],
          [
            path[Math.max(i - 1, 0)]![0],
            path[Math.max(i - 1, 0)]![1],
            path[Math.max(i - 1, 0)]![2],
          ],
        ),
      );
      const s = unit(cross(axis, [0, 1, 0]));
      const t = cross(axis, s);
      return Array.from({ length: ringCount }, (_, j) => {
        const a = (TWO_PI * j) / ringCount;
        const n = add(
          [s[0] * Math.cos(a), s[1] * Math.cos(a), s[2] * Math.cos(a)],
          [t[0] * Math.sin(a), t[1] * Math.sin(a), t[2] * Math.sin(a)],
        );
        return emit(add([x, y, z], n, r), n, material, i / (path.length - 1), j / ringCount, tone);
      });
    });
    for (let i = 1; i < rings.length; i += 1) {
      for (let j = 0; j < ringCount; j += 1) {
        const k = (j + 1) % ringCount;
        quad(rings[i - 1]![j]!, rings[i - 1]![k]!, rings[i]![k]!, rings[i]![j]!);
      }
    }
  };
  for (const side of [-1, 1]) {
    toe(
      [
        [-78, -33, side * 25, 7.5],
        [-111, -40, side * 24, 5.4],
        [-127, -38, side * 23, 4.45],
        [-155, -32, side * 21, 3.49],
        [-168, -29, side * 20, 4.08],
      ],
      8,
      8,
    );
    const tips: Tuple3[] = [];
    for (let j = -1; j <= 1; j += 1) {
      const end = -213 + 7 * Math.abs(j) + 2 * j;
      toe(
        [
          [-164, -29.3, side * 20, 2.49],
          [-186, -27.4, side * (20 + 6.6 * j), 1.97],
          [end, -24 + j, side * (20 + 10.5 * j), 1.42],
        ],
        8,
      );
      toe(
        [
          [end + 1.8, -24 + j, side * (20 + 10.5 * j), 1.29],
          [end - 2, -24.48 + j, side * (20 + 10.5 * j), 0.87],
          [end - 4.1, -26.04 + j, side * (20 + 10.5 * j), 0.26],
        ],
        11,
        5,
      );
      tips.push([end, -24 + j, side * (20 + 10.5 * j)]);
    }
    for (let j = 0; j < 2; j += 1) {
      sheet([0, 0.51, 1], 3, 15, (u, v) => {
        const f = 0.5 + 0.5 * side * v;
        const x = tips[j]![0] * (1 - f) + f * tips[j + 1]![0] + 3 + 4 * (1 - v * v);
        return [
          -169 + (x + 169) * u,
          -29.4 + u * (4.35 + j + f - 2 * (1 - v * v)),
          side * (20 + (j - 1 + f) * (1.55 + 8.63 * u)),
        ];
      });
    }
  }
}

function buildGullWings(vertex: VertexFn, triangle: TriangleFn): void {
  const shell = (
    mat: number,
    seed: number,
    nu: number,
    nv: number,
    sample: (u: number, v: number, top: number) => Tuple3,
  ): void => {
    const faces: number[][] = [];
    const along = (j: number): number => {
      const t = j / (nv - 1);
      return mat === 16 ? t : t * (2 - t);
    };
    let reversed = false;
    for (const top of [1, -1]) {
      const pts: Tuple3[] = [];
      const idx: number[] = [];
      for (let j = 0; j < nv; j += 1) {
        for (let i = 0; i < nu; i += 1) pts.push(sample(i / (nu - 1), along(j), top));
      }
      for (let j = 0; j < nv; j += 1) {
        for (let i = 0; i < nu; i += 1) {
          const k = j * nu + i;
          const n = cross(
            sub(pts[i ? k - 1 : k]!, pts[i === nu - 1 ? k : k + 1]!),
            sub(pts[j ? k - nu : k]!, pts[j === nv - 1 ? k : k + nu]!),
          );
          if (!i && !j && top === 1) reversed = n[1] < 0;
          const s = (n[1] < 0 ? -top : top) / (Math.hypot(n[0], n[1], n[2]) || 1);
          idx.push(
            vertex(
              pts[k]![0],
              pts[k]![1],
              pts[k]![2],
              n[0] * s,
              n[1] * s,
              n[2] * s,
              mat,
              i / (nu - 1),
              along(j),
              seed,
            ),
          );
        }
      }
      faces.push(idx);
    }
    const a = faces[0]!;
    const b = faces[1]!;
    const quad = (i: number, j: number, k: number, l: number): void => {
      if (reversed) {
        triangle(i, k, j);
        triangle(i, l, k);
      } else {
        triangle(i, j, k);
        triangle(i, k, l);
      }
    };
    for (let j = 0; j < nv; j += 1) {
      for (let i = 0; i < nu; i += 1) {
        const k = j * nu + i;
        if (i && j) {
          quad(a[k - nu - 1]!, a[k - nu]!, a[k]!, a[k - 1]!);
          quad(b[k - nu - 1]!, b[k - 1]!, b[k]!, b[k - nu]!);
        }
        if (i && j === 0) quad(a[k]!, a[k - 1]!, b[k - 1]!, b[k]!);
        if (i && j === nv - 1) quad(a[k - 1]!, a[k]!, b[k]!, b[k - 1]!);
        if (j && i === 0) quad(a[k - nu]!, a[k]!, b[k]!, b[k - nu]!);
        if (j && i === nu - 1) quad(a[k]!, a[k - nu]!, b[k - nu]!, b[k]!);
      }
    }
  };

  for (const side of [-1, 1]) {
    shell(16, 0.5, 9, 23, (u, v, top) => {
      const z = mix(0.024, 0.609, v);
      const [front, rear, h] = chord(z);
      const t = 0.5 - 0.5 * Math.cos(Math.PI * u);
      const x = mix(front, rear, t);
      return [x, arch(x, z, side) + top * thickness(t, h), side * z];
    });

    const feather = (
      mat: number,
      seed: number,
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      width: number,
      curve: number,
      layer: number,
      steps: number,
    ): void => {
      const length = Math.hypot(x1 - x0, z1 - z0) || 1;
      const dx = (z1 - z0) / length;
      const dz = (x0 - x1) / length;
      const nick = 0.0017 * Math.sin(seed * 53.8 + side * 2.1);
      const hand = mat === 19;
      const covert = mat === 18 || mat === 20;
      const outer = hand ? clamp01((seed - 0.3) * 1.45) : 0;
      const wear = Math.sin(34.3 * seed + 0.63 * side);
      const blunt = mix(covert ? 0.15 : 0.275, 0.086, outer) + 0.045 * wear;
      const tipShape = mix(9.7, 6.9, outer) + 1.14 * wear;
      shell(mat, seed, 3, steps, (u, v, top) => {
        const span = 2 * u - 1;
        const tip = blunt + (1 - blunt) * Math.sqrt(Math.max(0, 1 - v ** tipShape));
        const breadth = (0.63 + 0.37 * Math.min(1, 3 * v)) * tip;
        const offset = width * breadth * span * (1 - span * (hand ? 0.18 : 0.09));
        const x = mix(x0, x1, v) + 4 * curve * v * (1 - v) + dx * offset;
        const z = mix(z0, z1, v) + nick * v * v + dz * offset;
        let y = arch(x, z, side) + layer + nick * v * v;
        if (covert) {
          const [f, r, h] = chord(z);
          y += thickness(clamp01((f - x) / (f - r)), h) - (layer + 0.005) * (1 - v) * (1 - v);
        }
        const archRib = (1 - span * span) * (0.0018 + 0.0014 * (1 - v));
        const shaft = 0.00023 + 0.00091 * (1 - Math.abs(span)) * (1 - v * v);
        return [x, y + archRib + shaft * top, side * z];
      });
    };

    for (let i = 0; i < HANDS.length; i += 1) {
      const [x, z, a, b] = HANDS[i]!;
      const t = i / 9;
      feather(19, t, x, z, a, b, 0.025 - 0.004 * t, 0.005 + 0.035 * t * t, 0.0018 * t, 10);
    }
    for (let i = 0; i < 14; i += 1) {
      const t = i / 13;
      const z = 0.045 + 0.278 * t;
      const [front, rear] = chord(z);
      const wear = Math.cos(i * 2.11 + 0.33 * side);
      const endZ = 0.053 + 0.348 * t + 0.0028 * Math.sin(i * 1.76 + 0.48 * side);
      const back = -0.161 - 0.022 * Math.sin(Math.PI * t) + 0.037 * t * t + 0.0018 * wear;
      feather(
        17,
        t,
        mix(front, rear, 0.36),
        z,
        back,
        endZ,
        0.025 + 0.0014 * wear,
        -0.002,
        0.0015 * (1 - t),
        7,
      );
    }
    for (let i = 0; i < 21; i += 1) {
      const t = i / 20;
      const z = 0.041 + 0.411 * t;
      const [front, rear] = chord(z);
      const sweep = clamp01((z - 0.275) / 0.17);
      feather(
        18,
        t,
        mix(front, rear, 0.23),
        z,
        rear - 0.022 - 0.009 * sweep,
        z + 0.012 + 0.053 * sweep,
        0.019,
        0.002,
        0.0017,
        6,
      );
    }
    for (let i = 0; i < 15; i += 1) {
      const t = i / 14;
      const z = 0.041 + 0.399 * t;
      const [front, rear] = chord(z);
      feather(
        18,
        t,
        mix(front, rear, 0.043),
        z,
        mix(front, rear, 0.63),
        z + 0.016,
        0.0195,
        0.001,
        0.0038,
        5,
      );
    }
    for (let i = 0; i < 3; i += 1) {
      feather(
        20,
        i / 2,
        0.134 - 0.009 * i,
        0.382,
        0.104 - 0.015 * i,
        0.469 + 0.012 * i,
        0.011,
        0.009,
        0.0037 + i * 0.0008,
        6,
      );
    }
  }
}
