import React, { useMemo, useState } from "react";
import { VisionCardGrid, type VisionCardSpec, type VisionModulesContextData } from "../types";
import { SensitivityTornadoChart, type TornadoDriver } from "../../components/analysis/SensitivityTornadoChart";
import { AbSplitComparePanel } from "../../components/analysis/AbSplitComparePanel";
import type { VerifiedImoVessel } from "../../data/imoVesselsRegistry";

/**
 * Paket 3 — Patron, Yatırımcı & Banka (Modül 21–30)
 * Ek olarak Saf SVG Hassasiyet Tornado Grafiği, A/B Split View ve White A4 One-Pager baskı kapısını barındırır.
 */
export const ExecutiveVisionPackage: React.FC<{ ctx: VisionModulesContextData }> = ({ ctx }) => {
  const { route, vessel, evalBundle, commercial, maintenance, fuelPriceEurPerTon } = ctx;
  const [vesselB, setVesselB] = useState<VerifiedImoVessel | null>(null);
  const [partnerSharePct, setPartnerSharePct] = useState<number>(50);

  const dailyMargin = evalBundle?.optimization.dailyNetOperatingMarginEur ?? null;
  const annualEbitda =
    dailyMargin != null && maintenance
      ? Math.round(dailyMargin * 215 - maintenance.totalAnnualMaintenanceEur)
      : null;
  const first90DaysCash =
    evalBundle && maintenance
      ? Math.round(
          (evalBundle.optimization.dailyFuelCostEur +
            evalBundle.optimization.dailyPortDuesEur +
            evalBundle.optimization.dailyEtsCarbonCostEur) *
            90 +
            maintenance.totalAnnualMaintenanceEur * 0.25
        )
      : null;
  const partnerAnnualShare =
    annualEbitda != null ? Math.round((annualEbitda * partnerSharePct) / 100) : null;
  const fxShockDelta =
    evalBundle ? Math.round(evalBundle.optimization.dailyFuelCostEur * 0.15 * 215) : null;
  const launchCostEur =
    route && vessel
      ? Math.round(
          (evalBundle?.optimization.dailyPortDuesEur ?? 0) * 30 +
            (maintenance?.totalAnnualMaintenanceEur ?? 0) * 0.18
        )
      : null;
  const insuranceEstEur =
    vessel ? Math.round(vessel.loaMeters * 1450) : null;
  const weightedCommissionPct =
    commercial && commercial.annualGrossTicketRevenueEur > 0
      ? (commercial.annualChannelCommissionEur / commercial.annualGrossTicketRevenueEur) * 100
      : 0;

  const tornadoDrivers = useMemo<TornadoDriver[]>(() => {
    if (!evalBundle) return [];
    const opt = evalBundle.optimization;
    return [
      {
        id: "load-factor",
        labelTr: "Doluluk Oranı (±%15)",
        downsideDeltaEur: -opt.dailyGrossRevenueEur * 0.15,
        upsideDeltaEur: opt.dailyGrossRevenueEur * 0.15,
      },
      {
        id: "ticket-fare",
        labelTr: "Ortalama Bilet Tarifesi (±%15)",
        downsideDeltaEur: -opt.dailyGrossRevenueEur * 0.15,
        upsideDeltaEur: opt.dailyGrossRevenueEur * 0.15,
      },
      {
        id: "fuel-price",
        labelTr: "Yakıt Birim Fiyatı (±%15)",
        downsideDeltaEur: -opt.dailyFuelCostEur * 0.15,
        upsideDeltaEur: opt.dailyFuelCostEur * 0.15,
      },
      {
        id: "port-dues",
        labelTr: "Liman Harçları (±%15)",
        downsideDeltaEur: -opt.dailyPortDuesEur * 0.15,
        upsideDeltaEur: opt.dailyPortDuesEur * 0.15,
      },
      {
        id: "ets-carbon",
        labelTr: "EU ETS Karbon Maliyeti (±%15)",
        downsideDeltaEur: -opt.dailyEtsCarbonCostEur * 0.15,
        upsideDeltaEur: opt.dailyEtsCarbonCostEur * 0.15,
      },
    ];
  }, [evalBundle]);

  const cards: VisionCardSpec[] = [
    {
      id: 21,
      code: "EXEC-LOAN",
      title: "Banka Kredisi ve Yatırım Ödeme Planı",
      subtitle: "Yıllık net işletme fazlasına göre borç servis kapasitesi",
      metricValue: annualEbitda,
      metricUnit: "€/yıl",
      commercialSecret: true,
      detailLine: annualEbitda != null ? "215 işletme günü − yıllık klas/bakım" : "Rota ve gemi bekleniyor",
      lineage: ["Formül: dailyNetOperatingMarginEur × 215 − maintenance.annualTotalEur"],
    },
    {
      id: 22,
      code: "EXEC-SPLIT",
      title: "Ortaklık Paylaşım Simülatörü",
      subtitle: `%${partnerSharePct} ortaklık payı için yıllık net dağıtım tahmini`,
      metricValue: partnerAnnualShare,
      metricUnit: "€/yıl",
      commercialSecret: true,
      detailLine: `Seçili hisse oranı: %${partnerSharePct}`,
      lineage: [`Formül: annualEbitda × ${partnerSharePct}%`],
      actionLabel: partnerSharePct === 50 ? "%60 YAP" : "%50 YAP",
      onAction: () => setPartnerSharePct((p) => (p === 50 ? 60 : 50)),
    },
    {
      id: 23,
      code: "EXEC-90D",
      title: "İlk 90 Gün Nakit İhtiyacı Kartı",
      subtitle: "Açılış döneminde yakıt, liman, ETS ve ilk bakım nakit tamponu",
      metricValue: first90DaysCash,
      metricUnit: "€",
      commercialSecret: true,
      detailLine: first90DaysCash != null ? "90 günlük işletme sermayesi rezervi" : "Girdi eksik",
      lineage: ["Formül: (fuel + port + ETS) × 90 + maintenance × 0.25"],
    },
    {
      id: 24,
      code: "EXEC-BEP",
      title: "Kira vs Satın Alma Başabaş Noktası",
      subtitle: "Günlük başabaş yolcu eşiği (bacak başı)",
      metricValue: evalBundle?.optimization.breakevenPassengersPerLeg ?? null,
      metricUnit: "PAX/sefer",
      detailLine: evalBundle ? `Başabaş doluluk: %${evalBundle.optimization.breakevenLoadFactorPct.toFixed(1)}` : "Rota bekleniyor",
      lineage: ["Kaynak: evalBundle.optimization.breakevenPassengersPerLeg"],
    },
    {
      id: 25,
      code: "EXEC-A4",
      title: "Yatırımcı Tek Sayfalık Özet (White A4)",
      subtitle: "SpaceX Payload User's Guide beyaz A4 + saf siyah mürekkep baskı",
      metricValue: route ? 1 : null,
      metricUnit: "A4 Sayfa",
      detailLine: "Alt bilgide SHA-256 doğrulama mührü ile doğrudan yazdır",
      lineage: ["CSS: @media print White A4 + #000000 mürekkep + 1px #111111 tablo"],
      actionLabel: "A4 YAZDIR",
      onAction: () => {
        if (typeof window !== "undefined") window.print();
        ctx.onNotifySuccess("White A4 Yatırımcı Özeti baskı diyaloğuna aktarıldı.");
      },
    },
    {
      id: 26,
      code: "EXEC-FX",
      title: "Kur Şoku Kalkanı Görünümü",
      subtitle: "Yakıt ve döviz bazlı %15 maliyet şokunun yıllık FAVÖK etkisi",
      metricValue: fxShockDelta,
      metricUnit: "€/yıl risk",
      commercialSecret: true,
      status: fxShockDelta != null ? "stale" : "stale",
      detailLine: `Baz yakıt fiyatı: ${fuelPriceEurPerTon} €/ton`,
      lineage: ["Formül: dailyFuelCostEur × 0.15 × 215 gün"],
    },
    {
      id: 27,
      code: "EXEC-LAUNCH",
      title: "Yeni Hat Açılış Maliyeti Listesi",
      subtitle: "İlk 30 gün liman teminatı + başlangıç klas hazırlık bütçesi",
      metricValue: launchCostEur,
      metricUnit: "€",
      commercialSecret: true,
      detailLine: route ? `${route.origin.unlocode} → ${route.destination.unlocode} açılış kalemleri` : "Koridor seçilmedi",
      lineage: ["Formül: dailyPortDuesEur × 30 + maintenance × 0.18"],
    },
    {
      id: 28,
      code: "EXEC-FLEET",
      title: "Filo Büyütme Yol Haritası",
      subtitle: "İkinci gemi yatırım tetikleyicisi (doluluk > %82 eşiği)",
      metricValue: route ? Math.max(0, 82 - ctx.expectedLoadFactorPct) : null,
      metricUnit: "puan eşik",
      detailLine: route
        ? ctx.expectedLoadFactorPct >= 82
          ? "İkinci gemi kapasite tetikleyicisi AŞILDI"
          : "Mevcut tek gemi kapasite bandında"
        : "Doluluk verisi yok",
      lineage: ["Kural: expectedLoadFactorPct >= 82% → 2. gemi fizibilite tetikleyicisi"],
    },
    {
      id: 29,
      code: "EXEC-PI",
      title: "Sigorta ve P&I Maliyet Etkisi",
      subtitle: "Gemi boyuna ve bayrak/klas profiline bağlı yıllık H&M + P&I referansı",
      metricValue: insuranceEstEur,
      metricUnit: "€/yıl",
      commercialSecret: true,
      detailLine: vessel ? `IMO ${vessel.imo} • LOA ${vessel.loaMeters} m` : "IMO gemisi seçilmedi",
      lineage: ["Referans: vessel.loaMeters × 1450 €/m/yıl P&I/H&M ölçeği"],
    },
    {
      id: 30,
      code: "EXEC-GOAL",
      title: "Yıl Sonu Hedef Takip Çubuğu",
      subtitle: "6 kanallı yıllık net tahsilat projeksiyonu",
      metricValue: commercial && route ? Math.round(commercial.annualTotalNetRevenueEur) : null,
      metricUnit: "€/yıl net",
      commercialSecret: true,
      detailLine: commercial && route ? `Ortalama kanal komisyonu: %${weightedCommissionPct.toFixed(1)}` : "Gelir modeli bekleniyor",
      lineage: ["Kaynak: evaluateSixChannelCommercialModel.annualTotalNetRevenueEur"],
    },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <VisionCardGrid
        cards={cards}
        daemonHealth={ctx.daemonHealth}
        onShowProvenance={ctx.onShowProvenance}
      />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: "12px" }}>
        <SensitivityTornadoChart baseDailyMarginEur={dailyMargin} drivers={tornadoDrivers} />
        <AbSplitComparePanel
          vesselA={vessel}
          vesselB={vesselB}
          distanceNm={route?.totalDistanceNm ?? null}
          fuelPriceEurPerTon={fuelPriceEurPerTon}
          allVessels={ctx.allVessels}
          onSelectVesselB={setVesselB}
        />
      </div>
    </div>
  );
};
