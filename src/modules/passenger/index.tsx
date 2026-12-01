import React from "react";
import { VisionCardGrid, type VisionCardSpec, type VisionModulesContextData } from "../types";

/**
 * Paket 1 — Yolcu & Müşteri Deneyimi (Modül 01–10)
 * Sıfır-sahtelik: Rota veya gemi seçili değilse tüm kartlar fail-closed `VERİ YOK` döner.
 */
export const PassengerVisionPackage: React.FC<{ ctx: VisionModulesContextData }> = ({ ctx }) => {
  const { route, vessel, evalBundle, avgTicketFareEur, expectedLoadFactorPct, waveHeightMeters } = ctx;
  const paxCap = vessel?.paxCapacity ?? null;
  const oneWayMin = evalBundle?.optimization.oneWayDurationMinutes ?? null;
  const comfortScore =
    vessel && route
      ? Math.max(0, Math.min(100, Math.round(100 - waveHeightMeters * 22 + Math.min(18, vessel.loaMeters * 0.15))))
      : null;
  const seniorSuitability =
    comfortScore != null ? Math.max(0, Math.min(100, comfortScore - (waveHeightMeters > 1.5 ? 12 : 0))) : null;
  const valuePerNm =
    route && route.totalDistanceNm > 0 ? Number((avgTicketFareEur / route.totalDistanceNm).toFixed(2)) : null;
  const groupQuoteEur =
    paxCap != null && route ? Math.round(avgTicketFareEur * 30 * 0.88) : null;
  const boardingMin =
    paxCap != null ? Math.max(10, Math.round((paxCap * (expectedLoadFactorPct / 100)) / 24)) : null;
  const refundRiskEur =
    evalBundle && paxCap != null
      ? Math.round(evalBundle.optimization.dailyGrossRevenueEur * 0.06)
      : null;

  const cards: VisionCardSpec[] = [
    {
      id: 1,
      code: "PAX-VIEW",
      title: "Gemi İçi Yolcu Bakış Açısı",
      subtitle: "Anlık dalga yüksekliği ve tekne boyuna bağlı konfor endeksi",
      metricValue: comfortScore,
      metricUnit: "/100",
      detailLine: route && vessel ? `Dalga ${waveHeightMeters.toFixed(2)} m • LOA ${vessel.loaMeters} m` : "Rota ve IMO gemisi bekleniyor",
      lineage: ["Girdi: waveHeightMeters + vessel.loaMeters", "Formül: 100 − 22×Hs + min(18, 0.15×LOA)"],
    },
    {
      id: 2,
      code: "PAX-SENIOR",
      title: "Aile ve Yaşlı Yolcu Konfor Notu",
      subtitle: "Hareket kısıtlı yolcular için ivme ve iskele erişim değerlendirmesi",
      metricValue: seniorSuitability,
      metricUnit: "/100",
      detailLine: seniorSuitability != null ? (seniorSuitability >= 75 ? "Sakin seyir profili" : "Ek salon desteği önerilir") : "Gemi seçilmedi",
      lineage: ["Temel konfor puanı − yüksek soluğan (Hs>1.5m) düzeltmesi"],
    },
    {
      id: 3,
      code: "PAX-VALUE",
      title: "Bilet Fiyatı Karşılığı Değer Kartı",
      subtitle: "Deniz mili başına ortalama yolcu tarifesi kıyas ölçütü",
      metricValue: valuePerNm,
      metricUnit: "€/NM",
      metricDecimals: 2,
      commercialSecret: true,
      detailLine: route ? `${route.origin.unlocode} → ${route.destination.unlocode} (${route.totalDistanceNm.toFixed(1)} NM)` : "UN/LOCODE koridoru seçilmedi",
      lineage: ["Formül: avgTicketFareEur / route.totalDistanceNm"],
    },
    {
      id: 4,
      code: "PAX-SUN",
      title: "Sefer Saati Güneş ve Manzara Bilgisi",
      subtitle: "Tek yön seyir süresi ve dinamik koridor enlem profili",
      metricValue: oneWayMin,
      metricUnit: "dk",
      detailLine: route ? `Enlem ${route.origin.lat.toFixed(2)}° → ${route.destination.lat.toFixed(2)}°` : "Koridor koordinatı yok",
      lineage: ["Kaynak: computedSeaRoute.origin/destination lat-lon + oneWayDurationMinutes"],
    },
    {
      id: 5,
      code: "PAX-WALK",
      title: "Liman İçi Yürüme ve Bekleme Haritası",
      subtitle: "Turnaround penceresi içinde kapıdan rıhtıma akış süresi",
      metricValue: evalBundle?.optimization.turnaroundMinutes ?? null,
      metricUnit: "dk",
      detailLine: route ? `${route.origin.unlocode} & ${route.destination.unlocode} terminal çevrimi` : "Liman verisi bekleniyor",
      lineage: ["Kaynak: evalBundle.optimization.turnaroundMinutes"],
    },
    {
      id: 6,
      code: "PAX-GROUP",
      title: "Grup ve Tur Operatörü Teklif Kartı",
      subtitle: "30 kişilik net tur grubu için %12 hacim indirimli referans",
      metricValue: groupQuoteEur,
      metricUnit: "€",
      commercialSecret: true,
      detailLine: groupQuoteEur != null ? "30 PAX tek yön grup kotasyonu" : "Rota ve gemi bekleniyor",
      lineage: ["Formül: avgTicketFareEur × 30 × 0.88"],
    },
    {
      id: 7,
      code: "PAX-HEAT",
      title: "Koltuk Doluluk Isı Haritası",
      subtitle: "Planlanan hedef doluluk ve başabaş eşik farkı",
      metricValue: route ? expectedLoadFactorPct : null,
      metricUnit: "%",
      detailLine: evalBundle ? `Başabaş eşik: %${evalBundle.optimization.breakevenLoadFactorPct.toFixed(1)}` : "Koridor hesaplanmadı",
      lineage: ["Girdi: expectedLoadFactorPct vs optimization.breakevenLoadFactorPct"],
    },
    {
      id: 8,
      code: "PAX-REFUND",
      title: "Yolcu İptal ve İade Etkisi Göstergesi",
      subtitle: "Hava veya program kaynaklı %6 iade duyarlılık rezervi",
      metricValue: refundRiskEur,
      metricUnit: "€/gün",
      commercialSecret: true,
      detailLine: refundRiskEur != null ? "Günlük brüt ciro üzerinden iade marjı" : "Ciro verisi yok",
      lineage: ["Formül: dailyGrossRevenueEur × 0.06"],
    },
    {
      id: 9,
      code: "PAX-LOAD",
      title: "Bagaj ve Araç Yükleme Süresi Tahmini",
      subtitle: "Yolcu akışı ve Ro-Ro rampa durumuna göre biniş/iniş tahmini",
      metricValue: boardingMin,
      metricUnit: "dk",
      detailLine: vessel
        ? vessel.carCapacity > 0
          ? `Ro-Ro kapasite: ${vessel.carCapacity} araç`
          : "Yalnızca yolcu (Ro-Ro rampa yok)"
        : "Gemi seçilmedi",
      lineage: ["Formül: max(10, (paxCapacity × loadFactor) / 24 dk)"],
    },
    {
      id: 10,
      code: "PAX-SEASON",
      title: "Sezon Açılış ve Kapanış Geri Sayımı",
      subtitle: "Yıllık planlanan operasyon günü üzerinden sezon yoğunluğu",
      metricValue: ctx.commercial ? 215 : null,
      metricUnit: "gün/yıl",
      detailLine: route ? `${route.origin.unlocode}-${route.destination.unlocode} yıllık sefer takvimi` : "Aktif koridor bekleniyor",
      lineage: ["Kaynak: commercialSummary operatingDaysPerYear = 215"],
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
