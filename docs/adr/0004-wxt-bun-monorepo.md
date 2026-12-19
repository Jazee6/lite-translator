# WXT + bun workspaces monorepo，v1 只做 Chromium，浏览器专有能力集中在适配层

扩展构建基于 WXT（Vite、文件式入口、内置 Shadow DOM UI 和商店提交），配合 bun workspaces 和 catalog 拆成四个包：`apps/extension`（入口与浏览器胶水代码）、`packages/core`（纯逻辑，没有浏览器依赖）、`packages/engines`（只依赖 fetch 和 Web 标准）、`packages/ui`（shadcn 组件）。依赖只能单向流动。这样拆分是为了让占位编码、流式协议、分批、规则这些最容易出错的逻辑能在 Node 里直接测试，也为将来的字幕翻译、PDF 阅读器等复用留出边界。

v1 只发布 Chromium 版本，但 Chromium 专有能力（内置引擎、Offscreen、Side Panel、`storage.setAccessLevel`）都集中在 `apps/extension/src/platform`，日后补 Firefox 时只需改这一层。

## Considered Options

- **单个 WXT 项目，靠目录划分模块**：结构更简单，但边界只靠约定维持。

## Consequences

- WXT 仍处于 1.0 之前（0.21.x），升级时需要阅读 changelog。
- 使用 bun 作为包管理器，用 `bun fmt` 格式化，因此 package.json 中不能定义名为 `fmt` 的 script。
