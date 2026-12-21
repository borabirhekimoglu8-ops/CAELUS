import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhotoDamageNote, type PhotoNoteApi } from '../components/fleet/PhotoDamageNote';

/**
 * Prompt 27 (Part A.8). The note text below is a Storybook example typed by hand and labelled as
 * such; the app only shows notes a member confirmed.
 */
const savedExample: PhotoNoteApi = {
  load: async () => ({
    photo_id: 'storybook-photo',
    kind: 'rust',
    note: 'Storybook example: rust streaks under the starboard anchor pocket.',
    drafted_by_model: null,
    confirmed_by: 'storybook-user',
    confirmed_by_name: 'Storybook member',
    confirmed_at: '2026-12-21T10:00:00.000Z',
  }),
  draft: async () => Promise.reject(new Error('NOT_IN_STORYBOOK')),
  save: async () => null,
};

const empty: PhotoNoteApi = {
  load: async () => null,
  draft: async () => Promise.reject(new Error('NOT_IN_STORYBOOK')),
  save: async () => null,
};

const meta = {
  title: 'Fleet/PhotoDamageNote',
  component: PhotoDamageNote,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof PhotoDamageNote>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoNote: Story = { args: { api: empty, canEdit: true } };
export const SavedNoteViewer: Story = { args: { api: savedExample, canEdit: false } };
