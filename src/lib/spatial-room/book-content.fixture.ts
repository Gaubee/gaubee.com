/**
 * 真实文章正文 fixture（2026-12-14）。
 *
 * 结构对齐生产 SSG：`.read-body`、Shiki `.line` 代码块、`.table-block` 表格、
 * `<picture>` 图片、`.x-arch-orig` 隐藏原文，以及外链/内链/危险 scheme 的混合。
 */
const FAMILY_EMOJI = "\u{1F469}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}";

export const BOOK_CONTENT_BASE = "https://example.com/articles/post/";

export const BOOK_UNICODE_TEXT = `Unicode：𠮷野家 · café · ${FAMILY_EMOJI} · 不换行空格`;

export const BOOK_CONTENT_HTML = `
<div class="read-body" data-syntax-theme="gaubee" data-reader-media>
  <h2 id="lead">计算时间 <a href="https://example.com/topic">外部</a></h2>
  <p class="has-dropcap"><span class="dropcap">异</span>步编程，<strong>本质</strong>就是要充分利用时间。 <a href="../guide">内链</a><a href="javascript:alert(1)">坏链</a></p>
  <p>图片段落 <img src="/media/a.png" alt="示意图" width="640" height="360"> 后续文字</p>
  <p><a href="/gallery"><img src="/media/linked.png" alt="相册" width="320" height="180"></a></p>
  <p><img src="javascript:alert(1)" alt="坏图"></p>
  <figure><picture><source type="image/avif" srcset="/media/p.avif"><img src="/media/p.png" alt="照片" width="1200" height="675"></picture><figcaption>图注</figcaption></figure>
  <blockquote><p>引用<strong>强调</strong>。</p></blockquote>
  <ul>
    <li>项目一 <a href="//cdn.example.com/x">链接</a></li>
    <li>项目二<ul><li>嵌套</li></ul></li>
  </ul>
  <ol><li>步骤一</li><li>步骤二</li></ol>
  <div class="code-block" data-lang="ts"><span class="code-lang" aria-hidden="true">ts</span><div class="read-scroll"><pre class="shiki"><code><span class="line">const x = 1;</span>
<span class="line">  return x;</span></code></pre></div></div>
  <div class="table-block"><div class="read-scroll"><table><thead><tr><th>列 A</th><th>列 B</th></tr></thead><tbody><tr><td>值 1</td><td><a href="/x">值 2</a></td></tr><tr><td colspan="2">合并</td></tr></tbody></table></div></div>
  <hr>
  <script>window.__bookContentExecuted = true;</script>
  <style>.read-body { color: red; }</style>
  <div class="x-arch-orig">原文 <img src="/media/orig.png" alt="旧图"></div>
  <p>Unicode：𠮷野家 · café · ${FAMILY_EMOJI} ·&nbsp;不换行空格</p>
  <div>尾部段落</div>
</div>`;
