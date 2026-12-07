//! 设计系统：图标与共享控件。
//!
//! 图标全部是内联 SVG（`stroke="currentColor"`），跟随主题文字色；
//! 不引入图标字体或第三方资源。尺寸档位与设计稿一致：14 / 16 / 18 / 20 / 22 / 28。

use nsh_base::theme;
use nsh_core::element::ImageSrc;
use nsh_core::prelude::*;

/// 首页应用名的局部底衬：只衬文字那一条，不铺满图标区，首页整体仍是壁纸。
/// 亮色白 52% / 暗色近黑（`#0B0D11`）62%：在壁纸实测最亮/最暗底色下
/// 深字与白字仍 ≥4.9:1（AA 4.5:1 之上），同时尽量不把标签画成实心药丸。
pub fn app_label_scrim() -> AdaptiveColor {
    AdaptiveColor::new(
        rgb(0xffffff).to_hsla().opacity(0.52),
        rgb(0x0b0d11).to_hsla().opacity(0.62),
    )
}

/// 骨架占位的填充：比 `theme().muted` 亮一档（对卡片底 1.5:1+），
/// 配合 `animate_pulse()` 表达「仍在加载」，不再像一块缺失的空白。
pub fn skeleton_fill() -> AdaptiveColor {
    AdaptiveColor::new(
        rgb(0xd2d7df).to_hsla(),
        rgb(0x333a48).to_hsla(),
    )
}

/// iOS 26 官方 Dusk 壁纸（1290×2796，随包静态资源）。
const IOS26_DUSK_LIGHT: ImageAsset = asset!("wallpapers/ios26-dusk-light.jpg");
const IOS26_DUSK_DARK: ImageAsset = asset!("wallpapers/ios26-dusk-dark.jpg");

/// iOS 风格壁纸：真实的 iOS 26 Dusk 明暗两套，跟随系统外观切换。
pub fn ios_background() -> impl IntoElement {
    view()
        .absolute()
        .inset_0()
        .overflow_hidden()
        .bg(AdaptiveColor::rgb(0xdfe7f5, 0x060a13))
        .child(when(dark, || {
            image(IOS26_DUSK_DARK)
                .absolute()
                .inset_0()
                .w_full()
                .h_full()
                .object_fit(ResizeMode::Cover)
        }))
        .child(when(
            || !dark(),
            || {
                image(IOS26_DUSK_LIGHT)
                    .absolute()
                    .inset_0()
                    .w_full()
                    .h_full()
                    .object_fit(ResizeMode::Cover)
            },
        ))
        // 很轻的压暗层，保证壁纸亮部上的白字/玻璃材质仍有对比。
        .child(
            view()
                .absolute()
                .inset_0()
                .bg(AdaptiveColor::rgb(0xffffff, 0x000000).opacity(0.04)),
        )
}

/// 彩色应用图标（Kubai Icons，MIT；构建时展开为静态 SVG）。
pub fn kubai_icon(app_id: &str, size: f32) -> impl IntoElement {
    svg(ImageSrc::svg_markup(kubai_svg(app_id)))
        .w(px(size))
        .h(px(size))
        .flex_shrink_0()
}

/// 图标外面的玻璃底座：半透明材质 + 背景模糊 + 1px 高光边。
/// Android 上用半透明实底 + 边框，避免 backdrop blur 带来的 GPU 压力。
pub fn app_icon_tile(app_id: &str, tile: f32, icon: f32) -> impl IntoElement {
    #[cfg(target_os = "android")]
    {
        return view()
            .w(px(tile))
            .h(px(tile))
            .items_center()
            .justify_center()
            .rounded(px(tile * 0.28))
            .squircle()
            .bg(AdaptiveColor::rgb(0xffffff, 0x0e1219).opacity(0.72))
            .dark(|s| s.bg(AdaptiveColor::rgb(0x0e1219, 0x0e1219).opacity(0.55)))
            .border_1()
            .border_color(AdaptiveColor::rgb(0xffffff, 0xffffff).opacity(0.55))
            .dark(|s| s.border_color(AdaptiveColor::rgb(0xffffff, 0xffffff).opacity(0.12)))
            .child(kubai_icon(app_id, icon));
    }
    #[cfg(not(target_os = "android"))]
    {
        view()
            .w(px(tile))
            .h(px(tile))
            .items_center()
            .justify_center()
            .rounded(px(tile * 0.28))
            .squircle()
            .bg(AdaptiveColor::rgb(0xffffff, 0x0e1219).opacity(0.56))
            .dark(|s| s.bg(AdaptiveColor::rgb(0x0e1219, 0x0e1219).opacity(0.42)))
            .border_1()
            .border_color(AdaptiveColor::rgb(0xffffff, 0xffffff).opacity(0.62))
            .dark(|s| s.border_color(AdaptiveColor::rgb(0xffffff, 0xffffff).opacity(0.14)))
            .glass_effect(nsh_core::GlassEffect::Regular)
            .glass_tint_color(AdaptiveColor::rgb(0xffffff, 0x1b2230).opacity(0.26))
            .backdrop_blur(px(12.0))
            .backdrop_contrast(2.0)
            .backdrop_brightness(0.8)
            .dark(|s| s.backdrop_contrast(1.2).backdrop_brightness(0.8))
            .shadow_sm()
            .child(kubai_icon(app_id, icon))
    }
}

/// app id → 静态 Kubai SVG。生成脚本见 `scripts/fetch-kubai-icons.mjs`。
fn kubai_svg(app_id: &str) -> &'static str {
    match app_id {
        "x-video-download" => include_str!("../assets/kubai/x-video-download.svg"),
        "stars-search" => include_str!("../assets/kubai/stars-search.svg"),
        "star-at" => include_str!("../assets/kubai/star-at.svg"),
        "stale-check" => include_str!("../assets/kubai/stale-check.svg"),
        "star-browse" => include_str!("../assets/kubai/star-browse.svg"),
        "star-timeline" => include_str!("../assets/kubai/star-timeline.svg"),
        "stars-drift" => include_str!("../assets/kubai/stars-drift.svg"),
        "youtube-download" => include_str!("../assets/kubai/youtube-download.svg"),
        "deps-why" => include_str!("../assets/kubai/deps-why.svg"),
        "deps-digest" => include_str!("../assets/kubai/deps-digest.svg"),
        "tech-adoption" => include_str!("../assets/kubai/tech-adoption.svg"),
        "x-search" => include_str!("../assets/kubai/x-search.svg"),
        "x-top-authors" => include_str!("../assets/kubai/x-top-authors.svg"),
        "star-x-cross" => include_str!("../assets/kubai/star-x-cross.svg"),
        "llm-mem-fit" => include_str!("../assets/kubai/llm-mem-fit.svg"),
        "terminal" => include_str!("../assets/kubai/terminal.svg"),
        "github" => include_str!("../assets/kubai/github-repos.svg"),
        "github-repos" => include_str!("../assets/kubai/github-repos.svg"),
        "github-files" => include_str!("../assets/kubai/github-files.svg"),
        "github-issues" => include_str!("../assets/kubai/github-issues.svg"),
        "github-edit" => include_str!("../assets/kubai/github-files.svg"),
        "settings" => include_str!("../assets/kubai/settings.svg"),
        "home" => include_str!("../assets/kubai/home.svg"),
        "search" => include_str!("../assets/kubai/search.svg"),
        _ => include_str!("../assets/kubai/settings.svg"),
    }
}

/// 超椭圆圆角（Apple continuous corners）：所有卡片/按钮的圆角都走它。
pub trait Squircle: Sized {
    fn squircle(self) -> Self;
}

impl<T: Styled> Squircle for T {
    fn squircle(self) -> Self {
        self.border_curve(BorderCurve::Continuous)
    }
}

/// iOS 26 Liquid Glass 容器：新版系统用原生材质，其余平台自动回退到
/// `backdrop-filter` 高斯模糊 + 半透明底色（不是纯色块）。
pub trait Glass: Sized {
    /// 卡片/面板：半透明底 + 边框 + 高斯模糊。
    fn glass(self) -> Self;
    /// 导航条/悬浮栏：只保留材质与模糊，边框由调用方决定。
    fn glass_bar(self) -> Self;
    /// 输入框/小控件：更薄的一层半透明材质。
    fn glass_field(self) -> Self;
    /// 壁纸上的实体化玻璃卡：填充提到 88%，让卡片内的次级文字在
    /// 任意壁纸（深紫/灰墙/高光）上都稳定达到 AA；模糊与对比度仍按
    /// 项目毛玻璃标准固定搭配（不是纯色块）。
    fn glass_surface(self) -> Self;
}

impl<T: Styled> Glass for T {
    fn glass(self) -> Self {
        self.glass_bar()
            .border_1()
            .border_color(AdaptiveColor::rgb(0xffffff, 0xffffff).opacity(0.58))
            .dark(|s| s.border_color(AdaptiveColor::rgb(0xffffff, 0xffffff).opacity(0.14)))
    }

    fn glass_surface(self) -> Self {
        // 首页壁纸明暗跨度大（实测亮色壁纸亮度 0.00–0.80、暗色 0.00–0.68），
        // 62% 的普通玻璃会把次级文字压到 2.1–2.9:1。这里固定 88% 填充：
        // 亮色白 / 暗色 card 色，配合 secondary_foreground；按渲染截图实测
        // （glyph 核心 vs 卡片填充色），次级文字最差 ≥6.5:1（亮色最亮壁纸处
        // 的收藏卡 6.62:1，暗色最亮处 7.29:1）。左右卡片与搜索框一致。
        // 仍保留 12% 透明度透出壁纸，并沿用标准 blur + contrast/brightness
        // 搭配，不是纯色实心块。
        self.bg(AdaptiveColor::rgb(0xffffff, 0x15181f).opacity(0.88))
            .border_1()
            .border_color(AdaptiveColor::rgb(0xffffff, 0xffffff).opacity(0.58))
            .dark(|s| s.border_color(AdaptiveColor::rgb(0xffffff, 0xffffff).opacity(0.16)))
            .glass_effect(nsh_core::GlassEffect::Regular)
            .glass_tint_color(AdaptiveColor::rgb(0xffffff, 0x1b2230).opacity(0.16))
            .backdrop_blur(px(16.0))
            .backdrop_contrast(2.0)
            .backdrop_brightness(0.8)
            .dark(|s| s.backdrop_contrast(1.2).backdrop_brightness(0.8))
    }

    fn glass_bar(self) -> Self {
        self.bg(AdaptiveColor::rgb(0xffffff, 0x15181f).opacity(0.62))
            // 暗色应用页是 #0B0D11 平底：填充按项目毛玻璃标准取 card ≈70%，
            // 让卡片与背景拉开层次；原生 Liquid Glass 平台用材质本身兜底。
            .dark(|s| s.bg(AdaptiveColor::rgb(0x15181f, 0x15181f).opacity(0.70)))
            .glass_effect(nsh_core::GlassEffect::Regular)
            .glass_tint_color(AdaptiveColor::rgb(0xffffff, 0x1b2230).opacity(0.24))
            .backdrop_blur(px(16.0))
            .backdrop_contrast(2.0)
            .backdrop_brightness(0.8)
            .dark(|s| s.backdrop_contrast(1.2).backdrop_brightness(0.8))
    }

    fn glass_field(self) -> Self {
        self.bg(AdaptiveColor::rgb(0xffffff, 0x1c2029).opacity(0.52))
            // 输入框在卡片之上：同样是不透明主题底上的小控件，暗色取
            // secondary ≈62%，比卡片再亮一档，保证描边内也能看清。
            .dark(|s| s.bg(AdaptiveColor::rgb(0x1c2029, 0x1c2029).opacity(0.62)))
            .glass_effect(nsh_core::GlassEffect::Regular)
            .glass_tint_color(AdaptiveColor::rgb(0xffffff, 0x1b2230).opacity(0.16))
            .backdrop_blur(px(12.0))
            .backdrop_contrast(1.6)
            .backdrop_brightness(0.9)
            .dark(|s| s.backdrop_contrast(1.15).backdrop_brightness(0.85))
    }
}

/// 24×24 视框的线性图标标记。
pub fn icon(name: &str) -> &'static str {
    match name {
        "home" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>"#
        }
        "search" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>"#
        }
        "settings" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M2 14h4"/><path d="M10 8h4"/><path d="M18 16h4"/></svg>"#
        }
        "chevron-left" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>"#
        }
        "chevron-right" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>"#
        }
        "chevron-down" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>"#
        }
        "download" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>"#
        }
        "play" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 3 20 12 6 21 6 3"/></svg>"#
        }
        "bookmark" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>"#
        }
        "hash" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="4" x2="20" y1="9" y2="9"/><line x1="4" x2="20" y1="15" y2="15"/><line x1="10" x2="8" y1="3" y2="21"/><line x1="16" x2="14" y1="3" y2="21"/></svg>"#
        }
        "archive" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>"#
        }
        "grid" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg>"#
        }
        "activity" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>"#
        }
        "trending" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>"#
        }
        "branch" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>"#
        }
        "compare" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M11 18H8a2 2 0 0 1-2-2V9"/></svg>"#
        }
        "target" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>"#
        }
        "at" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/></svg>"#
        }
        "users" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>"#
        }
        "link" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>"#
        }
        "cpu" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2"/><path d="M15 20v2"/><path d="M2 15h2"/><path d="M2 9h2"/><path d="M20 15h2"/><path d="M20 9h2"/><path d="M9 2v2"/><path d="M9 20v2"/></svg>"#
        }
        "repo" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>"#
        }
        "file" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>"#
        }
        "folder" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>"#
        }
        "issue" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>"#
        }
        "clock" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>"#
        }
        "star" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>"#
        }
        "refresh" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>"#
        }
        "check" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>"#
        }
        "x" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>"#
        }
        "alert" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>"#
        }
        "inbox" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>"#
        }
        "shield" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg>"#
        }
        "arrow-right" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>"#
        }
        "external" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>"#
        }
        "copy" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>"#
        }
        "filter" => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>"#
        }
        _ => {
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/></svg>"#
        }
    }
}

/// 一个 24×24 视框、按 `size` 渲染的线性图标。
pub fn icon_at(name: &str, size: f32) -> impl IntoElement {
    svg(ImageSrc::svg_markup(icon(name)))
        .w(px(size))
        .h(px(size))
        .flex_shrink_0()
}

/// 图标按钮：44×44 热区（设计稿的触控下限）。
pub fn icon_button(name: &'static str, size: f32) -> impl IntoElement {
    view()
        .w(px(44.0))
        .h(px(44.0))
        .items_center()
        .justify_center()
        .rounded(px(8.0))
        .active(|s| s.opacity(0.6))
        .child(icon_at(name, size))
}

/// 空态：图标 + 标题 + 说明。
pub fn empty_state(
    icon_name: &'static str,
    title: impl IntoReactive<SharedString>,
    body: impl IntoReactive<SharedString>,
) -> impl IntoElement {
    view()
        .flex_col()
        .items_center()
        .justify_center()
        .gap_2()
        .p_8()
        .child(
            view()
                .w(px(48.0))
                .h(px(48.0))
                .items_center()
                .justify_center()
                .rounded(px(24.0))
                .bg(move || theme().muted)
                .text_color(move || theme().muted_foreground)
                .child(icon_at(icon_name, 22.0)),
        )
        .child(
            text(title)
                .text_size(px(15.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(
            text(body)
                .text_size(px(12.0))
                .text_color(move || theme().muted_foreground),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_app_has_a_resolved_kubai_icon() {
        for app in crate::apps::APPS {
            let svg = kubai_svg(app.id);
            assert!(svg.starts_with("<svg"), "{} has no SVG", app.id);
            assert!(
                !svg.contains("color-mix") && !svg.contains("var(--ki"),
                "{} still has CSS color expressions",
                app.id
            );
            assert!(
                !svg.contains("currentColor"),
                "{} still has currentColor",
                app.id
            );
        }
    }

    #[test]
    fn unknown_app_falls_back_to_an_icon() {
        assert!(kubai_svg("not-an-app").starts_with("<svg"));
    }
}
