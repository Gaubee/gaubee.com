// X 动态（3 个子页）：搜索、作者榜、收藏 × X 交叉。
import { Text, token, View } from "nsh";
import { signal } from "nsh";

import { api } from "../api";
import {
  EmptyBlock,
  LoadPrompt,
  Muted,
  PageColumn,
  PageTitle,
  Panel,
  truncateChars,
} from "../components/common";
import {
  crossQuery,
  ensureStars,
  ensureX,
  xAuthorFilter,
  xQuery,
  xRemote,
  xSelectedAuthor,
  starsRemote,
} from "../state/data";
import { Button, Input, Tabs, corners, R } from "../ui/solid-glass";

export const activeTab = signal("x-search");

function ItemRow(props: { item: import("../api/types").XItem }) {
  return (
    <View
      style={{
        flexDirection: "column",
        gap: 2,
        paddingVertical: 7,
        borderBottomWidth: 1,
        borderBottomColor: token("border"),
      }}
    >
      <Text
        style={{ fontSize: 12, fontWeight: "600", color: token("foreground") }}
      >{`@${props.item.author}`}</Text>
      <Text style={{ fontSize: 12, lineHeight: 17, color: token("foreground") }}>
        {props.item.zh || props.item.text}
      </Text>
      <Text
        style={{ fontSize: 10, color: token("muted-foreground") }}
      >{`${props.item.at} · ${props.item.kind}`}</Text>
    </View>
  );
}

function SearchPanel() {
  if (xRemote.status() === "idle") void ensureX();
  const result = () => api.x.search(xQuery(), xAuthorFilter());
  return (
    <Panel testID="x-panel-search">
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
          {xRemote.status() === "loaded"
            ? `已加载 ${xRemote.data()?.count ?? 0} 条动态`
            : xRemote.status() === "loading"
              ? "加载中…"
              : "点「加载 X 动态」拉取 X 动态投影"}
        </Text>
        <Button
          label="重新加载"
          icon="refresh-cw"
          size="sm"
          loading={xRemote.status() === "loading"}
          onPress={() => {
            xRemote.status.set("idle");
            void ensureX();
          }}
        />
      </View>
      <Input
        testID="x-search-input"
        value={xQuery()}
        onChange={(value: string) => xQuery.set(value)}
        placeholder="搜索 X 动态正文与译文，空格分隔多关键词"
        icon="search"
      />
      <If when={xAuthorFilter().length > 0}>
        <View style={{ flexDirection: "row" }}>
          <Button
            label={`作者 @${xAuthorFilter()} ×`}
            size="sm"
            onPress={() => xAuthorFilter.set("")}
          />
        </View>
      </If>
      <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
        {xQuery().trim() === "" && xAuthorFilter() === ""
          ? "输入关键词开始搜索"
          : `命中 ${result().total} 条`}
      </Text>
      <If when={xRemote.status() === "loaded"}>
        <Each of={result().items} key={(item) => item.id}>
          {(item) => <ItemRow item={item()} />}
        </Each>
      </If>
      <If when={xRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载 X 动态」拉取 X 动态投影"
          label="加载 X 动态"
          onLoad={() => void ensureX()}
        />
      </If>
    </Panel>
  );
}

function AuthorsPanel() {
  if (xRemote.status() === "idle") void ensureX();
  const authors = () => api.x.authors(30);
  const posts = () => api.x.byAuthor(xSelectedAuthor(), 30);
  return (
    <Panel testID="x-panel-authors">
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
          {xRemote.status() === "loaded"
            ? `已加载 ${xRemote.data()?.count ?? 0} 条动态`
            : "点「加载 X 动态」拉取 X 动态投影"}
        </Text>
        <Button
          label="重新加载"
          icon="refresh-cw"
          size="sm"
          loading={xRemote.status() === "loading"}
          onPress={() => {
            xRemote.status.set("idle");
            void ensureX();
          }}
        />
      </View>
      <Muted>按出现次数排序；点作者看他/她的动态。</Muted>
      <If when={xRemote.status() === "loaded"}>
        <Each of={authors()} key={(author) => author.author}>
          {(author) => (
            <View
              role="button"
              accessibilityLabel={`@${author().author}`}
              onPress={() => xSelectedAuthor.set(author().author)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingVertical: 7,
                borderBottomWidth: 1,
                borderBottomColor: token("border"),
              }}
            >
              <Text
                style={{ fontSize: 13, fontWeight: "600", color: token("foreground"), flex: 1 }}
              >{`@${author().author}`}</Text>
              <Text
                style={{ fontSize: 11, color: token("muted-foreground") }}
              >{`${author().count} 条 · 最近 ${author().latest}`}</Text>
            </View>
          )}
        </Each>
        <If when={xSelectedAuthor().length > 0}>
          <Text
            style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}
          >{`@${xSelectedAuthor()} 的动态`}</Text>
          <Each of={posts()} key={(item) => item.id}>
            {(item) => <ItemRow item={item()} />}
          </Each>
        </If>
      </If>
      <If when={xRemote.status() === "idle"}>
        <LoadPrompt
          message="点「加载 X 动态」拉取 X 动态投影"
          label="加载 X 动态"
          onLoad={() => void ensureX()}
        />
      </If>
    </Panel>
  );
}

function CrossPanel() {
  if (starsRemote.status() === "idle") void ensureStars();
  if (xRemote.status() === "idle") void ensureX();
  const cross = () => api.x.cross(crossQuery());
  return (
    <Panel testID="x-panel-cross">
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
          {starsRemote.status() === "loaded"
            ? `已加载 ${starsRemote.data()?.count ?? 0} 个收藏`
            : "收藏未加载"}
          {" · "}
          {xRemote.status() === "loaded"
            ? `已加载 ${xRemote.data()?.count ?? 0} 条动态`
            : "动态未加载"}
        </Text>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          <Button label="加载收藏" size="sm" onPress={() => void ensureStars()} />
          <Button label="加载 X 动态" size="sm" onPress={() => void ensureX()} />
        </View>
      </View>
      <Input
        testID="x-cross-input"
        value={crossQuery()}
        onChange={(value: string) => crossQuery.set(value)}
        placeholder="在交叉结果里再过滤（可留空）"
        icon="search"
      />
      <Muted>{`收藏 ${cross().stars} · X ${cross().posts} 条 · 交叉命中 ${cross().hit_count} 个仓库 / ${cross().mention_count} 条动态 · 未收藏候选 ${cross().candidates.length}`}</Muted>
      <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
        X 里提过的收藏
      </Text>
      <Each of={cross().hits} key={(hit) => hit.repo.name}>
        {(hit) => (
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
              {hit().repo.name}
            </Text>
            <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
              {hit().repo.desc}
            </Text>
            <Text
              style={{ fontSize: 10, color: token("muted-foreground") }}
            >{`${hit().count} 条 · ${hit().latest} · ${hit()
              .authors.slice(0, 3)
              .map((a) => `@${a}`)
              .join(" ")}`}</Text>
          </View>
        )}
      </Each>
      <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
        提到但未收藏的候选
      </Text>
      <Each of={cross().candidates} key={(candidate) => candidate.repo}>
        {(candidate) => (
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
              {candidate().repo}
            </Text>
            <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
              {truncateChars(candidate().sample.replace(/\s+/g, " "), 160)}
            </Text>
            <Text
              style={{ fontSize: 10, color: token("muted-foreground") }}
            >{`${candidate().count} 条 · ${candidate().latest}`}</Text>
          </View>
        )}
      </Each>
    </Panel>
  );
}

export function XPage() {
  const tabs = [
    { id: "x-search", label: "搜索", testID: "x-tab-search" },
    { id: "x-top-authors", label: "作者", testID: "x-tab-authors" },
    { id: "star-x-cross", label: "交叉", testID: "x-tab-cross" },
  ];
  return (
    <PageColumn testID="page-x">
      <PageTitle eyebrow="X 动态" title="X 动态速查" desc="搜索收藏动态、作者榜与收藏交叉。" />
      <Tabs items={tabs} value={activeTab()} onChange={(id) => activeTab.set(id)} scrollable />
      <If when={activeTab() === "x-search"}>
        <SearchPanel />
      </If>
      <If when={activeTab() === "x-top-authors"}>
        <AuthorsPanel />
      </If>
      <If when={activeTab() === "star-x-cross"}>
        <CrossPanel />
      </If>
    </PageColumn>
  );
}
