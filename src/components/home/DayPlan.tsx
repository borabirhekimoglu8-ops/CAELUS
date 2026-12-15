import React from 'react';
import type { Voyage, VoyageStatus } from '../../voyage/voyageStore';
import { nextVoyageStatus } from '../../voyage/voyageStore';
import { DAY_PLAN_THRESHOLDS, lastDecisionToday, openVoyagesForToday, weatherFlags, type WeatherFlag } from '../../voyage/dayPlan';
import { voyagesCopy } from './Voyages';
import { formatStampTime } from './SourceStamp';

/**
 * Gün planı bandı: bugün açık seferler, her birinin sıradaki adımı ve o anki hava uyarıları tek yerde.
 * Kullanıcı yalnız onaylar (sonraki adım) ya da seferi açıp düzeltir. Veri yoksa açıkça söylenir.
 */
export interface DayPlanWeatherView {
  windKnots: number;
  waveMeters: number;
  visibilityNm: number;
  asOf: string;
  fresh: boolean;
  source: string;
}

interface DayPlanCopy {
  title: string;
  lead: string;
  weatherTitle: string;
  noWeather: string;
  calm: string;
  flag: Record<WeatherFlag, string>;
  thresholds: string;
  live: string;
  cached: string;
  voyagesTitle: string;
  noVoyages: string;
  open: string;
  advance: (label: string) => string;
  today: (text: string) => string;
}

const TR: DayPlanCopy = {
  title: 'Bugün',
  lead: 'Açık seferlerin, sıradaki adımları ve şu anki hava. Onayla ya da seferi açıp düzelt.',
  weatherTitle: 'Hava',
  noWeather: 'Hava verisi yok. Karar vermeden önce Veri durumu sayfasına bak.',
  calm: 'Eşiklerin altında',
  flag: { wind: 'Rüzgâr eşiğin üstünde', wave: 'Dalga eşiğin üstünde', visibility: 'Görüş eşiğin altında' },
  thresholds: `Eşikler: rüzgâr ${DAY_PLAN_THRESHOLDS.windKnots} kn, dalga ${DAY_PLAN_THRESHOLDS.waveMeters} m, görüş ${DAY_PLAN_THRESHOLDS.minVisibilityNm} NM. Uyarıdır, resmi sefer yasağı değildir.`,
  live: 'Canlı',
  cached: 'Son kayıt',
  voyagesTitle: 'Seferler',
  noVoyages: 'Açık sefer yok. Rotayı seçip Seferi kaydet ile başla.',
  open: 'Aç',
  advance: (l) => `${l} olarak işaretle`,
  today: (t) => `Bugünkü karar: ${t}`,
};

const EN: DayPlanCopy = {
  title: 'Today',
  lead: 'Your open voyages, their next steps and the weather right now. Approve, or open a voyage to adjust it.',
  weatherTitle: 'Weather',
  noWeather: 'No weather data. Check Data status before deciding.',
  calm: 'Below thresholds',
  flag: { wind: 'Wind above threshold', wave: 'Wave above threshold', visibility: 'Visibility below threshold' },
  thresholds: `Thresholds: wind ${DAY_PLAN_THRESHOLDS.windKnots} kn, wave ${DAY_PLAN_THRESHOLDS.waveMeters} m, visibility ${DAY_PLAN_THRESHOLDS.minVisibilityNm} NM. A warning, not an official sailing ban.`,
  live: 'Live',
  cached: 'Last record',
  voyagesTitle: 'Voyages',
  noVoyages: 'No open voyages. Pick a route and use Save voyage to start.',
  open: 'Open',
  advance: (l) => `Mark as ${l}`,
  today: (t) => `Today's decision: ${t}`,
};

const EL: DayPlanCopy = {
  title: 'Σήμερα',
  lead: 'Τα ανοιχτά σας ταξίδια, τα επόμενα βήματά τους και ο καιρός τώρα. Εγκρίνετε ή ανοίξτε ένα ταξίδι για να το προσαρμόσετε.',
  weatherTitle: 'Καιρός',
  noWeather: 'Δεν υπάρχουν δεδομένα καιρού. Ελέγξτε την Κατάσταση δεδομένων πριν αποφασίσετε.',
  calm: 'Κάτω από τα όρια',
  flag: { wind: 'Άνεμος πάνω από το όριο', wave: 'Κύμα πάνω από το όριο', visibility: 'Ορατότητα κάτω από το όριο' },
  thresholds: `Όρια: άνεμος ${DAY_PLAN_THRESHOLDS.windKnots} kn, κύμα ${DAY_PLAN_THRESHOLDS.waveMeters} m, ορατότητα ${DAY_PLAN_THRESHOLDS.minVisibilityNm} NM. Προειδοποίηση, όχι επίσημη απαγόρευση απόπλου.`,
  live: 'Ζωντανά',
  cached: 'Τελευταία καταγραφή',
  voyagesTitle: 'Ταξίδια',
  noVoyages: 'Δεν υπάρχουν ανοιχτά ταξίδια. Επιλέξτε διαδρομή και πατήστε Αποθήκευση ταξιδιού.',
  open: 'Άνοιγμα',
  advance: (l) => `Σήμανση ως ${l}`,
  today: (t) => `Σημερινή απόφαση: ${t}`,
};

const FR: DayPlanCopy = {
  title: 'Aujourd’hui',
  lead: 'Vos voyages ouverts, leurs prochaines étapes et la météo du moment. Validez, ou ouvrez un voyage pour l’ajuster.',
  weatherTitle: 'Météo',
  noWeather: 'Pas de données météo. Consultez l’état des données avant de décider.',
  calm: 'Sous les seuils',
  flag: { wind: 'Vent au-dessus du seuil', wave: 'Vagues au-dessus du seuil', visibility: 'Visibilité sous le seuil' },
  thresholds: `Seuils : vent ${DAY_PLAN_THRESHOLDS.windKnots} kn, vagues ${DAY_PLAN_THRESHOLDS.waveMeters} m, visibilité ${DAY_PLAN_THRESHOLDS.minVisibilityNm} NM. Un avertissement, pas une interdiction officielle d’appareiller.`,
  live: 'En direct',
  cached: 'Dernier relevé',
  voyagesTitle: 'Voyages',
  noVoyages: 'Aucun voyage ouvert. Choisissez une route puis Enregistrer le voyage.',
  open: 'Ouvrir',
  advance: (l) => `Marquer comme ${l}`,
  today: (t) => `Décision du jour : ${t}`,
};

export function dayPlanCopy(locale: string): DayPlanCopy {
  if (locale === 'tr') return TR;
  if (locale === 'el') return EL;
  if (locale === 'fr') return FR;
  return EN;
}

const DATE_LOCALE: Record<string, string> = { tr: 'tr-TR', el: 'el-GR', fr: 'fr-FR' };

const label: React.CSSProperties = { fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#E5CE9F' };

export const DayPlanBand: React.FC<{
  locale: string;
  voyages: Voyage[];
  weather: DayPlanWeatherView | null;
  portName: (code: string) => string;
  onOpen: (id: string) => void;
  onAdvance: (id: string, next: VoyageStatus) => void;
  now?: Date;
  /** Task 11 PR 4: designed empty states hide panels that have no real data yet. */
  hideWhenEmpty?: boolean;
}> = ({ locale, voyages, weather, portName, onOpen, onAdvance, now, hideWhenEmpty = false }) => {
  const copy = dayPlanCopy(locale);
  const vCopy = voyagesCopy(locale);
  const today = now ?? new Date();
  const items = openVoyagesForToday(voyages);
  const flags = weatherFlags(weather);
  const dateLabel = today.toLocaleDateString(DATE_LOCALE[locale] ?? 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  if (hideWhenEmpty && !weather && items.length === 0) {
    return null;
  }

  const showWeatherCard = !hideWhenEmpty || Boolean(weather);
  const showVoyagesCard = !hideWhenEmpty || items.length > 0;

  return (
    <section data-testid="home-day-plan" style={{ background: '#000000', borderTop: '1px solid #222222', color: '#FFFFFF' }}>
      <div style={{ maxWidth: '1240px', margin: '0 auto', padding: '20px 28px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '6px 14px' }}>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>{copy.title}</h2>
          <span data-testid="home-day-plan-date" style={{ fontSize: '14px', color: '#B4BCC6' }}>{dateLabel}</span>
        </div>
        <p style={{ margin: '6px 0 0', fontSize: '14px', color: '#B4BCC6' }}>{copy.lead}</p>

        <div style={{ marginTop: '14px', display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
          {showWeatherCard && (
          <div data-testid="home-day-plan-weather" style={{ background: '#0A0D12', border: '1px solid #222222', padding: '14px' }}>
            <div style={label}>{copy.weatherTitle}</div>
            {weather ? (
              <>
                <div className="caelus-telemetry-num" style={{ marginTop: '8px', fontSize: '15px', color: '#FFFFFF' }}>
                  {`${weather.windKnots.toFixed(1)} kn · ${weather.waveMeters.toFixed(1)} m · ${weather.visibilityNm.toFixed(1)} NM`}
                </div>
                <div data-testid="home-day-plan-flags" style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {flags.length === 0 ? (
                    <span style={{ fontSize: '12px', color: '#7FD1A8', border: '1px solid #7FD1A8', padding: '1px 6px', fontWeight: 700 }}>{copy.calm}</span>
                  ) : (
                    flags.map((f) => (
                      <span key={f} data-testid={`home-day-plan-flag-${f}`} style={{ fontSize: '12px', color: '#FBBF24', border: '1px solid #F59E0B', padding: '1px 6px', fontWeight: 700 }}>
                        {copy.flag[f]}
                      </span>
                    ))
                  )}
                </div>
                <div style={{ marginTop: '8px', fontSize: '12px', color: '#8A94A3' }}>
                  {`${weather.fresh ? copy.live : copy.cached} · ${weather.source}, ${formatStampTime(weather.asOf, locale)}`}
                </div>
                <div style={{ marginTop: '4px', fontSize: '12px', color: '#8A94A3' }}>{copy.thresholds}</div>
              </>
            ) : (
              <div data-testid="home-day-plan-no-weather" style={{ marginTop: '8px', fontSize: '14px', color: '#D8DDE4' }}>{copy.noWeather}</div>
            )}
          </div>
          )}

          {showVoyagesCard && (
          <div data-testid="home-day-plan-voyages" style={{ background: '#0A0D12', border: '1px solid #222222', padding: '14px' }}>
            <div style={label}>{copy.voyagesTitle}</div>
            {items.length === 0 ? (
              <div data-testid="home-day-plan-empty" style={{ marginTop: '8px', fontSize: '14px', color: '#D8DDE4' }}>{copy.noVoyages}</div>
            ) : (
              <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'grid', gap: '10px' }}>
                {items.map((v) => {
                  const next = nextVoyageStatus(v.status);
                  const decision = lastDecisionToday(v, today);
                  return (
                    <li key={v.id} data-testid={`home-day-plan-item-${v.id}`} style={{ display: 'grid', gap: '6px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px', fontSize: '14px' }}>
                        <span style={{ fontWeight: 600 }}>{`${portName(v.originCode)} → ${portName(v.destCode)}`}</span>
                        <span style={{ fontSize: '12px', color: '#8A94A3' }}>{vCopy.status[v.status]}</span>
                      </div>
                      {decision ? <div style={{ fontSize: '12px', color: '#B4BCC6' }}>{copy.today(decision)}</div> : null}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        {next ? (
                          <button
                            type="button"
                            data-testid={`home-day-plan-advance-${v.id}`}
                            className="caelus-btn-ghost"
                            onClick={() => onAdvance(v.id, next)}
                            style={{ height: '36px', padding: '0 12px', fontSize: '13px' }}
                          >
                            {copy.advance(vCopy.status[next])}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          data-testid={`home-day-plan-open-${v.id}`}
                          className="caelus-btn-ghost"
                          onClick={() => onOpen(v.id)}
                          style={{ height: '36px', padding: '0 12px', fontSize: '13px' }}
                        >
                          {copy.open}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          )}
        </div>
      </div>
    </section>
  );
};
