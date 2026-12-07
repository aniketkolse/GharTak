const DEVICE_ID_KEY = 'ghartak_device_id_v1';

/**
 * Anonymous per-browser device identifier used only to rate-limit crowd
 * reports and deduplicate confirmations. It is a random UUID stored on this
 * device — no name, email, phone, or account is attached to it, and it is
 * erased together with all other GharTak local data from Privacy settings.
 */
export function getOrCreateDeviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const next =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
}
