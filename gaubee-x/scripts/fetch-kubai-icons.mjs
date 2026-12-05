#!/usr/bin/env node
// 从 icons.kubai.design 拉取固定版本预览 SVG，并把 CSS 变量 / color-mix
// 展开成 resvg 能直接渲染的静态颜色。输出到 assets/kubai/。
//
// 这些图标是构建用的静态资产，不需要运行时联网；重新生成时执行：
//   node scripts/fetch-kubai-icons.mjs
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "assets", "kubai");

/** app id -> Kubai 图标名。 */
const ICONS = {
  "x-video-download": "download",
  "stars-search": "bookmark",
  "star-at": "hash",
  "stale-check": "archive",
  "star-browse": "grid",
  "star-timeline": "activity",
  "stars-drift": "trending-up",
  "youtube-download": "play",
  "deps-why": "git-branch",
  "deps-digest": "git-compare",
  "tech-adoption": "target",
  "x-search": "at-sign",
  "x-top-authors": "users",
  "star-x-cross": "link",
  "llm-mem-fit": "cpu",
  terminal: "terminal",
  "github-repos": "folder-open",
  "github-files": "file-text",
  "github-issues": "git-pull-request",
  settings: "settings",
  home: "home",
  search: "search",
};

const expandHex = (hex) =>
  hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
const hexToRgb = (hex) => {
  const h = expandHex(hex);
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
};
const rgbToHex = (rgb) =>
  "#" + rgb.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");

function mix(a, b, weightPercent) {
  const t = weightPercent / 100;
  return rgbToHex(a.map((n, i) => n * t + b[i] * (1 - t)));
}

function resolveSvg(raw, base) {
  const baseRgb = hexToRgb(base);
  let svg = raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\sclass="[^"]*"/g, "")
    .replace(/\saria-hidden="[^"]*"/g, "")
    .replace(/\sstyle="color:[^"]*"/g, "");

  // --ki-e 的 fallback 是 --ki-c；预览里没有单独覆盖，统一用主色。
  // --ki-w / --ki-l 是白色与亮度微调，取 fallback（#fff / 0%）。
  svg = svg
    .replaceAll("var(--ki-e,var(--ki-c,currentColor))", base)
    .replaceAll("var(--ki-c,currentColor)", base)
    .replaceAll("currentColor", base)
    .replace(/var\(--ki-[a-z],([^)]*)\)/g, "$1");

  // color-mix(in srgb, A [p%], B [q%])：缺失的百分比取另一侧的补数。
  const mixRe =
    /color-mix\(\s*in srgb\s*,\s*(#[0-9a-fA-F]{3,6})(?:\s+([0-9.]+)%)?\s*,\s*(#[0-9a-fA-F]{3,6})(?:\s+([0-9.]+)%)?\s*\)/g;
  for (let i = 0; i < 20 && mixRe.test(svg); i++) {
    mixRe.lastIndex = 0;
    svg = svg.replace(mixRe, (_, a, ap, b, bp) => {
      const pa = ap === undefined ? (bp === undefined ? 50 : 100 - Number(bp)) : Number(ap);
      return mix(hexToRgb(a), hexToRgb(b), pa);
    });
  }

  return svg;
}

function prefixIds(svg, name) {
  const ids = new Set();
  for (const m of svg.matchAll(/\sid="([^"]+)"/g)) ids.add(m[1]);
  let out = svg;
  for (const id of ids) {
    const prefixed = `k-${name}-${id}`;
    out = out
      .replaceAll(`id="${id}"`, `id="${prefixed}"`)
      .replaceAll(`url(#${id})`, `url(#${prefixed})`)
      .replaceAll(`href="#${id}"`, `href="#${prefixed}"`);
  }
  return out;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const manifest = {};
  for (const [appId, iconName] of Object.entries(ICONS)) {
    const url = `https://icons.kubai.design/icons/${iconName}/preview.svg`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    const raw = await res.text();
    const base = raw.match(/color:\s*(#[0-9a-fA-F]{6})/)?.[1] ?? "#8B5CF6";
    let svg = resolveSvg(raw, base);
    svg = prefixIds(svg, iconName);
    // 统一渲染尺寸；viewBox 保留 Kubai 原始留白。
    svg = svg.replace(/\swidth="[^"]*"/, ' width="64"').replace(/\sheight="[^"]*"/, ' height="64"');
    if (!/xmlns=/.test(svg)) {
      svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const file = `${appId}.svg`;
    await writeFile(join(OUT, file), svg.trim() + "\n");
    manifest[appId] = { icon: iconName, color: base, file };
    console.log(`${appId.padEnd(20)} ${iconName.padEnd(16)} ${base}`);
  }
  await writeFile(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
}

await main();
