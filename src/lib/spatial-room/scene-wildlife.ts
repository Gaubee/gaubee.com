import { COAST_GULL_COUNT, sampleCoastGullFlights } from "./coast-gulls";
/** 海鸟群与停栖海鸥（2026-12-19：海蚀柱改由融合海岸的真实地形/礁石提供）。 */
import {
  Box3,
  BufferGeometry,
  type CanvasTexture,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
  mergeGeometries,
} from "./gelatin-runtime";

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
  for (const [colony, count] of [
    [{ x: 35, z: 82 }, 13],
    [{ x: 48, z: 90 }, 9],
    [{ x: -49, z: 70 }, 4],
  ] as const) {
    for (let index = 0; index < count; index += 1) {
      birds.push({
        centerX: colony.x,
        centerZ: colony.z,
        centerY: 13 + random() * 15,
        radiusX: 14 + random() * 18,
        radiusZ: 10 + random() * 14,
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
  const updates: Array<(time: number) => void> = [];
  const software = options.software === true;
  const track = <T extends BufferGeometry>(geometry: T): T => {
    disposables.geometries.push(geometry);
    return geometry;
  };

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
  let soaringCount = 0;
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

      // Ultra Water v2.0.2 海鸥翱翔：9 条跨海滑翔/扑翼航线，按真实向心倾斜与爬升节律飞行。
      const soaringGeometry = track(seagullModel.geometry);
      const soaringMesh = new InstancedMesh(
        soaringGeometry,
        seagullModel.material,
        COAST_GULL_COUNT,
      );
      soaringMesh.frustumCulled = false;
      soaringMesh.castShadow = false;
      soaringMesh.receiveShadow = false;
      soaringMesh.name = "coast-soaring-gulls";
      root.add(soaringMesh);
      soaringCount = COAST_GULL_COUNT;
      const flightData = sampleCoastGullFlights(0);
      const rotation = new Matrix4();
      updates.push((time) => {
        sampleCoastGullFlights(time, flightData);
        for (let index = 0; index < COAST_GULL_COUNT; index += 1) {
          const k = index * 16;
          const fx = flightData[k + 4]!;
          const fy = flightData[k + 5]!;
          const fz = flightData[k + 6]!;
          const ux = flightData[k + 8]!;
          const uy = flightData[k + 9]!;
          const uz = flightData[k + 10]!;
          // right = up × forward（模型 +Z 朝前、+Y 朝上）。
          let rx = uy * fz - uz * fy;
          let ry = uz * fx - ux * fz;
          let rz = ux * fy - uy * fx;
          const rl = Math.hypot(rx, ry, rz) || 1;
          rx /= rl;
          ry /= rl;
          rz /= rl;
          const e = rotation.elements;
          e[0] = rx;
          e[1] = ry;
          e[2] = rz;
          e[3] = 0;
          e[4] = ux;
          e[5] = uy;
          e[6] = uz;
          e[7] = 0;
          e[8] = fx;
          e[9] = fy;
          e[10] = fz;
          e[11] = 0;
          e[12] = 0;
          e[13] = 0;
          e[14] = 0;
          e[15] = 1;
          position.set(flightData[k]!, flightData[k + 1]!, flightData[k + 2]!);
          quat.setFromRotationMatrix(rotation);
          scale.setScalar(flightData[k + 3]! * 1.35);
          bodyMatrix.compose(position, quat, scale);
          soaringMesh.setMatrixAt(index, bodyMatrix);
        }
        soaringMesh.instanceMatrix.needsUpdate = true;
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
    birdCount: birdSpecs.length + perchCount + soaringCount,
    islandCount: 0,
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
