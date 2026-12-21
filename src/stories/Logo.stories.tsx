import type { Meta, StoryObj } from '@storybook/react-vite';

import { CaelusBrandMark } from '../components/CaelusBrandMark';
import { OceanSceneSvgStage } from '../components/ocean/OceanSceneSvgStage';

const meta = {
  title: 'Marka/Logo',
  component: CaelusBrandMark,
  args: { variant: 'header' },
} satisfies Meta<typeof CaelusBrandMark>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Static logo in the top bar. */
export const Header: Story = { args: { variant: 'header' } };

/** Static logo at the top of the side rail, in the three ECDIS lighting modes. */
export const RailDay: Story = { args: { variant: 'rail', lightingMode: 'day' } };
export const RailDusk: Story = { args: { variant: 'rail', lightingMode: 'dusk' } };
export const RailNight: Story = { args: { variant: 'rail', lightingMode: 'night' } };

/** Animated emblem over the ocean scene, as in the opening (moves unless reduced motion is on). */
export const Animated: Story = {
  render: () => (
    <div style={{ width: 640, height: 400, position: 'relative' }}>
      <OceanSceneSvgStage showEmblem emblemSizePx={140} />
    </div>
  ),
};

/** The same emblem with reduced motion: no movement. */
export const AnimatedReducedMotion: Story = {
  render: () => (
    <div style={{ width: 640, height: 400, position: 'relative' }}>
      <OceanSceneSvgStage showEmblem emblemSizePx={140} forceReducedMotion />
    </div>
  ),
};
