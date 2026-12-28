# Lite Translator

中文 ｜ [English](./README.en.md)

<img width="3200" height="1920" alt="氢翻译界面预览" src="./docs/preview.png" />

氢翻译（Lite Translator）是面向 Chromium 浏览器的沉浸式双语网页翻译扩展。开源、自带密钥（BYOK）、无后端、零遥测。

## 功能

- 网页翻译：在段落旁插入译文，支持双语对照与仅译文；段落进入视口才翻译，新内容自动跟进
- 划词翻译：选中文字后浮现按钮，流式显示译文
- 快捷翻译：在弹窗或侧边栏输入文本，多个引擎并排对比；翻译历史只保存在本机
- 浏览器内置引擎（Chrome Translator API）、免费机翻（Microsoft / Google）、官方机翻（Azure / Google Cloud），以及 OpenAI 兼容 / Anthropic / Gemini 协议的 AI 引擎，自填地址与模型
- AI 批量流式翻译、页面上下文、术语表与自定义提示词
- 自动翻译规则：按站点总是或从不翻译，按语言总是翻译
- 浅色与深色主题，英文与简体中文界面

## 技术栈

- WXT、React、TypeScript
- Tailwind CSS、shadcn/ui、Base UI
- Vercel AI SDK、Dexie、Valibot、TanStack Form
- Bun workspaces、Bun test、Playwright

## 隐私

- 不收集任何数据。翻译请求直接从浏览器发往你选择的引擎。
- API 密钥保存在扩展存储中并随浏览器账号同步，内容脚本无权读取。
