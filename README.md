# Google 额度中心（Google Quota Hub）

一个专为 **Google Antigravity** 打造的 MCP App 插件 + **Chrome / Firefox / Zen 同步扩展（`v1.8.0`）**，帮你在一个面板内统一追踪 **Google AI Pro / AI Ultra / Free** 会员全系权益与真实余额：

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
| **浏览器扩展自动采集** (`browser_sync`) | Google One 存储/方案/补充 AI 点数、AI Studio 速率限制（RPM/TPM/RPD）、Colab CU、Developer Program $10 赠金、GCP 赠金页、Google Flow 点数、Flow Music 积分、Gemini 网页端双窗口用量、Gemini Notebook 双窗口用量、Jules | 利用你在浏览器中已登录的 Google 会话，本地回环推送至 `127.0.0.1:47921` |
| **GCP 官方 API 同步** (`api_sync`，可选) | Google AI Studio 今日 RPD / RPM、GCP 月度预算 | 需本机配置 GCP Project ID 与 `gcloud auth application-default login` |
| **共享额度池联动** (`browser_sync`) | Gemini Deep Research、Gemini 图像与视频生成 | 随 Gemini 网页端同步自动联动展示同一套 5 小时 / 每周 `%` 与重置时间，标记为「共享额度池」 |
| **本机客户端只读联动** (`local_import`，可选) | Google Antigravity 编程代理 | 若本机装有 `gemini-neko-cockpit`，按文件修改时间自动只读读取本地快照，显示 Gemini 与 Claude/GPT 实时 `%` 与重置时间（不读取、不保存邮箱或用户名）；未安装时显示「客户端内查看」 |
| **手动追踪** (`manual`) | Android Studio、Chrome Auto browse、Workspace Gemini、Photos AI | Google 官方暂未开放独立网页额度页，面板标为中性「无官方额度页」，支持 `+`/`-`/`校准` 或粘贴文本导入 |

> 不需要的卡片可以直接点击卡片右下角 **「编辑」→「删除此项」** 精简面板，或打开顶部筛选栏的 **「仅看实时同步」** 一键隐藏手动记账项（偏好自动记住）。

---

## 二、隐私、授权与数据流向说明

1. **不需单独授权 Google 账号（无第三方 OAuth）**
   - 扩展复用当前浏览器的 Google 登录态。全量同步时会在后台打开官方页面读取可见余额，采集后关闭标签页。默认需手动触发。
   - 扩展清单 `chrome-extension/manifest.json` 仅申请 `storage`、`tabs`、`alarms`、`scripting` 权限，**不申请 `cookies` 权限**，也不接触任何账号密码。
   - 仅当你主动启用「可选 GCP 官方 API 同步」时，才需要在本机通过 Google 官方 CLI（`gcloud auth application-default login`）直连 Google Cloud 官方接口。
2. **零云端服务端，数据 100% 留在本机**
   - 本项目**没有任何远程服务器、中转服务或统计埋点**。
   - 完整数据流向：`本机浏览器中的官方页面可见文本` → `仅限本机回环 http://127.0.0.1:47921`（强制校验本机随机生成的 32 位 `X-Quota-Hub-Token`，且仅放行扩展 Origin）→ `本机 state.json`。
3. **开源透明可自查**
   - Chrome 清单中的本机权限为 `http://127.0.0.1:47921/*`。Firefox 的匹配模式不支持指定端口，生成的清单使用 `http://127.0.0.1/*`，扩展仍连接本机 47921 端口。

---

## 三、环境要求

- **Node.js** `>= 20.0.0`，以及 **npm** `>= 10`（默认）或支持锁文件 v9 的 **pnpm**（请使用与 Node.js 版本兼容的版本）
- **Google Antigravity**（支持 MCP Apps 插件）
- 浏览器同步任选 **Chrome**、**Firefox 140+** 或基于 Gecko 140+ 的 **Zen**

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

以上命令默认使用 npm。改用 pnpm 时，直接执行 `bash install.sh pnpm`（macOS / Linux）或 `.\install.ps1 pnpm`（Windows），无需先执行 npm 命令。建议同一工作目录只使用一种包管理器。

脚本会构建服务端、单文件 UI 和 Firefox 扩展，并将插件部署到 `~/.gemini/config/plugins/google-quota-hub/`。两种包管理器分别使用 `package-lock.json` 和 `pnpm-lock.yaml`，修改依赖时请同步更新两份锁文件。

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

## 五、加载浏览器扩展与配对

1. **重启或刷新 Google Antigravity**，在侧边栏（`aux_pane`）或全局页面（`global`）打开 **「Google 额度中心」**。
2. 点击右上角 **「设置」** → **「3. 浏览器扩展配对」** → **「复制 Token」**（32 位十六进制密钥，仅保存在本地）。
3. 按浏览器选择一种加载方式：
   - **Chrome**：打开 `chrome://extensions/`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择仓库的 `chrome-extension/`。
   - **Firefox / Zen**：打开 `about:debugging#/runtime/this-firefox`，点击「临时载入附加组件」，选择仓库的 `firefox-extension/manifest.json`。重启浏览器后需重新加载，长期安装需签名。若缺少站点权限，在 `about:addons` 中允许扩展访问相应站点和本机地址。
   - Firefox 产物由 Chrome 源码生成，勿直接修改。只构建扩展可运行 `pnpm run build:firefox` 或 `npm run build:firefox`，然后在调试页重新加载。后台巡检使用普通标签页，不指定 Firefox 容器；请确认该环境已登录目标账号且本机回环地址可直连。
4. 点击扩展图标 → 粘贴 Token → 点击 **「保存」**，看到绿色 **「已连接就绪」** 后点击 **「立即全量同步」**。
   > 默认仅在你手动点击 **「立即全量同步」** 时才会执行巡检与同步（启动巡检与浏览页被动同步默认关闭，避免一天多次开关浏览器反复触发；如需开启自动同步可在扩展弹窗勾选）。

---

## 六、防风控保护机制（`v1.8.0` 内置）

为避免高频打开 Google 页面引发代理异常或账号风控，浏览器扩展内置 **5 层保护**：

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

- **浏览器扩展显示「Token 未匹配」**：确认粘贴的是设置弹窗里的 **32 位十六进制 Token**（没有误粘文件夹路径或前后空格）。
- **Antigravity 内无法直接点「复制 Token」**：部分沙盒环境会限制剪贴板 API，点击后若提示「已选中，请按 Ctrl+C」，直接按 `Ctrl+C` 复制即可。
- **扩展里显示 `gstatic.com` 加载失败**：检查代理规则是否包含 `*.gstatic.com`，修好网络后可在扩展弹窗点击 **「解除保护」** 立即恢复同步（或等待熔断冷却结束）；历史已同步的额度数据不会丢失。

---

## 九、更新日志

- **最新版本：`v1.8.0`（2026-12-28）**：实现 **15/19 项**实时同步/联动（补齐 Flow Music `/settings` 零点击直读与 GCP 中文「迎新赠金」解析）；新增 **Gemini 共享额度池联动**（Deep Research / 图像与视频生成）、可选 **Antigravity 本机只读快照联动**（零 PII 落盘）、状态徽章分级（「无官方额度页」/「客户端内查看」/「共享额度池」）与顶部 **「仅看实时同步」** 筛选开关。
- 完整更新说明请查看：[CHANGELOG.md](CHANGELOG.md)。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
