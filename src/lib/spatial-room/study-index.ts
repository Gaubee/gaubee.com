/** 海景书房目录（2026-12-15）：安全目录解码、有限实体范围与搜索结果的月刊篇章映射。 */
export interface StudyEntry {
  id: string;
  kind: "article" | "event-volume" | "annual-volume";
  title: string;
  date: string;
  summary: string;
  tags: string[];
  month?: string;
  year?: string;
  count?: number;
  members?: StudyMember[];
}
export interface StudyMember {
  id: string;
  title: string;
  date: string;
  anchor: string;
  tags: string[];
}
export interface StudyCatalog {
  articles: StudyEntry[];
  annuals: StudyEntry[];
  issues: StudyEntry[];
}
export interface StudyResult {
  book: StudyEntry;
  title: string;
  chapter?: StudyMember;
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function safeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .flatMap((tag) => (typeof tag === "string" && tag.length <= 80 ? [tag.trim()] : []))
        .filter(Boolean),
    ),
  ].slice(0, 16);
}

function path(value: unknown, prefix: string): value is string {
  return (
    typeof value === "string" &&
    value.startsWith(prefix) &&
    !/[\\\s?#]/.test(value) &&
    !value.includes("..") &&
    !value.includes("//")
  );
}

/** 目录是网络输入，身份仅接受本站已知 canonical 路由。 */
export function decodeStudyCatalog(value: unknown): StudyCatalog {
  const data = object(value);
  function entries(input: unknown, kind: StudyEntry["kind"]): StudyEntry[] {
    if (!Array.isArray(input)) return [];
    const seen = new Set<string>();
    return input
      .flatMap((raw): StudyEntry[] => {
        const entry = object(raw);
        if (
          !entry ||
          !path(
            entry.id,
            kind === "article"
              ? "/pages/article/articles/"
              : kind === "annual-volume"
                ? "/articles/year/"
                : "/events/month/",
          ) ||
          typeof entry.title !== "string" ||
          typeof entry.date !== "string" ||
          seen.has(entry.id)
        )
          return [];
        if (kind === "event-volume" && !/^\/events\/month\/\d{4}-(0[1-9]|1[0-2])$/.test(entry.id))
          return [];
        if (kind === "annual-volume" && !/^\/articles\/year\/\d{4}$/.test(entry.id)) return [];
        seen.add(entry.id);
        const members: StudyMember[] = Array.isArray(entry.members)
          ? entry.members.flatMap((rawMember): StudyMember[] => {
              const member = object(rawMember);
              if (
                !member ||
                !path(
                  member.id,
                  kind === "annual-volume" ? "/pages/article/articles/" : "/pages/article/events/",
                ) ||
                typeof member.title !== "string" ||
                typeof member.date !== "string" ||
                typeof member.anchor !== "string" ||
                !(kind === "annual-volume" ? /^article-[\w.%-]+$/ : /^event-[\w.%-]+$/).test(
                  member.anchor,
                )
              )
                return [];
              return [
                {
                  id: member.id,
                  title: member.title,
                  date: member.date,
                  anchor: member.anchor,
                  tags: safeTags(member.tags),
                },
              ];
            })
          : [];
        return [
          {
            id: entry.id,
            kind,
            title: entry.title,
            date: entry.date,
            summary: typeof entry.summary === "string" ? entry.summary : "",
            tags: safeTags(entry.tags),
            month: typeof entry.month === "string" ? entry.month : undefined,
            year: kind === "annual-volume" ? (entry.id.split("/").at(-1) ?? undefined) : undefined,
            count: members.length,
            members,
          },
        ];
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }
  const annuals = entries(data?.annuals, "annual-volume").map((entry) => ({
    ...entry,
    year: entry.id.split("/").at(-1) ?? "",
  }));
  return {
    articles: entries(data?.articles, "article"),
    annuals,
    issues: entries(data?.issues, "event-volume"),
  };
}

/**
 * 一次只摆有限书册；articles 以年度年卷展示（一年一本），events 以月刊展示（一月一本）。
 * 切换年份后旧书可归架再替换，不为全目录分配纹理。
 */
export function visibleStudyEntries(
  catalog: StudyCatalog,
  year = "",
  kind = "all",
  month = "",
): StudyEntry[] {
  const matchesYear = (entry: StudyEntry) => {
    if (month) {
      if (entry.kind === "annual-volume") return entry.date.startsWith(month.slice(0, 4));
      return entry.date.startsWith(month) && (!year || month.startsWith(year));
    }
    if (!year) return true;
    if (entry.kind === "annual-volume") return entry.id.endsWith(`/${year}`);
    return entry.date.startsWith(year);
  };
  return [
    ...(kind === "issues" ? [] : catalog.annuals.filter(matchesYear).slice(0, 12)),
    ...(kind === "articles" ? [] : catalog.issues.filter(matchesYear).slice(0, 6)),
  ];
}

/** 返回事件/文章命中所在月刊/年卷与章节；绝不降级为独立伪书或只打开首页。 */
export function resolveStudyResult(catalog: StudyCatalog, href: string): StudyResult | null {
  const normalized = href.startsWith("/article/") ? `/pages${href}` : href;
  for (const book of catalog.annuals) {
    if (book.id === normalized) return { book, title: book.title };
    const chapter = book.members?.find((member) => member.id === normalized);
    if (chapter) return { book, title: chapter.title, chapter };
  }
  const article = catalog.articles.find((entry) => entry.id === normalized);
  if (article) {
    // 旧目录或尚未归卷的单篇文章仍可解析；优先年卷由上面的循环完成。
    const annual = catalog.annuals.find((book) =>
      book.members?.some((member) => member.id === normalized),
    );
    return annual
      ? { book: annual, title: article.title }
      : { book: article, title: article.title };
  }
  const issue = catalog.issues.find((entry) => entry.id === normalized);
  if (issue) return { book: issue, title: issue.title };
  for (const book of catalog.issues) {
    const chapter = book.members?.find((member) => member.id === normalized);
    if (chapter) return { book, title: chapter.title, chapter };
  }
  return null;
}

/** 轻量目录降级：检索标题/日期/摘要/标签，不下载全文分片。 */
export function searchStudyCatalog(
  catalog: StudyCatalog,
  query: string,
  limit = 20,
): StudyResult[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const matches = (text: string) => terms.every((term) => text.toLocaleLowerCase().includes(term));
  const results: StudyResult[] = [];
  const books =
    catalog.annuals.length > 0
      ? [...catalog.annuals, ...catalog.issues]
      : [...catalog.articles, ...catalog.issues];
  for (const book of books) {
    if (matches(`${book.title} ${book.date} ${book.summary} ${book.tags.join(" ")}`))
      results.push({ book, title: book.title });
    for (const chapter of book.members ?? []) {
      if (matches(`${chapter.title} ${chapter.date} ${chapter.tags.join(" ")}`))
        results.push({ book, chapter, title: chapter.title });
    }
  }
  return results
    .sort((a, b) => (b.chapter?.date ?? b.book.date).localeCompare(a.chapter?.date ?? a.book.date))
    .slice(0, limit);
}
