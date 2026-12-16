import { describe, expect, test } from "vitest";

import {
  buildMonthlyIssues,
  contentHref,
  eventAnchor,
  findMonthlyIssue,
  groupEventsByMonth,
  isValidMonthKey,
  monthKeyOf,
  monthLastDate,
  monthlyCoverageLabel,
  monthlyIssueEntries,
  monthlyIssueFromGroup,
  monthlyIssueHref,
  monthlyIssueTitle,
  namespaceMonthlyHtmlIds,
  resolveMonthlyHtmlUrls,
  type MonthlyEventIdentity,
} from "./monthly-issues";

function event(stem: string, date: string, title = stem): MonthlyEventIdentity {
  return { collection: "events", stem, title, date };
}

describe("month key helpers", () => {
  test("uses the ISO calendar-date prefix, not the local timezone", () => {
    expect(monthKeyOf("2026-12-31T23:30:00-08:00")).toBe("2026-12");
    expect(monthKeyOf("2026-01-01T00:00:00.000Z")).toBe("2026-01");
    expect(monthKeyOf("not-a-date")).toBe("");
  });

  test("validates month keys and computes UTC month ends", () => {
    expect(isValidMonthKey("2026-12")).toBe(true);
    expect(isValidMonthKey("2026-1")).toBe(false);
    expect(isValidMonthKey("2026-00")).toBe(false);
    expect(isValidMonthKey("2026-13")).toBe(false);
    expect(isValidMonthKey("")).toBe(false);

    expect(monthLastDate("2024-02")).toBe("2024-02-29");
    expect(monthLastDate("2026-04")).toBe("2026-04-30");
    expect(monthLastDate("2026-12")).toBe("2026-12-31");
    expect(monthLastDate("2026-13")).toBe("");
  });

  test("builds canonical hrefs and titles", () => {
    expect(contentHref("events", "01963.x-daily-2026-12-08")).toBe(
      "/pages/article/events/01963.x-daily-2026-12-08",
    );
    expect(contentHref("articles", "a b")).toBe("/pages/article/articles/a%20b");
    expect(eventAnchor("01963.x-daily-2026-12-08")).toBe("event-01963.x-daily-2026-12-08");
    expect(monthlyIssueHref("2026-12")).toBe("/events/month/2026-12");
    expect(monthlyIssueTitle("2026-12")).toBe("2026 年 12 月");
    expect(monthlyIssueTitle("bad")).toBe("");
  });
});

describe("groupEventsByMonth", () => {
  test("groups by UTC month with stable newest-first members", () => {
    const source = [
      event("00002.b", "2026-12-15T12:00:00+08:00"),
      event("00003.c", "2026-12-01T00:00:00.000Z"),
      event("00001.a", "2026-12-15T00:00:00.000Z"),
      event("00004.d", "2026-11-30T23:59:59.000Z"),
    ];

    const groups = groupEventsByMonth(source);
    expect(groups.map((group) => group.month)).toEqual(["2026-12", "2026-11"]);
    expect(groups[0]!.events.map((entry) => entry.stem)).toEqual(["00002.b", "00001.a", "00003.c"]);
    expect(groups[0]!.firstDate).toBe("2026-12-01");
    expect(groups[0]!.lastDate).toBe("2026-12-15");

    const reversed = groupEventsByMonth([...source].reverse());
    expect(reversed[0]!.events.map((entry) => entry.stem)).toEqual([
      "00002.b",
      "00001.a",
      "00003.c",
    ]);
  });

  test("skips events without a usable calendar date", () => {
    expect(groupEventsByMonth([event("00001.a", "bad")])).toEqual([]);
    expect(groupEventsByMonth([])).toEqual([]);
  });
});

describe("buildMonthlyIssues", () => {
  const events = [
    event("00001.a", "2026-11-01T00:00:00.000Z", "A"),
    event("00002.b", "2026-11-30T00:00:00.000Z", "B"),
    event("00003.c", "2026-12-01T00:00:00.000Z", "C"),
    event("00004.d", "2026-12-15T00:00:00.000Z", "D"),
  ];
  const issues = buildMonthlyIssues(events);

  test("marks the latest month incomplete when content ends before month end", () => {
    const latest = issues[0]!;
    expect(latest.month).toBe("2026-12");
    expect(latest.href).toBe("/events/month/2026-12");
    expect(latest.title).toBe("2026 年 12 月");
    expect(latest.count).toBe(2);
    expect(latest.latest).toBe(true);
    expect(latest.complete).toBe(false);
    expect(latest.date).toBe("2026-12-15");
    expect(latest.firstDate).toBe("2026-12-01");
    expect(latest.lastDate).toBe("2026-12-15");
    expect(latest.through).toBe("2026-12-15");
    expect(latest.summary).toContain("截至 2026 年 12 月 15 日");
    expect(latest.summary).toContain("本月仍在更新");
    expect(monthlyCoverageLabel(latest)).toBe("截至 2026 年 12 月 15 日");
  });

  test("keeps historical months complete and reports their actual range", () => {
    const previous = issues[1]!;
    expect(previous.month).toBe("2026-11");
    expect(previous.latest).toBe(false);
    expect(previous.complete).toBe(true);
    expect(previous.summary).toContain("2026 年 11 月 1 日—2026 年 11 月 30 日");
    expect(previous.summary).not.toContain("本月仍在更新");
    expect(monthlyCoverageLabel(previous)).toBe("2026 年 11 月 1 日—2026 年 11 月 30 日");
  });

  test("treats a latest month that reaches month end as complete", () => {
    const [issue] = buildMonthlyIssues([event("00001.a", "2026-12-31", "A")]);
    expect(issue).toBeDefined();
    expect(issue!.latest).toBe(true);
    expect(issue!.complete).toBe(true);
    expect(issue!.summary).not.toContain("本月仍在更新");
    expect(issue!.summary).toContain("2026 年 12 月 31 日");
  });

  test("maps every event to a canonical member and anchor", () => {
    const latest = issues[0]!;
    expect(latest.members).toEqual([
      {
        id: "/pages/article/events/00004.d",
        title: "D",
        date: "2026-12-15",
        anchor: "event-00004.d",
      },
      {
        id: "/pages/article/events/00003.c",
        title: "C",
        date: "2026-12-01",
        anchor: "event-00003.c",
      },
    ]);
    const anchors = issues.flatMap((issue) => issue.members.map((member) => member.anchor));
    expect(new Set(anchors).size).toBe(anchors.length);
  });

  test("exposes lookup helpers for routes", () => {
    expect(findMonthlyIssue(issues, "2026-12")).toBe(issues[0]);
    expect(findMonthlyIssue(issues, "2026-10")).toBeUndefined();
    expect(monthlyIssueEntries(issues)).toEqual([{ month: "2026-12" }, { month: "2026-11" }]);
  });

  test("builds metadata directly from a group", () => {
    const [group] = groupEventsByMonth(events);
    const issue = monthlyIssueFromGroup(group!, { latest: true });
    expect(issue.month).toBe("2026-12");
    expect(issue.members).toHaveLength(2);
    expect(issue.complete).toBe(false);
  });
});

describe("namespaceMonthlyHtmlIds", () => {
  test("prefixes ids and same-document references inside one event", () => {
    const html =
      '<h2 id="summary">S</h2><a href="#summary">go</a><a href="#missing">no</a>' +
      '<label for="opt">o</label><input id="opt" name="opt">' +
      '<div aria-labelledby="summary opt"></div>' +
      '<div aria-describedby="summary missing"></div>';

    const out = namespaceMonthlyHtmlIds(html, "event-1");
    expect(out).toContain('id="event-1--summary"');
    expect(out).toContain('href="#event-1--summary"');
    expect(out).toContain('href="#missing"');
    expect(out).toContain('for="event-1--opt"');
    expect(out).toContain('name="opt"');
    expect(out).toContain('aria-labelledby="event-1--summary event-1--opt"');
    expect(out).toContain('aria-describedby="summary missing"');
    expect(namespaceMonthlyHtmlIds(out, "event-1")).toBe(out);
  });

  test("supports single-quoted attributes and leaves id-less fragments alone", () => {
    expect(namespaceMonthlyHtmlIds("<h2 id='x'>x</h2><a href='#x'>x</a>", "event-1")).toContain(
      "id='event-1--x'",
    );
    expect(namespaceMonthlyHtmlIds('<a href="#x">x</a>', "event-1")).toBe('<a href="#x">x</a>');
    expect(namespaceMonthlyHtmlIds("<p>no ids</p>", "event-1")).toBe("<p>no ids</p>");
  });

  test("does not rewrite id-like text inside code blocks", () => {
    const html = '<pre><code>sample id="fake" href="#fake"</code></pre><h2 id="real">R</h2>';
    const out = namespaceMonthlyHtmlIds(html, "event-1");
    expect(out).toContain('sample id="fake" href="#fake"');
    expect(out).toContain('id="event-1--real"');
    expect(out).not.toContain("event-1--fake");
  });
});

describe("resolveMonthlyHtmlUrls", () => {
  const base = "https://gaubee.com/pages/article/events/00001.sample";

  test("resolves relative href/src against the original article URL", () => {
    const html = [
      '<a href="./next">n</a>',
      '<img src="img/a.png">',
      '<a href="../up">u</a>',
      '<a href="?page=2">q</a>',
    ].join("");
    const out = resolveMonthlyHtmlUrls(html, base);

    expect(out).toContain('href="https://gaubee.com/pages/article/events/next"');
    expect(out).toContain('src="https://gaubee.com/pages/article/events/img/a.png"');
    expect(out).toContain('href="https://gaubee.com/pages/article/up"');
    expect(out).toContain('href="https://gaubee.com/pages/article/events/00001.sample?page=2"');
  });

  test("leaves absolute, root-relative, fragment and non-http URLs untouched", () => {
    const html = [
      '<a href="#frag">f</a>',
      '<a href="/root">r</a>',
      '<a href="//cdn.example/a">c</a>',
      '<a href="https://example.com/a">e</a>',
      '<a href="mailto:a@example.com">m</a>',
      '<img src="javascript:alert(1)">',
      '<img src="data:image/png;base64,abc">',
    ].join("");
    expect(resolveMonthlyHtmlUrls(html, base)).toBe(html);
  });

  test("preserves quote style and tolerates invalid base URLs", () => {
    expect(resolveMonthlyHtmlUrls("<a href='./x'>x</a>", base)).toContain(
      "href='https://gaubee.com/pages/article/events/x'",
    );
    const raw = '<a href="./x">x</a>';
    expect(resolveMonthlyHtmlUrls(raw, "not a url")).toBe(raw);
  });

  test("only rewrites real tag attributes, not code text", () => {
    const html =
      '<pre><code>sample href="./fake" src="fake.png"</code></pre><a href="./real">x</a>';
    const out = resolveMonthlyHtmlUrls(html, base);
    expect(out).toContain('sample href="./fake" src="fake.png"');
    expect(out).toContain('href="https://gaubee.com/pages/article/events/real"');
  });
});
