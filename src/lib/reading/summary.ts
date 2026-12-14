/**
 * 可信摘要（纯函数）。
 *
 * 只从原文/frontmatter preview 提取，**不生成导读、不补写事实**。
 * 结构标签（HTML、脚本、图片、表格、X 归档的原文段/计数条）全部先剔除，
 * 只保留读者能验证的原句。
 */
import { createExcerpt, truncate } from "$lib/content-pipeline/excerpt";

/** createExcerpt 在正文只剩图表/代码时的静态兜底，不算原文摘要。 */
const EMPTY_FALLBACK_PREFIX = "（这篇内容的正文以图表与代码为主";

/** 剔除脚本/样式/noscript：它们可能被 createExcerpt 当正文。 */
function stripUnsafeBlocks(markdown: string): string {
  return markdown
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");
}

/**
 * 剔除报告/归档的结构性行：
 * - X 归档的语言开关与「原」标记
 * - 归档计数条「12 条动态 · 图 0 · 视频 5」
 * - 周报/月报的管道自我说明
 */
function stripStructuralLines(markdown: string): string {
  return markdown
    .split(/\r?\n/)
    .filter((line) => {
      const text = line.trim();
      if (!text) return true;
      // 报告开头用引用块写管道说明：去掉 > 前缀后再判断。
      const plain = text.replace(/^>\s?/, "").trim();
      if (/^(译|原|原文|原推文)$/.test(plain)) return false;
      if (/^\d+\s*条动态\s*·/.test(plain)) return false;
      if (/^事实骨架由/.test(plain)) return false;
      if (/^分析由.*补充/.test(plain)) return false;
      if (/^说明[：:].*(?:gaubee-skills|自动管道|内容管道).*(?:回填|生成|产出)/i.test(plain)) {
        return false;
      }
      return true;
    })
    .join("\n");
}

/** 纯文本摘要：去标签、去注释、折叠空白，再按统一口径截断。 */
function sanitizePlainText(text: string, max: number): string {
  const plain = stripUnsafeBlocks(text)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain ? truncate(plain, max) : "";
}

/** 从 markdown 正文提取可信摘要；无可信内容时返回空串。 */
export function cleanAbstract(markdown: string, max = 160): string {
  if (!markdown.trim()) return "";
  const cleaned = createExcerpt(stripUnsafeBlocks(stripStructuralLines(markdown)), max);
  if (!cleaned || cleaned.startsWith(EMPTY_FALLBACK_PREFIX)) return "";
  return cleaned;
}

/**
 * 单条阅读条目的摘要。
 * 优先级：frontmatter preview（作者手写）→ 正文清洗 → 已生成的 excerpt。
 */
export function summarizeEntry(
  entry: {
    preview?: string | null;
    body?: string;
    excerpt?: string | null;
  },
  max = 160,
): string {
  const preview = entry.preview?.trim();
  if (preview) return sanitizePlainText(preview, max);
  if (entry.body?.trim()) return cleanAbstract(entry.body, max);
  const excerpt = entry.excerpt?.trim();
  if (excerpt) return sanitizePlainText(excerpt, max);
  return "";
}
