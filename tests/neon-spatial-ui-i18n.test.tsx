import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { I18nProvider, formatCaelusDiagnostic, formatFluent, BCP47_LOCALES } from "../src/i18n";
import { runFluentCompletenessGate } from "../src/i18n/i18n_completeness_gate";
import {
  MODULE_REGISTRY,
  createCarbonDaemonStore,
  getModulesForSlot,
  findModuleByIdOrCode,
} from "../src/modules/registry";
import { ModuleSlotSection } from "../src/modules/ModuleSlotSection";
import {
  offlineInboxStore,
  parseAgencyContractPayload,
  parseActualVoyageCsvPayload,
} from "../src/modules/offlineInboxStore";
import type { VisionModulesContextData } from "../src/modules/types";
import {
  computeRteDs64Offset,
  packWgs84PointsToDs64Buffers,
  splitEcefToDs64,
  wgs84ToEcef64,
  WGSL_RTE_DS64_SHADER,
} from "../src/map/wgs84RteDs64";
import {
  GpuDrivenFleetCuller,
  createSdfChevronMaterial,
  evaluateGpuKinematicDeadReckoning,
  selectGlobeHlodTierMeters,
  WGSL_FRUSTUM_HIZ_CULL_COMPUTE,
} from "../src/three/gpuDrivenVesselPipeline";
import { ingestVesselSoaToDs64 } from "../src/map/spatialWorkerBridge";
import { searchLocalFuzzyIndex, type FuzzySearchDoc } from "../src/lib/localFuzzySearch";
import { findForbiddenJargon } from "../src/utils/jargonGuard";

const REPO_ROOT = path.resolve(__dirname, "..");

function makeMockVisionCtx(overrides: Partial<VisionModulesContextData> = {}): VisionModulesContextData {
  return {
    route: null,
    vessel: null,
    allVessels: [],
    evalBundle: null,
    commercial: null,
    maintenance: null,
    avgTicketFareEur: 38,
    expectedLoadFactorPct: 68,
    fuelPriceEurPerTon: 815,
    windSpeedKnots: 14,
    waveHeightMeters: 1.1,
    visibilityNm: 8.5,
    planLocked: false,
    onTogglePlanLock: vi.fn(),
    scenarioName: "TEST-SCENARIO-2026",
    onChangeScenarioName: vi.fn(),
    decisionNotes: [],
    onAddDecisionNote: vi.fn(),
    activeRole: "executive",
    onChangeRole: vi.fn(),
    onOpenVoiceLog: vi.fn(),
    onShowProvenance: vi.fn(),
    onNotifySuccess: vi.fn(),
    calmNotice: null,
    ...overrides,
  };
}

describe("CAELUS NEON — Spatial UI, Slot-Based 50 Modules, Fluent i18n, WGS84 RTE/ds64 & GLB Models", () => {
  beforeEach(() => {
    offlineInboxStore.resetAll();
  });

  it("1. VisionModulesHub.tsx is decommissioned and MODULE_REGISTRY has all 50 modules + 2 charts across 5 slots", () => {
    expect(fs.existsSync(path.join(REPO_ROOT, "src", "modules", "VisionModulesHub.tsx"))).toBe(false);
    expect(MODULE_REGISTRY).toHaveLength(52);

    const uniqueIds = new Set(MODULE_REGISTRY.map((m) => m.id));
    expect(uniqueIds.size).toBe(52);
    for (let i = 1; i <= 50; i++) {
      const id = `M${String(i).padStart(2, "0")}`;
      expect(uniqueIds.has(id), `Missing ${id}`).toBe(true);
    }
    expect(uniqueIds.has("CHART-TORNADO")).toBe(true);
    expect(uniqueIds.has("CHART-AB")).toBe(true);

    // Exact slot counts from module_distribution_matrix.json
    expect(getModulesForSlot("global_chrome", "executive", true)).toHaveLength(9);
    expect(getModulesForSlot("globe_bridge_inspector", "bridge", true)).toHaveLength(10);
    expect(getModulesForSlot("ports_authorities", "compliance", true)).toHaveLength(11);
    expect(getModulesForSlot("manifests_commercial", "executive", true)).toHaveLength(9);
    expect(getModulesForSlot("executive_finance", "executive", true)).toHaveLength(13);

    // Role filtering works deterministically
    expect(getModulesForSlot("globe_bridge_inspector", "bridge", false)).toHaveLength(10);
    expect(getModulesForSlot("globe_bridge_inspector", "executive", false).map((m) => m.id)).toEqual([
      "M14",
      "M18",
    ]);
    expect(findModuleByIdOrCode("AUTH-CONTRACT")?.id).toBe("M38");
    expect(findModuleByIdOrCode("WRK-DIFF")?.id).toBe("M45");
  });

  it("2. Project Fluent (@fluent/bundle) i18n completeness gate passes 100.0% across tr-TR, en-US, el-GR, fr-FR", () => {
    const report = runFluentCompletenessGate(path.join(REPO_ROOT, "src", "i18n", "locales"));
    expect(report.failures).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.totalKeys).toBeGreaterThanOrEqual(350);

    // Verify exact parity reference keys and diagnostic parameter interpolation across all 4 locales
    expect(formatFluent("tr-TR", "status-no-data")).toBe("VERİ YOK");
    expect(formatFluent("en-US", "status-no-data")).toBe("NO DATA");
    expect(formatFluent("el-GR", "status-no-data")).toBe("ΧΩΡΙΣ ΔΕΔΟΜΕΝΑ");
    expect(formatFluent("fr-FR", "status-no-data")).toBe("AUCUNE DONNÉE");

    expect(formatFluent("tr-TR", "btn-provenance")).toBe("KANIT");
    expect(formatFluent("en-US", "btn-provenance")).toBe("PROOF");
    expect(formatFluent("el-GR", "btn-provenance")).toBe("ΤΕΚΜΗΡΙΩΣΗ");
    expect(formatFluent("fr-FR", "btn-provenance")).toBe("PREUVE");

    for (const loc of BCP47_LOCALES) {
      const loaDiag = formatCaelusDiagnostic(loc, "diag-z3-berth-loa-exceeded", {
        port_unlocode: "TRIZM",
        vessel_imo: "8607933",
        vessel_loa_m: 145,
        berth_max_loa_m: 120,
      });
      expect(loaDiag).toContain("TRIZM");
      expect(loaDiag).toContain("8607933");

      const fogDiag = formatCaelusDiagnostic(loc, "diag-colreg-rule19-visibility", {
        visibility_nm: "1.2",
        threshold_nm: "2.0",
        recommended_safe_speed_kn: "14.5",
      });
      expect(fogDiag).toContain("1.2");
      expect(fogDiag).toContain("14.5");

      // Pluralization test
      const oneRec = formatFluent(loc, "diag-daemon-connected", { transport: "WS", count: 1 });
      const manyRec = formatFluent(loc, "diag-daemon-connected", { transport: "WS", count: 12 });
      expect(oneRec).toContain("1");
      expect(manyRec).toContain("12");
    }
  });

  it("3. M38 (AUTH-CONTRACT) & M45 (WRK-DIFF) stay Fail-Closed until local offline files load, then compute deterministically with SHA-256", () => {
    const ctx = makeMockVisionCtx();

    // Render Slot C (includes M38) in en-US
    const { container: cContainer, unmount: unmountC } = render(
      <I18nProvider initialLocale="en">
        <ModuleSlotSection slot="ports_authorities" ctx={ctx} defaultShowAllRoles={true} />
      </I18nProvider>
    );
    const m38Card = screen.getByTestId("vision-module-M38");
    expect(m38Card.textContent).toContain("NO DATA");
    expect(findForbiddenJargon(cContainer.textContent || "")).toEqual([]);

    // Ingest valid local contract JSON
    const contractJson = JSON.stringify({
      agencyName: "Aegean Maritime Services",
      contractId: "AG-2026-01",
      expiryDateIso: "2027-06-15",
      slaNoticeDays: 30,
    });
    const m38Parsed = parseAgencyContractPayload("agency_contract.json", contractJson, "2026-12-02T00:00:00Z");
    expect(m38Parsed.ok).toBe(true);
    if (m38Parsed.ok) {
      expect(m38Parsed.record.daysRemaining).toBe(195);
      expect(m38Parsed.record.sha256Hex).toHaveLength(64);
    }

    act(() => {
      offlineInboxStore.ingestM38ContractText("agency_contract.json", contractJson, "2026-12-02T00:00:00Z");
    });
    expect(screen.getByTestId("vision-module-M38").textContent).toContain("195");
    unmountC();

    // Render Slot E (includes M45 + SensitivityTornadoChart + AbSplitComparePanel)
    const { container: eContainer, unmount: unmountE } = render(
      <I18nProvider initialLocale="tr">
        <ModuleSlotSection slot="executive_finance" ctx={ctx} defaultShowAllRoles={true} />
      </I18nProvider>
    );
    expect(screen.getByTestId("vision-module-M45").textContent).toContain("VERİ YOK");
    expect(screen.getByTestId("vision-module-CHART-TORNADO")).toBeInTheDocument();
    expect(screen.getByTestId("vision-module-CHART-AB")).toBeInTheDocument();
    expect(findForbiddenJargon(eContainer.textContent || "")).toEqual([]);

    const csvText = [
      "voyage_id,planned_margin_eur,actual_margin_eur",
      "V001,10000,10800",
      "V002,10000,11200",
    ].join("\n");
    const m45Parsed = parseActualVoyageCsvPayload("actual_voyages.csv", csvText);
    expect(m45Parsed.ok).toBe(true);
    if (m45Parsed.ok) {
      expect(m45Parsed.record.meanVariancePct).toBeCloseTo(10.0, 1);
      expect(m45Parsed.record.sha256Hex).toHaveLength(64);
    }

    act(() => {
      offlineInboxStore.ingestM45VoyageCsvText("actual_voyages.csv", csvText);
    });
    expect(screen.getByTestId("vision-module-M45").textContent).toContain("10");

    // Ensure zero dark #000000 inline inputs in workspace or chart modules
    const workspaceSrc = fs.readFileSync(path.join(REPO_ROOT, "src", "modules", "workspace", "index.tsx"), "utf8");
    const abSrc = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "analysis", "AbSplitComparePanel.tsx"), "utf8");
    expect(workspaceSrc).not.toContain("#000000");
    expect(abSrc).not.toContain("#000000");

    unmountE();
  });

  it("4. Unified CARBON daemon reactive store updates atomically and transitions Fail-Closed on disconnect", async () => {
    const originalFetch = globalThis.fetch;
    try {
      const store = createCarbonDaemonStore("http://127.0.0.1:8787/api/health");
      expect(store.getState().connected).toBe(false);
      expect(store.getState().errorKey).toBe("diag-fail-closed-data-missing");

      globalThis.fetch = vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: "OK",
            version: "4.1.0",
            airgap_strict: true,
            verified_records: 42,
            inbox_dir: "./inbox",
            timestamp_utc: "2026-12-02T12:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      ) as unknown as typeof fetch;

      let notifications = 0;
      const unsub = store.subscribe(() => {
        notifications += 1;
      });
      await store.refresh();
      expect(store.getState().connected).toBe(true);
      expect(store.getState().verifiedRecords).toBe(42);
      expect(store.getState().errorKey).toBeNull();
      expect(notifications).toBe(1);

      // Simulate daemon disconnect -> transitions Fail-Closed atomically
      globalThis.fetch = vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }) as unknown as typeof fetch;
      await store.refresh();
      expect(store.getState().connected).toBe(false);
      expect(store.getState().verifiedRecords).toBeNull();
      expect(store.getState().errorKey).toBe("diag-fail-closed-data-missing");
      unsub();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("5. WGS84 RTE + ds64 eliminates berth jitter (<1 mm), GPU culler handles 50,000 vessels & /assets/models GLBs verify", async () => {
    // Sub-millimeter berth precision test on 6,378 km Earth radius
    const berthPos = wgs84ToEcef64(38.436123, 27.143211, 2.5);
    const camPos = wgs84ToEcef64(38.436155, 27.143248, 22.0);
    const exactDx = berthPos.x - camPos.x;
    const exactDy = berthPos.y - camPos.y;
    const exactDz = berthPos.z - camPos.z;

    const rteOffset = computeRteDs64Offset(splitEcefToDs64(berthPos), splitEcefToDs64(camPos));
    const errMeters = Math.hypot(
      rteOffset[0] - exactDx,
      rteOffset[1] - exactDy,
      rteOffset[2] - exactDz
    );
    expect(errMeters).toBeLessThan(0.001); // < 1 millimeter!

    expect(WGSL_RTE_DS64_SHADER).toContain("ds64_sub_vec3");
    expect(WGSL_FRUSTUM_HIZ_CULL_COMPUTE).toContain("DrawIndexedIndirect");

    // HLOD tiering: <1.5 km LOD0, 1.5-15 km LOD1, >15 km LOD2
    expect(selectGlobeHlodTierMeters(800)).toBe(0);
    expect(selectGlobeHlodTierMeters(5_000)).toBe(1);
    expect(selectGlobeHlodTierMeters(25_000)).toBe(2);

    // 50,000 AIS/ADS-B entity culling & indirect draw scheduling benchmark
    const ENTITY_COUNT = 50_000;
    const culler = new GpuDrivenFleetCuller(ENTITY_COUNT);
    culler.setEntityCount(ENTITY_COUNT);
    for (let i = 0; i < ENTITY_COUNT; i++) {
      const tierBucket = i % 10;
      const dist = tierBucket === 0 ? 900 : tierBucket <= 2 ? 6_000 : 35_000;
      culler.rteX[i] = (i % 2 === 0 ? 1 : -1) * (dist * 0.5);
      culler.rteY[i] = 0;
      culler.rteZ[i] = -dist * 0.86;
      culler.velX[i] = 4.5;
      culler.boundingRadiusM[i] = 40;
    }

    const stats = culler.cullAndBucket(
      [{ nx: 0, ny: 0, nz: -1, d: 0 }], // front half-space plane
      1.0,
      200_000
    );
    expect(stats.totalEntities).toBe(ENTITY_COUNT);
    expect(stats.visibleCount).toBe(ENTITY_COUNT);
    expect(stats.lod0Count).toBeGreaterThan(0);
    expect(stats.lod1Count).toBeGreaterThan(0);
    expect(stats.lod2Count).toBeGreaterThan(0);
    expect(stats.indirectArgs.lod0.instanceCount).toBe(stats.lod0Count);
    expect(stats.elapsedMs).toBeLessThan(50);

    // Kinematic dead-reckoning & SDF chevron shader
    const kin = evaluateGpuKinematicDeadReckoning(10, 0, 20, 5, 0, -2, 355, 2, 5);
    expect(kin.x).toBe(35);
    expect(kin.headingDeg).toBe(5);
    const chevronMat = createSdfChevronMaterial();
    expect(chevronMat.fragmentShader).toContain("sdChevron");
    chevronMat.dispose();

    // Spatial SOA worker ingestion (ds64 packing)
    const flat = new Float64Array([27.1432, 38.4361, 0, 26.8542, 38.4237, 0]);
    const outH = new Float32Array(6);
    const outL = new Float32Array(6);
    packWgs84PointsToDs64Buffers(flat, 2, outH, outL);
    const ingested = await ingestVesselSoaToDs64(flat, 2);
    expect(ingested.count).toBe(2);
    expect(ingested.ecefHigh[0]).toBeCloseTo(outH[0], 3);

    // Verify public/assets/models/ Meshopt + KTX2 GLBs + OGC 3D Tiles 1.1 tileset.json
    const modelsDir = path.join(REPO_ROOT, "public", "assets", "models");
    const manifest = JSON.parse(fs.readFileSync(path.join(modelsDir, "manifest.json"), "utf8"));
    expect(manifest.assets.length).toBeGreaterThanOrEqual(7);
    expect(manifest.wddmTargetMiB).toBe(150);

    for (const asset of manifest.assets) {
      const glbPath = path.join(REPO_ROOT, "public", asset.file.replace(/^\//, ""));
      const buf = fs.readFileSync(glbPath);
      expect(buf.subarray(0, 4).toString("ascii")).toBe("glTF");
      const header = buf.subarray(0, Math.min(buf.length, 8192)).toString("latin1");
      expect(header).toContain("EXT_meshopt_compression");
      expect(header).toContain("KHR_texture_basisu");
    }

    const tileset = JSON.parse(fs.readFileSync(path.join(modelsDir, "tileset.json"), "utf8"));
    expect(tileset.asset.version).toBe("1.1");
    expect(tileset.root.children.length).toBe(manifest.assets.length);
  });

  it("6. Local fuzzy search indexes M01–M50 module codes, UN/LOCODE ports, and actions cleanly", () => {
    const docs: FuzzySearchDoc[] = MODULE_REGISTRY.map((m) => ({
      id: m.id,
      category: "module",
      code: `${m.id} ${m.code}`,
      title: formatFluent("en-US", m.i18nTitleKey),
      subtitle: m.slot,
      keywords: `${m.id} ${m.code} ${m.slot}`,
      payload: m,
    }));
    const hit1 = searchLocalFuzzyIndex(docs, "M38");
    expect(hit1[0]?.doc.id).toBe("M38");
    const hit2 = searchLocalFuzzyIndex(docs, "BRG-STCW");
    expect(hit2[0]?.doc.id).toBe("M11");
    const hit3 = searchLocalFuzzyIndex(docs, "tornad");
    expect(hit3.some((h) => h.doc.id === "CHART-TORNADO")).toBe(true);
  });
});
