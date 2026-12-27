// 视频下载：X / YouTube 链接解析、媒体摘要、档位选择、下载进度与保存路径。
import { signal, Text, token, View } from "nsh";

import { api } from "../api";
import type { DownloadStatus, FormatRow, MediaInfo } from "../api/types";
import { ErrorBar, Muted, PageColumn, PageTitle, Panel, StatusLine } from "../components/common";
import {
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
  concentric,
  selected,
  toneInk,
} from "../ui/solid-glass";

const url = signal("");
const busy = signal(false);
const info = signal<MediaInfo | null>(null);
const status = signal("粘贴 X 或 YouTube 链接开始");
const failed = signal(false);
const emptyPrompt = signal(false);
const downloading = signal<string | null>(null);
const progress = signal<DownloadStatus | null>(null);
const saved = signal("");
const saving = signal(false);

function resetState(): void {
  url.set("");
  busy.set(false);
  info.set(null);
  status.set("粘贴 X 或 YouTube 链接开始");
  failed.set(false);
  emptyPrompt.set(false);
  downloading.set(null);
  progress.set(null);
  saved.set("");
}

export async function parseVideo(): Promise<void> {
  if (busy()) return;
  const raw = url().trim();
  if (!raw) {
    failed.set(true);
    emptyPrompt.set(true);
    status.set("请输入 X 或 YouTube 链接");
    return;
  }
  busy.set(true);
  failed.set(false);
  emptyPrompt.set(false);
  info.set(null);
  saved.set("");
  progress.set(null);
  status.set("正在解析视频信息…");
  try {
    const parsed = await api.media.probe(raw);
    info.set(parsed);
    status.set(
      `${parsed.source === "youtube" ? "YouTube" : "X"} · ${parsed.formats.length} 个档位`,
    );
  } catch (error) {
    failed.set(true);
    status.set(error instanceof Error ? error.message : String(error));
  } finally {
    busy.set(false);
  }
}

let pollTimer: ReturnType<typeof setInterval> | undefined;

function stopPoll(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = undefined;
  }
}

async function downloadFormat(meta: MediaInfo, format: FormatRow): Promise<void> {
  if (downloading()) return;
  if (!format.downloadable) {
    status.set("这个档位需要合并音视频，当前版本暂不支持");
    return;
  }
  downloading.set(format.id);
  progress.set(null);
  saved.set("");
  status.set(`开始下载 ${format.label}…`);
  stopPoll();
  pollTimer = setInterval(() => {
    try {
      progress.set(api.media.downloadStatus());
    } catch {
      // ignore
    }
  }, 200);
  try {
    const file = await api.media.download(meta, format.id);
    saved.set(file.display);
    status.set("下载完成");
  } catch (error) {
    status.set(error instanceof Error ? error.message : String(error));
  } finally {
    stopPoll();
    downloading.set(null);
    progress.set(null);
  }
}

function progressPercent(p: DownloadStatus | null): number {
  if (!p) return 0;
  if (p.total && p.total > 0)
    return Math.max(0, Math.min(100, Math.round((p.received / p.total) * 100)));
  return p.received > 0 ? 8 : 0;
}

function progressLabel(p: DownloadStatus | null): string {
  if (!p) return "准备中…";
  const mb = p.received / 1024 / 1024;
  if (p.total && p.total > 0)
    return `${Math.round((p.received / p.total) * 100)}% · ${mb.toFixed(1)} MB`;
  return `${mb.toFixed(1)} MB`;
}

function recommendId(formats: FormatRow[]): string | null {
  const rate = (label: string): number => {
    const lower = label.toLowerCase();
    const raw = lower.split("x")[1] ?? lower;
    const digits = raw.replace(/^\D+/, "").match(/^\d+/);
    return digits ? parseInt(digits[0], 10) : 0;
  };
  const usable = formats.filter((f) => f.downloadable);
  if (usable.length === 0) return null;
  return usable.reduce((best, cur) => {
    const b = [rate(best.label), best.size ?? 0];
    const c = [rate(cur.label), cur.size ?? 0];
    return c[0] > b[0] || (c[0] === b[0] && c[1] > b[1]) ? cur : best;
  }).id;
}

function sizeLabel(bytes: number | null): string {
  if (!bytes || bytes === 0) return "—";
  const mb = bytes / 1024 / 1024;
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
}

function durationLabel(secs: number | null): string {
  if (secs === null || !Number.isFinite(secs) || secs < 0) return "";
  const total = Math.round(secs);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function QualityCard(props: {
  meta: MediaInfo;
  recommended: string | null;
  onDownload: (format: FormatRow) => void;
}) {
  return (
    <Card style={{ padding: 16, gap: 8 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: token("foreground") }}>
            选择清晰度
          </Text>
          <Text
            style={{ fontSize: 11, color: token("muted-foreground") }}
          >{`${props.meta.formats.length} 个档位`}</Text>
        </View>
        <If when={props.recommended !== null}>
          <Chip
            label={`推荐 ${props.meta.formats.find((f) => f.id === props.recommended)?.label ?? ""}`}
            tone="secondary"
          />
        </If>
      </View>
      <Each of={props.meta.formats} key={(format) => format.id}>
        {(format) => (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingVertical: 10,
              borderBottomWidth: 1,
              borderBottomColor: token("border"),
              flexWrap: "wrap",
            }}
          >
            <View style={{ flexDirection: "column", gap: 2, flex: 1, minWidth: 160 }}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}
              >
                <Text
                  style={{
                    fontSize: 15,
                    fontWeight: "600",
                    color: format().downloadable ? token("foreground") : token("muted-foreground"),
                  }}
                >
                  {format().label}
                </Text>
                <If when={props.recommended === format().id}>
                  <Badge tone="info" size="sm" label="推荐" />
                </If>
                <If when={!format().downloadable}>
                  <Badge tone="secondary" size="sm" label="需合并" />
                </If>
              </View>
              <Text
                style={{ fontSize: 11, color: token("muted-foreground") }}
              >{`${format().ext} · ${format().note}`}</Text>
            </View>
            <Text style={{ fontSize: 12, fontWeight: "500", color: token("muted-foreground") }}>
              {sizeLabel(format().size)}
            </Text>
            <View style={{ alignItems: "flex-end", gap: 4, minWidth: 110 }}>
              <If when={downloading() === format().id}>
                <View style={{ width: 130, flexDirection: "column", gap: 4 }}>
                  <GlassProgress value={progressPercent(progress())} label="下载进度" height={6} />
                  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 6 }}>
                    <Text style={{ fontSize: 10, color: token("muted-foreground") }}>下载中</Text>
                    <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
                      {progressLabel(progress())}
                    </Text>
                  </View>
                </View>
              </If>
              <If when={downloading() !== format().id && format().downloadable}>
                <Button
                  label="下载"
                  size="sm"
                  variant="primary"
                  disabled={downloading() !== null || saving()}
                  onPress={() => props.onDownload(format())}
                />
              </If>
              <If when={!format().downloadable}>
                <Text style={{ fontSize: 10, color: token("muted-foreground") }}>暂不支持</Text>
              </If>
            </View>
          </View>
        )}
      </Each>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingTop: 8,
          flexWrap: "wrap",
        }}
      >
        <Text style={{ fontSize: 10, color: token("muted-foreground") }}>保存到</Text>
        <Text
          style={{
            fontSize: 10,
            color: token("muted-foreground"),
            fontFamily: "SF Mono, Menlo, Consolas, monospace",
          }}
        >
          ~/Downloads/gaubee-x/ · Android: Download/gaubee-x/
        </Text>
      </View>
    </Card>
  );
}

function MediaCard(props: { meta: MediaInfo }) {
  return (
    <Card style={{ padding: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <View
          style={{
            width: 56,
            height: 56,
            alignItems: "center",
            justifyContent: "center",
            ...corners(R.card),
            ...(props.meta.source === "youtube" ? selected() : {}),
            backgroundColor:
              props.meta.source === "youtube" ? toneInk("destructive") : token("primary"),
          }}
        >
          <Text
            style={{
              fontSize: 24,
              fontWeight: "700",
              color:
                props.meta.source === "youtube"
                  ? token("primary-foreground")
                  : token("primary-foreground"),
            }}
          >
            {props.meta.source === "youtube" ? "▶" : "X"}
          </Text>
        </View>
        <View style={{ flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: token("foreground") }}>
            {props.meta.title}
          </Text>
          <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
            {`@${props.meta.author}${durationLabel(props.meta.duration_secs) ? " · " + durationLabel(props.meta.duration_secs) : ""} · 已解析 · ${props.meta.formats.length} 个档位`}
          </Text>
        </View>
      </View>
    </Card>
  );
}

export function VideoPage() {
  const meta = () => info();
  const supported = () => !meta() && !busy() && !failed();
  const rec = () => (meta() ? recommendId(meta()!.formats) : null);
  return (
    <PageColumn testID="page-x-video-download">
      <PageTitle eyebrow="X / YOUTUBE" title="粘贴链接，选择清晰度。" />
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
        <View style={{ flex: 1, minWidth: 300, flexDirection: "column", gap: 12 }}>
          <Panel>
            <Text style={{ fontSize: 10, fontWeight: "600", color: token("muted-foreground") }}>
              视频链接
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <View style={{ flex: 1, minWidth: 180 }}>
                <Input
                  testID="video-url"
                  value={url()}
                  onChange={(value: string) => url.set(value)}
                  placeholder="https://…"
                  onSubmit={() => void parseVideo()}
                  icon="link"
                />
              </View>
              <Button
                testID="video-parse"
                label={busy() ? "解析中…" : "解析"}
                icon="search"
                variant="primary"
                loading={busy()}
                onPress={() => void parseVideo()}
              />
            </View>
            <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
              {"支持 X 与 YouTube  ·  自动识别来源  ·  保存到下载文件夹"}
            </Text>
            <StatusLine message={status()} tone={failed() ? "error" : "muted"} />
            <If when={failed()}>
              <View
                style={{
                  flexDirection: "column",
                  gap: 4,
                  padding: 10,
                  ...corners(R.control),
                  backgroundColor: token("muted"),
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: token("destructive") }}>
                  {emptyPrompt() ? "请输入链接" : "链接无法识别"}
                </Text>
                <Text style={{ fontSize: 11, color: token("muted-foreground") }}>{status()}</Text>
                <If when={!emptyPrompt()}>
                  <View style={{ flexDirection: "row" }}>
                    <Button label="重试" size="sm" onPress={() => void parseVideo()} />
                  </View>
                </If>
              </View>
            </If>
            <If when={supported()}>
              <View
                style={{
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                  paddingVertical: 20,
                }}
              >
                <Icon name="download" size={22} tint={token("muted-foreground")} />
                <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
                  粘贴链接开始解析
                </Text>
                <Text
                  style={{
                    fontSize: 11.5,
                    lineHeight: 17,
                    color: token("muted-foreground"),
                    textAlign: "center",
                  }}
                >
                  解析后会显示标题、作者、时长与可用档位；需要合并音视频的 DASH 档位会明确标注。
                </Text>
              </View>
            </If>
            <If when={busy() && !meta()}>
              <View style={{ flexDirection: "column", gap: 6, paddingVertical: 10 }}>
                <Text style={{ fontSize: 11.5, color: token("muted-foreground") }}>
                  正在解析视频信息…
                </Text>
              </View>
            </If>
          </Panel>
          <If when={meta() !== null}>
            <MediaCard meta={meta()!} />
          </If>
        </View>

        <View style={{ flex: 1, minWidth: 300, flexDirection: "column", gap: 12 }}>
          <If when={saved().length > 0}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                padding: 12,
                ...panel(),
              }}
            >
              <Icon name="circle-check" size={20} tint={token("success")} />
              <View style={{ flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 13, fontWeight: "700", color: token("success") }}>
                  下载完成
                </Text>
                <Text
                  style={{
                    fontSize: 10.5,
                    color: token("muted-foreground"),
                    fontFamily: "SF Mono, Menlo, Consolas, monospace",
                  }}
                >
                  {saved()}
                </Text>
              </View>
              <Button label="再下一个" size="sm" onPress={resetState} />
            </View>
          </If>
          <If when={meta() !== null}>
            <QualityCard
              meta={meta()!}
              recommended={rec()}
              onDownload={(f) => void downloadFormat(meta()!, f)}
            />
          </If>
          <If when={meta() !== null}>
            <Card style={{ padding: 14, gap: 8 }}>
              <Text style={{ fontSize: 10, fontWeight: "600", color: token("muted-foreground") }}>
                支持范围
              </Text>
              <View style={{ flexDirection: "row", gap: 24, flexWrap: "wrap" }}>
                <View style={{ flexDirection: "column", gap: 2 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: token("foreground") }}>
                    X
                  </Text>
                  <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
                    x.com · twitter.com
                  </Text>
                </View>
                <View style={{ flexDirection: "column", gap: 2 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: token("foreground") }}>
                    YouTube
                  </Text>
                  <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
                    youtube.com · youtu.be
                  </Text>
                </View>
              </View>
              <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
                需要合并音视频的 DASH 档位会标为「需合并」；当前版本只直接保存已合并的档位。
              </Text>
            </Card>
          </If>
          <If when={!meta() && !failed() && !busy()}>
            <View style={{ alignItems: "center", paddingVertical: 28 }}>
              <Text style={{ fontSize: 12, color: token("muted-foreground") }}>
                解析后在这里选择档位
              </Text>
            </View>
          </If>
        </View>
      </View>
    </PageColumn>
  );
}
