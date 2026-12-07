/**
 * 统一 excerpt 算法。
 *
 * 替代项目内散落的 4 份 excerpt 实现：
 * - scripts/build-search-index.ts 的 createExcerpt（★ 基准实现，最完善）
 * - src/lib/apps/views/ArticlesView.svelte 的 body.slice(0,200).replace(/^#+\s*.+\n?/m,'')
 * - src/lib/apps/widget/RecentEventsWidget.svelte 的 body.replace(/^#.*$/m,'').slice(0,40)
 * - src/lib/views/ArticleView.svelte（无 excerpt，直接渲染 body）
 *
 * 规则（2026-12-08 Milestone A 修订）：
 * 1. 去 HTML 注释/标签
 * 2. 去代码块（```...```）
 * 3. **去表格行**（| a | b | 与 |---|---| 分隔行）——表格列宽信息进摘要无意义，
 *    且会在 SERP/头版里留下满屏竖线
 * 4. 去译文/原文对照的重复段：X 归档事件正文里「译 / 原」两段同义内容，
 *    只保留首段（第一段译文），避免摘要里同一句话出现两次
 * 5. 去图片/链接语法（保留文字）
 * 6. 去标题行（# 开头）、引用符、列表符号、强调符号
 * 7. **去残留链接与管道符**：清理步骤 4 之后可能仍残留的 `](`、孤立的 `|`、
 *    连续空格与首尾标点
 * 8. 合并空白，限 180 字符
 */
const EXCERPT_MAX = 180;

/** 表格分隔行：| --- | :---: | ... */
const TABLE_SEPARATOR_RE = /^[\s|:-]*$|^\s*\|[\s:|-]*\|\s*$/;
/** 表格数据行：以 | 开头且至少两个 | 分隔。 */
const TABLE_ROW_RE = /^\s*\|.*\|\s*$/;

/**
 * X 归档事件（x-archive-events 生成的 HTML）里的非正文块。
 *
 * 归档正文结构：meta 计数条 → item（head 里含 lang-switch 的「译 / 原」标签与
 * 「原推文」链接）→ x-arch-trans（译文，默认显示）→ x-arch-orig（原文）
 * → x-arch-media（配图）。
 *
 * 摘要只该取「译文正文」：原文块、媒体块、语言切换与计数条全部先剔除，
 * 否则摘要里会出现「译 原 原推文」以及同一句话的中英两版。
 */
const X_ARCH_DROP_BLOCKS: Array<[RegExp, string]> = [
  // 原文段（含 div 内嵌套的 div）：非贪婪匹配到对应闭合
  [/<div class="x-arch-text x-arch-orig"[^>]*>[\s\S]*?<\/div>/g, " "],
  // 引用帖的原文段
  [/<div class="x-arch-quote-orig"[^>]*>[\s\S]*?<\/div>/g, " "],
  // 媒体块（图片/视频：摘要不需要 URL 与 alt）
  [/<div class="x-arch-media"[^>]*>[\s\S]*?<\/div>/g, " "],
  // 视频播放器
  [/<video[\s\S]*?<\/video>/g, " "],
  // 元信息头（作者、时间、译/原切换、原推文链接）
  [/<div class="x-arch-head"[^>]*>[\s\S]*?<\/div>/g, " "],
  [/<div class="x-arch-quote-head"[^>]*>[\s\S]*?<\/div>/g, " "],
  // 计数条（「1 条动态 · 图 1 · 视频 0」）
  [/<div class="x-arch-meta"[^>]*>[\s\S]*?<\/div>/g, " "],
  // 线程分割标记
  [/<div class="x-arch-thread-sep"[^>]*>[\s\S]*?<\/div>/g, " "],
];

/**
 * 从头版/SERP 摘要里剔除「译」「原」两段重复正文（markdown 副本形态）。
 *
 * 部分事件是纯 markdown（无 x-arch HTML），用独占一行的 `原` / `原文` /
 * `原推文` 标记判断原文段起点，译文在前所以截断尾部。
 */
function stripTranslationDuplication(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "原" || trimmed === "原文" || trimmed === "原推文") break;
    kept.push(line);
  }
  return kept.join("\n");
}

/** 剔除 X 归档的非正文 HTML 块。 */
function stripXArchiveChrome(markdown: string): string {
  let out = markdown;
  for (const [pattern, replacement] of X_ARCH_DROP_BLOCKS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/** 从 markdown 正文生成统一摘要。 */
export function createExcerpt(markdown: string, max = EXCERPT_MAX): string {
  const withoutChrome = stripXArchiveChrome(stripTranslationDuplication(markdown));

  const cleaned = withoutChrome
    // HTML 注释/标签不进摘要（文章常用 <!-- 意图 --> 开头，直接当描述会污染 SERP）
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    // 表格：整行走掉（分隔行与数据行都走）
    .split(/\r?\n/)
    .filter((line) => !TABLE_SEPARATOR_RE.test(line) && !TABLE_ROW_RE.test(line))
    .join("\n")
    // 标题行（# 开头）与水平线
    .replace(/^\s*#{1,6}\s.*$/gm, " ")
    .replace(/^\s*[-*_]{3,}\s*$/gm, " ")
    // 图片/链接语法（先图片再链接，保留文字）
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    // 残留链接片段：`](url` 或裸 URL 前缀
    .replace(/\]\([^)]*\)?/g, " ")
    /*
     * 只删「URL 形态」的括号（复核 P2，2026-12-08）。
     * 原实现 `replace(/\([^)]*\)/g, " ")` 会把人写的括号全删掉：
     * 「AI 神经元 (AiNeuron)」变成「AI 神经元 」，语义与可读性双损。
     * 现在仅当括号内容看起来像 URL / 路径 / 邮箱时才删，其余保留。
     */
    .replace(/\((?:\s*(?:https?:|ftp:|mailto:|\/\/|www\.|\/|#)|[\w.+-]+@[\w.-]+)[^)]*\)/gi, " ")
    // 列表符号 / 引用符 / 强调符号
    .replace(/^\s*[>|*+-]\s+/gm, " ")
    .replace(/[#>*_`~]/g, " ")
    // 残留管道符（表格行被行级过滤后，行内 | 仍可能出现）
    .replace(/\|/g, " ")
    // 折叠空白，去首尾标点与连接符
    .replace(/\s+/g, " ")
    .replace(/^[\s·•,，、;；:：\-–—]+/, "")
    .trim();

  /*
   * 空摘要兜底（复核 P2）：正文全是图片/表格/代码时，清理后可能只剩空串。
   * 返回空串会让 SERP 描述与列表摘要整段消失，这里给一句可读的静态兜底。
   */
  if (!cleaned) return "（这篇内容的正文以图表与代码为主，展开阅读查看全文。）";

  return cleaned.slice(0, max);
}
