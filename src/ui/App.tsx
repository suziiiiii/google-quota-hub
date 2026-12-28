import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import { useApp } from "@modelcontextprotocol/ext-apps/react";
import type {
  CategoryId,
  ComputedQuotaItem,
  DashboardPayload,
  GcpSyncResult,
  ImportExportResult,
  PlanTier,
} from "../shared/types";
import {
  LogoIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SendIcon,
  SettingsIcon,
  UploadIcon,
} from "./icons";
import { QuotaCard } from "./components/QuotaCard";
import { ImportModal, ItemModal, SettingsModal } from "./components/Modals";

type TabId = "all" | CategoryId;

const CATEGORY_TABS: Array<{ id: TabId; label: string }> = [
  { id: "all", label: "全部" },
  { id: "credits_billing", label: "赠金与账单" },
  { id: "gemini_api", label: "Gemini & AI Studio" },
  { id: "dev_compute", label: "开发与 Colab" },
  { id: "ai_credits_media", label: "AI 积分与媒体" },
  { id: "ecosystem_storage", label: "生态与存储" },
];

function isDashboardPayload(value: unknown): value is DashboardPayload & {
  initialCategory?: TabId;
} {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return Boolean(v.summary && Array.isArray(v.items) && v.gcp && v.thresholds);
}

function isLiveSyncedItem(item: ComputedQuotaItem): boolean {
  return (
    item.synced === true &&
    (item.source === "browser_sync" ||
      item.source === "api_sync" ||
      item.source === "local_import")
  );
}

function getEarliestResetMs(item: ComputedQuotaItem): number {
  const candidates: number[] = [];
  if (item.cycle !== "none") {
    const primaryIso =
      item.cycle === "fixed_expiry"
        ? item.expiresAt ?? item.nextResetAt
        : item.nextResetAt;
    if (primaryIso) {
      const ms = Date.parse(primaryIso);
      if (Number.isFinite(ms)) candidates.push(ms);
    }
  }
  const secIso = item.secondaryWindow?.nextResetAt;
  if (secIso) {
    const ms = Date.parse(secIso);
    if (Number.isFinite(ms)) candidates.push(ms);
  }
  return candidates.length > 0 ? Math.min(...candidates) : Number.POSITIVE_INFINITY;
}

export const App: React.FC = () => {
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [onlySynced, setOnlySynced] = useState<boolean>(() => {
    try {
      return localStorage.getItem("gqh_only_synced") === "1";
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{
    type: "info" | "success" | "warning" | "danger";
    text: string;
  } | null>(null);

  const [editingItem, setEditingItem] = useState<ComputedQuotaItem | null>(null);
  const [showItemModal, setShowItemModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const [hostContext, setHostContext] = useState<McpUiHostContext | undefined>(
    undefined
  );
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 480
  );
  const shellRef = useRef<HTMLDivElement | null>(null);
  const hasHydratedRef = useRef(false);

  const applyHostStyling = useCallback((ctx: McpUiHostContext | undefined) => {
    if (!ctx) return;
    setHostContext(ctx);
    if (ctx.theme) {
      applyDocumentTheme(ctx.theme);
      document.documentElement.setAttribute("data-theme", ctx.theme);
    }
    if (ctx.styles?.variables) {
      applyHostStyleVariables(ctx.styles.variables);
    }
  }, []);

  // 严格在 connect() 之前通过 onAppCreated 注册全部宿主事件回调
  const { app, isConnected, error: connectError } = useApp({
    appInfo: { name: "google-quota-hub", version: "1.0.0" },
    capabilities: {},
    onAppCreated: (instance) => {
      instance.ontoolinput = (params) => {
        const args = params.arguments as { category?: TabId } | undefined;
        if (args?.category) {
          setActiveTab(args.category);
        }
      };

      instance.ontoolresult = (result) => {
        if (isDashboardPayload(result.structuredContent)) {
          hasHydratedRef.current = true;
          setDashboard(result.structuredContent);
          if (result.structuredContent.initialCategory) {
            setActiveTab(result.structuredContent.initialCategory);
          }
        }
      };

      instance.ontoolcancelled = (params) => {
        setBusy(false);
        setSyncing(false);
        if (params.reason) {
          setNotice({ type: "warning", text: `操作已取消：${params.reason}` });
        }
      };

      instance.onhostcontextchanged = (nextCtx) => {
        applyHostStyling(nextCtx);
      };
    },
  });

  // 连接建立后同步初始宿主主题变量，并在尚未通过 ontoolresult 收到数据时主动拉取仪表盘
  useEffect(() => {
    if (!isConnected || !app) return;

    const initialCtx = app.getHostContext();
    applyHostStyling(initialCtx);

    if (!hasHydratedRef.current) {
      setBusy(true);
      app
        .callServerTool({ name: "app_get_dashboard", arguments: {} })
        .then((res) => {
          if (isDashboardPayload(res.structuredContent)) {
            hasHydratedRef.current = true;
            setDashboard(res.structuredContent);
          }
        })
        .catch((err) => {
          setNotice({
            type: "danger",
            text: `加载仪表盘失败：${err instanceof Error ? err.message : String(err)}`,
          });
        })
        .finally(() => setBusy(false));
    }
  }, [isConnected, app, applyHostStyling]);

  // 每 10 秒静默轮询刷新，确保浏览器扩展推送新数据后无需刷新即可更新
  useEffect(() => {
    if (!isConnected || !app) return;
    const timer = setInterval(() => {
      app
        .callServerTool({ name: "app_get_dashboard", arguments: {} })
        .then((res) => {
          if (isDashboardPayload(res.structuredContent)) {
            setDashboard(res.structuredContent);
          }
        })
        .catch(() => {
          // 静默轮询忽略偶发网络抖动
        });
    }, 10_000);
    return () => clearInterval(timer);
  }, [isConnected, app]);

  // 监听容器宽度，精准适配 aux_pane 侧边栏单列与 global 全屏 Bento Grid
  useEffect(() => {
    const el = shellRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(Math.round(entry.contentRect.width));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hostCaps = isConnected && app ? app.getHostCapabilities() : undefined;
  const canOpenLinks = Boolean(hostCaps?.openLinks);
  const canSendMessage = Boolean(hostCaps?.message);

  const effectiveWidth =
    hostContext?.containerDimensions &&
    "width" in hostContext.containerDimensions &&
    typeof hostContext.containerDimensions.width === "number"
      ? hostContext.containerDimensions.width
      : containerWidth;

  const isWideLayout =
    hostContext?.displayMode === "fullscreen" || effectiveWidth >= 680;

  const callTool = useCallback(
    async <T,>(name: string, args: Record<string, unknown>): Promise<T | null> => {
      if (!app || !isConnected) {
        setNotice({ type: "warning", text: "尚未连接到 Antigravity 宿主服务。" });
        return null;
      }
      setBusy(true);
      try {
        const res = await app.callServerTool({ name, arguments: args });
        if (res.isError) {
          const textBlock = res.content?.find((c) => c.type === "text");
          const msg =
            textBlock && "text" in textBlock ? textBlock.text : "服务端返回错误";
          setNotice({ type: "danger", text: msg });
          return null;
        }
        return (res.structuredContent as T) ?? null;
      } catch (err) {
        setNotice({
          type: "danger",
          text: `调用 ${name} 失败：${err instanceof Error ? err.message : String(err)}`,
        });
        return null;
      } finally {
        setBusy(false);
      }
    },
    [app, isConnected]
  );

  const handleQuickAdjust = useCallback(
    async (
      id: string,
      action:
        | "increment"
        | "decrement"
        | "set_used"
        | "set_remaining"
        | "reset_cycle"
        | "toggle_claimed"
        | "set_secondary_used",
      amount?: number
    ) => {
      const next = await callTool<DashboardPayload>("app_quick_adjust", {
        id,
        action,
        ...(amount !== undefined ? { amount } : {}),
      });
      if (next) setDashboard(next);
    },
    [callTool]
  );

  const handleSaveItem = useCallback(
    async (payload: Record<string, unknown>) => {
      const next = await callTool<DashboardPayload>("app_upsert_quota_item", payload);
      if (next) {
        setDashboard(next);
        setShowItemModal(false);
        setEditingItem(null);
        setNotice({ type: "success", text: "配额卡片已保存并持久化。" });
      }
    },
    [callTool]
  );

  const handleDeleteItem = useCallback(
    async (id: string) => {
      const next = await callTool<DashboardPayload>("app_delete_quota_item", { id });
      if (next) {
        setDashboard(next);
        setShowItemModal(false);
        setEditingItem(null);
        setNotice({ type: "info", text: "已删除该配额卡片。" });
      }
    },
    [callTool]
  );

  const handleSyncGcp = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await callTool<GcpSyncResult>("app_sync_gcp", {});
      if (res) {
        setDashboard(res.dashboard);
        setNotice({
          type:
            res.status === "ok"
              ? "success"
              : res.status === "partial" || res.status === "degraded"
                ? "warning"
                : "danger",
          text: res.message,
        });
      }
    } finally {
      setSyncing(false);
    }
  }, [callTool]);

  const handleApplyPreset = useCallback(
    async (plan: PlanTier, keepCustomItems: boolean) => {
      const next = await callTool<DashboardPayload>("app_apply_plan_preset", {
        plan,
        keepCustomItems,
      });
      if (next) {
        setDashboard(next);
        setNotice({
          type: "success",
          text: `已切换为 ${next.summary.planLabel} 预设模板（所有用量已重置为待同步）。`,
        });
      }
    },
    [callTool]
  );

  const handleResetDemoData = useCallback(async () => {
    const next = await callTool<DashboardPayload>("app_reset_demo_data", {});
    if (next) {
      setDashboard(next);
      setNotice({
        type: "info",
        text: "已清零全部演示/历史用量，等待浏览器扩展或 GCP API 同步真实数据。",
      });
    }
  }, [callTool]);

  const handleSaveSettings = useCallback(
    async (payload: {
      gcp: {
        enabled: boolean;
        projectId: string;
        billingAccountId: string;
        authMode: "adc" | "keyfile";
        keyFilePath?: string;
      };
      thresholds: { warningPercent: number; criticalPercent: number };
    }) => {
      const next = await callTool<DashboardPayload>("app_save_settings", payload);
      if (next) {
        setDashboard(next);
        setShowSettingsModal(false);
        setNotice({ type: "success", text: "GCP 同步配置与预警阈值已保存。" });
      }
    },
    [callTool]
  );

  const handleImportExport = useCallback(
    async (mode: "export" | "import_json" | "parse_text", payload?: string) => {
      const res = await callTool<ImportExportResult>("app_import_export", {
        mode,
        ...(payload !== undefined ? { payload } : {}),
      });
      if (!res) {
        return { ok: false, message: "服务端无响应，请稍后重试。" };
      }
      setDashboard(res.dashboard);
      return {
        ok: res.ok,
        message: res.message,
        exportJson: res.exportJson,
      };
    },
    [callTool]
  );

  const handleOpenLink = useCallback(
    async (url: string) => {
      if (!app || !canOpenLinks) return;
      try {
        await app.openLink({ url });
      } catch (err) {
        setNotice({
          type: "warning",
          text: `无法打开外链：${err instanceof Error ? err.message : String(err)}`,
        });
      }
    },
    [app, canOpenLinks]
  );

  const handleSendSummaryToChat = useCallback(async () => {
    if (!app || !canSendMessage || !dashboard) return;
    const { summary } = dashboard;
    const text = `请结合我的 Google 额度中心现状给出使用建议：当前套餐 ${summary.planLabel}，剩余赠金 $${summary.remainingCreditsUsd.toFixed(
      2
    )} USD（每月 $10 赠金${
      summary.monthlyDevCreditClaimed ? "已领取" : "尚未领取"
    }），Colab 剩余 ${summary.colabRemainingCu} CU，AI 创意积分剩余 ${
      summary.aiCreditsRemaining
    } Credits，当前共有 ${summary.alertCount} 项预警（高危 ${
      summary.criticalCount
    } 项）。`;
    try {
      await app.sendMessage({
        role: "user",
        content: [{ type: "text", text }],
      });
      setNotice({ type: "success", text: "已将额度摘要发送到当前对话。" });
    } catch (err) {
      setNotice({
        type: "warning",
        text: `发送失败：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }, [app, canSendMessage, dashboard]);

  const toggleOnlySynced = useCallback(() => {
    setOnlySynced((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("gqh_only_synced", next ? "1" : "0");
      } catch {
        // ignore storage error
      }
      return next;
    });
  }, []);

  const liveSyncedCount = useMemo(() => {
    return (dashboard?.items ?? []).filter(isLiveSyncedItem).length;
  }, [dashboard]);

  const baseItems = useMemo(() => {
    const items = dashboard?.items ?? [];
    return onlySynced ? items.filter(isLiveSyncedItem) : items;
  }, [dashboard, onlySynced]);

  const filteredItems = useMemo(() => {
    if (!dashboard) return [];
    const q = searchQuery.trim().toLowerCase();
    const matched = baseItems.filter((item) => {
      if (activeTab !== "all" && item.category !== activeTab) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.subtitle ?? "").toLowerCase().includes(q) ||
        (item.notes ?? "").toLowerCase().includes(q) ||
        item.unit.toLowerCase().includes(q)
      );
    });
    return [...matched].sort((a, b) => {
      const timeDiff = getEarliestResetMs(a) - getEarliestResetMs(b);
      if (timeDiff !== 0) return timeDiff;
      return Number(isLiveSyncedItem(b)) - Number(isLiveSyncedItem(a));
    });
  }, [dashboard, baseItems, activeTab, searchQuery]);

  const categoryCounts = useMemo(() => {
    const counts: Record<TabId, number> = {
      all: baseItems.length,
      credits_billing: 0,
      gemini_api: 0,
      dev_compute: 0,
      ai_credits_media: 0,
      ecosystem_storage: 0,
    };
    for (const item of baseItems) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [baseItems]);

  return (
    <div ref={shellRef} className={`hub-shell ${isWideLayout ? "is-wide" : ""}`}>
      {/* 顶部标题与全局操作栏 */}
      <header className="hub-header">
        <div className="hub-title-group">
          <div className="hub-logo-mark">
            <LogoIcon size={22} />
          </div>
          <div className="hub-title-text">
            <div className="hub-title-row">
              <h1 className="hub-title">Google 额度中心</h1>
              {dashboard && (
                <span className="plan-pill">{dashboard.summary.planLabel}</span>
              )}
            </div>
            <div className="hub-subtitle">
              统一追踪会员赠金、Gemini 双窗口算力、AI Studio、Colab、Flow 积分与 Google One
              {dashboard?.bridge && (
                <>
                  {" · "}
                  <span className={dashboard.bridge.running ? "bridge-ok" : "bridge-off"}>
                    {dashboard.bridge.running
                      ? `浏览器同步通道就绪 :${dashboard.bridge.port}`
                      : `浏览器通道未监听`}
                  </span>
                  {dashboard.bridge.lastBrowserSyncAt && (
                    <>
                      {" "}
                      （上次同步{" "}
                      {new Date(dashboard.bridge.lastBrowserSyncAt).toLocaleTimeString("zh-CN", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      ）
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="hub-actions">
          <button
            type="button"
            className="btn"
            disabled={busy || syncing || !isConnected}
            onClick={handleSyncGcp}
            title="调用 GCP Cloud Monitoring 与 Billing Budgets API 同步"
          >
            <RefreshIcon className={syncing ? "spin" : ""} />
            {syncing ? "同步中..." : "立即同步"}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy || !isConnected}
            onClick={() => setShowImportModal(true)}
          >
            <UploadIcon /> 快速导入
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !isConnected}
            onClick={() => {
              setEditingItem(null);
              setShowItemModal(true);
            }}
          >
            <PlusIcon /> 新增额度项
          </button>
          {canSendMessage && dashboard && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={handleSendSummaryToChat}
              title="将当前额度汇总发送到 Antigravity 对话"
            >
              <SendIcon /> 发至对话
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={!dashboard}
            onClick={() => setShowSettingsModal(true)}
            title="套餐模板、GCP 配置与预警阈值"
          >
            <SettingsIcon /> 设置
          </button>
        </div>
      </header>

      {/* 连接异常或操作提示条 */}
      {connectError && (
        <div className="banner banner-danger">
          <span>连接 MCP 宿主失败：{connectError.message}</span>
        </div>
      )}

      {notice && (
        <div
          className={`banner ${
            notice.type === "success"
              ? "banner-success"
              : notice.type === "warning"
                ? "banner-warning"
                : notice.type === "danger"
                  ? "banner-danger"
                  : ""
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            className="btn btn-xs btn-ghost"
            onClick={() => setNotice(null)}
          >
            知道了
          </button>
        </div>
      )}

      {/* 顶部总览 KPI 条 */}
      {dashboard && (
        <section className="kpi-grid" aria-label="核心额度总览">
          <div className="kpi-card">
            <div className="kpi-label">
              <span>剩余赠金总额</span>
              <span className="badge badge-blue">USD</span>
            </div>
            <div className="kpi-value">
              ${dashboard.summary.remainingCreditsUsd.toFixed(2)}
            </div>
            <div className="kpi-meta">
              <span>总赠金 ${dashboard.summary.totalCreditsUsd.toFixed(2)}</span>
              <span>
                浏览器同步 {dashboard.bridge?.syncedItemsCount ?? 0} 项 · API {dashboard.summary.apiSyncedCount} 项
              </span>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-label">
              <span>每月 $10 开发者赠金</span>
              <span
                className={`badge ${
                  dashboard.summary.monthlyDevCreditClaimed
                    ? "badge-success"
                    : "badge-warning"
                }`}
              >
                {dashboard.summary.monthlyDevCreditClaimed ? "本月已领取" : "待领取提醒"}
              </span>
            </div>
            <div className="kpi-value">
              ${dashboard.summary.monthlyDevCreditRemainingUsd.toFixed(2)}
            </div>
            <div className="kpi-meta">
              <span>{dashboard.summary.monthlyDevCreditCountdown}</span>
              <button
                type="button"
                className="btn btn-xs"
                disabled={busy}
                onClick={() => handleQuickAdjust("dev-program-credit", "toggle_claimed")}
              >
                {dashboard.summary.monthlyDevCreditClaimed ? "已领 ✓" : "一键标记已领"}
              </button>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-label">
              <span>AI 积分池 & Colab 算力</span>
              <span className="badge badge-neutral">AI Pro</span>
            </div>
            <div className="kpi-value">
              {dashboard.summary.aiCreditsRemaining.toLocaleString("zh-CN")}{" "}
              <span style={{ fontSize: 12, fontWeight: 500 }}>Cr</span>
            </div>
            <div className="kpi-meta">
              <span>Colab 剩余 {dashboard.summary.colabRemainingCu} CU</span>
              <span>共追踪 {dashboard.summary.totalItems} 项</span>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-label">
              <span>高危预警项</span>
              <span
                className={`badge ${
                  dashboard.summary.criticalCount > 0
                    ? "badge-danger"
                    : dashboard.summary.warningCount > 0
                      ? "badge-warning"
                      : "badge-success"
                }`}
              >
                {dashboard.summary.alertCount > 0
                  ? `${dashboard.summary.alertCount} 项需关注`
                  : "全部健康"}
              </span>
            </div>
            <div className="kpi-value">{dashboard.summary.alertCount}</div>
            <div className="kpi-meta">
              <span>高危（≥{dashboard.thresholds.criticalPercent}%）{dashboard.summary.criticalCount}</span>
              <span>警告（≥{dashboard.thresholds.warningPercent}%）{dashboard.summary.warningCount}</span>
            </div>
          </div>
        </section>
      )}

      {/* 分类标签页与搜索过滤 */}
      {dashboard && (
        <section className="filter-bar">
          <div className="tabs-scroll" role="tablist">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`tab-btn ${activeTab === tab.id ? "active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
                <span className="tab-count">{categoryCounts[tab.id]}</span>
              </button>
            ))}
          </div>

          <div className="filter-actions">
            <button
              type="button"
              className={`tab-btn synced-toggle-btn ${onlySynced ? "active" : ""}`}
              aria-pressed={onlySynced}
              onClick={toggleOnlySynced}
              title="隐藏无官方网页额度页的手动记账项，仅展示已同步的真实数据"
            >
              仅看实时同步
              <span className="tab-count">{liveSyncedCount}</span>
            </button>
            <div className="search-box">
              <SearchIcon className="search-icon" />
              <input
                type="search"
                className="search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索应用、积分、赠金..."
              />
            </div>
          </div>
        </section>
      )}

      {/* 主内容区域：卡片网格 */}
      {!dashboard ? (
        <div className="empty-state">
          {isConnected ? "正在从本地服务端加载 Google 额度数据..." : "正在连接 Antigravity MCP 宿主..."}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="empty-state">
          当前筛选条件下没有匹配的额度卡片，可清空搜索词
          {onlySynced ? "、关闭「仅看实时同步」以查看全部权益" : ""}或点击右上角「新增额度项」。
        </div>
      ) : (
        <main className="cards-grid">
          {filteredItems.map((item) => (
            <QuotaCard
              key={item.id}
              item={item}
              busy={busy}
              canOpenLinks={canOpenLinks}
              onQuickAdjust={handleQuickAdjust}
              onEdit={(target) => {
                setEditingItem(target);
                setShowItemModal(true);
              }}
              onOpenLink={handleOpenLink}
            />
          ))}
        </main>
      )}

      {/* 弹窗 1：新增 / 编辑配额项 */}
      {showItemModal && (
        <ItemModal
          initial={editingItem}
          busy={busy}
          onClose={() => {
            setShowItemModal(false);
            setEditingItem(null);
          }}
          onSave={handleSaveItem}
          onDelete={editingItem ? handleDeleteItem : undefined}
        />
      )}

      {/* 弹窗 2：快速导入 / 导出 */}
      {showImportModal && (
        <ImportModal
          busy={busy}
          onClose={() => setShowImportModal(false)}
          onRunImportExport={handleImportExport}
        />
      )}

      {/* 弹窗 3：设置与预设 */}
      {showSettingsModal && dashboard && (
        <SettingsModal
          plan={dashboard.summary.plan}
          gcp={dashboard.gcp}
          thresholds={dashboard.thresholds}
          bridge={dashboard.bridge}
          dataDirHint={dashboard.dataDirHint}
          busy={busy}
          onClose={() => setShowSettingsModal(false)}
          onApplyPreset={handleApplyPreset}
          onResetDemoData={handleResetDemoData}
          onSaveSettings={handleSaveSettings}
          onTestSync={handleSyncGcp}
        />
      )}
    </div>
  );
};
