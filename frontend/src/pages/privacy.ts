import '@/i18n/areas/privacy';
import { initI18n } from '@/i18n';
import '@/styles/core.css';
import '@/styles/print.css';
import '@/styles/account.css';
// Not rendered here (focus layout) but still imported: it keeps the shared chunk graph, and so every other page's
// up-front JS, as it was (docs: build/bundle-budget.json note).
import '@/components/Navbar';
import '@/components/SearchBar';

import { wireFocusBack } from '@/modules/focusBar';
import { initOfflineBanner } from '@/modules/offlineBanner';
import { initTheme } from '@/modules/theme';

// A static page: the text in the visitor's language, the focus bar, the theme and the offline notice.
function init(): void {
  initI18n();
  initTheme();
  initOfflineBanner();
  wireFocusBack();
  document.body.classList.add('ready');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
