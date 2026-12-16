/**
 * 文章年卷（2026-12-16）：articles 按年聚合为「一年一本」的年卷，events 月刊仍一月一本。
 * 纯逻辑：不依赖 Node/文件系统，目录、2D 年卷页与 3D 书房共用。
 */
import { dateKeyOf } from "./date";
import { contentHref } from "./monthly-issues";

export const ANNUAL_ARTICLE_PATH_PREFIX = "/articles/year";

export interface AnnualArticleIdentity {
  collection: "articles";
  stem: string;
  title?: string;
  date: string;
  tags?: readonly string[];
}

export interface AnnualArticleMember {
  /** 文章 canonical href。 */
  id: string;
  title: string;
  date: string;
  /** 年卷页内该章标题锚点 `article-<stem>`。 */
  anchor: string;
  tags?: readonly string[];
}

export interface AnnualArticleVolume {
  year: string;
  href: string;
  title: string;
  /** 该卷最新文章日期（YYYY-MM-DD）。 */
  date: string;
  summary: string;
  count: number;
  members: AnnualArticleMember[];
}

export function annualArticleHref(year: string): string {
  return `${ANNUAL_ARTICLE_PATH_PREFIX}/${year}`;
}

export function isValidYearKey(year: string): boolean {
  return /^\d{4}$/.test(year);
}

export function annualArticleTitle(year: string): string {
  return isValidYearKey(year) ? `${year} 年文章年卷` : "";
}

export function articleAnchor(stem: string): string {
  return `article-${stem}`;
}

export function buildAnnualArticleVolumes<T extends AnnualArticleIdentity>(
  articles: readonly T[],
): AnnualArticleVolume[] {
  const groups = new Map<string, T[]>();
  for (const article of articles) {
    const year = dateKeyOf(article.date).slice(0, 4);
    if (!isValidYearKey(year)) continue;
    const list = groups.get(year);
    if (list) list.push(article);
    else groups.set(year, [article]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([year, list]) => {
      const sorted = [...list].sort((a, b) => {
        const date = dateKeyOf(b.date).localeCompare(dateKeyOf(a.date));
        return date !== 0 ? date : a.stem.localeCompare(b.stem);
      });
      const members: AnnualArticleMember[] = sorted.map((article) => {
        const base = {
          id: contentHref("articles", article.stem),
          title: (article.title ?? "").trim() || article.stem,
          date: dateKeyOf(article.date),
          anchor: articleAnchor(article.stem),
        };
        const tags = [...new Set((article.tags ?? []).map((tag) => tag.trim()).filter(Boolean))];
        return tags.length ? { ...base, tags } : base;
      });
      const latest = members[0]?.date ?? "";
      const title = annualArticleTitle(year);
      return {
        year,
        href: annualArticleHref(year),
        title,
        date: latest,
        summary: `${title}，共 ${members.length} 篇文章${latest ? `，最近更新 ${latest}` : ""}。`,
        count: members.length,
        members,
      };
    });
}
