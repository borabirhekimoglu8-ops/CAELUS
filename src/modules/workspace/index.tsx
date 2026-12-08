import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Lock, Unlock, Mic, Copy, FileText, Sun, HelpCircle, Folder, CheckCircle2 } from "lucide-react";
import { useI18n } from "../../i18n";
import { useCarbonDaemonStore } from "../carbonDaemonStore";
import {
  VisionModuleCard,
  type OperationalRole,
  type VisionModuleComponentProps,
} from "../types";
import { buildFiveLineSummaryText } from "../roleUtils";

export { buildFiveLineSummaryText } from "../roleUtils";

export const ModuleM41WrkFolder: React.FC<VisionModuleComponentProps> = ({ ctx, compact = false }) => {
  const { tf } = useI18n();

  if (compact) {
    return (
      <label
        data-testid="vision-module-M41"
        data-module-id="M41"
        data-module-code="WRK-FOLDER"
        title={tf("mod-m41-title")}
        style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "10.5px" }}
      >
        <Folder size={12} color="var(--caelus-accent-navy)" />
        <input
          type="text"
          aria-label={tf("mod-m41-title")}
          data-testid="m41-scenario-input"
          className="caelus-input caelus-telemetry-num"
          value={ctx.scenarioName}
          disabled={ctx.planLocked}
          onChange={(e) => ctx.onChangeScenarioName(e.target.value)}
          style={{ width: "128px", height: "24px", padding: "2px 6px", fontSize: "10px" }}
        />
      </label>
    );
  }

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M41",
        code: "WRK-FOLDER",
        title: tf("mod-m41-title"),
        subtitle: tf("mod-m41-sub"),
        metricValue: ctx.decisionNotes.length + 1,
        metricUnit: tf("unit-scenarios"),
        detailLine: tf("mod-m41-detail", { name: ctx.scenarioName }),
        lineage: ["Local scenario folder tag"],
        extraFooter: (
          <input
            type="text"
            aria-label={tf("mod-m41-title")}
            className="caelus-input caelus-telemetry-num"
            value={ctx.scenarioName}
            disabled={ctx.planLocked}
            onChange={(e) => ctx.onChangeScenarioName(e.target.value)}
            style={{ width: "100%", fontSize: "11px" }}
          />
        ),
      }}
    />
  );
};

export const ModuleM42WrkNotes: React.FC<VisionModuleComponentProps> = ({ ctx, compact = false }) => {
  const { tf } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");

  const handleSeal = () => {
    const trimmed = draft.trim();
    if (!trimmed || ctx.planLocked) return;
    ctx.onAddDecisionNote(trimmed);
    setDraft("");
    ctx.onNotifySuccess(tf("mod-m42-toast"));
  };

  if (compact) {
    return (
      <div
        data-testid="vision-module-M42"
        data-module-id="M42"
        data-module-code="WRK-NOTES"
        style={{ position: "relative" }}
      >
        <button
          type="button"
          data-testid="m42-notes-toggle-btn"
          aria-label={tf("mod-m42-title")}
          className={open ? "caelus-btn-primary" : "caelus-btn-ghost"}
          onClick={() => setOpen((v) => !v)}
          title={tf("mod-m42-title")}
          style={{ display: "inline-flex", alignItems: "center", gap: "2px", height: "24px", padding: "0 5px", fontSize: "9.5px" }}
        >
          <FileText size={11} />
          <span className="caelus-telemetry-num">{ctx.decisionNotes.length}</span>
        </button>
        {open &&
          (typeof document !== "undefined" && document.body
            ? createPortal(
                <div
                  role="dialog"
                  data-testid="m42-notes-popover"
                  aria-label={tf("mod-m42-title")}
                  className="caelus-panel"
                  style={{
                    position: "fixed",
                    top: "52px",
                    right: "16px",
                    width: "320px",
                    maxWidth: "calc(100vw - 32px)",
                    padding: "12px",
                    zIndex: 9600,
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="caelus-label-xs">{tf("mod-m42-title")}</span>
                    <button type="button" className="caelus-btn-ghost" onClick={() => setOpen(false)} style={{ padding: "2px 6px", fontSize: "10px" }}>
                      {tf("btn-close")}
                    </button>
                  </div>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <input
                      type="text"
                      data-testid="m42-decision-note-input"
                      className="caelus-input"
                      value={draft}
                      disabled={ctx.planLocked}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSeal();
                      }}
                      placeholder={tf("mod-m42-placeholder")}
                      aria-label={tf("mod-m42-aria")}
                      style={{ flex: 1, fontSize: "11.5px" }}
                    />
                    <button
                      type="button"
                      data-testid="m42-seal-note-btn"
                      className="caelus-btn-primary"
                      disabled={ctx.planLocked || !draft.trim()}
                      onClick={handleSeal}
                      style={{ padding: "4px 8px", fontSize: "10px" }}
                    >
                      {tf("mod-m42-seal-btn")}
                    </button>
                  </div>
                  <div style={{ maxHeight: "160px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "4px" }}>
                    {ctx.decisionNotes.length === 0 ? (
                      <div style={{ fontSize: "11px", color: "var(--caelus-ink-muted)" }}>{tf("mod-m42-empty")}</div>
                    ) : (
                      ctx.decisionNotes.map((n) => (
                        <div
                          key={n.id}
                          style={{
                            padding: "6px 8px",
                            background: "var(--caelus-surface-muted)",
                            border: "1px solid var(--caelus-border-subtle)",
                            borderRadius: "var(--caelus-radius-sm)",
                            fontSize: "11px",
                          }}
                        >
                          <div style={{ color: "var(--caelus-ink-primary)" }}>{n.text}</div>
                          <div className="caelus-telemetry-num" style={{ fontSize: "9.5px", color: "var(--caelus-ink-muted)", marginTop: "2px" }}>
                            {n.scenarioName} • {n.sha256Short}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>,
                document.body
              )
            : null)}
      </div>
    );
  }

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M42",
        code: "WRK-NOTES",
        title: tf("mod-m42-title"),
        subtitle: tf("mod-m42-sub"),
        metricValue: ctx.decisionNotes.length,
        metricUnit: tf("unit-notes"),
        detailLine: ctx.decisionNotes.length > 0 ? ctx.decisionNotes[0].text : tf("mod-m42-empty"),
        lineage: ["Session decision ledger sealed with SHA-256"],
        extraFooter: (
          <div style={{ display: "flex", gap: "6px" }}>
            <input
              type="text"
              className="caelus-input"
              value={draft}
              disabled={ctx.planLocked}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={tf("mod-m42-placeholder")}
              aria-label={tf("mod-m42-aria")}
              style={{ flex: 1, fontSize: "11.5px" }}
            />
            <button
              type="button"
              className="caelus-btn-ghost"
              disabled={ctx.planLocked || !draft.trim()}
              onClick={handleSeal}
              style={{ padding: "4px 8px", fontSize: "10px" }}
            >
              {tf("mod-m42-seal-btn")}
            </button>
          </div>
        ),
      }}
    />
  );
};

export const ModuleM43Wrk60s: React.FC<VisionModuleComponentProps> = ({ ctx, compact = false }) => {
  const { tf, tDiag } = useI18n();
  const daemon = useCarbonDaemonStore();
  const [open, setOpen] = useState(false);

  const briefLine = ctx.route
    ? tf("mod-m43-detail", {
        origin: ctx.route.origin.unlocode,
        dest: ctx.route.destination.unlocode,
        wind: ctx.windSpeedKnots.toFixed(1),
      })
    : tf("mod-m43-wait");

  if (compact) {
    return (
      <div
        data-testid="vision-module-M43"
        data-module-id="M43"
        data-module-code="WRK-60S"
        style={{ position: "relative" }}
      >
        <button
          type="button"
          data-testid="m43-brief-btn"
          aria-label={tf("mod-m43-title")}
          className={open ? "caelus-btn-primary" : "caelus-btn-ghost"}
          onClick={() => setOpen((v) => !v)}
          title={tf("mod-m43-title")}
          style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "24px", height: "24px", padding: 0 }}
        >
          <Sun size={12} />
        </button>
        {open &&
          (typeof document !== "undefined" && document.body
            ? createPortal(
                <div
                  role="dialog"
                  data-testid="m43-brief-popover"
                  aria-label={tf("mod-m43-title")}
                  className="caelus-panel"
                  style={{
                    position: "fixed",
                    top: "52px",
                    right: "16px",
                    width: "300px",
                    maxWidth: "calc(100vw - 32px)",
                    padding: "12px",
                    zIndex: 9600,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                    <span className="caelus-label-xs">{tf("mod-m43-title")}</span>
                    <button type="button" className="caelus-btn-ghost" onClick={() => setOpen(false)} style={{ padding: "2px 6px", fontSize: "10px" }}>
                      {tf("btn-close")}
                    </button>
                  </div>
                  <div style={{ fontSize: "11.5px", color: "var(--caelus-ink-primary)", marginBottom: "6px" }}>{briefLine}</div>
                  <div className="caelus-telemetry-num" style={{ fontSize: "11px", color: "var(--caelus-ink-secondary)" }}>
                    {daemon.connected
                      ? tf("diag-daemon-connected", {
                          transport: daemon.wsConnected ? "WS" : "HTTP",
                          count: daemon.verifiedRecords ?? 0,
                        })
                      : daemon.errorKey
                        ? tDiag(daemon.errorKey)
                        : tf("diag-daemon-disconnected")}
                  </div>
                </div>,
                document.body
              )
            : null)}
      </div>
    );
  }

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M43",
        code: "WRK-60S",
        title: tf("mod-m43-title"),
        subtitle: tf("mod-m43-sub"),
        metricValue: daemon.connected ? 1 : 0,
        metricUnit: tf("unit-live-src"),
        status: daemon.connected ? "fresh" : "stale",
        detailLine: briefLine,
        lineage: ["Source: unified useCarbonDaemonStore + live corridor telemetry"],
      }}
    />
  );
};

export const ModuleM44WrkVoice: React.FC<VisionModuleComponentProps> = ({ ctx, compact = false }) => {
  const { tf } = useI18n();

  if (compact) {
    return (
      <button
        type="button"
        data-testid="vision-module-M44"
        data-module-id="M44"
        data-module-code="WRK-VOICE"
        aria-label={tf("mod-m44-title")}
        className="caelus-btn-ghost"
        onClick={() => {
          ctx.onOpenVoiceLog();
          ctx.onNotifySuccess(tf("mod-m44-toast"));
        }}
        title={tf("mod-m44-title")}
        style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "24px", height: "24px", padding: 0 }}
      >
        <Mic size={12} />
      </button>
    );
  }

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M44",
        code: "WRK-VOICE",
        title: tf("mod-m44-title"),
        subtitle: tf("mod-m44-sub"),
        metricValue: 100,
        metricUnit: tf("unit-pct-local"),
        detailLine: tf("mod-m44-detail"),
        lineage: ["Source: OfflineVoiceDeckLogbook + whisperAudio.worker"],
        actionLabel: tf("mod-m44-btn"),
        onAction: () => {
          ctx.onOpenVoiceLog();
          ctx.onNotifySuccess(tf("mod-m44-toast"));
        },
      }}
    />
  );
};

export const ModuleM46WrkShare5: React.FC<VisionModuleComponentProps> = ({ ctx, compact = false }) => {
  const { tf } = useI18n();

  const handleCopy = async () => {
    const text = buildFiveLineSummaryText(
      ctx,
      tf("status-no-data"),
      tf("unit-locked"),
      tf("unit-open")
    );
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // safe clipboard fallback in headless/unfocused contexts
    }
    ctx.onNotifySuccess(tf("mod-m46-toast"));
  };

  if (compact) {
    return (
      <button
        type="button"
        data-testid="vision-module-M46"
        data-module-id="M46"
        data-module-code="WRK-SHARE5"
        aria-label={tf("mod-m46-title")}
        className="caelus-btn-ghost"
        onClick={() => {
          void handleCopy();
        }}
        title={tf("mod-m46-title")}
        style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "24px", height: "24px", padding: 0 }}
      >
        <Copy size={12} />
      </button>
    );
  }

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M46",
        code: "WRK-SHARE5",
        title: tf("mod-m46-title"),
        subtitle: tf("mod-m46-sub"),
        metricValue: 5,
        metricUnit: tf("unit-lines"),
        detailLine: tf("mod-m46-sub"),
        lineage: ["Source: buildFiveLineSummaryText()"],
        actionLabel: tf("mod-m46-btn"),
        onAction: () => {
          void handleCopy();
        },
      }}
    />
  );
};

export const ModuleM47WrkRole: React.FC<VisionModuleComponentProps> = ({ ctx, compact = false }) => {
  const { tf } = useI18n();
  const roles: Array<{ id: OperationalRole; label: string }> = [
    { id: "executive", label: tf("role-executive") },
    { id: "bridge", label: tf("role-bridge") },
    { id: "compliance", label: tf("role-compliance") },
  ];

  if (compact) {
    return (
      <div
        role="group"
        aria-label={tf("role-group-aria")}
        data-testid="vision-module-M47"
        data-module-id="M47"
        data-module-code="WRK-ROLE"
        className="caelus-role-seg"
        title={tf("mod-m47-title")}
      >
        {roles.map((r) => {
          const active = ctx.activeRole === r.id;
          return (
            <button
              key={r.id}
              type="button"
              data-testid={`topbar-role-btn-${r.id}`}
              aria-pressed={active}
              onClick={() => ctx.onChangeRole(r.id)}
              className="caelus-role-seg-btn"
            >
              {r.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M47",
        code: "WRK-ROLE",
        title: tf("mod-m47-title"),
        subtitle: tf("mod-m47-sub"),
        metricValue: 3,
        metricUnit: tf("unit-role-profiles"),
        detailLine: roles.find((r) => r.id === ctx.activeRole)?.label ?? ctx.activeRole,
        lineage: ["Source: OperationalRole switcher (executive / bridge / compliance)"],
      }}
    />
  );
};

export const ModuleM48WrkLock: React.FC<VisionModuleComponentProps> = ({ ctx, compact = false }) => {
  const { tf } = useI18n();

  const toggle = () => {
    const nextLocked = !ctx.planLocked;
    ctx.onTogglePlanLock();
    ctx.onNotifySuccess(nextLocked ? tf("mod-m48-toast-locked") : tf("mod-m48-toast-open"));
  };

  if (compact) {
    return (
      <button
        type="button"
        data-testid="vision-module-M48"
        data-module-id="M48"
        data-module-code="WRK-LOCK"
        aria-label={ctx.planLocked ? tf("mod-m48-btn-locked") : tf("mod-m48-btn-open")}
        aria-pressed={ctx.planLocked}
        className={ctx.planLocked ? "caelus-btn-primary" : "caelus-btn-ghost"}
        onClick={toggle}
        title={tf("mod-m48-title")}
        style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "24px", height: "24px", padding: 0 }}
      >
        {ctx.planLocked ? <Lock size={12} /> : <Unlock size={12} />}
      </button>
    );
  }

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M48",
        code: "WRK-LOCK",
        title: tf("mod-m48-title"),
        subtitle: tf("mod-m48-sub"),
        metricValue: ctx.planLocked ? 1 : 0,
        metricUnit: ctx.planLocked ? tf("unit-locked") : tf("unit-open"),
        status: ctx.planLocked ? "fresh" : "stale",
        detailLine: ctx.planLocked ? tf("mod-m48-toast-locked") : tf("mod-m48-toast-open"),
        lineage: ["State: planLocked parameter edit guard"],
        actionLabel: ctx.planLocked ? tf("mod-m48-btn-open") : tf("mod-m48-btn-locked"),
        onAction: toggle,
      }}
    />
  );
};

export const ModuleM49WrkGuide: React.FC<VisionModuleComponentProps> = ({ ctx, compact = false }) => {
  const { tf } = useI18n();
  const [open, setOpen] = useState(false);

  if (compact) {
    return (
      <div
        data-testid="vision-module-M49"
        data-module-id="M49"
        data-module-code="WRK-GUIDE"
        style={{ position: "relative" }}
      >
        <button
          type="button"
          data-testid="m49-guide-btn"
          aria-label={tf("mod-m49-title")}
          className={open ? "caelus-btn-primary" : "caelus-btn-ghost"}
          onClick={() => setOpen((v) => !v)}
          title={tf("mod-m49-title")}
          style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "24px", height: "24px", padding: 0 }}
        >
          <HelpCircle size={12} />
        </button>
        {open &&
          (typeof document !== "undefined" && document.body
            ? createPortal(
                <div
                  role="dialog"
                  data-testid="m49-guide-popover"
                  aria-label={tf("mod-m49-title")}
                  className="caelus-panel"
                  style={{
                    position: "fixed",
                    top: "52px",
                    right: "16px",
                    width: "320px",
                    maxWidth: "calc(100vw - 32px)",
                    padding: "12px",
                    zIndex: 9600,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                    <span className="caelus-label-xs">{tf("mod-m49-title")}</span>
                    <button type="button" className="caelus-btn-ghost" onClick={() => setOpen(false)} style={{ padding: "2px 6px", fontSize: "10px" }}>
                      {tf("btn-close")}
                    </button>
                  </div>
                  <ol style={{ margin: 0, paddingLeft: "16px", fontSize: "11.5px", color: "var(--caelus-ink-primary)", display: "grid", gap: "5px" }}>
                    <li>{tf("mod-m49-step1")}</li>
                    <li>{tf("mod-m49-step2")}</li>
                    <li>{tf("mod-m49-step3")}</li>
                    <li>{tf("mod-m49-step4")}</li>
                  </ol>
                </div>,
                document.body
              )
            : null)}
      </div>
    );
  }

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M49",
        code: "WRK-GUIDE",
        title: tf("mod-m49-title"),
        subtitle: tf("mod-m49-sub"),
        metricValue: 4,
        metricUnit: tf("unit-steps"),
        detailLine: tf("mod-m49-step1"),
        lineage: ["Standard 4-step CAELUS onboarding workflow"],
      }}
    />
  );
};

export const ModuleM50WrkCalm: React.FC<VisionModuleComponentProps> = ({ ctx, compact = false }) => {
  const { tf } = useI18n();

  if (compact) {
    if (!ctx.calmNotice) {
      return (
        <span
          data-testid="vision-module-M50"
          data-module-id="M50"
          data-module-code="WRK-CALM"
          role="status"
          aria-live="polite"
          style={{ display: "none" }}
        />
      );
    }
    const toastNode = (
      <div
        data-testid="vision-module-M50"
        data-module-id="M50"
        data-module-code="WRK-CALM"
        role="status"
        aria-live="polite"
        className="caelus-calm-toast caelus-no-print"
      >
        <CheckCircle2 size={13} color="var(--caelus-status-cleared-fg)" />
        <span>{ctx.calmNotice}</span>
      </div>
    );
    return typeof document !== "undefined" && document.body
      ? createPortal(toastNode, document.body)
      : toastNode;
  }

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M50",
        code: "WRK-CALM",
        title: tf("mod-m50-title"),
        subtitle: tf("mod-m50-sub"),
        metricValue: 1,
        metricUnit: tf("unit-line"),
        detailLine: ctx.calmNotice ?? tf("mod-m50-default"),
        lineage: ["Monochrome single-line calm status confirmation bar"],
        actionLabel: tf("mod-m50-title"),
        onAction: () => ctx.onNotifySuccess(tf("mod-m50-test-toast")),
      }}
    />
  );
};
