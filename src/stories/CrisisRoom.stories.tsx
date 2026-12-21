import type { Meta, StoryObj } from '@storybook/react-vite';

import { CrisisRoomPanel } from '../components/crisis/CrisisRoomDrawer';

/** Prompt 27 (Part B.3). Empty crisis room: no incident until the user opens one. */
const meta = {
  title: 'Crisis/CrisisRoomPanel',
  component: CrisisRoomPanel,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof CrisisRoomPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoIncidentYet: Story = { args: { fleet: [], loadPorts: async () => [] } };
