---
name: google-quota-hub
description: 查询、管理并可视化用户的 Google AI Pro / Ultra / Free 会员额度、Google Developer Program 每月 $10 赠金、GCP 预算、Gemini 5 小时与每周双窗口配额、AI Studio API、Colab Compute Units、Flow Credits、NotebookLM、Jules 与 Google One 家庭共享池。
---

# Google 额度中心（Google Quota Hub）技能指引

当用户提及以下任意话题时，请优先使用 `quota_hub` MCP Server 提供的工具：

1. **查看可视化面板 / 管理配额**：
   - 触发场景：用户说“打开 Google 额度中心”、“看看我的 Google AI Pro 面板”、“管理我的谷歌赠金/积分/算力”、“检查 Google 额度预警”。
   - 调用工具：`open_quota_hub`（可根据语境传入可选的 `category` 或 `autoSync` 参数）。

2. **对话内快速查询汇总**：
   - 触发场景：用户直接提问“我本月 $10 谷歌赠金领了吗？”、“Colab 算力单元和 Flow 积分还剩多少？”、“有没有快耗尽的 Google 配额？”。
   - 调用工具：`get_google_quota_summary`（如用户只关心告警项，可传 `onlyAlerts: true`）。

## 注意事项
- 严禁向用户编造未记录的 Google 实时消耗数字；如某项为“手动追踪”来源，请明确提示用户可在面板中点击“打开官方页面”核对后使用快捷校准或文本导入功能更新。
- 严禁在回答中泄露或索要本地 GCP 私钥明文。
