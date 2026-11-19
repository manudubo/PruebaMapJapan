/**
 * Android Chromium fires `beforeinstallprompt` on its own, early in the page's life. Keeping the event is all this does:
 * the app is never offered on load, the browser's own install bar is held back, and the install button appears only
 * after the person saved the trip (panel.ts, "after value has been shown"). Tiny on purpose: it is in the trip page's
 * entry chunk because the event cannot wait for a lazy module. Only called when the offline-trip switch is on.
 */

/** The part of the (non-standard) BeforeInstallPromptEvent this app uses. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let held: InstallPromptEvent | null = null;
let armed = false;

export function captureInstallPrompt(): void {
  if (armed) return;
  armed = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    held = event as InstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => { held = null; });
}

/** The event the browser handed over, or null (not Chromium, not installable, already installed, already used). */
export function heldInstallPrompt(): InstallPromptEvent | null {
  return held;
}

/** A prompt can be shown once: after it was used the browser needs a fresh event. */
export function releaseInstallPrompt(): void {
  held = null;
}
