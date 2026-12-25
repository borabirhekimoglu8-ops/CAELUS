/**
 * K5.29 · Field Mode: glove-sized (>= 48 px) Horizon page for one-handed deck & quay operations.
 * Reads and persists real local voyages via `voyageStore` and never invents missing weather figures.
 */
import { useMemo, useState } from 'react';
import { getPortByUnlocode } from '../../data/portsRegistry';
import type { WorkScreenId } from '../../domain/navigation/workScreens';
import { useI18n } from '../../i18n';
import { useCarbonDaemonStore } from '../../modules/carbonDaemonStore';
import { useSeaHere, type SeaPlace } from '../../sea/useSeaHere';
import {
  addVoyageDecision,
  loadVoyages,
  nextVoyageStatus,
  persistVoyages,
  setVoyageStatus,
  type Voyage,
  type VoyageStatus,
} from '../../voyage/voyageStore';
import { FIELD_MODE_COPY } from './fieldModeCopy';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';

const GLOVE_BTN_STYLE = {
  minHeight: '56px',
  padding: '0 22px',
  fontSize: '18px',
  width: '100%',
} as const;

const GLOVE_SECONDARY_STYLE = {
  minHeight: '52px',
  padding: '0 18px',
  border: '1px solid var(--hp-quiet)',
  background: 'none',
  fontSize: '17px',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
} as const;

const portDisplayName = (code: string) => getPortByUnlocode(code)?.name ?? code;

export function FieldModePage({ place, onOpen, onBack }: {
  readonly place: SeaPlace | null;
  readonly onOpen: (screen: WorkScreenId) => void;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = FIELD_MODE_COPY[locale] ?? FIELD_MODE_COPY.en;
  const here = useSeaHere(place);
  const daemon = useCarbonDaemonStore();

  const storage = typeof window === 'undefined' ? null : window.localStorage;
  const [voyages, setVoyages] = useState<Voyage[]>(() => loadVoyages(storage));
  const openVoyages = useMemo(() => voyages.filter((v) => v.status !== 'report'), [voyages]);
  const [selectedId, setSelectedId] = useState<string | undefined>(() => openVoyages[0]?.id);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);

  const activeVoyage =
    voyages.find((v) => v.id === selectedId) ?? openVoyages[0] ?? null;
  const nextStatus = activeVoyage ? nextVoyageStatus(activeVoyage.status) : null;
  const routeTitle = activeVoyage
    ? `${portDisplayName(activeVoyage.originCode)} → ${portDisplayName(activeVoyage.destCode)}`
    : null;

  const handleAdvance = (id: string, next: VoyageStatus) => {
    const updated = setVoyageStatus(voyages, id, next, new Date().toISOString());
    persistVoyages(storage, updated);
    setVoyages(updated);
  };

  const handleAddNote = () => {
    if (!activeVoyage || !note.trim()) return;
    const updated = addVoyageDecision(voyages, activeVoyage.id, note.trim(), new Date().toISOString());
    persistVoyages(storage, updated);
    setVoyages(updated);
    setNote('');
    setSaved(true);
  };

  const liveSourceCount = (here.waveM !== null ? 1 : 0) + (daemon.connected ? 1 : 0);

  return (
    <HorizonPage
      testId="field-mode-page"
      screen="field_mode"
      title={routeTitle ? copy.titleActive(routeTitle) : copy.titleEmpty}
      place={place}
      onBack={onBack}
      lead={
        <>
          <p>{copy.lead}</p>
          {activeVoyage && nextStatus ? (
            <button
              type="button"
              className="hp-act"
              style={GLOVE_BTN_STYLE}
              data-testid="field-mode-advance"
              onClick={() => handleAdvance(activeVoyage.id, nextStatus)}
            >
              {copy.advanceLabel(nextStatus)}
            </button>
          ) : !activeVoyage ? (
            <button
              type="button"
              className="hp-act"
              style={GLOVE_BTN_STYLE}
              data-testid="field-mode-start-voyage"
              onClick={() => onOpen('voyage_start')}
            >
              {copy.startVoyage}
            </button>
          ) : null}
        </>
      }
    >
      <PageSection title={copy.voyageHeading} testId="field-mode-voyage">
        {!activeVoyage ? (
          <p data-testid="field-mode-empty">{copy.noVoyage}</p>
        ) : (
          <div style={{ display: 'grid', gap: '16px' }}>
            {openVoyages.length > 1 && (
              <PageField name={copy.pickLabel}>
                <select
                  data-testid="field-mode-pick"
                  value={activeVoyage.id}
                  style={{ minHeight: '52px', fontSize: '18px' }}
                  onChange={(e) => {
                    setSelectedId(e.target.value);
                    setSaved(false);
                  }}
                >
                  {openVoyages.map((v) => (
                    <option key={v.id} value={v.id}>
                      {`${portDisplayName(v.originCode)} → ${portDisplayName(v.destCode)}`}
                    </option>
                  ))}
                </select>
              </PageField>
            )}

            <PageRows
              rows={[
                { name: routeTitle ?? activeVoyage.id, value: <span data-testid="field-mode-status">{copy.statusLabel[activeVoyage.status]}</span> },
              ]}
            />

            {!nextStatus && <p>{copy.done}</p>}

            <PageField name={copy.noteLabel}>
              <textarea
                data-testid="field-mode-note"
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  setSaved(false);
                }}
                placeholder={copy.notePlaceholder}
                rows={3}
                maxLength={500}
                style={{ minHeight: '112px', fontSize: '18px' }}
              />
            </PageField>

            <button
              type="button"
              data-testid="field-mode-note-add"
              disabled={!note.trim()}
              style={GLOVE_SECONDARY_STYLE}
              onClick={handleAddNote}
            >
              {copy.noteAdd}
            </button>

            {saved && (
              <p role="status" data-testid="field-mode-note-saved">
                {copy.noteSaved}
              </p>
            )}
          </div>
        )}
      </PageSection>

      <PageSection title={copy.weatherHeading} note={copy.weatherNote} testId="field-mode-weather">
        {here.waveM !== null ? (
          <PageRows
            rows={[
              { name: copy.waveLabel, value: `${here.waveM.toFixed(1)} m`, note: here.name ?? here.source ?? undefined },
              { name: copy.windLabel, value: copy.unknown },
              { name: copy.visibilityLabel, value: copy.unknown },
            ]}
          />
        ) : (
          <p>{copy.weatherOff}</p>
        )}
        <small data-testid="field-mode-sources">{copy.sourcesSummary(liveSourceCount, 2)}</small>
      </PageSection>

      <PageSection title={copy.shortcutsHeading} testId="field-mode-shortcuts">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
          <button
            type="button"
            style={GLOVE_SECONDARY_STYLE}
            data-testid="field-mode-open-emergency"
            onClick={() => onOpen('emergency_cards')}
          >
            {copy.openEmergency}
          </button>
          <button
            type="button"
            style={GLOVE_SECONDARY_STYLE}
            data-testid="field-mode-open-logbook"
            onClick={() => onOpen('deck_logbook')}
          >
            {copy.openLogbook}
          </button>
          <button
            type="button"
            style={GLOVE_SECONDARY_STYLE}
            data-testid="field-mode-open-data-status"
            onClick={() => onOpen('data_status')}
          >
            {copy.openDataStatus}
          </button>
        </div>
      </PageSection>
    </HorizonPage>
  );
}
