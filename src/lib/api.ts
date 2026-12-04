/**
 * Safe JSON fetch helper that prevents `Unexpected token '<', "<!doctype "...`
 * crashes if an upstream proxy, Service Worker, or Express fallback returns HTML.
 */
export async function safeFetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(input, init);
  const contentType = res.headers.get('content-type') || '';
  const rawText = await res.text();

  if (!rawText) {
    return {
      ok: res.ok,
      status: res.status,
      data: {} as T,
    };
  }

  const trimmed = rawText.trim();
  const looksHtml =
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html');

  if (looksHtml || (!contentType.includes('application/json') && !trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    throw new Error(
      `Server returned an unexpected response (${res.status}). Please retry in a moment.`
    );
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
    };
  } catch {
    throw new Error(`Could not parse server response (${res.status}). Please try again.`);
  }
}
