/**
 * 视锥平面数学（CPU 空间分块剔除）：从列主序 viewProjection 提取 6 个裁剪平面并做 AABB 相交测试。
 * 纯逻辑模块，server vitest project 可直接测试。
 */
export interface FrustumBox {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/** 从列主序 viewProjection（OpenGL 风格 z ∈ [-1, 1]）提取 6 个平面 [nx, ny, nz, d]（向内为正）。 */
export function extractFrustumPlanes(
  viewProjection: ArrayLike<number>,
  out: Float32Array = new Float32Array(24),
): Float32Array {
  const m = viewProjection;
  const m0 = m[0]!,
    m1 = m[1]!,
    m2 = m[2]!,
    m3 = m[3]!;
  const m4 = m[4]!,
    m5 = m[5]!,
    m6 = m[6]!,
    m7 = m[7]!;
  const m8 = m[8]!,
    m9 = m[9]!,
    m10 = m[10]!,
    m11 = m[11]!;
  const m12 = m[12]!,
    m13 = m[13]!,
    m14 = m[14]!,
    m15 = m[15]!;
  // 行向量：row0=(m0,m4,m8,m12), row1=(m1,m5,m9,m13), row2=(m2,m6,m10,m14), row3=(m3,m7,m11,m15)
  const set = (offset: number, x: number, y: number, z: number, w: number): void => {
    const length = Math.hypot(x, y, z);
    if (length > 1e-8) {
      x /= length;
      y /= length;
      z /= length;
      w /= length;
    }
    out[offset] = x;
    out[offset + 1] = y;
    out[offset + 2] = z;
    out[offset + 3] = w;
  };
  set(0, m3 + m0, m7 + m4, m11 + m8, m15 + m12); // left
  set(4, m3 - m0, m7 - m4, m11 - m8, m15 - m12); // right
  set(8, m3 + m1, m7 + m5, m11 + m9, m15 + m13); // bottom
  set(12, m3 - m1, m7 - m5, m11 - m9, m15 - m13); // top
  set(16, m3 + m2, m7 + m6, m11 + m10, m15 + m14); // near
  set(20, m3 - m2, m7 - m6, m11 - m10, m15 - m14); // far
  return out;
}

/**
 * AABB 与视锥是否可能相交。`margin` 向外扩张平面（米）：用于让投影阴影的物体在相机外仍保留
 * 足够安全边距，避免静态阴影贴图缺少可见阴影的投射者。
 */
export function frustumIntersectsAabb(
  planes: ArrayLike<number>,
  box: FrustumBox,
  margin = 0,
): boolean {
  const { min, max } = box;
  for (let p = 0; p < 24; p += 4) {
    const nx = planes[p]!;
    const ny = planes[p + 1]!;
    const nz = planes[p + 2]!;
    // 取 AABB 在平面法向方向最远的角点（p-vertex）。
    const px = nx >= 0 ? max.x : min.x;
    const py = ny >= 0 ? max.y : min.y;
    const pz = nz >= 0 ? max.z : min.z;
    const distance = nx * px + ny * py + nz * pz + planes[p + 3]!;
    if (distance < -margin) return false;
  }
  return true;
}

export function boxFromMinMax(
  min: [number, number, number],
  max: [number, number, number],
): FrustumBox {
  return {
    min: { x: min[0], y: min[1], z: min[2] },
    max: { x: max[0], y: max[1], z: max[2] },
  };
}

/** 由几何 positions 构建 {min,max} 包围盒。 */
export function boundsFromPositions(positions: ArrayLike<number>): FrustumBox {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) {
    return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  }
  return { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } };
}
