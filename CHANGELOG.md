# 更新日志（Changelog）

本文件记录 **Google 额度中心（`google-quota-hub`）** 各版本的核心更新与修复内容。

---

## [v1.5.1] - 2026-12-09

### Chrome 自动同步扩展（`v1.5.1`）

1. **修复 GCP 结算页误判 `www.gstatic.com` 加载失败并触发 2 小时熔断（高优）**
   - `getDeepText()` 跳过 `TEMPLATE`、`hidden` 属性以及 `display: none` / `visibility: hidden` 的隐藏子树，避免误采集 GCP 控制台隐藏兜底报错节点。
   - `detectGate()` 改为仅对真正可见的 `document.body.innerText` 检测 `gstatic` / 限流报错，并将 `\b429\b` 收紧为 `(?:http|status|error)\s*429|429\s+too\s+many\s+requests`，避免普通数字误伤。
2. **修复 Developer Program 权益页偶发提前命中导航栏「福利」**
   - 移除 `extractDeveloperProgram()` 前置判断中过于宽泛的 `benefits|福利`，改为要求命中实质赠金卡片文案（如 `$10`、每月赠金、`剩余赠金`、`始终使用此结算账号` 等），避免页面未渲染完成时将已领取状态覆盖为未领取。
3. **新增多币种赠金采集 + 修正正则笔误 + GCP 赠金页双行同步**
   - 修正 `extractGcpBilling()` 千分位分隔符正则笔误（`\.` → `,`）。
   - 支持美元（`US$` / `$`）及日元（`¥` / `JP¥` / `￥`）、欧元（`€`）、英镑（`£`）等本地结算区赠金解析：美元保持原精确值，非美元按比例折算至进度条，并在 `metaMetrics` 与 `statusNote` 中保留原币种精确金额。
   - 访问 `/billing/<id>/credits/all` 时同时解析 `GCP Free Credit` 与 `Google Developer Program premium benefit - CREDIT_TYPE_MONTHLY` 两行，作为月度赠金的稳定数据源。
4. **放宽 GCP 后台轮询 & 新增弹窗「解除保护」按钮**
   - `gcp_billing` 后台轮询次数放宽至最多 5 次，并在 `/billing` 抓到结算账号 ID 后立即结束首页轮询并直达 `/credits/all`。
   - 扩展弹窗在触发熔断、冷却或每日上限保护时自动显示 **「解除保护」** 按钮（`POPUP_RESET_GUARD`），修好网络或代理后可一键恢复同步。

### Antigravity MCP 插件服务端

1. **摘要总览补齐 Chrome 同步数**：`get_google_quota_summary` 文本总览新增 `Chrome 自动同步 X 项 / API 同步 Y 项` 计数展示，与面板 KPI 保持一致。
2. **设置弹窗显示累计同步总数**：`applyBrowserSync()` 同步状态文案更新为 `Chrome 扩展本次更新 X 项（共已同步 Y 项真实数据）`，避免分站推送时只显示最后一站的 1 项。
3. **滚动周期窗口过期自动推进**：`5h` / `daily` / `weekly` / `monthly` 周期（含次级窗口）过期后自动滚动至下一个重置窗口；手动项自动清零，`browser_sync` / `api_sync` 真实同步数据与 `fixed_expiry` 到期预警保持不受影响。

### 已有用户升级指引

```bash
git pull origin main
```

1. **更新 Chrome 扩展**：打开 `chrome://extensions/` → 找到「Google 额度中心 · Antigravity 自动同步桥」→ 点击 **刷新** 按钮即可升级至 `v1.5.1`。
2. **更新 Antigravity 插件**：重新运行仓库根目录的 `.\install.ps1`（Windows）或 `./install.sh`（macOS/Linux），然后重启 Antigravity 即可生效（已有配额数据与配对 Token 均安全保留，不会丢失）。

---

## [v1.5.0] - 2026-12-08

- 首次开源发布：Antigravity MCP App 插件 + Chrome 自动同步扩展 `v1.5.0`。
- 支持 Google One、Google Colab、Developer Program 每月 `$10` 赠金、GCP 结算与赠金、Google Flow、Gemini 网页端、NotebookLM、Jules 等官方页面本地采集。
- 通过本地 `127.0.0.1:47921` 端口 + 32 位随机 `X-Quota-Hub-Token` 实现安全本地桥接。
- 内置 5 层防风控保护与异常自动熔断机制，并提供 Windows / macOS / Linux 一键安装脚本。
