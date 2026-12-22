import React, { useEffect, useMemo, useState } from 'react';
import {
  compareWpiField,
  lookupWpiPort,
  type WpiPortRecord,
} from '../../domain/ports/wpiIndex';
import {
  formatDepth,
  formatDepthBandForUnit,
  loadUnitPrefs,
  resolvePortTimeZone,
  type CurrencyCode,
  type DepthUnit,
  type DistanceUnit,
  type SpeedUnit,
  type TempUnit,
  type UserUnitPrefs,
} from '../../domain/ports/portLocaleUnits';
import {
  REGIONAL_PREFS_CHANGE_EVENT,
  writeUserRegionalPrefs,
} from '../../domain/preferences/userRegionalPrefs';
import type { PortActivitySummary } from '../../domain/portwatch/portwatch';
import type { NavWarningItem } from '../../domain/navwarnings/parser';

interface PortActivityApiResp {
  ok: boolean;
  covered: boolean;
  estimate_label: string;
  source_url: string;
  activity: PortActivitySummary | null;
}

interface NavWarningsApiResp {
  ok: boolean;
  count: number;
  /** null when every source failed: unknown, not zero. */
  warnings: NavWarningItem[] | null;
}

const COPY = {
  tr: {
    localTime: 'Liman yerel saati',
    unitsTitle: 'Tercih edilen birimler',
    unitDistance: 'Mesafe birimi',
    unitSpeed: 'Hız birimi',
    unitDepth: 'Derinlik birimi',
    unitTemp: 'Sıcaklık birimi',
    unitCurrency: 'Para birimi',
    wpiTitle: 'Liman fiziksel bilgileri',
    wpiMaxVessel: 'Azami gemi sınıfı',
    wpiChannel: 'Kanal derinliği',
    wpiAnchorage: 'Demirleme derinliği',
    wpiCargoPier: 'Yük rıhtımı derinliği',
    wpiOilTerminal: 'Petrol terminali derinliği',
    wpiTide: 'Gelgit aralığı',
    wpiHarbor: 'Liman tipi / boyutu',
    wpiPilotage: 'Kılavuzluk',
    wpiTugs: 'Römorkör',
    wpiCompulsory: 'Zorunlu',
    wpiAvailable: 'Mevcut',
    wpiAdvised: 'Tavsiye edilir',
    wpiDisagreement: 'Kaynak farkı',
    activityTitle: 'Liman trafiği (30 gün)',
    activityAvg7d: '7g ort. çağrı/gün',
    activityAvg30d: '30g ort. çağrı/gün',
    activityTrend: 'Eğilim',
    activityNotCovered: 'Bu liman IMF PortWatch uydu AIS port listesinde yer almıyor.',
    warningsTitle: 'Yakındaki seyir uyarıları (250 NM)',
    warningsNone: 'Bu limanın 250 NM çevresinde koordinatlı aktif seyir uyarısı yok.',
    warningsUnknown: 'Seyir uyarıları şu an bilinmiyor.',
    warningsRawLink: 'Resmi metin',
    yes: 'Evet',
    no: 'Hayır',
  },
  en: {
    localTime: 'Port local time',
    unitsTitle: 'Preferred units',
    unitDistance: 'Distance unit',
    unitSpeed: 'Speed unit',
    unitDepth: 'Depth unit',
    unitTemp: 'Temperature unit',
    unitCurrency: 'Currency',
    wpiTitle: 'Port physical specifications',
    wpiMaxVessel: 'Max vessel size',
    wpiChannel: 'Channel depth',
    wpiAnchorage: 'Anchorage depth',
    wpiCargoPier: 'Cargo pier depth',
    wpiOilTerminal: 'Oil terminal depth',
    wpiTide: 'Tide range',
    wpiHarbor: 'Harbour type / size',
    wpiPilotage: 'Pilotage',
    wpiTugs: 'Tug assist',
    wpiCompulsory: 'Compulsory',
    wpiAvailable: 'Available',
    wpiAdvised: 'Advised',
    wpiDisagreement: 'Source difference',
    activityTitle: 'Port activity (30 days)',
    activityAvg7d: '7d avg calls/day',
    activityAvg30d: '30d avg calls/day',
    activityTrend: 'Trend',
    activityNotCovered: 'This port is not covered in the IMF PortWatch satellite AIS port list.',
    warningsTitle: 'Nearby navigational warnings (250 NM)',
    warningsNone: 'No active navigational warnings with coordinates within 250 NM of this port.',
    warningsUnknown: 'Navigational warnings are unknown right now.',
    warningsRawLink: 'Official text',
    yes: 'Yes',
    no: 'No',
  },
} as const;

const isJsdom = () => typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');

export const PortGlobalIntelSection: React.FC<{
  unlocode: string;
  portName: string | null;
  countryIso2: string;
  lat: number | null;
  lon: number | null;
  lang: 'tr' | 'en';
}> = ({ unlocode, portName, countryIso2, lat, lon, lang }) => {
  const c = COPY[lang];
  const [units, setUnits] = useState<UserUnitPrefs>(() => loadUnitPrefs());
  const [wpi, setWpi] = useState<{
    record: WpiPortRecord;
    editionDate: string;
    attribution: string;
    sourceUrl: string;
  } | null>(null);
  const [activity, setActivity] = useState<PortActivityApiResp | null>(null);
  const [warnings, setWarnings] = useState<NavWarningItem[] | null>(null);

  const updateUnits = (patch: Partial<UserUnitPrefs>) => {
    setUnits((prev) => {
      const next = { ...prev, ...patch };
      writeUserRegionalPrefs(next);
      return next;
    });
  };

  useEffect(() => {
    const onRegionalChange = () => setUnits(loadUnitPrefs());
    window.addEventListener(REGIONAL_PREFS_CHANGE_EVENT, onRegionalChange);
    return () => window.removeEventListener(REGIONAL_PREFS_CHANGE_EVENT, onRegionalChange);
  }, []);

  const tzInfo = useMemo(
    () => resolvePortTimeZone(lat, lon, new Date(), lang === 'tr' ? 'tr-TR' : 'en-GB'),
    [lat, lon, lang]
  );

  useEffect(() => {
    if (isJsdom() || !unlocode) return;
    let alive = true;
    void lookupWpiPort(unlocode).then((res) => {
      if (alive) setWpi(res);
    });
    void fetch(`/api/v1/ports/activity?unlocode=${encodeURIComponent(unlocode)}`, {
      headers: { Accept: 'application/json' },
    })
      .then((r) => (r.ok ? (r.json() as Promise<PortActivityApiResp>) : null))
      .then((d) => {
        if (alive && d) setActivity(d);
      })
      .catch(() => {
        if (alive) setActivity(null);
      });

    // The previous port's warnings must not stand under the new port's name while this loads.
    setWarnings(null);
    if (typeof lat === 'number' && typeof lon === 'number') {
      void fetch(`/api/v1/navwarnings?lat=${lat}&lon=${lon}&radiusNm=250&limit=10`, {
        headers: { Accept: 'application/json' },
      })
        .then((r) => (r.ok ? (r.json() as Promise<NavWarningsApiResp>) : null))
        .then((d) => {
          if (alive) setWarnings(d?.warnings ?? null);
        })
        .catch(() => {
          if (alive) setWarnings(null);
        });
    }

    return () => {
      alive = false;
    };
  }, [unlocode, lat, lon]);

  const nameComparison = useMemo(() => {
    if (!wpi) return null;
    return compareWpiField(wpi.record.wpiName, wpi.editionDate, 'UN/LOCODE (UNECE)', portName);
  }, [wpi, portName]);

  const countryComparison = useMemo(() => {
    if (!wpi) return null;
    return compareWpiField(wpi.record.country, wpi.editionDate, 'UN/LOCODE (UNECE)', countryIso2);
  }, [wpi, countryIso2]);

  const pilotageLabel = (r: WpiPortRecord): string => {
    if (r.pilotageCompulsory) return c.wpiCompulsory;
    if (r.pilotageAdvised) return c.wpiAdvised;
    if (r.pilotageAvailable) return c.wpiAvailable;
    return '—';
  };

  return (
    <div data-testid="port-global-intel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Local Time Zone + Preferred Units */}
      <section
        data-testid="port-local-time-units"
        style={{
          border: '1px solid #1E3447',
          padding: '8px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        {tzInfo && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, gap: 8 }}>
            <span style={{ color: '#8CA2B3' }}>{c.localTime}</span>
            <span style={{ color: '#E9F0F5', fontVariantNumeric: 'tabular-nums' }}>
              {`${tzInfo.localTimeFormatted} · ${tzInfo.iana} (${tzInfo.utcOffsetLabel})`}
            </span>
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span style={{ color: '#8CA2B3' }}>{`${c.unitsTitle}:`}</span>
          <select
            aria-label={c.unitDistance}
            value={units.distance}
            onChange={(e) => updateUnits({ distance: e.target.value as DistanceUnit })}
            style={{ background: '#0B1620', color: '#E9F0F5', border: '1px solid #2A4358', padding: '2px 5px', fontSize: 12 }}
          >
            {(['nm', 'km'] as const).map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
          <select
            aria-label={c.unitSpeed}
            value={units.speed}
            onChange={(e) => updateUnits({ speed: e.target.value as SpeedUnit })}
            style={{ background: '#0B1620', color: '#E9F0F5', border: '1px solid #2A4358', padding: '2px 5px', fontSize: 12 }}
          >
            {([['kn', 'kn'], ['ms', 'm/s'], ['kmh', 'km/h']] as const).map(([v, label]) => (
              <option key={v} value={v}>{label}</option>
            ))}
          </select>
          <select
            aria-label={c.unitDepth}
            value={units.depth}
            onChange={(e) => updateUnits({ depth: e.target.value as DepthUnit })}
            style={{ background: '#0B1620', color: '#E9F0F5', border: '1px solid #2A4358', padding: '2px 5px', fontSize: 12 }}
          >
            {(['m', 'ft'] as const).map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
          <select
            aria-label={c.unitTemp}
            value={units.temp}
            onChange={(e) => updateUnits({ temp: e.target.value as TempUnit })}
            style={{ background: '#0B1620', color: '#E9F0F5', border: '1px solid #2A4358', padding: '2px 5px', fontSize: 12 }}
          >
            {([['C', '°C'], ['F', '°F']] as const).map(([v, label]) => (
              <option key={v} value={v}>{label}</option>
            ))}
          </select>
          <select
            aria-label={c.unitCurrency}
            value={units.currency}
            onChange={(e) => updateUnits({ currency: e.target.value as CurrencyCode })}
            style={{ background: '#0B1620', color: '#E9F0F5', border: '1px solid #2A4358', padding: '2px 5px', fontSize: 12 }}
          >
            {(['USD', 'EUR', 'GBP', 'TRY'] as const).map((cur) => (
              <option key={cur} value={cur}>{cur}</option>
            ))}
          </select>
        </div>
      </section>

      {/* World Port Index (NGA Pub 150) */}
      {wpi && (
        <section
          data-testid="port-wpi-specs"
          style={{
            border: '1px solid #1E3447',
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            fontSize: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <h4 style={{ margin: 0, fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>{c.wpiTitle}</h4>
            <a href={wpi.sourceUrl} target="_blank" rel="noreferrer" style={{ color: '#9CD8F0', fontSize: 12 }}>
              {wpi.attribution}
            </a>
          </div>
          {nameComparison?.disagrees && (
            <div style={{ color: '#F5D58A' }}>
              {`${c.wpiDisagreement}: ${nameComparison.wpiLabel} "${nameComparison.wpiValue}" · ${nameComparison.otherSource} "${nameComparison.otherValue}"`}
            </div>
          )}
          {countryComparison?.disagrees && (
            <div style={{ color: '#F5D58A' }}>
              {`${c.wpiDisagreement}: ${countryComparison.wpiLabel} "${countryComparison.wpiValue}" · ${countryComparison.otherSource} "${countryComparison.otherValue}"`}
            </div>
          )}
          {wpi.record.harborType && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#8CA2B3' }}>{c.wpiHarbor}</span>
              <span style={{ color: '#E9F0F5' }}>
                {`${wpi.record.harborType}${wpi.record.harborSize ? ` · ${wpi.record.harborSize}` : ''}`}
              </span>
            </div>
          )}
          {wpi.record.maxVesselSize && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#8CA2B3' }}>{c.wpiMaxVessel}</span>
              <span style={{ color: '#E9F0F5' }}>{wpi.record.maxVesselSize}</span>
            </div>
          )}
          {wpi.record.channelDepth && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#8CA2B3' }}>{c.wpiChannel}</span>
              <span style={{ color: '#E9F0F5' }}>
                {`${formatDepthBandForUnit(wpi.record.channelDepth.rangeM, units.depth)} (${wpi.record.channelDepth.code})`}
              </span>
            </div>
          )}
          {wpi.record.anchorageDepth && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#8CA2B3' }}>{c.wpiAnchorage}</span>
              <span style={{ color: '#E9F0F5' }}>
                {`${formatDepthBandForUnit(wpi.record.anchorageDepth.rangeM, units.depth)} (${wpi.record.anchorageDepth.code})`}
              </span>
            </div>
          )}
          {wpi.record.cargoPierDepth && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#8CA2B3' }}>{c.wpiCargoPier}</span>
              <span style={{ color: '#E9F0F5' }}>
                {`${formatDepthBandForUnit(wpi.record.cargoPierDepth.rangeM, units.depth)} (${wpi.record.cargoPierDepth.code})`}
              </span>
            </div>
          )}
          {wpi.record.oilTerminalDepth && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#8CA2B3' }}>{c.wpiOilTerminal}</span>
              <span style={{ color: '#E9F0F5' }}>
                {`${formatDepthBandForUnit(wpi.record.oilTerminalDepth.rangeM, units.depth)} (${wpi.record.oilTerminalDepth.code})`}
              </span>
            </div>
          )}
          {typeof wpi.record.tideRangeM === 'number' && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#8CA2B3' }}>{c.wpiTide}</span>
              <span style={{ color: '#E9F0F5' }}>{formatDepth(wpi.record.tideRangeM, units.depth)}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#8CA2B3' }}>{c.wpiPilotage}</span>
            <span style={{ color: '#E9F0F5' }}>{pilotageLabel(wpi.record)}</span>
          </div>
          {wpi.record.tugAssist !== null && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#8CA2B3' }}>{c.wpiTugs}</span>
              <span style={{ color: '#E9F0F5' }}>{wpi.record.tugAssist ? c.yes : c.no}</span>
            </div>
          )}
        </section>
      )}

      {/* Port Activity (IMF PortWatch) */}
      {activity && (
        <section
          data-testid="port-activity-section"
          style={{
            border: '1px solid #1E3447',
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            fontSize: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <h4 style={{ margin: 0, fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>{c.activityTitle}</h4>
            <a href={activity.source_url} target="_blank" rel="noreferrer" style={{ color: '#9CD8F0', fontSize: 12 }}>
              {activity.estimate_label}
            </a>
          </div>
          {activity.covered && activity.activity ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#8CA2B3' }}>{c.activityAvg7d}</span>
                <span style={{ color: '#E9F0F5', fontVariantNumeric: 'tabular-nums' }}>
                  {activity.activity.avg7d === null ? '—' : activity.activity.avg7d.toFixed(1)}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#8CA2B3' }}>{c.activityAvg30d}</span>
                <span style={{ color: '#E9F0F5', fontVariantNumeric: 'tabular-nums' }}>
                  {activity.activity.avg30d === null ? '—' : activity.activity.avg30d.toFixed(1)}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#8CA2B3' }}>{c.activityTrend}</span>
                <span style={{ color: '#E9F0F5', fontVariantNumeric: 'tabular-nums' }}>
                  {activity.activity.trendPct === null
                    ? '—'
                    : `${activity.activity.trendPct > 0 ? '+' : ''}${activity.activity.trendPct.toFixed(1)}% (${activity.activity.latestDate ?? '—'})`}
                </span>
              </div>
            </>
          ) : (
            <span style={{ color: '#8CA2B3' }}>{c.activityNotCovered}</span>
          )}
        </section>
      )}

      {/* Active Navigational Warnings near port */}
      <section
        data-testid="port-navwarnings-section"
        style={{
          border: '1px solid #1E3447',
          padding: '8px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
          fontSize: 12,
        }}
      >
        <h4 style={{ margin: 0, fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>
          {`${c.warningsTitle}${warnings && warnings.length > 0 ? ` · ${warnings.length}` : ''}`}
        </h4>
        {warnings === null ? (
          <span style={{ color: '#8CA2B3' }}>{c.warningsUnknown}</span>
        ) : warnings.length === 0 ? (
          <span style={{ color: '#8CA2B3' }}>{c.warningsNone}</span>
        ) : (
          warnings.map((w) => (
            <article
              key={w.id}
              style={{ borderLeft: '2px solid #F59E0B', paddingLeft: 8, display: 'flex', flexDirection: 'column', gap: 2 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <strong style={{ color: '#FDE68A' }}>{`${w.navarea} ${w.number}`}</strong>
                <span style={{ color: '#8CA2B3' }}>{w.issuedUtc ? w.issuedUtc.slice(0, 10) : '—'}</span>
              </div>
              <span style={{ color: '#CBD5E1' }}>{w.title}</span>
              <a href={w.rawTextUrl} target="_blank" rel="noreferrer" style={{ color: '#9CD8F0' }}>
                {`${w.issuer} · ${c.warningsRawLink}`}
              </a>
            </article>
          ))
        )}
      </section>
    </div>
  );
};
