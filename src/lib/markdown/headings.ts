/**
 * 正交意图：
 * 1. 原始需求（2026-07-21）：长文章目录必须在桌面和移动端可靠定位。
 * 2. 以与 Markdown 渲染器完全相同的 GFM 规则产出标题 ID。
 */
import { marked } from "marked";
import { getHeadingList, gfmHeadingId, type HeadingData } from "marked-gfm-heading-id";

let headingIdsConfigured = false;

/** 为全站 Markdown 渲染器安装一次 GitHub 风格的标题 ID 规则。 */
export function configureMarkdownHeadingIds(): void {
  if (headingIdsConfigured) return;
  marked.use(gfmHeadingId());
  headingIdsConfigured = true;
}

/** 可用作阅读目录的 Markdown 标题。 */
export interface MarkdownHeading {
  level: number;
  text: string;
  id: string;
}

/**
 * 从 Markdown 提取渲染后标题。
 *
 * `marked-gfm-heading-id` 在解析时重置 slugger，因此此结果与同一 Markdown
 * 实际生成的 `id` 保持一致，包含重复标题的 `-1` 后缀规则。
 *
 * 层级归一（复核 P2，2026-12-08）：正文 h1 已被 renderMarkdown 降级为 h2，
 * 所以目录必须把源文件的 h1 也当成 h2 收进来 —— 否则像 0002 这种整篇只有
 * `#` 一级标题的文章，目录会是空的。源文件的 h3 仍按 h3 展示（降级后是 h3，
 * 未受 h1→h2 影响）；源 h4+ 不进目录（与之前一致，保持目录长度可控）。
 */
export function extractMarkdownHeadings(markdown: string): MarkdownHeading[] {
  configureMarkdownHeadingIds();
  marked.parse(markdown, { async: false });

  return getHeadingList()
    .filter((heading: HeadingData) => heading.level >= 1 && heading.level <= 3)
    .map((heading: HeadingData) => ({
      // h1 在正文里被降为 h2，目录层级同步归一，缩进才不会错位
      level: heading.level === 1 ? 2 : heading.level,
      text: heading.raw,
      id: heading.id,
    }));
}
