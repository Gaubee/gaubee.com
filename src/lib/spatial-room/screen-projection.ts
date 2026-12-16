/** 世界屏幕四角→CSS投影（2026-12-15）：DOM 输入控件贴合电脑平面，而不是固定模态框。 */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** 解单应矩阵，矩形四角按左上/右上/右下/左下排列。退化/背面由调用者隐藏。 */
export function screenProjection(
  corners: readonly ScreenPoint[],
  width: number,
  height: number,
): string | null {
  if (
    corners.length !== 4 ||
    width <= 0 ||
    height <= 0 ||
    corners.some((point) => !Number.isFinite(point.x + point.y))
  )
    return null;
  const source = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
  const rows: number[][] = [];
  for (let index = 0; index < 4; index += 1) {
    const [x, y] = source[index];
    const { x: u, y: v } = corners[index];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let column = 0; column < 8; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < 8; row += 1) {
      if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    }
    if (Math.abs(rows[pivot][column]) < 1e-10) return null;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    const scale = rows[column][column];
    for (let entry = column; entry <= 8; entry += 1) rows[column][entry] /= scale;
    for (let row = 0; row < 8; row += 1) {
      if (row === column) continue;
      const factor = rows[row][column];
      for (let entry = column; entry <= 8; entry += 1)
        rows[row][entry] -= rows[column][entry] * factor;
    }
  }
  const [a, b, c, d, e, f, g, h] = rows.map((row) => row[8]);
  return `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, 1].join(",")})`;
}
