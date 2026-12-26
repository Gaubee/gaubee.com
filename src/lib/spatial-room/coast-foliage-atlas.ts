/**
 * 海岸植被程序化叶片图集（2026-12-26，阶段 1）：
 * 纯 JS 生成 512² RGBA 图集（4 列 × 2 行，每格 128×256），不依赖 Canvas/DOM，服务端单测可直接校验。
 * 每格是一种热带叶簇的 alpha-cutout 卡片：棕榈羽状叶、滨岸厚丛扇叶、海葡萄圆叶、沙丘草穗、
 * 雨林冠层枝叶、高地灌木枝、三角梅花簇、阔叶单叶。叶片用解析 SDF 形状 + 抗锯齿覆盖率绘制，
 * 透明区域 RGB 仍填叶片基色，避免 mip 过滤与双线性采样时边界发黑（premultiplied 伪影）。
 *
 * UV 约定：u 从左到右 0..1；v 以贴图顶行为 0（与引擎 MeshData.uvs 一致，raw rgba 上传不翻转）。
 */
export type FoliageCellName =
  | "palmFrond"
  | "bushSpray"
  | "seaGrape"
  | "duneGrass"
  | "canopySpray"
  | "uplandTwig"
  | "bougainvillea"
  | "broadLeaf";

export interface FoliageAtlasCell {
  readonly name: FoliageCellName;
  readonly col: number;
  readonly row: number;
  /** UV 矩形（u0,v0 左上 → u1,v1 右下；v 顶行为 0）。 */
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

export interface CoastFoliageAtlas {
  readonly width: number;
  readonly height: number;
  readonly cols: number;
  readonly rows: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  /** sRGB RGBA（4 B/像素，alpha 用于 alpha-cutout）。 */
  readonly rgba: Uint8Array;
  readonly cells: Record<FoliageCellName, FoliageAtlasCell>;
}

export const FOLIAGE_ATLAS_WIDTH = 512;
export const FOLIAGE_ATLAS_HEIGHT = 512;
export const FOLIAGE_ATLAS_COLS = 4;
export const FOLIAGE_ATLAS_ROWS = 2;

const CELL_ORDER: FoliageCellName[] = [
  "palmFrond",
  "bushSpray",
  "seaGrape",
  "duneGrass",
  "canopySpray",
  "uplandTwig",
  "bougainvillea",
  "broadLeaf",
];

type RGB = [number, number, number];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp01(t);
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

/** 叶片颜色：sRGB 0..1（写入 Uint8 时 ×255 取整）。 */
const LEAF_DARK: RGB = [0.075, 0.24, 0.085];
const LEAF_MID: RGB = [0.115, 0.34, 0.115];
const LEAF_LIGHT: RGB = [0.19, 0.44, 0.16];
const LEAF_YOUNG: RGB = [0.28, 0.5, 0.17];
const LEAF_DRY: RGB = [0.42, 0.36, 0.15];
const BARK: RGB = [0.22, 0.17, 0.11];
const BRACT_A: RGB = [0.72, 0.14, 0.42];
const BRACT_B: RGB = [0.86, 0.28, 0.56];

/** 图集一块单格的像素画布（RGB 基色已填满，alpha=0）。 */
interface CellCanvas {
  readonly w: number;
  readonly h: number;
  readonly rgba: Uint8Array;
  readonly base: RGB;
}

function createCellCanvas(w: number, h: number, base: RGB): CellCanvas {
  const rgba = new Uint8Array(w * h * 4);
  const r = Math.round(base[0] * 255);
  const g = Math.round(base[1] * 255);
  const b = Math.round(base[2] * 255);
  for (let i = 0; i < w * h; i += 1) {
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = 0;
  }
  return { w, h, rgba, base };
}

/** 源覆盖合成：dst = src over dst（alpha 混合，保留非预乘 RGB）。 */
function overPixel(cell: CellCanvas, x: number, y: number, color: RGB, cov: number): void {
  if (x < 0 || y < 0 || x >= cell.w || y >= cell.h) return;
  const k = clamp01(cov);
  if (k <= 0.002) return;
  const i = (y * cell.w + x) * 4;
  const da = cell.rgba[i + 3]! / 255;
  const outA = k + da * (1 - k);
  if (outA <= 1e-4) return;
  for (let c = 0; c < 3; c += 1) {
    const d = cell.rgba[i + c]! / 255;
    const s = color[c]!;
    const out = (s * k + d * da * (1 - k)) / outA;
    cell.rgba[i + c] = Math.round(clamp01(out) * 255);
  }
  cell.rgba[i + 3] = Math.round(clamp01(outA) * 255);
}

interface BladeSpec {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** 最宽处半宽（像素）。 */
  width: number;
  colorBase: RGB;
  colorTip: RGB;
  /** 叶脉亮度（0 关闭）。 */
  vein?: number;
  /** 宽度轮廓指数：0.62 尖两端；0.35 更圆润；1 更尖。 */
  profile?: number;
  /** 内缩像素（避免锯齿边缘）。 */
  inset?: number;
}

/**
 * 绘制一片披针/卵形叶：以 A→B 为轴，半宽 profile 曲线（sin(πu)^p）。
 * 返回覆盖的像素范围；覆盖率以像素单位抗锯齿。
 */
function drawBlade(cell: CellCanvas, spec: BladeSpec): void {
  const { ax, ay, bx, by, width } = spec;
  const ex = bx - ax;
  const ey = by - ay;
  const len2 = ex * ex + ey * ey;
  if (len2 < 1e-3 || width <= 0.2) return;
  const len = Math.sqrt(len2);
  const ux = ex / len;
  const uy = ey / len;
  const px = -uy;
  const py = ux;
  const profile = spec.profile ?? 0.62;
  const vein = spec.vein ?? 0;
  const pad = 1.5;
  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - width - pad));
  const maxX = Math.min(cell.w - 1, Math.ceil(Math.max(ax, bx) + width + pad));
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - width - pad));
  const maxY = Math.min(cell.h - 1, Math.ceil(Math.max(ay, by) + width + pad));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const rx = x + 0.5 - ax;
      const ry = y + 0.5 - ay;
      const t = (rx * ex + ry * ey) / len2;
      if (t <= 0 || t >= 1) continue;
      const along = rx * ux + ry * uy;
      const across = rx * px + ry * py;
      const half = width * Math.sin((Math.PI * along) / len) ** profile;
      if (half <= 0.15) continue;
      const d = Math.abs(across) - half;
      if (d > 0.75) continue;
      const cov = clamp01(0.5 - d);
      if (cov <= 0.01) continue;
      let color = mixRgb(spec.colorBase, spec.colorTip, t);
      if (vein > 0) {
        const mid = Math.abs(across) / Math.max(half, 0.5);
        const rib = Math.max(0, 1 - mid * 6) * vein;
        color = [
          clamp01(color[0] + rib * 0.2),
          clamp01(color[1] + rib * 0.16),
          clamp01(color[2] + rib * 0.05),
        ];
        // 侧脉细纹
        const side =
          Math.max(0, Math.sin((along * 0.42 - Math.abs(across) * 0.5) * 1.1)) * 0.08 * vein;
        color = [clamp01(color[0] - side), clamp01(color[1] + side * 0.6), clamp01(color[2])];
      }
      // 叶缘轻微压暗
      const edge = clamp01((half - Math.abs(across)) / 1.5);
      const dark = 0.82 + 0.18 * edge;
      color = [color[0] * dark, color[1] * dark, color[2] * dark];
      overPixel(cell, x, y, color, cov);
    }
  }
}

/** 画一条细茎（胶囊形）。 */
function drawStem(
  cell: CellCanvas,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
  color: RGB,
): void {
  const ex = bx - ax;
  const ey = by - ay;
  const len2 = ex * ex + ey * ey;
  if (len2 < 1e-4) return;
  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - radius - 1));
  const maxX = Math.min(cell.w - 1, Math.ceil(Math.max(ax, bx) + radius + 1));
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - radius - 1));
  const maxY = Math.min(cell.h - 1, Math.ceil(Math.max(ay, by) + radius + 1));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const rx = x + 0.5 - ax;
      const ry = y + 0.5 - ay;
      const t = clamp01((rx * ex + ry * ey) / len2);
      const dx = rx - ex * t;
      const dy = ry - ey * t;
      const d = Math.hypot(dx, dy) - radius;
      if (d > 0.75) continue;
      const cov = clamp01(0.5 - d);
      if (cov <= 0.01) continue;
      const shade = 0.86 + 0.22 * (dx / Math.max(radius * 2, 0.5));
      overPixel(cell, x, y, [color[0] * shade, color[1] * shade, color[2] * shade], cov);
    }
  }
}

/** 叶轴基部到叶尖的点。 */
function pointOn(ax: number, ay: number, bx: number, by: number, t: number): [number, number] {
  return [ax + (bx - ax) * t, ay + (by - ay) * t];
}

/** 沿二次贝塞尔叶轴取点（叶轴轻微弯向一侧）。 */
function quadPoint(
  ax: number,
  ay: number,
  cx: number,
  cy: number,
  bx: number,
  by: number,
  t: number,
): [number, number] {
  const u = 1 - t;
  return [u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by];
}

function cellPalmFrond(cell: CellCanvas): void {
  const { w, h } = cell;
  // 椰子羽状叶：细长叶轴自下而上，两侧密排 22 对细窄尖锐羽片（外段微垂），
  // 羽片间留透明缝隙，避免整片糊成宽叶/蕨叶轮廓。
  const baseX = w * 0.5;
  const baseY = h * 0.985;
  const ctrlX = w * 0.535;
  const ctrlY = h * 0.52;
  const tipX = w * 0.505;
  const tipY = h * 0.03;
  // 叶轴：三段胶囊随弯度递减半径。
  const a1 = quadPoint(baseX, baseY, ctrlX, ctrlY, tipX, tipY, 0.25);
  const a2 = quadPoint(baseX, baseY, ctrlX, ctrlY, tipX, tipY, 0.5);
  const a3 = quadPoint(baseX, baseY, ctrlX, ctrlY, tipX, tipY, 0.76);
  drawStem(cell, baseX, baseY, a1[0], a1[1], 2.1, BARK);
  drawStem(cell, a1[0], a1[1], a2[0], a2[1], 1.8, BARK);
  drawStem(cell, a2[0], a2[1], a3[0], a3[1], 1.5, BARK);
  drawStem(cell, a3[0], a3[1], tipX, tipY, 1.2, BARK);
  const pairs = 22;
  for (let i = 0; i < pairs; i += 1) {
    const t = 0.045 + (i / (pairs - 1)) * 0.91;
    const [px, py] = quadPoint(baseX, baseY, ctrlX, ctrlY, tipX, tipY, t);
    // 羽片全长：中段最长，基部与梢部收短（椰叶纺锤形轮廓）。
    const spread = Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.94)) ** 0.55;
    const jitter = 0.9 + (0.12 * ((i * 5) % 3)) / 2;
    const len = w * (0.115 + 0.33 * spread) * jitter;
    // 羽片相对水平线的上扬角：基部略平展，梢部更贴轴向上。
    const angle = lerp(0.42, 1.06, t) + 0.05 * Math.sin(i * 1.7);
    // 颜色：基部稍暗、梢部更亮；逐片微差。
    const tone = 0.82 + 0.18 * spread + 0.06 * Math.sin(i * 2.3);
    for (const sign of [-1, 1]) {
      const dx = Math.cos(angle);
      const dy = -Math.sin(angle);
      const midX = px + sign * len * 0.56 * dx;
      const midY = py + len * 0.56 * dy;
      // 外段微垂：上扬角减小，羽片尖自然下落。
      const droop = 0.34 + 0.1 * Math.sin(i * 0.9);
      const tx = px + sign * len * Math.cos(angle - droop);
      const ty = py + len * Math.sin(angle - droop);
      const half = w * (0.025 + 0.011 * spread);
      const baseCol = mixRgb(LEAF_DARK, LEAF_MID, clamp01(tone * 0.46 + t * 0.2));
      const tipCol = mixRgb(LEAF_MID, LEAF_LIGHT, clamp01(0.34 + 0.42 * t + 0.1 * tone));
      drawBlade(cell, {
        ax: px + sign * 0.6,
        ay: py + 0.4,
        bx: midX,
        by: midY,
        width: half,
        colorBase: baseCol,
        colorTip: mixRgb(baseCol, tipCol, 0.55),
        profile: 0.82,
        vein: 0.28,
      });
      drawBlade(cell, {
        ax: midX - sign * 0.5,
        ay: midY + 0.2,
        bx: tx,
        by: ty,
        width: half * 0.74,
        colorBase: mixRgb(baseCol, tipCol, 0.55),
        colorTip: tipCol,
        profile: 0.88,
        vein: 0.22,
      });
    }
  }
  // 顶梢小叶（两片并拢）。
  for (const sign of [-1, 1]) {
    drawBlade(cell, {
      ax: tipX,
      ay: tipY + h * 0.075,
      bx: tipX + sign * w * 0.045,
      by: tipY - 1,
      width: w * 0.03,
      colorBase: LEAF_MID,
      colorTip: LEAF_LIGHT,
      profile: 0.85,
      vein: 0.2,
    });
  }
}

function cellBushSpray(cell: CellCanvas): void {
  const { w, h } = cell;
  const rootX = w * 0.5;
  const rootY = h * 0.97;
  drawStem(cell, rootX, rootY, rootX, h * 0.62, 2.6, BARK);
  // 7 片扇叶自中心放射（滨岸厚丛）
  const leaves: Array<[number, number, number, number]> = [
    [0.08, 0.5, 0.16, 0.06],
    [0.31, 0.44, 0.36, 0.03],
    [0.53, 0.42, 0.58, 0.02],
    [0.74, 0.44, 0.79, 0.04],
    [0.95, 0.5, 0.96, 0.09],
    [0.2, 0.7, 0.06, 0.38],
    [0.82, 0.7, 0.94, 0.37],
  ];
  for (let i = 0; i < leaves.length; i += 1) {
    const [tx, ty, ux, uy] = leaves[i]!;
    const tipX = w * tx;
    const tipY = h * ty;
    const bend = w * 0.24;
    const midX = lerp(rootX, tipX, 0.55) + (ux - 0.5) * bend;
    const midY = lerp(rootY, tipY, 0.55) + (uy - 0.5) * bend;
    const leafBase = mixRgb(LEAF_DARK, LEAF_MID, 0.2 + 0.1 * (i % 3));
    const leafTip = mixRgb(LEAF_MID, LEAF_LIGHT, 0.35 + 0.15 * ((i + 1) % 3));
    drawBlade(cell, {
      ax: rootX,
      ay: rootY - h * 0.04,
      bx: midX,
      by: midY,
      width: w * 0.125,
      colorBase: leafBase,
      colorTip: leafTip,
      profile: 0.45,
      vein: 0.4,
    });
    drawBlade(cell, {
      ax: midX,
      ay: midY,
      bx: tipX,
      by: tipY,
      width: w * 0.115,
      colorBase: leafTip,
      colorTip: mixRgb(LEAF_LIGHT, LEAF_YOUNG, 0.28),
      profile: 0.42,
      vein: 0.35,
    });
  }
}

function cellSeaGrape(cell: CellCanvas): void {
  const { w, h } = cell;
  const rootX = w * 0.5;
  const rootY = h * 0.98;
  drawStem(cell, rootX, rootY, rootX, h * 0.6, 2.4, BARK);
  // 海葡萄：圆形阔叶沿枝条交错
  const spots: Array<[number, number, number, number, number]> = [
    [0.24, 0.42, 0.78, 0.28, 0.16],
    [0.76, 0.4, 0.3, 0.26, 0.14],
    [0.5, 0.26, 0.52, 0.25, 0.13],
    [0.14, 0.68, 0.2, 0.25, 0.13],
    [0.86, 0.66, 0.86, 0.24, 0.12],
    [0.5, 0.58, 0.18, 0.28, 0.16],
    [0.34, 0.79, 0.72, 0.28, 0.12],
    [0.68, 0.8, 0.24, 0.26, 0.11],
  ];
  for (let i = 0; i < spots.length; i += 1) {
    const [cx, cy, ang, radius, aspect] = spots[i]!;
    const rx = w * radius;
    const ry = rx * aspect * 2.4;
    const dirX = Math.cos(ang * Math.PI);
    const dirY = Math.sin(ang * Math.PI);
    const baseX = w * cx - dirX * rx * 0.35;
    const baseY = h * cy + dirY * ry * 0.2;
    const tipX = baseX + dirX * rx * 1.6;
    const tipY = baseY - dirY * ry * 1.25;
    drawBlade(cell, {
      ax: baseX,
      ay: baseY,
      bx: tipX,
      by: tipY,
      width: rx * 0.62,
      colorBase: mixRgb(LEAF_DARK, LEAF_MID, 0.25 + 0.12 * (i % 4)),
      colorTip: mixRgb(LEAF_MID, LEAF_LIGHT, 0.45 + 0.12 * ((i + 2) % 3)),
      profile: 0.5,
      vein: 0.55,
    });
  }
}

function cellDuneGrass(cell: CellCanvas): void {
  const { w, h } = cell;
  const baseX = w * 0.5;
  const baseY = h * 0.985;
  // 11 片细长草叶交叉微倾
  for (let i = 0; i < 11; i += 1) {
    const f = i / 10;
    const spread = (f - 0.5) * 2; // -1..1
    const lean = spread * w * 0.38;
    const height = h * (0.6 + 0.36 * Math.cos(spread * 1.25));
    const tipX = baseX + lean + (i % 2 === 0 ? 1 : -1) * w * 0.12;
    const tipY = baseY - height;
    const midX = baseX + lean * 0.4;
    const midY = baseY - height * 0.56;
    const dry = i % 5 === 3;
    const base = dry
      ? mixRgb(LEAF_DRY, LEAF_MID, 0.4)
      : mixRgb(LEAF_DARK, LEAF_MID, 0.2 + f * 0.25);
    const tip = dry ? LEAF_DRY : mixRgb(LEAF_MID, LEAF_YOUNG, 0.35 + f * 0.35);
    drawBlade(cell, {
      ax: baseX + spread * w * 0.06,
      ay: baseY,
      bx: midX,
      by: midY,
      width: w * (0.044 + 0.012 * (1 - Math.abs(spread))),
      colorBase: base,
      colorTip: tip,
      profile: 1.15,
      vein: 0,
    });
    drawBlade(cell, {
      ax: midX,
      ay: midY,
      bx: tipX,
      by: tipY,
      width: w * 0.027,
      colorBase: tip,
      colorTip: dry ? LEAF_DRY : LEAF_YOUNG,
      profile: 1.3,
      vein: 0,
    });
  }
}

function cellCanopySpray(cell: CellCanvas): void {
  const { w, h } = cell;
  const baseX = w * 0.5;
  const baseY = h * 0.985;
  const tipX = w * 0.51;
  const tipY = h * 0.05;
  drawStem(cell, baseX, baseY, tipX, tipY, 2.0, BARK);
  // 中轴两侧交错的小卵叶（约 18 片），表现雨林冠层末梢
  const pairs = 9;
  for (let i = 0; i < pairs; i += 1) {
    const t = 0.08 + (i / (pairs - 1)) * 0.84;
    const [px, py] = pointOn(baseX, baseY, tipX, tipY, t);
    const scale = Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.86)) ** 0.5;
    const len = w * (0.18 + 0.28 * scale);
    for (const sign of [-1, 1]) {
      const ang = lerp(0.85, 0.5, t) * (sign > 0 ? 1 : -1);
      const bx = px + Math.cos(ang) * len * 0.62 - Math.sin(ang) * len * 0.45 * sign;
      const by = py - Math.sin(Math.abs(ang)) * len * 0.58;
      const shade = 0.12 * (sign > 0 ? 1 : -0.5) + 0.1 * (i % 3);
      drawBlade(cell, {
        ax: px,
        ay: py,
        bx,
        by,
        width: w * (0.05 + 0.022 * scale),
        colorBase: mixRgb(LEAF_DARK, LEAF_MID, 0.28 + shade),
        colorTip: mixRgb(LEAF_MID, LEAF_LIGHT, 0.42 + shade),
        profile: 0.55,
        vein: 0.42,
      });
    }
  }
  drawBlade(cell, {
    ax: tipX,
    ay: tipY + h * 0.07,
    bx: tipX,
    by: tipY - 1,
    width: w * 0.055,
    colorBase: LEAF_MID,
    colorTip: LEAF_LIGHT,
    profile: 0.55,
    vein: 0.4,
  });
}

function cellUplandTwig(cell: CellCanvas): void {
  const { w, h } = cell;
  const baseX = w * 0.5;
  const baseY = h * 0.985;
  drawStem(cell, baseX, baseY, baseX, h * 0.15, 2.2, BARK);
  for (let i = 0; i < 12; i += 1) {
    const t = 0.12 + (i / 11) * 0.78;
    const y = lerp(baseY, h * 0.12, t);
    const sign = i % 2 === 0 ? -1 : 1;
    const len = w * (0.24 + 0.16 * Math.sin(t * Math.PI));
    const ax = baseX;
    const bx = baseX + sign * len;
    const by = y - len * 0.72;
    drawStem(cell, ax, y, bx, by, 1.5, BARK);
    drawBlade(cell, {
      ax: bx - sign * len * 0.1,
      ay: by + len * 0.08,
      bx: bx + sign * len * 0.28,
      by: by - len * 0.1,
      width: w * 0.045,
      colorBase: mixRgb(LEAF_DARK, LEAF_MID, 0.2 + 0.08 * (i % 4)),
      colorTip: mixRgb(LEAF_MID, LEAF_LIGHT, 0.35 + 0.1 * (i % 3)),
      profile: 0.7,
      vein: 0.35,
    });
  }
}

function cellBougainvillea(cell: CellCanvas): void {
  const { w, h } = cell;
  const baseX = w * 0.5;
  const baseY = h * 0.98;
  drawStem(cell, baseX, baseY, baseX, h * 0.7, 2.0, BARK);
  // 绿色底叶 + 洋红苞片簇
  for (let i = 0; i < 11; i += 1) {
    const a = (i / 11) * Math.PI * 2 + 0.3;
    const r = w * (0.2 + 0.1 * (i % 3));
    const cx = w * 0.5 + Math.cos(a) * r;
    const cy = h * 0.42 + Math.sin(a) * r * 1.6;
    if (i % 3 === 0) {
      drawStem(cell, baseX, h * 0.74, cx, cy, 1.1, BARK);
    }
    const bract = i % 4 !== 3;
    const colorA = bract ? BRACT_A : LEAF_MID;
    const colorB = bract ? BRACT_B : LEAF_LIGHT;
    const leafLen = w * (bract ? 0.22 : 0.26);
    const dirX = Math.cos(a + 0.5);
    const dirY = Math.sin(a + 0.5);
    drawBlade(cell, {
      ax: cx - dirX * leafLen * 0.4,
      ay: cy - dirY * leafLen * 0.4,
      bx: cx + dirX * leafLen * 0.75,
      by: cy + dirY * leafLen * 0.75,
      width: w * (bract ? 0.075 : 0.06),
      colorBase: colorA,
      colorTip: colorB,
      profile: 0.5,
      vein: bract ? 0.3 : 0.4,
    });
  }
}

function cellBroadLeaf(cell: CellCanvas): void {
  const { w, h } = cell;
  drawBlade(cell, {
    ax: w * 0.5,
    ay: h * 0.98,
    bx: w * 0.52,
    by: h * 0.03,
    width: w * 0.42,
    colorBase: LEAF_DARK,
    colorTip: LEAF_LIGHT,
    profile: 0.55,
    vein: 0.7,
  });
}

const CELL_PAINTERS: Record<FoliageCellName, (cell: CellCanvas) => void> = {
  palmFrond: cellPalmFrond,
  bushSpray: cellBushSpray,
  seaGrape: cellSeaGrape,
  duneGrass: cellDuneGrass,
  canopySpray: cellCanopySpray,
  uplandTwig: cellUplandTwig,
  bougainvillea: cellBougainvillea,
  broadLeaf: cellBroadLeaf,
};

/**
 * 生成海岸植被叶片图集（确定性，同一输入每次字节一致）。
 * 512²、4×2 格；每格 128×256。耗时约 10–25ms。
 */
export function createCoastFoliageAtlas(): CoastFoliageAtlas {
  const width = FOLIAGE_ATLAS_WIDTH;
  const height = FOLIAGE_ATLAS_HEIGHT;
  const cols = FOLIAGE_ATLAS_COLS;
  const rows = FOLIAGE_ATLAS_ROWS;
  const cellWidth = width / cols;
  const cellHeight = height / rows;
  const rgba = new Uint8Array(width * height * 4);
  const cells = {} as Record<FoliageCellName, FoliageAtlasCell>;
  for (let index = 0; index < CELL_ORDER.length; index += 1) {
    const name = CELL_ORDER[index]!;
    const col = index % cols;
    const row = Math.floor(index / cols);
    cells[name] = {
      name,
      col,
      row,
      u0: col / cols,
      v0: row / rows,
      u1: (col + 1) / cols,
      v1: (row + 1) / rows,
    };
    const baseColor = name === "bougainvillea" ? mixRgb(BRACT_A, LEAF_MID, 0.45) : LEAF_MID;
    const cell = createCellCanvas(cellWidth, cellHeight, baseColor);
    CELL_PAINTERS[name](cell);
    // 写回整张图集：透明区 RGB 用单元基色填充（避免采样/过滤黑边）。
    for (let y = 0; y < cellHeight; y += 1) {
      for (let x = 0; x < cellWidth; x += 1) {
        const src = (y * cellWidth + x) * 4;
        const dst = ((row * cellHeight + y) * width + col * cellWidth + x) * 4;
        rgba[dst] = cell.rgba[src]!;
        rgba[dst + 1] = cell.rgba[src + 1]!;
        rgba[dst + 2] = cell.rgba[src + 2]!;
        rgba[dst + 3] = cell.rgba[src + 3]!;
      }
    }
  }
  return { width, height, cols, rows, cellWidth, cellHeight, rgba, cells };
}

/** 图集纹理描述（引擎 baseColorTexture 接受 raw rgba；srgb 让硬件按 sRGB 解码）。 */
export function foliageAtlasTextureSource(atlas: CoastFoliageAtlas): {
  rgba: Uint8Array;
  width: number;
  height: number;
  srgb: true;
} {
  return { rgba: atlas.rgba, width: atlas.width, height: atlas.height, srgb: true };
}
