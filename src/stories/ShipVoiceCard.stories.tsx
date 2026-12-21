import type { Meta, StoryObj } from '@storybook/react-vite';

import { ShipVoiceCard } from '../components/fleet/ShipVoiceCard';

/** Prompt 27 (Part B.1). A ship with no records: the card says there is nothing to say. */
const meta = {
  title: 'Fleet/ShipVoiceCard',
  component: ShipVoiceCard,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof ShipVoiceCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NothingToSay: Story = { args: { loadCertificates: () => [], loadLastFix: async () => null } };
