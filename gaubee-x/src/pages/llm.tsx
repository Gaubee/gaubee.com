// LLM 内存估算：默认参数与 engine::llm_mem::estimate 同公式（经 Rust 桥接）。
import { signal, Text, token, View } from "nsh";

import { api } from "../api";
import type { MemFitInput } from "../api/types";
import { Muted, PageColumn, PageTitle, Panel } from "../components/common";
import { Card, Input, corners, R } from "../ui/solid-glass";

const DEFAULTS: MemFitInput = {
  params_b: 7,
  weight_bits: 4,
  layers: 32,
  kv_heads: 32,
  head_dim: 128,
  ctx: 8192,
  overhead_gb: 1.5,
  available_gb: 16,
};

type FieldKey =
  | "params"
  | "bits"
  | "layers"
  | "heads"
  | "headDim"
  | "ctx"
  | "overhead"
  | "available";

const FIELD_MAP: Record<FieldKey, keyof MemFitInput> = {
  params: "params_b",
  bits: "weight_bits",
  layers: "layers",
  heads: "kv_heads",
  headDim: "head_dim",
  ctx: "ctx",
  overhead: "overhead_gb",
  available: "available_gb",
};

const FIELDS: { key: FieldKey; label: string; hint?: string }[] = [
  { key: "params", label: "参数量（B）" },
  { key: "bits", label: "权重量化（bit）" },
  { key: "layers", label: "层数" },
  { key: "heads", label: "KV 头数", hint: "MHA 上界" },
  { key: "headDim", label: "Head dim" },
  { key: "ctx", label: "上下文（token）" },
  { key: "overhead", label: "运行时开销（GB）" },
  { key: "available", label: "可用内存（GB）" },
];

const values = signal<Record<FieldKey, string>>({
  params: "7",
  bits: "4",
  layers: "32",
  heads: "32",
  headDim: "128",
  ctx: "8192",
  overhead: "1.5",
  available: "16",
});

function num(key: FieldKey): number {
  const raw = values()[key];
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : DEFAULTS[FIELD_MAP[key]];
}

function input(): MemFitInput {
  return {
    params_b: num("params"),
    weight_bits: num("bits"),
    layers: num("layers"),
    kv_heads: num("heads"),
    head_dim: num("headDim"),
    ctx: num("ctx"),
    overhead_gb: num("overhead"),
    available_gb: num("available"),
  };
}

function fit() {
  return api.llm.estimate(input());
}

export function LlmPage() {
  const fmt = (value: number) => value.toFixed(2);
  return (
    <PageColumn testID="llm-mem-fit-app">
      <PageTitle
        eyebrow="工具"
        title="LLM 内存估算"
        desc="按参数量、位宽、KV 与上下文估算显存/内存；KV 按 MHA 上界。"
      />
      <View style={{ flexDirection: "row", gap: 14, flexWrap: "wrap", alignItems: "flex-start" }}>
        <Panel style={{ flex: 1, minWidth: 300 }} gap={8}>
          <Each of={FIELDS} key={(field) => field.key}>
            {(field) => (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={{ width: 132, flexShrink: 0 }}>
                  <Text style={{ fontSize: 12, color: token("muted-foreground") }}>
                    {field().label}
                  </Text>
                  <If when={Boolean(field().hint)}>
                    <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
                      {field().hint ?? ""}
                    </Text>
                  </If>
                </View>
                <View style={{ flex: 1, minWidth: 100 }}>
                  <Input
                    testID={`llm-field-${field().key}`}
                    keyboardType="decimal-pad"
                    value={values()[field().key]}
                    onChange={(value: string) =>
                      values.update((old) => ({ ...old, [field().key]: value }))
                    }
                  />
                </View>
              </View>
            )}
          </Each>
        </Panel>
        <Card style={{ flex: 1, minWidth: 260, padding: 16, gap: 6 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
            估算结果
          </Text>
          <Text
            style={{ fontSize: 13, color: token("foreground") }}
          >{`权重 ${fmt(fit().weights_gb)} GB`}</Text>
          <Text
            style={{ fontSize: 13, color: token("foreground") }}
          >{`KV 上界（FP16） ${fmt(fit().kv_gb)} GB`}</Text>
          <Text
            style={{ fontSize: 13, color: token("foreground") }}
          >{`运行时开销 ${values().overhead} GB`}</Text>
          <Text
            style={{
              fontSize: 13,
              fontWeight: "700",
              color: fit().verdict === "放不下" ? token("destructive") : token("foreground"),
            }}
          >
            {`合计 ${fmt(fit().total_gb)} GB / 可用 ${values().available} GB → ${fit().verdict}`}
          </Text>
          <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
            KV 按 MHA 上界估算；GQA/MQA 实际更低。
          </Text>
        </Card>
      </View>
    </PageColumn>
  );
}
