import React from "react";
import { VisionCardGrid, type VisionCardSpec, type VisionModulesContextData } from "../types";

/**
 * Paket 4 — Liman, Acente & Resmî Kurumlar (Modül 31–40)
 * Tamamen Global-First: tüm ülke/liman kimlikleri dinamik UN/LOCODE ve ISO-3166 üzerinden gelir.
 */
export const AuthoritiesVisionPackage: React.FC<{ ctx: VisionModulesContextData }> = ({ ctx }) => {
  const { route, vessel, evalBundle } = ctx;
  const isCrossBorder = route ? route.origin.country !== route.destination.country : false;
  const paxPerLeg =
    vessel && route ? Math.round((vessel.paxCapacity * ctx.expectedLoadFactorPct) / 100) : null;
  const passportQueueMin =
    paxPerLeg != null ? Math.max(8, Math.round(paxPerLeg / (isCrossBorder ? 11 : 32))) : null;

  const cards: VisionCardSpec[] = [
    {
      id: 31,
      code: "AUTH-SHARE",
      title: "Liman Paylaşım Dosyası (Gizlenmiş Çıktı)",
      subtitle: "FAVÖK, kâr ve komisyon gizlenmiş saf teknik liman başvuru paketi",
      metricValue: route && vessel ? vessel.loaMeters : null,
      metricUnit: "m LOA",
      metricDecimals: 1,
      detailLine: route && vessel ? `Shift+P perdesiyle yalnızca teknik veriler (Draft ${vessel.draftMeters} m)` : "Koridor ve gemi bekleniyor",
      lineage: ["Politika: [data-redacted='true'] .caelus-commercial-secret filtreleme"],
      actionLabel: "TEKNİK ÇIKTI",
      onAction: () => {
        if (typeof window !== "undefined") window.print();
        ctx.onNotifySuccess("Ticari sırlardan arındırılmış teknik liman dosyası baskıya hazır.");
      },
    },
    {
      id: 32,
      code: "AUTH-AGENCY",
      title: "Acente Performans Karnesi",
      subtitle: "Yerel CARBON kasa kayıtlarındaki doğrulanmış acente sicilleri",
      metricValue: ctx.daemonHealth?.verified_records ?? null,
      metricUnit: "kasa kaydı",
      detailLine: route ? `${route.origin.unlocode} / ${route.destination.unlocode} kasa sorgusu` : "Liman kodu bekleniyor",
      lineage: ["Kaynak: USER_VAULT / LocalEntityRegistry (0 sabit/sahte acente)"],
    },
    {
      id: 33,
      code: "AUTH-BORDER",
      title: "Gümrük ve Pasaport Yoğunluk Tahmini",
      subtitle: "Sınır geçiş türü ve yolcu yüküne göre tahmini gişe kuyruğu",
      metricValue: passportQueueMin,
      metricUnit: "dk",
      detailLine: route
        ? isCrossBorder
          ? `Uluslararası geçiş (${route.origin.country} → ${route.destination.country})`
          : `Ulusal kabotaj hattı (${route.origin.country})`
        : "Koridor seçilmedi",
      lineage: ["Formül: max(8, expectedPaxPerLeg / (crossBorder ? 11 : 32))"],
    },
    {
      id: 34,
      code: "AUTH-TZ",
      title: "İki Ülke Arası Saat ve Tatil Takvimi",
      subtitle: "Dinamik ISO-3166 kalkış-varış ülke çifti eşleştirme",
      metricValue: route ? (isCrossBorder ? 2 : 1) : null,
      metricUnit: "yargı alanı",
      detailLine: route ? `${route.origin.country} (${route.origin.unlocode}) ↔ ${route.destination.country} (${route.destination.unlocode})` : "Ülke çifti bekleniyor",
      lineage: ["Global-First: dinamik route.origin.country & route.destination.country"],
    },
    {
      id: 35,
      code: "AUTH-DUES",
      title: "Liman Harçları Karşılaştırma Tablosu",
      subtitle: "Günlük toplam liman rıhtım, fener ve kılavuzluk harcı",
      metricValue: evalBundle?.optimization.dailyPortDuesEur ?? null,
      metricUnit: "€/gün",
      commercialSecret: true,
      detailLine: route ? `${route.origin.unlocode} + ${route.destination.unlocode} toplam harç` : "Rota hesaplanmadı",
      lineage: ["Kaynak: evalBundle.optimization.dailyPortDuesEur"],
    },
    {
      id: 36,
      code: "AUTH-EVENTS",
      title: "Bölgesel Etkinlik ve Festival İşaretçisi",
      subtitle: "Yerel kasa (inbox/) takvim verileriyle talep piki eşleştirme",
      metricValue: ctx.daemonHealth?.status === "OK" ? ctx.daemonHealth.verified_records : null,
      metricUnit: "veri düğümü",
      detailLine: "Yerel CSV/ICS takvimini sürükle-bırak ile CARBON kasasına ekleyin",
      lineage: ["Kaynak: CARBON USER_VAULT inbox_dir"],
    },
    {
      id: 37,
      code: "AUTH-MUNI",
      title: "Belediye ve Yerel Yönetim Brifing Sayfası",
      subtitle: "Günlük tahmini yolcu hareketi ve kıyı ekonomik etki özeti",
      metricValue:
        paxPerLeg != null && evalBundle
          ? paxPerLeg * 2 * evalBundle.optimization.recommendedDailyRoundTrips
          : null,
      metricUnit: "PAX/gün",
      detailLine: route ? `${route.origin.name} ↔ ${route.destination.name}` : "Rota bekleniyor",
      lineage: ["Formül: expectedPaxPerLeg × 2 × recommendedDailyRoundTrips"],
    },
    {
      id: 38,
      code: "AUTH-CONTRACT",
      title: "Acente Sözleşme Bitiş Hatırlatıcısı",
      subtitle: "Sözleşme yenileme ve 30 gün öncesi SLA ihbar takibi",
      metricValue: null,
      metricUnit: "gün",
      detailLine: "Sözleşme PDF/JSON dosyasını inbox/ klasörüne yükleyin (VERİ YOK — Fail-Closed)",
      lineage: ["Zero-Fake Kuralı: Doğrulanmış acente sözleşmesi yüklenmeden tarih uydurulmaz"],
    },
    {
      id: 39,
      code: "AUTH-LANG",
      title: "Çoklu Dil Müşteri Tarifesi Çıktısı",
      subtitle: "TR / EN / EL / FR eşzamanlı kurumsal tarife ve sefer föyü",
      metricValue: 4,
      metricUnit: "dil aktif",
      detailLine: route ? `Aktif tarife: ${ctx.avgTicketFareEur} € • 4 dil şablonu hazır` : "TR / EN / EL / FR yerelleştirme paketi",
      lineage: ["Kaynak: src/i18n/{tr,en,el,fr}.json"],
    },
    {
      id: 40,
      code: "AUTH-SUPPLY",
      title: "Liman İçi Yakıt ve Su İkmal Notları",
      subtitle: "Her iki limanın azami su derinliği ve ikmal rıhtımı yeterliliği",
      metricValue: route ? Math.min(route.origin.maxDepthMeters, route.destination.maxDepthMeters) : null,
      metricUnit: "m derinlik",
      metricDecimals: 1,
      detailLine: route
        ? `${route.origin.unlocode} (${route.origin.maxDepthMeters}m) / ${route.destination.unlocode} (${route.destination.maxDepthMeters}m)`
        : "Liman derinlik verisi bekleniyor",
      lineage: ["Formül: min(origin.maxDepthMeters, destination.maxDepthMeters)"],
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
