//! 设计系统：图标与共享控件。
//!
//! 图标全部是内联 SVG（`stroke="currentColor"`），跟随主题文字色；
//! 不引入图标字体或第三方资源。尺寸档位与设计稿一致：14 / 16 / 18 / 20 / 22 / 28。

use nsh_base::theme;
use nsh_core::element::ImageSrc;
use nsh_core::prelude::*;

/// iOS 风格壁纸：浅色是晨曦蓝紫，深色是夜景靛蓝，后面再叠三团柔光。
/// Android 上不做大半径模糊（低端 GPU 会掉帧/闪退），只保留渐变与无模糊柔光。
pub fn ios_background() -> impl IntoElement {
    #[cfg(target_os = "android")]
    {
        return view()
            .absolute()
            .inset_0()
            .overflow_hidden()
            .bg_linear_to_b()
            .gradient_from(AdaptiveColor::rgb(0xe8f1ff, 0x060a13))
            .gradient_via(AdaptiveColor::rgb(0xf6efff, 0x0d1220))
            .gradient_to(AdaptiveColor::rgb(0xfff4ec, 0x181124))
            .child(soft_blob(
                -60.0,
                -50.0,
                230.0,
                AdaptiveColor::rgb(0x9cc4ff, 0x1e3a8a).opacity(0.35),
            ))
            .child(soft_blob(
                40.0,
                -80.0,
                260.0,
                AdaptiveColor::rgb(0xffc9e5, 0x7a1e52).opacity(0.28),
            ));
    }
    #[cfg(not(target_os = "android"))]
    {
        view()
            .absolute()
            .inset_0()
            .overflow_hidden()
            .bg_linear_to_b()
            .gradient_from(AdaptiveColor::rgb(0xe8f1ff, 0x060a13))
            .gradient_via(AdaptiveColor::rgb(0xf6efff, 0x0d1220))
            .gradient_to(AdaptiveColor::rgb(0xfff4ec, 0x181124))
            .child(blob(
                -70.0,
                -50.0,
                250.0,
                AdaptiveColor::rgb(0x9cc4ff, 0x1e3a8a).opacity(0.52),
            ))
            .child(blob(
                40.0,
                -80.0,
                280.0,
                AdaptiveColor::rgb(0xffc9e5, 0x7a1e52).opacity(0.42),
            ))
            .child(blob(
                -120.0,
                80.0,
                330.0,
                AdaptiveColor::rgb(0xcdbbff, 0x3b1d6e).opacity(0.34),
            ))
    }
}

/// 一团柔光。`top` / `right` 是相对父级的位置；负值表示伸出屏幕。
#[cfg(not(target_os = "android"))]
fn blob(top: f32, right: f32, size: f32, color: AdaptiveColor) -> impl IntoElement {
    view()
        .absolute()
        .top(px(top))
        .right(px(right))
        .w(px(size))
        .h(px(size))
        .rounded(px(size / 2.0))
        .bg(color)
        .blur(px(size * 0.28))
}

/// Android：用径向渐变代替 blur，颜色向外透明。
#[cfg(target_os = "android")]
fn soft_blob(top: f32, right: f32, size: f32, color: AdaptiveColor) -> impl IntoElement {
    view()
        .absolute()
        .top(px(top))
        .right(px(right))
        .w(px(size))
        .h(px(size))
        .rounded(px(size / 2.0))
        .bg_radial()
        .gradient_from(color)
        .gradient_to(AdaptiveColor::TRANSPARENT)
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
            .dark(|s| s.backdrop_contrast(0.8).backdrop_brightness(1.2))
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
        "github-repos" => include_str!("../assets/kubai/github-repos.svg"),
        "github-files" => include_str!("../assets/kubai/github-files.svg"),
        "github-issues" => include_str!("../assets/kubai/github-issues.svg"),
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
