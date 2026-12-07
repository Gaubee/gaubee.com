//! 远程数据状态：请求在线程里跑，结果投进槽，由组件作用域的 interval 取回信号。
//!
//! 不用 NSH 的 `background`/`spawn`：桌面宿主里这条交互路径上 future 不被轮询
//! （收藏速查的历史修复）。线程 + 槽 + interval 是已验证可靠的模式。

use std::future::Future;
use std::pin::Pin;
use std::rc::Rc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
#[cfg(not(target_arch = "wasm32"))]
use std::sync::Mutex;
#[cfg(not(target_arch = "wasm32"))]
use std::time::Duration;

use nsh_base::theme;
use nsh_core::prelude::*;

use crate::platform::{HttpClient, Platform, Result};
use crate::ui;

#[cfg(not(target_arch = "wasm32"))]
type BoxFuture<T> = Pin<Box<dyn Future<Output = Result<T>> + Send>>;
#[cfg(target_arch = "wasm32")]
type BoxFuture<T> = Pin<Box<dyn Future<Output = Result<T>>>>;

/// 一份远程数据的加载状态。`new` 必须在组件作用域里调用。
#[derive(Clone)]
pub struct RemoteState<T>
where
    T: Clone + PartialEq + 'static,
{
    pub data: Signal<Option<T>>,
    pub busy: Signal<bool>,
    pub status: Signal<String>,
    pub idle: &'static str,
    /// 每次 load/clear 递增；晚到的旧请求结果不得覆盖新上下文。
    generation: Arc<AtomicU64>,
    load: Rc<dyn Fn()>,
}

impl<T> RemoteState<T>
where
    T: Clone + PartialEq + Send + 'static,
{
    /// `fetch` 在线程里的 Tokio runtime 上执行；`success` 生成状态行文案。
    pub fn new<F, S>(platform: Arc<dyn Platform>, idle: &'static str, fetch: F, success: S) -> Self
    where
        F: Fn(Arc<dyn HttpClient>) -> BoxFuture<T> + Send + Sync + 'static,
        S: Fn(&T) -> String + 'static,
    {
        let data = signal(None::<T>);
        let busy = signal(false);
        let status = signal(idle.to_string());
        let success = Arc::new(success);
        let generation = Arc::new(AtomicU64::new(0));

        #[cfg(not(target_arch = "wasm32"))]
        let load: Rc<dyn Fn()> = {
            let generation = generation.clone();
            let slot: Arc<Mutex<Option<(u64, Result<T>)>>> = Arc::new(Mutex::new(None));
            {
                let slot = slot.clone();
                let success = success.clone();
                let generation = generation.clone();
                let handle = set_interval(Duration::from_millis(200), move || {
                    let taken = slot.lock().ok().and_then(|mut slot| slot.take());
                    let Some((request_gen, result)) = taken else {
                        return;
                    };
                    // 旧请求晚到：丢弃，不覆盖新仓库/新查询的状态。
                    if request_gen != generation.load(Ordering::SeqCst) {
                        return;
                    }
                    match result {
                        Ok(value) => {
                            status.set(success(&value));
                            data.set(Some(value));
                        }
                        Err(error) => status.set(error),
                    }
                    busy.set(false);
                });
                std::mem::forget(handle);
            }

            let fetch: Arc<F> = Arc::new(fetch);
            let platform = platform.clone();
            Rc::new(move || {
                if busy.get() || data.get().is_some() {
                    return;
                }
                busy.set(true);
                status.set("加载中…".into());
                let request_gen = generation.fetch_add(1, Ordering::SeqCst) + 1;
                let http = platform.http();
                let slot = slot.clone();
                let fetch = fetch.clone();
                let rt = crate::runtime();
                let generation = generation.clone();
                std::thread::spawn(move || {
                    let result = rt.block_on(fetch(http));
                    // 旧请求晚到不能覆盖槽里更新的结果（否则区间只看到旧 gen 并丢弃）。
                    if request_gen != generation.load(Ordering::SeqCst) {
                        return;
                    }
                    if let Ok(mut guard) = slot.lock() {
                        *guard = Some((request_gen, result));
                    }
                });
            })
        };

        // Web 单线程：组件作用域里常驻一个 fetch 任务；按钮只投递请求。
        // 直接在 on_press 里 `spawn` 会挂在按钮的短命 owner 上，任务立刻被取消。
        #[cfg(target_arch = "wasm32")]
        let load: Rc<dyn Fn()> = {
            let recv_generation = generation.clone();
            let load_generation = generation.clone();
            let fetch: Arc<F> = Arc::new(fetch);
            let platform = platform.clone();
            let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<u64>();
            let success = success.clone();
            spawn(async move {
                while let Some(request_gen) = rx.recv().await {
                    if request_gen != recv_generation.load(Ordering::SeqCst) {
                        continue;
                    }
                    let http = platform.http();
                    let result = fetch(http).await;
                    // 请求期间可能切换了仓库/清空：晚到的结果丢弃。
                    if request_gen != recv_generation.load(Ordering::SeqCst) {
                        continue;
                    }
                    match result {
                        Ok(value) => {
                            status.set(success(&value));
                            data.set(Some(value));
                        }
                        Err(error) => status.set(error),
                    }
                    busy.set(false);
                }
            });
            Rc::new(move || {
                if busy.get() || data.get().is_some() {
                    return;
                }
                busy.set(true);
                status.set("加载中…".into());
                let request_gen = load_generation.fetch_add(1, Ordering::SeqCst) + 1;
                let _ = tx.send(request_gen);
            })
        };

        Self {
            data,
            busy,
            status,
            idle,
            generation,
            load,
        }
    }

    pub fn loader(&self) -> Rc<dyn Fn()> {
        self.load.clone()
    }

    /// 首次进入应用时按需加载；已有数据或正在加载则不动。
    pub fn ensure_loaded(&self) {
        if self.data.get().is_none() && !self.busy.get() {
            (self.load)();
        }
    }

    /// 清空数据回到未加载状态（不发起请求）。切仓库时也用它让旧请求失效。
    pub fn clear(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);
        self.data.set(None);
        self.busy.set(false);
        self.status.set(self.idle.to_string());
    }

    /// 丢弃旧数据并立即重新加载（切换查询对象时用）。
    pub fn restart(&self) {
        self.clear();
        (self.load)();
    }
}

/// 状态行 + 数据未就绪时的加载按钮。各应用面板共用。
pub fn header<T>(state: &RemoteState<T>, label: &'static str) -> impl IntoElement
where
    T: Clone + PartialEq + Send + 'static,
{
    let status = state.status;
    let data = state.data;
    let busy = state.busy;
    let loader = state.loader();
    view()
        .flex_col()
        .gap_2()
        // 未加载：居中的空态（图标 + 说明 + 加载按钮）。
        .child(when(
            move || data.get().is_none() && !busy.get(),
            move || {
                let load = loader.clone();
                view()
                    .flex_col()
                    .items_center()
                    .gap_3()
                    .py_6()
                    .child(
                        view()
                            .w(px(52.0))
                            .h(px(52.0))
                            .items_center()
                            .justify_center()
                            .rounded(px(26.0))
                            .bg(move || theme().muted)
                            .text_color(move || theme().muted_foreground)
                            .child(ui::icon_at("inbox", 24.0)),
                    )
                    .child(
                        text(move || status.get())
                            .text_size(px(12.0))
                            .text_color(move || theme().muted_foreground)
                            .text_center(),
                    )
                    .child(
                        view()
                            .px_4()
                            .py_2()
                            .rounded(px(10.0))
                            .bg(move || theme().primary)
                            .active(|s| s.opacity(0.7))
                            .on_press(move || load())
                            .child(
                                text(label)
                                    .text_size(px(13.0))
                                    .text_color(move || theme().primary_foreground),
                            ),
                    )
            },
        ))
        // 加载中 / 已加载：保留一行紧凑状态。
        .child(when(
            move || data.get().is_some() || busy.get(),
            move || {
                text(move || status.get())
                    .text_size(px(12.0))
                    .text_color(move || theme().muted_foreground)
            },
        ))
}
