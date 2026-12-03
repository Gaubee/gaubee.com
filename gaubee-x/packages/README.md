# 小程序包（nshpkg）

这里每个目录是一个可独立签名、分发的 TSX 应用。宿主 `gaubee-x` 负责账号、原生能力和
包管理；包只装界面与纯前端逻辑。

- `llm-mem-fit/`：第一个试点包，`com.gaubee.x.llm-mem-fit`。
- 构建/验签：`../scripts/nshpkg-publish.sh packages/llm-mem-fit`。
- 包内 `theme.json` 复制自主应用主题，保证视觉一致；后续抽成共享主题。
- Rust 业务逻辑通过宿主的 `#[native_module]` 暴露，包内用 TSX 调用。
