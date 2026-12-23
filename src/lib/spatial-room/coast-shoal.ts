/**
 * 海岸鱼群：移植并改编自 Ultra Water v2.0.3（MIT）`src/scene/shoal.js`
 * 的鱼体网格（18 段截面 + 鳍膜/眼睛，570 顶点/932 三角形）与 15 尾鱼群采样器。
 * 三群共 45 尾本地浅水礁鱼（银鲹 / 花鲷 / 倒吊与蝴蝶鱼），由自定义 WebGPU pass
 * 在顶点着色器里做脊柱正弦游动、胸鳍拍动与尾鳍摆动，片元着色器绘制鳞片、眼、
 * 鳍膜、水体吸收、焦散与日光阴影。
 */
export const SHOAL_SCHOOL_FISH = 15;
export const COAST_SHOAL_SCHOOL_COUNT = 3;
export const COAST_SHOAL_COUNT = SHOAL_SCHOOL_FISH * COAST_SHOAL_SCHOOL_COUNT;

export interface CoastShoalSchool {
  x: number;
  z: number;
  y: number;
  phase: number;
  rate: number;
  radius: number;
  dive: number;
  reef: boolean;
  bounds: [number, number, number, number, number, number];
}

/** 本地浅湾坐标（SEA_LEVEL=-0.62），三群鱼绕礁石与沙滩前缘游动。 */
export const COAST_SHOAL_SCHOOLS: CoastShoalSchool[] = [
  {
    x: 4.6,
    z: 31.4,
    y: -1.18,
    phase: 5.17,
    rate: Math.PI / 9,
    radius: 2.6,
    dive: 0,
    reef: false,
    bounds: [0, -1.65, 27.6, 9.2, -0.76, 35.2],
  },
  {
    x: -9.8,
    z: 32.6,
    y: -1.18,
    phase: 1.0,
    rate: 0.27,
    radius: 2.8,
    dive: 0,
    reef: true,
    bounds: [-13.6, -1.65, 28.8, -6.0, -0.76, 36.4],
  },
  {
    x: 16.2,
    z: 35.2,
    y: -1.24,
    phase: 3.4,
    rate: -0.24,
    radius: 3.1,
    dive: 0,
    reef: true,
    bounds: [12.0, -1.72, 31.0, 20.4, -0.78, 39.4],
  },
];

const FISH_LENGTH_SCALE = 1.35;

const MEMBERS = Array.from({ length: SHOAL_SCHOOL_FISH }, (_, i) => ({
  spread: 0.024 * Math.sin(i * 5.26),
  lift: 0.214 * Math.sin(i * 2.39996 * 1.12),
  length: (0.312 + 0.056 * Math.cos(i * 5.06)) * FISH_LENGTH_SCALE,
  reefLength:
    (i === 8 || i === 10 ? 0.231 + 0.018 * Math.cos(i) : 0.306 + 0.048 * Math.cos(i * 5.06)) *
    FISH_LENGTH_SCALE,
  cadence: 14.1 + 2.96 * Math.sin(i * 3.28),
}));

/**
 * 写入所有鱼群实例的 8-float 记录（每鱼）：
 * [xyz 位置, ±体长（负号编码礁栖配色）, vx, vy, vz, 摆尾相位]。
 */
export function sampleCoastShoal(
  time: number,
  out: Float32Array<ArrayBufferLike> = new Float32Array(COAST_SHOAL_COUNT * 8),
): Float32Array<ArrayBufferLike> {
  for (let s = 0; s < COAST_SHOAL_SCHOOL_COUNT; s += 1) {
    const school = COAST_SHOAL_SCHOOLS[s]!;
    const base = s * SHOAL_SCHOOL_FISH * 8;
    const angle = (time - school.phase) * school.rate;
    const sign = school.reef ? -1 : 1;
    for (let i = 0; i < SHOAL_SCHOOL_FISH; i += 1) {
      const fish = MEMBERS[i]!;
      const u = i * 2.39996;
      const lane = (i % 3) - 1;
      const drift = time * 1.22 + u;
      const surge = time * 0.93 - 0.12 * i;
      const theta =
        angle +
        0.056 * Math.sin(surge) +
        (i - 7) * 0.168 +
        0.025 * Math.sin(u + time * 0.71) +
        fish.spread;
      const a = theta - 0.142 * Math.sin(2 * theta);
      const rate =
        (school.rate + 0.05208 * Math.cos(surge) + 0.01775 * Math.cos(u + time * 0.71)) *
        (1 - 0.284 * Math.cos(2 * theta));
      const sr = Math.sin(drift);
      const cr = Math.cos(drift);
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const r = school.radius + 0.535 * lane + 0.043 * sr;
      const d = school.radius * 0.52 + 0.535 * lane + 0.043 * sr;
      const x = school.x + r * sa;
      const z = school.z + d * ca;
      const dive = school.dive > 0 ? school.dive * Math.max(0, z - 28) ** 2 * 0.01 : 0;
      const bob = 1.53 * time + i * 4.97;
      const y = school.y + fish.lift + 0.12 * Math.cos(bob) - dive;
      const vx = rate * r * ca + 0.043 * 1.22 * cr * sa;
      const vz = -rate * d * sa + 0.043 * 1.22 * cr * ca;
      const off = base + i * 8;
      out[off] = x;
      out[off + 1] = y;
      out[off + 2] = z;
      out[off + 3] = sign * (school.reef ? fish.reefLength : fish.length);
      out[off + 4] = vx;
      out[off + 5] = -0.1836 * Math.sin(bob);
      out[off + 6] = vz;
      out[off + 7] = u + time * fish.cadence + 1.15 * sr + 2.2 * Math.sin(2 * a);
    }
  }
  return out;
}

export interface ShoalMeshData {
  vertices: Float32Array;
  indices: Uint16Array;
  vertexCount: number;
  triangleCount: number;
  indexCount: number;
}

/** 构建 570 顶点 / 932 三角形的礁鱼索引网格（X 朝前，Y 朝上）。 */
export function buildShoalMesh(): ShoalMeshData {
  const verts: number[] = [];
  const indices: number[] = [];
  const vertex = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    fin = 0,
  ): number => {
    const k = 1 / Math.hypot(nx, ny, nz);
    verts.push(x, y, z, fin, nx * k, ny * k, nz * k);
    return verts.length / 7 - 1;
  };
  const profile = [
    [0.46, -0.014, 0.013, 0.014],
    [0.447, -0.012, 0.025, 0.026],
    [0.412, -0.003, 0.06, 0.041],
    [0.391, 0.001, 0.072, 0.047],
    [0.367, 0.003, 0.08, 0.052],
    [0.333, 0.005, 0.094, 0.057],
    [0.302, 0.006, 0.105, 0.061],
    [0.249, 0.008, 0.119, 0.067],
    [0.225, 0.008, 0.124, 0.073],
    [0.214, 0.008, 0.125, 0.066],
    [0.19, 0.009, 0.128, 0.07],
    [0.05, 0.006, 0.127, 0.065],
    [-0.086, 0.007, 0.103, 0.048],
    [-0.163, 0.005, 0.078, 0.035],
    [-0.21, 0.003, 0.058, 0.027],
    [-0.278, 0.001, 0.032, 0.019],
    [-0.312, 0, 0.022, 0.014],
    [-0.36, 0, 0.023, 0.009],
  ];
  const n = 16;
  profile.forEach(([x, y, h, w], j) => {
    const a = profile[Math.max(j - 1, 0)]!;
    const b = profile[Math.min(j + 1, profile.length - 1)]!;
    for (let i = 0; i < n; i += 1) {
      const t = (2 * Math.PI * i) / n;
      const c = Math.cos(t);
      const s = Math.sin(t);
      const ny = c / h!;
      const nz = s / w!;
      const nx =
        (ny * (b[1]! - a[1]! + c * (b[2]! - a[2]!)) + nz * s * (b[3]! - a[3]!)) / (a[0]! - b[0]!);
      const line = y! + h! * c + 0.004;
      const plate = Math.max(0, 1 - Math.abs(x! - 0.219) / 0.11);
      const lift = 4.34 * line * line * plate;
      const p = vertex(x! + lift, y! + h! * c, w! * s, nx, ny - nx * 8.68 * line * plate, nz);
      if (j) {
        const q = j * n + ((i + 1) % n);
        indices.push(p - n, p, q, p - n, q, q - n);
      }
    }
  });
  const end = (profile.length - 1) * n;
  for (let i = 1; i < n - 1; i += 1) indices.push(0, i, i + 1, end, end + i + 1, end + i);

  type RayRow = [number, number, number, number, number, number];
  const rays = (rows: RayRow[], tag: number, side = 1): void => {
    if (tag !== 1) {
      const curved: RayRow[] = [rows[0]!];
      for (let i = 1; i < rows.length; i += 1) {
        const p = rows[i - 2] ?? rows[i - 1]!;
        const a = rows[i - 1]!;
        const b = rows[i]!;
        const q = rows[i + 1] ?? b;
        curved.push(a.map((x, k) => (9 * (x + b[k]!) - p[k]! - q[k]!) / 16) as RayRow, b);
      }
      rows = curved;
    }
    let previous: number | undefined;
    for (const [x, y, z, a, b, c] of rows) {
      const splay = z || c ? 0.36 : 0;
      const k = vertex(x, y, z * side, splay, 0.13, side, tag);
      if (tag !== 1)
        vertex(
          (x + a) * 0.5,
          (y + b) * 0.5,
          side * ((z + c) * 0.5 + 0.004),
          splay + 0.04,
          -0.01,
          side,
          tag,
        );
      vertex(a, b, c * side, splay - 0.09, -0.16, side, tag);
      if (previous !== undefined) {
        for (let j = 0; j < k - previous - 1; j += 1) {
          const u = previous + j;
          const v = k + j;
          indices.push(u, v, u + 1, u + 1, v, v + 1);
        }
      }
      previous = k;
    }
  };
  rays(
    [
      [0.206, 0.102, 0, 0.168, 0.139, 0],
      [0.143, 0.114, 0, 0.082, 0.194, 0],
      [0.085, 0.118, 0, 0.042, 0.182, 0],
      [0.028, 0.115, 0, -0.004, 0.157, 0],
      [-0.013, 0.111, 0, -0.044, 0.148, 0],
      [-0.048, 0.095, 0, -0.087, 0.165, 0],
      [-0.089, 0.085, 0, -0.165, 0.143, 0],
      [-0.145, 0.064, 0, -0.244, 0.107, 0],
      [-0.208, 0.043, 0, -0.276, 0.068, 0],
      [-0.243, 0.026, 0, -0.284, 0.041, 0],
    ],
    0.54,
  );
  rays(
    [
      [-0.01, -0.096, 0, -0.048, -0.124, 0],
      [-0.053, -0.087, 0, -0.122, -0.142, 0],
      [-0.117, -0.069, 0, -0.194, -0.117, 0],
      [-0.172, -0.051, 0, -0.251, -0.082, 0],
      [-0.242, -0.022, 0, -0.281, -0.047, 0],
    ],
    0.65,
  );
  for (const s of [-1, 1]) {
    rays(
      [
        [-0.346, 0, 0, -0.433, 0, 0],
        [-0.346, 0.005 * s, 0, -0.443, 0.022 * s, 0],
        [-0.346, 0.009 * s, 0, -0.467, 0.055 * s, 0],
        [-0.346, 0.013 * s, 0, -0.505, 0.105 * s, 0],
        [-0.346, 0.016 * s, 0, -0.54, 0.158 * s, 0],
        [-0.346, 0.019 * s, 0, -0.5, 0.148 * s, 0],
        [-0.346, 0.022 * s, 0, -0.419, 0.112 * s, 0],
      ],
      1,
      s,
    );
    rays(
      [
        [0.205, 0.017, 0.063, 0.028, -0.006, 0.122],
        [0.209, 0.009, 0.064, -0.006, -0.038, 0.146],
        [0.212, 0, 0.064, -0.002, -0.054, 0.143],
        [0.216, -0.014, 0.064, 0.072, -0.063, 0.122],
        [0.217, -0.029, 0.061, 0.141, -0.056, 0.087],
      ],
      0.4,
      s,
    );
    rays(
      [
        [0.093, -0.099, 0.024, -0.014, -0.125, 0.064],
        [0.116, -0.1, 0.025, -0.026, -0.142, 0.058],
        [0.14, -0.1, 0.028, 0.031, -0.147, 0.042],
        [0.156, -0.1, 0.029, 0.087, -0.132, 0.035],
      ],
      0.72,
      s,
    );
    const centre = vertex(0.339, 0.028, s * 0.068, 0.18, 0.16, s, -1);
    const ring = 12;
    for (let j = 1; j <= 3; j += 1) {
      for (let i = 0; i < ring; i += 1) {
        const a = (i * 2 * Math.PI) / ring;
        const r = j / 3;
        const x = r * Math.cos(a);
        const y = r * Math.sin(a);
        const z = 0.068 - 0.02 * r * r - 0.0058 * x - 0.005 * y;
        const k = vertex(
          0.339 + 0.034 * x,
          0.028 + 0.034 * y,
          s * z,
          0.18 + 1.15 * x,
          0.16 + 1.15 * y,
          s,
          -1,
        );
        const q = i === ring - 1 ? k + 1 - ring : k + 1;
        if (j === 1) indices.push(centre, k, q);
        else indices.push(k - ring, k, q, q, q - ring, k - ring);
      }
    }
  }
  return {
    vertices: new Float32Array(verts),
    indices: new Uint16Array(indices),
    vertexCount: verts.length / 7,
    triangleCount: indices.length / 3,
    indexCount: indices.length,
  };
}
