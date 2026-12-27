// 设置：账号、外观、数据来源、本地包（扫描/导入/打开）、更新、关于。
import { Text, token, View } from "nsh";
import { signal } from "nsh";

import { api } from "../api";
import type { Appearance, LocalPackage, PackagesInfo } from "../api/types";
import {
  ErrorBar,
  Muted,
  PageColumn,
  PageTitle,
  Panel,
  SectionHead,
  StatusLine,
} from "../components/common";
import {
  appearance,
  persistAppearance,
  platformInfo,
  refreshUpdate,
  runUpdateAction,
  updateStatus,
} from "../state/app";
import { authBusy, authError, logout, retryConfirm, session, startLogin } from "../state/session";
import {
  Badge,
  Button,
  Card,
  Chip,
  GlassSwitch,
  Input,
  Segmented,
  Separator,
  corners,
  R,
  panel,
  selected,
} from "../ui/solid-glass";

const packagesInfo = signal<PackagesInfo | null>(null);
const packageMessage = signal("");
const packageBusy = signal(false);

export function refreshPackages(): void {
  void api.packages
    .info()
    .then((info) => packagesInfo.set(info))
    .catch((error) => packageMessage.set(String(error)));
}

async function importPackage(): Promise<void> {
  if (packageBusy()) return;
  packageBusy.set(true);
  packageMessage.set("");
  try {
    const result = await api.packages.importFromPicker();
    packageMessage.set(result.message);
    refreshPackages();
  } catch (error) {
    packageMessage.set(error instanceof Error ? error.message : String(error));
  } finally {
    packageBusy.set(false);
  }
}

function openPackage(pkg: LocalPackage): void {
  try {
    packageMessage.set(api.packages.open(pkg.path));
  } catch (error) {
    packageMessage.set(error instanceof Error ? error.message : String(error));
  }
}

function AccountSection() {
  const s = () => session();
  return (
    <View style={{ flexDirection: "column", gap: 8 }}>
      <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>账号</Text>
      <Panel>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <View style={{ flexDirection: "column", gap: 2, flex: 1, minWidth: 170 }}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}>
              {s().login ? `@${s().login}` : "未登录"}
            </Text>
            <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
              {s().state === "unlocked"
                ? s().offline
                  ? s().message || "离线模式"
                  : "已登录（会话有效）"
                : s().message || "未登录"}
            </Text>
          </View>
          <If when={s().state === "unlocked"}>
            <Badge
              tone={s().offline ? "warning" : "success"}
              label={s().offline ? "离线" : "已解锁"}
              dot
            />
          </If>
        </View>
        <StatusLine message={authError()} tone="error" />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <If when={s().state !== "unlocked"}>
            <Button
              label="GitHub 登录"
              icon="lock"
              variant="primary"
              loading={authBusy()}
              onPress={() => void startLogin()}
            />
            <Button label="重试确认" onPress={() => void retryConfirm()} loading={authBusy()} />
          </If>
          <If when={s().state === "unlocked"}>
            <Button label="重新确认会话" onPress={() => void retryConfirm()} loading={authBusy()} />
            <Button
              label="退出登录"
              icon="log-out"
              variant="destructive"
              onPress={() => void logout()}
              loading={authBusy()}
            />
          </If>
        </View>
      </Panel>
    </View>
  );
}

function AppearanceSection() {
  const items = [
    { id: "system", label: "跟随系统" },
    { id: "light", label: "浅色" },
    { id: "dark", label: "深色" },
  ];
  return (
    <View style={{ flexDirection: "column", gap: 8 }}>
      <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>外观</Text>
      <Panel>
        <Text style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}>主题</Text>
        <Muted>默认跟随系统，也可固定为浅色或深色。</Muted>
        <Segmented
          items={items}
          value={appearance()}
          onChange={(id) => persistAppearance(id as Appearance)}
        />
      </Panel>
    </View>
  );
}

function PackagesSection() {
  if (packagesInfo() === null) refreshPackages();
  const info = () => packagesInfo();
  return (
    <View style={{ flexDirection: "column", gap: 8 }}>
      <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>本地包</Text>
      <Panel testID="settings-packages">
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
            {`已发现 ${info()?.packages.length ?? 0} 个 .nshpkg`}
          </Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <Button label="重新扫描" size="sm" icon="refresh-cw" onPress={refreshPackages} />
            <If when={info()?.canImport === true}>
              <Button
                testID="package-import"
                label="导入 .nshpkg"
                size="sm"
                icon="file-plus"
                loading={packageBusy()}
                onPress={() => void importPackage()}
              />
            </If>
          </View>
        </View>
        <If when={Boolean(info()?.dirLabel)}>
          <Muted>{info()!.dirLabel ?? ""}</Muted>
        </If>
        <If when={info()?.web === true}>
          <Text style={{ fontSize: 12, lineHeight: 18, color: token("muted-foreground") }}>
            Web 暂不支持运行本地 nshpkg：签名包目前没有 Web 验签路径。
          </Text>
        </If>
        <View style={{ flexDirection: "column", gap: 4 }}>
          <Each of={info()?.packages ?? []} key={(pkg) => pkg.path}>
            {(pkg) => (
              <View
                role="button"
                testID={`package-row-${pkg().id}`}
                accessibilityLabel={pkg().name}
                onPress={() => openPackage(pkg())}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingVertical: 6,
                  borderBottomWidth: 1,
                  borderBottomColor: token("border"),
                }}
              >
                <View style={{ flexDirection: "column", gap: 1, flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: "600", color: token("foreground") }}>
                    {pkg().name || pkg().id}
                  </Text>
                  <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
                    {pkg().valid
                      ? `v${pkg().version} · build ${pkg().build}`
                      : (pkg().error ?? "验签失败")}
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: 10.5,
                    fontWeight: "600",
                    color: pkg().valid ? token("primary") : token("destructive"),
                  }}
                >
                  {pkg().valid ? "已验证" : "验签失败"}
                </Text>
              </View>
            )}
          </Each>
        </View>
        <StatusLine message={packageMessage()} tone="muted" testID="package-message" />
        <If when={packageMessage().length === 0}>
          <Muted>{info()?.footnote ?? ""}</Muted>
        </If>
      </Panel>
    </View>
  );
}

function UpdateSection() {
  const status = () => updateStatus();
  const isWeb = () => platformInfo()?.web === true;
  return (
    <View style={{ flexDirection: "column", gap: 8 }}>
      <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>更新</Text>
      <Panel>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "600", color: token("foreground") }}>
            {status()?.status_label || "尚未检查更新"}
          </Text>
          <If when={!isWeb()}>
            <Button
              testID="update-check"
              label={status()?.action_label || "检查更新"}
              size="sm"
              variant="primary"
              loading={status()?.state === "checking" || status()?.state === "downloading"}
              onPress={() => void runUpdateAction().then(() => refreshUpdate(false))}
            />
          </If>
        </View>
        <If when={Boolean(status()?.notes_summary)}>
          <Muted>{status()!.notes_summary ?? ""}</Muted>
        </If>
        <StatusLine
          message={status()?.message ?? ""}
          tone={status()?.state === "failed" ? "error" : "muted"}
        />
        <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
          应用内多路下载（GitHub / 加速代理 /
          镜像），支持断点续传；完成后交给系统安装器确认。桌面自动安装包暂未提供，将打开发布页。
        </Text>
        <If when={isWeb()}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button
              testID="download-android-apk"
              label="下载 Android APK（Web 跳站外）"
              size="sm"
              icon="download"
              onPress={() =>
                void api.platform.openUrl("https://x.gaubee.com/download/gaubee-x.apk")
              }
            />
          </View>
        </If>
      </Panel>
    </View>
  );
}

function AboutSection() {
  const plat = () => platformInfo();
  return (
    <View style={{ flexDirection: "column", gap: 8 }}>
      <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>关于</Text>
      <Panel>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <View style={{ flexDirection: "column", gap: 2 }}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}>
              gaubee-x
            </Text>
            <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
              {`v${plat()?.version ?? "0.2.0"} · ${plat()?.name ?? "desktop"} · ${plat()?.os ?? ""} · TSX + Solid Glass + Rust nshm`}
            </Text>
          </View>
          <Badge tone="outline" label="NSH" />
        </View>
        <Separator label="数据来源" />
        <Muted>gaubee.com 公开投影 + GitHub 只读 API</Muted>
      </Panel>
    </View>
  );
}

export function SettingsPage() {
  return (
    <PageColumn testID="page-settings">
      <PageTitle eyebrow="系统" title="设置" desc="账号、外观与数据来源。" />
      <AccountSection />
      <AppearanceSection />
      <PackagesSection />
      <UpdateSection />
      <AboutSection />
    </PageColumn>
  );
}
