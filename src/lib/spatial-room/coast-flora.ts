/**
 * 融合海岸热带植被：棕榈树几何移植并改编自 Ultra Water（MIT，
 * src/scene/groves.js 的 plant/palm），另加轻量热带灌木丛用于沙丘与山脚。
 */
export interface CoastPlantGeometry {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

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
    return i;
  }
  function quad(a: number, b: number, c: number, d: number): void {
    indices.push(a, b, c, c, d, a);
  }
  function mesh(): CoastPlantGeometry {
    return {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      colors: new Float32Array(colors),
      indices: new Uint32Array(indices),
    };
  }
  return { point, quad, cap: (a, b, c) => indices.push(a, b, c), mesh };
}

/** Ultra Water 的写实棕榈：弯曲树干、叶痕环、根部膝状隆起与羽状叶。 */
export function buildCoastPalm(detailed = true): CoastPlantGeometry {
  const geo = createPlantBuilder();
  const random = randomStream(130);
  const blade = randomStream(239);
  const scar = randomStream(591);
  const sides = detailed ? 8 : 5;
  const levels = detailed ? 36 : 5;
  const bark = [0.221, 0.164, 0.117];
  const bend = (t: number): number => 3.45 * t - 1.34 * t * t + 0.31 * Math.sin(t * Math.PI);
  for (let j = 0; j <= levels; j += 1) {
    const lower = detailed && j >= 3 && j <= 20;
    const pair = lower ? Math.floor(j / 3) : Math.ceil(j / 2);
    const groove = lower ? j % 3 === 1 : detailed && j % 2 === 1;
    const lip = lower && j % 3 === 2;
    let t = (j + (groove ? 0.74 : 0)) / levels;
    if (detailed && (j === 1 || j === 2)) {
      t = groove ? 0.072 : 0.079;
    } else if (lower) {
      const centre = 0.1 + 0.055 * (pair - 1) + 0.006 * Math.sin(4.7 * pair);
      t = centre + (groove ? 0 : lip ? 0.004 : -0.006);
    } else if (detailed && j > 20) {
      t =
        0.375 +
        (0.625 * (pair - 10)) / 8 +
        (pair < 18 ? 0.009 * Math.sin(4.7 * pair) : 0) -
        (groove ? 0.006 : 0);
    }
    const y = 11.5 * t - 0.5;
    const r = 0.25 - 0.13 * t + 0.204 * (1 - t) ** 10 + 0.24 * t ** 12;
    const k = 0.54 + 0.53 * t - 0.86 * t ** 5;
    const slope = (0.85 * Math.cos(t * Math.PI) + 3.45 - 2.68 * t) / 11.5;
    for (let i = 0; i < sides; i += 1) {
      const a = (i * Math.PI * 2) / sides;
      const x = Math.cos(a);
      const z = Math.sin(a);
      const wear = 0.62 + 0.24 * Math.sin(2 * a + pair * 1.77) + 0.12 * Math.cos(a - pair * 2.4);
      const ridge = groove ? -wear : lip ? wear : 0;
      const grain = 0.11 * Math.cos(3 * a + t * 3.6) + 0.08 * Math.sin(a + t * 13.7);
      const height = y + 0.052 * Math.cos(a - pair * 2.4) + 0.018 * scar() - (j ? 0 : 0.11);
      const radius = r * (0.974 + 0.04 * scar() + 0.039 * ridge + 0.062 * grain);
      const stain = 1 + ridge * (groove ? (lower ? 0.54 : 0.24) : 0.16);
      const p = geo.point(
        bend(t) + x * radius,
        height,
        z * radius,
        x,
        0.039 + 0.31 * ridge - x * slope,
        z,
        bark,
        k * (0.91 + grain + 0.17 * scar()) * stain * (j ? 1 : 0.26),
      );
      if (!j) continue;
      const q = ((i + 1) % sides) + j * sides;
      if (!detailed || j > 1) geo.quad(p - sides, p, q, q - sides);
    }
  }
  if (detailed) {
    const root = randomStream(23);
    for (let i = 0; i < sides; i += 1) {
      const next = (i + 1) % sides;
      const a = ((i + 0.35 + root() * 0.3) * Math.PI * 2) / sides;
      const x = Math.cos(a);
      const z = Math.sin(a);
      const reach = 0.46 + 0.055 * root();
      const toe = geo.point(x * reach, -0.65, z * reach, x, 0.12, z, bark, 0.14);
      const rise = 0.015 + 0.13 * root();
      const r = 0.395 + 0.024 * root() - 0.18 * rise;
      const knee = geo.point(
        bend((rise + 0.5) / 11.5) + x * r,
        rise,
        z * r,
        x,
        0.21,
        z,
        bark,
        0.29 + root() * 0.18,
      );
      geo.quad(i, i + sides, knee, toe);
      geo.cap(i + sides, next + sides, knee);
      geo.quad(toe, knee, next + sides, next);
    }
  }
  const fronds = 18;
  const steps = detailed ? 14 : 8;
  for (let j = 0; j < fronds; j += 1) {
    const age = j / (fronds - 1);
    const a = j * 2.39996 + random() * 0.39;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const size = 1.48 + 3.43 * Math.sin(age * 2.72) + random() * 0.39;
    const lift = 5.4 - 4.95 * age + random() * 0.58;
    const curl = 1.65 + 2.78 * age + random() * 0.48;
    const twist = (random() - 0.5) * 0.83;
    const sweep = (random() - 0.5) * 0.94;
    const folded = Math.max(0, 1 - age * 4.4);
    const width = (0.6 + random() * 0.26) * (1 - 0.41 * folded);
    const taper = (detailed ? 0.62 : 0.58) + 0.42 * folded;
    const green =
      age > 0.95
        ? [0.135, 0.1, 0.048]
        : [
            0.037 + 0.038 * (1 - age) ** 2,
            0.079 + 0.064 * (1 - age) + 0.041 * random(),
            0.038 + 0.009 * age,
          ];
    const leaf = (t: number, side: number, light: number, sag = 0): number => {
      const r = size * t;
      const fold = folded * (1 - 0.52 * t);
      const y =
        11.14 -
        age * 0.43 +
        lift * t -
        curl * t * t -
        Math.abs(side) * (0.53 - 0.87 * fold) +
        side * twist * t -
        sag * (1 - fold);
      const slope = (2 * curl * t - lift) / size;
      const z = side + sweep * t * t;
      const roll = (0.87 - 1.62 * fold) * side - twist * t;
      const color =
        Math.abs(side) < 0.08 ? [green[0]! * 1.35, green[1]! * 1.05, green[2]! * 0.82] : green;
      return geo.point(
        bend(1) + r * dx - z * dz,
        y,
        r * dz + z * dx,
        slope * dx - roll * dz,
        1,
        slope * dz + roll * dx,
        color,
        light * (0.24 + 0.87 * Math.sqrt(t)),
      );
    };
    let left = 0;
    let right = 0;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      if (!detailed) {
        if (i) {
          const mid = leaf(Math.max(0, (i - 1.49) / steps), 0, 0.91);
          const spine = leaf(t, 0, 1.13);
          const w = width * Math.sin(((i - 0.5) * Math.PI) / steps) ** taper;
          const l = leaf(t + w * 0.082, -w * (0.67 + blade() * 0.44), 0.67, 0.12 * blade());
          const r = leaf(t + w * 0.096, w * (0.68 + blade() * 0.47), 0.88, 0.16 * blade());
          geo.cap(mid, l, spine);
          geo.cap(mid, spine, r);
        }
        continue;
      }
      const rib = 0.016 + 0.052 * (1 - t);
      const l = leaf(t, -rib, 1.28);
      const r = leaf(t, rib, 1.05);
      if (i) {
        geo.quad(left, l, r, right);
        for (const s of [-1, 1]) {
          const fan = Math.sin(((i - 0.5) * Math.PI) / steps);
          const spread = width * (0.64 + blade() * 0.51) * fan ** taper;
          const forward = spread * (0.066 + 0.12 * t + blade() * 0.068);
          const sag = spread * (0.07 + blade() * 0.44);
          const tip = leaf(t + forward, spread * s, 0.76 + blade() * 0.41, sag);
          const base = leaf(
            t + forward - (0.31 + blade() * 0.38) / steps,
            spread * s * 0.76,
            0.61 + blade() * 0.4,
            sag * 0.53,
          );
          geo.quad(s < 0 ? left : right, s < 0 ? l : r, tip, base);
        }
      }
      left = l;
      right = r;
    }
  }
  return geo.mesh();
}

/** 低矮热带灌木/扇叶丛，用于沙丘与山脚植被带。 */
export function buildCoastBush(): CoastPlantGeometry {
  const geo = createPlantBuilder();
  const random = randomStream(931);
  const rootColor = [0.028, 0.075, 0.03];
  const root = geo.point(0, -0.06, 0, 0, 1, 0, rootColor, 0.07);
  const blades = 11;
  for (let j = 0; j < blades; j += 1) {
    const angle = (j / blades) * Math.PI * 2 + (random() - 0.5) * 0.5;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const length = 0.75 + random() * 0.95;
    const lift = 0.55 + random() * 0.55;
    const droop = 0.45 + random() * 0.5;
    const width = 0.06 + random() * 0.08;
    const green = [0.035 + random() * 0.035, 0.085 + random() * 0.075, 0.028 + random() * 0.035];
    const leaf = (t: number, across: number, light: number): number => {
      const r = length * t;
      const y = 0.05 + lift * t - droop * t * t;
      const side = across * width * Math.sin(Math.max(0.08, t) * Math.PI) ** 0.7;
      return geo.point(
        dx * r - dz * side,
        y,
        dz * r + dx * side,
        -dx * 0.25,
        1,
        -dz * 0.25,
        green,
        light * (0.35 + 0.65 * t),
      );
    };
    const steps = 4;
    let left = leaf(0, -1, 0.55);
    let right = leaf(0, 1, 0.55);
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const l = leaf(t, -1, 0.78 + 0.32 * Math.sin(t * Math.PI));
      const r = leaf(t, 1, 0.9 + 0.26 * Math.sin(t * Math.PI));
      geo.quad(left, l, r, right);
      left = l;
      right = r;
    }
  }
  // 中央一簇短而挺立的嫩叶。
  for (let j = 0; j < 4; j += 1) {
    const a = j * 1.5708 + 0.35;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const tip = geo.point(
      dx * 0.18,
      0.72 + j * 0.06,
      dz * 0.18,
      dx * 0.3,
      1,
      dz * 0.3,
      [0.05, 0.12, 0.04],
      0.9,
    );
    const l = geo.point(
      dx * 0.05 - dz * 0.045,
      0.05,
      dz * 0.05 + dx * 0.045,
      -dx * 0.2,
      1,
      -dz * 0.2,
      [0.03, 0.08, 0.03],
      0.5,
    );
    const r = geo.point(
      dx * 0.05 + dz * 0.045,
      0.05,
      dz * 0.05 - dx * 0.045,
      -dx * 0.2,
      1,
      -dz * 0.2,
      [0.03, 0.08, 0.03],
      0.5,
    );
    geo.cap(root, l, tip);
    geo.cap(root, tip, r);
  }
  return geo.mesh();
}
