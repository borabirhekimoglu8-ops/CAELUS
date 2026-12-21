import type { Meta, StoryObj } from '@storybook/react-vite';

import { PublicShowcasePage } from '../views/PublicShowcase/PublicShowcasePage';
import { companyApi } from '../data/companyApi';

/**
 * Prompt 27 (Part B.5 / 24.7): the public showcase as a visitor sees it. Stories have no API, so
 * the page shows its "not found" state; no fleet is invented for the story.
 */
const meta = {
  title: 'Company/PublicShowcasePage',
  component: PublicShowcasePage,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof PublicShowcasePage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const UnknownOrSwitchedOff: Story = {
  args: { slug: 'no-such-company', fetchShowcase: companyApi.publicShowcase },
};
