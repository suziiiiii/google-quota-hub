import fs from "node:fs";
import { GoogleAuth } from "google-auth-library";
import type { GcpSyncResult } from "../shared/types.js";
import type { QuotaStore } from "./store.js";

interface TimeSeriesPoint {
  value?: {
    int64Value?: string;
    doubleValue?: number;
  };
}

interface TimeSeriesEntry {
  points?: TimeSeriesPoint[];
}

interface MonitoringResponse {
  timeSeries?: TimeSeriesEntry[];
  error?: { message?: string };
}

interface BillingInfoResponse {
  billingAccountName?: string;
  billingEnabled?: boolean;
  error?: { message?: string };
}

interface BudgetAmount {
  specifiedAmount?: {
    currencyCode?: string;
    units?: string;
    nanos?: number;
  };
}

interface BudgetItem {
  displayName?: string;
  amount?: BudgetAmount;
}

interface BudgetsListResponse {
  budgets?: BudgetItem[];
  error?: { message?: string };
}

function extractPointNumber(point: TimeSeriesPoint): number {
  if (point.value?.int64Value !== undefined) {
    const n = Number(point.value.int64Value);
    return Number.isFinite(n) ? n : 0;
  }
  if (typeof point.value?.doubleValue === "number") {
    return point.value.doubleValue;
  }
  return 0;
}

function budgetToUsd(budget: BudgetItem): number | undefined {
  const amt = budget.amount?.specifiedAmount;
  if (!amt) return undefined;
  const units = Number(amt.units ?? "0");
  const nanos = Number(amt.nanos ?? 0) / 1e9;
  const total = units + nanos;
  return Number.isFinite(total) && total > 0 ? Math.round(total * 100) / 100 : undefined;
}

async function fetchJsonWithToken<T>(
  url: string,
  accessToken: string,
  quotaProject?: string
): Promise<{ ok: boolean; status: number; data?: T; errorText?: string }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };
  if (quotaProject) {
    headers["x-goog-user-project"] = quotaProject;
  }

  const res = await fetch(url, { method: "GET", headers });
  const text = await res.text();
  if (!res.ok) {
    let parsedMsg = text;
    try {
      const j = JSON.parse(text) as { error?: { message?: string } };
      if (j.error?.message) parsedMsg = j.error.message;
    } catch {
      // keep raw text
    }
    return { ok: false, status: res.status, errorText: parsedMsg.slice(0, 260) };
  }
  try {
    return { ok: true, status: res.status, data: JSON.parse(text) as T };
  } catch (err) {
    return {
      ok: false,
      status: res.status,
      errorText: err instanceof Error ? err.message : "响应 JSON 解析失败",
    };
  }
}

export async function runGcpSync(store: QuotaStore): Promise<GcpSyncResult> {
  const syncedAt = new Date().toISOString();
  const cfg = store.getGcpConfigStored();

  if (!cfg.projectId) {
    const msg =
      "GCP API 同步未启用（Chrome 扩展自动同步通道正常运行）。如需拉取 Gemini API RPD/RPM，请在「设置」中填入 GCP Project ID 并完成 gcloud auth application-default login。";
    const dashboard = store.applyGcpSyncOutcome({
      status: "degraded",
      message: msg,
      syncedAt,
    });
    return { status: "degraded", message: msg, syncedAt, dashboard };
  }

  if (cfg.authMode === "keyfile") {
    if (!cfg.keyFilePath || !fs.existsSync(cfg.keyFilePath)) {
      const msg =
        "未找到指定的本地凭证 JSON 文件，已降级为手动模式。请检查文件路径或改用本地 ADC（gcloud auth application-default login）。";
      const dashboard = store.applyGcpSyncOutcome({
        status: "degraded",
        message: msg,
        syncedAt,
      });
      return { status: "degraded", message: msg, syncedAt, dashboard };
    }
  }

  let accessToken: string | null | undefined;
  try {
    const auth = new GoogleAuth({
      ...(cfg.authMode === "keyfile" && cfg.keyFilePath
        ? { keyFilename: cfg.keyFilePath }
        : {}),
      scopes: [
        "https://www.googleapis.com/auth/monitoring.read",
        "https://www.googleapis.com/auth/cloud-billing.readonly",
        "https://www.googleapis.com/auth/cloud-platform",
      ],
    });
    const client = await auth.getClient();
    const tokenResp = await client.getAccessToken();
    accessToken = typeof tokenResp === "string" ? tokenResp : tokenResp?.token;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const msg = `未检测到可用本地 GCP 凭证（已优雅降级为手动模式）。请运行 gcloud auth application-default login 或指定服务账号 JSON。详情：${detail.slice(0, 180)}`;
    console.error("[google-quota-hub] GCP Auth failed:", detail);
    const dashboard = store.applyGcpSyncOutcome({
      status: "degraded",
      message: msg,
      syncedAt,
    });
    return { status: "degraded", message: msg, syncedAt, dashboard };
  }

  if (!accessToken) {
    const msg = "GCP 凭证未返回有效 Access Token，已降级为手动模式。";
    const dashboard = store.applyGcpSyncOutcome({
      status: "degraded",
      message: msg,
      syncedAt,
    });
    return { status: "degraded", message: msg, syncedAt, dashboard };
  }

  // 1. Cloud Monitoring API v3: 统计 generativelanguage.googleapis.com 今日 RPD 与近期 RPM
  let monitoringResult: GcpSyncResult["monitoring"];
  let todayRequests: number | undefined;
  let recentPeakRpm: number | undefined;

  try {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const filter =
      'metric.type="serviceruntime.googleapis.com/api/request_count" AND resource.labels.service="generativelanguage.googleapis.com"';
    const qs = new URLSearchParams({
      filter,
      "interval.startTime": startOfDay.toISOString(),
      "interval.endTime": now.toISOString(),
      "aggregation.alignmentPeriod": "60s",
      "aggregation.perSeriesAligner": "ALIGN_SUM",
      "aggregation.crossSeriesReducer": "REDUCE_SUM",
    });

    const monitoringUrl = `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(
      cfg.projectId
    )}/timeSeries?${qs.toString()}`;

    const resp = await fetchJsonWithToken<MonitoringResponse>(
      monitoringUrl,
      accessToken,
      cfg.projectId
    );

    if (resp.ok && resp.data) {
      const series = resp.data.timeSeries ?? [];
      let sum = 0;
      let peak = 0;
      for (const ts of series) {
        for (const pt of ts.points ?? []) {
          const val = extractPointNumber(pt);
          sum += val;
          if (val > peak) peak = val;
        }
      }
      todayRequests = Math.round(sum);
      recentPeakRpm = Math.round(peak);
      monitoringResult = {
        ok: true,
        todayRequests,
        recentPeakRpm,
        detail: `Cloud Monitoring 同步成功：今日 Gemini API 请求 ${todayRequests} 次，峰值 ${recentPeakRpm} RPM`,
      };
    } else {
      monitoringResult = {
        ok: false,
        detail: `Cloud Monitoring API 返回 ${resp.status}：${resp.errorText ?? "请确认已启用 monitoring.googleapis.com 及 Monitoring Viewer 权限"}`,
      };
    }
  } catch (err) {
    monitoringResult = {
      ok: false,
      detail: `Cloud Monitoring 请求异常：${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // 2. Cloud Billing API v1 + Cloud Billing Budgets API v1
  let billingResult: GcpSyncResult["billing"];
  let monthlyBudgetUsd: number | undefined;
  let billingAccountName: string | undefined = cfg.billingAccountId
    ? cfg.billingAccountId.startsWith("billingAccounts/")
      ? cfg.billingAccountId
      : `billingAccounts/${cfg.billingAccountId}`
    : undefined;

  try {
    const billingInfoUrl = `https://cloudbilling.googleapis.com/v1/projects/${encodeURIComponent(
      cfg.projectId
    )}/billingInfo`;
    const infoResp = await fetchJsonWithToken<BillingInfoResponse>(
      billingInfoUrl,
      accessToken,
      cfg.projectId
    );

    if (infoResp.ok && infoResp.data) {
      if (infoResp.data.billingAccountName) {
        billingAccountName = infoResp.data.billingAccountName;
      }

      if (billingAccountName) {
        const budgetsUrl = `https://billingbudgets.googleapis.com/v1/${billingAccountName}/budgets`;
        const budgetsResp = await fetchJsonWithToken<BudgetsListResponse>(
          budgetsUrl,
          accessToken,
          cfg.projectId
        );

        if (budgetsResp.ok && budgetsResp.data) {
          const budgets = budgetsResp.data.budgets ?? [];
          for (const b of budgets) {
            const usd = budgetToUsd(b);
            if (usd !== undefined) {
              monthlyBudgetUsd = usd;
              break;
            }
          }
          billingResult = {
            ok: true,
            billingEnabled: Boolean(infoResp.data.billingEnabled),
            billingAccountName,
            monthlyBudgetUsd,
            detail:
              monthlyBudgetUsd !== undefined
                ? `Billing Budgets 同步成功：月度预算上限 $${monthlyBudgetUsd} USD`
                : `已关联 ${billingAccountName}，未检测到固定金额预算（可在 GCP 结算台创建 Budget）`,
          };
        } else {
          billingResult = {
            ok: false,
            billingEnabled: Boolean(infoResp.data.billingEnabled),
            billingAccountName,
            detail: `结算账号已识别（${billingAccountName}），但 Budgets API 返回 ${budgetsResp.status}：${budgetsResp.errorText ?? "需要 Billing Account Viewer 权限"}`,
          };
        }
      } else {
        billingResult = {
          ok: false,
          billingEnabled: false,
          detail: "该项目未绑定 Cloud Billing 结算账号。",
        };
      }
    } else {
      billingResult = {
        ok: false,
        detail: `Cloud Billing API 返回 ${infoResp.status}：${infoResp.errorText ?? "请确认已启用 cloudbilling.googleapis.com"}`,
      };
    }
  } catch (err) {
    billingResult = {
      ok: false,
      detail: `Cloud Billing 请求异常：${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const monOk = Boolean(monitoringResult?.ok);
  const billOk = Boolean(billingResult?.ok);
  const status: GcpSyncResult["status"] =
    monOk && billOk ? "ok" : monOk || billOk ? "partial" : "error";

  const messageParts = [monitoringResult?.detail, billingResult?.detail].filter(Boolean);
  const message = messageParts.join("；");

  const dashboard = store.applyGcpSyncOutcome({
    status,
    message,
    syncedAt,
    todayRequests,
    recentPeakRpm,
    monthlyBudgetUsd,
    billingAccountName,
  });

  return {
    status,
    message,
    syncedAt,
    monitoring: monitoringResult,
    billing: billingResult,
    dashboard,
  };
}
