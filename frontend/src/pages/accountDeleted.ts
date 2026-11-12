import '@/i18n/areas/deleted';
import { initI18n } from '@/i18n';
import '@/styles/core.css';
import '@/styles/account.css';
// Not rendered here (focus layout) but still imported: it keeps the shared chunk graph, and so every other page's
// up-front JS, as it was (docs: build/bundle-budget.json note).
import '@/components/Navbar';
import '@/components/SearchBar';

import { initOfflineBanner } from '@/modules/offlineBanner';
import { initTheme } from '@/modules/theme';

/**
 * Shown after DELETE /api/users/me answered (ACC-01). `?pending=1` is the 202: the account is closed and
 * the server finishes erasing the last part, which the page says instead of claiming it is all done.
 * Focus goes to the heading so a screen reader starts at the news.
 */
function init(): void {
  initI18n();
  initTheme();
  initOfflineBanner();
  const pending = new URLSearchParams(window.location.search).get('pending') === '1';
  document.getElementById('deleted-pending')?.toggleAttribute('hidden', !pending);
  document.getElementById('deleted-done')?.toggleAttribute('hidden', pending);
  document.body.classList.add('ready');
  document.getElementById('deleted-title')?.focus();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
