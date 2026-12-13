"""
生成自托管 MiSans 网页字体子集（static/fonts/）。

用法（需 fontTools + brotli；若本机 brotli 装在非 sandbox site-packages，
用 `python3 -P` 运行以跳过 PYTHONPATH 注入）：

    python3 -P scripts/build-fonts.py [--source /path/to/MiSans VF.ttf]

设计（2026-12-08，Milestone A）：
- 不要热链官方 50+ CDN 分片，也不要提交几 MB 全量字体。
- 用全站真实用字（src/content 正文 + src 源码 UI 字符串）计算字表，
  再按「静态 Regular 字重 + unicode-range 切片」输出 woff2：
  - 第 1 片：Latin/符号/标点（首屏必载，手机端 <50KB）
  - 第 2 片：最高频 500 汉字（首屏正文几乎全覆盖）
  - 第 3 片：其余用字（按需加载）
  切片之间 unicode-range 不重叠，浏览器只下载页面真正用到的片。
- 许可要求「在软件中特别注明使用了 MiSans 字体」，页脚已有署名。

字重：仅 Regular（330）— 报纸正文用单一字重 + 字号/字距造层次，
与 fusion 参考一致；标题的粗体由 CSS `font-synthesis` 之外的
MiSans-Bold 切片按需加载（同字表，单独 Bold 片）。
"""
import argparse
import json
import os
import re
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "static", "fonts")
CSS_OUT = os.path.join(ROOT, "src", "lib", "styles", "fonts.generated.css")

# 官方字体包（MiSans_Global_ALL.zip 内的 MiSans/MiSans VF.ttf）
DEFAULT_SOURCE = "/tmp/np-fontwork/extracted/MiSans/MiSans VF.ttf"
DOWNLOAD_URL = "https://hyperos.mi.com/font-download/MiSans_Global_ALL.zip"

# 高频汉字切片边界。500 是实测甜蜜点：单篇长文平均 363 个不同汉字，
# 其中约 249 落在前 500（69%），余下 114 个由 han-extra 按需加载。
COMMON_HEAD = 500

# 基础字符：ASCII、Latin-1 补充、通用标点、CJK 标点/全角、常用符号
BASE_RANGES = [
    (0x0020, 0x007E),
    (0x00A0, 0x00FF),
    (0x2000, 0x206F),
    (0x2190, 0x21FF),
    (0x3000, 0x303F),
    (0xFF00, 0xFFEF),
]
BASE_EXTRA = "※℃€₩№™©®°±×÷…—–‘’“”·•‰′″‹›≈≠≤≥①②③④⑤⑥⑦⑧⑨⑩、。，；：？！「」『』（）《》〈〉"


def collect_used_chars(root: str) -> dict:
    """扫描 content 与源码，返回 {char: count}。"""
    chars: dict[str, int] = {}

    def add(text: str) -> None:
        for ch in text:
            if ch in "\n\r\t":
                continue
            chars[ch] = chars.get(ch, 0) + 1

    content_root = os.path.join(root, "src", "content")
    for collection in ("articles", "events"):
        directory = os.path.join(content_root, collection)
        if not os.path.isdir(directory):
            continue
        for filename in os.listdir(directory):
            if not filename.endswith(".md"):
                continue
            with open(os.path.join(directory, filename), encoding="utf-8", errors="replace") as fh:
                add(fh.read())

    src_root = os.path.join(root, "src")
    for dirpath, dirnames, filenames in os.walk(src_root):
        if "content" in dirpath.split(os.sep):
            continue
        for filename in filenames:
            if not filename.endswith((".svelte", ".ts", ".md", ".svx", ".html", ".css")):
                continue
            path = os.path.join(dirpath, filename)
            try:
                with open(path, encoding="utf-8", errors="replace") as fh:
                    add(fh.read())
            except OSError:
                continue
    return chars


def collect_bold_chars(root: str) -> set[str]:
    """粗体只用在标题/栏目/标签上：只统计 frontmatter title 与 Markdown 标题行的汉字。

    Bold 切片的额外字量比 Regular 少一个量级（258 vs 2315，实测），
    因为粗体只出现在标题层，正文永远走 Regular。
    """
    chars: set[str] = set()
    content_root = os.path.join(root, "src", "content")
    for collection in ("articles", "events"):
        directory = os.path.join(content_root, collection)
        if not os.path.isdir(directory):
            continue
        for filename in os.listdir(directory):
            if not filename.endswith(".md"):
                continue
            with open(os.path.join(directory, filename), encoding="utf-8", errors="replace") as fh:
                text = fh.read()
            frontmatter = re.match(r"^---\r?\n([\s\S]*?)\r?\n---", text)
            if frontmatter:
                match = re.search(r"\ntitle:\s*(.+)", frontmatter.group(1))
                if match:
                    chars.update(ch for ch in match.group(1) if "\u3400" <= ch <= "\u9fff")
            for line in text.splitlines():
                if line.startswith("#"):
                    chars.update(ch for ch in line if "\u3400" <= ch <= "\u9fff")
    return chars


def cjk_sort_key(chars: dict) -> list[str]:
    """汉字按使用频次降序（同频按码位，保证构建可复现）。"""
    cjk = [(ch, n) for ch, n in chars.items() if "\u3400" <= ch <= "\u9fff"]
    cjk.sort(key=lambda item: (-item[1], ord(item[0])))
    return [ch for ch, _ in cjk]


def unicode_ranges(chars) -> str:
    codepoints = sorted({ord(ch) for ch in chars if ord(ch) >= 0x20})
    out: list[str] = []
    start = prev = None
    for cp in codepoints:
        if start is None:
            start = prev = cp
        elif cp == prev + 1:
            prev = cp
        else:
            out.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
            start = prev = cp
    if start is not None:
        out.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
    return ",".join(out)


def run_subset(source: str, chars, output: str) -> int:
    from fontTools.subset import main as subset_main

    sys.argv = [
        "fonttools",
        source,
        f"--unicodes={unicode_ranges(chars)}",
        "--flavor=woff2",
        f"--output-file={output}",
        # kern/liga/calt 让中英混排与 ASCII 连字正常（实测体积影响 <1KB）
        "--layout-features=kern,liga,clig,calt",
        "--no-hinting",
        "--drop-tables+=DSIG,vhea,vmtx,hdmx,VDMX,LTSH",
    ]
    subset_main()
    return os.path.getsize(output)


def cmap_ranges(font_path: str) -> str:
    """从真实输出的子集读 cmap，生成精确 unicode-range。

    必须用「实际写进字体的字符」而不是「请求的字符」：请求里可能包含
    字体本身没有的码位（被 pyftsubset 丢弃），写进 @font-face 会让浏览器
    误以为该片覆盖了这些字，从而跳过后面的兜底片。
    """
    from fontTools.ttLib import TTFont

    font = TTFont(font_path, lazy=True)
    codepoints = {cp for cp in font.getBestCmap() if cp >= 0x20}
    font.close()
    return unicode_ranges({chr(cp) for cp in codepoints})


def emit_font_css(slices: list[dict], output: str) -> None:
    """生成 fonts.css（@font-face 声明）。

    分片之间字符集互斥，unicode-range 由各自 cmap 精确导出——
    若两片声明同一范围，浏览器只会用最后一片，前面的片永远不会被下载。
    """
    families: dict[str, list[dict]] = {"regular": [], "bold": []}
    for slice_info in slices:
        families[slice_info["weight"]].append(slice_info)

    lines = [
        "/* 由 scripts/build-fonts.py 生成，勿手改。",
        " * 自托管 MiSans 子集（许可要求注明「使用了 MiSans 字体」，页脚已署名）。",
        " * unicode-range 来自各片实际 cmap，分片字符集互斥。",
        " */",
        "",
    ]
    for weight, items in families.items():
        for item in items:
            weight_range = "400 500" if weight == "regular" else "600 700"
            lines.extend(
                [
                    "@font-face {",
                    '  font-family: "MiSans Read";',
                    "  font-style: normal;",
                    f"  font-weight: {weight_range};",
                    "  font-display: swap;",
                    f'  src: url("/fonts/{item["file"]}") format("woff2");',
                    f"  unicode-range: {item['unicodeRange']};",
                    "}",
                    "",
                ]
            )
    with open(output, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))


def instantiate_weight(source: str, wght: int, output: str) -> None:
    from fontTools.ttLib import TTFont
    from fontTools.varLib.instancer import instantiateVariableFont

    font = TTFont(source)
    instance = instantiateVariableFont(font, {"wght": wght})
    for table in ("fvar", "gvar", "STAT", "HVAR", "MVAR", "avar", "cvar"):
        if table in instance:
            del instance[table]
    instance.save(output)


def main() -> int:
    parser = argparse.ArgumentParser(description="Build self-hosted MiSans woff2 subsets")
    parser.add_argument("--source", default=DEFAULT_SOURCE, help="MiSans VF ttf path")
    parser.add_argument("--keep-work", action="store_true", help="keep intermediate static ttfs")
    args = parser.parse_args()

    if not os.path.isfile(args.source):
        print(
            f"缺少 M；MiSans 可变字体：{args.source}\n"
            f"下载官方字体包 {DOWNLOAD_URL}，解压 MiSans/MiSans VF.ttf 后重试。",
            file=sys.stderr,
        )
        return 2

    os.makedirs(OUT_DIR, exist_ok=True)
    chars = collect_used_chars(ROOT)
    bold_chars = collect_bold_chars(ROOT)
    cjk = cjk_sort_key(chars)
    print(f"[fonts] 全站用字 {len(chars)}，其中汉字 {len(cjk)}；标题层粗体用字 {len(bold_chars)}")

    base = {chr(cp) for a, b in BASE_RANGES for cp in range(a, b + 1)} | set(BASE_EXTRA)
    # 切片边界：首片 latin，第二片高频 500 汉字，第三片其余。
    # 粗体额外只收标题层用到的字（Bold 永远不用于正文，切片比 Regular 小得多）。
    head = cjk[:COMMON_HEAD]
    tail = cjk[COMMON_HEAD:]

    slices = {
        "latin": base | set(chars) - set(cjk),
        "han-common": set(head),
        "han-extra": set(tail),
    }
    bold_slices = {
        "latin": set(slices["latin"]),
        "han-common": set(head),
        "han-extra": set(tail) & bold_chars,
    }

    work_dir = tempfile.mkdtemp(prefix="misans-work-")
    weights = {"regular": 330, "bold": 630}
    manifest = {
        "source": DOWNLOAD_URL,
        "license": "MiSans 字体由小米科技有限责任公司提供（全球免费商用）。许可要求「在软件中特别注明使用了 MiSans 字体」，本站页脚已署名。",
        "slices": [],
    }

    for weight_name, wght in weights.items():
        static_path = os.path.join(work_dir, f"MiSans-{weight_name}.ttf")
        instantiate_weight(args.source, wght, static_path)
        current = slices if weight_name == "regular" else bold_slices
        for slice_name, slice_chars in current.items():
            if not slice_chars:
                continue
            filename = f"misans-{weight_name}.{slice_name}.woff2"
            output = os.path.join(OUT_DIR, filename)
            size = run_subset(static_path, slice_chars, output)
            manifest["slices"].append(
                {
                    "file": filename,
                    "weight": weight_name,
                    "chars": len(slice_chars),
                    "bytes": size,
                    # 用输出文件的真实 cmap：请求里字体不存在的码位会被丢弃，
                    # 写进 unicode-range 会让浏览器误判覆盖率。
                    "unicodeRange": cmap_ranges(output),
                }
            )
            print(f"[fonts] {filename}: {size / 1024:.1f} KiB（{len(slice_chars)} 字）")
        if not args.keep_work:
            os.unlink(static_path)

    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    emit_font_css(manifest["slices"], CSS_OUT)
    print(f"[fonts] {os.path.relpath(CSS_OUT, ROOT)} 已生成（{len(manifest['slices'])} 个 @font-face）")

    total = sum(s["bytes"] for s in manifest["slices"])
    head_bytes = sum(s["bytes"] for s in manifest["slices"] if s["weight"] == "regular" and s["file"].endswith(("latin.woff2", "han-common.woff2")))
    print(f"[fonts] 全部切片合计 {total / 1024:.1f} KiB；Regular 首屏（latin+han-common）{head_bytes / 1024:.1f} KiB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
