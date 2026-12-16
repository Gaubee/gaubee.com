/**
 * Chapter → page mapping for monthly event volumes (2026-12-15).
 *
 * Event volumes arrive with chapter metadata whose original `startBlock` index is stable
 * against re-pagination. The engine resolves it to a page after layout/paginate:
 *
 *   1. an explicit `startPage` wins (already paginated by the producer),
 *   2. a page → source-block map wins when the paginator exposes one,
 *   3. the chapter title is matched against page text,
 *   4. otherwise the block index is mapped proportionally.
 *
 * Pure and deterministic; the node `server` vitest project covers every branch.
 */

export interface ChapterLike {
  id: string;
  title: string;
  /** Zero-based index into the source `BookBlock[]`. */
  startBlock: number;
  /** Optional already-known zero-based page index. */
  startPage?: number;
}

export interface ChapterTarget {
  id: string;
  title: string;
  startBlock: number;
  /** Zero-based page index, always within `[0, pageCount - 1]` when pageCount > 0. */
  pageIndex: number;
  /** How the page was derived, useful for diagnostics. */
  source: "explicit" | "blocks" | "title" | "proportional";
}

export interface ChapterPageResolver {
  pageCount: number;
  /** Text lines per page in page order; used for the title fallback. */
  pageText?: readonly (readonly string[])[];
  /** Source block indices per page in page order; the preferred fallback. */
  pageBlocks?: readonly (readonly number[])[];
  /** Total source blocks, only needed for proportional mapping. */
  totalBlocks?: number;
}

const EPSILON = 1e-6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalize(value: string): string {
  return value.replace(/\s+/g, "").trim();
}

function blockPage(
  pageBlocks: ChapterPageResolver["pageBlocks"],
  startBlock: number,
): number | null {
  if (!pageBlocks || pageBlocks.length === 0) return null;
  for (let page = 0; page < pageBlocks.length; page += 1) {
    const blocks = pageBlocks[page];
    if (!blocks || blocks.length === 0) continue;
    if (blocks[0]! <= startBlock && startBlock <= blocks[blocks.length - 1]!) return page;
  }
  // A block that starts a continuation page can be missing from an abbreviated map; fall back
  // to the first page whose range begins after it and step back one page.
  for (let page = 0; page < pageBlocks.length; page += 1) {
    const first = pageBlocks[page]?.[0];
    if (first !== undefined && first > startBlock) return Math.max(0, page - 1);
  }
  return Math.max(0, pageBlocks.length - 1);
}

function pageByTitle(
  pageText: ChapterPageResolver["pageText"],
  title: string,
  pageCount: number,
): number | null {
  const needle = normalize(title);
  if (!needle || !pageText) return null;
  for (let page = 0; page < Math.min(pageCount, pageText.length); page += 1) {
    const lines = pageText[page];
    if (!lines) continue;
    const pageHaystack = lines.map(normalize).join("");
    if (pageHaystack && pageHaystack.includes(needle)) return page;
  }
  return null;
}

/**
 * Resolves chapter starts for one volume.
 *
 * Result order mirrors the input order and page indices are clamped and made non-decreasing so
 * a malformed producer cannot send the reader backwards.
 */
export function resolveChapterPages(
  chapters: readonly ChapterLike[],
  resolver: ChapterPageResolver,
): ChapterTarget[] {
  const pageCount = Math.max(0, Math.floor(resolver.pageCount));
  if (pageCount <= 0) {
    return chapters.map((chapter) => ({
      id: chapter.id,
      title: chapter.title,
      startBlock: Math.max(0, Math.floor(chapter.startBlock)),
      pageIndex: 0,
      source: "proportional" as const,
    }));
  }

  const totalBlocks = Math.max(1, Math.floor(resolver.totalBlocks ?? 1));
  let previousPage = 0;
  return chapters.map((chapter) => {
    const startBlock = Math.max(0, Math.floor(chapter.startBlock));
    let pageIndex: number;
    let source: ChapterTarget["source"];

    if (chapter.startPage !== undefined && Number.isFinite(chapter.startPage)) {
      pageIndex = clamp(Math.floor(chapter.startPage), 0, pageCount - 1);
      source = "explicit";
    } else {
      const mapped = blockPage(resolver.pageBlocks, startBlock);
      if (mapped !== null) {
        pageIndex = clamp(mapped, 0, pageCount - 1);
        source = "blocks";
      } else {
        const titled = pageByTitle(resolver.pageText, chapter.title, pageCount);
        if (titled !== null) {
          pageIndex = clamp(titled, 0, pageCount - 1);
          source = "title";
        } else {
          pageIndex = clamp(
            Math.floor((startBlock / Math.max(1, totalBlocks - EPSILON)) * pageCount),
            0,
            pageCount - 1,
          );
          source = "proportional";
        }
      }
    }

    pageIndex = Math.max(previousPage, pageIndex);
    previousPage = pageIndex;
    return {
      id: chapter.id,
      title: chapter.title,
      startBlock,
      pageIndex,
      source,
    };
  });
}

/** Finds the chapter containing a source block, falling back to the first chapter. */
export function chapterAtBlock(
  targets: readonly ChapterTarget[],
  blockIndex: number,
): ChapterTarget | null {
  if (targets.length === 0) return null;
  let current = targets[0]!;
  for (const target of targets) {
    if (target.startBlock <= blockIndex) current = target;
    else break;
  }
  return current;
}

/** Best page for an explicit chapter id or block index. */
export function pageForChapterTarget(
  targets: readonly ChapterTarget[],
  target: { chapterId?: string; blockIndex?: number; pageIndex?: number },
): number | null {
  if (target.pageIndex !== undefined) return Math.max(0, Math.floor(target.pageIndex));
  if (target.chapterId !== undefined) {
    const chapter = targets.find((entry) => entry.id === target.chapterId);
    if (chapter) return chapter.pageIndex;
  }
  if (target.blockIndex !== undefined) {
    return chapterAtBlock(targets, target.blockIndex)?.pageIndex ?? null;
  }
  return null;
}
