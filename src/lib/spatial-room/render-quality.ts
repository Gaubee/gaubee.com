/**
 * 书房+海岸的渲染画质基线（2026-12-21，按 @gelatin/engine 1.7.4 文档显式开启基础画质；2026-12-26 引擎已升 1.9.0，此项保持并作为后续写实光照能力入口）：
 * - 最高档 `quality: "cinema"`（cookbook recipe 17），并显式固定 `antialias: true` / `msaa: 4` /
 *   `taa: false`（文档：taa 会以 1× 时间抗锯齿替代 4× MSAA，需要 4× MSAA 时必须 `taa: false, msaa: 4`）。
 * - `ssao` + `ssgi` + `ssr` + `shadows` 全部显式开启（引擎 WebGpuCinemaRenderer 默认 ssr:false，需显式 true）。
 * - 环境光照质量常量与动态太阳/曝光/雾分离：`applySceneEnvironment()` 每次写环境都必须带全量字段，
 *   否则引擎会按 coastal 预设把 SSR/SSAO/SSGI 强度与静态阴影 bounds 重置回默认值。
 * 不使用 XeGTAO / 平面镜反射，保持原生 MSAA、静态 CSM 阴影与 SSR。
 */
export const ROOM_RENDER_QUALITY = {
  preferredBackend: "webgpu",
  strictBackend: true,
  quality: "cinema",
  antialias: true,
  msaa: 4,
  taa: false,
  ssao: true,
  ssgi: true,
  ssr: true,
  shadows: true,
  shadowSize: 2048,
  /** 桌面推荐各向异性 16（实测帧率零开销；提升地板/柚木/书脊/叶片的斜视清晰度）。 */
  anisotropy: 16,
  /** 纹理紧凑分页：把 ≤1024px 的材质贴图拆到独立小页，避免整组被 2K 大页放大（约省 1.3 GiB 显存）。 */
  compactTextures: true,
  maxDpr: 2,
  interactive: false,
  continuous: false,
  autoFrame: false,
  drs: false,
  toneMapping: "agx",
} as const;

export const ROOM_ENVIRONMENT_QUALITY = {
  preset: "coastal",
  softboxes: [],
  cloudCoverage: 0.36,
  fogHeightFalloff: 0.035,
  skyZenith: [0.065, 0.22, 0.56],
  skyHorizon: [0.58, 0.74, 0.88],
  groundColor: [0.14, 0.19, 0.16],
  windSpeed: 11.5,
  windDir: [0.85, 0.52],
  ssrStrength: 0.95,
  ssaoStrength: 0.85,
  ssaoRadius: 0.045,
  ssgiStrength: 0.35,
  shadowStrength: 1.05,
  shadowRange: 0,
  shadowAutoUpdate: false,
  shadowBounds: {
    center: [0, 1.2, 14],
    left: -30,
    right: 30,
    bottom: -30,
    top: 30,
    back: 42,
    near: 0.5,
    far: 96,
    singleCascade: true,
  },
} as const;

export interface CoastEnvironmentDynamic {
  sun: {
    dir: [number, number, number];
    color: [number, number, number];
    intensity: number;
  };
  ambientIntensity: number;
  fogDensity: number;
  waterLevel: number;
  exposure: number;
}

/** 组装完整 coastal 环境：静态画质常量 + 场景太阳/曝光/雾/水位，供初始场景与增量更新共用。 */
export function coastEnvironment(dynamic: CoastEnvironmentDynamic): Record<string, unknown> {
  return {
    ...ROOM_ENVIRONMENT_QUALITY,
    shadowBounds: { ...ROOM_ENVIRONMENT_QUALITY.shadowBounds },
    skyZenith: [...ROOM_ENVIRONMENT_QUALITY.skyZenith],
    skyHorizon: [...ROOM_ENVIRONMENT_QUALITY.skyHorizon],
    groundColor: [...ROOM_ENVIRONMENT_QUALITY.groundColor],
    windDir: [...ROOM_ENVIRONMENT_QUALITY.windDir],
    sunIntensity: dynamic.sun.intensity,
    sunColor: [...dynamic.sun.color],
    sunDir: [...dynamic.sun.dir],
    ambientIntensity: dynamic.ambientIntensity,
    fogDensity: dynamic.fogDensity,
    waterLevel: dynamic.waterLevel,
    exposure: dynamic.exposure,
  };
}
