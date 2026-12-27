import { computed, mount, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

// 与宿主 src/engine/llm_mem.rs 同一套公式：权重 + KV 上界 + 运行时开销。
const DEFAULTS = {
  params: 7,
  bits: 4,
  layers: 32,
  heads: 32,
  headDim: 128,
  ctx: 8192,
  overhead: 1.5,
  available: 16,
};

type FieldKey = keyof typeof DEFAULTS;

const fields: Record<FieldKey, ReturnType<typeof signal<string>>> = {
  params: signal(String(DEFAULTS.params)),
  bits: signal(String(DEFAULTS.bits)),
  layers: signal(String(DEFAULTS.layers)),
  heads: signal(String(DEFAULTS.heads)),
  headDim: signal(String(DEFAULTS.headDim)),
  ctx: signal(String(DEFAULTS.ctx)),
  overhead: signal(String(DEFAULTS.overhead)),
  available: signal(String(DEFAULTS.available)),
};

function numberValue(key: FieldKey): number {
  const raw = fields[key]?.() ?? "";
  const parsed = Number.parseFloat(raw.trim());
  return Number.isFinite(parsed) ? parsed : DEFAULTS[key];
}

const fit = computed(() => {
  const params = numberValue("params");
  const bits = numberValue("bits");
  const layers = numberValue("layers");
  const heads = numberValue("heads");
  const headDim = numberValue("headDim");
  const ctx = numberValue("ctx");
  const overhead = numberValue("overhead");
  const available = numberValue("available");
  const weights = (params * bits) / 8;
  const kv = (2 * layers * heads * headDim * ctx * 2) / 1e9;
  const total = weights + kv + overhead;
  const verdict = total <= available * 0.8 ? "宽松" : total <= available ? "贴线" : "放不下";
  return { weights, kv, total, available, verdict };
});

const fmt = (value: number) => value.toFixed(2);

function Row(props: { label: string; field: FieldKey; hint?: string }) {
  return (
    <View class="flex-row items-center gap-3 py-1">
      <View class="w-[132px] shrink-0">
        <Text class="text-xs text-muted-foreground">{props.label}</Text>
        {props.hint ? <Text class="text-[10px] text-muted-foreground/70">{props.hint}</Text> : null}
      </View>
      <Input
        class="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
        keyboardType="decimal-pad"
        value={fields[props.field]()}
        onChange={(event) => fields[props.field].set(event.value)}
      />
    </View>
  );
}

function App() {
  return (
    <View class="flex-1 bg-background">
      <Scroll class="flex-1">
        <View class="mx-auto w-full max-w-[560px] gap-3 p-4">
          <View class="gap-1">
            <Text class="text-xl font-semibold text-foreground">LLM 内存估算</Text>
            <Text class="text-xs text-muted-foreground">
              按参数量、位宽、KV 与上下文估算显存/内存；KV 按 MHA 上界。
            </Text>
          </View>

          <View class="gap-1 rounded-2xl border border-border bg-card p-4">
            <Row label="参数量（B）" field="params" />
            <Row label="权重量化（bit）" field="bits" />
            <Row label="层数" field="layers" />
            <Row label="KV 头数" field="heads" hint="MHA 上界" />
            <Row label="Head dim" field="headDim" />
            <Row label="上下文（token）" field="ctx" />
            <Row label="运行时开销（GB）" field="overhead" />
            <Row label="可用内存（GB）" field="available" />
          </View>

          <View class="gap-1 rounded-2xl bg-muted p-4">
            <Text class="text-sm text-foreground">权重 {fmt(fit().weights)} GB</Text>
            <Text class="text-sm text-foreground">KV 上界（FP16） {fmt(fit().kv)} GB</Text>
            <Text class="text-sm text-foreground">运行时开销 {fields.overhead()} GB</Text>
            <Text
              class={
                fit().verdict === "放不下"
                  ? "pt-1 text-sm font-semibold text-destructive"
                  : "pt-1 text-sm font-semibold text-foreground"
              }
            >
              合计 {fmt(fit().total)} GB / 可用 {fields.available()} GB → {fit().verdict}
            </Text>
            <Text class="text-[10px] text-muted-foreground">
              GQA/MQA 的实际 KV 会更低；这里取最保守值。
            </Text>
          </View>
        </View>
      </Scroll>
    </View>
  );
}

mount(App);
