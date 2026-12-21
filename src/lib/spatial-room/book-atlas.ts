/**
 * 书册图集管理（2026-12-21）：
 * 书架每本书原先各占独立的书脊/封面画布贴图，18 本书记录 + 假书共产生 42 层纹理数组条目，
 * 触发引擎的纹理显存预算把整套材质（含 2K 家具/地板 PBR）统一降到 512²。
 * 这里把书脊（192×720，10×2/页）、封面（640×880，3×2/页）、假书统一画进 2048² 共享画布，
 * 每本书只是同一画布上的不同 UV 格（repeat/offset），把书册贴图层数从 42 降到个位数，
 * 引擎得以启用 2048² 纹理数组（家具/地板/封面文字恢复原始分辨率）。
 */
import type { ShelfEntry } from "./bookshelf";
import type { Texture } from "./gelatin-materials";
import {
  atlasTextureForCell,
  BOOK_ATLAS,
  createBookAtlasCanvas,
  drawBookAtlasCover,
  drawBookAtlasSpine,
  type BookAtlasCell,
} from "./scene-pages";

export type BookAtlasKind = "spine" | "cover";

interface SlotLocation {
  kind: BookAtlasKind;
  page: number;
  index: number;
}

const PER_PAGE: Record<BookAtlasKind, number> = {
  spine: BOOK_ATLAS.spine.perPage,
  cover: BOOK_ATLAS.cover.perPage,
};

export class BookAtlasManager {
  private readonly pages: Record<BookAtlasKind, HTMLCanvasElement[]> = {
    spine: [],
    cover: [],
  };
  private readonly slots: Record<BookAtlasKind, Map<string, SlotLocation>> = {
    spine: new Map(),
    cover: new Map(),
  };
  private readonly freeSlots: Record<BookAtlasKind, SlotLocation[]> = {
    spine: [],
    cover: [],
  };
  private readonly counters: Record<BookAtlasKind, number> = { spine: 0, cover: 0 };

  private allocate(kind: BookAtlasKind): SlotLocation {
    const recycled = this.freeSlots[kind].pop();
    if (recycled) return recycled;
    const perPage = PER_PAGE[kind];
    const index = this.counters[kind];
    this.counters[kind] = index + 1;
    const page = Math.floor(index / perPage);
    if (!this.pages[kind][page]) this.pages[kind].push(createBookAtlasCanvas());
    return { kind, page, index: index % perPage };
  }

  private cellFor(location: SlotLocation): BookAtlasCell {
    const spec = BOOK_ATLAS[location.kind];
    const col = location.index % spec.cols;
    const row = Math.floor(location.index / spec.cols);
    return {
      canvas: this.pages[location.kind][location.page]!,
      size: BOOK_ATLAS.size,
      x: col * spec.width,
      y: row * spec.height,
      width: spec.width,
      height: spec.height,
    };
  }

  /** 为书册分配（或重绘已有的）图集格并返回带 UV 窗口的贴图。 */
  textureFor(kind: BookAtlasKind, id: string, entry: ShelfEntry): Texture {
    let location = this.slots[kind].get(id);
    if (!location) {
      location = this.allocate(kind);
      this.slots[kind].set(id, location);
    }
    const cell = this.cellFor(location);
    if (kind === "spine") drawBookAtlasSpine(cell.canvas, entry, { x: cell.x, y: cell.y });
    else drawBookAtlasCover(cell.canvas, entry, { x: cell.x, y: cell.y });
    return atlasTextureForCell(cell);
  }

  /** 释放书册占用的格（记录销毁时调用；后续书册复用）。 */
  release(kind: BookAtlasKind, id: string): void {
    const location = this.slots[kind].get(id);
    if (!location) return;
    this.slots[kind].delete(id);
    this.freeSlots[kind].push(location);
  }

  /** 诊断：当前已分配的页数与格数。 */
  stats(): { spinePages: number; coverPages: number; spineCount: number; coverCount: number } {
    return {
      spinePages: this.pages.spine.length,
      coverPages: this.pages.cover.length,
      spineCount: this.slots.spine.size,
      coverCount: this.slots.cover.size,
    };
  }
}
