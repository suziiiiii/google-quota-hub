# Google 额度中心（Google Quota Hub）

一个专为 **Google Antigravity** 打造的 MCP App 插件 + **Chrome 自动同步扩展（`v1.5.1`）**，帮你在一个面板内统一追踪 **Google AI Pro / AI Ultra / Free** 会员全系权益与真实余额：

- **赠金与云账单**：Google Developer Program 每月 $10 Cloud 赠金（含本月领取状态与到期日）、GCP Free Credit / 通用赠金与预算
- **Gemini & AI Studio**：Gemini 网页端会员状态、5 小时 + 每周双窗口追踪、AI Studio RPD / RPM / TPM 速率
- **开发与科研算力**：Google Colab 算力单元（CU）、Jules 云端异步编程代理、Google Antigravity、Android Studio 内置 Gemini
- **AI 创意媒体**：Google Flow / Flow Music Credits、额外 AI Credits、Google Photos AI 创作
- **生态与存储**：Google One 云端总存储容量（Drive / Photos / Gmail 拆分）、家庭共享池、Gemini Notebook（原 NotebookLM）、Chrome Auto browse

---

## 一、哪些会自动同步？哪些需要手动记录？

本工具**不伪造任何私有 API 或虚假演示数字**，所有初始卡片用量默认均为 `0`（待同步）：

| 同步方式 | 涵盖项目 | 说明 |
| --- | --- | --- |
| **Chrome 扩展自动采集** (`browser_sync`) | Google One 存储 & 方案、Colab CU、Developer Program $10 赠金、GCP 赠金页、Google Flow / Flow Music、Gemini 网页端、NotebookLM、Jules | 利用你在 Chrome 已登录的 Google 会话，本地回环推送至 `127.0.0.1:47921` |
| **GCP 官方 API 同步** (`api_sync`，可选) | Google AI Studio 今日 RPD / RPM、GCP 月度预算 | 需本机配置 GCP Project ID 与 `gcloud auth application-default login` |
| **手动追踪 / 快速导入** (`manual` / `local_import`) | Gemini Deep Research、Gemini 图像/视频、Android Studio、Chrome Auto browse、Workspace Gemini、Photos AI、Antigravity | Google 官方未在网页提供剩余次数查询，支持面板内 `+`/`-`/`校准` 或粘贴文本导入 |

> 不需要的卡片可以直接点击卡片右下角 **「编辑」→「删除此项」** 精简面板。

---

## 二、隐私、授权与数据流向说明

1. **不需单独授权 Google 账号（无第三方 OAuth）**
   - 默认的 Chrome 自动同步模式**只复用你本机 Chrome 里现有的 Google 登录态**：扩展会临时在后台打开对应官方页面读取页面上可见的余额文本，采集完毕立刻关闭标签页。
   - 扩展清单 `chrome-extension/manifest.json` 仅申请 `storage`、`tabs`、`alarms`、`scripting` 权限，**不申请 `cookies` 权限**，也不接触任何账号密码。
   - 仅当你主动启用「可选 GCP 官方 API 同步」时，才需要在本机通过 Google 官方 CLI（`gcloud auth application-default login`）直连 Google Cloud 官方接口。
2. **零云端服务端，数据 100% 留在本机**
   - 本项目**没有任何远程服务器、中转服务或统计埋点**。
   - 完整数据流向：`本机 Chrome 官方页面可见文本` → `仅限本机回环 http://127.0.0.1:47921`（强制校验本机随机生成的 32 位 `X-Quota-Hub-Token`，且仅放行扩展 Origin）→ `本机 state.json`。
3. **开源透明可自查**
   - `chrome-extension/manifest.json` 的 `host_permissions` 中除 Google 官方域名外，唯一的非 Google 地址就是 `http://127.0.0.1:47921/*`，全部代码基于 MIT 开源，欢迎随时核查。

---

## 三、环境要求

- **Node.js** `>= 20.0.0`（推荐 20 LTS 或 22 LTS）与 **npm** `>= 10`
- **Google Antigravity**（支持 MCP Apps 插件）
- **Google Chrome**（用于加载伴生自动同步扩展 `chrome-extension/`）

---

## 四、一键安装（推荐）

先克隆仓库：

```bash
git clone https://github.com/suziiiiii/google-quota-hub.git
cd google-quota-hub
```

### Windows（PowerShell）

```powershell
.\install.ps1
```

### macOS / Linux

```bash
chmod +x install.sh
./install.sh
```

脚本会自动完成依赖安装、服务端与单文件 UI 构建，并将插件部署到 `~/.gemini/config/plugins/google-quota-hub/`。

<details>
<summary>手动安装步骤（展开查看）</summary>

```bash
npm install
npm run build
```

1. 创建目录 `~/.gemini/config/plugins/google-quota-hub/`
2. 复制 `plugin.json`、`mcp_config.json`、`package.json`、`package-lock.json`、`assets/`、`skills/`、`dist/` 到该目录
3. 进入目标目录运行 `npm ci --omit=dev`

</details>

---

## 五、加载 Chrome 自动同步扩展与配对

1. **重启或刷新 Google Antigravity**，在侧边栏（`aux_pane`）或全局页面（`global`）打开 **「Google 额度中心」**。
2. 点击右上角 **「设置」** → 找到 **「3. Google Chrome 自动同步扩展配对」** → 点击 **「复制 Token」**（32 位十六进制密钥，仅保存在本地）。
3. 打开 Chrome，在地址栏输入 `chrome://extensions/`：
   - 打开右上角 **「开发者模式」**
   - 点击 **「加载已解压的扩展程序」**
   - 选择本仓库中的 **`chrome-extension`** 目录（当前版本 `v1.5.1`）
4. 建议将该扩展固定到 Chrome 工具栏，点击图标 → 粘贴刚刚复制的 Token → 点击 **「保存」**，看到绿色 **「已连接就绪」** 即可点击 **「立即全量同步」**。

---

## 六、防风控保护机制（`v1.5.1` 内置）

为避免高频打开 Google 页面引发代理异常或账号风控，Chrome 扩展内置 **5 层保护**：

1. **冷却窗口强制拉长**：自动同步默认冷却 **3 小时（180 分钟）**，最低仅允许 **60 分钟**；手动点击「立即全量同步」强制 **至少间隔 10 分钟**。
2. **每日巡检次数上限**：每天最多执行 **4 次**全量后台巡检（按本地日期重置）。
3. **异常加载 / 限流自动熔断**：一旦检测到可见页面出现 `未能从 www.gstatic.com 加载`、`暂时屏蔽了您的账号或网络`、`HTTP 429` 或人机验证提示，**立即中止后续站点**并自动 **熔断暂停 2 小时**；修复网络/代理后可在扩展弹窗点击 **「解除保护」** 立即恢复同步。
4. **缓存账号直达 + 礼貌随机间隔**：记住已发现的 GCP 结算账号 ID 直达赠金页减少请求次数；站点切换加入 2.5~4.5 秒随机抖动间隔，网页被动同步按域名 60 秒节流。
5. **多币种与代理分流支持**：支持美元（`$` / `US$`）及日元（`¥` / `JP¥`）、欧元（`€`）、英镑（`£`）等本地结算区赠金采集（按比例折算并保留原币种余额）；使用分流代理时请确保 `*.gstatic.com` 与 `*.google.com` 走同一条稳定节点。

---

## 七、可选：启用 GCP 官方 API 同步

1. 本地安装 Google Cloud CLI 并登录 ADC：
   ```bash
   gcloud auth application-default login
   ```
2. 在目标项目中启用 `monitoring.googleapis.com`、`cloudbilling.googleapis.com`、`billingbudgets.googleapis.com`。
3. 在插件右上角 **「设置」** 填入 `GCP Project ID` 并保存，再点击顶部 **「立即同步」**。

---

## 八、常见问题排查

- **Chrome 扩展显示「Token 未匹配」**：确认粘贴的是设置弹窗里的 **32 位十六进制 Token**（没有误粘文件夹路径或前后空格）。
- **Antigravity 内无法直接点「复制 Token」**：部分沙盒环境会限制剪贴板 API，点击后若提示「已选中，请按 Ctrl+C」，直接按 `Ctrl+C` 复制即可。
- **扩展里显示 `gstatic.com` 加载失败**：检查代理规则是否包含 `*.gstatic.com`，修好网络后可在扩展弹窗点击 **「解除保护」** 立即恢复同步（或等待熔断冷却结束）；历史已同步的额度数据不会丢失。

---

## 九、更新日志

- **最新版本：`v1.5.1`（2026-12-09）**：修复 GCP 结算页隐藏 `gstatic` 误判触发熔断与 Developer Program 导航栏提前命中问题，新增日元/欧元/英镑等多币种赠金解析与弹窗「解除保护」按钮，并优化服务端同步计数与周期窗口自动滚动。
- 完整更新说明请查看：[CHANGELOG.md](CHANGELOG.md)。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
