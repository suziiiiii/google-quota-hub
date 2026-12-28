const extVersion = document.getElementById("extVersion");
const statusBadge = document.getElementById("statusBadge");
const tokenInput = document.getElementById("tokenInput");
const portText = document.getElementById("portText");
const saveBtn = document.getElementById("saveBtn");
const syncNowBtn = document.getElementById("syncNowBtn");
const autoSyncCheck = document.getElementById("autoSyncCheck");
const cooldownSelect = document.getElementById("cooldownSelect");
const sitesList = document.getElementById("sitesList");
const lastTime = document.getElementById("lastTime");
const copyDiagBtn = document.getElementById("copyDiagBtn");
const syncProgressLine = document.getElementById("syncProgressLine");
const rateLimitHint = document.getElementById("rateLimitHint");
const resetGuardBtn = document.getElementById("resetGuardBtn");
const logList = document.getElementById("logList");

let currentSites = [];
let currentEnabledSites = {};
let currentLogs = [];
let currentVersion = "1.7.0";
let currentLastSyncAt = 0;
let pollTimer = null;
let isInitialized = false;

function renderStatus(health, token) {
  if (!health || !health.online) {
    statusBadge.className = "badge badge-err";
    statusBadge.textContent = "Antigravity 未启动";
  } else if (!token || !health.authenticated) {
    statusBadge.className = "badge badge-warn";
    statusBadge.textContent = "Token 未匹配";
    if (token) {
      logList.innerHTML =
        '<div class="log-item"><span class="log-err">当前输入的 Token 与本地 Antigravity 不一致，请核对是否误粘了文件夹路径或多余空格，应为 32 位十六进制字符串。</span></div>';
    }
  } else {
    statusBadge.className = "badge badge-ok";
    statusBadge.textContent = "已连接就绪";
  }
}

function renderLogs(logs) {
  if (!Array.isArray(logs) || logs.length === 0) {
    logList.textContent = "暂无同步日志";
    return;
  }
  logList.innerHTML = "";
  for (const item of logs) {
    const row = document.createElement("div");
    row.className = "log-item";

    const name = document.createElement("span");
    name.textContent = item.site;

    const detail = document.createElement("span");
    detail.textContent = item.detail;
    detail.className =
      item.status === "ok"
        ? "log-ok"
        : item.status === "error"
          ? "log-err"
          : "log-skip";

    row.appendChild(name);
    row.appendChild(detail);
    logList.appendChild(row);
  }
}

function renderSites(sites, enabledMap) {
  sitesList.innerHTML = "";
  for (const site of sites) {
    const label = document.createElement("label");
    label.className = "check";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = Boolean(enabledMap[site.key]);
    cb.addEventListener("change", () => {
      currentEnabledSites[site.key] = cb.checked;
      saveConfig();
    });

    const text = document.createElement("span");
    text.textContent = site.label;

    label.appendChild(cb);
    label.appendChild(text);
    sitesList.appendChild(label);
  }
}

function stopPolling() {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPolling() {
  if (pollTimer !== null) return;
  pollTimer = setInterval(() => {
    loadState();
  }, 1500);
}

function loadState() {
  chrome.runtime.sendMessage({ type: "POPUP_GET_STATE" }, (res) => {
    if (chrome.runtime.lastError || !res) return;
    currentVersion = res.version || "1.7.0";
    if (extVersion) {
      extVersion.textContent = `v${currentVersion}`;
    }

    if (!isInitialized) {
      isInitialized = true;
      currentSites = res.sites || [];
      currentEnabledSites = { ...(res.config?.enabledSites || {}) };
      tokenInput.value = res.config?.token || "";
      portText.textContent = String(res.config?.port || 47921);
      autoSyncCheck.checked = Boolean(res.config?.autoSyncEnabled);
      cooldownSelect.disabled = !autoSyncCheck.checked;
      const validCooldowns = ["60", "180", "360", "720"];
      const rawCooldown = String(res.config?.cooldownMinutes || 180);
      cooldownSelect.value = validCooldowns.includes(rawCooldown) ? rawCooldown : "180";
      renderSites(currentSites, currentEnabledSites);
    }

    renderStatus(res.health, res.config?.token);
    currentLogs = Array.isArray(res.config?.lastSyncLog) ? res.config.lastSyncLog : [];
    renderLogs(currentLogs);

    currentLastSyncAt = Number(res.config?.lastFullSyncAt) || 0;
    if (currentLastSyncAt > 0) {
      lastTime.textContent = new Date(currentLastSyncAt).toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    }

    if (syncProgressLine) {
      if (res.syncProgress) {
        syncProgressLine.style.display = "block";
        syncProgressLine.textContent = res.syncProgress;
      } else {
        syncProgressLine.style.display = "none";
      }
    }

    const rl = res.rateLimitInfo;
    if (rateLimitHint && rl) {
      if (rl.circuitBreakerLeftMin > 0) {
        rateLimitHint.textContent = `⚠️ 防风控熔断中（剩余 ${rl.circuitBreakerLeftMin} 分钟）：${rl.circuitBreakerReason || "暂停请求保护账号"}`;
      } else if (rl.dailyCount >= rl.maxDaily) {
        rateLimitHint.textContent = `🛡️ 今日巡检已达上限 ${rl.dailyCount}/${rl.maxDaily} 次，明日自动重置`;
      } else if (rl.manualCooldownLeftSec > 0) {
        const min = Math.floor(rl.manualCooldownLeftSec / 60);
        const sec = rl.manualCooldownLeftSec % 60;
        rateLimitHint.textContent = `🛡️ 防风控冷却：今日 ${rl.dailyCount}/${rl.maxDaily} 次 · 还需等待 ${min > 0 ? `${min} 分 ${sec} 秒` : `${sec} 秒`}`;
      } else {
        rateLimitHint.textContent = `🛡️ 防风控保护：今日巡检 ${rl.dailyCount}/${rl.maxDaily} 次 · 手动间隔 ≥10 分钟`;
      }
    }

    const guardBlocked =
      rl && (rl.circuitBreakerLeftMin > 0 || rl.dailyCount >= rl.maxDaily || rl.manualCooldownLeftSec > 0);
    if (resetGuardBtn) {
      resetGuardBtn.style.display = guardBlocked && !res.isSyncRunning ? "inline-block" : "none";
    }
    syncNowBtn.disabled = Boolean(res.isSyncRunning) || Boolean(guardBlocked);
    syncNowBtn.textContent = res.isSyncRunning
      ? "同步中..."
      : rl?.circuitBreakerLeftMin > 0
        ? "熔断保护中"
        : rl?.dailyCount >= rl?.maxDaily
          ? "今日已达上限"
          : rl?.manualCooldownLeftSec > 0
            ? "冷却保护中"
            : "立即全量同步";

    if (res.isSyncRunning) {
      startPolling();
    } else {
      stopPolling();
    }
  });
}

function saveConfig() {
  chrome.runtime.sendMessage(
    {
      type: "POPUP_SAVE_CONFIG",
      token: tokenInput.value,
      port: Number(portText.textContent) || 47921,
      autoSyncEnabled: autoSyncCheck.checked,
      cooldownMinutes: Number(cooldownSelect.value) || 60,
      enabledSites: currentEnabledSites,
    },
    (res) => {
      if (chrome.runtime.lastError) return;
      if (res) {
        renderStatus(res.health, tokenInput.value.trim());
      }
    }
  );
}

saveBtn.addEventListener("click", () => {
  saveConfig();
  saveBtn.textContent = "已保存 ✓";
  setTimeout(() => {
    saveBtn.textContent = "保存";
  }, 1500);
});

tokenInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    saveBtn.click();
  }
});

autoSyncCheck.addEventListener("change", () => {
  cooldownSelect.disabled = !autoSyncCheck.checked;
  saveConfig();
});
cooldownSelect.addEventListener("change", saveConfig);

if (resetGuardBtn) {
  resetGuardBtn.addEventListener("click", () => {
    resetGuardBtn.disabled = true;
    chrome.runtime.sendMessage({ type: "POPUP_RESET_GUARD" }, () => {
      resetGuardBtn.disabled = false;
      if (chrome.runtime.lastError) return;
      loadState();
    });
  });
}

syncNowBtn.addEventListener("click", () => {
  syncNowBtn.disabled = true;
  syncNowBtn.textContent = "同步中...";
  if (syncProgressLine) {
    syncProgressLine.style.display = "block";
    syncProgressLine.textContent = "正在启动后台同步...";
  }
  logList.textContent = "等待首个站点返回...";
  chrome.runtime.sendMessage({ type: "POPUP_RUN_SYNC" }, (res) => {
    if (chrome.runtime.lastError) return;
    if (res?.blocked) {
      if (syncProgressLine) {
        syncProgressLine.style.display = "block";
        syncProgressLine.textContent = res.message || "已触发防风控保护拦截";
      }
      loadState();
      return;
    }
    startPolling();
    setTimeout(loadState, 400);
  });
});

copyDiagBtn.addEventListener("click", async () => {
  const timeStr =
    currentLastSyncAt > 0
      ? new Date(currentLastSyncAt).toLocaleString("zh-CN")
      : "尚未完成";
  const header = `扩展版本: v${currentVersion} | 同步时间: ${timeStr}`;
  const lines = (currentLogs || []).map((item) => {
    const url = item.debug?.finalUrl || "";
    const snippet = item.debug?.snippet || "";
    return `[${item.site}] 状态=${item.status} | ${item.detail}\nURL: ${url}\n文本摘要: ${snippet}`;
  });
  const text =
    lines.length > 0
      ? `${header}\n\n${lines.join("\n\n")}`
      : `${header}\n\n暂无同步诊断记录，请先点击「立即全量同步」。`;
  try {
    await navigator.clipboard.writeText(text);
    copyDiagBtn.textContent = "已复制 ✓";
    setTimeout(() => {
      copyDiagBtn.textContent = "复制诊断";
    }, 1500);
  } catch {
    copyDiagBtn.textContent = "复制失败";
    setTimeout(() => {
      copyDiagBtn.textContent = "复制诊断";
    }, 1500);
  }
});

loadState();
