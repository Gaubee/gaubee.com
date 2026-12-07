//! gaubee-x：个人多端工具入口。
//!
//! 第一块能力是视频下载：X 与 YouTube 共用一套 UI，
//! 平台差异全部收在 `platform` 适配层里。

pub mod apps;
pub mod engine;
pub mod packages;
pub mod platform;
pub mod ui;
pub mod views;

use std::rc::Rc;
use std::sync::Arc;

use nsh_base::theme;
use nsh_base::{nav_page, nav_stack};
use nsh_core::element::desktop::window as app_window;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine::model::{Format, MediaInfo};
use crate::platform::Platform;
#[cfg(not(target_arch = "wasm32"))]
use crate::platform::Progress;
use crate::ui::{Glass, Squircle};
use crate::views::remote::RemoteState;
use crate::views::{
    cross, deps, github, github_edit, github_workspace, llm, stars, tech, terminal, video, x,
};

/// iOS 式底部固定应用栏。
const PINNED: [&'static str; 4] = ["stars-search", "github", "x-video-download", "settings"];

#[native_module("gaubee-x/native")]
fn native(registry: &mut Registry) {
    registry.register::<App>();
    // 壁纸与 Kubai 图标等静态资源随包分发。
    registry.assets(assets!());
}

/// NSH 的 `background` 走宿主 runtime；桌面宿主没有预装 Tokio reactor，
/// 这里建一个并把 enter guard 留到进程结束，网络任务才能跑。
#[cfg(not(target_arch = "wasm32"))]
fn runtime() -> &'static tokio::runtime::Runtime {
    use std::sync::OnceLock;
    static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    RUNTIME.get_or_init(|| {
        #[cfg(not(target_arch = "wasm32"))]
        {
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
                .expect("tokio runtime")
        }
        #[cfg(target_arch = "wasm32")]
        {
            tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .expect("tokio runtime")
        }
    })
}

fn ensure_tokio() {
    #[cfg(not(target_arch = "wasm32"))]
    std::mem::forget(runtime().enter());
}

/// Web 单线程：`background` 只是把 future 包成与桌面相同的 `Result` 形状，
/// 真正的调度由外层的 `spawn` 负责。
#[cfg(target_arch = "wasm32")]
fn background<F>(
    future: F,
) -> impl std::future::Future<Output = std::result::Result<F::Output, String>> + 'static
where
    F: std::future::Future + 'static,
    F::Output: 'static,
{
    async move { Ok(future.await) }
}

/// 应用根组件：应用目录 + 登录卡片 + 当前应用的视图。
#[component]
pub fn App() -> impl IntoElement {
    ensure_tokio();
    let platform: Arc<dyn Platform> = platform::default_platform();
    let platform_name = platform.name();
    // 更新中心：首页横条与设置页“关于”共用同一份状态。
    let update_state = signal(crate::engine::update::UpdateState::Idle);
    // 最近一次发现的新版本（Failed 时也保留，便于重试/展示）。
    let last_update = signal(None::<crate::engine::update::UpdateInfo>);
    // 下载/安装过程中的补充提示（权限、安装器错误等）。
    let update_hint = signal(String::new());
    // 同一版本被“稍后”隐藏后不再出现；检测到更高版本会重新显示。
    let dismissed_version = signal(None::<String>);

    // 新版本首次启动：清理上一版本留下的 APK/.part。
    #[cfg(target_os = "android")]
    {
        let update_dir = platform.update_dir();
        let _ = crate::engine::update::clean_after_upgrade(
            &update_dir,
            env!("CARGO_PKG_VERSION"),
            None,
        );
    }
    #[cfg(not(target_arch = "wasm32"))]
    let manual_check = signal(false);
    #[cfg(not(target_arch = "wasm32"))]
    let update_checking = signal(false);
    #[cfg(not(target_arch = "wasm32"))]
    let check_update: Rc<dyn Fn(bool)> = {
        let platform = platform.clone();
        Rc::new(move |manual: bool| {
            // 启动静默检查与手动检查共用一条通道，避免并发把状态搅乱。
            if update_checking.get() {
                return;
            }
            update_checking.set(true);
            manual_check.set(manual);
            if manual {
                update_state.set(crate::engine::update::UpdateState::Checking);
            }
            let http = platform.http();
            let token = platform.load_token();
            let handle = background(async move {
                crate::engine::update::check(http, env!("CARGO_PKG_VERSION"), token).await
            });
            spawn(async move {
                // 检查结果只能在“没有下载任务”时覆盖状态：启动检查较慢，
                // 可能在用户已经开始下载后才返回，不能把 Downloading/Ready
                // 打回 Available。
                let can_replace = || {
                    !matches!(
                        update_state.get(),
                        crate::engine::update::UpdateState::Downloading { .. }
                            | crate::engine::update::UpdateState::Ready { .. }
                    )
                };
                match handle.await {
                    Ok(Ok(Some(info))) => {
                        last_update.set(Some(info.clone()));
                        if can_replace() {
                            update_state.set(crate::engine::update::UpdateState::Available(info));
                        }
                    }
                    Ok(Ok(None)) => {
                        if can_replace() {
                            update_state.set(crate::engine::update::UpdateState::UpToDate);
                        }
                    }
                    // 后台静默检查失败不打扰界面；手动检查才展示错误与重试。
                    Ok(Err(error)) if manual_check.get() => {
                        update_state.set(crate::engine::update::UpdateState::Failed(error))
                    }
                    Err(error) if manual_check.get() => {
                        update_state.set(crate::engine::update::UpdateState::Failed(format!(
                            "检查任务失败：{error}"
                        )))
                    }
                    Ok(Err(_)) | Err(_) => {}
                }
                update_checking.set(false);
            });
        })
    };
    #[cfg(target_arch = "wasm32")]
    let check_update: Rc<dyn Fn(bool)> = Rc::new(|_| {});
    // 手动检查入口：设置页按钮只调用这一层，启动检查走 `check_update(false)`。
    let check_update_manual: Rc<dyn Fn()> = {
        let check_update = check_update.clone();
        Rc::new(move || check_update(true))
    };
    #[cfg(not(target_arch = "wasm32"))]
    check_update(false);

    // 应用内下载：多路候选 + `.part` 续传，完成后进入 Ready 等用户装。
    #[cfg(not(target_arch = "wasm32"))]
    let start_update: Rc<dyn Fn()> = {
        let platform = platform.clone();
        Rc::new(move || {
            if update_state.get().is_busy() {
                return;
            }
            let Some(info) = update_state
                .get()
                .info()
                .cloned()
                .or_else(|| last_update.get())
            else {
                return;
            };
            let dest = platform
                .update_dir()
                .join(crate::engine::update::apk_file_name(&info.version));
            // 已经下完的同一个版本（上次 Running 时下载完成、进程随后被杀）：
            // 直接回到 Ready，不再重下。`.apk` 只会在完整校验后由 `.part` 改名。
            if dest.is_file() {
                update_hint.set(String::new());
                update_state.set(crate::engine::update::UpdateState::Ready { info, path: dest });
                return;
            }
            let urls = crate::engine::update::download_urls(&info.url, cfg!(target_os = "android"));
            // 上次中断的 `.part` 已经有多少字节，先显示出来，避免从 0% 跳。
            let received = std::fs::metadata(dest.with_extension("part"))
                .map(|meta| meta.len())
                .unwrap_or(0);
            update_hint.set(String::new());
            update_state.set(crate::engine::update::UpdateState::Downloading {
                info: info.clone(),
                received,
                total: None,
            });
            let http = platform.http();
            #[cfg(target_os = "android")]
            let install_platform = platform.clone();
            let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<(u64, Option<u64>)>();
            let on_progress: Progress = Arc::new(move |done, total| {
                let _ = tx.send((done, total));
            });
            let download_info = info.clone();
            let handle = background(async move {
                crate::engine::update::download_apk(http, &urls, &dest, on_progress).await
            });
            spawn(async move {
                while let Some((received, total)) = rx.recv().await {
                    update_state.set(crate::engine::update::UpdateState::Downloading {
                        info: download_info.clone(),
                        received,
                        total,
                    });
                }
            });
            spawn(async move {
                match handle.await {
                    Ok(Ok(path)) => {
                        update_state.set(crate::engine::update::UpdateState::Ready {
                            info: info.clone(),
                            path: path.clone(),
                        });
                        // 需求 3：下载完成直接拉起系统安装器；没有「安装未知
                        // 应用」权限时保留 Ready，用户授权后点“安装”即可。
                        #[cfg(target_os = "android")]
                        match install_platform.can_install_apps() {
                            Ok(true) => {
                                if let Err(error) = install_platform.install_apk(&path) {
                                    update_hint.set(error);
                                }
                            }
                            Ok(false) => update_hint
                                .set("APK 已下载。允许「安装未知应用」后点“安装”。".into()),
                            Err(error) => update_hint.set(error),
                        }
                    }
                    Ok(Err(error)) => {
                        update_hint.set(error.clone());
                        update_state.set(crate::engine::update::UpdateState::Failed(error))
                    }
                    Err(error) => {
                        let error = format!("下载任务失败：{error}");
                        update_hint.set(error.clone());
                        update_state.set(crate::engine::update::UpdateState::Failed(error))
                    }
                }
            });
        })
    };
    #[cfg(target_arch = "wasm32")]
    let start_update: Rc<dyn Fn()> = Rc::new(|| {});

    // 首页横条与设置页共用的唯一动作入口。
    #[cfg(not(target_arch = "wasm32"))]
    let update_action: Rc<dyn Fn()> = {
        let platform = platform.clone();
        let start_update = start_update.clone();
        let check_update_manual = check_update_manual.clone();
        Rc::new(move || match update_state.get() {
            crate::engine::update::UpdateState::Available(info) => {
                if cfg!(target_os = "android") {
                    start_update();
                } else {
                    let _ = platform.open_url(&info.release_url);
                }
            }
            crate::engine::update::UpdateState::Checking
            | crate::engine::update::UpdateState::Downloading { .. } => {}
            crate::engine::update::UpdateState::Ready { path, .. } => {
                #[cfg(target_os = "android")]
                {
                    match platform.can_install_apps() {
                        Ok(true) => {
                            update_hint.set(
                                platform
                                    .install_apk(&path)
                                    .err()
                                    .unwrap_or_else(|| "已打开系统安装器，请确认安装。".into()),
                            );
                        }
                        Ok(false) => {
                            update_hint.set("请允许「安装未知应用」，返回后再点安装。".into());
                            if let Err(error) = platform.open_install_settings() {
                                update_hint.set(error);
                            }
                        }
                        Err(error) => update_hint.set(error),
                    }
                }
                #[cfg(not(target_os = "android"))]
                {
                    let _ = &path;
                }
            }
            crate::engine::update::UpdateState::Failed(_) => {
                if last_update.get().is_some() {
                    start_update();
                } else {
                    check_update_manual();
                }
            }
            crate::engine::update::UpdateState::Idle
            | crate::engine::update::UpdateState::UpToDate => check_update_manual(),
        })
    };
    #[cfg(target_arch = "wasm32")]
    let update_action: Rc<dyn Fn()> = Rc::new(|| {});
    let url = signal(String::new());
    let busy = signal(false);
    let status = signal("粘贴 X 或 YouTube 链接开始".to_string());
    let info = signal(None::<MediaInfo>);
    let downloading = signal(None::<String>);
    let progress = signal(None::<(u64, Option<u64>)>);
    let saved = signal(String::new());
    let media_failed = signal(false);
    // 失败原因是否为「空输入」：提交时定格，之后用户开始打字也不会把
    // 提示改成「链接无法识别」或冒出无效的「重试」。
    let media_empty_prompt = signal(false);

    let auth_login = signal(None::<String>);
    let auth_status = signal(if platform.load_token().is_some() {
        "验证已保存的登录…".to_string()
    } else {
        "未登录".to_string()
    });
    let waiting = signal(false);
    // 已拿到 token、正在向 GitHub 校验账号。锁屏用它和 `waiting` 一起切换到 loading。
    let verifying = signal(false);
    // 登录锁：桌面/Android 启动后先锁屏，验证 token 或完成 OAuth 才解锁。
    let unlocked = signal(std::env::var_os("GAUBEE_X_SKIP_LOGIN").is_some());
    let auth_url = signal(None::<String>);
    // 导航栈：None = 首页，Some(app) = 应用页。栈顶是当前页面，也是动画的唯一来源。
    let routes = signal(vec![None::<&'static str>]);
    // 首页：应用搜索与最近使用。
    let home_query = signal(String::new());
    let stars_section = signal("stars-search");
    let x_section = signal("x-search");
    // GitHub 工作区：四个 tab 共用一个当前仓库。
    let github_section = signal("repos");
    let github_show_list = signal(true);
    let recent_apps = signal(vec![
        "stars-search",
        "github",
        "x-video-download",
        "settings",
    ]);
    // 外观偏好：0 跟随系统 / 1 浅色 / 2 深色。
    let appearance = signal(0u8);
    // 系统栏图标跟随实际主题：浅色用深色图标，深色用亮色图标；
    // 「跟随系统」时读系统 uiMode。NSH 宿主也会在 appearance 变化时重设，
    // 这里显式再设一次，覆盖启动早期宿主默认值与页面切换的时序差。
    #[cfg(target_os = "android")]
    {
        let platform = platform.clone();
        effect(move || {
            let dark_theme = match appearance.get() {
                1 => false,
                2 => true,
                _ => platform.system_dark_theme(),
            };
            let _ = platform.set_system_bar_theme(dark_theme);
        });
    }
    // 本地 nshpkg：桌面扫 `~/.gaubee-x/packages/`；Android 扫应用私有
    // `files/packages/`；Web 恒为空（没有包验签路径，见 `crate::packages`）。
    let local_packages_dir = platform.packages_dir();
    let local_packages = signal(crate::packages::scan_in(&local_packages_dir));
    let package_status = signal(String::new());

    let open_app: Rc<dyn Fn(&'static str)> = {
        let recent_apps = recent_apps;
        let stars_section = stars_section;
        let x_section = x_section;
        let github_section = github_section;
        let github_show_list = github_show_list;
        let routes = routes;
        Rc::new(move |id| {
            let github_target = match id {
                "github" | "github-repos" => Some("repos"),
                "github-files" => Some("files"),
                "github-issues" => Some("issues"),
                "github-edit" => Some("edit"),
                _ => None,
            };
            if let Some(section) = github_target {
                github_section.set(section);
                github_show_list.set(section == "repos");
            }
            let (target, section) = if crate::apps::is_star_section(id) {
                ("stars-search", Some(id))
            } else if crate::apps::is_x_section(id) {
                ("x-search", Some(id))
            } else if id == "youtube-download" {
                ("x-video-download", None)
            } else if github_target.is_some() {
                ("github", None)
            } else {
                (id, None)
            };
            if let Some(section) = section {
                if crate::apps::is_star_section(section) {
                    stars_section.set(section);
                } else if crate::apps::is_x_section(section) {
                    x_section.set(section);
                }
            }
            let mut list = recent_apps.get();
            list.retain(|item| *item != target);
            list.insert(0, target);
            list.truncate(4);
            recent_apps.set(list);
            // 首页 → 应用页是 push；应用页内换应用只替换栈顶。
            routes.update(|stack| {
                if stack.len() > 1 {
                    *stack.last_mut().expect("stack top") = Some(target);
                } else {
                    stack.push(Some(target));
                }
            });
        })
    };

    // 应用页自定义顶栏的返回：只负责出栈，系统返回键由 nav_stack 原生处理。
    let go_back: Rc<dyn Fn()> = Rc::new(move || {
        routes.update(|stack| {
            if stack.len() > 1 {
                stack.pop();
            }
        });
    });

    // 系统层 Dock 的点击入口：Dock 已移出首页内容，需要独立持有开应用函数。
    let open_from_dock = open_app.clone();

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
    let flow_days = signal(7u64);
    let readme_state = stars::readme::ReadmeState::new(platform.clone());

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

    // GitHub 单文件编辑：仓库槽与「GitHub 仓库」共用，状态常驻 App 作用域。
    let github_edit_state =
        github_edit::EditState::new(platform.clone(), github_selected_repo.clone());

    // 终端：应用命令面板；仓库槽与「GitHub 仓库」共享，日志/输入常驻 App 作用域。
    let terminal_state = terminal::TerminalState::new(
        platform.clone(),
        github_selected_repo.clone(),
        github_selected,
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

    // GitHub 工作区的本地 UI 状态：搜索、类型筛选、临时仓库展开、列表/详情。
    let github_query = signal(String::new());
    let github_filter = signal("all");
    let github_temp_open = signal(false);
    let github_last_selected = signal(String::new());
    // 终端 `use` 也会改 github_selected；那条路径不经过工作区的 select_repo，
    // 这里统一让旧目录/文件/Issues 失效，避免串仓库。
    {
        let path_ref = github_path_ref.clone();
        let file_ref = github_file_ref.clone();
        let entries = github_entries.clone();
        let file = github_file.clone();
        let issues = github_issues.clone();
        let commits = github_commits.clone();
        effect(move || {
            let current = github_selected.get();
            if current == github_last_selected.get() {
                return;
            }
            github_last_selected.set(current.clone());
            github_show_list.set(true);
            github_path.set(String::new());
            if let Ok(mut guard) = path_ref.lock() {
                guard.clear();
            }
            if let Ok(mut guard) = file_ref.lock() {
                guard.clear();
            }
            entries.clear();
            file.clear();
            issues.clear();
            if !current.is_empty() {
                commits.restart();
            }
        });
    }

    // 登录线程与 UI 之间只通过这个槽交换结果。
    type LoginSlot = std::sync::Arc<std::sync::Mutex<Option<std::result::Result<String, String>>>>;
    let login_slot: LoginSlot = std::sync::Arc::new(std::sync::Mutex::new(None));
    // Android scheme 回跳的一次性 nonce：开始登录时写入，回跳时比对。
    let auth_nonce: Arc<std::sync::Mutex<Option<String>>> = Arc::new(std::sync::Mutex::new(None));

    // Android 自定义 scheme 监听：浏览器授权完成后通过 intent:// 拉起 App。
    // 冷启动时链接是 app 地址（`app_url`），运行中则由 `next_url_scheme_open_for` 收。
    #[cfg(not(target_arch = "wasm32"))]
    {
        let slot = login_slot.clone();
        let nonce_slot = auth_nonce.clone();
        spawn(async move {
            let mut pending = Vec::new();
            if let Some(url) = app_url().await {
                pending.push(url);
            }
            loop {
                let url = if let Some(url) = pending.pop() {
                    url
                } else {
                    next_url_scheme_open_for(engine::browser_login::SCHEME).await
                };
                let Some(callback) = engine::browser_login::parse_callback(&url) else {
                    continue;
                };
                let expected = nonce_slot.lock().ok().and_then(|guard| guard.clone());
                if let Some(expected) = expected.as_deref() {
                    if callback.nonce.as_deref() != Some(expected) {
                        continue;
                    }
                }
                let result = match (callback.token, callback.error) {
                    (Some(token), _) if !token.is_empty() => Ok(token),
                    (_, Some(error)) => Err(format!("授权未完成：{error}")),
                    _ => continue,
                };
                if let Ok(mut guard) = slot.lock() {
                    *guard = Some(result);
                }
            }
        });
    }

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
                    // 先验证 token 确实属于 Owner 账号，再保存并解锁；
                    // 不能只凭“拿到了 token”就进主界面。
                    auth_status.set("登录成功，正在验证账号…".into());
                    verifying.set(true);
                    let http = platform_poll.http();
                    let platform_save = platform_poll.clone();
                    let token_for_check = token.clone();
                    let handle =
                        background(async move { engine::auth::user(http, &token_for_check).await });
                    spawn(async move {
                        match handle.await {
                            Ok(Ok(user)) => {
                                let _ = platform_save.save_token(Some(&token));
                                auth_login.set(Some(user.login));
                                auth_status.set("已登录".into());
                                verifying.set(false);
                                waiting.set(false);
                                unlocked.set(true);
                            }
                            Ok(Err(e)) => {
                                let _ = platform_save.save_token(None);
                                auth_status.set(format!("登录失败：{e}"));
                                verifying.set(false);
                                waiting.set(false);
                                unlocked.set(false);
                            }
                            Err(e) => {
                                let _ = platform_save.save_token(None);
                                auth_status.set(format!("登录验证任务失败：{e}"));
                                verifying.set(false);
                                waiting.set(false);
                                unlocked.set(false);
                            }
                        }
                    });
                }
                Err(e) => {
                    auth_status.set(e);
                    verifying.set(false);
                    waiting.set(false);
                }
            }
        });
        std::mem::forget(handle);
    }

    // 已保存的 token：静默验证一次，失败就提示重新登录。
    if let Some(token) = platform.load_token() {
        let http = platform.http();
        let platform_for_token = platform.clone();
        // 启动校验也走同一套 loading 体验：不闪现可点的登录按钮。
        verifying.set(true);
        let handle = background(async move { engine::auth::user(http, &token).await });
        spawn(async move {
            match handle.await {
                Ok(Ok(user)) => {
                    auth_login.set(Some(user.login));
                    auth_status.set("已登录".into());
                    verifying.set(false);
                    unlocked.set(true);
                }
                Ok(Err(e)) => {
                    let _ = platform_for_token.save_token(None);
                    auth_status.set(format!("已保存的登录失效：{e}"));
                    verifying.set(false);
                    unlocked.set(false);
                }
                Err(e) => {
                    auth_status.set(format!("验证登录失败：{e}"));
                    verifying.set(false);
                    unlocked.set(false);
                }
            }
        });
    }

    // Web：读取 OAuth 回跳 fragment，并监听其他标签页写入的登录态。
    #[cfg(target_arch = "wasm32")]
    {
        let slot = login_slot.clone();
        nsh_core::storage::Storage::on_change(move |change| {
            let same_key = change.key().is_none() || change.key() == Some("gaubee_x_token");
            if !same_key {
                return;
            }
            if let Some(token) = change.value() {
                if let Ok(mut guard) = slot.lock() {
                    *guard = Some(Ok(token.to_string()));
                }
            }
        });
        let slot = login_slot.clone();
        spawn(async move {
            let Some(url) = app_url().await else {
                return;
            };
            let Some(callback) = engine::browser_login::parse_web_callback(&url) else {
                return;
            };
            // token 已经落在内存里的 callback 上；从地址栏和当前历史记录里清掉
            // fragment，避免 `#auth_token=...` 被截图、分享或后退时重新暴露。
            let _ = crate::platform::web::clear_auth_fragment();
            match (callback.token, callback.error) {
                (Some(token), _) if !token.is_empty() => {
                    if let Ok(mut guard) = slot.lock() {
                        *guard = Some(Ok(token));
                    }
                }
                (_, Some(error)) => {
                    auth_status.set(format!("登录失败：{error}"));
                    verifying.set(false);
                    waiting.set(false);
                }
                _ => {}
            }
        });
    }

    // 浏览器授权：桌面走 loopback，Android 走自定义 scheme（Chrome 拦截 HTTPS→HTTP）。
    #[cfg(not(target_arch = "wasm32"))]
    let start_login: Rc<dyn Fn()> = {
        let platform = platform.clone();
        let login_slot = login_slot.clone();
        let auth_nonce = auth_nonce.clone();
        Rc::new(move || {
            auth_status.set("正在打开浏览器…".into());
            waiting.set(true);
            verifying.set(false);
            // `open_url` 是 NSH 的引擎服务，必须在组件/引擎线程调用；
            // 放进 std::thread 里会静默失效（Android 上表现为一直“正在打开浏览器”）。
            let prepared = (|| -> std::result::Result<_, String> {
                if cfg!(target_os = "android") {
                    let nonce = engine::auth::make_nonce();
                    if let Ok(mut guard) = auth_nonce.lock() {
                        *guard = Some(nonce.clone());
                    }
                    let url = engine::browser_login::authorize_url_scheme(&nonce);
                    auth_url.set(Some(url.clone()));
                    platform.open_url(&url)?;
                    return Ok(None);
                }
                let (listener, port) = engine::browser_login::bind_loopback()?;
                let nonce = engine::auth::make_nonce();
                let url = engine::browser_login::authorize_url(port);
                auth_url.set(Some(url.clone()));
                platform.open_url(&url)?;
                Ok(Some((listener, nonce)))
            })();
            match prepared {
                Ok(Some((listener, nonce))) => {
                    let slot_for_thread = login_slot.clone();
                    std::thread::spawn(move || {
                        let result = engine::browser_login::wait_for_token(listener, &nonce);
                        if let Ok(mut guard) = slot_for_thread.lock() {
                            *guard = Some(result);
                        }
                    });
                }
                Ok(None) => {}
                Err(error) => {
                    auth_status.set(error);
                    waiting.set(false);
                }
            }
        })
    };
    #[cfg(target_arch = "wasm32")]
    let start_login: Rc<dyn Fn()> = {
        Rc::new(move || {
            auth_status.set("正在打开 GitHub 授权…".into());
            waiting.set(true);
            verifying.set(false);
            let origin = engine::browser_login::web_origin();
            let url = engine::browser_login::authorize_url_portal(&origin);
            auth_url.set(Some(url.clone()));
            // Web 使用同标签跳转：授权完成后回到的仍是这一个页面，不额外留一个标签。
            if let Err(error) = crate::platform::web::navigate_same_tab(&url) {
                auth_status.set(error);
                waiting.set(false);
            }
        })
    };

    // 收藏数据由 `views::remote::RemoteState` 统一管理：线程跑请求，
    // 结果投槽，组件作用域的 interval 取回信号（详见该模块注释）。

    let parse: Rc<dyn Fn()> = {
        let platform = platform.clone();
        Rc::new(move || {
            let raw = url.get();
            if raw.trim().is_empty() {
                media_failed.set(true);
                media_empty_prompt.set(true);
                status.set("请输入 X 或 YouTube 链接".into());
                return;
            }
            media_failed.set(false);
            media_empty_prompt.set(false);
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
                        media_failed.set(false);
                        status.set(format!(
                            "{} · {} 个档位",
                            meta.source.label(),
                            meta.formats.len()
                        ));
                        info.set(Some(meta));
                    }
                    Ok(Err(e)) => {
                        media_failed.set(true);
                        status.set(e);
                    }
                    Err(e) => {
                        media_failed.set(true);
                        status.set(format!("解析任务失败：{e}"));
                    }
                }
                busy.set(false);
            });
        })
    };

    // 下载一个档位：进度通过 channel 回到 UI，完成后写入 saved 路径。
    let download_format: Rc<dyn Fn(Format)> = {
        let platform = platform.clone();
        Rc::new(move |format: Format| {
            #[cfg(target_arch = "wasm32")]
            {
                status.set("Web 预览版不支持下载到本地".into());
                return;
            }
            #[cfg(not(target_arch = "wasm32"))]
            {
                let Some(meta) = info.get() else {
                    return;
                };
                if !format.downloadable {
                    status.set("这个档位需要合并音视频，当前版本暂不支持".into());
                    return;
                }
                downloading.set(Some(format.id.clone()));
                progress.set(None);
                saved.set(String::new());
                status.set(format!("开始下载 {}…", format.label));
                let platform = platform.clone();
                let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<(u64, Option<u64>)>();
                let on_progress: Progress = Arc::new(move |done, total| {
                    let _ = tx.send((done, total));
                });
                let fmt = format.clone();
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
                        Ok(Ok(file)) => {
                            saved.set(file.display);
                            status.set("下载完成".into());
                        }
                        Ok(Err(error)) => status.set(error),
                        Err(error) => status.set(format!("下载任务失败：{error}")),
                    }
                    downloading.set(None);
                    progress.set(None);
                });
            }
        })
    };

    let reset_media: Rc<dyn Fn()> = Rc::new(move || {
        url.set(String::new());
        info.set(None);
        saved.set(String::new());
        progress.set(None);
        downloading.set(None);
        busy.set(false);
        media_failed.set(false);
        media_empty_prompt.set(false);
        status.set("粘贴 X 或 YouTube 链接开始".into());
    });

    // 页面外壳：首页与应用页共用同一套布局，用 `page_app` 决定显示哪一层。
    // 用 Rc<Fn> 是为了同一帧里渲染两份（底层首页 + 上层应用页），
    // 各自保留自己的滚动位置与输入状态。
    let start_login_for_shell = start_login.clone();
    let shell: Rc<dyn Fn(Signal<Option<&'static str>>, Rc<dyn Fn()>) -> AnyElement> = Rc::new(
        move |page_app: Signal<Option<&'static str>>, back: Rc<dyn Fn()>| {
            let back = back.clone();
            let platform = platform.clone();
            let update_action = update_action.clone();
            let update_action_for_settings = update_action.clone();
            let open_home = open_app.clone();
            let open_recent = open_app.clone();
            let open_settings = open_app.clone();
            let stars_home = stars.clone();
            // 首页 GitHub 卡要区分「验证已保存登录中」与「未连接」。
            let verifying_home = verifying;
            let package_platform = platform.clone();
            let packages_dir_for_ui = local_packages_dir.clone();
            let is_desktop = move || window().width.0 >= 1024.0;
            view()
                .flex_row()
                .flex_1()
                .relative()
                // 页面底色必须画在普通视图上：macOS 26 的 NavPage 会把
                // `.bg()` 让给原生玻璃宿主，只设 nav_page 背景时应用页
                // 会露出系统窗口灰（#1E1E1E），玻璃卡片随即失去层次。
                .bg(move || {
                    if page_app.get().is_none() {
                        AdaptiveColor::TRANSPARENT
                    } else {
                        theme().background
                    }
                })
                .text_color(move || theme().foreground)
                // 全屏底色由本视图铺满（背景绘制包含 padding 区域）。
                // 安全区不在根视图统一加 padding：首页内容、应用页顶栏和
                // 正文各自避让系统栏，顶栏材质才能铺到状态栏下（Edge-to-edge）。
                // 壁纸只属于首页：应用页用不透明主题底色，转场时像实体
                // 卡片一样盖住左移的首页，壁纸不再跟着应用页滑动。
                .child(when(
                    move || page_app.get().is_none(),
                    crate::ui::ios_background,
                ))
            .child(
                view()
                    .flex_col()
                    .flex_1()
                    .relative()
                    .pb(move || {
                        if page_app.get().is_none() {
                            px(88.0)
                        } else {
                            // 应用页正文直接铺到窗口底边，底部安全区由正文
                            // 内边距避让，滚动内容可以穿过系统导航栏。
                            px(0.0)
                        }
                    })
                    // 应用页顶栏：返回 + 标题；首页用大标题，不出现这条。
            .child(when(
                move || page_app.get().is_some(),
                move || {
                    let title = page_app
                        .get()
                        .and_then(crate::apps::find_app)
                        .map(|app| app.name.to_string())
                        .unwrap_or_else(|| "gaubee-x".into());
                    let back = back.clone();
                    // 材质铺到状态栏下，只有返回/标题所在的一行避让安全区；
                    // 底部分隔线也随之横贯全宽。
                    view()
                        .flex_col()
                        .pt_safe_area()
                        .glass_bar()
                        .border_b_1()
                        .border_color(move || theme().border)
                        .child(
                            view()
                                .flex_row()
                                .items_center()
                                .gap_2()
                                .pl(move || px(16.0 + safe_area().left.0))
                                .pr(move || px(16.0 + safe_area().right.0))
                                .h(px(56.0))
                                .child(
                                    view()
                                        .flex_row()
                                        .items_center()
                                        .gap_1()
                                        .px_2()
                                        .py_1()
                                        .rounded(px(8.0)).squircle()
                                        .transition().active(|s| s.opacity(0.6))
                                        .test_id("back")
                                        .on_press(move || back())
                                        .text_color(move || theme().muted_foreground)
                                        .child(crate::ui::icon_at("chevron-left", 18.0))
                                        .child(text("应用").text_size(px(12.0))),
                                )
                                .child(
                                    text(title)
                                        .text_size(px(20.0))
                                        .font_weight(FontWeight::BOLD),
                                ),
                        )
                },
            ))
            .child(
                scroll().flex_1().test_id("app-scroll").child(
                    view()
                        .flex_col()
                        .gap_6()
                        // 首页没有系统栏材质，标题区自己避让状态栏；
                        // 应用页的顶部安全区已由顶栏承担。所有页面正文的
                        // 底边都留出导航栏高度，最后一项能滚到系统栏上方。
                        .pt(move || {
                            px(16.0
                                + if page_app.get().is_none() {
                                    safe_area().top.0
                                } else {
                                    0.0
                                })
                        })
                        .pb(move || px(16.0 + safe_area().bottom.0))
                        .pl(move || px(16.0 + safe_area().left.0))
                        .pr(move || px(16.0 + safe_area().right.0))
                        .w_full()
                        .max_w(px(1000.0))
                        .self_center()
                        // 首页 = iOS 式桌面：搜索 + 网格小组件 + 应用图标网格。
                        .child(when(
                            move || page_app.get().is_none(),
                            move || {
                                let open_home = open_home.clone();
                                let open_recent = open_recent.clone();
                                let open_settings = open_settings.clone();
                                let stars_home = stars_home.clone();
                                let query = home_query.get().trim().to_lowercase();
                                let matched = move |app: &crate::apps::AppDef| -> bool {
                                    query.is_empty()
                                        || app.name.to_lowercase().contains(&query)
                                        || app.summary.to_lowercase().contains(&query)
                                        || app.keywords().contains(query.as_str())
                                        || app.id.contains(query.as_str())
                                };
                                let update_action = update_action.clone();
                                view()
                                    .flex_col()
                                    .gap_5()
                                    .child(when(
                                        move || {
                                            let state = update_state.get();
                                            let Some(info) =
                                                state.info().cloned().or_else(|| last_update.get())
                                            else {
                                                return false;
                                            };
                                            if dismissed_version.get().as_deref()
                                                == Some(info.version.as_str())
                                            {
                                                return false;
                                            }
                                            match state {
                                                crate::engine::update::UpdateState::Available(_)
                                                | crate::engine::update::UpdateState::Downloading {
                                                    ..
                                                }
                                                | crate::engine::update::UpdateState::Ready { .. } => true,
                                                crate::engine::update::UpdateState::Failed(_) => {
                                                    last_update.get().is_some()
                                                }
                                                _ => false,
                                            }
                                        },
                                        move || {
                                            let state = update_state.get();
                                            let Some(info) =
                                                state.info().cloned().or_else(|| last_update.get())
                                            else {
                                                return view();
                                            };
                                            let version = info.version.clone();
                                            let info_for_title = info.clone();
                                            let info_for_detail = info.clone();
                                            // `when` 只在“是否有更新卡片”翻转时重建；卡片内部
                                            // 的文案必须自己订阅状态，否则 Available→Ready
                                            // 后按钮仍停在“下载”。
                                            let title_now = Rc::new(move || {
                                                match update_state.get() {
                                                    crate::engine::update::UpdateState::Downloading { .. } => {
                                                        format!("正在下载 v{}", info_for_title.version)
                                                    }
                                                    crate::engine::update::UpdateState::Ready { .. } => {
                                                        format!("v{} 已下载完成", info_for_title.version)
                                                    }
                                                    crate::engine::update::UpdateState::Failed(_) => {
                                                        format!("v{} 更新失败", info_for_title.version)
                                                    }
                                                    _ => format!(
                                                        "发现新版本 v{}",
                                                        info_for_title.version
                                                    ),
                                                }
                                            });
                                            let detail_now = Rc::new(move || {
                                                let state = update_state.get();
                                                let hint = update_hint.get();
                                                if !hint.is_empty()
                                                    && !matches!(
                                                        state,
                                                        crate::engine::update::UpdateState::Failed(_)
                                                    )
                                                {
                                                    return hint;
                                                }
                                                match state {
                                                    crate::engine::update::UpdateState::Available(_) => {
                                                        crate::engine::update::summarize_notes(
                                                            &info_for_detail.notes,
                                                            120,
                                                        )
                                                    }
                                                    crate::engine::update::UpdateState::Downloading {
                                                        received,
                                                        total,
                                                        ..
                                                    } => crate::engine::update::progress_label(
                                                        received, total,
                                                    ),
                                                    crate::engine::update::UpdateState::Ready { .. } => {
                                                        "点击安装，由系统确认安装包。".into()
                                                    }
                                                    crate::engine::update::UpdateState::Failed(error) => {
                                                        error
                                                    }
                                                    _ => String::new(),
                                                }
                                            });
                                            let action = update_action.clone();
                                            let downloading_now = Rc::new(move || {
                                                matches!(
                                                    update_state.get(),
                                                    crate::engine::update::UpdateState::Checking
                                                        | crate::engine::update::UpdateState::Downloading { .. }
                                                )
                                            });
                                            let detail_for_show = detail_now.clone();
                                            let detail_for_text = detail_now.clone();
                                            let downloading_for_bg = downloading_now.clone();
                                            let downloading_for_text = downloading_now.clone();
                                            view()
                                                .flex_col()
                                                .gap_2()
                                                .p_3()
                                                // 首页壁纸上的卡片与其它小组件同材质，次级
                                                // 文案才在亮暗壁纸上都可读。
                                                .glass_surface()
                                                .border_1()
                                                .border_color(move || theme().border)
                                                .rounded(px(12.0))
                                                .squircle()
                                                .child(
                                                    view()
                                                        .flex_row()
                                                        .items_center()
                                                        .justify_between()
                                                        .gap_2()
                                                        .child(
                                                            view()
                                                                .flex_row()
                                                                .items_center()
                                                                .gap_2()
                                                                .child(crate::ui::icon_at(
                                                                    "download", 16.0,
                                                                ))
                                                                .child(
                                                                    text(move || title_now())
                                                                        .text_size(px(12.0))
                                                                        .font_weight(
                                                                            FontWeight::SEMIBOLD,
                                                                        ),
                                                                ),
                                                        )
                                                        .child(
                                                            view()
                                                                .px_2()
                                                                .py_1()
                                                                .rounded(px(8.0))
                                                                .squircle()
                                                                .transition()
                                                                .active(|s| s.opacity(0.6))
                                                                .test_id("update-dismiss")
                                                                .on_press(move || {
                                                                    dismissed_version.set(Some(
                                                                        version.clone(),
                                                                    ))
                                                                })
                                                                .child(
                                                                    text("稍后")
                                                                        .text_size(px(11.0))
                                                                        .text_color(move || {
                                                                            theme()
                                                                                .secondary_foreground
                                                                        }),
                                                                ),
                                                        ),
                                                )
                                                .child(when(
                                                    move || !detail_for_show().is_empty(),
                                                    move || {
                                                        let detail = detail_for_text.clone();
                                                        view().child(
                                                            text(move || detail())
                                                                .text_size(px(11.0))
                                                                .text_color(move || {
                                                                    theme().secondary_foreground
                                                                }),
                                                        )
                                                    },
                                                ))
                                                .child(
                                                    view()
                                                        .flex_row()
                                                        .items_center()
                                                        .gap_2()
                                                        .child(
                                                            view()
                                                                .px_3()
                                                                .py_1()
                                                                .rounded(px(8.0))
                                                                .squircle()
                                                                .bg(move || {
                                                                    if downloading_for_bg() {
                                                                        theme().muted
                                                                    } else {
                                                                        theme().primary
                                                                    }
                                                                })
                                                                .transition()
                                                                .active(|s| s.opacity(0.7))
                                                                .test_id("update-download")
                                                                .on_press(move || action())
                                                                .child(
                                                                    text(move || {
                                                                        crate::engine::update::action_label(
                                                                            &update_state.get(),
                                                                            cfg!(target_os = "android"),
                                                                        )
                                                                    })
                                                                    .text_size(px(11.0))
                                                                    .font_weight(
                                                                        FontWeight::SEMIBOLD,
                                                                    )
                                                                    .text_color(move || {
                                                                        if downloading_for_text() {
                                                                            theme().muted_foreground
                                                                        } else {
                                                                            theme().primary_foreground
                                                                        }
                                                                    }),
                                                                ),
                                                        ),
                                                )
                                        },
                                    ))
                                    // 搜索应用。
                                    .child(
                                        view()
                                            .flex_row()
                                            .items_center()
                                            .gap_2()
                                            .px_3()
                                            .py_1()
                                            .glass_surface()
                                            .border_1()
                                            .border_color(move || theme().border)
                                            .rounded(px(12.0)).squircle()
                                            .text_color(move || theme().secondary_foreground)
                                            .child(crate::ui::icon_at("search", 18.0))
                                            .child(
                                                input()
                                                    .flex_1()
                                                    .value(move || home_query.get())
                                                    .placeholder("搜索应用，例如收藏、GitHub")
                                                    // 占位色不跟随半透明输入框默认的 50% 前景：
                                                    // 固定用 secondary_foreground，配合 88% 白底；
                                                    // 渲染截图实测灰墙处由 1.7:1 提到 ≥6.5:1
                                                    // （亮 6.63:1 / 暗 8.12:1）。
                                                    .placeholder_color(move || {
                                                        let theme = theme();
                                                        if dark() {
                                                            theme.secondary_foreground.dark
                                                        } else {
                                                            theme.secondary_foreground.light
                                                        }
                                                    })
                                                    .px_0()
                                                    .py_2()
                                                    .bg(AdaptiveColor::TRANSPARENT)
                                                    .text_color(move || theme().foreground)
                                                    .on_change(move |text: &str| {
                                                        home_query.set(text.to_string())
                                                    }),
                                            )
                                            .child(when(
                                                move || !home_query.get().is_empty(),
                                                move || {
                                                    view()
                                                        .w(px(28.0))
                                                        .h(px(28.0))
                                                        .items_center()
                                                        .justify_center()
                                                        .rounded(px(14.0)).squircle()
                                                        .transition().active(|s| s.opacity(0.5))
                                                        .on_press(move || {
                                                            home_query.set(String::new())
                                                        })
                                                        .child(crate::ui::icon_at("x", 14.0))
                                                },
                                            )),
                                    )
                                    // 网格小组件：iOS 主屏式 2×2 卡片（搜索时隐藏）。
                                    .child(when(move || home_query.get().trim().is_empty() && !desktop(), {
                                        let open_settings = open_settings.clone();
                                        let open_widget = open_home.clone();
                                        let open_recent = open_recent.clone();
                                        let stars_home = stars_home.clone();
                                        move || {
                                            // 首页也有收藏卡：进入首页（或数据被清空）时
                                            // 静默拉一次，否则骨架会永久常驻（卡片路径
                                            // 自己不会触发加载）。`ensure_loaded` 自带
                                            // 「有数据/正在加载就不动」的守卫，不会重复请求。
                                            stars_home.ensure_loaded();
                                            let stars_data = stars_home.data;
                                            let stars_busy = stars_home.busy;
                                            let stars_status = stars_home.status;
                                            view()
                                                .grid()
                                                .grid_cols(move || {
                                                    if is_desktop() { 6u16 } else { 4u16 }
                                                })
                                                .gap_3()
                                                // GitHub 小组件。
                                                .child({
                                                    let open_github = open_settings.clone();
                                                    view()
                                                        .col_span(2)
                                                        .row_span(2)
                                                        .flex_col()
                                                        .justify_between()
                                                        .gap_2()
                                                        .p_4()
                                                        .glass_surface()
                                                        .border_1()
                                                        .border_color(move || theme().border)
                                                        .rounded(px(16.0)).squircle()
                                                        .active(|s| s.opacity(0.75))
                                                        .on_press(move || open_github("settings"))
                                                        .child(
                                                            view()
                                                                .flex_row()
                                                                .items_center()
                                                                .gap_2()
                                                                .text_color(move || {
                                                                    theme().secondary_foreground
                                                                })
                                                                .child(crate::ui::icon_at(
                                                                    "repo", 18.0,
                                                                ))
                                                                .child(
                                                                    text("GitHub")
                                                                        .text_size(px(11.0)),
                                                                ),
                                                        )
                                                        .child(
                                                            // 验证已保存的登录期间，账号名还未知：
                                                            // 与副文案的「验证已保存的登录…」矛盾
                                                            // 的「未连接」不再显示，改写为验证中。
                                                            text(move || {
                                                                if let Some(login) = auth_login.get() {
                                                                    format!("@{login}")
                                                                } else if verifying_home.get() {
                                                                    "验证中…".into()
                                                                } else {
                                                                    "未连接".into()
                                                                }
                                                            })
                                                            .text_size(px(20.0))
                                                            .font_weight(FontWeight::BOLD),
                                                        )
                                                        .child(when(
                                                            // 验证中已经由上面的「验证中…」表达，
                                                            // 副文案留空，避免同屏两句冲突状态。
                                                            move || !verifying_home.get(),
                                                            move || {
                                                                text(move || auth_status.get())
                                                                    .text_size(px(10.0))
                                                                    .text_color(move || {
                                                                        theme().secondary_foreground
                                                                    })
                                                            },
                                                        ))
                                                        .child(
                                                            view()
                                                                .flex_row()
                                                                .items_center()
                                                                .justify_between()
                                                                .child(
                                                                    text("账号与权限")
                                                                        .text_size(px(10.0))
                                                                        .text_color(move || {
                                                                            theme()
                                                                                .secondary_foreground
                                                                        }),
                                                                )
                                                                .child(crate::ui::icon_at(
                                                                    "chevron-right",
                                                                    14.0,
                                                                )),
                                                        )
                                                })
                                                // 收藏小组件。
                                                .child({
                                                    let open_stars = open_widget.clone();
                                                    view()
                                                        .col_span(2)
                                                        .row_span(2)
                                                        .flex_col()
                                                        .justify_between()
                                                        .gap_2()
                                                        .p_4()
                                                        .glass_surface()
                                                        .border_1()
                                                        .border_color(move || theme().border)
                                                        .rounded(px(16.0)).squircle()
                                                        .active(|s| s.opacity(0.75))
                                                        .on_press(move || {
                                                            open_stars("stars-search")
                                                        })
                                                        .child(
                                                            view()
                                                                .flex_row()
                                                                .items_center()
                                                                .gap_2()
                                                                .text_color(move || {
                                                                    theme().secondary_foreground
                                                                })
                                                                .child(crate::ui::icon_at(
                                                                    "bookmark",
                                                                    18.0,
                                                                ))
                                                                .child(
                                                                    text("收藏")
                                                                        .text_size(px(11.0)),
                                                                ),
                                                        )
                                                        .child(
                                                            // 三态：有数据 → 数值；正在加载 → 骨架；
                                                            // 加载完仍无数据（未登录/失败）→ 明确空态，
                                                            // 绝不停在骨架或破折号上。
                                                            when(
                                                                move || stars_data.get().is_some(),
                                                                move || {
                                                                    text(move || {
                                                                        stars_data
                                                                            .get()
                                                                            .map(|list| {
                                                                                format!("{}", list.len())
                                                                            })
                                                                            .unwrap_or_default()
                                                                    })
                                                                    .text_size(px(24.0))
                                                                    .font_weight(FontWeight::BOLD)
                                                                },
                                                            )
                                                            .otherwise({
                                                                move || {
                                                                    when(
                                                                        move || stars_busy.get(),
                                                                        move || {
                                                                            // 骨架一档更亮 + 呼吸动画：
                                                                            // 既与卡片底拉开对比，也表明「还在加载」。
                                                                            view()
                                                                                .h(px(24.0))
                                                                                .w(px(56.0))
                                                                                .rounded(px(6.0))
                                                                                .squircle()
                                                                                .bg(crate::ui::skeleton_fill())
                                                                                .animate_pulse()
                                                                        },
                                                                    )
                                                                    .otherwise(move || {
                                                                        // 明确空态：加载中以外的无数据，
                                                                        // 把 RemoteState 的状态行原样带出来
                                                                        // （未登录/网络失败的文案），
                                                                        // 而不是留一个无解释的空档。
                                                                        text(move || stars_status.get())
                                                                            .text_size(px(12.0))
                                                                            .font_weight(FontWeight::MEDIUM)
                                                                            .text_color(move || {
                                                                                theme().secondary_foreground
                                                                            })
                                                                    })
                                                                }
                                                            }),
                                                        )
                                                        .child(
                                                            text("个星标")
                                                                .text_size(px(10.0))
                                                                .text_color(move || {
                                                                    theme().secondary_foreground
                                                                }),
                                                        )
                                                        .child(
                                                            view()
                                                                .flex_row()
                                                                .items_center()
                                                                .justify_between()
                                                                .child(
                                                                    text("搜索与筛选")
                                                                        .text_size(px(10.0))
                                                                        .text_color(move || {
                                                                            theme()
                                                                                .secondary_foreground
                                                                        }),
                                                                )
                                                                .child(crate::ui::icon_at(
                                                                    "chevron-right",
                                                                    14.0,
                                                                )),
                                                        )
                                                })
                                                // 最近使用小组件。
                                                .child({
                                                    let open_recent = open_recent.clone();
                                                    view()
                                                        .col_span(move || {
                                                            if is_desktop() { 2u16 } else { 4u16 }
                                                        })
                                                        .row_span(2)
                                                        .flex_col()
                                                        .gap_2()
                                                        .p_4()
                                                        .glass_surface()
                                                        .border_1()
                                                        .border_color(move || theme().border)
                                                        .rounded(px(16.0)).squircle()
                                                        .child(
                                                            view()
                                                                .flex_row()
                                                                .items_center()
                                                                .justify_between()
                                                                .child(
                                                                    text("最近使用")
                                                                        .text_size(px(11.0))
                                                                        .text_color(move || {
                                                                            theme()
                                                                                .secondary_foreground
                                                                        }),
                                                                )
                                                                .child(
                                                                    // 计数与展示行数同口径（最多 3 行）：
                                                                    // 之前显示 4 而只有 3 行，读起来自相矛盾。
                                                                    text(move || {
                                                                        format!(
                                                                            "{}",
                                                                            recent_rows(
                                                                                recent_apps.get()
                                                                                    .len()
                                                                            )
                                                                        )
                                                                    })
                                                                    .text_size(px(10.0))
                                                                    .text_color(move || {
                                                                        theme().secondary_foreground
                                                                    }),
                                                                ),
                                                        )
                                                        .children(
                                                            recent_apps
                                                                .get()
                                                                .into_iter()
                                                                .take(RECENT_ROWS)
                                                                .filter_map(|id| {
                                                                    let app =
                                                                        crate::apps::find_app(id)?;
                                                                    let open_item =
                                                                        open_recent.clone();
                                                                    Some(
                                                                        view()
                                                                            .flex_row()
                                                                            .items_center()
                                                                            .gap_2()
                                                                            .py_1()
                                                                            .rounded(px(8.0)).squircle()
                                                                            .active(|s| {
                                                                                s.opacity(0.7)
                                                                            })
                                                                            .on_press(move || {
                                                                                open_item(app.id)
                                                                            })
                                                                            .child(
                                                                                crate::ui::kubai_icon(
                                                                                    app.id,
                                                                                    18.0,
                                                                                ),
                                                                            )
                                                                            .child(
                                                                                text(app.name)
                                                                                    .text_size(
                                                                                        px(11.0),
                                                                                    ),
                                                                            ),
                                                                    )
                                                                }),
                                                        )
                                                })
                                        }
                                    }))
                                    // 桌面：左侧负一屏 + 右侧应用网格；移动：单列应用网格。
                                    .child(when(desktop, {
                                        let open_panel = open_home.clone();
                                        let open_grid = open_home.clone();
                                        let stars_panel = stars_home.clone();
                                        move || {
                                            let open_panel = open_panel.clone();
                                            let open_grid = open_grid.clone();
                                            view()
                                                .flex_row()
                                                .items_start()
                                                .gap_6()
                                                .child(negative_panel(
                                                    auth_login,
                                                    auth_status,
                                                    stars_panel.clone(),
                                                    recent_apps,
                                                    open_panel,
                                                ))
                                                .child(
                                                    view()
                                                        .flex_1()
                                                        .child(app_grid(home_query, open_grid)),
                                                )
                                        }
                                    }))
                                    .child(when(
                                        move || !desktop(),
                                        {
                                            let open_grid = open_home.clone();
                                            move || {
                                                let open_grid = open_grid.clone();
                                                app_grid(home_query, open_grid)
                                            }
                                        },
                                    ))
                                    // 搜索空态。
                                    .child(when(
                                        move || {
                                            let query =
                                                home_query.get().trim().to_lowercase();
                                            !query.is_empty()
                                                && !crate::apps::APPS.iter().any(|app| {
                                                    app.name.to_lowercase().contains(&query)
                                                        || app
                                                            .summary
                                                            .to_lowercase()
                                                            .contains(&query)
                                                        || app
                                                            .keywords()
                                                            .contains(query.as_str())
                                                        || app.id.contains(query.as_str())
                                                })
                                        },
                                        move || {
                                            crate::ui::empty_state(
                                                "search",
                                                "没有匹配的应用",
                                                "换一个关键词，或清除搜索查看全部。",
                                            )
                                        },
                                    ))
                            },
                        ))
                        // 设置：外观、数据来源与关于。
                        .child(when(
                            move || page_app.get() == Some("settings"),
                            move || {
                                let update_action = update_action_for_settings.clone();
                                view()
                                    .flex_col()
                                    .gap_4()
                                    .child(
                                        view()
                                            .flex_col()
                                            .gap_2()
                                            .child(
                                                text("外观")
                                                    .text_size(px(13.0))
                                                    .font_weight(FontWeight::SEMIBOLD),
                                            )
                                            .child(
                                                view()
                                                    .flex_col()
                                                    .gap_3()
                                                    .p_4()
                                                    .glass()
                                                    .border_1()
                                                    .border_color(move || theme().border)
                                                    .rounded(px(12.0)).squircle()
                                                    .child(
                                                        view()
                                                            .flex_col()
                                                            .gap_1()
                                                            .child(
                                                                text("主题")
                                                                    .text_size(px(14.0))
                                                                    .font_weight(
                                                                        FontWeight::SEMIBOLD,
                                                                    ),
                                                            )
                                                            .child(
                                                                text("默认跟随系统，也可固定为浅色或深色。")
                                                                    .text_size(px(11.0))
                                                                    .text_color(move || {
                                                                        theme()
                                                                            .muted_foreground
                                                                    }),
                                                            ),
                                                    )
                                                    .child(
                                                        view()
                                                            .flex_row()
                                                            .gap_1()
                                                            .p_1()
                                                            .rounded(px(10.0)).squircle()
                                                            .bg(move || theme().muted)
                                                            .children(
                                                                [
                                                                    (0u8, "跟随系统"),
                                                                    (1, "浅色"),
                                                                    (2, "深色"),
                                                                ]
                                                                .into_iter()
                                                                .map(|(value, label)| {
                                                                    view()
                                                                        .flex_1()
                                                                        .items_center()
                                                                        .py_2()
                                                                        .rounded(px(8.0)).squircle()
                                                                        .bg(move || {
                                                                            if appearance.get()
                                                                                == value
                                                                            {
                                                                                theme().card
                                                                            } else {
                                                                                theme().muted
                                                                            }
                                                                        })
                                                                        .active(|s| {
                                                                            s.opacity(0.7)
                                                                        })
                                                                        .on_press(move || {
                                                                            appearance.set(value);
                                                                            set_color_scheme(
                                                                                match value {
                                                                                    1 => Appearance::Light,
                                                                                    2 => Appearance::Dark,
                                                                                    _ => Appearance::System,
                                                                                },
                                                                            );
                                                                        })
                                                                        .child(
                                                                            text(label)
                                                                                .text_size(px(12.0))
                                                                                .font_weight(
                                                                                    FontWeight::MEDIUM,
                                                                                )
                                                                                .text_color(
                                                                                    move || {
                                                                                        if appearance
                                                                                            .get()
                                                                                            == value
                                                                                        {
                                                                                            theme()
                                                                                                .foreground
                                                                                        } else {
                                                                                            theme()
                                                                                                .muted_foreground
                                                                                        }
                                                                                    },
                                                                                ),
                                                                        )
                                                                }),
                                                            ),
                                                    ),
                                            ),
                                    )
                                    .child(
                                        view()
                                            .flex_col()
                                            .gap_2()
                                            .child(
                                                text("数据")
                                                    .text_size(px(13.0))
                                                    .font_weight(FontWeight::SEMIBOLD),
                                            )
                                            .child(
                                                view()
                                                    .flex_col()
                                                    .gap_1()
                                                    .p_4()
                                                    .glass()
                                                    .border_1()
                                                    .border_color(move || theme().border)
                                                    .rounded(px(12.0)).squircle()
                                                    .child(
                                                        text("数据来源")
                                                            .text_size(px(13.0))
                                                            .font_weight(
                                                                FontWeight::SEMIBOLD,
                                                            ),
                                                    )
                                                    .child(
                                                        text("gaubee.com 公开投影 + GitHub 只读 API")
                                                            .text_size(px(11.0))
                                                            .text_color(move || {
                                                                theme().muted_foreground
                                                            }),
                                                    ),
                                            ),
                                    )
                                    .child(
                                        view()
                                            .flex_col()
                                            .gap_2()
                                            .child(
                                                text("本地包")
                                                    .text_size(px(13.0))
                                                    .font_weight(FontWeight::SEMIBOLD),
                                            )
                                            .child(
                                                view()
                                                    .flex_col()
                                                    .gap_2()
                                                    .p_4()
                                                    .glass()
                                                    .border_1()
                                                    .border_color(move || theme().border)
                                                    .rounded(px(12.0)).squircle()
                                                    .child(
                                                        view()
                                                            .flex_row()
                                                            .items_center()
                                                            .justify_between()
                                                            .child(
                                                                text(move || {
                                                                    format!(
                                                                        "已发现 {} 个 .nshpkg",
                                                                        local_packages.get().len()
                                                                    )
                                                                })
                                                                .text_size(px(13.0))
                                                                .font_weight(FontWeight::SEMIBOLD),
                                                            )
                                                            .child(
                                                                when(
                                                                    {
                                                                        let dir =
                                                                            packages_dir_for_ui
                                                                                .clone();
                                                                        move || {
                                                                            package_dir_label(&dir)
                                                                                .is_some()
                                                                        }
                                                                    },
                                                                    {
                                                                        let dir =
                                                                            packages_dir_for_ui
                                                                                .clone();
                                                                        move || {
                                                                            text(
                                                                                package_dir_label(&dir)
                                                                                    .unwrap_or_default(),
                                                                            )
                                                                            .text_size(px(10.0))
                                                                            .text_color(move || {
                                                                                theme().muted_foreground
                                                                            })
                                                                        }
                                                                    },
                                                                )
                                                            ),
                                                    )
                                                    .child(when(
                                                        cfg!(not(target_arch = "wasm32")),
                                                        {
                                                            let packages = local_packages;
                                                            let status = package_status;
                                                            let import_dir =
                                                                packages_dir_for_ui.clone();
                                                            move || {
                                                                let import_dir = import_dir.clone();
                                                                view()
                                                                    .flex_row()
                                                                    .items_center()
                                                                    .justify_center()
                                                                    .py_1()
                                                                    .rounded(px(8.0))
                                                                    .squircle()
                                                                    .bg(move || theme().muted)
                                                                    .text_color(move || {
                                                                        theme().muted_foreground
                                                                    })
                                                                    .transition()
                                                                    .active(|style| style.opacity(0.7))
                                                                    .test_id("package-import")
                                                                    .on_press(move || {
                                                                        status.set(
                                                                            "选择 .nshpkg…".into(),
                                                                        );
                                                                        let import_dir = import_dir.clone();
                                                                        spawn(async move {
                                                                            let dialog = nsh_core::file_dialog::OpenDialog::files()
                                                                                .filter(nsh_core::file_dialog::FileFilter::new(
                                                                                    "nshpkg",
                                                                                    ["nshpkg"],
                                                                                ))
                                                                                .title("导入 nshpkg 包");
                                                                            let picked =
                                                                                nsh_core::element::pick_paths(dialog).await;
                                                                            match picked {
                                                                                Ok(None) => status.set(
                                                                                    "已取消导入".into(),
                                                                                ),
                                                                                Ok(Some(paths)) => {
                                                                                    let mut messages =
                                                                                        Vec::new();
                                                                                    for path in paths {
                                                                                        match crate::packages::import(&path, &import_dir) {
                                                                                            Ok(imported) => {
                                                                                                messages.push(format!(
                                                                                                    "已导入 {}（build {}）{}",
                                                                                                    imported.package.id,
                                                                                                    imported.package.build,
                                                                                                    if imported.renamed {
                                                                                                        "，同名已存，另存为新文件"
                                                                                                    } else {
                                                                                                        ""
                                                                                                    }
                                                                                                ));
                                                                                            }
                                                                                            Err(error) => {
                                                                                                messages.push(format!(
                                                                                                    "导入失败：{error}"
                                                                                                ));
                                                                                                break;
                                                                                            }
                                                                                        }
                                                                                    }
                                                                                    if messages.is_empty() {
                                                                                        messages.push(
                                                                                            "没有可导入的文件".into(),
                                                                                        );
                                                                                    }
                                                                                    packages.set(crate::packages::scan_in(&import_dir));
                                                                                    status.set(messages.join("；"));
                                                                                }
                                                                                Err(error) => status.set(
                                                                                    format!("打开选择器失败：{error}"),
                                                                                ),
                                                                            }
                                                                        });
                                                                    })
                                                                    .child(
                                                                        text("导入 .nshpkg")
                                                                            .text_size(px(11.0))
                                                                            .font_weight(FontWeight::SEMIBOLD),
                                                                    )
                                                            }
                                                        },
                                                    ))
                                                    .child(each(
                                                        move || local_packages.get(),
                                                        |pkg: &crate::packages::LocalPackage| {
                                                            (pkg.id.clone(), pkg.build, pkg.path.clone())
                                                        },
                                                        {
                                                            let open_platform = package_platform.clone();
                                                            move |pkg: ReadSignal<
                                                                crate::packages::LocalPackage,
                                                            >,
                                                                  _| {
                                                                let package = pkg.get();
                                                                let path = package.path.clone();
                                                                let open_platform = open_platform.clone();
                                                                view()
                                                                    .flex_row()
                                                                    .items_center()
                                                                    .justify_between()
                                                                    .gap_2()
                                                                    .py_1()
                                                                    .on_press(move || {
                                                                        let opened = open_platform.open_package(&path);
                                                                        match opened {
                                                                            Ok(()) => package_status
                                                                                .set(package_open_message()),
                                                                            Err(error) => package_status
                                                                                .set(error),
                                                                        }
                                                                    })
                                                                    .child(
                                                                        view()
                                                                            .flex_col()
                                                                            .gap_1()
                                                                            .child(
                                                                                text(format!(
                                                                                    "{} · {}",
                                                                                    package.name,
                                                                                    package.id
                                                                                ))
                                                                                .text_size(px(12.0)),
                                                                            )
                                                                            .child(
                                                                                text(if package.valid {
                                                                                    format!(
                                                                                        "v{} · build {}",
                                                                                        package.version,
                                                                                        package.build
                                                                                    )
                                                                                } else {
                                                                                    package
                                                                                        .error
                                                                                        .clone()
                                                                                        .unwrap_or_default()
                                                                                })
                                                                                .text_size(px(10.0))
                                                                                .text_color(move || {
                                                                                    theme().muted_foreground
                                                                                }),
                                                                            ),
                                                                    )
                                                                    .child(
                                                                        text(if package.valid {
                                                                            "已验证"
                                                                        } else {
                                                                            "验签失败"
                                                                        })
                                                                        .text_size(px(10.0))
                                                                        .font_weight(FontWeight::SEMIBOLD)
                                                                        .text_color(move || {
                                                                            if package.valid {
                                                                                theme().primary
                                                                            } else {
                                                                                theme().destructive
                                                                            }
                                                                        }),
                                                                    )
                                                            }
                                                        },
                                                    ))
                                                    .child(
                                                        text(move || {
                                                            let message = package_status.get();
                                                            if message.is_empty() {
                                                                package_footnote()
                                                            } else {
                                                                message
                                                            }
                                                        })
                                                        .text_size(px(10.0))
                                                        .text_color(move || theme().muted_foreground),
                                                    ),
                                            ),
                                    )
                                    .child(
                                        view()
                                            .flex_col()
                                            .gap_2()
                                            .child(
                                                text("关于")
                                                    .text_size(px(13.0))
                                                    .font_weight(FontWeight::SEMIBOLD),
                                            )
                                            .child(
                                                view()
                                                    .flex_col()
                                                    .gap_3()
                                                    .p_4()
                                                    .glass()
                                                    .border_1()
                                                    .border_color(move || theme().border)
                                                    .rounded(px(12.0)).squircle()
                                                    .child(
                                                        view()
                                                            .flex_row()
                                                            .items_center()
                                                            .justify_between()
                                                            .gap_2()
                                                            .child(
                                                                view()
                                                                    .flex_col()
                                                                    .gap_1()
                                                                    .child(
                                                                        text("gaubee-x")
                                                                            .text_size(px(14.0))
                                                                            .font_weight(
                                                                                FontWeight::SEMIBOLD,
                                                                            ),
                                                                    )
                                                                    .child(
                                                                        text(format!(
                                                                            "v{} · {} · Rust + NSH 原生 UI",
                                                                            env!("CARGO_PKG_VERSION"),
                                                                            platform_name
                                                                        ))
                                                                        .text_size(px(11.0))
                                                                        .text_color(move || {
                                                                            theme()
                                                                                .muted_foreground
                                                                        }),
                                                                    ),
                                                            )
                                                            .child(
                                                                text("NSH")
                                                                    .text_size(px(11.0))
                                                                    .text_color(move || {
                                                                        theme().muted_foreground
                                                                    }),
                                                            ),
                                                    )
                                                    // Web 不展示更新入口；桌面/Android 显示完整状态。
                                                    .child(when(
                                                        move || {
                                                            cfg!(not(
                                                                target_arch = "wasm32"
                                                            ))
                                                        },
                                                        move || {
                                                            let action = update_action.clone();
                                                            view()
                                                                .flex_col()
                                                                .gap_2()
                                                                .pt_3()
                                                                .border_t_1()
                                                                .border_color(move || {
                                                                    theme().border
                                                                })
                                                                .child(
                                                                    view()
                                                                        .flex_row()
                                                                        .items_center()
                                                                        .justify_between()
                                                                        .gap_3()
                                                                        .child(
                                                                            text(move || {
                                                                                crate::engine::update::status_label(
                                                                                    &update_state.get(),
                                                                                )
                                                                            })
                                                                            .flex_1()
                                                                            .text_size(px(12.0))
                                                                            .font_weight(
                                                                                FontWeight::SEMIBOLD,
                                                                            )
                                                                            .text_color(move || {
                                                                                match update_state.get() {
                                                                                    crate::engine::update::UpdateState::Failed(_) => {
                                                                                        theme().destructive
                                                                                    }
                                                                                    _ => theme().muted_foreground,
                                                                                }
                                                                            }),
                                                                        )
                                                                        .child(
                                                                            view()
                                                                                .flex_shrink_0()
                                                                                .px_3()
                                                                                .py_1()
                                                                                .rounded(px(8.0))
                                                                                .squircle()
                                                                                .bg(move || {
                                                                                    if update_state.get().is_busy() {
                                                                                        theme().muted
                                                                                    } else {
                                                                                        theme().primary
                                                                                    }
                                                                                })
                                                                                .text_color(move || {
                                                                                    if update_state.get().is_busy() {
                                                                                        theme().muted_foreground
                                                                                    } else {
                                                                                        theme().primary_foreground
                                                                                    }
                                                                                })
                                                                                .transition()
                                                                                .active(|s| s.opacity(0.7))
                                                                                .test_id("update-check")
                                                                                .on_press(move || action())
                                                                                .child(
                                                                                    text(move || {
                                                                                        crate::engine::update::action_label(
                                                                                            &update_state.get(),
                                                                                            cfg!(target_os = "android"),
                                                                                        )
                                                                                    })
                                                                                    .text_size(px(11.0))
                                                                                    .font_weight(
                                                                                        FontWeight::SEMIBOLD,
                                                                                    ),
                                                                                ),
                                                                        ),
                                                                )
                                                                .child(when(
                                                                    move || {
                                                                        matches!(
                                                                            update_state.get(),
                                                                            crate::engine::update::UpdateState::Available(_)
                                                                        )
                                                                    },
                                                                    move || {
                                                                        let crate::engine::update::UpdateState::Available(info) =
                                                                            update_state.get()
                                                                        else {
                                                                            return view();
                                                                        };
                                                                        let summary =
                                                                            crate::engine::update::summarize_notes(
                                                                                &info.notes, 200,
                                                                            );
                                                                        if summary.is_empty() {
                                                                            return view();
                                                                        }
                                                                        view().child(
                                                                            text(summary)
                                                                                .text_size(px(11.0))
                                                                                .text_color(move || {
                                                                                    theme()
                                                                                        .muted_foreground
                                                                                }),
                                                                        )
                                                                    },
                                                                ))
                                                                .child(when(
                                                                    move || {
                                                                        !update_hint.get().is_empty()
                                                                            && !matches!(
                                                                                update_state.get(),
                                                                                crate::engine::update::UpdateState::Failed(_)
                                                                            )
                                                                    },
                                                                    move || {
                                                                        view().child(
                                                                            text(move || update_hint.get())
                                                                                .text_size(px(11.0))
                                                                                .text_color(move || {
                                                                                    theme().muted_foreground
                                                                                }),
                                                                        )
                                                                    },
                                                                ))
                                                                .child(
                                                                    text(if cfg!(
                                                                        target_os = "android"
                                                                    ) {
                                                                        "应用内多路下载（GitHub / 加速代理 / 镜像），支持断点续传；完成后交给系统安装器确认。"
                                                                    } else {
                                                                        "桌面自动安装包暂未提供，将打开发布页。"
                                                                    })
                                                                    .text_size(px(10.0))
                                                                    .text_color(move || {
                                                                        theme().muted_foreground
                                                                    }),
                                                                )
                                                        },
                                                    ))
                                                    .child(when(
                                                        move || {
                                                            cfg!(target_arch = "wasm32")
                                                        },
                                                        move || {
                                                            view()
                                                                .flex_col()
                                                                .gap_2()
                                                                .pt_3()
                                                                .border_t_1()
                                                                .border_color(move || {
                                                                    theme().border
                                                                })
                                                                .child(
                                                                    view()
                                                                        .flex_row()
                                                                        .items_center()
                                                                        .justify_between()
                                                                        .gap_3()
                                                                        .child(
                                                                            view()
                                                                                .flex_col()
                                                                                .gap_1()
                                                                                .child(
                                                                                    text("Android 版")
                                                                                        .text_size(px(12.0))
                                                                                        .font_weight(FontWeight::SEMIBOLD),
                                                                                )
                                                                                .child(
                                                                                    text("下载 APK 安装包，由系统确认安装。")
                                                                                        .text_size(px(10.0))
                                                                                        .text_color(move || {
                                                                                            theme().muted_foreground
                                                                                        }),
                                                                                ),
                                                                        )
                                                                        .child(
                                                                            view()
                                                                                .flex_shrink_0()
                                                                                .px_3()
                                                                                .py_1()
                                                                                .rounded(px(8.0))
                                                                                .squircle()
                                                                                .bg(move || theme().primary)
                                                                                .text_color(move || theme().primary_foreground)
                                                                                .transition()
                                                                                .active(|s| s.opacity(0.7))
                                                                                .test_id("download-android-apk")
                                                                                .on_press(move || {
                                                                                    let _ = nsh_core::element::open_url(
                                                                                        "https://x.gaubee.com/download/gaubee-x.apk"
                                                                                            .to_string(),
                                                                                    );
                                                                                })
                                                                                .child(
                                                                                    text("下载")
                                                                                        .text_size(px(11.0))
                                                                                        .font_weight(FontWeight::SEMIBOLD),
                                                                                ),
                                                                        ),
                                                                )
                                                        },
                                                    )),
                                            ),
                                    )
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("x-video-download"),
                            {
                                let parse = parse.clone();
                                let reset = reset_media.clone();
                                let download = download_format.clone();
                                move || {
                                    let parse = parse.clone();
                                    let reset = reset.clone();
                                    let download = download.clone();
                                    video::panel(video::VideoView {
                                        url,
                                        busy,
                                        failed: media_failed,
                                        empty_prompt: media_empty_prompt,
                                        status,
                                        info,
                                        downloading,
                                        progress,
                                        saved,
                                        parse,
                                        reset,
                                        download,
                                    })
                                }
                            },
                        ))
                        // 收藏类应用：一个应用内切换 6 个分区。
                        .child(when(
                            move || page_app.get() == Some("stars-search"),
                            move || stars_tabs(stars_section),
                        ))
                        // 收藏类应用：按 page_app 挂载对应面板；数据共享 StarsState。
                        .child(when(
                            move || {
                                page_app.get() == Some("stars-search")
                                    && stars_section.get() == "stars-search"
                            },
                            {
                                let state = stars.clone();
                                move || stars::search::panel(state.clone(), star_query, star_lang)
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("stars-search") && stars_section.get() == "star-at",
                            {
                                let state = stars.clone();
                                move || stars::star_at::panel(state.clone(), star_at_query)
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("stars-search") && stars_section.get() == "stale-check",
                            {
                                let state = stars.clone();
                                move || stars::stale::panel(state.clone(), stale_mode)
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("stars-search") && stars_section.get() == "star-browse",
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
                            move || page_app.get() == Some("stars-search") && stars_section.get() == "star-timeline",
                            {
                                let state = stars.clone();
                                move || stars::timeline::panel(state.clone())
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("stars-search") && stars_section.get() == "stars-drift",
                            {
                                let state = stars.clone();
                                move || stars::drift::panel(state.clone())
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("stars-search") && stars_section.get() == "star-flow-weekly",
                            {
                                let state = stars.clone();
                                let tax = taxonomy.clone();
                                move || stars::flow::panel(state.clone(), tax.clone(), flow_days)
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("stars-search") && stars_section.get() == "star-readme",
                            {
                                let state = stars.clone();
                                let readme = readme_state.clone();
                                move || stars::readme::panel(state.clone(), readme.clone())
                            },
                        ))
                        // 依赖图谱 / X 检索 / 工具类。
                        .child(when(
                            move || page_app.get() == Some("deps-why"),
                            {
                                let state = deps_data.clone();
                                move || deps::why(state.clone(), dep_query)
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("deps-digest"),
                            {
                                let state = deps_changes.clone();
                                move || deps::digest(state.clone())
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("x-search") && x_section.get() == "x-search",
                            {
                                let state = x_items.clone();
                                move || view().flex_col().gap_2().child(x_tabs(x_section)).child(x::search(state.clone(), x_query, x_author))
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("x-search") && x_section.get() == "x-top-authors",
                            {
                                let state = x_items.clone();
                                move || view().flex_col().gap_2().child(x_tabs(x_section)).child(x::authors(state.clone(), x_author))
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("x-search") && x_section.get() == "star-x-cross",
                            {
                                let stars_state = stars.clone();
                                let posts_state = x_items.clone();
                                move || view().flex_col().gap_2().child(x_tabs(x_section)).child(cross::panel(stars_state.clone(), posts_state.clone(), cross_query))
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("tech-adoption"),
                            {
                                let state = graph.clone();
                                move || tech::panel(state.clone(), tech_query)
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("llm-mem-fit"),
                            move || llm::panel(memo),
                        ))
                        .child(when(
                            move || page_app.get() == Some("github"),
                            {
                                let repos = github_repos.clone();
                                let commits = github_commits.clone();
                                let entries = github_entries.clone();
                                let file = github_file.clone();
                                let issues = github_issues.clone();
                                let selected_repo = github_selected_repo.clone();
                                let path_ref = github_path_ref.clone();
                                let file_ref = github_file_ref.clone();
                                let issue_ref = github_issue_state_ref.clone();
                                let edit = github_edit_state.clone();
                                let open_url = open_url.clone();
                                let start_login = start_login_for_shell.clone();
                                let login = auth_login;
                                let logged_in = platform.load_token().is_some();
                                move || {
                                    github_workspace::workspace(github_workspace::GithubView {
                                        repos: repos.clone(),
                                        commits: commits.clone(),
                                        entries: entries.clone(),
                                        file: file.clone(),
                                        issues: issues.clone(),
                                        selected: github_selected,
                                        selected_repo: selected_repo.clone(),
                                        last_selected: github_last_selected,
                                        section: github_section,
                                        query: github_query,
                                        filter: github_filter,
                                        temp_open: github_temp_open,
                                        show_list: github_show_list,
                                        path: github_path,
                                        path_ref: path_ref.clone(),
                                        file_ref: file_ref.clone(),
                                        issue_state: github_issue_state,
                                        issue_state_ref: issue_ref.clone(),
                                        edit: edit.clone(),
                                        open_url: open_url.clone(),
                                        login,
                                        logged_in,
                                        start_login: start_login.clone(),
                                    })
                                }
                            },
                        ))
                        .child(when(
                            move || page_app.get() == Some("terminal"),
                            {
                                let state = terminal_state.clone();
                                let platform = platform.clone();
                                move || {
                                    terminal::panel(
                                        state.clone(),
                                        github_selected,
                                        platform.load_token().is_some(),
                                    )
                                }
                            },
                        ))
                ),
            ))
            .into_element()
        },
    );

    // 页面栈：首页是栈底，应用页是 push 进来的独立页面。
    // 转场、系统返回、页面生命周期都由 nav_stack 统一管理，
    // 首页与应用页不再共享同一棵条件树。
    let content = move || {
        let shell_page = shell.clone();
        let start_auth = start_login.clone();
        let content_back = go_back.clone();
        let dock_open = open_from_dock.clone();
        view()
            .flex_1()
            .relative()
            .child(
                nav_stack()
                    .flex_1()
                    .z_index(20)
                    .bg(AdaptiveColor::TRANSPARENT)
                    .child(each(
                        move || routes.get(),
                        |route: &Option<&'static str>| route.unwrap_or("home").to_string(),
                        move |route, index| {
                            let app = route.get_untracked();
                            let page_app = signal(app);
                            let page_shell = shell_page.clone();
                            let page_back = content_back.clone();
                            let routes_for_dismiss = routes;
                            // 首页保持透明透出壁纸；应用页用不透明主题底色，
                            // push/pop 时像实体卡片盖住左移的首页。
                            let is_home = app.is_none();
                            nav_page()
                                .header_visible(false)
                                .bg(move || {
                                    if is_home {
                                        AdaptiveColor::TRANSPARENT
                                    } else {
                                        theme().background
                                    }
                                })
                                .child(page_shell(page_app, page_back))
                                .on_dismiss(move || {
                                    let keep = index.get_untracked();
                                    // 栈顶被替换成另一个应用时，旧页面的 dismiss 不能把新页也截掉。
                                    if routes_for_dismiss.get().get(keep).copied() != Some(app) {
                                        return;
                                    }
                                    routes_for_dismiss.update(|stack| stack.truncate(keep));
                                })
                        },
                    )),
            )
            // 系统层 Dock：与页面栈同级、绝对定位，只在首页显示；
            // 不参与首页内容左移，进入应用页即消失（应用页不透明滑入覆盖）。
            // z_index 低于锁屏（50），高于页面栈（20）。
            .child(when(
                move || routes.get().len() == 1,
                move || home_dock(dock_open.clone()),
            ))
            .child(when(
                move || !unlocked.get(),
                move || {
                    lock_screen(
                        auth_status,
                        waiting,
                        verifying,
                        auth_url,
                        start_auth.clone(),
                    )
                },
            ))
    };

    app_window().id("main").content(content)
}

/// 首页 Dock（iOS 式底部固定应用栏）。
///
/// 系统层：挂在页面栈之外、窗口底部安全区之上，不随首页内容滚动/转场左移；
/// 只在页面栈只剩首页时渲染，应用页不透明滑入时随之消失。
fn home_dock(open: Rc<dyn Fn(&'static str)>) -> AnyElement {
    view()
        .absolute()
        .inset_0()
        .z_index(30)
        // 外层只做定位与安全区，空白区域的事件继续落到首页内容。
        .pointer_events(PointerEvents::BoxNone)
        .p_safe_area()
        .flex_col()
        .justify_end()
        .items_center()
        .child(
            view()
                .flex_col()
                .items_center()
                .w_full()
                .px(px(12.0))
                .mb(px(14.0))
                .child(
                    view()
                        .flex_row()
                        .items_center()
                        .gap_1()
                        .p_2()
                        .w_full()
                        .max_w(px(520.0))
                        .glass()
                        .border_1()
                        .border_color(move || theme().border)
                        .rounded(px(22.0))
                        .squircle()
                        .children(PINNED.iter().map(|id| {
                            let app = crate::apps::find_app(id).expect("pinned app");
                            let open_item = open.clone();
                            view()
                                .flex_1()
                                .items_center()
                                .justify_center()
                                .rounded(px(12.0))
                                .squircle()
                                .transition()
                                .active(|s| s.opacity(0.6).scale(0.94))
                                .test_id(&format!("dock-{}", app.id))
                                .on_press(move || open_item(app.id))
                                .child(
                                    view()
                                        .opacity(0.84_f32)
                                        .child(crate::ui::app_icon_tile(app.id, 52.0, 44.0)),
                                )
                        })),
                ),
        )
        .into_element()
}

/// 启动锁屏：未登录时覆盖主界面，必须先完成 GitHub 授权。
fn lock_screen(
    status: Signal<String>,
    waiting: Signal<bool>,
    verifying: Signal<bool>,
    auth_url: Signal<Option<String>>,
    start: Rc<dyn Fn()>,
) -> impl IntoElement {
    view()
        .absolute()
        .inset_0()
        .z_index(50)
        .items_center()
        .justify_center()
        .p_safe_area()
        .bg(AdaptiveColor::rgb(0xffffff, 0x000000).opacity(0.10))
        .backdrop_blur(px(22.0))
        .backdrop_contrast(2.0)
        .backdrop_brightness(0.8)
        .dark(|s| s.backdrop_contrast(1.2).backdrop_brightness(0.8))
        .child(
            view()
                .glass()
                .flex_col()
                .items_center()
                .gap_4()
                .p_8()
                .max_w(px(360.0))
                .rounded(px(28.0))
                .squircle()
                .child(crate::ui::kubai_icon("settings", 72.0))
                .child(
                    text("gaubee-x")
                        .text_size(px(26.0))
                        .font_weight(FontWeight::BOLD),
                )
                .child(
                    text("用 GitHub 解锁")
                        .text_size(px(13.0))
                        .text_color(move || theme().muted_foreground),
                )
                .child(
                    when(
                        move || waiting.get() || verifying.get(),
                        move || {
                            view()
                                .flex_row()
                                .items_center()
                                .justify_center()
                                .gap_2()
                                .child(
                                    view()
                                        .w(px(16.0))
                                        .h(px(16.0))
                                        .rounded_full()
                                        .border_2()
                                        .border_color(move || theme().border)
                                        .border_t_color(move || theme().primary)
                                        .animate_spin(),
                                )
                                .child(
                                    text(move || {
                                        let message = status.get();
                                        if message.is_empty() {
                                            "正在验证账号…".to_string()
                                        } else {
                                            message
                                        }
                                    })
                                    .text_size(px(12.0))
                                    .text_color(move || theme().muted_foreground),
                                )
                        },
                    )
                    .otherwise(move || {
                        let start = start.clone();
                        view()
                            .px_6()
                            .py_3()
                            .rounded(px(12.0))
                            .squircle()
                            .bg(move || theme().primary)
                            .text_color(move || theme().primary_foreground)
                            .transition()
                            .active(|s| s.opacity(0.75).scale(0.97))
                            .on_press(move || start())
                            .child(
                                text("GitHub 登录")
                                    .text_size(px(14.0))
                                    .font_weight(FontWeight::SEMIBOLD),
                            )
                    }),
                )
                .child(when(
                    move || auth_url.get().is_some(),
                    move || {
                        let copy = auth_url.get().unwrap_or_default();
                        view()
                            .px_4()
                            .py_2()
                            .rounded(px(10.0))
                            .squircle()
                            .bg(move || theme().muted)
                            .text_color(move || theme().muted_foreground)
                            .on_press(move || {
                                let _ = nsh_core::element::set_clipboard(copy.clone());
                            })
                            .child(text("浏览器没打开？复制授权链接").text_size(px(11.0)))
                    },
                ))
                .child(when(
                    move || !(waiting.get() || verifying.get()),
                    move || {
                        text(move || status.get())
                            .text_size(px(11.0))
                            .text_color(move || theme().muted_foreground)
                            .text_center()
                    },
                ))
                .child(
                    text("仅 Owner 账号可用；登录后数据只存在本机。")
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground)
                        .text_center(),
                ),
        )
}

/// 设置页「本地包」的目录标签：桌面显示 `~/.gaubee-x/packages/`（HOME 已知且
/// 路径匹配时），其它情况显示真实绝对路径（Android 是应用私有目录）。
/// Web 没有本地包目录，返回 `None`（不显示虚构路径）。
fn package_dir_label(dir: &std::path::Path) -> Option<String> {
    #[cfg(target_arch = "wasm32")]
    {
        let _ = dir;
        None
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        if let Some(home) = std::env::var_os("HOME") {
            let canonical = std::path::Path::new(&home)
                .join(".gaubee-x")
                .join("packages");
            if dir == canonical {
                return Some("~/.gaubee-x/packages/".to_string());
            }
        }
        Some(dir.display().to_string())
    }
}

/// 设置页「本地包」的脚注：各平台能力不同，文案按平台给出事实。
fn package_footnote() -> String {
    #[cfg(target_os = "android")]
    {
        "每个应用一个包；验签通过后点一下，会在应用内独立页面运行（能力受限：无网络/文件/进程）。"
            .to_string()
    }
    #[cfg(any(target_os = "macos", target_os = "linux", target_os = "windows"))]
    {
        "每个应用一个包；验签通过后点一下即可在独立窗口运行。".to_string()
    }
    #[cfg(target_arch = "wasm32")]
    {
        // Web 没有包验签路径（NSH wasm 不依赖 nsh-package），不做假入口。
        "Web 暂不支持运行本地 nshpkg：签名包目前没有 Web 验签路径。".to_string()
    }
}

/// 包成功打开后的状态文案。Android 只是「已发起」：设置页的宿主预验签用
/// 的是每次新建的临时 TrustStore，Activity 里用的是持久化 `NshTrust`，
/// 两者结论可能不同（例如后者已记录更高 build）；真正是否运行以页面为准。
fn package_open_message() -> String {
    #[cfg(target_os = "android")]
    {
        "已发起打开（是否运行以打开后的页面为准）".to_string()
    }
    #[cfg(any(target_os = "macos", target_os = "linux", target_os = "windows"))]
    {
        "已在独立窗口打开".to_string()
    }
    #[cfg(target_arch = "wasm32")]
    {
        "Web 暂不支持运行本地 nshpkg".to_string()
    }
}

/// 应用内分区切换条：iOS 分段控件质感的玻璃胶囊轨道。
fn section_tabs(
    current: Signal<&'static str>,
    sections: &'static [(&'static str, &'static str, &'static str)],
) -> impl IntoElement {
    view().px_4().pb_2().child(
        view()
            .flex_row()
            .gap_1()
            .p_1()
            .w_full()
            .rounded(px(12.0))
            .squircle()
            .glass()
            .children(sections.iter().copied().map(|(id, label, test_id)| {
                view()
                    .flex_1()
                    .items_center()
                    .justify_center()
                    .py_2()
                    .rounded(px(8.0))
                    .squircle()
                    .border_1()
                    .test_id(test_id)
                    .bg(move || {
                        if current.get() == id {
                            theme().card
                        } else {
                            AdaptiveColor::TRANSPARENT
                        }
                    })
                    .border_color(move || {
                        if current.get() == id {
                            theme().border
                        } else {
                            AdaptiveColor::TRANSPARENT
                        }
                    })
                    .text_color(move || {
                        if current.get() == id {
                            theme().foreground
                        } else {
                            theme().muted_foreground
                        }
                    })
                    .transition()
                    .active(|s| s.opacity(0.7))
                    .on_press(move || current.set(id))
                    .child(
                        text(label)
                            .text_size(px(11.0))
                            .font_weight(FontWeight::MEDIUM),
                    )
            })),
    )
}

fn stars_tabs(current: Signal<&'static str>) -> impl IntoElement {
    section_tabs(current, &crate::apps::STAR_SECTIONS)
}

fn x_tabs(current: Signal<&'static str>) -> impl IntoElement {
    section_tabs(current, &crate::apps::X_SECTIONS)
}

fn desktop() -> bool {
    window().width.0 >= 1024.0
}

/// 全部应用网格：iOS 主屏式图标（移动 4 列 / 桌面 6 列）。
fn app_grid(query: Signal<String>, open: Rc<dyn Fn(&'static str)>) -> impl IntoElement {
    view().child(
        view()
            .grid()
            .grid_cols(move || if desktop() { 6u16 } else { 4u16 })
            .gap_2()
            .children(crate::apps::visible_apps().into_iter().filter_map(|app| {
                let q = query.get().trim().to_lowercase();
                let matches = q.is_empty()
                    || app.name.to_lowercase().contains(&q)
                    || app.summary.to_lowercase().contains(&q)
                    || app.keywords().contains(q.as_str())
                    || app.id.contains(q.as_str());
                if !matches {
                    return None;
                }
                let open_tile = open.clone();
                Some(
                    view()
                        .flex_col()
                        .items_center()
                        .justify_center()
                        .gap_2()
                        .py_2()
                        .rounded(px(12.0))
                        .squircle()
                        .transition()
                        .active(|s| s.opacity(0.7).scale(0.97))
                        .test_id(app.id)
                        .on_press(move || open_tile(app.id))
                        .child(crate::ui::app_icon_tile(app.id, 52.0, 44.0))
                        // 应用名直接压在壁纸上时，暗色壁纸的亮带会把白字压到
                        // 1.7–2.4:1。给文字单独一层局部 scrim（只衬文字、不
                        // 铺满图标区，首页整体仍是壁纸）：亮色白 52% / 暗色
                        // 近黑 62%，在壁纸实测极端底色下仍 ≥4.9:1。
                        .child(
                            view()
                                .px_2()
                                .py(px(2.0))
                                .rounded(px(6.0))
                                .squircle()
                                .bg(crate::ui::app_label_scrim())
                                .child(
                                    // 单行不折行：scrim 只衬一行，长名
                                    // （如「LLM 内存估算」）也不会被切成两行
                                    // 撑成药丸。
                                    text(app.name)
                                        .text_size(px(11.0))
                                        .font_weight(FontWeight::MEDIUM)
                                        .text_center()
                                        .whitespace_nowrap(),
                                ),
                        ),
                )
            })),
    )
}

/// 桌面「负一屏」：时钟 + 三个紧凑小组件。
fn negative_panel(
    auth_login: Signal<Option<String>>,
    auth_status: Signal<String>,
    stars: RemoteState<Vec<crate::engine::stars::StarRepo>>,
    recent: Signal<Vec<&'static str>>,
    open: Rc<dyn Fn(&'static str)>,
) -> impl IntoElement {
    #[cfg(not(target_arch = "wasm32"))]
    let (clock, date) = {
        use chrono::Datelike;
        let now = chrono::Local::now();
        let weekday = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
            [now.weekday().num_days_from_monday() as usize];
        (
            now.format("%H:%M").to_string(),
            format!("{}月{}日 {}", now.month(), now.day(), weekday),
        )
    };
    #[cfg(target_arch = "wasm32")]
    let (clock, date) = ("--:--".to_string(), "Web 预览".to_string());
    let stars_data = stars.data;

    let open_github = open.clone();
    let open_stars = open.clone();
    let open_recent = open.clone();

    view()
        .w(px(300.0))
        .flex_col()
        .gap_3()
        .child(
            view()
                .flex_col()
                .gap_1()
                .px_2()
                .py_1()
                .child(
                    text(clock)
                        .text_size(px(44.0))
                        .font_weight(FontWeight::BOLD),
                )
                .child(
                    text(date)
                        .text_size(px(11.0))
                        .text_color(move || theme().muted_foreground),
                ),
        )
        .child(
            compact_card(
                "github-repos",
                "GitHub",
                move || {
                    Some(match auth_login.get() {
                        Some(login) => format!("@{login}"),
                        None => "未连接".into(),
                    })
                },
                move || auth_status.get(),
            )
            .squircle()
            .transition()
            .on_press(move || open_github("settings")),
        )
        .child(
            compact_card(
                "stars-search",
                "收藏",
                move || stars_data.get().map(|list| format!("{}", list.len())),
                || "个星标".to_string(),
            )
            .squircle()
            .transition()
            .on_press(move || open_stars("stars-search")),
        )
        .child(
            view()
                .flex_col()
                .gap_2()
                .p_3()
                .glass_surface()
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(16.0))
                .squircle()
                .child(
                    text("最近使用")
                        .text_size(px(11.0))
                        .text_color(move || theme().secondary_foreground),
                )
                .children(recent.get().into_iter().take(RECENT_ROWS).filter_map(|id| {
                    let app = crate::apps::find_app(id)?;
                    let open_item = open_recent.clone();
                    Some(
                        view()
                            .flex_row()
                            .items_center()
                            .gap_2()
                            .py_1()
                            .rounded(px(8.0))
                            .squircle()
                            .transition()
                            .active(|s| s.opacity(0.7))
                            .on_press(move || open_item(app.id))
                            .child(crate::ui::kubai_icon(app.id, 18.0))
                            .child(text(app.name).text_size(px(11.0))),
                    )
                })),
        )
}

/// 首页最近使用最多展示的行数；计数文案与列表同口径。
const RECENT_ROWS: usize = 3;

/// 最近使用的「展示行数」：计数与 `.take(RECENT_ROWS)` 的列表保持一致。
fn recent_rows(total: usize) -> usize {
    total.min(RECENT_ROWS)
}

fn compact_card(
    app_id: &'static str,
    title: &'static str,
    value: impl Fn() -> Option<String> + 'static,
    meta: impl Fn() -> String + 'static,
) -> View {
    // `when` 的两个分支都要读 value：包一层 Rc，避免把 Fn 值 move 两次。
    let value = std::rc::Rc::new(value);
    let has_value = value.clone();
    let ready_value = value.clone();
    view()
        .flex_col()
        .gap_1()
        .p_3()
        .glass_surface()
        .border_1()
        .border_color(move || theme().border)
        .rounded(px(16.0))
        .child(
            view()
                .flex_row()
                .items_center()
                .gap_2()
                .text_color(move || theme().secondary_foreground)
                .child(crate::ui::kubai_icon(app_id, 18.0))
                .child(text(title).text_size(px(11.0))),
        )
        // 读数未就绪时给骨架，不显示会读成「0」或「—」的占位字符。
        .child(
            when(move || has_value().is_some(), move || {
                // 外层按 `Fn` 反复调用，不能把捕获的 Rc move 出去：每次 clone。
                let ready_value = ready_value.clone();
                text(move || ready_value().unwrap_or_default())
                    .text_size(px(20.0))
                    .font_weight(FontWeight::BOLD)
            })
            .otherwise(move || {
                view()
                    .h(px(20.0))
                    .w(px(56.0))
                    .rounded(px(5.0))
                    .squircle()
                    .bg(crate::ui::skeleton_fill())
                    .animate_pulse()
            }),
        )
        .child(
            text(meta)
                .text_size(px(10.0))
                .text_color(move || theme().secondary_foreground),
        )
}

#[cfg(test)]
mod home_tests {
    use super::*;

    #[test]
    fn recent_count_matches_the_rendered_rows() {
        assert_eq!(recent_rows(0), 0);
        assert_eq!(recent_rows(1), 1);
        assert_eq!(recent_rows(3), 3);
        assert_eq!(recent_rows(4), RECENT_ROWS);
        assert_eq!(recent_rows(9), RECENT_ROWS);
        assert_eq!(RECENT_ROWS, 3, "列表用 take(RECENT_ROWS)，计数上限必须一致");
    }
}
