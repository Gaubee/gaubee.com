/** Minimal scene graph + lights + camera + raycasting for the native Gelatin room. */
import type { BufferGeometry } from "./gelatin-geometry";
import type {
  GltfModelMaterial,
  LineBasicMaterial,
  StandardMaterial,
  MeshBasicMaterial,
} from "./gelatin-materials";
import {
  FrontSide,
  CanvasTexture,
  RepeatWrapping,
  LinearFilter,
  SRGBColorSpace,
} from "./gelatin-materials";
import { Box3, Color, Euler, Matrix4, Quaternion, Vector3 } from "./gelatin-math";

export type Material = StandardMaterial | MeshBasicMaterial | LineBasicMaterial | GltfModelMaterial;
export type AnyMaterial = Material & {
  readonly id?: string;
  toGelatin?: () => Record<string, unknown>;
  dispose?: () => void;
  color?: Color;
};

let objectCounter = 0;

export class Object3D {
  readonly _renderId = ++objectCounter;
  name = "";
  type = "Object3D";
  isObject3D = true;
  isMesh = false;
  isGroup = false;
  isLine = false;
  isLineSegments = false;
  isLight = false;
  isCamera = false;
  isInstancedMesh = false;

  parent: Object3D | null = null;
  children: Object3D[] = [];
  visible = true;
  frustumCulled = true;
  castShadow = false;
  receiveShadow = false;
  renderOrder = 0;
  userData: Record<string, unknown> = {};
  matrixAutoUpdate = true;
  matrixWorldAutoUpdate = true;
  raycast?: (...args: unknown[]) => void;

  readonly position = new Vector3();
  readonly scale = new Vector3(1, 1, 1);
  readonly quaternion = new Quaternion();
  private _rotation: Euler;
  readonly up = new Vector3(0, 1, 0);
  readonly matrix = new Matrix4();
  readonly matrixWorld = new Matrix4();

  constructor() {
    this._rotation = new Euler(0, 0, 0, "XYZ", () => {
      this.quaternion.setFromEuler(this._rotation);
    });
  }

  get rotation(): Euler {
    return this._rotation;
  }
  set rotation(value: Euler) {
    this._rotation = value;
  }

  add(...objects: Object3D[]): this {
    for (const object of objects) {
      if (!object) continue;
      if (object.parent) object.parent.remove(object);
      object.parent = this;
      this.children.push(object);
    }
    return this;
  }

  remove(...objects: Object3D[]): this {
    for (const object of objects) {
      const index = this.children.indexOf(object);
      if (index >= 0) {
        this.children.splice(index, 1);
        object.parent = null;
      }
    }
    return this;
  }

  removeFromParent(): this {
    this.parent?.remove(this);
    return this;
  }

  clear(): this {
    for (const child of this.children) child.parent = null;
    this.children.length = 0;
    return this;
  }

  traverse(callback: (object: Object3D) => void): void {
    callback(this);
    for (const child of [...this.children]) child.traverse(callback);
  }

  traverseVisible(callback: (object: Object3D) => void): void {
    if (!this.visible) return;
    callback(this);
    for (const child of this.children) child.traverseVisible(callback);
  }

  updateMatrix(): void {
    this.matrix.compose(this.position, this.quaternion, this.scale);
  }

  updateMatrixWorld(force = false): void {
    if (this.matrixAutoUpdate) this.updateMatrix();
    void force;
    if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    else this.matrixWorld.copy(this.matrix);
    for (const child of this.children) child.updateMatrixWorld(force);
  }

  updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void {
    if (updateParents && this.parent) this.parent.updateWorldMatrix(true, false);
    if (this.matrixAutoUpdate) this.updateMatrix();
    if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    else this.matrixWorld.copy(this.matrix);
    if (updateChildren) for (const child of this.children) child.updateWorldMatrix(false, true);
  }

  localToWorld(vector: Vector3): Vector3 {
    return vector.applyMatrix4(this.matrixWorld);
  }
  worldToLocal(vector: Vector3): Vector3 {
    return vector.applyMatrix4(new Matrix4().copy(this.matrixWorld).invert());
  }
  getWorldPosition(target = new Vector3()): Vector3 {
    return target.setFromMatrixPosition(this.matrixWorld);
  }
  getWorldQuaternion(target = new Quaternion()): Quaternion {
    return target.setFromRotationMatrix(this.matrixWorld);
  }
  getWorldDirection(target = new Vector3()): Vector3 {
    const e = this.matrixWorld.elements;
    return target.set(e[8]!, e[9]!, e[10]!).normalize();
  }
  getWorldScale(target = new Vector3()): Vector3 {
    return target.setFromMatrixScale(this.matrixWorld);
  }

  lookAt(x: Vector3 | number, y?: number, z?: number): this {
    const target = typeof x === "number" ? new Vector3(x, y ?? 0, z ?? 0) : x.clone();
    const position = this.parent
      ? new Vector3().copy(this.position).applyMatrix4(this.parent.matrixWorld)
      : this.position.clone();
    const m = new Matrix4();
    if (this.isCamera || this.isLight) m.lookAt(position, target, this.up);
    else m.lookAt(target, position, this.up);
    this.quaternion.setFromRotationMatrix(m);
    this.rotation.setFromQuaternion(this.quaternion);
    return this;
  }

  rotateX(angle: number): this {
    this.rotation.x += angle;
    return this;
  }
  rotateY(angle: number): this {
    this.rotation.y += angle;
    return this;
  }
  rotateZ(angle: number): this {
    this.rotation.z += angle;
    return this;
  }

  clone(recursive = true): this {
    const copy = new (this.constructor as new () => Object3D)();
    copy.name = this.name;
    copy.visible = this.visible;
    copy.castShadow = this.castShadow;
    copy.receiveShadow = this.receiveShadow;
    copy.renderOrder = this.renderOrder;
    copy.frustumCulled = this.frustumCulled;
    copy.userData = { ...this.userData };
    copy.position.copy(this.position);
    copy.quaternion.copy(this.quaternion);
    copy.rotation.set(this.rotation.x, this.rotation.y, this.rotation.z, this.rotation.order);
    copy.scale.copy(this.scale);
    copy.matrixAutoUpdate = this.matrixAutoUpdate;
    if (!this.matrixAutoUpdate) copy.matrix.copy(this.matrix);
    if (recursive) {
      for (const child of this.children) copy.add(child.clone(true));
    }
    return copy as this;
  }

  removeFromParentIfAny(): void {
    this.parent?.remove(this);
  }
}

export class Group extends Object3D {
  override isGroup = true;
  override type = "Group";
}

export class Scene extends Object3D {
  override type = "Scene";
  environment: unknown = null;
  environmentIntensity = 1;
  fog: FogExp2 | null = null;
  background: unknown = null;
}

export class FogExp2 {
  color: Color;
  density: number;
  constructor(color: number | string | Color, density = 0.00025) {
    this.color = color instanceof Color ? color.clone() : new Color(color as never);
    this.density = density;
  }
}

export class Mesh extends Object3D {
  override isMesh = true;
  override type = "Mesh";
  geometry: BufferGeometry;
  material: AnyMaterial;

  constructor(geometry: BufferGeometry, material: AnyMaterial) {
    super();
    this.geometry = geometry;
    this.material = material;
  }

  override clone(recursive = true): this {
    const copy = new Mesh(this.geometry, this.material) as this;
    copy.name = this.name;
    copy.visible = this.visible;
    copy.castShadow = this.castShadow;
    copy.receiveShadow = this.receiveShadow;
    copy.renderOrder = this.renderOrder;
    copy.frustumCulled = this.frustumCulled;
    copy.userData = { ...this.userData };
    copy.position.copy(this.position);
    copy.quaternion.copy(this.quaternion);
    copy.rotation.set(this.rotation.x, this.rotation.y, this.rotation.z, this.rotation.order);
    copy.scale.copy(this.scale);
    copy.matrixAutoUpdate = this.matrixAutoUpdate;
    if (!this.matrixAutoUpdate) copy.matrix.copy(this.matrix);
    if (recursive) for (const child of this.children) copy.add(child.clone(true));
    return copy;
  }
}

export class InstancedMesh extends Mesh {
  override isInstancedMesh = true;
  override type = "InstancedMesh";
  readonly count: number;
  readonly matrices: Matrix4[];
  readonly instanceMatrix = { needsUpdate: false, version: 0 };
  instanceColor: { needsUpdate: boolean } | undefined;
  private readonly _colors: Color[];

  constructor(geometry: BufferGeometry, material: AnyMaterial, count: number) {
    super(geometry, material);
    this.count = Math.max(0, count | 0);
    this.matrices = Array.from({ length: this.count }, () => new Matrix4());
    this._colors = Array.from({ length: this.count }, () => new Color(0xffffff));
  }

  setMatrixAt(index: number, matrix: Matrix4): void {
    if (index < 0 || index >= this.count) return;
    this.matrices[index]!.copy(matrix);
    this.instanceMatrix.needsUpdate = true;
    this.instanceMatrix.version += 1;
  }

  getMatrixAt(index: number, target: Matrix4): Matrix4 {
    return target.copy(this.matrices[index] ?? new Matrix4());
  }

  setColorAt(index: number, color: Color): void {
    if (index < 0 || index >= this.count) return;
    this._colors[index]!.copy(color);
    this.instanceColor ??= { needsUpdate: false };
    this.instanceColor.needsUpdate = true;
  }

  override clone(recursive = true): this {
    const copy = new InstancedMesh(this.geometry, this.material, this.count) as this;
    copy.name = this.name;
    copy.visible = this.visible;
    copy.castShadow = this.castShadow;
    copy.receiveShadow = this.receiveShadow;
    copy.renderOrder = this.renderOrder;
    copy.userData = { ...this.userData };
    copy.position.copy(this.position);
    copy.rotation.set(this.rotation.x, this.rotation.y, this.rotation.z, this.rotation.order);
    copy.scale.copy(this.scale);
    for (let i = 0; i < this.count; i += 1) copy.matrices[i]!.copy(this.matrices[i]!);
    if (recursive) for (const child of this.children) copy.add(child.clone(true));
    return copy;
  }
}

export class Line extends Object3D {
  override isLine = true;
  override type = "Line";
  geometry: BufferGeometry;
  material: LineBasicMaterial;
  constructor(geometry: BufferGeometry, material: LineBasicMaterial) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
}

export class LineSegments extends Line {
  override isLineSegments = true;
  override type = "LineSegments";
}

export class DirectionalLight extends Object3D {
  override isLight = true;
  color: Color;
  intensity: number;
  target: Object3D;
  castShadow = false;
  shadow: {
    mapSize: { x: number; y: number; set: (x: number, y: number) => void };
    camera: { left: number; right: number; top: number; bottom: number; near: number; far: number };
    bias: number;
    normalBias: number;
    radius: number;
    blurSamples: number;
    autoUpdate: boolean;
    needsUpdate: boolean;
  };

  constructor(color: number | string | Color = 0xffffff, intensity = 1) {
    super();
    this.isLight = true;
    this.color = color instanceof Color ? color.clone() : new Color(color as never);
    this.intensity = intensity;
    this.target = new Object3D();
    this.shadow = {
      mapSize: {
        x: 512,
        y: 512,
        set(x: number, y: number) {
          this.x = x;
          this.y = y;
        },
      },
      camera: { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 500 },
      bias: 0,
      normalBias: 0,
      radius: 1,
      blurSamples: 8,
      autoUpdate: true,
      needsUpdate: true,
    };
  }
}

export class PointLight extends Object3D {
  override isLight = true;
  color: Color;
  intensity: number;
  distance: number;
  decay: number;
  constructor(color: number | string | Color = 0xffffff, intensity = 1, distance = 0, decay = 2) {
    super();
    this.isLight = true;
    this.color = color instanceof Color ? color.clone() : new Color(color as never);
    this.intensity = intensity;
    this.distance = distance;
    this.decay = decay;
  }
}

export class HemisphereLight extends Object3D {
  override isLight = true;
  color: Color;
  groundColor: Color;
  intensity: number;
  constructor(
    skyColor: number | string | Color = 0xffffff,
    groundColor: number | string | Color = 0x444444,
    intensity = 1,
  ) {
    super();
    this.isLight = true;
    this.color = skyColor instanceof Color ? skyColor.clone() : new Color(skyColor as never);
    this.groundColor =
      groundColor instanceof Color ? groundColor.clone() : new Color(groundColor as never);
    this.intensity = intensity;
  }
}

export class PerspectiveCamera extends Object3D {
  override isCamera = true;
  override type = "PerspectiveCamera";
  fov: number;
  aspect: number;
  near: number;
  far: number;
  readonly projectionMatrix = new Matrix4();
  readonly projectionMatrixInverse = new Matrix4();
  readonly matrixWorldInverse = new Matrix4();

  constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) {
    super();
    this.fov = fov;
    this.aspect = aspect;
    this.near = near;
    this.far = far;
    this.updateProjectionMatrix();
  }

  updateProjectionMatrix(): void {
    this.projectionMatrix.makePerspective(
      (this.fov * Math.PI) / 180,
      Math.max(1e-5, this.aspect),
      this.near,
      this.far,
    );
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }

  override getWorldDirection(target = new Vector3()): Vector3 {
    const e = this.matrixWorld.elements;
    return target.set(-e[8]!, -e[9]!, -e[10]!).normalize();
  }

  override updateMatrixWorld(force = false): void {
    super.updateMatrixWorld(force);
    this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }

  override updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void {
    super.updateWorldMatrix(updateParents, updateChildren);
    this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }
}

export interface RaycastHit {
  distance: number;
  object: Object3D;
  point: Vector3;
}

export class Raycaster {
  readonly ray = { origin: new Vector3(), direction: new Vector3() };

  setFromCamera(coords: { x: number; y: number }, camera: PerspectiveCamera): void {
    camera.updateMatrixWorld(true);
    const e = camera.matrixWorld.elements;
    const right = new Vector3(e[0]!, e[1]!, e[2]!).normalize();
    const up = new Vector3(e[4]!, e[5]!, e[6]!).normalize();
    const forward = new Vector3(-e[8]!, -e[9]!, -e[10]!).normalize();
    this.ray.origin.setFromMatrixPosition(camera.matrixWorld);
    const tanHalfFov = Math.tan((camera.fov * Math.PI) / 360);
    const aspect = camera.aspect;
    const direction = forward
      .clone()
      .addScaledVector(right, coords.x * tanHalfFov * aspect)
      .addScaledVector(up, coords.y * tanHalfFov)
      .normalize();
    this.ray.direction.copy(direction);
  }

  intersectObjects(objects: Object3D[], recursive = false): RaycastHit[] {
    const hits: RaycastHit[] = [];
    const visit = (object: Object3D): void => {
      if (object.isMesh) testMesh(object as Mesh, this.ray.origin, this.ray.direction, hits);
      if (recursive) for (const child of object.children) visit(child);
    };
    for (const object of objects) visit(object);
    hits.sort((a, b) => a.distance - b.distance);
    return hits;
  }
}

function testRayTriangles(
  geometry: BufferGeometry,
  origin: Vector3,
  direction: Vector3,
  out: { t: number; point: Vector3 }[],
): void {
  const pos = geometry.getAttribute("position");
  if (!pos) return;
  const p = pos.array as Float32Array;
  const idxAttr = geometry.index;
  const indices = idxAttr ? idxAttr.array : null;
  const count = idxAttr ? idxAttr.count : pos.count;
  const ox = origin.x,
    oy = origin.y,
    oz = origin.z;
  const dx = direction.x,
    dy = direction.y,
    dz = direction.z;
  for (let i = 0; i < count; i += 3) {
    const ia = indices ? indices[i]! : i;
    const ib = indices ? indices[i + 1]! : i + 1;
    const ic = indices ? indices[i + 2]! : i + 2;
    const ax = p[ia * 3]!,
      ay = p[ia * 3 + 1]!,
      az = p[ia * 3 + 2]!;
    const bx = p[ib * 3]!,
      by = p[ib * 3 + 1]!,
      bz = p[ib * 3 + 2]!;
    const cx = p[ic * 3]!,
      cy = p[ic * 3 + 1]!,
      cz = p[ic * 3 + 2]!;
    const e1x = bx - ax,
      e1y = by - ay,
      e1z = bz - az;
    const e2x = cx - ax,
      e2y = cy - ay,
      e2z = cz - az;
    const px = dy * e2z - dz * e2y;
    const py = dz * e2x - dx * e2z;
    const pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-8) continue;
    const inv = 1 / det;
    const tx = ox - ax,
      ty = oy - ay,
      tz = oz - az;
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < -1e-5 || u > 1 + 1e-5) continue;
    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inv;
    if (v < -1e-5 || u + v > 1 + 1e-5) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > 1e-4) {
      out.push({ t, point: new Vector3(ox + dx * t, oy + dy * t, oz + dz * t) });
    }
  }
}

function testMesh(
  mesh: Mesh,
  worldOrigin: Vector3,
  worldDirection: Vector3,
  hits: RaycastHit[],
): void {
  if (typeof mesh.raycast === "function") return;
  const geometry = mesh.geometry;
  if (!geometry) return;
  mesh.updateWorldMatrix(true, false);
  const inverse = new Matrix4().copy(mesh.matrixWorld).invert();
  const localOrigin = worldOrigin.clone().applyMatrix4(inverse);
  const localDirEnd = worldOrigin.clone().add(worldDirection).applyMatrix4(inverse);
  const localDir = localDirEnd.sub(localOrigin);
  // Bounds reject in local space.
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const sphere = geometry.boundingSphere;
  if (sphere) {
    const d = localOrigin.clone().sub(sphere.center);
    const a = localDir.dot(localDir);
    const b = 2 * d.dot(localDir);
    const c = d.lengthSq() - sphere.radius * sphere.radius;
    if (b * b - 4 * a * c < 0) return;
  }
  const instances = mesh.isInstancedMesh
    ? (mesh as InstancedMesh).matrices.slice(0, (mesh as InstancedMesh).count)
    : null;
  const localHits: { t: number; point: Vector3 }[] = [];
  const toHit = (t: number, point: Vector3): void => {
    hits.push({ distance: t, object: mesh, point });
  };
  if (instances) {
    const parentInverse = new Matrix4().copy(mesh.matrixWorld).invert();
    for (const instance of instances) {
      const worldMatrix = new Matrix4().multiplyMatrices(mesh.matrixWorld, instance);
      const inv = new Matrix4().copy(worldMatrix).invert();
      const lo = worldOrigin.clone().applyMatrix4(inv);
      const ld = worldOrigin.clone().add(worldDirection).applyMatrix4(inv).sub(lo);
      const found: { t: number; point: Vector3 }[] = [];
      testRayTriangles(geometry, lo, ld, found);
      for (const h of found) {
        hits.push({
          distance: h.t,
          object: mesh,
          point: worldOrigin.clone().addScaledVector(worldDirection, h.t),
        });
      }
    }
    void parentInverse;
    return;
  }
  testRayTriangles(geometry, localOrigin, localDir, localHits);
  for (const h of localHits) toHit(h.t, worldOrigin.clone().addScaledVector(worldDirection, h.t));
}

export const DEFAULT_MATERIAL_COLOR = new Color(0xffffff);
void FrontSide;
void CanvasTexture;
void RepeatWrapping;
void LinearFilter;
void SRGBColorSpace;
