import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Camera, Plus, Ship, Star, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { companyApi, type ApiShip, type ApiShipPhoto } from '../../data/companyApi';
import {
  SHIP_FIELDS,
  SHIP_PHOTO_VIEWS,
  SHIP_STATUSES,
  isValidImo,
  roleAtLeast,
  type CompanyRole,
  type FieldSource,
  type ShipFieldSpec,
  type ShipPhotoView,
} from '../../domain/company/shipFields';
import { describeApiError, useCompanyCopy } from './CompanyWorkspace';
import { loadAllShipCertificates, loadShipCertificates } from '../../data/browserCertificateStore';
import { downloadBytes, MIME } from '../../exports/download';
import { VesselIdentityReplySchema } from '../../contracts/vesselIdentity';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import { PhotoDamageNote, photoToDraftDataUrl, type PhotoNoteApi } from '../../components/fleet/PhotoDamageNote';
import { ShipVoiceCard } from '../../components/fleet/ShipVoiceCard';
import { fetchAisVesselTrack } from '../../contracts/aisHistory';
import { ShipCollabPanel, type ShipCollabApi } from '../../components/fleet/ShipCollabPanel';

/**
 * Manually entered fleet of the active company: every particular down to the photos.
 * Typing an IMO offers the official record (Wikidata / USCG PSIX / Digitraffic) as a prefill;
 * each field remembers whether it came from that record or was typed by a member.
 */

type Labels = Record<string, string>;

const L: Record<'tr' | 'en', { title: string; add: string; empty: string; save: string; cancel: string; edit: string; del: string; confirmDel: string;
  official: string; manual: string; lookup: string; lookingUp: string; useOfficial: string; noOfficial: string; photos: string; addPhoto: string; view: string; caption: string;
  primary: string; makePrimary: string; open: string; readOnly: string; card: string; groups: Record<ShipFieldSpec['group'], string>; fields: Labels; views: Record<ShipPhotoView, string>; statuses: Labels; photoCount: string; }> = {
  tr: {
    title: 'Şirket filosu', add: 'Gemi ekle', empty: 'İlk gemini 30 saniyede ekle — IMO numarasını girin, açık resmi kayıtlar otomatik dolsun.', save: 'Kaydet', cancel: 'Vazgeç', edit: 'Düzenle',
    del: 'Sil', confirmDel: 'Gemi ve tüm fotoğrafları silinsin mi?', official: 'resmi', manual: 'elle', lookup: 'IMO ile resmi kaydı getir', lookingUp: 'Resmi kayıt aranıyor…',
    useOfficial: 'Boş alanları resmi kayıttan doldur', noOfficial: 'Bu IMO için açık resmi kayıt bulunamadı, bilgileri elle girin.', photos: 'Fotoğraflar', addPhoto: 'Fotoğraf yükle',
    view: 'Açı', caption: 'Açıklama', primary: 'Ana fotoğraf', makePrimary: 'Ana yap', open: 'Stüdyoda aç', card: 'Tek sayfa kart (PDF)', readOnly: 'Rolünüz izleyici: filoyu görebilir, değiştiremezsiniz.', photoCount: 'fotoğraf',
    groups: { identity: 'Kimlik ve sicil', dimensions: 'Boyutlar', capacity: 'Tonaj ve kapasite', machinery: 'Makine ve gövde', commercial: 'Sahiplik ve notlar' },
    fields: { imo: 'IMO no', name: 'Gemi adı', mmsi: 'MMSI', call_sign: 'Çağrı işareti', flag_iso2: 'Bayrak (ISO)', port_of_registry: 'Sicil limanı', ship_type: 'Gemi tipi', class_society: 'Klas kuruluşu', status: 'Durum', builder: 'Tersane', yard_number: 'Tersane inşa no', build_year: 'İnşa yılı',
      loa_m: 'Tam boy (LOA)', lbp_m: 'Dikmeler arası boy (LBP)', beam_m: 'Genişlik', depth_m: 'Derinlik', draft_m: 'Su çekimi', air_draft_m: 'Hava çekimi', gross_tonnage: 'Gros ton (GT)', net_tonnage: 'Net ton (NT)', deadweight_t: 'DWT',
      teu: 'TEU', passengers: 'Yolcu', crew: 'Mürettebat', cars: 'Araç', lane_meters: 'Şerit metresi', main_engine: 'Ana makine', engine_power_kw: 'Makine gücü', service_speed_kn: 'Servis hızı', max_speed_kn: 'Azami hız', hull_material: 'Gövde malzemesi', ice_class: 'Buz klası',
      registered_owner: 'Kayıtlı donatan', ship_manager: 'Gemi işletmecisi', pi_club: 'P&I kulübü', notes: 'Notlar' },
    views: { starboard: 'Sancak (sağ)', port: 'İskele (sol)', bow: 'Baş', stern: 'Kıç', aerial: 'Havadan', bridge: 'Köprüüstü', other: 'Diğer' },
    statuses: { active: 'Aktif', laid_up: 'Bağlı', under_construction: 'İnşa halinde', sold: 'Satıldı' },
  },
  en: {
    title: 'Company fleet', add: 'Add ship', empty: 'Add your first ship in 30 seconds — enter the IMO number to auto-fill official records.', save: 'Save', cancel: 'Cancel', edit: 'Edit',
    del: 'Delete', confirmDel: 'Delete this ship and all of its photos?', official: 'official', manual: 'manual', lookup: 'Fetch the official record by IMO', lookingUp: 'Looking up the official record…',
    useOfficial: 'Fill empty fields from the official record', noOfficial: 'No open official record for this IMO; enter the details by hand.', photos: 'Photos', addPhoto: 'Upload photo',
    view: 'View', caption: 'Caption', primary: 'Main photo', makePrimary: 'Make main', open: 'Open in studio', card: 'One-page card (PDF)', readOnly: 'Your role is viewer: you can see the fleet but not change it.', photoCount: 'photos',
    groups: { identity: 'Identity and registry', dimensions: 'Dimensions', capacity: 'Tonnage and capacity', machinery: 'Machinery and hull', commercial: 'Ownership and notes' },
    fields: { imo: 'IMO no', name: 'Ship name', mmsi: 'MMSI', call_sign: 'Call sign', flag_iso2: 'Flag (ISO)', port_of_registry: 'Port of registry', ship_type: 'Ship type', class_society: 'Class society', status: 'Status', builder: 'Builder', yard_number: 'Yard number', build_year: 'Year built',
      loa_m: 'Length overall (LOA)', lbp_m: 'Length between perpendiculars', beam_m: 'Beam', depth_m: 'Depth', draft_m: 'Draught', air_draft_m: 'Air draught', gross_tonnage: 'Gross tonnage (GT)', net_tonnage: 'Net tonnage (NT)', deadweight_t: 'Deadweight',
      teu: 'TEU', passengers: 'Passengers', crew: 'Crew', cars: 'Cars', lane_meters: 'Lane metres', main_engine: 'Main engine', engine_power_kw: 'Engine power', service_speed_kn: 'Service speed', max_speed_kn: 'Max speed', hull_material: 'Hull material', ice_class: 'Ice class',
      registered_owner: 'Registered owner', ship_manager: 'Ship manager', pi_club: 'P&I club', notes: 'Notes' },
    views: { starboard: 'Starboard', port: 'Port side', bow: 'Bow', stern: 'Stern', aerial: 'Aerial', bridge: 'Bridge', other: 'Other' },
    statuses: { active: 'Active', laid_up: 'Laid up', under_construction: 'Under construction', sold: 'Sold' },
  },
};

const GROUPS: ShipFieldSpec['group'][] = ['identity', 'dimensions', 'capacity', 'machinery', 'commercial'];
const btn: React.CSSProperties = { padding: '5px 10px', fontSize: '12px', fontWeight: 700, borderRadius: '0px', whiteSpace: 'nowrap' };
const inputStyle: React.CSSProperties = { fontSize: '12px', borderRadius: '0px', width: '100%', minWidth: 0 };

export interface RegistryShipSelection {
  ship: ApiShip;
  primaryPhoto: Blob | null;
  otherSidePhoto: Blob | null;
}

const SIDE_VIEWS: readonly ShipPhotoView[] = ['starboard', 'port'];

/**
 * Whether a photo just uploaded should become the ship's main photo, the one its 3D model is built
 * from: a side photo becomes main when the ship has no main side photo yet, or when it is a newer
 * photo of the same side. A photo of the other side stays the "other side" of the model.
 */
export function shouldBecomeMainPhoto(photos: readonly ApiShipPhoto[], newPhotoId: string): boolean {
  const fresh = photos.find((p) => p.id === newPhotoId);
  if (!fresh || fresh.is_primary || !SIDE_VIEWS.includes(fresh.view)) return false;
  const main = photos.find((p) => p.is_primary);
  return !main || !SIDE_VIEWS.includes(main.view) || main.view === fresh.view;
}

/** A company ship with its primary photo and, when there is one, the photo of its other side. */
export async function loadRegistryShipSelection(companyId: string, ship: ApiShip): Promise<RegistryShipSelection> {
  let primary: Blob | null = null;
  let other: Blob | null = null;
  try {
    const { photos } = await companyApi.ship(companyId, ship.id);
    const main = photos.find((p) => p.is_primary) ?? photos[0];
    if (main) primary = await companyApi.photoBlob(companyId, ship.id, main.id);
    const opposite = main?.view === 'starboard' ? 'port' : main?.view === 'port' ? 'starboard' : null;
    const o = opposite ? photos.find((p) => p.view === opposite) : undefined;
    if (o) other = await companyApi.photoBlob(companyId, ship.id, o.id);
  } catch {
    // photos are optional for opening a ship
  }
  return { ship, primaryPhoto: primary, otherSidePhoto: other };
}

type Draft = Record<string, string>;

function shipToDraft(ship: ApiShip | null): Draft {
  const d: Draft = {};
  for (const f of SHIP_FIELDS) {
    const v = ship?.[f.key];
    d[f.key] = v === null || v === undefined ? '' : String(v);
  }
  if (!ship) d.status = 'active';
  return d;
}

function ShipForm({
  ship,
  onSaved,
  onCancel,
  companyId,
}: {
  ship: ApiShip | null;
  companyId: string;
  onSaved: (s: ApiShip) => void;
  onCancel: () => void;
}) {
  const { locale } = useI18n();
  const t = locale.startsWith('tr') ? L.tr : L.en;
  const copy = useCompanyCopy();
  const [draft, setDraft] = useState<Draft>(() => shipToDraft(ship));
  const [sources, setSources] = useState<Record<string, FieldSource>>(() => ({ ...ship?.field_sources }));
  const [official, setOfficial] = useState<Record<string, unknown> | null>(null);
  const [lookup, setLookup] = useState<'idle' | 'loading' | 'none'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const imo = draft.imo.replace(/\D/g, '');
  const imoOk = isValidImo(imo);

  const setField = (k: string, v: string) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setSources((s) => ({ ...s, [k]: 'manual' }));
  };

  const fetchOfficial = async () => {
    setLookup('loading');
    setOfficial(null);
    try {
      const res = await fetch(`/api/v1/fleet/imo/${imo}/identity`);
      // Prompt 18.2: only a reply that matches the shared contract fills the form.
      const parsed = res.ok ? VesselIdentityReplySchema.safeParse(await res.json()) : null;
      const data = parsed?.success ? (parsed.data as Record<string, unknown>) : null;
      if (!data || !data.found) {
        setLookup('none');
        return;
      }
      setOfficial(data);
      setLookup('idle');
    } catch {
      setLookup('none');
    }
  };

  const officialValue = (f: ShipFieldSpec): string | null => {
    if (!official || !f.officialKey) return null;
    const raw = official[f.officialKey];
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'number' && f.officialScale) return String(Math.round(raw * f.officialScale * 100) / 100);
    return String(raw);
  };

  const applyOfficial = () => {
    const nextDraft = { ...draft };
    const nextSources = { ...sources };
    for (const f of SHIP_FIELDS) {
      const v = officialValue(f);
      if (v !== null && !nextDraft[f.key]) {
        nextDraft[f.key] = v;
        nextSources[f.key] = 'official';
      }
    }
    setDraft(nextDraft);
    setSources(nextSources);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {};
      for (const f of SHIP_FIELDS) {
        const before = ship ? shipToDraft(ship)[f.key] : '';
        if (!ship || draft[f.key] !== before) payload[f.key] = draft[f.key];
      }
      payload.field_sources = sources;
      const r = ship ? await companyApi.updateShip(companyId, ship.id, payload) : await companyApi.createShip(companyId, payload);
      onSaved(r.ship);
    } catch (e) {
      setError(describeApiError(e, copy));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      data-testid="fleet-ship-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      style={{ display: 'flex', flexDirection: 'column', gap: '8px', border: '1px solid #404040', padding: '10px' }}
    >
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" data-testid="fleet-ship-lookup" className="caelus-btn-ghost" disabled={!imoOk || lookup === 'loading'} onClick={() => void fetchOfficial()} style={btn}>
          {lookup === 'loading' ? t.lookingUp : t.lookup}
        </button>
        {official && (
          <button type="button" data-testid="fleet-ship-apply-official" className="caelus-btn-primary" onClick={applyOfficial} style={btn}>
            {t.useOfficial}
          </button>
        )}
        {official && (
          <span style={{ fontSize: '12px', color: '#34D399' }}>
            {((official.sources as Array<{ id: string }>) ?? []).map((s) => s.id).join(' + ')}
          </span>
        )}
        {lookup === 'none' && <span style={{ fontSize: '12px', color: '#A3A3A3' }}>{t.noOfficial}</span>}
      </div>
      {GROUPS.map((g) => (
        <fieldset key={g} style={{ border: '1px solid #1F1F1F', padding: '8px', margin: 0 }}>
          <legend className="caelus-label-xs" style={{ padding: '0 4px' }}>
            {t.groups[g]}
          </legend>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '6px' }}>
            {SHIP_FIELDS.filter((f) => f.group === g).map((f) => {
              const src = draft[f.key] ? sources[f.key] ?? 'manual' : null;
              const offer = officialValue(f);
              return (
                <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '12px', color: '#A3A3A3', gridColumn: f.key === 'notes' ? '1 / -1' : undefined }}>
                  <span style={{ display: 'flex', justifyContent: 'space-between', gap: '4px' }}>
                    <span>
                      {t.fields[f.key] ?? f.key}
                      {f.unit ? ` (${f.unit})` : ''}
                      {(f.key === 'imo' || f.key === 'name') && ' *'}
                    </span>
                    {src && (
                      <span data-testid={`fleet-ship-source-${f.key}`} style={{ color: src === 'official' ? '#34D399' : '#737373' }}>
                        {src === 'official' ? t.official : t.manual}
                      </span>
                    )}
                  </span>
                  {f.kind === 'status' ? (
                    <select className="caelus-input" value={draft[f.key]} onChange={(e) => setField(f.key, e.target.value)} style={inputStyle}>
                      {SHIP_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {t.statuses[s]}
                        </option>
                      ))}
                    </select>
                  ) : f.key === 'notes' ? (
                    <textarea className="caelus-input" rows={2} value={draft[f.key]} onChange={(e) => setField(f.key, e.target.value)} style={inputStyle} />
                  ) : (
                    <input
                      data-testid={`fleet-ship-field-${f.key}`}
                      className={f.kind === 'text' ? 'caelus-input' : 'caelus-input caelus-telemetry-num'}
                      inputMode={f.kind === 'int' || f.kind === 'imo' || f.kind === 'mmsi' ? 'numeric' : f.kind === 'real' ? 'decimal' : undefined}
                      required={f.key === 'imo' || f.key === 'name'}
                      value={draft[f.key]}
                      placeholder={offer && !draft[f.key] ? offer : undefined}
                      onChange={(e) => setField(f.key, e.target.value)}
                      style={{ ...inputStyle, borderColor: f.key === 'imo' && draft.imo && !imoOk ? '#F87171' : undefined }}
                    />
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      {error && (
        <div role="alert" data-testid="fleet-ship-form-error" style={{ fontSize: '12px', color: '#F87171' }}>
          {error}
        </div>
      )}
      <div style={{ display: 'flex', gap: '6px' }}>
        <button type="submit" disabled={busy || !imoOk || !draft.name.trim()} data-testid="fleet-ship-save" className="caelus-btn-primary" style={btn}>
          {t.save}
        </button>
        <button type="button" className="caelus-btn-ghost" onClick={onCancel} style={btn}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}

/** Prompt 27 (Part A.8): the damage or rust note of one stored photo (behind `photo_damage_note`). */
function PhotoNoteForPhoto({ companyId, shipId, photoId, canEdit }: { companyId: string; shipId: string; photoId: string; canEdit: boolean }) {
  const api = useMemo<PhotoNoteApi>(
    () => ({
      load: async () => (await companyApi.photoNote(companyId, shipId, photoId)).note,
      draft: async (locale) => {
        const blob = await companyApi.photoBlob(companyId, shipId, photoId);
        if (!blob) throw new Error('PHOTO_NOT_FOUND');
        const image = await photoToDraftDataUrl(blob);
        const r = await companyApi.draftPhotoNote(companyId, shipId, photoId, image, locale);
        return { ...r.draft, model: r.model };
      },
      save: async (body) => (await companyApi.savePhotoNote(companyId, shipId, photoId, body)).note,
    }),
    [companyId, shipId, photoId]
  );
  return <PhotoDamageNote api={api} canEdit={canEdit} />;
}

/** Prompt 27 (Part B.1): the ship's own first-person lines (behind `ship_voice`). */
function ShipVoiceForShip({ imo, mmsi }: { imo: string; mmsi: string | null }) {
  const loadCertificates = useCallback(() => loadShipCertificates(imo), [imo]);
  const loadLastFix = useCallback(async () => {
    if (!mmsi || !/^\d{9}$/.test(mmsi)) return null;
    const track = await fetchAisVesselTrack(mmsi, 24);
    return track.points.length > 0 ? track.points[track.points.length - 1] : null;
  }, [mmsi]);
  return <ShipVoiceCard loadCertificates={loadCertificates} loadLastFix={loadLastFix} />;
}

/** Prompt 27 (Part A.9): chat, tasks and activity of one ship (behind `ship_collab`). */
function ShipCollabForShip({ companyId, shipId, canManageTasks, canModerate }: { companyId: string; shipId: string; canManageTasks: boolean; canModerate: boolean }) {
  const api = useMemo<ShipCollabApi>(
    () => ({
      myUserId: async () => (await companyApi.me()).user?.id ?? null,
      members: async () => (await companyApi.members(companyId)).members,
      messages: async () => (await companyApi.shipMessages(companyId, shipId)).messages,
      postMessage: async (body) => (await companyApi.postShipMessage(companyId, shipId, body)).messages,
      deleteMessage: async (id) => (await companyApi.deleteShipMessage(companyId, shipId, id)).messages,
      tasks: async () => (await companyApi.shipTasks(companyId, shipId)).tasks,
      createTask: async (body) => (await companyApi.createShipTask(companyId, shipId, body)).tasks,
      setTaskStatus: async (id, status) => (await companyApi.patchShipTask(companyId, shipId, id, { status })).tasks,
      activity: async () => (await companyApi.activity(companyId, shipId)).entries,
    }),
    [companyId, shipId]
  );
  return <ShipCollabPanel api={api} canManageTasks={canManageTasks} canModerate={canModerate} />;
}

function PhotoManager({
  companyId,
  ship,
  canEdit,
  onChanged,
  onMainPhotoChanged,
}: {
  companyId: string;
  ship: ApiShip;
  canEdit: boolean;
  onChanged: () => void;
  /** The photo the ship's model is built from changed: rebuild the model from it. */
  onMainPhotoChanged: () => void;
}) {
  const { locale } = useI18n();
  const t = locale.startsWith('tr') ? L.tr : L.en;
  const copy = useCompanyCopy();
  const [photos, setPhotos] = useState<ApiShipPhoto[]>([]);
  const photoNotesOn = useMemo(() => readBrowserFeatureFlags().photo_damage_note, []);
  const [view, setView] = useState<ShipPhotoView>('starboard');
  const [caption, setCaption] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void companyApi
      .ship(companyId, ship.id)
      .then((r) => !cancelled && setPhotos(r.photos))
      .catch((e) => !cancelled && setError(describeApiError(e, copy)));
    return () => {
      cancelled = true;
    };
  }, [companyId, ship.id, copy]);

  const act = async (fn: () => Promise<{ photos: ApiShipPhoto[] }>) => {
    setBusy(true);
    setError(null);
    try {
      setPhotos((await fn()).photos);
      onChanged();
    } catch (e) {
      setError(describeApiError(e, copy));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid={`fleet-ship-photos-${ship.imo}`} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <span className="caelus-label-xs">{t.photos}</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '6px' }}>
        {photos.map((p) => (
          <figure key={p.id} style={{ margin: 0, border: `1px solid ${p.is_primary ? '#34D399' : '#262626'}`, padding: '4px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <img src={companyApi.photoUrl(companyId, ship.id, p.id)} alt={`${ship.name} · ${t.views[p.view]}`} loading="lazy" style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover' }} />
            <figcaption style={{ fontSize: '12px', color: '#D4D4D4' }}>
              {t.views[p.view]}
              {p.is_primary ? ` · ${t.primary}` : ''}
              {p.caption ? ` · ${p.caption}` : ''}
            </figcaption>
            {photoNotesOn && <PhotoNoteForPhoto companyId={companyId} shipId={ship.id} photoId={p.id} canEdit={canEdit} />}
            {canEdit && (
              <div style={{ display: 'flex', gap: '4px' }}>
                {!p.is_primary && (
                  <button type="button" className="caelus-btn-ghost" disabled={busy} onClick={() =>
                      void act(async () => {
                        const r = await companyApi.updatePhoto(companyId, ship.id, p.id, { is_primary: true });
                        onMainPhotoChanged();
                        return r;
                      })
                    } style={{ ...btn, padding: '3px 6px' }}>
                    <Star size={10} /> {t.makePrimary}
                  </button>
                )}
                <button type="button" className="caelus-btn-ghost" aria-label={t.del} disabled={busy} onClick={() => void act(() => companyApi.deletePhoto(companyId, ship.id, p.id))} style={{ ...btn, padding: '3px 6px' }}>
                  <Trash2 size={10} />
                </button>
              </div>
            )}
          </figure>
        ))}
      </div>
      {canEdit && (
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="caelus-input" aria-label={t.view} value={view} onChange={(e) => setView(e.target.value as ShipPhotoView)} style={{ ...inputStyle, width: '140px' }}>
            {SHIP_PHOTO_VIEWS.map((v) => (
              <option key={v} value={v}>
                {t.views[v]}
              </option>
            ))}
          </select>
          <input className="caelus-input" placeholder={t.caption} value={caption} onChange={(e) => setCaption(e.target.value)} style={{ ...inputStyle, width: 'auto', flex: 1 }} />
          <label className="caelus-btn-primary" style={{ ...btn, cursor: 'pointer', display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
            <Camera size={11} /> {t.addPhoto}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              data-testid={`fleet-ship-photo-input-${ship.imo}`}
              style={{ display: 'none' }}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                void act(async () => {
                  let last: { photos: ApiShipPhoto[] } = { photos };
                  let sidePhotoId: string | null = null;
                  for (const f of files) {
                    const up = await companyApi.uploadPhoto(companyId, ship.id, f, view, caption);
                    last = up;
                    if (SIDE_VIEWS.includes(view)) sidePhotoId = up.photo_id;
                  }
                  setCaption('');
                  if (sidePhotoId) {
                    if (shouldBecomeMainPhoto(last.photos, sidePhotoId)) {
                      last = await companyApi.updatePhoto(companyId, ship.id, sidePhotoId, { is_primary: true });
                    }
                    // a new side photo is modelled straight away, in the studio
                    onMainPhotoChanged();
                  }
                  return last;
                });
              }}
            />
          </label>
        </div>
      )}
      {error && <div role="alert" style={{ fontSize: '12px', color: '#F87171' }}>{error}</div>}
    </div>
  );
}

export const FleetRegistry: React.FC<{
  companyId: string;
  role: CompanyRole;
  selectedShipId: string | null;
  onSelectShip: (sel: RegistryShipSelection) => void;
  onFleetChanged?: (ships: ApiShip[]) => void;
}> = ({ companyId, role, selectedShipId, onSelectShip, onFleetChanged }) => {
  const { locale } = useI18n();
  const t = locale.startsWith('tr') ? L.tr : L.en;
  const copy = useCompanyCopy();
  const [ships, setShips] = useState<ApiShip[]>([]);
  const [editing, setEditing] = useState<ApiShip | 'new' | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canEdit = roleAtLeast(role, 'fleet_manager');
  const shipVoiceOn = useMemo(() => readBrowserFeatureFlags().ship_voice, []);
  const shipCollabOn = useMemo(() => readBrowserFeatureFlags().ship_collab, []);
  const canDelete = roleAtLeast(role, 'admin');

  const reload = useCallback(async () => {
    try {
      const r = await companyApi.ships(companyId);
      setShips(r.ships);
      onFleetChanged?.(r.ships);
    } catch (e) {
      setError(describeApiError(e, copy));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, copy]);

  useEffect(() => {
    setEditing(null);
    setExpanded(null);
    void reload();
  }, [reload]);

  const open = async (ship: ApiShip) => {
    onSelectShip(await loadRegistryShipSelection(companyId, ship));
  };

  const sorted = useMemo(() => [...ships].sort((a, b) => a.name.localeCompare(b.name)), [ships]);

  return (
    <section data-testid="fleet-registry" className="caelus-panel" style={{ padding: '10px', background: '#05080F', border: '1px solid #222222', borderRadius: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
        <span className="caelus-label-xs">
          {t.title} · {ships.length}
        </span>
        {canEdit && editing === null && (
          <button type="button" data-testid="fleet-ship-add" className="caelus-btn-primary" onClick={() => setEditing('new')} style={{ ...btn, display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
            <Plus size={11} /> {t.add}
          </button>
        )}
      </div>
      {!canEdit && <div style={{ fontSize: '12px', color: '#A3A3A3' }}>{t.readOnly}</div>}
      {editing !== null && (
        <ShipForm
          companyId={companyId}
          ship={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={(s) => {
            setEditing(null);
            setExpanded(s.id);
            void reload();
          }}
        />
      )}
      {ships.length === 0 && editing === null && (
        <div data-testid="fleet-registry-empty" style={{ fontSize: '12px', color: '#D4D4D4' }}>
          {t.empty}
        </div>
      )}
      {sorted.map((s) => (
        <div key={s.id} data-testid={`fleet-registry-ship-${s.imo}`} style={{ border: `1px solid ${s.id === selectedShipId ? '#FFFFFF' : '#262626'}`, padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {s.primary_photo_id ? (
              <img src={companyApi.photoUrl(companyId, s.id, s.primary_photo_id)} alt={s.name} style={{ width: 72, height: 48, objectFit: 'cover' }} />
            ) : (
              <div style={{ width: 72, height: 48, border: '1px dashed #404040', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Ship size={16} color="#525252" />
              </div>
            )}
            <div style={{ flex: '1 1 160px', fontSize: '12px', color: '#A3A3A3', lineHeight: 1.5 }}>
              <strong style={{ color: '#FFFFFF', fontSize: '12px' }}>{s.name}</strong> <span className="caelus-telemetry-num">{`IMO ${s.imo}`}</span>
              <div>
                {[s.ship_type, s.flag_iso2, s.loa_m ? `${s.loa_m} × ${s.beam_m ?? '?'} m` : null, s.gross_tonnage ? `${s.gross_tonnage} GT` : null, s.build_year, `${s.photo_count ?? 0} ${t.photoCount}`]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              <button type="button" data-testid={`fleet-registry-open-${s.imo}`} className="caelus-btn-primary" onClick={() => void open(s)} style={btn}>
                {t.open}
              </button>
              <button type="button" className="caelus-btn-ghost" onClick={() => setExpanded(expanded === s.id ? null : s.id)} style={btn}>
                {t.photos}
              </button>
              <button
                type="button"
                data-testid={`fleet-registry-card-${s.imo}`}
                className="caelus-btn-ghost"
                onClick={() =>
                  void (async () => {
                    // Loaded on demand: the PDF builder and its fonts stay out of the main bundle.
                    const { buildShipCardPdf } = await import('../../exports/shipCardPdf');
                    const { browserFontLoader } = await import('../../exports/pdfKit');
                    const bytes = await buildShipCardPdf(
                      {
                        ship: s,
                        fieldLabels: t.fields,
                        certificates: loadAllShipCertificates(),
                        today: new Date().toISOString().slice(0, 10),
                        locale: locale.startsWith('tr') ? 'tr' : 'en',
                      },
                      { fontLoader: browserFontLoader }
                    );
                    downloadBytes(bytes, `CAELUS-${String(s.name).replace(/[^A-Za-z0-9]+/g, '-')}-IMO${s.imo}.pdf`, MIME.pdf);
                  })().catch((e) => setError(e instanceof Error ? e.message : String(e)))
                }
                style={btn}
              >
                {t.card}
              </button>
              {canEdit && (
                <button type="button" className="caelus-btn-ghost" onClick={() => setEditing(s)} style={btn}>
                  {t.edit}
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  className="caelus-btn-ghost"
                  onClick={() => {
                    if (typeof window !== 'undefined' && !window.confirm(t.confirmDel)) return;
                    void companyApi
                      .deleteShip(companyId, s.id)
                      .then(reload)
                      .catch((e) => setError(describeApiError(e, copy)));
                  }}
                  style={btn}
                >
                  {t.del}
                </button>
              )}
            </div>
          </div>
          {expanded === s.id && shipVoiceOn && <ShipVoiceForShip imo={s.imo} mmsi={s.mmsi === null || s.mmsi === undefined ? null : String(s.mmsi)} />}
          {expanded === s.id && <PhotoManager companyId={companyId} ship={s} canEdit={canEdit} onChanged={() => void reload()} onMainPhotoChanged={() => void open(s)} />}
          {expanded === s.id && shipCollabOn && (
            <ShipCollabForShip companyId={companyId} shipId={s.id} canManageTasks={canEdit} canModerate={roleAtLeast(role, 'admin')} />
          )}
        </div>
      ))}
      {error && <div role="alert" style={{ fontSize: '12px', color: '#F87171' }}>{error}</div>}
    </section>
  );
};
