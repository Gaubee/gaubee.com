/**
 * 把同源 SSG 正文文本拆成适合 3D 书页的稳定分页片段。
 *
 * 旧纯文本路径：按 prose 设计，会折叠空白，因此不适合原文呈现代码缩进。
 * 新书册路径必须使用 `extractBookContent` 的结构化 BookBlock；不要再把
 * blocks flatten 成文本后喂给本函数。
 */
export function paginateArticleText(text: string, limit = 680): string[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 680;
  const paragraphs = text
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const pages: string[] = [];
  let page = "";

  for (const paragraph of paragraphs) {
    let remaining = Array.from(paragraph);
    while (remaining.length > 0) {
      const available = safeLimit - Array.from(page).length;
      if (available <= 0) {
        pages.push(page.trim());
        page = "";
        continue;
      }

      let cut = Math.min(available, remaining.length);
      if (cut < remaining.length) {
        const boundary = remaining.slice(0, cut + 1).lastIndexOf(" ");
        if (boundary > cut * 0.65) cut = boundary;
      }
      const part = remaining.slice(0, cut).join("").trim();
      page = page ? `${page}\n\n${part}` : part;
      remaining = remaining.slice(cut);
      while (remaining[0] === " ") remaining.shift();
      if (remaining.length && Array.from(page).length >= safeLimit * 0.88) {
        pages.push(page);
        page = "";
      }
    }
    if (Array.from(page).length >= safeLimit * 0.72) {
      pages.push(page);
      page = "";
    }
  }

  if (page) pages.push(page);
  return pages.length ? pages : ["（这篇文章暂时没有可显示的正文。）"];
}

export { extractBookContent, type BookBlock, type BookLink } from "./book-content";
