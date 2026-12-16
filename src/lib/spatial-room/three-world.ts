import {
  ACESFilmicToneMapping,
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  LinearFilter,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  VSMShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { WebGPURenderer } from "three/webgpu";

import type { Aabb } from "./camera-collision";
import type { FishingSimState } from "./fishing";
import type { RoomAssets } from "./three-assets";
import { createWindChimeRig, type WindChimeRig } from "./three-chimes";
import { createFishingScene, type FishingScene } from "./three-fishing";
import { createWildlifeScene, type WildlifeScene } from "./three-wildlife";

/**
 * 海景露台建筑与真实家具布局（Three.js 重做版）。
 *
 * 坐标约定：+X 向右，+Y 向上，+Z 面海；相机默认站在露台后部朝向海面。
 * 所有尺寸为米。场景不再使用任何旧 Pixi 程序化岛屿/海面/棕榈叶。
 */

export const DECK = {
  minX: -5.55,
  maxX: 5.55,
  minZ: -4.75,
  maxZ: 5.35,
  y: 0,
  centerZ: 0.3,
  width: 11.1,
  depth: 10.1,
} as const;

export const SHELF_SCALE = 1.05;
export const SHELF_CELLS = 9;

export interface ShelfCell {
  position: Vector3;
  /** Spine / cover should face +X (towards the room). */
  yaw: number;
  /** Front surface x coordinate of the shelf unit (for placing book spines). */
  frontX: number;
}

export interface ReadingAnchor {
  eye: Vector3;
  bookCenter: Vector3;
  pageWidth: number;
  pageHeight: number;
  /** Offset above the eye used to tilt the page normal up/back towards the reader. */
  lookUp: number;
}

export interface ThreeWorld {
  root: Group;
  skyDome: Mesh;
  ocean: Mesh;
  sun: DirectionalLight;
  shelfCells: ShelfCell[];
  reading: ReadingAnchor;
  laptop: {
    base: Group;
    screen: Mesh;
    screenWidth: number;
    screenHeight: number;
    center: Vector3;
    hitMeshes: Mesh[];
  };
  computerPose: {
    position: Vector3;
    target: Vector3;
  };
  fishingPose: {
    position: Vector3;
    target: Vector3;
  };
  fishing: FishingScene;
  wildlife: WildlifeScene;
  chime: WindChimeRig;
  colliders: Aabb[];
  bounds: Aabb;
  update(
    time: number,
    dt: number,
    camera: PerspectiveCamera,
    software: boolean,
    fishingState?: FishingSimState,
  ): void;
  dispose(): void;
}

interface Disposable {
  geometries: BufferGeometry[];
  materials: Material[];
  textures: Texture[];
}

function trackMaterial<T extends Material>(disposables: Disposable, material: T): T {
  disposables.materials.push(material);
  return material;
}

function trackGeometry<T extends BufferGeometry>(disposables: Disposable, geometry: T): T {
  disposables.geometries.push(geometry);
  return geometry;
}

function trackTexture<T extends Texture>(disposables: Disposable, texture: T): T {
  disposables.textures.push(texture);
  return texture;
}

function createContactShadowTexture(disposables: Disposable): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
    gradient.addColorStop(0, "rgba(10, 14, 12, 0.55)");
    gradient.addColorStop(0.45, "rgba(10, 14, 12, 0.32)");
    gradient.addColorStop(0.78, "rgba(10, 14, 12, 0.1)");
    gradient.addColorStop(1, "rgba(10, 14, 12, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  return trackTexture(disposables, texture);
}

function addContactShadow(
  parent: Object3D,
  disposables: Disposable,
  texture: Texture,
  x: number,
  z: number,
  width: number,
  depth: number,
  opacity = 0.6,
): void {
  const material = trackMaterial(
    disposables,
    new MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity,
      depthWrite: false,
      color: 0x111612,
    }),
  );
  const geometry = trackGeometry(disposables, new PlaneGeometry(width, depth));
  const mesh = new Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, DECK.y + 0.012, z);
  mesh.renderOrder = 1;
  mesh.userData.noShadow = true;
  parent.add(mesh);
}

function addBox(
  parent: Object3D,
  disposables: Disposable,
  material: Material,
  size: [number, number, number],
  position: [number, number, number],
  radius = 0.012,
  castShadow = true,
  receiveShadow = true,
): Mesh {
  const geometry = trackGeometry(
    disposables,
    new RoundedBoxGeometry(size[0], size[1], size[2], 3, radius),
  );
  // Timber members carry grain along their longest axis so roof beams and rafters
  // never show cross-grain stripes from an arbitrary box-UV orientation.
  const grainAxis =
    size[0] >= size[1] && size[0] >= size[2]
      ? "x"
      : size[1] >= size[0] && size[1] >= size[2]
        ? "y"
        : "z";
  applyMetricBoxUV(geometry, 0.48, grainAxis);
  const mesh = new Mesh(geometry, material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

function createCircularLogoCanvas(logo: Texture, size = 256): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const image = logo.image as CanvasImageSource & { width?: number; height?: number };
  const iw = image.width ?? size;
  const ih = image.height ?? size;
  const side = Math.min(iw, ih);
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(image, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, size, size);
  ctx.restore();
  ctx.strokeStyle = "rgba(250, 240, 219, 0.86)";
  ctx.lineWidth = Math.max(3, size * 0.018);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 5, 0, Math.PI * 2);
  ctx.stroke();
  return canvas;
}

function createLaptopWallpaper(logoCanvas: HTMLCanvasElement): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 500;
  const ctx = canvas.getContext("2d")!;
  const sky = ctx.createLinearGradient(0, 0, 0, 500);
  sky.addColorStop(0, "#0b2c3d");
  sky.addColorStop(0.46, "#1d5a6c");
  sky.addColorStop(0.5, "#e4b67e");
  sky.addColorStop(0.56, "#236478");
  sky.addColorStop(1, "#071e2b");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 800, 500);
  ctx.globalAlpha = 0.24;
  const glow = ctx.createRadialGradient(590, 210, 8, 590, 210, 190);
  glow.addColorStop(0, "#fff4d8");
  glow.addColorStop(1, "rgba(255,206,138,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(360, 0, 440, 440);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = "rgba(240, 228, 205, 0.22)";
  ctx.lineWidth = 2;
  for (let index = 0; index < 5; index += 1) {
    ctx.beginPath();
    const y = 345 + index * 22;
    ctx.moveTo(0, y);
    for (let x = 0; x <= 800; x += 40) {
      ctx.lineTo(x, y + Math.sin(x * 0.012 + index * 0.8) * 5);
    }
    ctx.stroke();
  }
  ctx.save();
  ctx.beginPath();
  ctx.arc(400, 210, 77, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(logoCanvas, 323, 133, 154, 154);
  ctx.restore();
  ctx.strokeStyle = "rgba(255, 241, 218, 0.8)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(400, 210, 78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(255, 244, 224, 0.92)";
  ctx.textAlign = "center";
  ctx.font = "500 20px 'PingFang SC', 'Helvetica Neue', sans-serif";
  ctx.fillText("G A U B E E   ·   海 景 书 房", 400, 318);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function createLaptopKeyboardTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 700;
  const ctx = canvas.getContext("2d")!;
  const metal = ctx.createLinearGradient(0, 0, 1024, 700);
  metal.addColorStop(0, "#aeb4b8");
  metal.addColorStop(0.5, "#c6cbd0");
  metal.addColorStop(1, "#9fa6aa");
  ctx.fillStyle = metal;
  ctx.fillRect(0, 0, 1024, 700);
  ctx.fillStyle = "#171b1d";
  ctx.beginPath();
  ctx.roundRect(64, 42, 896, 398, 22);
  ctx.fill();
  const columns = 14;
  const rows = 5;
  const keyGap = 8;
  const areaX = 84;
  const areaY = 60;
  const areaW = 856;
  const areaH = 360;
  const keyW = (areaW - (columns - 1) * keyGap) / columns;
  const keyH = (areaH - (rows - 1) * keyGap) / rows;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const isSpace = row === 4 && column >= 3 && column <= 10;
      if (isSpace && column > 3) continue;
      const width = isSpace ? keyW * 8 + keyGap * 7 : keyW;
      const x = areaX + column * (keyW + keyGap);
      const y = areaY + row * (keyH + keyGap);
      ctx.fillStyle = "#2a2d30";
      ctx.beginPath();
      ctx.roundRect(x, y, width, keyH, 8);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.09)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  ctx.fillStyle = "#9da3a8";
  ctx.beginPath();
  ctx.roundRect(300, 482, 424, 174, 16);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.2)";
  ctx.stroke();
  ctx.fillStyle = "rgba(30,35,38,0.35)";
  ctx.font = "500 16px 'Helvetica Neue', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("DESIGNED FOR THE SEA", 512, 675);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

/**
 * Box-projected metric UVs keep wood grain at the same physical scale on every beam,
 * with texture U (the grain direction in teak_veneer) aligned to the member's long axis.
 */
function applyMetricBoxUV(
  geometry: BufferGeometry,
  tilesPerMetre = 0.48,
  grainAxis: "x" | "y" | "z" = "x",
): void {
  const positions = geometry.getAttribute("position");
  const normals = geometry.getAttribute("normal");
  const uvs = geometry.getAttribute("uv");
  if (!positions || !normals || !uvs) return;
  for (let index = 0; index < positions.count; index += 1) {
    const x = positions.getX(index);
    const y = positions.getY(index);
    const z = positions.getZ(index);
    const nx = Math.abs(normals.getX(index));
    const ny = Math.abs(normals.getY(index));
    const nz = Math.abs(normals.getZ(index));
    let u: number;
    let v: number;
    if (nx >= ny && nx >= nz) {
      // YZ face
      if (grainAxis === "y") {
        u = y;
        v = z;
      } else {
        u = z;
        v = y;
      }
    } else if (ny >= nx && ny >= nz) {
      // XZ face
      if (grainAxis === "z") {
        u = z;
        v = x;
      } else {
        u = x;
        v = z;
      }
    } else {
      // XY face
      if (grainAxis === "y") {
        u = y;
        v = x;
      } else {
        u = x;
        v = y;
      }
    }
    uvs.setXY(index, u * tilesPerMetre, v * tilesPerMetre);
  }
  uvs.needsUpdate = true;
}

function createPbr(
  disposables: Disposable,
  maps: {
    map: Texture;
    normalMap: Texture;
    arm: Texture;
  },
  repeat: [number, number],
  options: { color?: number; roughness?: number; metalness?: number; normalScale?: number } = {},
): MeshStandardMaterial {
  const { map, normalMap, arm } = maps;
  for (const texture of [map, normalMap, arm]) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
    texture.needsUpdate = true;
  }
  const material = new MeshStandardMaterial({
    map,
    normalMap,
    roughnessMap: arm,
    metalnessMap: arm,
    roughness: options.roughness ?? 0.9,
    metalness: options.metalness ?? 0,
    color: options.color ?? 0xffffff,
    envMapIntensity: 0.9,
  });
  if (options.normalScale !== undefined) {
    material.normalScale.set(options.normalScale, options.normalScale);
  }
  return trackMaterial(disposables, material);
}

function setShadows(root: Object3D, cast = true, receive = true): void {
  root.traverse((object) => {
    if ("isMesh" in object && object.isMesh) {
      object.castShadow = cast;
      object.receiveShadow = receive;
    }
  });
}

function cloneModel(source: Group): Group {
  const clone = source.clone(true);
  return clone;
}

function addModel(
  parent: Object3D,
  source: Group,
  position: [number, number, number],
  options: {
    scale?: number | [number, number, number];
    rotationY?: number;
    rotationX?: number;
    rotationZ?: number;
    cast?: boolean;
    receive?: boolean;
  } = {},
): Group {
  const clone = cloneModel(source);
  clone.position.set(position[0], position[1], position[2]);
  const scale = options.scale ?? 1;
  if (Array.isArray(scale)) clone.scale.set(scale[0], scale[1], scale[2]);
  else clone.scale.setScalar(scale);
  clone.rotation.set(options.rotationX ?? 0, options.rotationY ?? 0, options.rotationZ ?? 0);
  setShadows(clone, options.cast ?? true, options.receive ?? true);
  parent.add(clone);
  return clone;
}

function createPlasterTextures(
  disposables: Disposable,
  renderer: WebGPURenderer,
): { map: Texture; roughness: Texture } {
  const size = 512;
  const colorCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = colorCanvas.height = size;
  roughCanvas.width = roughCanvas.height = size;
  const colorCtx = colorCanvas.getContext("2d");
  const roughCtx = roughCanvas.getContext("2d");
  if (colorCtx && roughCtx) {
    const colorImage = colorCtx.createImageData(size, size);
    const roughImage = roughCtx.createImageData(size, size);
    let seed = 0x9e3779b9;
    const nextRandom = (): number => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return ((seed >>> 0) % 10000) / 10000;
    };
    // Two scales of mottling: broad trowel clouds and fine lime-plaster grain.
    const coarseSize = 16;
    const coarseGrid = new Float32Array((coarseSize + 1) * (coarseSize + 1));
    for (let i = 0; i < coarseGrid.length; i += 1) coarseGrid[i] = nextRandom();
    const sampleCoarse = (u: number, v: number): number => {
      const x = u * coarseSize;
      const y = v * coarseSize;
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const tx = x - x0;
      const ty = y - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const i00 = y0 * (coarseSize + 1) + x0;
      const i10 = i00 + 1;
      const i01 = i00 + coarseSize + 1;
      const i11 = i01 + 1;
      const top = coarseGrid[i00]! * (1 - sx) + coarseGrid[i10]! * sx;
      const bottom = coarseGrid[i01]! * (1 - sx) + coarseGrid[i11]! * sx;
      return top * (1 - sy) + bottom * sy;
    };
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const index = y * size + x;
        const cloud = sampleCoarse(x / size, y / size);
        const grain = (nextRandom() - 0.5) * 10 + (nextRandom() - 0.5) * 6;
        const streak = Math.sin((y / size) * Math.PI * 9 + cloud * Math.PI * 2) * 3;
        const tone = (cloud - 0.5) * 14 + grain + streak;
        const i = index * 4;
        colorImage.data[i] = Math.max(0, Math.min(255, 238 + tone));
        colorImage.data[i + 1] = Math.max(0, Math.min(255, 229 + tone));
        colorImage.data[i + 2] = Math.max(0, Math.min(255, 212 + tone));
        colorImage.data[i + 3] = 255;
        const rough = Math.max(
          0,
          Math.min(255, 236 + (0.5 - cloud) * 30 + (nextRandom() - 0.5) * 18),
        );
        roughImage.data[i] = rough;
        roughImage.data[i + 1] = rough;
        roughImage.data[i + 2] = rough;
        roughImage.data[i + 3] = 255;
      }
    }
    colorCtx.putImageData(colorImage, 0, 0);
    roughCtx.putImageData(roughImage, 0, 0);
  }
  const anisotropy = Math.min(4, renderer.getMaxAnisotropy());
  const map = trackTexture(disposables, new CanvasTexture(colorCanvas));
  map.wrapS = map.wrapT = RepeatWrapping;
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = anisotropy;
  map.needsUpdate = true;
  const roughness = trackTexture(disposables, new CanvasTexture(roughCanvas));
  roughness.wrapS = roughness.wrapT = RepeatWrapping;
  roughness.colorSpace = SRGBColorSpace;
  roughness.anisotropy = anisotropy;
  roughness.needsUpdate = true;
  return { map, roughness };
}

export function createThreeWorld(
  renderer: WebGPURenderer,
  scene: Scene,
  assets: RoomAssets,
  options: { software?: boolean } = {},
): ThreeWorld {
  const software = options.software === true;
  const disposables: Disposable = { geometries: [], materials: [], textures: [] };
  const root = new Group();
  root.name = "hawaii-veranda";
  scene.add(root);

  scene.environment = assets.environment;
  scene.environmentIntensity = 0.95;
  scene.fog = new FogExp2(0xa9c6d6, 0.0012);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = VSMShadowMap;

  // ---- Sky panorama dome -------------------------------------------------
  const skyMaterial = trackMaterial(
    disposables,
    new MeshBasicMaterial({
      map: assets.background,
      side: BackSide,
      fog: false,
      depthWrite: false,
      toneMapped: true,
    }),
  );
  const skyGeometry = trackGeometry(disposables, new SphereGeometry(620, 64, 32));
  const skyDome = new Mesh(skyGeometry, skyMaterial);
  skyDome.rotation.y = -0.95;
  skyDome.renderOrder = -20;
  skyDome.frustumCulled = false;
  root.add(skyDome);

  // ---- Sun and soft shadows ---------------------------------------------
  const sunTarget = new Object3D();
  sunTarget.position.set(0, 0.4, 1.2);
  root.add(sunTarget);
  const sun = new DirectionalLight(0xfff0d8, 2.55);
  sun.position.set(-5.8, 10.5, 13.5);
  sun.target = sunTarget;
  sun.castShadow = true;
  const shadowSize = software ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.left = -7.6;
  sun.shadow.camera.right = 7.6;
  sun.shadow.camera.top = 7.6;
  sun.shadow.camera.bottom = -7.6;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 34;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 2;
  sun.shadow.blurSamples = software ? 4 : 6;
  root.add(sun);
  // Room geometry and sun are static: VSM passes update only when content/phase changes.
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  const fill = new HemisphereLight(0xcfe4ff, 0x5b4b3b, 0.18);
  root.add(fill);

  // ---- Ocean --------------------------------------------------------------
  // A lightweight PBR ocean shell: HDRI PMREM reflections + animated normal map.
  // Using one scene pass (instead of a planar mirror + screen-space AO stack) keeps
  // hardware GPUs at high frame rate while preserving believable sky reflection.
  assets.waterNormals.repeat.set(96, 96);
  assets.waterNormals.needsUpdate = true;
  const oceanMaterial = trackMaterial(
    disposables,
    new MeshStandardMaterial({
      color: 0x228896,
      roughness: 0.13,
      metalness: 0,
      normalMap: assets.waterNormals,
      envMapIntensity: 1.45,
      fog: true,
    }),
  );
  oceanMaterial.normalScale.set(0.56, 0.56);
  const ocean = new Mesh(trackGeometry(disposables, new PlaneGeometry(1600, 1600)), oceanMaterial);
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(0, -0.62, 0);
  ocean.receiveShadow = false;
  root.add(ocean);

  // ---- Materials ----------------------------------------------------------
  const deckMat = createPbr(
    disposables,
    { map: assets.deckDiff, normalMap: assets.deckNormal, arm: assets.deckArm },
    [5.6, 5.1],
    { roughness: 0.72, normalScale: 0.75, color: 0xf2e6d4 },
  );
  const teakMat = createPbr(
    disposables,
    { map: assets.teakDiff, normalMap: assets.teakNormal, arm: assets.teakArm },
    [1, 1],
    { roughness: 0.8, normalScale: 0.6, color: 0xead6b8 },
  );
  const teakDarkMat = createPbr(
    disposables,
    { map: assets.teakDiff, normalMap: assets.teakNormal, arm: assets.teakArm },
    [1, 1],
    { roughness: 0.88, normalScale: 0.6, color: 0x9a7855 },
  );
  const rugMaterial = createPbr(
    disposables,
    { map: assets.rugDiff, normalMap: assets.rugNormal, arm: assets.rugArm },
    [2.4, 1.7],
    { roughness: 0.98, normalScale: 0.8, color: 0xd9c4a3 },
  );
  const steelMat = trackMaterial(
    disposables,
    new MeshStandardMaterial({
      color: 0x1b2020,
      roughness: 0.36,
      metalness: 0.75,
      envMapIntensity: 1.2,
    }),
  );
  const aluminumMat = trackMaterial(
    disposables,
    new MeshStandardMaterial({
      color: 0xbcc1c5,
      roughness: 0.3,
      metalness: 0.82,
      envMapIntensity: 1.28,
    }),
  );
  const laptopBlackMat = trackMaterial(
    disposables,
    new MeshStandardMaterial({
      color: 0x050708,
      roughness: 0.26,
      metalness: 0.25,
    }),
  );

  // ---- Deck ---------------------------------------------------------------
  const contactShadow = createContactShadowTexture(disposables);
  addBox(
    root,
    disposables,
    teakDarkMat,
    [DECK.width, 0.24, DECK.depth],
    [0, -0.12, DECK.centerZ],
    0.025,
    false,
    true,
  );
  const deckPlane = new Mesh(
    trackGeometry(disposables, new PlaneGeometry(DECK.width, DECK.depth)),
    deckMat,
  );
  deckPlane.rotation.x = -Math.PI / 2;
  deckPlane.position.set(0, 0.004, DECK.centerZ);
  deckPlane.receiveShadow = true;
  root.add(deckPlane);
  // perimeter fascia keeps the deck edge reading as furniture rather than a floating plane
  addBox(
    root,
    disposables,
    teakDarkMat,
    [DECK.width + 0.08, 0.34, 0.14],
    [0, -0.17, DECK.maxZ + 0.02],
    0.02,
    false,
    true,
  );
  addBox(
    root,
    disposables,
    teakDarkMat,
    [0.14, 0.34, DECK.depth + 0.08],
    [DECK.minX - 0.02, -0.17, DECK.centerZ],
    0.02,
    false,
    true,
  );
  addBox(
    root,
    disposables,
    teakDarkMat,
    [0.14, 0.34, DECK.depth + 0.08],
    [DECK.maxX + 0.02, -0.17, DECK.centerZ],
    0.02,
    false,
    true,
  );

  const interiorWallFrontZ = 1.85;
  const interiorWallBackZ = -4.56;
  const interiorWallHeight = 3.14;
  const interiorWallX = 5.27;
  const plasterTextures = createPlasterTextures(disposables, renderer);
  const plasterMat = trackMaterial(
    disposables,
    new MeshStandardMaterial({
      map: plasterTextures.map,
      roughnessMap: plasterTextures.roughness,
      roughness: 0.96,
      metalness: 0,
      envMapIntensity: 0.45,
    }),
  );
  // ---- Semi-open Hawaiian room: plastered shell + open sea-facing front ----
  const wallDepth = interiorWallFrontZ - interiorWallBackZ;
  const wallMidZ = (interiorWallFrontZ + interiorWallBackZ) / 2;
  for (const side of [-1, 1]) {
    addBox(
      root,
      disposables,
      plasterMat,
      [0.16, interiorWallHeight, wallDepth],
      [side * interiorWallX, interiorWallHeight / 2, wallMidZ],
      0.022,
      true,
      true,
    );
    // teak baseboard & opening-edge jamb
    addBox(
      root,
      disposables,
      teakDarkMat,
      [0.055, 0.18, wallDepth],
      [side * (interiorWallX - 0.11), 0.09, wallMidZ],
      0.008,
      true,
      true,
    );
    addBox(
      root,
      disposables,
      teakMat,
      [0.21, interiorWallHeight, 0.16],
      [side * interiorWallX, interiorWallHeight / 2, interiorWallFrontZ],
      0.018,
      true,
      true,
    );
  }
  addBox(
    root,
    disposables,
    plasterMat,
    [interiorWallX * 2 + 0.16, interiorWallHeight, 0.16],
    [0, interiorWallHeight / 2, interiorWallBackZ],
    0.022,
    true,
    true,
  );
  addBox(
    root,
    disposables,
    teakDarkMat,
    [interiorWallX * 2 - 0.16, 0.18, 0.055],
    [0, 0.09, interiorWallBackZ + 0.1],
    0.008,
    true,
    true,
  );
  // warm interior bounce fill: proxy light for sun bouncing off the teak deck
  const interiorWarmA = new PointLight(0xffd3a1, 9, 10, 2);
  interiorWarmA.position.set(-1.6, 2.72, 0.2);
  interiorWarmA.castShadow = false;
  root.add(interiorWarmA);
  const interiorWarmB = new PointLight(0xffd9b0, 7, 9, 2);
  interiorWarmB.position.set(2.6, 2.65, 0.25);
  interiorWarmB.castShadow = false;
  root.add(interiorWarmB);

  // ---- Pavilion: dark steel frame + slatted teak roof --------------------
  const roofFrontZ = 2.05;
  const roofBackZ = -4.45;
  const postXs = [-5.18, 5.18];
  for (const x of postXs) {
    for (const z of [roofBackZ, roofFrontZ]) {
      addBox(root, disposables, steelMat, [0.13, 3.16, 0.13], [x, 1.58, z], 0.025, true, true);
      addContactShadow(root, disposables, contactShadow, x, z, 0.7, 0.7, 0.45);
    }
  }
  const roofMidZ = (roofBackZ + roofFrontZ) / 2;
  const roofSpanZ = roofFrontZ - roofBackZ;
  // perimeter beams
  for (const z of [roofBackZ, roofFrontZ]) {
    addBox(root, disposables, teakMat, [10.5, 0.22, 0.16], [0, 3.14, z], 0.025, true, true);
  }
  for (const x of postXs) {
    addBox(
      root,
      disposables,
      teakMat,
      [0.16, 0.22, roofSpanZ + 0.18],
      [x, 3.14, roofMidZ],
      0.025,
      true,
      true,
    );
  }
  // primary rafters along Z
  const rafterXs = [-5.18, -2.6, 0, 2.6, 5.18];
  for (const x of rafterXs) {
    addBox(
      root,
      disposables,
      teakMat,
      [0.12, 0.2, roofSpanZ + 0.16],
      [x, 3.29, roofMidZ],
      0.022,
      true,
      true,
    );
  }
  // louver slats across X, instanced for draw-call economy
  const slatDepth = 0.105;
  const slatStep = 0.295;
  const slatStart = roofBackZ + 0.28;
  const slatCount = Math.floor((roofSpanZ - 0.5) / slatStep) + 1;
  const slatGeometry = trackGeometry(
    disposables,
    new RoundedBoxGeometry(10.25, 0.07, slatDepth, 2, 0.008),
  );
  applyMetricBoxUV(slatGeometry, 0.48, "x");
  const slats = new InstancedMesh(slatGeometry, teakMat, slatCount);
  slats.castShadow = true;
  slats.receiveShadow = false;
  const dummy = new Object3D();
  for (let index = 0; index < slatCount; index += 1) {
    dummy.position.set(0, 3.47, slatStart + index * slatStep);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    slats.setMatrixAt(index, dummy.matrix);
  }
  slats.instanceMatrix.needsUpdate = true;
  root.add(slats);

  // teak slatted feature screen mounted on the plastered back wall
  const backWallZ = interiorWallBackZ + 0.15;
  for (let index = 0; index < 24; index += 1) {
    const x = -4.9 + index * 0.42;
    addBox(
      root,
      disposables,
      teakDarkMat,
      [0.07, 2.3, 0.055],
      [x, 1.15, backWallZ],
      0.008,
      true,
      true,
    );
  }
  // top/bottom rails for the slatted wall
  addBox(root, disposables, teakMat, [10.1, 0.1, 0.09], [0, 2.34, backWallZ], 0.015, true, true);
  addBox(root, disposables, teakMat, [10.1, 0.09, 0.09], [0, 0.09, backWallZ], 0.015, true, true);

  // ---- Jute rug under the reading lounge ---------------------------------
  const rug = new Mesh(trackGeometry(disposables, new PlaneGeometry(2.85, 2.05)), rugMaterial);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-2.08, 0.014, 1.28);
  rug.receiveShadow = true;
  root.add(rug);

  // ---- Reading lounge -----------------------------------------------------
  const readingEye = new Vector3(-2.12, 1.3, 0.4);
  const readingCenter = new Vector3(-2.12, 1.04, 1.58);
  addContactShadow(root, disposables, contactShadow, -2.1, 0.86, 1.7, 1.7, 0.55);
  addModel(root, assets.models.loungeChair, [-2.12, 0.005, 0.86], {
    scale: 1.04,
    // Model front faces +Z (towards the sea); turns 0 by default.
    rotationY: 0,
  });
  addContactShadow(root, disposables, contactShadow, -1.08, 0.84, 0.95, 0.95, 0.45);
  addModel(root, assets.models.sideTable, [-1.05, 0.004, 0.84], {
    scale: 1.12,
    rotationY: Math.PI / 2,
  });
  // A small book stack on the side table (static decor; real archive books live on the shelves)
  addBox(root, disposables, teakMat, [0.18, 0.032, 0.25], [-1.05, 0.63, 0.84], 0.008, true, true);
  addBox(
    root,
    disposables,
    trackMaterial(disposables, new MeshStandardMaterial({ color: 0x8b3a2e, roughness: 0.7 })),
    [0.16, 0.028, 0.23],
    [-1.03, 0.66, 0.82],
    0.006,
    true,
    true,
  );

  // ---- Library shelves (two real wooden cubby units) ---------------------
  const shelfScale = SHELF_SCALE;
  const shelfUnitCenters = [
    { x: -4.64, z: -0.62 },
    { x: -4.64, z: 0.71 },
  ];
  const shelfCells: ShelfCell[] = [];
  const cellColumns = [-0.36, 0, 0.36];
  const cellRows = [1.365, 0.975, 0.585]; // top → bottom, excluding the three drawer cells
  for (const unit of shelfUnitCenters) {
    addModel(root, assets.models.shelves, [unit.x, 0.002, unit.z], {
      scale: shelfScale,
      rotationY: 0,
    });
    addContactShadow(root, disposables, contactShadow, unit.x + 0.1, unit.z, 1.9, 1.55, 0.42);
    const frontX = unit.x + 0.19 * shelfScale;
    for (const rowY of cellRows) {
      for (const columnZ of cellColumns) {
        shelfCells.push({
          position: new Vector3(frontX, rowY * shelfScale, unit.z + columnZ * shelfScale),
          yaw: 0,
          frontX,
        });
      }
    }
  }

  // ---- Desk + laptop + desk chair ----------------------------------------
  const deskX = 2.72;
  const deskZ = 1.28;
  const deskTopY = 0.76;
  const deskTop = addBox(
    root,
    disposables,
    teakMat,
    [1.72, 0.06, 0.74],
    [deskX, deskTopY, deskZ],
    0.018,
    true,
    true,
  );
  // side panels / legs
  for (const side of [-1, 1]) {
    addBox(
      root,
      disposables,
      teakDarkMat,
      [0.055, 0.72, 0.62],
      [deskX + side * 0.76, 0.36, deskZ],
      0.012,
      true,
      true,
    );
  }
  addBox(
    root,
    disposables,
    teakDarkMat,
    [1.24, 0.2, 0.045],
    [deskX, 0.63, deskZ + 0.2],
    0.008,
    true,
    true,
  );
  addContactShadow(root, disposables, contactShadow, deskX, deskZ, 2.1, 1.15, 0.42);
  addModel(root, assets.models.armChair, [deskX, 0.005, 0.36], {
    scale: 1.02,
    rotationY: 0,
  });
  addContactShadow(root, disposables, contactShadow, deskX, 0.36, 1.35, 1.25, 0.45);

  // Laptop: anodized unibody laptop with circular site logo (no third-party mark)
  const laptopBase = new Group();
  laptopBase.position.set(deskX, deskTopY + 0.05, deskZ + 0.02);
  root.add(laptopBase);
  addBox(
    laptopBase,
    disposables,
    aluminumMat,
    [0.42, 0.014, 0.285],
    [0, 0.007, 0],
    0.006,
    true,
    true,
  );
  const keyboardTexture = trackTexture(disposables, createLaptopKeyboardTexture());
  keyboardTexture.anisotropy = Math.min(8, renderer.getMaxAnisotropy());
  const keyboardMaterial = trackMaterial(
    disposables,
    new MeshStandardMaterial({
      map: keyboardTexture,
      roughness: 0.48,
      metalness: 0.38,
      envMapIntensity: 1.0,
    }),
  );
  const keyboardGeometry = new PlaneGeometry(0.404, 0.27);
  keyboardGeometry.rotateZ(Math.PI);
  keyboardGeometry.rotateX(-Math.PI / 2);
  const keyboardMesh = new Mesh(trackGeometry(disposables, keyboardGeometry), keyboardMaterial);
  keyboardMesh.position.set(0, 0.0147, 0);
  keyboardMesh.receiveShadow = true;
  laptopBase.add(keyboardMesh);

  const logoCanvas = createCircularLogoCanvas(assets.brandLogo, 256);
  const wallpaperTexture = trackTexture(disposables, createLaptopWallpaper(logoCanvas));
  wallpaperTexture.anisotropy = Math.min(8, renderer.getMaxAnisotropy());
  const lidLogoTexture = trackTexture(disposables, new CanvasTexture(logoCanvas));
  lidLogoTexture.colorSpace = SRGBColorSpace;
  lidLogoTexture.minFilter = LinearFilter;
  lidLogoTexture.magFilter = LinearFilter;
  lidLogoTexture.generateMipmaps = false;

  // lid group hinged at back (+Z) of base
  const lid = new Group();
  lid.position.set(0, 0.015, 0.1425);
  lid.rotation.x = 0.22;
  laptopBase.add(lid);
  addBox(lid, disposables, aluminumMat, [0.42, 0.282, 0.0085], [0, 0.141, 0], 0.006, true, true);
  const bezel = new Mesh(
    trackGeometry(disposables, new PlaneGeometry(0.39, 0.252)),
    laptopBlackMat,
  );
  bezel.rotation.y = Math.PI;
  bezel.position.set(0, 0.143, -0.00445);
  lid.add(bezel);
  const screenMaterial = trackMaterial(
    disposables,
    new MeshBasicMaterial({
      map: wallpaperTexture,
      toneMapped: false,
      side: DoubleSide,
    }),
  );
  const screenMesh = new Mesh(
    trackGeometry(disposables, new PlaneGeometry(0.36, 0.225)),
    screenMaterial,
  );
  // Plane's visible side faces -Z (the reader) inside the lid group
  screenMesh.rotation.y = Math.PI;
  screenMesh.position.set(0, 0.144, -0.00485);
  lid.add(screenMesh);
  // circular brand mark on the lid backside (visible when walking behind the desk)
  const lidLogo = new Mesh(
    trackGeometry(disposables, new PlaneGeometry(0.09, 0.09)),
    trackMaterial(
      disposables,
      new MeshBasicMaterial({
        map: lidLogoTexture,
        transparent: true,
        alphaTest: 0.02,
        toneMapped: false,
      }),
    ),
  );
  lidLogo.position.set(0, 0.168, 0.00445);
  lid.add(lidLogo);
  const screenWidth = 0.36;
  const screenHeight = 0.225;
  laptopBase.updateMatrixWorld(true);
  const laptopHitMeshes: Mesh[] = [];
  laptopBase.traverse((object) => {
    if ((object as Mesh).isMesh) laptopHitMeshes.push(object as Mesh);
  });

  // ---- Cabinet, plants and ferns -----------------------------------------
  // The long slatted cabinet anchors the back-right corner and gives the room depth when turning.
  addModel(root, assets.models.cabinet, [3.34, 0.004, -3.42], {
    scale: 0.8,
    rotationY: -Math.PI / 2,
    cast: !software,
  });
  addContactShadow(root, disposables, contactShadow, 3.35, -3.25, 1.45, 3.4, 0.4);

  // large potted tropical plants at the sea-facing corners
  if (!software) {
    addContactShadow(root, disposables, contactShadow, -4.55, 3.95, 1.45, 1.4, 0.45);
    addModel(root, assets.models.plant, [-4.55, 0.004, 3.95], {
      scale: 1.55,
      rotationY: -0.4,
      cast: true,
    });
  }
  addContactShadow(root, disposables, contactShadow, 4.45, 3.9, 1.45, 1.4, 0.45);
  addModel(root, assets.models.plant, [4.45, 0.004, 3.9], {
    scale: 1.55,
    rotationY: 1.15,
    cast: !software,
  });
  // ferns clustered in a low planter beside the reading chair / deck edge
  addModel(root, assets.models.fern, [-4.3, 0.03, 2.72], {
    scale: 0.42,
    rotationY: 0.55,
    cast: false,
  });
  addModel(root, assets.models.fern, [3.9, 0.03, 4.45], {
    scale: 0.42,
    rotationY: -0.4,
    cast: false,
  });
  // ferns around the interior back corner
  addModel(root, assets.models.fern, [-4.2, 0.02, -4.05], {
    scale: 0.36,
    rotationY: 0.2,
    cast: false,
  });

  // ---- Wildlife, fishing gear, wind chimes --------------------------------
  const wildlife = createWildlifeScene({
    software,
    models: { albatross: assets.models.albatross, seagull: assets.models.seagull },
  });
  root.add(wildlife.root);
  const addGearShadow = (
    x: number,
    z: number,
    width: number,
    depth: number,
    opacity?: number,
  ): void => {
    addContactShadow(root, disposables, contactShadow, x, z, width, depth, opacity ?? 0.4);
  };
  const fishing = createFishingScene({ software, addShadow: addGearShadow });
  root.add(fishing.root);
  const chime = createWindChimeRig({ software, models: { windChime: assets.models.windChime } });
  chime.root.position.set(1.45, 3.02, 2.02);
  chime.root.scale.setScalar(1.15);
  root.add(chime.root);

  // ---- Collision boxes ----------------------------------------------------
  const colliders: Aabb[] = [
    {
      min: { x: -4.92, y: 0, z: -1.36 },
      max: { x: -4.34, y: 1.9, z: 1.45 },
    },
    {
      min: { x: deskX - 0.9, y: 0, z: deskZ - 0.45 },
      max: { x: deskX + 0.9, y: 0.83, z: deskZ + 0.45 },
    },
    {
      min: { x: -2.67, y: 0, z: 0.25 },
      max: { x: -1.57, y: 1.2, z: 1.5 },
    },
    {
      min: { x: 1.9, y: 0, z: -3.85 },
      max: { x: 4.75, y: 0.55, z: -2.55 },
    },
    {
      min: { x: -4.95, y: 0, z: 3.45 },
      max: { x: -4.15, y: 1.4, z: 4.55 },
    },
    {
      min: { x: 4.05, y: 0, z: 3.45 },
      max: { x: 4.9, y: 1.4, z: 4.45 },
    },
  ];
  const bounds: Aabb = {
    min: { x: DECK.minX + 0.35, y: 0.6, z: DECK.minZ + 0.35 },
    max: { x: DECK.maxX - 0.35, y: 2.8, z: DECK.maxZ - 0.35 },
  };

  // ---- Reading anchor & computer pose -------------------------------------
  const reading: ReadingAnchor = {
    eye: readingEye,
    bookCenter: readingCenter,
    pageWidth: 0.21,
    pageHeight: 0.286,
    lookUp: 0.16,
  };

  // compute laptop screen center in world space (for computer camera + projected HUD)
  root.updateMatrixWorld(true);
  const worldScreenCenter = new Vector3(0, 0, 0);
  screenMesh.getWorldPosition(worldScreenCenter);
  const computerTarget = worldScreenCenter.clone();
  const computerPosition = new Vector3(deskX, 1.18, 0.28);

  // expose methods
  const idleFishingState: FishingSimState = {
    phase: "idle",
    elapsed: 0,
    waitDuration: 0,
    biteDuration: 3600,
    castCount: 0,
    catches: 0,
    lastCatch: null,
    pendingCatch: null,
    penalty: 0,
  };
  function update(
    time: number,
    dt: number,
    _camera: PerspectiveCamera,
    _softwareNow: boolean,
    fishingState: FishingSimState = idleFishingState,
  ): void {
    const map = oceanMaterial.normalMap;
    if (map) {
      map.offset.x = time * 0.006;
      map.offset.y = time * 0.003;
    }
    wildlife.update(time, dt);
    fishing.update(dt, time, fishingState);
    chime.update(dt);
  }

  function dispose(): void {
    wildlife.dispose();
    fishing.dispose();
    chime.dispose();
    scene.remove(root);
    scene.environment = null;
    scene.fog = null;
    for (const geometry of disposables.geometries) geometry.dispose();
    for (const material of disposables.materials) material.dispose();
    for (const texture of disposables.textures) texture.dispose();
  }

  return {
    root,
    skyDome,
    ocean,
    sun,
    shelfCells,
    reading,
    laptop: {
      base: laptopBase,
      screen: screenMesh,
      screenWidth,
      screenHeight,
      center: worldScreenCenter,
      hitMeshes: laptopHitMeshes,
    },
    computerPose: {
      position: computerPosition,
      target: computerTarget,
    },
    fishingPose: {
      position: fishing.pose.position.clone(),
      target: fishing.pose.target.clone(),
    },
    fishing,
    wildlife,
    chime,
    colliders,
    bounds,
    update,
    dispose,
  };
}
