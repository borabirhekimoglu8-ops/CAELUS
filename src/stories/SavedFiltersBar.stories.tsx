import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { SavedFiltersBar } from '../components/filters/SavedFiltersBar';
import { MAX_SAVED_FILTERS_PER_USER, type SavedFilterRecord } from '../contracts/savedFiltersApi';

const FIXTURE_FILTERS: readonly SavedFilterRecord[] = [
  {
    id: 'flt_story_1',
    user_id: 'usr_story_1',
    screen: 'straits',
    name: 'Istanbul queue (Storybook fixture)',
    query: { straitId: 'istanbul', roleFilter: 'queue', query: '' },
    created_utc: '2026-12-15T08:50:00Z',
  },
  {
    id: 'flt_story_2',
    user_id: 'usr_story_1',
    screen: 'straits',
    name: 'Canakkale transit (Storybook fixture)',
    query: { straitId: 'canakkale', roleFilter: 'transit', query: 'tanker' },
    created_utc: '2026-12-15T08:40:00Z',
  },
];

const meta = {
  title: 'Filtreler/Kayıtlı filtre çubuğu',
  component: SavedFiltersBar,
  args: {
    screen: 'straits',
    currentQuery: { straitId: 'istanbul', roleFilter: 'all', query: '' },
    onApply: fn(),
  },
} satisfies Meta<typeof SavedFiltersBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithFilters: Story = {
  args: {
    initialState: { filters: FIXTURE_FILTERS, totalCount: 2 },
  },
};

export const EmptyState: Story = {
  args: {
    initialState: { filters: [], totalCount: 0 },
  },
};

export const LimitReached: Story = {
  args: {
    initialState: { filters: FIXTURE_FILTERS, totalCount: MAX_SAVED_FILTERS_PER_USER },
  },
};

export const SignedOut: Story = {
  args: {
    initialState: { filters: [], totalCount: 0, signedOut: true },
  },
};
