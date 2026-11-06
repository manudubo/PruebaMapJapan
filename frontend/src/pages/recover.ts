import '@/modules/formNormalizationInit';
import { initI18n } from '@/i18n';
import '@/styles/main.css';
import '@/styles/account.css';
// Not rendered here (focus layout) but still imported: it keeps the shared chunk graph, and so every other page's
// up-front JS, as it was (docs: build/bundle-budget.json note).
import '@/components/Navbar';
import '@/components/SearchBar';

import { initKeycloak } from '@/auth/keycloak';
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
  // The navbar used to start the sign-in client on this page. "Sign in" after the new password needs it settled:
  // login() started from a cold client races its own check-sso and the person lands back signed out.
  initKeycloak().catch(() => { /* unavailable: login() still works, see keycloak.ts */ });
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
