// Firebase App Check (2026-12-16, the owner: «App Check qo'y»): Firestore,
// Auth and Functions then answer only pages that prove they are our own site
// on printvodiy.uz (a reCAPTCHA v3 token), not a copied or edited page.
// The site key is public (it is in every page that uses it); the secret key
// lives only in the Firebase console. No key → App Check stays off.

// The reCAPTCHA v3 site key for printvodiy.uz (public). The build variable
// VITE_RECAPTCHA_SITE_KEY wins when set.
export const RECAPTCHA_SITE_KEY = "";

// The key to use on this page, or null to leave App Check off: no key, or a
// local test page (localhost, the mockup harness), where reCAPTCHA would fail.
export function appCheckKey(envKey: string | undefined, host: string): string | null {
  const key = (envKey || "").trim() || RECAPTCHA_SITE_KEY;
  if (!key) return null;
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".local")) return null;
  return key;
}
