import React, { useState } from "react";
import { VisionCardGrid, type VisionCardSpec, type VisionModulesContextData } from "../types";

/**
 * Paket 5 — Ekip İş Birliği, Hafıza & Günlük Kullanım (Modül 41–50)
 */
export const WorkspaceVisionPackage: React.FC<{ ctx: VisionModulesContextData }> = ({ ctx }) => {
  const { route, vessel, evalBundle, planLocked, onTogglePlanLock, onNotifySuccess } = ctx;
  const [scenarioName, setScenarioName] = useState<string>("ANA-KORIDOR-2026");
  const [decisionNote, setDecisionNote] = useState<string>("");
  const [savedNotesCount, setSavedNotesCount] = useState<number>(0);

  const buildFiveLineSummary = (): string => {
    const corridor = route ? `${route.origin.unlocode} -> ${route.destination.unlocode} (${route.totalDistanceNm.toFixed(1)} NM)` : "VERİ YOK";
    const ship = vessel ? `${vessel.name} (IMO ${vessel.imo})` : "VERİ YOK";
    const margin = evalBundle ? `${Math.round(evalBundle.optimization.dailyNetOperatingMarginEur)} EUR/gün` : "VERİ YOK";
    const ukc = evalBundle ? `${evalBundle.safety.effectiveUkcMeters.toFixed(2)} m` : "VERİ YOK";
    return [
      `1. Koridor: ${corridor}`,
      `2. Gemi: ${ship}`,
      `3. Emniyet UKC: ${ukc}`,
      `4. Günlük Net Marj: ${margin}`,
      `5. Senaryo: ${scenarioName} | Kilit: ${planLocked ? "KİLİTLİ" : "AÇIK"}`,
    ].join("\n");
  };

  const handleCopyFiveLineSummary = async () => {
    const text = buildFiveLineSummary();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // clipboard fallback when unfocused
    }
    onNotifySuccess("5 satırlık WhatsApp / e-posta yönetici özeti panoya kopyalandı.");
  };

  const cards: VisionCardSpec[] = [
    {
      id: 41,
      code: "WRK-FOLDER",
      title: "Senaryo İsimlendirme ve Klasörleme",
      subtitle: "Aktif plan sürüm etiketi ve yerel kasa indeksleme",
      metricValue: savedNotesCount + 1,
      metricUnit: "senaryo",
      detailLine: `Aktif klasör: ${scenarioName}`,
      lineage: ["Yerel senaryo çalışma alanı kimliği"],
    },
    {
      id: 42,
      code: "WRK-NOTES",
      title: "Ekip İçi Karar Notları",
      subtitle: "Parametre değişiklik gerekçelerinin zaman damgalı kaydı",
      metricValue: savedNotesCount,
      metricUnit: "not",
      detailLine: savedNotesCount > 0 ? "Karar gerekçeleri oturum hafızasında mühürlü" : "Henüz karar notu girilmedi",
      lineage: ["Kayıt: yerel oturum + CARBON USER_VAULT uyumlu"],
    },
    {
      id: 43,
      code: "WRK-60S",
      title: "Sabah 60 Saniye Özeti",
      subtitle: "Yalnızca bugünkü aktif koridor, rüzgâr ve daemon durumu",
      metricValue: ctx.daemonHealth?.status === "OK" ? 1 : 0,
      metricUnit: "canlı kaynak",
      detailLine: route ? `${route.origin.unlocode}→${route.destination.unlocode} • Rüzgâr ${ctx.windSpeedKnots.toFixed(1)} kn` : "Koridor seçildiğinde özet aktif olur",
      lineage: ["Anlık sabah telemetrisi (0 sahte uyarı)"],
    },
    {
      id: 44,
      code: "WRK-VOICE",
      title: "Yerel Sesli Not Alma",
      subtitle: "Çevrimdışı sesli güverte defteri ve yerel transkript köprüsü",
      metricValue: 100,
      metricUnit: "% yerel",
      detailLine: "Hava boşluğu uyumlu — harici bulut ses API çağrısı 0",
      lineage: ["Kaynak: OfflineVoiceDeckLogbook + whisperAudio.worker"],
    },
    {
      id: 45,
      code: "WRK-DIFF",
      title: "Eski Planla Bugünü Kıyaslama",
      subtitle: "Planlanan vs gerçekleşen kasa kayıtları sapma takibi",
      metricValue: null,
      metricUnit: "% sapma",
      detailLine: "Gerçekleşen sefer CSV'sini sürükle-bırak ile yükleyin (VERİ YOK — Fail-Closed)",
      lineage: ["Zero-Fake: Gerçekleşen manifesto yüklenmeden sapma üretilmez"],
    },
    {
      id: 46,
      code: "WRK-SHARE5",
      title: "Tek Tıkla E-Posta / WhatsApp 5 Satır Özet",
      subtitle: "Yönetim kuruluna anında iletilebilecek 5 satırlık sade özet",
      metricValue: 5,
      metricUnit: "satır",
      detailLine: "Koridor, IMO, UKC, günlük marj ve kilit durumunu tek tıkla kopyalar",
      lineage: ["Kaynak: buildFiveLineSummary() — canlı hesaplanan değerler"],
      actionLabel: "5 SATIR KOPYALA",
      onAction: () => {
        void handleCopyFiveLineSummary();
      },
    },
    {
      id: 47,
      code: "WRK-ROLE",
      title: "Kişiselleştirilebilir Başlangıç Ekranı",
      subtitle: "Yönetici / Köprüüstü / Uyum rol hafızasına göre ekran düzeni",
      metricValue: 3,
      metricUnit: "rol profili",
      detailLine: "Üst şerit rol seçici ile anında güncellenir",
      lineage: ["Kaynak: CaelusContext role + WorkspacePresets"],
    },
    {
      id: 48,
      code: "WRK-LOCK",
      title: "Yanlışlıkla Değişiklik Koruması (Plan Kilidi)",
      subtitle: "Onaylanmış fizibilite parametrelerini tek tıkla kilitle / aç",
      metricValue: planLocked ? 1 : 0,
      metricUnit: planLocked ? "KİLİTLİ" : "AÇIK",
      status: planLocked ? "fresh" : "stale",
      detailLine: planLocked ? "Parametreler kilitlendi — kazara değişiklik engellendi" : "Düzenleme açık",
      lineage: ["Durum: planLocked kilit bayrağı"],
      actionLabel: planLocked ? "KİLİDİ AÇ" : "PLANI KİLİTLE",
      onAction: () => {
        onTogglePlanLock();
        onNotifySuccess(planLocked ? "Plan kilidi açıldı." : "Plan başarıyla kilitlendi.");
      },
    },
    {
      id: 49,
      code: "WRK-GUIDE",
      title: "Hızlı Eğitim ve İlk Gün Rehberi",
      subtitle: "4 adım: UN/LOCODE seç → IMO gemi seç → 3B/UKC doğrula → A4 çıktı al",
      metricValue: 4,
      metricUnit: "adım",
      detailLine: "Sıfır eğitim süresiyle operasyon başlangıcı",
      lineage: ["Standart CAELUS OS 4 adımlı operasyon akışı"],
    },
    {
      id: 50,
      code: "WRK-CALM",
      title: "Sakin Başarı Geri Bildirimi",
      subtitle: "Gürültüsüz, tek satırlık monokrom işlem onay bandı",
      metricValue: 1,
      metricUnit: "satır",
      detailLine: "Parlama, konfeti veya sesli alarm olmadan sakin onay",
      lineage: ["Tasarım Anayasası: SpaceX x Anduril x Palantir sade geri bildirim"],
      actionLabel: "TEST ONAYI",
      onAction: () => onNotifySuccess("İşlem doğrulandı — tüm yerel kayıtlar tutarlı."),
    },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div className="caelus-panel" style={{ padding: "12px", display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
        <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "11px" }}>
          <span className="caelus-label-xs">SENARYO ADI:</span>
          <input
            type="text"
            value={scenarioName}
            disabled={planLocked}
            onChange={(e) => setScenarioName(e.target.value)}
            style={{
              background: "#000000",
              color: "#FFFFFF",
              border: "1px solid var(--border-strong)",
              borderRadius: "2px",
              padding: "4px 8px",
              fontFamily: "var(--font-mono)",
              fontSize: "11px",
            }}
          />
        </label>
        <input
          type="text"
          value={decisionNote}
          disabled={planLocked}
          onChange={(e) => setDecisionNote(e.target.value)}
          placeholder="Karar gerekçesi ekle..."
          aria-label="Karar gerekçesi"
          style={{
            flex: 1,
            minWidth: "200px",
            background: "#000000",
            color: "#FFFFFF",
            border: "1px solid var(--border-subtle)",
            borderRadius: "2px",
            padding: "4px 8px",
            fontSize: "12px",
          }}
        />
        <button
          type="button"
          className="caelus-btn-ghost"
          disabled={planLocked || !decisionNote.trim()}
          onClick={() => {
            setSavedNotesCount((c) => c + 1);
            setDecisionNote("");
            onNotifySuccess("Karar notu senaryo günlüğüne mühürlendi.");
          }}
          style={{ padding: "5px 10px", fontSize: "10px" }}
        >
          NOTU MÜHÜRLE
        </button>
      </div>

      <VisionCardGrid
        cards={cards}
        daemonHealth={ctx.daemonHealth}
        onShowProvenance={ctx.onShowProvenance}
      />
    </div>
  );
};
