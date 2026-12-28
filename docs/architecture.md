# Lite Translator（氢翻译）架构文档

> 状态：v0.1 设计基线 · 最后更新 2026-12-28
> 术语以仓库根目录 [GLOSSARY.md](../GLOSSARY.md) 为准；关键取舍见 [docs/adr/](./adr/)。

## 1. 产品定位

Lite Translator 是一款开源（Apache-2.0）的浏览器沉浸式翻译扩展，上架 Chrome Web Store 与 Edge Add-ons。

- **BYOK、无后端**：用户自备密钥，扩展直连各引擎；项目方不运营任何服务端。
- **零遥测**：不收集使用数据，也不上报错误。页面内容只发往用户所选的引擎。
- **v1 仅支持 Chromium**（Chrome / Edge），但浏览器专有能力都封装在适配层里，日后可以补 Firefox。
- **扩展界面语言**：简体中文 + English，跟随浏览器 UI 语言。

### 1.1 版本路线

| 版本     | 范围                                                                                        |
| -------- | ------------------------------------------------------------------------------------------- |
| **v0.1** | 网页翻译、划词翻译、快捷翻译（侧边栏）、Popup、设置页、自动翻译规则、翻译历史、全部四类引擎 |
| v0.2     | 输入框翻译、悬停翻译                                                                        |
| v0.3     | 字幕翻译（先做 YouTube）                                                                    |
| v0.4     | PDF 翻译（自带阅读器）                                                                      |
| 之后     | Firefox 构建                                                                                |

### 1.2 明确不做（v0.1）

- **站点规则**：不按网站定制段落识别，只用通用启发式（见 §5.1）。
- **AI 服务商预设**：只提供三种协议类型，接口地址和模型都由用户填写（见 §6.4）。
- DeepL 与国内机翻厂商。
- 用户自定义 CSS。
- 任何遥测或云端同步服务（跨设备同步只依赖浏览器自带的 `storage.sync`）。

## 2. 决策总表

| 领域         | 决策                                                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 显示模式     | 默认双语对照，可一键切换为仅译文；双语对照提供若干译文样式预设                                                                                                       |
| 默认引擎     | Microsoft 免费机翻；回退顺序默认为 Microsoft 免费 → Google 免费                                                                                                      |
| 失败回退     | 只在免费机翻之间自动回退；官方机翻与 AI 引擎失败时不回退，只显示段落级错误并提供重试（[ADR-0003](./adr/0003-streaming-tag-protocol-and-free-only-fallback.md)）      |
| 引擎执行     | 内容脚本只负责识别与渲染；所有引擎调用由 Service Worker 调度；内置引擎在 Offscreen 文档中运行（[ADR-0001](./adr/0001-engine-execution-architecture.md)）             |
| 流式         | 所有场景都流式写回。AI 批量请求使用编号段落标签协议（[ADR-0003](./adr/0003-streaming-tag-protocol-and-free-only-fallback.md)）                                       |
| 行内格式     | 用占位标签保留链接、强调、行内代码；占位不匹配时降级为纯文本                                                                                                         |
| 段落识别     | 通用启发式 + 视口懒翻译 + 动态内容监听；不做站点规则                                                                                                                 |
| 语言识别     | `chrome.i18n.detectLanguage`（CLD，无新依赖）                                                                                                                        |
| 自动翻译规则 | 站点级（总是/从不）+ 源语言级（总是）                                                                                                                                |
| AI 增强      | 批量请求、页面上下文、术语表、自定义提示词（只对 AI 引擎生效）                                                                                                       |
| 存储         | 设置、密钥、自动翻译规则走 `storage.sync`；术语表、自定义提示词存本机并支持 JSON 导入导出；译文缓存与翻译历史放 IndexedDB（[ADR-0002](./adr/0002-sync-api-keys.md)） |
| 划词触发     | 选中后浮现小按钮，点击才翻译；设置中可改为「选中即翻译」或「修饰键 + 选中」                                                                                          |
| 界面入口     | Popup（翻译此页、引擎/显示模式切换、站点规则、快捷翻译、打开侧边栏）+ Side Panel（快捷翻译、多引擎对比、翻译历史）+ Options 整页设置                                 |
| 工程         | WXT + bun workspaces monorepo，分四个包（[ADR-0004](./adr/0004-wxt-bun-monorepo.md)）                                                                                |
| 发布         | 手动推送 `v*` tag → GitHub Actions 构建 → `wxt submit` 提交 Chrome Web Store 与 Edge Add-ons                                                                         |

## 3. 运行时架构

```mermaid
flowchart LR
  subgraph Page["网页标签页"]
    CS["内容脚本<br/>段落识别 · 渲染 · 划词 UI"]
  end
  subgraph Ext["扩展上下文"]
    SW["Service Worker<br/>调度器 · 缓存 · 密钥 · 回退"]
    OFF["Offscreen 文档<br/>内置引擎宿主"]
    POP["Popup"]
    SP["Side Panel<br/>快捷翻译 · 历史"]
    OPT["Options 设置页"]
  end
  subgraph Net["外部"]
    MT["机翻端点<br/>Microsoft / Google / Azure / Google Cloud"]
    AI["AI 服务商<br/>OpenAI 兼容 / Anthropic / Gemini"]
  end
  CS -- "Port: 翻译流" --> SW
  POP -- "消息" --> SW
  SP -- "Port: 翻译流" --> SW
  OPT -- "消息" --> SW
  SW -- "消息" --> OFF
  SW --> MT
  SW --> AI
  OFF -. "Translator API" .-> OFF
```

### 3.1 各上下文职责

| 上下文             | 职责                                                                                                                                       | 不做的事                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| **内容脚本**       | 识别段落、判断源语言、视口调度、编码与还原行内格式、渲染译文、划词按钮与浮层（Shadow DOM）、监听动态内容、维护段落状态                     | 不接触密钥，不直接请求任何引擎       |
| **Service Worker** | 按场景组装翻译批次、查询与写入缓存、请求去重、按引擎排队与限流、回退、调用机翻与 AI 引擎、代理内置引擎、评估自动翻译规则、处理快捷键与菜单 | 不持有长期内存状态（随时可能被回收） |
| **Offscreen 文档** | 承载 `Translator` 实例，执行内置引擎翻译                                                                                                   | 不负责下载语言包（下载需要用户手势） |
| **Popup**          | 翻译此页 / 还原、切换当前引擎与显示模式、修改当前站点的自动翻译规则、快捷翻译、打开侧边栏、内置引擎语言包下载入口                          | 不显示翻译历史                       |
| **Side Panel**     | 快捷翻译（大输入框 + 多引擎结果对比，流式显示）、翻译历史                                                                                  | —                                    |
| **Options**        | 引擎与服务商配置、术语表、自定义提示词、自动翻译规则、译文样式（带预览）、快捷键、导入导出、缓存管理                                       | —                                    |

### 3.2 Service Worker 生命周期约束

MV3 的 Service Worker 空闲约 30 秒后可能被回收。设计上据此约定：

- **段落状态以内容脚本为准**。每个段落的状态（待翻译、翻译中、完成、失败）由内容脚本维护。SW 只是无状态的执行者。
- **翻译流走 `chrome.runtime.Port`**。Port 断开（SW 被回收、扩展更新）时，内容脚本把仍处于「翻译中」的段落重新入队。
- **缓存与历史持久化在 IndexedDB**，SW 重启后不会丢失。
- **设置读取**：SW 每次启动时从 `storage` 读取，并通过 `storage.onChanged` 保持最新，不依赖全局变量常驻。

## 4. 仓库结构（bun workspaces）

```text
lite-translator/
├── apps/
│   └── extension/            # WXT 项目：入口与浏览器胶水代码
│       ├── entrypoints/
│       │   ├── background.ts         # Service Worker 入口（调用 src/background）
│       │   ├── content/              # 内容脚本：网页翻译 + 划词翻译（Shadow DOM UI）
│       │   ├── offscreen/            # 内置引擎宿主（unlisted page）
│       │   ├── popup/
│       │   ├── sidepanel/            # 快捷翻译 + 翻译历史
│       │   └── options/              # 全页设置（open_in_tab）
│       ├── src/
│       │   ├── background/           # 调度器、引擎工厂、缓存、历史、免费机翻健康状态（仅 SW）
│       │   ├── content/              # 段落识别、渲染、页面翻译状态机、划词浮层
│       │   ├── platform/             # 浏览器适配层（Translator API、Offscreen、storage 访问级别）
│       │   ├── ui/                   # 扩展页面共用的 React 组件与 hooks
│       │   ├── engine-catalog.ts     # 引擎清单与回退链（无引擎实现，可被任何上下文引用）
│       │   ├── messaging.ts          # 请求/响应协议（@webext-core/messaging）
│       │   ├── stream-protocol.ts    # Port 流消息（Valibot 校验）
│       │   ├── stream-client.ts      # 内容脚本/侧边栏使用的流客户端
│       │   ├── settings.ts           # WXT storage 定义
│       │   └── db.ts                 # Dexie：译文缓存、翻译历史
│       ├── e2e/                      # Playwright：mock AI 端点 + fixture 页面
│       ├── scripts/check-i18n.ts     # 校验 t('key') 与各语言 messages.json 一致
│       ├── public/_locales/          # zh_CN、en 文案
│       └── wxt.config.ts
├── packages/
│   ├── core/                 # 纯逻辑，无浏览器依赖，可在 bun test 中直接测试
│   │   ├── paragraph/            # 行内格式编码/还原
│   │   ├── protocol/             # 编号标签协议：序列化与增量解析器
│   │   ├── batching/             # 分批策略（字符数/条数/引擎能力）
│   │   ├── prompt/               # AI 提示词组装（上下文、术语表、自定义提示词）
│   │   ├── rules/                # 自动翻译规则求值
│   │   ├── lang/                 # 语言代码归一化
│   │   └── types/                # Engine 接口、请求/结果类型
│   ├── engines/              # 各引擎实现，依赖 core；只用 fetch 与 Web 标准 API
│   │   ├── builtin.ts            # 内置引擎（Translator 工厂由调用方注入）
│   │   ├── microsoft-free.ts / google-free.ts / azure.ts / google-cloud.ts
│   │   └── ai/                   # openai-compatible / anthropic / gemini（Vercel AI SDK）
│   └── ui/                   # shadcn/ui 组件（base-rhea / Base UI）、Tailwind v4 主题
├── docs/
├── GLOSSARY.md
└── package.json              # workspaces + catalog
```

**依赖方向**（单向，禁止反向依赖）：

```text
apps/extension ──► packages/engines ──► packages/core
       │                                    ▲
       └──────► packages/ui ────────────────┘（仅类型）
```

- `core` 不允许引用 `chrome.*`、DOM 或任何引擎 SDK。段落相关逻辑用最小接口抽象 DOM；DOM 测试环境（库）待确认后再引入。
- `engines` 不允许引用 `chrome.*`。凡是需要浏览器能力的地方（如内置引擎所依赖的全局 `Translator`），都通过参数注入。
- 浏览器专有能力集中在 `apps/extension/src/platform`。将来补 Firefox 时只改这一层，并在构建时用 `import.meta.env.BROWSER` 区分。
- 依赖版本统一放在根 `package.json` 的 `catalog` 中。
- **引擎实现只进 SW 包**：`engine-catalog.ts` 只描述「有哪些引擎、回退链是什么」，可被 Popup、侧边栏、设置页引用；`src/background/engine-factory.ts` 才实例化引擎。`core` 与 `engines` 声明 `sideEffects: false`，扩展页面因此不会打包 AI SDK。设置页的「测试连接」也通过 `testProvider` 消息交给 SW 执行。

## 5. 网页翻译管线

```mermaid
sequenceDiagram
  participant CS as 内容脚本
  participant SW as Service Worker
  participant E as 引擎
  CS->>CS: 识别段落 → 语言判定 → 过滤
  CS->>CS: IntersectionObserver：进入视口（含预取边距）
  CS->>SW: Port 发送 batch{paragraphs, engine, targetLang, pageContext}
  SW->>SW: 查缓存，命中则立即回推
  SW->>E: 未命中部分按引擎能力分批
  E-->>SW: 逐段产出（AsyncIterable）
  SW-->>CS: 逐段回推 {id, text | error}
  SW->>SW: 写缓存
  CS->>CS: 还原行内格式 → 渲染
```

### 5.1 段落识别（通用启发式）

不做站点规则，所有页面使用同一套启发式规则：

1. **遍历范围**：从 `document.body` 开始用 TreeWalker 遍历。跳过 `script/style/noscript/code/pre/kbd/samp/textarea/input/select/svg/math`、`[contenteditable]`、`[translate="no"]`、`.notranslate`，以及扩展自身插入的节点。
2. **段落判定**：一个元素满足以下条件即视为段落：它直接包含非空文本，而且它的子元素都是行内元素（a、b、strong、em、i、span、code、sup、sub、small、mark、abbr 等）。块级元素嵌套块级元素时继续向下递归。混合内容（块级子元素之间夹着裸文本）会把裸文本归并为匿名段落。连续两个 `<br>` 也是段落边界，两侧的文本各成一个匿名段落。
3. **过滤**：跳过纯数字、纯符号、URL，以及长度低于阈值（默认 2 个字符）的文本。未渲染的元素（`display:none`、收起的 `<details>`）先交给 IntersectionObserver 监听，显示出来后再扫描；仅供屏幕阅读器的文本不翻译；在 shadow root 里自行绘制且没有 `<slot>` 的组件（如 GitHub 的 `<relative-time>`）原样保留。
4. **语言判定**：页面级先读 `<html lang>`，再用 `chrome.i18n.detectLanguage` 抽样检测；段落级对文本足够长（≥ 20 字符）的段落单独检测。已是目标语言的段落直接跳过。请求携带的源语言以段落级结果为准，测不出时才用页面级；页面语言与目标语言相同时不携带，否则机翻会把「中文 → 中文」的外语段落原样返回。同一批段落的源语言相同。页面本身就是目标语言时，测不准的段落只要最可能的结果也是目标语言就跳过，避免「中译中」。
5. **视口懒翻译**：用 IntersectionObserver 监听段落，在视口上下各预取约 1 屏的距离。只有可见段落才入队。
6. **动态内容**：用 MutationObserver 监听新增节点与文字变化（SPA 路由切换、无限滚动、晚到的数据）。新增内容攒 300 ms 后重新执行步骤 1–5，位于代码块、`[translate="no"]` 等被跳过元素内部的除外。已识别的段落被页面改动时，等它 1 秒内不再变化再重新翻译；同一段落最多自动重译 5 次，之后只显示原文，避免计时器类文字无限计费。扩展自身的写入用 `takeRecords()` 排除。
7. **优先级**：离视口中心越近的段落越先发送。

### 5.2 行内格式编码

一个段落会被编码成「文本 + 占位标签」的形式，再送往引擎：

```text
原 DOM：  Read <a href="/doc">the <b>docs</b></a> and run <code>bun i</code>.
编码后：  Read <a1>the <b2>docs</b2></a1> and run <c3/>.
```

- **成对占位** `<tagN>…</tagN>` 用于需要翻译内部文本的行内元素（链接、强调）。标签名取原元素的首字母，编号在段落内唯一。
- **自闭合占位** `<cN/>` 用于整体保留、不翻译的行内元素（行内代码、图标、公式、`[translate="no"]`）。还原时直接放回原节点的克隆。
- **还原**：按编号把译文中的占位换回原元素的浅克隆（保留属性），并填入对应的译文片段。自定义元素改用带同样属性的 `<span>`，否则组件的新实例会用自己的空数据覆盖译文（如 YouTube 的 `<yt-formatted-string>`）。
- **校验与降级**：如果译文中的占位集合与原文不一致（丢失、多出、嵌套被打乱），该段落降级为纯文本渲染（去掉所有占位，自闭合占位就地放回原节点）。降级只影响这一个段落。
- **按引擎处理**：
  - 支持 HTML 的引擎（Azure、Google Cloud）以 HTML 模式发送，占位标签按未知标签原样保留。
  - 不支持 HTML 的引擎（Microsoft 免费、Google 免费）以纯文本发送同一编码。
  - AI 引擎：占位标签嵌套在协议的 `<p>` 标签内（§6.3），提示词要求模型原样保留。

### 5.3 渲染

- **双语对照**：把 `<lt-translation>` 自定义元素**插入到段落宿主元素内部的末尾**（宿主为块级时译文另起一行）；由相邻行内节点组成的匿名段落没有宿主，译文插在这组节点之后。放在宿主内部可以继承宿主的字体、对齐与列表缩进，也避免破坏 `ul > li`、`table` 等对子元素有约束的结构。元素直接放在页面 DOM 中而**不放进 Shadow DOM**，以便继承页面的字体与排版。译文样式通过一份注入的全局样式表实现，选择器统一加 `lt-` 前缀，并用 `data-lt-style` 属性切换预设。
- **放不下的短标签**：按钮、导航等高度固定的小容器装不下第二行。原文与译文都不超过 40 字符时，译文插入后在下一次绘制前统一测量（`fit.ts`）：译文超出没有随之长高的容器，就改放到原文同一行；仍放不下则隐藏译文，只留原文。能随内容长高的容器不受影响。
- **仅译文**：原文节点留在原位，只清空文字节点、用样式隐藏元素（[ADR-0005](./adr/0005-keep-originals-in-place-in-translation-only.md)），随时可恢复。切换显示模式时不重新翻译。
- **状态反馈**：段落翻译中显示轻量的加载标记；失败时显示错误标记与重试按钮（官方机翻与 AI 引擎失败时不会自动回退）。
- **还原页面**：删除所有 `lt-*` 节点，恢复被隐藏的原文，并断开所有 Observer。

### 5.4 自动翻译规则

页面加载时（`document_idle`），内容脚本向 SW 查询规则，判定顺序如下：

1. 站点「从不翻译」→ 不翻译。
2. 站点「总是翻译」→ 翻译。
3. 页面源语言在「总是翻译的语言」中 → 翻译。
4. 其他情况 → 等待手动触发（Popup 按钮或快捷键）。

规则求值写在 `packages/core/rules`，为纯函数。

## 6. 引擎

### 6.1 统一接口

```ts
// packages/core/types/engine.ts（示意）
interface EngineCapabilities {
  maxBatchItems: number; // 单次请求最多段落数
  maxBatchChars: number; // 单次请求最多字符数
  maxItemChars?: number; // 更长的段落切开翻译再拼回，默认等于 maxBatchChars
}

interface TranslateRequest {
  items: { id: string; text: string }[];
  sourceLang?: string; // 未知时由引擎自动检测
  targetLang: string;
  pageContext?: PageContext;
  signal: AbortSignal;
}

type TranslateEvent =
  | { type: 'delta'; id: string; text: string } // 流式片段（单段场景）
  | { type: 'done'; id: string; text: string } // 某段完成
  | { type: 'error'; id: string; error: EngineError };

interface Engine {
  id: string;
  kind: 'builtin' | 'free-mt' | 'official-mt' | 'ai';
  capabilities: EngineCapabilities;
  translate(req: TranslateRequest): AsyncIterable<TranslateEvent>;
}
```

**「全部流式」的含义**：所有引擎都以 AsyncIterable 的形式**逐段**产出结果，调用方统一消费，不过各引擎的流式粒度不同：

| 引擎类型 | 产出方式                                                                                 |
| -------- | ---------------------------------------------------------------------------------------- |
| 机翻引擎 | 一批请求返回后，按段依次产出 `done`                                                      |
| 内置引擎 | 逐段调用；单段长文本使用 `translateStreaming()` 产出 `delta`                             |
| AI 引擎  | 编号标签流：每闭合一个 `<p>` 产出一次 `done`；单段场景（划词、快捷翻译）直接产出 `delta` |

### 6.2 v0.1 引擎清单

| ID                | 类型     | 说明                                                                                                                                                                       |
| ----------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `builtin`         | 内置引擎 | Chrome Translator API，运行在 Offscreen（§6.5）                                                                                                                            |
| `microsoft-free`  | 免费机翻 | **默认引擎**。`POST edge.microsoft.com/translate/translatetext?from=&to=&isEnterpriseClient=false`，请求体是字符串数组，单次上限 1000 条 / 50,000 字符；不支持 HTML        |
| `google-free`     | 免费机翻 | `translate_a/single` 端点。`client=gtx` 自 2026-09 起在部分地区返回 429，默认使用 `client=at`，可在设置页修改；原文放在 POST 请求体中，避免超出 URL 长度限制；仅支持纯文本 |
| `azure`           | 官方机翻 | Azure Translator v3，需 Key + Region，支持 HTML                                                                                                                            |
| `google-cloud`    | 官方机翻 | Google Cloud Translation，需 API Key，支持 HTML                                                                                                                            |
| `ai:<providerId>` | AI 引擎  | 用户配置的服务商 + 模型，详见 §6.4                                                                                                                                         |

免费机翻端点都是非官方接口，**随时可能失效**。每个免费机翻实现都要做到：

- 自带一个健康状态：最近一次失败的时间与原因，并在设置页展示。
- 除用户取消外，任何失败都可回退：免费端点没有密钥，401/403 意味着被封锁，400 可能只是该引擎不支持这种语言。

### 6.3 AI 批量流式协议（编号标签）

**请求**：网页翻译的每个批次（默认不超过约 20 段、约 4,000 字符，可配置）序列化为如下格式：

```text
<p i="1">Read <a1>the <b2>docs</b2></a1> and run <c3/>.</p>
<p i="2">Lite Translator keeps your keys local.</p>
```

**提示词组装**：由 `packages/core/prompt` 负责，依次拼接：

1. 固定指令：翻译成目标语言；逐段输出 `<p i="N">`；原样保留占位标签；不添加解释。
2. 页面上下文：页面标题、站点名、摘要（取 `meta description` 或首屏若干段落的截断）。
3. 术语表：只注入本批次原文中实际命中的词条，控制 token 消耗。
4. 自定义提示词：追加在最后，不允许覆盖固定指令中的输出格式要求。

**响应解析**（`packages/core/protocol`）：

- 基于状态机的增量解析器，输入为 `textStream` 的文本片段。每当一个 `</p>` 闭合，就产出该段的 `done`。
- 容忍以下情况：段落之间的空白、Markdown 代码围栏包裹、模型在开头或结尾附加的说明文字（丢弃）、段落乱序。
- 流结束时，如果有缺失或无法解析的段落，把这些段落单独重新发起请求（只重试一次）；仍然失败则标记为错误。
- 模型因输出上限或内容过滤提前结束时，最后一个未闭合的段落视为缺失，不会把半截译文写进页面或缓存。
- 同一个 `i` 重复出现时，以第一次为准。

**为什么不用 JSON 结构化输出**：OpenAI 兼容服务商对 JSON Schema 和结构化输出的支持参差不齐；标签格式对任何模型都适用，增量解析也简单；缺失的段落可以单独重试。详见 [ADR-0003](./adr/0003-streaming-tag-protocol-and-free-only-fallback.md)。

### 6.4 AI 引擎与服务商

- **只支持三种协议类型**，没有服务商预设。用户新增服务商时填写：名称、协议类型、接口地址（baseURL）、密钥、模型列表，以及可选的请求头。
  - **OpenAI 兼容**：`@ai-sdk/openai-compatible` 的 `createOpenAICompatible({ name, baseURL, apiKey })`
  - **Anthropic**：`@ai-sdk/anthropic` 的 `createAnthropic`。必须加请求头 `anthropic-dangerous-direct-browser-access: true`，因为扩展请求带有 `Origin: chrome-extension://…`，没有这个头会被拒绝。
  - **Gemini**：`@ai-sdk/google`
- 调用使用 Vercel AI SDK v7 的 `streamText`（v7 把 `system` 改名为 `instructions`）。SDK 只在 Service Worker 中加载，不进入内容脚本的包。不传 `temperature`，因为部分推理模型会拒绝自定义值。
- 一个 **AI 引擎** = 服务商 + 模型。在引擎选择器中显示为「服务商 / 模型」。
- **自托管服务**（如 Ollama）可能需要把扩展的 origin 加入其允许列表（`OLLAMA_ORIGINS`）。设置页的连通性测试失败时要给出这个提示。
- **权限**：`host_permissions` 已声明 `<all_urls>`（§11），用户自定义的 baseURL 无需额外申请权限。

### 6.5 内置引擎（Chrome Translator API）

**已知约束**（核实日期 2026-12-18）：

- 只在窗口类上下文中可用（顶层窗口、同源 iframe、扩展页面）。**Worker 中不可用**，扩展的 Service Worker 也一样。
- Chrome 138+ 桌面版提供稳定版。语言约 39 种，以英语为枢纽语言配对。
- 当 `availability()` 为 `downloadable` 或 `downloading` 时，调用 `create()` **必须有用户手势**。出于隐私考虑，在本 origin 首次创建某语言对之前，availability 总是返回 `downloadable`。
- **同一实例上的请求串行执行**，大请求会阻塞后续请求，所以要切成小段。
- 企业策略或硬件不足时返回 `unavailable`。

**设计**：

- **执行**：SW 按需创建唯一的 Offscreen 文档（`chrome.offscreen.createDocument`），并通过消息代理翻译请求。Offscreen 内按语言对缓存 `Translator` 实例，每段单独调用，超过 4,000 字符的段落由调度器切开。
- **语言包下载**：在 Popup、Side Panel 或 Options 中，由用户点击触发 `create()`，并显示下载进度（`monitor` 的 `downloadprogress` 事件）。下载完成后，Offscreen 即可直接使用该语言对。
- **不可用时**：如果内置引擎被选为当前引擎，但当前语言对需要下载，网页翻译不会静默失败，而是在 Popup 中提示「需下载语言包」。
- **Offscreen 的 reason**：`chrome.offscreen.Reason` 中没有 AI 相关的 reason。spike 已验证，用 `WORKERS` 或 `DOM_SCRAPING` 都能创建 Offscreen，文档内也能访问 `Translator`。选用 `WORKERS`，justification 写明「承载 Service Worker 中不可用的端侧翻译 API」。能否通过商店审核仍待确认。
- **特性检测**：spike 发现 Chromium 161 的扩展 Service Worker 已经暴露 `Translator`，并且没有按手势规则报错。因此平台适配层先检测 SW 内能否直接使用，能用就不走 Offscreen；Chrome 138–160 仍走 Offscreen。除 `AUDIO_PLAYBACK` 外，Offscreen 文档没有生命周期限制；SW 在内置引擎空闲一段时间后主动关闭它。

### 6.6 调度、缓存与回退（Service Worker）

- **队列**：每个引擎一个信号量，并发数按引擎类型：免费机翻 2、官方机翻 3、AI 3、内置 1。同一标签页内，靠近视口中心的段落优先发送。
- **去重**：同一批消息里内容相同的段落只请求一次，结果分发给每一段。不同批次之间不合并进行中的请求，后到的在前者完成后命中缓存。
- **长段落**：超过引擎 `maxItemChars` 的段落优先在占位标签之外的句末切开，分别翻译后按顺序拼回；流式片段也按阅读顺序送出。
- **超时**：机翻请求 15 秒，AI 流 60 秒没有任何输出，都按网络错误处理，避免挂起的请求一直占用并发名额。
- **缓存键**：`hash(engineId + sourceLang + targetLang + promptVersion + 命中的术语 + 自定义提示词 + 编码后原文)`，AI 引擎的 `engineId` 已包含模型。术语只计入原文中出现的词条，改动一条术语不会让其他段落的缓存失效。
- **回退**（[ADR-0003](./adr/0003-streaming-tag-protocol-and-free-only-fallback.md)）：只有免费机翻失败时（用户取消除外），才按回退顺序改用下一个免费机翻，并在 Popup 中显示「已回退到 X」。官方机翻与 AI 引擎失败时，把段落级错误回推给内容脚本，由用户手动重试。
- **取消**：标签页导航或关闭、用户还原页面时，通过 AbortSignal 取消该标签页的全部请求。

## 7. 划词翻译与快捷翻译

**划词翻译**：

- 内容脚本监听 `mouseup`。选区非空、不在输入框内、长度不超过 3000 字符时，在选区末端附近浮现小按钮；位置取自选中的文字而不是选区外框，整段选中时外框会和段落一样宽。选区中已插入的译文（`<lt-translation>`）会被剔除；起点落在译文内的选区不触发。
- 点击后打开浮层，流式显示译文（走 Port）。浮层内可切换目标语言与引擎、复制、打开侧边栏。引擎只对这一次选区有效，不改动默认引擎；可选引擎通过 `listEngines` 消息获取，只含标识与名称。
- 按钮和浮层都用 WXT 的 `createShadowRootUi`（`cssInjectionMode: 'ui'`）挂载，用 React + shadcn 渲染，样式与页面隔离。
- 触发方式可在设置中改为「选中即翻译」或「按住修饰键选中」。
- 结果写入翻译历史，命中缓存时也写入。

**快捷翻译（Popup 与 Side Panel）**：

- 大输入框加目标语言选择；这个目标语言单独保存（`general.quickTargetLang`，未选过时沿用通用目标语言），不影响网页翻译。可勾选多个引擎对比，每个引擎各开一条流；勾选结果保存在 `general.quickEngineIds`，已删除的引擎会被忽略，一个都不剩时用默认引擎。
- 未清空的输入保存在 `storage.session`，Popup 失焦关闭后重新打开仍在，浏览器关闭后消失。
- 结果写入翻译历史：每个引擎的结果各记一条；原文、引擎与目标语言都相同的旧记录会被替换并移到最前。
- 侧边栏的历史列表按今天、昨天、更早分组，支持搜索、展开长文、复制译文、把原文带回快捷翻译、删除、清空。

## 8. 通信

- **请求/响应**：用 `@webext-core/messaging` 的 `defineExtensionMessaging<ProtocolMap>()` 定义类型安全的协议，用于读取设置、查询规则、页面状态、Popup 指令等。
- **扩展页面专用消息**：`testProvider`（设置页测试未保存的服务商）。SW 用 `sender.url` 是否以扩展自身 URL 开头来判断来源，内容脚本发来的会被拒绝（内容脚本的 `sender.id` 同样是本扩展 id，`sender.tab` 也区分不了「在标签页中打开的扩展页面」）。
- **流**：用 `chrome.runtime.connect` 建立命名 Port（`translate`），消息体用 Valibot 校验；没有通过校验的批次也会收到逐段错误，不会让内容脚本一直等待。约定：
  - 内容脚本到 SW：`{ type: 'batch', batchId, items, engineId, targetLang, pageContext }` 和 `{ type: 'cancel', batchId }`
  - SW 到内容脚本：`TranslateEvent & { batchId }` 和 `{ type: 'batch-end', batchId }`
- **SW 到 Offscreen**：`runtime.sendMessage({ lt: 'offscreen-translate', … })` 单次请求（内置引擎本身不流式）。Offscreen 空闲 5 分钟后关闭。
- **快捷键**（`commands`）：`Alt+A` 翻译或还原当前页，`Alt+S` 打开 Popup（`_execute_action`），设置页显示当前组合键，并可打开 `chrome://extensions/shortcuts` 修改。侧边栏没有独立快捷键：`sidePanel.open()` 需要用户手势，从 Popup 或划词浮层打开。

## 9. 存储

| 数据                                                                         | 位置               | 说明                                                                                                              |
| ---------------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| 通用设置（目标语言、默认引擎、显示模式、译文样式、划词触发方式、回退顺序等） | `storage.sync`     | 用 WXT `storage.defineItem` 定义，带 `version` 与 `migrations`                                                    |
| 服务商配置（含密钥）、官方机翻密钥                                           | `storage.sync`     | 每个服务商存成单独一项，避免超过单项 8KB 上限（[ADR-0002](./adr/0002-sync-api-keys.md)）                          |
| 自动翻译规则                                                                 | `storage.sync`     | 站点列表与语言列表                                                                                                |
| 术语表、自定义提示词                                                         | `storage.local`    | 可能很大；提供 JSON 导入导出                                                                                      |
| 免费机翻健康状态                                                             | `storage.session`  | 浏览器会话级                                                                                                      |
| 快捷翻译未清空的输入                                                         | `storage.session`  | 浏览器会话级，不写入磁盘                                                                                          |
| 译文缓存                                                                     | IndexedDB（Dexie） | 按条数淘汰（上限 30,000 段，按最近访问时间 LRU，访问时间一天内不重复更新，每 200 次写入检查一次），可在设置中清空 |
| 翻译历史                                                                     | IndexedDB（Dexie） | 默认保留最近 500 条，可一键清空                                                                                   |

- `storage.sync` 的配额是总计 100KB、单项 8KB、最多 512 项，另有写入频率限制。写入时先做体积预检；超过配额时在设置页报错，不会静默截断。
- 申请 `unlimitedStorage` 权限，以容纳 IndexedDB 中的缓存。
- **限制内容脚本访问存储**：Chrome 文档说明 `local` 与 `sync` 区默认对内容脚本开放，并且可以通过 `setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })` 收紧。spike 已在 Chromium 161 上验证：收紧后，内容脚本读取时报错「Access to storage is not allowed from this context」。因此 SW 启动时就对 local 与 sync 收紧访问，内容脚本只通过消息获取它需要的设置子集，**密钥从技术上与内容脚本隔离**。

## 10. UI

- **技术**：React 19 + Tailwind CSS v4 + shadcn/ui，组件放在 `packages/ui`。遵守项目的 UI 规则：
  - 使用主题变量，间距用 `gap`；
  - 表单用 Field + TanStack Form + Valibot，提交时校验；
  - 页面加载用 Skeleton，其他加载用 Spinner；
  - 二次确认用 AlertDialog，空状态用 Empty，提示用 Toast。
- **国际化**：用浏览器原生的 `_locales/{zh_CN,en}/messages.json` 与 `browser.i18n.getMessage`，不引入额外 i18n 库。
- **图标按钮**：统一用 `IconButton`（`aria-label` + Tooltip），不用原生 `title`。
- **Typeset**：v0.1 没有长篇富文本（Markdown 等）内容，暂不引入；以后出现说明文档类内容时再用。
- **Shadow DOM 中的 Tailwind v4**（划词按钮与浮层）的处理方式（e2e 截图验证过）：
  - **`@property` 在 shadow root 中无效**（tailwindcss#15005）：挂载时把样式表里的 `@property` 规则复制一份注入 `document.head`（`hoistPropertyRules`）。属性注册是文档级的，对 shadow root 内同样生效。
  - **主题变量**：`globals.css` 用 `:root, :host` 声明变量。
  - **rem 跟随宿主页面字号**：用 `postcss-rem-to-responsive-pixel`（`rootValue: 16, transformUnit: 'px'`）在构建时把 rem 转为 px（所有入口共用一份 PostCSS 配置）。
  - **不使用默认 Portal**：Base UI 的 Portal 默认挂到 `document.body`，样式会丢失。浮层内只用 NativeSelect（原生下拉无需 Portal）；Tooltip 通过 `PortalContainer` context 把 `container` 指向 shadow root 内的节点（shadcn `TooltipContent` 增加了可选的 `container` 透传）。浮层内不使用 Toast。
  - **暗色**：按 `prefers-color-scheme` 给浮层根节点加 `dark` 类。
- **注意**：译文节点 `<lt-translation>` **不使用** Tailwind，也不放进 Shadow DOM，只用一份手写的、带 `lt-` 前缀的小样式表（§5.3）。

## 11. 权限

| 权限                           | 用途                                                                                                                                                                                                                                |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`、`unlimitedStorage`  | 设置、缓存、历史                                                                                                                                                                                                                    |
| `offscreen`                    | 内置引擎宿主                                                                                                                                                                                                                        |
| `sidePanel`                    | 快捷翻译                                                                                                                                                                                                                            |
| `host_permissions: <all_urls>` | 内容脚本在所有页面运行（自动翻译规则需要），SW 跨域调用机翻端点与任意用户自定义的 AI 服务商 baseURL；需要在商店审核说明中写明理由。内容脚本本来就要覆盖所有页面，这条权限并不扩大安装时提示的范围，所以不再单独走 optional 权限流程 |

## 12. 安全与隐私

- 零遥测。页面内容只发往用户当前选择的引擎。缓存与历史都保存在本机。
- 密钥只在 SW 中使用，不进入内容脚本的包和消息（隔离强度见 §9 的待验证项）。密钥会随 `storage.sync` 进入浏览器账号同步（[ADR-0002](./adr/0002-sync-api-keys.md)），设置页需要明确告知用户。
- 渲染译文时只用 `textContent` 和克隆的原节点，**绝不**把引擎返回的内容当作 HTML 插入，避免 AI 或机翻结果造成 XSS。占位还原只接受白名单内的标签名和编号。
- 商店隐私声明列出所有可能接收页面文本的第三方端点。

## 13. 工程化

| 项             | 选型                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 运行时与包管理 | bun（workspaces + catalog）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 扩展框架       | WXT（`@wxt-dev/module-react`），v1 只构建 Chromium MV3                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 语言与类型检查 | TypeScript 7；类型检查用 `bun check`（各包的 `typecheck` script）。`core`、`engines` 拆成 `tsconfig.src.json`（`types: []`）和 `tsconfig.test.json`（`types: ["bun"]`），用 `bun check -b` 一起检查，Bun 的全局类型不会混进源码                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Lint           | `bun lint --type-aware`（沿用 `.oxlintrc.json`；package.json 的 `lint` script 必须调用 `bun lint`，否则 `bun lint` 会改为执行该 script）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 格式化         | `bun fmt`（package.json 中**不要**定义名为 `fmt` 的 script，否则 `bun fmt` 会改为执行该 script；检查用 `bun fmt --check`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 单元测试       | `bun test`（兼容 Vitest 写法，测试从 `bun:test` 导入）：`packages/core` 与 `packages/engines` 是重点（协议解析、占位编码、分批、规则、提示词组装、各引擎的请求与响应映射）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| E2E            | Playwright：Chromium 持久化上下文加载构建产物；本地 Node 服务同时提供 fixture 页面和 OpenAI 兼容的流式 mock（按编号标签回写 `[ZH] 原文`）。覆盖：自动翻译（含行内链接保留与批量请求）、Popup 翻译此页 → 仅译文 → 双语 → 显示原文（还原后 DOM 与原始完全一致）、动态内容（新增、晚到、改动、展开后才显示、不断变化的段落，以及代码块）、长段落与 `<br><br>` 分段、仅译文下保持原文节点原位、输出截断、混合语言页面、相同段落去重、翻译历史去重、AI 失败的段落级错误与重试、严格 CSP 页面（页面样式表与 Shadow DOM 样式均生效）、划词翻译与已打开侧边栏中的历史实时出现、快捷翻译（草稿与引擎记忆）、划词浮层定位与切换引擎、历史折叠与重新翻译、站点规则编辑、设置页即时生效、校验与测试连接。UI 文案通过 SW 的 `chrome.i18n.getMessage` 获取，避免依赖系统语言 |
| CI             | GitHub Actions：在 PR 和推送到 main 时执行 typecheck、lint、format 检查、test、i18n 检查、build + e2e，产出 zip                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 发布           | 手动推送 `v*` tag → 构建 → `wxt submit` 提交 Chrome Web Store 与 Edge Add-ons；Edge 凭据保存在 GitHub Secrets 中；Chrome 不用服务账号密钥，而是通过 Workload Identity Federation 用 GitHub OIDC 换取服务账号的短期 access token（`vars.GCP_WORKLOAD_IDENTITY_PROVIDER` / `vars.GCP_SERVICE_ACCOUNT`）                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 协议           | Apache-2.0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## 14. 已知约束与待验证项

核实日期 2026-12-18。以下内容来自官方文档、npm 包内容和社区报告。

**已确认**：

- Translator / LanguageDetector API：Chrome 138+ 桌面版可用；下载语言包需要用户手势；同一实例串行执行；约 39 种语言。文档称 Worker 中不可用，但 Chromium 161 的扩展 SW 已经暴露该 API（spike 结果），所以要做特性检测。
- **spike（2026-12-18，Playwright Chromium 161）**：
  - Offscreen（`WORKERS` 或 `DOM_SCRAPING`）与内容脚本中都存在 `Translator`；状态为 `downloadable` 时调用 `create()` 会因缺少手势报 `NotAllowedError`。
  - `storage.local/sync.setAccessLevel(TRUSTED_CONTEXTS)` 生效。
  - TS 7.1 对 WXT 生成的类型做类型检查能通过。oxlint 类型感知规则可用。
- Vercel AI SDK v7（`ai@7.x`）可在 MV3 Service Worker 中运行：所有 Node 内置模块都是可选加载，只依赖 fetch 与 Web Streams。
- `@ai-sdk/anthropic` 不会自动添加 `anthropic-dangerous-direct-browser-access` 请求头，需要手动传入。
- Microsoft Edge 免费端点的 `/translate/auth` 自 2026-08 起返回 404，已改用 `/translate/translatetext`。
- Google `client=gtx` 在部分地区返回 429。
- Tailwind v4 在 Shadow DOM 中的 `@property`、`:root`、rem 问题（tailwindcss#15005 仍未关闭）。
- WXT 0.21.x 仍处于 1.0 之前，可能有破坏性变更，升级时需要阅读 changelog。
- **e2e（2026-12-18，Playwright Chromium 161）**：内容脚本、Port 流、编号标签协议、行内占位、Shadow DOM 浮层样式（rem→px 与 `@property` 注入）、Dexie 跨上下文 `liveQuery`（侧边栏先打开、SW 后写入）、严格 CSP 页面上的内联样式注入全部按预期工作；`testProvider` 只验证了放行方向（设置页），拒绝方向（内容脚本）未覆盖。
- 免费机翻（Microsoft / Google）从扩展 SW 发出的真实请求可用，含 `<`、`&` 的原文转义往返正确（2026-12-18 手动冒烟，未纳入 CI，因依赖外网）。
- 打包体积：AI SDK 只在 `background.js`（约 970 kB，未压缩）中；Popup/侧边栏/设置页共享的 React + Base UI chunk 约 380 kB；内容脚本约 380 kB。
- 加载扩展需要 `--disable-features=DisableLoadExtensionCommandLineSwitch`；macOS 上扩展的 `getMessage` 跟随系统语言、不受 `--lang` 影响（`getUILanguage` 却受影响），测试不要写死文案。

**⚠️ 需要在真实构建上验证**：

1. 在正式版 Chrome 中下载语言包后，Offscreen 内能否完成 `translate()`。Playwright 的 Chromium 不能下载翻译模型，正式版 Chrome 又不允许通过命令行加载扩展，所以这一项只能手动验证。
2. 免费机翻对占位标签的保留率（§5.2）。
3. Anthropic 请求头在扩展 Service Worker 中是否生效。
4. Offscreen 的 `WORKERS` reason 能否通过商店审核。
5. 划词浮层里的「打开侧边栏」经消息转发到 SW 后调用 `sidePanel.open()`，用户手势能否传递过去（失败时静默忽略，需在正式版 Chrome 中手测）。

## 15. 面向后续版本的扩展点

- **输入框翻译、悬停翻译（v0.2）**：复用 §5.2 的编码与 §6 的引擎接口。悬停翻译相当于只处理一个段落的网页翻译；输入框翻译走单段流式。
- **字幕翻译（v0.3）**：在内容脚本中新增「字幕源适配器」接口（先做 YouTube），字幕行映射为段落，批次与缓存复用现有实现。
- **PDF 翻译（v0.4）**：扩展内置阅读器页面。PDF 渲染库（如 pdf.js）**待确认后再引入**。文本层的段落交给同一条网页翻译管线处理。
- **Firefox**：补 `platform` 适配层。WXT 的 `-b firefox --mv3` 构建 MV3（默认是 MV2）；Firefox 上内置引擎不可用；Side Panel 对应 `sidebar_action`。
