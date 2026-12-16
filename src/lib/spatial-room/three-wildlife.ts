/** 海面鸟岛与海鸟群（2026-12-16）：程序化玄武岩海蚀柱 + InstancedMesh 海鸟。 */
import {
  Box3,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  RingGeometry,
  SRGBColorSpace,
  SphereGeometry,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

function createRockTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const image = ctx.createImageData(size, size);
    let seed = 0x51a7c3;
    const rand = (): number => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return ((seed >>> 0) % 10000) / 10000;
    };
    for (let y = 0; y < size; y += 1) {
      const band = Math.sin(y * 0.24) * 14 + Math.sin(y * 0.07 + 1.4) * 10;
      for (let x = 0; x < size; x += 1) {
        const index = (y * size + x) * 4;
        const crack = Math.abs(Math.sin(x * 0.11 + y * 0.035) * Math.sin(y * 0.13 - x * 0.02));
        const grain = (rand() - 0.5) * 26;
        const base = 178 + band + grain - (crack < 0.11 ? 36 : 0) + Math.max(0, 0.2 - crack) * -60;
        const tone = Math.max(95, Math.min(235, Math.round(base)));
        image.data[index] = tone;
        image.data[index + 1] = Math.round(tone * 0.97);
        image.data[index + 2] = Math.round(tone * 0.94);
        image.data[index + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(2.4, 1.8);
  return texture;
}

interface IslandSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
  peak: number;
  seed: number;
  rotation: number;
  segments: number;
}

interface BirdSpec {
  centerX: number;
  centerY: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  heightAmp: number;
  speed: number;
  phase: number;
  size: number;
  flapSpeed: number;
  species: 0 | 1;
}

export interface WildlifeScene {
  readonly root: Group;
  readonly birdCount: number;
  readonly islandCount: number;
  update(time: number, dt: number): void;
  dispose(): void;
}

function pseudoRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 100000) / 100000;
  };
}

const ISLANDS: IslandSpec[] = [
  { x: -11.5, z: 70, width: 22, depth: 13, peak: 12.4, seed: 11, rotation: 0.25, segments: 30 },
  { x: 4.2, z: 78, width: 14, depth: 10, peak: 8.7, seed: 29, rotation: -0.35, segments: 24 },
  { x: 27, z: 116, width: 12, depth: 9, peak: 6.4, seed: 47, rotation: 0.7, segments: 20 },
];

function islandHeight(spec: IslandSpec, localX: number, localZ: number): number {
  const nx = localX / (spec.width / 2);
  const nz = localZ / (spec.depth / 2);
  const radius = Math.hypot(nx / 1.02, nz / 0.78);
  if (radius >= 1) return 0;
  const base = Math.pow(1 - Math.pow(radius, 1.55), 1.18);
  const ridge =
    0.55 +
    0.27 * Math.sin(nx * 3.1 + spec.seed * 0.7) * Math.cos(nz * 2.6 + spec.seed * 0.4) +
    0.18 * Math.sin((nx + nz) * 5.2 + spec.seed);
  const cliffs = 0.08 * Math.sin(nx * 9.5 + spec.seed) * Math.sin(nz * 8.3 - spec.seed);
  const height = spec.peak * base * Math.max(0.18, ridge + cliffs);
  return Math.max(0, height);
}

function buildIsland(
  spec: IslandSpec,
  disposables: {
    geometries: BufferGeometry[];
    materials: Material[];
    textures: CanvasTexture[];
  },
  rockTexture: CanvasTexture,
  software: boolean,
): Mesh {
  const geometry = new PlaneGeometry(spec.width, spec.depth, spec.segments, spec.segments);
  geometry.rotateX(-Math.PI / 2);
  geometry.rotateY(spec.rotation);
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const rock = new Color(0x3d342c);
  const rockDark = new Color(0x27221e);
  const grass = new Color(0x35522d);
  const grassBright = new Color(0x4a6a35);
  const guano = new Color(0xc9c6b9);
  const sand = new Color(0xa58c65);
  const random = pseudoRandom(spec.seed * 7919 + 13);
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const z = position.getZ(index);
    // undo rotation to sample in island-local coords
    const cos = Math.cos(-spec.rotation);
    const sin = Math.sin(-spec.rotation);
    const lx = x * cos - z * sin;
    const lz = x * sin + z * cos;
    const height = islandHeight(spec, lx, lz);
    position.setY(index, height);
    const heightRatio = height / spec.peak;
    const noise = Math.sin(lx * 1.7 + spec.seed) * Math.cos(lz * 2.1 - spec.seed) * 0.5 + 0.5;
    const strata = Math.sin(heightRatio * 19 + lx * 0.35 + lz * 0.2) * 0.5 + 0.5;
    const color = rock
      .clone()
      .lerp(rockDark, Math.max(0, 0.45 - heightRatio) * 0.7 + strata * 0.22);
    if (heightRatio < 0.07) color.lerp(sand, 0.7);
    if (heightRatio > 0.24 && heightRatio < 0.62 && noise > 0.55) {
      color.lerp(random() > 0.5 ? grass : grassBright, 0.5 + noise * 0.25);
    }
    if (heightRatio > 0.42 && Math.sin(lx * 2.2 + lz * 2.8 + spec.seed * 1.3) > 0.12) {
      color.lerp(guano, 0.78);
    }
    colors[index * 3] = color.r;
    colors[index * 3 + 1] = color.g;
    colors[index * 3 + 2] = color.b;
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const material = software
    ? new MeshLambertMaterial({
        map: rockTexture,
        vertexColors: true,
      })
    : new MeshStandardMaterial({
        map: rockTexture,
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02,
        envMapIntensity: 0.45,
      });
  disposables.geometries.push(geometry);
  disposables.materials.push(material);
  const mesh = new Mesh(geometry, material);
  mesh.position.set(spec.x, -0.68, spec.z);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.name = `bird-island-${spec.seed}`;
  return mesh;
}

function buildWingGeometry(left: boolean): BufferGeometry {
  const sign = left ? -1 : 1;
  const geometry = new BufferGeometry();
  const positions = new Float32Array([
    0.04 * sign,
    0,
    -0.11,
    0.34 * sign,
    0.02,
    0.02,
    0.58 * sign,
    0,
    0.02,
    0.04 * sign,
    0,
    0.12,
    0.34 * sign,
    0.02,
    0.1,
    0.58 * sign,
    0,
    0.02,
  ]);
  const indices = [0, 1, 2, 0, 2, 4, 0, 4, 3];
  if (left) indices.reverse();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

interface BirdModelParts {
  geometry: BufferGeometry;
  material: Material;
  height: number;
  width: number;
  depth: number;
}

/** Normalizes the first mesh in a CC0 Mint GLB: centered at origin, max dimension = 1. */
function prepareBirdModel(model: Group): BirdModelParts | null {
  model.updateMatrixWorld(true);
  let source: Mesh | null = null;
  model.traverse((object) => {
    if (!source && (object as { isMesh?: boolean }).isMesh) source = object as Mesh;
  });
  if (!source) return null;
  const mesh = source as Mesh;
  const geometry = mesh.geometry.clone();
  geometry.applyMatrix4(mesh.matrixWorld);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox ?? new Box3();
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  const maxDimension = Math.max(size.x, size.y, size.z) || 1;
  geometry.translate(-center.x, -center.y, -center.z);
  geometry.scale(1 / maxDimension, 1 / maxDimension, 1 / maxDimension);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const materials = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return {
    geometry,
    material: materials as Material,
    height: size.y / maxDimension,
    width: size.x / maxDimension,
    depth: size.z / maxDimension,
  };
}

function buildBirdSpecs(): BirdSpec[] {
  const birds: BirdSpec[] = [];
  const random = pseudoRandom(20261216);
  // Far colonies circling the sea stacks.
  for (const [island, count] of [
    [ISLANDS[0]!, 13],
    [ISLANDS[1]!, 9],
    [ISLANDS[2]!, 4],
  ] as const) {
    for (let index = 0; index < count; index += 1) {
      birds.push({
        centerX: island.x,
        centerZ: island.z,
        centerY: 9 + random() * 13,
        radiusX: 10 + random() * 16,
        radiusZ: 8 + random() * 12,
        heightAmp: 1.6 + random() * 3.6,
        speed: (0.11 + random() * 0.16) * (random() > 0.45 ? 1 : -1),
        phase: random() * Math.PI * 2,
        size: 0.62 + random() * 0.6,
        flapSpeed: 4 + random() * 3.5,
        species: random() > 0.38 ? 0 : 1,
      });
    }
  }
  // Near the veranda / over the deck edge.
  for (let index = 0; index < 10; index += 1) {
    birds.push({
      centerX: 1 + (random() - 0.5) * 6,
      centerZ: 13 + random() * 14,
      centerY: 4.2 + random() * 7.5,
      radiusX: 5 + random() * 11,
      radiusZ: 4 + random() * 9,
      heightAmp: 0.9 + random() * 2.4,
      speed: (0.16 + random() * 0.2) * (random() > 0.5 ? 1 : -1),
      phase: random() * Math.PI * 2,
      size: 0.58 + random() * 0.5,
      flapSpeed: 5 + random() * 4,
      species: random() > 0.35 ? 0 : 1,
    });
  }
  return birds;
}

export function createWildlifeScene(
  options: {
    software?: boolean;
    models?: { albatross?: Group; seagull?: Group };
  } = {},
): WildlifeScene {
  const root = new Group();
  root.name = "hawaii-wildlife";
  const disposables: {
    geometries: BufferGeometry[];
    materials: Material[];
    textures: CanvasTexture[];
  } = {
    geometries: [],
    materials: [],
    textures: [],
  };
  const rockTexture = createRockTexture();
  disposables.textures.push(rockTexture);
  const updates: Array<(time: number) => void> = [];
  const software = options.software === true;
  const track = <T extends BufferGeometry>(geometry: T): T => {
    disposables.geometries.push(geometry);
    return geometry;
  };

  // ---- Islands + foam + scrub ---------------------------------------------
  const islands: Array<{ mesh: Mesh; spec: IslandSpec }> = [];
  for (const spec of ISLANDS) {
    const mesh = buildIsland(spec, disposables, rockTexture, software);
    root.add(mesh);
    islands.push({ mesh, spec });
    const foamMaterial = new MeshBasicMaterial({
      color: 0xf2f8f6,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: DoubleSide,
      fog: true,
    });
    disposables.materials.push(foamMaterial);
    const foamGeometry = new RingGeometry(0.38, 0.58, 48, 1);
    disposables.geometries.push(foamGeometry);
    const foam = new Mesh(foamGeometry, foamMaterial);
    foam.rotation.x = -Math.PI / 2;
    foam.rotation.z = spec.rotation;
    foam.scale.set(spec.width * 0.56, spec.depth * 0.66, 1);
    foam.position.set(spec.x, -0.6, spec.z);
    root.add(foam);
    updates.push((time) => {
      foamMaterial.opacity = 0.24 + Math.sin(time * 0.7 + spec.seed) * 0.07;
      foam.scale.setScalar(1);
      foam.scale.x = spec.width * (0.54 + Math.sin(time * 0.45 + spec.seed) * 0.018);
      foam.scale.y = spec.depth * (0.66 + Math.sin(time * 0.45 + spec.seed) * 0.02);
    });
  }

  // Scrub tufts instanced over island tops.
  const shrubGeometry = new IcosahedronGeometry(1, 0);
  const shrubMaterial = software
    ? new MeshLambertMaterial({ color: 0x2f4f2c })
    : new MeshStandardMaterial({
        color: 0x2f4f2c,
        roughness: 0.98,
        flatShading: true,
      });
  disposables.geometries.push(shrubGeometry);
  disposables.materials.push(shrubMaterial);
  const shrubTransforms: Array<{ x: number; y: number; z: number; s: number; sy: number }> = [];
  for (const spec of ISLANDS) {
    const random = pseudoRandom(spec.seed * 131);
    const count = software ? 6 : 14;
    for (let index = 0; index < count; index += 1) {
      const lx = (random() - 0.5) * spec.width * 0.68;
      const lz = (random() - 0.5) * spec.depth * 0.6;
      const height = islandHeight(spec, lx, lz);
      if (height < spec.peak * 0.24) continue;
      const cos = Math.cos(spec.rotation);
      const sin = Math.sin(spec.rotation);
      shrubTransforms.push({
        x: spec.x + lx * cos + lz * sin,
        y: -0.68 + height + 0.22,
        z: spec.z - lx * sin + lz * cos,
        s: 0.7 + random() * 0.9,
        sy: 0.55 + random() * 0.45,
      });
    }
  }
  if (shrubTransforms.length > 0) {
    const shrubs = new InstancedMesh(shrubGeometry, shrubMaterial, shrubTransforms.length);
    const dummy = new Object3D();
    shrubTransforms.forEach((transform, index) => {
      dummy.position.set(transform.x, transform.y, transform.z);
      dummy.rotation.set(0, index * 1.37, 0);
      dummy.scale.set(transform.s, transform.s * transform.sy, transform.s);
      dummy.updateMatrix();
      shrubs.setMatrixAt(index, dummy.matrix);
    });
    shrubs.instanceMatrix.needsUpdate = true;
    shrubs.frustumCulled = false;
    root.add(shrubs);
  }

  // ---- Seabirds (CC0 Mint albatross/seagull models, procedural fallback) ----
  const birdSpecs = buildBirdSpecs();
  const albatrossModel = options.models?.albatross
    ? prepareBirdModel(options.models.albatross)
    : null;
  const seagullModel = options.models?.seagull ? prepareBirdModel(options.models.seagull) : null;
  // Seagulls resting on the open front deck, where the camera can see them clearly.
  const perched: Array<[number, number, number, number]> = [
    [-2.85, 0.012, 4.3, 0.9],
    [2.15, 0.012, 4.62, 1.1],
  ];
  let perchCount = 0;
  const position = new Vector3();
  const tangent = new Vector3();
  const scale = new Vector3();
  const quat = new Quaternion();
  const euler = new Euler();
  const bodyMatrix = new Matrix4();
  const wingMatrix = new Matrix4();
  const flapMatrix = new Matrix4();
  const wingQuat = new Quaternion();
  const baseModelQuat = new Quaternion();

  if (albatrossModel) {
    const geometry = track(albatrossModel.geometry);
    const flock = new InstancedMesh(geometry, albatrossModel.material, birdSpecs.length);
    flock.frustumCulled = false;
    flock.castShadow = false;
    flock.receiveShadow = false;
    flock.name = "mint-albatross-flock";
    root.add(flock);
    updates.push((time) => {
      for (let index = 0; index < birdSpecs.length; index += 1) {
        const bird = birdSpecs[index]!;
        const angle = bird.phase + time * bird.speed;
        position.set(
          bird.centerX + Math.cos(angle) * bird.radiusX,
          bird.centerY + Math.sin(angle * 2 + bird.phase) * bird.heightAmp,
          bird.centerZ + Math.sin(angle) * bird.radiusZ,
        );
        const dir = Math.sign(bird.speed) || 1;
        tangent.set(
          -Math.sin(angle) * bird.radiusX * dir,
          Math.cos(angle * 2 + bird.phase) * bird.heightAmp * 2 * dir * 0.25,
          Math.cos(angle) * bird.radiusZ * dir,
        );
        const yaw = Math.atan2(tangent.x, tangent.z);
        const pitch = Math.atan2(tangent.y, Math.hypot(tangent.x, tangent.z)) * 0.6;
        const glide = Math.sin(time * 0.55 + bird.phase * 1.7);
        const bank = -glide * 0.24 * dir;
        euler.set(pitch, yaw, bank, "YXZ");
        quat.setFromEuler(euler);
        // Model forward is +Z after prepareBirdModel; span maps onto local X.
        quat.multiply(baseModelQuat);
        // Wingspan ≈ 2.2× bird.size (matched to the old procedural silhouette).
        scale.setScalar(bird.size * 2.2);
        bodyMatrix.compose(position, quat, scale);
        flock.setMatrixAt(index, bodyMatrix);
      }
      flock.instanceMatrix.needsUpdate = true;
    });
    // Perched seagulls reuse the same normalized geometry at human scale.
    if (seagullModel) {
      const perchGeometry = track(seagullModel.geometry);
      const perchMesh = new InstancedMesh(perchGeometry, seagullModel.material, perched.length);
      perchMesh.frustumCulled = false;
      perchMesh.castShadow = false;
      perchMesh.name = "mint-seagull-perched";
      const perchSize = 0.62;
      const perchBase: Array<{ x: number; y: number; z: number; size: number }> = [];
      perched.forEach(([x, y, z, size], index) => {
        const baseY = y + seagullModel.height * perchSize * 0.5;
        perchBase.push({ x, y: baseY, z, size });
        position.set(x, baseY, z);
        euler.set(0, size > 1 ? -0.5 : 0.35, 0);
        quat.setFromEuler(euler);
        scale.setScalar(perchSize * (0.9 + size * 0.12));
        bodyMatrix.compose(position, quat, scale);
        perchMesh.setMatrixAt(index, bodyMatrix);
      });
      perchMesh.instanceMatrix.needsUpdate = true;
      root.add(perchMesh);
      perchCount = perched.length;
      updates.push((time) => {
        perchBase.forEach((bird, index) => {
          position.set(bird.x, bird.y, bird.z);
          euler.set(
            0,
            (bird.size > 1 ? -0.5 : 0.35) + Math.sin(time * 0.35 + index * 1.8) * 0.14,
            0,
          );
          quat.setFromEuler(euler);
          scale.setScalar(perchSize * (0.9 + bird.size * 0.12));
          bodyMatrix.compose(position, quat, scale);
          perchMesh.setMatrixAt(index, bodyMatrix);
        });
        perchMesh.instanceMatrix.needsUpdate = true;
      });
    }
  } else {
    // Procedural fallback (kept for unit/preview harnesses without GLB assets).
    const wingLeftGeo = buildWingGeometry(true);
    const wingRightGeo = buildWingGeometry(false);
    const bodyGeo = new SphereGeometry(1, 6, 4);
    bodyGeo.scale(0.12, 0.055, 0.25);
    const tailGeo = new SphereGeometry(1, 4, 3);
    tailGeo.scale(0.05, 0.02, 0.18);
    disposables.geometries.push(wingLeftGeo, wingRightGeo, bodyGeo, tailGeo);
    const whiteMat = software
      ? new MeshLambertMaterial({ color: 0xf3f4ee, side: DoubleSide })
      : new MeshStandardMaterial({
          color: 0xf3f4ee,
          roughness: 0.82,
          side: DoubleSide,
          flatShading: true,
        });
    const darkMat = software
      ? new MeshLambertMaterial({ color: 0x3d332d, side: DoubleSide })
      : new MeshStandardMaterial({
          color: 0x3d332d,
          roughness: 0.86,
          side: DoubleSide,
          flatShading: true,
        });
    disposables.materials.push(whiteMat, darkMat);
    const speciesGroups: Array<{
      specs: BirdSpec[];
      body: InstancedMesh;
      wingL: InstancedMesh;
      wingR: InstancedMesh;
    }> = [];
    for (const species of [0, 1] as const) {
      const specs = birdSpecs.filter((bird) => bird.species === species);
      if (specs.length === 0) continue;
      const material = species === 0 ? whiteMat : darkMat;
      const body = new InstancedMesh(bodyGeo, material, specs.length);
      const wingL = new InstancedMesh(wingLeftGeo, material, specs.length);
      const wingR = new InstancedMesh(wingRightGeo, material, specs.length);
      for (const mesh of [body, wingL, wingR]) {
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        root.add(mesh);
      }
      speciesGroups.push({ specs, body, wingL, wingR });
    }
    updates.push((time) => {
      for (const group of speciesGroups) {
        for (let index = 0; index < group.specs.length; index += 1) {
          const bird = group.specs[index]!;
          const angle = bird.phase + time * bird.speed;
          position.set(
            bird.centerX + Math.cos(angle) * bird.radiusX,
            bird.centerY + Math.sin(angle * 2 + bird.phase) * bird.heightAmp,
            bird.centerZ + Math.sin(angle) * bird.radiusZ,
          );
          const dir = Math.sign(bird.speed) || 1;
          tangent.set(
            -Math.sin(angle) * bird.radiusX * dir,
            Math.cos(angle * 2 + bird.phase) * bird.heightAmp * 2 * dir * 0.25,
            Math.cos(angle) * bird.radiusZ * dir,
          );
          const yaw = Math.atan2(tangent.x, tangent.z);
          const pitch = Math.atan2(tangent.y, Math.hypot(tangent.x, tangent.z)) * 0.6;
          const glide = Math.sin(time * 0.55 + bird.phase * 1.7);
          const bank = -glide * 0.22 * dir;
          euler.set(pitch, yaw, bank, "YXZ");
          quat.setFromEuler(euler);
          scale.setScalar(bird.size);
          bodyMatrix.compose(position, quat, scale);
          group.body.setMatrixAt(index, bodyMatrix);
          const flapWave = Math.sin(time * bird.flapSpeed + bird.phase * 3.1);
          const flapAmp = 0.2 + 0.55 * Math.max(0, Math.sin(time * 0.7 + bird.phase * 2.3));
          const flap = flapWave * flapAmp;
          wingQuat.setFromAxisAngle(new Vector3(0, 0, 1), flap);
          flapMatrix.makeRotationFromQuaternion(wingQuat);
          wingMatrix.multiplyMatrices(bodyMatrix, flapMatrix);
          group.wingR.setMatrixAt(index, wingMatrix);
          wingQuat.setFromAxisAngle(new Vector3(0, 0, 1), -flap);
          flapMatrix.makeRotationFromQuaternion(wingQuat);
          wingMatrix.multiplyMatrices(bodyMatrix, flapMatrix);
          group.wingL.setMatrixAt(index, wingMatrix);
        }
        group.body.instanceMatrix.needsUpdate = true;
        group.wingL.instanceMatrix.needsUpdate = true;
        group.wingR.instanceMatrix.needsUpdate = true;
      }
    });
    for (const [x, y, z, size] of perched) {
      const bodyPart = bodyGeo.clone().toNonIndexed();
      bodyPart.deleteAttribute("uv");
      bodyPart.applyMatrix4(
        new Matrix4().compose(
          new Vector3(0, 0, 0),
          new Quaternion(),
          new Vector3(1, 1, 1).multiplyScalar(size * 1.5),
        ),
      );
      const wingRPart = wingRightGeo.clone().toNonIndexed();
      wingRPart.applyMatrix4(
        new Matrix4().compose(
          new Vector3(0, 0, 0),
          new Quaternion().setFromEuler(new Euler(0, 0, -0.1)),
          new Vector3(1, 1, 1).multiplyScalar(size * 1.9),
        ),
      );
      const wingLPart = wingLeftGeo.clone().toNonIndexed();
      wingLPart.applyMatrix4(
        new Matrix4().compose(
          new Vector3(0, 0, 0),
          new Quaternion().setFromEuler(new Euler(0, 0, 0.1)),
          new Vector3(1, 1, 1).multiplyScalar(size * 1.9),
        ),
      );
      const merged = mergeGeometries([bodyPart, wingRPart, wingLPart], false);
      bodyPart.dispose();
      wingRPart.dispose();
      wingLPart.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const bird = new Mesh(track(merged), whiteMat);
      bird.position.set(x, y, z);
      bird.rotation.y = 0.4;
      root.add(bird);
    }
    perchCount = perched.length;
  }

  // Keep shared scratch references used across branches.
  void wingQuat;
  void wingMatrix;
  void position;

  return {
    root,
    birdCount: birdSpecs.length + perchCount,
    islandCount: islands.length,
    update(time: number, dt: number) {
      void dt;
      for (const update of updates) update(time);
    },
    dispose() {
      for (const geometry of disposables.geometries) geometry.dispose();
      for (const material of disposables.materials) material.dispose();
      for (const texture of disposables.textures) texture.dispose();
      root.removeFromParent();
    },
  };
}
