/**
 * One way to share or copy a link (package J, research 03 X-16): `navigator.share` when present, else
 * `navigator.clipboard.writeText`, else `document.execCommand('copy')` (WebViews and insecure contexts).
 * Never throws; the result says what happened so the caller can word it ("Copied" vs "Copy failed").
 */

export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

export interface ShareData {
  url: string;
  title?: string;
  text?: string;
}

/** Copy `text`: Clipboard API first, then a hidden textarea + execCommand. True when one of them worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* denied or no user gesture: fall through to the legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.setAttribute('aria-hidden', 'true');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function canShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/** Open the native share sheet when there is one (a dismissed sheet is 'cancelled'), otherwise copy the URL. */
export async function shareLink(data: ShareData): Promise<ShareResult> {
  if (canShare()) {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      // Any other refusal (NotAllowedError in some WebViews): try copying instead.
    }
  }
  return (await copyText(data.url)) ? 'copied' : 'failed';
}

/** Copy only, never the share sheet: for buttons labelled "Copy link". */
export async function copyLink(url: string): Promise<ShareResult> {
  return (await copyText(url)) ? 'copied' : 'failed';
}
