import React, { useEffect, useMemo, useState } from "react";
import { searchVaultHybrid, setDaemonAirgap } from "../../lib/daemonClient";
import type { HybridSearchHit } from "../../../contracts/neon_carbon_bridge";
import { useI18n } from "../../i18n";
import { VERIFIED_MARITIME_PORTS, type MaritimePort } from "../../data/portsRegistry";
import type { VerifiedImoVessel } from "../../data/imoVesselsRegistry";
import { MODULE_REGISTRY, type RegisteredVisionModule } from "../../modules/registry";
import { searchLocalFuzzyIndex, type FuzzySearchDoc } from "../../lib/localFuzzySearch";
import { WORK_SCREENS, type WorkScreenId } from "../../domain/navigation/workScreens";
import type { FrameCopy } from "../frame/frameCopy";
import { getLightingThemeLabel, type LightingThemePreference } from "../../theme/caelusPalette";

export type CommandQuickActionId =
  | "open_trsef_grsmi"
  | "toggle_plan_lock"
  | "copy_5line_summary"
  | "print_white_a4"
  | "print_redacted_authority"
  | "cycle_language"
  | "lighting_auto"
  | "lighting_day"
  | "lighting_dusk"
  | "lighting_night"
  | "toggle_bridge_night_mode";

interface CommandPaletteOSProps {
  airgapStrict: boolean;
  onAirgapChanged: (next: boolean) => void;
  onToggleRedaction: () => void;
  onSelectEntity: (hit: HybridSearchHit) => void;
  onSelectModule?: (mod: RegisteredVisionModule) => void;
  onSelectPort?: (port: MaritimePort) => void;
  onSelectVessel?: (vessel: VerifiedImoVessel) => void;
  onTriggerAction?: (actionId: CommandQuickActionId) => void;
  vessels?: readonly VerifiedImoVessel[];
  externalOpenTrigger?: number;
  initialQuery?: string;
  /** Given with the horizon frame: the search then lists the work screens, can ask CAELUS and is drawn as a sheet. */
  onOpenScreen?: (id: WorkScreenId) => void;
  hiddenScreens?: ReadonlySet<WorkScreenId>;
  onAsk?: (question: string) => void;
}

export const CommandPaletteOS: React.FC<CommandPaletteOSProps> = ({
  airgapStrict,
  onAirgapChanged,
  onToggleRedaction,
  onSelectEntity,
  onSelectModule,
  onSelectPort,
  onSelectVessel,
  onTriggerAction,
  vessels = [],
  externalOpenTrigger = 0,
  initialQuery = "",
  onOpenScreen,
  hiddenScreens,
  onAsk,
}) => {
  const { locale, t, tf } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [vaultHits, setVaultHits] = useState<HybridSearchHit[]>([]);
  const [daemonWarning, setDaemonWarning] = useState<string | null>(null);

  const horizon = onOpenScreen !== undefined;
  const [frameCopy, setFrameCopy] = useState<FrameCopy | null>(null);
  useEffect(() => {
    if (!horizon || !open) return;
    let live = true;
    void import("../frame/frameCopy").then((m) => {
      if (live) setFrameCopy(m.FRAME_COPY[locale] ?? m.FRAME_COPY.en);
    });
    return () => {
      live = false;
    };
  }, [horizon, open, locale]);

  useEffect(() => {
    if (externalOpenTrigger > 0) {
      if (horizon || initialQuery) setQuery(initialQuery);
      setOpen(true);
    }
  }, [externalOpenTrigger, initialQuery, horizon]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey || e.altKey) && e.shiftKey && e.key.toLowerCase() === "p") {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
          return;
        }
        e.preventDefault();
        onToggleRedaction();
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onToggleRedaction]);

  // Local offline fuzzy index covering quick corridors, all 50 modules + 2 charts, UN/LOCODE ports, vessels & quick actions
  const localIndexDocs = useMemo<FuzzySearchDoc[]>(() => {
    const docs: FuzzySearchDoc[] = [];

    if (frameCopy) {
      for (const { id, code = "" } of WORK_SCREENS) {
        if (hiddenScreens?.has(id)) continue;
        const [title, summary] = frameCopy.screens[id];
        docs.push({ id: `screen:${id}`, category: "screen", code, title, subtitle: summary, keywords: summary, payload: id });
      }
    }

    const trsef = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === "TRSEF");
    const grsmi = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === "GRSMI");
    if (trsef && grsmi) {
      docs.push({
        id: "cmd-open-trsef-grsmi",
        category: "action",
        code: "TRSEF -> GRSMI",
        title: `${trsef.name} (TRSEF) → ${grsmi.name} (GRSMI)`,
        subtitle: tf("cmd-section-actions"),
        keywords: `trsef grsmi ${trsef.name} ${grsmi.name} corridor route sefer`,
        payload: "open_trsef_grsmi" as CommandQuickActionId,
      });
    }

    // Ham yuva adı (ör. "global_chrome") yerine kullanıcının gördüğü çalışma alanı adı gösterilir
    const slotLabel = (slot: string): string => {
      switch (slot) {
        case "global_chrome":
          return tf("cmd-slot-global-chrome");
        case "globe_bridge_inspector":
          return t("nav.passage");
        case "ports_authorities":
          return t("nav.agencies");
        case "manifests_commercial":
          return t("nav.manifests");
        case "executive_finance":
          return t("nav.executive");
        default:
          return tf("cmd-section-modules");
      }
    };

    for (const mod of MODULE_REGISTRY) {
      docs.push({
        id: `mod:${mod.id}`,
        category: "module",
        code: `${mod.id} · ${mod.code}`,
        title: tf(mod.i18nTitleKey),
        subtitle: slotLabel(mod.slot),
        keywords: `${mod.id} ${mod.code} ${mod.slot} ${mod.defaultRoles.join(" ")}`,
        payload: mod,
      });
    }

    for (const port of VERIFIED_MARITIME_PORTS) {
      docs.push({
        id: `port:${port.unlocode}`,
        category: "port",
        code: port.unlocode,
        title: port.name,
        subtitle: `${port.country} • ${port.regionLabel}`,
        keywords: `${port.unlocode} ${port.name} ${port.country} ${port.regionLabel}`,
        payload: port,
      });
    }

    for (const v of vessels) {
      docs.push({
        id: `vessel:${v.imo}`,
        category: "vessel",
        code: `IMO ${v.imo}`,
        title: v.name,
        subtitle: `${v.flag} • LOA ${v.loaMeters}m`,
        keywords: `${v.imo} ${v.name} ${v.flag} ${v.hullType}`,
        payload: v,
      });
    }

    const actions: Array<{ id: CommandQuickActionId; code: string; titleKey: string }> = [
      { id: "toggle_plan_lock", code: "M48 · LOCK", titleKey: "cmd-action-lock-toggle" },
      { id: "copy_5line_summary", code: "M46 · COPY", titleKey: "cmd-action-copy-5line" },
      { id: "print_white_a4", code: "M25 · A4", titleKey: "cmd-action-print-a4" },
      { id: "print_redacted_authority", code: "M31 · AUTH", titleKey: "cmd-action-print-auth" },
      { id: "cycle_language", code: "I18N · LANG", titleKey: "cmd-action-cycle-lang" },
    ];
    for (const act of actions) {
      docs.push({
        id: `action:${act.id}`,
        category: "action",
        code: act.code,
        title: tf(act.titleKey),
        subtitle: tf("cmd-section-actions"),
        keywords: `${act.code} ${act.id} ${tf(act.titleKey)}`,
        payload: act.id,
      });
    }

    const themePrefix =
      locale === "tr"
        ? "Tema"
        : locale === "el"
          ? "Θέμα"
          : locale === "fr"
            ? "Thème"
            : "Theme";
    const lightingModes: Array<{ id: CommandQuickActionId; pref: LightingThemePreference }> = [
      { id: "lighting_auto", pref: "auto" },
      { id: "lighting_day", pref: "day" },
      { id: "lighting_dusk", pref: "dusk" },
      { id: "lighting_night", pref: "night" },
    ];
    for (const lm of lightingModes) {
      const label = `${themePrefix}: ${getLightingThemeLabel(lm.pref, locale)}`;
      docs.push({
        id: `action:${lm.id}`,
        category: "action",
        code: `THEME · ${lm.pref.toUpperCase()}`,
        title: label,
        subtitle: tf("cmd-section-actions"),
        keywords: `theme tema lighting day dusk night auto gündüz alacakaranlık gece ${label}`,
        payload: lm.id,
      });
    }

    const bridgeCopy =
      locale === "tr"
        ? {
            title: "Köprü Gece Modu (Kırmızı Gece Görüşü)",
            subtitle: "Kırmızı palet, büyük dokunma alanları, otomatik karartma, tam ekran — ECDIS/OT bağlantısı yoktur",
          }
        : locale === "el"
          ? {
              title: "Νυχτερινή Λειτουργία Γέφυρας (Κόκκινος φωτισμός)",
              subtitle: "Κόκκινη παλέτα, μεγάλα πλήκτρα αφής, αυτόματη εξασθένηση, πλήρης οθόνη — χωρίς σύνδεση ECDIS/OT",
            }
          : locale === "fr"
            ? {
                title: "Mode Nuit Passerelle (Vision nocturne rouge)",
                subtitle: "Palette rouge, grandes zones tactiles, atténuation auto, plein écran — sans lien ECDIS/OT",
              }
            : {
                title: "Bridge Night Mode (Red-Light Night Vision)",
                subtitle: "Red palette, large touch targets, auto-dim, full screen — zero ECDIS/OT link",
              };
    docs.push({
      id: "action:toggle_bridge_night_mode",
      category: "action",
      code: "BRIDGE · NIGHT",
      title: bridgeCopy.title,
      subtitle: bridgeCopy.subtitle,
      keywords: `bridge night köprü gece red kırmızı night vision ecdis ${bridgeCopy.title}`,
      payload: "toggle_bridge_night_mode" as CommandQuickActionId,
    });

    return docs;
  }, [locale, t, tf, vessels, frameCopy, hiddenScreens]);

  const localHits = useMemo(() => {
    if (!query.trim()) {
      // Boş aramada önce eylemler (rota açma dahil), sonra birkaç liman ve ekran: her grup kendi başlığıyla
      const pick = (category: FuzzySearchDoc["category"], n: number) =>
        localIndexDocs.filter((d) => d.category === category).slice(0, n);
      return [...pick("screen", 5), ...pick("action", 6), ...pick("port", 4), ...pick("module", 4)].map((doc) => ({ doc, score: 1 }));
    }
    return searchLocalFuzzyIndex(localIndexDocs, query, 16);
  }, [localIndexDocs, query]);

  // Sonuçları türüne göre gruplar (eylemler, limanlar, gemiler, ekranlar); sıralama grup içinde korunur
  const groupedHits = useMemo(() => {
    const order: Array<{ category: FuzzySearchDoc["category"]; labelKey: string }> = [
      { category: "screen", labelKey: "cmd-section-modules" },
      { category: "action", labelKey: "cmd-section-actions" },
      { category: "port", labelKey: "cmd-section-ports" },
      { category: "vessel", labelKey: "cmd-section-vessels" },
      { category: "module", labelKey: "cmd-section-modules" },
    ];
    return order
      .map((g) => ({ ...g, hits: localHits.filter(({ doc }) => doc.category === g.category) }))
      .filter((g) => g.hits.length > 0);
  }, [localHits]);

  useEffect(() => {
    if (!open || !query.trim()) {
      setVaultHits([]);
      setDaemonWarning(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await searchVaultHybrid(query, 10, controller.signal);
        setVaultHits(res.hits);
        setDaemonWarning(null);
      } catch {
        setVaultHits([]);
        setDaemonWarning(tf("cmd-daemon-unreachable"));
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, tf]);

  if (!open) return null;

  const handleSelectLocal = (doc: FuzzySearchDoc) => {
    if (doc.category === "screen") {
      onOpenScreen?.(doc.payload as WorkScreenId);
    } else if (doc.category === "module") {
      onSelectModule?.(doc.payload as RegisteredVisionModule);
    } else if (doc.category === "port") {
      onSelectPort?.(doc.payload as MaritimePort);
    } else if (doc.category === "vessel") {
      onSelectVessel?.(doc.payload as VerifiedImoVessel);
    } else if (doc.category === "action") {
      onTriggerAction?.(doc.payload as CommandQuickActionId);
    }
    setOpen(false);
  };

  return (
    <div
      role="dialog"
      aria-label={tf("cmd-dialog-aria")}
      data-testid="command-palette-os"
      className={horizon ? "hf-palette" : undefined}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.30)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        paddingTop: "10vh",
        zIndex: 9999,
      }}
      onClick={() => setOpen(false)}
    >
      <div
        className="caelus-panel"
        data-testid="command-palette-modal"
        style={{
          width: "min(680px, 94vw)",
          background: "var(--caelus-surface)",
          border: "1px solid var(--caelus-border-strong)",
          borderRadius: "var(--caelus-radius-md)",
          padding: "16px",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          data-testid="command-palette-input"
          aria-label={tf("cmd-search-aria")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={frameCopy?.searchHint ?? tf("cmd-search-placeholder")}
          className="caelus-input caelus-telemetry-num"
          style={{ width: "100%", padding: "10px 12px", fontSize: "13px" }}
        />

        <div style={{ display: "flex", gap: "8px", marginTop: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="caelus-btn-ghost"
            style={{ padding: "5px 10px", fontSize: "12px" }}
            onClick={async () => {
              try {
                const res = await setDaemonAirgap(!airgapStrict);
                onAirgapChanged(res.airgap_strict);
              } catch {
                setDaemonWarning(tf("cmd-daemon-unreachable"));
              }
            }}
          >
            {tf("cmd-airgap-btn", {
              state: airgapStrict ? tf("cmd-airgap-locked") : tf("cmd-airgap-open"),
            })}
          </button>
          <button
            type="button"
            className="caelus-btn-ghost"
            style={{ padding: "5px 10px", fontSize: "12px" }}
            onClick={onToggleRedaction}
          >
            {tf("cmd-privacy-btn")}
          </button>
          <button
            type="button"
            className="caelus-btn-ghost"
            style={{ padding: "5px 10px", fontSize: "12px", marginLeft: "auto" }}
            onClick={() => setOpen(false)}
          >
            {tf("cmd-close-btn")}
          </button>
        </div>

        {daemonWarning && (
          <div style={{ marginTop: "10px", color: "var(--caelus-status-advisory-fg)", fontSize: "12px" }}>
            {daemonWarning}
          </div>
        )}

        <div
          style={{
            marginTop: "12px",
            maxHeight: "360px",
            overflowY: "auto",
            display: "grid",
            gap: "6px",
          }}
        >
          {onAsk && frameCopy && query.trim() && (
            <button
              type="button"
              data-testid="cmd-ask-caelus"
              onClick={() => {
                onAsk(query.trim());
                setOpen(false);
              }}
            >
              {frameCopy.askCaelus(query.trim())}
            </button>
          )}

          {groupedHits.length === 0 && vaultHits.length === 0 && (
            <div style={{ fontSize: "12px", color: "var(--caelus-ink-muted)", padding: "8px" }}>
              {tf("cmd-no-results")}
            </div>
          )}

          {groupedHits.map((group) => (
            <div key={group.category} role="group" aria-label={frameCopy?.searchGroups[group.category] ?? tf(group.labelKey)} style={{ display: "grid", gap: "6px" }}>
              <div className="caelus-label-xs" data-testid={`cmd-group-${group.category}`} style={{ padding: "6px 2px 0" }}>
                {frameCopy?.searchGroups[group.category] ?? tf(group.labelKey)}
              </div>
              {group.hits.map(({ doc }) => (
                <button
                  key={doc.id}
                  type="button"
                  data-testid={doc.id === "cmd-open-trsef-grsmi" ? "cmd-item-cmd-open-trsef-grsmi" : `cmd-hit-${doc.id}`}
                  onClick={() => handleSelectLocal(doc)}
                  style={{
                    textAlign: "left",
                    background: "var(--caelus-surface-muted)",
                    color: "var(--caelus-ink-primary)",
                    border: "1px solid var(--caelus-border-subtle)",
                    borderRadius: "var(--caelus-radius-sm)",
                    padding: "8px 10px",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", fontSize: "12px" }}>
                    <span>
                      <span style={{ fontWeight: 600 }}>{doc.title}</span>
                      {/* İç kod ikinci planda: aranabilir kalır ama başlığın önüne geçmez */}
                      {(!horizon || doc.category === "port" || doc.category === "vessel") && (
                        <span className="caelus-telemetry-num caelus-module-code" style={{ color: "var(--caelus-ink-secondary)", marginLeft: "8px" }}>
                          {doc.code}
                        </span>
                      )}
                    </span>
                    <span className="caelus-label-xs">{doc.subtitle}</span>
                  </div>
                </button>
              ))}
            </div>
          ))}

          {vaultHits.map((hit) => (
            <button
              key={hit.record_id}
              type="button"
              onClick={() => {
                onSelectEntity(hit);
                setOpen(false);
              }}
              style={{
                textAlign: "left",
                background: "var(--caelus-surface)",
                color: "var(--caelus-ink-primary)",
                border: "1px solid var(--caelus-border-strong)",
                borderRadius: "var(--caelus-radius-sm)",
                padding: "8px 10px",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px" }}>
                <span className="caelus-telemetry-num" style={{ fontWeight: 700 }}>
                  {hit.entity_id}
                </span>
                <span className="caelus-label-xs">
                  {hit.entity_type} • {hit.source_tier}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
