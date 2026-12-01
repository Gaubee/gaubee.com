# x-video-download — X 视频下载

## 是什么

粘贴一个 X（Twitter）帖子链接，解析其中的视频与清晰度档位，直接在浏览器里下载 MP4。
解析走 FxTwitter 的公开 JSON API（CORS 开放），视频文件从 `video.twimg.com` 拉取。

## 解决什么

X 的视频没有直接下载按钮，第三方下载站又经常塞广告/重定向。这个迷你应用只做三件事：

1. 从 `x.com/.../status/<id>` 或纯数字 ID 提取帖子
2. 列出视频的所有 MP4 档位（分辨率 / 码率）
3. 点一下下载对应文件，不经过任何第三方下载站

不做登录、不代存文件、不绕过私密内容；只能解析公开帖子。

## 怎么跑

打开站点：`/app/tools/x-video-download`（也可从「全部应用」里的「X 视频下载」进入）。

粘贴示例：

```text
https://x.com/prasenx/status/2127035541594296533
```

## 真实示例输出（2026-12-01）

```text
$ curl -s https://api.fxtwitter.com/status/2127035541594296533
$ # 视频档位（文件名来自媒体 URL，字节数来自 HEAD Content-Length）：
480x270   256 kbps    1.1 MB
640x360   832 kbps    4.2 MB
1280x720  2176 kbps   12.2 MB
1920x1080 10368 kbps  63.6 MB
```

浏览器里对应显示 4 个 MP4 档位，点「下载」即保存为 `prasenx-<id>-<resolution>.mp4`。

## 热链保护（实测）

`video.twimg.com` 会检查 `Referer`：只有 `x.com` / `twitter.com` 来源放行，
其它来源（包括本站 `gaubee.com`、`localhost`）一律 403。因此下载请求必须带
`referrerPolicy: "no-referrer"`，让浏览器完全省略 `Referer`：

```ts
const res = await fetch(fmt.url, { referrerPolicy: "no-referrer", credentials: "omit" });
```

CDN 对无 Referer 的请求返回 200，且 CORS 允许本站来源（`access-control-allow-origin`
回显请求 Origin）。若浏览器环境仍拿不到文件，界面会给一个 `rel="noreferrer"`
的新标签页直链兜底。

