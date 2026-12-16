/** 檐下风铃场景（2026-12-16）：真实 CC0 Mint 风铃模型 + 物理驱动摆动与合成音。 */
import {
  Box3,
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { WindChimeAudio } from "./wind-chime-audio";
import { WindChimeSim, type WindChimeSimState } from "./wind-chime-physics";

const TUBE_SPECS = [
  { length: 0.46, angle: 0.0 },
  { length: 0.41, angle: 0.9 },
  { length: 0.36, angle: 1.8 },
  { length: 0.32, angle: 2.7 },
  { length: 0.28, angle: 3.6 },
  { length: 0.25, angle: 4.5 },
  { length: 0.22, angle: 5.4 },
];
const RING_RADIUS = 0.072;
const PIVOT_DROP = 0.03;
const CLAPPER_ARM_LENGTH = 0.24;

export interface WindChimeRig {
  readonly root: Group;
  readonly audio: WindChimeAudio;
  readonly sim: WindChimeSim;
  readonly audioEnabled: boolean;
  readonly hits: number;
  readonly hitMeshes: Mesh[];
  update(dt: number): void;
  nudge(strength?: number): void;
  unlockAudio(): void;
  toggleAudio(): boolean;
  dispose(): void;
}

export function createWindChimeRig(
  options: { software?: boolean; models?: { windChime?: Group } } = {},
): WindChimeRig {
  const root = new Group();
  root.name = "wind-chimes";
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const hitMeshes: Mesh[] = [];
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
      ? new MeshLambertMaterial({ color: params.color })
      : new MeshStandardMaterial(params);

  const lengths = TUBE_SPECS.map((spec) => spec.length);
  const sim = new WindChimeSim({ tubes: TUBE_SPECS, ringRadius: RING_RADIUS });
  const audio = new WindChimeAudio(lengths);
  let hits = 0;
  let clapperArm: Group | null = null;
  let swayVisual: Group | null = null;
  let clock = 0;

  const sourceModel = options.models?.windChime;
  if (sourceModel) {
    const model = sourceModel.clone(true);
    model.updateMatrixWorld(true);
    const sourceBox = new Box3().setFromObject(model);
    const sourceSize = sourceBox.getSize(new Vector3());
    const sourceCenter = sourceBox.getCenter(new Vector3());
    const targetHeight = 0.88;
    const fit = targetHeight / Math.max(sourceSize.y, 0.001);
    swayVisual = new Group();
    const wrapper = new Group();
    wrapper.add(model);
    wrapper.scale.setScalar(fit);
    wrapper.position.set(
      -sourceCenter.x * fit,
      -sourceBox.max.y * fit - 0.012,
      -sourceCenter.z * fit,
    );
    swayVisual.add(wrapper);
    root.add(swayVisual);
    model.traverse((object) => {
      if (!(object as { isMesh?: boolean }).isMesh) return;
      const mesh = object as Mesh;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      hitMeshes.push(mesh);
    });
  } else {
    // Procedural fallback (kept for previews/unit harnesses without GLB assets).
    const woodMat = mat(pbr({ color: 0x7b5333, roughness: 0.72, metalness: 0.04 }));
    const cordMat = mat(new MeshBasicMaterial({ color: 0xe4d8c4 }));
    const brassMat = mat(
      pbr({
        color: 0xc7a15a,
        roughness: 0.27,
        metalness: 0.86,
        envMapIntensity: 1.35,
      }),
    );
    const brassDarkMat = mat(
      pbr({
        color: 0xa98748,
        roughness: 0.34,
        metalness: 0.8,
        envMapIntensity: 1.15,
      }),
    );

    const topDisc = new Mesh(track(new CylinderGeometry(0.098, 0.105, 0.026, 18)), woodMat);
    topDisc.position.y = -0.013;
    topDisc.castShadow = !options.software;
    root.add(topDisc);
    hitMeshes.push(topDisc);

    const ring = new Mesh(
      track(new CylinderGeometry(0.075, 0.075, 0.02, 16, 1, true)),
      brassDarkMat,
    );
    ring.position.y = -0.012;
    root.add(ring);

    const brassGeoms: BufferGeometry[] = [];
    const brassDarkGeoms: BufferGeometry[] = [];
    const stringGeoms: BufferGeometry[] = [];
    for (let index = 0; index < TUBE_SPECS.length; index += 1) {
      const spec = TUBE_SPECS[index]!;
      const x = Math.cos(spec.angle) * RING_RADIUS;
      const z = Math.sin(spec.angle) * RING_RADIUS;
      const stringGeo = new CylinderGeometry(0.0012, 0.0012, 0.045, 4).toNonIndexed();
      stringGeo.translate(x, -0.048, z);
      stringGeoms.push(stringGeo);
      const tubeGeo = new CylinderGeometry(0.0075, 0.0095, spec.length, 10).toNonIndexed();
      tubeGeo.translate(x, -0.045 - spec.length / 2, z);
      (index % 2 === 0 ? brassGeoms : brassDarkGeoms).push(tubeGeo);
    }
    const mergedStrings = mergeGeometries(stringGeoms, false);
    for (const geometry of stringGeoms) geometry.dispose();
    if (mergedStrings) {
      mergedStrings.computeBoundingSphere();
      root.add(new Mesh(track(mergedStrings), cordMat));
    }
    for (const [material, geoms] of [
      [brassMat, brassGeoms],
      [brassDarkMat, brassDarkGeoms],
    ] as const) {
      const merged = mergeGeometries(geoms, false);
      for (const geometry of geoms) geometry.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new Mesh(track(merged), material);
      root.add(mesh);
      hitMeshes.push(mesh);
    }

    // Central clapper arm: string + striker disc + wooden wind sail.
    clapperArm = new Group();
    clapperArm.position.y = -PIVOT_DROP;
    root.add(clapperArm);
    const clapperCord = new Mesh(
      track(new CylinderGeometry(0.0015, 0.0015, CLAPPER_ARM_LENGTH, 4)),
      cordMat,
    );
    clapperCord.position.y = -CLAPPER_ARM_LENGTH / 2;
    clapperArm.add(clapperCord);
    const strikerGeo = new SphereGeometry(0.017, 12, 10)
      .toNonIndexed()
      .translate(0, -CLAPPER_ARM_LENGTH + 0.02, 0);
    const strikerDiscGeo = new CylinderGeometry(0.021, 0.023, 0.016, 14)
      .toNonIndexed()
      .translate(0, -CLAPPER_ARM_LENGTH + 0.02, 0);
    const sailGeo = new BoxGeometry(0.075, 0.105, 0.003)
      .toNonIndexed()
      .translate(0, -CLAPPER_ARM_LENGTH - 0.095, 0);
    const mergedClapper = mergeGeometries([strikerGeo, strikerDiscGeo, sailGeo], false);
    strikerGeo.dispose();
    strikerDiscGeo.dispose();
    sailGeo.dispose();
    if (mergedClapper) {
      mergedClapper.computeBoundingSphere();
      const clapperMesh = new Mesh(track(mergedClapper), woodMat);
      clapperArm.add(clapperMesh);
      hitMeshes.push(clapperMesh);
    }
  }

  const rig: WindChimeRig = {
    root,
    audio,
    sim,
    get audioEnabled() {
      return audio.enabled;
    },
    get hits() {
      return hits;
    },
    hitMeshes,
    update(dt: number) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      clock += dt;
      const events = sim.step(dt);
      const state: WindChimeSimState = sim.state;
      for (const event of events) {
        hits += 1;
        const angle = state.tubes[event.tubeIndex]?.angle ?? 0;
        audio.trigger(event.tubeIndex, event.velocity, Math.sin(angle) * 0.65);
      }
      const length = CLAPPER_ARM_LENGTH;
      const x = Math.max(-length * 0.9, Math.min(length * 0.9, state.clapper.x));
      const z = Math.max(-length * 0.9, Math.min(length * 0.9, state.clapper.z));
      if (clapperArm) {
        clapperArm.rotation.z = Math.atan2(x, length);
        clapperArm.rotation.x = -Math.atan2(z, length);
      }
      if (swayVisual) {
        swayVisual.rotation.z = Math.sin(clock * 1.15) * 0.012 + x * 0.24;
        swayVisual.rotation.x = Math.cos(clock * 0.83) * 0.01 - z * 0.18;
      }
    },
    nudge(strength = 1) {
      const angle = Math.random() * Math.PI * 2;
      sim.nudge(Math.cos(angle) * 0.85 * strength, Math.sin(angle) * 0.85 * strength);
    },
    unlockAudio() {
      audio.unlock();
    },
    toggleAudio() {
      audio.setEnabled(!audio.enabled);
      return audio.enabled;
    },
    dispose() {
      audio.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      root.removeFromParent();
    },
  };
  return rig;
}
