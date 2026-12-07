export type DistanceLang = 'en' | 'mr' | 'hi';

/** Great-circle distance in kilometres between two lat/lng points. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Unified distance formatter:
 * - Distances strictly under 1 km are shown in meters (e.g., "450 m", "85 m").
 * - Distances >= 1 km are shown in kilometers with 1 decimal (e.g., "1.0 km", "2.4 km").
 */
export function formatDistance(
  km: number | null | undefined,
  options?: { lang?: DistanceLang; compact?: boolean }
): string {
  if (typeof km !== 'number' || !Number.isFinite(km) || km < 0) {
    return '—';
  }

  const lang = options?.lang ?? 'en';
  const compact = options?.compact ?? false;

  if (km < 1) {
    const rawMeters = km * 1000;
    const roundedMeters =
      rawMeters < 100
        ? Math.max(10, Math.round(rawMeters / 5) * 5)
        : Math.round(rawMeters / 10) * 10;

    if (roundedMeters >= 1000) {
      return compact || lang === 'en' ? '1.0 km' : lang === 'mr' ? '1.0 किमी' : '1.0 किमी';
    }

    if (compact || lang === 'en') {
      return `${roundedMeters} m`;
    }
    return `${roundedMeters} मी`;
  }

  const formattedKm = km.toFixed(1);
  if (compact || lang === 'en') {
    return `${formattedKm} km`;
  }
  return `${formattedKm} किमी`;
}
