import type { Meta, StoryObj } from '@storybook/react-vite';

import { CompareTable } from '../components/compare/CompareTable';
import {
  buildPortComparisonRows,
  buildShipComparisonRows,
  type ComparePortInput,
  type CompareShipInput,
} from '../domain/compare/compareModels';
import { STORY_FIXED_NOW_MS } from './fixtures';

const FIXTURE_SHIP_A: CompareShipInput = {
  imo: '9000001',
  name: 'STORYBOOK FIXTURE A',
  flagIso2: 'TR',
  shipType: 'General Cargo (Storybook fixture)',
  buildYear: 2018,
  grossTonnage: 8400,
  deadweightT: 12100,
  loaMeters: 142.5,
  beamMeters: 21.4,
  draftMeters: 7.8,
  mmsi: '271000001',
  callSign: null,
  builder: 'Storybook Shipyard Fixture',
  observedUtc: '2026-12-15T08:55:00Z',
  sourceLabel: 'Storybook fixture (official)',
  sourceUrl: null,
  officialSource: true,
  sourceCount: 2,
  method: 'Storybook fixture',
};

const FIXTURE_SHIP_B: CompareShipInput = {
  imo: '9000002',
  name: 'STORYBOOK FIXTURE B',
  flagIso2: 'GR',
  shipType: null,
  buildYear: null,
  grossTonnage: 9200,
  deadweightT: null,
  loaMeters: 158.0,
  beamMeters: 23.0,
  draftMeters: null,
  mmsi: null,
  callSign: null,
  builder: null,
  observedUtc: '2026-12-15T07:20:00Z',
  sourceLabel: 'Storybook fixture (single source)',
  sourceUrl: null,
  officialSource: false,
  sourceCount: 1,
  method: 'Storybook fixture',
};

const FIXTURE_PORT_A: ComparePortInput = {
  unlocode: 'NLRTM',
  name: 'Storybook Port A',
  countryIso2: 'NL',
  lat: 51.953,
  lon: 4.133,
  authorityName: 'Storybook Port Authority A',
  pscRegimeName: 'Paris MoU (Storybook fixture)',
  ecaStatus: 'inside',
  ecaZoneName: 'North Sea ECA',
  requirementSummary: { required: 12, conditional: 3, upcoming: 1, unknown: 0 },
  activity: {
    avgDailyCalls30d: 84.5,
    observedUtc: '2026-12-15T08:55:00Z',
    sourceLabel: 'Storybook fixture (IMF PortWatch estimate)',
    sourceUrl: 'https://portwatch.imf.org',
  },
  observedUtc: '2026-12-15T08:55:00Z',
  sourceLabel: 'Storybook fixture (port entry)',
  sourceUrl: null,
  officialSource: true,
  sourceCount: 1,
  method: 'Storybook fixture',
};

const FIXTURE_PORT_B: ComparePortInput = {
  unlocode: 'GRPIR',
  name: 'Storybook Port B',
  countryIso2: 'GR',
  lat: 37.942,
  lon: 23.646,
  authorityName: 'Storybook Port Authority B',
  pscRegimeName: 'Paris MoU (Storybook fixture)',
  ecaStatus: 'inside',
  ecaZoneName: 'Mediterranean ECA',
  requirementSummary: { required: 10, conditional: 2, upcoming: 0, unknown: 2 },
  activity: null,
  observedUtc: '2026-12-15T08:55:00Z',
  sourceLabel: 'Storybook fixture (port entry)',
  sourceUrl: null,
  officialSource: true,
  sourceCount: 1,
  method: 'Storybook fixture',
};

const meta = {
  title: 'Karşılaştırma/Yan yana tablo',
  component: CompareTable,
  args: { nowMs: STORY_FIXED_NOW_MS },
} satisfies Meta<typeof CompareTable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ShipsCompared: Story = {
  args: {
    mode: 'ships',
    leftHeading: 'STORYBOOK FIXTURE A (IMO 9000001)',
    rightHeading: 'STORYBOOK FIXTURE B (IMO 9000002)',
    rows: buildShipComparisonRows(FIXTURE_SHIP_A, FIXTURE_SHIP_B),
  },
};

export const PortsCompared: Story = {
  args: {
    mode: 'ports',
    leftHeading: 'Storybook Port A (NLRTM)',
    rightHeading: 'Storybook Port B (GRPIR)',
    rows: buildPortComparisonRows(FIXTURE_PORT_A, FIXTURE_PORT_B),
  },
};

export const EmptyState: Story = {
  args: {
    mode: 'ships',
    leftHeading: null,
    rightHeading: null,
    rows: buildShipComparisonRows(null, null),
  },
};
