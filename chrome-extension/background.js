// Firefox exposes Promise-based APIs under browser; Chromium MV3 uses chrome.
const api = globalThis.browser ?? globalThis.chrome;
const DEFAULT_PORT = 47921;
const HEARTBEAT_ALARM = "antigravity-heartbeat";
const DEFAULT_COOLDOWN_MINUTES = 180;
const MIN_AUTO_COOLDOWN_MINUTES = 60;
const MANUAL_SYNC_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_DAILY_FULL_SYNCS = 4;
const CIRCUIT_BREAKER_MS = 2 * 60 * 60 * 1000;
const PASSIVE_THROTTLE_MS = 60 * 1000;
const passiveHostTimestamps = new Map();

const SITES = [
  {
    key: "google_one",
    label: "Google One 存储 & AI Credits",
    url: "https://one.google.com/storage",
    defaultEnabled: true,
  },
  {
    key: "google_one_ai",
    label: "Google One AI 权益 & 积分",
    url: "https://one.google.com/ai",
    defaultEnabled: true,
  },
  {
    key: "google_one_ai_activity",
    label: "Google One 补充 AI 点数",
    url: "https://one.google.com/ai/activity",
    defaultEnabled: true,
  },
  {
    key: "aistudio_api",
    label: "Google AI Studio 速率与用量",
    url: "https://aistudio.google.com/rate-limit",
    defaultEnabled: true,
  },
  {
    key: "colab",
    label: "Google Colab 算力单元 (CU)",
    url: "https://colab.research.google.com/signup",
    defaultEnabled: true,
  },
  {
    key: "dev_program",
    label: "Developer Program 每月 $10 赠金",
    url: "https://me.developers.google.com/benefits",
    defaultEnabled: true,
  },
  {
    key: "gcp_billing",
    label: "GCP 结算与通用赠金",
    url: "https://console.cloud.google.com/billing",
    defaultEnabled: true,
  },
  {
    key: "flow",
    label: "Google Flow 精确点数",
    url: "https://flow.google.com/",
    defaultEnabled: true,
  },
  {
    key: "flow_music",
    label: "Flow Music 音乐积分",
    url: "https://www.flowmusic.app/settings",
    defaultEnabled: true,
  },
  {
    key: "gemini_web",
    label: "Gemini 网页端用量限额",
    url: "https://gemini.google.com/usage",
    defaultEnabled: true,
  },
  {
    key: "notebooklm",
    label: "Gemini Notebook 用量限额",
    url: "https://notebook.google.com/",
    defaultEnabled: true,
  },
  {
    key: "jules",
    label: "Jules 异步编程代理",
    url: "https://jules.google.com/",
    defaultEnabled: false,
  },
];

const DEFAULT_ENABLED_SITES = Object.fromEntries(
  SITES.map((s) => [s.key, s.defaultEnabled])
);

let isSyncRunning = false;

function getTodayDateKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function getConfig() {
  const data = await api.storage.local.get({
    token: "",
    port: DEFAULT_PORT,
    autoSyncEnabled: false,
    v152ManualDefaultApplied: false,
    cooldownMinutes: DEFAULT_COOLDOWN_MINUTES,
    enabledSites: DEFAULT_ENABLED_SITES,
    pendingUpdates: [],
    lastFullSyncAt: 0,
    lastSyncLog: [],
    syncInProgress: false,
    syncProgress: "",
    wasAntigravityOnline: false,
    dailySyncDate: "",
    dailySyncCount: 0,
    circuitBreakerUntil: 0,
    circuitBreakerReason: "",
    cachedBillingAccountId: "",
  });
  const today = getTodayDateKey();
  const dailySyncCount = data.dailySyncDate === today ? Number(data.dailySyncCount) || 0 : 0;
  const clampedCooldown = Math.max(
    MIN_AUTO_COOLDOWN_MINUTES,
    Number(data.cooldownMinutes) || DEFAULT_COOLDOWN_MINUTES
  );
  return {
    ...data,
    cooldownMinutes: clampedCooldown,
    dailySyncDate: today,
    dailySyncCount,
    circuitBreakerUntil: Number(data.circuitBreakerUntil) || 0,
    circuitBreakerReason: String(data.circuitBreakerReason || ""),
    cachedBillingAccountId: String(data.cachedBillingAccountId || ""),
    enabledSites: { ...DEFAULT_ENABLED_SITES, ...(data.enabledSites || {}) },
  };
}

function getRateLimitInfo(cfg) {
  const now = Date.now();
  const breakerLeftMs = Math.max(0, (Number(cfg.circuitBreakerUntil) || 0) - now);
  const manualLeftMs = Math.max(
    0,
    MANUAL_SYNC_COOLDOWN_MS - (now - (Number(cfg.lastFullSyncAt) || 0))
  );
  return {
    dailyCount: cfg.dailySyncCount || 0,
    maxDaily: MAX_DAILY_FULL_SYNCS,
    manualCooldownLeftSec: Math.ceil(manualLeftMs / 1000),
    circuitBreakerLeftMin: Math.ceil(breakerLeftMs / 60000),
    circuitBreakerReason: breakerLeftMs > 0 ? cfg.circuitBreakerReason : "",
  };
}

function checkRateLimitGuard(cfg, isManual) {
  const now = Date.now();
  const breakerUntil = Number(cfg.circuitBreakerUntil) || 0;
  if (breakerUntil > now) {
    const leftMin = Math.max(1, Math.ceil((breakerUntil - now) / 60000));
    return {
      allowed: false,
      message: `防风控熔断中（${cfg.circuitBreakerReason || "检测到限流或加载阻断"}），剩余 ${leftMin} 分钟后恢复`,
    };
  }

  if ((cfg.dailySyncCount || 0) >= MAX_DAILY_FULL_SYNCS) {
    return {
      allowed: false,
      message: `已达今日全量巡检上限（${cfg.dailySyncCount}/${MAX_DAILY_FULL_SYNCS} 次），明日自动重置以保护账号安全`,
    };
  }

  const lastAt = Number(cfg.lastFullSyncAt) || 0;
  const elapsed = now - lastAt;
  if (isManual) {
    if (lastAt > 0 && elapsed < MANUAL_SYNC_COOLDOWN_MS) {
      const leftSec = Math.max(1, Math.ceil((MANUAL_SYNC_COOLDOWN_MS - elapsed) / 1000));
      const min = Math.floor(leftSec / 60);
      const sec = leftSec % 60;
      const waitText = min > 0 ? `${min} 分 ${sec} 秒` : `${sec} 秒`;
      return {
        allowed: false,
        message: `防风控保护：手动全量同步需间隔 10 分钟以上，请 ${waitText} 后再试`,
      };
    }
  } else {
    const cooldownMs = Math.max(MIN_AUTO_COOLDOWN_MINUTES, Number(cfg.cooldownMinutes) || DEFAULT_COOLDOWN_MINUTES) * 60 * 1000;
    if (lastAt > 0 && elapsed < cooldownMs) {
      return {
        allowed: false,
        message: "处于自动同步冷却窗口内",
      };
    }
  }

  return { allowed: true };
}

async function checkAntigravityHealth(port, token) {
  const url = `http://127.0.0.1:${port}/health`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: token ? { "X-Quota-Hub-Token": token } : {},
      signal: controller.signal,
    });
    if (!res.ok) return { online: false, authenticated: false };
    const json = await res.json();
    return {
      online: Boolean(json.ok),
      authenticated: Boolean(json.authenticated),
      plan: json.plan,
      lastBrowserSyncAt: json.lastBrowserSyncAt,
    };
  } catch {
    return { online: false, authenticated: false };
  } finally {
    clearTimeout(timer);
  }
}

async function postSync(port, token, trigger, items) {
  if (!token || items.length === 0) return { ok: false, skipped: true };
  const res = await fetch(`http://127.0.0.1:${port}/sync`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Quota-Hub-Token": token,
    },
    body: JSON.stringify({ trigger, items }),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok && Boolean(json.ok), status: res.status, ...json };
}

async function flushPendingUpdates(cfg) {
  if (!cfg.token || !cfg.pendingUpdates || cfg.pendingUpdates.length === 0) {
    return false;
  }
  const mergedMap = new Map();
  for (const item of cfg.pendingUpdates) {
    if (item && item.id) {
      mergedMap.set(item.id, item);
    }
  }
  const items = Array.from(mergedMap.values());
  if (items.length === 0) return false;

  const result = await postSync(cfg.port, cfg.token, "离线缓存冲刷", items);
  if (result.ok) {
    await api.storage.local.set({ pendingUpdates: [] });
    return true;
  }
  return false;
}

function waitForTabLoad(tabId, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      api.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      resolve(ok);
    };

    const listener = (updatedId, changeInfo) => {
      if (updatedId === tabId && changeInfo.status === "complete") {
        done(true);
      }
    };

    api.tabs.onUpdated.addListener(listener);
    const timer = setTimeout(() => done(false), timeoutMs);
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractBillingAccountIdFromUrl(url) {
  const m = String(url || "").match(/\/billing\/([0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6})\b/i);
  return m ? m[1].toUpperCase() : "";
}

async function collectSiteInBackground(site, cfg) {
  let tab;
  let observedUrl =
    site.key === "gcp_billing" && cfg?.cachedBillingAccountId
      ? `https://console.cloud.google.com/billing/${cfg.cachedBillingAccountId}/credits/all`
      : site.url;
  try {
    tab = await api.tabs.create({ url: observedUrl, active: false });
    if (!tab || typeof tab.id !== "number") {
      return {
        site: site.label,
        status: "error",
        detail: "无法创建后台标签页",
        items: [],
        debug: { finalUrl: observedUrl, snippet: "" },
      };
    }

    await waitForTabLoad(tab.id, 12000);

    const slowSites = new Set(["flow", "flow_music", "gemini_web", "aistudio_api", "notebooklm"]);
    const maxAttempts = site.key === "gcp_billing" ? 5 : slowSites.has(site.key) ? 4 : 3;
    let lastResponse = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await sleep(site.key === "gcp_billing" || slowSites.has(site.key) ? 2500 : 2000);
      try {
        const currentTab = await api.tabs.get(tab.id);
        if (currentTab?.url) {
          observedUrl = currentTab.url;
          if (observedUrl.includes("accounts.google.com")) {
            return {
              site: site.label,
              status: "skipped",
              detail: "未登录 Google 账号（已跳过）",
              items: [],
              debug: { finalUrl: observedUrl, snippet: "" },
            };
          }
        }
      } catch {
        // tab may be closing
      }

      const isFinalAttempt = attempt === maxAttempts - 1;
      try {
        lastResponse = await api.tabs.sendMessage(tab.id, { type: "EXTRACT_QUOTA", isFinalAttempt });
      } catch (sendErr) {
        const msg = sendErr instanceof Error ? sendErr.message : String(sendErr);
        if (msg.includes("Receiving end does not exist")) {
          try {
            await api.scripting.executeScript({
              target: { tabId: tab.id },
              files: ["content.js"],
            });
            await sleep(400);
            lastResponse = await api.tabs.sendMessage(tab.id, { type: "EXTRACT_QUOTA", isFinalAttempt });
          } catch {
            lastResponse = null;
          }
        } else {
          lastResponse = null;
        }
      }

      if (!lastResponse) continue;
      if (lastResponse.skipped) break;

      // GCP /billing 首页一旦抓到结算账号 ID，立刻结束首页轮询并直达 /credits/all
      if (site.key === "gcp_billing" && !observedUrl.includes("/credits")) {
        const urlAccountId = extractBillingAccountIdFromUrl(observedUrl);
        const foundAccountId = lastResponse.discoveredBillingAccountId || urlAccountId;
        if (foundAccountId) {
          lastResponse.discoveredBillingAccountId = foundAccountId;
          break;
        }
      }

      if (lastResponse.loading && attempt < maxAttempts - 1) continue;

      const items = Array.isArray(lastResponse.items) ? lastResponse.items : [];
      if (items.length > 0) {
        const onlyZeroStorage =
          items.length === 1 &&
          items[0].id === "google-one-storage" &&
          Number(items[0].used) === 0;
        if (!onlyZeroStorage || attempt >= 2) {
          break;
        }
      }
    }

    // GCP 结算页：若发现具体结算账号 ID，则缓存下来并进一步巡检赠金子页（/credits/all）
    if (
      site.key === "gcp_billing" &&
      lastResponse &&
      !lastResponse.skipped &&
      lastResponse.discoveredBillingAccountId
    ) {
      const accountId = lastResponse.discoveredBillingAccountId;
      if (accountId !== cfg?.cachedBillingAccountId) {
        await api.storage.local.set({ cachedBillingAccountId: accountId });
      }
      const targetSubUrl = `https://console.cloud.google.com/billing/${accountId}/credits/all`;
      if (!observedUrl.includes("/credits")) {
        observedUrl = targetSubUrl;
        await api.tabs.update(tab.id, { url: targetSubUrl });
        await waitForTabLoad(tab.id, 15000);
        for (let attempt = 0; attempt < 5; attempt++) {
          await sleep(2500);
          let detailResp = null;
          try {
            detailResp = await api.tabs.sendMessage(tab.id, { type: "EXTRACT_QUOTA" });
          } catch (sendErr) {
            const msg = sendErr instanceof Error ? sendErr.message : String(sendErr);
            if (msg.includes("Receiving end does not exist")) {
              try {
                await api.scripting.executeScript({
                  target: { tabId: tab.id },
                  files: ["content.js"],
                });
                await sleep(400);
                detailResp = await api.tabs.sendMessage(tab.id, { type: "EXTRACT_QUOTA" });
              } catch {
                detailResp = null;
              }
            }
          }
          if (detailResp) {
            if (detailResp.skipped) {
              lastResponse = detailResp;
              break;
            }
            if (Array.isArray(detailResp.items) && detailResp.items.length > 0) {
              lastResponse = detailResp;
              break;
            }
            lastResponse = {
              ...detailResp,
              items: lastResponse.items ?? [],
            };
          }
        }
      }
    }

    if (!lastResponse) {
      return {
        site: site.label,
        status: "skipped",
        detail: "页面无响应（可能重定向到未授权域名或加载超时）",
        items: [],
        debug: { finalUrl: observedUrl, snippet: "" },
      };
    }

    const debugInfo = {
      finalUrl: lastResponse.finalUrl || observedUrl,
      snippet: String(lastResponse.snippet || "").slice(0, 600),
    };

    if (lastResponse.skipped) {
      const reasonText =
        lastResponse.reason === "not_logged_in"
          ? "未登录 Google 账号（已跳过）"
          : lastResponse.reason === "network_or_rate_limit"
            ? "网络/代理加载 gstatic 失败或触发限流（已跳过并暂停）"
            : lastResponse.reason === "verification_required" || lastResponse.reason === "verification_or_login"
              ? "需要登录或验证（已跳过并暂停）"
              : `已跳过：${lastResponse.reason}`;
      return {
        site: site.label,
        status: "skipped",
        reason: lastResponse.reason,
        detail: reasonText,
        items: [],
        debug: debugInfo,
      };
    }

    const items = Array.isArray(lastResponse.items) ? lastResponse.items : [];
    return {
      site: site.label,
      status: items.length > 0 ? "ok" : "empty",
      detail: items.length > 0 ? `采集到 ${items.length} 项` : "未在当前页识别到数字",
      items,
      debug: debugInfo,
    };
  } catch (err) {
    return {
      site: site.label,
      status: "error",
      detail: err instanceof Error ? err.message : String(err),
      items: [],
      debug: { finalUrl: observedUrl, snippet: "" },
    };
  } finally {
    if (tab && typeof tab.id === "number") {
      api.tabs.remove(tab.id).catch(() => {});
    }
  }
}

function mergeSyncedItems(map, items) {
  if (!Array.isArray(items)) return;
  for (const next of items) {
    if (!next || !next.id) continue;
    const prev = map.get(next.id);
    if (!prev) {
      map.set(next.id, { ...next });
      continue;
    }
    const prevHasNum = typeof prev.remaining === "number" || typeof prev.used === "number";
    const nextHasNum = typeof next.remaining === "number" || typeof next.used === "number";
    const merged = { ...prev, ...next };
    // 避免不含数值的兜底项覆盖已采到的真实 remaining / used / statusNote
    if (prevHasNum && !nextHasNum) {
      if (typeof prev.remaining === "number") merged.remaining = prev.remaining;
      if (typeof prev.used === "number") merged.used = prev.used;
      if (typeof prev.limit === "number") merged.limit = prev.limit;
      if (prev.statusNote) merged.statusNote = prev.statusNote;
    }
    const prevMetaLen = Array.isArray(prev.metaMetrics) ? prev.metaMetrics.length : 0;
    const nextMetaLen = Array.isArray(next.metaMetrics) ? next.metaMetrics.length : 0;
    if (prevMetaLen > 0 && nextMetaLen === 0) {
      merged.metaMetrics = prev.metaMetrics;
    }
    map.set(next.id, merged);
  }
}

async function runFullBackgroundSync(triggerLabel = "自动联动", isManual = false) {
  if (isSyncRunning) {
    return { ok: false, message: "正在执行同步任务，请稍候..." };
  }
  const cfg = await getConfig();
  if (!cfg.token) {
    return { ok: false, message: "尚未配置 Antigravity 配对 Token" };
  }

  const guard = checkRateLimitGuard(cfg, isManual);
  if (!guard.allowed) {
    await api.storage.local.set({ syncProgress: guard.message });
    return { ok: false, blocked: true, message: guard.message };
  }

  const health = await checkAntigravityHealth(cfg.port, cfg.token);
  if (!health.online || !health.authenticated) {
    return { ok: false, message: "Antigravity 未启动或 Token 不匹配" };
  }

  isSyncRunning = true;
  const activeSites = SITES.filter((s) => cfg.enabledSites[s.key]);
  const total = activeSites.length;
  const logs = [];
  const mergedItemsById = new Map();
  let totalSyncedCount = 0;
  let breakerTriggered = false;

  await api.storage.local.set({
    dailySyncDate: cfg.dailySyncDate,
    dailySyncCount: (cfg.dailySyncCount || 0) + 1,
    lastFullSyncAt: Date.now(),
    syncInProgress: true,
    syncProgress: `准备同步 0/${total}...`,
    lastSyncLog: [],
  });

  try {
    for (let idx = 0; idx < activeSites.length; idx++) {
      const site = activeSites[idx];
      await api.storage.local.set({
        syncProgress: `正在同步 ${idx + 1}/${total}：${site.label}...`,
      });

      const res = await collectSiteInBackground(site, cfg);
      logs.push({
        site: res.site,
        status: res.status,
        detail: res.detail,
        debug: res.debug,
        at: new Date().toISOString(),
      });

      if (res.items.length > 0) {
        mergeSyncedItems(mergedItemsById, res.items);
      }

      await api.storage.local.set({
        lastSyncLog: [...logs],
      });

      if (
        res.status === "skipped" &&
        (res.reason === "network_or_rate_limit" || res.reason === "verification_or_login")
      ) {
        breakerTriggered = true;
        const reasonLabel =
          res.reason === "network_or_rate_limit"
            ? "Google 控制台资源加载受阻或触发频控"
            : "检测到安全验证或登录校验";
        await api.storage.local.set({
          circuitBreakerUntil: Date.now() + CIRCUIT_BREAKER_MS,
          circuitBreakerReason: reasonLabel,
        });
        break;
      }

      if (idx < activeSites.length - 1) {
        const jitterMs = 2500 + Math.floor(Math.random() * 2000);
        await sleep(jitterMs);
      }
    }

    if (mergedItemsById.size > 0) {
      const postRes = await postSync(
        cfg.port,
        cfg.token,
        triggerLabel,
        Array.from(mergedItemsById.values())
      );
      if (postRes.ok) {
        totalSyncedCount = postRes.updatedIds?.length ?? mergedItemsById.size;
      }
    }

    const finalMsg = breakerTriggered
      ? "检测到限流/加载阻断，已自动中止并熔断暂停 2 小时保护账号"
      : `已完成 ${total}/${total} 个站点巡检，更新 ${totalSyncedCount} 项`;
    await api.storage.local.set({
      lastFullSyncAt: Date.now(),
      syncInProgress: false,
      syncProgress: finalMsg,
      lastSyncLog: logs,
    });

    return { ok: !breakerTriggered, message: finalMsg, logs, count: totalSyncedCount };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await api.storage.local.set({
      syncInProgress: false,
      syncProgress: `同步异常：${errMsg}`,
      lastSyncLog: logs,
    });
    return { ok: false, message: errMsg, logs };
  } finally {
    isSyncRunning = false;
    await api.storage.local.set({ syncInProgress: false });
  }
}

async function evaluateLinkageTrigger(sourceEvent) {
  const cfg = await getConfig();
  if (!cfg.token) return;

  const health = await checkAntigravityHealth(cfg.port, cfg.token);
  const isOnline = health.online && health.authenticated;
  const becameOnline = !cfg.wasAntigravityOnline && isOnline;

  await api.storage.local.set({ wasAntigravityOnline: isOnline });
  if (!isOnline) return;

  // 先推送浏览器缓存的更新
  await flushPendingUpdates(cfg);

  if (!cfg.autoSyncEnabled) return;

  const guard = checkRateLimitGuard(cfg, false);
  if (!guard.allowed) return;

  if (sourceEvent === "startup" || becameOnline) {
    const label = sourceEvent === "startup" ? "浏览器启动自动同步" : "Antigravity 上线联动同步";
    await runFullBackgroundSync(label, false);
  }
}

function ensureHeartbeatAlarm() {
  api.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 2 });
}

api.runtime.onInstalled.addListener(async () => {
  ensureHeartbeatAlarm();
  const stored = await api.storage.local.get({ v152ManualDefaultApplied: false });
  if (!stored.v152ManualDefaultApplied) {
    await api.storage.local.set({
      autoSyncEnabled: false,
      syncInProgress: false,
      v152ManualDefaultApplied: true,
    });
  } else {
    await api.storage.local.set({ syncInProgress: false });
  }
  await evaluateLinkageTrigger("installed");
});

api.runtime.onStartup.addListener(async () => {
  ensureHeartbeatAlarm();
  await api.storage.local.set({ syncInProgress: false });
  await evaluateLinkageTrigger("startup");
});

api.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === HEARTBEAT_ALARM) {
    evaluateLinkageTrigger("heartbeat");
  }
});

api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === "PASSIVE_QUOTA_UPDATE") {
    sendResponse({ ok: true });
    (async () => {
      try {
        const host = String(msg.payload?.host || "");
        const now = Date.now();
        if (host && now - (passiveHostTimestamps.get(host) || 0) < PASSIVE_THROTTLE_MS) {
          return;
        }
        const items = msg.payload?.items ?? [];
        if (items.length === 0) return;
        const cfg = await getConfig();
        if (!cfg.token || !cfg.autoSyncEnabled) return;
        if (host) passiveHostTimestamps.set(host, now);
        const health = await checkAntigravityHealth(cfg.port, cfg.token);
        if (health.online && health.authenticated) {
          await postSync(cfg.port, cfg.token, `网页实时同步 (${host})`, items);
        } else {
          const merged = [...(cfg.pendingUpdates || []), ...items].slice(-40);
          await api.storage.local.set({ pendingUpdates: merged });
        }
      } catch {
        // ignore background passive update errors
      }
    })();
    return false;
  }

  if (msg.type === "POPUP_GET_STATE") {
    (async () => {
      const cfg = await getConfig();
      const health = await checkAntigravityHealth(cfg.port, cfg.token);
      sendResponse({
        version: api.runtime.getManifest().version,
        sites: SITES,
        config: cfg,
        health,
        rateLimitInfo: getRateLimitInfo(cfg),
        isSyncRunning: isSyncRunning || Boolean(cfg.syncInProgress),
        syncProgress: cfg.syncProgress || "",
      });
    })();
    return true;
  }

  if (msg.type === "POPUP_SAVE_CONFIG") {
    (async () => {
      const clampedCooldown = Math.max(
        MIN_AUTO_COOLDOWN_MINUTES,
        Number(msg.cooldownMinutes) || DEFAULT_COOLDOWN_MINUTES
      );
      await api.storage.local.set({
        token: String(msg.token ?? "").trim(),
        port: Number(msg.port) || DEFAULT_PORT,
        autoSyncEnabled: Boolean(msg.autoSyncEnabled),
        v152ManualDefaultApplied: true,
        cooldownMinutes: clampedCooldown,
        enabledSites: msg.enabledSites || DEFAULT_ENABLED_SITES,
      });
      const cfg = await getConfig();
      const health = await checkAntigravityHealth(cfg.port, cfg.token);
      await api.storage.local.set({
        wasAntigravityOnline: health.online && health.authenticated,
      });
      if (health.online && health.authenticated) {
        await flushPendingUpdates(cfg);
      }
      sendResponse({ ok: true, health, rateLimitInfo: getRateLimitInfo(cfg) });
    })();
    return true;
  }

  if (msg.type === "POPUP_RESET_GUARD") {
    (async () => {
      await api.storage.local.set({
        circuitBreakerUntil: 0,
        circuitBreakerReason: "",
        lastFullSyncAt: 0,
        dailySyncDate: getTodayDateKey(),
        dailySyncCount: 0,
        syncProgress: "已手动解除防风控保护，现在可以重新同步",
      });
      const cfg = await getConfig();
      sendResponse({ ok: true, rateLimitInfo: getRateLimitInfo(cfg) });
    })();
    return true;
  }

  if (msg.type === "POPUP_RUN_SYNC") {
    (async () => {
      const cfg = await getConfig();
      const guard = checkRateLimitGuard(cfg, true);
      if (!guard.allowed) {
        await api.storage.local.set({ syncProgress: guard.message });
        sendResponse({ ok: false, blocked: true, message: guard.message });
        return;
      }
      runFullBackgroundSync("手动一键同步", true).catch((err) => {
        console.error("[google-quota-hub] sync failed:", err);
      });
      sendResponse({ ok: true, started: true });
    })();
    return true;
  }

  return false;
});
