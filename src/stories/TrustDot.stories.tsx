import type { Meta, StoryObj } from '@storybook/react-vite';

import { TrustDot } from '../components/ui/TrustDot';
import { STORY_FIXED_NOW_MS, TRUST_FIXTURES } from './fixtures';

const meta = {
  title: 'Güven/Güven noktası',
  component: TrustDot,
  args: { nowMs: STORY_FIXED_NOW_MS },
} satisfies Meta<typeof TrustDot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Live: Story = { args: { evidence: TRUST_FIXTURES.live } };
export const Stale: Story = { args: { evidence: TRUST_FIXTURES.stale } };
export const Estimate: Story = { args: { evidence: TRUST_FIXTURES.estimate } };
export const Unknown: Story = { args: { evidence: TRUST_FIXTURES.unknown } };
