import React, { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { PHOTO_NOTE_KINDS, type PhotoNoteKind, type PhotoNoteRecord } from '../../contracts/photoNote';
import { PHOTO_NOTE_COPY } from '../../domain/fleet/photoNoteCopy';

/** Network calls, injected so the component can be tested and shown in Storybook without a server. */
export interface PhotoNoteApi {
  readonly load: () => Promise<PhotoNoteRecord | null>;
  readonly draft: (locale: string) => Promise<{ kind: PhotoNoteKind; note: string; model: string }>;
  readonly save: (body: { kind: PhotoNoteKind; note: string; drafted_by_model: string | null }) => Promise<PhotoNoteRecord | null>;
}

export interface PhotoDamageNoteProps {
  readonly api: PhotoNoteApi;
  readonly canEdit: boolean;
}

type Editing = { kind: PhotoNoteKind; note: string; model: string | null; fromDraft: boolean };

const btn: React.CSSProperties = { fontSize: '11px', padding: '3px 6px', borderRadius: '0px' };

/**
 * Prompt 27 (Part A.8): a damage or rust note under one ship photo. A member may ask the vision
 * model for a draft; the draft is shown as a draft and saved only when the member confirms it.
 */
export const PhotoDamageNote: React.FC<PhotoDamageNoteProps> = ({ api, canEdit }) => {
  const { locale } = useI18n();
  const copy = PHOTO_NOTE_COPY[locale] ?? PHOTO_NOTE_COPY.en;
  const [note, setNote] = useState<PhotoNoteRecord | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState<'draft' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api
      .load()
      .then((n) => !cancelled && setNote(n))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api]);

  const askDraft = async () => {
    setBusy('draft');
    setError(null);
    try {
      const d = await api.draft(locale);
      setEditing({ kind: d.kind, note: d.note, model: d.model, fromDraft: true });
    } catch {
      setError(copy.draftFailed);
      setEditing({ kind: 'none', note: '', model: null, fromDraft: false });
    } finally {
      setBusy(null);
    }
  };

  const confirm = async () => {
    if (!editing || !editing.note.trim()) return;
    setBusy('save');
    setError(null);
    try {
      setNote(await api.save({ kind: editing.kind, note: editing.note.trim(), drafted_by_model: editing.model }));
      setEditing(null);
    } catch {
      setError(copy.saveFailed);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div data-testid="photo-damage-note" style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: '#D4D4D4' }}>
      <span className="caelus-label-xs">{copy.heading}</span>
      {!editing && note && (
        <div data-testid="photo-damage-note-saved">
          <strong>{copy.kinds[note.kind]}</strong>
          {`: ${note.note}`}
          <div style={{ color: '#A3A3A3' }}>
            {`${copy.confirmedBy}: ${note.confirmed_by_name ?? note.confirmed_by} · ${note.confirmed_at.slice(0, 10)}`}
            {note.drafted_by_model ? ` · ${copy.fromModel}: ${note.drafted_by_model}` : ''}
          </div>
        </div>
      )}
      {!editing && !note && <span style={{ color: '#A3A3A3' }}>{copy.noNote}</span>}

      {editing && (
        <div data-testid="photo-damage-note-editor" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {editing.fromDraft && (
            <span data-testid="photo-damage-note-draft-notice" style={{ color: '#FCD34D' }}>
              {copy.draftNotice}
            </span>
          )}
          <select
            className="caelus-input"
            aria-label={copy.kindLabel}
            data-testid="photo-damage-note-kind"
            value={editing.kind}
            onChange={(e) => setEditing({ ...editing, kind: e.target.value as PhotoNoteKind })}
          >
            {PHOTO_NOTE_KINDS.map((k) => (
              <option key={k} value={k}>
                {copy.kinds[k]}
              </option>
            ))}
          </select>
          <textarea
            className="caelus-input"
            aria-label={copy.noteLabel}
            data-testid="photo-damage-note-text"
            rows={3}
            value={editing.note}
            onChange={(e) => setEditing({ ...editing, note: e.target.value })}
          />
          <div style={{ display: 'flex', gap: '4px' }}>
            <button
              type="button"
              className="caelus-btn-primary"
              data-testid="photo-damage-note-confirm"
              disabled={busy !== null || !editing.note.trim()}
              onClick={() => void confirm()}
              style={btn}
            >
              {copy.confirmButton}
            </button>
            <button type="button" className="caelus-btn-ghost" disabled={busy !== null} onClick={() => setEditing(null)} style={btn}>
              {copy.cancelButton}
            </button>
          </div>
        </div>
      )}

      {canEdit && !editing && (
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          <button type="button" className="caelus-btn-ghost" data-testid="photo-damage-note-draft" disabled={busy !== null} onClick={() => void askDraft()} style={btn}>
            {busy === 'draft' ? copy.drafting : copy.draftButton}
          </button>
          <button
            type="button"
            className="caelus-btn-ghost"
            data-testid="photo-damage-note-write"
            disabled={busy !== null}
            onClick={() => setEditing({ kind: note?.kind ?? 'none', note: note?.note ?? '', model: null, fromDraft: false })}
            style={btn}
          >
            {note ? copy.editButton : copy.writeButton}
          </button>
        </div>
      )}
      {error && (
        <span role="alert" style={{ color: '#F87171' }}>
          {error}
        </span>
      )}
    </div>
  );
};

/** Downscales a stored photo to at most `maxSide` pixels and returns a JPEG data URL for the draft request. */
export async function photoToDraftDataUrl(blob: Blob, maxSide = 1024): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_UNAVAILABLE');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.8);
}
