// Sent on `document` when "Adjust the look" changes what the page draws; the table of component tokens then reads again.
export const LOOK_CHANGED = 'look-changed';

// Light or dark, or the app theme, changed on <html>.
export function watchHtml(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-app-theme'] });
  return () => {
    observer.disconnect();
  };
}
