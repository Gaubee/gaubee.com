// 首页：搜索应用、更新横幅、最近使用、按分组展示可见应用 + 底部固定 Dock。
// 应用图标统一使用 Solid Glass 允许的 Lucide 名称（Rust 侧返回的是旧线性图标名，
// 这里映射到公共层可用图标）。
import { colorScheme, Text, token, View, type JSX } from "nsh";

import type { UpdateStatus } from "../api/types";
import { ErrorBar, Muted, MONO } from "../components/common";
import {
  appById,
  appsPayload,
  appearance,
  dismissedUpdateVersion,
  pinnedIds,
  pushRecent,
  recentApps,
  refreshUpdate,
  runUpdateAction,
  startUpdatePolling,
  stopUpdatePolling,
  updateStatus,
  visibleApps,
} from "../state/app";
import { session } from "../state/session";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  GlassProgress,
  Icon,
  Input,
  corners,
  R,
  panel,
  selected,
  hovered,
  pressed,
  motion,
  MOTION,
  toneInk,
  concentric,
} from "../ui/solid-glass";
import type { IconName } from "../ui/solid-glass";

/** Rust apps.rs 的线性图标名 → Solid Glass Lucide 可用图标名。 */
const ICON_MAP: Record<string, IconName> = {
  download: "download",
  bookmark: "star",
  hash: "list-todo",
  archive: "archive",
  grid: "layers",
  activity: "activity",
  trending: "chart-candlestick",
  file: "file-text",
  play: "play",
  branch: "list",
  compare: "between-horizontal-end",
  target: "sparkles",
  at: "at-sign",
  users: "users",
  link: "link",
  cpu: "atom",
  repo: "database",
  issue: "inbox",
  settings: "settings",
  search: "search",
};

export function iconFor(name: string): IconName {
  return ICON_MAP[name] ?? "file";
}

export function AppTile(props: {
  id: string;
  name: string;
  icon: IconName;
  summary?: string;
  onPress: () => void;
}) {
  return (
    <View
      testID={props.id}
      role="button"
      accessibilityLabel={props.name}
      onPress={props.onPress}
      hoverStyle={hovered()}
      activeStyle={pressed}
      style={{
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: 10,
        paddingHorizontal: 6,
        minWidth: 84,
        ...corners(R.card),
        ...motion(MOTION.base, MOTION.ease, "backgroundColor, boxShadow, opacity"),
      }}
    >
      <View
        style={{
          width: 44,
          height: 44,
          alignItems: "center",
          justifyContent: "center",
          ...corners(concentric(R.card, 4)),
          backgroundColor: token("card"),
          boxShadow: `inset 0 1px 0 ${token("glass-rim")}, 0 0 0 1px ${token("glass-edge")}, 0 1px 2px ${token("glass-contact")}`,
        }}
      >
        <Icon name={props.icon} size={20} tint={token("foreground")} />
      </View>
      <Text
        style={{ fontSize: 11, fontWeight: "500", color: token("foreground"), textAlign: "center" }}
      >
        {props.name}
      </Text>
    </View>
  );
}

function UpdateBanner(props: { onAction: () => void }) {
  const status = () => updateStatus();
  const visible = () => {
    const s = status();
    if (!s) return false;
    if (s.state === "available" || s.state === "downloading" || s.state === "ready") {
      return dismissedUpdateVersion() !== s.version;
    }
    return s.state === "failed" && s.version !== null;
  };
  const title = () => {
    const s = status();
    if (!s) return "";
    if (s.state === "downloading") return `正在下载 v${s.version ?? ""}`;
    if (s.state === "ready") return `v${s.version ?? ""} 已下载完成`;
    if (s.state === "failed") return `v${s.version ?? ""} 更新失败`;
    return `发现新版本 v${s.version ?? ""}`;
  };
  const detail = () => {
    const s = status();
    if (!s) return "";
    if (s.state === "downloading") return s.progress_label ?? s.status_label;
    if (s.state === "ready") return "点击安装，由系统确认安装包。";
    if (s.state === "failed") return s.message;
    return s.notes_summary ?? "";
  };
  const percent = () => {
    const s = status();
    if (!s) return 0;
    if (s.state === "downloading" && s.total && s.total > 0)
      return Math.min(100, Math.round((s.received / s.total) * 100));
    return s.state === "downloading" ? 8 : 0;
  };
  return (
    <If when={visible()}>
      <View
        style={{
          flexDirection: "column",
          gap: 8,
          padding: 12,
          ...panel(),
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <View
            style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}
          >
            <Icon name="download" size={16} tint={token("foreground")} />
            <Text style={{ fontSize: 12, fontWeight: "600", color: token("foreground") }}>
              {title()}
            </Text>
          </View>
          <Button
            label="稍后"
            size="sm"
            variant="ghost"
            testID="update-dismiss"
            onPress={() => {
              const s = status();
              if (s?.version) dismissedUpdateVersion.set(s.version);
            }}
          />
        </View>
        <If when={detail().length > 0}>
          <Text style={{ fontSize: 11.5, lineHeight: 17, color: token("muted-foreground") }}>
            {detail()}
          </Text>
        </If>
        <If when={status()?.state === "downloading"}>
          <GlassProgress value={percent()} label="下载进度" height={6} />
        </If>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Button
            label={status()?.action_label || "检查更新"}
            size="sm"
            variant="primary"
            testID="update-download"
            loading={status()?.state === "checking" || status()?.state === "downloading"}
            onPress={props.onAction}
          />
        </View>
      </View>
    </If>
  );
}

export function HomePage(props: { onOpen: (id: string) => void }) {
  const query = () => homeQuery();
  startUpdatePolling();
  const apps = () => visibleApps();
  const matched = () => {
    const q = query().trim().toLowerCase();
    if (!q) return apps();
    return apps().filter(
      (app) =>
        app.name.toLowerCase().includes(q) ||
        app.summary.toLowerCase().includes(q) ||
        app.keywords.toLowerCase().includes(q) ||
        app.id.includes(q),
    );
  };
  const groups = () => {
    const list = matched();
    const out: { label: string; apps: typeof list }[] = [];
    for (const label of ["媒体", "收藏", "依赖", "X 动态", "工具", "系统"]) {
      const items = list.filter((app) => app.group === label);
      if (items.length > 0) out.push({ label, apps: items });
    }
    return out;
  };
  const pinned = () => pinnedIds();
  const recent = () =>
    recentApps()
      .map((id) => appById(id))
      .filter((a) => a !== null);
  const login = () => session().login ?? "未连接";
  const statusLine = () => {
    const s = session();
    if (s.state === "unlocked") return s.offline ? s.message || "离线" : "已登录";
    return s.message || "未登录";
  };
  return (
    <View
      testID="home"
      style={{
        flexDirection: "column",
        gap: 16,
        width: "100%",
        maxWidth: 1040,
        alignSelf: "center",
        paddingBottom: 8,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "column", gap: 2 }}>
          <Text style={{ fontSize: 26, fontWeight: "750", color: token("foreground") }}>
            gaubee-x
          </Text>
          <Text style={{ fontSize: 12, color: token("muted-foreground") }}>
            个人多端工具入口 · 媒体、收藏、依赖、X 与 GitHub
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Badge
            tone={session().state === "unlocked" ? "success" : "secondary"}
            label={session().state === "unlocked" ? "已连接" : "未连接"}
            dot
          />
          <Button
            label="设置"
            icon="settings"
            size="sm"
            testID="home-settings"
            onPress={() => props.onOpen("settings")}
          />
        </View>
      </View>

      <UpdateBanner onAction={() => void runUpdateAction().then(() => refreshUpdate(false))} />

      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Input
            testID="home-search"
            icon="search"
            value={query()}
            onChange={(value: string) => homeQuery.set(value)}
            placeholder="搜索应用，例如收藏、GitHub"
          />
        </View>
        <If when={session().offline}>
          <Chip label={session().message || "离线模式"} tone="outline" />
        </If>
      </View>

      <Card style={{ padding: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <Avatar name={login()} size="md" />
          <View style={{ flexDirection: "column", gap: 1, flex: 1, minWidth: 140 }}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}>
              @{login()}
            </Text>
            <Text style={{ fontSize: 11, color: token("muted-foreground") }}>{statusLine()}</Text>
          </View>
          <Button
            label="账号与权限"
            icon="user-plus"
            size="sm"
            onPress={() => props.onOpen("settings")}
          />
        </View>
      </Card>

      <View style={{ flexDirection: "row", gap: 14, flexWrap: "wrap", alignItems: "flex-start" }}>
        <View style={{ flex: 1, minWidth: 260, flexDirection: "column", gap: 8 }}>
          <View
            style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
              最近使用
            </Text>
            <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
              {recent().length}
            </Text>
          </View>
          <Card style={{ padding: 10, gap: 2 }}>
            <Each of={recent()} key={(app) => app?.id ?? ""}>
              {(app) => (
                <View
                  role="button"
                  accessibilityLabel={app()!.name}
                  onPress={() => props.onOpen(app()!.id)}
                  hoverStyle={hovered()}
                  activeStyle={pressed}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingVertical: 7,
                    paddingHorizontal: 8,
                    ...corners(R.control),
                  }}
                >
                  <Icon name={iconFor(app()!.icon)} size={16} tint={token("muted-foreground")} />
                  <Text style={{ fontSize: 12, color: token("foreground") }}>{app()!.name}</Text>
                </View>
              )}
            </Each>
          </Card>
        </View>

        <View style={{ flex: 2, minWidth: 280, flexDirection: "column", gap: 10 }}>
          <Each of={groups()} key={(group) => group.label}>
            {(group) => (
              <View style={{ flexDirection: "column", gap: 6 }}>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    letterSpacing: 0.5,
                    color: token("muted-foreground"),
                  }}
                >
                  {group().label.toUpperCase()}
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Each of={group().apps} key={(app) => app.id}>
                    {(app) => (
                      <AppTile
                        id={app().id}
                        name={app().name}
                        icon={iconFor(app().icon)}
                        summary={app().summary}
                        onPress={() => props.onOpen(app().id)}
                      />
                    )}
                  </Each>
                </View>
              </View>
            )}
          </Each>
          <If when={query().trim().length > 0 && matched().length === 0}>
            <View
              style={{ flexDirection: "column", alignItems: "center", gap: 6, paddingVertical: 24 }}
            >
              <Icon name="search" size={22} tint={token("muted-foreground")} />
              <Text style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}>
                没有匹配的应用
              </Text>
              <Text style={{ fontSize: 12, color: token("muted-foreground") }}>
                换一个关键词，或清除搜索查看全部。
              </Text>
            </View>
          </If>
        </View>
      </View>

      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 8,
          justifyContent: "center",
          paddingTop: 6,
        }}
      >
        <Each of={pinned()} key={(id) => id}>
          {(id) => {
            const app = () => appById(id());
            return (
              <If when={app() !== null}>
                <Button
                  label={app()!.name}
                  icon={iconFor(app()!.icon)}
                  size="sm"
                  variant="secondary"
                  testID={`dock-${id()}`}
                  onPress={() => props.onOpen(id())}
                />
              </If>
            );
          }}
        </Each>
      </View>
    </View>
  );
}

// 首页搜索词是组件级共享信号（退出首页再回来保留）。
import { signal } from "nsh";
export const homeQuery = signal("");
