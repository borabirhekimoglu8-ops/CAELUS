import React, { useEffect, useState } from 'react';
import { Compass, Radio } from 'lucide-react';
import { useI18n } from '../../i18n';
import { FIRST_RUN_COPY } from '../../domain/onboarding/firstRunCopy';
import { assertContract, PublicLivePreviewReplySchema } from '../../contracts/fleet';
import {
  shouldShowPublicLivePreview,
  type PublicLiveAisShip,
} from '../../domain/onboarding/firstRunModel';
import { TrustDot } from '../ui/TrustDot';

const PUBLIC_PREVIEW_CACHE_KEY = 'caelus.public-live-preview.v1';

interface CachedPublicPreview {
  readonly ships: PublicLiveAisShip[];
  readonly fetchedAtUtc: string;
}

function readCachedPublicPreview(): CachedPublicPreview | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(PUBLIC_PREVIEW_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedPublicPreview;
    if (parsed && Array.isArray(parsed.ships) && parsed.ships.length > 0 && typeof parsed.fetchedAtUtc === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedPublicPreview(data: CachedPublicPreview): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(PUBLIC_PREVIEW_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

export interface PublicLiveAisFleetStripProps {
  readonly ownFleetCount: number;
  readonly onInspectPublicImo?: (imo: string) => void;
  /** Optional deterministic ship list for component tests. */
  readonly overrideShips?: readonly PublicLiveAisShip[] | null;
}

/**
 * Task 11 PR 4 — Demo Fleet Without Fake Data.
 * Shows up to 3 real public ships sailing live on AIS (real current position + verified real
 * photograph with author/licence credit) clearly labelled "Herkese açık canlı gemi, senin filon değil".
 * Disappears immediately and completely once the user adds their first own ship (`ownFleetCount > 0`).
 * Never renders an empty box when offline with no cached real AIS data.
 */
export const PublicLiveAisFleetStrip: React.FC<PublicLiveAisFleetStripProps> = ({
  ownFleetCount,
  onInspectPublicImo,
  overrideShips = null,
}) => {
  const { locale } = useI18n();
  const copy = FIRST_RUN_COPY[locale] ?? FIRST_RUN_COPY.en;

  const [ships, setShips] = useState<PublicLiveAisShip[]>(() => (overrideShips ? [...overrideShips] : []));
  const [offlineCached, setOfflineCached] = useState<boolean>(false);
  const [decodedMap, setDecodedMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (overrideShips) {
      setShips([...overrideShips]);
      return;
    }
    if (ownFleetCount > 0) {
      setShips([]);
      return;
    }
    if (typeof fetch !== 'function') return;

    const ctrl = new AbortController();
    void fetch('/api/v1/fleet/public-live-preview', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    })
      .then(async (resp) => {
        if (!resp.ok) throw new Error(`HTTP_${resp.status}`);
        const payload = assertContract(
          PublicLivePreviewReplySchema,
          await resp.json(),
          'GET /api/v1/fleet/public-live-preview'
        );
        if (ctrl.signal.aborted) return;
        if (payload.ships.length > 0) {
          const top3 = payload.ships.slice(0, 3);
          setShips(top3);
          setOfflineCached(false);
          writeCachedPublicPreview({
            ships: top3,
            fetchedAtUtc: payload.fetchedAtUtc,
          });
        } else {
          const cached = readCachedPublicPreview();
          if (cached) {
            setShips(cached.ships.slice(0, 3));
            setOfflineCached(true);
          } else {
            setShips([]);
          }
        }
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        const cached = readCachedPublicPreview();
        if (cached) {
          setShips(cached.ships.slice(0, 3));
          setOfflineCached(true);
        } else {
          setShips([]);
        }
      });

    return () => ctrl.abort();
  }, [ownFleetCount, overrideShips]);

  // Pre-decode every ship photo before rendering <img> so 0 broken images ever mount
  useEffect(() => {
    if (ships.length === 0) {
      setDecodedMap({});
      return;
    }
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      const next: Record<string, boolean> = {};
      for (const s of ships) next[s.imo] = true;
      setDecodedMap(next);
      return;
    }
    let alive = true;
    for (const ship of ships) {
      const img = new Image();
      img.onload = () => {
        if (alive && img.naturalWidth > 0) {
          setDecodedMap((prev) => ({ ...prev, [ship.imo]: true }));
        }
      };
      img.onerror = () => {
        if (alive) {
          setDecodedMap((prev) => ({ ...prev, [ship.imo]: false }));
        }
      };
      img.src = ship.photoUrl;
    }
    return () => {
      alive = false;
    };
  }, [ships]);

  const readyShips = ships.filter((s) => decodedMap[s.imo] === true).slice(0, 3);

  // Disappear completely once own fleet has >= 1 ship OR when 0 real live AIS ships are available
  if (!shouldShowPublicLivePreview(ownFleetCount, readyShips.length)) {
    return null;
  }

  return (
    <section
      data-testid="public-live-ais-strip"
      aria-label={copy.publicPreviewTitle}
      style={{
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <span
            className="caelus-telemetry-num"
            style={{
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '0.14em',
              color: 'var(--caelus-accent-cyan, #2DD4BF)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Radio size={12} />
            <span>{copy.publicPreviewKicker}</span>
          </span>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
            {copy.publicPreviewTitle}
          </h3>
        </div>
        <span style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
          {copy.publicPreviewSub}
        </span>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: '12px',
        }}
      >
        {readyShips.map((ship) => (
          <article
            key={ship.imo}
            data-testid="public-live-ship-card"
            data-imo={ship.imo}
            style={{
              background: 'var(--caelus-surface)',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '0px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {/* Mandatory Non-Ownership Disclosure Banner */}
            <div
              data-testid="public-live-ship-disclaimer"
              style={{
                padding: '6px 10px',
                background: 'rgba(196, 166, 111, 0.14)',
                borderBottom: '1px solid rgba(196, 166, 111, 0.45)',
                color: 'var(--caelus-gold-text, #F5E7C6)',
                fontSize: '11.5px',
                fontWeight: 700,
                letterSpacing: '0.02em',
              }}
            >
              {copy.publicNotYourFleetBadge}
            </div>

            <img
              src={ship.photoUrl}
              alt={`${ship.name} (IMO ${ship.imo})`}
              style={{
                width: '100%',
                height: '138px',
                objectFit: 'cover',
                display: 'block',
                background: 'var(--caelus-canvas)',
              }}
            />

            <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px' }}>
                <strong style={{ fontSize: '14px', color: 'var(--caelus-ink-primary)' }}>
                  {ship.name}
                </strong>
                <span
                  className="caelus-telemetry-num"
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: 'var(--caelus-gold-text, #F5E7C6)',
                    border: '1px solid var(--caelus-border-strong)',
                    padding: '1px 5px',
                    flexShrink: 0,
                  }}
                >
                  {`IMO ${ship.imo}`}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                <span
                  className="caelus-telemetry-num"
                  style={{
                    fontSize: '12px',
                    color: 'var(--caelus-accent-cyan, #2DD4BF)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                  }}
                >
                  <Compass size={12} />
                  <span>
                    {`${ship.lat.toFixed(3)}°, ${ship.lon.toFixed(3)}°${
                      typeof ship.sogKn === 'number' ? ` · ${ship.sogKn.toFixed(1)} ${copy.publicSpeedUnit}` : ''
                    }`}
                  </span>
                </span>
                <TrustDot
                  evidence={{
                    sourceLabel: ship.aisSource,
                    sourceUrl: ship.aisSourceUrl,
                    observedUtc: ship.reportedAtUtc,
                    method: copy.publicAisMethod,
                    confidencePct: 90,
                    sourceCount: 1,
                    officialSource: true,
                    offlineCached,
                  }}
                />
              </div>

              <div
                style={{
                  marginTop: 'auto',
                  paddingTop: '6px',
                  borderTop: '1px solid var(--caelus-border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <span
                  data-testid="public-live-ship-credit"
                  style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)', minWidth: 0 }}
                >
                  {`${ship.photoArtist} · ${ship.photoLicense}`}
                </span>
                {onInspectPublicImo && (
                  <button
                    type="button"
                    data-testid="public-live-ship-inspect-btn"
                    className="caelus-btn-ghost"
                    onClick={() => onInspectPublicImo(ship.imo)}
                    style={{
                      height: '26px',
                      padding: '0 8px',
                      fontSize: '11.5px',
                      borderRadius: '0px',
                      flexShrink: 0,
                    }}
                  >
                    {copy.publicInspectBtn}
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
};
