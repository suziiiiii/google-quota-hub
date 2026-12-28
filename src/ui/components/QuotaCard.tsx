import React, { useState } from "react";
import type { ComputedQuotaItem, DataSourceType } from "../../shared/types";
import { EditIcon, ExternalLinkIcon } from "../icons";

interface QuotaCardProps {
  item: ComputedQuotaItem;
  busy: boolean;
  canOpenLinks: boolean;
  onQuickAdjust: (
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
  ) => void;
  onEdit: (item: ComputedQuotaItem) => void;
  onOpenLink: (url: string) => void;
}

const SOURCE_META: Record<DataSourceType, { label: string; className: string }> = {
  api_sync: { label: "API 自动同步", className: "badge-blue" },
  browser_sync: { label: "浏览器同步", className: "badge-success" },
  manual: { label: "手动追踪", className: "badge-neutral" },
  local_import: { label: "本地导入", className: "badge-success" },
};

function formatVal(val: number, unit: string): string {
  const rounded = Math.round(val * 100) / 100;
  if (unit.toUpperCase() === "USD") {
    return `$${rounded.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `${rounded.toLocaleString("zh-CN")} ${unit}`;
}

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "刚刚";
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

export const QuotaCard: React.FC<QuotaCardProps> = ({
  item,
  busy,
  canOpenLinks,
  onQuickAdjust,
  onEdit,
  onOpenLink,
}) => {
  const [calibrating, setCalibrating] = useState(false);
  const [calMode, setCalMode] = useState<"set_remaining" | "set_used" | "set_secondary_used">(
    "set_remaining"
  );
  const [calValue, setCalValue] = useState<string>(String(item.remaining));

  const isSharedPoolSynced =
    item.syncCapability === "shared_pool" && item.synced === true;
  const sourceInfo = isSharedPoolSynced
    ? { label: "共享额度池", className: "badge-blue" }
    : SOURCE_META[item.source];
  const isManualOnlyUnsynced =
    item.synced === false && item.syncCapability === "manual_only";
  const isLocalClientUnsynced =
    item.synced === false && item.syncCapability === "local_client";

  const openCalibrate = () => {
    setCalMode("set_remaining");
    setCalValue(String(item.remaining));
    setCalibrating((prev) => !prev);
  };

  const submitCalibrate = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(calValue);
    if (!Number.isFinite(num) || num < 0) return;
    onQuickAdjust(item.id, calMode, num);
    setCalibrating(false);
  };

  return (
    <article className={`quota-card alert-${item.alertLevel}`}>
      <div className="card-head">
        <div className="card-title-wrap">
          <h3 className="card-title">{item.name}</h3>
          {item.subtitle && <div className="card-subtitle">{item.subtitle}</div>}
        </div>
        <div className="card-badges">
          <span className={`badge ${sourceInfo.className}`}>{sourceInfo.label}</span>
          {item.synced === false && isManualOnlyUnsynced && (
            <span className="badge badge-neutral">无官方额度页</span>
          )}
          {item.synced === false && isLocalClientUnsynced && (
            <span className="badge badge-blue">客户端内查看</span>
          )}
          {item.synced === false && !isManualOnlyUnsynced && !isLocalClientUnsynced && (
            <span className="badge badge-warning">待同步</span>
          )}
          {item.alertLevel === "critical" && <span className="badge badge-danger">≥95% 耗尽预警</span>}
          {item.alertLevel === "warning" && <span className="badge badge-warning">≥80% 警告</span>}
        </div>
      </div>

      {/* 每月 $10 赠金专属领取状态条 */}
      {item.claimableMonthly && (
        <div className="claim-strip">
          <span>
            本月领取状态：
            <strong>{item.claimedThisMonth ? "已领取" : "待领取（月底清零）"}</strong>
          </span>
          <button
            type="button"
            className={`btn btn-xs ${item.claimedThisMonth ? "" : "btn-primary"}`}
            disabled={busy}
            onClick={() => onQuickAdjust(item.id, "toggle_claimed")}
          >
            {item.claimedThisMonth ? "标为未领取" : "标记本月已领取"}
          </button>
        </div>
      )}

      {/* 主进度条 */}
      <div className="window-block">
        <div className="metric-row">
          <span className="metric-main">
            剩余 {formatVal(item.remaining, item.unit)}
          </span>
          <span className="metric-sub">
            已用 {formatVal(item.used, item.unit)} / 共 {formatVal(item.limit, item.unit)}（
            {item.usagePercent}%）
          </span>
        </div>
        <div className="progress-track" role="progressbar" aria-valuenow={item.usagePercent} aria-valuemin={0} aria-valuemax={100}>
          <div
            className={`progress-fill ${item.alertLevel}`}
            style={{ width: `${Math.min(100, item.usagePercent)}%` }}
          />
        </div>
        <div className="countdown-row">
          <span>{item.countdownLabel}</span>
          <span>
            {item.synced === false
              ? isManualOnlyUnsynced
                ? "手动追踪"
                : isLocalClientUnsynced
                  ? "客户端内查看"
                  : "未同步"
              : `更新于 ${formatShortTime(item.updatedAt)}`}
          </span>
        </div>
        {item.synced === false && (
          <div
            className={`unsynced-hint${
              isManualOnlyUnsynced || isLocalClientUnsynced ? " is-info" : ""
            }`}
          >
            {isManualOnlyUnsynced
              ? "Google 官方暂未开放独立网页额度页，支持手动记账或点击下方「校准」"
              : isLocalClientUnsynced
                ? "请在 Antigravity「设置 → 用量」查看实时额度，或点击下方「校准」"
                : "尚未同步真实数据（使用浏览器扩展同步，或点击下方「校准」）"}
          </div>
        )}
        {item.statusNote && (
          <div className="status-note-pill">{item.statusNote}</div>
        )}
      </div>

      {/* 双窗口次进度条（例如 Gemini 5h + 每周滚动总上限 / Antigravity） */}
      {item.secondaryWindow && item.secondaryComputed && (
        <div className="window-block is-secondary">
          <div className="metric-row">
            <span className="metric-sub">
              <strong>{item.secondaryWindow.label}</strong> · 剩余{" "}
              {formatVal(item.secondaryComputed.remaining, item.secondaryWindow.unit)}
            </span>
            <span className="metric-sub">
              {item.secondaryWindow.used} / {item.secondaryWindow.limit} {item.secondaryWindow.unit}（
              {item.secondaryComputed.usagePercent}%）
            </span>
          </div>
          <div className="progress-track">
            <div
              className={`progress-fill ${item.secondaryComputed.alertLevel}`}
              style={{ width: `${Math.min(100, item.secondaryComputed.usagePercent)}%` }}
            />
          </div>
          <div className="countdown-row">
            <span>{item.secondaryComputed.countdownLabel}</span>
          </div>
        </div>
      )}

      {/* Gemini API 速率指标 */}
      {item.rateLimits && (
        <div className="detail-pills">
          <span className="detail-pill">
            <span>层级</span>
            {item.rateLimits.tier}
          </span>
          <span className="detail-pill">
            <span>RPM</span>
            {item.rateLimits.rpm}
            {item.rateLimits.recentPeakRpm !== undefined
              ? ` (峰值 ${item.rateLimits.recentPeakRpm})`
              : ""}
          </span>
          <span className="detail-pill">
            <span>TPM</span>
            {(item.rateLimits.tpm / 1000).toLocaleString("zh-CN")}K
          </span>
          <span className="detail-pill">
            <span>RPD</span>
            {item.rateLimits.rpd.toLocaleString("zh-CN")}
          </span>
        </div>
      )}

      {/* 附加元数据指标（如 NotebookLM 笔记本数/来源上限、Google One 空间拆分） */}
      {item.metaMetrics && item.metaMetrics.length > 0 && (
        <div className="detail-pills">
          {item.metaMetrics.map((m) => (
            <span key={m.label} className="detail-pill">
              <span>{m.label}</span>
              {m.value}
            </span>
          ))}
        </div>
      )}

      {/* Google One 家庭组成员共享视图 */}
      {item.familyMembers && item.familyMembers.length > 0 && (
        <div className="family-list">
          {item.familyMembers.map((member) => (
            <div key={member.name} className="family-row">
              <span>{member.name}</span>
              <span>
                {member.storageGb} GB · {member.creditsUsed} Credits
              </span>
            </div>
          ))}
        </div>
      )}

      {item.notes && <p className="card-notes">{item.notes}</p>}

      {/* 内联快捷校准栏 */}
      {calibrating && (
        <form className="inline-calibrate" onSubmit={submitCalibrate}>
          <select
            value={calMode}
            onChange={(e) => {
              const nextMode = e.target.value as typeof calMode;
              setCalMode(nextMode);
              if (nextMode === "set_remaining") setCalValue(String(item.remaining));
              else if (nextMode === "set_used") setCalValue(String(item.used));
              else if (item.secondaryWindow) setCalValue(String(item.secondaryWindow.used));
            }}
          >
            <option value="set_remaining">校准剩余值</option>
            <option value="set_used">校准已用值</option>
            {item.secondaryWindow && <option value="set_secondary_used">校准每周已用</option>}
          </select>
          <input
            type="number"
            step="any"
            min="0"
            value={calValue}
            onChange={(e) => setCalValue(e.target.value)}
            style={{ width: 92 }}
          />
          <button type="submit" className="btn btn-xs btn-primary" disabled={busy}>
            保存
          </button>
          <button
            type="button"
            className="btn btn-xs"
            disabled={busy}
            onClick={() => onQuickAdjust(item.id, "reset_cycle")}
          >
            清零本周期
          </button>
          <button
            type="button"
            className="btn btn-xs btn-ghost"
            onClick={() => setCalibrating(false)}
          >
            取消
          </button>
        </form>
      )}

      {/* 卡片底部快捷操作 */}
      <div className="card-footer">
        <div className="card-footer-left">
          <button
            type="button"
            className="btn btn-xs"
            disabled={busy}
            title={`增加消耗 +${item.step}`}
            onClick={() => onQuickAdjust(item.id, "increment", item.step)}
          >
            +{item.step}
          </button>
          <button
            type="button"
            className="btn btn-xs"
            disabled={busy || item.used <= 0}
            title={`减少消耗 -${item.step}`}
            onClick={() => onQuickAdjust(item.id, "decrement", item.step)}
          >
            -{item.step}
          </button>
          <button
            type="button"
            className="btn btn-xs"
            disabled={busy}
            onClick={openCalibrate}
          >
            校准
          </button>
        </div>

        <div className="card-footer-right">
          <button
            type="button"
            className="btn btn-xs btn-ghost"
            disabled={busy}
            onClick={() => onEdit(item)}
            title="编辑卡片详情"
          >
            <EditIcon /> 编辑
          </button>
          {item.officialUrl && canOpenLinks && (
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => onOpenLink(item.officialUrl!)}
              title={`打开官方查询页面：${item.officialUrl}`}
            >
              <ExternalLinkIcon /> {item.officialLinkLabel || "官方页面"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
