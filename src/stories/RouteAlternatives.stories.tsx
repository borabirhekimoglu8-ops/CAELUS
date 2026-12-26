import type { Meta, StoryObj } from '@storybook/react-vite';

import { RouteAlternativesPanel, type RouteComputer } from '../components/routing/RouteAlternativesDrawer';
import { getPortByUnlocode } from '../data/portsRegistry';
import { readCoastline } from '../domain/coast/coastline';
import { computeMaritimeSeaRoute } from '../routing/maritimeSeaRouter';

/** Prompt 27 (Part A.7): routes come from the real sea router; no rule-check verdict is faked here. */
const realRouter: RouteComputer = async (origin, destination, speed, options) => {
  await readCoastline();
  return computeMaritimeSeaRoute(origin, destination, speed, options);
};

const meta = {
  title: 'Routing/RouteAlternativesPanel',
  component: RouteAlternativesPanel,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof RouteAlternativesPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NeedPorts: Story = {
  args: { origin: null, destination: null, speedKnots: 14, vessel: null },
};

export const RotterdamToSingaporeNotChecked: Story = {
  args: {
    origin: getPortByUnlocode('NLRTM') ?? null,
    destination: getPortByUnlocode('SGSIN') ?? null,
    speedKnots: 14,
    vessel: null,
    compute: realRouter,
  },
};
