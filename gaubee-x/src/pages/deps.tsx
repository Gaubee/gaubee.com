// 依赖图谱（3 个子页）：依赖溯源、依赖变更、技术采用。
import { Text, token, View } from "nsh";
import { signal } from "nsh";

import { api } from "../api";
import { EmptyBlock, LoadPrompt, Muted, PageColumn, PageTitle, Panel } from "../components/common";
import {
  depQuery,
  depsChangesRemote,
  depsRemote,
  ensureDeps,
  ensureDepsChanges,
  ensureGraph,
  graphRemote,
  techQuery,
} from "../state/data";
import { Button, Card, Input, Tabs, corners, R, toneInk } from "../ui/solid-glass";

export const activeTab = signal("deps-why");

function WhyPanel() {
  if (depsRemote.status() === "idle") void ensureDeps();
  const hits = () => api.deps.find(depQuery());
  return (
    <Panel testID="deps-panel-why">
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <Text style={{ fontSize: 12, color: token("muted-foreground") }}>
          {depsRemote.status() === "loaded"
            ? `已加载 ${depsRemote.data()?.count ?? 0} 个公开项目`
            : depsRemote.status() === "loading"
              ? "加载中…"
              : "点「加载依赖」拉取公开依赖投影"}
        </Text>
        <Button
          label="重新加载"
          icon="refresh-cw"
          size="sm"
          loading={depsRemote.status() === "loading"}
          onPress={() => {
            depsRemote.status.set("idle");
            void ensureDeps();
          }}
        />
      </View>
      <Input
        testID="deps-why-input"
        value={depQuery()}
        onChange={(value: string) => depQuery.set(value)}
        placeholder="输入包名，如 svelte、zod、@codemirror/view"
        icon="search"
      />
      <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
        {depQuery().trim() === ""
          ? "查某个依赖被哪些公开项目使用"
          : `${hits().length} 个公开项目用到`}
      </Text>
      <If when={depsRemote.status() === "loaded"}>
        <Each of={hits()} key={(repo) => repo.repo}>
          {(repo) => (
            <View
              style={{
                flexDirection: "column",
                gap: 2,
                paddingVertical: 7,
                borderBottomWidth: 1,
                borderBottomColor: token("border"),
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
                {repo().repo}
              </Text>
              <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
                {repo()
                  .deps.map((d) => `${d.name}@${d.v}`)
                  .join(" · ")}
              </Text>
              <If when={repo().deps.length > 0}>
                <Text
                  style={{ fontSize: 10, color: token("muted-foreground") }}
                >{`分区：${repo().deps[0]!.sec}`}</Text>
              </If>
            </View>
          )}
        </Each>
      </If>
      <If when={depsRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载依赖」拉取公开依赖投影"
          label="加载依赖数据"
          onLoad={() => void ensureDeps()}
          testID="deps-load"
        />
      </If>
    </Panel>
  );
}

function DigestPanel() {
  if (depsChangesRemote.status() === "idle") void ensureDepsChanges();
  const changes = () => depsChangesRemote.data();
  const changeLine = (c: {
    name: string;
    from: string | null;
    to: string | null;
    kind: string;
  }): string => {
    if (c.kind === "added") return `+${c.name}@${c.to ?? ""}`;
    if (c.kind === "removed") return `-${c.name}@${c.from ?? ""}`;
    return `${c.name} ${c.from ?? ""}→${c.to ?? ""}`;
  };
  return (
    <Panel testID="deps-panel-digest">
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <Text style={{ fontSize: 12, color: token("muted-foreground") }}>
          {depsChangesRemote.status() === "loading"
            ? "加载中…"
            : depsChangesRemote.status() === "loaded" && changes()
              ? `已加载 ${changes()!.from} → ${changes()!.to} 快照`
              : "点「加载变更快照」拉取依赖快照"}
        </Text>
        <Button
          label="重新加载"
          icon="refresh-cw"
          size="sm"
          loading={depsChangesRemote.status() === "loading"}
          onPress={() => {
            depsChangesRemote.status.set("idle");
            void ensureDepsChanges();
          }}
        />
      </View>
      <If when={depsChangesRemote.status() === "loaded" && changes() !== null}>
        <Muted>{`快照 ${changes()!.from} → ${changes()!.to}，${changes()!.count} 个公开项目有变化。`}</Muted>
        <If when={changes()!.count === 0}>
          <Muted>这两份快照之间没有检测到依赖版本变化。</Muted>
        </If>
        <Each of={changes()!.repos} key={(repo) => repo.repo}>
          {(repo) => (
            <View
              style={{
                flexDirection: "column",
                gap: 2,
                paddingVertical: 7,
                borderBottomWidth: 1,
                borderBottomColor: token("border"),
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
                {repo().repo}
              </Text>
              <Each of={repo().changes} key={(change) => change.name}>
                {(change) => (
                  <Text
                    style={{
                      fontSize: 11,
                      color:
                        change().kind === "added"
                          ? token("primary")
                          : change().kind === "removed"
                            ? token("muted-foreground")
                            : token("foreground"),
                    }}
                  >
                    {changeLine(change())}
                  </Text>
                )}
              </Each>
            </View>
          )}
        </Each>
      </If>
      <If when={depsChangesRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载变更快照」拉取依赖快照"
          label="加载变更快照"
          onLoad={() => void ensureDepsChanges()}
        />
      </If>
    </Panel>
  );
}

function TechPanel() {
  if (graphRemote.status() === "idle") void ensureGraph();
  const adoption = () => api.graph.adoption(techQuery());
  const stats = () => graphRemote.data()?.stats ?? null;
  return (
    <Panel testID="deps-panel-tech">
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <Text style={{ fontSize: 12, color: token("muted-foreground") }}>
          {graphRemote.status() === "loaded" && stats()
            ? `已加载 ${stats()!.techs} 个技术、${stats()!.projects} 个项目`
            : graphRemote.status() === "loading"
              ? "加载中…"
              : "点「加载技术图谱」拉取技术图谱"}
        </Text>
        <Button
          label="重新加载"
          icon="refresh-cw"
          size="sm"
          loading={graphRemote.status() === "loading"}
          onPress={() => {
            graphRemote.status.set("idle");
            void ensureGraph();
          }}
        />
      </View>
      <Input
        testID="tech-input"
        value={techQuery()}
        onChange={(value: string) => techQuery.set(value)}
        placeholder="技术名或项目名，如 svelte"
        icon="search"
      />
      <If when={techQuery().trim() === "" && graphRemote.status() === "loaded" && stats() !== null}>
        <Muted>{`图谱里有 ${stats()!.techs} 个技术、${stats()!.projects} 个公开项目。`}</Muted>
      </If>
      <If when={techQuery().trim().length > 0}>
        <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
          技术 → 项目
        </Text>
        <Each of={adoption().techs} key={(tech) => tech.tech}>
          {(tech) => (
            <View style={{ flexDirection: "column", gap: 2, paddingVertical: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: token("foreground") }}>
                {tech().tech}
              </Text>
              <Each of={tech().projects} key={(project) => project.project}>
                {(project) => (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={{ fontSize: 11, color: token("foreground"), flex: 1 }}>
                      {project().project}
                    </Text>
                    <Text
                      style={{ fontSize: 10, color: token("muted-foreground") }}
                    >{`${project().version} · ${project().section}`}</Text>
                  </View>
                )}
              </Each>
            </View>
          )}
        </Each>
        <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
          项目 → 技术
        </Text>
        <Each of={adoption().projects} key={(project) => project.project}>
          {(project) => (
            <View style={{ flexDirection: "column", gap: 2, paddingVertical: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: token("foreground") }}>
                {project().project}
              </Text>
              <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
                {project()
                  .techs.map((t) => `${t.tech}@${t.version}`)
                  .join(" · ")}
              </Text>
            </View>
          )}
        </Each>
      </If>
      <If when={graphRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载技术图谱」拉取技术图谱"
          label="加载技术图谱"
          onLoad={() => void ensureGraph()}
        />
      </If>
    </Panel>
  );
}

export function DepsPage() {
  const tabs = [
    { id: "deps-why", label: "溯源", testID: "deps-tab-why" },
    { id: "deps-digest", label: "变更", testID: "deps-tab-digest" },
    { id: "tech-adoption", label: "技术", testID: "deps-tab-tech" },
  ];
  return (
    <PageColumn testID="page-deps">
      <PageTitle eyebrow="依赖" title="依赖图谱" desc="公开项目依赖溯源、变更快照与技术采用。" />
      <Tabs items={tabs} value={activeTab()} onChange={(id) => activeTab.set(id)} scrollable />
      <If when={activeTab() === "deps-why"}>
        <WhyPanel />
      </If>
      <If when={activeTab() === "deps-digest"}>
        <DigestPanel />
      </If>
      <If when={activeTab() === "tech-adoption"}>
        <TechPanel />
      </If>
    </PageColumn>
  );
}
