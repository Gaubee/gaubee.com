<!--
  ReadingIcon：阅读界面图标的唯一入口（2026-12-14 图标规范化）。

  正交意图：
  1. 界面操作图标统一用 @lucide/svelte 的 SSR SVG，不再用 Unicode 箭头/符号
     充当图标，也不手写内联 <svg>。
  2. 全部图标都是装饰：aria-hidden="true" + focusable="false"，可访问名称始终
     来自同链接/按钮里的可见文字（或按钮的 aria-label），不依赖 title。
  3. 静态 SSG 不 hydration，生产环境图标只存在于构建期 HTML，不增加客户端包体。
  4. 尺寸与线宽在此收口（16px / 1.8），避免各调用点各写一套。
-->
<script lang="ts" module>
  /** 阅读界面允许使用的图标清单（按需扩展，不引入品牌图标）。 */
  export type ReadingIconName =
    | "arrow-left"
    | "arrow-right"
    | "arrow-up-right"
    | "search"
    | "moon"
    | "sun"
    | "monitor"
    | "chevron-down"
    | "chevron-right"
    | "check";
</script>

<script lang="ts">
  import {
    ArrowLeft,
    ArrowRight,
    ArrowUpRight,
    Check,
    ChevronDown,
    ChevronRight,
    Monitor,
    Moon,
    Search,
    Sun,
    type LucideIcon,
  } from "@lucide/svelte";

  const ICONS: Record<ReadingIconName, LucideIcon> = {
    "arrow-left": ArrowLeft,
    "arrow-right": ArrowRight,
    "arrow-up-right": ArrowUpRight,
    search: Search,
    moon: Moon,
    sun: Sun,
    monitor: Monitor,
    "chevron-down": ChevronDown,
    "chevron-right": ChevronRight,
    check: Check,
  };

  let {
    name,
    size = 16,
    strokeWidth = 1.8,
  }: {
    name: ReadingIconName;
    /** 视觉尺寸：阅读界面统一 16-18，不随 Lucide 默认 24 放大。 */
    size?: number;
    strokeWidth?: number;
  } = $props();

  const Icon = $derived(ICONS[name]);
</script>

<Icon
  {size}
  {strokeWidth}
  class="ui-icon"
  aria-hidden="true"
  focusable="false"
/>
