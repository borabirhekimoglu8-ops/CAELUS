import type { Meta, StoryObj } from '@storybook/react-vite';

import { ArTableViewer } from '../components/ar/ArTableViewer';

/**
 * Prompt 27 (Part B.7). In the app the buffer is the ship's own studio GLB; Storybook has none, so
 * this story shows the "could not be opened" state and the device's AR support line.
 */
const meta = {
  title: 'AR/ArTableViewer',
  component: ArTableViewer,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ArTableViewer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoModelFile: Story = {
  args: { glbBuffer: new ArrayBuffer(8), loaMeters: null, vesselName: 'Storybook', onClose: () => undefined },
};
