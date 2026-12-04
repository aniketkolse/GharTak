import type { User } from 'firebase/auth';

export function readTokenColor(cssVar: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim();
}

export async function buildOfficialHeaders(
  user: User | null,
  demoOfficialSignedIn: boolean
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Fallback to demo header if enabled
    }
  }
  if (!headers.Authorization && demoOfficialSignedIn) {
    headers['X-Demo-Official'] = 'true';
  }
  return headers;
}
