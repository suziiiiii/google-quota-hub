# 更新日志（Changelog）

本文件记录 **Google 额度中心（`google-quota-hub`）** 各版本的核心更新与修复内容。

---

## [v1.8.2] - 2026-12-28

### 卡片改为单列扁平横向条状布局

- 在 `src/ui/components/QuotaCard.tsx` 与 `src/ui/styles.css` 中将额度卡片网格统一改为单列纵向排列的扁平横向条状列表（`.cards-grid` 单列 `flex-direction: column; gap: 8px`）。
- 宽屏（`.is-wide`）采用三栏横向行布局（`.card-main-row`）：左侧标题、徽章与单行摘要（溢出省略）；中间紧凑主进度条、倒计时与可选次级窗口进度条（`.secondary-inline`）；右侧快捷操作与「详情 ▾」折叠抽屉按钮；窄侧栏自动响应式纵向堆叠。
- 新增可折叠详情抽屉（`.card-details-drawer`），完整保留 `statusNote`、`rateLimits`、`metaMetrics`、`familyMembers` 与备注 `notes`。

---

## [v1.8.1] - 2026-12-28

### 卡片按重置/到期时间从近到远自动排序

- 在 `src/ui/App.tsx` 中新增 `getEarliestResetMs()`：取主窗口（`fixed_expiry` 优先 `expiresAt`）与次级窗口 `nextResetAt` 中最早的有效时间戳升序排列；重置时间相同时优先展示已实时同步项，永久容量 / 无重置时间的卡片自动排在最后。

---

## [v1.8.0] - 2026-12-28

### 共享池联动、Antigravity 本机只读快照联动与「仅看实时同步」筛选

1. **Gemini 共享额度池自动联动**（`Deep Research` & `图像与视频生成`）
   - 在 `presets.ts` 与 `types.ts` 中新增 `syncCapability` 与 `sharedPoolParentId`（支持旧 `state.json` 启动自动无损回填）。
   - 当 `gemini-web-flagship` 完成同步后，自动将 `gemini-deep-research` 与 `gemini-media-gen` 联动更新为同一套 `5h` / 每周 `%` 与重置时间，并显示「共享额度池」蓝色徽章。
2. **Antigravity 本机额度只读快照联动**（可选、零隐私泄漏）
   - 若本机存在 `gemini-neko-cockpit/account_quotas.json`（或通过 `QUOTA_HUB_NEKO_QUOTAS_PATH` 指定），按文件 `mtimeMs` 增量只读解析最新记录的 `Gemini` / `Claude/GPT` 百分比与重置时间，自动点亮 `antigravity-quota` 卡片；**严禁读取、存储或展示 `email` / `userName` 等 PII 字段**；未安装时静默回退为「客户端内查看」。
3. **徽章精准区分与「仅看实时同步」筛选开关**
   - 将 4 项无独立官方网页额度页的卡片（Android Studio / Google Photos / Chrome Auto browse / Google Workspace）标为中性灰蓝「无官方额度页」，不再与待同步项混淆。
   - 顶部筛选栏新增记忆偏好的「仅看实时同步」开关，一键隐藏手动记账项，各分类计数同步联动。

---

## [v1.7.2] - 2026-12-28

### Flow Music 改为直连 `/settings` 零点击精准同步

1. **巡检地址切换为官方静态积分页**（`background.js` / `presets.ts` / `store.ts`）
   - 将 `flow_music` 巡检地址及 `flow-music-credits` 默认/迁移直达链接由 `/profile` 切换为 `https://www.flowmusic.app/settings`（标签「Flow Music 积分设置」），彻底绕开 `/profile` 页 Radix UI 下拉菜单对普通 `click()` 不响应的问题。
2. **零点击解析 `/settings` 积分卡片与过滤历史流水**（`content.js`）
   - 第一优先级直读 `积分 X 可用` / `Credits X available`（支持中英文）及 `等级 Plus` / `Tier Pro` 等级标签；
   - 在 `/settings` 页避免宽泛正则误抓用量表格与「最近」流水（如 `Gifted 500 credits` / `Gifted 30 credits` / `10000 credits granted`）；
   - 在非 `/settings` 子页保留 Radix UI 兼容触发兜底（按 `pointerdown` → `mousedown` → `click` 派发并轮询弹层），排除 `Grant access` / `授予访问权限` 等敏感按钮。

---

## [v1.7.1] - 2026-12-28

### 修复 v1.7.0 实测诊断日志中的 4 项同步与文案问题

1. **GCP 赠金页中文「迎新赠金」解析**（`extractGcpBilling`）
   - 兼容中文「迎新赠金」、英文 `Welcome Credit`、`Free Trial` / `免费试用赠金`、`Starter Credit`、`促销赠金` 等行名，与 `GCP Free Credit` 统一解析并在 `statusNote` 中保留实际行名。
2. **Google Flow 精确点数自动展开面板与防早退**（`extractFlow`）
   - 主动同步模式下若隐藏 DOM 尚未挂载 `flow_ai_credits_page` 点数，安全尝试点击顶部栏账号头像或 `more_vert` 菜单并轮询最多 6×250ms 读取弹出层，读完安全收起（严格排除下载/升级/删除/退出/新建/关闭等危险按钮）；非末次轮询未命中精确点数时返回 `loading: true` 避免兜底文案提前终止重试。
3. **Flow Music 中文界面设置菜单定位与轮询**（`extractFlowMusic`）
   - 扩展积分正则兼容前置/后置数值与中英文标签；放宽设置菜单按钮查找（支持中文 `设置` / `菜单` 与左侧栏底部结构兜底），严格排除 `Grant access` / `授权` / `编辑` / `分享` / `播放` / `升级` / `退出` 等按钮；点击后轮询最多 7×250ms 读取弹层并安全收起；未命中时附带无隐私 `[menuBtn=found/none]` 诊断标记。
4. **全量同步单次汇总推送**（`background.js`）
   - 传递 `isFinalAttempt` 给内容脚本；新增 `mergeSyncedItems` 按 `id` 合并各站点结果并在循环结束后一次性调用 `/sync` 写盘，避免兜底项覆盖真实数值并修复顶部横幅「本次更新 1 项」显示问题。

---

## [v1.7.0] - 2026-12-28

### 全系真实官方额度自动同步大升级（12/19 项）

1. **Google AI Studio & Gemini API**（新增 `aistudio.google.com/rate-limit` 巡检）
   - 支持从 `/rate-limit` 解析当前层级（Tier）与各模型峰值 `RPM / TPM / RPD`（含搜索接地），自动写入 `rateLimits` 与代表性用量；同时兼容 `/billing`、`/usage`、`/spend` 页面采集。
2. **Google One 补充 AI 点数**（新增 `one.google.com/ai/activity` 巡检）
   - 精确提取「AI 点数」余额；余额为 `0` 时标记 `used: 0, limit: 0`，避免误触发 100% 耗尽预警。
3. **Google Flow 精确点数**（零点击读取隐藏面板）
   - 直接读取 `flow.google.com` DOM 隐藏「账号设置」面板中 `flow_ai_credits_page` 对应的精确点数（如 `1,016 个 Google Flow 点数`）。
4. **Flow Music 精确积分**（新增 `www.flowmusic.app/profile` 巡检）
   - 在全量同步模式下自动展开左下角 `Settings menu`（读完自动收起）提取真实积分与套餐标识（如 `PLUS`），被动浏览模式绝不弹窗。
5. **Gemini Notebook（原 NotebookLM）双窗口用量限额**
   - 默认启用 `notebooklm` 巡检，自动展开「设置 → 用量」对话框读取 `当前 Gemini Notebook AI 用量 %` 与 `每周限额 %` 及精确重置时间（自动处理跨年），读完自动关闭对话框。
6. **服务端增强**
   - 扩展 `BrowserSyncItemUpdate` 与 `/sync` 校验 schema，支持 `secondaryLabel` 与 `rateLimits` 合并更新；当同步含次级窗口数据时自动为旧项补建 `secondaryWindow`；自动迁移旧 `state.json` 中 3 处官方直达链接。

---

## [v1.6.0] - 2026-12-28

### Gemini 网页端真实用量限额同步（`gemini.google.com/usage`）

1. **浏览器扩展（`v1.6.0`）**
   - 将 `gemini_web` 巡检地址切换为 `https://gemini.google.com/usage`，并放宽轮询至最多 4 次（每次 2.5s）。
   - 新增中英文双窗口解析：精确提取 **当前用量**（`已使用 X%` + 重置时间如 `20:45`）与 **每周限额**（`已使用 X%` + 重置时间如 `1月3日16:45`，自动处理 12 月底跨年），以及可选的 **额外用量** 开关状态。
   - 优先从「用量限额 PRO/ULTRA」标题识别真实会员等级，并剔除「使用 AI Ultra」推广横幅，避免误判。
2. **Antigravity 插件服务端与数据结构**
   - 扩展 `BrowserSyncItemUpdate` 与 `/sync` 校验 schema，支持同步 `unit`、`nextResetAt`、`secondaryUnit`、`secondaryNextResetAt`。
   - `gemini-web-flagship` 默认官方链接及旧 `state.json` 迁移至 `https://gemini.google.com/usage`（标签「Gemini 用量限额」）。
3. **SPA 白屏与加载中防误判加固**
   - `extractGeminiWeb()` 与 `extractJules()` 遇到空文本/未渲染内容直接返回 `[]` 继续轮询，消除白屏假 `ok`。
   - `extractNotebookLm()` 识别 `正在加载笔记本…` / `Loading notebooks` 时返回 `loading: true` 等待完整渲染。
4. **合并社区贡献（PR #2 by @Cyame）**
   - 支持 `pnpm` 安装（`bash install.sh pnpm` / `.\install.ps1 pnpm`）与共用源码构建生成 `firefox-extension/`（适配 Firefox / Zen 浏览器，本地桥接放行 `moz-extension://` 并保留 Token 校验）。

---

## [v1.5.2] - 2026-12-12

### Chrome 自动同步扩展（`v1.5.2`）

1. **默认切换为仅手动点击同步（关闭启动巡检与被动同步）**
   - `autoSyncEnabled` 默认改为 `false`，避免一天内多次关闭并重新打开浏览器时每次都自动巡检 Google 页面。
   - 新增一次性迁移标志 `v152ManualDefaultApplied`：已有用户升级后会自动切换为手动模式并清理残留的 `syncInProgress` 状态；仅当你主动点击弹窗中的 **「立即全量同步」** 时才会执行同步（若希望恢复自动同步，仍可在弹窗勾选后保存）。
   - 关闭自动同步时，`PASSIVE_QUOTA_UPDATE` 网页被动同步同步屏蔽，做到零打扰。
2. **修复中途关闭浏览器导致冷却时间未记录的问题**
   - 在 `runFullBackgroundSync()` 启动时即刻持久化 `lastFullSyncAt`，确保即使巡检尚未结束就关闭浏览器，下次也能正确保留冷却记录。
3. **弹窗状态更清晰**
   - 弹窗勾选框调整为「自动同步（启动巡检 / 浏览页被动同步，默认关闭）」，未勾选自动同步时禁用冷却时间下拉框，避免误解。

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
