/** How long a lazily loaded screen may take before the reveal is given up. */
const GIVE_UP_MS = 8000;

/** Scrolls to an element of a screen that has just been opened, as soon as it is in the page. */
export function revealWhenMounted(selector: string): void {
  const show = () => {
    const el = document.querySelector<HTMLElement>(selector);
    el?.scrollIntoView({ block: 'start' });
    return el !== null;
  };
  if (show()) return;
  const watch = new MutationObserver(() => {
    if (show()) stop();
  });
  const timer = window.setTimeout(() => watch.disconnect(), GIVE_UP_MS);
  const stop = () => {
    watch.disconnect();
    window.clearTimeout(timer);
  };
  watch.observe(document.body, { childList: true, subtree: true });
}
