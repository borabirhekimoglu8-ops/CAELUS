/**
 * Phase 10 ("Second eye from space") UI panel — shown ONLY when `sentinel1_ghost_lights` is on.
 *
 * Honesty & safety rules:
 * - Labels every unmatched radar object ONLY "denizde parlak cisim" (TR) / "bright object at sea" (EN)
 *   / accurate EL & FR equivalents. Never uses accusatory wording.
 * - Always displays the exact satellite acquisition UTC timestamp and states explicitly that
 *   this is NOT live tracking.
 * - Shows an honest no-image state where no pass exists (never invents detections).
 * - Provides keyboard-accessible list parity and an owner-checkable sample + false-alarm rate table
 *   distinguishing measured numbers from unverified precision (`docs/research/sentinel1-dark-vessels.md`).
 */
import { pickLocaleText } from '../../i18n/activeLocale';
import {
  formatUtcStamp,
  GHOST_LIGHT_LABEL,
  SENTINEL1_RESEARCH_BASELINE,
  SENTINEL1_RESEARCH_RUN_ID,
  SENTINEL1_RESEARCH_RUN_UTC,
  type GhostLightDetection,
  type GhostLightFeed,
} from '../data/ghostLights';

export interface GhostLightPanelProps {
  readonly feed: GhostLightFeed | null;
  readonly selected: GhostLightDetection | null;
  readonly onPick: (detection: GhostLightDetection) => void;
  readonly onClearSelected: () => void;
}

const SAMPLE_PREVIEW_LIMIT = 10;

export function GhostLightPanel({
  feed,
  selected,
  onPick,
  onClearSelected,
}: GhostLightPanelProps) {
  const objectLabel = pickLocaleText(GHOST_LIGHT_LABEL);
  const heading = pickLocaleText({
    tr: 'Sentinel-1 radar görüntüsü — denizde parlak cisim',
    en: 'Sentinel-1 radar image — bright object at sea',
    el: 'Εικόνα ραντάρ Sentinel-1 — φωτεινό αντικείμενο στη θάλασσα',
    fr: 'Image radar Sentinel-1 — objet lumineux en mer',
  });
  const notLiveNote = pickLocaleText({
    tr: 'Canlı takip değildir — uydu geçiş anındaki tekil radar görüntüsüdür.',
    en: 'Not live tracking — single radar image from the satellite acquisition time.',
    el: 'Δεν είναι ζωντανή παρακολούθηση — μεμονωμένη εικόνα ραντάρ από τη στιγμή διέλευσης του δορυφόρου.',
    fr: 'Ce n’est pas un suivi en direct — image radar ponctuelle à l’heure de passage du satellite.',
  });
  const notMeasured = pickLocaleText({
    tr: 'ölçülmedi',
    en: 'not measured',
    el: 'δεν μετρήθηκε',
    fr: 'non mesuré',
  });

  const detections = feed?.status === 'ok' ? feed.detections : [];
  const scenes = feed?.status === 'ok' ? feed.scenes : [];

  return (
    <section
      data-testid="world-stage-ghost-lights"
      aria-label={heading}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        borderTop: '1px solid var(--sea-line)',
        paddingTop: 8,
      }}
    >
      <strong style={{ fontSize: 14, color: 'var(--sea-text)' }}>{heading}</strong>
      <p data-testid="world-stage-ghost-not-live" style={{ margin: 0, color: 'var(--sea-quiet)' }}>
        {notLiveNote}
      </p>

      {feed === null && (
        <p data-testid="world-stage-ghost-status" style={{ margin: 0, color: 'var(--sea-quiet)' }}>
          {pickLocaleText({
            tr: 'Sentinel-1 görüntüsü kontrol ediliyor…',
            en: 'Checking Sentinel-1 pass…',
            el: 'Έλεγχος διέλευσης Sentinel-1…',
            fr: 'Vérification du passage Sentinel-1…',
          })}
        </p>
      )}

      {feed?.status === 'no_image' && (
        <p data-testid="world-stage-ghost-no-image" style={{ margin: 0 }}>
          {pickLocaleText({
            tr: 'Bu alan için güncel Sentinel-1 radar görüntüsü yok. Görüntü olmadan cisim gösterilmez.',
            en: 'No Sentinel-1 radar image is available for this view. No objects are shown without an image.',
            el: 'Δεν υπάρχει διαθέσιμη εικόνα ραντάρ Sentinel-1 για αυτή την περιοχή. Δεν εμφανίζονται αντικείμενα χωρίς εικόνα.',
            fr: 'Aucune image radar Sentinel-1 disponible pour cette zone. Aucun objet n’est affiché sans image.',
          })}
          {feed.reason ? ` (${feed.reason})` : ''}
        </p>
      )}

      {feed?.status === 'unavailable' && (
        <p data-testid="world-stage-ghost-no-image" style={{ margin: 0 }}>
          {pickLocaleText({
            tr: 'Sentinel-1 radar paketi şu an okunamadı. Görüntü alınmadan cisim gösterilmez.',
            en: 'Sentinel-1 radar pack could not be read right now. No objects are shown without an image.',
            el: 'Το πακέτο ραντάρ Sentinel-1 δεν ήταν δυνατό να αναγνωστεί τώρα. Δεν εμφανίζονται αντικείμενα χωρίς εικόνα.',
            fr: 'Le paquet radar Sentinel-1 est indisponible pour le moment. Aucun objet n’est affiché sans image.',
          })}
        </p>
      )}

      {feed?.status === 'ok' && (
        <>
          <div data-testid="world-stage-ghost-scenes" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {scenes.map((scene) => (
              <div key={`${scene.area}:${scene.sceneId}`} data-testid="world-stage-ghost-scene">
                <span>
                  {scene.area}: {scene.detectionCount} × {objectLabel} ·{' '}
                </span>
                <strong data-testid="world-stage-ghost-utc">{formatUtcStamp(scene.sceneUtc)}</strong>
                <span style={{ display: 'block', color: 'var(--sea-quiet)' }}>
                  {scene.sceneId} ·{' '}
                  {scene.aisChecked
                    ? pickLocaleText({
                        tr: 'geçiş anında AIS eşleşmesi bulunmayan cisimler',
                        en: 'objects with no pass-time AIS match',
                        el: 'αντικείμενα χωρίς αντιστοίχιση AIS κατά τη διέλευση',
                        fr: 'objets sans correspondance AIS au moment du passage',
                      })
                    : pickLocaleText({
                        tr: 'geçiş anı AIS eşlemesi yapılmadı',
                        en: 'pass-time AIS check not run',
                        el: 'δεν έγινε έλεγχος AIS κατά τη διέλευση',
                        fr: 'vérification AIS au passage non exécutée',
                      })}
                </span>
              </div>
            ))}
            <span style={{ color: 'var(--sea-quiet)' }}>{feed.attribution}</span>
          </div>

          {selected && (
            <div
              data-testid="world-stage-ghost-selected"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                border: '1px solid var(--sea-line)',
                borderRadius: 0,
                padding: 8,
                background: 'var(--sea-raised)',
              }}
            >
              <strong>{objectLabel}</strong>
              <span>
                {pickLocaleText({
                  tr: 'Görüntü çekim zamanı',
                  en: 'Image acquisition time',
                  el: 'Ώρα λήψης εικόνας',
                  fr: 'Heure d’acquisition de l’image',
                })}
                : {formatUtcStamp(selected.sceneUtc)}
              </span>
              <span>
                {selected.lat.toFixed(4)}°, {selected.lon.toFixed(4)}°
                {selected.sizePx20m !== null ? ` · ${selected.sizePx20m} px (20 m)` : ''}
                {selected.peakDn !== null ? ` · DN ${selected.peakDn}` : ''}
              </span>
              <span style={{ color: 'var(--sea-quiet)' }}>
                {selected.sceneId} · {selected.credit}
              </span>
              <button
                type="button"
                data-testid="world-stage-ghost-selected-close"
                onClick={onClearSelected}
                style={{
                  alignSelf: 'flex-start',
                  background: 'transparent',
                  color: 'var(--sea-text)',
                  border: '1px solid var(--sea-live)',
                  borderRadius: 0,
                  padding: '6px 10px',
                  fontSize: 14,
                  cursor: 'pointer',
                }}
              >
                {pickLocaleText({ tr: 'Seçimi kapat', en: 'Clear selection', el: 'Καθαρισμός', fr: 'Fermer' })}
              </button>
            </div>
          )}

          {detections.length > 0 && (
            <details data-testid="world-stage-ghost-list">
              <summary style={{ cursor: 'pointer', color: 'var(--sea-live)' }}>
                {pickLocaleText({
                  tr: `Listede göster: ${detections.length} ${objectLabel}`,
                  en: `Show list: ${detections.length} ${objectLabel}`,
                  el: `Λίστα: ${detections.length} ${objectLabel}`,
                  fr: `Liste : ${detections.length} ${objectLabel}`,
                })}
              </summary>
              <ol
                style={{
                  margin: '4px 0 0',
                  padding: 0,
                  listStyle: 'none',
                  maxHeight: '30vh',
                  overflowY: 'auto',
                }}
              >
                {detections.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      data-testid="world-stage-ghost-item"
                      onClick={() => onPick(d)}
                      style={{
                        width: '100%',
                        background: 'transparent',
                        color: 'var(--sea-text)',
                        border: 0,
                        borderBottom: '1px solid var(--sea-line)',
                        borderRadius: 0,
                        padding: '6px 0',
                        fontSize: 14,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span>
                        {objectLabel} · {d.lat.toFixed(3)}°, {d.lon.toFixed(3)}°
                      </span>
                      <span style={{ display: 'block', color: 'var(--sea-quiet)' }}>
                        {formatUtcStamp(d.sceneUtc)}
                        {d.sizePx20m !== null ? ` · ${d.sizePx20m} px` : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </>
      )}

      <details data-testid="world-stage-ghost-review">
        <summary style={{ cursor: 'pointer', color: 'var(--sea-live)' }}>
          {pickLocaleText({
            tr: 'Örnek inceleme ve yanlış alarm tablosu (sahip onayı öncesi)',
            en: 'Sample check & false-alarm rate table (pre-release owner review)',
            el: 'Έλεγχος δείγματος & πίνακας ψευδών συναγερμών',
            fr: 'Échantillon et table de fausses alarmes (revue propriétaire)',
          })}
        </summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
          <p style={{ margin: 0, color: 'var(--sea-quiet)' }}>
            {pickLocaleText({
              tr: `Ölçülen araştırma koşusu #${SENTINEL1_RESEARCH_RUN_ID} (${formatUtcStamp(SENTINEL1_RESEARCH_RUN_UTC)}, docs/research/sentinel1-dark-vessels.md). Kesinlik ve yanlış alarm oranı henüz insan el kontrolüyle ölçülmedi; bayrak sahip incelemesine kadar kapalı kalır.`,
              en: `Measured research run #${SENTINEL1_RESEARCH_RUN_ID} (${formatUtcStamp(SENTINEL1_RESEARCH_RUN_UTC)}, docs/research/sentinel1-dark-vessels.md). Precision and false-alarm rate are not yet measured by human hand-check; the flag stays off until owner review.`,
              el: `Μετρημένη εκτέλεση έρευνας #${SENTINEL1_RESEARCH_RUN_ID} (${formatUtcStamp(SENTINEL1_RESEARCH_RUN_UTC)}). Η ακρίβεια και το ποσοστό ψευδών συναγερμών δεν έχουν μετρηθεί ακόμη.`,
              fr: `Exécution de recherche mesurée #${SENTINEL1_RESEARCH_RUN_ID} (${formatUtcStamp(SENTINEL1_RESEARCH_RUN_UTC)}). Précision et taux de fausses alarmes non mesurés à ce jour ; le drapeau reste désactivé jusqu’à revue.`,
            })}
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table className="ws-ghost-table" data-testid="world-stage-ghost-false-alarm-table">
              <thead>
                <tr>
                  <th>{pickLocaleText({ tr: 'Alan', en: 'Area', el: 'Περιοχή', fr: 'Zone' })}</th>
                  <th>{pickLocaleText({ tr: 'Görüntü (UTC)', en: 'Scene (UTC)', el: 'Σκηνή (UTC)', fr: 'Scène (UTC)' })}</th>
                  <th>{pickLocaleText({ tr: 'Nesne', en: 'Objects', el: 'Αντικείμενα', fr: 'Objets' })}</th>
                  <th>{pickLocaleText({ tr: 'AIS yakalama', en: 'AIS recall', el: 'Ανάκληση AIS', fr: 'Rappel AIS' })}</th>
                  <th>{pickLocaleText({ tr: 'Yanlış alarm', en: 'False-alarm rate', el: 'Ψευδείς συναγερμοί', fr: 'Fausses alarmes' })}</th>
                </tr>
              </thead>
              <tbody>
                {SENTINEL1_RESEARCH_BASELINE.map((row) => (
                  <tr key={row.areaId}>
                    <td>{pickLocaleText(row.areaLabel)}</td>
                    <td>{formatUtcStamp(row.sceneUtc)}</td>
                    <td>
                      {row.objectsKept} ({row.per100Km2}/100 km²)
                    </td>
                    <td>{row.aisRecallPct !== null ? `${row.aisRecallPct.toFixed(1)}%` : notMeasured}</td>
                    <td>
                      {row.handCheckedFalseAlarmPct !== null
                        ? `${row.handCheckedFalseAlarmPct.toFixed(1)}%`
                        : `${notMeasured} (${row.handCheckedSamples}/${row.handCheckTargetSamples})`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {detections.length > 0 && (
            <div data-testid="world-stage-ghost-sample-preview">
              <span style={{ display: 'block', color: 'var(--sea-quiet)', marginBottom: 4 }}>
                {pickLocaleText({
                  tr: `Aktif görüntüden ilk ${Math.min(SAMPLE_PREVIEW_LIMIT, detections.length)} örnek:`,
                  en: `First ${Math.min(SAMPLE_PREVIEW_LIMIT, detections.length)} samples from active pass:`,
                  el: `Πρώτα ${Math.min(SAMPLE_PREVIEW_LIMIT, detections.length)} δείγματα από τη διέλευση:`,
                  fr: `${Math.min(SAMPLE_PREVIEW_LIMIT, detections.length)} premiers échantillons du passage actif :`,
                })}
              </span>
              <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                {detections.slice(0, SAMPLE_PREVIEW_LIMIT).map((d) => (
                  <li key={`sample-${d.id}`} style={{ paddingBlock: 2 }}>
                    {objectLabel} · {d.lat.toFixed(4)}°, {d.lon.toFixed(4)}° · {formatUtcStamp(d.sceneUtc)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
