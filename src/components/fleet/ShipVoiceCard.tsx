import React, { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { ShipCertificate } from '../../domain/portEntry/certificateTracker';
import type { AisTrackPoint } from '../../contracts/aisHistory';
import { buildShipVoice, SHIP_VOICE_COPY, type ShipVoiceLine } from '../../domain/shipVoice/shipVoice';

export interface ShipVoiceCardProps {
  readonly loadCertificates: () => ShipCertificate[];
  /** Last recorded AIS fix, or null when the ship has no MMSI or no fix in the window. */
  readonly loadLastFix: () => Promise<AisTrackPoint | null>;
  readonly now?: () => Date;
}

/** Prompt 27 (Part B.1, idea 24.1): first-person lines from the ship's own records, each with its source. */
export const ShipVoiceCard: React.FC<ShipVoiceCardProps> = ({ loadCertificates, loadLastFix, now = () => new Date() }) => {
  const { locale } = useI18n();
  const copy = SHIP_VOICE_COPY[locale] ?? SHIP_VOICE_COPY.en;
  const [lines, setLines] = useState<ShipVoiceLine[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const certificates = loadCertificates();
    void loadLastFix()
      .catch(() => null)
      .then((lastFix) => {
        if (cancelled) return;
        const at = now();
        setLines(buildShipVoice({ certificates, lastFix, todayUtc: at.toISOString().slice(0, 10), nowMs: at.getTime() }, locale));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadCertificates, loadLastFix, locale]);

  return (
    <section data-testid="ship-voice-card" aria-label={copy.heading} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', color: '#E5E5E5' }}>
      <span className="caelus-label-xs" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
        <MessageCircle size={11} />
        {copy.heading}
      </span>
      {lines && lines.length === 0 && <span style={{ color: '#A3A3A3' }}>{copy.empty}</span>}
      {lines?.map((l) => (
        <div key={l.id} data-testid="ship-voice-line">
          <div>{l.text}</div>
          <div style={{ fontSize: '11px', color: '#A3A3A3' }}>
            {l.sources.map((s) => `${copy.sourcePrefix}: ${s.label}${s.observedUtc ? ` · ${s.observedUtc.slice(0, 16).replace('T', ' ')} UTC` : ''}`).join(' · ')}
          </div>
        </div>
      ))}
      {lines && lines.length > 0 && <span style={{ fontSize: '10.5px', color: '#737373' }}>{copy.templateNote}</span>}
    </section>
  );
};
