// 收藏应用（8 个子页）：搜索、序号、保鲜、分类、时间线、漂移、周流、README 速览。
import { Text, token, View } from "nsh";
import { signal } from "nsh";

import { api } from "../api";
import type { StarRepo } from "../api/types";
import {
  ChipButton,
  EmptyBlock,
  ErrorBar,
  LoadPrompt,
  MONO,
  Muted,
  PageColumn,
  PageTitle,
  Panel,
  SectionHead,
  StarRow,
  StatusLine,
  TextField,
  fmtStars,
  truncateChars,
} from "../components/common";
import { starsSections } from "../state/app";
import {
  browseQuery,
  browseSection,
  ensureStars,
  ensureTaxonomy,
  flowDays,
  loadReadme,
  readmeQuery,
  readmeRemote,
  readmeSelected,
  staleMode,
  starAtQuery,
  starsLang,
  starsQuery,
  starsRemote,
  taxonomyRemote,
} from "../state/data";
import { session } from "../state/session";
import {
  Badge,
  Button,
  Card,
  Chip,
  GlassProgress,
  Input,
  Tabs,
  corners,
  R,
  panel,
  selected,
  motion,
  MOTION,
} from "../ui/solid-glass";

export const activeTab = signal("stars-search");

function StarsHeader(props: { label?: string; loadedLabel?: string }) {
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
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <If when={starsRemote.status() === "loaded"}>
          <Text
            style={{ fontSize: 12, color: token("muted-foreground") }}
          >{`${props.loadedLabel ?? "已加载"} ${starsRemote.data()?.count ?? 0} 个${props.label ?? "收藏"}`}</Text>
        </If>
        <If when={starsRemote.status() === "loading"}>
          <Text style={{ fontSize: 12, color: token("muted-foreground") }}>加载中…</Text>
        </If>
      </View>
      <Button
        label="重新加载"
        icon="refresh-cw"
        size="sm"
        loading={starsRemote.status() === "loading"}
        onPress={() => {
          starsRemote.status.set("idle");
          void ensureStars();
        }}
      />
    </View>
  );
}

function SearchPanel() {
  const languages = () => {
    if (starsRemote.status() !== "loaded") return [];
    const overview = api.stars.overview();
    return (overview.languages ?? []).slice(0, 8);
  };
  const result = () => api.stars.search(starsQuery(), starsLang());
  return (
    <Panel testID="stars-panel-search">
      <StarsHeader />
      <Input
        testID="stars-search-input"
        value={starsQuery()}
        onChange={(value: string) => starsQuery.set(value)}
        placeholder="关键词，空格分隔多个词"
        icon="search"
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <ChipButton label="全部" selected={starsLang() === ""} onPress={() => starsLang.set("")} />
        <Each of={languages()} key={(lang) => lang.lang}>
          {(lang) => (
            <ChipButton
              label={`${lang().lang}（${lang().count}）`}
              selected={starsLang() === lang().lang}
              onPress={() => starsLang.set(lang().lang)}
            />
          )}
        </Each>
      </View>
      <If when={starsRemote.status() === "loaded"}>
        <Text
          style={{ fontSize: 11, color: token("muted-foreground") }}
        >{`命中 ${result().total} 个（最多显示 200）`}</Text>
        <View style={{ flexDirection: "column" }}>
          <Each of={result().items} key={(repo) => repo.name}>
            {(repo) => <StarRow repo={repo()} />}
          </Each>
        </View>
        <If when={result().total === 0}>
          <EmptyBlock
            icon="search"
            title="没有匹配的收藏"
            desc="换关键词，或清除语言筛选后重试。"
          />
        </If>
      </If>
      <If when={starsRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载收藏」拉取公开星标数据"
          label="加载收藏"
          onLoad={() => void ensureStars()}
        />
      </If>
    </Panel>
  );
}

function OrderPanel() {
  const result = () => api.stars.starAt(starAtQuery());
  return (
    <Panel testID="stars-panel-order">
      <StarsHeader />
      <Input
        testID="stars-order-input"
        value={starAtQuery()}
        onChange={(value: string) => starAtQuery.set(value)}
        placeholder="输入收藏序号（如 1836）或仓库名"
      />
      <Muted>序号按收藏顺序编号（1 = 最早）。</Muted>
      <If when={starAtQuery().trim().length > 0 && result().by_order}>
        <View
          style={{
            flexDirection: "column",
            gap: 4,
            padding: 12,
            ...corners(R.control),
            backgroundColor: token("muted"),
          }}
        >
          <If
            when={result().repo !== null}
            else={
              <Text
                style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}
              >{`没有 #${result().order ?? 0} 这个收藏序号（当前 1–${starsRemote.data()?.count ?? 0}）`}</Text>
            }
          >
            <Text
              style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}
            >{`#${result().repo!.order} ${result().repo!.name}`}</Text>
          </If>
          <If when={result().repo !== null}>
            <Text style={{ fontSize: 11.5, color: token("muted-foreground") }}>
              {result().repo!.desc}
            </Text>
            <Text
              style={{ fontSize: 10.5, color: token("muted-foreground") }}
            >{`${result().repo!.lang || "未标注"} · ★${fmtStars(result().repo!.stars)} · 收藏于 ${result().repo!.at}`}</Text>
          </If>
        </View>
      </If>
      <If when={starAtQuery().trim().length > 0 && !result().by_order}>
        <Each of={result().hits} key={(repo) => repo.name}>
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
                {repo().name}
              </Text>
              <Text style={{ fontSize: 11.5, color: token("muted-foreground") }}>
                {repo().desc}
              </Text>
              <Text
                style={{ fontSize: 10.5, color: token("muted-foreground") }}
              >{`#${repo().order} · ${repo().lang} · ★${fmtStars(repo().stars)}`}</Text>
            </View>
          )}
        </Each>
      </If>
      <If when={starsRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载收藏」拉取公开星标数据"
          label="加载收藏"
          onLoad={() => void ensureStars()}
        />
      </If>
    </Panel>
  );
}

function StalePanel() {
  const report = () => api.stars.stale(5);
  const rows = () => {
    const r = report();
    if (staleMode() === "archived") return r.archived;
    if (staleMode() === "stale") return r.stale;
    return [...r.archived, ...r.stale];
  };
  return (
    <Panel testID="stars-panel-stale">
      <StarsHeader />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <ChipButton
          label={`全部问题（${starsRemote.status() === "loaded" ? report().archived.length + report().stale.length : 0}）`}
          selected={staleMode() === "all"}
          onPress={() => staleMode.set("all")}
        />
        <ChipButton
          label={`已归档（${starsRemote.status() === "loaded" ? report().archived.length : 0}）`}
          selected={staleMode() === "archived"}
          onPress={() => staleMode.set("archived")}
        />
        <ChipButton
          label={`5 年未推送（${starsRemote.status() === "loaded" ? report().stale.length : 0}）`}
          selected={staleMode() === "stale"}
          onPress={() => staleMode.set("stale")}
        />
      </View>
      <If when={starsRemote.status() === "loaded"}>
        <Each of={rows()} key={(repo) => repo.name}>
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
                {repo().name}
              </Text>
              <Text style={{ fontSize: 11.5, color: token("muted-foreground") }}>
                {repo().desc}
              </Text>
              <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
                {`${repo().archived ? "已归档" : `最后推送 ${repo().pushedAt}`} · ★${fmtStars(repo().stars)}`}
              </Text>
            </View>
          )}
        </Each>
      </If>
      <If when={starsRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载收藏」拉取公开星标数据"
          label="加载收藏"
          onLoad={() => void ensureStars()}
        />
      </If>
    </Panel>
  );
}

function BrowsePanel() {
  if (starsRemote.status() === "idle") void ensureStars();
  if (taxonomyRemote.status() === "idle") void ensureTaxonomy();
  const result = () => api.stars.browse(browseQuery(), browseSection());
  const sectionNames = () => (taxonomyRemote.data() ? result().sections.map((s) => s.section) : []);
  return (
    <Panel testID="stars-panel-browse">
      <StarsHeader />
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
          {taxonomyRemote.status() === "loaded"
            ? `已加载 ${taxonomyRemote.data()?.count ?? 0} 个分类`
            : taxonomyRemote.status() === "loading"
              ? "加载分类中…"
              : "点「加载分类」拉取策展分类"}
        </Text>
        <Button
          label="加载分类"
          size="sm"
          loading={taxonomyRemote.status() === "loading"}
          onPress={() => {
            taxonomyRemote.status.set("idle");
            void ensureTaxonomy();
          }}
        />
      </View>
      <Input
        testID="stars-browse-input"
        value={browseQuery()}
        onChange={(value: string) => browseQuery.set(value)}
        placeholder="按仓库名/描述/topics 过滤"
        icon="search"
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <ChipButton
          label="全部分类"
          selected={browseSection() === ""}
          onPress={() => browseSection.set("")}
        />
        <Each of={sectionNames()} key={(name) => name}>
          {(name) => (
            <ChipButton
              label={name()}
              selected={browseSection() === name()}
              onPress={() => browseSection.set(name())}
            />
          )}
        </Each>
      </View>
      <If when={starsRemote.status() === "loaded" && taxonomyRemote.status() === "loaded"}>
        <Each of={result().hits} key={(hit) => hit.section}>
          {(hit) => (
            <View style={{ flexDirection: "column", gap: 2 }}>
              <Text
                style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}
              >{`${hit().section}（${hit().repos.length}）`}</Text>
              <Each of={hit().repos} key={(repo) => repo.name}>
                {(repo) => <StarRow repo={repo()} />}
              </Each>
            </View>
          )}
        </Each>
      </If>
      <If when={starsRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载收藏」拉取公开星标数据"
          label="加载收藏"
          onLoad={() => void ensureStars()}
        />
      </If>
    </Panel>
  );
}

function TimelinePanel() {
  const points = () => api.stars.timeline(120);
  const max = () => Math.max(1, ...points().map((p) => p.added));
  return (
    <Panel testID="stars-panel-timeline">
      <StarsHeader />
      <Muted>最近 120 天，每天新增与期末累计。</Muted>
      <If when={starsRemote.status() === "loaded"}>
        <Each of={points()} key={(point) => point.date}>
          {(point) => (
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}
            >
              <Text style={{ fontSize: 10.5, color: token("muted-foreground"), width: 88 }}>
                {point().date}
              </Text>
              <View style={{ flex: 1 }}>
                <View
                  style={{
                    height: 6,
                    width: 4 + Math.min(160, (point().added / max()) * 160),
                    ...corners(R.pill),
                    backgroundColor: token("primary"),
                  }}
                />
              </View>
              <Text
                style={{
                  fontSize: 10.5,
                  color: token("muted-foreground"),
                  width: 120,
                  textAlign: "right",
                }}
              >{`+${point().added} / 累计 ${point().total}`}</Text>
            </View>
          )}
        </Each>
      </If>
      <If when={starsRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载收藏」拉取公开星标数据"
          label="加载收藏"
          onLoad={() => void ensureStars()}
        />
      </If>
    </Panel>
  );
}

function DriftPanel() {
  const report = () => api.stars.drift(30);
  return (
    <Panel testID="stars-panel-drift">
      <StarsHeader />
      <If when={starsRemote.status() === "loaded"}>
        <Muted>{`最近 ${report().days} 天新增 ${report().recent} 个，前一期 ${report().prior} 个。`}</Muted>
        <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>主题</Text>
        <Each of={report().topics} key={(topic) => topic[0]}>
          {(topic) => (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingVertical: 5,
                borderBottomWidth: 1,
                borderBottomColor: token("border"),
              }}
            >
              <Text style={{ fontSize: 12, color: token("foreground"), flex: 1 }}>
                {topic()[0]}
              </Text>
              <Text
                style={{ fontSize: 11, color: token("muted-foreground") }}
              >{`近 ${topic()[1]} · 前 ${topic()[2]}`}</Text>
              <Text
                style={{
                  fontSize: 11,
                  color: topic()[3] >= 0 ? token("primary") : token("muted-foreground"),
                }}
              >{`${topic()[3] >= 0 ? "+" : ""}${topic()[3]}`}</Text>
            </View>
          )}
        </Each>
        <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>语言</Text>
        <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
          {report()
            .languages.map(([lang, recent, prior]) => `${lang} ${recent}/${prior}`)
            .join(" · ")}
        </Text>
      </If>
      <If when={starsRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载收藏」拉取公开星标数据"
          label="加载收藏"
          onLoad={() => void ensureStars()}
        />
      </If>
    </Panel>
  );
}

function FlowPanel() {
  if (starsRemote.status() === "idle") void ensureStars();
  if (taxonomyRemote.status() === "idle") void ensureTaxonomy();
  const report = () => api.stars.flow(flowDays());
  const max = () => Math.max(1, ...report().rows.map((row) => row.count));
  return (
    <Panel testID="stars-panel-flow">
      <StarsHeader />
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
          {taxonomyRemote.status() === "loaded"
            ? `已加载 ${taxonomyRemote.data()?.count ?? 0} 个分类`
            : "点「加载分类」拉取策展分类"}
        </Text>
        <Button
          label="加载分类"
          size="sm"
          loading={taxonomyRemote.status() === "loading"}
          onPress={() => {
            taxonomyRemote.status.set("idle");
            void ensureTaxonomy();
          }}
        />
      </View>
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
        <Each of={[7, 30, 90]} key={(d) => String(d)}>
          {(d) => (
            <ChipButton
              label={`${d()} 天`}
              selected={flowDays() === d()}
              onPress={() => flowDays.set(d())}
            />
          )}
        </Each>
      </View>
      <If when={starsRemote.status() === "loaded"}>
        <Muted>{`最近 ${flowDays()} 天新增 ${report().total} 个，按策展分类：`}</Muted>
        <Each of={report().rows} key={(row) => row.section}>
          {(row) => (
            <View style={{ flexDirection: "column", gap: 4, paddingVertical: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={{ fontSize: 12, color: token("foreground"), flex: 1 }}>
                  {row().section}
                </Text>
                <Text
                  style={{ fontSize: 11, color: token("muted-foreground") }}
                >{`${row().count} 个`}</Text>
              </View>
              <View
                style={{
                  height: 6,
                  width: "100%",
                  ...corners(R.pill),
                  backgroundColor: token("muted"),
                }}
              >
                <View
                  style={{
                    height: 6,
                    width: `${Math.max(4, Math.min(100, (row().count / max()) * 100))}%`,
                    ...corners(R.pill),
                    backgroundColor: token("primary"),
                  }}
                />
              </View>
            </View>
          )}
        </Each>
        <If when={report().rows.length === 0}>
          <Muted>{`最近 ${flowDays()} 天没有新增收藏。`}</Muted>
        </If>
      </If>
      <If when={starsRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载收藏」拉取公开星标数据"
          label="加载收藏"
          onLoad={() => void ensureStars()}
        />
      </If>
    </Panel>
  );
}

function ReadmePanel() {
  const hits = () => {
    if (starsRemote.status() !== "loaded" || readmeQuery().trim().length === 0) return [];
    return api.stars.search(readmeQuery(), "").items.slice(0, 15);
  };
  return (
    <Panel testID="stars-panel-readme">
      <StarsHeader />
      <Input
        testID="stars-readme-input"
        value={readmeQuery()}
        onChange={(value: string) => readmeQuery.set(value)}
        placeholder="搜索收藏仓库，然后点「看 README」"
        icon="search"
      />
      <If when={readmeQuery().trim().length === 0}>
        <Muted>输入关键词搜索收藏仓库。</Muted>
      </If>
      <If when={readmeQuery().trim().length > 0 && starsRemote.status() === "loaded"}>
        <Text
          style={{ fontSize: 11, color: token("muted-foreground") }}
        >{`命中 ${api.stars.search(readmeQuery(), "").total} 个，显示前 15 个`}</Text>
      </If>
      <Each of={hits()} key={(repo) => repo.name}>
        {(repo) => (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingVertical: 6,
              borderBottomWidth: 1,
              borderBottomColor: token("border"),
            }}
          >
            <View style={{ flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: token("foreground") }}>
                {repo().name}
              </Text>
              <Text
                style={{ fontSize: 10.5, color: token("muted-foreground") }}
              >{`${repo().lang || "未标注"} · ★${fmtStars(repo().stars)}`}</Text>
            </View>
            <Button label="看 README" size="sm" onPress={() => void loadReadme(repo().name)} />
          </View>
        )}
      </Each>
      <If when={readmeSelected().length > 0}>
        <View style={{ flexDirection: "column", gap: 6, paddingTop: 8 }}>
          <If when={readmeRemote.status() === "loaded" && readmeRemote.data() !== null}>
            <Text
              style={{ fontSize: 12, fontWeight: "600", color: token("foreground") }}
            >{`${readmeRemote.data()!.repo} 的 README（前 4000 字）`}</Text>
            <View style={{ padding: 10, ...corners(R.control), backgroundColor: token("muted") }}>
              <Text style={{ fontSize: 11, lineHeight: 16, color: token("foreground") }}>
                {readmeRemote.data()!.text}
              </Text>
            </View>
          </If>
          <If when={readmeRemote.status() === "loading"}>
            <Muted>拉取 README…</Muted>
          </If>
          <If when={readmeRemote.status() === "error"}>
            <Text style={{ fontSize: 12, color: token("destructive") }}>
              {readmeRemote.error()}
            </Text>
          </If>
        </View>
      </If>
      <If when={starsRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载收藏」拉取公开星标数据"
          label="加载收藏"
          onLoad={() => void ensureStars()}
        />
      </If>
    </Panel>
  );
}

export function StarsPage() {
  // 进入收藏应用即自动加载收藏数据。
  if (starsRemote.status() === "idle") void ensureStars();
  const tabs = () => starsSections();
  return (
    <PageColumn testID="page-stars-search">
      <PageTitle
        eyebrow="收藏"
        title="收藏速查"
        desc="搜索、序号、保鲜、分类、时间线与兴趣漂移。"
      />
      <Tabs
        items={tabs().map((s) => ({ id: s.id, label: s.label, testID: s.testId }))}
        value={activeTab()}
        onChange={(id) => activeTab.set(id)}
        variant="pill"
        scrollable
      />
      <View style={{ flexDirection: "column", gap: 12 }}>
        <If when={activeTab() === "stars-search"}>
          <SearchPanel />
        </If>
        <If when={activeTab() === "star-at"}>
          <OrderPanel />
        </If>
        <If when={activeTab() === "stale-check"}>
          <StalePanel />
        </If>
        <If when={activeTab() === "star-browse"}>
          <BrowsePanel />
        </If>
        <If when={activeTab() === "star-timeline"}>
          <TimelinePanel />
        </If>
        <If when={activeTab() === "stars-drift"}>
          <DriftPanel />
        </If>
        <If when={activeTab() === "star-flow-weekly"}>
          <FlowPanel />
        </If>
        <If when={activeTab() === "star-readme"}>
          <ReadmePanel />
        </If>
      </View>
    </PageColumn>
  );
}
