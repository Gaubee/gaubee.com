<!--
	MastheadFooter：报纸页脚（版权 + MiSans 字体署名 + ICP 备案）。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：自托管 MiSans 并要求在软件中注明
	   「使用了 MiSans 字体」——这是小米字体许可的硬性条款。
	2. ICP 备案号必须链接工信部备案管理系统（见 $lib/site/site.ts）。
-->
<script lang="ts">
  import { SITE } from "$lib/site/site";
</script>

<footer class="paper-footer">
  <div class="footer-line">
    © {SITE.author.name} · 内容存于 GitHub，构建时静态生成
  </div>
  <div class="footer-line">
    字体：MiSans（小米科技有限责任公司，免费商用许可） ·
    <a href="/feed.xml">RSS</a> ·
    <a href="/llms.txt">llms.txt</a> ·
    <a href="/sitemap.xml">Sitemap</a> ·
    <a href={SITE.githubUrl} rel="noopener noreferrer" target="_blank">源码</a>
  </div>
  <div class="footer-line">
    <a href={SITE.beian.url} target="_blank" rel="noopener noreferrer">{SITE.beian.label}</a>
  </div>
</footer>
