/**
 * 钓鱼栈桥（Ultra Water v2.0.3 src/scene/pier.js，MIT 移植）。
 *
 * 10 跨 4 m 的弧形木栈桥：桩柱、横纵梁、膝撑、桥板、缆绳、救生圈、泳梯与潮带贝类。
 * 坐标系改为融合海岸本地坐标：桥体各段 y 仍按「海平面以上」书写，最后统一加 SEA_LEVEL。
 * 上游用负红通道给着色器做材质 mask；字段顶点色材质没有该约定，全部改为正向线性色。
 */
import { SEA_LEVEL } from "./coast-terrain";
import { PIER_START } from "./room-layout";

export interface CoastPierGeometry {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

/** 弧形桥轴：本地坐标（+Z 向海），根部落在别墅东侧沙滩、绕过别墅后探入深水。 */
export const COAST_PIER = {
  x0: PIER_START.x,
  dx: 1.0,
  curve: 1.2,
  z0: PIER_START.z,
  dz: 15.0,
  bays: 10,
  deck: 1.65,
} as const;

export interface PierFrame {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

export function pierFrame(t: number): PierFrame {
  const { x0, dx, curve, z0, dz } = COAST_PIER;
  const x = x0 + dx * t + curve * t * t;
  const z = z0 + dz * t;
  const slope = (dx + 2 * curve * t) / dz;
  const nx = 1 / Math.hypot(1, slope);
  return { x, z, nx, nz: -slope * nx };
}

export interface PierPile {
  x: number;
  z: number;
  r: number;
  t: number;
}

export const coastPierPiles: PierPile[] = [];
for (let i = 0; i <= COAST_PIER.bays; i += 1) {
  const p = pierFrame(i / COAST_PIER.bays);
  for (const side of [-1, 1]) {
    coastPierPiles.push({
      x: p.x + side * 1.29 * p.nx,
      z: p.z + side * 1.29 * p.nz,
      r: 0.2,
      t: i / COAST_PIER.bays,
    });
  }
}

/** 栈桥中轴线上离 (x, z) 最近点（粗采样 31 段，供植被/礁石避让与诊断）。 */
export function coastPierNearest(
  x: number,
  z: number,
): { t: number; x: number; z: number; dist: number } {
  let best = { t: 0, x: 0, z: 0, dist: Infinity };
  const steps = 60;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const p = pierFrame(t);
    const dist = Math.hypot(p.x - x, p.z - z);
    if (dist < best.dist) best = { t, x: p.x, z: p.z, dist };
  }
  return best;
}

/** 栈桥中轴线上离 (x, z) 最近距离（米）。 */
export function coastPierDistance(x: number, z: number): number {
  return coastPierNearest(x, z).dist;
}

export function buildCoastPier(
  heightAtLocal: (x: number, z: number) => number,
  simplified = false,
): CoastPierGeometry {
  const deck = COAST_PIER.deck;
  const rungSpacing = 0.32;
  const extraRungs = 4;
  const PIER_LIFT = rungSpacing * extraRungs;
  const rise = (t: number): number => PIER_LIFT * Math.min(1, t / 0.9);
  const oak = [0.25, 0.163, 0.099];
  const pine = [0.44, 0.343, 0.246];
  const tar = [0.106, 0.069, 0.046];
  const ivory = [0.76, 0.732, 0.691];
  const vermilion = [0.78, 0.096, 0.025];
  const rubber = [0.024, 0.031, 0.034];
  const zinc = [0.235, 0.25, 0.257];
  const steel = [0.47, 0.531, 0.55];
  const hemp = [0.44, 0.318, 0.175];
  const TAU = 2 * Math.PI;
  const scale = (v: number[], k: number): number[] => [v[0]! * k, v[1]! * k, v[2]! * k];
  const sub = (a: number[], b: number[]): number[] => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
  const add = (a: number[], b: number[], t = 1): number[] => [
    a[0]! + b[0]! * t,
    a[1]! + b[1]! * t,
    a[2]! + b[2]! * t,
  ];
  const cross = (a: number[], b: number[]): number[] => [
    a[1]! * b[2]! - a[2]! * b[1]!,
    a[2]! * b[0]! - a[0]! * b[2]!,
    a[0]! * b[1]! - a[1]! * b[0]!,
  ];
  const unit = (v: number[]): number[] => {
    const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
    return [v[0]! / l, v[1]! / l, v[2]! / l];
  };
  const heightAt = (x: number, z: number): number => heightAtLocal(x, z) - SEA_LEVEL;

  // 沿弧线法向/切向偏移。y 为海平面以上高度。
  function at(t: number, offset: number, y: number, along = 0): number[] {
    const { x, z, nx, nz } = pierFrame(t);
    return [x + nx * offset - nz * along, y + rise(t), z + nz * offset + nx * along];
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const fascia = oak;
  const endBoard = pine;
  let seed = 371;
  const rand = (): number => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  function face(points: number[][], c: number[]): void {
    const n = unit(cross(sub(points[1]!, points[0]!), sub(points[2]!, points[0]!)));
    const start = positions.length / 3;
    for (const p of points) {
      positions.push(p[0]!, p[1]!, p[2]!);
      colors.push(c[0]!, c[1]!, c[2]!);
      normals.push(n[0]!, n[1]!, n[2]!);
    }
    for (let i = 2; i < points.length; i += 1) indices.push(start, start + i - 1, start + i);
  }

  function extrude(
    a: number[],
    b: number[],
    profile: number[][],
    c: number[],
    caps: boolean,
  ): void {
    const axis = unit(sub(b, a));
    const right = unit(cross(Math.abs(axis[1]!) < 0.98 ? [0, 1, 0] : [0, 0, 1], axis));
    const up = cross(axis, right);
    const ring = (p: number[]): number[][] =>
      profile.map(([u, v]) => add(add(p, right, u!), up, v!));
    const low = ring(a);
    const high = ring(b);
    for (let i = 0; i < profile.length; i += 1) {
      const j = (i + 1) % profile.length;
      face([low[i]!, low[j]!, high[j]!, high[i]!], scale(c, 0.9 + rand() * 0.12));
    }
    if (caps) {
      face([...low].reverse(), scale(c, 0.7));
      face(high, scale(c, 0.84));
    }
  }

  function timber(
    a: number[],
    b: number[],
    width: number,
    depth: number,
    c: number[],
    bevel = 0,
    grade = 0,
  ): void {
    const w = width / 2;
    const h = depth / 2;
    const top = bevel
      ? [
          [w, h - bevel],
          [w - bevel, h],
          [bevel - w, h],
          [-w, h - bevel],
        ]
      : [
          [w, h],
          [-w, h],
        ];
    const profile: number[][] = [[-w, -h], [w, -h], ...top];
    if (grade) for (const p of profile) p[1] = p[1]! - grade * p[0]!;
    extrude(a, b, profile, c, true);
  }

  function point(p: number[], n: number[], c: number[]): void {
    positions.push(p[0]!, p[1]!, p[2]!);
    normals.push(n[0]!, n[1]!, n[2]!);
    colors.push(c[0]!, c[1]!, c[2]!);
  }

  function join(a: number, b: number, sides: number): void {
    for (let k = 0; k < sides; k += 1) {
      const j = (k + 1) % sides;
      indices.push(a + k, a + j, b + j, a + k, b + j, b + k);
    }
  }

  function pipe(
    path: number[][],
    r: number,
    c: number[] | ((i: number, n: number[]) => number[]),
    sides = 8,
    caps = true,
  ): void {
    let right: number[] | undefined;
    let previous = 0;
    for (let i = 0; i < path.length; i += 1) {
      const axis = unit(sub(path[Math.min(i + 1, path.length - 1)]!, path[Math.max(i - 1, 0)]!));
      if (!right) right = unit(cross(Math.abs(axis[1]!) < 0.98 ? [0, 1, 0] : [0, 0, 1], axis));
      const up = unit(cross(axis, right));
      right = cross(up, axis);
      const first = positions.length / 3;
      const ring: number[][] = [];
      for (let k = 0; k < sides; k += 1) {
        const angle = (TAU * k) / sides;
        const n = add(scale(right, Math.cos(angle)), up, Math.sin(angle));
        const p = add(path[i]!, n, r);
        point(p, n, typeof c === "function" ? c(i, n) : c);
        ring.push(p);
      }
      if (i) join(previous, first, sides);
      previous = first;
      if (caps && (i === 0 || i === path.length - 1)) {
        const cap = typeof c === "function" ? c(i, i ? axis : scale(axis, -1)) : c;
        face(i ? ring : [...ring].reverse(), cap);
      }
    }
  }

  function tube(a: number[], b: number[], r: number, c: number[], sides = 12, caps = true): void {
    pipe([a, b], r, c, sides, caps);
  }

  function shells(x: number, z: number, r: number, bed: number, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const a = TAU * rand();
      const h = 0.34 - rand() ** 1.5 * Math.min(1.8, 0.31 - bed);
      for (let j = 0; j < 5; j += 1) {
        const angle = a + rand() * 0.86;
        const n = [Math.cos(angle), 0, Math.sin(angle)];
        const side = [-n[2]!, 0, n[0]!];
        const p = add([x, h + 0.16 * rand(), z], n, r);
        const s = 0.012 + 0.026 * rand();
        const c = scale([0.54, 0.43, 0.31], 0.25 + 0.75 * rand());
        const first = positions.length / 3;
        for (let k = 0; k < 5; k += 1) {
          const t = (TAU * k) / 5;
          const out = [side[0]! * Math.sin(t), Math.cos(t), side[2]! * Math.sin(t)];
          point(add(add(p, n, -0.01), out, s), unit(add(out, n, 0.9)), scale(c, 0.33));
          point(add(add(p, n, s * 0.72), out, s * 0.48), unit(add(n, out, 0.44)), c);
        }
        point(add(p, n, 0.36 * s), n, tar);
        for (let k = 0; k < 5; k += 1) {
          const u = first + k * 2;
          const v = first + ((k + 1) % 5) * 2;
          indices.push(u, v, u + 1, v, v + 1, u + 1, u + 1, v + 1, first + 10);
        }
      }
    }
  }

  for (const [index, pile] of coastPierPiles.entries()) {
    const { x, z, r } = pile;
    // 上游 pile 顺序为每站 ±：（index%2）决定站号索引。
    const t = Math.floor(index / 2) / COAST_PIER.bays;
    const lift = rise(t);
    const foot = Math.min(1.18, heightAt(x, z) - 0.38);
    const joist = 1.4 + lift;
    const shoulder = 1.77 + lift;
    const cap = 2.452 + lift + 0.04 * Math.sin(31.8 * x + z * 7.1);
    const nearLanding = index >= coastPierPiles.length - 6;
    const frame = pierFrame(t);
    const sides = simplified ? 8 : nearLanding ? 16 : 12;
    const band = (
      from: number,
      to: number,
      radius: number,
      color: number[],
      caps = false,
    ): void => {
      tube([x, from, z], [x, to, z], radius, color, sides, caps);
    };
    const grain = Array.from({ length: sides }, () => rand() * 0.34 + 0.79);
    const rows: Array<[number, number[]]> = simplified
      ? [
          [foot, tar],
          [1.6 + lift, oak],
          [cap, oak],
        ]
      : [
          [foot, scale(tar, 0.57)],
          [-1.2, [0.115, 0.107, 0.064]],
          [-0.28, [0.085, 0.085, 0.049]],
          [0, [0.107, 0.093, 0.051]],
          [0.29, tar],
          [0.64, oak],
          [joist, scale(oak, 0.64)],
          [shoulder, oak],
          [cap, [0.348, 0.265, 0.185]],
        ];
    let prev = 0;
    for (const [y, tint] of rows) {
      if (prev !== 0 && y < foot + 0.12) continue;
      const first = positions.length / 3;
      for (let k = 0; k < sides; k += 1) {
        const tt = (TAU * k) / sides;
        const n = [-Math.cos(tt), 0, Math.sin(tt)];
        const dy =
          !simplified && y !== foot && (y === 0.29 || y === 0.64) ? (rand() - 0.5) * 0.19 : 0;
        const radius = y === shoulder ? r + (grain[k]! - 1) * 0.034 : r;
        let exposure = 1;
        if (y === joist || y === shoulder) {
          const inside = (index % 2 ? -1 : 1) * (n[0]! * frame.nx + n[2]! * frame.nz);
          exposure -= (y === joist ? 0.48 : 0.21) * Math.max(0, inside);
        }
        point(
          add([x, y + dy, z], n, radius),
          n,
          scale(tint, exposure * grain[k]! * (0.85 + 0.3 * rand())),
        );
      }
      if (prev !== 0) join(prev, first, sides);
      prev = first;
    }
    band(cap - 0.043, cap + 0.012, r + 0.009, zinc, true);
    if (!simplified) {
      band(1.82 + lift, 1.876 + lift, r + 0.007, rubber);
      if (foot < -0.28) shells(x, z, r, foot + 0.38, nearLanding ? 7 : 1);
      if (index % 2 === 0 || index === coastPierPiles.length - 1) {
        const turns = index >= coastPierPiles.length - 2 ? 4 : 2;
        const steps = nearLanding ? 14 : 10;
        const winding: number[][] = [];
        for (let j = 0; j <= turns * steps; j += 1) {
          const a = (j * TAU) / steps;
          winding.push([
            x + (r + 0.018) * Math.cos(a),
            2.343 + lift - (0.044 * j) / steps,
            z + (r + 0.018) * Math.sin(a),
          ]);
        }
        pipe(
          winding,
          0.023,
          (j, n) => {
            const a = (j * TAU) / steps;
            const outer = Math.max(0, n[0]! * Math.cos(a) + n[2]! * Math.sin(a));
            return scale(hemp, 0.55 + 0.45 * outer);
          },
          5,
        );
      }
    }
  }

  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    const next = (i + 1) / 10;
    timber(at(t, -1.55, 1.23), at(t, 1.55, 1.23), 0.22, 0.22, i === 10 ? fascia : oak);
    if (i === 10) break;
    for (const offset of [-0.97, 0, 0.97]) {
      timber(at(t, offset, 1.45), at(next, offset, 1.45), 0.15, 0.22, oak);
    }
    for (const side of [-1, 1]) {
      timber(at(t, 1.29 * side, 0.95), at(t + 0.02, 0.97 * side, 1.43), 0.09, 0.15, tar);
      timber(at(next, 1.29 * side, 0.95), at(next - 0.02, 0.97 * side, 1.43), 0.09, 0.15, tar);
    }
    const steps = simplified ? 4 : 12;
    const rope: number[][] = [];
    const sag = 0.84 + 0.22 * Math.sin(i * 2.3);
    for (let j = 0; j <= steps; j += 1) {
      const u = j / steps;
      rope.push(at(t + u / 10, -1.29, 2.313 - sag * u * (1 - u)));
    }
    pipe(rope, 0.025, hemp, 5, false);
    if (simplified) {
      timber(at(t, 0, deck - 0.045), at(next, 0, deck - 0.045), 2.22, 0.09, pine);
      continue;
    }
    const [dx, dy, dz] = sub(at(next, 0, 0), at(t, 0, 0));
    const span = Math.hypot(dx!, dz!);
    const pitch = span / 20;
    for (let j = 0; j < 20; j += 1) {
      const u = t + (j + 0.5) / 200;
      const y = deck - rand() * 0.006;
      const width = 1.11 + rand() * 0.018;
      const color = scale(i === 9 && j === 19 ? endBoard : pine, 0.68 + rand() * 0.46);
      timber(
        at(u, -width, y - 0.045),
        at(u, width, y - 0.045),
        pitch - 0.009,
        0.09,
        color,
        0.008,
        dy! / span,
      );
      for (const x of [-0.97, 0.97]) {
        const p = at(u, x, y + 0.001);
        const head: number[][] = [];
        for (let k = 0; k < 6; k += 1) {
          const a = (k * Math.PI) / 3;
          head.push([p[0]! + 0.014 * Math.sin(a), p[1]!, p[2]! + 0.014 * Math.cos(a)]);
        }
        face(head, tar);
      }
    }
  }

  const end = (x: number, y: number, z: number): number[] => at(1, x, y, z);
  timber(end(-1.51, 1.44, 0.018), end(1.51, 1.44, 0.018), 0.225, 0.217, fascia, 0.012);
  for (const side of [-1, 1]) {
    const x = 1.29 * side;
    timber(end(x, 0.95, 0), end(0.76 * side, 1.225, 0), 0.133, 0.151, tar, 0.009);
    if (simplified) continue;
    timber(end(x - 0.07, 1.345, 0.199), end(x + 0.07, 1.345, 0.199), 0.012, 0.401, zinc);
    for (const y of [1.224, 1.453]) {
      tube(end(x, y, 0.203), end(x, y, 0.214), 0.047, rubber, 12);
      tube(end(x, y, 0.212), end(x, y, 0.242), 0.029, steel, 6);
    }
  }

  const buoy = (angle: number, radius: number, depth: number): number[] =>
    end(-1.29 + Math.cos(angle) * radius, 1.91 + Math.sin(angle) * radius, depth);
  const spans = simplified ? 16 : 48;
  const profile = simplified ? 5 : 10;
  const origin = positions.length / 3;
  const centre = end(-1.29, 1.91, 0.305);
  for (let i = 0; i < spans; i += 1) {
    const a = (i * TAU) / spans;
    const tint =
      i % (spans / 4) < spans / 16
        ? ivory
        : [vermilion[0]!, vermilion[1]! + 0.046 * Math.max(0, Math.sin(a)), vermilion[2]!];
    for (let k = 0; k < profile; k += 1) {
      const b = (k * TAU) / profile;
      const n = sub(buoy(a, Math.cos(b), 0.305 + Math.sin(b)), centre);
      const p = add(buoy(a, 0.298, 0.305), n, 0.074);
      const contact = Math.max(0, -Math.sin(b)) * Math.abs(Math.sin(a));
      point(p, n, scale(tint, (0.76 + 0.24 * Math.cos(b)) * (1 - 0.38 * contact)));
    }
    join(origin + ((i + 1) % spans) * profile, origin + i * profile, profile);
  }
  tube(end(-1.29, 2.119, 0.19), end(-1.29, 2.119, 0.367), 0.023, zinc);
  if (!simplified) {
    const cord: number[][] = [];
    for (let j = 0; j <= 48; j += 1) {
      const t = (j * TAU) / 48;
      cord.push(buoy(t, 0.39 - 0.024 * Math.cos(4 * (t - 0.125)), 0.324));
    }
    pipe(cord, 0.009, ivory, 5, false);
  }

  for (const offset of [0.05, 0.64]) {
    const rail = (y: number, along: number): number[] => at(1, offset, y, along);
    const steps = simplified ? 5 : 18;
    const path: number[][] = [rail(1.53, -0.44)];
    for (let i = 0; i <= steps; i += 1) {
      const a = (i * Math.PI) / steps;
      path.push(rail(2.08 + 0.37 * Math.sin(a), -0.07 - 0.37 * Math.cos(a)));
    }
    path.push(rail(-1.04 - PIER_LIFT, 0.3));
    pipe(
      path,
      0.033,
      (i, n) => {
        const seat = i === 0 ? 0.54 : i === path.length - 1 ? 0.61 : 1;
        return scale(steel, seat * (0.91 + 0.09 * n[1]!));
      },
      simplified ? 6 : 12,
    );
    if (simplified) continue;
    tube(rail(1.638, -0.44), rail(1.682, -0.44), 0.086, zinc, 14);
    tube(rail(1.195, 0.07), rail(1.195, 0.3), 0.027, steel);
    tube(rail(1.195, 0.103), rail(1.195, 0.132), 0.071, zinc, 14);
    tube(rail(-1.054 - PIER_LIFT, 0.3), rail(-1.014 - PIER_LIFT, 0.3), 0.036, rubber);
  }
  for (let i = 0; i < 8 + extraRungs; i += 1) {
    const y = 1.37 - i * rungSpacing;
    timber(end(0.05, y, 0.3), end(0.64, y, 0.3), 0.107, 0.04, zinc, 0.005);
    if (simplified) continue;
    timber(end(0.093, y + 0.021, 0.301), end(0.597, y + 0.021, 0.301), 0.101, 0.014, rubber, 0.004);
    for (const x of [0.05, 0.64]) {
      tube(end(x, y - 0.037, 0.3), end(x, y + 0.03, 0.3), 0.042, steel, 8);
      tube(end(x, y, 0.332), end(x, y, 0.35), 0.012, rubber, 6);
    }
  }

  // 统一把海平面以上高度转换为场景本地坐标。
  for (let i = 1; i < positions.length; i += 3) positions[i] = positions[i]! + SEA_LEVEL;
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    indices: new Uint32Array(indices),
  };
}
