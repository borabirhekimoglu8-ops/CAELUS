import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { CanonicalShipPageCard } from '../components/objects/CanonicalShipPageCard';
import { STORY_SHIP } from './fixtures';

const meta = {
  title: 'Gemi/Gemi kartı',
  component: CanonicalShipPageCard,
  args: {
    onFocusTwinStage: fn(),
    onStartVoyage: fn(),
    onAskCore: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 720 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CanonicalShipPageCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A ship whose particulars were entered. Live data (certificates, position) needs the API, so it shows as not available. */
export const WithShip: Story = {
  args: { ship: STORY_SHIP, ownFleetCount: 1, deckLogCount: 0 },
};

/** Empty state: no ship chosen yet. */
export const NoShip: Story = {
  args: { ship: null, ownFleetCount: 0 },
};
