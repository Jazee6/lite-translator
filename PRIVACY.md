# Privacy Policy

[中文](#隐私政策) ｜ English

_Last updated: 2026-12-19_

Lite Translator (氢翻译) is an open-source browser extension. It has no backend, no account system, and no analytics or telemetry. The developer does not receive any of your data.

## What the extension handles

- **Text to translate.** When you use Page Translation, Selection Translation, or Quick Translation, the text is sent directly from your browser to the Engine you chose, and nowhere else:
  - Built-in Engine: translated on your device by the browser; nothing leaves your device.
  - Free MT (Microsoft, Google) and Official MT (Azure, Google Cloud): sent to that provider's translation service.
  - AI engines: sent to the endpoint you configured (OpenAI-compatible, Anthropic, or Gemini protocol). When page context is enabled, the page title, site name (or hostname), and meta description are included in the request.

  Each provider handles that text under its own privacy policy.

- **Settings and API keys.** Stored in the extension's storage (`chrome.storage.sync`) and synced by your browser through your browser account if sync is on. API keys are only sent to the provider they belong to. Web pages cannot read them.
- **Translation cache and Translation History.** Stored locally in the extension's IndexedDB and never uploaded. You can clear the cache in the options page and the history in the side panel. Text left in the Quick Translation box is kept in memory only, until you close the browser.

## What the extension does not do

- It does not collect, sell, or share personal data.
- It does not track browsing history or user activity.
- It does not load or run remote code.

## Contact

Questions and issues: https://github.com/Jazee6/lite-translator/issues

---

# 隐私政策

_最后更新：2026-12-19_

氢翻译（Lite Translator）是一款开源浏览器扩展，没有后端、没有账号系统，也没有任何统计或遥测。开发者不会收到你的任何数据。

## 扩展会处理的数据

- **待翻译的文本。** 使用网页翻译、划词翻译或快捷翻译时，文本只会从你的浏览器直接发往你选择的翻译引擎：
  - 内置引擎：由浏览器在本机翻译，数据不离开设备。
  - 免费机翻（Microsoft、Google）与官方机翻（Azure、Google Cloud）：发往对应服务商的翻译服务。
  - AI 引擎：发往你配置的地址（OpenAI 兼容、Anthropic 或 Gemini 协议）。开启页面上下文时，请求中会包含页面标题、站点名称（或域名）与页面描述。

  各服务商按其自身的隐私政策处理这些文本。

- **设置与 API 密钥。** 保存在扩展存储（`chrome.storage.sync`）中；开启浏览器同步时，由浏览器通过你的浏览器账号同步。API 密钥只会发给它所属的服务商，网页无法读取。
- **翻译缓存与翻译历史。** 只保存在扩展本地的 IndexedDB 中，不会上传。缓存可在设置页清除，历史可在侧边栏清除。

## 扩展不会做的事

- 不收集、出售或分享个人数据。
- 不追踪浏览记录或用户活动。
- 不加载或执行远程代码。

## 联系方式

问题与反馈：https://github.com/Jazee6/lite-translator/issues
