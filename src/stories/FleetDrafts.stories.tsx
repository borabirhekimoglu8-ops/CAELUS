import type { Meta, StoryObj } from '@storybook/react-vite';

import { FleetDraftsPanel, type FleetDraftsApi } from '../components/fleet/FleetDraftsPanel';

/**
 * Prompt 27 (Part B.2 / 24.2): the review list as a fresh company sees it: no ships, no
 * certificates, no AIS sightings, so nothing is prepared. No fleet is invented for the story.
 */
const emptyCompany: FleetDraftsApi = {
  list: async () => [],
  submit: async () => ({ drafts: [], added: 0 }),
  decide: async () => [],
  ships: async () => [],
  certificates: () => [],
  sightings: async () => [],
  portCalls: async () => [],
  knownPorts: async () => new Set<string>(),
};

const meta = {
  title: 'Fleet/FleetDraftsPanel',
  component: FleetDraftsPanel,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof FleetDraftsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FleetManagerNothingToPrepare: Story = { args: { api: emptyCompany, role: 'fleet_manager' } };
export const ViewerReadOnly: Story = { args: { api: emptyCompany, role: 'viewer' } };
