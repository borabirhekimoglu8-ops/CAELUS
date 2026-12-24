import React, { useMemo, useState } from 'react';
import { useFinding } from '../finding';
import { OPERATION_FINDINGS } from './findings';
import { pickLocaleText, useI18n } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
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
import { fmtLocaleNum, localizeSpoofVerdict } from '../screenLocale';

export const NmeaBridgeScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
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

  const prov = modelProvenance(
    pickLocaleText(
      {
        tr: 'IEC 61162 Köprüüstü Cümle Çözücü ve AIS Kinematik Denetçi',
        en: 'IEC 61162 Bridge Sentence Parser & AIS Kinematic Auditor',
      },
      locale
    ),
    now,
    90
  );

  const say = OPERATION_FINDINGS[locale].nmea;
  useFinding(
    replay.totalLines === 0 || !nmeaText.trim()
      ? { title: say.empty, lead: say.emptyLead }
      : { title: spoof.alerts.length > 0 ? say.odd(spoof.alerts.length) : replay.parsedCount > 0 && replay.checksumErrors === 0 ? say.fine : say.empty, lead: say.lines(replay.parsedCount, replay.totalLines, replay.checksumErrors) }
  );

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
        subtitle={pickLocaleText(
          {
            tr: 'IEC 61162-1 / -3 / -450 cümle doğrulaması (GGA, RMC, VHW, MWV, DBT, AIVDM, PGN) ve Kåsa kinematik AIS analizi',
            en: 'IEC 61162-1 / -3 / -450 sentence validation (GGA, RMC, VHW, MWV, DBT, AIVDM, PGN) & Kåsa kinematic AIS analysis',
          },
          locale
        )}
        right={
          <Pill tone={spoof.alerts.length > 0 || replay.checksumErrors > 0 ? 'warn' : 'ok'}>
            {spoof.alerts.length > 0
              ? pickLocaleText(
                  {
                    tr: `${spoof.alerts.length} kinematik uyarı`,
                    en: `${spoof.alerts.length} kinematic alert(s)`,
                  },
                  locale
                )
              : replay.parsedCount > 0
                ? pickLocaleText({ tr: 'Akış Doğrulandı', en: 'Stream Verified' }, locale)
                : pickLocaleText({ tr: 'Kayıt Bekleniyor', en: 'Awaiting Log' }, locale)}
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
              labelTr: pickLocaleText(
                { tr: 'Çözümlenen geçerli cümle', en: 'Valid sentences parsed' },
                locale
              ),
              value: `${replay.parsedCount} / ${replay.totalLines}`,
              sub: pickLocaleText(
                {
                  tr: `Sağlama hatası: ${replay.checksumErrors} · Biçim hatası: ${replay.malformedErrors}`,
                  en: `Checksum errors: ${replay.checksumErrors} · Malformed: ${replay.malformedErrors}`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText(
                { tr: 'Kendi gemimiz SOG / Derinlik', en: 'Own-ship SOG / Depth' },
                locale
              ),
              value:
                replay.ownShip.sogKnots !== null
                  ? `${fmtLocaleNum(replay.ownShip.sogKnots, 1, locale)} kn`
                  : pickLocaleText({ tr: 'Veri yok', en: 'No data' }, locale),
              sub:
                replay.ownShip.depthBelowTransducerM !== null
                  ? pickLocaleText(
                      {
                        tr: `Derinlik: ${fmtLocaleNum(replay.ownShip.depthBelowTransducerM, 1, 'tr')} m`,
                        en: `Depth: ${fmtLocaleNum(replay.ownShip.depthBelowTransducerM, 1, 'en')} m`,
                      },
                      locale
                    )
                  : pickLocaleText({ tr: 'Derinlik cümlesi yok', en: 'No depth sentence' }, locale),
            },
            {
              labelTr: pickLocaleText(
                { tr: 'AIS hedef ve konum sayısı', en: 'AIS targets & fixes' },
                locale
              ),
              value: pickLocaleText(
                {
                  tr: `${Object.keys(replay.aisTargets).length} hedef`,
                  en: `${Object.keys(replay.aisTargets).length} targets`,
                },
                locale
              ),
              sub: pickLocaleText(
                {
                  tr: `${replay.aisFixes.length} AIS konum raporu`,
                  en: `${replay.aisFixes.length} AIS position fixes`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText(
                { tr: 'AIS sahte iz (spoofing) uyarısı', en: 'AIS spoofing alerts' },
                locale
              ),
              value: String(spoof.alerts.length),
              sub:
                spoof.alerts.length > 0
                  ? pickLocaleText(
                      { tr: 'Kinematik anomali tespit edildi', en: 'Kinematic anomaly detected' },
                      locale
                    )
                  : pickLocaleText({ tr: 'Anomali yok', en: 'No anomalies' }, locale),
            },
          ]}
        />
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: pickLocaleText(
              {
                tr: 'IEC 61162 XOR sağlama toplamı ve kinematik AIS sahte iz denetimi',
                en: 'IEC 61162 XOR checksum & kinematic AIS spoofing audit',
              },
              locale
            ),
            formulaTr: pickLocaleText(
              {
                tr: 'XOR(gövde) == *HH; ima edilen hız = Haversine(Δkonum) / Δt ≤ 60 kn ve Kåsa çember artığı kontrolü',
                en: 'XOR(payload) == *HH; implied speed = Haversine(Δpos) / Δt ≤ 60 kn & Kåsa circle residual check',
              },
              locale
            ),
            inputs: [
              { labelTr: pickLocaleText({ tr: 'Toplam satır', en: 'Total lines' }, locale), value: replay.totalLines },
              { labelTr: pickLocaleText({ tr: 'Geçerli çerçeve', en: 'Valid frames' }, locale), value: replay.parsedCount },
              {
                labelTr: pickLocaleText({ tr: 'XOR sağlama hatası', en: 'XOR checksum errors' }, locale),
                value: replay.checksumErrors,
              },
              {
                labelTr: pickLocaleText({ tr: 'AIS konum sayısı', en: 'AIS position fixes' }, locale),
                value: replay.aisFixes.length,
              },
            ],
            resultLabelTr: pickLocaleText(
              { tr: 'Kinematik risk özeti', en: 'Kinematic risk summary' },
              locale
            ),
            resultValue: pickLocaleText(
              {
                tr: `${spoof.vessels.length} MMSI incelendi · ${spoof.alerts.length} uyarı`,
                en: `${spoof.vessels.length} MMSI audited · ${spoof.alerts.length} alert(s)`,
              },
              locale
            ),
            basisTr: pickLocaleText(
              {
                tr: 'IEC 61162-1 v4.11, ITU-R M.1371-5 6-bit AIS ve ITU-R M.585 MMSI kuralları.',
                en: 'IEC 61162-1 v4.11, ITU-R M.1371-5 6-bit AIS, and ITU-R M.585 MMSI standards.',
              },
              locale
            ),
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
              titleTr: pickLocaleText(
                {
                  tr: `MMSI ${v.mmsi} kinematik doğrulama`,
                  en: `MMSI ${v.mmsi} kinematic audit`,
                },
                locale
              ),
              formulaTr: pickLocaleText(
                {
                  tr: 'Risk skoru = min(100, Σ uyarı şiddet puanı); ≥ 50 Sahte İz, 15–49 Şüpheli',
                  en: 'Risk score = min(100, Σ alert weights); ≥ 50 Spoofed, 15–49 Suspicious',
                },
                locale
              ),
              inputs: [
                {
                  labelTr: pickLocaleText({ tr: 'MMSI sınıfı', en: 'MMSI class' }, locale),
                  value: classifyMmsi(v.mmsi).kind,
                },
                {
                  labelTr: pickLocaleText({ tr: 'Konum adedi', en: 'Fixes' }, locale),
                  value: v.fixCount,
                },
                {
                  labelTr: pickLocaleText({ tr: 'Ayrık iz sayısı', en: 'Distinct tracks' }, locale),
                  value: v.trackCount,
                },
              ],
              resultLabelTr: pickLocaleText({ tr: 'Karar', en: 'Verdict' }, locale),
              resultValue: `${localizeSpoofVerdict(v.verdictTr, locale)} (${v.riskScore}/100)`,
              basisTr: pickLocaleText(
                {
                  tr: 'Deterministik fiziksel hız, ivme, Kåsa çemberi ve MMSI klonlama kuralları.',
                  en: 'Deterministic physical speed, acceleration, Kåsa circle, and MMSI cloning rules.',
                },
                locale
              ),
            })}
            columns={[
              { key: 'mmsi', headerTr: 'MMSI', widthPct: 26, render: (v) => <strong>{v.mmsi}</strong> },
              {
                key: 'fixes',
                headerTr: pickLocaleText({ tr: 'Konum', en: 'Fixes' }, locale),
                numeric: true,
                widthPct: 18,
                render: (v) => String(v.fixCount),
              },
              {
                key: 'score',
                headerTr: pickLocaleText({ tr: 'Risk Skoru', en: 'Risk Score' }, locale),
                numeric: true,
                widthPct: 22,
                render: (v) => `${v.riskScore} / 100`,
              },
              {
                key: 'verdict',
                headerTr: pickLocaleText({ tr: 'Durum', en: 'Status' }, locale),
                widthPct: 34,
                render: (v) => localizeSpoofVerdict(v.verdictTr, locale),
              },
            ]}
          />
        </Section>
      ) : (
        <Note>{t('screens.nmeaBridge.emptyNote')}</Note>
      )}
    </ScreenRoot>
  );
};
