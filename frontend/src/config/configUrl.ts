/**
 * Build-time URLs (VITE_API_URL, VITE_KEYCLOAK_URL) may be absolute ("https://box.ts.net/api")
 * or root-relative ("/api", "/auth") when the app, the API and Keycloak share one origin
 * (docs/design/FRONTEND-SAME-ORIGIN.md). A root-relative value is resolved against the page's
 * origin here, once, so every consumer (fetch, keycloak-js, links to the account console) works
 * with an absolute URL and none has to know which deployment shape it runs in.
 *
 * "//host/path" is NOT root-relative (it is scheme-relative and would leave the origin): it is
 * returned as is, and the CSP plugin rejects it at build time.
 */
export function resolveConfigUrl(raw: string, origin: string | undefined = currentOrigin()): string {
  const value = raw.trim();
  if (origin !== undefined && value.startsWith('/') && !value.startsWith('//')) return origin + value;
  return value;
}

function currentOrigin(): string | undefined {
  return typeof window === 'undefined' ? undefined : window.location.origin;
}
