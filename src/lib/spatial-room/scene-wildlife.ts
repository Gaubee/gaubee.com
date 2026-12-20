/**
 * 海鸟诊断视图：海鸥本体由 `coast-animal-pass.ts` 中的程序化 WebGPU 自定义 pass 绘制
 * （12 条跨海航线，顶点着色器肩—肘—腕关节弯曲 + 羽毛材质光照），
 * 不再加载静态 Mint GLB 实例；这里仅保留场景根节点与计数供世界/诊断使用。
 */
import { COAST_GULL_COUNT } from "./coast-gulls";
import { Group } from "./gelatin-runtime";

export interface WildlifeScene {
  readonly root: Group;
  readonly birdCount: number;
  readonly islandCount: number;
  update(time: number, dt: number): void;
  dispose(): void;
}

export function createWildlifeScene(_options: { software?: boolean } = {}): WildlifeScene {
  const root = new Group();
  root.name = "coast-gull-pass";
  return {
    root,
    birdCount: COAST_GULL_COUNT,
    islandCount: 0,
    update(_time: number, _dt: number): void {},
    dispose(): void {
      root.removeFromParent();
    },
  };
}
