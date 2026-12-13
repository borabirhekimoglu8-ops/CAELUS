import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { nextVoyageStatus, type Voyage, type VoyageStatus } from '../../voyage/voyageStore';
import { voyagesCopy } from './Voyages';
import type { DataSourceRow } from './DataStatus';

/**
 * Saha modu: telefonda, iskelede tek elle kullanılan sade ekran.
 * Yalnız dört şey: açık sefer, sonraki adım, kısa not ve hava. Büyük dokunma alanları,
 * yüksek kontrast, yatay kaydırma yok. Gösterilen her değer ana ekranın zaten okuduğu
 * gerçek veriden gelir; bağlı olmayan kaynak boş kalır.
 */
export interface FieldWeather {
  windKnots: number;
  waveMeters: number;
  visibilityNm: number;
  asOf: string;
  fresh: boolean;
  source: string;
}

interface FieldCopy {
  open: string;
  title: string;
  lead: string;
  noVoyage: string;
  voyageLabel: string;
  pick: string;
  noteLabel: string;
  notePlaceholder: string;
  noteAdd: string;
  noteSaved: string;
  done: string;
  weatherTitle: string;
  wind: string;
  wave: string;
  visibility: string;
  weatherLive: string;
  weatherCached: (when: string) => string;
  weatherOff: string;
  sources: (live: number, total: number) => string;
  close: string;
}

const TR: FieldCopy = {
  open: 'Saha modu',
  title: 'Saha modu',
  lead: 'İskelede tek elle kullanmak için sade görünüm.',
  noVoyage: 'Açık sefer yok. Ana ekranda bir rota seçip seferi kaydedebilirsin.',
  voyageLabel: 'Açık sefer',
  pick: 'Sefer seç',
  noteLabel: 'Kısa not',
  notePlaceholder: 'Örnek: Yolcu girişi 10 dakika gecikti',
  noteAdd: 'Notu ekle',
  noteSaved: 'Not sefere eklendi',
  done: 'Bu sefer raporlandı.',
  weatherTitle: 'Hava',
  wind: 'Rüzgâr',
  wave: 'Dalga',
  visibility: 'Görüş',
  weatherLive: 'Canlı',
  weatherCached: (w) => `Son kayıt ${w}`,
  weatherOff: 'Hava kaynağı bağlı değil.',
  sources: (l, t) => `${t} kaynaktan ${l} canlı`,
  close: 'Kapat',
};

const EN: FieldCopy = {
  open: 'Field mode',
  title: 'Field mode',
  lead: 'A plain view for one-handed use on the quay.',
  noVoyage: 'No open voyage. Pick a route on the home screen and save the voyage.',
  voyageLabel: 'Open voyage',
  pick: 'Pick voyage',
  noteLabel: 'Short note',
  notePlaceholder: 'Example: Boarding started 10 minutes late',
  noteAdd: 'Add note',
  noteSaved: 'Note added to the voyage',
  done: 'This voyage is reported.',
  weatherTitle: 'Weather',
  wind: 'Wind',
  wave: 'Wave',
  visibility: 'Visibility',
  weatherLive: 'Live',
  weatherCached: (w) => `Last record ${w}`,
  weatherOff: 'No weather source connected.',
  sources: (l, t) => `${l} of ${t} sources live`,
  close: 'Close',
};

export function fieldModeCopy(locale: string): FieldCopy {
  return locale === 'tr' ? TR : EN;
}

const BIG_BTN: React.CSSProperties = {
  minHeight: '56px',
  width: '100%',
  fontSize: '17px',
  fontWeight: 600,
  padding: '0 16px',
};

export const FieldModeScreen: React.FC<{
  locale: string;
  voyages: Voyage[];
  initialVoyageId?: string;
  portName: (code: string) => string;
  weather: FieldWeather | null;
  sources: DataSourceRow[];
  onAdvance: (id: string, next: VoyageStatus) => void;
  onAddDecision: (id: string, text: string) => void;
  onClose: () => void;
}> = ({ locale, voyages, initialVoyageId, portName, weather, sources, onAdvance, onAddDecision, onClose }) => {
  const copy = fieldModeCopy(locale);
  const vCopy = voyagesCopy(locale);
  const closeRef = useRef<HTMLButtonElement>(null);
  const open = voyages.filter((v) => v.status !== 'report');
  const [selectedId, setSelectedId] = useState<string | undefined>(initialVoyageId ?? open[0]?.id);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const voyage = voyages.find((v) => v.id === selectedId);
  const next = voyage ? nextVoyageStatus(voyage.status) : null;
  const liveCount = sources.filter((s) => s.state === 'live').length;
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleString(locale === 'tr' ? 'tr-TR' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
  };

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const addNote = () => {
    if (!voyage || !note.trim()) return;
    onAddDecision(voyage.id, note);
    setNote('');
    setSaved(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="field-mode-title"
      data-testid="field-mode-screen"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 85,
        background: '#000000',
        color: '#FFFFFF',
        overflowY: 'auto',
        overflowX: 'hidden',
      }}
    >
      <div style={{ maxWidth: '560px', margin: '0 auto', padding: '16px 16px 40px', display: 'grid', gap: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <div>
            <h2 id="field-mode-title" style={{ margin: 0, fontSize: '24px', fontWeight: 600 }}>
              {copy.title}
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '14px', color: '#B4BCC6' }}>{copy.lead}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            data-testid="field-mode-close"
            onClick={onClose}
            aria-label={copy.close}
            className="caelus-btn-ghost"
            style={{ width: '48px', height: '48px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={20} />
          </button>
        </div>

        <section
          data-testid="field-mode-voyage"
          style={{ background: '#0A0D12', border: '1px solid #333842', padding: '16px', display: 'grid', gap: '12px' }}
        >
          <span style={{ fontSize: '13px', color: '#8A94A3', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            {copy.voyageLabel}
          </span>
          {open.length === 0 && !voyage ? (
            <p data-testid="field-mode-empty" style={{ margin: 0, fontSize: '16px', lineHeight: 1.5 }}>
              {copy.noVoyage}
            </p>
          ) : (
            <>
              {open.length > 1 ? (
                <select
                  data-testid="field-mode-pick"
                  aria-label={copy.pick}
                  value={selectedId}
                  onChange={(e) => {
                    setSelectedId(e.target.value);
                    setSaved(false);
                  }}
                  className="caelus-input"
                  style={{ minHeight: '52px', fontSize: '16px', background: '#000000', color: '#FFFFFF', border: '1px solid #333842', padding: '0 12px' }}
                >
                  {open.map((v) => (
                    <option key={v.id} value={v.id}>
                      {`${portName(v.originCode)} → ${portName(v.destCode)}`}
                    </option>
                  ))}
                </select>
              ) : null}
              {voyage ? (
                <>
                  <div style={{ fontSize: '20px', fontWeight: 600, lineHeight: 1.3 }}>
                    {`${portName(voyage.originCode)} → ${portName(voyage.destCode)}`}
                  </div>
                  <div data-testid="field-mode-status" style={{ fontSize: '15px', color: '#D8DDE4' }}>
                    {vCopy.status[voyage.status]}
                  </div>
                  {next ? (
                    <button
                      type="button"
                      data-testid="field-mode-advance"
                      className="caelus-btn-primary"
                      onClick={() => onAdvance(voyage.id, next)}
                      style={BIG_BTN}
                    >
                      {vCopy.advance(next)}
                    </button>
                  ) : (
                    <p style={{ margin: 0, fontSize: '15px', color: '#B4BCC6' }}>{copy.done}</p>
                  )}
                  <label htmlFor="field-mode-note" style={{ fontSize: '14px', color: '#B4BCC6' }}>
                    {copy.noteLabel}
                  </label>
                  <textarea
                    id="field-mode-note"
                    data-testid="field-mode-note"
                    value={note}
                    onChange={(e) => {
                      setNote(e.target.value);
                      setSaved(false);
                    }}
                    placeholder={copy.notePlaceholder}
                    rows={3}
                    maxLength={500}
                    className="caelus-input"
                    style={{ fontSize: '16px', background: '#000000', color: '#FFFFFF', border: '1px solid #333842', padding: '12px', resize: 'vertical' }}
                  />
                  <button
                    type="button"
                    data-testid="field-mode-note-add"
                    className="caelus-btn-ghost"
                    onClick={addNote}
                    disabled={!note.trim()}
                    style={BIG_BTN}
                  >
                    {copy.noteAdd}
                  </button>
                  {saved ? (
                    <p role="status" data-testid="field-mode-note-saved" style={{ margin: 0, fontSize: '14px', color: '#7FD1A8' }}>
                      {copy.noteSaved}
                    </p>
                  ) : null}
                </>
              ) : null}
            </>
          )}
        </section>

        <section
          data-testid="field-mode-weather"
          style={{ background: '#0A0D12', border: '1px solid #333842', padding: '16px', display: 'grid', gap: '12px' }}
        >
          <span style={{ fontSize: '13px', color: '#8A94A3', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            {copy.weatherTitle}
          </span>
          {weather ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                {[
                  [copy.wind, `${weather.windKnots.toFixed(0)} kn`],
                  [copy.wave, `${weather.waveMeters.toFixed(1)} m`],
                  [copy.visibility, `${weather.visibilityNm.toFixed(1)} NM`],
                ].map(([label, value]) => (
                  <div key={label} style={{ display: 'grid', gap: '2px' }}>
                    <span style={{ fontSize: '13px', color: '#B4BCC6' }}>{label}</span>
                    <span className="caelus-telemetry-num" style={{ fontSize: '24px', fontWeight: 600 }}>
                      {value}
                    </span>
                  </div>
                ))}
              </div>
              <span style={{ fontSize: '13px', color: '#8A94A3' }}>
                {[weather.fresh ? copy.weatherLive : copy.weatherCached(fmt(weather.asOf)), weather.source].join(' · ')}
              </span>
            </>
          ) : (
            <p style={{ margin: 0, fontSize: '15px', color: '#B4BCC6' }}>{copy.weatherOff}</p>
          )}
        </section>

        <p data-testid="field-mode-sources" style={{ margin: 0, fontSize: '14px', color: '#8A94A3' }}>
          {copy.sources(liveCount, sources.length)}
        </p>
      </div>
    </div>
  );
};
