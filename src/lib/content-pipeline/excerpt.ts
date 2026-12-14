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
 * 8. 合并空白，按 max 截断；**真的截断时补「…」**（不补会让读者以为句子写完了，
 *    视觉复核 P0 就是这么发现的：导语停在「…更具适应性的人工」）
 *
 * 截断口径统一在 160（P0 修复）：调用方不要再二次 `.slice(0,160)`。
 * 之前是 `createExcerpt` 出 180 字、`load-content.ts` / 文章页再 `.slice(0,160)`，
 * 双重截断既丢省略号又按字切在词中间。
 */
const EXCERPT_MAX = 160;
/**
 * 句末标点（截断时由「…」取代，避免出现「。…」/「.…」这类叠用）。
 * 必须同时包含中文句末标点与 ASCII 句点：英文正文（含代码/URL 片段）在
 * 「.」处截断时若漏掉它，就会输出 `history.…` 这种形态（实测 144/1534 篇）。
 */
const SENTENCE_END = /[。！？!?.]/;
/** 省略号沿用中文单字符「…」，不占额外视觉宽。 */
const ELLIPSIS = "…";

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
/**
 * X 归档里需要整体丢弃的 div。
 *
 * 按 class **token** 匹配，不要求 token 出现在 class 开头，
 * 也不要求 class 顺序固定：实际数据里会出现
 * `class="x-arch-quote-text x-arch-quote-orig"`（引用帖原文）。
 * 旧实现用 `class="x-arch-quote-orig"` 字面量，导致引用帖中英重复。
 */
const X_ARCH_DROP_DIV_TOKENS = [
  "x-arch-orig",
  "x-arch-quote-orig",
  "x-arch-media",
  "x-arch-head",
  "x-arch-quote-head",
  "x-arch-meta",
  "x-arch-thread-sep",
] as const;

/** 读取一个 div 开标签的 class 值（支持单/双引号）。 */
function classAttributeOf(tag: string): string | null {
  const match = tag.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  return match ? (match[1] ?? match[2] ?? "") : null;
}

/** class 值是否包含目标 token（按空白切分，避免子串误伤）。 */
function hasClassToken(classValue: string, token: string): boolean {
  return classValue.trim().split(/\s+/).includes(token);
}

/**
 * 删除带指定 class token 的 div 块（含嵌套 div）。
 *
 * 用简单的深度扫描而不是非贪婪正则：X 归档的 media/quote 块会嵌套 div，
 * 非贪婪 `.*?</div>` 会在第一个内层闭合处截断，留下残余结构标签。
 */
function stripDivBlocksWithClassToken(markdown: string, token: string): string {
  const openRe = /<div\b[^>]*>/gi;
  let result = "";
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = openRe.exec(markdown))) {
    if (match.index < cursor) continue;
    const classValue = classAttributeOf(match[0]);
    if (!classValue || !hasClassToken(classValue, token)) continue;

    let depth = 1;
    const tagRe = /<\/?div\b[^>]*>/gi;
    tagRe.lastIndex = openRe.lastIndex;
    let end = -1;
    let tag: RegExpExecArray | null;
    while ((tag = tagRe.exec(markdown))) {
      if (/^<\//.test(tag[0])) depth -= 1;
      else depth += 1;
      if (depth === 0) {
        end = tagRe.lastIndex;
        break;
      }
    }
    if (end < 0) continue;

    result += `${markdown.slice(cursor, match.index)} `;
    cursor = end;
    openRe.lastIndex = end;
  }

  return cursor === 0 ? markdown : `${result}${markdown.slice(cursor)}`;
}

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
  let out = markdown.replace(/<video[\s\S]*?<\/video>/gi, " ");
  for (const token of X_ARCH_DROP_DIV_TOKENS) {
    out = stripDivBlocksWithClassToken(out, token);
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
    // 保留 HTML 数字实体的 `#`（&#39; / &#x1F600;），留给 truncate 一次解码；
    // 其余行内 #/markdown 符号照旧清理。
    .replace(/(?<!&)#/g, " ")
    .replace(/[>*_`~]/g, " ")
    // 残留管道符（表格行被行级过滤后，行内 | 仍可能出现）
    .replace(/\|/g, " ")
    // 折叠空白，去首尾标点与连接符
    .replace(/\s+/g, " ")
    /*
     * `<br>` 变成空格后会拆断裸 URL（视觉终检 P2：「https:// groups.google.com」
     * 在 SERP/头版里带空格，点不开）。协议头后面的空白拼回去；只处理协议形态，
     * 避免误伤「www. 站点」这类正常空格。
     */
    .replace(/((?:https?|ftp):\/\/|mailto:)\s+/gi, "$1")
    .replace(/^[\s·•,，、;；:：\-–—]+/, "")
    .trim();

  // CJK 标点两侧空白归一（见 normalizeCjkSpacing 说明）
  const normalized = normalizeCjkSpacing(cleaned);

  /*
   * 空摘要兜底（复核 P2）：正文全是图片/表格/代码时，清理后可能只剩空串。
   * 返回空串会让 SERP 描述与列表摘要整段消失，这里给一句可读的静态兜底。
   */
  if (!normalized) return "（这篇内容的正文以图表与代码为主，展开阅读查看全文。）";

  return truncate(normalized, max);
}

/**
 * 去掉 CJK 标点两侧被「替换成空格」的残留空白（视觉终检 P1-2）。
 *
 * 背景：清理 `**`、`#`、HTML 标签时统一替换成空格，随后折叠空白，于是
 * 中文句子里出现「摘要： 本文」「(AiNeuron) 、」「前文 ，后文」这种形态
 * —— 60/63 篇头版 dek 命中。渲染后逗号还可能被推到行首（断行点落在
 * 「空格 + ，」之间）。
 *
 * 规则（只动全角标点，不碰 ASCII 标点与西文词间空格）：
 * - 收尾/闭合类（，。！？；：、）】》」』〕〉…）：**前面**不留空白
 * - 开启类（（【《「『〔〈）：**后面**不留空白
 * - 全角冒号：两侧都不留（「摘要： 本文」→「摘要：本文」）
 *
 * 归一后仍可能留下「前文  后文」这类双空格，交给 truncate 前的原文本
 * 已折叠过，故这里不再重复收拢（避免把西文句子间的空格也吃掉）。
 */
function normalizeCjkSpacing(text: string): string {
  if (!text) return text;
  const closing = "，。！？；：、）】》」』〕〉…";
  const opening = "（【《「『〔〈";
  const escape = (chars: string) => chars.replace(/[\\^\]-]/g, "\\$&");
  let out = text;
  // 收尾类之前、开启类之后：去掉空白
  out = out.replace(new RegExp(`[\\t\\n\\r ]+([${escape(closing)}])`, "gu"), "$1");
  out = out.replace(new RegExp(`([${escape(opening)}])[\\t\\n\\r ]+`, "gu"), "$1");
  // 全角冒号之后也去空白（「摘要： 本文」）
  out = out.replace(/：[ \t\n\r]+/g, "：");
  return out.trim();
}

/**
 * 常见命名实体。只做一次受控解码：不递归、不把解码结果再当 HTML 解析。
 * 输出最终由 Svelte 文本节点转义，因此 `&lt;tag&gt;` → `<tag>` 只作为可见文本。
 */
const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  copy: "©",
  deg: "°",
  divide: "÷",
  emsp: " ",
  ensp: " ",
  gt: ">",
  hellip: "…",
  laquo: "«",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  middot: "·",
  nbsp: " ",
  ndash: "–",
  plusmn: "±",
  quot: '"',
  raquo: "»",
  rdquo: "”",
  reg: "®",
  rsquo: "’",
  thinsp: " ",
  times: "×",
  trade: "™",
};

/** 对纯文本做一次 HTML 实体解码（数字实体 + 常见命名实体）。 */
export function decodeHtmlEntitiesOnce(text: string): string {
  return text.replace(
    /&(#(?:[xX][0-9a-fA-F]+|\d+)|[a-zA-Z][a-zA-Z0-9]+);/g,
    (match, body: string) => {
      if (body.startsWith("#")) {
        const hex = body[1] === "x" || body[1] === "X";
        const codePoint = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
        if (
          !Number.isInteger(codePoint) ||
          codePoint <= 0 ||
          codePoint > 0x10ffff ||
          (codePoint >= 0xd800 && codePoint <= 0xdfff)
        ) {
          return match;
        }
        return String.fromCodePoint(codePoint);
      }
      return NAMED_HTML_ENTITIES[body.toLowerCase()] ?? match;
    },
  );
}

/**
 * 按 max 截断并在末尾补「…」。
 *
 * 三个要点（P0 / 视觉复核）：
 * 1. 只有「真的发生了截断」才补省略号 —— 短于上限的摘要保持原样。
 * 2. 预留 1 个字符给省略号，避免最终长度超过 max。
 * 3. 尽量在标点或空格处断开，不要把一个词/一个括号词组切断；
 *    找不到合适边界时才硬切（中文没有空格，边界允许是「，。、；：」等）。
 *
 * 解码放在这里而不是 createExcerpt 内：preview / 正文摘要都经过 truncate，
 * 恰好一次；不会对已解码的 `&amp;` 再解码成 `&`。
 */
export function truncate(text: string, max: number): string {
  const decoded = decodeHtmlEntitiesOnce(text);
  if (decoded.length <= max) return decoded;
  const budget = Math.max(1, max - ELLIPSIS.length);
  const head = decoded.slice(0, budget);
  // 从后往前找最近的断句点（最多回退 1/3 预算，避免摘要被削得过短）
  const breakpoints = /[，。、；：！？,;:.!?）)」』】\s]/;
  const minKeep = Math.max(1, Math.floor((budget * 2) / 3));
  let cut = head.trimEnd();
  for (let index = head.length - 1; index >= minKeep; index -= 1) {
    if (breakpoints.test(head[index])) {
      // 句末标点直接由省略号取代（避免「。…」叠用）；
      // 句中标点保留，省略号紧跟其后。
      const ch = head[index];
      cut = SENTENCE_END.test(ch)
        ? head.slice(0, index).trimEnd()
        : head.slice(0, index + 1).trimEnd();
      break;
    }
  }
  // 单一出口：无论走哪条分支（含「找不到断点时硬切」），都清掉结尾可能残留的
  // 句末标点与既有省略号，再由下面统一补一个省略号。
  return `${stripTrailingSentenceEnd(cut)}${ELLIPSIS}`;
}

/** 去掉结尾多余的句末标点与已有省略号（配合统一收尾用）。 */
function stripTrailingSentenceEnd(text: string): string {
  // 顺序很重要：每轮先 trimEnd 再剥句末标点、再剥原有省略号。
  // 原文常是 `…。<br>` 这类形态——清理 HTML 后留下「。 」，若先剥标点就会
  // 被尾随空格挡住；多轮直到尾部稳定（原文「……」结尾也靠这个收敛）。
  let out = text;
  for (let round = 0; round < 4; round += 1) {
    const next = out
      .trimEnd()
      .replace(/[。！？!?.]+$/u, "")
      .trimEnd()
      .replace(/\u2026+$/u, "")
      .trimEnd();
    if (next === out) break;
    out = next;
  }
  return out;
}
