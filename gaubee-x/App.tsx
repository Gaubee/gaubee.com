// gaubee-x 根入口：nsh 0.11.1 TSX 外壳 + Solid Glass 公共层 + Rust nshm（gaubee-x-native）。
// 未登录时显示居中 Solid Glass 锁屏（SmallWindow）；解锁后进入 AppShell（侧栏 + 内容 + 状态条）。
import { effect, mount, signal, Text, token, View } from "nsh";
import { Window } from "nsh/desktop";
import { BackHandler } from "nsh/mobile";

import type { Appearance } from "./src/api/types";
import { BrandMark } from "./src/components/brand";
import { Muted } from "./src/components/common";
import { DepsPage, activeTab as depsTab } from "./src/pages/deps";
import { GithubPage, githubTab } from "./src/pages/github";
import { HomePage, iconFor } from "./src/pages/home";
import { LlmPage } from "./src/pages/llm";
import { SettingsPage } from "./src/pages/settings";
import { StarsPage, activeTab as starsTab } from "./src/pages/stars";
import { TerminalPage } from "./src/pages/terminal";
import { VideoPage } from "./src/pages/video";
import { XPage, activeTab as xTab } from "./src/pages/x";
import {
  appById,
  appsPayload,
  appearance,
  bootstrap,
  persistAppearance,
  pinnedIds,
  pushRecent,
  ready,
  recentApps,
  refreshUpdate,
  selectedRepo,
  updateStatus,
  visibleApps,
} from "./src/state/app";
import { starsSections, xSections } from "./src/state/app";
import {
  authBusy,
  authError,
  authUrl,
  copyAuthLink,
  isUnlocked,
  session,
  showLoginPage,
  startLogin,
  startSession,
  retryConfirm,
} from "./src/state/session";
import {
  AppShell,
  Button,
  SmallWindow,
  Spinner,
  Status,
  corners,
  R,
  type IconName,
  type ShellItem,
} from "./src/ui/solid-glass";

const route = signal<string>("home");

export function openApp(id: string): void {
  let target = id;
  if (starsSections().some((s) => s.id === id)) {
    starsTab.set(id);
    target = "stars-search";
  } else if (xSections().some((s) => s.id === id)) {
    xTab.set(id);
    target = "x-search";
  } else if (id === "youtube-download") {
    target = "x-video-download";
  } else if (
    ["github", "github-repos", "github-files", "github-issues", "github-edit"].includes(id)
  ) {
    githubTab.set(
      id === "github-edit"
        ? "edit"
        : id === "github-files"
          ? "files"
          : id === "github-issues"
            ? "issues"
            : "repos",
    );
    target = "github";
  } else if (["deps-why", "deps-digest", "tech-adoption"].includes(id)) {
    depsTab.set(id);
    target = "deps-why";
  }
  if (target === "stars-search" && starsSections().length === 0) starsTab.set("stars-search");
  if (target === "x-search" && xSections().length === 0) xTab.set("x-search");
  pushRecent(target);
  route.set(target);
}

export function goBack(): void {
  route.set("home");
}

function shellItems(): ShellItem[] {
  const items: ShellItem[] = [
    { id: "home", title: "首页", icon: "blocks", group: "首页", detail: "应用与最近使用" },
  ];
  for (const app of visibleApps()) {
    if (app.id === "home") continue;
    items.push({
      id: app.id,
      title: app.name,
      icon: iconFor(app.icon),
      group: app.group,
      detail: app.summary,
    });
  }
  return items;
}

function pageTitle(id: string): string {
  if (id === "home") return "gaubee-x";
  return appById(id)?.name ?? "gaubee-x";
}

function renderPage(id: string) {
  if (id === "home") return <HomePage onOpen={openApp} />;
  if (id === "stars-search") return <StarsPage />;
  if (id === "deps-why") return <DepsPage />;
  if (id === "x-search") return <XPage />;
  if (id === "x-video-download") return <VideoPage />;
  if (id === "llm-mem-fit") return <LlmPage />;
  if (id === "terminal") return <TerminalPage />;
  if (id === "settings") return <SettingsPage />;
  if (id === "github") return <GithubPage />;
  return (
    <View style={{ paddingVertical: 24, alignItems: "center" }}>
      <Text
        style={{ fontSize: 13, color: token("muted-foreground") }}
      >{`应用 ${id} 尚未实现`}</Text>
    </View>
  );
}

function LockScreen() {
  const busy = () => authBusy() || session().state === "checking";
  const waiting = () => authBusy() || session().state === "checking";
  return (
    <View
      testID="lock-screen"
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        backgroundColor: token("background"),
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 420,
          ...corners(R.floating),
          overflow: "hidden",
          boxShadow: "0 24px 60px rgba(0,0,0,0.18)",
        }}
      >
        <SmallWindow
          testID="lock-card"
          variant="whole"
          brand={{
            name: "gaubee-x",
            subtitle: "本地工具 · 会话登录",
            logo: <BrandMark size={18} />,
          }}
          title="gaubee-x"
          kindLabel="锁屏"
          style={{ minHeight: 380 }}
        >
          <View style={{ flexDirection: "column", alignItems: "center", gap: 14, paddingTop: 18 }}>
            <BrandMark size={68} testID="lock-brand" />
            <Text style={{ fontSize: 24, fontWeight: "700", color: token("foreground") }}>
              gaubee-x
            </Text>
            <Text style={{ fontSize: 13, color: token("muted-foreground") }}>用 GitHub 解锁</Text>
            <If
              when={waiting()}
              else={
                <View
                  style={{ flexDirection: "column", alignItems: "center", gap: 10, width: "100%" }}
                >
                  <Button
                    testID="lock-login"
                    label="GitHub 登录"
                    icon="lock"
                    variant="primary"
                    onPress={() => void startLogin()}
                    disabled={authBusy()}
                  />
                  <If when={authError().length > 0}>
                    <Text
                      style={{ fontSize: 11.5, color: token("destructive"), textAlign: "center" }}
                    >
                      {authError()}
                    </Text>
                  </If>
                </View>
              }
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Spinner size="md" />
                <Text style={{ fontSize: 12, color: token("muted-foreground") }}>
                  {authError().length > 0 ? authError() : session().message || "正在验证账号…"}
                </Text>
              </View>
              <If when={authError().length > 0}>
                <Button
                  label="重试"
                  size="sm"
                  onPress={() => void retryConfirm()}
                  disabled={authBusy()}
                />
              </If>
            </If>
            <If when={authUrl() !== null}>
              <Button
                testID="lock-copy-link"
                label="浏览器没打开？复制授权链接"
                size="sm"
                onPress={() => void copyAuthLink()}
              />
            </If>
            <If when={session().message.length > 0 && session().state === "locked" && !waiting()}>
              <Text
                style={{ fontSize: 11.5, color: token("muted-foreground"), textAlign: "center" }}
              >
                {session().message}
              </Text>
            </If>
            <Text style={{ fontSize: 10.5, color: token("muted-foreground"), textAlign: "center" }}>
              仅 Owner 账号可用；登录后数据只存在本机。
            </Text>
          </View>
        </SmallWindow>
      </View>
    </View>
  );
}

function UnlockedShell() {
  const active = () => route();
  const login = () => session().login ?? "未登录";
  return (
    <AppShell
      floatingCanvas
      items={shellItems()}
      activeId={active()}
      onNavigate={(id) => openApp(id)}
      renderPage={(id) => renderPage(id)}
      brand={{ name: "gaubee-x", subtitle: "本地工具 · 会话登录", logo: <BrandMark size={24} /> }}
      title={pageTitle(active())}
      subtitle={session().offline ? "离线模式 · 本地解锁" : "本地工具 · 会话登录"}
      toolbarLeading={
        <If when={active() !== "home"}>
          <Button
            testID="back"
            label="应用"
            icon="chevron-left"
            variant="ghost"
            size="sm"
            onPress={goBack}
          />
        </If>
      }
      headerActions={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <If when={session().offline}>
            <Status tone="warn" label="离线" />
          </If>
          <Text style={{ fontSize: 11, color: token("muted-foreground") }}>{`@${login()}`}</Text>
          <Button
            testID="shell-settings"
            label="设置"
            icon="settings"
            variant="ghost"
            size="sm"
            onPress={() => openApp("settings")}
          />
        </View>
      }
      labels={{
        collapseSidebar: "收起侧栏",
        expandSidebar: "展开侧栏",
        openMenu: "打开菜单",
        closeMenu: "关闭菜单",
        light: "浅色",
        dark: "深色",
        switchToLight: "切换到浅色",
        switchToDark: "切换到深色",
        more: "更多",
        moreToolbarActions: "更多操作",
        allPages: "全部页面",
        close: "关闭",
        minimizeWindow: "最小化",
        maximizeWindow: "最大化",
        restoreWindow: "还原",
        closeWindow: "关闭窗口",
      }}
      onAppearanceChange={(scheme) => persistAppearance(scheme)}
      statusLeft={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Status
            tone={session().offline ? "warn" : "ok"}
            label={session().offline ? "离线" : "已连接"}
          />
          <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
            {session().offline ? session().message || "本地会话有效" : `@${login()}`}
          </Text>
        </View>
      }
      statusRight={
        <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
          {appearance() === "dark" ? "深色" : appearance() === "light" ? "浅色" : "跟随系统"}
        </Text>
      }
    />
  );
}

function AppRoot() {
  // 启动：注入 env → 平台/应用表/偏好 → 会话（本地有效会话立即解锁）。
  // 放在 effect 中执行：组件 body 同步调用 Rust 模块会落在错误的宿主环境
  // （platform_name 返回 ios），导致 Web/桌面能力判断错位。
  effect(() => {
    void bootstrap().then(() => startSession());
  });
  // Android 返回键：子应用里先回首页，只在首页才交回系统退出 App
  // （lock 屏 / 未就绪不改默认行为）。抽屉打开时也按返回先回首页；
  // 抽屉内部状态由 Solid Glass AppShell 管理，见与巡检会话的讨论。
  effect(() => {
    const off = BackHandler.on("press", () => {
      if (ready() && isUnlocked() && route() !== "home") {
        route.set("home");
        return true;
      }
      return false;
    });
    return typeof off === "function" ? off : undefined;
  });
  return (
    <View style={{ flex: 1, backgroundColor: token("background") }}>
      <If when={ready()}>
        <If when={isUnlocked()} else={<LockScreen />}>
          <UnlockedShell />
        </If>
      </If>
      <If when={!ready()}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: 12, color: token("muted-foreground") }}>正在启动…</Text>
        </View>
      </If>
    </View>
  );
}

mount(() => (
  <Window id="main">
    <AppRoot />
  </Window>
));
