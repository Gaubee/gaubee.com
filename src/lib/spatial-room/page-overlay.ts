/**
 * 书页 DOM 覆盖层辅助（2026-12-16）。
 *
 * - 原生 HTML-in-Canvas 能力探测（Chrome 157+ 的 2D drawElementImage 路径）。
 * - 由 3D 页面四角屏幕坐标求 2D 投影单应矩阵，生成 CSS matrix3d，使可交互
 *   HTML 页面的布局盒与 3D 书页在屏幕上完全重合（链接点击/文本选择命中一致）。
 */

export interface NativeCanvasSupport {
  requestPaint: boolean;
  drawElementImage: boolean;
  layoutSubtree: boolean;
}

export function nativeHtmlCanvasSupport(): NativeCanvasSupport {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { requestPaint: false, drawElementImage: false, layoutSubtree: false };
  }
  const canvasProto = HTMLCanvasElement.prototype as HTMLCanvasElement & {
    requestPaint?: unknown;
  };
  const ctxProto = CanvasRenderingContext2D.prototype as CanvasRenderingContext2D & {
    drawElementImage?: unknown;
  };
  return {
    requestPaint: typeof canvasProto.requestPaint === "function",
    drawElementImage: typeof ctxProto.drawElementImage === "function",
    layoutSubtree: "content" in canvasProto,
  };
}

export function supportsNativeHtmlCanvas(): boolean {
  const support = nativeHtmlCanvasSupport();
  return support.requestPaint && support.drawElementImage && support.layoutSubtree;
}

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] | null {
  const n = rhs.length;
  const a = matrix.map((row, index) => [...row, rhs[index]!]);
  for (let column = 0; column < n; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < n; row += 1) {
      if (Math.abs(a[row]![column]!) > Math.abs(a[pivot]![column]!)) pivot = row;
    }
    if (Math.abs(a[pivot]![column]!) < 1e-9) return null;
    if (pivot !== column) {
      const temp = a[pivot]!;
      a[pivot] = a[column]!;
      a[column] = temp;
    }
    const divisor = a[column]![column]!;
    for (let c = column; c <= n; c += 1) a[column]![c] = a[column]![c]! / divisor;
    for (let row = 0; row < n; row += 1) {
      if (row === column) continue;
      const factor = a[row]![column]!;
      if (factor === 0) continue;
      for (let c = column; c <= n; c += 1) {
        a[row]![c] = a[row]![c]! - factor * a[column]![c]!;
      }
    }
  }
  const result = a.map((row) => row[n]!);
  return result.every(Number.isFinite) ? result : null;
}

function formatNumber(value: number): string {
  if (Math.abs(value) < 1e-9) return "0";
  return value.toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
}

/**
 * 求将 (0,0)-(width,height) 矩形映射到目标四边形的 CSS matrix3d。
 * targets 顺序与 CSS 文档坐标一致：左上、右上、右下、左下（CSS 像素）。
 */
export function overlayMatrix3d(
  width: number,
  height: number,
  targets: readonly (readonly [number, number])[],
): string | null {
  if (targets.length !== 4) return null;
  for (const [x, y] of targets) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  }
  const sources: Array<[number, number]> = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
  const matrix: number[][] = [];
  const rhs: number[] = [];
  for (let index = 0; index < 4; index += 1) {
    const [u, v] = sources[index]!;
    const [x, y] = targets[index]!;
    matrix.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    rhs.push(x);
    matrix.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    rhs.push(y);
  }
  const solution = solveLinearSystem(matrix, rhs);
  if (!solution) return null;
  const [a, b, c, d, e, f, g, h] = solution as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const values = [a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, 1];
  return `matrix3d(${values.map(formatNumber).join(",")})`;
}
