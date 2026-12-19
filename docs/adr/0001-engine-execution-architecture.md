# 引擎调用集中在 Service Worker，内置引擎托管在 Offscreen 文档

内容脚本只负责识别段落和渲染译文，所有翻译引擎都由 Service Worker 统一调用。Service Worker 同时负责排队、分批、缓存、限流、回退，并持有密钥。这样密钥不会进入网页所在的进程，跨域请求也能借助 host_permissions 绕开 CORS，缓存和限流在所有标签页之间共享。

例外是内置引擎（Chrome Translator API）：它不能在 Worker 里使用，所以放在唯一的 Offscreen 文档里运行，由 Service Worker 通过 Port 转发请求。首次下载语言包需要用户手势，因此下载必须从 Popup、Side Panel 或设置页由用户点击发起。

## Considered Options

- **在内容脚本里直接调用内置引擎**：链路最短，但受宿主页面 Permissions Policy 的限制，在跨域 iframe 中不可用；每个标签页还要各自创建实例，状态也分散在各个标签页里。
- **在内容脚本里调用所有引擎**：密钥会暴露在页面进程中，还要逐个处理 CORS，缓存和限流也无法跨标签页共享。

## Consequences

- MV3 的 Service Worker 随时可能被回收。因此段落状态以内容脚本为准，翻译流使用 Port，断开后由内容脚本重新入队；缓存放在 IndexedDB。
- Offscreen 文档使用哪个 `Reason` 尚待验证，见 architecture.md §14。
