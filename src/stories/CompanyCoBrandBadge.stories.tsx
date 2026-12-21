import type { Meta, StoryObj } from '@storybook/react-vite';

import { CompanyCoBrandBadge } from '../components/brand/CompanyCoBrandBadge';

const FIXTURE_LOGO_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22"><rect width="22" height="22" fill="#0F4C81"/><path d="M4 15L11 6L18 15Z" fill="#E5C07B"/></svg>'
  );

const meta = {
  title: 'Marka/Şirket ortak marka rozeti',
  component: CompanyCoBrandBadge,
} satisfies Meta<typeof CompanyCoBrandBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithLogoAndColor: Story = {
  args: {
    brand: {
      companyId: 'cmp_story_1',
      legalName: 'Storybook Shipping Lines A.S.',
      shortCode: 'SSL',
      brandColor: '#0F4C81',
      accentColor: '#E5C07B',
      logoUrl: FIXTURE_LOGO_SVG,
    },
  },
};

export const ColorOnlyNoLogo: Story = {
  args: {
    brand: {
      companyId: 'cmp_story_2',
      legalName: 'Storybook Maritime Co.',
      shortCode: null,
      brandColor: '#1E6F5C',
      accentColor: null,
      logoUrl: null,
    },
  },
};
