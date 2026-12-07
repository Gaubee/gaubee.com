//! 视频下载：X / YouTube 共用的输入、媒体摘要、档位与进度面板。
//!
//! 业务闭包（解析 / 下载 / 重置）留在 `lib.rs`，本模块只做状态呈现，
//! 这样平台差异和 Tokio/Web 调度不会被带进视图。

use std::rc::Rc;

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine::model::{Format, MediaInfo, Source, human_duration, recommend_format};
use crate::ui::{Glass, Squircle, empty_state, icon_at};

const MONO: &str = "SF Mono, Menlo, Consolas, monospace";

/// 视频页的全部状态与动作。
#[derive(Clone)]
pub struct VideoView {
    pub url: Signal<String>,
    pub busy: Signal<bool>,
    pub failed: Signal<bool>,
    /// 本次失败是否由空输入触发（提交时定格，不随输入框内容漂移）。
    pub empty_prompt: Signal<bool>,
    pub status: Signal<String>,
    pub info: Signal<Option<MediaInfo>>,
    pub downloading: Signal<Option<String>>,
    pub progress: Signal<Option<(u64, Option<u64>)>>,
    pub saved: Signal<String>,
    pub parse: Rc<dyn Fn()>,
    pub reset: Rc<dyn Fn()>,
    pub download: Rc<dyn Fn(Format)>,
}

fn desktop() -> bool {
    window().width.0 >= 1024.0
}

/// 百分比：没有总大小时退回 0（进度文案仍会显示已下载 MB）。
fn percent(done: u64, total: Option<u64>) -> f64 {
    match total {
        Some(total) if total > 0 => (done as f64 / total as f64).clamp(0.0, 1.0),
        _ => 0.0,
    }
}

fn progress_label(progress: Option<(u64, Option<u64>)>) -> String {
    let Some((done, total)) = progress else {
        return "准备中…".into();
    };
    let mb = done as f64 / 1024.0 / 1024.0;
    match total {
        Some(total) if total > 0 => format!(
            "{:.0}% · {:.1} MB",
            done as f64 / total as f64 * 100.0,
            mb
        ),
        _ => format!("{mb:.1} MB"),
    }
}

pub fn panel(state: VideoView) -> impl IntoElement {
    view().flex_col().gap_4().child(
        // 桌面：左 390px 输入/摘要，右侧档位；移动：单列。
        view()
            .child(when(
                move || desktop(),
                {
                    let left = state.clone();
                    let right = state.clone();
                    move || {
                        let left = left.clone();
                        let right = right.clone();
                        view()
                            .flex_row()
                            .items_start()
                            .gap_6()
                            .child(
                                view()
                                    .w(px(390.0))
                                    .flex_shrink_0()
                                    .flex_col()
                                    .gap_4()
                                    .child(input_card(left.clone()))
                                    .child(media_card(left)),
                            )
                            .child(
                                view()
                                    .flex_1()
                                    .flex_col()
                                    .gap_4()
                                    .child(results_column(right)),
                            )
                    }
                },
            ))
            .child(when(
                move || !desktop(),
                {
                    let state = state.clone();
                    move || {
                        let state = state.clone();
                        view()
                            .flex_col()
                            .gap_4()
                            .child(input_card(state.clone()))
                            .child(media_card(state.clone()))
                            .child(results_column(state))
                    }
                },
            )),
    )
}

fn input_card(state: VideoView) -> impl IntoElement {
    let parse = state.parse.clone();
    let submit = state.parse.clone();
    let parse_button = state.parse.clone();
    let failed = state.failed;
    let busy = state.busy;
    let status = state.status;
    let empty_prompt = state.empty_prompt;

    view()
        .flex_col()
        .gap_4()
        .p_4()
        .glass()
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .squircle()
        .child(
            view()
                .flex_row()
                .items_start()
                .justify_between()
                .gap_3()
                .child(
                    view()
                        .flex_col()
                        .gap_2()
                        .child(
                            text("X / YOUTUBE")
                                .text_size(px(10.0))
                                .font_weight(FontWeight::BOLD)
                                .text_color(move || theme().muted_foreground),
                        )
                        .child(
                            text("粘贴链接，选择清晰度。")
                                .text_size(px(22.0))
                                .font_weight(FontWeight::BOLD),
                        ),
                )
        )
        .child(
            text("视频链接")
                .text_size(px(10.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .child(
                    input()
                        .test_id("video-url")
                        .flex_1()
                        .value(move || state.url.get())
                        .placeholder("https://…")
                        .px_3()
                        .h(px(48.0))
                        .glass_field()
                        .border_1()
                        .border_color(move || theme().border)
                        .rounded(px(14.0))
                        .squircle()
                        .font_family(MONO)
                        .text_size(px(13.0))
                        .text_color(move || theme().foreground)
                        .on_change(move |text: &str| state.url.set(text.to_string()))
                        .on_submit(move |_: &str| {
                            if !busy.get() {
                                submit();
                            }
                        }),
                )
                .child(
                    view()
                        .test_id("video-parse")
                        .flex_shrink_0()
                        .h(px(48.0))
                        .px_4()
                        .items_center()
                        .justify_center()
                        .rounded(px(14.0))
                        .squircle()
                        .transition()
                        .active(|s| s.opacity(0.7))
                        .bg(move || {
                            if busy.get() {
                                theme().muted
                            } else {
                                theme().primary
                            }
                        })
                        .on_press(move || {
                            if !busy.get() {
                                parse_button();
                            }
                        })
                        .child(
                            text(move || {
                                if busy.get() {
                                    "解析中…".to_string()
                                } else {
                                    "解析".to_string()
                                }
                            })
                            .text_size(px(13.0))
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(move || {
                                if busy.get() {
                                    theme().muted_foreground
                                } else {
                                    theme().primary_foreground
                                }
                            }),
                        ),
                ),
        )
        .child(
            text("支持 X 与 YouTube  ·  自动识别来源  ·  保存到下载文件夹")
                .text_size(px(10.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(when(
            move || failed.get(),
            {
                let parse = parse.clone();
                move || {
                    // 空输入是「还没开始解析」，不是失败重试：标题改为提示，
                    // 也不显示按了只会得到同一提示的「重试」。判定在提交时
                    // 定格，用户开始补输入后提示不会自行改写。
                    let empty = empty_prompt;
                    view()
                        .flex_row()
                        .items_start()
                        .gap_3()
                        .p_3()
                        .rounded(px(12.0))
                        .bg(AdaptiveColor::rgb(0xfdeceb, 0x2a1214))
                        .border_1()
                        .border_color(AdaptiveColor::rgb(0xb42318, 0xff8a80).opacity(0.22))
                        .text_color(AdaptiveColor::rgb(0xb42318, 0xff8a80))
                        .child(icon_at("alert", 18.0))
                        .child(
                            view()
                                .flex_col()
                                .gap_2()
                                .flex_1()
                                .child(
                                    text(move || {
                                        if empty.get() {
                                            "请输入链接".to_string()
                                        } else {
                                            "链接无法识别".to_string()
                                        }
                                    })
                                    .text_size(px(12.0))
                                    .font_weight(FontWeight::SEMIBOLD),
                                )
                                .child(
                                    text(move || status.get())
                                        .text_size(px(11.0))
                                        .text_color(move || theme().muted_foreground),
                                ),
                        )
                        .child(when(move || !empty.get(), {
                            let parse = parse.clone();
                            move || flat_button("重试", parse.clone())
                        }))
                }
            },
        ))
        .child(when(
            move || {
                state.info.get().is_none() && !busy.get() && !failed.get()
            },
            move || {
                empty_state(
                    "download",
                    "粘贴链接开始解析",
                    "解析后会显示标题、作者、时长与可用档位；需要合并音视频的 DASH 档位会明确标注。",
                )
            },
        ))
        .child(when(
            move || busy.get() && state.info.get().is_none(),
            move || {
                view()
                    .flex_col()
                    .gap_3()
                    .child(
                        view()
                            .flex_row()
                            .gap_3()
                            .child(
                                view()
                                    .w(px(64.0))
                                    .h(px(64.0))
                                    .rounded(px(18.0))
                                    .bg(move || theme().muted),
                            )
                            .child(
                                view()
                                    .flex_col()
                                    .gap_2()
                                    .flex_1()
                                    .child(
                                        view()
                                            .h(px(15.0))
                                            .w(px(180.0))
                                            .rounded(px(4.0))
                                            .bg(move || theme().muted),
                                    )
                                    .child(
                                        view()
                                            .h(px(11.0))
                                            .w(px(110.0))
                                            .rounded(px(4.0))
                                            .bg(move || theme().muted),
                                    ),
                            ),
                    )
                    .child(text("正在解析视频信息…").text_size(px(11.0)).text_color(move || {
                        theme().muted_foreground
                    }))
            },
        ))
}

fn media_card(state: VideoView) -> impl IntoElement {
    when(
        move || state.info.get().is_some(),
        move || {
            let meta = state.info.get().expect("checked");
            let (mark_bg, mark_fg) = match meta.source {
                Source::YouTube => (
                    AdaptiveColor::rgb(0xc4302b, 0xc4302b),
                    AdaptiveColor::rgb(0xffffff, 0xffffff),
                ),
                Source::X => (
                    AdaptiveColor::rgb(0x111419, 0xf2f4f8),
                    AdaptiveColor::rgb(0xf2f4f8, 0x0b0d11),
                ),
            };
            view()
                .flex_row()
                .items_start()
                .gap_3()
                .p_4()
                .bg(move || theme().card)
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(16.0))
                .squircle()
                .child(
                    view()
                        .w(px(64.0))
                        .h(px(64.0))
                        .flex_shrink_0()
                        .items_center()
                        .justify_center()
                        .rounded(px(18.0))
                        .squircle()
                        .bg(move || mark_bg)
                        .text_color(move || mark_fg)
                        .child(match meta.source {
                            Source::YouTube => icon_at("play", 28.0).into_element(),
                            Source::X => text("X")
                                .text_size(px(28.0))
                                .font_weight(FontWeight::BOLD)
                                .into_element(),
                        }),
                )
                .child(
                    view()
                        .flex_col()
                        .gap_1()
                        .flex_1()
                        .child(
                            text(meta.title)
                                .text_size(px(17.0))
                                .font_weight(FontWeight::BOLD),
                        )
                        .child(
                            text(format!(
                                "@{} · {} · 已解析 · {} 个档位",
                                meta.author,
                                human_duration(meta.duration_secs),
                                meta.formats.len()
                            ))
                            .text_size(px(11.0))
                            .text_color(move || theme().muted_foreground),
                        ),
                )
        },
    )
}

fn results_column(state: VideoView) -> impl IntoElement {
    view()
        .flex_col()
        .gap_4()
        .child(when(
            move || !state.saved.get().is_empty(),
            {
                let state = state.clone();
                move || saved_card(state.clone())
            },
        ))
        .child(when(
            move || state.info.get().is_some(),
            {
                let state = state.clone();
                move || quality_card(state.clone())
            },
        ))
        .child(when(
            move || state.info.get().is_some(),
            move || support_card(),
        ))
        .child(when(
            move || state.info.get().is_none() && desktop(),
            move || {
                view()
                    .p_6()
                    .items_center()
                    .justify_center()
                    .child(
                        text("解析后在这里选择档位")
                            .text_size(px(12.0))
                            .text_color(move || theme().muted_foreground),
                    )
            },
        ))
}

fn quality_card(state: VideoView) -> impl IntoElement {
    let Some(meta) = state.info.get() else {
        return view();
    };
    let recommended = recommend_format(&meta.formats).map(|item| item.id.clone());
    let count = meta.formats.len();
    view()
        .flex_col()
        .gap_2()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .squircle()
        .child(
            view()
                .flex_row()
                .items_end()
                .justify_between()
                .gap_3()
                .child(
                    view()
                        .flex_row()
                        .items_center()
                        .gap_2()
                        .child(
                            text("选择清晰度")
                                .text_size(px(15.0))
                                .font_weight(FontWeight::BOLD),
                        )
                        .child(
                            text(format!("{count} 个档位"))
                                .text_size(px(11.0))
                                .text_color(move || theme().muted_foreground),
                        ),
                )
                .child(when(
                    {
                        let recommended = recommended.clone();
                        move || recommended.is_some()
                    },
                    {
                        let label = recommended
                            .as_ref()
                            .map(|id| {
                                meta.formats
                                    .iter()
                                    .find(|item| &item.id == id)
                                    .map(|item| item.label.clone())
                                    .unwrap_or_default()
                            })
                            .unwrap_or_default();
                        move || pill(format!("推荐 {label}"), true)
                    },
                )),
        )
        .child(
            view().flex_col().child(each(
                move || {
                    state.info
                        .get()
                        .map(|meta| meta.formats.clone())
                        .unwrap_or_default()
                },
                |format: &Format| format.id.clone(),
                {
                    let state = state.clone();
                    move |format: ReadSignal<Format>, _| {
                        let item = format.get();
                        let is_recommended = recommended.as_deref() == Some(item.id.as_str());
                        quality_row(state.clone(), item, is_recommended)
                    }
                },
            )),
        )
        .child(
            view()
                .flex_row()
                .items_start()
                .justify_between()
                .gap_3()
                .pt_2()
                .border_t_1()
                .border_color(move || theme().border)
                .child(
                    text("保存到")
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                )
                .child(
                    text("~/Downloads/gaubee-x/  ·  Android: Download/gaubee-x/")
                        .font_family(MONO)
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                ),
        )
}

fn quality_row(state: VideoView, item: Format, recommended: bool) -> impl IntoElement {
    let id = item.id.clone();
    let active = {
        let id = id.clone();
        move || state.downloading.get().as_deref() == Some(id.as_str())
    };
    let any_downloading = move || state.downloading.get().is_some();
    let download = state.download.clone();
    let download_item = item.clone();

    view()
        .flex_row()
        .items_center()
        .gap_3()
        .py_3()
        .border_b_1()
        .border_color(move || theme().border)
        .child(
            view()
                .flex_col()
                .gap_1()
                .flex_1()
                .child(
                    view()
                        .flex_row()
                        .items_center()
                        .gap_2()
                        .child(
                            text(item.label.clone())
                                .text_size(px(16.0))
                                .font_weight(FontWeight::BOLD)
                                .text_color(move || {
                                    if item.downloadable {
                                        theme().foreground
                                    } else {
                                        theme().muted_foreground
                                    }
                                }),
                        )
                        .child(when(move || recommended, move || pill("推荐".into(), true)))
                        .child(when(
                            move || !item.downloadable,
                            move || pill("需合并".into(), false),
                        )),
                )
                .child(
                    text(format!("{} · {}", item.ext, item.note))
                        .text_size(px(11.0))
                        .text_color(move || theme().muted_foreground),
                ),
        )
        .child(
            text(item.size_label())
                .text_size(px(12.0))
                .font_weight(FontWeight::MEDIUM)
                .text_color(move || theme().muted_foreground),
        )
        .child(
            view()
                .flex_col()
                .items_end()
                .gap_1()
                .child(when(active.clone(), {
                    let state = state.clone();
                    let id = id.clone();
                    move || progress_box(state.clone(), id.clone())
                }))
                .child(when(
                    {
                        let active = active.clone();
                        move || !active() && item.downloadable
                    },
                    {
                        let download = download.clone();
                        let download_item = download_item.clone();
                        move || {
                            let item = download_item.clone();
                            view()
                                .h(px(44.0))
                                .px_4()
                                .items_center()
                                .justify_center()
                                .rounded(px(10.0))
                                .squircle()
                                .transition()
                                .active(|s| s.opacity(0.7))
                                .bg(move || {
                                    if any_downloading() {
                                        theme().muted
                                    } else {
                                        theme().primary
                                    }
                                })
                                .on_press({
                                    let download = download.clone();
                                    move || {
                                        if !any_downloading() {
                                            download(item.clone());
                                        }
                                    }
                                })
                                .child(
                                    text("下载")
                                        .text_size(px(12.0))
                                        .font_weight(FontWeight::SEMIBOLD)
                                        .text_color(move || {
                                            if any_downloading() {
                                                theme().muted_foreground
                                            } else {
                                                theme().primary_foreground
                                            }
                                        }),
                                )
                        }
                    },
                ))
                .child(when(
                    move || !item.downloadable,
                    move || {
                        text("暂不支持")
                            .text_size(px(10.0))
                            .text_color(move || theme().muted_foreground)
                    },
                )),
        )
}

fn progress_box(state: VideoView, _id: String) -> impl IntoElement {
    let percent_of = move || {
        state.progress
            .get()
            .map(|(done, total)| percent(done, total))
            .unwrap_or(0.0)
    };
    view()
        .w(px(150.0))
        .flex_col()
        .gap_1()
        .child(
            view()
                .h(px(6.0))
                .w_full()
                .flex_row()
                .gap_1()
                .children((0..24).map(move |index| {
                    view()
                        .flex_1()
                        .h_full()
                        .rounded(px(3.0))
                        .bg(move || {
                            if (index as f64) < percent_of() * 24.0 {
                                theme().primary
                            } else {
                                theme().muted
                            }
                        })
                })),
        )
        .child(
            view()
                .flex_row()
                .justify_between()
                .child(
                    text("下载中")
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                )
                .child(
                    text(move || progress_label(state.progress.get()))
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                ),
        )
}

fn saved_card(state: VideoView) -> impl IntoElement {
    let reset = state.reset.clone();
    view()
        .flex_row()
        .items_center()
        .gap_3()
        .p_3()
        .bg(AdaptiveColor::rgb(0xe7f5ee, 0x11251b))
        .border_1()
        .border_color(AdaptiveColor::rgb(0x147a50, 0x5fd08f).opacity(0.22))
        .rounded(px(16.0))
        .squircle()
        .child(
            view()
                .w(px(38.0))
                .h(px(38.0))
                .items_center()
                .justify_center()
                .rounded(px(12.0))
                .bg(AdaptiveColor::rgb(0x147a50, 0x5fd08f))
                .text_color(AdaptiveColor::rgb(0xffffff, 0x0b0d11))
                .child(icon_at("check", 18.0)),
        )
        .child(
            view()
                .flex_col()
                .gap_1()
                .flex_1()
                .child(
                    text("下载完成")
                        .text_size(px(13.0))
                        .font_weight(FontWeight::BOLD)
                        .text_color(AdaptiveColor::rgb(0x147a50, 0x5fd08f)),
                )
                .child(
                    text(move || state.saved.get())
                        .font_family(MONO)
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                ),
        )
        .child(flat_button("再下一个", reset))
}

fn support_card() -> impl IntoElement {
    view()
        .flex_col()
        .gap_2()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .squircle()
        .child(
            text("支持范围")
                .text_size(px(10.0))
                .font_weight(FontWeight::BOLD)
                .text_color(move || theme().muted_foreground),
        )
        .child(
            view()
                .flex_row()
                .gap_6()
                .child(
                    view()
                        .flex_col()
                        .gap_1()
                        .child(text("X").text_size(px(12.0)).font_weight(FontWeight::BOLD))
                        .child(
                            text("x.com · twitter.com")
                                .font_family(MONO)
                                .text_size(px(10.0))
                                .text_color(move || theme().muted_foreground),
                        ),
                )
                .child(
                    view()
                        .flex_col()
                        .gap_1()
                        .child(
                            text("YouTube")
                                .text_size(px(12.0))
                                .font_weight(FontWeight::BOLD),
                        )
                        .child(
                            text("youtube.com · youtu.be")
                                .font_family(MONO)
                                .text_size(px(10.0))
                                .text_color(move || theme().muted_foreground),
                        ),
                ),
        )
        .child(
            text("需要合并音视频的 DASH 档位会标为「需合并」；当前版本只直接保存已合并的档位。")
                .text_size(px(10.0))
                .text_color(move || theme().muted_foreground),
        )
}

fn pill(label: String, accent: bool) -> impl IntoElement {
    view()
        .px_2()
        .py_1()
        .rounded(px(999.0))
        .bg(move || {
            if accent {
                theme().accent.opacity(0.12)
            } else {
                AdaptiveColor::rgb(0xfff3d1, 0x2a2010)
            }
        })
        .text_color(move || {
            if accent {
                theme().accent
            } else {
                AdaptiveColor::rgb(0x8a5a00, 0xffc857)
            }
        })
        .child(text(label).text_size(px(9.0)).font_weight(FontWeight::BOLD))
}

fn flat_button(label: &'static str, action: Rc<dyn Fn()>) -> impl IntoElement {
    view()
        .h(px(36.0))
        .px_3()
        .items_center()
        .justify_center()
        .rounded(px(10.0))
        .squircle()
        .bg(move || theme().muted)
        .transition()
        .active(|s| s.opacity(0.7))
        .on_press(move || action())
        .child(
            text(label)
                .text_size(px(11.0))
                .font_weight(FontWeight::SEMIBOLD)
                .text_color(move || theme().muted_foreground),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_label_uses_percent_and_megabytes() {
        assert_eq!(progress_label(Some((50, Some(100)))), "50% · 0.0 MB");
        assert_eq!(progress_label(Some((1024 * 1024, None))), "1.0 MB");
        assert_eq!(progress_label(None), "准备中…");
    }

    #[test]
    fn clamps_progress() {
        assert_eq!(percent(120, Some(100)), 1.0);
        assert_eq!(percent(0, Some(0)), 0.0);
        assert_eq!(percent(5, None), 0.0);
    }
}
