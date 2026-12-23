/**
 * 场景布局共享常量（Villa Nova 接入后）：地面标高、别墅足迹、可行走边界与交互锚点。
 * 放在独立模块里避免 scene-world / coast-terrain / engine / scene-fishing 之间循环依赖。
 */
/** 一层室内/露台地面标高：源模型海平面 -3.25 抬升 2.63m 对齐 SEA_LEVEL=-0.62。 */
export const ROOM_FLOOR_Y = 2.63;
/** 别墅地基 + 泳池 + 海滩楼梯在水平面上的占位（海岸植被/礁石避让）。 */
export const VILLA_FOOTPRINT = {
  minX: -13.4,
  maxX: 13.4,
  minZ: -15.2,
  maxZ: 19.2,
} as const;
/** 官方沙丘平盘高度（别墅所在的干沙滩）。 */
export const BEACH_SAND_Y = 0.08;
/** 可行走边界（室内外墙 + 露台外沿；泳池/家具/玻璃另有碰撞盒）。 */
export const ROOM_WALK_BOUNDS = {
  minX: -11.15,
  maxX: 11.15,
  minZ: -5.89,
  maxZ: 13.6,
} as const;
/** 栈桥起点（东侧沙滩，避开泳池/海滩楼梯/别墅足迹）。 */
export const PIER_START = { x: 14.6, z: 17.2 } as const;

/** 交互家具锚点（world X/Z；Y 由 ROOM_FLOOR_Y + 模型高度得出）。 */
export const ROOM_ANCHORS = {
  /** 阅读躺椅（露台中央开放甲板，面向泳池与海面）。 */
  readingChair: { x: 4.5, z: 5.55 },
  readingSideTable: { x: 3.4, z: 5.42 },
  /** 书桌与笔记本（客厅南侧落地窗内，屏幕朝北面向客厅与默认机位）。 */
  desk: { x: 5.85, z: 2.55 },
  deskChair: { x: 5.85, z: 1.63 },
  /** 风铃（客厅通往露台的南开口上沿，檐下）。 */
  chime: { x: 4.45, z: 3.55, y: ROOM_FLOOR_Y + 2.72 },
  /** 钓鱼站位（海滩楼梯南侧沙滩，面向外海；浮漂由 scene-fishing 按站位计算）。 */
  fishing: { x: -9.0, z: 20.6 },
  /** 两组书架（客厅北墙电视两侧的壁龛，正面朝 +Z 室内）。 */
  shelfUnits: [
    { x: 3.28, z: -5.65 },
    { x: 9.48, z: -5.65 },
  ],
} as const;

/** 阅读相机与书页锚点（由阅读躺椅相对偏移得到，保持旧版阅读投影比例）。 */
export const READING_ANCHOR = {
  eye: {
    x: ROOM_ANCHORS.readingChair.x,
    y: ROOM_FLOOR_Y + 1.3,
    z: ROOM_ANCHORS.readingChair.z - 0.46,
  },
  bookCenter: {
    x: ROOM_ANCHORS.readingChair.x,
    y: ROOM_FLOOR_Y + 1.04,
    z: ROOM_ANCHORS.readingChair.z + 0.72,
  },
  pageWidth: 0.21,
  pageHeight: 0.286,
  lookUp: 0.16,
} as const;
