import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { PhotoDamageNote, type PhotoNoteApi } from '../../src/components/fleet/PhotoDamageNote';
import type { PhotoNoteRecord } from '../../src/contracts/photoNote';

afterEach(() => cleanup());

const SAVED: PhotoNoteRecord = {
  photo_id: 'pho_1',
  kind: 'rust',
  note: 'Rust under the anchor pocket.',
  drafted_by_model: '@cf/google/gemma-4-26b-a4b-it',
  confirmed_by: 'usr_1',
  confirmed_by_name: 'Owner One',
  confirmed_at: '2026-12-21T10:00:00.000Z',
};

function apiWith(overrides: Partial<PhotoNoteApi> = {}): PhotoNoteApi {
  return {
    load: vi.fn(async () => null),
    draft: vi.fn(async () => ({ kind: 'damage' as const, note: 'Dent on the bulwark.', model: '@cf/google/gemma-4-26b-a4b-it' })),
    save: vi.fn(async (b) => ({ ...SAVED, kind: b.kind, note: b.note, drafted_by_model: b.drafted_by_model })),
    ...overrides,
  };
}

describe('PhotoDamageNote (Prompt 27 A.8)', () => {
  it('shows a model draft as a draft and saves nothing until confirmed', async () => {
    const api = apiWith();
    render(
      <I18nProvider initialLocale="en">
        <PhotoDamageNote api={api} canEdit />
      </I18nProvider>
    );
    fireEvent.click(screen.getByTestId('photo-damage-note-draft'));
    await waitFor(() => expect(screen.getByTestId('photo-damage-note-draft-notice')).toBeInTheDocument());
    expect((screen.getByTestId('photo-damage-note-text') as HTMLTextAreaElement).value).toBe('Dent on the bulwark.');
    expect(api.save).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('photo-damage-note-text'), { target: { value: 'Dent on the starboard bulwark, about 40 cm.' } });
    fireEvent.click(screen.getByTestId('photo-damage-note-confirm'));
    await waitFor(() => expect(screen.getByTestId('photo-damage-note-saved')).toBeInTheDocument());
    expect(api.save).toHaveBeenCalledWith({ kind: 'damage', note: 'Dent on the starboard bulwark, about 40 cm.', drafted_by_model: '@cf/google/gemma-4-26b-a4b-it' });
  });

  it('lets the member write the note when no draft can be made', async () => {
    const api = apiWith({ draft: vi.fn(async () => Promise.reject(new Error('NO_READING'))) });
    render(
      <I18nProvider initialLocale="en">
        <PhotoDamageNote api={api} canEdit />
      </I18nProvider>
    );
    fireEvent.click(screen.getByTestId('photo-damage-note-draft'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('No draft could be made'));
    expect(screen.queryByTestId('photo-damage-note-draft-notice')).toBeNull();
    expect((screen.getByTestId('photo-damage-note-confirm') as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the saved note with who confirmed it, read-only for viewers', async () => {
    render(
      <I18nProvider initialLocale="en">
        <PhotoDamageNote api={apiWith({ load: async () => SAVED })} canEdit={false} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('photo-damage-note-saved').textContent).toContain('Owner One'));
    expect(screen.queryByTestId('photo-damage-note-draft')).toBeNull();
  });
});
