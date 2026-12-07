import type { Lang } from '../data/i18n';

export interface HelperLevelInfo {
  /** Current badge name, localized. */
  level: string;
  /** Next badge name, or null at max level. */
  nextLevel: string | null;
  /** Points floor of the current band. */
  floor: number;
  /** Points ceiling of the current band (== floor at max level). */
  ceil: number;
  /** Points remaining to reach the next level (0 at max). */
  pointsToNext: number;
  /** Progress within the current band, 0–100. */
  progressPct: number;
}

const LEVEL_BANDS: Array<{
  floor: number;
  ceil: number;
  labels: Record<Lang, string>;
}> = [
  {
    floor: 0,
    ceil: 100,
    labels: { en: 'New Helper', mr: 'नवीन मदतनीस', hi: 'नया मददगार' },
  },
  {
    floor: 100,
    ceil: 250,
    labels: { en: 'Commute Buddy', mr: 'प्रवास मित्र', hi: 'यात्रा साथी' },
  },
  {
    floor: 250,
    ceil: 400,
    labels: { en: 'Exit Hero', mr: 'एक्झिट मदतनीस', hi: 'एग्जिट मददगार' },
  },
  {
    floor: 400,
    ceil: 400,
    labels: { en: 'Line Legend', mr: 'लाईन लेजेंड', hi: 'लाइन लेजेंड' },
  },
];

/**
 * Badge level for a points total. Thresholds mirror the server's
 * computeHelperStats: New Helper → Commute Buddy (100) → Exit Hero (250)
 * → Line Legend (400). Every helping action earns 10 points.
 */
export function getHelperLevel(points: number, lang: Lang): HelperLevelInfo {
  const safe = Math.max(0, Math.floor(points));
  let idx = LEVEL_BANDS.length - 1;
  for (let i = 0; i < LEVEL_BANDS.length; i += 1) {
    if (safe < LEVEL_BANDS[i].ceil) {
      idx = i;
      break;
    }
    if (i === LEVEL_BANDS.length - 1) idx = i;
  }
  // Points exactly on a boundary belong to the next band.
  const band = LEVEL_BANDS[idx];
  const next = LEVEL_BANDS[idx + 1] ?? null;
  return {
    level: band.labels[lang],
    nextLevel: next ? next.labels[lang] : null,
    floor: band.floor,
    ceil: band.ceil,
    pointsToNext: next ? Math.max(0, band.ceil - safe) : 0,
    progressPct:
      band.ceil > band.floor
        ? Math.min(100, Math.round(((safe - band.floor) / (band.ceil - band.floor)) * 100))
        : 100,
  };
}
