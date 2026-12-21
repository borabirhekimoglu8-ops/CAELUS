import type { Meta, StoryObj } from '@storybook/react-vite';

import { ShipCollabPanel, type ShipCollabApi } from '../components/fleet/ShipCollabPanel';

/** Prompt 27 (Part A.9). An empty ship: the app only shows messages and tasks members wrote. */
const emptyShip: ShipCollabApi = {
  myUserId: async () => null,
  members: async () => [],
  messages: async () => [],
  postMessage: async () => [],
  deleteMessage: async () => [],
  tasks: async () => [],
  createTask: async () => [],
  setTaskStatus: async () => [],
  activity: async () => [],
};

const meta = {
  title: 'Fleet/ShipCollabPanel',
  component: ShipCollabPanel,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof ShipCollabPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyShipManager: Story = { args: { api: emptyShip, canManageTasks: true, canModerate: true } };
export const EmptyShipViewer: Story = { args: { api: emptyShip, canManageTasks: false, canModerate: false } };
