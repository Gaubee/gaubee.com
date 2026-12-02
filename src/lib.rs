//! gaubee-x：个人多端工具入口。
//!
//! 第一块能力是视频下载：X 与 YouTube 共用一套 UI，
//! 平台差异全部收在 `platform` 适配层里。

pub mod engine;
pub mod platform;

use std::rc::Rc;
use std::sync::Arc;

use nsh_base::theme;
use nsh_core::element::desktop::window as app_window;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine::model::{human_duration, Format, MediaInfo};
use crate::platform::{Platform, Progress};

#[native_module("gaubee-x/native")]
fn native(registry: &mut Registry) {
    registry.register::<App>();
}

/// NSH 的 `background` 走宿主 runtime；桌面宿主没有预装 Tokio reactor，
/// 这里建一个并把 enter guard 留到进程结束，网络任务才能跑。
fn ensure_tokio() {
    use std::sync::OnceLock;
    static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    let runtime = RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("tokio runtime")
    });
    std::mem::forget(runtime.enter());
}

#[component]
pub fn App() -> impl IntoElement {
    ensure_tokio();
    let platform: Arc<dyn Platform> = platform::default_platform();
    let platform_name = platform.name();
    let url = signal(String::new());
    let busy = signal(false);
    let status = signal("粘贴 X 或 YouTube 链接开始".to_string());
    let info = signal(None::<MediaInfo>);
    let downloading = signal(None::<String>);
    let progress = signal(None::<(u64, Option<u64>)>);
    let saved = signal(String::new());

    let auth_login = signal(None::<String>);
    let auth_status = signal(if platform.load_token().is_some() {
        "验证已保存的登录…".to_string()
    } else {
        "未登录".to_string()
    });
    let waiting = signal(false);

    // 已保存的 token：静默验证一次，失败就提示重新登录。
    if let Some(token) = platform.load_token() {
        let http = platform.http();
        let handle = background(async move { engine::auth::user(http, &token).await });
        spawn(async move {
            match handle.await {
                Ok(Ok(user)) => {
                    auth_login.set(Some(user.login));
                    auth_status.set("已登录".into());
                }
                Ok(Err(e)) => auth_status.set(format!("已保存的登录失效：{e}")),
                Err(e) => auth_status.set(format!("验证登录失败：{e}")),
            }
        });
    }

    // 浏览器授权：本地 loopback 收 token，复用 gaubee.com 的 OAuth App。
    let start_login: Rc<dyn Fn()> = {
        let platform = platform.clone();
        Rc::new(move || {
            let platform_outer = platform.clone();
            let platform_for_task = platform.clone();
            auth_status.set("正在打开浏览器…".into());
            waiting.set(true);
            // 后台线程负责阻塞等浏览器，结果放共享槽；
            // UI 用 NSH 的 set_interval 轮询——不依赖 tokio channel 唤醒引擎协程。
            type LoginSlot = std::sync::Arc<std::sync::Mutex<Option<std::result::Result<String, String>>>>;
            let slot: LoginSlot = std::sync::Arc::new(std::sync::Mutex::new(None));
            let slot_for_thread = slot.clone();
            let platform_for_task = platform.clone();
            std::thread::spawn(move || {
                let result = (|| -> std::result::Result<String, String> {
                    let (listener, port) = engine::browser_login::bind_loopback()?;
                    let nonce = engine::auth::make_nonce();
                    let url = engine::browser_login::authorize_url(port);
                    platform_for_task.open_url(&url)?;
                    engine::browser_login::wait_for_token(listener, &nonce)
                })();
                *slot_for_thread.lock().expect("login slot") = Some(result);
            });

            let slot_for_ui = slot.clone();
            let platform_for_ui = platform.clone();
            let tick = std::rc::Rc::new(std::cell::RefCell::new(None::<Spawned<()>>));
            let tick_for_handle = tick.clone();
            let handle = set_interval(std::time::Duration::from_millis(300), move || {
                    let taken = slot_for_ui.lock().ok().and_then(|mut s| s.take());
                    let Some(result) = taken else {
                        return;
                    };
                    // 拿到结果就停表。
                    if let Some(task) = tick_for_handle.borrow_mut().take() {
                        drop(task);
                    }
                    match result {
                        Ok(token) => {
                            let _ = platform_for_ui.save_token(Some(&token));
                            auth_login.set(Some("已登录".into()));
                            auth_status.set("已登录，正在获取账号信息…".into());
                            waiting.set(false);
                            let http = platform_for_ui.http();
                            let handle = background(async move { engine::auth::user(http, &token).await });
                            spawn(async move {
                                match handle.await {
                                    Ok(Ok(user)) => {
                                        auth_login.set(Some(user.login));
                                        auth_status.set("已登录".into());
                                    }
                                    Ok(Err(e)) => auth_status.set(format!("已登录（账号信息未取到：{e}）")),
                                    Err(e) => auth_status.set(format!("已登录（账号信息查询失败：{e}）")),
                                }
                            });
                        }
                        Err(e) => {
                            auth_status.set(e);
                            waiting.set(false);
                        }
                    }
            });
            *tick.borrow_mut() = Some(handle);
        })
    };

    let parse: Rc<dyn Fn()> = {
        let platform = platform.clone();
        Rc::new(move || {
            let raw = url.get();
            if raw.trim().is_empty() {
                status.set("请输入链接".into());
                return;
            }
            busy.set(true);
            info.set(None);
            saved.set(String::new());
            progress.set(None);
            status.set("解析中…".into());
            let platform = platform.clone();
            let handle = background(async move { engine::probe(platform, &raw).await });
            spawn(async move {
                match handle.await {
                    Ok(Ok(meta)) => {
                        status.set(format!(
                            "{} · {} 个档位",
                            meta.source.label(),
                            meta.formats.len()
                        ));
                        info.set(Some(meta));
                    }
                    Ok(Err(e)) => status.set(e),
                    Err(e) => status.set(format!("解析任务失败：{e}")),
                }
                busy.set(false);
            });
        })
    };

    let content = move || {
        let platform = platform.clone();
        let parse_button = parse.clone();
        let parse_submit = parse.clone();
        let start_auth = start_login.clone();
        view()
            .flex_1()
            .bg(move || theme().background)
            .text_color(move || theme().foreground)
            .p_safe_area()
            .child(
                scroll().flex_1().child(
                    view()
                        .flex_col()
                        .gap_4()
                        .p_5()
                        .w_full()
                        .child(
                            view()
                                .flex_col()
                                .gap_1()
                                .child(
                                    text("gaubee-x")
                                        .text_size(px(26.0))
                                        .font_weight(FontWeight::BOLD),
                                )
                                .child(
                                    text(move || format!("视频下载 · {platform_name}"))
                                        .text_size(px(13.0))
                                        .text_color(move || theme().muted_foreground),
                                ),
                        )
                        .child(
                            view()
                                .flex_col()
                                .gap_2()
                                .p_4()
                                .bg(move || theme().card)
                                .border_1()
                                .border_color(move || theme().border)
                                .rounded(px(10.0))
                                .child(
                                    text(move || match auth_login.get() {
                                        Some(login) => format!("GitHub @{login}"),
                                        None => "GitHub 未登录".into(),
                                    })
                                    .text_size(px(14.0))
                                    .font_weight(FontWeight::SEMIBOLD),
                                )
                                .child(
                                    text(move || auth_status.get())
                                        .text_size(px(12.0))
                                        .text_color(move || theme().muted_foreground),
                                )
                                .child(when(
                                    move || waiting.get(),
                                    move || {
                                        text("等待浏览器完成授权…完成后回到这里即可")
                                            .text_size(px(12.0))
                                            .text_color(move || theme().muted_foreground)
                                    },
                                ))
                                .child(when(
                                    move || auth_login.get().is_none() && !waiting.get(),
                                    move || {
                                        let start_auth = start_auth.clone();
                                        view()
                                            .px_4()
                                            .py_2()
                                            .rounded(px(8.0))
                                            .bg(move || theme().primary)
                                            .active(|s| s.opacity(0.7))
                                            .on_press(move || start_auth())
                                            .child(
                                                text("GitHub 登录")
                                                    .text_size(px(13.0))
                                                    .text_color(move || theme().primary_foreground),
                                            )
                                    },
                                )),
                        )
                        .child(
                            view()
                                .flex_row()
                                .gap_2()
                                .items_center()
                                .child(
                                    input()
                                        .flex_1()
                                        .value(move || url.get())
                                        .placeholder("粘贴 X 或 YouTube 链接")
                                        .px_3()
                                        .py_2()
                                        .bg(move || theme().card)
                                        .text_color(move || theme().foreground)
                                        .border_1()
                                        .border_color(move || theme().border)
                                        .rounded(px(8.0))
                                        .on_change(move |text: &str| url.set(text.to_string()))
                                        .on_submit(move |_: &str| parse_submit()),
                                )
                                .child(
                                    view()
                                        .px_4()
                                        .py_2()
                                        .rounded(px(8.0))
                                        .bg(move || theme().primary)
                                        .active(|s| s.opacity(0.7))
                                        .on_press(move || parse_button())
                                        .child(
                                            text("解析")
                                                .text_size(px(14.0))
                                                .text_color(move || theme().primary_foreground),
                                        ),
                                ),
                        )
                        .child(
                            text(move || status.get())
                                .text_size(px(12.0))
                                .text_color(move || theme().muted_foreground),
                        )
                        .child(when(
                            move || info.get().is_some(),
                            move || {
                                let meta = info.get().expect("checked");
                                let duration = human_duration(meta.duration_secs);
                                view()
                                    .flex_col()
                                    .gap_2()
                                    .p_4()
                                    .bg(move || theme().card)
                                    .border_1()
                                    .border_color(move || theme().border)
                                    .rounded(px(10.0))
                                    .child(
                                        text(move || meta.title.clone())
                                            .text_size(px(16.0))
                                            .font_weight(FontWeight::SEMIBOLD),
                                    )
                                    .child(
                                        text(move || {
                                            let mut line = meta.author.clone();
                                            if !duration.is_empty() {
                                                line.push_str(" · ");
                                                line.push_str(&duration);
                                            }
                                            line
                                        })
                                        .text_size(px(12.0))
                                        .text_color(move || theme().muted_foreground),
                                    )
                            },
                        ))
                        .child(each(
                            move || {
                                info.get()
                                    .map(|meta| meta.formats.clone())
                                    .unwrap_or_default()
                            },
                            |format: &Format| format.id.clone(),
                            move |format, _| {
                                let platform = platform.clone();
                                format_row(
                                    format,
                                    platform,
                                    info,
                                    downloading,
                                    progress,
                                    saved,
                                    status,
                                )
                            },
                        ))
                        .child(when(
                            move || !saved.get().is_empty(),
                            move || {
                                text(move || format!("已保存：{}", saved.get()))
                                    .text_size(px(12.0))
                                    .text_color(move || theme().muted_foreground)
                            },
                        )),
                ),
            )
    };

    app_window().id("main").content(content)
}

#[allow(clippy::too_many_arguments)]
fn format_row(
    format: ReadSignal<Format>,
    platform: Arc<dyn Platform>,
    info: Signal<Option<MediaInfo>>,
    downloading: Signal<Option<String>>,
    progress: Signal<Option<(u64, Option<u64>)>>,
    saved: Signal<String>,
    status: Signal<String>,
) -> impl IntoElement {
    let item = format.get();
    let active_id_progress = item.id.clone();
    let active_id_bg = item.id.clone();
    let fmt_for_press = item.clone();

    let on_download = move || {
        let Some(meta) = info.get() else {
            return;
        };
        let fmt = fmt_for_press.clone();
        if !fmt.downloadable {
            status.set("这个档位需要合并音视频，当前版本暂不支持".into());
            return;
        }
        downloading.set(Some(fmt.id.clone()));
        progress.set(None);
        saved.set(String::new());
        status.set(format!("开始下载 {}…", fmt.label));
        let platform = platform.clone();
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<(u64, Option<u64>)>();
        let on_progress: Progress = Arc::new(move |done, total| {
            let _ = tx.send((done, total));
        });
        let handle = background(async move {
            engine::download::download(platform, &meta, &fmt, on_progress).await
        });
        spawn(async move {
            while let Some(p) = rx.recv().await {
                progress.set(Some(p));
            }
        });
        spawn(async move {
            match handle.await {
                Ok(Ok(path)) => {
                    saved.set(path.display().to_string());
                    status.set("下载完成".into());
                }
                Ok(Err(e)) => status.set(e),
                Err(e) => status.set(format!("下载任务失败：{e}")),
            }
            downloading.set(None);
            progress.set(None);
        });
    };

    view()
        .flex_row()
        .items_center()
        .gap_3()
        .px_4()
        .py_3()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(10.0))
        .child(
            view()
                .flex_col()
                .gap_1()
                .flex_1()
                .child(
                    text(move || format.get().label.clone())
                        .text_size(px(15.0))
                        .font_weight(FontWeight::SEMIBOLD),
                )
                .child(
                    text(move || {
                        let f = format.get();
                        let size = f.size_label();
                        if size == "—" {
                            f.note.clone()
                        } else {
                            format!("{} · {}", f.note, size)
                        }
                    })
                    .text_size(px(12.0))
                    .text_color(move || theme().muted_foreground),
                ),
        )
        .child(
            text(move || {
                if downloading.get().as_deref() != Some(active_id_progress.as_str()) {
                    return String::new();
                }
                match progress.get() {
                    Some((done, Some(total))) if total > 0 => {
                        format!("{:.0}%", done as f64 / total as f64 * 100.0)
                    }
                    Some((done, _)) => format!("{:.1} MB", done as f64 / 1024.0 / 1024.0),
                    None => "准备中…".into(),
                }
            })
            .text_size(px(12.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(
            view()
                .px_4()
                .py_2()
                .rounded(px(8.0))
                .bg(move || {
                    if downloading.get().as_deref() == Some(active_id_bg.as_str()) {
                        theme().muted
                    } else {
                        theme().primary
                    }
                })
                .active(|s| s.opacity(0.7))
                .on_press(move || on_download())
                .child(
                    text("下载")
                        .text_size(px(13.0))
                        .text_color(move || theme().primary_foreground),
                ),
        )
}
