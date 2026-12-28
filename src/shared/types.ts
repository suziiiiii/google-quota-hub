export type PlanTier = "free" | "ai_pro" | "ai_ultra";

export type CategoryId =
  | "credits_billing"
  | "gemini_api"
  | "dev_compute"
  | "ai_credits_media"
  | "ecosystem_storage";

export type DataSourceType = "api_sync" | "browser_sync" | "manual" | "local_import";

export type SyncCapability = "auto_web" | "shared_pool" | "local_client" | "manual_only";

export type ResetCycle =
  | "5h"
  | "daily"
  | "weekly"
  | "monthly"
  | "fixed_expiry"
  | "none";

export type AlertLevel = "normal" | "warning" | "critical";

export interface SecondaryWindow {
  label: string;
  used: number;
  limit: number;
  unit: string;
  cycle: ResetCycle;
  nextResetAt?: string;
}

export interface ApiRateLimits {
  tier: string;
  rpm: number;
  tpm: number;
  rpd: number;
  recentPeakRpm?: number;
}

export interface FamilyMemberShare {
  name: string;
  storageGb: number;
  creditsUsed: number;
}

export interface QuotaMetaMetric {
  label: string;
  value: string;
}

export interface QuotaItem {
  id: string;
  name: string;
  subtitle?: string;
  category: CategoryId;
  source: DataSourceType;
  unit: string;
  used: number;
  limit: number;
  step: number;
  cycle: ResetCycle;
  nextResetAt?: string;
  expiresAt?: string;
  secondaryWindow?: SecondaryWindow;
  officialUrl?: string;
  officialLinkLabel?: string;
  notes?: string;
  updatedAt: string;
  synced?: boolean;
  syncCapability?: SyncCapability;
  sharedPoolParentId?: string;
  statusNote?: string;
  // Special capability flags
  claimableMonthly?: boolean;
  claimedThisMonth?: boolean;
  claimedMonthKey?: string;
  syncTarget?: "gcp_monitoring" | "gcp_billing";
  rateLimits?: ApiRateLimits;
  metaMetrics?: QuotaMetaMetric[];
  familyMembers?: FamilyMemberShare[];
  isCustom?: boolean;
}

export interface GcpSyncConfigStored {
  enabled: boolean;
  projectId: string;
  billingAccountId: string;
  authMode: "adc" | "keyfile";
  keyFilePath: string;
  lastSyncAt?: string;
  lastSyncStatus?: "idle" | "ok" | "partial" | "degraded" | "error";
  lastSyncMessage?: string;
}

export interface GcpSyncConfigPublic {
  enabled: boolean;
  projectId: string;
  billingAccountId: string;
  authMode: "adc" | "keyfile";
  hasKeyFilePath: boolean;
  keyFilePathHint: string;
  lastSyncAt?: string;
  lastSyncStatus?: "idle" | "ok" | "partial" | "degraded" | "error";
  lastSyncMessage?: string;
}

export interface AlertThresholds {
  warningPercent: number;
  criticalPercent: number;
}

export interface BridgeConfigPublic {
  port: number;
  running: boolean;
  token: string;
  lastBrowserSyncAt?: string;
  lastBrowserSyncMessage?: string;
  syncedItemsCount: number;
}

export interface BrowserSyncItemUpdate {
  id: string;
  used?: number;
  remaining?: number;
  limit?: number;
  unit?: string;
  nextResetAt?: string;
  claimedThisMonth?: boolean;
  metaMetrics?: QuotaMetaMetric[];
  statusNote?: string;
  secondaryLabel?: string;
  secondaryUsed?: number;
  secondaryLimit?: number;
  secondaryUnit?: string;
  secondaryNextResetAt?: string;
  rateLimits?: Partial<ApiRateLimits>;
  notes?: string;
}

export interface BrowserSyncPayload {
  trigger?: string;
  items: BrowserSyncItemUpdate[];
}

export interface PersistedState {
  schemaVersion: number;
  plan: PlanTier;
  items: QuotaItem[];
  gcp: GcpSyncConfigStored;
  thresholds: AlertThresholds;
  bridgeMeta?: {
    lastBrowserSyncAt?: string;
    lastBrowserSyncMessage?: string;
  };
  updatedAt: string;
}

export interface ComputedQuotaItem extends QuotaItem {
  remaining: number;
  usagePercent: number;
  alertLevel: AlertLevel;
  countdownLabel: string;
  secondaryComputed?: {
    remaining: number;
    usagePercent: number;
    alertLevel: AlertLevel;
    countdownLabel: string;
  };
}

export interface DashboardSummary {
  plan: PlanTier;
  planLabel: string;
  totalItems: number;
  remainingCreditsUsd: number;
  totalCreditsUsd: number;
  monthlyDevCreditClaimed: boolean;
  monthlyDevCreditRemainingUsd: number;
  monthlyDevCreditCountdown: string;
  warningCount: number;
  criticalCount: number;
  alertCount: number;
  aiCreditsRemaining: number;
  colabRemainingCu: number;
  apiSyncedCount: number;
  lastUpdatedAt: string;
}

export interface DashboardPayload {
  summary: DashboardSummary;
  items: ComputedQuotaItem[];
  gcp: GcpSyncConfigPublic;
  thresholds: AlertThresholds;
  bridge: BridgeConfigPublic;
  dataDirHint: string;
}

export interface GcpSyncResult {
  status: "ok" | "partial" | "degraded" | "error";
  message: string;
  syncedAt: string;
  monitoring?: {
    ok: boolean;
    todayRequests?: number;
    recentPeakRpm?: number;
    detail: string;
  };
  billing?: {
    ok: boolean;
    billingEnabled?: boolean;
    billingAccountName?: string;
    monthlyBudgetUsd?: number;
    detail: string;
  };
  dashboard: DashboardPayload;
}

export interface ImportExportResult {
  mode: "export" | "import_json" | "parse_text";
  ok: boolean;
  message: string;
  updatedIds: string[];
  exportJson?: string;
  dashboard: DashboardPayload;
}
