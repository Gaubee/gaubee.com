import type { BookBlock } from "./book-content";
import {
  createBookLayoutSettings,
  createMagazineLayoutSettings,
  layoutBook,
  type BookCodeItem,
  type BookFontSpec,
  type BookImageItem,
  type BookLayoutProfile,
  type BookLayoutSettings,
  type BookLayout,
  type BookPage,
  type BookPageItem,
  type BookTableItem,
  type BookTextItem,
} from "./book-layout";
import type { ShelfEntry } from "./bookshelf";
import {
  CanvasTexture,
  ClampToEdgeWrapping,
  LinearFilter,
  SRGBColorSpace,
  Texture,
} from "./gelatin-runtime";

/** 画布内部分辨率高于 720×980 布局坐标系，放大阅读时仍保持文字清晰。 */
export const PAGE_LAYOUT_WIDTH = 720;
export const PAGE_LAYOUT_HEIGHT = 980;
export const PAGE_CANVAS_SCALE = 2;

const SANS_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Source Han Sans SC", "Helvetica Neue", Arial, sans-serif';
const SERIF_STACK =
  '"Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", Georgia, "Times New Roman", serif';
const MONO_STACK =
  '"SFMono-Regular", "JetBrains Mono", "Cascadia Code", "Noto Sans Mono CJK SC", Menlo, Consolas, monospace';

export interface PagePalette {
  paper: string;
  ink: string;
  muted: string;
  accent: string;
  accentAlt: string;
  border: string;
  chip: string;
}

export const LIGHT_PAGE: PagePalette = {
  paper: "#f7f1e4",
  ink: "#202321",
  muted: "#70665b",
  accent: "#176d68",
  accentAlt: "#b26545",
  border: "#d8ccba",
  chip: "#ede4d4",
};

export const DARK_PAGE: PagePalette = {
  paper: "#e7dfd1",
  ink: "#1a1d1b",
  muted: "#6e6559",
  accent: "#0e6965",
  accentAlt: "#a25a3d",
  border: "#c8baa6",
  chip: "#ddd2bf",
};

function familyOf(spec: BookFontSpec): string {
  if (spec.family === "mono") return MONO_STACK;
  if (spec.role.startsWith("heading")) return SERIF_STACK;
  return SANS_STACK;
}

function fontString(spec: {
  weight?: string;
  size: number;
  family?: string;
  role?: string;
}): string {
  const family =
    spec.role && spec.role.startsWith("heading")
      ? SERIF_STACK
      : spec.family === "mono" || spec.role === "code"
        ? MONO_STACK
        : spec.family === "sans" && !spec.role
          ? SANS_STACK
          : SANS_STACK;
  return `${spec.weight ?? "400"} ${spec.size}px ${family}`;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function drawTruncated(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  align: CanvasTextAlign = "left",
): void {
  ctx.save();
  ctx.textAlign = align;
  ctx.textBaseline = "top";
  let value = text;
  if (ctx.measureText(value).width > maxWidth) {
    while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) {
      value = value.slice(0, -1);
    }
    value = `${value}…`;
  }
  ctx.fillText(value, x, y);
  ctx.restore();
}

export interface PageMeta {
  title: string;
  date: string;
  source: string;
  pageNumber: number;
  pageCount: number;
}

export type ImageLookup = (src: string) => HTMLImageElement | null;

export class PagePainter {
  settings: BookLayoutSettings;
  profile: BookLayoutProfile;
  variant: "book" | "magazine" = "book";
  private readonly measureCanvas = document.createElement("canvas");
  private readonly measureCtx = this.measureCanvas.getContext("2d")!;

  constructor(profile: BookLayoutProfile = "desktop") {
    this.profile = profile;
    this.settings = createBookLayoutSettings({}, profile);
    this.measureCanvas.width = 8;
    this.measureCanvas.height = 8;
  }

  setProfile(profile: BookLayoutProfile): boolean {
    if (profile === this.profile) return false;
    this.profile = profile;
    this.settings =
      this.variant === "magazine"
        ? createMagazineLayoutSettings({}, profile)
        : createBookLayoutSettings({}, profile);
    return true;
  }

  /** Switches between the dense book format and the 4开 3-column event magazine. */
  setVariant(profile: BookLayoutProfile, variant: "book" | "magazine"): boolean {
    if (profile === this.profile && variant === this.variant) return false;
    this.profile = profile;
    this.variant = variant;
    this.settings =
      variant === "magazine"
        ? createMagazineLayoutSettings({}, profile)
        : createBookLayoutSettings({}, profile);
    return true;
  }

  measure = (text: string, spec: BookFontSpec): number => {
    if (!this.measureCtx) return Array.from(text).length * spec.size * 0.55;
    this.measureCtx.font = `${spec.weight} ${spec.size}px ${familyOf(spec)}`;
    return this.measureCtx.measureText(text).width;
  };

  layout(blocks: readonly BookBlock[]): BookLayout {
    return layoutBook(blocks, {
      settings: this.settings,
      measure: this.measure,
    });
  }

  private fontSpec(item: BookTextItem): BookFontSpec {
    return this.settings.fonts[item.role] ?? this.settings.fonts.body;
  }

  private drawTextItem(
    ctx: CanvasRenderingContext2D,
    item: BookTextItem,
    palette: PagePalette,
  ): void {
    const spec = this.fontSpec(item);
    const heading = item.role.startsWith("heading");
    ctx.fillStyle =
      item.role === "quote" || item.role === "caption" || item.role === "meta"
        ? palette.muted
        : palette.ink;
    ctx.font = `${spec.weight} ${spec.size}px ${familyOf(spec)}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    for (const line of item.lines) {
      ctx.fillText(line.text, line.x, line.y);
    }
    if (heading && item.level === 1 && item.lines.length > 0) {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(item.x, item.y - 10, 34, 3);
    }
    if (item.role === "quote") {
      ctx.fillStyle = palette.accentAlt;
      ctx.fillRect(item.x - 14, item.y + 3, 3, Math.max(8, item.height - 12));
    }
    if (item.blockType === "list-item" && item.role === "list") {
      ctx.fillStyle = palette.accentAlt;
      ctx.fillRect(item.x - 7, item.y + 17, 3, 8);
    }
    const links = item.lines.filter((line) => line.links.length > 0);
    if (links.length > 0) {
      ctx.fillStyle = palette.accent;
      for (const line of links) {
        for (const range of line.links) {
          const prefix = this.measureCtx.measureText(line.text.slice(0, range.start)).width;
          ctx.font = `${spec.weight} ${spec.size}px ${familyOf(spec)}`;
          const width = this.measureCtx.measureText(line.text.slice(range.start, range.end)).width;
          ctx.fillRect(line.x + prefix, line.y + spec.lineHeight - 5, Math.max(2, width), 1.5);
        }
      }
    }
  }

  private drawCodeItem(
    ctx: CanvasRenderingContext2D,
    item: BookCodeItem,
    palette: PagePalette,
  ): void {
    ctx.fillStyle = palette.chip;
    roundedRect(ctx, item.x, item.y, item.width, item.height, 7);
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (item.language && !item.continuation) {
      ctx.fillStyle = palette.muted;
      ctx.font = `500 14px ${MONO_STACK}`;
      ctx.textBaseline = "top";
      ctx.fillText(item.language, item.x + 16, item.y + 12);
      ctx.fillStyle = palette.border;
      ctx.fillRect(item.x + 16, item.y + 37, item.width - 32, 1);
    }
    const spec = this.settings.fonts.code;
    ctx.fillStyle = palette.ink;
    ctx.font = `${spec.weight} ${spec.size}px ${MONO_STACK}`;
    ctx.textBaseline = "top";
    for (const line of item.lines) {
      ctx.fillText(line.text, line.x, line.y);
    }
  }

  private drawImageItem(
    ctx: CanvasRenderingContext2D,
    item: BookImageItem,
    palette: PagePalette,
    image: HTMLImageElement | null,
  ): void {
    ctx.fillStyle = palette.chip;
    roundedRect(ctx, item.x, item.y, item.width, item.height, 6);
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.stroke();
    if (image && image.complete && image.naturalWidth > 0) {
      const ratio = image.naturalWidth / Math.max(1, image.naturalHeight);
      const boxRatio = item.width / Math.max(1, item.height);
      let drawWidth = item.width;
      let drawHeight = item.height;
      if (ratio >= boxRatio) drawHeight = item.width / ratio;
      else drawWidth = item.height * ratio;
      const dx = item.x + (item.width - drawWidth) / 2;
      const dy = item.y + (item.height - drawHeight) / 2;
      ctx.save();
      roundedRect(ctx, item.x, item.y, item.width, item.height, 5);
      ctx.clip();
      ctx.drawImage(image, dx, dy, drawWidth, drawHeight);
      ctx.restore();
      return;
    }
    ctx.fillStyle = palette.muted;
    ctx.font = `500 18px ${SANS_STACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`图片 · ${item.alt}`, item.x + item.width / 2, item.y + item.height / 2);
    ctx.textAlign = "left";
  }

  private drawTableItem(
    ctx: CanvasRenderingContext2D,
    item: BookTableItem,
    palette: PagePalette,
  ): void {
    ctx.fillStyle = palette.chip;
    for (const row of item.rows) {
      if (row.header) ctx.fillRect(item.x, row.y, item.width, row.height);
    }
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    for (const row of item.rows) {
      ctx.beginPath();
      ctx.moveTo(item.x, row.y + row.height - 0.5);
      ctx.lineTo(item.x + item.width, row.y + row.height - 0.5);
      ctx.stroke();
    }
    for (let index = 1; index < item.columns.length; index += 1) {
      const x = item.columns[index]?.x ?? item.x;
      ctx.beginPath();
      ctx.moveTo(x - 0.5, item.y);
      ctx.lineTo(x - 0.5, item.y + item.height);
      ctx.stroke();
    }
    for (const row of item.rows) {
      const spec = row.header ? this.settings.fonts["table-header"] : this.settings.fonts.table;
      ctx.fillStyle = palette.ink;
      ctx.font = `${spec.weight} ${spec.size}px ${SANS_STACK}`;
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      for (const cell of row.cells) {
        cell.lines.forEach((line, index) => {
          ctx.fillText(line.text, cell.x, line.y ?? row.y + index * spec.lineHeight);
        });
      }
    }
  }

  drawPageItem(
    ctx: CanvasRenderingContext2D,
    item: BookPageItem,
    palette: PagePalette,
    lookup: ImageLookup,
  ): void {
    switch (item.type) {
      case "text":
        this.drawTextItem(ctx, item, palette);
        break;
      case "code":
        this.drawCodeItem(ctx, item, palette);
        break;
      case "image":
        this.drawImageItem(ctx, item, palette, lookup(item.src));
        break;
      case "table":
        this.drawTableItem(ctx, item, palette);
        break;
      case "rule":
        ctx.fillStyle = palette.border;
        ctx.fillRect(item.x, item.y, item.width, Math.max(1, item.height));
        break;
    }
  }

  renderPage(
    canvas: HTMLCanvasElement,
    page: BookPage | null,
    meta: PageMeta,
    palette: PagePalette,
    lookup: ImageLookup,
  ): void {
    const layoutWidth = this.settings.pageWidth;
    const layoutHeight = this.settings.pageHeight;
    const targetWidth = Math.round(layoutWidth * PAGE_CANVAS_SCALE);
    const targetHeight = Math.round(layoutHeight * PAGE_CANVAS_SCALE);
    if (canvas.width !== targetWidth) canvas.width = targetWidth;
    if (canvas.height !== targetHeight) canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(PAGE_CANVAS_SCALE, 0, 0, PAGE_CANVAS_SCALE, 0, 0);
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, layoutWidth, layoutHeight);
    // gentle paper shading + margin rule
    const gradient = ctx.createLinearGradient(0, 0, layoutWidth, layoutHeight);
    gradient.addColorStop(0, "rgba(255,255,255,0.25)");
    gradient.addColorStop(0.55, "rgba(255,255,255,0)");
    gradient.addColorStop(1, "rgba(100,80,55,0.06)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, layoutWidth, layoutHeight);

    const headerTop = this.settings.magazine ? 26 : 54;
    const titleTop = this.settings.magazine ? 50 : 84;
    const ruleTop = this.settings.magazine ? 84 : 116;
    const contentRight = layoutWidth - this.settings.paddingRight;
    ctx.fillStyle = palette.muted;
    ctx.font = `500 ${this.settings.magazine ? 14 : 18}px ${SANS_STACK}`;
    drawTruncated(
      ctx,
      meta.source || "海景书房",
      this.settings.paddingLeft,
      headerTop,
      330,
      "left",
    );
    drawTruncated(ctx, meta.date, contentRight, headerTop, 210, "right");
    ctx.fillStyle = palette.ink;
    ctx.font = `600 ${this.settings.magazine ? 18 : 22}px ${SERIF_STACK}`;
    drawTruncated(
      ctx,
      meta.title,
      this.settings.paddingLeft,
      titleTop,
      layoutWidth - this.settings.paddingLeft - this.settings.paddingRight,
    );
    ctx.fillStyle = palette.border;
    ctx.fillRect(
      this.settings.paddingLeft,
      ruleTop,
      layoutWidth - this.settings.paddingLeft * 2,
      1.5,
    );

    if (page) {
      for (const item of page.items) this.drawPageItem(ctx, item, palette, lookup);
    } else {
      ctx.fillStyle = palette.muted;
      ctx.font = `500 24px ${SANS_FALLBACK}`;
      ctx.textAlign = "center";
      ctx.fillText(
        meta.pageCount > 1 ? "正在准备下一页" : "正在准备书页",
        layoutWidth / 2,
        layoutHeight / 2,
      );
      ctx.textAlign = "left";
    }

    ctx.fillStyle = palette.border;
    ctx.fillRect(
      this.settings.paddingLeft,
      layoutHeight - Math.max(36, this.settings.paddingBottom - 6),
      layoutWidth - this.settings.paddingLeft - this.settings.paddingRight,
      1,
    );
    ctx.fillStyle = palette.muted;
    ctx.font = `500 ${this.settings.magazine ? 12 : 16}px ${SANS_STACK}`;
    ctx.fillText(
      "gaubee.com · 空间书房",
      this.settings.paddingLeft,
      layoutHeight - Math.max(24, this.settings.paddingBottom - 18),
    );
    ctx.textAlign = "right";
    ctx.fillText(
      `第 ${meta.pageNumber} 页 / 共 ${meta.pageCount} 页`,
      contentRight,
      layoutHeight - Math.max(24, this.settings.paddingBottom - 18),
    );
    ctx.textAlign = "left";
  }
}

const SANS_FALLBACK = SANS_STACK;

export function createPageTexture(): { canvas: HTMLCanvasElement; texture: CanvasTexture } {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(PAGE_LAYOUT_WIDTH * PAGE_CANVAS_SCALE);
  canvas.height = Math.round(PAGE_LAYOUT_HEIGHT * PAGE_CANVAS_SCALE);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  return { canvas, texture };
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

const BOOK_COLORS = [
  { base: "#194b4b", ink: "#f2ead8", accent: "#e7bd75" },
  { base: "#7f3f2c", ink: "#f7eee0", accent: "#e8c693" },
  { base: "#263b59", ink: "#f4edde", accent: "#d7b576" },
  { base: "#425238", ink: "#f4eedc", accent: "#e9cf97" },
  { base: "#72533a", ink: "#fff3dd", accent: "#f1d399" },
  { base: "#4c3344", ink: "#f7ecdf", accent: "#e2b981" },
];

/** 书册图集：每本书一格（脊 192×720、封面 640×880），共用方形 2048 画布，大幅减少材质纹理数组层数。 */
export const BOOK_ATLAS = {
  size: 2048,
  spine: { cols: 10, rows: 2, width: 192, height: 720, perPage: 20 },
  cover: { cols: 3, rows: 2, width: 640, height: 880, perPage: 6 },
  dummy: { size: 1024, cols: 6, rows: 1, width: 128, height: 512 },
} as const;

export interface BookAtlasCell {
  canvas: HTMLCanvasElement;
  /** 图集画布边长（UV 归一化分母）。 */
  size: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function createBookAtlasCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = BOOK_ATLAS.size;
  canvas.height = BOOK_ATLAS.size;
  return canvas;
}

/** 每个图集格子的 UV 包装：共享同一画布，仅 repeat/offset 不同（引擎按画布对象去重到同一纹理层）。 */
export function atlasTextureForCell(cell: BookAtlasCell): Texture {
  const texture = new Texture(cell.canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.repeat.set(cell.width / cell.size, cell.height / cell.size);
  // 画布顶行对应 UV v=0（引擎 flipY=false 上传），图集格按画布 y 直接偏移。
  texture.offset.set(cell.x / cell.size, cell.y / cell.size);
  return texture;
}

function drawSpineCell(ctx: CanvasRenderingContext2D, entry: ShelfEntry): void {
  const canvasWidth = 192;
  const canvasHeight = 720;
  const palette = BOOK_COLORS[Math.floor(hashString(entry.id) * BOOK_COLORS.length)]!;
  const gradient = ctx.createLinearGradient(0, 0, canvasWidth, 0);
  gradient.addColorStop(0, "rgba(0,0,0,0.22)");
  gradient.addColorStop(0.18, "rgba(255,255,255,0.06)");
  gradient.addColorStop(0.55, "rgba(255,255,255,0.1)");
  gradient.addColorStop(1, "rgba(0,0,0,0.25)");
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(18, 44, 156, 3);
  ctx.fillRect(18, 670, 156, 3);
  ctx.save();
  ctx.translate(112, 360);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = palette.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let title = entry.title || entry.id;
  ctx.font = `600 38px ${SERIF_STACK}`;
  while (title.length > 2 && ctx.measureText(title).width > 210) title = title.slice(0, -1);
  if (title.length < (entry.title || entry.id).length) title = `${title}…`;
  ctx.fillText(title, 0, 0);
  ctx.restore();
  ctx.fillStyle = palette.accent;
  ctx.font = `500 18px ${SANS_STACK}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText((entry.date || "").slice(0, 7), 96, 686);
}

function drawCoverCell(ctx: CanvasRenderingContext2D, entry: ShelfEntry): void {
  const canvasWidth = 640;
  const canvasHeight = 880;
  const isVolume = entry.bookKind === "volume";
  const palette = BOOK_COLORS[Math.floor(hashString(entry.id) * BOOK_COLORS.length)]!;
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  // editorial cover composition
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(560, 96, 190, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(34, 34, 572, 812);
  ctx.fillStyle = palette.accent;
  ctx.font = `600 18px ${SANS_STACK}`;
  ctx.textBaseline = "top";
  ctx.fillText(isVolume ? "海景书房 · 月度事件刊" : "海景书房 · 文章档案", 62, 72);
  ctx.fillStyle = palette.ink;
  ctx.font = `600 56px ${SERIF_STACK}`;
  const title = entry.title || entry.id;
  const chars = Array.from(title);
  let line = "";
  let y = 150;
  for (const char of chars) {
    const next = `${line}${char}`;
    if (ctx.measureText(next).width > 510 && line.length > 0) {
      ctx.fillText(line, 62, y);
      y += 68;
      line = char === " " ? "" : char;
      if (y > 470) break;
    } else {
      line = next;
    }
  }
  if (line && y <= 470) ctx.fillText(line, 62, y);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(62, 558, 180, 4);
  ctx.fillStyle = palette.ink;
  ctx.font = `500 25px ${SANS_STACK}`;
  drawTruncated(ctx, entry.date, 62, 592, 250);
  ctx.fillStyle = palette.ink;
  ctx.font = `400 22px ${SANS_STACK}`;
  const summary = entry.summary || "";
  const words = Array.from(summary);
  let summaryLine = "";
  let summaryY = 672;
  for (const char of words) {
    const next = `${summaryLine}${char}`;
    if (ctx.measureText(next).width > 500 && summaryLine.length > 0) {
      ctx.fillText(summaryLine, 62, summaryY);
      summaryY += 32;
      summaryLine = char === " " ? "" : char;
      if (summaryY > 780) break;
    } else summaryLine = next;
  }
  if (summaryLine && summaryY <= 780) ctx.fillText(summaryLine, 62, summaryY);
  ctx.fillStyle = palette.accent;
  ctx.font = `500 19px ${SANS_STACK}`;
  ctx.fillText("GAUBEE.COM", 62, 830);
}

export function drawBookAtlasSpine(
  canvas: HTMLCanvasElement,
  entry: ShelfEntry,
  cell: { x: number; y: number },
): void {
  const ctx = canvas.getContext("2d")!;
  ctx.save();
  ctx.clearRect(cell.x, cell.y, 192, 720);
  ctx.translate(cell.x, cell.y);
  ctx.beginPath();
  ctx.rect(0, 0, 192, 720);
  ctx.clip();
  drawSpineCell(ctx, entry);
  ctx.restore();
}

export function drawBookAtlasCover(
  canvas: HTMLCanvasElement,
  entry: ShelfEntry,
  cell: { x: number; y: number },
): void {
  const ctx = canvas.getContext("2d")!;
  ctx.save();
  ctx.clearRect(cell.x, cell.y, 640, 880);
  ctx.translate(cell.x, cell.y);
  ctx.beginPath();
  ctx.rect(0, 0, 640, 880);
  ctx.clip();
  drawCoverCell(ctx, entry);
  ctx.restore();
}

export function createSpineTexture(entry: ShelfEntry): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 720;
  drawBookAtlasSpine(canvas, entry, { x: 0, y: 0 });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

export function createCoverTexture(entry: ShelfEntry): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 880;
  drawBookAtlasCover(canvas, entry, { x: 0, y: 0 });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

const DUMMY_PALETTES = ["#7f6b55", "#415149", "#6d4a3b", "#29395a", "#a08163", "#493d33"];

export function createDummySpineAtlas(): { canvas: HTMLCanvasElement; cells: BookAtlasCell[] } {
  const canvas = document.createElement("canvas");
  canvas.width = BOOK_ATLAS.dummy.size;
  canvas.height = BOOK_ATLAS.dummy.size;
  const ctx = canvas.getContext("2d")!;
  const cells: BookAtlasCell[] = [];
  for (let index = 0; index < DUMMY_PALETTES.length; index += 1) {
    const color = DUMMY_PALETTES[index]!;
    const x = index * 128;
    const y = 0;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, 128, 512);
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 128, 512);
    const shade = ctx.createLinearGradient(0, 0, 128, 0);
    shade.addColorStop(0, "rgba(0,0,0,0.28)");
    shade.addColorStop(0.45, "rgba(255,255,255,0.1)");
    shade.addColorStop(1, "rgba(0,0,0,0.28)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 128, 512);
    ctx.fillStyle = "rgba(245,232,206,0.55)";
    ctx.fillRect(18, 58, 92, 2);
    ctx.fillRect(18, 446, 92, 2);
    ctx.save();
    ctx.translate(80, 256);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `500 26px ${SANS_STACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(247,237,214,0.72)";
    ctx.fillText(index % 2 === 0 ? "ARCHIVE" : "FIELD NOTES", 0, 0);
    ctx.restore();
    ctx.restore();
    cells.push({ canvas, size: BOOK_ATLAS.dummy.size, x, y, width: 128, height: 512 });
  }
  return { canvas, cells };
}

export function createDummySpineTextures(): CanvasTexture[] {
  const atlas = createDummySpineAtlas();
  return atlas.cells.map((cell) => {
    const texture = new CanvasTexture(cell.canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.repeat.set(cell.width / cell.size, cell.height / cell.size);
    texture.offset.set(cell.x / cell.size, cell.y / cell.size);
    return texture;
  });
}
