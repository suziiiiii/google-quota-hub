import React, { useRef, useState } from "react";
import type {
  AlertThresholds,
  BridgeConfigPublic,
  CategoryId,
  ComputedQuotaItem,
  GcpSyncConfigPublic,
  PlanTier,
  ResetCycle,
} from "../../shared/types";
import { CloseIcon } from "../icons";

/* ============================================================================
 * 1. 新增 / 编辑配额卡片弹窗
 * ============================================================================ */
interface ItemModalProps {
  initial?: ComputedQuotaItem | null;
  busy: boolean;
  onClose: () => void;
  onSave: (payload: Record<string, unknown>) => void;
  onDelete?: (id: string) => void;
}

export const ItemModal: React.FC<ItemModalProps> = ({
  initial,
  busy,
  onClose,
  onSave,
  onDelete,
}) => {
  const [name, setName] = useState(initial?.name ?? "");
  const [subtitle, setSubtitle] = useState(initial?.subtitle ?? "");
  const [category, setCategory] = useState<CategoryId>(
    initial?.category ?? "gemini_api"
  );
  const [unit, setUnit] = useState(initial?.unit ?? "次");
  const [used, setUsed] = useState(String(initial?.used ?? 0));
  const [limit, setLimit] = useState(String(initial?.limit ?? 100));
  const [step, setStep] = useState(String(initial?.step ?? 1));
  const [cycle, setCycle] = useState<ResetCycle>(initial?.cycle ?? "monthly");
  const [officialUrl, setOfficialUrl] = useState(initial?.officialUrl ?? "");
  const [officialLinkLabel, setOfficialLinkLabel] = useState(
    initial?.officialLinkLabel ?? ""
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [enableSecondary, setEnableSecondary] = useState(
    Boolean(initial?.secondaryWindow)
  );
  const [secLabel, setSecLabel] = useState(
    initial?.secondaryWindow?.label ?? "每周滚动上限"
  );
  const [secUsed, setSecUsed] = useState(
    String(initial?.secondaryWindow?.used ?? 0)
  );
  const [secLimit, setSecLimit] = useState(
    String(initial?.secondaryWindow?.limit ?? 500)
  );
  const [secCycle, setSecCycle] = useState<ResetCycle>(
    initial?.secondaryWindow?.cycle ?? "weekly"
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !unit.trim()) return;
    const payload: Record<string, unknown> = {
      ...(initial?.id ? { id: initial.id } : {}),
      name: name.trim(),
      subtitle: subtitle.trim(),
      category,
      unit: unit.trim(),
      used: Number(used) || 0,
      limit: Number(limit) || 0,
      step: Math.max(0.1, Number(step) || 1),
      cycle,
      officialUrl: officialUrl.trim(),
      officialLinkLabel: officialLinkLabel.trim(),
      notes: notes.trim(),
    };
    if (enableSecondary) {
      payload.secondaryWindow = {
        label: secLabel.trim() || "次周期上限",
        used: Number(secUsed) || 0,
        limit: Number(secLimit) || 0,
        unit: unit.trim(),
        cycle: secCycle,
        nextResetAt: initial?.secondaryWindow?.nextResetAt,
      };
    }
    onSave(payload);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 className="modal-title">
            {initial ? `编辑配额项 · ${initial.name}` : "新增自定义配额项"}
          </h2>
          <button type="button" className="btn btn-xs btn-ghost" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="form-grid">
          <div className="form-field full">
            <label className="form-label">应用 / 额度名称 *</label>
            <input
              className="form-input"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：Vertex AI 实验赠金 / Veo 3 专项额度"
            />
          </div>

          <div className="form-field full">
            <label className="form-label">副标题说明</label>
            <input
              className="form-input"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="简短描述配额用途或统计口径"
            />
          </div>

          <div className="form-field">
            <label className="form-label">所属分类</label>
            <select
              className="form-select"
              value={category}
              onChange={(e) => setCategory(e.target.value as CategoryId)}
            >
              <option value="credits_billing">赠金与账单</option>
              <option value="gemini_api">Gemini & AI Studio</option>
              <option value="dev_compute">开发与 Colab</option>
              <option value="ai_credits_media">AI 积分与媒体</option>
              <option value="ecosystem_storage">生态与存储</option>
            </select>
          </div>

          <div className="form-field">
            <label className="form-label">重置周期</label>
            <select
              className="form-select"
              value={cycle}
              onChange={(e) => setCycle(e.target.value as ResetCycle)}
            >
              <option value="5h">5 小时滑动窗口</option>
              <option value="daily">每日重置</option>
              <option value="weekly">每周滚动重置</option>
              <option value="monthly">每月重置</option>
              <option value="fixed_expiry">固定到期日</option>
              <option value="none">无周期重置（如总存储）</option>
            </select>
          </div>

          <div className="form-field">
            <label className="form-label">已用数值</label>
            <input
              className="form-input"
              type="number"
              step="any"
              min="0"
              value={used}
              onChange={(e) => setUsed(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label">总额上限 *</label>
            <input
              className="form-input"
              type="number"
              step="any"
              min="0"
              required
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label">计量单位 *</label>
            <input
              className="form-input"
              required
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="USD / Credits / CU / 次 / GB"
            />
          </div>

          <div className="form-field">
            <label className="form-label">快捷 +/- 步长</label>
            <input
              className="form-input"
              type="number"
              step="any"
              min="0.1"
              value={step}
              onChange={(e) => setStep(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label">官方查询链接</label>
            <input
              className="form-input"
              type="url"
              value={officialUrl}
              onChange={(e) => setOfficialUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>

          <div className="form-field">
            <label className="form-label">按钮显示名</label>
            <input
              className="form-input"
              value={officialLinkLabel}
              onChange={(e) => setOfficialLinkLabel(e.target.value)}
              placeholder="例如：打开控制台"
            />
          </div>

          <div className="form-field full">
            <label className="form-label" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="checkbox"
                checked={enableSecondary}
                onChange={(e) => setEnableSecondary(e.target.checked)}
              />
              启用双窗口配额追踪（如 5 小时窗口 + 每周总上限）
            </label>
          </div>

          {enableSecondary && (
            <>
              <div className="form-field">
                <label className="form-label">次窗口名称</label>
                <input
                  className="form-input"
                  value={secLabel}
                  onChange={(e) => setSecLabel(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">次窗口周期</label>
                <select
                  className="form-select"
                  value={secCycle}
                  onChange={(e) => setSecCycle(e.target.value as ResetCycle)}
                >
                  <option value="weekly">每周滚动</option>
                  <option value="monthly">每月重置</option>
                  <option value="daily">每日重置</option>
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">次窗口已用</label>
                <input
                  className="form-input"
                  type="number"
                  step="any"
                  min="0"
                  value={secUsed}
                  onChange={(e) => setSecUsed(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">次窗口上限</label>
                <input
                  className="form-input"
                  type="number"
                  step="any"
                  min="0"
                  value={secLimit}
                  onChange={(e) => setSecLimit(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="form-field full">
            <label className="form-label">备注说明</label>
            <input
              className="form-input"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="可选：补充计算口径或提醒信息"
            />
          </div>

          <div className="form-field full">
            <div className="modal-actions" style={{ justifyContent: "space-between" }}>
              <div>
                {initial && onDelete && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busy}
                    onClick={() => onDelete(initial.id)}
                  >
                    删除此项
                  </button>
                )}
              </div>
              <div className="modal-actions">
                <button type="button" className="btn" onClick={onClose}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  保存配置
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. 快速导入与 JSON 备份弹窗
 * ============================================================================ */
interface ImportModalProps {
  busy: boolean;
  onClose: () => void;
  onRunImportExport: (
    mode: "export" | "import_json" | "parse_text",
    payload?: string
  ) => Promise<{ ok: boolean; message: string; exportJson?: string }>;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  busy,
  onClose,
  onRunImportExport,
}) => {
  const [tab, setTab] = useState<"parse_text" | "import_json" | "export">("parse_text");
  const [textPayload, setTextPayload] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const handleAction = async () => {
    setFeedback(null);
    const res = await onRunImportExport(tab, tab === "export" ? undefined : textPayload);
    if (res.exportJson) {
      setTextPayload(res.exportJson);
    }
    setFeedback({ ok: res.ok, msg: res.message });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 className="modal-title">快速导入 / 智能文本解析 / 备份导出</h2>
          <button type="button" className="btn btn-xs btn-ghost" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <div className="tabs-scroll">
          <button
            type="button"
            className={`tab-btn ${tab === "parse_text" ? "active" : ""}`}
            onClick={() => {
              setTab("parse_text");
              setFeedback(null);
            }}
          >
            粘贴官方用量文本
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "import_json" ? "active" : ""}`}
            onClick={() => {
              setTab("import_json");
              setFeedback(null);
            }}
          >
            导入 JSON / 本地统计
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "export" ? "active" : ""}`}
            onClick={() => {
              setTab("export");
              setFeedback(null);
            }}
          >
            导出 JSON 备份
          </button>
        </div>

        {tab === "parse_text" && (
          <div className="card-subtitle">
            直接粘贴 Google 官方页面复制的用量行，系统将自动匹配并更新对应卡片（标记为「本地导入」）。示例：
            <br />
            <code>Colab Compute Units: 137.5 / 200</code>
            <br />
            <code>Flow Credits 剩余 620 / 1000</code>
            <br />
            <code>Google One 已使用 684 GB / 2 TB</code>
          </div>
        )}

        {tab === "import_json" && (
          <div className="card-subtitle">
            支持粘贴本插件导出的完整 JSON 备份，或 Antigravity 本地统计 JSON（如{" "}
            <code>{"{\"antigravity\":{\"window5hUsed\":45,\"weeklyUsed\":260}}"}</code>）。
          </div>
        )}

        {tab === "export" && (
          <div className="card-subtitle">
            点击下方「生成导出 JSON」，将返回脱敏后的完整配额配置备份（不包含任何私钥路径）。
          </div>
        )}

        <textarea
          className="form-textarea"
          value={textPayload}
          onChange={(e) => setTextPayload(e.target.value)}
          placeholder={
            tab === "export"
              ? "点击「生成导出 JSON」后将在此处显示备份内容，可全选复制保存。"
              : "在此粘贴文本或 JSON..."
          }
        />

        {feedback && (
          <div className={`banner ${feedback.ok ? "banner-success" : "banner-danger"}`}>
            <span style={{ whiteSpace: "pre-line" }}>{feedback.msg}</span>
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={handleAction}>
            {tab === "parse_text"
              ? "智能解析并更新"
              : tab === "import_json"
                ? "确认导入 JSON"
                : "生成导出 JSON"}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. 设置与套餐预设抽屉弹窗
 * ============================================================================ */
interface SettingsModalProps {
  plan: PlanTier;
  gcp: GcpSyncConfigPublic;
  thresholds: AlertThresholds;
  bridge: BridgeConfigPublic;
  dataDirHint: string;
  busy: boolean;
  onClose: () => void;
  onApplyPreset: (plan: PlanTier, keepCustom: boolean) => void;
  onResetDemoData: () => void;
  onSaveSettings: (payload: {
    gcp: {
      enabled: boolean;
      projectId: string;
      billingAccountId: string;
      authMode: "adc" | "keyfile";
      keyFilePath?: string;
    };
    thresholds: AlertThresholds;
  }) => void;
  onTestSync: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  plan,
  gcp,
  thresholds,
  bridge,
  dataDirHint,
  busy,
  onClose,
  onApplyPreset,
  onResetDemoData,
  onSaveSettings,
  onTestSync,
}) => {
  const [selectedPlan, setSelectedPlan] = useState<PlanTier>(plan);
  const [keepCustom, setKeepCustom] = useState(true);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "manual">("idle");
  const tokenInputRef = useRef<HTMLInputElement | null>(null);

  const [enabled, setEnabled] = useState(gcp.enabled);
  const [projectId, setProjectId] = useState(gcp.projectId);
  const [billingAccountId, setBillingAccountId] = useState(gcp.billingAccountId);
  const [authMode, setAuthMode] = useState<"adc" | "keyfile">(gcp.authMode);
  const [keyFilePath, setKeyFilePath] = useState("");

  const [warnPct, setWarnPct] = useState(String(thresholds.warningPercent));
  const [critPct, setCritPct] = useState(String(thresholds.criticalPercent));

  const handleCopyToken = async () => {
    const input = tokenInputRef.current;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(bridge.token);
        setCopyStatus("copied");
        setTimeout(() => setCopyStatus("idle"), 2000);
        return;
      }
    } catch {
      // clipboard API blocked inside sandboxed iframe
    }

    if (input) {
      input.focus();
      input.select();
      try {
        const ok = document.execCommand("copy");
        if (ok) {
          setCopyStatus("copied");
          setTimeout(() => setCopyStatus("idle"), 2000);
          return;
        }
      } catch {
        // fallback to manual Ctrl+C prompt
      }
    }
    setCopyStatus("manual");
    setTimeout(() => setCopyStatus("idle"), 3500);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      gcp: {
        enabled,
        projectId,
        billingAccountId,
        authMode,
        ...(authMode === "keyfile" && keyFilePath.trim() ? { keyFilePath: keyFilePath.trim() } : {}),
      },
      thresholds: {
        warningPercent: Number(warnPct) || 80,
        criticalPercent: Number(critPct) || 95,
      },
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 className="modal-title">设置、套餐模板与 GCP 官方 API 同步</h2>
          <button type="button" className="btn btn-xs btn-ghost" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        {/* 1. 套餐预设一键切换 */}
        <div className="section-box">
          <h3 className="section-title">1. Google 会员套餐预设模板</h3>
          <div className="card-subtitle">
            切换套餐将按官方权益重置内置卡片的默认上限（可选择保留您自定义的卡片）。
          </div>
          <div className="form-grid">
            <div className="form-field">
              <select
                className="form-select"
                value={selectedPlan}
                onChange={(e) => setSelectedPlan(e.target.value as PlanTier)}
              >
                <option value="free">Google Free（免费版）</option>
                <option value="ai_pro">Google AI Pro（默认推荐）</option>
                <option value="ai_ultra">Google AI Ultra（旗舰版）</option>
              </select>
            </div>
            <div className="form-field" style={{ justifyContent: "center" }}>
              <label className="form-label" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input
                  type="checkbox"
                  checked={keepCustom}
                  onChange={(e) => setKeepCustom(e.target.checked)}
                />
                保留我自定义的卡片
              </label>
            </div>
          </div>
          <div className="modal-actions" style={{ justifyContent: "space-between" }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => onApplyPreset(selectedPlan, keepCustom)}
            >
              一键应用此套餐模板
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={onResetDemoData}
            >
              一键清零全部用量
            </button>
          </div>
        </div>

        {/* 2. GCP 同步与告警阈值 */}
        <form onSubmit={handleSave} className="section-box">
          <h3 className="section-title">2. Google Cloud 官方 API 自动同步配置</h3>
          <div className="card-subtitle">
            通过本地 ADC（<code>gcloud auth application-default login</code>）或本地服务账号 JSON
            拉取 Cloud Monitoring（Gemini API RPD/RPM）与 Cloud Billing Budgets。凭证仅在本地服务端读取，不会发送给前端或模型。
          </div>

          <div className="form-grid">
            <div className="form-field full">
              <label className="form-label" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                启用 GCP 自动同步配置
              </label>
            </div>

            <div className="form-field">
              <label className="form-label">GCP Project ID</label>
              <input
                className="form-input"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                placeholder="例如：my-ai-pro-project"
              />
            </div>

            <div className="form-field">
              <label className="form-label">Billing Account ID（可选）</label>
              <input
                className="form-input"
                value={billingAccountId}
                onChange={(e) => setBillingAccountId(e.target.value)}
                placeholder="例如：01ABCD-23EFGH-45IJKL"
              />
            </div>

            <div className="form-field">
              <label className="form-label">认证方式</label>
              <select
                className="form-select"
                value={authMode}
                onChange={(e) => setAuthMode(e.target.value as "adc" | "keyfile")}
              >
                <option value="adc">本地 ADC（推荐）</option>
                <option value="keyfile">本地服务账号 JSON 路径</option>
              </select>
            </div>

            {authMode === "keyfile" && (
              <div className="form-field">
                <label className="form-label">
                  本地凭证 JSON 路径{" "}
                  {gcp.hasKeyFilePath ? `（已配置：${gcp.keyFilePathHint}）` : ""}
                </label>
                <input
                  className="form-input"
                  value={keyFilePath}
                  onChange={(e) => setKeyFilePath(e.target.value)}
                  placeholder="留空保持现有路径，或输入新绝对路径"
                />
              </div>
            )}

            <div className="form-field">
              <label className="form-label">警告阈值（黄色 %）</label>
              <input
                className="form-input"
                type="number"
                min="10"
                max="95"
                value={warnPct}
                onChange={(e) => setWarnPct(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label">高危阈值（红色 %）</label>
              <input
                className="form-input"
                type="number"
                min="20"
                max="100"
                value={critPct}
                onChange={(e) => setCritPct(e.target.value)}
              />
            </div>
          </div>

          {gcp.lastSyncMessage && (
            <div className="card-subtitle">
              上次同步状态：<strong>{gcp.lastSyncStatus ?? "idle"}</strong> — {gcp.lastSyncMessage}
            </div>
          )}

          <div className="card-subtitle">数据持久化目录：{dataDirHint}</div>

          <div className="modal-actions" style={{ justifyContent: "space-between" }}>
            <button type="button" className="btn" disabled={busy} onClick={onTestSync}>
              保存前测试 / 立即同步
            </button>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={onClose}>
                关闭
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                保存设置
              </button>
            </div>
          </div>
        </form>

        {/* 3. Google Chrome 自动同步扩展配对 */}
        <div className="section-box">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <h3 className="section-title">3. Google Chrome 自动同步扩展配对</h3>
            <span className={`badge ${bridge.running ? "badge-success" : "badge-warning"}`}>
              {bridge.running ? `监听中 127.0.0.1:${bridge.port}` : `端口 ${bridge.port} 未监听`}
            </span>
          </div>
          <div className="card-subtitle">
            安装伴生 Chrome 扩展后，只要同时打开 Chrome（保持 Google 登录态）与 Antigravity，即可自动采集 Google One、Colab、Flow、Developer Program $10 赠金、GCP 结算等真实余额并实时同步到此面板。
          </div>

          <div className="form-field">
            <label className="form-label">本机配对 Token（点击复制后粘贴到 Chrome 扩展）</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                ref={tokenInputRef}
                className="form-input"
                readOnly
                value={bridge.token}
                onFocus={(e) => e.target.select()}
                style={{ fontFamily: "ui-monospace, monospace" }}
              />
              <button type="button" className="btn btn-primary" onClick={handleCopyToken}>
                {copyStatus === "copied"
                  ? "已复制 ✓"
                  : copyStatus === "manual"
                    ? "已选中，请按 Ctrl+C"
                    : "复制 Token"}
              </button>
            </div>
          </div>

          <div className="card-subtitle">
            Chrome 扩展目录：<code>&lt;仓库目录&gt;/chrome-extension</code>
            <br />
            加载步骤：Chrome 地址栏打开 <code>chrome://extensions</code> → 开启右上角「开发者模式」→ 点击「加载已解压的扩展程序」选择上述目录 → 点击扩展图标粘贴 Token 保存。
          </div>

          {bridge.lastBrowserSyncMessage && (
            <div className="card-subtitle">
              上次扩展同步：<strong>{bridge.lastBrowserSyncMessage}</strong>
              {bridge.lastBrowserSyncAt ? `（${new Date(bridge.lastBrowserSyncAt).toLocaleString("zh-CN")}）` : ""}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
