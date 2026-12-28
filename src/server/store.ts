import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  AlertLevel,
  AlertThresholds,
  BridgeConfigPublic,
  BrowserSyncPayload,
  ComputedQuotaItem,
  DashboardPayload,
  DashboardSummary,
  GcpSyncConfigPublic,
  GcpSyncConfigStored,
  ImportExportResult,
  PersistedState,
  PlanTier,
  QuotaItem,
  QuotaMetaMetric,
  ResetCycle,
} from "../shared/types.js";
import {
  buildPresetItems,
  computeDefaultNextReset,
  DEFAULT_SYNC_CAPABILITIES,
  getMonthKey,
  PLAN_LABELS,
} from "./presets.js";

const SCHEMA_VERSION = 2;

function clampNumber(value: number, min = 0): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.round(value * 100) / 100);
}

function calcPercent(used: number, limit: number): number {
  if (limit <= 0) return used > 0 ? 100 : 0;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 1000) / 10));
}

function calcAlertLevel(percent: number, thresholds: AlertThresholds): AlertLevel {
  if (percent >= thresholds.criticalPercent) return "critical";
  if (percent >= thresholds.warningPercent) return "warning";
  return "normal";
}

function formatCountdown(
  cycle: ResetCycle,
  targetIso: string | undefined,
  now: Date
): string {
  if (cycle === "none") return "永久容量 · 无周期重置";
  if (!targetIso) {
    const map: Record<ResetCycle, string> = {
      "5h": "5 小时滑动窗口",
      daily: "每日重置",
      weekly: "每周滚动重置",
      monthly: "每月重置",
      fixed_expiry: "未设置到期日",
      none: "无重置",
    };
    return map[cycle];
  }
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return "时间待校准";

  const diffMs = targetMs - now.getTime();
  const prefix = cycle === "fixed_expiry" ? "到期剩余" : "重置倒计时";

  if (diffMs <= 0) {
    return cycle === "fixed_expiry" ? "已到期 · 请及时核查" : "已到达重置窗口";
  }

  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return `${prefix} ${days} 天 ${hours} 小时`;
  }
  if (hours > 0) {
    return `${prefix} ${hours} 小时 ${minutes} 分钟`;
  }
  return `${prefix} ${Math.max(1, minutes)} 分钟`;
}

function maskKeyPath(filePath: string): string {
  const trimmed = filePath.trim();
  if (!trimmed) return "";
  const base = path.basename(trimmed);
  return `...${path.sep}${base}`;
}

export class QuotaStore {
  private readonly dataDir: string;
  private readonly stateFile: string;
  private readonly tokenFile: string;
  private state: PersistedState;
  private stateMtimeMs = 0;
  private nekoQuotaMtimeMs = -1;
  private bridgeToken: string;
  private bridgePort = 47921;
  private bridgeRunning = false;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.stateFile = path.join(this.dataDir, "state.json");
    this.tokenFile = path.join(this.dataDir, "bridge-token.txt");
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.bridgeToken = this.loadOrCreateBridgeToken();
    this.state = this.loadOrInit();
  }

  private loadOrCreateBridgeToken(): string {
    try {
      if (fs.existsSync(this.tokenFile)) {
        const existing = fs.readFileSync(this.tokenFile, "utf-8").trim();
        if (existing.length >= 16) return existing;
      }
    } catch (err) {
      console.error("[google-quota-hub] Failed to read bridge-token.txt:", err);
    }
    const token = crypto.randomBytes(16).toString("hex");
    try {
      fs.writeFileSync(this.tokenFile, token, "utf-8");
    } catch (err) {
      console.error("[google-quota-hub] Failed to write bridge-token.txt:", err);
    }
    return token;
  }

  public getBridgeToken(): string {
    return this.bridgeToken;
  }

  public setBridgeRuntimeInfo(info: { port: number; running: boolean }): void {
    this.bridgePort = info.port;
    this.bridgeRunning = info.running;
  }

  private createInitialState(plan: PlanTier = "ai_pro"): PersistedState {
    const now = new Date();
    return {
      schemaVersion: SCHEMA_VERSION,
      plan,
      items: buildPresetItems(plan, now),
      gcp: {
        enabled: false,
        projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || "",
        billingAccountId: "",
        authMode: "adc",
        keyFilePath: "",
        lastSyncStatus: "idle",
        lastSyncMessage: "尚未同步（配置 GCP Project ID 后可拉取 Cloud Monitoring 与 Billing Budgets）",
      },
      thresholds: {
        warningPercent: 80,
        criticalPercent: 95,
      },
      bridgeMeta: {},
      updatedAt: now.toISOString(),
    };
  }

  private loadOrInit(): PersistedState {
    try {
      if (fs.existsSync(this.stateFile)) {
        const stat = fs.statSync(this.stateFile);
        const raw = fs.readFileSync(this.stateFile, "utf-8");
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (parsed && Array.isArray(parsed.items) && parsed.plan) {
          const fallback = this.createInitialState(parsed.plan);
          const isLegacyV1 = (parsed.schemaVersion ?? 1) < SCHEMA_VERSION;

          let items = parsed.items;
          if (isLegacyV1) {
            const cleanPresets = buildPresetItems(parsed.plan, new Date());
            const customItems = parsed.items.filter((i) => i.isCustom);
            items = [...cleanPresets, ...customItems];
          }

          let migratedMeta = false;
          items = items.map((item) => {
            let updated = item;
            const cap = DEFAULT_SYNC_CAPABILITIES[item.id];
            if (cap) {
              if (
                !updated.syncCapability ||
                (cap.sharedPoolParentId && !updated.sharedPoolParentId)
              ) {
                migratedMeta = true;
                updated = {
                  ...updated,
                  syncCapability: updated.syncCapability ?? cap.syncCapability,
                  ...(cap.sharedPoolParentId && !updated.sharedPoolParentId
                    ? { sharedPoolParentId: cap.sharedPoolParentId }
                    : {}),
                };
              }
            }
            if (
              updated.id === "gemini-web-flagship" &&
              (updated.officialUrl === "https://gemini.google.com/" ||
                updated.officialUrl === "https://gemini.google.com/app")
            ) {
              migratedMeta = true;
              return {
                ...updated,
                officialUrl: "https://gemini.google.com/usage",
                officialLinkLabel: "Gemini 用量限额",
              };
            }
            if (
              updated.id === "ai-studio-gemini-api" &&
              updated.officialUrl === "https://aistudio.google.com/"
            ) {
              migratedMeta = true;
              return {
                ...updated,
                officialUrl: "https://aistudio.google.com/rate-limit",
                officialLinkLabel: "AI Studio 速率限制",
              };
            }
            if (
              updated.id === "flow-music-credits" &&
              (updated.officialUrl === "https://flow.google.com/" ||
                updated.officialUrl === "https://www.flowmusic.app/profile")
            ) {
              migratedMeta = true;
              return {
                ...updated,
                officialUrl: "https://www.flowmusic.app/settings",
                officialLinkLabel: "Flow Music 积分设置",
              };
            }
            if (
              updated.id === "extra-ai-credits" &&
              updated.officialUrl === "https://one.google.com/"
            ) {
              migratedMeta = true;
              return {
                ...updated,
                officialUrl: "https://one.google.com/ai/activity",
                officialLinkLabel: "AI 点数明细",
              };
            }
            return updated;
          });

          const sharedRes = this.applySharedPoolLinkage(items);
          items = sharedRes.items;
          const localRes = this.applyLocalAntigravitySnapshot(items);
          items = localRes.items;

          const merged: PersistedState = {
            schemaVersion: SCHEMA_VERSION,
            plan: parsed.plan,
            items,
            gcp: { ...fallback.gcp, ...(parsed.gcp ?? {}) },
            thresholds: { ...fallback.thresholds, ...(parsed.thresholds ?? {}) },
            bridgeMeta: parsed.bridgeMeta ?? {},
            updatedAt: parsed.updatedAt ?? new Date().toISOString(),
          };
          this.rolloverMonthFlags(merged);
          this.stateMtimeMs = stat.mtimeMs;
          if (isLegacyV1 || migratedMeta || sharedRes.changed || localRes.changed) {
            this.persist(merged);
          }
          return merged;
        }
      }
    } catch (err) {
      console.error("[google-quota-hub] Failed to read state.json, reinitializing:", err);
    }

    const initial = this.createInitialState("ai_pro");
    this.persist(initial);
    return initial;
  }

  private rolloverMonthFlags(state: PersistedState): boolean {
    const now = new Date();
    const nowMs = now.getTime();
    const currentMonth = getMonthKey(now);
    const rollingCycles = new Set<ResetCycle>(["5h", "daily", "weekly", "monthly"]);
    let changed = false;
    for (const item of state.items) {
      if (item.claimableMonthly && item.claimedMonthKey !== currentMonth) {
        item.claimedMonthKey = currentMonth;
        item.claimedThisMonth = false;
        item.used = 0;
        item.nextResetAt = computeDefaultNextReset("monthly", now);
        changed = true;
      }

      if (rollingCycles.has(item.cycle) && item.nextResetAt) {
        const targetMs = Date.parse(item.nextResetAt);
        if (!Number.isNaN(targetMs) && targetMs <= nowMs) {
          item.nextResetAt = computeDefaultNextReset(item.cycle, now);
          if (item.source === "manual") {
            item.used = 0;
          }
          changed = true;
        }
      }

      if (
        item.secondaryWindow &&
        rollingCycles.has(item.secondaryWindow.cycle) &&
        item.secondaryWindow.nextResetAt
      ) {
        const secMs = Date.parse(item.secondaryWindow.nextResetAt);
        if (!Number.isNaN(secMs) && secMs <= nowMs) {
          item.secondaryWindow.nextResetAt = computeDefaultNextReset(
            item.secondaryWindow.cycle,
            now
          );
          if (item.source === "manual") {
            item.secondaryWindow.used = 0;
          }
          changed = true;
        }
      }
    }
    return changed;
  }

  private persist(nextState: PersistedState): void {
    nextState.updatedAt = new Date().toISOString();
    this.state = nextState;
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tempPath = `${this.stateFile}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(nextState, null, 2), "utf-8");
    fs.renameSync(tempPath, this.stateFile);
    try {
      this.stateMtimeMs = fs.statSync(this.stateFile).mtimeMs;
    } catch {
      // ignore stat failure
    }
  }

  public getRawState(): PersistedState {
    try {
      if (fs.existsSync(this.stateFile)) {
        const stat = fs.statSync(this.stateFile);
        if (stat.mtimeMs > this.stateMtimeMs) {
          this.state = this.loadOrInit();
        }
      }
    } catch {
      // ignore stat failure
    }
    if (this.rolloverMonthFlags(this.state)) {
      this.persist(this.state);
    }
    return this.state;
  }

  public getPublicBridgeConfig(): BridgeConfigPublic {
    const syncedItemsCount = this.state.items.filter(
      (i) => i.source === "browser_sync" && i.synced
    ).length;
    return {
      port: this.bridgePort,
      running: this.bridgeRunning,
      token: this.bridgeToken,
      lastBrowserSyncAt: this.state.bridgeMeta?.lastBrowserSyncAt,
      lastBrowserSyncMessage: this.state.bridgeMeta?.lastBrowserSyncMessage,
      syncedItemsCount,
    };
  }

  public getGcpConfigStored(): GcpSyncConfigStored {
    return { ...this.state.gcp };
  }

  public getPublicGcpConfig(): GcpSyncConfigPublic {
    return {
      enabled: this.state.gcp.enabled,
      projectId: this.state.gcp.projectId,
      billingAccountId: this.state.gcp.billingAccountId,
      authMode: this.state.gcp.authMode,
      hasKeyFilePath: this.state.gcp.keyFilePath.trim().length > 0,
      keyFilePathHint: maskKeyPath(this.state.gcp.keyFilePath),
      lastSyncAt: this.state.gcp.lastSyncAt,
      lastSyncStatus: this.state.gcp.lastSyncStatus,
      lastSyncMessage: this.state.gcp.lastSyncMessage,
    };
  }

  private applySharedPoolLinkage(items: QuotaItem[]): {
    items: QuotaItem[];
    changed: boolean;
  } {
    const byId = new Map(items.map((it) => [it.id, it]));
    let changed = false;

    const nextItems = items.map((item) => {
      if (item.syncCapability !== "shared_pool" || !item.sharedPoolParentId) {
        return item;
      }
      const parent = byId.get(item.sharedPoolParentId);
      if (!parent || parent.synced !== true || parent.source !== "browser_sync") {
        return item;
      }

      const nextSecondary = parent.secondaryWindow
        ? {
            label: "每周滚动上限",
            used: clampNumber(parent.secondaryWindow.used),
            limit: clampNumber(parent.secondaryWindow.limit),
            unit: parent.secondaryWindow.unit,
            cycle: parent.secondaryWindow.cycle,
            nextResetAt: parent.secondaryWindow.nextResetAt,
          }
        : item.secondaryWindow;

      const nextMetaMetrics: QuotaMetaMetric[] = [
        { label: "额度来源", value: "共享 Gemini 统一额度池" },
        ...(parent.metaMetrics ?? []),
      ];

      const nextStatusNote = `已并入 Gemini 网页端统一用量池（当前已用 ${parent.used}%${
        parent.secondaryWindow ? ` · 每周已用 ${parent.secondaryWindow.used}%` : ""
      }）`;

      const isSame =
        item.source === "browser_sync" &&
        item.synced === true &&
        item.unit === parent.unit &&
        item.used === parent.used &&
        item.limit === parent.limit &&
        item.nextResetAt === parent.nextResetAt &&
        item.statusNote === nextStatusNote &&
        item.updatedAt === parent.updatedAt &&
        JSON.stringify(item.secondaryWindow ?? null) === JSON.stringify(nextSecondary ?? null) &&
        JSON.stringify(item.metaMetrics ?? null) === JSON.stringify(nextMetaMetrics);

      if (isSame) return item;
      changed = true;
      return {
        ...item,
        source: "browser_sync" as const,
        synced: true,
        unit: parent.unit,
        used: parent.used,
        limit: parent.limit,
        nextResetAt: parent.nextResetAt,
        secondaryWindow: nextSecondary,
        metaMetrics: nextMetaMetrics,
        statusNote: nextStatusNote,
        updatedAt: parent.updatedAt,
      };
    });

    return { items: nextItems, changed };
  }

  private tryReadNekoQuotaSnapshot(): {
    planName?: string;
    updatedAtMs: number;
    gemini5hUsedPct?: number;
    gemini5hRemPct?: number;
    gemini5hResetMs?: number;
    geminiWkUsedPct?: number;
    geminiWkRemPct?: number;
    geminiWkResetMs?: number;
    claude5hRemPct?: number;
    claudeWkRemPct?: number;
  } | null {
    const filePath =
      process.env.QUOTA_HUB_NEKO_QUOTAS_PATH?.trim() ||
      path.join(
        os.homedir(),
        ".gemini",
        "config",
        "plugins",
        "gemini-neko-cockpit",
        "account_quotas.json"
      );
    try {
      if (!fs.existsSync(filePath)) {
        return null;
      }
      const stat = fs.statSync(filePath);
      if (stat.mtimeMs === this.nekoQuotaMtimeMs) {
        return null;
      }
      this.nekoQuotaMtimeMs = stat.mtimeMs;
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw) as {
        accounts?: Record<string, Record<string, unknown>>;
      };
      if (!parsed || typeof parsed.accounts !== "object" || !parsed.accounts) {
        return null;
      }
      // 严禁读取、存储或输出 email / userName 等 PII 字段，仅选取最新时间戳记录的数值字段
      let latest: Record<string, unknown> | null = null;
      let latestTs = -1;
      for (const acc of Object.values(parsed.accounts)) {
        if (!acc || typeof acc !== "object") continue;
        const ts = Number(acc.updatedAtMs) || 0;
        if (ts >= latestTs) {
          latestTs = ts;
          latest = acc;
        }
      }
      if (!latest) return null;

      const groups = Array.isArray(latest.groups) ? latest.groups : [];
      const findBucket = (groupKey: string, windowKind: string) => {
        const g = groups.find(
          (entry) =>
            entry &&
            typeof entry === "object" &&
            (entry as Record<string, unknown>).key === groupKey
        ) as Record<string, unknown> | undefined;
        if (!g || !Array.isArray(g.buckets)) return undefined;
        return g.buckets.find(
          (b) =>
            b &&
            typeof b === "object" &&
            (b as Record<string, unknown>).windowKind === windowKind
        ) as Record<string, unknown> | undefined;
      };

      const g5h = findBucket("gemini", "5h");
      const gWk = findBucket("gemini", "weekly");
      const c5h = findBucket("claude", "5h");
      const cWk = findBucket("claude", "weekly");

      const numOrUndef = (v: unknown): number | undefined =>
        typeof v === "number" && Number.isFinite(v) ? clampNumber(v) : undefined;

      const gemini5hUsedPct = numOrUndef(g5h?.usedPct);
      const gemini5hRemPct = numOrUndef(g5h?.remainingPct);
      const gemini5hResetMs = numOrUndef(g5h?.resetMs);
      const geminiWkUsedPct = numOrUndef(gWk?.usedPct);
      const geminiWkRemPct = numOrUndef(gWk?.remainingPct);
      const geminiWkResetMs = numOrUndef(gWk?.resetMs);

      if (gemini5hUsedPct === undefined && geminiWkUsedPct === undefined) {
        return null;
      }

      const rawPlan = typeof latest.planName === "string" ? latest.planName.trim() : "";
      const safePlan = rawPlan && rawPlan.length <= 32 ? rawPlan : undefined;

      return {
        planName: safePlan,
        updatedAtMs: latestTs > 0 ? latestTs : 0,
        gemini5hUsedPct,
        gemini5hRemPct,
        gemini5hResetMs,
        geminiWkUsedPct,
        geminiWkRemPct,
        geminiWkResetMs,
        claude5hRemPct: numOrUndef(c5h?.remainingPct),
        claudeWkRemPct: numOrUndef(cWk?.remainingPct),
      };
    } catch {
      return null;
    }
  }

  private applyLocalAntigravitySnapshot(items: QuotaItem[]): {
    items: QuotaItem[];
    changed: boolean;
  } {
    const snap = this.tryReadNekoQuotaSnapshot();
    if (!snap) return { items, changed: false };

    let changed = false;
    const nextItems = items.map((item) => {
      if (item.id !== "antigravity-quota") return item;

      const g5hUsed = snap.gemini5hUsedPct ?? (snap.gemini5hRemPct !== undefined ? clampNumber(100 - snap.gemini5hRemPct) : item.used);
      const g5hRem = snap.gemini5hRemPct ?? clampNumber(100 - g5hUsed);
      const gWkUsed = snap.geminiWkUsedPct ?? (snap.geminiWkRemPct !== undefined ? clampNumber(100 - snap.geminiWkRemPct) : item.secondaryWindow?.used ?? 0);
      const gWkRem = snap.geminiWkRemPct ?? clampNumber(100 - gWkUsed);

      const nextResetAt =
        snap.gemini5hResetMs && snap.gemini5hResetMs > 0
          ? new Date(snap.gemini5hResetMs).toISOString()
          : item.nextResetAt;
      const nextWkResetAt =
        snap.geminiWkResetMs && snap.geminiWkResetMs > 0
          ? new Date(snap.geminiWkResetMs).toISOString()
          : item.secondaryWindow?.nextResetAt;

      const metaMetrics: QuotaMetaMetric[] = [
        { label: "Gemini 5h 剩余", value: `${g5hRem}%` },
        { label: "Gemini 每周剩余", value: `${gWkRem}%` },
      ];
      if (snap.claude5hRemPct !== undefined) {
        metaMetrics.push({ label: "Claude/GPT 5h 剩余", value: `${snap.claude5hRemPct}%` });
      }
      if (snap.claudeWkRemPct !== undefined) {
        metaMetrics.push({ label: "Claude/GPT 每周剩余", value: `${snap.claudeWkRemPct}%` });
      }
      if (snap.planName) {
        metaMetrics.push({ label: "当前方案", value: snap.planName });
      }

      const nextSecondary = {
        label: "每周滚动上限",
        used: gWkUsed,
        limit: 100,
        unit: "%",
        cycle: "weekly" as const,
        nextResetAt: nextWkResetAt,
      };

      const nextStatusNote = `已自动读取本机 Antigravity 实时额度快照${
        snap.planName ? `（${snap.planName}）` : ""
      }：Gemini 5h 已用 ${g5hUsed}% · 每周已用 ${gWkUsed}%`;

      const nextUpdatedAt =
        snap.updatedAtMs > 0
          ? new Date(snap.updatedAtMs).toISOString()
          : new Date().toISOString();

      const isSame =
        item.source === "local_import" &&
        item.synced === true &&
        item.unit === "%" &&
        item.used === g5hUsed &&
        item.limit === 100 &&
        item.nextResetAt === nextResetAt &&
        item.statusNote === nextStatusNote &&
        JSON.stringify(item.secondaryWindow ?? null) === JSON.stringify(nextSecondary) &&
        JSON.stringify(item.metaMetrics ?? null) === JSON.stringify(metaMetrics);

      if (isSame) return item;
      changed = true;
      return {
        ...item,
        source: "local_import" as const,
        synced: true,
        unit: "%",
        used: g5hUsed,
        limit: 100,
        nextResetAt,
        secondaryWindow: nextSecondary,
        metaMetrics,
        statusNote: nextStatusNote,
        updatedAt: nextUpdatedAt,
      };
    });

    return { items: nextItems, changed };
  }

  public getDashboard(): DashboardPayload {
    const state = this.getRawState();
    const localRes = this.applyLocalAntigravitySnapshot(state.items);
    if (localRes.changed) {
      this.persist({ ...state, items: localRes.items });
    }
    const activeState = localRes.changed ? this.state : state;
    const now = new Date();

    const computedItems: ComputedQuotaItem[] = activeState.items.map((item) => {
      const targetIso =
        item.cycle === "fixed_expiry"
          ? item.expiresAt ?? item.nextResetAt
          : item.nextResetAt;
      const usagePercent = calcPercent(item.used, item.limit);
      const primaryAlert = calcAlertLevel(usagePercent, state.thresholds);

      let secondaryComputed: ComputedQuotaItem["secondaryComputed"];
      let effectiveAlert: AlertLevel = primaryAlert;

      if (item.secondaryWindow) {
        const secPct = calcPercent(item.secondaryWindow.used, item.secondaryWindow.limit);
        const secAlert = calcAlertLevel(secPct, state.thresholds);
        if (
          secAlert === "critical" ||
          (secAlert === "warning" && effectiveAlert === "normal")
        ) {
          effectiveAlert = secAlert;
        }
        secondaryComputed = {
          remaining: clampNumber(item.secondaryWindow.limit - item.secondaryWindow.used),
          usagePercent: secPct,
          alertLevel: secAlert,
          countdownLabel: formatCountdown(
            item.secondaryWindow.cycle,
            item.secondaryWindow.nextResetAt,
            now
          ),
        };
      }

      return {
        ...item,
        remaining: clampNumber(item.limit - item.used),
        usagePercent,
        alertLevel: effectiveAlert,
        countdownLabel: formatCountdown(item.cycle, targetIso, now),
        secondaryComputed,
      };
    });

    const usdItems = computedItems.filter((i) => i.unit.toUpperCase() === "USD");
    const remainingCreditsUsd = clampNumber(
      usdItems.reduce((sum, i) => sum + i.remaining, 0)
    );
    const totalCreditsUsd = clampNumber(
      usdItems.reduce((sum, i) => sum + i.limit, 0)
    );

    const devCredit = computedItems.find((i) => i.id === "dev-program-credit");
    const colabItem = computedItems.find((i) => i.id === "google-colab-cu");
    const creditPoolItems = computedItems.filter(
      (i) => i.category === "ai_credits_media" && i.unit === "Credits"
    );

    const warningCount = computedItems.filter((i) => i.alertLevel === "warning").length;
    const criticalCount = computedItems.filter((i) => i.alertLevel === "critical").length;

    const summary: DashboardSummary = {
      plan: state.plan,
      planLabel: PLAN_LABELS[state.plan],
      totalItems: computedItems.length,
      remainingCreditsUsd,
      totalCreditsUsd,
      monthlyDevCreditClaimed: Boolean(devCredit?.claimedThisMonth),
      monthlyDevCreditRemainingUsd: devCredit ? devCredit.remaining : 0,
      monthlyDevCreditCountdown: devCredit
        ? devCredit.countdownLabel
        : "本月未配置",
      warningCount,
      criticalCount,
      alertCount: warningCount + criticalCount,
      aiCreditsRemaining: clampNumber(
        creditPoolItems.reduce((sum, i) => sum + i.remaining, 0)
      ),
      colabRemainingCu: colabItem ? colabItem.remaining : 0,
      apiSyncedCount: computedItems.filter((i) => i.source === "api_sync").length,
      lastUpdatedAt: state.updatedAt,
    };

    return {
      summary,
      items: computedItems,
      gcp: this.getPublicGcpConfig(),
      thresholds: { ...state.thresholds },
      bridge: this.getPublicBridgeConfig(),
      dataDirHint: `...${path.sep}${path.basename(this.dataDir)}`,
    };
  }

  public upsertItem(input: Partial<QuotaItem> & { name: string; category: QuotaItem["category"]; unit: string; limit: number }): DashboardPayload {
    const nowIso = new Date().toISOString();
    const id =
      input.id && input.id.trim().length > 0
        ? input.id.trim()
        : `custom-${Date.now().toString(36)}`;

    const existingIdx = this.state.items.findIndex((i) => i.id === id);
    const existing = existingIdx >= 0 ? this.state.items[existingIdx] : undefined;
    const cycle: ResetCycle = input.cycle ?? existing?.cycle ?? "monthly";

    const nextItem: QuotaItem = {
      ...(existing ?? {}),
      id,
      name: input.name.trim(),
      subtitle: input.subtitle?.trim() ?? existing?.subtitle,
      category: input.category,
      source: input.source ?? existing?.source ?? "manual",
      unit: input.unit.trim(),
      used: clampNumber(input.used ?? existing?.used ?? 0),
      limit: clampNumber(input.limit),
      step: clampNumber(input.step ?? existing?.step ?? 1, 0.1),
      cycle,
      nextResetAt:
        input.nextResetAt !== undefined
          ? input.nextResetAt || undefined
          : existing?.nextResetAt ?? computeDefaultNextReset(cycle),
      expiresAt:
        input.expiresAt !== undefined
          ? input.expiresAt || undefined
          : existing?.expiresAt,
      secondaryWindow:
        input.secondaryWindow !== undefined
          ? input.secondaryWindow
          : existing?.secondaryWindow,
      officialUrl:
        input.officialUrl !== undefined
          ? input.officialUrl.trim() || undefined
          : existing?.officialUrl,
      officialLinkLabel:
        input.officialLinkLabel !== undefined
          ? input.officialLinkLabel.trim() || undefined
          : existing?.officialLinkLabel,
      notes: input.notes !== undefined ? input.notes.trim() : existing?.notes,
      claimableMonthly: input.claimableMonthly ?? existing?.claimableMonthly,
      claimedThisMonth: input.claimedThisMonth ?? existing?.claimedThisMonth,
      claimedMonthKey: existing?.claimedMonthKey ?? getMonthKey(),
      syncTarget: existing?.syncTarget,
      rateLimits: input.rateLimits ?? existing?.rateLimits,
      metaMetrics: input.metaMetrics ?? existing?.metaMetrics,
      familyMembers: input.familyMembers ?? existing?.familyMembers,
      isCustom: existing ? existing.isCustom : true,
      synced: true,
      updatedAt: nowIso,
    };

    const nextItems = [...this.state.items];
    if (existingIdx >= 0) {
      nextItems[existingIdx] = nextItem;
    } else {
      nextItems.push(nextItem);
    }

    this.persist({ ...this.state, items: nextItems });
    return this.getDashboard();
  }

  public deleteItem(id: string): DashboardPayload {
    const nextItems = this.state.items.filter((i) => i.id !== id);
    this.persist({ ...this.state, items: nextItems });
    return this.getDashboard();
  }

  public quickAdjust(params: {
    id: string;
    action:
      | "increment"
      | "decrement"
      | "set_used"
      | "set_remaining"
      | "reset_cycle"
      | "toggle_claimed"
      | "set_secondary_used";
    amount?: number;
  }): DashboardPayload {
    const now = new Date();
    const nowIso = now.toISOString();
    const nextItems = this.state.items.map((item) => {
      if (item.id !== params.id) return item;
      const updated: QuotaItem = { ...item, synced: true, updatedAt: nowIso };
      const delta = params.amount ?? item.step ?? 1;

      switch (params.action) {
        case "increment":
          updated.used = clampNumber(item.used + delta);
          if (item.secondaryWindow) {
            updated.secondaryWindow = {
              ...item.secondaryWindow,
              used: clampNumber(item.secondaryWindow.used + delta),
            };
          }
          break;
        case "decrement":
          updated.used = clampNumber(item.used - delta);
          if (item.secondaryWindow) {
            updated.secondaryWindow = {
              ...item.secondaryWindow,
              used: clampNumber(item.secondaryWindow.used - delta),
            };
          }
          break;
        case "set_used":
          updated.used = clampNumber(params.amount ?? 0);
          break;
        case "set_remaining":
          updated.used = clampNumber(item.limit - (params.amount ?? 0));
          break;
        case "reset_cycle":
          updated.used = 0;
          updated.nextResetAt = computeDefaultNextReset(item.cycle, now);
          if (item.secondaryWindow && item.secondaryWindow.cycle === item.cycle) {
            updated.secondaryWindow = {
              ...item.secondaryWindow,
              used: 0,
              nextResetAt: computeDefaultNextReset(item.secondaryWindow.cycle, now),
            };
          }
          break;
        case "toggle_claimed":
          updated.claimedThisMonth = !item.claimedThisMonth;
          updated.claimedMonthKey = getMonthKey(now);
          break;
        case "set_secondary_used":
          if (item.secondaryWindow) {
            updated.secondaryWindow = {
              ...item.secondaryWindow,
              used: clampNumber(params.amount ?? 0),
            };
          }
          break;
      }

      return updated;
    });

    this.persist({ ...this.state, items: nextItems });
    return this.getDashboard();
  }

  public applyPlanPreset(plan: PlanTier, keepCustomItems = true): DashboardPayload {
    const presetItems = buildPresetItems(plan, new Date());
    const customItems = keepCustomItems
      ? this.state.items.filter((i) => i.isCustom)
      : [];

    this.persist({
      ...this.state,
      plan,
      items: [...presetItems, ...customItems],
    });
    return this.getDashboard();
  }

  public resetAllUsageToZero(): DashboardPayload {
    const now = new Date();
    const nowIso = now.toISOString();
    const nextItems = this.state.items.map((item) => ({
      ...item,
      used: 0,
      synced: false,
      statusNote: undefined,
      claimedThisMonth: item.claimableMonthly ? false : item.claimedThisMonth,
      secondaryWindow: item.secondaryWindow
        ? { ...item.secondaryWindow, used: 0 }
        : undefined,
      updatedAt: nowIso,
    }));

    this.persist({
      ...this.state,
      items: nextItems,
      bridgeMeta: {
        ...this.state.bridgeMeta,
        lastBrowserSyncMessage: "已清空全部演示/历史用量，等待重新同步真实数据",
      },
    });
    return this.getDashboard();
  }

  public applyBrowserSync(payload: BrowserSyncPayload): {
    ok: boolean;
    updatedIds: string[];
    message: string;
    syncedAt: string;
    dashboard: DashboardPayload;
  } {
    const nowIso = new Date().toISOString();
    const updateMap = new Map(payload.items.map((u) => [u.id, u]));
    const updatedIds: string[] = [];

    const nextItems = this.state.items.map((item) => {
      const u = updateMap.get(item.id);
      if (!u) return item;

      updatedIds.push(item.id);
      const nextLimit =
        typeof u.limit === "number" && Number.isFinite(u.limit) && u.limit >= 0
          ? clampNumber(u.limit)
          : item.limit;

      let nextUsed = item.used;
      if (typeof u.used === "number" && Number.isFinite(u.used)) {
        nextUsed = clampNumber(u.used);
      } else if (typeof u.remaining === "number" && Number.isFinite(u.remaining)) {
        nextUsed = clampNumber(nextLimit - u.remaining);
      }

      const validPrimaryReset =
        typeof u.nextResetAt === "string" && !Number.isNaN(Date.parse(u.nextResetAt))
          ? u.nextResetAt
          : item.nextResetAt;

      const validSecondaryReset =
        typeof u.secondaryNextResetAt === "string" &&
        !Number.isNaN(Date.parse(u.secondaryNextResetAt))
          ? u.secondaryNextResetAt
          : undefined;

      const hasSecondaryUpdate =
        typeof u.secondaryUsed === "number" ||
        typeof u.secondaryLimit === "number" ||
        typeof u.secondaryUnit === "string" ||
        typeof u.secondaryLabel === "string" ||
        validSecondaryReset !== undefined;

      const nextSecondary = hasSecondaryUpdate
        ? {
            label:
              (typeof u.secondaryLabel === "string" && u.secondaryLabel.trim()) ||
              item.secondaryWindow?.label ||
              "每周限额",
            used:
              typeof u.secondaryUsed === "number"
                ? clampNumber(u.secondaryUsed)
                : (item.secondaryWindow?.used ?? 0),
            limit:
              typeof u.secondaryLimit === "number"
                ? clampNumber(u.secondaryLimit)
                : (item.secondaryWindow?.limit ?? 100),
            unit:
              typeof u.secondaryUnit === "string" && u.secondaryUnit.trim().length > 0
                ? u.secondaryUnit.trim()
                : (item.secondaryWindow?.unit ?? "%"),
            cycle: item.secondaryWindow?.cycle ?? ("weekly" as const),
            nextResetAt: validSecondaryReset ?? item.secondaryWindow?.nextResetAt,
          }
        : item.secondaryWindow;

      const nextRateLimits = u.rateLimits
        ? {
            tier: u.rateLimits.tier ?? item.rateLimits?.tier ?? "Tier 1",
            rpm:
              typeof u.rateLimits.rpm === "number"
                ? clampNumber(u.rateLimits.rpm)
                : (item.rateLimits?.rpm ?? 0),
            tpm:
              typeof u.rateLimits.tpm === "number"
                ? clampNumber(u.rateLimits.tpm)
                : (item.rateLimits?.tpm ?? 0),
            rpd:
              typeof u.rateLimits.rpd === "number"
                ? clampNumber(u.rateLimits.rpd)
                : (item.rateLimits?.rpd ?? 0),
            recentPeakRpm:
              typeof u.rateLimits.recentPeakRpm === "number"
                ? clampNumber(u.rateLimits.recentPeakRpm)
                : item.rateLimits?.recentPeakRpm,
          }
        : item.rateLimits;

      return {
        ...item,
        source: "browser_sync" as const,
        synced: true,
        used: nextUsed,
        limit: nextLimit,
        unit:
          typeof u.unit === "string" && u.unit.trim().length > 0
            ? u.unit.trim()
            : item.unit,
        nextResetAt: validPrimaryReset,
        claimedThisMonth:
          typeof u.claimedThisMonth === "boolean"
            ? u.claimedThisMonth
            : item.claimedThisMonth,
        rateLimits: nextRateLimits,
        metaMetrics: u.metaMetrics ?? item.metaMetrics,
        statusNote: u.statusNote !== undefined ? u.statusNote : item.statusNote,
        notes: u.notes !== undefined ? u.notes : item.notes,
        secondaryWindow: nextSecondary,
        updatedAt: nowIso,
      };
    });

    const linkedRes = this.applySharedPoolLinkage(nextItems);
    const finalItems = linkedRes.items;

    const triggerLabel = payload.trigger ? `（${payload.trigger}）` : "";
    const totalBrowserSynced = finalItems.filter(
      (i) => i.source === "browser_sync" && i.synced
    ).length;
    const message =
      updatedIds.length > 0
        ? `浏览器扩展本次更新 ${updatedIds.length} 项（共已同步 ${totalBrowserSynced} 项真实数据）${triggerLabel}`
        : `收到浏览器同步请求，但未匹配到可更新的额度项${triggerLabel}`;

    this.persist({
      ...this.state,
      items: finalItems,
      bridgeMeta: {
        lastBrowserSyncAt: nowIso,
        lastBrowserSyncMessage: message,
      },
    });

    return {
      ok: true,
      updatedIds,
      message,
      syncedAt: nowIso,
      dashboard: this.getDashboard(),
    };
  }

  public saveSettings(params: {
    gcp?: {
      enabled?: boolean;
      projectId?: string;
      billingAccountId?: string;
      authMode?: "adc" | "keyfile";
      keyFilePath?: string;
    };
    thresholds?: Partial<AlertThresholds>;
  }): DashboardPayload {
    const nextGcp: GcpSyncConfigStored = {
      ...this.state.gcp,
      ...(params.gcp?.enabled !== undefined ? { enabled: params.gcp.enabled } : {}),
      ...(params.gcp?.projectId !== undefined
        ? { projectId: params.gcp.projectId.trim() }
        : {}),
      ...(params.gcp?.billingAccountId !== undefined
        ? { billingAccountId: params.gcp.billingAccountId.trim() }
        : {}),
      ...(params.gcp?.authMode !== undefined ? { authMode: params.gcp.authMode } : {}),
      // 仅当用户显式传入非空路径，或切换为 adc 时更新路径，避免前端脱敏展示覆盖已有密钥路径
      ...(params.gcp?.authMode === "adc"
        ? { keyFilePath: "" }
        : params.gcp?.keyFilePath !== undefined && params.gcp.keyFilePath.trim().length > 0
          ? { keyFilePath: params.gcp.keyFilePath.trim() }
          : {}),
    };

    const warn = clampNumber(
      params.thresholds?.warningPercent ?? this.state.thresholds.warningPercent,
      10
    );
    const crit = clampNumber(
      params.thresholds?.criticalPercent ?? this.state.thresholds.criticalPercent,
      Math.min(99, warn + 5)
    );

    this.persist({
      ...this.state,
      gcp: nextGcp,
      thresholds: {
        warningPercent: Math.min(95, warn),
        criticalPercent: Math.min(100, Math.max(warn + 1, crit)),
      },
    });
    return this.getDashboard();
  }

  public applyGcpSyncOutcome(outcome: {
    status: GcpSyncConfigStored["lastSyncStatus"];
    message: string;
    syncedAt: string;
    todayRequests?: number;
    recentPeakRpm?: number;
    monthlyBudgetUsd?: number;
    billingAccountName?: string;
  }): DashboardPayload {
    const nowIso = outcome.syncedAt;
    const nextItems = this.state.items.map((item) => {
      if (item.syncTarget === "gcp_monitoring" && outcome.todayRequests !== undefined) {
        return {
          ...item,
          source: "api_sync" as const,
          synced: true,
          used: clampNumber(outcome.todayRequests),
          rateLimits: item.rateLimits
            ? {
                ...item.rateLimits,
                recentPeakRpm: outcome.recentPeakRpm ?? item.rateLimits.recentPeakRpm,
              }
            : undefined,
          updatedAt: nowIso,
        };
      }
      if (item.syncTarget === "gcp_billing" && outcome.monthlyBudgetUsd !== undefined) {
        return {
          ...item,
          source: "api_sync" as const,
          synced: true,
          limit: clampNumber(outcome.monthlyBudgetUsd),
          notes: `已关联 ${outcome.billingAccountName ?? "GCP 结算账号"}（Cloud Billing Budgets API 同步月度预算上限）`,
          updatedAt: nowIso,
        };
      }
      return item;
    });

    const nextGcp: GcpSyncConfigStored = {
      ...this.state.gcp,
      lastSyncAt: nowIso,
      lastSyncStatus: outcome.status,
      lastSyncMessage: outcome.message,
      ...(outcome.billingAccountName && !this.state.gcp.billingAccountId
        ? { billingAccountId: outcome.billingAccountName.replace(/^billingAccounts\//, "") }
        : {}),
    };

    this.persist({ ...this.state, items: nextItems, gcp: nextGcp });
    return this.getDashboard();
  }

  public importExport(params: {
    mode: "export" | "import_json" | "parse_text";
    payload?: string;
  }): ImportExportResult {
    if (params.mode === "export") {
      const safeExport = {
        schemaVersion: SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        plan: this.state.plan,
        thresholds: this.state.thresholds,
        gcp: {
          enabled: this.state.gcp.enabled,
          projectId: this.state.gcp.projectId,
          billingAccountId: this.state.gcp.billingAccountId,
          authMode: this.state.gcp.authMode,
        },
        items: this.state.items,
      };
      return {
        mode: "export",
        ok: true,
        message: `已导出当前 ${this.state.items.length} 条配额配置（已自动剔除本地密钥路径）`,
        updatedIds: [],
        exportJson: JSON.stringify(safeExport, null, 2),
        dashboard: this.getDashboard(),
      };
    }

    const text = (params.payload ?? "").trim();
    if (!text) {
      return {
        mode: params.mode,
        ok: false,
        message: "请输入要导入的 JSON 或官方页面用量文本。",
        updatedIds: [],
        dashboard: this.getDashboard(),
      };
    }

    if (params.mode === "import_json") {
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        const nowIso = new Date().toISOString();

        // 1) 完整备份导入
        if (Array.isArray(parsed.items)) {
          const validItems = parsed.items.filter(
            (i): i is QuotaItem =>
              typeof i === "object" &&
              i !== null &&
              typeof (i as QuotaItem).id === "string" &&
              typeof (i as QuotaItem).name === "string"
          );
          if (validItems.length === 0) {
            return {
              mode: "import_json",
              ok: false,
              message: "JSON 中未找到有效的 items 列表。",
              updatedIds: [],
              dashboard: this.getDashboard(),
            };
          }
          const plan =
            parsed.plan === "free" || parsed.plan === "ai_pro" || parsed.plan === "ai_ultra"
              ? parsed.plan
              : this.state.plan;
          this.persist({
            ...this.state,
            plan,
            items: validItems.map((item) => ({ ...item, updatedAt: nowIso })),
          });
          return {
            mode: "import_json",
            ok: true,
            message: `已成功恢复 ${validItems.length} 条配额记录。`,
            updatedIds: validItems.map((i) => i.id),
            dashboard: this.getDashboard(),
          };
        }

        // 2) Antigravity / 局部用量统计 JSON 导入
        const updatedIds: string[] = [];
        const nextItems = this.state.items.map((item) => {
          if (
            item.id === "antigravity-quota" &&
            typeof parsed.antigravity === "object" &&
            parsed.antigravity !== null
          ) {
            const ag = parsed.antigravity as Record<string, unknown>;
            updatedIds.push(item.id);
            return {
              ...item,
              source: "local_import" as const,
              used:
                typeof ag.window5hUsed === "number" ? clampNumber(ag.window5hUsed) : item.used,
              limit:
                typeof ag.window5hLimit === "number"
                  ? clampNumber(ag.window5hLimit)
                  : item.limit,
              secondaryWindow: item.secondaryWindow
                ? {
                    ...item.secondaryWindow,
                    used:
                      typeof ag.weeklyUsed === "number"
                        ? clampNumber(ag.weeklyUsed)
                        : item.secondaryWindow.used,
                    limit:
                      typeof ag.weeklyLimit === "number"
                        ? clampNumber(ag.weeklyLimit)
                        : item.secondaryWindow.limit,
                  }
                : item.secondaryWindow,
              updatedAt: nowIso,
            };
          }
          if (typeof parsed[item.id] === "number") {
            updatedIds.push(item.id);
            return {
              ...item,
              source: "local_import" as const,
              used: clampNumber(parsed[item.id] as number),
              updatedAt: nowIso,
            };
          }
          return item;
        });

        if (updatedIds.length === 0) {
          return {
            mode: "import_json",
            ok: false,
            message: "JSON 解析成功，但未匹配到任何已知配额项 ID 或 antigravity 统计字段。",
            updatedIds: [],
            dashboard: this.getDashboard(),
          };
        }

        this.persist({ ...this.state, items: nextItems });
        return {
          mode: "import_json",
          ok: true,
          message: `已从本地 JSON 更新 ${updatedIds.length} 项用量。`,
          updatedIds,
          dashboard: this.getDashboard(),
        };
      } catch (err) {
        return {
          mode: "import_json",
          ok: false,
          message: `JSON 格式无效：${err instanceof Error ? err.message : String(err)}`,
          updatedIds: [],
          dashboard: this.getDashboard(),
        };
      }
    }

    // parse_text: 智能解析粘贴的官方页面用量文本
    const nowIso = new Date().toISOString();
    const updatedIds: string[] = [];
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const nextItems = this.state.items.map((item) => ({ ...item }));

    const matchRules: Array<{
      id: string;
      keywords: RegExp;
      isRemainingDefault?: boolean;
    }> = [
      { id: "dev-program-credit", keywords: /(developer program|每月\s*\$?10|\$10\s*赠金|月度赠金)/i },
      { id: "gcp-credits-billing", keywords: /(gcp|google cloud|cloud\s*billing|云账单|通用赠金)/i },
      { id: "google-colab-cu", keywords: /(colab|compute\s*units?|算力单元|\bcu\b)/i },
      { id: "flow-music-credits", keywords: /(flow\s*music|音乐积分)/i },
      { id: "flow-credits", keywords: /(flow\s*credits?|flow\s*积分)/i },
      { id: "extra-ai-credits", keywords: /(extra\s*usage|extra\s*credits?|补充.*积分)/i },
      { id: "google-one-storage", keywords: /(google\s*one|云端存储|已使用.*\b(gb|tb)\b|storage)/i },
      { id: "gemini-notebook", keywords: /(notebooklm|gemini\s*notebook|audio\s*overviews?)/i },
      { id: "jules-tasks", keywords: /\bjules\b/i },
      { id: "antigravity-quota", keywords: /\bantigravity\b/i },
      { id: "ai-studio-gemini-api", keywords: /(ai\s*studio|gemini\s*api|\brpd\b)/i },
      { id: "gemini-deep-research", keywords: /(deep\s*research|深度研究)/i },
      { id: "gemini-web-flagship", keywords: /(gemini\s*(网页|web|pro|旗舰))/i },
    ];

    for (const line of lines) {
      const rule = matchRules.find((r) => r.keywords.test(line));
      if (!rule) continue;
      const target = nextItems.find((i) => i.id === rule.id);
      if (!target) continue;

      const isRemaining = /(剩余|remaining|left|可用|available)/i.test(line);

      // 形如 142.5 / 200 或 680 GB / 2 TB
      const ratioMatch = line.match(
        /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|USD|\$)?\s*\/\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|USD|\$)?/i
      );
      if (ratioMatch) {
        let first = Number(ratioMatch[1].replace(/,/g, ""));
        let second = Number(ratioMatch[3].replace(/,/g, ""));
        const unit1 = (ratioMatch[2] || "").toUpperCase();
        const unit2 = (ratioMatch[4] || "").toUpperCase();
        if (target.unit.toUpperCase() === "GB") {
          if (unit1 === "TB") first *= 1024;
          if (unit2 === "TB") second *= 1024;
        }
        target.limit = clampNumber(second);
        target.used = isRemaining ? clampNumber(second - first) : clampNumber(first);
        target.source = "local_import";
        target.updatedAt = nowIso;
        if (!updatedIds.includes(target.id)) updatedIds.push(target.id);
        continue;
      }

      // 单值提取：如 "剩余 $7.20" 或 "已用 65 CU"
      const singleMatch = line.match(/(?:\$)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|USD|CU|Credits?)?/i);
      if (singleMatch) {
        let val = Number(singleMatch[1].replace(/,/g, ""));
        if (target.unit.toUpperCase() === "GB" && (singleMatch[2] || "").toUpperCase() === "TB") {
          val *= 1024;
        }
        target.used = isRemaining ? clampNumber(target.limit - val) : clampNumber(val);
        target.source = "local_import";
        target.updatedAt = nowIso;
        if (!updatedIds.includes(target.id)) updatedIds.push(target.id);
      }
    }

    if (updatedIds.length === 0) {
      return {
        mode: "parse_text",
        ok: false,
        message:
          "未识别到可匹配的用量行。示例格式：\nColab Compute Units: 137.5 / 200\nFlow Credits 剩余 620 / 1000\nDeveloper Program 赠金 剩余 $7.20\nGoogle One 已使用 684 GB / 2 TB",
        updatedIds: [],
        dashboard: this.getDashboard(),
      };
    }

    this.persist({ ...this.state, items: nextItems });
    return {
      mode: "parse_text",
      ok: true,
      message: `智能解析成功，已更新 ${updatedIds.length} 项（已标记为「本地导入」）。`,
      updatedIds,
      dashboard: this.getDashboard(),
    };
  }
}
