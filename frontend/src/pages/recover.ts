import '@/modules/formNormalizationInit';
import { initI18n } from '@/i18n';
import '@/styles/core.css';
import '@/styles/auth-ui.css';
import '@/styles/account.css';
// Mounted in recover.html but hidden (focus layout): it starts the sign-in client that Sign in after recovery needs.
import '@/components/Navbar';
import '@/components/SearchBar';

import { wireFocusBack } from '@/modules/focusBar';
import { initTheme } from '@/modules/theme';
import { initOfflineBanner } from '@/modules/offlineBanner';
import { installGlobalErrorHandler } from '@/modules/toast';
import { mountRecover, takeEmailPrefill } from '@/pages/recoverView';

function init(): void {
  initI18n();
  initTheme();
  initOfflineBanner();
  wireFocusBack();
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
