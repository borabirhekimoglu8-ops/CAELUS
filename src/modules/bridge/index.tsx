import React from "react";
import { VisionCardGrid, type VisionCardSpec, type VisionModulesContextData } from "../types";

/**
 * Paket 2 — Kaptan, Mürettebat & Köprüüstü (Modül 11–20)
 */
export const BridgeVisionPackage: React.FC<{ ctx: VisionModulesContextData }> = ({ ctx }) => {
  const { route, vessel, evalBundle, windSpeedKnots, visibilityNm, maintenance } = ctx;
  const roundTrips = evalBundle?.optimization.recommendedDailyRoundTrips ?? null;
  const oneWayMin = evalBundle?.optimization.oneWayDurationMinutes ?? null;
  const dailyBridgeHours =
    roundTrips != null && oneWayMin != null
      ? Number(((roundTrips * 2 * oneWayMin) / 60).toFixed(1))
      : null;
  const berthingDifficulty =
    route ? Math.min(100, Math.round(windSpeedKnots * 2.8 + ctx.waveHeightMeters * 14)) : null;
  const bunkerIntervalDays =
    evalBundle && vessel && evalBundle.optimization.fuelPerRoundTripKg > 0
      ? Math.max(1, Math.round((vessel.loaMeters * 350) / (evalBundle.optimization.fuelPerRoundTripKg * Math.max(1, roundTrips ?? 1))))
      : null;

  const cards: VisionCardSpec[] = [
    {
      id: 11,
      code: "BRG-STCW",
      title: "Mürettebat Yorgunluk ve Vardiya Dengesi",
      subtitle: "STCW günlük azami 14 saat çalışma sınırına göre seyir yükü",
      metricValue: dailyBridgeHours,
      metricUnit: "saat/gün",
      metricDecimals: 1,
      status: dailyBridgeHours != null ? (dailyBridgeHours > 11 ? "stale" : "fresh") : "stale",
      detailLine: dailyBridgeHours != null ? (dailyBridgeHours <= 11 ? "STCW 10 saat dinlenme uyumlu" : "Çift vardiya ekibi gerekli") : "Sefer planı seçilmedi",
      lineage: ["Formül: (roundTrips × 2 × oneWayDurationMinutes) / 60"],
    },
    {
      id: 12,
      code: "BRG-WIND",
      title: "Liman Rüzgârı Yanaşma Zorluk Notu",
      subtitle: "Yanal rüzgâr ve soluğan birleşik yanaşma risk skoru",
      metricValue: berthingDifficulty,
      metricUnit: "/100",
      status: berthingDifficulty != null ? (berthingDifficulty >= 70 ? "critical" : berthingDifficulty >= 45 ? "stale" : "fresh") : "stale",
      detailLine: route ? `Rüzgâr ${windSpeedKnots.toFixed(1)} kn • Dalga ${ctx.waveHeightMeters.toFixed(2)} m` : "Liman seçilmedi",
      lineage: ["Formül: min(100, windKnots × 2.8 + Hs × 14)"],
    },
    {
      id: 13,
      code: "BRG-FOG",
      title: "Görüş Mesafesi ve Sis Uyarısı Şeridi",
      subtitle: "COLREG Kural 19 kısıtlı görüş eşiği (2.0 NM) takibi",
      metricValue: route ? visibilityNm : null,
      metricUnit: "NM",
      metricDecimals: 1,
      status: route ? (visibilityNm < 2 ? "critical" : visibilityNm < 5 ? "stale" : "fresh") : "stale",
      detailLine: route ? (visibilityNm >= 5 ? "Açık görüş — normal radar nöbeti" : "Kısıtlı görüş — radar + sis düdüğü") : "Rota bekleniyor",
      lineage: ["Kaynak: liveWeather.visibilityNm vs COLREG Kural 19 (2.0 NM)"],
    },
    {
      id: 14,
      code: "BRG-BUNKER",
      title: "Yakıt İkmal Zamanlayıcısı",
      subtitle: "Günlük yakıt tüketimine göre tahmini ikmal aralığı",
      metricValue: bunkerIntervalDays,
      metricUnit: "gün",
      detailLine: evalBundle ? `Tur başı tüketim: ${Math.round(evalBundle.optimization.fuelPerRoundTripKg)} kg` : "Yakıt profili yok",
      lineage: ["Formül: tankReferans(LOA × 350 kg) / (fuelPerRoundTripKg × roundTrips)"],
    },
    {
      id: 15,
      code: "BRG-MEMO",
      title: "Kaptan Not Defteri (Liman Hafızası)",
      subtitle: "USER_VAULT üzerinde yerel SQLite kasasına bağlı rıhtım notları",
      metricValue: ctx.daemonHealth?.verified_records ?? null,
      metricUnit: "kayıt",
      detailLine: ctx.daemonHealth?.status === "OK" ? `Kasa dizini: ${ctx.daemonHealth.inbox_dir}` : "DAEMON BEKLENİYOR (127.0.0.1:8787)",
      lineage: ["Kaynak: CARBON 127.0.0.1:8787 /api/health verified_records"],
    },
    {
      id: 16,
      code: "BRG-SAR",
      title: "Acil Durum İletişim Kartı",
      subtitle: "Dinamik kalkış/varış ülke MRCC ve VHF Kanal 16 hazırlığı",
      metricValue: route ? 16 : null,
      metricUnit: "VHF Ch",
      detailLine: route ? `Ülke çifti: ${route.origin.country} ↔ ${route.destination.country} MRCC` : "Dinamik UN/LOCODE çifti bekleniyor",
      lineage: ["Küresel Kural: Ülke ISO-3166 kodları dinamik route.origin/destination.country"],
    },
    {
      id: 17,
      code: "BRG-ALT",
      title: "Hava Bozulursa Alternatif Plan Önerisi",
      subtitle: "Hız düşürme ile yakıt/dalga yükü azaltma eşiği",
      metricValue: evalBundle ? Number((evalBundle.optimization.recommendedSpeedKnots * 0.85).toFixed(1)) : null,
      metricUnit: "kn",
      metricDecimals: 1,
      detailLine: evalBundle ? `Nominal ${evalBundle.optimization.recommendedSpeedKnots.toFixed(1)} kn → Fırtına emniyet hızı (-%15)` : "Hız profili yok",
      lineage: ["Formül: recommendedSpeedKnots × 0.85 (sert hava senaryosu)"],
    },
    {
      id: 18,
      code: "BRG-DOCK",
      title: "Gemi Bakım ve Havuzlama Takvimi",
      subtitle: "Klas kurumu yıllık sörvey ve kuru havuz maliyet rezervi",
      metricValue: maintenance && vessel ? Math.round(maintenance.totalAnnualMaintenanceEur) : null,
      metricUnit: "€/yıl",
      commercialSecret: true,
      detailLine: vessel ? `IMO ${vessel.imo} • Klas: ${vessel.classificationSociety}` : "IMO gemisi seçilmedi",
      lineage: ["Kaynak: evaluateClassAndMaintenanceCosts.totalAnnualMaintenanceEur"],
    },
    {
      id: 19,
      code: "BRG-NIGHT",
      title: "Gece Seyri Görünürlük Modu",
      subtitle: "Karina altı açıklık (UKC) ve gece köprüüstü emniyet marjı",
      metricValue: evalBundle?.safety.effectiveUkcMeters ?? null,
      metricUnit: "m UKC",
      metricDecimals: 2,
      status: evalBundle ? (evalBundle.safety.overallSafe ? "fresh" : "critical") : "stale",
      detailLine: evalBundle ? `Gerekli min UKC: ${evalBundle.safety.requiredMinUkcMeters.toFixed(2)} m` : "Batimetri profili bekleniyor",
      lineage: ["Kaynak: evalBundle.safety.effectiveUkcMeters vs requiredMinUkcMeters"],
    },
    {
      id: 20,
      code: "BRG-DOCS",
      title: "Liman Başkanlıkları Evrak Hazırlık Kutusu",
      subtitle: "IMO FAL 1–7 bildirgesi ve çıkış/giriş gümrük kontrol listesi",
      metricValue: route && vessel ? 7 : null,
      metricUnit: "FAL Form",
      detailLine: route && vessel ? `${route.origin.unlocode} → ${route.destination.unlocode} (IMO ${vessel.imo})` : "Rota ve IMO gemisi bekleniyor",
      lineage: ["Standart: IMO FAL Convention Forms 1-7 dinamik koridor paketi"],
    },
  ];

  return (
    <VisionCardGrid
      cards={cards}
      daemonHealth={ctx.daemonHealth}
      onShowProvenance={ctx.onShowProvenance}
    />
  );
};
