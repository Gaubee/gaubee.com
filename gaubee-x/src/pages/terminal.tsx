// 终端：应用命令面板（不是系统 shell，不启动本地进程）。
// 命令解析与网络执行都在 Rust TerminalApi；这里维护日志/输入/历史与共享仓库槽。
import { signal, Text, token, View } from "nsh";

import { api } from "../api";
import type { TerminalJob } from "../api/types";
import { StatusLine } from "../components/common";
import { selectedRepo } from "../state/app";
import { session } from "../state/session";
import { Button, Card, Input, corners, R, panel } from "../ui/solid-glass";

export const terminalLog = signal("");
export const terminalInput = signal("");
export const terminalStatus = signal("就绪。输入 help 查看命令。");
export const terminalBusy = signal(false);
const history = signal<string[]>([]);
const historyCursor = signal<number | null>(null);

function appendLog(block: string): void {
  if (!block) return;
  const current = terminalLog();
  const next = current ? `${current}\n${block}` : block;
  // 与 Rust LOG_LIMIT 对齐：最多保留 60000 字符。
  const chars = Array.from(next);
  terminalLog.set(chars.length > 60000 ? chars.slice(chars.length - 60000).join("") : next);
}

function historyPrev(): void {
  const list = history();
  if (list.length === 0) return;
  const idx = historyCursor() === null ? list.length - 1 : Math.max(0, historyCursor()! - 1);
  historyCursor.set(idx);
  terminalInput.set(list[idx] ?? "");
}

function historyNext(): void {
  const list = history();
  const idx = historyCursor();
  if (idx === null) return;
  if (idx + 1 < list.length) {
    historyCursor.set(idx + 1);
    terminalInput.set(list[idx + 1] ?? "");
  } else {
    historyCursor.set(null);
    terminalInput.set("");
  }
}

export async function runTerminal(): Promise<void> {
  if (terminalBusy()) return;
  const command = terminalInput().trim();
  if (!command) return;
  terminalInput.set("");
  // 记录历史（相邻重复只留一条，最多 50 条）。
  const list = history();
  if (list[list.length - 1] !== command) {
    const next = [...list, command];
    history.set(next.length > 50 ? next.slice(next.length - 50) : next);
  }
  historyCursor.set(null);

  const lowerName = command.split(/\s+/)[0]?.toLowerCase() ?? "";
  if (lowerName === "use") {
    const target = command.trim().slice(3).trim().split("/");
    if (target.length === 2 && target[0] && target[1]) {
      selectedRepo.set(`${target[0]}/${target[1]}`);
    }
  }
  const step = api.terminal.step(command, selectedRepo());
  if (step.clear) {
    terminalLog.set("");
  } else {
    appendLog(step.log);
  }
  terminalStatus.set(step.status);
  if (step.kind !== "network" || !step.job) return;
  const job: TerminalJob = step.job;
  if (!selectedRepo()) {
    appendLog("未选择仓库：先运行 use <owner/repo>。");
    terminalStatus.set("未选择仓库");
    return;
  }
  if (!session().has_github_token && !session().has_session) {
    appendLog("未登录：先回首页完成 GitHub 登录，再运行网络命令。");
    terminalStatus.set("未登录");
    return;
  }
  terminalBusy.set(true);
  terminalStatus.set(`执行中：${job.label}`);
  try {
    const result = await api.terminal.exec(JSON.stringify(job));
    appendLog(result.log);
    terminalStatus.set(result.status);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    appendLog(`${job.label} 失败：${message}`);
    terminalStatus.set(`${job.label} 失败`);
  } finally {
    terminalBusy.set(false);
  }
}

export function TerminalPage() {
  return (
    <View
      style={{
        flexDirection: "column",
        gap: 12,
        width: "100%",
        maxWidth: 1040,
        alignSelf: "center",
      }}
    >
      <Text style={{ fontSize: 18, fontWeight: "700", color: token("foreground") }}>终端</Text>
      <Card style={{ padding: 14, gap: 10 }}>
        <Text style={{ fontSize: 12, color: token("muted-foreground") }}>
          应用命令面板（不是系统 shell，不启动本地进程）。
        </Text>
        <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
          {selectedRepo()
            ? `共享仓库：${selectedRepo()}（与 GitHub 应用同步）`
            : "共享仓库：未选择（用 use <owner/repo> 或到「GitHub 仓库」选择）"}
        </Text>
        <Input
          testID="terminal-input"
          value={terminalInput()}
          onChange={(value: string) => terminalInput.set(value)}
          onSubmit={() => void runTerminal()}
          onKeyPress={(event: { key: string }) => {
            if (event.key === "ArrowUp") historyPrev();
            else if (event.key === "ArrowDown") historyNext();
          }}
          placeholder="输入命令，如 help / ls / cat README.md"
        />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Button
            testID="terminal-run"
            label={terminalBusy() ? "运行中…" : "运行"}
            variant="primary"
            loading={terminalBusy()}
            onPress={() => void runTerminal()}
          />
          <Button
            label="清空"
            size="sm"
            onPress={() => {
              terminalInput.set("");
              terminalStatus.set("就绪。输入 help 查看命令。");
              terminalLog.set("");
            }}
          />
        </View>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
            {terminalStatus()}
          </Text>
          <If when={terminalBusy()}>
            <Text style={{ fontSize: 10.5, fontWeight: "600", color: token("foreground") }}>
              执行中…
            </Text>
          </If>
        </View>
        <View
          testID="terminal-output"
          style={{
            height: 360,
            padding: 12,
            ...corners(R.control),
            backgroundColor: token("muted"),
            overflow: "hidden",
          }}
        >
          <Text style={{ fontSize: 11, lineHeight: 16, color: token("foreground") }}>
            {terminalLog() || "输出会显示在这里。"}
          </Text>
        </View>
      </Card>
    </View>
  );
}
