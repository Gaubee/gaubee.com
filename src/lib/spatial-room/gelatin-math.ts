/** Minimal math types used by the native Gelatin scene layer (no Three.js dependency). */

export type EulerOrder = "XYZ" | "YXZ" | "ZXY" | "ZYX" | "YZX" | "XZY";

const DEG2RAD = Math.PI / 180;

function srgbChannelToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

function linearChannelToSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
}

export class Color {
  r = 1;
  g = 1;
  b = 1;

  constructor(value?: number | string | Color) {
    if (value !== undefined) this.set(value as never);
  }

  set(value: number | string | Color): this {
    if (value instanceof Color) return this.copy(value);
    if (typeof value === "number") {
      const hex = Math.max(0, Math.floor(value));
      this.setRGB(
        srgbChannelToLinear(((hex >> 16) & 255) / 255),
        srgbChannelToLinear(((hex >> 8) & 255) / 255),
        srgbChannelToLinear((hex & 255) / 255),
      );
      return this;
    }
    const text = String(value).trim();
    if (text.startsWith("#")) {
      let h = text.slice(1);
      if (h.length === 3) h = h.replace(/(.)/g, "$1$1");
      const n = parseInt(h, 16);
      if (Number.isFinite(n)) return this.set(n);
    }
    const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(text);
    if (rgb) {
      this.setRGB(
        srgbChannelToLinear(Number(rgb[1]) / 255),
        srgbChannelToLinear(Number(rgb[2]) / 255),
        srgbChannelToLinear(Number(rgb[3]) / 255),
      );
      return this;
    }
    if (text === "white") this.setRGB(1, 1, 1);
    else if (text === "black") this.setRGB(0, 0, 0);
    else if (text === "red") this.set(0xff0000);
    else if (text === "green") this.set(0x008000);
    else if (text === "blue") this.set(0x0000ff);
    return this;
  }

  setHex(hex: number): this {
    return this.set(hex);
  }

  setRGB(r: number, g: number, b: number): this {
    this.r = r;
    this.g = g;
    this.b = b;
    return this;
  }

  copy(other: Color): this {
    this.r = other.r;
    this.g = other.g;
    this.b = other.b;
    return this;
  }

  clone(): Color {
    return new Color().copy(this);
  }

  lerp(other: Color, alpha: number): this {
    this.r += (other.r - this.r) * alpha;
    this.g += (other.g - this.g) * alpha;
    this.b += (other.b - this.b) * alpha;
    return this;
  }

  lerpColors(a: Color, b: Color, alpha: number): this {
    return this.copy(a).lerp(b, alpha);
  }

  multiplyScalar(scalar: number): this {
    this.r *= scalar;
    this.g *= scalar;
    this.b *= scalar;
    return this;
  }

  getHex(): number {
    const toByte = (v: number): number =>
      Math.round(Math.max(0, Math.min(1, linearChannelToSrgb(v))) * 255);
    return (toByte(this.r) << 16) | (toByte(this.g) << 8) | toByte(this.b);
  }

  getHexString(): string {
    return this.getHex().toString(16).padStart(6, "0");
  }

  toArray(): [number, number, number] {
    return [this.r, this.g, this.b];
  }
}

export class Vector2 {
  x = 0;
  y = 0;
  constructor(x = 0, y = 0) {
    this.x = x;
    this.y = y;
  }
  set(x: number, y: number): this {
    this.x = x;
    this.y = y;
    return this;
  }
  setScalar(s: number): this {
    return this.set(s, s);
  }
  copy(v: Vector2): this {
    return this.set(v.x, v.y);
  }
  clone(): Vector2 {
    return new Vector2(this.x, this.y);
  }
  add(v: Vector2): this {
    this.x += v.x;
    this.y += v.y;
    return this;
  }
  sub(v: Vector2): this {
    this.x -= v.x;
    this.y -= v.y;
    return this;
  }
  multiplyScalar(s: number): this {
    this.x *= s;
    this.y *= s;
    return this;
  }
  length(): number {
    return Math.hypot(this.x, this.y);
  }
  normalize(): this {
    const l = this.length() || 1;
    this.x /= l;
    this.y /= l;
    return this;
  }
}

export class Quaternion {
  x = 0;
  y = 0;
  z = 0;
  w = 1;

  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
  }

  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }

  copy(q: Quaternion): this {
    return this.set(q.x, q.y, q.z, q.w);
  }

  clone(): Quaternion {
    return new Quaternion(this.x, this.y, this.z, this.w);
  }

  identity(): this {
    return this.set(0, 0, 0, 1);
  }

  setFromEuler(euler: Euler): this {
    const x = euler.x;
    const y = euler.y;
    const z = euler.z;
    const c1 = Math.cos(x / 2);
    const c2 = Math.cos(y / 2);
    const c3 = Math.cos(z / 2);
    const s1 = Math.sin(x / 2);
    const s2 = Math.sin(y / 2);
    const s3 = Math.sin(z / 2);
    switch (euler.order) {
      case "YXZ":
        this.x = s1 * c2 * c3 + c1 * s2 * s3;
        this.y = c1 * s2 * c3 - s1 * c2 * s3;
        this.z = c1 * c2 * s3 - s1 * s2 * c3;
        this.w = c1 * c2 * c3 + s1 * s2 * s3;
        break;
      case "ZXY":
        this.x = s1 * c2 * c3 - c1 * s2 * s3;
        this.y = c1 * s2 * c3 + s1 * c2 * s3;
        this.z = c1 * c2 * s3 - s1 * s2 * c3;
        this.w = c1 * c2 * c3 + s1 * s2 * s3;
        break;
      case "ZYX":
        this.x = s1 * c2 * c3 - c1 * s2 * s3;
        this.y = c1 * s2 * c3 + s1 * c2 * s3;
        this.z = c1 * c2 * s3 + s1 * s2 * c3;
        this.w = c1 * c2 * c3 - s1 * s2 * s3;
        break;
      case "YZX":
        this.x = s1 * c2 * c3 + c1 * s2 * s3;
        this.y = c1 * s2 * c3 + s1 * c2 * s3;
        this.z = c1 * c2 * s3 - s1 * s2 * c3;
        this.w = c1 * c2 * c3 - s1 * s2 * s3;
        break;
      case "XZY":
        this.x = s1 * c2 * c3 - c1 * s2 * s3;
        this.y = c1 * s2 * c3 - s1 * c2 * s3;
        this.z = c1 * c2 * s3 + s1 * s2 * c3;
        this.w = c1 * c2 * c3 + s1 * s2 * s3;
        break;
      default:
        this.x = s1 * c2 * c3 + c1 * s2 * s3;
        this.y = c1 * s2 * c3 - s1 * c2 * s3;
        this.z = c1 * c2 * s3 + s1 * s2 * c3;
        this.w = c1 * c2 * c3 - s1 * s2 * s3;
        break;
    }
    return this;
  }

  setFromAxisAngle(axis: Vector3, angle: number): this {
    const half = angle / 2;
    const s = Math.sin(half);
    this.x = axis.x * s;
    this.y = axis.y * s;
    this.z = axis.z * s;
    this.w = Math.cos(half);
    return this;
  }

  setFromRotationMatrix(m: Matrix4): this {
    const te = m.elements;
    const m11 = te[0]!;
    const m12 = te[4]!;
    const m13 = te[8]!;
    const m21 = te[1]!;
    const m22 = te[5]!;
    const m23 = te[9]!;
    const m31 = te[2]!;
    const m32 = te[6]!;
    const m33 = te[10]!;
    const trace = m11 + m22 + m33;
    if (trace > 0) {
      const s = 0.5 / Math.sqrt(trace + 1);
      this.w = 0.25 / s;
      this.x = (m32 - m23) * s;
      this.y = (m13 - m31) * s;
      this.z = (m21 - m12) * s;
    } else if (m11 > m22 && m11 > m33) {
      const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
      this.w = (m32 - m23) / s;
      this.x = 0.25 * s;
      this.y = (m12 + m21) / s;
      this.z = (m13 + m31) / s;
    } else if (m22 > m33) {
      const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
      this.w = (m13 - m31) / s;
      this.x = (m12 + m21) / s;
      this.y = 0.25 * s;
      this.z = (m23 + m32) / s;
    } else {
      const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
      this.w = (m21 - m12) / s;
      this.x = (m13 + m31) / s;
      this.y = (m23 + m32) / s;
      this.z = 0.25 * s;
    }
    return this;
  }

  multiply(q: Quaternion): this {
    return this.multiplyQuaternions(this, q);
  }

  premultiply(q: Quaternion): this {
    return this.multiplyQuaternions(q, this);
  }

  multiplyQuaternions(a: Quaternion, b: Quaternion): this {
    const qax = a.x;
    const qay = a.y;
    const qaz = a.z;
    const qaw = a.w;
    const qbx = b.x;
    const qby = b.y;
    const qbz = b.z;
    const qbw = b.w;
    this.x = qax * qbw + qaw * qbx + qay * qbz - qaz * qby;
    this.y = qay * qbw + qaw * qby + qaz * qbx - qax * qbz;
    this.z = qaz * qbw + qaw * qbz + qax * qby - qay * qbx;
    this.w = qaw * qbw - qax * qbx - qay * qby - qaz * qbz;
    return this;
  }

  invert(): this {
    this.x *= -1;
    this.y *= -1;
    this.z *= -1;
    return this;
  }

  dot(q: Quaternion): number {
    return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w;
  }

  length(): number {
    return Math.hypot(this.x, this.y, this.z, this.w);
  }

  normalize(): this {
    const l = this.length() || 1;
    this.x /= l;
    this.y /= l;
    this.z /= l;
    this.w /= l;
    return this;
  }

  setFromUnitVectors(vFrom: Vector3, vTo: Vector3): this {
    let r = vFrom.dot(vTo) + 1;
    if (r < 1e-6) {
      r = 0;
      if (Math.abs(vFrom.x) > Math.abs(vFrom.z)) {
        this.x = -vFrom.y;
        this.y = vFrom.x;
        this.z = 0;
        this.w = r;
      } else {
        this.x = 0;
        this.y = -vFrom.z;
        this.z = vFrom.y;
        this.w = r;
      }
    } else {
      this.x = vFrom.y * vTo.z - vFrom.z * vTo.y;
      this.y = vFrom.z * vTo.x - vFrom.x * vTo.z;
      this.z = vFrom.x * vTo.y - vFrom.y * vTo.x;
      this.w = r;
    }
    return this.normalize();
  }

  slerp(qb: Quaternion, t: number): this {
    if (t === 0) return this;
    if (t === 1) return this.copy(qb);
    let cos = this.dot(qb);
    let qbx = qb.x;
    let qby = qb.y;
    let qbz = qb.z;
    let qbw = qb.w;
    if (cos < 0) {
      cos = -cos;
      qbx = -qbx;
      qby = -qby;
      qbz = -qbz;
      qbw = -qbw;
    }
    if (cos > 0.9995) {
      this.x += (qbx - this.x) * t;
      this.y += (qby - this.y) * t;
      this.z += (qbz - this.z) * t;
      this.w += (qbw - this.w) * t;
      return this.normalize();
    }
    const theta = Math.acos(cos);
    const sinTheta = Math.sin(theta);
    const w1 = Math.sin((1 - t) * theta) / sinTheta;
    const w2 = Math.sin(t * theta) / sinTheta;
    this.x = this.x * w1 + qbx * w2;
    this.y = this.y * w1 + qby * w2;
    this.z = this.z * w1 + qbz * w2;
    this.w = this.w * w1 + qbw * w2;
    return this;
  }
}

export class Vector3 {
  x = 0;
  y = 0;
  z = 0;

  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  get isVector3(): boolean {
    return true;
  }

  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  setScalar(s: number): this {
    return this.set(s, s, s);
  }
  setX(x: number): this {
    this.x = x;
    return this;
  }
  setY(y: number): this {
    this.y = y;
    return this;
  }
  setZ(z: number): this {
    this.z = z;
    return this;
  }
  getX(): number {
    return this.x;
  }
  getY(): number {
    return this.y;
  }
  getZ(): number {
    return this.z;
  }
  copy(v: Vector3): this {
    return this.set(v.x, v.y, v.z);
  }
  clone(): Vector3 {
    return new Vector3(this.x, this.y, this.z);
  }
  add(v: Vector3): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    return this;
  }
  addVectors(a: Vector3, b: Vector3): this {
    return this.set(a.x + b.x, a.y + b.y, a.z + b.z);
  }
  addScaledVector(v: Vector3, s: number): this {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    return this;
  }
  sub(v: Vector3): this {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    return this;
  }
  subVectors(a: Vector3, b: Vector3): this {
    return this.set(a.x - b.x, a.y - b.y, a.z - b.z);
  }
  multiply(v: Vector3): this {
    this.x *= v.x;
    this.y *= v.y;
    this.z *= v.z;
    return this;
  }
  multiplyScalar(s: number): this {
    this.x *= s;
    this.y *= s;
    this.z *= s;
    return this;
  }
  divideScalar(s: number): this {
    return this.multiplyScalar(1 / s);
  }
  negate(): this {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  }
  dot(v: Vector3): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }
  cross(v: Vector3): this {
    return this.crossVectors(this, v);
  }
  crossVectors(a: Vector3, b: Vector3): this {
    const ax = a.x;
    const ay = a.y;
    const az = a.z;
    const bx = b.x;
    const by = b.y;
    const bz = b.z;
    this.x = ay * bz - az * by;
    this.y = az * bx - ax * bz;
    this.z = ax * by - ay * bx;
    return this;
  }
  length(): number {
    return Math.hypot(this.x, this.y, this.z);
  }
  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }
  normalize(): this {
    const l = this.length() || 1;
    this.x /= l;
    this.y /= l;
    this.z /= l;
    return this;
  }
  distanceTo(v: Vector3): number {
    return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z);
  }
  distanceToSquared(v: Vector3): number {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    const dz = this.z - v.z;
    return dx * dx + dy * dy + dz * dz;
  }
  lerp(v: Vector3, alpha: number): this {
    this.x += (v.x - this.x) * alpha;
    this.y += (v.y - this.y) * alpha;
    this.z += (v.z - this.z) * alpha;
    return this;
  }
  lerpVectors(a: Vector3, b: Vector3, alpha: number): this {
    return this.copy(a).lerp(b, alpha);
  }
  applyQuaternion(q: Quaternion): this {
    const x = this.x;
    const y = this.y;
    const z = this.z;
    const qx = q.x;
    const qy = q.y;
    const qz = q.z;
    const qw = q.w;
    const ix = qw * x + qy * z - qz * y;
    const iy = qw * y + qz * x - qx * z;
    const iz = qw * z + qx * y - qy * x;
    const iw = -qx * x - qy * y - qz * z;
    this.x = ix * qw + iw * -qx + iy * -qz - iz * -qy;
    this.y = iy * qw + iw * -qy + iz * -qx - ix * -qz;
    this.z = iz * qw + iw * -qz + ix * -qy - iy * -qx;
    return this;
  }
  applyMatrix4(m: Matrix4): this {
    const x = this.x;
    const y = this.y;
    const z = this.z;
    const e = m.elements;
    const w = 1 / (e[3]! * x + e[7]! * y + e[11]! * z + e[15]! || 1);
    this.x = (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) * w;
    this.y = (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) * w;
    this.z = (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!) * w;
    return this;
  }
  transformDirection(m: Matrix4): this {
    const x = this.x;
    const y = this.y;
    const z = this.z;
    const e = m.elements;
    this.x = e[0]! * x + e[4]! * y + e[8]! * z;
    this.y = e[1]! * x + e[5]! * y + e[9]! * z;
    this.z = e[2]! * x + e[6]! * y + e[10]! * z;
    return this.normalize();
  }
  setFromMatrixPosition(m: Matrix4): this {
    const e = m.elements;
    this.x = e[12]!;
    this.y = e[13]!;
    this.z = e[14]!;
    return this;
  }
  setFromMatrixColumn(m: Matrix4, index: number): this {
    const o = index * 4;
    const e = m.elements;
    this.x = e[o]!;
    this.y = e[o + 1]!;
    this.z = e[o + 2]!;
    return this;
  }
  setFromMatrixScale(m: Matrix4): this {
    const e = m.elements;
    this.x = Math.hypot(e[0]!, e[1]!, e[2]!);
    this.y = Math.hypot(e[4]!, e[5]!, e[6]!);
    this.z = Math.hypot(e[8]!, e[9]!, e[10]!);
    return this;
  }
  project(camera: { matrixWorldInverse: Matrix4; projectionMatrix: Matrix4 }): this {
    return this.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  }
  unproject(camera: { projectionMatrixInverse: Matrix4; matrixWorld: Matrix4 }): this {
    return this.applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld);
  }
  toArray(): [number, number, number] {
    return [this.x, this.y, this.z];
  }
  fromArray(values: ArrayLike<number>, offset = 0): this {
    return this.set(values[offset] ?? 0, values[offset + 1] ?? 0, values[offset + 2] ?? 0);
  }
  equals(v: Vector3): boolean {
    return this.x === v.x && this.y === v.y && this.z === v.z;
  }
}

export class Matrix4 {
  readonly elements = new Float32Array(16);
  constructor() {
    this.identity();
  }
  identity(): this {
    const e = this.elements;
    e.fill(0);
    e[0] = e[5] = e[10] = e[15] = 1;
    return this;
  }
  set(
    n11: number,
    n12: number,
    n13: number,
    n14: number,
    n21: number,
    n22: number,
    n23: number,
    n24: number,
    n31: number,
    n32: number,
    n33: number,
    n34: number,
    n41: number,
    n42: number,
    n43: number,
    n44: number,
  ): this {
    const e = this.elements;
    e[0] = n11;
    e[4] = n12;
    e[8] = n13;
    e[12] = n14;
    e[1] = n21;
    e[5] = n22;
    e[9] = n23;
    e[13] = n24;
    e[2] = n31;
    e[6] = n32;
    e[10] = n33;
    e[14] = n34;
    e[3] = n41;
    e[7] = n42;
    e[11] = n43;
    e[15] = n44;
    return this;
  }
  copy(m: Matrix4): this {
    this.elements.set(m.elements);
    return this;
  }
  clone(): Matrix4 {
    return new Matrix4().copy(this);
  }
  multiplyMatrices(a: Matrix4, b: Matrix4): this {
    const ae = a.elements;
    const be = b.elements;
    const te = this.elements;
    const a11 = ae[0]!,
      a12 = ae[4]!,
      a13 = ae[8]!,
      a14 = ae[12]!;
    const a21 = ae[1]!,
      a22 = ae[5]!,
      a23 = ae[9]!,
      a24 = ae[13]!;
    const a31 = ae[2]!,
      a32 = ae[6]!,
      a33 = ae[10]!,
      a34 = ae[14]!;
    const a41 = ae[3]!,
      a42 = ae[7]!,
      a43 = ae[11]!,
      a44 = ae[15]!;
    const b11 = be[0]!,
      b12 = be[4]!,
      b13 = be[8]!,
      b14 = be[12]!;
    const b21 = be[1]!,
      b22 = be[5]!,
      b23 = be[9]!,
      b24 = be[13]!;
    const b31 = be[2]!,
      b32 = be[6]!,
      b33 = be[10]!,
      b34 = be[14]!;
    const b41 = be[3]!,
      b42 = be[7]!,
      b43 = be[11]!,
      b44 = be[15]!;
    te[0] = a11 * b11 + a12 * b21 + a13 * b31 + a14 * b41;
    te[4] = a11 * b12 + a12 * b22 + a13 * b32 + a14 * b42;
    te[8] = a11 * b13 + a12 * b23 + a13 * b33 + a14 * b43;
    te[12] = a11 * b14 + a12 * b24 + a13 * b34 + a14 * b44;
    te[1] = a21 * b11 + a22 * b21 + a23 * b31 + a24 * b41;
    te[5] = a21 * b12 + a22 * b22 + a23 * b32 + a24 * b42;
    te[9] = a21 * b13 + a22 * b23 + a23 * b33 + a24 * b43;
    te[13] = a21 * b14 + a22 * b24 + a23 * b34 + a24 * b44;
    te[2] = a31 * b11 + a32 * b21 + a33 * b31 + a34 * b41;
    te[6] = a31 * b12 + a32 * b22 + a33 * b32 + a34 * b42;
    te[10] = a31 * b13 + a32 * b23 + a33 * b33 + a34 * b43;
    te[14] = a31 * b14 + a32 * b24 + a33 * b34 + a34 * b44;
    te[3] = a41 * b11 + a42 * b21 + a43 * b31 + a44 * b41;
    te[7] = a41 * b12 + a42 * b22 + a43 * b32 + a44 * b42;
    te[11] = a41 * b13 + a42 * b23 + a43 * b33 + a44 * b43;
    te[15] = a41 * b14 + a42 * b24 + a43 * b34 + a44 * b44;
    return this;
  }
  multiply(m: Matrix4): this {
    return this.multiplyMatrices(this, m);
  }
  premultiply(m: Matrix4): this {
    return this.multiplyMatrices(m, this);
  }
  multiplyScalar(s: number): this {
    for (let i = 0; i < 16; i += 1) this.elements[i]! *= s;
    return this;
  }
  makeTranslation(x: number, y: number, z: number): this {
    this.identity();
    this.elements[12] = x;
    this.elements[13] = y;
    this.elements[14] = z;
    return this;
  }
  makeScale(x: number, y: number, z: number): this {
    this.identity();
    this.elements[0] = x;
    this.elements[5] = y;
    this.elements[10] = z;
    return this;
  }
  makeRotationX(theta: number): this {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return this.set(1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1);
  }
  makeRotationY(theta: number): this {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return this.set(c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1);
  }
  makeRotationZ(theta: number): this {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return this.set(c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  }
  makeRotationFromQuaternion(q: Quaternion): this {
    return this.compose(new Vector3(), q, new Vector3(1, 1, 1));
  }
  compose(position: Vector3, quaternion: Quaternion, scale: Vector3): this {
    const te = this.elements;
    const x = quaternion.x;
    const y = quaternion.y;
    const z = quaternion.z;
    const w = quaternion.w;
    const x2 = x + x,
      y2 = y + y,
      z2 = z + z;
    const xx = x * x2,
      xy = x * y2,
      xz = x * z2;
    const yy = y * y2,
      yz = y * z2,
      zz = z * z2;
    const wx = w * x2,
      wy = w * y2,
      wz = w * z2;
    const sx = scale.x,
      sy = scale.y,
      sz = scale.z;
    te[0] = (1 - (yy + zz)) * sx;
    te[1] = (xy + wz) * sx;
    te[2] = (xz - wy) * sx;
    te[3] = 0;
    te[4] = (xy - wz) * sy;
    te[5] = (1 - (xx + zz)) * sy;
    te[6] = (yz + wx) * sy;
    te[7] = 0;
    te[8] = (xz + wy) * sz;
    te[9] = (yz - wx) * sz;
    te[10] = (1 - (xx + yy)) * sz;
    te[11] = 0;
    te[12] = position.x;
    te[13] = position.y;
    te[14] = position.z;
    te[15] = 1;
    return this;
  }
  setPosition(v: Vector3 | number, y?: number, z?: number): this {
    const e = this.elements;
    if (typeof v === "number") {
      e[12] = v;
      e[13] = y ?? 0;
      e[14] = z ?? 0;
    } else {
      e[12] = v.x;
      e[13] = v.y;
      e[14] = v.z;
    }
    return this;
  }
  extractTranslation(target: Vector3): Vector3 {
    return target.setFromMatrixPosition(this);
  }
  determinant(): number {
    const e = this.elements;
    const a = e[0]!,
      b = e[1]!,
      c = e[2]!,
      d = e[3]!;
    const f = e[4]!,
      g = e[5]!,
      h = e[6]!,
      i = e[7]!;
    const j = e[8]!,
      k = e[9]!,
      l = e[10]!,
      m = e[11]!;
    const n = e[12]!,
      o = e[13]!,
      p = e[14]!,
      q = e[15]!;
    return (
      a * (g * (l * q - p * m) - h * (k * q - p * j) + i * (k * m - l * j)) -
      f * (b * (l * q - p * m) - c * (k * q - p * j) + d * (k * m - l * j)) +
      j * (b * (h * q - p * i) - c * (g * q - p * f) + d * (g * i - h * f)) -
      n * (b * (h * m - l * i) - c * (g * m - k * f) + d * (g * l - k * h))
    );
  }
  invert(): this {
    const te = this.elements;
    const n11 = te[0]!,
      n21 = te[1]!,
      n31 = te[2]!,
      n41 = te[3]!;
    const n12 = te[4]!,
      n22 = te[5]!,
      n32 = te[6]!,
      n42 = te[7]!;
    const n13 = te[8]!,
      n23 = te[9]!,
      n33 = te[10]!,
      n43 = te[11]!;
    const n14 = te[12]!,
      n24 = te[13]!,
      n34 = te[14]!,
      n44 = te[15]!;
    const t11 =
      n23 * n34 * n42 -
      n24 * n33 * n42 +
      n24 * n32 * n43 -
      n22 * n34 * n43 -
      n23 * n32 * n44 +
      n22 * n33 * n44;
    const t12 =
      n14 * n33 * n42 -
      n13 * n34 * n42 -
      n14 * n32 * n43 +
      n12 * n34 * n43 +
      n13 * n32 * n44 -
      n12 * n33 * n44;
    const t13 =
      n13 * n24 * n42 -
      n14 * n23 * n42 +
      n14 * n22 * n43 -
      n12 * n24 * n43 -
      n13 * n22 * n44 +
      n12 * n23 * n44;
    const t14 =
      n14 * n23 * n32 -
      n13 * n24 * n32 -
      n14 * n22 * n33 +
      n12 * n24 * n33 +
      n13 * n22 * n34 -
      n12 * n23 * n34;
    const det = n11 * t11 + n21 * t12 + n31 * t13 + n41 * t14;
    if (det === 0) return this.identity();
    const detInv = 1 / det;
    te[0] = t11 * detInv;
    te[1] =
      (n24 * n33 * n41 -
        n23 * n34 * n41 -
        n24 * n31 * n43 +
        n21 * n34 * n43 +
        n23 * n31 * n44 -
        n21 * n33 * n44) *
      detInv;
    te[2] =
      (n22 * n34 * n41 -
        n24 * n32 * n41 +
        n24 * n31 * n42 -
        n21 * n34 * n42 -
        n22 * n31 * n44 +
        n21 * n32 * n44) *
      detInv;
    te[3] =
      (n23 * n32 * n41 -
        n22 * n33 * n41 -
        n23 * n31 * n42 +
        n21 * n33 * n42 +
        n22 * n31 * n43 -
        n21 * n32 * n43) *
      detInv;
    te[4] = t12 * detInv;
    te[5] =
      (n13 * n34 * n41 -
        n14 * n33 * n41 +
        n14 * n31 * n43 -
        n11 * n34 * n43 -
        n13 * n31 * n44 +
        n11 * n33 * n44) *
      detInv;
    te[6] =
      (n14 * n32 * n41 -
        n12 * n34 * n41 -
        n14 * n31 * n42 +
        n11 * n34 * n42 +
        n12 * n31 * n44 -
        n11 * n32 * n44) *
      detInv;
    te[7] =
      (n12 * n33 * n41 -
        n13 * n32 * n41 +
        n13 * n31 * n42 -
        n11 * n33 * n42 -
        n12 * n31 * n43 +
        n11 * n32 * n43) *
      detInv;
    te[8] = t13 * detInv;
    te[9] =
      (n14 * n23 * n41 -
        n13 * n24 * n41 -
        n14 * n21 * n43 +
        n11 * n24 * n43 +
        n13 * n21 * n44 -
        n11 * n23 * n44) *
      detInv;
    te[10] =
      (n12 * n24 * n41 -
        n14 * n22 * n41 +
        n14 * n21 * n42 -
        n11 * n24 * n42 -
        n12 * n21 * n44 +
        n11 * n22 * n44) *
      detInv;
    te[11] =
      (n13 * n22 * n41 -
        n12 * n23 * n41 -
        n13 * n21 * n42 +
        n11 * n23 * n42 +
        n12 * n21 * n43 -
        n11 * n22 * n43) *
      detInv;
    te[12] = t14 * detInv;
    te[13] =
      (n13 * n24 * n31 -
        n14 * n23 * n31 +
        n14 * n21 * n33 -
        n11 * n24 * n33 -
        n13 * n21 * n34 +
        n11 * n23 * n34) *
      detInv;
    te[14] =
      (n14 * n22 * n31 -
        n12 * n24 * n31 -
        n14 * n21 * n32 +
        n11 * n24 * n32 +
        n12 * n21 * n34 -
        n11 * n22 * n34) *
      detInv;
    te[15] =
      (n12 * n23 * n31 -
        n13 * n22 * n31 +
        n13 * n21 * n32 -
        n11 * n23 * n32 -
        n12 * n21 * n33 +
        n11 * n22 * n33) *
      detInv;
    return this;
  }
  transpose(): this {
    const e = this.elements;
    let t: number;
    t = e[1]!;
    e[1] = e[4]!;
    e[4] = t;
    t = e[2]!;
    e[2] = e[8]!;
    e[8] = t;
    t = e[6]!;
    e[6] = e[9]!;
    e[9] = t;
    t = e[3]!;
    e[3] = e[12]!;
    e[12] = t;
    t = e[7]!;
    e[7] = e[13]!;
    e[13] = t;
    t = e[11]!;
    e[11] = e[14]!;
    e[14] = t;
    return this;
  }
  makePerspective(fovYRad: number, aspect: number, near: number, far: number): this {
    const f = 1 / Math.tan(fovYRad / 2);
    const nf = 1 / (near - far);
    return this.set(
      f / aspect,
      0,
      0,
      0,
      0,
      f,
      0,
      0,
      0,
      0,
      (far + near) * nf,
      2 * far * near * nf,
      0,
      0,
      -1,
      0,
    );
  }
  lookAt(eye: Vector3, target: Vector3, up: Vector3): this {
    const z = eye.clone().sub(target);
    if (z.lengthSq() === 0) z.z = 1;
    z.normalize();
    const x = up.clone().cross(z);
    if (x.lengthSq() === 0) {
      if (Math.abs(up.z) === 1) z.x += 0.0001;
      else z.z += 0.0001;
      z.normalize();
      x.crossVectors(up, z);
    }
    x.normalize();
    const y = new Vector3().crossVectors(z, x);
    this.set(x.x, y.x, z.x, 0, x.y, y.y, z.y, 0, x.z, y.z, z.z, 0, 0, 0, 0, 1);
    return this;
  }
  getMaxScaleOnAxis(): number {
    const e = this.elements;
    return Math.sqrt(
      Math.max(
        e[0]! * e[0]! + e[1]! * e[1]! + e[2]! * e[2]!,
        e[4]! * e[4]! + e[5]! * e[5]! + e[6]! * e[6]!,
        e[8]! * e[8]! + e[9]! * e[9]! + e[10]! * e[10]!,
      ),
    );
  }
  toArray(): number[] {
    return Array.from(this.elements);
  }
}

export class Euler {
  private _x: number;
  private _y: number;
  private _z: number;
  private _order: EulerOrder;
  private readonly onChange?: () => void;

  constructor(x = 0, y = 0, z = 0, order: EulerOrder = "XYZ", onChange?: () => void) {
    this._x = x;
    this._y = y;
    this._z = z;
    this._order = order;
    this.onChange = onChange;
  }

  get x(): number {
    return this._x;
  }
  set x(value: number) {
    this._x = value;
    this.onChange?.();
  }
  get y(): number {
    return this._y;
  }
  set y(value: number) {
    this._y = value;
    this.onChange?.();
  }
  get z(): number {
    return this._z;
  }
  set z(value: number) {
    this._z = value;
    this.onChange?.();
  }
  get order(): EulerOrder {
    return this._order;
  }
  set order(value: EulerOrder) {
    this._order = value;
    this.onChange?.();
  }

  set(x: number, y: number, z: number, order: EulerOrder = this._order): this {
    this._x = x;
    this._y = y;
    this._z = z;
    this._order = order;
    this.onChange?.();
    return this;
  }
  copy(e: Euler): this {
    return this.set(e.x, e.y, e.z, e.order);
  }
  clone(): Euler {
    return new Euler(this._x, this._y, this._z, this._order);
  }
  setFromRotationMatrix(m: Matrix4, order: EulerOrder = this._order): this {
    const te = m.elements;
    const m11 = te[0]!,
      m12 = te[4]!,
      m13 = te[8]!;
    const m21 = te[1]!,
      m22 = te[5]!,
      m23 = te[9]!;
    const m31 = te[2]!,
      m32 = te[6]!,
      m33 = te[10]!;
    let x: number;
    let y: number;
    let z: number;
    if (order === "YXZ") {
      x = Math.asin(-Math.max(-1, Math.min(1, m23)));
      if (Math.abs(m23) < 0.9999999) {
        y = Math.atan2(m13, m33);
        z = Math.atan2(m21, m22);
      } else {
        y = Math.atan2(-m31, m11);
        z = 0;
      }
    } else if (order === "ZXY") {
      x = Math.asin(Math.max(-1, Math.min(1, m32)));
      if (Math.abs(m32) < 0.9999999) {
        y = Math.atan2(-m31, m33);
        z = Math.atan2(-m12, m22);
      } else {
        y = 0;
        z = Math.atan2(m21, m11);
      }
    } else if (order === "ZYX") {
      y = Math.asin(-Math.max(-1, Math.min(1, m31)));
      if (Math.abs(m31) < 0.9999999) {
        x = Math.atan2(m32, m33);
        z = Math.atan2(m21, m11);
      } else {
        x = 0;
        z = Math.atan2(-m12, m22);
      }
    } else if (order === "YZX") {
      z = Math.asin(Math.max(-1, Math.min(1, m21)));
      if (Math.abs(m21) < 0.9999999) {
        x = Math.atan2(-m23, m22);
        y = Math.atan2(-m31, m11);
      } else {
        x = 0;
        y = Math.atan2(m13, m33);
      }
    } else if (order === "XZY") {
      z = Math.asin(-Math.max(-1, Math.min(1, m12)));
      if (Math.abs(m12) < 0.9999999) {
        x = Math.atan2(m32, m22);
        y = Math.atan2(m13, m11);
      } else {
        x = Math.atan2(-m23, m33);
        y = 0;
      }
    } else {
      y = Math.asin(Math.max(-1, Math.min(1, m13)));
      if (Math.abs(m13) < 0.9999999) {
        x = Math.atan2(-m23, m33);
        z = Math.atan2(-m12, m11);
      } else {
        x = Math.atan2(m32, m22);
        z = 0;
      }
    }
    return this.set(x, y, z, order);
  }
  setFromQuaternion(q: Quaternion, order: EulerOrder = this._order): this {
    return this.setFromRotationMatrix(new Matrix4().makeRotationFromQuaternion(q), order);
  }
}

export class Box3 {
  readonly min = new Vector3(Infinity, Infinity, Infinity);
  readonly max = new Vector3(-Infinity, -Infinity, -Infinity);
  constructor(min?: Vector3, max?: Vector3) {
    if (min && max) this.set(min, max);
  }
  makeEmpty(): this {
    this.min.set(Infinity, Infinity, Infinity);
    this.max.set(-Infinity, -Infinity, -Infinity);
    return this;
  }
  isEmpty(): boolean {
    return this.max.x < this.min.x || this.max.y < this.min.y || this.max.z < this.min.z;
  }
  set(min: Vector3, max: Vector3): this {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }
  copy(b: Box3): this {
    return this.set(b.min, b.max);
  }
  clone(): Box3 {
    return new Box3().copy(this);
  }
  expandByPoint(p: Vector3): this {
    this.min.x = Math.min(this.min.x, p.x);
    this.min.y = Math.min(this.min.y, p.y);
    this.min.z = Math.min(this.min.z, p.z);
    this.max.x = Math.max(this.max.x, p.x);
    this.max.y = Math.max(this.max.y, p.y);
    this.max.z = Math.max(this.max.z, p.z);
    return this;
  }
  getSize(target = new Vector3()): Vector3 {
    return target.set(this.max.x - this.min.x, this.max.y - this.min.y, this.max.z - this.min.z);
  }
  getCenter(target = new Vector3()): Vector3 {
    return target.set(
      (this.min.x + this.max.x) / 2,
      (this.min.y + this.max.y) / 2,
      (this.min.z + this.max.z) / 2,
    );
  }
  containsPoint(p: Vector3): boolean {
    return (
      p.x >= this.min.x &&
      p.x <= this.max.x &&
      p.y >= this.min.y &&
      p.y <= this.max.y &&
      p.z >= this.min.z &&
      p.z <= this.max.z
    );
  }
  intersectsBox(box: Box3): boolean {
    return !(
      box.max.x < this.min.x ||
      box.min.x > this.max.x ||
      box.max.y < this.min.y ||
      box.min.y > this.max.y ||
      box.max.z < this.min.z ||
      box.min.z > this.max.z
    );
  }
  setFromObject(object: object): this {
    this.makeEmpty();
    const root = object as {
      updateWorldMatrix?: (updateParents: boolean, updateChildren: boolean) => void;
      isMesh?: boolean;
      matrixWorld?: Matrix4;
      geometry?: { boundingBox?: Box3 | null; computeBoundingBox?: () => void } | null;
      children?: Array<unknown>;
    };
    if (typeof root.updateWorldMatrix === "function") root.updateWorldMatrix(true, true);
    const visit = (node: typeof root): void => {
      if (node.isMesh && node.geometry && node.matrixWorld) {
        const geometry = node.geometry;
        if (!geometry.boundingBox && geometry.computeBoundingBox) geometry.computeBoundingBox();
        const bb = geometry.boundingBox;
        if (bb && !bb.isEmpty()) {
          const min = bb.min;
          const max = bb.max;
          const m = node.matrixWorld;
          const xs = [min.x, max.x];
          const ys = [min.y, max.y];
          const zs = [min.z, max.z];
          for (const x of xs)
            for (const y of ys)
              for (const z of zs) {
                this.expandByPoint(new Vector3(x, y, z).applyMatrix4(m));
              }
        }
      }
      for (const child of node.children ?? []) visit(child as typeof root);
    };
    visit(root);
    return this;
  }
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function degreesToRadians(value: number): number {
  return value * DEG2RAD;
}
