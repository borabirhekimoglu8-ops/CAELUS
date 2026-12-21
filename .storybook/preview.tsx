import type { Preview } from '@storybook/react-vite';

import { I18nProvider } from '../src/i18n';
import '../src/styles/tokens.css';
import '../src/styles/caelus.css';
import '../src/styles/ui.css';
import '../src/styles/simplify.css';
import '../src/styles/atmosphere.css';

const preview: Preview = {
  decorators: [
    (Story) => (
      <I18nProvider initialLocale="tr">
        <div style={{ padding: 16, background: 'var(--caelus-bg, #0b1220)', minHeight: 200 }}>
          <Story />
        </div>
      </I18nProvider>
    ),
  ],
  parameters: {
    layout: 'fullscreen',
  },
};

export default preview;
