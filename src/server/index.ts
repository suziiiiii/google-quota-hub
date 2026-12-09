import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { CategoryId, DashboardPayload, PlanTier } from "../shared/types.js";
import { QuotaStore } from "./store.js";
import { runGcpSync } from "./gcp-sync.js";
import { QuotaBridgeServer } from "./bridge.js";

const RESOURCE_URI = "ui://google-quota-hub/app.html";
const RESOURCE_MIME_TYPE = "text/html;profile=mcp-app";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseDataDir(): string {
  const prefix = "--data-dir=";
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith(prefix)) {
      const value = arg.slice(prefix.length).trim();
      if (value) return path.resolve(value);
    }
  }
  if (process.env.PLUGIN_DATA) {
    return path.resolve(process.env.PLUGIN_DATA);
  }
  return path.join(os.homedir(), ".gemini", "data", "google-quota-hub");
}

function resolveHtmlPath(): string {
  if (process.env.QUOTA_HUB_HTML && process.env.QUOTA_HUB_HTML.trim().length > 0) {
    return path.resolve(process.env.QUOTA_HUB_HTML.trim());
  }
  return path.resolve(__dirname, "../ui/index.html");
}

function formatSummaryMarkdown(
  dashboard: DashboardPayload,
  filter?: { category?: CategoryId; onlyAlerts?: boolean }
): string {
  const { summary } = dashboard;
  let items = dashboard.items;
  if (filter?.category) {
    items = items.filter((i) => i.category === filter.category);
  }
  if (filter?.onlyAlerts) {
    items = items.filter((i) => i.alertLevel !== "normal");
  }

  const browserSyncedCount =
    dashboard.bridge?.syncedItemsCount ??
    dashboard.items.filter((i) => i.source === "browser_sync" && i.synced).length;

  const lines: string[] = [
    `【Google 额度中心总览 · ${summary.planLabel}】`,
    `- 剩余赠金总额：$${summary.remainingCreditsUsd.toFixed(2)} / $${summary.totalCreditsUsd.toFixed(2)} USD`,
    `- Developer Program 每月 $10 赠金：${
      summary.monthlyDevCreditClaimed ? "本月已领取" : "本月待领取提醒"
    }（剩余 $${summary.monthlyDevCreditRemainingUsd.toFixed(2)}，${summary.monthlyDevCreditCountdown}）`,
    `- Colab 算力剩余：${summary.colabRemainingCu} CU | AI 创意积分池剩余：${summary.aiCreditsRemaining} Credits`,
    `- 预警统计：高危 ${summary.criticalCount} 项 / 警告 ${summary.warningCount} 项（共追踪 ${summary.totalItems} 项，Chrome 自动同步 ${browserSyncedCount} 项 / API 同步 ${summary.apiSyncedCount} 项）`,
    "",
  ];

  if (items.length === 0) {
    lines.push("当前筛选条件下暂无配额项。");
  } else {
    lines.push("重点明细：");
    for (const item of items) {
      const badge =
        item.source === "api_sync"
          ? "API自动同步"
          : item.source === "browser_sync"
            ? "Chrome自动同步"
            : item.source === "local_import"
              ? "本地导入"
              : "手动追踪";
      const alertMark =
        item.alertLevel === "critical"
          ? "[耗尽预警]"
          : item.alertLevel === "warning"
            ? "[即将达限]"
            : "[正常]";
      const secText =
        item.secondaryWindow && item.secondaryComputed
          ? ` | ${item.secondaryWindow.label}: ${item.secondaryWindow.used}/${item.secondaryWindow.limit}${item.secondaryWindow.unit} (${item.secondaryComputed.usagePercent}%)`
          : "";
      lines.push(
        `- ${alertMark} ${item.name}（${badge}）：已用 ${item.used}/${item.limit} ${item.unit}（剩余 ${item.remaining} ${item.unit}，${item.usagePercent}%，${item.countdownLabel}）${secText}`
      );
    }
  }

  return lines.join("\n");
}

const CategorySchema = z.enum([
  "credits_billing",
  "gemini_api",
  "dev_compute",
  "ai_credits_media",
  "ecosystem_storage",
]);

const CycleSchema = z.enum([
  "5h",
  "daily",
  "weekly",
  "monthly",
  "fixed_expiry",
  "none",
]);

const SourceSchema = z.enum(["api_sync", "browser_sync", "manual", "local_import"]);

const PlanSchema = z.enum(["free", "ai_pro", "ai_ultra"]);

const SecondaryWindowSchema = z.object({
  label: z.string().min(1),
  used: z.number().min(0),
  limit: z.number().min(0),
  unit: z.string().min(1),
  cycle: CycleSchema,
  nextResetAt: z.string().optional(),
});

const UpsertItemSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  subtitle: z.string().optional(),
  category: CategorySchema,
  source: SourceSchema.optional(),
  unit: z.string().min(1),
  used: z.number().min(0).optional(),
  limit: z.number().min(0),
  step: z.number().positive().optional(),
  cycle: CycleSchema.optional(),
  nextResetAt: z.string().optional(),
  expiresAt: z.string().optional(),
  secondaryWindow: SecondaryWindowSchema.optional(),
  officialUrl: z.string().optional(),
  officialLinkLabel: z.string().optional(),
  notes: z.string().optional(),
  claimableMonthly: z.boolean().optional(),
  claimedThisMonth: z.boolean().optional(),
});

const QuickAdjustSchema = z.object({
  id: z.string().min(1),
  action: z.enum([
    "increment",
    "decrement",
    "set_used",
    "set_remaining",
    "reset_cycle",
    "toggle_claimed",
    "set_secondary_used",
  ]),
  amount: z.number().optional(),
});

const SaveSettingsSchema = z.object({
  gcp: z
    .object({
      enabled: z.boolean().optional(),
      projectId: z.string().optional(),
      billingAccountId: z.string().optional(),
      authMode: z.enum(["adc", "keyfile"]).optional(),
      keyFilePath: z.string().optional(),
    })
    .optional(),
  thresholds: z
    .object({
      warningPercent: z.number().min(10).max(95).optional(),
      criticalPercent: z.number().min(20).max(100).optional(),
    })
    .optional(),
});

const ImportExportSchema = z.object({
  mode: z.enum(["export", "import_json", "parse_text"]),
  payload: z.string().optional(),
});

async function main(): Promise<void> {
  const dataDir = parseDataDir();
  const store = new QuotaStore(dataDir);
  const bridgePort = Number(process.env.QUOTA_HUB_BRIDGE_PORT) || 47921;
  const bridgeServer = new QuotaBridgeServer(store, bridgePort);
  await bridgeServer.start();

  console.error(`[google-quota-hub] MCP Server starting. Data dir: ${dataDir}`);

  const server = new Server(
    {
      name: "google-quota-hub",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    }
  );

  // 1. 注册 UI HTML 单文件资源
  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    return {
      resources: [
        {
          uri: RESOURCE_URI,
          name: "Google 额度中心 UI",
          description: "Google AI Pro 会员额度、赠金、算力与积分可视化管理面板",
          mimeType: RESOURCE_MIME_TYPE,
        },
      ],
    };
  });

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    if (request.params.uri !== RESOURCE_URI) {
      throw new Error(`未知资源 URI: ${request.params.uri}`);
    }

    const htmlPath = resolveHtmlPath();
    if (!fs.existsSync(htmlPath)) {
      throw new Error(
        `未找到构建后的单文件 UI（${htmlPath}），请先在插件目录运行 npm run build。`
      );
    }

    const html = fs.readFileSync(htmlPath, "utf-8");
    return {
      contents: [
        {
          uri: RESOURCE_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: {
            ui: {
              csp: {
                connectDomains: [],
                resourceDomains: [],
              },
            },
          },
        },
      ],
    };
  });

  // 2. 注册所有面向模型与面向前端（app-only）的工具
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: [
        {
          name: "open_quota_hub",
          description:
            "打开 Google 额度中心可视化仪表盘，查看与管理 Google AI Pro 会员额度、每月 $10 赠金、Gemini 双窗口算力、AI Studio API、Colab、Flow 积分与 Google One 家庭共享池。",
          inputSchema: {
            type: "object",
            properties: {
              category: {
                type: "string",
                enum: [
                  "credits_billing",
                  "gemini_api",
                  "dev_compute",
                  "ai_credits_media",
                  "ecosystem_storage",
                ],
                description: "可选：默认定位到的分类标签页",
              },
              autoSync: {
                type: "boolean",
                description: "可选：打开时是否顺带触发一次 GCP 官方 API 同步",
              },
            },
            additionalProperties: false,
          },
          _meta: {
            ui: { resourceUri: RESOURCE_URI },
            "com.google.antigravity/ui": {
              entrypoints: [
                { type: "aux_pane", title: "Google 额度中心" },
                { type: "global", title: "Google 额度中心" },
              ],
            },
          },
        },
        {
          name: "get_google_quota_summary",
          description:
            "只读查询用户的 Google AI Pro 赠金余额、Colab 算力单元、Flow AI 积分、Gemini 双窗口额度及高危预警摘要（适合对话内直接问答）。",
          inputSchema: {
            type: "object",
            properties: {
              category: {
                type: "string",
                enum: [
                  "credits_billing",
                  "gemini_api",
                  "dev_compute",
                  "ai_credits_media",
                  "ecosystem_storage",
                ],
                description: "可选：仅汇总指定分类",
              },
              onlyAlerts: {
                type: "boolean",
                description: "可选：仅列出达到警告/耗尽阈值的配额项",
              },
            },
            additionalProperties: false,
          },
        },
        {
          name: "app_get_dashboard",
          description: "前端专用：拉取完整 Google 额度中心仪表盘、统计指标与脱敏 GCP 配置。",
          inputSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
          },
          _meta: { ui: { visibility: ["app"] } },
        },
        {
          name: "app_upsert_quota_item",
          description: "前端专用：新增或编辑一条额度追踪卡片并持久化到 state.json。",
          inputSchema: {
            type: "object",
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              subtitle: { type: "string" },
              category: {
                type: "string",
                enum: [
                  "credits_billing",
                  "gemini_api",
                  "dev_compute",
                  "ai_credits_media",
                  "ecosystem_storage",
                ],
              },
              source: {
                type: "string",
                enum: ["api_sync", "browser_sync", "manual", "local_import"],
              },
              unit: { type: "string" },
              used: { type: "number" },
              limit: { type: "number" },
              step: { type: "number" },
              cycle: {
                type: "string",
                enum: ["5h", "daily", "weekly", "monthly", "fixed_expiry", "none"],
              },
              nextResetAt: { type: "string" },
              expiresAt: { type: "string" },
              secondaryWindow: { type: "object" },
              officialUrl: { type: "string" },
              officialLinkLabel: { type: "string" },
              notes: { type: "string" },
              claimableMonthly: { type: "boolean" },
              claimedThisMonth: { type: "boolean" },
            },
            required: ["name", "category", "unit", "limit"],
          },
          _meta: { ui: { visibility: ["app"] } },
        },
        {
          name: "app_delete_quota_item",
          description: "前端专用：删除指定 ID 的额度追踪卡片。",
          inputSchema: {
            type: "object",
            properties: {
              id: { type: "string" },
            },
            required: ["id"],
          },
          _meta: { ui: { visibility: ["app"] } },
        },
        {
          name: "app_quick_adjust",
          description:
            "前端专用：快捷增减用量、直接校准已用/剩余值、重置周期或切换每月 $10 赠金已领取状态。",
          inputSchema: {
            type: "object",
            properties: {
              id: { type: "string" },
              action: {
                type: "string",
                enum: [
                  "increment",
                  "decrement",
                  "set_used",
                  "set_remaining",
                  "reset_cycle",
                  "toggle_claimed",
                  "set_secondary_used",
                ],
              },
              amount: { type: "number" },
            },
            required: ["id", "action"],
          },
          _meta: { ui: { visibility: ["app"] } },
        },
        {
          name: "app_apply_plan_preset",
          description: "前端专用：一键切换 Free / Google AI Pro / Google AI Ultra 预设套餐模板。",
          inputSchema: {
            type: "object",
            properties: {
              plan: { type: "string", enum: ["free", "ai_pro", "ai_ultra"] },
              keepCustomItems: { type: "boolean" },
            },
            required: ["plan"],
          },
          _meta: { ui: { visibility: ["app"] } },
        },
        {
          name: "app_sync_gcp",
          description:
            "前端专用：调用官方 GCP Cloud Monitoring API 与 Cloud Billing Budgets API 同步真实用量与预算。",
          inputSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
          },
          _meta: { ui: { visibility: ["app"] } },
        },
        {
          name: "app_save_settings",
          description: "前端专用：保存 GCP 同步参数与三档告警阈值到服务端持久化文件。",
          inputSchema: {
            type: "object",
            properties: {
              gcp: { type: "object" },
              thresholds: { type: "object" },
            },
          },
          _meta: { ui: { visibility: ["app"] } },
        },
        {
          name: "app_import_export",
          description: "前端专用：导出 JSON 备份、导入 JSON 配置或智能解析粘贴的官方用量文本。",
          inputSchema: {
            type: "object",
            properties: {
              mode: { type: "string", enum: ["export", "import_json", "parse_text"] },
              payload: { type: "string" },
            },
            required: ["mode"],
          },
          _meta: { ui: { visibility: ["app"] } },
        },
        {
          name: "app_reset_demo_data",
          description: "前端专用：将所有配额项的已用计数清零并标为待同步状态。",
          inputSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
          },
          _meta: { ui: { visibility: ["app"] } },
        },
      ],
    };
  });

  // 3. 工具调用分发
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: rawArgs } = request.params;
    const args = (rawArgs ?? {}) as Record<string, unknown>;

    try {
      switch (name) {
        case "open_quota_hub": {
          const parsed = z
            .object({
              category: CategorySchema.optional(),
              autoSync: z.boolean().optional(),
            })
            .parse(args);

          let dashboard = store.getDashboard();
          let syncNote = "";
          if (parsed.autoSync) {
            const syncRes = await runGcpSync(store);
            dashboard = syncRes.dashboard;
            syncNote = `\n\n[GCP 同步结果] ${syncRes.message}`;
          }

          return {
            content: [
              {
                type: "text",
                text: `${formatSummaryMarkdown(dashboard, { category: parsed.category })}${syncNote}`,
              },
            ],
            structuredContent: {
              ...dashboard,
              initialCategory: parsed.category ?? "all",
            },
          };
        }

        case "get_google_quota_summary": {
          const parsed = z
            .object({
              category: CategorySchema.optional(),
              onlyAlerts: z.boolean().optional(),
            })
            .parse(args);

          const dashboard = store.getDashboard();
          return {
            content: [
              {
                type: "text",
                text: formatSummaryMarkdown(dashboard, parsed),
              },
            ],
            structuredContent: {
              summary: dashboard.summary,
              alertItems: dashboard.items.filter((i) => i.alertLevel !== "normal"),
            },
          };
        }

        case "app_get_dashboard": {
          const dashboard = store.getDashboard();
          return {
            content: [{ type: "text", text: "仪表盘数据已加载。" }],
            structuredContent: dashboard,
          };
        }

        case "app_upsert_quota_item": {
          const parsed = UpsertItemSchema.parse(args);
          const dashboard = store.upsertItem(parsed);
          return {
            content: [{ type: "text", text: `已保存配额项：${parsed.name}` }],
            structuredContent: dashboard,
          };
        }

        case "app_delete_quota_item": {
          const parsed = z.object({ id: z.string().min(1) }).parse(args);
          const dashboard = store.deleteItem(parsed.id);
          return {
            content: [{ type: "text", text: `已删除配额项：${parsed.id}` }],
            structuredContent: dashboard,
          };
        }

        case "app_quick_adjust": {
          const parsed = QuickAdjustSchema.parse(args);
          const dashboard = store.quickAdjust(parsed);
          return {
            content: [{ type: "text", text: `已更新配额项：${parsed.id}` }],
            structuredContent: dashboard,
          };
        }

        case "app_apply_plan_preset": {
          const parsed = z
            .object({
              plan: PlanSchema,
              keepCustomItems: z.boolean().optional(),
            })
            .parse(args);
          const dashboard = store.applyPlanPreset(
            parsed.plan as PlanTier,
            parsed.keepCustomItems ?? true
          );
          return {
            content: [
              { type: "text", text: `已应用套餐模板：${dashboard.summary.planLabel}` },
            ],
            structuredContent: dashboard,
          };
        }

        case "app_sync_gcp": {
          const result = await runGcpSync(store);
          return {
            content: [{ type: "text", text: result.message }],
            structuredContent: result,
          };
        }

        case "app_save_settings": {
          const parsed = SaveSettingsSchema.parse(args);
          const dashboard = store.saveSettings(parsed);
          return {
            content: [{ type: "text", text: "设置已保存到本地持久化目录。" }],
            structuredContent: dashboard,
          };
        }

        case "app_import_export": {
          const parsed = ImportExportSchema.parse(args);
          const result = store.importExport(parsed);
          return {
            content: [{ type: "text", text: result.message }],
            structuredContent: result,
          };
        }

        case "app_reset_demo_data": {
          const dashboard = store.resetAllUsageToZero();
          return {
            content: [{ type: "text", text: "已清零全部演示/历史用量，等待同步真实数据。" }],
            structuredContent: dashboard,
          };
        }

        default:
          return {
            isError: true,
            content: [{ type: "text", text: `未知工具名称：${name}` }],
          };
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error(`[google-quota-hub] Tool "${name}" failed:`, errMsg);
      return {
        isError: true,
        content: [{ type: "text", text: `工具执行失败：${errMsg}` }],
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[google-quota-hub] MCP Server connected over stdio.");

  // 启动后自动同步 GCP（若已启用且已配置 Project ID），并每 30 分钟静默刷新
  const startupTimer = setTimeout(() => {
    const gcpCfg = store.getGcpConfigStored();
    if (gcpCfg.enabled && gcpCfg.projectId.trim().length > 0) {
      console.error("[google-quota-hub] Running startup GCP auto-sync...");
      runGcpSync(store).catch((err) => {
        console.error("[google-quota-hub] Startup GCP sync failed:", err);
      });
    }
  }, 2000);
  startupTimer.unref();

  const periodicTimer = setInterval(() => {
    const gcpCfg = store.getGcpConfigStored();
    if (gcpCfg.enabled && gcpCfg.projectId.trim().length > 0) {
      runGcpSync(store).catch((err) => {
        console.error("[google-quota-hub] Periodic GCP sync failed:", err);
      });
    }
  }, 30 * 60 * 1000);
  periodicTimer.unref();
}

main().catch((err) => {
  console.error("[google-quota-hub] Fatal server error:", err);
  process.exit(1);
});
