import '@/styles/main.css';
import '@/components/Navbar';
import '@/components/SearchBar';

import { initOfflineBanner } from '@/modules/offlineBanner';
import { initTheme } from '@/modules/theme';

// A static page: the navbar, the theme and the offline notice.
function init(): void {
  initTheme();
  initOfflineBanner();
  document.body.classList.add('ready');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
