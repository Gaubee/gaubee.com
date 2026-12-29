// Solid Glass 公共层唯一入口：只 re-export vendor 的 src/sg/index（禁入 demo
// specimens: src/pages/**、src/shell/**、src/preview/**、App.tsx）。
//
// Android 适配由 Solid Glass v2.10.0 的 blur-gate 内建：`liveBlurBlocked()`
// 在 Android 上强制不 blur（longbridge/nsh#8715），surface 以 opaque
// background + linear-gradient 合成；本地不再需要 blur wrapper 或主题覆盖。
export * from "../../vendor/nsh-solid-glass/src/sg/index";
