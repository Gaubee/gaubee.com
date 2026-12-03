//! gaubee-x：个人多端工具入口。
//!
//! 第一块能力是视频下载：X 与 YouTube 共用一套 UI，
//! 平台差异全部收在 `platform` 适配层里。

pub mod apps;
pub mod engine;
pub mod platform;
pub mod views;

use std::rc::Rc;
use std::sync::Arc;

use nsh_base::theme;
use nsh_core::element::desktop::window as app_window;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine::model::{human_duration, Format, MediaInfo};
use crate::platform::{Platform, Progress};
use crate::views::remote::RemoteState;
use crate::views::{cross, deps, github, llm, stars, tech, x};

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

    // 收藏类应用共享的数据：一次拉取后常驻内存，各面板在本地筛选。
    let stars = RemoteState::new(
        platform.clone(),
        "点「加载收藏」拉取公开星标数据",
        |http| Box::pin(engine::stars::load(http)),
        |list| format!("已加载 {} 个收藏", list.len()),
    );
    let taxonomy = RemoteState::new(
        platform.clone(),
        "点「加载分类」拉取策展分类",
        |http| Box::pin(engine::taxonomy::load(http)),
        |list| format!("已加载 {} 个分类", list.len()),
    );
    let star_query = signal(String::new());
    let star_lang = signal(String::new());
    let star_at_query = signal(String::new());
    let stale_mode = signal(0u8);
    let browse_query = signal(String::new());
    let browse_section = signal(String::new());

    // 依赖 / X / 技术图谱：同样是公开投影，打开对应应用时按需加载。
    let deps_data = RemoteState::new(
        platform.clone(),
        "点「加载依赖」拉取公开依赖投影",
        |http| Box::pin(engine::deps::load(http)),
        |list| format!("已加载 {} 个公开项目", list.len()),
    );
    let deps_changes = RemoteState::new(
        platform.clone(),
        "点「加载变更」拉取依赖快照",
        |http| Box::pin(engine::deps::load_changes(http)),
        |changes| format!("已加载 {} → {} 快照", changes.from, changes.to),
    );
    let x_items = RemoteState::new(
        platform.clone(),
        "点「加载动态」拉取 X 动态投影",
        |http| Box::pin(engine::xposts::load(http)),
        |items| format!("已加载 {} 条动态", items.len()),
    );
    let graph = RemoteState::new(
        platform.clone(),
        "点「加载图谱」拉取技术图谱",
        |http| Box::pin(engine::graph::load(http)),
        |graph: &engine::graph::SkillGraph| {
            format!(
                "已加载 {} 个技术、{} 个项目",
                graph.stats.techs, graph.stats.projects
            )
        },
    );
    let dep_query = signal(String::new());
    let x_query = signal(String::new());
    let x_author = signal(String::new());
    let cross_query = signal(String::new());
    let tech_query = signal(String::new());
    let memo = llm::Fields::new();

    // GitHub 仓库浏览：登录态可用时才拿得到数据；选中仓库放进共享槽供线程读取。
    let github_selected = signal(String::new());
    let github_selected_repo: Arc<std::sync::Mutex<String>> =
        Arc::new(std::sync::Mutex::new(String::new()));
    let github_repos = RemoteState::new(
        platform.clone(),
        "点「加载仓库」拉取你的 GitHub 仓库",
        {
            let platform = platform.clone();
            move |http| {
                let platform = platform.clone();
                Box::pin(async move {
                    let token = platform
                        .load_token()
                        .ok_or_else(|| "请先登录 GitHub".to_string())?;
                    engine::github::list_repos(http, &token).await
                })
            }
        },
        |repos: &Vec<engine::github::RepoSummary>| format!("已加载 {} 个仓库", repos.len()),
    );
    let github_commits = RemoteState::new(
        platform.clone(),
        "点仓库名加载最近提交",
        {
            let platform = platform.clone();
            let selected_repo = github_selected_repo.clone();
            move |http| {
                let platform = platform.clone();
                let selected_repo = selected_repo.clone();
                Box::pin(async move {
                    let token = platform
                        .load_token()
                        .ok_or_else(|| "请先登录 GitHub".to_string())?;
                    let repo = selected_repo
                        .lock()
                        .map(|guard| guard.clone())
                        .unwrap_or_default();
                    if repo.is_empty() {
                        return Err("先选一个仓库".to_string());
                    }
                    engine::github::list_commits(http, &token, &repo).await
                })
            }
        },
        |commits: &Vec<engine::github::CommitSummary>| format!("已加载 {} 条提交", commits.len()),
    );
    let github_path = signal(String::new());
    let github_path_ref: Arc<std::sync::Mutex<String>> =
        Arc::new(std::sync::Mutex::new(String::new()));
    let github_file_ref: Arc<std::sync::Mutex<String>> =
        Arc::new(std::sync::Mutex::new(String::new()));
    let github_entries = RemoteState::new(
        platform.clone(),
        "点「加载目录」拉取仓库文件",
        {
            let platform = platform.clone();
            let selected_repo = github_selected_repo.clone();
            let path_ref = github_path_ref.clone();
            move |http| {
                let platform = platform.clone();
                let selected_repo = selected_repo.clone();
                let path_ref = path_ref.clone();
                Box::pin(async move {
                    let token = platform
                        .load_token()
                        .ok_or_else(|| "请先登录 GitHub".to_string())?;
                    let repo = selected_repo
                        .lock()
                        .map(|guard| guard.clone())
                        .unwrap_or_default();
                    let path = path_ref
                        .lock()
                        .map(|guard| guard.clone())
                        .unwrap_or_default();
                    if repo.is_empty() {
                        return Err("先选一个仓库".to_string());
                    }
                    engine::github::list_contents(http, &token, &repo, &path).await
                })
            }
        },
        |entries: &Vec<engine::github::ContentEntry>| format!("{} 项", entries.len()),
    );
    let github_file = RemoteState::new(
        platform.clone(),
        "点文件名读取内容",
        {
            let platform = platform.clone();
            let selected_repo = github_selected_repo.clone();
            let file_ref = github_file_ref.clone();
            move |http| {
                let platform = platform.clone();
                let selected_repo = selected_repo.clone();
                let file_ref = file_ref.clone();
                Box::pin(async move {
                    let token = platform
                        .load_token()
                        .ok_or_else(|| "请先登录 GitHub".to_string())?;
                    let repo = selected_repo
                        .lock()
                        .map(|guard| guard.clone())
                        .unwrap_or_default();
                    let path = file_ref
                        .lock()
                        .map(|guard| guard.clone())
                        .unwrap_or_default();
                    if repo.is_empty() {
                        return Err("先选一个仓库".to_string());
                    }
                    if path.is_empty() {
                        return Err("先选一个文件".to_string());
                    }
                    let text = engine::github::read_file(http, &token, &repo, &path).await?;
                    Ok(github::FileText { path, text })
                })
            }
        },
        |file: &github::FileText| {
            format!("已读取 {}（{} 字）", file.path, file.text.chars().count())
        },
    );

    let github_issue_state = signal("open".to_string());
    let github_issue_state_ref: Arc<std::sync::Mutex<String>> =
        Arc::new(std::sync::Mutex::new("open".to_string()));
    let github_issues = RemoteState::new(
        platform.clone(),
        "点「加载 Issues / PR」拉取列表",
        {
            let platform = platform.clone();
            let selected_repo = github_selected_repo.clone();
            let state_ref = github_issue_state_ref.clone();
            move |http| {
                let platform = platform.clone();
                let selected_repo = selected_repo.clone();
                let state_ref = state_ref.clone();
                Box::pin(async move {
                    let token = platform
                        .load_token()
                        .ok_or_else(|| "请先登录 GitHub".to_string())?;
                    let repo = selected_repo
                        .lock()
                        .map(|guard| guard.clone())
                        .unwrap_or_default();
                    let state = state_ref
                        .lock()
                        .map(|guard| guard.clone())
                        .unwrap_or_else(|_| "open".to_string());
                    if repo.is_empty() {
                        return Err("先选一个仓库".to_string());
                    }
                    engine::github::list_issues(http, &token, &repo, &state).await
                })
            }
        },
        |items: &Vec<engine::github::IssueItem>| format!("已加载 {} 条", items.len()),
    );
    let open_url: Rc<dyn Fn(String)> = {
        let platform = platform.clone();
        Rc::new(move |url: String| {
            let _ = platform.open_url(&url);
        })
    };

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

    // 收藏数据由 `views::remote::RemoteState` 统一管理：线程跑请求，
    // 结果投槽，组件作用域的 interval 取回信号（详见该模块注释）。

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
        let platform_for_media = platform.clone();
        let parse_button = parse.clone();
        let parse_submit = parse.clone();
        let start_auth = start_login.clone();
        view()
            .flex_col()
            .flex_1()
            .bg(move || theme().background)
            .text_color(move || theme().foreground)
            .p_safe_area()
            // 固定顶栏：标题与返回入口不随内容滚动。
            .child(
                view()
                    .flex_col()
                    .gap_1()
                    .px_5()
                    .pt_3()
                    .pb_2()
                    .child(
                        view()
                            .flex_row()
                            .items_center()
                            .justify_between()
                            .child(
                                text("gaubee-x")
                                    .text_size(px(26.0))
                                    .font_weight(FontWeight::BOLD),
                            )
                            .child(when(
                                move || active_app.get().is_some(),
                                move || {
                                    view()
                                        .px_3()
                                        .py_1()
                                        .rounded(px(6.0))
                                        .bg(move || theme().muted)
                                        .on_press(move || active_app.set(None))
                                        .child(
                                            text("← 应用")
                                                .text_size(px(12.0))
                                                .text_color(move || {
                                                    theme().muted_foreground
                                                }),
                                        )
                                },
                            )),
                    )
                    .child(
                        text(move || match active_app.get() {
                            Some(id) => crate::apps::find_app(id)
                                .map(|a| a.name.to_string())
                                .unwrap_or_else(|| "gaubee-x".into()),
                            None => {
                                let platform = if platform_name == "desktop" {
                                    "桌面"
                                } else {
                                    platform_name
                                };
                                format!(
                                    "{} 个应用 · {platform}",
                                    crate::apps::APPS.len()
                                )
                            }
                        })
                        .text_size(px(13.0))
                        .text_color(move || theme().muted_foreground),
                    ),
            )
            .child(
                scroll().flex_1().test_id("app-scroll").child(
                    view()
                        .flex_col()
                        .gap_4()
                        .p_5()
                        .w_full()
                        // 应用目录：点卡片切到对应应用（目前只有视频下载有界面）。
                        .child(when(
                            move || active_app.get().is_none(),
                            move || {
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
                                                    view()
                                                        .flex_col()
                                                        .gap_1()
                                                        .px_3()
                                                        .py_2()
                                                        .rounded(px(8.0))
                                                        .bg(move || {
                                                            if active_app.get() == Some(app.id) {
                                                                theme().accent
                                                            } else {
                                                                theme().card
                                                            }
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
                                                }))
                                        )
                                    }))
                            },
                        ))
                        .child(when(
                            move || active_app.get().is_none(),
                            move || {
                            let start_auth = start_auth.clone();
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
                                ))
                            },
                        ))
                        .child(when(
                            move || {
                                matches!(
                                    active_app.get(),
                                    Some("x-video-download") | Some("youtube-download")
                                )
                            },
                            move || {
                            let platform = platform_for_media.clone();
                            let parse_button = parse_button.clone();
                            let parse_submit = parse_submit.clone();
                            view()
                                .flex_col()
                                .gap_2()
                                .p_4()
                                .bg(move || theme().card)
                                .border_1()
                                .border_color(move || theme().border)
                                .rounded(px(10.0))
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
                            },
                        ))
                        // 收藏类应用：按 active_app 挂载对应面板；数据共享 StarsState。
                        .child(when(
                            move || active_app.get() == Some("stars-search"),
                            {
                                let state = stars.clone();
                                move || stars::search::panel(state.clone(), star_query, star_lang)
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("star-at"),
                            {
                                let state = stars.clone();
                                move || stars::star_at::panel(state.clone(), star_at_query)
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("stale-check"),
                            {
                                let state = stars.clone();
                                move || stars::stale::panel(state.clone(), stale_mode)
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("star-browse"),
                            {
                                let state = stars.clone();
                                let tax = taxonomy.clone();
                                move || {
                                    stars::browse::panel(
                                        state.clone(),
                                        tax.clone(),
                                        browse_query,
                                        browse_section,
                                    )
                                }
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("star-timeline"),
                            {
                                let state = stars.clone();
                                move || stars::timeline::panel(state.clone())
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("stars-drift"),
                            {
                                let state = stars.clone();
                                move || stars::drift::panel(state.clone())
                            },
                        ))
                        // 依赖图谱 / X 检索 / 工具类。
                        .child(when(
                            move || active_app.get() == Some("deps-why"),
                            {
                                let state = deps_data.clone();
                                move || deps::why(state.clone(), dep_query)
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("deps-digest"),
                            {
                                let state = deps_changes.clone();
                                move || deps::digest(state.clone())
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("x-search"),
                            {
                                let state = x_items.clone();
                                move || x::search(state.clone(), x_query, x_author)
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("x-top-authors"),
                            {
                                let state = x_items.clone();
                                move || x::authors(state.clone(), x_author)
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("star-x-cross"),
                            {
                                let stars_state = stars.clone();
                                let posts_state = x_items.clone();
                                move || {
                                    cross::panel(
                                        stars_state.clone(),
                                        posts_state.clone(),
                                        cross_query,
                                    )
                                }
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("tech-adoption"),
                            {
                                let state = graph.clone();
                                move || tech::panel(state.clone(), tech_query)
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("llm-mem-fit"),
                            move || llm::panel(memo),
                        ))
                        .child(when(
                            move || active_app.get() == Some("github-repos"),
                            {
                                let repos = github_repos.clone();
                                let commits = github_commits.clone();
                                let selected_repo = github_selected_repo.clone();
                                let platform = platform.clone();
                                move || {
                                    github::panel(
                                        repos.clone(),
                                        commits.clone(),
                                        github_selected,
                                        selected_repo.clone(),
                                        platform.load_token().is_some(),
                                    )
                                }
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("github-files"),
                            {
                                let repos = github_repos.clone();
                                let entries = github_entries.clone();
                                let file = github_file.clone();
                                let selected_repo = github_selected_repo.clone();
                                let path_ref = github_path_ref.clone();
                                let file_ref = github_file_ref.clone();
                                let platform = platform.clone();
                                move || {
                                    github::files_panel(
                                        repos.clone(),
                                        entries.clone(),
                                        file.clone(),
                                        github_selected,
                                        github_path,
                                        selected_repo.clone(),
                                        path_ref.clone(),
                                        file_ref.clone(),
                                        platform.load_token().is_some(),
                                    )
                                }
                            },
                        ))
                        .child(when(
                            move || active_app.get() == Some("github-issues"),
                            {
                                let repos = github_repos.clone();
                                let issues = github_issues.clone();
                                let selected_repo = github_selected_repo.clone();
                                let state_ref = github_issue_state_ref.clone();
                                let open_url = open_url.clone();
                                let platform = platform.clone();
                                move || {
                                    github::issues_panel(
                                        repos.clone(),
                                        issues.clone(),
                                        github_selected,
                                        github_issue_state,
                                        state_ref.clone(),
                                        selected_repo.clone(),
                                        open_url.clone(),
                                        platform.load_token().is_some(),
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
