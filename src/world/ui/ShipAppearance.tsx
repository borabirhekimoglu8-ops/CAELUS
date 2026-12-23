/**
 * What this ship really looks like, as far as is known: its photo, its own 3D model, and a plain
 * line saying what the drawing on the sea is based on.
 */
import { useEffect, useRef, useState } from 'react';
import { pickLocaleText } from '../../i18n/activeLocale';
import { buildOwnModel, chooseOwnPhoto, keepOwnModel, readOwnModel, type BuildRequest, type BuildStage, type NoPhoto, type OwnModel } from '../../naval/realShip/ownModel';
import { aisTypeText, missingFacts, shipLook } from '../../naval/realShip/shipLook';
import type { AgentShipPhoto } from '../../data/vesselPhotoAgentClient';
import { fetchShipPhoto, type ShipPhoto } from '../data/shipPhoto';
import type { StageShip } from '../data/ships';

const STAGES: Record<BuildStage, { tr: string; en: string }> = {
  photos: { tr: 'Fotoğraflar alınıyor…', en: 'Fetching the photos…' },
  segmenting: { tr: 'Gemi fotoğraftan ayrılıyor…', en: 'Cutting the ship out of the photo…' },
  depth: { tr: 'Fotoğrafın derinliği okunuyor…', en: 'Reading the depth of the photo…' },
  building: { tr: 'Model kuruluyor…', en: 'Building the model…' },
};

const BUTTON = { background: 'transparent', color: 'var(--sea-text)', border: '1px solid var(--sea-live)', borderRadius: 0, padding: '6px 10px', fontSize: 14, cursor: 'pointer' } as const;

/** Building a model takes the person twice: to say where the bow is, and to accept the result. */
type Work =
  | { readonly step: 'idle'; readonly failed?: NoPhoto | 'FAILED' }
  | { readonly step: 'busy'; readonly stage: BuildStage }
  | { readonly step: 'bow'; readonly photo: AgentShipPhoto; readonly url: string }
  | { readonly step: 'review' };

export function ShipAppearance({ ship, imo, model, onModel }: { ship: StageShip; imo: string | null; model: OwnModel | null; onModel: (model: OwnModel | null) => void }) {
  // `null` while it is on its way.
  const [photo, setPhoto] = useState<ShipPhoto | null>(null);
  const [work, setWork] = useState<Work>({ step: 'idle' });
  const alive = useRef(true);
  const name = ship.name === `MMSI ${ship.mmsi}` ? null : ship.name;

  useEffect(() => {
    if (!imo) return;
    const abort = new AbortController();
    void fetchShipPhoto(imo, name, abort.signal).then((next) => !abort.signal.aborted && setPhoto(next));
    void readOwnModel(imo).then((next) => !abort.signal.aborted && next && onModel(next));
    return () => {
      abort.abort();
      onModel(null);
    };
  }, [imo, name, onModel]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const bowUrl = work.step === 'bow' ? work.url : null;
  useEffect(() => () => void (bowUrl && URL.revokeObjectURL(bowUrl)), [bowUrl]);

  const missing = missingFacts(ship);
  const look = shipLook(ship, model !== null);
  const { lengthM, beamM } = ship;

  const request: BuildRequest | null =
    imo && lengthM !== null && beamM !== null ? { imo, name: name ?? `IMO ${imo}`, lengthM, beamM, draughtM: ship.draughtM, type: aisTypeText(ship.shipType)?.en ?? null } : null;
  /** Another ship may be on show by the time a step ends. */
  const run = async (task: (onStage: (stage: BuildStage) => void) => Promise<Work>) => {
    const next = await task((stage) => alive.current && setWork({ step: 'busy', stage })).catch((error): Work => {
      console.warn('[real-ship]', error);
      return { step: 'idle', failed: 'FAILED' };
    });
    if (alive.current) setWork(next);
  };
  const choose = (r: BuildRequest) =>
    run(async (onStage) => {
      const chosen = await chooseOwnPhoto(r, onStage);
      return typeof chosen === 'string' ? { step: 'idle', failed: chosen } : { step: 'bow', photo: chosen, url: URL.createObjectURL(chosen.blob) };
    });
  const build = (r: BuildRequest, from: AgentShipPhoto, bow: 'left' | 'right') =>
    run(async (onStage) => {
      const built = await buildOwnModel(r, from, bow, onStage);
      if (!built) return { step: 'idle', failed: 'FAILED' };
      if (alive.current) onModel(built);
      return { step: 'review' };
    });

  const quiet = { color: 'var(--sea-quiet)' } as const;
  return (
    <div data-testid="world-stage-ship-look" data-look={look} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {photo?.status === 'found' && (
        <figure style={{ margin: 0 }}>
          <img
            src={photo.photo.src}
            srcSet={photo.photo.srcSet ?? undefined}
            sizes="336px"
            alt={pickLocaleText({ tr: `${ship.name} gemisinin fotoğrafı`, en: `Photo of ${ship.name}` })}
            style={{ display: 'block', width: '100%', maxHeight: 200, objectFit: 'cover' }}
          />
          <figcaption style={quiet}>
            {photo.photo.credit}
            {photo.photo.pageUrl && (
              <>
                {' · '}
                <a href={photo.photo.pageUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--sea-live)' }}>
                  {pickLocaleText({ tr: 'Kaynak', en: 'Source' })}
                </a>
              </>
            )}
            {' · '}
            {pickLocaleText({ tr: 'IMO numarasıyla eşleşti; geminin adı ve boyası sonradan değişmiş olabilir.', en: 'Matched by IMO number; the name and paint may have changed since.' })}
          </figcaption>
        </figure>
      )}
      {(!imo || (photo && photo.status !== 'found')) && (
        <span data-testid="world-stage-ship-photo-missing" style={quiet}>
          {!imo
            ? pickLocaleText({ tr: 'Fotoğraf: IMO numarası bilinmediği için aranamadı.', en: 'Photo: not searched, the IMO number is unknown.' })
            : photo?.status === 'none'
              ? pickLocaleText({ tr: 'Fotoğraf: açık kaynaklarda bu gemiye ait bulunamadı.', en: 'Photo: none of this ship found in open sources.' })
              : pickLocaleText({ tr: 'Fotoğraf: şu an okunamadı.', en: 'Photo: could not be read right now.' })}
        </span>
      )}
      <span data-testid="world-stage-ship-basis" style={quiet}>
        {look === 'model'
          ? pickLocaleText({
              tr: `Denizdeki model bu geminin kendi fotoğrafından kuruldu${model?.credit ? ` (${model.credit})` : ''}. Yükseklikler fotoğraftan tahmindir; fotoğrafta görünmeyen yüz, görünenin aynası olabilir.`,
              en: `The model on the sea is built from this ship’s own photo${model?.credit ? ` (${model.credit})` : ''}. Heights are estimated from the photo; a side it does not show may mirror the one it does.`,
            })
          : look === 'outline'
            ? pickLocaleText({
                tr: `Denizdeki çizim geminin bildirdiği boy ve endir: ${lengthM} × ${beamM} m. Güvertesi ve yüksekliği bilinmediği için çizilmedi.`,
                en: `The outline on the sea is the reported length and beam: ${lengthM} × ${beamM} m. Its decks and height are unknown, so they are not drawn.`,
              })
            : pickLocaleText({
                tr: `Gemi çizilmedi, yalnız konumu işaretli: ${missing.includes('size') ? 'boyu ya da eni' : 'baş yönü'} bilinmiyor.`,
                en: `The ship is not drawn, only its position is marked: its ${missing.includes('size') ? 'length or beam' : 'heading'} is unknown.`,
              })}
      </span>
      {look === 'outline' && photo?.status === 'found' && request && (work.step === 'idle' || work.step === 'busy') && (
        <button type="button" data-testid="world-stage-ship-build" disabled={work.step === 'busy'} onClick={() => void choose(request)} style={{ ...BUTTON, alignSelf: 'flex-start' }}>
          {pickLocaleText(work.step === 'busy' ? STAGES[work.stage] : { tr: 'Fotoğrafından 3D model kur', en: 'Build a 3D model from its photo' })}
        </button>
      )}
      {work.step === 'bow' && request && (
        <div data-testid="world-stage-ship-bow" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <img src={work.url} alt={pickLocaleText({ tr: 'Modelin kurulacağı fotoğraf', en: 'The photo the model is built from' })} style={{ display: 'block', width: '100%' }} />
          <span style={quiet}>{work.photo.credit}</span>
          <span>{pickLocaleText({ tr: 'Geminin başı bu fotoğrafta hangi tarafta?', en: 'Which side is the bow on in this photo?' })}</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => void build(request, work.photo, 'left')} style={BUTTON}>{pickLocaleText({ tr: 'Solda', en: 'Left' })}</button>
            <button type="button" onClick={() => void build(request, work.photo, 'right')} style={BUTTON}>{pickLocaleText({ tr: 'Sağda', en: 'Right' })}</button>
            <button type="button" onClick={() => setWork({ step: 'idle' })} style={{ ...BUTTON, borderColor: 'var(--sea-coast)' }}>{pickLocaleText({ tr: 'Vazgeç', en: 'Cancel' })}</button>
          </div>
        </div>
      )}
      {work.step === 'review' && model && (
        <div data-testid="world-stage-ship-review" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span>{pickLocaleText({ tr: 'Model fotoğraftaki gemiye benziyor mu?', en: 'Does the model look like the ship in the photo?' })}</span>
          <button
            type="button"
            onClick={() => {
              void keepOwnModel(model);
              setWork({ step: 'idle' });
            }}
            style={BUTTON}
          >
            {pickLocaleText({ tr: 'Evet, sakla', en: 'Yes, keep it' })}
          </button>
          <button
            type="button"
            onClick={() => {
              onModel(null);
              setWork({ step: 'idle' });
            }}
            style={{ ...BUTTON, borderColor: 'var(--sea-coast)' }}
          >
            {pickLocaleText({ tr: 'Hayır, kaldır', en: 'No, remove it' })}
          </button>
        </div>
      )}
      {work.step === 'idle' && work.failed && (
        <span role="alert">
          {work.failed === 'NO_SIDE_VIEW'
            ? pickLocaleText({ tr: 'Model kurulmadı: bulunan fotoğraflar gemiyi yandan göstermiyor, şekli uydurma olurdu.', en: 'No model was built: the photos found do not show the ship from the side, so its shape would be invented.' })
            : pickLocaleText({ tr: 'Model kurulamadı: fotoğraflar okunamadı.', en: 'No model could be built: the photos could not be read.' })}
        </span>
      )}
    </div>
  );
}
