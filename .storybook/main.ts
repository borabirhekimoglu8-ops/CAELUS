import type { StorybookConfig } from '@storybook/react-vite';

/**
 * Prompt 25.4: Storybook for the shared pieces of the interface (menu, ship card, logo, trust dot,
 * empty states). It uses its own small Vite config (.storybook/vite.config.ts) so the app's dev
 * server plugins (local API bridge, edge functions) stay out of it.
 */
const config: StorybookConfig = {
  stories: ['../src/stories/**/*.stories.@(ts|tsx)'],
  framework: {
    name: '@storybook/react-vite',
    options: {
      builder: { viteConfigPath: '.storybook/vite.config.ts' },
    },
  },
  staticDirs: ['../public'],
  core: { disableTelemetry: true },
};

export default config;
