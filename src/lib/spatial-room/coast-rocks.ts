/**
 * 融合海岸玄武岩礁石：移植并改编自 Ultra Water（MIT）的 buildRockGeometry。
 * 使用同一套 fbm 裂隙/层理算法离线生成海蚀柱、礁石与近岸巨石。
 */
import { fbm } from "./coast-terrain";

export interface CoastRockGeometry {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

export function computeCoastNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const count = positions.length / 3;
  const normals = new Float32Array(count * 3);
  for (let t = 0; t < indices.length; t += 3) {
    const ia = indices[t]! * 3;
    const ib = indices[t + 1]! * 3;
    const ic = indices[t + 2]! * 3;
    const abx = positions[ib]! - positions[ia]!;
    const aby = positions[ib + 1]! - positions[ia + 1]!;
    const abz = positions[ib + 2]! - positions[ia + 2]!;
    const acx = positions[ic]! - positions[ia]!;
    const acy = positions[ic + 1]! - positions[ia + 1]!;
    const acz = positions[ic + 2]! - positions[ia + 2]!;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    for (const index of [ia, ib, ic]) {
      normals[index] = normals[index]! + nx;
      normals[index + 1] = normals[index + 1]! + ny;
      normals[index + 2] = normals[index + 2]! + nz;
    }
  }
  for (let i = 0; i < count; i += 1) {
    const o = i * 3;
    const length = Math.hypot(normals[o]!, normals[o + 1]!, normals[o + 2]!) || 1;
    normals[o] = normals[o]! / length;
    normals[o + 1] = normals[o + 1]! / length;
    normals[o + 2] = normals[o + 2]! / length;
  }
  return normals;
}

/**
 * 上游 v2.0.3 的 refineJoints：只在两类近景大礁石的层理/节理缝附近细分。
 * 共享中点（Map 跨面查找）保证细分后网格仍水密，顺序稳定的 1→2/1→3/1→4 裂分。
 */
function refineJoints(
  verts: Array<[number, number, number]>,
  tris: Array<[number, number, number]>,
): Array<[number, number, number]> {
  const split = verts.map(([x, y, z]) => {
    const n = fbm(x * 1.4 + 3, z * 1.4 + y * 0.7, 5, 21);
    const bed = y + 0.24 * x - 0.17 * z + 0.11 * n;
    const joint = 0.89 * x + 0.51 * z + 0.11 * y + 0.08 * n;
    return (
      Math.min(
        Math.abs(bed - 0.56),
        Math.abs(bed - 0.23),
        Math.abs(bed + 0.22),
        Math.abs(joint + 0.29),
        Math.abs(joint - 0.41),
      ) < 0.062
    );
  });
  const edges = new Map<number, number>();
  const faces: Array<[number, number, number]> = [];
  const mid = (a: number, b: number): number => {
    const key = Math.min(a, b) * split.length + Math.max(a, b);
    const cached = edges.get(key);
    if (cached !== undefined) return cached;
    const u = verts[a]!;
    const v = verts[b]!;
    const x = u[0] + v[0];
    const y = u[1] + v[1];
    const z = u[2] + v[2];
    const s = 1 / Math.hypot(x, y, z);
    const m = verts.length;
    verts.push([x * s, y * s, z * s]);
    edges.set(key, m);
    return m;
  };
  for (const tri of tris) {
    const [i, j, k] = tri;
    const n = Number(split[i]) + Number(split[j]) + Number(split[k]);
    if (n < 2) {
      faces.push(tri);
      continue;
    }
    const a = !split[i] ? j : !split[j] ? k : i;
    const b = !split[i] ? k : !split[j] ? i : j;
    const c = !split[i] ? i : !split[j] ? j : k;
    const ab = mid(a, b);
    if (n === 2) {
      faces.push([a, ab, c], [ab, b, c]);
      continue;
    }
    const bc = mid(b, c);
    const ca = mid(c, a);
    faces.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
  }
  return faces;
}

export function buildCoastRock(detail = 19, weathered = true, refine = false): CoastRockGeometry {
  const t = (1 + Math.sqrt(5)) / 2;
  const baseVerts: Array<[number, number, number]> = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ];
  const baseFaces: Array<[number, number, number]> = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  const cols = detail + 1;
  const verts: Array<[number, number, number]> = [];
  const weldMap = new Map<string, number>();
  const addVert = (x: number, y: number, z: number): number => {
    const l = Math.hypot(x, y, z) || 1;
    const ux = x / l;
    const uy = y / l;
    const uz = z / l;
    const key = `${Math.round(ux * 1e4)}_${Math.round(uy * 1e4)}_${Math.round(uz * 1e4)}`;
    let idx = weldMap.get(key);
    if (idx === undefined) {
      idx = verts.length;
      verts.push([ux, uy, uz]);
      weldMap.set(key, idx);
    }
    return idx;
  };
  let tris: Array<[number, number, number]> = [];
  for (const [ia, ib, ic] of baseFaces) {
    const a = baseVerts[ia]!;
    const b = baseVerts[ib]!;
    const c = baseVerts[ic]!;
    const grid: number[][] = [];
    for (let i = 0; i <= cols; i += 1) {
      const row: number[] = [];
      const u = i / cols;
      const aj: [number, number, number] = [
        a[0] + (c[0] - a[0]) * u,
        a[1] + (c[1] - a[1]) * u,
        a[2] + (c[2] - a[2]) * u,
      ];
      const bj: [number, number, number] = [
        b[0] + (c[0] - b[0]) * u,
        b[1] + (c[1] - b[1]) * u,
        b[2] + (c[2] - b[2]) * u,
      ];
      const rowCols = cols - i;
      for (let j = 0; j <= rowCols; j += 1) {
        if (j === 0 && i === cols) row.push(addVert(aj[0], aj[1], aj[2]));
        else {
          const w = j / rowCols;
          row.push(
            addVert(
              aj[0] + (bj[0] - aj[0]) * w,
              aj[1] + (bj[1] - aj[1]) * w,
              aj[2] + (bj[2] - aj[2]) * w,
            ),
          );
        }
      }
      grid.push(row);
    }
    for (let i = 0; i < cols; i += 1) {
      for (let j = 0; j < 2 * (cols - i) - 1; j += 1) {
        const k = j >> 1;
        if (j % 2 === 0) {
          tris.push([grid[i]![k + 1]!, grid[i + 1]![k]!, grid[i]![k]!]);
        } else {
          tris.push([grid[i]![k + 1]!, grid[i + 1]![k + 1]!, grid[i + 1]![k]!]);
        }
      }
    }
  }

  // 上游 v2.0.3 refineJoints：沿层理/节理缝（bed/joint 两侧阈值内）对边做
  // 1→2/1→3/1→4 细分并跨面共享中点，让近景大礁石在裂缝处有足够顶点
  // 吃下 refine 风化（缺口/岩台/空洞）。
  if (refine) tris = refineJoints(verts, tris);

  const count = verts.length;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const vert = verts[i]!;
    let vx = vert[0];
    let vy = vert[1];
    let vz = vert[2];
    const n = fbm(vx * 1.4 + 3, vz * 1.4 + vy * 0.7, 5, 21);
    const facet = Math.abs(fbm(vx * 3.1, vy * 3.1 + vz, 3, 5));
    const crack = Math.abs(fbm(vx * 5.7 + vz * 1.9, vy * 5.7 - vz * 1.3, 2, 9));
    let d = 1 + 0.38 * n - 0.12 * facet - (0.06 * Math.max(0.12 - crack, 0)) / 0.12;
    let pocket = 0;
    if (weathered) {
      const grit = fbm(11 * vx - 5 * vz, 13 * vy + 4 * vz, 2, 123);
      const bed = vy + 0.24 * vx - 0.17 * vz + 0.11 * n + 0.018 * grit;
      const joint = 0.89 * vx + 0.51 * vz + 0.11 * vy + 0.08 * n + 0.016 * grit;
      const layer = Math.min(Math.abs(bed - 0.56), Math.abs(bed - 0.23), Math.abs(bed + 0.22));
      const split = Math.min(Math.abs(joint + 0.29), Math.abs(joint - 0.41));
      const seam = Math.max(0, 1 - layer / 0.067);
      const cleft = Math.max(0, 1 - split / 0.053);
      pocket = Math.max(seam * (0.58 + 0.42 * facet), cleft * (0.64 + 0.36 * crack));
      d += 0.018 * grit - 0.045 * seam * seam - 0.056 * cleft * cleft;
      if (refine) {
        // 每个层理缝一侧崩出缺口：交错的岩屑与裂缝交点形成受光/落影。
        const chip = fbm(37 * vx + 17 * vz, 39 * vy - 13 * vz, 2, 72);
        const notch = Math.min(1, Math.max(0, (Math.max(seam, cleft) - 0.46 + 0.32 * chip) * 3.5));
        const wear = Math.max(seam, cleft);
        d -= notch * (0.014 + 0.019 * Math.max(0, grit) + 0.018 * Math.min(seam, cleft));
        d += wear * (0.012 * chip - 0.008 * Math.abs(grit));
        pocket += notch * 0.44;
        // 相邻层理各自退回不同岩面：硬岩檐在软缝上方向外探出，
        // 浪蚀栈台处凹得最深；保持射线单值，水面/阴影/附着物一致。
        const course = Math.floor((bed + 0.22) * 2.5);
        const rake = 0.19 * Math.sin(course * 3.7 + 0.8);
        const cut = Math.max(
          Math.abs(vx + rake * vz - 0.21 * vy),
          Math.abs(vz - 0.16 * vx + rake * vy),
          0.96 * vy - 0.13 * vx,
        );
        const edge =
          (0.75 + 0.05 * Math.cos(6 * joint + course) + 0.021 * grit) / Math.max(0.3, cut);
        const excess = Math.max(0, d - edge);
        const bench = Math.max(0, 1 - Math.abs(bed + 0.095 + 0.043 * grit) / 0.14);
        const voids = Math.max(0, 0.46 - Math.abs(grit + 0.28 * chip));
        d -= 0.66 * excess + bench * (0.044 + 0.068 * voids) + 0.016 * Math.abs(chip);
        pocket += bench * (0.18 + 0.46 * voids);
      }
    }
    vx *= d;
    vy *= d;
    vz *= d;
    vy -= (0.7 * Math.sin(vy * 8 * Math.PI)) / (8 * Math.PI);
    if (vy < -0.2) vy = -0.2 + (vy + 0.2) * 0.4;
    positions[i * 3] = vx;
    positions[i * 3 + 1] = vy;
    positions[i * 3 + 2] = vz;
    const c =
      Math.min(Math.max(0.78 + 0.9 * (d - 1), 0.42), 1) *
      (0.65 + 0.35 * Math.min(crack / 0.12, 1)) *
      (1 - 0.25 * pocket);
    colors[i * 3] = c;
    colors[i * 3 + 1] = c;
    colors[i * 3 + 2] = c;
  }
  const indices = new Uint32Array(tris.length * 3);
  for (let i = 0; i < tris.length; i += 1) {
    indices[i * 3] = tris[i]![0];
    indices[i * 3 + 1] = tris[i]![1];
    indices[i * 3 + 2] = tris[i]![2];
  }
  const normals = computeCoastNormals(positions, indices);
  // 玄武岩矿物分层 + 潮线苔藓（参考 Ultra Water v2 的火山岩/雨林配色）。
  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3]!;
    const y = positions[i * 3 + 1]!;
    const z = positions[i * 3 + 2]!;
    const ny = normals[i * 3 + 1]!;
    const rim = Math.min(1, Math.max(0, 0.55 + 0.25 * fbm(x * 2.2, y * 2.7, 2, 77)));
    const base = colors[i * 3]! * (0.62 + 0.38 * rim);
    const strata = fbm(x * 1.8 + y * 2.6, z * 1.8 - y * 0.8, 3, 61) * 0.5 + 0.5;
    const tone = 0.72 + 0.36 * strata;
    const seam = Math.max(0, 1 - Math.abs(fbm(x * 4.2 + z * 1.3, y * 4.2, 2, 133)) * 3.2);
    let r = base * tone * (1.04 - 0.25 * seam);
    let g = base * tone * (0.9 - 0.22 * seam);
    let b = base * tone * (0.74 - 0.18 * seam);
    const mossMask = Math.min(1, Math.max(0, (ny - 0.38) * 2.1));
    const mossNoise = fbm(x * 3.3 + 4.1, y * 1.4 + z * 3.3, 3, 47) * 0.5 + 0.5;
    const moss = mossMask * Math.min(1, Math.max(0, (mossNoise - 0.42) * 2.6));
    if (moss > 0) {
      r += (0.08 + 0.07 * strata - r) * moss * 0.82;
      g += (0.19 + 0.1 * strata - g) * moss * 0.9;
      b += (0.045 + 0.02 * strata - b) * moss * 0.82;
    }
    const toneOut = 0.3;
    colors[i * 3] = Math.min(1, Math.max(0, r * toneOut * 1.0));
    colors[i * 3 + 1] = Math.min(1, Math.max(0, g * toneOut * 0.96));
    colors[i * 3 + 2] = Math.min(1, Math.max(0, b * toneOut * 0.9));
  }
  return { positions, normals, colors, indices };
}
