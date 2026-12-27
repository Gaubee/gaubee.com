//! LLM 显存/内存估算：权重量化 + KV 缓存上界 + 运行时开销。

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct MemFitInput {
    /// 参数量（十亿）。
    pub params_b: f64,
    /// 权重量化位宽。
    pub weight_bits: f64,
    /// 层数。
    pub layers: f64,
    /// KV 头数（MHA 上界；GQA/MQA 实际更低）。
    pub kv_heads: f64,
    pub head_dim: f64,
    /// 上下文长度（token）。
    pub ctx: f64,
    /// 运行时开销（GB）。
    pub overhead_gb: f64,
    /// 可用内存（GB）。
    pub available_gb: f64,
}

impl Default for MemFitInput {
    fn default() -> Self {
        Self {
            params_b: 7.0,
            weight_bits: 4.0,
            layers: 32.0,
            kv_heads: 32.0,
            head_dim: 128.0,
            ctx: 8192.0,
            overhead_gb: 1.5,
            available_gb: 16.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
pub struct MemFit {
    pub weights_gb: f64,
    /// KV 上界（FP16：2 字节）。
    pub kv_gb: f64,
    pub total_gb: f64,
    pub verdict: &'static str,
}

pub fn estimate(input: MemFitInput) -> MemFit {
    let weights_gb = input.params_b * input.weight_bits / 8.0;
    let kv_gb = 2.0 * input.layers * input.kv_heads * input.head_dim * input.ctx * 2.0 / 1e9;
    let total_gb = weights_gb + kv_gb + input.overhead_gb;
    let verdict = if total_gb <= input.available_gb * 0.8 {
        "宽松"
    } else if total_gb <= input.available_gb {
        "贴线"
    } else {
        "放不下"
    };
    MemFit {
        weights_gb,
        kv_gb,
        total_gb,
        verdict,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn weights_follow_quantization() {
        let fit = estimate(MemFitInput {
            params_b: 8.0,
            weight_bits: 4.0,
            ..MemFitInput::default()
        });
        assert!((fit.weights_gb - 4.0).abs() < 1e-9);
    }

    #[test]
    fn kv_is_mha_upper_bound() {
        let fit = estimate(MemFitInput {
            layers: 10.0,
            kv_heads: 10.0,
            head_dim: 100.0,
            ctx: 1000.0,
            ..MemFitInput::default()
        });
        // 2 * 10 * 10 * 100 * 1000 * 2 / 1e9 = 0.04
        assert!((fit.kv_gb - 0.04).abs() < 1e-9);
    }

    #[test]
    fn verdict_buckets() {
        let roomy = estimate(MemFitInput {
            params_b: 1.0,
            weight_bits: 4.0,
            overhead_gb: 0.0,
            available_gb: 10.0,
            ..MemFitInput::default()
        });
        assert_eq!(roomy.verdict, "宽松");

        let tight = estimate(MemFitInput {
            params_b: 10.0,
            weight_bits: 8.0,
            layers: 0.0,
            kv_heads: 0.0,
            head_dim: 0.0,
            ctx: 0.0,
            overhead_gb: 0.0,
            available_gb: 10.0,
        });
        assert_eq!(tight.verdict, "贴线");

        let no = estimate(MemFitInput {
            params_b: 16.0,
            weight_bits: 8.0,
            layers: 0.0,
            kv_heads: 0.0,
            head_dim: 0.0,
            ctx: 0.0,
            overhead_gb: 0.0,
            available_gb: 10.0,
        });
        assert_eq!(no.verdict, "放不下");
    }
}
