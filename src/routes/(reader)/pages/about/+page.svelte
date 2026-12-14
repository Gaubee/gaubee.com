<script lang="ts">
  import { jsonLdHtml } from "$lib/seo/schema";
  import { SITE } from "$lib/site/site";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";

  const canonical = `${SITE.origin}/pages/about`;
  const structuredData = jsonLdHtml({
    "@context": "https://schema.org",
    "@type": "AboutPage",
    name: "关于 Gaubee",
    url: canonical,
    description: "Gaubee 的个人站点：Web 开发、浏览器技术、AI 与日常观察。",
    inLanguage: "zh-CN",
    mainEntity: {
      "@type": "Person",
      name: SITE.author.name,
      url: SITE.author.url,
      email: SITE.author.email,
      sameAs: [...SITE.author.sameAs],
    },
    // 与 WebSite 节点的 @id 一致（见 $lib/seo/schema 的 WEBSITE_ID 注释）
    isPartOf: { "@type": "WebSite", "@id": `${SITE.origin}/#website` },
  });
</script>

<svelte:head>
  <title>关于 · Gaubee</title>
  <meta name="description" content="Gaubee 的个人站点：Web 开发、浏览器技术、AI 与日常观察。" />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="关于 · Gaubee" />
  <meta property="og:description" content="Gaubee 的个人站点：Web 开发、浏览器技术、AI 与日常观察。" />
  <meta property="og:url" content={canonical} />
  {@html structuredData}
</svelte:head>

<h1 class="visually-hidden">关于</h1>

<section class="front-kicker">
  <span>关于 · Gaubee</span>
  <a href="/"><ReadingIcon name="arrow-left" />返回头版</a>
</section>

<div class="read-body about-page">
  <h2>关于本站</h2>
  <p>
    这里是 {SITE.author.name} 的个人站点，记录 Web 开发、浏览器技术、AI 工程与日常观察。
    内容以工程笔记、基准实验与每日信号为主，尽量保留原始材料与可复核的证据链。
  </p>

  <h2>内容形态</h2>
  <ul>
    <li><strong>文章</strong>：长文与工程研究，包含设计取舍、基准数据与实现细节。</li>
    <li><strong>短评</strong>：按时间归档的日报、动态与想法，保留原始链接与上下文。</li>
  </ul>
  <p>
    所有内容以 Markdown 存于 GitHub，构建时静态生成；历史版本可追溯，每篇详情页都提供
    原始 Markdown 入口，便于机器读取与引用。
  </p>

  <h2>站点</h2>
  <ul>
    <li><a href="/">头版</a>：头条长文、最新短评与侧栏索引。</li>
    <li><a href="/pages">全部内容</a>：全部文章与短评，按时间倒序，50 条/页。</li>
    <li><a href="/pages/archive">归档</a>：按年月浏览全部内容。</li>
    <li><a href="/pages/tags">标签</a>：按主题查找。</li>
    <li><a href="/feed.xml">RSS</a> · <a href="/llms.txt">llms.txt</a> · <a href="/sitemap.xml">Sitemap</a></li>
  </ul>

  <h2>字体</h2>
  <p>
    本站正文与界面使用 <strong>MiSans</strong> 字体（小米科技有限责任公司提供，免费商用许可），
    以自托管子集形式分发，按需加载。
  </p>

  <h2>联系</h2>
  <p>
    GitHub：<a href={SITE.author.url} rel="me">{SITE.author.name}</a> ·
    <a href={SITE.githubUrl}>gaubee.com 源码与内容仓库</a><br />
    X（Twitter）：<a href={SITE.author.x} rel="me">@gaubeebangeel</a><br />
    邮箱：<a href={`mailto:${SITE.author.email}`}>{SITE.author.email}</a>
  </p>
</div>
