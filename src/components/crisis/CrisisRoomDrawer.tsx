import React, { useEffect, useMemo, useState } from 'react';
import { Siren, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  addContact,
  addTimelineEntry,
  CRISIS_KINDS,
  loadIncidents,
  nearestSeaports,
  openIncident,
  parsePosition,
  telHref,
  toggleAffectedShip,
  updateIncident,
  type CrisisIncident,
  type CrisisKind,
  type NearbyPort,
  type PortRecord,
} from '../../domain/crisis/crisisRoom';
import { CRISIS_ROOM_COPY } from '../../domain/crisis/crisisRoomCopy';

export interface CrisisShip {
  readonly imo: string;
  readonly name: string;
}

export interface CrisisRoomPanelProps {
  readonly fleet: readonly CrisisShip[];
  readonly loadPorts?: () => Promise<PortRecord[]>;
  readonly now?: () => Date;
}

const defaultLoadPorts = async (): Promise<PortRecord[]> => {
  const res = await fetch('/data/ports_index.json', { headers: { Accept: 'application/json' }, cache: 'force-cache' });
  if (!res.ok) throw new Error(`PORTS_HTTP_${res.status}`);
  const js = (await res.json()) as { ports?: PortRecord[] };
  return Array.isArray(js.ports) ? js.ports : [];
};

const field: React.CSSProperties = {
  height: '32px',
  padding: '0 8px',
  fontSize: '12.5px',
  background: 'var(--caelus-surface, #06111F)',
  color: 'var(--caelus-ink-primary, #E6EEF7)',
  border: '1px solid var(--caelus-border-subtle, #16304D)',
  borderRadius: '0px',
};
const h3: React.CSSProperties = { margin: '0 0 6px', fontSize: '12px', letterSpacing: '0.06em', textTransform: 'uppercase', color: '#FCA5A5' };
const muted: React.CSSProperties = { color: 'var(--caelus-ink-muted, #9EB3CA)', fontSize: '12px' };
const box: React.CSSProperties = { border: '1px solid #7F1D1D', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '6px' };

/** Prompt 27 (Part B.3, idea 24.5): the incident view without the drawer frame. */
export const CrisisRoomPanel: React.FC<CrisisRoomPanelProps> = ({ fleet, loadPorts = defaultLoadPorts, now = () => new Date() }) => {
  const { locale } = useI18n();
  const copy = CRISIS_ROOM_COPY[locale] ?? CRISIS_ROOM_COPY.en;
  const [incidents, setIncidents] = useState<CrisisIncident[]>(() => loadIncidents());
  const [activeId, setActiveId] = useState<string | null>(() => incidents.find((i) => !i.closedUtc)?.id ?? null);
  const [newKind, setNewKind] = useState<CrisisKind>('accident');
  const [newTitle, setNewTitle] = useState('');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [entry, setEntry] = useState('');
  const [contact, setContact] = useState({ name: '', role: '', phone: '', email: '' });
  const [ports, setPorts] = useState<PortRecord[] | null>(null);
  const [portsFailed, setPortsFailed] = useState(false);

  const active = incidents.find((i) => i.id === activeId) ?? null;

  useEffect(() => {
    if (!active?.position || ports || portsFailed) return;
    let cancelled = false;
    void loadPorts()
      .then((p) => !cancelled && setPorts(p))
      .catch(() => !cancelled && setPortsFailed(true));
    return () => {
      cancelled = true;
    };
  }, [active?.position, ports, portsFailed, loadPorts]);

  const nearby: NearbyPort[] = useMemo(
    () => (active?.position && ports ? nearestSeaports(active.position, ports, 3) : []),
    [active?.position, ports]
  );

  const change = (fn: (i: CrisisIncident) => CrisisIncident) => {
    if (!active) return;
    const next = updateIncident(active.id, fn);
    if (next) setIncidents((list) => list.map((i) => (i.id === next.id ? next : i)));
  };

  const nowIso = () => now().toISOString();

  return (
    <div data-testid="crisis-room-panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px', color: 'var(--caelus-ink-primary, #E6EEF7)' }}>
      <p style={{ margin: 0, ...muted }}>{copy.noContactNote}</p>

      <section style={box} aria-label={copy.openNew}>
        <h3 style={h3}>{copy.openNew}</h3>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <select aria-label={copy.kindLabel} data-testid="crisis-new-kind" value={newKind} onChange={(e) => setNewKind(e.target.value as CrisisKind)} style={field}>
            {CRISIS_KINDS.map((k) => (
              <option key={k} value={k}>
                {copy.kinds[k]}
              </option>
            ))}
          </select>
          <input aria-label={copy.titleLabel} placeholder={copy.titleLabel} data-testid="crisis-new-title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} style={{ ...field, flex: '1 1 200px' }} />
          <button
            type="button"
            className="caelus-btn-primary"
            data-testid="crisis-open"
            disabled={!newTitle.trim()}
            onClick={() => {
              const inc = openIncident({ kind: newKind, title: newTitle, nowUtc: nowIso() });
              setIncidents(loadIncidents());
              setActiveId(inc.id);
              setNewTitle('');
            }}
            style={{ height: '32px', padding: '0 12px', borderRadius: '0px' }}
          >
            {copy.startButton}
          </button>
        </div>
      </section>

      <section aria-label={copy.openIncidents}>
        <h3 style={h3}>{copy.openIncidents}</h3>
        {incidents.length === 0 && <span style={muted}>{copy.noIncidents}</span>}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {incidents.map((i) => (
            <button
              key={i.id}
              type="button"
              aria-pressed={i.id === activeId}
              className={i.id === activeId ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
              onClick={() => setActiveId(i.id)}
              style={{ fontSize: '12px', padding: '4px 8px', borderRadius: '0px' }}
            >
              {`${copy.kinds[i.kind]} · ${i.title}${i.closedUtc ? ` · ${copy.closedAt}` : ''}`}
            </button>
          ))}
        </div>
      </section>

      {active && (
        <div data-testid="crisis-active" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <section style={box} aria-label={copy.positionHeading}>
            <h3 style={h3}>{copy.positionHeading}</h3>
            {active.position ? (
              <span data-testid="crisis-position">{`${active.position.lat.toFixed(4)}, ${active.position.lon.toFixed(4)} · ${active.position.source}`}</span>
            ) : (
              <span style={muted}>{copy.noPosition}</span>
            )}
            {!active.closedUtc && (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <input aria-label={copy.lat} placeholder={copy.lat} data-testid="crisis-lat" value={lat} onChange={(e) => setLat(e.target.value)} style={{ ...field, width: '110px' }} />
                <input aria-label={copy.lon} placeholder={copy.lon} data-testid="crisis-lon" value={lon} onChange={(e) => setLon(e.target.value)} style={{ ...field, width: '110px' }} />
                <button
                  type="button"
                  className="caelus-btn-ghost"
                  data-testid="crisis-set-position"
                  disabled={!parsePosition(lat, lon, copy.typedSource, null)}
                  onClick={() => change((i) => ({ ...i, position: parsePosition(lat, lon, copy.typedSource, nowIso()) }))}
                  style={{ height: '32px', padding: '0 10px', borderRadius: '0px' }}
                >
                  {copy.setPosition}
                </button>
              </div>
            )}
            {active.position && (
              <div data-testid="crisis-nearest-ports">
                <strong style={{ fontSize: '12px' }}>{copy.nearestPorts}</strong>
                {portsFailed && <div style={muted}>{copy.portsUnavailable}</div>}
                <ul style={{ margin: '4px 0', paddingLeft: '18px', fontSize: '12.5px' }}>
                  {nearby.map((p) => (
                    <li key={p.unlocode}>{`${p.name} (${p.unlocode}, ${p.country}) · ${p.distanceNm} ${copy.nm}`}</li>
                  ))}
                </ul>
                {nearby.length > 0 && <span style={muted}>{copy.portsSource}</span>}
              </div>
            )}
          </section>

          <section style={box} aria-label={copy.shipsHeading}>
            <h3 style={h3}>{copy.shipsHeading}</h3>
            {fleet.length === 0 && <span style={muted}>{copy.noFleet}</span>}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {fleet.map((s) => (
                <label key={s.imo} style={{ display: 'inline-flex', gap: '4px', alignItems: 'center', fontSize: '12.5px' }}>
                  <input
                    type="checkbox"
                    data-testid={`crisis-ship-${s.imo}`}
                    disabled={Boolean(active.closedUtc)}
                    checked={active.affectedShipImos.includes(s.imo)}
                    onChange={() => change((i) => toggleAffectedShip(i, s.imo))}
                  />
                  {`${s.name} (IMO ${s.imo})`}
                </label>
              ))}
            </div>
          </section>

          <section style={box} aria-label={copy.contactsHeading}>
            <h3 style={h3}>{copy.contactsHeading}</h3>
            {active.contacts.length === 0 && <span style={muted}>{copy.noContacts}</span>}
            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12.5px' }}>
              {active.contacts.map((c) => {
                const tel = telHref(c.phone);
                return (
                  <li key={c.id} data-testid="crisis-contact">
                    {`${c.name}${c.role ? ` · ${c.role}` : ''}`}
                    {c.phone && (tel ? <> · <a href={tel}>{c.phone}</a></> : ` · ${c.phone}`)}
                    {c.email ? ` · ${c.email}` : ''}
                  </li>
                );
              })}
            </ul>
            {!active.closedUtc && (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {(['name', 'role', 'phone', 'email'] as const).map((k) => (
                  <input
                    key={k}
                    aria-label={copy[k === 'name' ? 'contactName' : k === 'role' ? 'contactRole' : k === 'phone' ? 'contactPhone' : 'contactEmail']}
                    placeholder={copy[k === 'name' ? 'contactName' : k === 'role' ? 'contactRole' : k === 'phone' ? 'contactPhone' : 'contactEmail']}
                    data-testid={`crisis-contact-${k}`}
                    value={contact[k]}
                    onChange={(e) => setContact({ ...contact, [k]: e.target.value })}
                    style={{ ...field, width: '140px' }}
                  />
                ))}
                <button
                  type="button"
                  className="caelus-btn-ghost"
                  data-testid="crisis-add-contact"
                  disabled={!contact.name.trim()}
                  onClick={() => {
                    change((i) => addContact(i, contact));
                    setContact({ name: '', role: '', phone: '', email: '' });
                  }}
                  style={{ height: '32px', padding: '0 10px', borderRadius: '0px' }}
                >
                  {copy.addContact}
                </button>
              </div>
            )}
          </section>

          <section style={box} aria-label={copy.timelineHeading}>
            <h3 style={h3}>{copy.timelineHeading}</h3>
            {active.timeline.length === 0 && <span style={muted}>{copy.noEntries}</span>}
            <ol style={{ margin: 0, paddingLeft: '18px', fontSize: '12.5px' }}>
              {active.timeline.map((t) => (
                <li key={t.id} data-testid="crisis-timeline-entry">
                  <span style={muted}>{`${t.atUtc.slice(0, 16).replace('T', ' ')} UTC · `}</span>
                  {t.text}
                </li>
              ))}
            </ol>
            {!active.closedUtc && (
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  aria-label={copy.timelinePlaceholder}
                  placeholder={copy.timelinePlaceholder}
                  data-testid="crisis-entry-input"
                  value={entry}
                  onChange={(e) => setEntry(e.target.value)}
                  style={{ ...field, flex: 1 }}
                />
                <button
                  type="button"
                  className="caelus-btn-primary"
                  data-testid="crisis-add-entry"
                  disabled={!entry.trim()}
                  onClick={() => {
                    change((i) => addTimelineEntry(i, entry, nowIso()));
                    setEntry('');
                  }}
                  style={{ height: '32px', padding: '0 12px', borderRadius: '0px' }}
                >
                  {copy.addEntry}
                </button>
              </div>
            )}
          </section>

          {!active.closedUtc && (
            <button
              type="button"
              className="caelus-btn-ghost"
              data-testid="crisis-close-incident"
              onClick={() => change((i) => ({ ...i, closedUtc: nowIso() }))}
              style={{ alignSelf: 'flex-start', height: '32px', padding: '0 12px', borderRadius: '0px' }}
            >
              {copy.closeIncident}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export interface CrisisRoomDrawerProps extends CrisisRoomPanelProps {
  readonly onClose: () => void;
}

/** Prompt 27 (Part B.3): one button turns the screen into the incident view (behind `crisis_room`). */
export const CrisisRoomDrawer: React.FC<CrisisRoomDrawerProps> = ({ onClose, ...panel }) => {
  const { locale } = useI18n();
  const copy = CRISIS_ROOM_COPY[locale] ?? CRISIS_ROOM_COPY.en;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.title}
      data-testid="crisis-room-drawer"
      className="caelus-always-dark"
      style={{ position: 'fixed', inset: 0, zIndex: 9650, background: 'rgba(12, 2, 2, 0.94)', display: 'flex', flexDirection: 'column' }}
    >
      <header style={{ padding: '12px 18px', borderBottom: '2px solid #B91C1C', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#FCA5A5', display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
          <Siren size={18} />
          {copy.title}
        </h2>
        <button
          type="button"
          className="caelus-btn-ghost"
          aria-label={copy.closeAria}
          data-testid="crisis-room-close"
          onClick={onClose}
          style={{ width: '32px', height: '32px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '0px' }}
        >
          <X size={16} />
        </button>
      </header>
      <div style={{ padding: '16px 18px', overflowY: 'auto', flex: '1 1 auto', maxWidth: '1100px', width: '100%', margin: '0 auto' }}>
        <CrisisRoomPanel {...panel} />
      </div>
    </div>
  );
};
