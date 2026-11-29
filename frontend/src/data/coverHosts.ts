/**
 * Hosts a cover given as a LINK (not an uploaded photo) can load from: the single list behind the CSP img-src
 * (build/cspPlugin.ts imports it) and behind the editor's hint, so the page never promises a link the policy will block.
 *
 * Wikipedia thumbnails and Wikimedia Commons photos (the city view uses the same two hosts). Any other address is blocked by
 * the policy on purpose: allowing `https:` for images would let any injected markup load, or beacon to, any server. The way
 * to use any other picture is to choose it on the device, which needs no host at all.
 *
 * Must stay free of path aliases and DOM imports: the CSP plugin loads it in Node while Vite's config is being resolved.
 */
export const COVER_LINK_HOSTS: readonly string[] = ['upload.wikimedia.org', 'commons.wikimedia.org'];

/** True when `url` is an https address on one of the hosts the page may load images from. */
export function coverLinkLoads(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && COVER_LINK_HOSTS.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** CSP host-sources for those hosts. */
export function coverLinkCspSources(): string[] {
  return COVER_LINK_HOSTS.map((host) => `https://${host}`);
}
