//! LLM 内存估算：纯计算，无数据依赖。

use nsh_base::theme;
use nsh_core::element::input;
use nsh_core::prelude::*;

use crate::engine::llm_mem::{MemFitInput, estimate};

/// 八个输入框的原始文本（解析失败时回退默认值）。
#[derive(Clone, Copy)]
pub struct Fields {
    pub params: Signal<String>,
    pub bits: Signal<String>,
    pub layers: Signal<String>,
    pub heads: Signal<String>,
    pub head_dim: Signal<String>,
    pub ctx: Signal<String>,
    pub overhead: Signal<String>,
    pub available: Signal<String>,
}

impl Default for Fields {
    fn default() -> Self {
        Self::new()
    }
}

impl Fields {
    pub fn new() -> Self {
        Self {
            params: signal("7".into()),
            bits: signal("4".into()),
            layers: signal("32".into()),
            heads: signal("32".into()),
            head_dim: signal("128".into()),
            ctx: signal("8192".into()),
            overhead: signal("1.5".into()),
            available: signal("16".into()),
        }
    }

    pub fn input(&self) -> MemFitInput {
        let defaults = MemFitInput::default();
        MemFitInput {
            params_b: parse(self.params, defaults.params_b),
            weight_bits: parse(self.bits, defaults.weight_bits),
            layers: parse(self.layers, defaults.layers),
            kv_heads: parse(self.heads, defaults.kv_heads),
            head_dim: parse(self.head_dim, defaults.head_dim),
            ctx: parse(self.ctx, defaults.ctx),
            overhead_gb: parse(self.overhead, defaults.overhead_gb),
            available_gb: parse(self.available, defaults.available_gb),
        }
    }
}

fn parse(value: Signal<String>, fallback: f64) -> f64 {
    value.get().trim().parse().unwrap_or(fallback)
}

use crate::ui::Squircle;
pub fn panel(fields: Fields) -> impl IntoElement {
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
            text("按参数量、位宽、KV 与上下文估算显存/内存。")
                .text_size(px(12.0))
                .text_color(move || theme().muted_foreground),
        )
        .child(field_row("参数量（B）", fields.params))
        .child(field_row("权重量化（bit）", fields.bits))
        .child(field_row("层数", fields.layers))
        .child(field_row("KV 头数", fields.heads))
        .child(field_row("Head dim", fields.head_dim))
        .child(field_row("上下文", fields.ctx))
        .child(field_row("运行时开销（GB）", fields.overhead))
        .child(field_row("可用内存（GB）", fields.available))
        .child(
            view()
                .flex_col()
                .gap_1()
                .p_3()
                .rounded(px(12.0))
                .squircle()
                .bg(move || theme().muted)
                .child(
                    text(move || {
                        let fit = estimate(fields.input());
                        format!("权重 {:.2} GB", fit.weights_gb)
                    })
                    .text_size(px(12.0)),
                )
                .child(
                    text(move || {
                        let fit = estimate(fields.input());
                        format!("KV 上界（FP16） {:.2} GB", fit.kv_gb)
                    })
                    .text_size(px(12.0)),
                )
                .child(
                    text(move || format!("运行时开销 {} GB", fields.overhead.get()))
                        .text_size(px(12.0)),
                )
                .child(
                    text(move || {
                        let fit = estimate(fields.input());
                        format!(
                            "合计 {:.2} GB / 可用 {} GB → {}",
                            fit.total_gb,
                            fields.available.get(),
                            fit.verdict
                        )
                    })
                    .text_size(px(12.0))
                    .font_weight(FontWeight::SEMIBOLD),
                )
                .child(
                    text("KV 按 MHA 上界估算；GQA/MQA 实际更低。")
                        .text_size(px(10.0))
                        .text_color(move || theme().muted_foreground),
                ),
        )
}

fn field_row(label: &'static str, value: Signal<String>) -> impl IntoElement {
    view()
        .flex_row()
        .items_center()
        .gap_2()
        .child(
            text(label)
                .text_size(px(11.0))
                .text_color(move || theme().muted_foreground)
                .w(px(140.0)),
        )
        .child(
            input()
                .flex_1()
                .value(move || value.get())
                .px_3()
                .py_1()
                .bg(move || theme().background)
                .text_color(move || theme().foreground)
                .border_1()
                .border_color(move || theme().border)
                .rounded(px(8.0))
                .squircle()
                .on_change(move |text: &str| value.set(text.to_string())),
        )
}
