import type { Meta, StoryObj } from '@storybook/react-vite';

import { CaptainVoiceMode } from '../components/bridge/CaptainVoiceMode';

/** Prompt 27 (Part B.4). Telemetry with every value unknown: answers say "unknown". */
const meta = {
  title: 'Bridge/CaptainVoiceMode',
  component: CaptainVoiceMode,
  parameters: { layout: 'padded', backgrounds: { default: 'dark' } },
} satisfies Meta<typeof CaptainVoiceMode>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllUnknown: Story = {
  args: {
    telemetry: {
      vesselName: null, vesselImo: null, corridorLabel: null, distanceLabel: null, speedLabel: null, courseDeg: null,
      windLabel: null, waveLabel: null, visibilityLabel: null, ukcMarginLabel: null, nextPortLabel: null,
      clockLabel: '00:00', clockZoneLabel: 'UTC', weatherObservedLabel: null, weatherSourceLabel: null, activeAlertCount: 0, topAlertHeadline: null,
    },
  },
};
