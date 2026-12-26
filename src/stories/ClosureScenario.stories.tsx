import type { Meta, StoryObj } from '@storybook/react-vite';

import { ClosureScenarioPanel, type ScenarioRouteComputer } from '../components/routing/ClosureScenarioPanel';
import { getPortByUnlocode } from '../data/portsRegistry';
import { readCoastline } from '../domain/coast/coastline';
import { computeMaritimeSeaRoute } from '../routing/maritimeSeaRouter';

/** Prompt 27 (Part B.6 / 24.8): routes come from the real sea router; every cost input starts empty. */
const realRouter: ScenarioRouteComputer = async (origin, destination, speed, options) => {
  await readCoastline();
  return computeMaritimeSeaRoute(origin, destination, speed, options);
};

const meta = {
  title: 'Routing/ClosureScenarioPanel',
  component: ClosureScenarioPanel,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof ClosureScenarioPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const RotterdamToSingapore: Story = {
  args: {
    origin: getPortByUnlocode('NLRTM') ?? null,
    destination: getPortByUnlocode('SGSIN') ?? null,
    speedKnots: 14,
    compute: realRouter,
  },
};

export const NoClosablePassage: Story = {
  args: {
    origin: getPortByUnlocode('GRPIR') ?? null,
    destination: getPortByUnlocode('GRHER') ?? null,
    speedKnots: 14,
    compute: realRouter,
  },
};
