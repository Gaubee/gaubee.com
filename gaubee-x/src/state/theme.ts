// Android 主题适配：
// 1. Solid Glass 的 sidebar/panel/card/popover 等 token 是半透明 oklch（依赖
//    backdrop blur 柔化底层）；Android 没有稳定的原生 backdrop blur，半透明
//    会让抽屉/卡片下面的页面文字透出来（Owner 反馈抽屉展开样式诡异；以及
//    nsh Android 的 backdropFilter 会导致原生堆内存暴涨，见 ui/solid-glass.tsx）。
// 2. 因此在 Android 上通过 nsh `setTheme` 运行时覆盖这些 token 为预混合的
//    不透明 oklch（色相/明度与原半透明叠在 background 上的结果一致），桌面/
//    Web 仍保留原 theme.json 的玻璃通透感。
import { setTheme, platform } from "nsh";

import baseTheme from "../../theme.json";

const ANDROID_OPAQUE: Record<string, { light: string; dark: string }> = {
  sidebar: { light: "oklch(0.947 0.005 265)", dark: "oklch(0.14 0 0)" },
  panel: { light: "oklch(0.947 0.005 265)", dark: "oklch(0.2 0 0)" },
  card: { light: "oklch(0.958 0.004 265)", dark: "oklch(0.23 0 0)" },
  popover: { light: "oklch(0.983 0.003 265)", dark: "oklch(0.22 0 0)" },
  field: { light: "oklch(0.97 0 0)", dark: "oklch(0.21 0 0)" },
  "glass-control": { light: "oklch(0.97 0 0)", dark: "oklch(0.22 0 0)" },
  "hud-fill": { light: "oklch(0.985 0.003 265)", dark: "oklch(0.22 0 0)" },
};

export function isAndroidHost(): boolean {
  try {
    return platform.os === "android";
  } catch {
    return false;
  }
}

/** 在 Android 上启用不透明表面主题；其它平台保持 nsh.json 的 theme。 */
export function applyPlatformTheme(): void {
  if (!isAndroidHost()) return;
  try {
    const light: Record<string, string | number> = { ...baseTheme.cssVars.light };
    const dark: Record<string, string | number> = { ...baseTheme.cssVars.dark };
    for (const [key, value] of Object.entries(ANDROID_OPAQUE)) {
      light[key] = value.light;
      dark[key] = value.dark;
    }
    setTheme({
      cssVars: {
        theme: { ...baseTheme.cssVars.theme },
        light,
        dark,
      },
    });
  } catch {
    // 旧运行时/无法读取的主题：退回构建内主题，不影响功能
    setTheme(null);
  }
}
