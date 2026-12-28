import type { PlanTier, QuotaItem, SyncCapability } from "../shared/types.js";

export const DEFAULT_SYNC_CAPABILITIES: Record<
  string,
  { syncCapability: SyncCapability; sharedPoolParentId?: string }
> = {
  "dev-program-credit": { syncCapability: "auto_web" },
  "gcp-credits-billing": { syncCapability: "auto_web" },
  "gemini-web-flagship": { syncCapability: "auto_web" },
  "gemini-deep-research": {
    syncCapability: "shared_pool",
    sharedPoolParentId: "gemini-web-flagship",
  },
  "gemini-media-gen": {
    syncCapability: "shared_pool",
    sharedPoolParentId: "gemini-web-flagship",
  },
  "ai-studio-gemini-api": { syncCapability: "auto_web" },
  "antigravity-quota": { syncCapability: "local_client" },
  "google-colab-cu": { syncCapability: "auto_web" },
  "jules-tasks": { syncCapability: "auto_web" },
  "android-studio-gemini": { syncCapability: "manual_only" },
  "flow-credits": { syncCapability: "auto_web" },
  "flow-music-credits": { syncCapability: "auto_web" },
  "extra-ai-credits": { syncCapability: "auto_web" },
  "photos-ai-creation": { syncCapability: "manual_only" },
  "gemini-notebook": { syncCapability: "auto_web" },
  "chrome-auto-browse": { syncCapability: "manual_only" },
  "workspace-gemini": { syncCapability: "manual_only" },
  "google-one-storage": { syncCapability: "auto_web" },
  "google-one-family-pool": { syncCapability: "auto_web" },
};

export function getMonthKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function computeDefaultNextReset(
  cycle: QuotaItem["cycle"],
  now = new Date()
): string | undefined {
  const d = new Date(now.getTime());
  switch (cycle) {
    case "5h":
      d.setTime(d.getTime() + 5 * 60 * 60 * 1000);
      return d.toISOString();
    case "daily":
      d.setHours(24, 0, 0, 0);
      return d.toISOString();
    case "weekly": {
      const daysUntilMonday = (8 - d.getDay()) % 7 || 7;
      d.setDate(d.getDate() + daysUntilMonday);
      d.setHours(0, 0, 0, 0);
      return d.toISOString();
    }
    case "monthly": {
      const nextMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0);
      return nextMonth.toISOString();
    }
    case "fixed_expiry": {
      const future = new Date(d.getFullYear(), d.getMonth() + 3, d.getDate(), 23, 59, 59, 0);
      return future.toISOString();
    }
    case "none":
    default:
      return undefined;
  }
}

export const PLAN_LABELS: Record<PlanTier, string> = {
  free: "Google Free（免费版）",
  ai_pro: "Google AI Pro",
  ai_ultra: "Google AI Ultra",
};

interface TierScale {
  devCreditUsd: number;
  gcpCreditUsd: number;
  gemini5hLimit: number;
  geminiWeeklyLimit: number;
  deepResearch5h: number;
  deepResearchWeekly: number;
  mediaGen5h: number;
  mediaGenWeekly: number;
  apiRpd: number;
  apiRpm: number;
  apiTpm: number;
  apiTierLabel: string;
  antigravity5h: number;
  antigravityWeekly: number;
  colabCu: number;
  julesDaily: number;
  androidStudioMonthly: number;
  flowCredits: number;
  flowMusicCredits: number;
  extraCredits: number;
  photosAiMonthly: number;
  notebookAudioDaily: number;
  notebookMaxBooks: number;
  notebookMaxSources: number;
  chromeAutoWeekly: number;
  workspaceMonthly: number;
  storageGb: number;
  familyCredits: number;
}

const TIER_SCALES: Record<PlanTier, TierScale> = {
  free: {
    devCreditUsd: 0,
    gcpCreditUsd: 300,
    gemini5hLimit: 15,
    geminiWeeklyLimit: 70,
    deepResearch5h: 2,
    deepResearchWeekly: 5,
    mediaGen5h: 5,
    mediaGenWeekly: 25,
    apiRpd: 250,
    apiRpm: 10,
    apiTpm: 250_000,
    apiTierLabel: "Free Tier",
    antigravity5h: 20,
    antigravityWeekly: 100,
    colabCu: 0,
    julesDaily: 15,
    androidStudioMonthly: 200,
    flowCredits: 100,
    flowMusicCredits: 1000,
    extraCredits: 0,
    photosAiMonthly: 15,
    notebookAudioDaily: 3,
    notebookMaxBooks: 100,
    notebookMaxSources: 50,
    chromeAutoWeekly: 10,
    workspaceMonthly: 30,
    storageGb: 15,
    familyCredits: 0,
  },
  ai_pro: {
    devCreditUsd: 10,
    gcpCreditUsd: 300,
    gemini5hLimit: 100,
    geminiWeeklyLimit: 500,
    deepResearch5h: 10,
    deepResearchWeekly: 40,
    mediaGen5h: 25,
    mediaGenWeekly: 120,
    apiRpd: 1500,
    apiRpm: 15,
    apiTpm: 1_000_000,
    apiTierLabel: "AI Pro / Pay-as-you-go",
    antigravity5h: 120,
    antigravityWeekly: 600,
    colabCu: 200,
    julesDaily: 60,
    androidStudioMonthly: 1000,
    flowCredits: 1000,
    flowMusicCredits: 10000,
    extraCredits: 2500,
    photosAiMonthly: 100,
    notebookAudioDaily: 20,
    notebookMaxBooks: 500,
    notebookMaxSources: 300,
    chromeAutoWeekly: 100,
    workspaceMonthly: 500,
    storageGb: 2048,
    familyCredits: 1000,
  },
  ai_ultra: {
    devCreditUsd: 10,
    gcpCreditUsd: 500,
    gemini5hLimit: 300,
    geminiWeeklyLimit: 1800,
    deepResearch5h: 30,
    deepResearchWeekly: 150,
    mediaGen5h: 80,
    mediaGenWeekly: 450,
    apiRpd: 5000,
    apiRpm: 60,
    apiTpm: 4_000_000,
    apiTierLabel: "AI Ultra / Tier 2",
    antigravity5h: 400,
    antigravityWeekly: 2200,
    colabCu: 500,
    julesDaily: 300,
    androidStudioMonthly: 3000,
    flowCredits: 12500,
    flowMusicCredits: 50000,
    extraCredits: 10000,
    photosAiMonthly: 500,
    notebookAudioDaily: 60,
    notebookMaxBooks: 500,
    notebookMaxSources: 300,
    chromeAutoWeekly: 500,
    workspaceMonthly: 2000,
    storageGb: 30720,
    familyCredits: 12500,
  },
};

export function buildPresetItems(plan: PlanTier, now = new Date()): QuotaItem[] {
  const s = TIER_SCALES[plan];
  const nowIso = now.toISOString();
  const monthKey = getMonthKey(now);

  const items: QuotaItem[] = [
    // 1. 赠金与云账单（Credits & Billing）
    {
      id: "dev-program-credit",
      name: "Google Developer Program 月度赠金",
      subtitle: "每月 $10 Google Cloud 赠金（月底自动清零）",
      category: "credits_billing",
      source: "manual",
      unit: "USD",
      used: 0,
      limit: s.devCreditUsd,
      step: 1,
      cycle: "monthly",
      nextResetAt: computeDefaultNextReset("monthly", now),
      officialUrl: "https://me.developers.google.com/benefits",
      officialLinkLabel: "开发者计划",
      claimableMonthly: true,
      claimedThisMonth: false,
      claimedMonthKey: monthKey,
      synced: false,
      notes: "每月需在 Developer Program 权益页确认领取并绑定至目标 GCP 结算账号，未用余额月底清零。",
      updatedAt: nowIso,
    },
    {
      id: "gcp-credits-billing",
      name: "Google Cloud 通用赠金与预算",
      subtitle: "GCP Credits 余额 / 本月账单消耗与到期预警",
      category: "credits_billing",
      source: "manual",
      unit: "USD",
      used: 0,
      limit: s.gcpCreditUsd,
      step: 5,
      cycle: "fixed_expiry",
      expiresAt: computeDefaultNextReset("fixed_expiry", now),
      officialUrl: "https://console.cloud.google.com/billing",
      officialLinkLabel: "GCP 结算台",
      syncTarget: "gcp_billing",
      synced: false,
      notes: "配置本地 GCP ADC 或服务账号后，可自动拉取关联结算状态及 Budgets 月度预算上限。",
      updatedAt: nowIso,
    },

    // 2. Gemini 网页端 & App（双窗口算力配额）
    {
      id: "gemini-web-flagship",
      name: "Gemini 网页端 & App · 旗舰模型对话",
      subtitle: "双周期滚动配额（5 小时滑动窗口 + 每周总上限）",
      category: "gemini_api",
      source: "manual",
      unit: "次",
      used: 0,
      limit: s.gemini5hLimit,
      step: 5,
      cycle: "5h",
      nextResetAt: computeDefaultNextReset("5h", now),
      secondaryWindow: {
        label: "每周滚动上限",
        used: 0,
        limit: s.geminiWeeklyLimit,
        unit: "次",
        cycle: "weekly",
        nextResetAt: computeDefaultNextReset("weekly", now),
      },
      officialUrl: "https://gemini.google.com/usage",
      officialLinkLabel: "Gemini 用量限额",
      synced: false,
      notes: "追踪 Gemini Pro 旗舰推理对话的高耗额额度，支持按 5 小时和每周双窗口分别校准。",
      updatedAt: nowIso,
    },
    {
      id: "gemini-deep-research",
      name: "Gemini Deep Research",
      subtitle: "深度研究多源报告生成（双窗口追踪）",
      category: "gemini_api",
      source: "manual",
      unit: "份",
      used: 0,
      limit: s.deepResearch5h,
      step: 1,
      cycle: "5h",
      nextResetAt: computeDefaultNextReset("5h", now),
      secondaryWindow: {
        label: "每周研究报告上限",
        used: 0,
        limit: s.deepResearchWeekly,
        unit: "份",
        cycle: "weekly",
        nextResetAt: computeDefaultNextReset("weekly", now),
      },
      officialUrl: "https://gemini.google.com/",
      officialLinkLabel: "Deep Research",
      synced: false,
      notes: "高算力深度检索任务，建议复杂调研前先核对 5 小时及周剩余次数。",
      updatedAt: nowIso,
    },
    {
      id: "gemini-media-gen",
      name: "Gemini 图像与视频生成",
      subtitle: "Imagen / Veo 创意生成配额（双窗口追踪）",
      category: "gemini_api",
      source: "manual",
      unit: "次",
      used: 0,
      limit: s.mediaGen5h,
      step: 1,
      cycle: "5h",
      nextResetAt: computeDefaultNextReset("5h", now),
      secondaryWindow: {
        label: "每周媒体生成上限",
        used: 0,
        limit: s.mediaGenWeekly,
        unit: "次",
        cycle: "weekly",
        nextResetAt: computeDefaultNextReset("weekly", now),
      },
      officialUrl: "https://gemini.google.com/",
      officialLinkLabel: "Gemini 创作",
      synced: false,
      notes: "记录 Gemini 对话内直接生成的图像与短视频消耗。",
      updatedAt: nowIso,
    },

    // 3. Google AI Studio & Gemini API
    {
      id: "ai-studio-gemini-api",
      name: "Google AI Studio & Gemini API",
      subtitle: "Pro / Flash / 实验模型每日 RPD 与 RPM / TPM 速率",
      category: "gemini_api",
      source: "manual",
      unit: "RPD",
      used: 0,
      limit: s.apiRpd,
      step: 50,
      cycle: "daily",
      nextResetAt: computeDefaultNextReset("daily", now),
      officialUrl: "https://aistudio.google.com/rate-limit",
      officialLinkLabel: "AI Studio 速率限制",
      syncTarget: "gcp_monitoring",
      synced: false,
      rateLimits: {
        tier: s.apiTierLabel,
        rpm: s.apiRpm,
        tpm: s.apiTpm,
        rpd: s.apiRpd,
      },
      notes: "配置 GCP Project ID 后，点击「立即同步」将调用 Cloud Monitoring API 自动拉取 generativelanguage.googleapis.com 今日真实请求数。",
      updatedAt: nowIso,
    },

    // 4. 开发与科研算力工具
    {
      id: "antigravity-quota",
      name: "Google Antigravity 编程代理",
      subtitle: "5 小时滑动窗口 + 每周配额与补充积分消耗",
      category: "dev_compute",
      source: "local_import",
      unit: "单位",
      used: 0,
      limit: s.antigravity5h,
      step: 5,
      cycle: "5h",
      nextResetAt: computeDefaultNextReset("5h", now),
      secondaryWindow: {
        label: "每周滚动上限",
        used: 0,
        limit: s.antigravityWeekly,
        unit: "单位",
        cycle: "weekly",
        nextResetAt: computeDefaultNextReset("weekly", now),
      },
      officialUrl: "https://aistudio.google.com/",
      officialLinkLabel: "开发者控制台",
      synced: false,
      metaMetrics: [
        { label: "已消耗补充积分", value: "待同步" },
        { label: "统计来源", value: "本地导入 / 手动校准" },
      ],
      notes: "支持通过「快速导入」粘贴或导入本地 Antigravity 统计 JSON 更新 5h / 每周额度。",
      updatedAt: nowIso,
    },
    {
      id: "google-colab-cu",
      name: "Google Colab 算力单元",
      subtitle: "GPU / TPU 每月 Compute Units 消耗与月度重置",
      category: "dev_compute",
      source: "manual",
      unit: "CU",
      used: 0,
      limit: s.colabCu,
      step: 10,
      cycle: "monthly",
      nextResetAt: computeDefaultNextReset("monthly", now),
      officialUrl: "https://colab.research.google.com/",
      officialLinkLabel: "Google Colab",
      synced: false,
      notes: "Google AI Pro 默认每月包含 200 Compute Units；A100 / L4 / T4 消耗速率不同，可在 Colab 资源面板核对后快速校准。",
      updatedAt: nowIso,
    },
    {
      id: "jules-tasks",
      name: "Jules 云端异步编程代理",
      subtitle: "每日并发与异步任务配额",
      category: "dev_compute",
      source: "manual",
      unit: "任务",
      used: 0,
      limit: s.julesDaily,
      step: 1,
      cycle: "daily",
      nextResetAt: computeDefaultNextReset("daily", now),
      officialUrl: "https://jules.google.com/",
      officialLinkLabel: "打开 Jules",
      synced: false,
      notes: "追踪 GitHub 仓库异步 PR / Bugfix 代理任务消耗。",
      updatedAt: nowIso,
    },
    {
      id: "android-studio-gemini",
      name: "Android Studio 内置 Gemini",
      subtitle: "代码补全、Agent 模式与诊断配额",
      category: "dev_compute",
      source: "manual",
      unit: "次",
      used: 0,
      limit: s.androidStudioMonthly,
      step: 20,
      cycle: "monthly",
      nextResetAt: computeDefaultNextReset("monthly", now),
      officialUrl: "https://developer.android.com/studio",
      officialLinkLabel: "Android Studio",
      synced: false,
      notes: "用于记录移动端开发期间内置 Gemini 代理的使用情况。",
      updatedAt: nowIso,
    },

    // 5. AI 积分与创意媒体套件（AI Credits & Media）
    {
      id: "flow-credits",
      name: "Google Flow Credits",
      subtitle: "月度视频与图像生成积分池（AI Pro 默认 1,000/月）",
      category: "ai_credits_media",
      source: "manual",
      unit: "Credits",
      used: 0,
      limit: s.flowCredits,
      step: 50,
      cycle: "monthly",
      nextResetAt: computeDefaultNextReset("monthly", now),
      officialUrl: "https://flow.google.com/",
      officialLinkLabel: "Google Flow",
      synced: false,
      notes: "用于 Veo 视频渲染、分镜合成与高阶图像生成的月度配额池。",
      updatedAt: nowIso,
    },
    {
      id: "flow-music-credits",
      name: "Flow Music Credits",
      subtitle: "月度音频与音乐生成积分池（AI Pro 默认 10,000/月）",
      category: "ai_credits_media",
      source: "manual",
      unit: "Credits",
      used: 0,
      limit: s.flowMusicCredits,
      step: 500,
      cycle: "monthly",
      nextResetAt: computeDefaultNextReset("monthly", now),
      officialUrl: "https://www.flowmusic.app/settings",
      officialLinkLabel: "Flow Music 积分设置",
      synced: false,
      notes: "与视频积分池分离计算，专门追踪音乐与配乐生成消耗。",
      updatedAt: nowIso,
    },
    {
      id: "extra-ai-credits",
      name: "补充 AI Credits（Extra Usage 池）",
      subtitle: "额外购买的通用积分（跨 Gemini / Flow / Antigravity）",
      category: "ai_credits_media",
      source: "manual",
      unit: "Credits",
      used: 0,
      limit: s.extraCredits,
      step: 100,
      cycle: "fixed_expiry",
      expiresAt: computeDefaultNextReset("fixed_expiry", now),
      officialUrl: "https://one.google.com/ai/activity",
      officialLinkLabel: "AI 点数明细",
      synced: false,
      notes: "当月度包含积分耗尽时优先从该额外加购池扣减。",
      updatedAt: nowIso,
    },
    {
      id: "photos-ai-creation",
      name: "Google Photos AI 创作",
      subtitle: "图生视频、Remix 与魔术编辑月度创作额度",
      category: "ai_credits_media",
      source: "manual",
      unit: "次",
      used: 0,
      limit: s.photosAiMonthly,
      step: 5,
      cycle: "monthly",
      nextResetAt: computeDefaultNextReset("monthly", now),
      officialUrl: "https://photos.google.com/",
      officialLinkLabel: "Google Photos",
      synced: false,
      notes: "记录相册 AI 重绘、动态化与图生视频的月度使用次数。",
      updatedAt: nowIso,
    },

    // 6. 研究、浏览器与 Workspace 生态
    {
      id: "gemini-notebook",
      name: "Gemini Notebook（原 NotebookLM）",
      subtitle: "5 小时当前用量 + 每周限额（支持浏览器自动同步）",
      category: "ecosystem_storage",
      source: "manual",
      unit: "%",
      used: 0,
      limit: 100,
      step: 5,
      cycle: "5h",
      nextResetAt: computeDefaultNextReset("5h", now),
      secondaryWindow: {
        label: "每周限额",
        used: 0,
        limit: 100,
        unit: "%",
        cycle: "weekly",
        nextResetAt: computeDefaultNextReset("weekly", now),
      },
      officialUrl: "https://notebook.google.com/",
      officialLinkLabel: "NotebookLM",
      synced: false,
      metaMetrics: [
        { label: "笔记本数量", value: `待同步 / ${s.notebookMaxBooks}` },
        { label: "单本来源上限", value: `${s.notebookMaxSources} 源` },
      ],
      notes: "从 Gemini Notebook「设置 → 用量」对话框自动同步当前用量与每周限额百分比及重置时间。",
      updatedAt: nowIso,
    },
    {
      id: "chrome-auto-browse",
      name: "Chrome Auto browse",
      subtitle: "浏览器自动代理浏览与表单执行周额度",
      category: "ecosystem_storage",
      source: "manual",
      unit: "次",
      used: 0,
      limit: s.chromeAutoWeekly,
      step: 5,
      cycle: "weekly",
      nextResetAt: computeDefaultNextReset("weekly", now),
      officialUrl: "https://www.google.com/chrome/",
      officialLinkLabel: "Chrome AI",
      synced: false,
      notes: "追踪 Chrome 内置自动浏览代理的每周任务次数。",
      updatedAt: nowIso,
    },
    {
      id: "workspace-gemini",
      name: "Google Workspace 内置 Gemini",
      subtitle: "Gmail / Docs / Sheets / Slides / Vids 协作生成权益",
      category: "ecosystem_storage",
      source: "manual",
      unit: "次",
      used: 0,
      limit: s.workspaceMonthly,
      step: 10,
      cycle: "monthly",
      nextResetAt: computeDefaultNextReset("monthly", now),
      officialUrl: "https://workspace.google.com/",
      officialLinkLabel: "Workspace",
      synced: false,
      notes: "涵盖 Gmail 帮我写、Docs/Sheets 智能分析、Slides 配图与 Google Vids 生成。",
      updatedAt: nowIso,
    },

    // 7. Google One 存储与家庭共享池
    {
      id: "google-one-storage",
      name: "Google One 云端存储总容量",
      subtitle: "Google Drive / Gmail / Google Photos 合计空间",
      category: "ecosystem_storage",
      source: "manual",
      unit: "GB",
      used: 0,
      limit: s.storageGb,
      step: 25,
      cycle: "none",
      officialUrl: "https://one.google.com/",
      officialLinkLabel: "Google One",
      synced: false,
      metaMetrics: [
        { label: "Drive", value: "待同步" },
        { label: "Photos", value: "待同步" },
        { label: "Gmail", value: "待同步" },
      ],
      notes: "可在 Google One 存储管理页核对各应用最新占用后快速校准。",
      updatedAt: nowIso,
    },
    {
      id: "google-one-family-pool",
      name: "Google One 家庭共享池（最多 5 人）",
      subtitle: "家庭组成员共享存储空间与共享 AI Credits 视图",
      category: "ecosystem_storage",
      source: "manual",
      unit: "Credits",
      used: 0,
      limit: s.familyCredits,
      step: 50,
      cycle: "monthly",
      nextResetAt: computeDefaultNextReset("monthly", now),
      officialUrl: "https://one.google.com/",
      officialLinkLabel: "家庭共享管理",
      synced: false,
      familyMembers: [
        { name: "本人（主账号）", storageGb: 0, creditsUsed: 0 },
      ],
      notes: "记录家庭组（最多 5 名成员）的共享云空间与共享 AI Credits 分配概况。",
      updatedAt: nowIso,
    },
  ];

  return items.map((item) => {
    const cap = DEFAULT_SYNC_CAPABILITIES[item.id];
    return cap ? { ...item, ...cap } : item;
  });
}
