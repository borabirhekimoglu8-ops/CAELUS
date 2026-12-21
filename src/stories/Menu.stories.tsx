import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { PrimaryNavigationRail } from '../components/layout/PrimaryNavigationRail';
import { STORY_SHIP } from './fixtures';

const meta = {
  title: 'Menü/Ana menü',
  component: PrimaryNavigationRail,
  args: {
    activeDomain: 'globe',
    expanded: true,
    onToggleExpanded: fn(),
    onSelectDomain: fn(),
    newMenuEnabled: true,
    menuPersona: 'fleet_manager',
  },
  decorators: [
    (Story) => (
      <div style={{ height: 720, display: 'flex' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PrimaryNavigationRail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Expanded: Story = {};

export const Collapsed: Story = { args: { expanded: false } };

export const WithBadgesAndSelectedShip: Story = {
  args: {
    menuPersona: 'captain',
    badgeCounts: { fleetCount: 2, activeVoyageCount: 3, openIngestCount: 0, warningCount: 1 },
    selectedShip: { imo: STORY_SHIP.imo, name: STORY_SHIP.name },
    onShipShortcutCerts: fn(),
    onShipShortcutRoute: fn(),
    onShipShortcutTwin: fn(),
  },
};

/** Empty state: no fleet yet, nothing pinned, nothing visited. */
export const EmptyMenu: Story = {
  args: {
    badgeCounts: { fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 },
    favourites: [],
    recents: [],
    selectedShip: null,
  },
};
