import '@/modules/formNormalizationInit';
import { initI18n } from '@/i18n';
import '@/styles/main.css';
import '@/styles/account.css';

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
