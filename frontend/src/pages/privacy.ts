import '@/i18n/areas/privacy';
import { initI18n } from '@/i18n';
import '@/styles/main.css';
import '@/styles/account.css';
import '@/components/Navbar';
import '@/components/SearchBar';

import { initOfflineBanner } from '@/modules/offlineBanner';
import { initTheme } from '@/modules/theme';

// A static page: the text in the visitor's language, the navbar, the theme and the offline notice.
function init(): void {
  initI18n();
  initTheme();
  initOfflineBanner();
  document.body.classList.add('ready');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
