import type { Meta, StoryObj } from '@storybook/react-vite';

import { FuelEmissionsPanel } from '../components/emissions/FuelEmissionsDrawer';

/**
 * Prompt 27 (Part A.6): fuel and emissions panel. The amounts below are what a user would type in;
 * they are labelled as Storybook inputs and never shown in the app.
 */
const meta = {
  title: 'Emissions/FuelEmissionsPanel',
  component: FuelEmissionsPanel,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof FuelEmissionsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: { initialYear: 2026 } };

export const FuelOnly: Story = {
  args: {
    initialYear: 2026,
    initialRows: [
      { fuel: 'HFO', tonnes: '420' },
      { fuel: 'MDO_MGO', tonnes: '35' },
    ],
  },
};

export const WithCii: Story = {
  args: {
    initialYear: 2026,
    initialDistanceNm: '18500',
    initialShipType: 'bulk_carrier',
    initialCapacity: '52000',
    initialRows: [
      { fuel: 'HFO', tonnes: '1650' },
      { fuel: 'MDO_MGO', tonnes: '120' },
    ],
  },
};
