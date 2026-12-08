(() => {
  "use strict";

  function toGb(value, unit) {
    const num = Number(String(value).replace(/,/g, ""));
    if (!Number.isFinite(num)) return null;
    const u = (unit || "GB").toUpperCase();
    if (u === "TB") return Math.round(num * 1024 * 100) / 100;
    if (u === "MB") return Math.round((num / 1024) * 100) / 100;
    return Math.round(num * 100) / 100;
  }

  function toNum(value) {
    const num = Number(String(value).replace(/,/g, ""));
    return Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
  }

  function getDeepText(root) {
    const parts = [];
    const seen = new Set();

    function walk(node) {
      if (!node || seen.has(node)) return;
      seen.add(node);

      if (node.nodeType === Node.TEXT_NODE) {
        const val = (node.nodeValue || "").trim();
        if (val) parts.push(val);
        return;
      }

      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = node.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") return;
        if (node.shadowRoot) {
          walk(node.shadowRoot);
        }
      }

      const children = node.childNodes;
      if (children) {
        for (let i = 0; i < children.length; i++) {
          walk(children[i]);
        }
      }
    }

    walk(root);
    return parts.join(" ");
  }

  function getQuotaAriaText() {
    if (!document.body) return "";
    const hints = [];
    const seen = new Set();
    const els = document.body.querySelectorAll("[aria-label], [title]");
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      const attr = (
        (el.getAttribute("aria-label") || "") +
        " " +
        (el.getAttribute("title") || "")
      ).trim();
      if (
        attr &&
        /(?:credit|积分|计算单元|compute\s*unit|剩余|remaining)/i.test(attr) &&
        !seen.has(attr)
      ) {
        seen.add(attr);
        hints.push(attr);
      }
    }
    return hints.join(" ");
  }

  function getPageText() {
    const bodyText = ((document.body && document.body.innerText) || "").trim();
    const deepText = document.body ? getDeepText(document.body).trim() : "";
    if (!bodyText) return deepText;
    if (bodyText.length < 80 && deepText.length > bodyText.length) {
      return deepText;
    }
    if (deepText.length > bodyText.length + 120) {
      return `${bodyText}\n${deepText}`;
    }
    return bodyText;
  }

  function detectGate(text) {
    const host = location.hostname;
    const href = location.href;
    const head = text.slice(0, 2000);
    if (host === "accounts.google.com" || href.includes("accounts.google.com/v3/signin")) {
      return "not_logged_in";
    }
    if (
      /未能从\s*www\.gstatic\.com\s*加载|failed to load JavaScript|暂时屏蔽了您的账号或网络|temporarily blocked|too many requests|\b429\b/i.test(
        head
      )
    ) {
      return "network_or_rate_limit";
    }
    if (
      /verify you are human|unusual traffic|recaptcha|i'm not a robot|人机验证/i.test(
        head
      )
    ) {
      return "verification_or_login";
    }
    if (/请登录/i.test(head) && /sign in|登录/i.test(text.slice(0, 800))) {
      return "verification_or_login";
    }
    return null;
  }

  function extractGoogleOne(text) {
    const items = [];

    const reversedPatterns = [
      /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)\s*中已使用\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i,
      /已使用\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)\s*中的\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i,
    ];
    const forwardPatterns = [
      /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)\s*(?:of|\/|共|，共|（共|\(共)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i,
      /已使用\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)[\s\S]{0,16}?(?:共|总计|\/|of)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i,
    ];

    let usedGb = null;
    let limitGb = null;

    for (const pat of reversedPatterns) {
      const m = text.match(pat);
      if (m) {
        const candidateLimit = toGb(m[1], m[2]);
        const candidateUsed = toGb(m[3], m[4]);
        if (candidateLimit !== null && candidateUsed !== null && candidateLimit > 0) {
          limitGb = candidateLimit;
          usedGb = candidateUsed;
          break;
        }
      }
    }

    if (limitGb === null) {
      for (const pat of forwardPatterns) {
        const m = text.match(pat);
        if (m) {
          const candidateUsed = toGb(m[1], m[2]);
          const candidateLimit = toGb(m[3], m[4]);
          if (candidateLimit !== null && candidateUsed !== null && candidateLimit > 0) {
            usedGb = candidateUsed;
            limitGb = candidateLimit;
            break;
          }
        }
      }
    }

    if (usedGb !== null && limitGb !== null && limitGb > 0) {
      const metaMetrics = [];
      const driveM = text.match(/(?:Google\s*Drive|Google\s*云端硬盘|云端硬盘)[\s\S]{0,40}?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i);
      const photosM = text.match(/(?:Google\s*Photos|Google\s*相册|相册)[\s\S]{0,40}?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i);
      const gmailM = text.match(/Gmail[\s\S]{0,40}?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i);
      if (driveM) metaMetrics.push({ label: "Drive", value: `${driveM[1]} ${driveM[2].toUpperCase()}` });
      if (photosM) metaMetrics.push({ label: "Photos", value: `${photosM[1]} ${photosM[2].toUpperCase()}` });
      if (gmailM) metaMetrics.push({ label: "Gmail", value: `${gmailM[1]} ${gmailM[2].toUpperCase()}` });

      items.push({
        id: "google-one-storage",
        used: usedGb,
        limit: limitGb,
        ...(metaMetrics.length > 0 ? { metaMetrics } : {}),
        statusNote: "已从 Google One 官方页面同步真实存储容量",
      });
    }

    const creditsRatio =
      text.match(/(?:AI\s*credits?|AI\s*积分|点\s*AI\s*积分)[\s\S]{0,30}?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:\/|of|共)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i) ||
      text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:\/|of|共)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:点\s*)?(?:AI\s*credits?|AI\s*积分)/i);

    if (creditsRatio) {
      const first = toNum(creditsRatio[1]);
      const total = toNum(creditsRatio[2]);
      if (first !== null && total !== null && total > 0) {
        const isRem = /剩余|remaining|left|可用|available/i.test(creditsRatio[0]);
        items.push({
          id: "extra-ai-credits",
          ...(isRem ? { remaining: first } : { used: first }),
          limit: total,
          statusNote: "已从 Google One 同步 AI Credits",
        });
      }
    } else {
      const creditsSingle =
        text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:点\s*)?(?:AI\s*credits?|AI\s*积分)\s*(?:remaining|left|可用|剩余)/i) ||
        text.match(/(?:剩余|可用|remaining|available)[\s\S]{0,20}?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:点\s*)?(?:AI\s*credits?|AI\s*积分)/i);
      if (creditsSingle) {
        const rem = toNum(creditsSingle[1]);
        if (rem !== null) {
          items.push({
            id: "extra-ai-credits",
            remaining: rem,
            statusNote: "已从 Google One 同步 AI Credits",
          });
        }
      }
    }

    // 在 one.google.com/ai 页面上识别当前会员方案标识（如 Google AI Pro (5 TB)）
    if (location.pathname.startsWith("/ai")) {
      const planMatch = text.match(/当前方案[\s\S]{0,40}?(Google\s*AI\s*(?:Pro|Ultra)(?:\s*\([^)]+\))?)/i);
      if (planMatch && items.length === 0) {
        items.push({
          id: "google-one-family-pool",
          statusNote: `已确认当前会员方案：${planMatch[1].replace(/\s+/g, " ").trim()}`,
        });
      }
    }

    return items;
  }

  function extractColab(text) {
    const items = [];
    // /signup 是套餐介绍与价格表页，严禁把价格表里的 "$9.99/100 个计算单元" 或 "$49.99/500 个计算单元" 当成用户额度
    if (location.pathname.startsWith("/signup")) {
      const currentCuMatch =
        text.match(/您目前有\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*个计算单元/i) ||
        text.match(/You\s+(?:currently\s+)?have\s+(\d+(?:,\d{3})*(?:\.\d+)?)\s+compute\s+units?/i);
      const hasGoogleAiPlan =
        /当前套餐[\s\S]{0,40}?Google\s*AI/i.test(text) ||
        /Current\s*plan[\s\S]{0,40}?Google\s*AI/i.test(text);

      if (currentCuMatch) {
        const rem = toNum(currentCuMatch[1]);
        if (rem !== null) {
          items.push({
            id: "google-colab-cu",
            remaining: rem,
            ...(rem > 200 ? { limit: rem } : {}),
            statusNote: hasGoogleAiPlan
              ? `已从 Colab 官方页面同步真实余额：剩余 ${rem} CU（Google AI 方案）`
              : `已从 Colab 官方页面同步真实余额：剩余 ${rem} CU`,
          });
          return items;
        }
      }

      if (hasGoogleAiPlan) {
        items.push({
          id: "google-colab-cu",
          used: 0,
          statusNote: "已确认 Google AI 方案 Colab 权益（打开任意笔记本查看资源时自动同步精确 CU）",
        });
      }
      return items;
    }

    const ratio = text.match(
      /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:\/|of|共)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:compute\s*units?|计算单元|\bCU\b)/i
    );
    if (ratio) {
      const first = toNum(ratio[1]);
      const limit = toNum(ratio[2]);
      if (first !== null && limit !== null && limit > 0) {
        const isRem = /剩余|remaining|left|available|可用/i.test(ratio[0]);
        items.push({
          id: "google-colab-cu",
          ...(isRem ? { remaining: first } : { used: first }),
          limit,
          statusNote: "已从 Colab 官方页面同步 Compute Units",
        });
        return items;
      }
    }

    const single =
      text.match(/(?:compute\s*units?|计算单元)[\s\S]{0,25}?(\d+(?:,\d{3})*(?:\.\d+)?)/i) ||
      text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:compute\s*units?|计算单元)/i);
    if (single) {
      const val = toNum(single[1]);
      if (val !== null) {
        const isUsed = /used|已用|消耗/i.test(single[0]);
        items.push({
          id: "google-colab-cu",
          ...(isUsed ? { used: val } : { remaining: val }),
          statusNote: "已从 Colab 官方页面同步 Compute Units",
        });
      }
    }
    return items;
  }

  function extractDeveloperProgram(text) {
    const items = [];
    // 必须命中实质权益/赠金文案，避免仅在导航栏出现 "开发者计划" 误判
    if (!/\$10|10\s*美元|cloud\s*credit|云端赠金|赠金|benefits|福利/i.test(text)) {
      return items;
    }

    const remMatch =
      text.match(/剩余赠金\s*[:：]\s*(?:US\$|\$)\s*(\d+(?:\.\d{1,2})?)/i) ||
      text.match(/Remaining\s*credits?\s*[:：]?\s*(?:US\$|\$)\s*(\d+(?:\.\d{1,2})?)/i) ||
      text.match(/(?:\$|US\$)\s*(\d+(?:\.\d{1,2})?)\s*(?:remaining|left|available|剩余)/i) ||
      text.match(/(?:剩余|可用)\s*(?:\$|US\$)?\s*(\d+(?:\.\d{1,2})?)\s*(?:美元|USD)?/i);
    const remaining = remMatch ? toNum(remMatch[1]) : undefined;
    const expiryMatch = text.match(/到期时间\s*[:：]\s*([^\s，。]+)/);
    const expirySuffix = expiryMatch ? `（到期：${expiryMatch[1]}）` : "";

    const hasAccountBound = /始终使用此结算账号|Always use this billing account/i.test(text);
    const claimed =
      (remaining !== null && remaining !== undefined) ||
      hasAccountBound ||
      /claimed|active|redeemed|已领取|已兑换|已激活/i.test(text);

    items.push({
      id: "dev-program-credit",
      limit: 10,
      claimedThisMonth: claimed,
      ...(remaining !== null && remaining !== undefined ? { remaining } : {}),
      statusNote:
        remaining !== null && remaining !== undefined
          ? `每月 $10 赠金已生效 · 剩余 $${remaining}${expirySuffix}`
          : claimed
            ? `已从 Developer Program 确认本月 $10 赠金已领取${expirySuffix}`
            : "已检查 Developer Program 权益页（未检测到已领取标记）",
    });
    return items;
  }

  function extractGcpBilling(text) {
    const items = [];
    const accountMatch = text.match(/\b([0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6})\b/);
    const discoveredBillingAccountId = accountMatch ? accountMatch[1] : undefined;

    // 1) /billing/<id>/credits 页面：精准匹配 GCP Free Credit（避免与 Developer Program $10 赠金重复计算）
    const freeCreditRow = text.match(
      /GCP\s*Free\s*Credit[\s\S]{0,40}?(?:可用|Available)\s+\d+%\s+(?:US\$|\$)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s+(?:US\$|\$)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i
    );
    if (freeCreditRow) {
      const rem = toNum(freeCreditRow[1]);
      const lim = toNum(freeCreditRow[2]);
      if (rem !== null && lim !== null && lim > 0) {
        items.push({
          id: "gcp-credits-billing",
          remaining: rem,
          limit: lim,
          statusNote: `已从 GCP 赠金页同步：GCP Free Credit 剩余 $${rem.toFixed(2)} / $${lim.toFixed(2)}`,
        });
        return { items, discoveredBillingAccountId };
      }
    }

    const remMatch =
      text.match(
        /(?:remaining\s*credit|credits?\s*remaining|promotional\s*credits?|剩余赠金|可用赠金|促销赠金)[\s\S]{0,25}?(?:US\$|\$)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i
      ) ||
      text.match(/(?:US\$|\$)\s*(\d+(?:\.\d{3})*(?:\.\d+)?)\s*(?:remaining|left|剩余)/i) ||
      text.match(/(?:赠金|剩余)[\s\S]{0,20}?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:美元|USD)/i);

    if (remMatch) {
      const rem = toNum(remMatch[1]);
      if (rem !== null) {
        items.push({
          id: "gcp-credits-billing",
          remaining: rem,
          statusNote: "已从 GCP Billing 页面同步可见赠金余额",
        });
      }
    } else {
      // 在结算账号列表页可先读取过去 30 天支出
      const spendMatch = text.match(/过去\s*30\s*天的支出[\s\S]{0,60}?(?:US\$|\$)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i) ||
        text.match(/(?:有效|Active)[\s\S]{0,30}?(?:US\$|\$)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i);
      if (spendMatch) {
        const spend = toNum(spendMatch[1]);
        if (spend !== null) {
          items.push({
            id: "gcp-credits-billing",
            used: spend,
            statusNote: discoveredBillingAccountId
              ? `已关联结算账号 ${discoveredBillingAccountId}（过去 30 天支出 $${spend}）`
              : `已从 GCP Billing 同步过去 30 天支出 $${spend}`,
          });
        }
      }
    }

    return { items, discoveredBillingAccountId };
  }

  function extractFlow(text) {
    const items = [];
    const combined = `${text}\n${getQuotaAriaText()}`;
    const isLoading = /正\s*在\s*加\s*载|Loading\.\.\./i.test(text);
    const musicMatch =
      combined.match(/(?:flow\s*music|music\s*credits?|音乐积分)[\s\S]{0,25}?(\d+(?:,\d{3})*)\s*(?:credits?|积分)/i) ||
      combined.match(/(\d+(?:,\d{3})*)\s*(?:music\s*credits?|音乐积分)/i);
    if (musicMatch) {
      const rem = toNum(musicMatch[1]);
      if (rem !== null) {
        items.push({
          id: "flow-music-credits",
          remaining: rem,
          statusNote: "已从 Google Flow 页面同步音乐积分",
        });
      }
    }

    const flowMatch =
      combined.match(/(?:flow\s*credits?|ai\s*credits?|ai\s*积分|credits?\s*remaining|remaining\s*credits?|可用积分|剩余积分)[\s\S]{0,20}?(\d+(?:,\d{3})*)/i) ||
      combined.match(/(\d+(?:,\d{3})*)\s*(?:flow\s*credits?|ai\s*credits?|ai\s*积分|credits?)/i);
    if (flowMatch) {
      const rem = toNum(flowMatch[1]);
      if (rem !== null) {
        items.push({
          id: "flow-credits",
          remaining: rem,
          statusNote: "已从 Google Flow 页面同步创意积分",
        });
      }
    }

    if (
      items.length === 0 &&
      /Google\s*Flow|Flow\s*Music|新建项目|New\s*project|Google\s*One\s*会员/i.test(combined)
    ) {
      items.push({
        id: "flow-credits",
        statusNote: "已确认 Google Flow 在线（当前首页未展示积分数，打开项目积分面板时自动同步）",
      });
    }

    return {
      items,
      loading: isLoading && !items.some((i) => typeof i.remaining === "number"),
    };
  }

  function extractGeminiWeb(text) {
    const hitLimit = /you['’]ve reached your.*limit|limit reached|已达到.*上限|暂时达到使用上限|try again later/i.test(
      text
    );
    const nearLimit = /almost at your limit|approaching.*limit|即将达到.*上限/i.test(text);
    const tierMatch = text.match(/\b(Pro|Ultra)\b/);
    const tierStr = tierMatch ? `${tierMatch[1]} 会员` : "网页端";

    return [
      {
        id: "gemini-web-flagship",
        statusNote: hitLimit
          ? `已触发限流提示（${tierStr}当前已达周期上限）`
          : nearLimit
            ? `接近周期上限（${tierStr}提示即将达限）`
            : `已确认 ${tierStr}在线（网页端正常，Google 不展示精确剩余次数）`,
      },
    ];
  }

  function extractNotebookLm(text) {
    const matches = text.match(/notebook|笔记本/gi);
    if (!matches) return [];
    const hasPro = /\bPRO\b/.test(text);
    const audioMatch = text.match(/(\d+)\s*(?:\/|of)\s*(\d+)\s*(?:audio\s*overviews?|音频概览)/i);
    if (audioMatch) {
      const used = toNum(audioMatch[1]);
      const limit = toNum(audioMatch[2]);
      if (used !== null && limit !== null) {
        return [
          {
            id: "gemini-notebook",
            used,
            limit,
            statusNote: hasPro
              ? "已确认 Gemini Notebook PRO（已同步 Audio Overviews 配额）"
              : "已从 NotebookLM 同步 Audio Overviews 配额",
          },
        ];
      }
    }
    return [
      {
        id: "gemini-notebook",
        statusNote: hasPro
          ? "已确认 Gemini Notebook PRO 在线"
          : "NotebookLM 已登录在线（未展示精确今日 Audio 计数）",
      },
    ];
  }

  function extractJules(text) {
    const hasPro = /\bPRO\b/.test(text);
    const windDown = /wind down on December 31,\s*2026/i.test(text);
    const dailyLimitMatch = text.match(
      /daily\s*session\s*limit\s*\(\s*(\d+)\s*\/\s*(\d+)\s*\)/i
    );
    if (dailyLimitMatch) {
      const used = toNum(dailyLimitMatch[1]);
      const limit = toNum(dailyLimitMatch[2]);
      if (used !== null && limit !== null) {
        const parts = ["已从 Jules 同步每日会话上限"];
        if (hasPro) parts.push("PRO");
        if (windDown) parts.push("将于 2026-12-31 停服");
        return [
          {
            id: "jules-tasks",
            used,
            limit,
            statusNote: parts.join(" · "),
          },
        ];
      }
    }

    const taskMatch = text.match(/(\d+)\s*(?:\/|of)\s*(\d+)\s*(?:tasks?|任务)/i);
    if (taskMatch) {
      const used = toNum(taskMatch[1]);
      const limit = toNum(taskMatch[2]);
      if (used !== null && limit !== null) {
        return [
          {
            id: "jules-tasks",
            used,
            limit,
            statusNote: "已从 Jules 页面同步任务配额",
          },
        ];
      }
    }
    return [
      {
        id: "jules-tasks",
        statusNote: hasPro ? "Jules PRO 页面已登录在线" : "Jules 页面已登录在线",
      },
    ];
  }

  function buildSnippet(text) {
    return text.replace(/\s+/g, " ").trim().slice(0, 600);
  }

  function extractForCurrentPage() {
    const text = getPageText();
    const gate = detectGate(text);
    const snippet = buildSnippet(text);
    if (gate) {
      return {
        skipped: true,
        reason: gate,
        host: location.hostname,
        finalUrl: location.href,
        snippet,
        items: [],
      };
    }

    const host = location.hostname;
    let items = [];
    let discoveredBillingAccountId;
    let loading = false;

    if (host === "one.google.com") items = extractGoogleOne(text);
    else if (host === "colab.research.google.com") items = extractColab(text);
    else if (host === "developers.google.com" || host === "me.developers.google.com") {
      items = extractDeveloperProgram(text);
    } else if (host === "console.cloud.google.com") {
      const gcpRes = extractGcpBilling(text);
      items = gcpRes.items;
      discoveredBillingAccountId = gcpRes.discoveredBillingAccountId;
    } else if (
      host === "flow.google.com" ||
      host === "www.flowmusic.app" ||
      host === "labs.google" ||
      host.endsWith(".labs.google")
    ) {
      const flowRes = extractFlow(text);
      items = flowRes.items;
      loading = flowRes.loading;
    } else if (host === "gemini.google.com") {
      items = extractGeminiWeb(text);
    } else if (host === "notebook.google.com" || host === "notebooklm.google.com") {
      items = extractNotebookLm(text);
    } else if (host === "jules.google" || host === "jules.google.com") {
      items = extractJules(text);
    }

    return {
      skipped: false,
      host,
      finalUrl: location.href,
      snippet,
      items,
      ...(loading ? { loading: true } : {}),
      ...(discoveredBillingAccountId ? { discoveredBillingAccountId } : {}),
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "EXTRACT_QUOTA") {
      try {
        sendResponse(extractForCurrentPage());
      } catch (err) {
        sendResponse({
          skipped: true,
          reason: String(err),
          finalUrl: location.href,
          snippet: "",
          items: [],
        });
      }
      return true;
    }
    return false;
  });

  setTimeout(() => {
    try {
      if (!chrome.runtime?.id) return;
      const result = extractForCurrentPage();
      if (!result.skipped && result.items.length > 0) {
        Promise.resolve(
          chrome.runtime.sendMessage({
            type: "PASSIVE_QUOTA_UPDATE",
            payload: result,
          })
        ).catch(() => {
          // ignore closed port or invalidated extension context
        });
      }
    } catch {
      // ignore passive extraction error
    }
  }, 4000);
})();
