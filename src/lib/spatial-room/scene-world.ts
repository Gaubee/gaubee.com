/**
 * 别墅（Villa Nova）交互场景世界（Gelatin 原生 WebGPU 版）。
 *
 * 建筑壳体与固定家具由烘焙的 Villa Nova meshlet 运行时提供（见 villa-runtime.ts）；
 * 本模块只装配可交互的物件与生态：两组书架、阅读躺椅/边桌、书桌+笔记本、风铃、
 * 钓具、海岸场景、碰撞盒与相机/阅读锚点。坐标约定：+X 向右、+Y 向上、+Z 面海。
 */
import type { Aabb } from "./camera-collision";
import { CoastAmbientAudio } from "./coast-ambient-audio";
import { createCoastScene, type CoastScene } from "./coast-scene";
import type { FishingSimState } from "./fishing";
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  LinearFilter,
  Matrix4,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  PlaneGeometry,
  RoundedBoxGeometry,
  SRGBColorSpace,
  Texture,
  Vector3,
  type BufferGeometry,
  type PerspectiveCamera,
  type RoomRenderer,
  Scene,
  VSMShadowMap,
} from "./gelatin-runtime";
import { BEACH_SAND_Y, READING_ANCHOR, ROOM_ANCHORS, ROOM_FLOOR_Y } from "./room-layout";
import type { RoomAssets } from "./scene-assets";
import { createWindChimeRig, type WindChimeRig } from "./scene-chimes";
import { createFishingScene, type FishingScene } from "./scene-fishing";
import { createWildlifeScene, type WildlifeScene } from "./scene-wildlife";

export const SHELF_SCALE = 0.95;
export const SHELF_CELLS = 9;

export interface ShelfCell {
  /** 书格前沿中心（世界坐标；y 为书脊中心行高）。 */
  position: Vector3;
  /** 书脊朝外时的书体 rotationY。 */
  yaw: number;
  /** 书架外法线方向（水平单位向量）。 */
  normal: { x: number; z: number };
  /** 书架横向方向（水平单位向量，对应书架模型局部 +Z）。 */
  lateral: { x: number; z: number };
}

export interface ReadingAnchor {
  eye: Vector3;
  bookCenter: Vector3;
  pageWidth: number;
  pageHeight: number;
  /** Offset above the eye used to tilt the page normal up/back towards the reader. */
  lookUp: number;
}

export interface RoomWorld {
  root: Group;
  ocean: Mesh;
  coast: CoastScene;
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
  ambient: CoastAmbientAudio;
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
  y = ROOM_FLOOR_Y + 0.012,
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
  mesh.position.set(x, y, z);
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

function setShadows(root: Object3D, cast = true, receive = true): void {
  root.traverse((object) => {
    if ("isMesh" in object && object.isMesh) {
      object.castShadow = cast;
      object.receiveShadow = receive;
    }
  });
}

function cloneModel(source: Group): Group {
  return source.clone(true);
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

function collider(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
): Aabb {
  return { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } };
}

export function createRoomWorld(
  renderer: RoomRenderer,
  scene: Scene,
  assets: RoomAssets,
  options: { software?: boolean } = {},
): RoomWorld {
  const software = options.software === true;
  const disposables: Disposable = { geometries: [], materials: [], textures: [] };
  const root = new Group();
  root.name = "villa-nova-interior";
  scene.add(root);

  scene.environmentIntensity = 0.95;
  scene.fog = new FogExp2(0xa9c6d6, 0.0005);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = VSMShadowMap;

  // ---- Sun and soft shadows ---------------------------------------------
  // 太阳方向沿用与海岸一致的 [-0.343, 0.597, 0.727] 单位向量；位置围绕别墅目标点布置。
  const sunTarget = new Object3D();
  sunTarget.position.set(0, 2.6, 1.2);
  root.add(sunTarget);
  const sun = new DirectionalLight(0xfff0d8, 2.55);
  sun.position.set(-10.3, 20.5, 23.3);
  sun.target = sunTarget;
  sun.castShadow = true;
  const shadowSize = software ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.left = -18;
  sun.shadow.camera.right = 18;
  sun.shadow.camera.top = 18;
  sun.shadow.camera.bottom = -18;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 84;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 2;
  sun.shadow.blurSamples = software ? 4 : 6;
  root.add(sun);
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  const fill = new HemisphereLight(0xcfe4ff, 0x8a7a66, 0.22);
  root.add(fill);
  // 室内暖色补光（对应源模型嵌灯与暖色灯带；无阴影，低强度避免过曝）。
  const warmLiving = new PointLight(0xffd3a1, 7.5, 15, 2);
  warmLiving.position.set(6.4, ROOM_FLOOR_Y + 3.1, -1.4);
  warmLiving.castShadow = false;
  root.add(warmLiving);
  const warmDining = new PointLight(0xffd9b0, 6.0, 14, 2);
  warmDining.position.set(-7.0, ROOM_FLOOR_Y + 3.1, -1.8);
  warmDining.castShadow = false;
  root.add(warmDining);
  const warmTerrace = new PointLight(0xffd9b0, 3.2, 12, 2);
  warmTerrace.position.set(0.0, ROOM_FLOOR_Y + 2.8, 8.5);
  warmTerrace.castShadow = false;
  root.add(warmTerrace);

  // ---- Coast -------------------------------------------------------------
  const coast = createCoastScene({ software });
  if (coast.scatterLayers.length > 0) {
    coast.root.userData.gelatinScatterLayers = coast.scatterLayers;
  }
  root.add(coast.root);
  const ocean = coast.water;
  const contactShadow = createContactShadowTexture(disposables);

  // 简单木色材质（与 Villa 的 Teak/Walnut 色调协调；不新增贴图层）。
  const woodMat = trackMaterial(
    disposables,
    new MeshStandardMaterial({
      color: 0xb78755,
      roughness: 0.56,
      metalness: 0.03,
      envMapIntensity: 0.75,
    }),
  );
  const woodDarkMat = trackMaterial(
    disposables,
    new MeshStandardMaterial({
      color: 0x7e5a39,
      roughness: 0.64,
      metalness: 0.03,
      envMapIntensity: 0.7,
    }),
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

  // ---- Reading lounge（露台开放甲板）--------------------------------------
  const anchorReading = ROOM_ANCHORS.readingChair;
  const anchorSideTable = ROOM_ANCHORS.readingSideTable;
  addContactShadow(
    root,
    disposables,
    contactShadow,
    anchorReading.x,
    anchorReading.z,
    1.8,
    1.8,
    0.5,
  );
  addModel(
    root,
    assets.models.loungeChair,
    [anchorReading.x, ROOM_FLOOR_Y + 0.005, anchorReading.z],
    {
      scale: 1.04,
      // Model front faces +Z (towards the sea); turns 0 by default.
      rotationY: 0,
    },
  );
  addContactShadow(
    root,
    disposables,
    contactShadow,
    anchorSideTable.x,
    anchorSideTable.z,
    1.0,
    1.0,
    0.42,
  );
  addModel(
    root,
    assets.models.sideTable,
    [anchorSideTable.x, ROOM_FLOOR_Y + 0.004, anchorSideTable.z],
    {
      scale: 1.12,
      rotationY: Math.PI / 2,
    },
  );
  addBox(
    root,
    disposables,
    woodMat,
    [0.18, 0.032, 0.25],
    [anchorSideTable.x, ROOM_FLOOR_Y + 0.63, anchorSideTable.z],
    0.008,
    true,
    true,
  );
  addBox(
    root,
    disposables,
    trackMaterial(disposables, new MeshStandardMaterial({ color: 0x8b3a2e, roughness: 0.7 })),
    [0.16, 0.028, 0.23],
    [anchorSideTable.x, ROOM_FLOOR_Y + 0.66, anchorSideTable.z],
    0.006,
    true,
    true,
  );

  // ---- Library shelves（北墙壁龛两组 × 9 格）------------------------------
  const shelfScale = SHELF_SCALE;
  const shelfYaw = -Math.PI / 2;
  const shelfNormal = { x: Math.cos(shelfYaw), z: -Math.sin(shelfYaw) };
  const shelfLateral = { x: Math.sin(shelfYaw), z: Math.cos(shelfYaw) };
  const shelfModelFront = 0.1857548;
  const shelfCells: ShelfCell[] = [];
  const cellColumns = [-0.36, 0, 0.36];
  const cellRows = [1.365, 0.975, 0.585]; // top → bottom, excluding the three drawer cells
  for (const unit of ROOM_ANCHORS.shelfUnits) {
    addModel(root, assets.models.shelves, [unit.x, ROOM_FLOOR_Y + 0.002, unit.z], {
      scale: shelfScale,
      rotationY: shelfYaw,
    });
    addContactShadow(root, disposables, contactShadow, unit.x, unit.z - 0.05, 1.25, 0.5, 0.38);
    for (const rowY of cellRows) {
      for (const columnZ of cellColumns) {
        const lateralOffset = columnZ * shelfScale;
        const frontOffset = shelfModelFront * shelfScale;
        shelfCells.push({
          position: new Vector3(
            unit.x + shelfNormal.x * frontOffset + shelfLateral.x * lateralOffset,
            ROOM_FLOOR_Y + rowY * shelfScale,
            unit.z + shelfNormal.z * frontOffset + shelfLateral.z * lateralOffset,
          ),
          yaw: shelfYaw,
          normal: shelfNormal,
          lateral: shelfLateral,
        });
      }
    }
  }

  // ---- Desk + laptop + desk chair（客厅南侧落地窗内）------------------------
  const deskAnchor = ROOM_ANCHORS.desk;
  const deskX = deskAnchor.x;
  const deskZ = deskAnchor.z;
  const deskTopY = ROOM_FLOOR_Y + 0.76;
  addBox(
    root,
    disposables,
    woodMat,
    [1.72, 0.06, 0.74],
    [deskX, deskTopY, deskZ],
    0.018,
    true,
    true,
  );
  for (const side of [-1, 1]) {
    addBox(
      root,
      disposables,
      woodDarkMat,
      [0.055, 0.72, 0.62],
      [deskX + side * 0.76, ROOM_FLOOR_Y + 0.36, deskZ],
      0.012,
      true,
      true,
    );
  }
  addBox(
    root,
    disposables,
    woodDarkMat,
    [1.24, 0.2, 0.045],
    [deskX, ROOM_FLOOR_Y + 0.63, deskZ + 0.2],
    0.008,
    true,
    true,
  );
  addContactShadow(root, disposables, contactShadow, deskX, deskZ, 2.2, 1.2, 0.4);
  addModel(
    root,
    assets.models.armChair,
    [ROOM_ANCHORS.deskChair.x, ROOM_FLOOR_Y + 0.005, ROOM_ANCHORS.deskChair.z],
    {
      scale: 1.02,
      rotationY: 0,
    },
  );
  addContactShadow(
    root,
    disposables,
    contactShadow,
    ROOM_ANCHORS.deskChair.x,
    ROOM_ANCHORS.deskChair.z,
    1.35,
    1.25,
    0.42,
  );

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
  keyboardTexture.anisotropy = Math.min(16, renderer.getMaxAnisotropy());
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
  wallpaperTexture.anisotropy = Math.min(16, renderer.getMaxAnisotropy());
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

  // ---- Wildlife, fishing gear, wind chimes --------------------------------
  const wildlife = createWildlifeScene({ software });
  root.add(wildlife.root);
  const addGearShadow = (
    x: number,
    z: number,
    width: number,
    depth: number,
    opacity?: number,
  ): void => {
    addContactShadow(
      root,
      disposables,
      contactShadow,
      x,
      z,
      width,
      depth,
      opacity ?? 0.4,
      BEACH_SAND_Y + 0.012,
    );
  };
  const fishing = createFishingScene({ software, addShadow: addGearShadow });
  root.add(fishing.root);
  const chime = createWindChimeRig({ software, models: { windChime: assets.models.windChime } });
  const chimeAnchor = ROOM_ANCHORS.chime;
  chime.root.position.set(chimeAnchor.x, chimeAnchor.y, chimeAnchor.z);
  chime.root.scale.setScalar(1.15);
  root.add(chime.root);
  const ambient = new CoastAmbientAudio();

  // ---- Collision boxes ----------------------------------------------------
  const F = ROOM_FLOOR_Y;
  const colliders: Aabb[] = [
    // 两组书架（北墙壁龛）
    collider(2.92, 4.06, F, F + 1.6, -5.89, -5.34),
    collider(8.94, 10.08, F, F + 1.6, -5.89, -5.34),
    // 东墙电视柜 / 壁炉 / 边柜
    collider(9.86, 11.15, F, F + 1.15, -5.62, 0.24),
    collider(9.84, 10.96, F, F + 0.9, 2.08, 3.22),
    // 书桌与书桌椅
    collider(deskX - 0.92, deskX + 0.92, F, F + 0.95, deskZ - 0.42, deskZ + 0.42),
    collider(
      ROOM_ANCHORS.deskChair.x - 0.58,
      ROOM_ANCHORS.deskChair.x + 0.58,
      F,
      F + 1.05,
      ROOM_ANCHORS.deskChair.z - 0.45,
      ROOM_ANCHORS.deskChair.z + 0.45,
    ),
    // 悬浮楼梯与玻璃栏板
    collider(-1.78, 1.78, F, F + 5.0, -5.2, 4.02),
    // 厨房北墙高柜 / 操作台与岛台
    collider(-11.15, -3.0, F, F + 2.2, -5.89, -4.75),
    collider(-9.08, -4.12, F, F + 1.08, -3.48, -1.82),
    // 餐桌与餐椅
    collider(-8.42, -4.64, F, F + 1.0, 0.22, 3.05),
    // 西墙边柜与盆栽
    collider(-11.15, -9.84, F, F + 0.9, 2.08, 3.12),
    // 客厅沙发、茶几与扶手椅
    collider(3.48, 4.92, F, F + 1.2, -2.64, 1.42),
    collider(5.12, 9.52, F, F + 1.25, -3.58, -2.16),
    collider(5.88, 7.92, F, F + 0.62, -1.56, 0.96),
    collider(7.94, 9.36, F, F + 1.15, 0.48, 1.92),
    // 南侧落地玻璃（保留开口 X[-8.24,-3.70] / X[-1.94,1.94] / X[3.70,8.24]）
    collider(-11.18, -8.24, F, F + 3.5, 3.84, 3.98),
    collider(-3.7, -1.94, F, F + 3.5, 3.84, 3.98),
    collider(1.94, 3.7, F, F + 3.5, 3.84, 3.98),
    collider(8.24, 11.18, F, F + 3.5, 3.84, 3.98),
    // 露台阅读躺椅、边桌
    collider(
      anchorReading.x - 0.65,
      anchorReading.x + 0.65,
      F,
      F + 1.15,
      anchorReading.z - 0.8,
      anchorReading.z + 0.62,
    ),
    collider(
      anchorSideTable.x - 0.36,
      anchorSideTable.x + 0.36,
      F,
      F + 0.68,
      anchorSideTable.z - 0.36,
      anchorSideTable.z + 0.36,
    ),
    // 泳池水体与东侧 cabana
    collider(-6.32, 6.32, F - 2.3, F + 0.5, 7.66, 14.2),
    collider(6.1, 11.95, F, F + 3.2, 7.14, 13.56),
    // 西侧日光浴躺椅区
    collider(-11.35, -6.35, F, F + 1.15, 7.85, 10.5),
  ];
  const bounds: Aabb = {
    min: { x: -11.15, y: ROOM_FLOOR_Y + 0.6, z: -5.6 },
    max: { x: 11.15, y: ROOM_FLOOR_Y + 2.7, z: 13.4 },
  };

  // ---- Reading anchor & computer pose -------------------------------------
  const reading: ReadingAnchor = {
    eye: new Vector3(READING_ANCHOR.eye.x, READING_ANCHOR.eye.y, READING_ANCHOR.eye.z),
    bookCenter: new Vector3(
      READING_ANCHOR.bookCenter.x,
      READING_ANCHOR.bookCenter.y,
      READING_ANCHOR.bookCenter.z,
    ),
    pageWidth: READING_ANCHOR.pageWidth,
    pageHeight: READING_ANCHOR.pageHeight,
    lookUp: READING_ANCHOR.lookUp,
  };

  root.updateMatrixWorld(true);
  const worldScreenCenter = new Vector3(0, 0, 0);
  screenMesh.getWorldPosition(worldScreenCenter);
  const computerTarget = worldScreenCenter.clone();
  const computerPosition = new Vector3(deskX, ROOM_FLOOR_Y + 1.12, deskZ - 0.42);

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
    camera: PerspectiveCamera,
    _softwareNow: boolean,
    fishingState: FishingSimState = idleFishingState,
  ): void {
    coast.update(time, dt);
    camera.updateMatrixWorld(true);
    const viewProjection = new Matrix4().multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    coast.updateCull(viewProjection.elements);
    wildlife.update(time, dt);
    fishing.update(dt, time, fishingState);
    chime.update(dt);
    ambient.update(time, dt, { x: camera.position.x, y: camera.position.y, z: camera.position.z });
  }

  function dispose(): void {
    coast.dispose();
    wildlife.dispose();
    fishing.dispose();
    chime.dispose();
    ambient.dispose();
    scene.remove(root);
    scene.environment = null;
    scene.fog = null;
    for (const geometry of disposables.geometries) geometry.dispose();
    for (const material of disposables.materials) material.dispose();
    for (const texture of disposables.textures) texture.dispose();
  }

  return {
    root,
    ocean,
    coast,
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
    ambient,
    colliders,
    bounds,
    update,
    dispose,
  };
}
