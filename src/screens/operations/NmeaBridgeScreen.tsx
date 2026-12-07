import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  fmtNum,
} from '../../ui/primitives';
import {
  buildNmeaSentence,
  replayNmeaLog,
} from '../../domain/sync/nmea-iec61162-adapter';
import {
  classifyMmsi,
  detectAisSpoofing,
  type VesselSpoofReport,
} from '../../domain/sync/ais-spoofing-detector';

export const NmeaBridgeScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const [nmeaText, setNmeaText] = useState<string>('');

  const replay = useMemo(
    () => replayNmeaLog(nmeaText, { initialDateMs: now.getTime() }),
    [nmeaText, now]
  );

  const spoof = useMemo(
    () => detectAisSpoofing(replay.aisFixes),
    [replay.aisFixes]
  );

  const prov = modelProvenance('IEC 61162 Köprüüstü Cümle Çözücü ve AIS Kinematik Denetçi', now, 90);

  const handleAppendValidRmc = () => {
    const port = ctx.originPort ?? ctx.destinationPort;
    const latAbs = Math.abs(port?.lat ?? 37.86);
    const lonAbs = Math.abs(port?.lon ?? 27.26);
    const latDeg = Math.floor(latAbs);
    const latMin = ((latAbs - latDeg) * 60).toFixed(4).padStart(7, '0');
    const lonDeg = Math.floor(lonAbs);
    const lonMin = ((lonAbs - lonDeg) * 60).toFixed(4).padStart(7, '0');
    const latHemi = (port?.lat ?? 37.86) >= 0 ? 'N' : 'S';
    const lonHemi = (port?.lon ?? 27.26) >= 0 ? 'E' : 'W';
    const speedKn = Math.max(0, ctx.params.speedKnots || 18).toFixed(1);
    const rmc = buildNmeaSentence(
      `GPRMC,120000.00,A,${String(latDeg).padStart(2, '0')}${latMin},${latHemi},${String(lonDeg).padStart(3, '0')}${lonMin},${lonHemi},${speedKn},090.0,010126,,,A`
    );
    const dbt = buildNmeaSentence('SDDBT,65.6,f,20.0,M,10.9,F');
    setNmeaText((prev) => (prev.trim() ? `${prev.trim()}\n${rmc}\n${dbt}` : `${rmc}\n${dbt}`));
  };

  return (
    <ScreenRoot testId="screen-nmea-bridge">
      <Section
        title={t('screens.nmeaBridge.title')}
        subtitle="IEC 61162-1 / -3 / -450 cümle doğrulaması (GGA, RMC, VHW, MWV, DBT, AIVDM, PGN) ve Kåsa kinematik AIS analizi"
        right={
          <Pill tone={spoof.alerts.length > 0 || replay.checksumErrors > 0 ? 'warn' : 'ok'}>
            {spoof.alerts.length > 0
              ? `${spoof.alerts.length} kinematik uyarı`
              : replay.parsedCount > 0
                ? 'Akış Doğrulandı'
                : 'Kayıt Bekleniyor'}
          </Pill>
        }
      >
        <div className="cx-field">
          <label className="cx-label" htmlFor="nmea-log-input">
            {t('screens.nmeaBridge.inputLabel')}
          </label>
          <textarea
            id="nmea-log-input"
            data-testid="nmea-log-textarea"
            rows={6}
            value={nmeaText}
            onChange={(e) => setNmeaText(e.target.value)}
            placeholder={t('screens.nmeaBridge.inputPlaceholder')}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="cx-btn" onClick={handleAppendValidRmc}>
            {t('screens.nmeaBridge.appendRmcBtn')}
          </button>
          {nmeaText.trim() ? (
            <button type="button" className="cx-btn" onClick={() => setNmeaText('')}>
              {t('screens.nmeaBridge.clearBtn')}
            </button>
          ) : null}
        </div>
      </Section>

      <Section title={t('screens.nmeaBridge.telemetryTitle')}>
        <Kpis
          items={[
            {
              labelTr: 'Çözümlenen geçerli cümle',
              value: `${replay.parsedCount} / ${replay.totalLines}`,
              sub: `Sağlama hatası: ${replay.checksumErrors} · Biçim hatası: ${replay.malformedErrors}`,
            },
            {
              labelTr: 'Kendi gemimiz SOG / Derinlik',
              value:
                replay.ownShip.sogKnots !== null
                  ? `${fmtNum(replay.ownShip.sogKnots, 1)} kn`
                  : 'Veri yok',
              sub:
                replay.ownShip.depthBelowTransducerM !== null
                  ? `Derinlik: ${fmtNum(replay.ownShip.depthBelowTransducerM, 1)} m`
                  : 'Derinlik cümlesi yok',
            },
            {
              labelTr: 'AIS hedef ve konum sayısı',
              value: `${Object.keys(replay.aisTargets).length} hedef`,
              sub: `${replay.aisFixes.length} AIS konum raporu`,
            },
            {
              labelTr: 'AIS sahte iz (spoofing) uyarısı',
              value: String(spoof.alerts.length),
              sub: spoof.alerts.length > 0 ? 'Kinematik anomali tespit edildi' : 'Anomali yok',
            },
          ]}
        />
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: 'IEC 61162 XOR sağlama toplamı ve kinematik AIS sahte iz denetimi',
            formulaTr: 'XOR(gövde) == *HH; ima edilen hız = Haversine(Δkonum) / Δt ≤ 60 kn ve Kåsa çember artığı kontrolü',
            inputs: [
              { labelTr: 'Toplam satır', value: replay.totalLines },
              { labelTr: 'Geçerli çerçeve', value: replay.parsedCount },
              { labelTr: 'XOR sağlama hatası', value: replay.checksumErrors },
              { labelTr: 'AIS konum sayısı', value: replay.aisFixes.length },
            ],
            resultLabelTr: 'Kinematik risk özeti',
            resultValue: `${spoof.vessels.length} MMSI incelendi · ${spoof.alerts.length} uyarı`,
            basisTr: 'IEC 61162-1 v4.11, ITU-R M.1371-5 6-bit AIS ve ITU-R M.585 MMSI kuralları.',
          }}
        />
      </Section>

      {spoof.vessels.length > 0 ? (
        <Section title={t('screens.nmeaBridge.aisTitle')}>
          <DataTable<VesselSpoofReport>
            testId="nmea-ais-spoof-table"
            rows={spoof.vessels}
            rowKey={(v) => v.mmsi}
            rowProvenance={() => prov}
            rowEvidence={(v) => ({
              titleTr: `MMSI ${v.mmsi} kinematik doğrulama`,
              formulaTr: 'Risk skoru = min(100, Σ uyarı şiddet puanı); ≥ 50 Sahte İz, 15–49 Şüpheli',
              inputs: [
                { labelTr: 'MMSI sınıfı', value: classifyMmsi(v.mmsi).kind },
                { labelTr: 'Konum adedi', value: v.fixCount },
                { labelTr: 'Ayrık iz sayısı', value: v.trackCount },
              ],
              resultLabelTr: 'Karar',
              resultValue: `${v.verdictTr} (${v.riskScore}/100)`,
              basisTr: 'Deterministik fiziksel hız, ivme, Kåsa çemberi ve MMSI klonlama kuralları.',
            })}
            columns={[
              { key: 'mmsi', headerTr: 'MMSI', widthPct: 26, render: (v) => <strong>{v.mmsi}</strong> },
              { key: 'fixes', headerTr: 'Konum', numeric: true, widthPct: 18, render: (v) => String(v.fixCount) },
              { key: 'score', headerTr: 'Risk Skoru', numeric: true, widthPct: 22, render: (v) => `${v.riskScore} / 100` },
              { key: 'verdict', headerTr: 'Durum', widthPct: 34, render: (v) => v.verdictTr },
            ]}
          />
        </Section>
      ) : (
        <Note>
          {t('screens.nmeaBridge.emptyNote')}
        </Note>
      )}
    </ScreenRoot>
  );
};
