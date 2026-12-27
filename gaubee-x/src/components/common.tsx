// gaubee-x 页面共用的小组件：按 Solid Glass 公共层的材料/token 组合，
// 不引入 demo。颜色只走 token()/materials，圆角走 corners()/concentric()。
import { Text, token, View, type JSX, type ViewStyle } from "nsh";

import {
  Icon,
  Btn,
  Input,
  Textarea,
  corners,
  R,
  panel,
  selected,
  hovered,
  pressed,
  motion,
  MOTION,
} from "../ui/solid-glass";
import type { IconName } from "../ui/solid-glass";

export const MONO = "SF Mono, Menlo, Consolas, monospace";

export function PageColumn(props: { children?: JSX.Element; style?: ViewStyle; testID?: string }) {
  return (
    <View
      testID={props.testID}
      style={{
        flexDirection: "column",
        gap: 14,
        width: "100%",
        maxWidth: 1040,
        alignSelf: "center",
        ...(props.style ?? {}),
      }}
    >
      {props.children}
    </View>
  );
}

/** 页面标题：eyebrow + 标题 + 说明 + 右侧动作。 */
export function PageTitle(props: {
  eyebrow?: string;
  title: string;
  desc?: string;
  right?: JSX.Element;
  testID?: string;
}) {
  return (
    <View testID={props.testID} style={{ flexDirection: "column", gap: 4, width: "100%" }}>
      <If when={Boolean(props.eyebrow)}>
        <Text
          style={{
            fontSize: 10,
            fontWeight: "700",
            letterSpacing: 0.6,
            color: token("muted-foreground"),
          }}
        >
          {props.eyebrow ?? ""}
        </Text>
      </If>
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "column", gap: 4, flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 22, fontWeight: "700", color: token("foreground") }}>
            {props.title}
          </Text>
          <If when={Boolean(props.desc)}>
            <Text style={{ fontSize: 12, lineHeight: 18, color: token("muted-foreground") }}>
              {props.desc ?? ""}
            </Text>
          </If>
        </View>
        <If when={Boolean(props.right)}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {props.right}
          </View>
        </If>
      </View>
    </View>
  );
}

/** 一个玻璃区块（Solid Glass pane）。 */
export function Panel(props: {
  children?: JSX.Element;
  style?: ViewStyle;
  testID?: string;
  gap?: number;
}) {
  return (
    <View
      testID={props.testID}
      style={{
        ...panel(),
        flexDirection: "column",
        gap: props.gap ?? 10,
        padding: 16,
        ...(props.style ?? {}),
      }}
    >
      {props.children}
    </View>
  );
}

export function Muted(props: { children?: JSX.Element; style?: ViewStyle }) {
  return (
    <Text
      style={{
        fontSize: 12,
        lineHeight: 18,
        color: token("muted-foreground"),
        ...(props.style ?? {}),
      }}
    >
      {props.children}
    </Text>
  );
}

/** 区块标题 + 状态行。 */
export function SectionHead(props: { title: string; status?: string; right?: JSX.Element }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        flexWrap: "wrap",
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 15, fontWeight: "600", color: token("foreground") }}>
          {props.title}
        </Text>
        <If when={Boolean(props.status)}>
          <Text style={{ fontSize: 11, color: token("muted-foreground"), flexShrink: 1 }}>
            {props.status ?? ""}
          </Text>
        </If>
      </View>
      {props.right}
    </View>
  );
}

/** 空态（图标 + 标题 + 说明 + 动作）。 */
export function EmptyBlock(props: {
  icon?: IconName;
  title: string;
  desc?: string;
  action?: JSX.Element;
}) {
  return (
    <View
      style={{
        flexDirection: "column",
        alignItems: "center",
        gap: 8,
        paddingVertical: 28,
        paddingHorizontal: 12,
      }}
    >
      <If when={Boolean(props.icon)}>
        <View
          style={{
            width: 48,
            height: 48,
            alignItems: "center",
            justifyContent: "center",
            ...corners(R.pill),
            backgroundColor: token("muted"),
          }}
        >
          <Icon name={props.icon ?? "inbox"} size={22} tint={token("muted-foreground")} />
        </View>
      </If>
      <Text
        style={{ fontSize: 14, fontWeight: "600", color: token("foreground"), textAlign: "center" }}
      >
        {props.title}
      </Text>
      <If when={Boolean(props.desc)}>
        <Text
          style={{
            fontSize: 12,
            lineHeight: 18,
            color: token("muted-foreground"),
            textAlign: "center",
            maxWidth: 420,
          }}
        >
          {props.desc ?? ""}
        </Text>
      </If>
      <If when={Boolean(props.action)}>{props.action}</If>
    </View>
  );
}

/** 筛选/标签胶囊：selected 走 Solid Glass selected()，未选走 muted。 */
export function ChipButton(props: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ selected: Boolean(props.selected) }}
      onPress={props.onPress}
      hoverStyle={props.selected ? undefined : hovered()}
      activeStyle={pressed}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        minHeight: 30,
        paddingHorizontal: 12,
        paddingVertical: 5,
        ...corners(R.pill),
        ...(props.selected
          ? { ...selected(), backgroundColor: token("primary") }
          : { backgroundColor: token("muted") }),
        ...motion(MOTION.base, MOTION.ease, "backgroundColor, boxShadow, opacity"),
      }}
    >
      <Text
        style={{
          fontSize: 11.5,
          fontWeight: "500",
          color: props.selected ? token("primary-foreground") : token("muted-foreground"),
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

/** 文本输入框（Solid Glass Input，带 testID 透传）。 */
export function TextField(props: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  testID?: string;
  icon?: IconName;
  mono?: boolean;
  multiline?: boolean;
  rows?: number;
  height?: number;
  onSubmit?: (value: string) => void;
  style?: ViewStyle;
  error?: string;
}) {
  if (props.multiline) {
    return (
      <Textarea
        value={props.value}
        onChange={(value: string) => props.onChange(value)}
        placeholder={props.placeholder}
        testID={props.testID}
        rows={props.rows}
        height={props.height}
        style={{ ...(props.style ?? {}) }}
      />
    );
  }
  return (
    <Input
      value={props.value}
      onChange={(value: string) => props.onChange(value)}
      placeholder={props.placeholder}
      testID={props.testID}
      icon={props.icon}
      size="sm"
      onSubmit={(value: string) => props.onSubmit?.(value)}
      error={props.error}
      style={{ ...(props.style ?? {}) }}
    />
  );
}

/** 状态行（Rust 的中文状态/错误）。 */
export function StatusLine(props: {
  message: string;
  tone?: "muted" | "error" | "success";
  testID?: string;
}) {
  return (
    <If when={props.message.length > 0}>
      <Text
        testID={props.testID}
        style={{
          fontSize: 11.5,
          lineHeight: 17,
          color:
            props.tone === "error"
              ? token("destructive")
              : props.tone === "success"
                ? token("success")
                : token("muted-foreground"),
          ...motion(MOTION.base, MOTION.ease, "color"),
        }}
      >
        {props.message}
      </Text>
    </If>
  );
}

/** 小型次级操作按钮。 */
export function SmallBtn(props: {
  label: string;
  icon?: IconName;
  onPress?: () => void;
  testID?: string;
  selected?: boolean;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <Btn
      label={props.label}
      icon={props.icon}
      kind={props.primary ? "primary" : "secondary"}
      size="sm"
      selected={props.selected}
      disabled={props.disabled}
      onPress={props.onPress}
      testID={props.testID}
    />
  );
}

/** 数据加载前的空态：显示状态 + 加载按钮。 */
export function LoadPrompt(props: {
  message: string;
  label: string;
  onLoad: () => void;
  busy?: boolean;
  testID?: string;
}) {
  return (
    <EmptyBlock
      icon="inbox"
      title={props.message}
      action={
        <SmallBtn
          label={props.label}
          primary
          onPress={props.onLoad}
          disabled={props.busy}
          testID={props.testID}
        />
      }
    />
  );
}

/** 错误条。 */
export function ErrorBar(props: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        padding: 10,
        ...corners(R.control),
        backgroundColor: token("muted"),
      }}
    >
      <Icon name="alert" size={16} tint={token("destructive")} />
      <Text style={{ flex: 1, fontSize: 12, lineHeight: 18, color: token("destructive") }}>
        {props.message}
      </Text>
      <If when={Boolean(props.onRetry)}>
        <SmallBtn label={props.retryLabel ?? "重试"} onPress={props.onRetry} />
      </If>
    </View>
  );
}

export function fmtStars(stars: number): string {
  return stars >= 1000 ? `${(stars / 1000).toFixed(1)}k` : String(stars);
}

export function truncateChars(text: string, limit: number): string {
  // Array.from 按码点切，避免把代理对截断。
  const chars = Array.from(text);
  return chars.length > limit ? chars.slice(0, limit).join("") + "…" : text;
}

export function StarRow(props: { repo: import("../api/types").StarRepo; testID?: string }) {
  return (
    <View
      testID={props.testID}
      style={{
        flexDirection: "column",
        gap: 2,
        paddingVertical: 7,
        borderBottomWidth: 1,
        borderBottomColor: token("border"),
      }}
    >
      <Text
        style={{ fontSize: 13, fontWeight: "600", color: token("foreground"), fontFamily: MONO }}
      >
        {props.repo.name}
      </Text>
      <If when={props.repo.desc.length > 0}>
        <Text style={{ fontSize: 11.5, lineHeight: 16, color: token("muted-foreground") }}>
          {truncateChars(props.repo.desc, 110)}
        </Text>
      </If>
      <Text
        style={{ fontSize: 10.5, color: token("muted-foreground") }}
      >{`${props.repo.lang || "未标注"} · ★${fmtStars(props.repo.stars)}`}</Text>
    </View>
  );
}
