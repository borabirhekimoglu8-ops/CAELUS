import type { Page } from '@playwright/test';

/**
 * Opens the app in the frame before the horizon design. It stays in the code as the way back, one flag
 * away, so the tests written for its bar, rail and tab bar go on checking it until it is removed.
 */
export const useOldFrame = ({ page }: { page: Page }) =>
  page.addInitScript(() => {
    try {
      window.localStorage.setItem('caelus_flag_horizon_frame', '0');
    } catch {
      // storage unavailable
    }
  });
