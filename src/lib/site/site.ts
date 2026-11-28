/**
 * 站点级展示常量（单一事实源，SPA 底部状态栏与 SSG 页脚共用）。
 *
 * ICP 备案规范（工信部《非经营性互联网信息服务备案管理办法》）：
 * - 网站底部标注 ICP 备案号，且备案号必须链接到工信部备案管理系统；
 * - 链接新窗口打开，rel 带 noopener noreferrer。
 */

/** 站点展示信息（SEO/GEO 单一事实源） */
export const SITE = {
  /** 站点主域名（canonical / sitemap / RSS / JSON-LD 的绝对 URL 基） */
  origin: "https://gaubee.com",
  /** 站点名 */
  name: "Gaubee",
  /** 阅读站标题（<title> 后缀与 OG site_name） */
  title: "Gaubee · 阅读站",
  /** 站点一句话描述（GEO/SEO 摘要） */
  description: "Gaubee 的文章与短评，关于 Web 开发、技术与生活。",
  /** 作者信息（JSON-LD Person / meta author） */
  author: {
    name: "Gaubee",
    /** 作者主页（当前以 GitHub 作为可验证身份） */
    url: "https://github.com/Gaubee",
    email: "gaubeebangeel@gmail.com",
    x: "https://x.com/gaubeebangeel",
    /** 可验证的外部身份（Person.sameAs / rel=me） */
    sameAs: ["https://github.com/Gaubee", "https://x.com/gaubeebangeel"],
  },
  /** 默认社交分享图（1200×630，static/og-default.jpg） */
  defaultOgImage: "/og-default.jpg",
  /** GitHub 源码仓库 */
  githubUrl: "https://github.com/Gaubee/gaubee.com",
  /** ICP 备案展示 */
  beian: {
    /** 备案号（含主体分号后缀） */
    label: "闽ICP备17026139号-1",
    /** 工信部备案管理系统（备案号规范跳转目标，不可改动） */
    url: "https://beian.miit.gov.cn/",
  },
} as const;

/** 内容页绝对 URL（collection 为 articles/events，stem 为文件名去 .md）。 */
export function contentUrl(collection: string, stem: string): string {
  return `${SITE.origin}/pages/article/${collection}/${encodeURIComponent(stem)}`;
}

/** 标签页绝对 URL。 */
export function tagUrl(tag: string): string {
  return `${SITE.origin}/pages/tags/${encodeURIComponent(tag)}`;
}
