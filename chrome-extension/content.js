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

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function parseCompactNum(raw) {
    const s = String(raw || "").replace(/,/g, "").trim().toUpperCase();
    const m = s.match(/^(\d+(?:\.\d+)?)([KMB])?$/);
    if (!m) return null;
    const base = Number(m[1]);
    if (!Number.isFinite(base)) return null;
    const mult = m[2] === "B" ? 1e9 : m[2] === "M" ? 1e6 : m[2] === "K" ? 1e3 : 1;
    return Math.round(base * mult * 100) / 100;
  }

  const CURRENCY_SYM = "(?:US\\$|CA\\$|AU\\$|HK\\$|NT\\$|S\\$|JP¥|CN¥|RMB|USD|EUR|GBP|JPY|¥|￥|\\$|€|£|₩)";
  const NUM_PART = "(\\d+(?:,\\d{3})*(?:\\.\\d+)?)";

  function isUsdCurrency(symbol) {
    const s = String(symbol || "").trim().toUpperCase();
    return !s || s === "$" || s === "US$" || s === "USD" || s === "美元";
  }

  function formatMoney(symbol, amount) {
    const sym = String(symbol || "$").trim();
    const isZeroDecimal = /^(?:JP¥|¥|￥|JPY|₩)$/i.test(sym) && Number.isInteger(amount);
    const formatted = amount.toLocaleString("en-US", {
      minimumFractionDigits: isZeroDecimal ? 0 : 2,
      maximumFractionDigits: 2,
    });
    return `${sym}${formatted}`;
  }

  function scaleToUsdLimit(rem, total, targetLimitUsd) {
    if (rem === null || total === null || total <= 0) return null;
    const ratio = Math.max(0, Math.min(1, rem / total));
    return Math.round(ratio * targetLimitUsd * 100) / 100;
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
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE") return;
        if (node.hidden || (node.hasAttribute && node.hasAttribute("hidden"))) return;
        try {
          const style = window.getComputedStyle(node);
          if (style && (style.display === "none" || style.visibility === "hidden")) return;
        } catch {
          // ignore detached / non-stylable nodes
        }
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

  function detectGate(visibleText, fullText) {
    const host = location.hostname;
    const href = location.href;
    const visibleHead = String(visibleText || "").slice(0, 2000);
    const checkHead = visibleHead || String(fullText || "").slice(0, 2000);
    if (host === "accounts.google.com" || href.includes("accounts.google.com/v3/signin")) {
      return "not_logged_in";
    }
    if (
      visibleHead &&
      /未能从\s*www\.gstatic\.com\s*加载|failed to load JavaScript|暂时屏蔽了您的账号或网络|temporarily blocked|too many requests|(?:http|status|error)\s*429|429\s+too\s+many\s+requests/i.test(
        visibleHead
      )
    ) {
      return "network_or_rate_limit";
    }
    if (
      /verify you are human|unusual traffic|recaptcha|i'm not a robot|人机验证/i.test(
        checkHead
      )
    ) {
      return "verification_or_login";
    }
    if (/请登录/i.test(checkHead) && /sign in|登录/i.test(checkHead.slice(0, 800))) {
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

    // 在 one.google.com/ai/activity 页面精准提取「AI 点数」余额
    if (
      location.pathname.startsWith("/ai/activity") ||
      /AI\s*点数活动记录|AI\s*credits\s*activity/i.test(text)
    ) {
      const activityMatch = text.match(/AI\s*(?:点数|积分|credits?)\s+(\d+(?:,\d{3})*)(?!\s*周岁)/i);
      if (activityMatch) {
        const rem = toNum(activityMatch[1]);
        if (rem !== null) {
          const existingIdx = items.findIndex((i) => i.id === "extra-ai-credits");
          const item =
            rem === 0
              ? {
                  id: "extra-ai-credits",
                  used: 0,
                  limit: 0,
                  metaMetrics: [{ label: "当前余额", value: "0 点" }],
                  statusNote: "已从 Google One AI 点数页同步：当前剩余 0 点（未加购额外点数）",
                }
              : {
                  id: "extra-ai-credits",
                  remaining: rem,
                  limit: Math.max(rem, 1000),
                  metaMetrics: [{ label: "当前余额", value: `${rem.toLocaleString("en-US")} 点` }],
                  statusNote: `已从 Google One AI 点数页同步：当前剩余 ${rem.toLocaleString("en-US")} 点`,
                };
          if (existingIdx >= 0) items[existingIdx] = item;
          else items.push(item);
        }
      }
      return items;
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
    // 必须命中实质赠金卡片文案，避免仅在导航栏出现 "benefits / 福利" 过早误判
    if (
      !/\$10|10\s*美元|每月\s*(?:US\$|CA\$|AU\$|HK\$|NT\$|S\$|JP¥|CN¥|¥|￥|\$|€|£|₩)\s*\d|cloud\s*credit|云端赠金|剩余赠金|remaining\s*credits?|始终使用此结算账号|Always use this billing account|到期时间|赠金/i.test(
        text
      )
    ) {
      return items;
    }

    const remMatch =
      text.match(new RegExp(`剩余赠金\\s*[:：]\\s*(${CURRENCY_SYM})\\s*${NUM_PART}`, "i")) ||
      text.match(new RegExp(`Remaining\\s*credits?\\s*[:：]?\\s*(${CURRENCY_SYM})\\s*${NUM_PART}`, "i")) ||
      text.match(new RegExp(`(${CURRENCY_SYM})\\s*${NUM_PART}\\s*(?:remaining|left|available|剩余)`, "i")) ||
      text.match(new RegExp(`(?:剩余|可用)\\s*(${CURRENCY_SYM})?\\s*${NUM_PART}\\s*(美元|USD)`, "i"));

    const remSym = remMatch ? remMatch[1] || remMatch[3] || "$" : "$";
    const remVal = remMatch ? toNum(remMatch[2]) : null;

    const monthlyGrantMatch =
      text.match(new RegExp(`每月\\s*(${CURRENCY_SYM})\\s*${NUM_PART}`, "i")) ||
      text.match(new RegExp(`(${CURRENCY_SYM})\\s*${NUM_PART}\\s*(?:monthly|per\\s*month|/\\s*month|每月)`, "i"));
    const grantSym = monthlyGrantMatch ? monthlyGrantMatch[1] : remSym;
    const grantVal = monthlyGrantMatch ? toNum(monthlyGrantMatch[2]) : null;

    const expiryMatch = text.match(/到期时间\s*[:：]\s*([^\s，。]+)/);
    const expirySuffix = expiryMatch ? `（到期：${expiryMatch[1]}）` : "";

    const hasAccountBound = /始终使用此结算账号|Always use this billing account/i.test(text);
    const claimed =
      remVal !== null ||
      hasAccountBound ||
      /claimed|active|redeemed|已领取|已兑换|已激活/i.test(text);

    if (remVal !== null && isUsdCurrency(remSym)) {
      items.push({
        id: "dev-program-credit",
        limit: 10,
        claimedThisMonth: claimed,
        remaining: remVal,
        statusNote: `每月 $10 赠金已生效 · 剩余 $${remVal}${expirySuffix}`,
      });
      return items;
    }

    if (remVal !== null && grantVal !== null && grantVal > 0) {
      const scaledUsd = scaleToUsdLimit(remVal, grantVal, 10);
      const localRemText = formatMoney(remSym, remVal);
      const localGrantText = formatMoney(grantSym, grantVal);
      items.push({
        id: "dev-program-credit",
        limit: 10,
        claimedThisMonth: claimed,
        ...(scaledUsd !== null ? { remaining: scaledUsd } : {}),
        metaMetrics: [{ label: "原币种余额", value: `${localRemText} / ${localGrantText}` }],
        statusNote: `每月赠金已生效 · 剩余 ${localRemText} / ${localGrantText}（按比例折算 $${scaledUsd ?? 0}/$10）${expirySuffix}`,
      });
      return items;
    }

    if (remVal !== null) {
      const localRemText = formatMoney(remSym, remVal);
      items.push({
        id: "dev-program-credit",
        limit: 10,
        claimedThisMonth: claimed,
        metaMetrics: [{ label: "原币种余额", value: localRemText }],
        statusNote: `每月赠金已生效 · 剩余 ${localRemText}${expirySuffix}`,
      });
      return items;
    }

    items.push({
      id: "dev-program-credit",
      limit: 10,
      claimedThisMonth: claimed,
      statusNote: claimed
        ? `已从 Developer Program 确认本月 $10 赠金已领取${expirySuffix}`
        : "已检查 Developer Program 权益页（未检测到已领取标记）",
    });
    return items;
  }

  function extractGcpBilling(text) {
    const items = [];
    const accountMatch =
      text.match(/\b([0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6})\b/) ||
      location.pathname.match(/\/billing\/([0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6})\b/i);
    const discoveredBillingAccountId = accountMatch ? accountMatch[1].toUpperCase() : undefined;

    let hasGcpCredit = false;

    // 1) /billing/<id>/credits 页面：精准匹配 GCP 通用/迎新赠金（支持 USD 与日元等本地币种）
    const freeCreditRow = text.match(
      new RegExp(
        `(GCP\\s*Free\\s*Credit|迎新赠金|Welcome\\s*Credit|Free\\s*Trial(?:\\s*Credit)?|免费试用赠金|Starter\\s*Credit|促销赠金)[\\s\\S]{0,60}?(?:可用|Available)\\s+(?:\\d+(?:\\.\\d+)?%\\s+)?(${CURRENCY_SYM})\\s*${NUM_PART}\\s+(${CURRENCY_SYM})\\s*${NUM_PART}`,
        "i"
      )
    );
    if (freeCreditRow) {
      const creditName = freeCreditRow[1].trim();
      const sym1 = freeCreditRow[2];
      const rem = toNum(freeCreditRow[3]);
      const sym2 = freeCreditRow[4];
      const lim = toNum(freeCreditRow[5]);
      if (rem !== null && lim !== null && lim > 0) {
        hasGcpCredit = true;
        if (isUsdCurrency(sym1) && isUsdCurrency(sym2)) {
          items.push({
            id: "gcp-credits-billing",
            remaining: rem,
            limit: lim,
            statusNote: `已从 GCP 赠金页同步：${creditName} 剩余 $${rem.toFixed(2)} / $${lim.toFixed(2)}`,
          });
        } else {
          const scaledUsd = scaleToUsdLimit(rem, lim, 300);
          const localRemText = formatMoney(sym1, rem);
          const localLimText = formatMoney(sym2, lim);
          items.push({
            id: "gcp-credits-billing",
            ...(scaledUsd !== null ? { remaining: scaledUsd } : {}),
            limit: 300,
            metaMetrics: [{ label: "原币种赠金", value: `${localRemText} / ${localLimText}` }],
            statusNote: `已从 GCP 赠金页同步：${creditName} 剩余 ${localRemText} / ${localLimText}（折算 $${scaledUsd ?? 0}/$300）`,
          });
        }
      }
    }

    // 2) 同页同步 Google Developer Program premium benefit - CREDIT_TYPE_MONTHLY
    const devBenefitRow = text.match(
      new RegExp(
        `Google\\s*Developer\\s*Program\\s*premium\\s*benefit(?:\\s*-\\s*CREDIT_TYPE_MONTHLY)?[\\s\\S]{0,80}?(?:可用|Available)\\s+(?:\\d+(?:\\.\\d+)?%\\s+)?(${CURRENCY_SYM})\\s*${NUM_PART}\\s+(${CURRENCY_SYM})\\s*${NUM_PART}`,
        "i"
      )
    );
    if (devBenefitRow) {
      const sym1 = devBenefitRow[1];
      const rem = toNum(devBenefitRow[2]);
      const sym2 = devBenefitRow[3];
      const lim = toNum(devBenefitRow[4]);
      if (rem !== null && lim !== null && lim > 0) {
        if (isUsdCurrency(sym1) && isUsdCurrency(sym2)) {
          items.push({
            id: "dev-program-credit",
            remaining: rem,
            limit: lim,
            claimedThisMonth: true,
            statusNote: `已从 GCP 赠金页同步月度赠金：剩余 $${rem.toFixed(2)} / $${lim.toFixed(2)}`,
          });
        } else {
          const scaledUsd = scaleToUsdLimit(rem, lim, 10);
          const localRemText = formatMoney(sym1, rem);
          const localLimText = formatMoney(sym2, lim);
          items.push({
            id: "dev-program-credit",
            ...(scaledUsd !== null ? { remaining: scaledUsd } : {}),
            limit: 10,
            claimedThisMonth: true,
            metaMetrics: [{ label: "原币种余额", value: `${localRemText} / ${localLimText}` }],
            statusNote: `已从 GCP 赠金页同步月度赠金：剩余 ${localRemText} / ${localLimText}（折算 $${scaledUsd ?? 0}/$10）`,
          });
        }
      }
    }

    if (!hasGcpCredit) {
      const remMatch =
        text.match(
          new RegExp(
            `(?:remaining\\s*credit|credits?\\s*remaining|promotional\\s*credits?|剩余赠金|可用赠金|促销赠金)[\\s\\S]{0,25}?(${CURRENCY_SYM})\\s*${NUM_PART}`,
            "i"
          )
        ) ||
        text.match(new RegExp(`(${CURRENCY_SYM})\\s*${NUM_PART}\\s*(?:remaining|left|剩余)`, "i")) ||
        text.match(new RegExp(`(?:赠金|剩余)[\\s\\S]{0,20}?()${NUM_PART}\\s*(?:美元|USD)`, "i"));

      if (remMatch) {
        const sym = remMatch[1] || "$";
        const rem = toNum(remMatch[2]);
        if (rem !== null) {
          if (isUsdCurrency(sym)) {
            items.push({
              id: "gcp-credits-billing",
              remaining: rem,
              statusNote: "已从 GCP Billing 页面同步可见赠金余额",
            });
          } else {
            const localRemText = formatMoney(sym, rem);
            items.push({
              id: "gcp-credits-billing",
              metaMetrics: [{ label: "原币种赠金", value: localRemText }],
              statusNote: `已从 GCP Billing 同步可见赠金余额：${localRemText}`,
            });
          }
        }
      } else {
        // 在结算账号列表页可先读取过去 30 天支出
        const spendMatch =
          text.match(new RegExp(`过去\\s*30\\s*天的支出[\\s\\S]{0,60}?(${CURRENCY_SYM})\\s*${NUM_PART}`, "i")) ||
          text.match(new RegExp(`(?:有效|Active)[\\s\\S]{0,30}?(${CURRENCY_SYM})\\s*${NUM_PART}`, "i"));
        if (spendMatch) {
          const sym = spendMatch[1] || "$";
          const spend = toNum(spendMatch[2]);
          if (spend !== null) {
            const spendText = isUsdCurrency(sym) ? `$${spend}` : formatMoney(sym, spend);
            items.push({
              id: "gcp-credits-billing",
              ...(isUsdCurrency(sym) ? { used: spend } : { metaMetrics: [{ label: "过去30天支出", value: spendText }] }),
              statusNote: discoveredBillingAccountId
                ? `已关联结算账号 ${discoveredBillingAccountId}（过去 30 天支出 ${spendText}）`
                : `已从 GCP Billing 同步过去 30 天支出 ${spendText}`,
            });
          }
        }
      }
    }

    return { items, discoveredBillingAccountId };
  }

  function getOverlayText() {
    if (!document.querySelectorAll) return "";
    const parts = [];
    const seen = new Set();
    try {
      const els = document.querySelectorAll(
        '[role="menu"], [role="dialog"], [data-radix-popper-content-wrapper]'
      );
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        const t = `${el.innerText || el.textContent || ""}`.replace(/\s+/g, " ").trim();
        if (t && !seen.has(t)) {
          seen.add(t);
          parts.push(t);
        }
      }
    } catch {
      // ignore selector error
    }
    return parts.join(" ");
  }

  function isElementVisible(el) {
    if (!el) return false;
    if (el.hidden || (el.hasAttribute && el.hasAttribute("hidden"))) return false;
    try {
      const style = window.getComputedStyle(el);
      if (style && (style.display === "none" || style.visibility === "hidden" || style.opacity === "0")) {
        return false;
      }
    } catch {
      // ignore style check error
    }
    if (typeof el.getBoundingClientRect === "function") {
      try {
        const rect = el.getBoundingClientRect();
        if (rect && rect.width <= 0 && rect.height <= 0) return false;
      } catch {
        // ignore rect error
      }
    }
    return true;
  }

  function getControlLabel(el) {
    if (!el) return "";
    const aria = el.getAttribute?.("aria-label") || "";
    const title = el.getAttribute?.("title") || "";
    const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
    return `${aria} ${title} ${txt}`.trim();
  }

  function closeMenuSafely(btn) {
    try {
      if (btn && btn.getAttribute?.("aria-expanded") === "true" && typeof btn.click === "function") {
        btn.click();
      }
    } catch {
      // ignore click close error
    }
    try {
      if (typeof KeyboardEvent === "function" && document.dispatchEvent) {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })
        );
      }
    } catch {
      // ignore Escape dispatch error
    }
  }

  function getFlowHiddenCreditsText() {
    if (!document.body || typeof document.body.querySelectorAll !== "function") return "";
    const parts = [];
    const seen = new Set();
    try {
      const els = document.body.querySelectorAll(
        'a[href*="flow_ai_credits_page"], a[href*="credits" i], [aria-label*="点数"], [aria-label*="credit" i]'
      );
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        const t = `${el.textContent || ""} ${el.getAttribute?.("aria-label") || ""}`
          .replace(/\s+/g, " ")
          .trim();
        if (t && !seen.has(t)) {
          seen.add(t);
          parts.push(t);
        }
      }
    } catch {
      // ignore selector error
    }
    const overlay = getOverlayText();
    if (overlay && !seen.has(overlay)) parts.push(overlay);
    return parts.join(" ");
  }

  function parseFlowCredits(combined) {
    const items = [];
    const musicMatch =
      combined.match(/(?:flow\s*music|music\s*credits?|音乐积分)[\s\S]{0,25}?(\d+(?:,\d{3})*)\s*(?:credits?|积分)/i) ||
      combined.match(/(\d+(?:,\d{3})*)\s*(?:music\s*credits?|音乐积分)/i);
    if (musicMatch) {
      const rem = toNum(musicMatch[1]);
      if (rem !== null) {
        items.push({
          id: "flow-music-credits",
          remaining: rem,
          limit: Math.max(10000, rem),
          statusNote: `已从 Google Flow 页面同步音乐积分：剩余 ${rem.toLocaleString("en-US")} Credits`,
        });
      }
    }

    const flowZhMatch = combined.match(
      /(\d+(?:,\d{3})*)\s*(?:个\s*)?(?:Google\s*Flow\s*点数|Flow\s*点数|AI\s*点数)/i
    );
    const flowMatch =
      flowZhMatch ||
      combined.match(
        /(?:flow\s*credits?|google\s*flow\s*credits?|ai\s*credits?|ai\s*积分|credits?\s*remaining|remaining\s*credits?|可用积分|剩余积分)[\s\S]{0,20}?(\d+(?:,\d{3})*)/i
      ) ||
      combined.match(
        /(\d+(?:,\d{3})*)\s*(?:google\s*flow\s*credits?|flow\s*credits?|ai\s*credits?|ai\s*积分|credits?)/i
      );
    if (flowMatch) {
      const rem = toNum(flowMatch[1]);
      if (rem !== null) {
        const formatted = rem.toLocaleString("en-US");
        items.push({
          id: "flow-credits",
          remaining: rem,
          limit: Math.max(1000, rem),
          metaMetrics: [{ label: "剩余点数", value: `${formatted} 点` }],
          statusNote: `已从 Google Flow 同步真实余额：剩余 ${formatted} 点数`,
        });
      }
    }
    return items;
  }

  function findFlowPanelTriggers() {
    if (!document.querySelectorAll) return [];
    const FLOW_EXCLUDE_RE = /download|下载|upgrade|升级|delete|删除|sign\s*out|退出|log\s*out|new|新建|close|关闭|try|watch|explore|grant/i;
    const accountButtons = [];
    const moreButtons = [];
    const seen = new Set();
    const winW = (typeof window !== "undefined" && window.innerWidth) || 1024;
    const els = document.querySelectorAll('button, [role="button"]');
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (!el || seen.has(el) || !isElementVisible(el)) continue;
      if (typeof el.click !== "function") continue;
      const label = getControlLabel(el);
      if (FLOW_EXCLUDE_RE.test(label)) continue;
      let rect = null;
      try {
        rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
      } catch {
        rect = null;
      }
      if (rect && rect.top >= 120) continue;

      const ariaTitle = `${el.getAttribute?.("aria-label") || ""} ${el.getAttribute?.("title") || ""}`.trim();
      const hasAvatarImg = Boolean(
        el.querySelector &&
          el.querySelector('img[src*="googleusercontent.com"], img[alt*="avatar" i], img[alt*="头像"], img[alt*="profile" i]')
      );
      const hasAnyImg = Boolean(el.querySelector && el.querySelector("img"));
      const isTopRightAvatar = Boolean(rect && rect.top < 120 && rect.right > winW - 180 && hasAnyImg);

      if (
        /Google\s*(?:账号|账户|Account)|账号|账户|个人资料|Account|Profile/i.test(ariaTitle) ||
        hasAvatarImg ||
        isTopRightAvatar
      ) {
        seen.add(el);
        accountButtons.push(el);
        continue;
      }

      if (
        /more_vert/i.test(label) ||
        /more|更多|菜单|menu/i.test(ariaTitle)
      ) {
        seen.add(el);
        moreButtons.push(el);
      }
    }
    return [...accountButtons, ...moreButtons];
  }

  async function extractFlow(text, allowInteract = false, isFinalAttempt = true) {
    let combined = `${text}\n${getQuotaAriaText()}\n${getFlowHiddenCreditsText()}`;
    const isLoading = /正\s*在\s*加\s*载|Loading\.\.\./i.test(text);
    let items = parseFlowCredits(combined);
    let hasFlowPoints = items.some((i) => i.id === "flow-credits" && typeof i.remaining === "number");
    let debugNote = "";

    if (!hasFlowPoints && allowInteract) {
      const triggers = findFlowPanelTriggers();
      if (triggers.length === 0) {
        debugNote = "[flowBtn=none]";
      } else {
        for (let tIdx = 0; tIdx < triggers.length; tIdx++) {
          const btn = triggers[tIdx];
          try {
            btn.click();
            for (let poll = 0; poll < 6; poll++) {
              await sleep(250);
              combined = `${getPageText()}\n${getQuotaAriaText()}\n${getFlowHiddenCreditsText()}`;
              const polled = parseFlowCredits(combined);
              if (polled.some((i) => i.id === "flow-credits" && typeof i.remaining === "number")) {
                items = polled;
                hasFlowPoints = true;
                break;
              }
              if (polled.length > items.length) {
                items = polled;
              }
            }
          } catch {
            // ignore click/poll error
          } finally {
            closeMenuSafely(btn);
          }
          if (hasFlowPoints) break;
        }
        if (!hasFlowPoints) {
          debugNote = `[flowBtn=tried:${triggers.length}]`;
        }
      }
    }

    if (!hasFlowPoints) {
      if (allowInteract && !isFinalAttempt) {
        return {
          items: [],
          loading: true,
          debugNote,
        };
      }
      if (
        items.length === 0 &&
        /Google\s*Flow|Flow\s*Music|新建项目|New\s*project|我们来创作|Google\s*One\s*会员/i.test(combined)
      ) {
        items.push({
          id: "flow-credits",
          statusNote: "已确认 Google Flow 在线（当前首页未展示积分数，打开项目积分面板时自动同步）",
        });
      }
    }

    return {
      items,
      loading: isLoading && !hasFlowPoints,
      debugNote,
    };
  }

  function findFlowMusicMenuButton() {
    if (!document.querySelector && !document.querySelectorAll) return null;
    const FM_EXCLUDE_RE = /grant\s*access|授予访问权限|授权|edit\s*profile|编辑|share|分享|play|播放|pause|暂停|sign\s*out|退出|log\s*out|upgrade|升级|delete|删除|subscribe|订阅/i;

    const exact = document.querySelector?.('button[aria-label="Settings menu"]');
    if (exact && typeof exact.click === "function" && isElementVisible(exact) && !FM_EXCLUDE_RE.test(getControlLabel(exact))) {
      return exact;
    }

    const els = document.querySelectorAll ? document.querySelectorAll('button, [role="button"]') : [];
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (!el || typeof el.click !== "function" || !isElementVisible(el)) continue;
      const label = getControlLabel(el);
      if (FM_EXCLUDE_RE.test(label)) continue;
      if (/settings|设置|偏好|preferences|account\s*menu|账号菜单|个人菜单|菜单/i.test(label)) {
        return el;
      }
    }

    // 结构兜底：左侧导航栏底部包含 <svg>/<img> 的小按钮，优先最靠底部
    const winH = (typeof window !== "undefined" && window.innerHeight) || 720;
    let bestBtn = null;
    let bestBottom = -1;
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (!el || typeof el.click !== "function" || !isElementVisible(el)) continue;
      if (el.tagName && el.tagName !== "BUTTON") continue;
      const label = getControlLabel(el);
      if (FM_EXCLUDE_RE.test(label)) continue;
      const hasGraphic = Boolean(el.querySelector && el.querySelector("svg, img"));
      if (!hasGraphic) continue;
      let rect = null;
      try {
        rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
      } catch {
        rect = null;
      }
      if (
        rect &&
        rect.left < 280 &&
        rect.bottom > winH - 180 &&
        rect.width > 0 &&
        rect.width < 220
      ) {
        if (rect.bottom > bestBottom) {
          bestBottom = rect.bottom;
          bestBtn = el;
        }
      }
    }
    return bestBtn;
  }

  function sanitizeFlowMusicHistory(src) {
    return String(src || "")
      .replace(/(?:Gifted|Granted)\s+\d+(?:,\d{3})*\s*credits?\b/gi, " ")
      .replace(/\d+(?:,\d{3})*\s*credits?\s*(?:granted|gifted)\b/gi, " ");
  }

  function triggerRadixMenuOpen(btn) {
    if (!btn) return;
    if (typeof btn.dispatchEvent === "function") {
      try {
        if (typeof PointerEvent === "function") {
          btn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
        }
      } catch {
        // ignore PointerEvent error
      }
      try {
        if (typeof MouseEvent === "function") {
          btn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
        }
      } catch {
        // ignore MouseEvent error
      }
    }
    if (typeof btn.click === "function") {
      btn.click();
    }
  }

  async function extractFlowMusic(text, allowInteract) {
    const isSettingsPage = Boolean(location.pathname && location.pathname.startsWith("/settings"));
    const findSettingsCredits = (src) =>
      src.match(/积分\s*(\d+(?:,\d{3})*)\s*可用/i) ||
      src.match(/Credits\s*(\d+(?:,\d{3})*)\s*(?:available|remaining)/i) ||
      src.match(/(\d+(?:,\d{3})*)\s*(?:可用\s*积分|credits?\s*(?:available|remaining))/i);

    const findMenuCredits = (src) => {
      const sanitized = sanitizeFlowMusicHistory(src);
      return (
        sanitized.match(/(\d+(?:,\d{3})*)\s*(?:credits?\b|积分|点数)/i) ||
        sanitized.match(/(?:credits?|积分|点数)\s*[:：]?\s*(\d+(?:,\d{3})*)/i)
      );
    };

    const parseTier = (src) => {
      const labelled = src.match(/(?:等级|Tier|Plan)\s*[:：]?\s*(Plus|Pro|Ultra|Free)\b/i);
      if (labelled) return labelled[1].toUpperCase();
      const fallback = src.match(/\b(PLUS|PRO|ULTRA|FREE)\b/i);
      return fallback ? fallback[1].toUpperCase() : "";
    };

    const overlayInit = getOverlayText();
    let workingText = `${String(text || "")}\n${overlayInit}`;
    const hasSettingsChrome = isSettingsPage || /积分[\s\S]{0,40}可用|Credits[\s\S]{0,40}available/i.test(workingText);

    // 1) 第一优先级：零点击直读 /settings 静态积分卡片
    let match = findSettingsCredits(workingText);

    // 2) 第二优先级：非 /settings 页（或弹层文本）走剔除流水后的通用匹配
    if (!match && !isSettingsPage) {
      match = findMenuCredits(workingText);
    } else if (!match && overlayInit) {
      match = findMenuCredits(overlayInit);
    }

    let debugNote = "";

    // 3) 非 /settings 页且允许交互时，兼容 Radix UI pointerdown 展开左下角设置菜单
    if (!match && !hasSettingsChrome && !isSettingsPage && allowInteract) {
      const btn = findFlowMusicMenuButton();
      if (!btn) {
        debugNote = "[menuBtn=none]";
      } else {
        try {
          triggerRadixMenuOpen(btn);
          for (let poll = 0; poll < 7; poll++) {
            await sleep(250);
            const curPage = getPageText();
            const curAria = getQuotaAriaText();
            const curOverlay = getOverlayText();
            workingText = `${curPage}\n${curAria}\n${curOverlay}`;
            match =
              findSettingsCredits(workingText) ||
              (curOverlay ? findMenuCredits(curOverlay) : null) ||
              findMenuCredits(workingText);
            if (match) break;
          }
        } catch {
          // ignore click/poll error
        } finally {
          closeMenuSafely(btn);
        }
        if (!match) {
          debugNote = "[menuBtn=found]";
        }
      }
    }

    if (match) {
      const rem = toNum(match[1]);
      if (rem !== null) {
        const tier = parseTier(workingText);
        const formatted = rem.toLocaleString("en-US");
        return {
          items: [
            {
              id: "flow-music-credits",
              remaining: rem,
              limit: Math.max(10000, rem),
              ...(tier ? { metaMetrics: [{ label: "方案", value: tier }] } : {}),
              statusNote: `已从 Flow Music 同步真实余额：剩余 ${formatted} Credits${tier ? `（${tier}）` : ""}`,
            },
          ],
          loading: false,
          debugNote: "",
        };
      }
    }

    return { items: [], loading: false, debugNote };
  }

  function extractAiStudio(text) {
    const trimmed = String(text || "").trim();
    if (
      trimmed.length < 20 ||
      !/Gemini\s*API|速率限制|Rate\s*Limit|结算|Billing|总请求次数|总输入\s*token/i.test(trimmed)
    ) {
      return [];
    }

    const tierMatch =
      trimmed.match(/第\s*(\d+)\s*层级/) ||
      trimmed.match(/Tier\s*(\d+)/i) ||
      trimmed.match(/付费\s*(\d+)/);
    const tierLabel = tierMatch
      ? `Tier ${tierMatch[1]}`
      : /\bFree\b|免费层级/i.test(trimmed)
        ? "Free Tier"
        : "API";

    // 1) /rate-limit 速率限制页面
    if (
      location.pathname.startsWith("/rate-limit") ||
      /Gemini\s*API\s*速率限制|速率限制\s*[\(（]按模型[\)）]/i.test(trimmed)
    ) {
      const models = [];
      const rowRegex =
        /(Gemini\s+[A-Za-z0-9.\s]+?)\s+(?:文本输出模型|搜索接地|图像输出模型|音频模型|Text-out\s+models?|Search\s+grounding|Image-out\s+models?|[^\s]{2,12})\s+(?:(\d+(?:\.\d+)?[KMB]?)\s*\/\s*(\d+(?:\.\d+)?[KMB]?)|-)\s+(?:(\d+(?:\.\d+)?[KMB]?)\s*\/\s*(\d+(?:\.\d+)?[KMB]?)|-)\s+(\d+(?:\.\d+)?[KMB]?)\s*\/\s*(无限制|Unlimited|\d+(?:\.\d+)?[KMB]?)/gi;

      let m;
      while ((m = rowRegex.exec(trimmed)) !== null) {
        const name = m[1].replace(/\s+/g, " ").trim();
        const rpmUsed = m[2] ? parseCompactNum(m[2]) : null;
        const rpmLim = m[3] ? parseCompactNum(m[3]) : null;
        const tpmLim = m[5] ? parseCompactNum(m[5]) : null;
        const rpdUsed = parseCompactNum(m[6]);
        const rpdLim = /无限制|Unlimited/i.test(m[7]) ? null : parseCompactNum(m[7]);
        models.push({ name, rpmUsed, rpmLim, tpmLim, rpdUsed, rpdLim });
      }

      if (models.length > 0) {
        const finiteRpd = models.filter((x) => typeof x.rpdLim === "number" && x.rpdLim > 0);
        const topModel = (finiteRpd.length > 0 ? finiteRpd : models).reduce((a, b) =>
          (b.rpdUsed || 0) > (a.rpdUsed || 0) ? b : a
        );
        const peakRpmModel = models.reduce((a, b) =>
          (b.rpmUsed || 0) > (a.rpmUsed || 0) ? b : a
        );

        const metaMetrics = [{ label: "当前层级", value: tierLabel }];
        const activeTop = [...models]
          .sort((a, b) => (b.rpdUsed || 0) - (a.rpdUsed || 0))
          .slice(0, 3);
        for (const row of activeTop) {
          const shortName = row.name.replace(/^Gemini\s+/i, "").trim();
          const rpdText = row.rpdLim ? `${row.rpdUsed}/${row.rpdLim}` : `${row.rpdUsed}/∞`;
          metaMetrics.push({ label: shortName, value: `RPD ${rpdText}` });
        }

        const primaryLimit = topModel.rpdLim || 1500;
        const primaryUsed = topModel.rpdUsed || 0;
        return [
          {
            id: "ai-studio-gemini-api",
            used: primaryUsed,
            limit: primaryLimit,
            unit: "RPD",
            rateLimits: {
              tier: tierLabel,
              rpm: peakRpmModel.rpmLim || 0,
              tpm: topModel.tpmLim || peakRpmModel.tpmLim || 0,
              rpd: primaryLimit,
              recentPeakRpm: peakRpmModel.rpmUsed || 0,
            },
            metaMetrics,
            statusNote: `已从 AI Studio 速率限制同步（${tierLabel}）：${topModel.name} 峰值 RPD ${primaryUsed}/${topModel.rpdLim ?? "无限制"}`,
          },
        ];
      }
      return [];
    }

    // 2) /billing 结算页面
    if (
      location.pathname.startsWith("/billing") ||
      /Gemini\s*API\s*结算/i.test(trimmed)
    ) {
      const balMatch = trimmed.match(/赠金余额[\s\S]{0,20}?(?:US\$|\$)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i);
      const gcpCreditMatch = trimmed.match(/(?:US\$|\$)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*符合条件的\s*GCP\s*赠金/i);
      if (balMatch || gcpCreditMatch) {
        const metaMetrics = [{ label: "当前层级", value: tierLabel }];
        if (balMatch) metaMetrics.push({ label: "预付费余额", value: `$${balMatch[1]}` });
        if (gcpCreditMatch) metaMetrics.push({ label: "可用 GCP 赠金", value: `$${gcpCreditMatch[1]}` });
        return [
          {
            id: "ai-studio-gemini-api",
            metaMetrics,
            statusNote: `已从 AI Studio 结算页同步（${tierLabel}）${balMatch ? `：预付费余额 $${balMatch[1]}` : ""}`,
          },
        ];
      }
      return [];
    }

    // 3) /usage 用量页面
    if (location.pathname.startsWith("/usage") || /Gemini\s*API\s*用量/i.test(trimmed)) {
      const reqMatch = trimmed.match(/总请求次数[\s\S]{0,20}?(\d+(?:,\d{3})*)/i);
      const inMatch = trimmed.match(/总输入\s*token\s*数[\s\S]{0,20}?(\d+(?:,\d{3})*)/i);
      const outMatch = trimmed.match(/总输出\s*token\s*数[\s\S]{0,20}?(\d+(?:,\d{3})*)/i);
      if (reqMatch || inMatch || outMatch) {
        const metaMetrics = [{ label: "当前层级", value: tierLabel }];
        if (reqMatch) metaMetrics.push({ label: "90天请求", value: reqMatch[1] });
        if (inMatch) metaMetrics.push({ label: "输入 Token", value: inMatch[1] });
        if (outMatch) metaMetrics.push({ label: "输出 Token", value: outMatch[1] });
        return [
          {
            id: "ai-studio-gemini-api",
            metaMetrics,
            statusNote: `已从 AI Studio 用量页同步（${tierLabel}）：总请求 ${reqMatch ? reqMatch[1] : "--"} 次`,
          },
        ];
      }
      return [];
    }

    // 4) /spend 支出页面
    if (location.pathname.startsWith("/spend") || /Gemini\s*API\s*支出/i.test(trimmed)) {
      const spendMatch = trimmed.match(/每月支出上限[\s\S]{0,40}?(?:US\$|\$)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i);
      if (spendMatch) {
        return [
          {
            id: "ai-studio-gemini-api",
            metaMetrics: [
              { label: "当前层级", value: tierLabel },
              { label: "本月支出", value: `$${spendMatch[1]}` },
            ],
            statusNote: `已从 AI Studio 支出页同步（${tierLabel}）：本月支出 $${spendMatch[1]}`,
          },
        ];
      }
    }

    return [];
  }

  const MONTH_MAP = {
    jan: 0, january: 0,
    feb: 1, february: 1,
    mar: 2, march: 2,
    apr: 3, april: 3,
    may: 4,
    jun: 5, june: 5,
    jul: 6, july: 6,
    aug: 7, august: 7,
    sep: 8, sept: 8, september: 8,
    oct: 9, october: 9,
    nov: 10, november: 10,
    dec: 11, december: 11,
  };

  function to24Hour(hour, ampm) {
    let h = Number(hour);
    if (!Number.isFinite(h)) return null;
    if (ampm) {
      const a = String(ampm).toUpperCase();
      if (a === "PM" && h < 12) h += 12;
      if (a === "AM" && h === 12) h = 0;
    }
    if (h < 0 || h > 23) return null;
    return h;
  }

  function parseGeminiResetTime(rawText, now = new Date()) {
    const s = String(rawText || "").replace(/\s+/g, " ").trim();
    if (!s) return undefined;

    // 1) 中文完整/省略年份格式：2027年1月3日 16:45 或 1月3日16:45
    const zhDate = s.match(/(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2}):(\d{2})/);
    if (zhDate) {
      const explicitYear = zhDate[1] ? Number(zhDate[1]) : null;
      const month = Number(zhDate[2]) - 1;
      const day = Number(zhDate[3]);
      const hour = Number(zhDate[4]);
      const minute = Number(zhDate[5]);
      if (month >= 0 && month <= 11 && day >= 1 && day <= 31 && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        let year = explicitYear ?? now.getFullYear();
        const candidate = new Date(year, month, day, hour, minute, 0, 0);
        if (!explicitYear && candidate.getTime() < now.getTime() - 24 * 60 * 60 * 1000) {
          year += 1;
          candidate.setFullYear(year);
        }
        if (!Number.isNaN(candidate.getTime())) return candidate.toISOString();
      }
    }

    // 2) 英文月日时间格式：Jan 3, 4:45 PM / Jan 3 at 16:45
    const enDate = s.match(
      /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:,?\s*(\d{4}))?(?:,|\s+at)?\s+(\d{1,2}):(\d{2})\s*(AM|PM)?\b/i
    );
    if (enDate) {
      const month = MONTH_MAP[enDate[1].toLowerCase()];
      const day = Number(enDate[2]);
      const explicitYear = enDate[3] ? Number(enDate[3]) : null;
      const hour = to24Hour(enDate[4], enDate[6]);
      const minute = Number(enDate[5]);
      if (month !== undefined && day >= 1 && day <= 31 && hour !== null && minute >= 0 && minute <= 59) {
        let year = explicitYear ?? now.getFullYear();
        const candidate = new Date(year, month, day, hour, minute, 0, 0);
        if (!explicitYear && candidate.getTime() < now.getTime() - 24 * 60 * 60 * 1000) {
          year += 1;
          candidate.setFullYear(year);
        }
        if (!Number.isNaN(candidate.getTime())) return candidate.toISOString();
      }
    }

    // 3) 纯时间格式：20:45 或 8:45 PM
    const timeOnly = s.match(/\b(\d{1,2}):(\d{2})\s*(AM|PM)?\b/i);
    if (timeOnly) {
      const hour = to24Hour(timeOnly[1], timeOnly[3]);
      const minute = Number(timeOnly[2]);
      if (hour !== null && minute >= 0 && minute <= 59) {
        const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
        if (candidate.getTime() <= now.getTime()) {
          candidate.setDate(candidate.getDate() + 1);
        }
        if (!Number.isNaN(candidate.getTime())) return candidate.toISOString();
      }
    }

    return undefined;
  }

  function extractGeminiUsageBlock(blockText) {
    if (!blockText) return null;
    const pctMatch =
      blockText.match(/已使用\s*(\d+(?:\.\d+)?)\s*%/i) ||
      blockText.match(/(\d+(?:\.\d+)?)\s*%\s*(?:used|已使用)/i);
    if (!pctMatch) return null;
    const pct = Math.min(100, Math.max(0, Math.round(Number(pctMatch[1]) * 100) / 100));
    const resetMatch = blockText.match(/(?:重置时间|Resets?(?:\s+at)?)\s*[:：]?\s*([^\n|·。；;]{3,32})/i);
    const resetRaw = resetMatch ? resetMatch[1].replace(/已使用.*$/i, "").trim() : "";
    const resetIso = resetRaw ? parseGeminiResetTime(resetRaw) : undefined;
    return { pct, resetRaw, resetIso };
  }

  function extractGeminiWeb(text) {
    const trimmed = String(text || "").trim();
    if (trimmed.length < 20) return [];

    // 优先从「用量限额 PRO/ULTRA」标题读取真实等级；否则先剔除升级推广横幅再匹配，防止误判为 Ultra
    const headerTierMatch = trimmed.match(/(?:用量限额|Usage\s*limits?)\s*(PRO|ULTRA)\b/i);
    const sanitizedForTier = trimmed
      .replace(/使用\s*AI\s*Ultra[\s\S]{0,80}/gi, " ")
      .replace(/Upgrade\s+to\s+(?:Google\s+)?AI\s*Ultra[\s\S]{0,80}/gi, " ");
    const fallbackTierMatch = sanitizedForTier.match(/\b(Pro|Ultra)\b/i);
    const tierRaw = headerTierMatch ? headerTierMatch[1] : fallbackTierMatch ? fallbackTierMatch[1] : "";
    const tierNormalized = tierRaw ? tierRaw.toUpperCase() : "";
    const tierStr = tierNormalized ? `${tierNormalized} 会员` : "网页端";

    const isUsagePage =
      location.pathname.startsWith("/usage") ||
      /(?:用量限额|Usage\s*limits?)[\s\S]{0,200}(?:当前用量|Current\s*usage|每周限额|Weekly\s*limit)/i.test(
        trimmed
      );

    // 1) /usage 用量限额页面：精准解析双窗口百分比与重置时间
    if (isUsagePage) {
      const currentBlockMatch = trimmed.match(
        /(?:当前用量|Current\s*usage)([\s\S]{0,160}?)(?=(?:每周限额|Weekly\s*limit|使用\s*AI\s*Ultra|Upgrade\s+to|用量设置|Extra\s*usage|$))/i
      );
      const weeklyBlockMatch = trimmed.match(
        /(?:每周限额|Weekly\s*limit)([\s\S]{0,160}?)(?=(?:使用\s*AI\s*Ultra|Upgrade\s+to|用量设置|Extra\s*usage|$))/i
      );

      const currentData = currentBlockMatch ? extractGeminiUsageBlock(currentBlockMatch[1]) : null;
      const weeklyData = weeklyBlockMatch ? extractGeminiUsageBlock(weeklyBlockMatch[1]) : null;

      if (currentData || weeklyData) {
        const extraMatch = trimmed.match(/(?:额外用量|Extra\s*usage)\s*[:：]?\s*(已关闭|已开启|Off|On)/i);
        const metaMetrics = [];
        if (currentData) {
          metaMetrics.push({
            label: "当前用量",
            value: `${currentData.pct}%${currentData.resetRaw ? ` · ${currentData.resetRaw} 重置` : ""}`,
          });
        }
        if (weeklyData) {
          metaMetrics.push({
            label: "每周限额",
            value: `${weeklyData.pct}%${weeklyData.resetRaw ? ` · ${weeklyData.resetRaw} 重置` : ""}`,
          });
        }
        if (extraMatch) {
          const val = extraMatch[1];
          const label = /^off$/i.test(val) ? "已关闭" : /^on$/i.test(val) ? "已开启" : val;
          metaMetrics.push({ label: "额外用量", value: label });
        }

        const curText = currentData ? `${currentData.pct}%` : "--";
        const wkText = weeklyData ? `${weeklyData.pct}%` : "--";
        return [
          {
            id: "gemini-web-flagship",
            ...(currentData
              ? {
                  used: currentData.pct,
                  limit: 100,
                  unit: "%",
                  ...(currentData.resetIso ? { nextResetAt: currentData.resetIso } : {}),
                }
              : {}),
            ...(weeklyData
              ? {
                  secondaryUsed: weeklyData.pct,
                  secondaryLimit: 100,
                  secondaryUnit: "%",
                  ...(weeklyData.resetIso ? { secondaryNextResetAt: weeklyData.resetIso } : {}),
                }
              : {}),
            ...(metaMetrics.length > 0 ? { metaMetrics } : {}),
            statusNote: `已从 Gemini 用量限额页同步（${tierStr}）：当前已用 ${curText} · 每周已用 ${wkText}`,
          },
        ];
      }

      // 在 /usage 页面但卡片百分比尚未渲染完，返回空数组继续轮询
      return [];
    }

    // 2) 非 /usage 页面（如 /app）：仅在命中实质页面内容后才返回在线状态，防止白屏假 ok
    if (
      !/Gemini|发起新对话|Ask\s*Gemini|New\s*chat|已达到.*上限|limit\s*reached/i.test(trimmed)
    ) {
      return [];
    }

    const hitLimit = /you['’]ve reached your.*limit|limit reached|已达到.*上限|暂时达到使用上限|try again later/i.test(
      trimmed
    );
    const nearLimit = /almost at your limit|approaching.*limit|即将达到.*上限/i.test(trimmed);

    return [
      {
        id: "gemini-web-flagship",
        statusNote: hitLimit
          ? `已触发限流提示（${tierStr}当前已达周期上限）`
          : nearLimit
            ? `接近周期上限（${tierStr}提示即将达限）`
            : `已确认 ${tierStr}在线（网页端正常，打开用量限额页可同步精确百分比）`,
      },
    ];
  }

  function parseNotebookUsageDialogText(dialogText) {
    const curMatch = dialogText.match(
      /(?:当前\s*Gemini\s*Notebook\s*AI\s*用量|Current\s*Gemini\s*Notebook\s*(?:AI\s*)?usage|当前用量)([\s\S]{0,160}?)(?=(?:每周限额|Weekly\s*limit|升级到|Upgrade\s+to|$))/i
    );
    const wkMatch = dialogText.match(
      /(?:每周限额|Weekly\s*limit)([\s\S]{0,160}?)(?=(?:升级到|Upgrade\s+to|$))/i
    );
    const curData = curMatch ? extractGeminiUsageBlock(curMatch[1]) : null;
    const wkData = wkMatch ? extractGeminiUsageBlock(wkMatch[1]) : null;
    if (!curData && !wkData) return null;

    const metaMetrics = [];
    if (curData) {
      metaMetrics.push({
        label: "当前用量",
        value: `${curData.pct}%${curData.resetRaw ? ` · ${curData.resetRaw} 重置` : ""}`,
      });
    }
    if (wkData) {
      metaMetrics.push({
        label: "每周限额",
        value: `${wkData.pct}%${wkData.resetRaw ? ` · ${wkData.resetRaw} 重置` : ""}`,
      });
    }
    return { curData, wkData, metaMetrics };
  }

  async function extractNotebookLm(text, allowInteract) {
    let trimmed = String(text || "").trim();
    const hasPro = /\bPRO\b/.test(trimmed);
    const audioMatch = trimmed.match(/(\d+)\s*(?:\/|of)\s*(\d+)\s*(?:audio\s*overviews?|音频概览)/i);
    if (
      /正在加载笔记本|Loading\s*notebooks/i.test(trimmed) &&
      !hasPro &&
      !audioMatch &&
      !/Gemini\s*Notebook\s*AI\s*用量和限额/i.test(trimmed)
    ) {
      return { items: [], loading: true };
    }

    let dialogParsed = parseNotebookUsageDialogText(trimmed);

    if (!dialogParsed && allowInteract && document.querySelector && document.querySelectorAll) {
      const settingsBtn = document.querySelector(
        'button[aria-label="设置"], button[aria-label="Settings"]'
      );
      if (settingsBtn && typeof settingsBtn.click === "function") {
        try {
          settingsBtn.click();
          await sleep(250);
          const candidates = document.querySelectorAll('[role="menuitem"], button');
          let usageItem = null;
          for (let i = 0; i < candidates.length; i++) {
            const el = candidates[i];
            const aria = (el.getAttribute?.("aria-label") || "").trim();
            const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
            if (/管理订阅|Manage|升级|Upgrade/i.test(`${aria} ${txt}`)) continue;
            if (/显示用量对话框|Show usage dialog|^用量$|^Usage$/i.test(aria) || /^用量$|^Usage$/i.test(txt)) {
              usageItem = el;
              break;
            }
          }
          if (usageItem && typeof usageItem.click === "function") {
            usageItem.click();
            await sleep(400);
            const dialogEl = document.querySelector('[role="dialog"], mat-dialog-container');
            const dialogText = dialogEl ? `${dialogEl.innerText || dialogEl.textContent || ""}` : getPageText();
            dialogParsed = parseNotebookUsageDialogText(dialogText);
            if (dialogEl) {
              const closeBtn =
                dialogEl.querySelector?.('button[aria-label*="关闭" i], button[aria-label*="close" i]') ||
                dialogEl.querySelector?.("button");
              const closeText = closeBtn ? `${closeBtn.textContent || ""}` : "";
              if (closeBtn && !/升级|Upgrade/i.test(closeText)) {
                try {
                  closeBtn.click();
                } catch {
                  // ignore close error
                }
              }
            }
          }
        } catch {
          // ignore interaction error and fall back to PRO check
        }
      }
    }

    if (dialogParsed) {
      const { curData, wkData, metaMetrics } = dialogParsed;
      const curText = curData ? `${curData.pct}%` : "--";
      const wkText = wkData ? `${wkData.pct}%` : "--";
      return {
        items: [
          {
            id: "gemini-notebook",
            ...(curData
              ? {
                  used: curData.pct,
                  limit: 100,
                  unit: "%",
                  ...(curData.resetIso ? { nextResetAt: curData.resetIso } : {}),
                }
              : {}),
            ...(wkData
              ? {
                  secondaryLabel: "每周限额",
                  secondaryUsed: wkData.pct,
                  secondaryLimit: 100,
                  secondaryUnit: "%",
                  ...(wkData.resetIso ? { secondaryNextResetAt: wkData.resetIso } : {}),
                }
              : {}),
            ...(metaMetrics.length > 0 ? { metaMetrics } : {}),
            statusNote: `已从 Gemini Notebook 用量限额同步${hasPro ? "（PRO）" : ""}：当前已用 ${curText} · 每周已用 ${wkText}`,
          },
        ],
        loading: false,
      };
    }

    const matches = trimmed.match(/notebook|笔记本/gi);
    if (!matches) return { items: [], loading: false };
    if (audioMatch) {
      const used = toNum(audioMatch[1]);
      const limit = toNum(audioMatch[2]);
      if (used !== null && limit !== null) {
        return {
          items: [
            {
              id: "gemini-notebook",
              used,
              limit,
              statusNote: hasPro
                ? "已确认 Gemini Notebook PRO（已同步 Audio Overviews 配额）"
                : "已从 NotebookLM 同步 Audio Overviews 配额",
            },
          ],
          loading: false,
        };
      }
    }
    return {
      items: [
        {
          id: "gemini-notebook",
          statusNote: hasPro
            ? "已确认 Gemini Notebook PRO 在线"
            : "NotebookLM 已登录在线（未展示精确今日 Audio 计数）",
        },
      ],
      loading: false,
    };
  }

  function extractJules(text) {
    const trimmed = String(text || "").trim();
    if (
      trimmed.length < 20 ||
      !/jules|session|task|\bPRO\b|wind\s*down/i.test(trimmed)
    ) {
      return [];
    }
    const hasPro = /\bPRO\b/.test(trimmed);
    const windDown = /wind down on December 31,\s*2026/i.test(trimmed);
    const dailyLimitMatch = trimmed.match(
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

    const taskMatch = trimmed.match(/(\d+)\s*(?:\/|of)\s*(\d+)\s*(?:tasks?|任务)/i);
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

  async function extractForCurrentPage({ allowInteract = false, isFinalAttempt = true } = {}) {
    const visibleText = ((document.body && document.body.innerText) || "").trim();
    const text = getPageText();
    const gate = detectGate(visibleText, text);
    let snippet = buildSnippet(text);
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
    let debugNote = "";

    if (host === "one.google.com") items = extractGoogleOne(text);
    else if (host === "colab.research.google.com") items = extractColab(text);
    else if (host === "developers.google.com" || host === "me.developers.google.com") {
      items = extractDeveloperProgram(text);
    } else if (host === "console.cloud.google.com") {
      const gcpRes = extractGcpBilling(text);
      items = gcpRes.items;
      discoveredBillingAccountId = gcpRes.discoveredBillingAccountId;
    } else if (host === "aistudio.google.com") {
      items = extractAiStudio(text);
    } else if (host === "www.flowmusic.app") {
      const fmRes = await extractFlowMusic(text, allowInteract);
      items = fmRes.items;
      loading = fmRes.loading;
      debugNote = fmRes.debugNote || "";
    } else if (
      host === "flow.google.com" ||
      host === "labs.google" ||
      host.endsWith(".labs.google")
    ) {
      const flowRes = await extractFlow(text, allowInteract, isFinalAttempt);
      items = flowRes.items;
      loading = flowRes.loading;
      debugNote = flowRes.debugNote || "";
    } else if (host === "gemini.google.com") {
      items = extractGeminiWeb(text);
    } else if (host === "notebook.google.com" || host === "notebooklm.google.com") {
      const nbRes = await extractNotebookLm(text, allowInteract);
      items = nbRes.items;
      loading = nbRes.loading;
    } else if (host === "jules.google" || host === "jules.google.com") {
      items = extractJules(text);
    }

    if (debugNote) {
      const suffix = ` ${debugNote}`;
      snippet = snippet.length + suffix.length <= 600
        ? `${snippet}${suffix}`
        : `${snippet.slice(0, Math.max(0, 600 - suffix.length))}${suffix}`;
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
      const isFinalAttempt = msg.isFinalAttempt === undefined ? true : Boolean(msg.isFinalAttempt);
      extractForCurrentPage({ allowInteract: true, isFinalAttempt })
        .then((res) => sendResponse(res))
        .catch((err) => {
          sendResponse({
            skipped: true,
            reason: String(err),
            finalUrl: location.href,
            snippet: "",
            items: [],
          });
        });
      return true;
    }
    return false;
  });

  setTimeout(() => {
    if (!chrome.runtime?.id) return;
    extractForCurrentPage({ allowInteract: false })
      .then((result) => {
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
      })
      .catch(() => {
        // ignore passive extraction error
      });
  }, 4000);
})();
