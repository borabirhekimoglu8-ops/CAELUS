import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';

import { NightLightsAttributionBadge } from '../components/map/NightLightsAttributionBadge';

const meta = {
  title: 'Harita/Gece şehir ışıkları rozeti',
  component: NightLightsAttributionBadge,
  args: {
    onToggle: fn(),
  },
} satisfies Meta<typeof NightLightsAttributionBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ActiveNight: Story = {
  args: { eligible: true, active: true },
};

export const ToggledOff: Story = {
  args: { eligible: true, active: false },
};
