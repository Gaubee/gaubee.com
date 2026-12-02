//! gaubee-x：个人多端工具入口。
//!
//! 第一块能力是视频下载：X 与 YouTube 共用一套 UI，
//! 平台差异全部收在 `platform` 适配层里。

pub mod apps;
pub mod engine;
pub mod platform;

use std::rc::Rc;
use std::sync::Arc;

use nsh_base::theme;
use nsh_core::element::desktop::window as app_window;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine::model::{human_duration, Format, MediaInfo};
use crate::engine::stars::StarRepo;
use crate::platform::{Platform, Progress};

#[native_module("gaubee-x/native")]
fn native(registry: &mut Registry) {
    registry.register::<App>();
}

/// NSH 的 `background` 走宿主 runtime；桌面宿主没有预装 Tokio reactor，
/// 这里建一个并把 enter guard 留到进程结束，网络任务才能跑。
fn runtime() -> &'static tokio::runtime::Runtime {
    use std::sync::OnceLock;
    static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("tokio runtime")
    })
}

fn ensure_tokio() {
    std::mem::forget(runtime().enter());
}

/// 应用根组件：应用目录 + 登录卡片 + 当前应用的视图。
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
    // 当前打开的应用：None = 应用首页。
    let active_app = signal(None::<&'static str>);

    // 收藏速查：数据一次拉取后常驻内存，查询与语言筛选都在本地做。
    let stars = signal(Vec::<StarRepo>::new());
    let stars_busy = signal(false);
    let stars_status = signal("点「加载收藏」拉取公开星标数据".to_string());
    let star_query = signal(String::new());
    let star_lang = signal(String::new());

    // 登录线程与 UI 之间只通过这个槽交换结果。
    type LoginSlot = std::sync::Arc<std::sync::Mutex<Option<std::result::Result<String, String>>>>;
    let login_slot: LoginSlot = std::sync::Arc::new(std::sync::Mutex::new(None));

    // 常驻轮询必须注册在组件作用域：on_press 的 owner 在回调结束就失效，
    // 在那里注册的 set_interval 不会 tick（实测 0 次）。
    {
        let slot = login_slot.clone();
        let platform_poll = platform.clone();
        let handle = set_interval(std::time::Duration::from_millis(300), move || {
            let taken = slot.lock().ok().and_then(|mut s| s.take());
            let Some(result) = taken else {
                return;
            };
            match result {
                Ok(token) => {
                    let _ = platform_poll.save_token(Some(&token));
                    auth_login.set(Some("已登录".into()));
                    auth_status.set("已登录，正在获取账号信息…".into());
                    waiting.set(false);
                    let http = platform_poll.http();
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
        std::mem::forget(handle);
    }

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
        let login_slot = login_slot.clone();
        Rc::new(move || {
            auth_status.set("正在打开浏览器…".into());
            waiting.set(true);
            let slot_for_thread = login_slot.clone();
            let platform_for_task = platform.clone();
            std::thread::spawn(move || {
                let result = (|| -> std::result::Result<String, String> {
                    let (listener, port) = engine::browser_login::bind_loopback()?;
                    let nonce = engine::auth::make_nonce();
                    let url = engine::browser_login::authorize_url(port);
                    platform_for_task.open_url(&url)?;
                    engine::browser_login::wait_for_token(listener, &nonce)
                })();
                if let Ok(mut guard) = slot_for_thread.lock() {
                    *guard = Some(result);
                }
            });
        })
    };

    // 收藏速查：拉取公开星标投影（一次，缓存在内存里）。
    //
    // 不用 NSH 的 `background`/`spawn`：实测在这条交互路径上 future 不被轮询
    // （日志只停在 "load start"）。改成 std 线程跑网络请求，结果投进槽，
    // 由组件作用域的 set_interval 取回并写信号——登录流程已验证这套模式可靠。
    type StarsSlot = std::sync::Arc<std::sync::Mutex<Option<std::result::Result<Vec<StarRepo>, String>>>>;
    let stars_slot: StarsSlot = std::sync::Arc::new(std::sync::Mutex::new(None));
    {
        let slot = stars_slot.clone();
        let handle = set_interval(std::time::Duration::from_millis(200), move || {
            let taken = slot.lock().ok().and_then(|mut s| s.take());
            let Some(result) = taken else {
                return;
            };
            match result {
                Ok(list) => {
                    stars_status.set(format!("已加载 {} 个收藏", list.len()));
                    stars.set(list);
                }
                Err(e) => stars_status.set(e),
            }
            stars_busy.set(false);
        });
        std::mem::forget(handle);
    }

    let load_stars: Rc<dyn Fn()> = {
        let platform = platform.clone();
        let slot = stars_slot.clone();
        Rc::new(move || {
            if stars_busy.get() || !stars.get().is_empty() {
                return;
            }
            stars_busy.set(true);
            stars_status.set("加载中…".into());
            let slot_for_thread = slot.clone();
            let http = platform.http();
            let rt = runtime();
            std::thread::spawn(move || {
                let result = rt.block_on(engine::stars::load(http)).map_err(|e| e);
                if let Ok(mut guard) = slot_for_thread.lock() {
                    *guard = Some(result);
                }
            });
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
        let load_for_stars = load_stars.clone();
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
                                    text(move || match active_app.get() {
                                        Some(id) => crate::apps::find_app(id)
                                            .map(|a| a.name.to_string())
                                            .unwrap_or_else(|| "gaubee-x".into()),
                                        None => format!("{} 个应用 · {platform_name}", crate::apps::APPS.len()),
                                    })
                                    .text_size(px(13.0))
                                    .text_color(move || theme().muted_foreground),
                                ),
                        )
                        // 应用目录：点卡片切到对应应用（目前只有视频下载有界面）。
                        .child(
                            view()
                                .flex_col()
                                .gap_3()
                                .children(crate::apps::Group::ALL.iter().filter_map(|group| {
                                    let apps = crate::apps::apps_in(*group);
                                    if apps.is_empty() {
                                        return None;
                                    }
                                    Some(
                                        view()
                                            .flex_col()
                                            .gap_2()
                                            .child(
                                                text(group.label())
                                                    .text_size(px(12.0))
                                                    .text_color(move || theme().muted_foreground),
                                            )
                                            .children(apps.into_iter().map(|app| {
                                                let selected = active_app.get() == Some(app.id);
                                                view()
                                                    .flex_col()
                                                    .gap_1()
                                                    .px_3()
                                                    .py_2()
                                                    .rounded(px(8.0))
                                                    .bg(move || {
                                                        if selected { theme().accent } else { theme().card }
                                                    })
                                                    .border_1()
                                                    .border_color(move || theme().border)
                                                    .active(|s| s.opacity(0.7))
                                                    .on_press(move || active_app.set(Some(app.id)))
                                                    .child(
                                                        text(app.name)
                                                            .text_size(px(14.0))
                                                            .font_weight(FontWeight::SEMIBOLD),
                                                    )
                                                    .child(
                                                        text(app.summary)
                                                            .text_size(px(11.0))
                                                            .text_color(move || theme().muted_foreground),
                                                    )
                                            })),
                                    )
                                })),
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
                        ))
                        // 收藏速查：只在选中该应用时挂载，面板内部自行管理状态。
                        .child(when(
                            move || active_app.get() == Some("stars-search"),
                            {
                                let load = load_for_stars.clone();
                                move || {
                                    stars_panel(
                                        stars,
                                        stars_busy,
                                        stars_status,
                                        star_query,
                                        star_lang,
                                        load.clone(),
                                    )
                                }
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
/// 收藏速查面板：状态行 + 载入按钮 + 搜索框 + 语言筛选 + 结果列表。
///
/// 面板本身始终渲染（外层只按 `active_app` 决定是否挂载），
/// 各段内容用信号驱动，避免整块被一个 `when` 挡住后不再回头。
fn stars_panel(
    stars: Signal<Vec<StarRepo>>,
    busy: Signal<bool>,
    status: Signal<String>,
    query: Signal<String>,
    lang: Signal<String>,
    load: Rc<dyn Fn()>,
) -> impl IntoElement {
    let load_for_button = load.clone();

    view()
        .flex_col()
        .gap_2()
        .p_4()
        .bg(move || theme().card)
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(10.0))
        .child(
            text(move || status.get())
                .text_size(px(12.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(when(
            move || stars.get().is_empty() && !busy.get(),
            move || {
                let load = load_for_button.clone();
                view()
                    .px_4()
                    .py_2()
                    .rounded(px(8.0))
                    .bg(move || theme().primary)
                    .active(|s| s.opacity(0.7))
                    .on_press(move || load())
                    .child(
                        text("加载收藏")
                            .text_size(px(13.0))
                            .text_color(move || theme().primary_foreground),
                    )
            },
        ))
        .child(
            input()
                .value(move || query.get())
                .placeholder("关键词，空格分隔多个词")
                .px_3()
                .py_2()
                .bg(move || theme().background)
                .text_color(move || theme().foreground)
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(8.0))
                .on_change(move |text: &str| query.set(text.to_string())),
        )
        .child(
            view()
                .flex_row()
                .gap_1()
                .child(each(
                    move || {
                        // 第一枚是「全部」，用空语言值表示不过滤。
                        let mut chips: Vec<(String, String)> =
                            vec![(String::new(), "全部".to_string())];
                        for (language, count) in engine::stars::languages(&stars.get())
                            .into_iter()
                            .take(8)
                        {
                            chips.push((language.clone(), format!("{language} {count}")));
                        }
                        chips
                    },
                    |chip: &(String, String)| chip.0.clone(),
                    move |chip: ReadSignal<(String, String)>, _| {
                        view()
                            .px_2()
                            .py_1()
                            .rounded(px(6.0))
                            .bg(move || {
                                if lang.get() == chip.get().0 {
                                    theme().accent
                                } else {
                                    theme().muted
                                }
                            })
                            .on_press(move || lang.set(chip.get().0))
                            .child(
                                text(move || chip.get().1.clone())
                                    .text_size(px(11.0))
                                    .text_color(move || {
                                        if lang.get() == chip.get().0 {
                                            theme().accent_foreground
                                        } else {
                                            theme().muted_foreground
                                        }
                                    }),
                            )
                    },
                )),
        )
        .child(
            text(move || {
                if stars.get().is_empty() {
                    return String::new();
                }
                let data = stars.get();
                let q = query.get();
                let only = lang.get();
                let hits = engine::stars::search(
                    &data,
                    &q,
                    if only.is_empty() { None } else { Some(&only) },
                );
                format!("命中 {} 个（最多显示 200）", hits.len())
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(
            view()
                .flex_col()
                .gap_1()
                .child(each(
                    move || {
                        let data = stars.get();
                        let q = query.get();
                        let only = lang.get();
                        engine::stars::search(
                            &data,
                            &q,
                            if only.is_empty() { None } else { Some(&only) },
                        )
                        .into_iter()
                        .take(200)
                        .cloned()
                        .collect::<Vec<StarRepo>>()
                    },
                    |repo: &StarRepo| repo.name.clone(),
                    |repo: ReadSignal<StarRepo>, _| star_row(repo),
                )),
        )
}

/// 单条收藏：名称 / 描述 / 语言 + 星数。
fn star_row(repo: ReadSignal<StarRepo>) -> impl IntoElement {
    view()
        .flex_col()
        .gap_1()
        .py_1()
        .border_b_1()
        .border_color(move || theme().border)
        .child(
            text(move || repo.get().name.clone())
                .text_size(px(13.0))
                .font_weight(FontWeight::SEMIBOLD),
        )
        .child(
            text(move || {
                let mut line = repo.get().desc.clone();
                if line.chars().count() > 110 {
                    let cut: String = line.chars().take(110).collect();
                    line = cut;
                    line.push('…');
                }
                line
            })
            .text_size(px(11.0))
            .text_color(move || theme().muted_foreground),
        )
        .child(
            text(move || {
                let item = repo.get();
                format!("{} · ★{}", item.lang, item.stars)
            })
            .text_size(px(10.0))
            .text_color(move || theme().muted_foreground),
        )
}
