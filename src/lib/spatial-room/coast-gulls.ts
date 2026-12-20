/**
 * 海岸海鸥翱翔路线：移植并改编自 Ultra Water v2.0.3（MIT）的
 * `scripts/island/gull-flight.mjs`（连续滑翔—扑翼节律、向心转弯倾斜与爬升微分）。
 * 路线坐标映射到本场景海蚀柱、沙滩与礁石上方；共 12 条航线。
 */
export const COAST_GULL_COUNT = 12;

// [cx, cy, cz, rx, rz, angularRate, phase, wobble, climbAmp, flapPeriod,
//  flapOrigin, wingbeatHz, bodyScale]
const FLIGHTS: ReadonlyArray<readonly number[]> = [
  [13.2, 7.8, 42.0, 13.5, 8.6, 0.386, 1.32, 0.96, 0.58, 5.18, 2.995, 2.72, 1.0],
  [-9.4, 5.9, 36.5, 12.0, 8.2, -0.425, 3.85, 0.23, 0.58, 4.78, 0.16, 2.91, 0.94],
  [-2.8, 11.4, 39.5, 15.0, 10.4, 0.372, -1.83, 0.21, 0.93, 6.21, -1.18, 2.63, 1.02],
  [19.2, 5.3, 34.0, 7.2, 6.2, 0.657, -1.68, 0.27, 0.25, 4.31, 2.13, 2.93, 0.98],
  [-34.6, 9.4, 43.0, 12.4, 9.0, -0.438, 1.34, 0.37, 0.72, 6.03, 3.81, 2.74, 1.01],
  [30.2, 6.7, 48.0, 10.4, 11.4, 0.471, -1.18, 0.25, 0.74, 5.32, 0.43, 2.64, 0.96],
  [1.8, 6.1, 56.0, 17.6, 10.6, 0.349, -2.6, 0.25, 0.71, 5.51, 1.74, 2.63, 1.02],
  [-29.7, 8.4, 47.0, 11.8, 9.0, -0.415, 1.08, 0.2, 0.87, 5.14, -0.83, 2.83, 0.97],
  [30.8, 9.2, 52.0, 8.8, 10.2, 0.468, 2.18, 0.22, 0.93, 5.77, 3.46, 2.77, 0.94],
  // 近景航线：掠过露台前沙滩与礁石，默认机位即可看到清晰的扑翼与滑翔。
  [-3.6, 4.6, 17.0, 7.4, 5.0, 0.563, 0.42, 0.32, 0.42, 4.42, 0.88, 3.05, 0.92],
  [28.0, 8.8, 68.0, 9.6, 8.6, -0.382, 2.31, 0.26, 0.62, 5.36, 1.52, 2.78, 1.0],
  [-18.0, 6.4, 25.0, 9.2, 6.8, 0.452, -0.74, 0.28, 0.46, 5.04, 2.62, 2.86, 0.96],
];

/**
 * 写入每只海鸥的 16-float 记录：
 * [centre xyz + span scale, ahead xyz + phase, up xyz + effort power, across xyz + bank]。
 */
export function sampleCoastGullFlights(
  time: number,
  out: Float32Array<ArrayBufferLike> = new Float32Array(COAST_GULL_COUNT * 16),
): Float32Array<ArrayBufferLike> {
  const tau = Math.PI * 2;
  for (let i = 0; i < COAST_GULL_COUNT; i += 1) {
    const p = FLIGHTS[i]!;
    const k = i * 16;
    const t = p[5]! * time + p[6]!;
    const a = t + p[7]! * Math.sin(t);
    const rate = p[5]! * (1 + p[7]! * Math.cos(t));
    const s = Math.sin(a);
    const c = Math.cos(a);
    const vx = p[3]! * c * rate;
    const vz = -p[4]! * s * rate;
    const speed = Math.sqrt(vx * vx + vz * vz) || 1e-4;
    const cycle = (tau * (time - p[10]!)) / p[9]!;
    const breath = Math.sin(cycle);
    const effort = Math.cos(cycle);
    const u = Math.min(1, Math.max(0, (effort - 0.32) * 1.82));
    const power = u * u * (3 - 2 * u);
    const lift = a + 1.31 * i;
    const climb = 0.093 * (1 - 0.91 * p[7]! ** 6);
    const y = p[1]! + p[8]! * Math.sin(lift) + climb * (breath + 1);
    const vy = p[8]! * rate * Math.cos(lift) + (climb * effort * tau) / p[9]! || 0;
    const length = Math.sqrt(speed * speed + vy * vy) || 1;
    const flatX = vx / speed;
    const flatZ = vz / speed;
    const fy = vy / length;
    const upY = speed / length;
    const turn = (-p[3]! * p[4]! * rate * rate * rate) / speed;
    const bank = Math.atan(turn / 9.81) + 0.026 * Math.sin(1.62 * time + 3.47 * i);
    const roll = Math.sin(bank);
    const level = Math.cos(bank);
    out[k] = p[0]! + p[3]! * s;
    out[k + 1] = y;
    out[k + 2] = p[2]! + p[4]! * c;
    out[k + 3] = p[12]!;
    out[k + 4] = vx / length;
    out[k + 5] = fy;
    out[k + 6] = vz / length;
    out[k + 7] = tau * (p[11]! * time + 0.196 + i * 0.391) + 0.17 * breath;
    out[k + 8] = -flatX * fy * level - flatZ * roll;
    out[k + 9] = upY * level;
    out[k + 10] = -flatZ * fy * level + flatX * roll;
    out[k + 11] = power;
    out[k + 12] = -flatZ * level + flatX * fy * roll;
    out[k + 13] = -upY * roll;
    out[k + 14] = flatX * level + flatZ * fy * roll;
    out[k + 15] = bank;
  }
  return out;
}
