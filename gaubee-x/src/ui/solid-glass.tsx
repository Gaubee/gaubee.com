// Solid Glass 公共层唯一入口：只 re-export vendor 的 src/sg/index（禁入 demo
// specimens: src/pages/**、src/shell/**、src/preview/**、App.tsx）。
//
// Android 适配：nsh Android 的 `backdropFilter` 实现会让 Native Heap 随毛玻璃
// 表面数量暴涨（实测 5 个 panel 约 1.8GB，设置页 ~2s 被 LMK 杀死），且 Android
// 没有原生 backdrop 模糊，所以这里在 Android 上把页面级毛玻璃表面降级为纯色
// GET（保留 rim/shadow/radius/motion）：材质函数与公开组件各覆盖一层。
import { platform, type ViewStyle } from "nsh";

import * as SG from "../../vendor/nsh-solid-glass/src/sg/index";

export * from "../../vendor/nsh-solid-glass/src/sg/index";

const android = () => platform.os === "android";
const noBlur = (): ViewStyle => (android() ? { backdropFilter: "none" } : {});

/** 把任意带 style 的组件 props 在 Android 上去掉 backdropFilter。 */
function withoutBlur<T extends { style?: object }>(props: T): T {
  if (!android()) return props;
  return { ...props, style: { ...(props.style ?? {}), backdropFilter: "none" } } as T;
}

// 材质函数：页面直接 ...panel() 时也要生效。
export const panel = () => ({ ...SG.panel(), ...noBlur() });
export const pane = () => ({ ...SG.pane(), ...noBlur() });
export const popover = () => ({ ...SG.popover(), ...noBlur() });
export const floatingSurface = () => ({ ...SG.floatingSurface(), ...noBlur() });
export const floatingChrome = (opaque = false) => ({ ...SG.floatingChrome(opaque), ...noBlur() });
export const control = () => ({ ...SG.control(), ...noBlur() });
export const barSurface = (edge: "bottom" | "top" = "bottom") => ({
  ...SG.barSurface(edge),
  ...noBlur(),
});
export const field = () => ({ ...SG.field(), ...noBlur() });
export const primary = () => ({ ...SG.primary(), ...noBlur() });

// 组件：vendor 内部直接调 materials 的 blur 材质，用 props.style（最后合并）
// 覆盖掉。
export function Button(props: SG.ButtonProps) {
  return <SG.Button {...withoutBlur(props)} />;
}
export function Card(props: SG.CardProps) {
  return <SG.Card {...withoutBlur(props)} />;
}
export function Input(props: SG.InputProps) {
  return <SG.Input {...withoutBlur(props)} />;
}
export function Textarea(props: SG.TextareaProps) {
  return <SG.Textarea {...withoutBlur(props)} />;
}
export function SearchField(props: SG.SearchFieldProps) {
  return <SG.SearchField {...withoutBlur(props)} />;
}
export function IconButton(props: Parameters<typeof SG.IconButton>[0]) {
  return <SG.IconButton {...withoutBlur(props)} />;
}

type PanelProps = Parameters<typeof SG.Panel>[0];
export function Panel(props: PanelProps) {
  return <SG.Panel {...withoutBlur(props)} />;
}
type PaneProps = Parameters<typeof SG.Pane>[0];
export function Pane(props: PaneProps) {
  return <SG.Pane {...withoutBlur(props)} />;
}
type PopoverPaneProps = Parameters<typeof SG.PopoverPane>[0];
export function PopoverPane(props: PopoverPaneProps) {
  return <SG.PopoverPane {...withoutBlur(props)} />;
}
type BtnProps = Parameters<typeof SG.Btn>[0];
export function Btn(props: BtnProps) {
  return <SG.Btn {...withoutBlur(props)} />;
}
type FieldProps = Parameters<typeof SG.Field>[0];
export function Field(props: FieldProps) {
  return <SG.Field {...withoutBlur(props)} />;
}
type ToggleProps = Parameters<typeof SG.Toggle>[0];
export function Toggle(props: ToggleProps) {
  return <SG.Toggle {...withoutBlur(props)} />;
}
type ToggleGroupProps = Parameters<typeof SG.ToggleGroup>[0];
export function ToggleGroup(props: ToggleGroupProps) {
  return <SG.ToggleGroup {...withoutBlur(props)} />;
}
