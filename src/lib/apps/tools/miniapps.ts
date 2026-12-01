/**
 * 工具迷你应用注册表（2026-12-01）。
 *
 * 每个可在线运行的 webapp 工具都是一个独立 AppEntry：
 * - 自己的 id（tool-<toolId>）、名称、图标与路由 /app/tools/<toolId>
 * - hiddenFromNav：不占 Dock，从「全部应用」/Launchpad 打开
 * - 共享 ToolMiniAppView，按 toolId 渲染对应界面
 *
 * 只收录 form=webapp 的工具；self-hosted 工具仍留在「工具集」目录里看部署说明。
 */
import type { Component } from "svelte";
import Archive from "@lucide/svelte/icons/archive";
import Blocks from "@lucide/svelte/icons/blocks";
import CalendarRange from "@lucide/svelte/icons/calendar-range";
import ChartLine from "@lucide/svelte/icons/chart-line";
import Cpu from "@lucide/svelte/icons/cpu";
import Download from "@lucide/svelte/icons/download";
import FileText from "@lucide/svelte/icons/file-text";
import FolderTree from "@lucide/svelte/icons/folder-tree";
import GitCompare from "@lucide/svelte/icons/git-compare";
import Hash from "@lucide/svelte/icons/hash";
import MessageCircle from "@lucide/svelte/icons/message-circle";
import PackageSearch from "@lucide/svelte/icons/package-search";
import Search from "@lucide/svelte/icons/search";
import Sparkles from "@lucide/svelte/icons/sparkles";
import TrendingUp from "@lucide/svelte/icons/trending-up";
import Users from "@lucide/svelte/icons/users";

import { defineRoute } from "$lib/router";

import type { AppEntry } from "../types";

export type ToolMiniAppKind =
  | "stars-search"
  | "star-at"
  | "stale-check"
  | "star-browse"
  | "star-timeline"
  | "stars-drift"
  | "star-x-cross"
  | "star-flow-weekly"
  | "star-readme"
  | "deps-why"
  | "deps-digest"
  | "x-search"
  | "x-top-authors"
  | "tech-adoption"
  | "llm-mem-fit"
  | "x-video-download";

export interface ToolMiniAppDef {
  /** 工具 id（与 /static/tools/index.json 对齐）。 */
  id: string;
  name: string;
  summary: string;
  icon: Component;
  kind: ToolMiniAppKind;
  dataNeeds: Array<"stars" | "deps" | "depsChanges" | "x" | "taxonomy" | "graph">;
}

export const TOOL_MINIAPPS: ToolMiniAppDef[] = [
  {
    id: "stars-search",
    name: "收藏速查",
    summary: "本地多关键词搜索 1800+ 星标，按语言过滤。",
    icon: Search,
    kind: "stars-search",
    dataNeeds: ["stars"],
  },
  {
    id: "star-at",
    name: "收藏序号",
    summary: "用收藏序号或仓库名反查仓库。",
    icon: Hash,
    kind: "star-at",
    dataNeeds: ["stars"],
  },
  {
    id: "stale-check",
    name: "收藏保鲜",
    summary: "找出已归档或多年未推送的收藏。",
    icon: Archive,
    kind: "stale-check",
    dataNeeds: ["stars"],
  },
  {
    id: "star-browse",
    name: "分类浏览",
    summary: "按策展分类浏览收藏，支持关键词过滤。",
    icon: FolderTree,
    kind: "star-browse",
    dataNeeds: ["stars", "taxonomy"],
  },
  {
    id: "star-timeline",
    name: "收藏时间线",
    summary: "按天查看收藏增长与累计。",
    icon: ChartLine,
    kind: "star-timeline",
    dataNeeds: ["stars"],
  },
  {
    id: "stars-drift",
    name: "兴趣漂移",
    summary: "最近 30 天与前 30 天的主题、语言变化。",
    icon: TrendingUp,
    kind: "stars-drift",
    dataNeeds: ["stars"],
  },
  {
    id: "star-x-cross",
    name: "收藏 × X",
    summary: "X 里提过的收藏仓库，以及提到但未收藏的候选。",
    icon: Sparkles,
    kind: "star-x-cross",
    dataNeeds: ["stars", "x"],
  },
  {
    id: "star-flow-weekly",
    name: "星标周流向",
    summary: "最近 7 天新增收藏按分类聚合。",
    icon: CalendarRange,
    kind: "star-flow-weekly",
    dataNeeds: ["stars", "taxonomy"],
  },
  {
    id: "star-readme",
    name: "README 速览",
    summary: "搜索收藏仓库并拉取 README 首屏。",
    icon: FileText,
    kind: "star-readme",
    dataNeeds: ["stars"],
  },
  {
    id: "deps-why",
    name: "依赖溯源",
    summary: "查某个包被哪些公开项目使用。",
    icon: PackageSearch,
    kind: "deps-why",
    dataNeeds: ["deps"],
  },
  {
    id: "deps-digest",
    name: "依赖变更",
    summary: "最近两份依赖快照之间的新增、升级与移除。",
    icon: GitCompare,
    kind: "deps-digest",
    dataNeeds: ["depsChanges"],
  },
  {
    id: "x-search",
    name: "X 速查",
    summary: "在收藏的 X 动态里做多关键词搜索。",
    icon: MessageCircle,
    kind: "x-search",
    dataNeeds: ["x"],
  },
  {
    id: "x-top-authors",
    name: "X 作者榜",
    summary: "按出现次数排列收藏动态里的作者。",
    icon: Users,
    kind: "x-top-authors",
    dataNeeds: ["x"],
  },
  {
    id: "tech-adoption",
    name: "技术采用",
    summary: "查技术被哪些项目采用，或反查项目的技术栈。",
    icon: Blocks,
    kind: "tech-adoption",
    dataNeeds: ["graph"],
  },
  {
    id: "llm-mem-fit",
    name: "LLM 内存估算",
    summary: "按参数量、位宽、KV 与上下文估算显存/内存。",
    icon: Cpu,
    kind: "llm-mem-fit",
    dataNeeds: [],
  },
  {
    id: "x-video-download",
    name: "X 视频下载",
    summary: "粘贴 X 帖子链接，解析 MP4 清晰度档位并直接下载。",
    icon: Download,
    kind: "x-video-download",
    dataNeeds: [],
  },
];

/** 生成一个 webapp 工具的 AppEntry（category=default + hiddenFromNav）。 */
export function makeToolMiniApp(def: ToolMiniAppDef): AppEntry {
  return {
    manifest: {
      id: `tool-${def.id}`,
      name: def.name,
      icon: def.icon,
      category: "default",
      defaultArea: "main",
      hiddenFromNav: true,
      activities: [
        {
          pattern: `/app/tools/${def.id}`,
          entry: true,
          root: defineRoute({
            id: `tools.miniapp.${def.id}`,
            pattern: "",
            component: () => import("$lib/apps/views/tools/ToolMiniAppView.svelte"),
          }),
        },
      ],
      description: def.summary,
      longDescription: `${def.summary} 数据来自站点公开投影，全部在浏览器本地计算，不发服务端请求。`,
      version: "0.1.0",
      author: "Gaubee",
    },
  };
}

/** 所有工具迷你应用的 AppEntry。 */
export const toolMiniAppEntries: AppEntry[] = TOOL_MINIAPPS.map(makeToolMiniApp);

/** 默认安装的工具应用 ID（供 AppManager 迁移）。 */
export const TOOL_MINIAPP_IDS: string[] = TOOL_MINIAPPS.map((d) => `tool-${d.id}`);

/** 按 id 查定义。 */
export function findToolMiniApp(id: string): ToolMiniAppDef | undefined {
  return TOOL_MINIAPPS.find((d) => d.id === id);
}
