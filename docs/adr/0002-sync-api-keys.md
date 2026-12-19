# API 密钥随 storage.sync 跨设备同步

为了让用户只在一台设备上配置一次，服务商和官方机翻的密钥与其他设置一样存进 `chrome.storage.sync`，随浏览器账号同步到其他设备。代价是密钥离开了本机，进入浏览器厂商的账号同步链路。这一点在设置页中明确告知用户。

术语表和自定义提示词体积可能很大，会超出 sync 的配额（总共 100KB，单项 8KB），所以它们只存本机，通过 JSON 导入导出在设备间迁移。

## Considered Options

- **密钥只存在 storage.local**（最初的推荐方案）：密钥不出本机，但每台设备都要重新填写。用户选择了多设备便利。

## Consequences

- 每个服务商的配置单独存成一项，避免超过单项 8KB 的上限。写入前先做体积预检。
- `local` 和 `sync` 两个存储区默认允许内容脚本读取。Service Worker 启动时调用 `setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })` 收紧访问，在技术上把密钥与内容脚本隔离开（2026-12-18 已在 Chromium 161 上验证）；内容脚本只能通过消息拿到不含密钥的设置子集。
