import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { HorizonFrame } from '../components/frame/HorizonFrame';
import type { WorkScreenId } from '../domain/navigation/workScreens';
import { STORY_SHIP } from './fixtures';

const mode = () => ({ on: false, toggle: fn() });

const meta = {
  title: 'Menü/Ana menü',
  component: HorizonFrame,
  args: {
    activeDomain: 'globe',
    inPassage: false,
    page: null,
    badgeCounts: { fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 },
    companyBrand: null,
    current: null,
    persona: 'fleet_manager',
    ship: null,
    voyage: null,
    recents: [],
    hidden: new Set<WorkScreenId>(),
    redaction: mode(),
    board: mode(),
    bridgeNight: mode(),
    exportHandlers: {
      onPrintA4: fn(),
      onPrintAuthority: fn(),
      onCopySummary: fn(),
      onOpenStudio3d: fn(),
    },
    onOpen: fn(),
    onRecent: fn(),
    onShipPapers: fn(),
    onShipRoute: fn(),
    onSearch: fn(),
    onAsk: fn(),
    onHome: fn(),
    onPlace: fn(),
    onEmergency: fn(),
  },
  decorators: [
    (Story) => (
      <div className="hf-root" style={{ position: 'relative', height: 220, background: '#04101a' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HorizonFrame>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithBadgesAndSelectedShip: Story = {
  args: {
    activeDomain: 'fleet',
    current: 'fleet',
    persona: 'captain',
    badgeCounts: { fleetCount: 2, activeVoyageCount: 3, openIngestCount: 0, warningCount: 1 },
    ship: { imo: STORY_SHIP.imo, name: STORY_SHIP.name },
    voyage: 'TRSEF → GRSMI',
  },
};

/** Empty state: no fleet yet, nothing pinned, nothing visited. */
export const EmptyMenu: Story = {
  args: {
    badgeCounts: { fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 },
    recents: [],
    ship: null,
  },
};
