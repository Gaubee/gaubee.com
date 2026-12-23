import type { FishingSimState } from "./fishing";
import {
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
  mergeGeometries,
} from "./gelatin-runtime";
/** 露台渔具与活动鱼竿场景（2026-12-16）。 */
import { ROOM_ANCHORS } from "./room-layout";

const WATER_Y = -0.62;
const CAST_DURATION = 760;
const REEL_DURATION = 1050;
const CAUGHT_DURATION = 1650;
const FISHING_SITE = ROOM_ANCHORS.fishing;
const GEAR_OFFSET = { x: 0.75, z: -0.55 };
const GEAR = {
  rack: [FISHING_SITE.x + GEAR_OFFSET.x, 0, FISHING_SITE.z + GEAR_OFFSET.z],
  tackle: [FISHING_SITE.x + 1.02, 0, FISHING_SITE.z - 0.95],
  bucket: [FISHING_SITE.x + 1.15, 0, FISHING_SITE.z - 1.28],
  net: [FISHING_SITE.x + 0.42, 0, FISHING_SITE.z - 0.38],
} as const;
const BOBBER_TARGET = new Vector3(FISHING_SITE.x, WATER_Y + 0.015, FISHING_SITE.z + 7.0);

export const FISHING_POSE = {
  position: new Vector3(FISHING_SITE.x, 1.56, FISHING_SITE.z),
  target: new Vector3(FISHING_SITE.x, -0.12, FISHING_SITE.z + 6.2),
};

export interface FishingScene {
  readonly root: Group;
  readonly pose: typeof FISHING_POSE;
  readonly hitMeshes: Mesh[];
  update(dt: number, time: number, state: FishingSimState): void;
  dispose(): void;
}

function smooth01(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

export function createFishingScene(options: {
  software?: boolean;
  addShadow?: (x: number, z: number, width: number, depth: number, opacity?: number) => void;
}): FishingScene {
  const root = new Group();
  root.name = "fishing-gear";
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const track = <T extends BufferGeometry>(geometry: T): T => {
    geometries.push(geometry);
    return geometry;
  };
  const mat = <T extends Material>(material: T): T => {
    materials.push(material);
    return material;
  };
  const pbr = (
    params: NonNullable<ConstructorParameters<typeof MeshStandardMaterial>[0]>,
  ): Material =>
    options.software
      ? new MeshLambertMaterial({
          color: params.color,
          transparent: params.transparent,
          opacity: params.opacity,
          side: params.side,
        })
      : new MeshStandardMaterial(params);
  const teak = mat(pbr({ color: 0x8a6642, roughness: 0.72, metalness: 0.02 }));
  const teakDark = mat(pbr({ color: 0x4e3824, roughness: 0.78, metalness: 0.02 }));
  const graphite = mat(pbr({ color: 0x1b2225, roughness: 0.34, metalness: 0.42 }));
  const metal = mat(pbr({ color: 0xb9c0c2, roughness: 0.3, metalness: 0.82 }));
  const cork = mat(pbr({ color: 0xb48e61, roughness: 0.86 }));
  const redMat = mat(pbr({ color: 0xb8402e, roughness: 0.52 }));
  const whiteMat = mat(pbr({ color: 0xe9e5da, roughness: 0.6 }));
  const tealBox = mat(pbr({ color: 0x2a5c62, roughness: 0.62, metalness: 0.06 }));
  const bucketMat = mat(
    pbr({
      color: 0x3a7084,
      roughness: 0.58,
      metalness: 0.08,
      side: DoubleSide,
    }),
  );
  const netMat = mat(
    pbr({
      color: 0x274d3d,
      roughness: 0.9,
      transparent: true,
      opacity: 0.72,
      side: DoubleSide,
    }),
  );
  const hitMeshes: Mesh[] = [];

  function box(
    parent: Object3D,
    material: Material,
    size: [number, number, number],
    position: [number, number, number],
    rotation: [number, number, number] = [0, 0, 0],
    fishingHit = false,
  ): Mesh {
    const mesh = new Mesh(track(new BoxGeometry(size[0], size[1], size[2])), material);
    mesh.position.set(position[0], position[1], position[2]);
    mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.castShadow = !options.software;
    mesh.receiveShadow = false;
    parent.add(mesh);
    if (fishingHit) {
      mesh.userData.fishingGear = true;
      hitMeshes.push(mesh);
    }
    return mesh;
  }

  function cylinder(
    parent: Object3D,
    material: Material,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    position: [number, number, number],
    rotation: [number, number, number] = [0, 0, 0],
    segments = 10,
    fishingHit = false,
    openEnded = false,
  ): Mesh {
    const mesh = new Mesh(
      track(new CylinderGeometry(radiusTop, radiusBottom, height, segments, 1, openEnded)),
      material,
    );
    mesh.position.set(position[0], position[1], position[2]);
    mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.castShadow = !options.software;
    parent.add(mesh);
    if (fishingHit) {
      mesh.userData.fishingGear = true;
      hitMeshes.push(mesh);
    }
    return mesh;
  }

  function buildRod(hit = true): { group: Group; tip: Object3D } {
    const rod = new Group();
    cylinder(rod, cork, 0.011, 0.014, 0.26, [0, 0.13, 0], [0, 0, 0], 10, hit);
    cylinder(rod, metal, 0.008, 0.009, 0.06, [0, 0.29, 0], [0, 0, 0], 8, hit);
    cylinder(rod, graphite, 0.0032, 0.0072, 1.42, [0, 1.02, 0], [0, 0, 0], 8, hit);
    // spinning reel
    cylinder(rod, metal, 0.03, 0.03, 0.024, [0.032, 0.36, 0.01], [0, 0, Math.PI / 2], 12, hit);
    cylinder(rod, graphite, 0.007, 0.007, 0.05, [0.016, 0.34, 0.008], [0, 0, Math.PI / 2], 6, hit);
    // line guides
    for (const y of [0.7, 1.08, 1.4]) {
      const guide = new Mesh(
        track(new TorusGeometry(0.009 - (y - 0.7) * 0.003, 0.0016, 4, 8)),
        metal,
      );
      guide.position.set(0.012, y, 0);
      guide.rotation.y = Math.PI / 2;
      if (hit) {
        guide.userData.fishingGear = true;
        hitMeshes.push(guide);
      }
      rod.add(guide);
    }
    const tip = new Object3D();
    tip.position.set(0, 1.78, 0);
    rod.add(tip);
    return { group: rod, tip };
  }

  // ---- Static rack + two leaning rods -------------------------------------
  const staticGear = new Group();
  root.add(staticGear);
  const rack = new Group();
  rack.position.set(...GEAR.rack);
  staticGear.add(rack);
  box(rack, teakDark, [0.78, 0.055, 0.26], [0, 0.028, 0], [0, 0, 0], true);
  box(rack, teak, [0.055, 0.36, 0.06], [-0.34, 0.2, -0.05], [0, 0, 0], true);
  box(rack, teak, [0.055, 0.36, 0.06], [0.34, 0.2, -0.05], [0, 0, 0], true);
  box(rack, teak, [0.74, 0.05, 0.065], [0, 0.38, -0.05], [0, 0, 0], true);
  for (const x of [-0.18, 0.08]) {
    const staticRod = buildRod().group;
    staticRod.position.set(x, 0.05, 0.01);
    staticRod.rotation.set(0.26, x * 0.6, x > 0 ? -0.1 : 0.08);
    staticRod.scale.setScalar(0.95);
    rack.add(staticRod);
  }

  // ---- Tackle box, bucket, landing net ------------------------------------
  const tackle = new Group();
  tackle.position.set(...GEAR.tackle);
  staticGear.add(tackle);
  box(tackle, tealBox, [0.34, 0.18, 0.21], [0, 0.09, 0], [0, 0.22, 0], true);
  box(tackle, teakDark, [0.36, 0.032, 0.23], [0, 0.196, 0], [0, 0.22, 0], true);
  const handle = new Mesh(track(new TorusGeometry(0.085, 0.009, 5, 12, Math.PI)), metal);
  handle.position.set(0, 0.212, 0);
  handle.rotation.set(0, 0.22, 0);
  tackle.add(handle);

  const bucket = new Group();
  bucket.position.set(...GEAR.bucket);
  staticGear.add(bucket);
  const bucketBody = cylinder(
    bucket,
    bucketMat,
    0.14,
    0.108,
    0.3,
    [0, 0.15, 0],
    [0, 0, 0],
    18,
    true,
    true,
  );
  void bucketBody;
  const bucketBottom = new Mesh(track(new CylinderGeometry(0.108, 0.108, 0.012, 16)), bucketMat);
  bucketBottom.position.y = 0.008;
  bucket.add(bucketBottom);
  const rim = new Mesh(track(new TorusGeometry(0.14, 0.008, 6, 18)), metal);
  rim.position.y = 0.3;
  rim.rotation.x = Math.PI / 2;
  bucket.add(rim);
  hitMeshes.push(rim);

  const net = new Group();
  net.position.set(...GEAR.net);
  staticGear.add(net);
  cylinder(net, teak, 0.014, 0.016, 1.15, [0, 0.58, 0], [0.36, 0, 0.16], 8, true);
  const hoop = new Mesh(track(new TorusGeometry(0.16, 0.008, 6, 20)), metal);
  hoop.position.set(0.09, 1.06, 0.24);
  hoop.rotation.set(0.36, 0.5, 0.16);
  net.add(hoop);
  const bag = new Mesh(track(new ConeGeometry(0.155, 0.3, 14, 1, true)), netMat);
  bag.position.set(0.09, 0.9, 0.24);
  bag.rotation.set(0.36, 0.5, 0.16);
  net.add(bag);

  // Merge static props into one mesh per material (keeps software rendering and low-end
  // GPUs fast without losing any visible gear detail).
  staticGear.updateMatrixWorld(true);
  const byMaterial = new Map<Material, BufferGeometry[]>();
  staticGear.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone().toNonIndexed();
    geometry.applyMatrix4(mesh.matrixWorld);
    const material = mesh.material as Material;
    const list = byMaterial.get(material) ?? [];
    list.push(geometry);
    byMaterial.set(material, list);
  });
  staticGear.clear();
  hitMeshes.length = 0;
  for (const [material, geometries] of byMaterial) {
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new Mesh(track(merged), material);
    mesh.castShadow = !options.software;
    mesh.userData.fishingGear = true;
    staticGear.add(mesh);
    hitMeshes.push(mesh);
  }

  // ---- Active rod / line / bobber / ripples / fish -------------------------
  const activeRig = new Group();
  activeRig.position.set(FISHING_SITE.x, 0.98, FISHING_SITE.z);
  root.add(activeRig);
  const active = buildRod(false);
  active.group.rotation.set(0, Math.PI, 0);
  activeRig.add(active.group);
  activeRig.visible = false;

  const lineMaterial = mat(
    new LineBasicMaterial({ color: 0xf4f0e4, transparent: true, opacity: 0.78 }),
  );
  const linePoints = 28;
  const lineGeometry = track(new BufferGeometry());
  lineGeometry.setAttribute(
    "position",
    new Float32BufferAttribute(new Float32Array(linePoints * 3), 3),
  );
  const fishingLine = new Line(lineGeometry, lineMaterial);
  fishingLine.frustumCulled = false;
  fishingLine.visible = false;
  root.add(fishingLine);

  const bobber = new Group();
  const bobberBody = new Mesh(track(new SphereGeometry(0.026, 12, 10)), whiteMat);
  bobberBody.scale.y = 0.8;
  bobber.add(bobberBody);
  const bobberCap = new Mesh(track(new SphereGeometry(0.018, 10, 8)), redMat);
  bobberCap.position.y = 0.015;
  bobber.add(bobberCap);
  cylinder(bobber, redMat, 0.003, 0.003, 0.075, [0, 0.045, 0], [0, 0, 0], 5);
  bobber.visible = false;
  root.add(bobber);

  const rippleMaterial = mat(
    new MeshBasicMaterial({
      color: 0xf4fbfb,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  const rippleMaterial2 = mat(
    new MeshBasicMaterial({
      color: 0xf4fbfb,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  const rippleGeometry = track(new RingGeometry(0.06, 0.09, 28));
  const ripple1 = new Mesh(rippleGeometry, rippleMaterial);
  const ripple2 = new Mesh(rippleGeometry, rippleMaterial2);
  for (const ripple of [ripple1, ripple2]) {
    ripple.rotation.x = -Math.PI / 2;
    ripple.position.y = WATER_Y + 0.004;
    ripple.visible = false;
    root.add(ripple);
  }

  const fish = new Group();
  const fishBody = new Mesh(track(new SphereGeometry(0.115, 14, 10)), metal);
  fishBody.scale.set(1.65, 0.52, 0.42);
  fish.add(fishBody);
  const fishTail = new Mesh(track(new ConeGeometry(0.06, 0.13, 4)), graphite);
  fishTail.position.x = -0.21;
  fishTail.rotation.z = -Math.PI / 2;
  fish.add(fishTail);
  const fishEye = new Mesh(track(new SphereGeometry(0.012, 6, 6)), graphite);
  fishEye.position.set(0.135, 0.02, 0.04);
  fish.add(fishEye);
  fish.visible = false;
  root.add(fish);

  options.addShadow?.(GEAR.rack[0], GEAR.rack[2], 1.1, 0.75, 0.32);
  options.addShadow?.(GEAR.tackle[0], GEAR.tackle[2], 0.55, 0.45, 0.25);
  options.addShadow?.(GEAR.bucket[0], GEAR.bucket[2], 0.42, 0.42, 0.22);

  const tipWorld = new Vector3();
  const bobberPosition = new Vector3();
  const lineStart = new Vector3();
  const lineEnd = new Vector3();

  const updateLine = (start: Vector3, end: Vector3, sag: number): void => {
    const position = lineGeometry.getAttribute("position") as {
      setXYZ: (index: number, x: number, y: number, z: number) => void;
      needsUpdate: boolean;
    };
    for (let index = 0; index < linePoints; index += 1) {
      const t = index / (linePoints - 1);
      const x = start.x + (end.x - start.x) * t;
      const z = start.z + (end.z - start.z) * t;
      const baseY = start.y + (end.y - start.y) * t;
      const y = baseY - Math.sin(Math.PI * t) * sag;
      position.setXYZ(index, x, y, z);
    }
    position.needsUpdate = true;
    lineGeometry.computeBoundingSphere();
  };

  const updateRipple = (
    mesh: Mesh,
    material: MeshBasicMaterial,
    x: number,
    z: number,
    phase: number,
    intensity: number,
  ): void => {
    const cycle = (phase * 0.62 + 0.12) % 1;
    mesh.visible = intensity > 0.02;
    mesh.position.x = x;
    mesh.position.z = z;
    const scale = 0.7 + cycle * 3.6;
    mesh.scale.setScalar(scale);
    material.opacity = (1 - cycle) * 0.38 * intensity;
  };

  return {
    root,
    pose: FISHING_POSE,
    hitMeshes,
    update(dt: number, time: number, state: FishingSimState) {
      void dt;
      const phase = state.phase;
      const activeNow = phase !== "idle";
      activeRig.visible = activeNow;
      fishingLine.visible = activeNow;
      bobber.visible = activeNow;
      fish.visible = false;
      if (!activeNow) {
        ripple1.visible = false;
        ripple2.visible = false;
        return;
      }
      let rodLift = 0;
      let rodBend = 0;
      let sag = 0.35;
      let rippleIntensity = 0.55;
      bobberPosition.copy(BOBBER_TARGET);
      let fishVisible = false;
      if (phase === "casting") {
        const t = smooth01(state.elapsed / CAST_DURATION);
        rodLift = -0.42 * (1 - t);
        bobberPosition.lerpVectors(FISHING_POSE.target, BOBBER_TARGET, t);
        bobberPosition.set(
          FISHING_POSE.target.x + (BOBBER_TARGET.x - FISHING_POSE.target.x) * t,
          WATER_Y + 0.01 + Math.sin(Math.PI * t) * 1.35,
          FISHING_POSE.target.z + (BOBBER_TARGET.z - FISHING_POSE.target.z) * t,
        );
        sag = 0.04;
        rippleIntensity = 0;
      } else if (phase === "waiting") {
        bobberPosition.set(
          BOBBER_TARGET.x + Math.sin(time * 0.85) * 0.045,
          BOBBER_TARGET.y + Math.sin(time * 2.1) * 0.008,
          BOBBER_TARGET.z,
        );
        rippleIntensity = 0.45;
      } else if (phase === "bite") {
        bobberPosition.set(
          BOBBER_TARGET.x + Math.sin(time * 19) * 0.018,
          BOBBER_TARGET.y - 0.075 + Math.sin(time * 15) * 0.02,
          BOBBER_TARGET.z,
        );
        rodBend = -0.06 - Math.abs(Math.sin(time * 11)) * 0.03;
        rippleIntensity = 0.9;
      } else if (phase === "reeling") {
        const t = smooth01(state.elapsed / REEL_DURATION);
        bobberPosition.set(
          BOBBER_TARGET.x + (FISHING_POSE.position.x - BOBBER_TARGET.x) * (t * 0.78),
          BOBBER_TARGET.y + Math.sin(Math.PI * t) * 0.22,
          BOBBER_TARGET.z + (FISHING_POSE.position.z + 1.7 - BOBBER_TARGET.z) * t,
        );
        rodBend = -0.14 - t * 0.12;
        sag = 0.1 + t * 0.25;
        rippleIntensity = 0.8;
      } else if (phase === "caught") {
        const t = state.elapsed / CAUGHT_DURATION;
        const arc = smooth01(t / 0.62);
        fishVisible = t < 0.75;
        const fishX = BOBBER_TARGET.x;
        const fishZ = BOBBER_TARGET.z + (FISHING_SITE.z + 1.7 - BOBBER_TARGET.z) * arc;
        const fishY = WATER_Y + 0.05 + Math.sin(Math.PI * Math.min(1, t / 0.75)) * 1.25;
        fish.position.set(fishX, fishY, fishZ);
        fish.rotation.set(0.3, t * 6, Math.sin(Math.PI * t) * -1.1 + 0.5);
        fish.visible = fishVisible;
        bobberPosition.set(BOBBER_TARGET.x, WATER_Y + 0.01, BOBBER_TARGET.z);
        rodBend = -0.2 + arc * 0.12;
        rippleIntensity = t < 0.5 ? 1 : 0;
      } else if (phase === "escaped") {
        bobberPosition.set(
          BOBBER_TARGET.x + Math.sin(time * 6) * 0.04,
          BOBBER_TARGET.y,
          BOBBER_TARGET.z,
        );
        rippleIntensity = 1;
      }

      activeRig.rotation.x = 0.95 + rodLift + rodBend;
      activeRig.updateMatrixWorld(true);
      active.tip.getWorldPosition(tipWorld);
      if (fishVisible) {
        const fishPoint = fish.position;
        lineEnd.copy(fishPoint);
        fishingLine.visible = true;
      } else {
        lineEnd.copy(bobberPosition);
      }
      updateLine(tipWorld, lineEnd, phase === "waiting" ? 0.42 : sag);
      bobber.position.copy(bobberPosition);
      bobber.rotation.z = Math.sin(time * 2.4) * 0.08;
      updateRipple(
        ripple1,
        rippleMaterial,
        bobberPosition.x,
        bobberPosition.z,
        time,
        rippleIntensity,
      );
      updateRipple(
        ripple2,
        rippleMaterial2,
        bobberPosition.x,
        bobberPosition.z,
        time + 0.45,
        rippleIntensity,
      );
      lineStart.copy(tipWorld);
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      root.removeFromParent();
    },
  };
}
