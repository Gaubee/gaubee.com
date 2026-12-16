/**
 * Pure bookshelf layout for the spatial archive room (2026-12).
 *
 * The engine keeps a real board-and-side-panel shelf instead of a card wall. Every event and
 * article is an independent book volume that stands spine-out on a board. This module owns the
 * deterministic decisions that must not live inside the renderer:
 *
 * - newest-first ordering with a stable tie-break (same-day items keep the caller/server order),
 * - `YYYY-MM` grouping for the 3D date plaques,
 * - tier packing across real horizontal boards,
 * - per-book dimensions (height/cover width/thickness) derived from kind and content weight.
 *
 * Coordinates are shelf-local metres: X runs along the boards (negative left), Y is up from the
 * shelf floor, Z points out of the shelf toward the room. The engine only adds the shelf's world
 * transform.
 */
import type { RoomItem } from "./types";

export type ShelfBookKind = "article" | "event" | "volume" | "date";

export interface ShelfEntry {
  id: string;
  /** Canonical kind from the source item (`article`, `x-daily`, `event-volume`, ...). */
  kind: string;
  /** Normalised shelf kind. */
  bookKind: ShelfBookKind;
  title: string;
  /** Original date string (ISO day, month or year). */
  date: string;
  source: string;
  summary: string;
  /** Optional chapter metadata for monthly event volumes. */
  chapter?: string;
  /** Optional 0-based starting page supplied by the producer. */
  page?: number;
  /** Number of readable pages/blocks; drives thickness and height subtly. */
  pageCount: number;
  /** Position in the caller's input array. */
  inputIndex: number;
}

export interface ShelfSortResult {
  /** Regular spine-out books (`article`/`event`), newest first, stable for equal dates. */
  books: ShelfEntry[];
  /** Monthly `event-volume` issues for the cover-out rack, newest first. */
  volumes: ShelfEntry[];
  /** Explicit date items, kept in the same relative order as the books around them. */
  dates: ShelfEntry[];
  /** Ordered ids used by diagnostics (`data-room-shelf-order`). */
  order: string[];
}

export interface BookDimensions {
  /** Cover width (the edge that faces the room when the book lies open). */
  width: number;
  /** Book height. */
  height: number;
  /** Spine thickness; this is the footprint along the shelf. */
  thickness: number;
}

export interface ShelfLayoutConfig {
  /** Nominal inner shelf width before packing adjusts it. */
  width: number;
  /** Thickness of every horizontal board. */
  boardThickness: number;
  /** Height from the floor to the bottom of the first board. */
  baseHeight: number;
  /** Extra clearance above the tallest book on a tier. */
  tierHeadroom: number;
  /** Vertical thickness of the side panels and top. */
  sideThickness: number;
  /** Shelf depth (front to back). */
  depth: number;
  /** Gap between adjacent books / a plaque and its first book. */
  bookGap: number;
  /** Maximum number of tiers the packer may use. */
  maxTiers: number;
}

export interface ShelfSlot {
  id: string;
  /** `YYYY-MM`, or `unknown` for undated items. */
  month: string;
  date: string;
  tier: number;
  /** Shelf-local centre. */
  x: number;
  y: number;
  z: number;
  /** Yaw that turns the closed book spine-out. */
  yaw: number;
  /** Small deterministic lean, radians about the book's local Z. */
  lean: number;
  width: number;
  height: number;
  thickness: number;
}

export interface ShelfPlaqueSlot {
  month: string;
  label: string;
  tier: number;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  thickness: number;
}

export interface ShelfBoard {
  /** Top surface height. */
  y: number;
  tier: number;
}

export interface ShelfLayoutMetrics {
  /** Inner clear width between the side panels. */
  innerWidth: number;
  /** Total shelf width including side panels. */
  width: number;
  /** Total shelf height. */
  height: number;
  depth: number;
  tiers: number;
  boardThickness: number;
  sideThickness: number;
  baseHeight: number;
  tierClearHeight: number;
  boards: ShelfBoard[];
  /** Maximum book height across all tiers (for camera framing). */
  maxBookHeight: number;
  /** Maximum cover width (shelf depth requirement). */
  maxBookWidth: number;
}

export interface ShelfLayout {
  metrics: ShelfLayoutMetrics;
  slots: ShelfSlot[];
  /** Month/day strips mounted on the board edges; they do not consume a book slot. */
  plaques: ShelfPlaqueSlot[];
  /** Books in shelf order (newest first). */
  order: string[];
  /** `YYYY-MM` groups in order of first appearance. */
  months: string[];
  /** Independent cover-out rack for monthly event volumes. */
  rack: VolumeRackLayout;
}

export interface VolumeSlot {
  id: string;
  /** `YYYY-MM`, or `unknown` for undated items. */
  month: string;
  date: string;
  chapter?: string;
  page?: number;
  tier: number;
  /** Rack-local centre. */
  x: number;
  y: number;
  z: number;
  /** Yaw that turns the cover toward the room. */
  yaw: number;
  /** Small deterministic backward lean, radians about the volume's local Z. */
  lean: number;
  width: number;
  height: number;
  thickness: number;
}

export interface VolumeRackMetrics {
  innerWidth: number;
  width: number;
  height: number;
  depth: number;
  tiers: number;
  boardThickness: number;
  sideThickness: number;
  baseHeight: number;
  boards: ShelfBoard[];
  maxVolumeWidth: number;
  maxVolumeHeight: number;
}

export interface VolumeRackLayout {
  metrics: VolumeRackMetrics;
  slots: VolumeSlot[];
  /** `YYYY-MM` groups in order of first appearance. */
  months: string[];
}

const THIN_GAP = 0.012;
const PLAQUE_MIN_WIDTH = 0.2;
const PLAQUE_HEIGHT = 0.052;
const PLAQUE_THICKNESS = 0.014;
const UNKNOWN_MONTH = "unknown";

const DEFAULT_CONFIG: ShelfLayoutConfig = {
  width: 3.7,
  boardThickness: 0.038,
  baseHeight: 0.14,
  tierHeadroom: 0.15,
  sideThickness: 0.05,
  depth: 0.42,
  bookGap: THIN_GAP,
  maxTiers: 5,
};

/** Normalise a `RoomItem.kind` into the shelf vocabulary. */
export function shelfBookKind(kind: string): ShelfBookKind {
  const value = kind.trim().toLowerCase();
  if (value === "article" || value === "book" || value === "annual-volume") return "article";
  if (value === "date" || value === "day") return "date";
  if (value === "event-volume" || value === "volume" || value === "magazine") return "volume";
  return "event";
}

/** Parse the date strings the SSG DOM supplies into a UTC day ordinal. */
export function parseShelfDate(value: string): number | null {
  const text = value.trim();
  if (!text) return null;

  const day = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(text);
  if (day) {
    const year = Number(day[1]);
    const month = Number(day[2]);
    const date = Number(day[3]);
    if (month < 1 || month > 12 || date < 1 || date > 31) return null;
    const stamp = Date.UTC(year, month - 1, date);
    // Date.UTC normalises 2026-02-31 to March; round-trip the UTC fields so invalid days
    // (e.g. Feb 30) never participate in newest-first ordering.
    const parsed = new Date(stamp);
    if (
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() !== month - 1 ||
      parsed.getUTCDate() !== date
    ) {
      return null;
    }
    return stamp;
  }

  const monthOnly = /^(\d{4})-(\d{2})$/.exec(text);
  if (monthOnly) {
    const year = Number(monthOnly[1]);
    const month = Number(monthOnly[2]);
    if (month < 1 || month > 12) return null;
    return Date.UTC(year, month - 1, 1);
  }

  const yearOnly = /^(\d{4})$/.exec(text);
  if (yearOnly) return Date.UTC(Number(yearOnly[1]), 0, 1);
  return null;
}

/** `YYYY-MM` for grouping; `unknown` when the date cannot be understood. */
export function monthKeyOf(value: string): string {
  const text = value.trim();
  const day = /^(\d{4})-(\d{2})/.exec(text);
  if (day) {
    const month = Number(day[2]);
    if (month >= 1 && month <= 12) return `${day[1]}-${day[2]}`;
  }
  const yearOnly = /^(\d{4})$/.exec(text);
  if (yearOnly) return `${yearOnly[1]}-01`;
  return UNKNOWN_MONTH;
}

/** Human label for the 3D plaque, e.g. `2026 年 12 月`. */
export function monthLabelOf(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return "日期未标注";
  return `${match[1]} 年 ${Number(match[2])} 月`;
}

/** Sort caller items newest-first; equal dates keep the caller's order. */
export function sortShelfEntries(items: readonly RoomItem[]): ShelfSortResult {
  const entries: (ShelfEntry & { sortDate: number | null })[] = [];
  const seen = new Set<string>();

  items.forEach((item, inputIndex) => {
    const id = typeof item.id === "string" ? item.id.trim() : "";
    if (!id || seen.has(id)) return;
    seen.add(id);
    const kind = typeof item.kind === "string" ? item.kind.trim() : "event";
    entries.push({
      id,
      kind,
      bookKind: shelfBookKind(kind),
      title: typeof item.title === "string" ? item.title.trim() : "",
      date: typeof item.date === "string" ? item.date.trim() : "",
      source: typeof item.source === "string" ? item.source.trim() : "",
      summary: typeof item.summary === "string" ? item.summary.trim() : "",
      ...(typeof item.chapter === "string" && item.chapter.trim()
        ? { chapter: item.chapter.trim() }
        : {}),
      ...(typeof item.page === "number" && Number.isFinite(item.page)
        ? { page: Math.max(0, Math.floor(item.page)) }
        : {}),
      pageCount: Array.isArray(item.pages) ? item.pages.length : 0,
      inputIndex,
      sortDate: parseShelfDate(typeof item.date === "string" ? item.date : ""),
    });
  });

  entries.sort((a, b) => {
    if (a.sortDate !== null && b.sortDate !== null) {
      if (a.sortDate !== b.sortDate) return b.sortDate - a.sortDate;
      return a.inputIndex - b.inputIndex;
    }
    if (a.sortDate !== null) return -1;
    if (b.sortDate !== null) return 1;
    return a.inputIndex - b.inputIndex;
  });

  const books: ShelfEntry[] = [];
  const volumes: ShelfEntry[] = [];
  const dates: ShelfEntry[] = [];
  for (const { sortDate: _sortDate, ...entry } of entries) {
    if (entry.bookKind === "date") dates.push(entry);
    else if (entry.bookKind === "volume") volumes.push(entry);
    else books.push(entry);
  }
  return { books, volumes, dates, order: entries.map((entry) => entry.id) };
}

function hashId(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

/** Deterministic, physically plausible volume for one archive entry. */
export function bookDimensions(entry: ShelfEntry): BookDimensions {
  const jitter = hashId(entry.id);
  const weight = Math.min(1, entry.pageCount / 24);
  const titleWeight = Math.min(1, Array.from(entry.title).length / 42);

  if (entry.bookKind === "article") {
    const height = 0.58 + weight * 0.05 + titleWeight * 0.025 + jitter * 0.012;
    const width = height * 0.7;
    const thickness = 0.062 + weight * 0.05 + jitter * 0.008;
    return { width, height, thickness };
  }

  if (entry.bookKind === "date") {
    return { width: 0.2, height: 0.3, thickness: 0.03 };
  }

  if (entry.bookKind === "volume") {
    // 月度合订本：封面朝外陈列，宽度是真实封面宽度，厚度不再是书架足迹。
    const height = 0.38 + weight * 0.035 + titleWeight * 0.018 + jitter * 0.008;
    const width = height * 0.72;
    const thickness = 0.018 + jitter * 0.004;
    return { width, height, thickness };
  }

  const height = 0.44 + weight * 0.045 + titleWeight * 0.022 + jitter * 0.018;
  const width = height * 0.68;
  const thickness = 0.036 + weight * 0.035 + jitter * 0.007;
  return { width, height, thickness };
}

interface PackItem {
  entry?: ShelfEntry;
  width: number;
  height: number;
  thickness: number;
}

/**
 * Packs spine-out books across boards.
 *
 * Month groups no longer reserve a vertical plaque slot: a long engraved strip is mounted on
 * the front board edge after packing, so every centimetre of the board remains usable for
 * books. A group that wraps to a second board gets one strip per board segment.
 */
function pack(
  items: readonly PackItem[],
  config: ShelfLayoutConfig,
  innerWidth: number,
  maxTiers: number,
): { slots: ShelfSlot[]; plaques: ShelfPlaqueSlot[]; tiers: number; overflow: boolean } | null {
  const margin = 0.11;
  const usable = innerWidth - margin * 2;
  const maxHeight = Math.max(0.3, ...items.map((item) => item.height));
  const tierClear = maxHeight + config.tierHeadroom;
  const slots: ShelfSlot[] = [];
  const plaques: ShelfPlaqueSlot[] = [];

  let tier = 0;
  let cursor = -usable / 2;

  // Books fill the highest board first, so the newest volumes sit at eye level and the archive
  // reads top-to-bottom, left-to-right.
  const displayTier = (row: number): number => Math.max(0, maxTiers - 1 - row);
  const boardTop = (index: number): number =>
    config.baseHeight + config.boardThickness + index * (tierClear + config.boardThickness);

  let group: { month: string; label: string; tier: number; startX: number; endX: number } | null =
    null;
  const flushGroup = (): void => {
    if (!group || group.endX - group.startX <= 0.001) {
      group = null;
      return;
    }
    plaques.push({
      month: group.month,
      label: group.label,
      tier: group.tier,
      x: (group.startX + group.endX) / 2,
      y: boardTop(group.tier) + PLAQUE_HEIGHT / 2 + config.boardThickness / 2,
      z: config.depth / 2 + 0.01,
      width: Math.max(PLAQUE_MIN_WIDTH, group.endX - group.startX),
      height: PLAQUE_HEIGHT,
      thickness: PLAQUE_THICKNESS,
    });
    group = null;
  };

  for (const item of items) {
    const entry = item.entry;
    if (!entry) continue;
    const advance = item.thickness + config.bookGap;

    if (cursor + advance > usable / 2 + 0.0001) {
      flushGroup();
      tier += 1;
      if (tier >= maxTiers) return null;
      cursor = -usable / 2;
    }

    const row = displayTier(tier);
    const month = monthKeyOf(entry.date);
    if (!group || group.month !== month || group.tier !== row) {
      flushGroup();
      group = {
        month,
        label: monthLabelOf(month),
        tier: row,
        startX: cursor,
        endX: cursor,
      };
    }

    const lean = (hashId(`${entry.id}:lean`) - 0.5) * 0.028;
    const x = cursor + item.thickness / 2 + 0.004;
    slots.push({
      id: entry.id,
      month,
      date: entry.date,
      tier: row,
      x,
      y: boardTop(row) + item.height / 2,
      z: 0,
      yaw: Math.PI / 2,
      lean,
      width: item.width,
      height: item.height,
      thickness: item.thickness,
    });
    cursor += advance;
    group.endX = cursor;
  }
  flushGroup();

  return { slots, plaques, tiers: maxTiers, overflow: false };
}

/**
 * Builds the shelf. The packer grows the shelf width first, then adds tiers, so a small shelf
 * stays intimate and a large archive becomes a real multi-board library instead of a card wall.
 */
export function layoutShelf(
  input: ShelfSortResult | readonly RoomItem[],
  overrides: Partial<ShelfLayoutConfig> = {},
): ShelfLayout {
  const sorted = Array.isArray(input)
    ? sortShelfEntries(input as readonly RoomItem[])
    : (input as ShelfSortResult);
  const config: ShelfLayoutConfig = { ...DEFAULT_CONFIG, ...overrides };

  const books = sorted.books;
  const volumes = sorted.volumes ?? [];
  const items: PackItem[] = [];
  const months: string[] = [];
  const emittedMonths = new Set<string>();

  for (const entry of books) {
    const month = monthKeyOf(entry.date);
    const dims = bookDimensions(entry);
    if (!emittedMonths.has(month)) {
      emittedMonths.add(month);
      months.push(month);
    }
    items.push({ entry, width: dims.width, height: dims.height, thickness: dims.thickness });
  }

  // Explicit date papers only contribute a month marker; books own the shelf slots.
  for (const entry of sorted.dates) {
    const month = monthKeyOf(entry.date);
    if (!emittedMonths.has(month)) {
      emittedMonths.add(month);
      months.push(month);
    }
  }

  const rack = layoutVolumeRack(volumes);

  if (items.length === 0) {
    const emptyMetrics: ShelfLayoutMetrics = {
      innerWidth: config.width,
      width: config.width,
      height: config.baseHeight + config.boardThickness * 2 + config.sideThickness,
      depth: config.depth,
      tiers: 1,
      boardThickness: config.boardThickness,
      sideThickness: config.sideThickness,
      baseHeight: config.baseHeight,
      tierClearHeight: 0.3 + config.tierHeadroom,
      boards: [{ tier: 0, y: config.baseHeight + config.boardThickness }],
      maxBookHeight: 0.3,
      maxBookWidth: 0.2,
    };
    return {
      metrics: emptyMetrics,
      slots: [],
      plaques: [],
      order: sorted.order,
      months,
      rack,
    };
  }

  const maxBookHeight = Math.max(
    ...books.map((entry) => bookDimensions(entry).height),
    0.3,
  ) as number;
  const maxBookWidth = Math.max(
    ...books.map((entry) => bookDimensions(entry).width),
    FLAT_WIDTH_FLOOR,
  ) as number;
  const depth = Math.max(config.depth, maxBookWidth + 0.09);

  // A real bookcase reads as a bookcase, not a sideboard: distribute the archive over at least
  // two boards and size the inner width from the actual content footprint.
  const desiredTiers = Math.max(2, Math.min(4, Math.ceil(books.length / 12)));
  const totalNeed = items.reduce((sum, item) => sum + item.thickness + config.bookGap, 0) + 0.22;
  let innerWidth = Math.min(4.8, Math.max(2.5, totalNeed / desiredTiers + 0.3));
  let packed: ReturnType<typeof pack> = null;
  for (const tiersLimit of [Math.max(2, desiredTiers), config.maxTiers]) {
    for (let attempt = 0; attempt < 7; attempt += 1) {
      packed = pack(items, config, innerWidth, tiersLimit);
      if (packed) break;
      innerWidth = Math.min(5.6, innerWidth + 0.34);
    }
    if (packed) break;
  }
  if (!packed) {
    // Extremely long archives: compress the gap and try one final wide shelf.
    packed = pack(items, { ...config, bookGap: 0.004 }, 5.6, config.maxTiers);
  }
  if (!packed) {
    packed = { slots: [], plaques: [], tiers: 1, overflow: true };
  }

  const tierClear = maxBookHeight + config.tierHeadroom;
  const tiers = Math.max(desiredTiers, packed.tiers, 1);
  const height =
    config.baseHeight +
    config.boardThickness * (tiers + 1) +
    tierClear * tiers +
    config.sideThickness;
  const boards: ShelfBoard[] = [];
  for (let tier = 0; tier < tiers; tier += 1) {
    boards.push({
      tier,
      y: config.baseHeight + config.boardThickness + tier * (tierClear + config.boardThickness),
    });
  }

  return {
    metrics: {
      innerWidth,
      width: innerWidth + config.sideThickness * 2,
      height,
      depth,
      tiers,
      boardThickness: config.boardThickness,
      sideThickness: config.sideThickness,
      baseHeight: config.baseHeight,
      tierClearHeight: tierClear,
      boards,
      maxBookHeight,
      maxBookWidth,
    },
    slots: packed.slots,
    plaques: packed.plaques,
    order: sorted.order,
    months,
    rack,
  };
}

const FLAT_WIDTH_FLOOR = 0.22;

interface VolumeRackConfig {
  width: number;
  boardThickness: number;
  baseHeight: number;
  tierHeadroom: number;
  sideThickness: number;
  depth: number;
  gap: number;
  maxTiers: number;
}

const DEFAULT_RACK_CONFIG: VolumeRackConfig = {
  width: 1.4,
  boardThickness: 0.03,
  baseHeight: 0.16,
  tierHeadroom: 0.12,
  sideThickness: 0.04,
  depth: 0.34,
  gap: 0.05,
  maxTiers: 4,
};

/**
 * Packs monthly event volumes on a freestanding rack whose fronts face the room.
 *
 * Unlike the bookcase, a volume consumes its real cover width. Board count grows with the
 * number of issues; the rack is deliberately independent of the date bookcase so a monthly
 * digest can never steal a book slot.
 */
export function layoutVolumeRack(
  entries: readonly ShelfEntry[],
  overrides: Partial<VolumeRackConfig> = {},
): VolumeRackLayout {
  const config: VolumeRackConfig = { ...DEFAULT_RACK_CONFIG, ...overrides };
  const volumes = entries;
  const months: string[] = [];
  const seen = new Set<string>();
  for (const entry of volumes) {
    const month = monthKeyOf(entry.date);
    if (!seen.has(month)) {
      seen.add(month);
      months.push(month);
    }
  }

  if (volumes.length === 0) {
    const metrics: VolumeRackMetrics = {
      innerWidth: config.width,
      width: config.width,
      height: config.baseHeight + config.boardThickness * 2 + config.sideThickness,
      depth: config.depth,
      tiers: 1,
      boardThickness: config.boardThickness,
      sideThickness: config.sideThickness,
      baseHeight: config.baseHeight,
      boards: [{ tier: 0, y: config.baseHeight + config.boardThickness }],
      maxVolumeWidth: 0.24,
      maxVolumeHeight: 0.36,
    };
    return { metrics, slots: [], months: [] };
  }

  const dimensions = volumes.map((entry) => bookDimensions(entry));
  const maxHeight = Math.max(0.3, ...dimensions.map((dim) => dim.height));
  const maxWidth = Math.max(0.18, ...dimensions.map((dim) => dim.width));
  const tierClear = maxHeight + config.tierHeadroom;
  const desiredTiers = Math.max(1, Math.min(3, Math.ceil(volumes.length / 4)));
  const totalNeed = dimensions.reduce((sum, dim) => sum + dim.width + config.gap, 0) + 0.18;
  let width = Math.min(2.4, Math.max(1.25, totalNeed / desiredTiers + 0.22));

  const tryPack = (
    rackWidth: number,
    tiersLimit: number,
    gap: number,
  ): { slots: VolumeSlot[]; tiers: number } | null => {
    const usable = rackWidth - 0.14;
    const slots: VolumeSlot[] = [];
    let row = 0;
    let cursor = -usable / 2;
    for (let index = 0; index < volumes.length; index += 1) {
      const entry = volumes[index]!;
      const dim = dimensions[index]!;
      const advance = dim.width + gap;
      if (cursor + advance > usable / 2 + 0.0001) {
        row += 1;
        if (row >= tiersLimit) return null;
        cursor = -usable / 2;
      }
      const tier = Math.max(0, tiersLimit - 1 - row);
      const y =
        config.baseHeight + config.boardThickness + tier * (tierClear + config.boardThickness);
      slots.push({
        id: entry.id,
        month: monthKeyOf(entry.date),
        date: entry.date,
        ...(entry.chapter ? { chapter: entry.chapter } : {}),
        ...(entry.page !== undefined ? { page: entry.page } : {}),
        tier,
        x: cursor + dim.width / 2,
        y: y + dim.height / 2,
        z: config.depth / 2 - 0.055,
        yaw: 0,
        lean: -0.035,
        width: dim.width,
        height: dim.height,
        thickness: dim.thickness,
      });
      cursor += advance;
    }
    return { slots, tiers: Math.max(desiredTiers, tiersLimit) };
  };

  let packed = tryPack(width, Math.max(desiredTiers, 2), config.gap);
  let tiersUsed = Math.max(desiredTiers, 2);
  for (let attempt = 0; !packed && attempt < 8; attempt += 1) {
    width = Math.min(2.7, width + 0.18);
    packed = tryPack(width, Math.max(desiredTiers, 2), config.gap);
  }
  if (!packed) {
    tiersUsed = config.maxTiers;
    packed = tryPack(Math.max(width, 2.6), config.maxTiers, 0.02);
  }
  if (!packed) {
    // Keep every issue reachable rather than silently dropping it: one wide row, compressed.
    tiersUsed = config.maxTiers;
    const usable = 2.7 - 0.14;
    const slots: VolumeSlot[] = [];
    let cursor = -usable / 2;
    for (let index = 0; index < volumes.length; index += 1) {
      const entry = volumes[index]!;
      const dim = dimensions[index]!;
      const x = cursor + Math.min(dim.width, usable) / 2;
      slots.push({
        id: entry.id,
        month: monthKeyOf(entry.date),
        date: entry.date,
        ...(entry.chapter ? { chapter: entry.chapter } : {}),
        ...(entry.page !== undefined ? { page: entry.page } : {}),
        tier: 0,
        x,
        y: config.baseHeight + config.boardThickness + dim.height / 2,
        z: config.depth / 2 - 0.055,
        yaw: 0,
        lean: -0.035,
        width: Math.min(dim.width, usable),
        height: dim.height,
        thickness: dim.thickness,
      });
      cursor += dim.width + 0.02;
    }
    packed = { slots, tiers: config.maxTiers };
  }

  const tiers = Math.max(1, tiersUsed);
  const boards: ShelfBoard[] = [];
  for (let tier = 0; tier < tiers; tier += 1) {
    boards.push({
      tier,
      y: config.baseHeight + config.boardThickness + tier * (tierClear + config.boardThickness),
    });
  }
  const height =
    config.baseHeight +
    config.boardThickness * (tiers + 1) +
    tierClear * tiers +
    config.sideThickness;

  return {
    metrics: {
      innerWidth: width,
      width,
      height,
      depth: Math.max(config.depth, maxWidth + 0.08),
      tiers,
      boardThickness: config.boardThickness,
      sideThickness: config.sideThickness,
      baseHeight: config.baseHeight,
      boards,
      maxVolumeWidth: maxWidth,
      maxVolumeHeight: maxHeight,
    },
    slots: packed.slots,
    months,
  };
}
