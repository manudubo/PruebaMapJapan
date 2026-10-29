import { initI18n } from '@/i18n';
import '@/styles/main.css';
import '@/components/Navbar';
import '@/components/SearchBar';

import { initTheme } from '@/modules/theme';
import { initOfflineBanner } from '@/modules/offlineBanner';
import { installGlobalErrorHandler } from '@/modules/toast';
import { mountRecover, takeEmailPrefill } from '@/pages/recoverView';

function init(): void {
  initI18n({ htmlLang: false }); // shared chrome only: the rest of this page is not translated yet
  initTheme();
  initOfflineBanner();
  installGlobalErrorHandler();
  const root = document.getElementById('recover-root');
  if (!root) return;
  mountRecover(root, { prefillEmail: takeEmailPrefill() });
  document.body.classList.add('ready');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
