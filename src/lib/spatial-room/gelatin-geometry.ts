/** Lightweight BufferGeometry + primitive builders for the native Gelatin room layer. */
import { Box3, Matrix4, Quaternion, Vector3 } from "./gelatin-math";

export class BufferAttribute {
  readonly array: Float32Array | Uint32Array | Uint16Array;
  readonly itemSize: number;
  count: number;
  private _version = 0;

  constructor(array: ArrayLike<number>, itemSize: number, normalized = false) {
    void normalized;
    this.array =
      array instanceof Float32Array || array instanceof Uint32Array || array instanceof Uint16Array
        ? array
        : new Float32Array(array);
    this.itemSize = itemSize;
    this.count = Math.floor(this.array.length / itemSize);
  }

  get version(): number {
    return this._version;
  }

  set needsUpdate(value: boolean) {
    if (value) this._version += 1;
    this._needsUpdate = value;
  }
  get needsUpdate(): boolean {
    return this._needsUpdate;
  }
  private _needsUpdate = false;

  setX(index: number, x: number): this {
    this.array[index * this.itemSize] = x;
    return this;
  }
  setY(index: number, y: number): this {
    this.array[index * this.itemSize + 1] = y;
    return this;
  }
  setZ(index: number, z: number): this {
    this.array[index * this.itemSize + 2] = z;
    return this;
  }
  setXY(index: number, x: number, y: number): this {
    this.array[index * this.itemSize] = x;
    this.array[index * this.itemSize + 1] = y;
    return this;
  }
  setXYZ(index: number, x: number, y: number, z: number): this {
    const o = index * this.itemSize;
    this.array[o] = x;
    this.array[o + 1] = y;
    this.array[o + 2] = z;
    return this;
  }
  getX(index: number): number {
    return this.array[index * this.itemSize]!;
  }
  getY(index: number): number {
    return this.array[index * this.itemSize + 1]!;
  }
  getZ(index: number): number {
    return this.array[index * this.itemSize + 2]!;
  }
  clone(): Float32BufferAttribute {
    return new Float32BufferAttribute(new Float32Array(this.array), this.itemSize);
  }
}

export class Float32BufferAttribute extends BufferAttribute {
  constructor(array: ArrayLike<number>, itemSize: number) {
    super(array instanceof Float32Array ? new Float32Array(array) : array, itemSize);
  }
}

function orientTriangles(
  positions: Float32Array,
  normals: Float32Array | null,
  indices: number[],
): void {
  if (!normals) return;
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i]!;
    const ib = indices[i + 1]!;
    const ic = indices[i + 2]!;
    const ax = positions[ia * 3]!,
      ay = positions[ia * 3 + 1]!,
      az = positions[ia * 3 + 2]!;
    const bx = positions[ib * 3]!,
      by = positions[ib * 3 + 1]!,
      bz = positions[ib * 3 + 2]!;
    const cx = positions[ic * 3]!,
      cy = positions[ic * 3 + 1]!,
      cz = positions[ic * 3 + 2]!;
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const anx = normals[ia * 3]! + normals[ib * 3]! + normals[ic * 3]!;
    const any = normals[ia * 3 + 1]! + normals[ib * 3 + 1]! + normals[ic * 3 + 1]!;
    const anz = normals[ia * 3 + 2]! + normals[ib * 3 + 2]! + normals[ic * 3 + 2]!;
    if (nx * anx + ny * any + nz * anz < 0) {
      indices[i + 1] = ic;
      indices[i + 2] = ib;
    }
  }
}

export class BufferGeometry {
  attributes: Record<string, BufferAttribute> = {};
  index: BufferAttribute | null = null;
  groups: Array<{ start: number; count: number; materialIndex?: number }> = [];
  userData: Record<string, unknown> = {};
  boundingBox: Box3 | null = null;
  boundingSphere: { center: Vector3; radius: number } | null = null;
  private _version = 0;
  /** True when geometry was built with Gelatin (v=0 top) UVs and MeshData. */
  gelatinNative = false;
  /** Pre-built Gelatin MeshData for glTF models. */
  gelatinMesh: unknown = null;

  get version(): number {
    return this._version;
  }
  markDirty(): void {
    this._version += 1;
    this.boundingBox = null;
    this.boundingSphere = null;
  }

  getAttribute(name: string): BufferAttribute {
    return this.attributes[name] as BufferAttribute;
  }
  setAttribute(name: string, attribute: BufferAttribute): this {
    this.attributes[name] = attribute;
    return this;
  }
  deleteAttribute(name: string): this {
    delete this.attributes[name];
    return this;
  }
  setIndex(index: BufferAttribute | number[] | Uint32Array | null): this {
    if (index === null) this.index = null;
    else if (index instanceof BufferAttribute) this.index = index;
    else
      this.index = new BufferAttribute(
        index instanceof Uint32Array ? index : new Uint32Array(index),
        1,
      );
    this.markDirty();
    return this;
  }
  getIndex(): BufferAttribute | null {
    return this.index;
  }
  addGroup(start: number, count: number, materialIndex = 0): void {
    this.groups.push({ start, count, materialIndex });
  }
  clearGroups(): void {
    this.groups.length = 0;
  }
  applyMatrix4(matrix: Matrix4): this {
    const pos = this.attributes.position;
    if (!pos) return this;
    const array = pos.array as Float32Array;
    const e = matrix.elements;
    for (let i = 0; i < pos.count; i += 1) {
      const x = array[i * 3]!;
      const y = array[i * 3 + 1]!;
      const z = array[i * 3 + 2]!;
      array[i * 3] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
      array[i * 3 + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
      array[i * 3 + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
    }
    const normal = this.attributes.normal;
    if (normal) {
      const n = normal.array as Float32Array;
      const m = new Matrix4().copy(matrix);
      // Normal matrix: inverse transpose of the upper 3x3.
      m.elements[12] = m.elements[13] = m.elements[14] = 0;
      m.elements[3] = m.elements[7] = m.elements[11] = 0;
      m.elements[15] = 1;
      m.invert().transpose();
      const ne = m.elements;
      for (let i = 0; i < normal.count; i += 1) {
        const x = n[i * 3]!;
        const y = n[i * 3 + 1]!;
        const z = n[i * 3 + 2]!;
        const nx = ne[0]! * x + ne[4]! * y + ne[8]! * z;
        const ny = ne[1]! * x + ne[5]! * y + ne[9]! * z;
        const nz = ne[2]! * x + ne[6]! * y + ne[10]! * z;
        const l = Math.hypot(nx, ny, nz) || 1;
        n[i * 3] = nx / l;
        n[i * 3 + 1] = ny / l;
        n[i * 3 + 2] = nz / l;
      }
      normal.needsUpdate = true;
    }
    pos.needsUpdate = true;
    this.markDirty();
    return this;
  }
  translate(x: number, y: number, z: number): this {
    const pos = this.attributes.position;
    if (!pos) return this;
    const array = pos.array as Float32Array;
    for (let i = 0; i < pos.count; i += 1) {
      array[i * 3]! += x;
      array[i * 3 + 1]! += y;
      array[i * 3 + 2]! += z;
    }
    pos.needsUpdate = true;
    this.markDirty();
    return this;
  }
  scale(x: number, y: number, z: number): this {
    const pos = this.attributes.position;
    if (!pos) return this;
    const array = pos.array as Float32Array;
    for (let i = 0; i < pos.count; i += 1) {
      array[i * 3]! *= x;
      array[i * 3 + 1]! *= y;
      array[i * 3 + 2]! *= z;
    }
    pos.needsUpdate = true;
    this.markDirty();
    return this;
  }
  rotateX(angle: number): this {
    return this.applyMatrix4(new Matrix4().makeRotationX(angle));
  }
  rotateY(angle: number): this {
    return this.applyMatrix4(new Matrix4().makeRotationY(angle));
  }
  rotateZ(angle: number): this {
    return this.applyMatrix4(new Matrix4().makeRotationZ(angle));
  }
  rotateOnAxis(axis: Vector3, angle: number): this {
    const q = new Quaternion().setFromAxisAngle(axis, angle);
    return this.applyMatrix4(new Matrix4().makeRotationFromQuaternion(q));
  }
  computeVertexNormals(): this {
    const pos = this.attributes.position;
    if (!pos) return this;
    const p = pos.array as Float32Array;
    const normals = new Float32Array(pos.count * 3);
    const indices = this.index
      ? Array.from(this.index.array)
      : Array.from({ length: pos.count }, (_, i) => i);
    for (let i = 0; i < indices.length; i += 3) {
      const ia = indices[i]!;
      const ib = indices[i + 1]!;
      const ic = indices[i + 2]!;
      const ax = p[ia * 3]!,
        ay = p[ia * 3 + 1]!,
        az = p[ia * 3 + 2]!;
      const bx = p[ib * 3]!,
        by = p[ib * 3 + 1]!,
        bz = p[ib * 3 + 2]!;
      const cx = p[ic * 3]!,
        cy = p[ic * 3 + 1]!,
        cz = p[ic * 3 + 2]!;
      const ux = bx - ax,
        uy = by - ay,
        uz = bz - az;
      const vx = cx - ax,
        vy = cy - ay,
        vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      normals[ia * 3]! += nx;
      normals[ia * 3 + 1]! += ny;
      normals[ia * 3 + 2]! += nz;
      normals[ib * 3]! += nx;
      normals[ib * 3 + 1]! += ny;
      normals[ib * 3 + 2]! += nz;
      normals[ic * 3]! += nx;
      normals[ic * 3 + 1]! += ny;
      normals[ic * 3 + 2]! += nz;
    }
    for (let i = 0; i < pos.count; i += 1) {
      const l = Math.hypot(normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!) || 1;
      normals[i * 3]! /= l;
      normals[i * 3 + 1]! /= l;
      normals[i * 3 + 2]! /= l;
    }
    this.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    return this;
  }
  computeBoundingBox(): void {
    const pos = this.attributes.position;
    const box = new Box3();
    if (pos) {
      const p = pos.array as Float32Array;
      for (let i = 0; i < pos.count; i += 1) {
        box.min.x = Math.min(box.min.x, p[i * 3]!);
        box.min.y = Math.min(box.min.y, p[i * 3 + 1]!);
        box.min.z = Math.min(box.min.z, p[i * 3 + 2]!);
        box.max.x = Math.max(box.max.x, p[i * 3]!);
        box.max.y = Math.max(box.max.y, p[i * 3 + 1]!);
        box.max.z = Math.max(box.max.z, p[i * 3 + 2]!);
      }
    }
    this.boundingBox = box;
  }
  computeBoundingSphere(): void {
    const pos = this.attributes.position;
    const center = new Vector3();
    if (pos) {
      const p = pos.array as Float32Array;
      for (let i = 0; i < pos.count; i += 1) {
        center.x += p[i * 3]!;
        center.y += p[i * 3 + 1]!;
        center.z += p[i * 3 + 2]!;
      }
      if (pos.count > 0) center.divideScalar(pos.count);
    }
    let radius = 0;
    if (pos) {
      const p = pos.array as Float32Array;
      for (let i = 0; i < pos.count; i += 1) {
        radius = Math.max(
          radius,
          Math.hypot(p[i * 3]! - center.x, p[i * 3 + 1]! - center.y, p[i * 3 + 2]! - center.z),
        );
      }
    }
    this.boundingSphere = { center, radius };
  }
  clone(): BufferGeometry {
    const copy = new BufferGeometry();
    copy.gelatinNative = this.gelatinNative;
    copy.gelatinMesh = this.gelatinMesh;
    for (const [name, attr] of Object.entries(this.attributes)) {
      copy.attributes[name] = new Float32BufferAttribute(attr.array, attr.itemSize);
    }
    if (this.index) copy.index = new BufferAttribute(new Uint32Array(this.index.array), 1);
    copy.groups = this.groups.map((g) => ({ ...g }));
    copy.userData = { ...this.userData };
    return copy;
  }
  toNonIndexed(): BufferGeometry {
    if (!this.index) return this.clone();
    const result = new BufferGeometry();
    result.gelatinNative = this.gelatinNative;
    const idx = this.index.array;
    for (const [name, attr] of Object.entries(this.attributes)) {
      const out = new Float32Array(idx.length * attr.itemSize);
      const src = attr.array as Float32Array;
      for (let i = 0; i < idx.length; i += 1) {
        const source = idx[i]! * attr.itemSize;
        for (let k = 0; k < attr.itemSize; k += 1) out[i * attr.itemSize + k] = src[source + k]!;
      }
      result.setAttribute(name, new Float32BufferAttribute(out, attr.itemSize));
    }
    result.userData = { ...this.userData };
    return result;
  }
  dispose(): void {
    this.attributes = {};
    this.index = null;
  }
}

function finishGeometry(
  positions: number[] | Float32Array,
  normals: number[] | Float32Array | null,
  uvs: number[] | Float32Array | null,
  indices: number[],
): BufferGeometry {
  const pos = positions instanceof Float32Array ? positions : new Float32Array(positions);
  const nor = normals
    ? normals instanceof Float32Array
      ? normals
      : new Float32Array(normals)
    : null;
  if (nor) orientTriangles(pos, nor, indices);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(pos, 3));
  if (nor) geometry.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  if (uvs) geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(new Uint32Array(indices));
  if (!nor) geometry.computeVertexNormals();
  return geometry;
}

export class BoxGeometry extends BufferGeometry {
  constructor(width = 1, height = 1, depth = 1) {
    super();
    const hw = width / 2,
      hh = height / 2,
      hd = depth / 2;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const face = (corners: number[][], normal: [number, number, number]): void => {
      const base = positions.length / 3;
      for (let i = 0; i < 4; i += 1) {
        positions.push(corners[i]![0]!, corners[i]![1]!, corners[i]![2]!);
        normals.push(normal[0], normal[1], normal[2]);
      }
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    face(
      [
        [-hw, -hh, hd],
        [hw, -hh, hd],
        [hw, hh, hd],
        [-hw, hh, hd],
      ],
      [0, 0, 1],
    );
    face(
      [
        [hw, -hh, -hd],
        [-hw, -hh, -hd],
        [-hw, hh, -hd],
        [hw, hh, -hd],
      ],
      [0, 0, -1],
    );
    face(
      [
        [hw, -hh, hd],
        [hw, -hh, -hd],
        [hw, hh, -hd],
        [hw, hh, hd],
      ],
      [1, 0, 0],
    );
    face(
      [
        [-hw, -hh, -hd],
        [-hw, -hh, hd],
        [-hw, hh, hd],
        [-hw, hh, -hd],
      ],
      [-1, 0, 0],
    );
    face(
      [
        [-hw, hh, hd],
        [hw, hh, hd],
        [hw, hh, -hd],
        [-hw, hh, -hd],
      ],
      [0, 1, 0],
    );
    face(
      [
        [-hw, -hh, -hd],
        [hw, -hh, -hd],
        [hw, -hh, hd],
        [-hw, -hh, hd],
      ],
      [0, -1, 0],
    );
    const g = finishGeometry(positions, normals, uvs, indices);
    this.attributes = g.attributes;
    this.index = g.index;
    this.markDirty();
  }
}

export class PlaneGeometry extends BufferGeometry {
  constructor(width = 1, height = 1, widthSegments = 1, heightSegments = 1) {
    super();
    const ws = Math.max(1, Math.round(widthSegments));
    const hs = Math.max(1, Math.round(heightSegments));
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let iy = 0; iy <= hs; iy += 1) {
      const v = iy / hs;
      for (let ix = 0; ix <= ws; ix += 1) {
        const u = ix / ws;
        positions.push((u - 0.5) * width, (0.5 - v) * height, 0);
        normals.push(0, 0, 1);
        uvs.push(u, 1 - v);
      }
    }
    for (let iy = 0; iy < hs; iy += 1) {
      for (let ix = 0; ix < ws; ix += 1) {
        const a = iy * (ws + 1) + ix;
        const b = a + 1;
        const c = a + (ws + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const g = finishGeometry(positions, normals, uvs, indices);
    this.attributes = g.attributes;
    this.index = g.index;
    this.markDirty();
  }
}

export class CylinderGeometry extends BufferGeometry {
  constructor(
    radiusTop = 1,
    radiusBottom = 1,
    height = 1,
    radialSegments = 32,
    heightSegments = 1,
    openEnded = false,
  ) {
    super();
    const rs = Math.max(3, Math.round(radialSegments));
    const hs = Math.max(1, Math.round(heightSegments));
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const slope = (radiusBottom - radiusTop) / Math.max(height, 1e-6);
    for (let iy = 0; iy <= hs; iy += 1) {
      const v = iy / hs;
      const y = height / 2 - v * height;
      const radius = radiusTop + (radiusBottom - radiusTop) * v;
      for (let ix = 0; ix <= rs; ix += 1) {
        const u = ix / rs;
        const theta = u * Math.PI * 2;
        const cx = Math.cos(theta);
        const sz = Math.sin(theta);
        positions.push(radius * cx, y, radius * sz);
        const l = Math.hypot(cx, slope, sz) || 1;
        normals.push(cx / l, slope / l, sz / l);
        uvs.push(u, 1 - v);
      }
    }
    for (let iy = 0; iy < hs; iy += 1) {
      for (let ix = 0; ix < rs; ix += 1) {
        const a = iy * (rs + 1) + ix;
        const b = a + 1;
        const c = a + rs + 1;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    if (!openEnded) {
      for (const top of [true, false]) {
        const radius = top ? radiusTop : radiusBottom;
        if (radius <= 1e-6) continue;
        const y = top ? height / 2 : -height / 2;
        const center = positions.length / 3;
        positions.push(0, y, 0);
        normals.push(0, top ? 1 : -1, 0);
        uvs.push(0.5, 0.5);
        const first = positions.length / 3;
        for (let ix = 0; ix <= rs; ix += 1) {
          const theta = (ix / rs) * Math.PI * 2;
          const cx = Math.cos(theta);
          const sz = Math.sin(theta);
          positions.push(radius * cx, y, radius * sz);
          normals.push(0, top ? 1 : -1, 0);
          uvs.push(0.5 + cx * 0.5, 0.5 + sz * 0.5);
        }
        for (let ix = 0; ix < rs; ix += 1) {
          const a = first + ix;
          const b = a + 1;
          if (top) indices.push(center, a, b);
          else indices.push(center, b, a);
        }
      }
    }
    const g = finishGeometry(positions, normals, uvs, indices);
    this.attributes = g.attributes;
    this.index = g.index;
    this.markDirty();
  }
}

export class SphereGeometry extends BufferGeometry {
  constructor(radius = 1, widthSegments = 32, heightSegments = 16) {
    super();
    const ws = Math.max(3, Math.round(widthSegments));
    const hs = Math.max(2, Math.round(heightSegments));
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let iy = 0; iy <= hs; iy += 1) {
      const v = iy / hs;
      const theta = v * Math.PI;
      const sinTheta = Math.sin(theta);
      const cosTheta = Math.cos(theta);
      for (let ix = 0; ix <= ws; ix += 1) {
        const u = ix / ws;
        const phi = u * Math.PI * 2;
        const nx = -Math.cos(phi) * sinTheta;
        const ny = cosTheta;
        const nz = Math.sin(phi) * sinTheta;
        positions.push(radius * nx, radius * ny, radius * nz);
        normals.push(nx, ny, nz);
        uvs.push(u, 1 - v);
      }
    }
    for (let iy = 0; iy < hs; iy += 1) {
      for (let ix = 0; ix < ws; ix += 1) {
        const a = iy * (ws + 1) + ix;
        const b = a + ws + 1;
        const c = b + 1;
        const d = a + 1;
        if (iy !== 0) indices.push(a, b, d);
        if (iy !== hs - 1) indices.push(b, c, d);
      }
    }
    const g = finishGeometry(positions, normals, uvs, indices);
    this.attributes = g.attributes;
    this.index = g.index;
    this.markDirty();
  }
}

export class ConeGeometry extends CylinderGeometry {
  constructor(radius = 1, height = 1, radialSegments = 32, heightSegments = 1, openEnded = false) {
    super(0, radius, height, radialSegments, heightSegments, openEnded);
  }
}

export class RingGeometry extends BufferGeometry {
  constructor(innerRadius = 0.5, outerRadius = 1, thetaSegments = 32, phiSegments = 1) {
    super();
    const ts = Math.max(3, Math.round(thetaSegments));
    const ps = Math.max(1, Math.round(phiSegments));
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let ip = 0; ip <= ps; ip += 1) {
      const r = innerRadius + ((outerRadius - innerRadius) * ip) / ps;
      for (let it = 0; it <= ts; it += 1) {
        const theta = (it / ts) * Math.PI * 2;
        const cx = Math.cos(theta);
        const sz = Math.sin(theta);
        positions.push(r * cx, r * sz, 0);
        normals.push(0, 0, 1);
        uvs.push(((r * cx) / outerRadius) * 0.5 + 0.5, ((r * sz) / outerRadius) * 0.5 + 0.5);
      }
    }
    for (let ip = 0; ip < ps; ip += 1) {
      for (let it = 0; it < ts; it += 1) {
        const a = ip * (ts + 1) + it;
        const b = a + 1;
        const c = a + ts + 1;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const g = finishGeometry(positions, normals, uvs, indices);
    this.attributes = g.attributes;
    this.index = g.index;
    this.markDirty();
  }
}

export class TorusGeometry extends BufferGeometry {
  constructor(
    radius = 1,
    tube = 0.4,
    radialSegments = 12,
    tubularSegments = 48,
    arc = Math.PI * 2,
  ) {
    super();
    const rs = Math.max(3, Math.round(radialSegments));
    const ts = Math.max(3, Math.round(tubularSegments));
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j <= rs; j += 1) {
      const v = (j / rs) * Math.PI * 2;
      const cosV = Math.cos(v);
      const sinV = Math.sin(v);
      for (let i = 0; i <= ts; i += 1) {
        const u = (i / ts) * arc;
        const cosU = Math.cos(u);
        const sinU = Math.sin(u);
        positions.push((radius + tube * cosV) * cosU, (radius + tube * cosV) * sinU, tube * sinV);
        normals.push(cosV * cosU, cosV * sinU, sinV);
        uvs.push(i / ts, 1 - j / rs);
      }
    }
    for (let j = 1; j <= rs; j += 1) {
      for (let i = 1; i <= ts; i += 1) {
        const a = (ts + 1) * j + i - 1;
        const b = (ts + 1) * (j - 1) + i - 1;
        const c = (ts + 1) * (j - 1) + i;
        const d = (ts + 1) * j + i;
        indices.push(a, b, d, b, c, d);
      }
    }
    const g = finishGeometry(positions, normals, uvs, indices);
    this.attributes = g.attributes;
    this.index = g.index;
    this.markDirty();
  }
}

export class IcosahedronGeometry extends BufferGeometry {
  constructor(radius = 1, detail = 0) {
    super();
    const t = (1 + Math.sqrt(5)) / 2;
    const baseVertices: Array<[number, number, number]> = [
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
    const baseFaces = [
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
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const _detail = Math.max(0, Math.floor(detail));
    const vertex = (v: [number, number, number]): Vector3 =>
      new Vector3(v[0], v[1], v[2]).normalize().multiplyScalar(radius);
    const addTri = (a: Vector3, b: Vector3, c: Vector3): void => {
      const base = positions.length / 3;
      for (const p of [a, b, c]) {
        positions.push(p.x, p.y, p.z);
        normals.push(p.x / radius, p.y / radius, p.z / radius);
      }
      const u = (p: Vector3): [number, number] => [
        Math.atan2(p.z, p.x) / (2 * Math.PI) + 0.5,
        0.5 + Math.asin(Math.max(-1, Math.min(1, p.y / radius))) / Math.PI,
      ];
      const ua = u(a),
        ub = u(b),
        uc = u(c);
      uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
      indices.push(base, base + 1, base + 2);
    };
    const subdivide = (a: Vector3, b: Vector3, c: Vector3, depth: number): void => {
      if (depth <= 0) {
        addTri(a, b, c);
        return;
      }
      const ab = a.clone().add(b).normalize().multiplyScalar(radius);
      const bc = b.clone().add(c).normalize().multiplyScalar(radius);
      const ca = c.clone().add(a).normalize().multiplyScalar(radius);
      subdivide(a, ab, ca, depth - 1);
      subdivide(b, bc, ab, depth - 1);
      subdivide(c, ca, bc, depth - 1);
      subdivide(ab, bc, ca, depth - 1);
    };
    for (const f of baseFaces) {
      const a = vertex(baseVertices[f[0]!]!);
      const b = vertex(baseVertices[f[1]!]!);
      const c = vertex(baseVertices[f[2]!]!);
      subdivide(a, b, c, _detail);
    }
    const g = finishGeometry(positions, normals, uvs, indices);
    this.attributes = g.attributes;
    this.index = g.index;
    this.markDirty();
  }
}

export class RoundedBoxGeometry extends BoxGeometry {
  constructor(width = 1, height = 1, depth = 1, _segments = 2, _radius = 0.1) {
    // Box geometry keeps the room's beams crisp and avoids shipping the whole geometry generator module.
    super(width, height, depth);
  }
}

export function mergeGeometries(
  geometries: BufferGeometry[],
  _useGroups = false,
): BufferGeometry | null {
  if (!geometries.length) return null;
  const names = new Set<string>();
  for (const g of geometries) for (const name of Object.keys(g.attributes)) names.add(name);
  const result = new BufferGeometry();
  let totalVertices = 0;
  let totalIndices = 0;
  for (const g of geometries) {
    totalVertices += g.attributes.position?.count ?? 0;
    totalIndices += g.index ? g.index.count : (g.attributes.position?.count ?? 0);
  }
  for (const name of names) {
    const itemSize = geometries.find((g) => g.attributes[name])!.attributes[name]!.itemSize;
    const out = new Float32Array(totalVertices * itemSize);
    result.setAttribute(name, new Float32BufferAttribute(out, itemSize));
  }
  const indices = new Uint32Array(totalIndices);
  let vOffset = 0;
  let iOffset = 0;
  for (const g of geometries) {
    const vcount = g.attributes.position?.count ?? 0;
    for (const name of names) {
      const attr = g.attributes[name];
      if (!attr) continue;
      const target = result.attributes[name]!;
      const out = target.array as Float32Array;
      const src = attr.array as Float32Array;
      out.set(src.subarray(0, vcount * attr.itemSize), vOffset * attr.itemSize);
    }
    const sourceIndices = g.index
      ? Array.from(g.index.array)
      : Array.from({ length: vcount }, (_, i) => i);
    for (let k = 0; k < sourceIndices.length; k += 1)
      indices[iOffset + k] = sourceIndices[k]! + vOffset;
    vOffset += vcount;
    iOffset += sourceIndices.length;
  }
  result.setIndex(indices);
  result.markDirty();
  return result;
}

export class EdgesGeometry extends BufferGeometry {
  constructor(source: BufferGeometry, thresholdAngle = 1) {
    super();
    const pos = source.getAttribute("position");
    const idxAttr = source.index;
    const positions: number[] = [];
    if (pos) {
      const p = pos.array as Float32Array;
      const indices = idxAttr
        ? Array.from(idxAttr.array)
        : Array.from({ length: pos.count }, (_, i) => i);
      const edgeFaces = new Map<string, { faceNormals: Vector3[]; a: number; b: number }>();
      const keyOf = (i: number): string =>
        `${p[i * 3]!.toFixed(4)},${p[i * 3 + 1]!.toFixed(4)},${p[i * 3 + 2]!.toFixed(4)}`;
      const edgeKey = (i: number, j: number): string => {
        const ki = keyOf(i),
          kj = keyOf(j);
        return ki < kj ? `${ki}|${kj}` : `${kj}|${ki}`;
      };
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i]!,
          b = indices[i + 1]!,
          c = indices[i + 2]!;
        const ax = p[a * 3]!,
          ay = p[a * 3 + 1]!,
          az = p[a * 3 + 2]!;
        const bx = p[b * 3]!,
          by = p[b * 3 + 1]!,
          bz = p[b * 3 + 2]!;
        const cx = p[c * 3]!,
          cy = p[c * 3 + 1]!,
          cz = p[c * 3 + 2]!;
        const normal = new Vector3(
          (by - ay) * (cz - az) - (bz - az) * (cy - ay),
          (bz - az) * (cx - ax) - (bx - ax) * (cz - az),
          (bx - ax) * (cy - ay) - (by - ay) * (cx - ax),
        ).normalize();
        for (const [i1, i2] of [
          [a, b],
          [b, c],
          [c, a],
        ] as const) {
          const key = edgeKey(i1, i2);
          const entry = edgeFaces.get(key);
          if (entry) entry.faceNormals.push(normal);
          else edgeFaces.set(key, { faceNormals: [normal], a: i1, b: i2 });
        }
      }
      const threshold = Math.cos((thresholdAngle * Math.PI) / 180);
      for (const edge of edgeFaces.values()) {
        let include = edge.faceNormals.length === 1;
        if (!include && edge.faceNormals.length >= 2) {
          include = edge.faceNormals[0]!.dot(edge.faceNormals[1]!) < threshold;
        }
        if (!include) continue;
        const a = edge.a,
          b = edge.b;
        positions.push(
          p[a * 3]!,
          p[a * 3 + 1]!,
          p[a * 3 + 2]!,
          p[b * 3]!,
          p[b * 3 + 1]!,
          p[b * 3 + 2]!,
        );
      }
    }
    this.setAttribute("position", new Float32BufferAttribute(positions, 3));
    this.markDirty();
  }
}
