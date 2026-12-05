/**
 * Geocoding, Google Places (New) autocomplete/details, reverse-geocoding, and road-distance helpers.
 * Never returns mock data; degrades cleanly to Photon / Nominatim / OSRM when Google key hits quota or fails.
 */

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface GeocodeResult extends GeoPoint {
  label: string;
  source: 'google' | 'photon' | 'nominatim' | 'alias';
  quotaExceeded?: boolean;
}

export interface PlaceSuggestionItem {
  placeId: string;
  primaryText: string;
  secondaryText: string;
  fullText: string;
  lat?: number;
  lng?: number;
  source: 'google_places' | 'photon';
}

export interface PlaceDetailsResult extends GeoPoint {
  name: string;
  address: string;
  source: 'google_places' | 'geocode';
  quotaExceeded?: boolean;
}

export interface RoadRouteResult {
  distanceKm: number;
  geometry: { type: 'LineString'; coordinates: [number, number][] } | null;
  source: 'google_routes' | 'osrm' | 'haversine';
  quotaExceeded?: boolean;
}

export const PUNE_VIEWBOX = { west: 73.55, north: 18.85, east: 74.22, south: 18.28 };
export const ROAD_FACTOR = 1.35;

export const DESTINATION_ALIASES: Record<string, GeoPoint & { label: string }> = {
  wipro: { lat: 18.5931, lng: 73.7262, label: 'Wipro Circle, Hinjawadi Phase 2' },
  'wipro phase 2': { lat: 18.5931, lng: 73.7262, label: 'Wipro Circle, Hinjawadi Phase 2' },
  infosys: { lat: 18.5945, lng: 73.7235, label: 'Infosys Phase 2, Hinjawadi' },
  'infosys phase 2': { lat: 18.5945, lng: 73.7235, label: 'Infosys Phase 2, Hinjawadi' },
  'mall of millennium': { lat: 18.6004, lng: 73.7587, label: 'Phoenix Mall of the Millennium, Wakad' },
  'phoenix mall of the millennium': { lat: 18.6004, lng: 73.7587, label: 'Phoenix Mall of the Millennium, Wakad' },
  'pune mall of millennium': { lat: 18.6004, lng: 73.7587, label: 'Phoenix Mall of the Millennium, Wakad' },
  'phoenix marketcity': { lat: 18.5621, lng: 73.9167, label: 'Phoenix Marketcity, Viman Nagar' },
  'amanora mall': { lat: 18.5186, lng: 73.9349, label: 'Amanora Mall, Hadapsar' },
  'seasons mall': { lat: 18.5197, lng: 73.9317, label: 'Seasons Mall, Magarpatta' },
  'pavillion mall': { lat: 18.5345, lng: 73.8301, label: 'The Pavillion Mall, SB Road' },
  'blue ridge': { lat: 18.5908, lng: 73.738, label: 'Blue Ridge Township, Hinjawadi' },
  'dange chowk': { lat: 18.6013, lng: 73.755, label: 'Dange Chowk, Thergaon' },
  'balewadi high street': { lat: 18.5698, lng: 73.7842, label: 'Balewadi High Street' },
  'pimple gurav': { lat: 18.5895, lng: 73.8265, label: 'Pimple Gurav' },
  'pimple saudagar': { lat: 18.5975, lng: 73.7985, label: 'Pimple Saudagar' },
  baner: { lat: 18.559, lng: 73.789, label: 'Baner' },
  wakad: { lat: 18.5986, lng: 73.7628, label: 'Wakad' },
  aundh: { lat: 18.5582, lng: 73.8095, label: 'Aundh' },
  sppu: { lat: 18.5498, lng: 73.8256, label: 'Savitribai Phule Pune University' },
  'pune university': { lat: 18.5498, lng: 73.8256, label: 'Savitribai Phule Pune University' },
  swargate: { lat: 18.5015, lng: 73.8605, label: 'Swargate' },
  hinjawadi: { lat: 18.5922, lng: 73.7512, label: 'Hinjawadi Phase 1' },
  maan: { lat: 18.5912, lng: 73.7024, label: 'Maan' },
  punawale: { lat: 18.6105, lng: 73.748, label: 'Punawale' },
  kalewadi: { lat: 18.597, lng: 73.785, label: 'Kalewadi' },
  chinchwad: { lat: 18.627, lng: 73.799, label: 'Chinchwad' },
  akurdi: { lat: 18.648, lng: 73.766, label: 'Akurdi' },
  nigdi: { lat: 18.651, lng: 73.769, label: 'Nigdi' },
  pcmc: { lat: 18.6298, lng: 73.7997, label: 'PCMC Bhavan, Pimpri' },
  bhosari: { lat: 18.6245, lng: 73.8482, label: 'Bhosari MIDC' },
  moshi: { lat: 18.6775, lng: 73.8479, label: 'Moshi' },
  alandi: { lat: 18.6774, lng: 73.8981, label: 'Alandi' },
  chakan: { lat: 18.7606, lng: 73.8636, label: 'Chakan' },
  talegaon: { lat: 18.7376, lng: 73.6756, label: 'Talegaon Dabhade' },
  'dehu road': { lat: 18.6772, lng: 73.7379, label: 'Dehu Road' },
  wagholi: { lat: 18.5793, lng: 73.9787, label: 'Wagholi' },
  pirangut: { lat: 18.5091, lng: 73.6815, label: 'Pirangut' },
  'uruli kanchan': { lat: 18.4932, lng: 74.1328, label: 'Uruli Kanchan' },
  'loni kalbhor': { lat: 18.4812, lng: 74.0205, label: 'Loni Kalbhor' },
  saswad: { lat: 18.3472, lng: 74.0315, label: 'Saswad' },
  shivajinagar: { lat: 18.5314, lng: 73.8476, label: 'Shivajinagar' },
  'fc road': { lat: 18.5226, lng: 73.8412, label: 'Fergusson College Road (FC Road)' },
  'jm road': { lat: 18.5222, lng: 73.8474, label: 'Jangli Maharaj Road (JM Road)' },
  'mg road': { lat: 18.5152, lng: 73.8789, label: 'MG Road, Camp' },
  'koregaon park': { lat: 18.5362, lng: 73.8939, label: 'Koregaon Park' },
  'kalyani nagar': { lat: 18.5463, lng: 73.9033, label: 'Kalyani Nagar' },
  yerawada: { lat: 18.5542, lng: 73.8891, label: 'Yerawada' },
  camp: { lat: 18.5126, lng: 73.8819, label: 'Camp, Pune' },
  'deccan gymkhana': { lat: 18.5145, lng: 73.8418, label: 'Deccan Gymkhana' },
  deccan: { lat: 18.5145, lng: 73.8418, label: 'Deccan Gymkhana' },
  kothrud: { lat: 18.507, lng: 73.807, label: 'Kothrud' },
  warje: { lat: 18.4852, lng: 73.8021, label: 'Warje Malwadi' },
  'sinhagad road': { lat: 18.4728, lng: 73.8185, label: 'Sinhagad Road' },
  kondhwa: { lat: 18.464, lng: 73.892, label: 'Kondhwa' },
  undri: { lat: 18.454, lng: 73.916, label: 'Undri' },
  hadapsar: { lat: 18.508, lng: 73.926, label: 'Hadapsar' },
  'viman nagar': { lat: 18.567, lng: 73.914, label: 'Viman Nagar' },
  kharadi: { lat: 18.551, lng: 73.941, label: 'Kharadi' },
  magarpatta: { lat: 18.515, lng: 73.928, label: 'Magarpatta City' },
  katraj: { lat: 18.446, lng: 73.858, label: 'Katraj' },
  pimpri: { lat: 18.625, lng: 73.8, label: 'Pimpri' },
  ramwadi: { lat: 18.5505, lng: 73.9108, label: 'Ramwadi' },
  vanaz: { lat: 18.5079, lng: 73.8079, label: 'Vanaz' },
  'pune station': { lat: 18.5286, lng: 73.8738, label: 'Pune Railway Station' },
  'pune railway station': { lat: 18.5286, lng: 73.8738, label: 'Pune Railway Station' },
  'pune airport': { lat: 18.5821, lng: 73.9197, label: 'Pune International Airport, Lohegaon' },
  lohegaon: { lat: 18.5993, lng: 73.9281, label: 'Lohegaon' },
  'shaniwar wada': { lat: 18.5195, lng: 73.8553, label: 'Shaniwar Wada' },
};

function getGoogleMapsKey(): string | undefined {
  const k = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  return k && k.trim() ? k.trim() : undefined;
}

function isWithinPune(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= PUNE_VIEWBOX.south &&
    lat <= PUNE_VIEWBOX.north &&
    lng >= PUNE_VIEWBOX.west &&
    lng <= PUNE_VIEWBOX.east
  );
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function findAlias(query: string): GeocodeResult | null {
  const q = normalize(query);
  if (!q) return null;
  if (DESTINATION_ALIASES[q]) return { ...DESTINATION_ALIASES[q], source: 'alias' };

  let best: { key: string; value: GeoPoint & { label: string } } | null = null;
  for (const [key, value] of Object.entries(DESTINATION_ALIASES)) {
    if (q.includes(key) && (!best || key.length > best.key.length)) best = { key, value };
  }
  return best ? { ...best.value, source: 'alias' } : null;
}

const geocodeCache = new Map<string, GeocodeResult | null>();

export async function placesAutocompletePune(
  query: string,
  userCoords?: GeoPoint | null
): Promise<{ suggestions: PlaceSuggestionItem[]; quotaExceeded: boolean }> {
  const clean = query.trim();
  if (clean.length < 2) return { suggestions: [], quotaExceeded: false };

  const qNorm = normalize(clean);
  const localMatches: PlaceSuggestionItem[] = [];
  for (const [key, entry] of Object.entries(DESTINATION_ALIASES)) {
    if (key.includes(qNorm) || normalize(entry.label).includes(qNorm)) {
      if (!localMatches.some((m) => m.primaryText.toLowerCase() === entry.label.toLowerCase())) {
        localMatches.push({
          placeId: `photon:${entry.lat.toFixed(6)},${entry.lng.toFixed(6)}`,
          primaryText: entry.label,
          secondaryText: 'Pune & PMRDA Region',
          fullText: `${entry.label}, Pune`,
          lat: entry.lat,
          lng: entry.lng,
          source: 'photon',
        });
      }
    }
  }

  let quotaExceeded = false;
  const googleKey = getGoogleMapsKey();
  const center = userCoords && isWithinPune(userCoords.lat, userCoords.lng)
    ? userCoords
    : { lat: 18.528, lng: 73.856 };

  if (googleKey) {
    try {
      const res = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': googleKey,
        },
        body: JSON.stringify({
          input: clean,
          includedRegionCodes: ['in'],
          locationBias: {
            circle: {
              center: { latitude: center.lat, longitude: center.lng },
              radius: 50000,
            },
          },
        }),
        signal: AbortSignal.timeout(3000),
      });

      if (res.status === 429) {
        quotaExceeded = true;
      } else if (res.ok) {
        const payload = (await res.json()) as {
          suggestions?: Array<{
            placePrediction?: {
              placeId?: string;
              text?: { text?: string };
              structuredFormat?: {
                mainText?: { text?: string };
                secondaryText?: { text?: string };
              };
            };
          }>;
        };
        const items: PlaceSuggestionItem[] = [];
        for (const row of payload.suggestions ?? []) {
          const p = row.placePrediction;
          if (!p?.placeId) continue;
          const full = p.text?.text || '';
          const primary = p.structuredFormat?.mainText?.text || full;
          const secondary = p.structuredFormat?.secondaryText?.text || '';
          items.push({
            placeId: p.placeId,
            primaryText: primary,
            secondaryText: secondary,
            fullText: full || `${primary}${secondary ? `, ${secondary}` : ''}`,
            source: 'google_places',
          });
        }
        if (items.length > 0) {
          const merged = [...items];
          for (const loc of localMatches) {
            if (!merged.some((m) => m.primaryText.toLowerCase().includes(loc.primaryText.toLowerCase().split(',')[0]))) {
              merged.push(loc);
            }
          }
          return { suggestions: merged.slice(0, 7), quotaExceeded };
        }
      }
    } catch {
      // Fall through to Photon
    }
  }

  // Fallback: Photon OSM bounded around complete Pune & PMRDA
  try {
    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', /\bpune\b/i.test(clean) ? clean : `${clean}, Pune`);
    url.searchParams.set('lat', String(center.lat));
    url.searchParams.set('lon', String(center.lng));
    url.searchParams.set('limit', '8');
    const res = await fetch(url, {
      headers: { 'User-Agent': 'GharTak/1.0 (Pune transit assistant)' },
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: { name?: string; street?: string; district?: string; locality?: string; city?: string; town?: string; village?: string; osm_id?: number };
        }>;
      };
      const items: PlaceSuggestionItem[] = [];
      for (const feat of json.features ?? []) {
        const coords = feat.geometry?.coordinates;
        if (!coords || coords.length < 2) continue;
        const lat = Number(coords[1]);
        const lng = Number(coords[0]);
        if (!isWithinPune(lat, lng)) continue;
        const pr = feat.properties ?? {};
        const primary = pr.name || pr.street || clean;
        const secondary = [pr.locality, pr.town || pr.village || pr.city, pr.district, 'Pune'].filter(Boolean).join(', ');
        items.push({
          placeId: `photon:${lat.toFixed(6)},${lng.toFixed(6)}`,
          primaryText: primary,
          secondaryText: secondary,
          fullText: secondary ? `${primary}, ${secondary}` : primary,
          lat,
          lng,
          source: 'photon',
        });
      }
      const merged = [...items];
      for (const loc of localMatches) {
        if (!merged.some((m) => m.primaryText.toLowerCase() === loc.primaryText.toLowerCase())) {
          merged.push(loc);
        }
      }
      return { suggestions: merged.slice(0, 7), quotaExceeded };
    }
  } catch {
    // Ignore
  }

  return { suggestions: localMatches.slice(0, 7), quotaExceeded };
}

export async function placeDetailsPune(
  placeId: string,
  fallbackText?: string
): Promise<PlaceDetailsResult | null> {
  if (placeId.startsWith('photon:')) {
    const [latStr, lngStr] = placeId.replace('photon:', '').split(',');
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return {
        name: fallbackText || 'Selected Pune Location',
        address: fallbackText || 'Pune, Maharashtra',
        lat,
        lng,
        source: 'geocode',
      };
    }
  }

  let quotaExceeded = false;
  const googleKey = getGoogleMapsKey();
  if (googleKey) {
    try {
      const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
        headers: {
          'X-Goog-Api-Key': googleKey,
          'X-Goog-FieldMask': 'displayName,formattedAddress,location',
        },
        signal: AbortSignal.timeout(3000),
      });
      if (res.status === 429) {
        quotaExceeded = true;
      } else if (res.ok) {
        const data = (await res.json()) as {
          displayName?: { text?: string };
          formattedAddress?: string;
          location?: { latitude?: number; longitude?: number };
        };
        const lat = Number(data.location?.latitude);
        const lng = Number(data.location?.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return {
            name: data.displayName?.text || fallbackText || 'Selected Location',
            address: data.formattedAddress || fallbackText || 'Pune',
            lat,
            lng,
            source: 'google_places',
            quotaExceeded,
          };
        }
      }
    } catch {
      // Fall through to geocode
    }
  }

  if (fallbackText) {
    const geo = await geocodePune(fallbackText);
    if (geo) {
      return {
        name: geo.label,
        address: geo.label,
        lat: geo.lat,
        lng: geo.lng,
        source: 'geocode',
        quotaExceeded: quotaExceeded || geo.quotaExceeded,
      };
    }
  }

  return null;
}

export async function geocodePune(query: string): Promise<GeocodeResult | null> {
  const q = normalize(query);
  if (!q) return null;
  if (geocodeCache.has(q)) return geocodeCache.get(q) ?? null;

  let quotaExceeded = false;
  const googleKey = getGoogleMapsKey();

  // 1. Google Geocoding API
  if (googleKey) {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('address', /\bpune\b/i.test(query) ? query : `${query}, Pune, Maharashtra, India`);
      url.searchParams.set(
        'bounds',
        `${PUNE_VIEWBOX.south},${PUNE_VIEWBOX.west}|${PUNE_VIEWBOX.north},${PUNE_VIEWBOX.east}`
      );
      url.searchParams.set('key', googleKey);
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.status === 429) {
        quotaExceeded = true;
      } else if (res.ok) {
        const json = (await res.json()) as {
          status?: string;
          results?: Array<{
            formatted_address?: string;
            geometry?: { location?: { lat?: number; lng?: number } };
          }>;
        };
        if (json.status === 'OVER_QUERY_LIMIT' || json.status === 'OVER_DAILY_LIMIT') {
          quotaExceeded = true;
        }
        const top = json.results?.[0];
        const lat = Number(top?.geometry?.location?.lat);
        const lng = Number(top?.geometry?.location?.lng);
        if (isWithinPune(lat, lng)) {
          const result: GeocodeResult = {
            lat,
            lng,
            label: top?.formatted_address?.split(',').slice(0, 2).join(', ') || query,
            source: 'google',
            quotaExceeded,
          };
          geocodeCache.set(q, result);
          return result;
        }
      }
    } catch {
      // Fall through to Photon
    }
  }

  // 2. Photon by Komoot
  try {
    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', /\bpune\b/i.test(query) ? query : `${query}, Pune`);
    url.searchParams.set('lat', '18.559');
    url.searchParams.set('lon', '73.789');
    url.searchParams.set('limit', '5');
    const res = await fetch(url, {
      headers: { 'User-Agent': 'GharTak/1.0 (Pune transit assistant)' },
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: { name?: string; street?: string; locality?: string; district?: string };
        }>;
      };
      for (const feat of data.features ?? []) {
        const coords = feat.geometry?.coordinates;
        if (!coords || coords.length < 2) continue;
        const lat = Number(coords[1]);
        const lng = Number(coords[0]);
        if (!isWithinPune(lat, lng)) continue;
        const p = feat.properties ?? {};
        const label = [p.name || p.street, p.locality || p.district].filter(Boolean).join(', ') || query;
        const result: GeocodeResult = { lat, lng, label, source: 'photon', quotaExceeded };
        geocodeCache.set(q, result);
        return result;
      }
    }
  } catch {
    // Fall through to Nominatim
  }

  // 3. Nominatim
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', `${query}, Pune, Maharashtra, India`);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '1');
    url.searchParams.set('countrycodes', 'in');
    url.searchParams.set(
      'viewbox',
      `${PUNE_VIEWBOX.west},${PUNE_VIEWBOX.north},${PUNE_VIEWBOX.east},${PUNE_VIEWBOX.south}`
    );
    url.searchParams.set('bounded', '1');

    const res = await fetch(url, {
      headers: { 'User-Agent': 'GharTak/1.0 (Pune transit assistant)' },
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const json = (await res.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
      const first = Array.isArray(json) ? json[0] : null;
      const lat = Number(first?.lat);
      const lng = Number(first?.lon);
      if (isWithinPune(lat, lng)) {
        const result: GeocodeResult = {
          lat,
          lng,
          label: first?.display_name?.split(',').slice(0, 2).join(', ') ?? query,
          source: 'nominatim',
          quotaExceeded,
        };
        geocodeCache.set(q, result);
        return result;
      }
    }
  } catch {
    // fall through to alias
  }

  const alias = findAlias(query);
  if (alias) {
    const res = { ...alias, quotaExceeded };
    geocodeCache.set(q, res);
    return res;
  }
  geocodeCache.set(q, null);
  return null;
}

const routeCache = new Map<string, RoadRouteResult>();

export async function roadRoute(from: GeoPoint, to: GeoPoint): Promise<RoadRouteResult> {
  const key = `${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  if (routeCache.has(key)) return routeCache.get(key)!;

  let quotaExceeded = false;
  const googleKey = getGoogleMapsKey();
  if (googleKey) {
    try {
      const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': googleKey,
          'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration',
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
          destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
          travelMode: 'DRIVE',
        }),
        signal: AbortSignal.timeout(3000),
      });
      if (res.status === 429) {
        quotaExceeded = true;
      } else if (res.ok) {
        const data = (await res.json()) as { routes?: Array<{ distanceMeters?: number }> };
        const meters = Number(data.routes?.[0]?.distanceMeters);
        if (Number.isFinite(meters) && meters > 0) {
          const result: RoadRouteResult = {
            distanceKm: Math.round((meters / 1000) * 10) / 10,
            geometry: {
              type: 'LineString',
              coordinates: [
                [from.lng, from.lat],
                [to.lng, to.lat],
              ],
            },
            source: 'google_routes',
            quotaExceeded,
          };
          routeCache.set(key, result);
          return result;
        }
      }
    } catch {
      // fall through
    }
  }

  const straightKm = haversineKm(from, to);
  const fallback: RoadRouteResult = {
    distanceKm: Math.round(straightKm * ROAD_FACTOR * 10) / 10,
    geometry: null,
    source: 'haversine',
    quotaExceeded,
  };

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'GharTak/1.0 (Pune transit assistant)' },
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        routes?: Array<{
          distance?: number;
          geometry?: { type?: string; coordinates?: Array<[number, number]> };
        }>;
      };
      const route = json.routes?.[0];
      const meters = Number(route?.distance);
      if (Number.isFinite(meters) && meters > 0) {
        const coords = Array.isArray(route?.geometry?.coordinates)
          ? route!.geometry!.coordinates!.filter(
              (c): c is [number, number] =>
                Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1])
            )
          : [];
        const result: RoadRouteResult = {
          distanceKm: Math.round((meters / 1000) * 10) / 10,
          geometry: coords.length > 1 ? { type: 'LineString', coordinates: coords } : null,
          source: 'osrm',
          quotaExceeded,
        };
        routeCache.set(key, result);
        return result;
      }
    }
  } catch {
    // fall through
  }

  routeCache.set(key, fallback);
  return fallback;
}

export interface ReverseGeocodeResult {
  streetLabel: string;
  areaLabel: string;
  source: 'google' | 'nominatim' | 'coordinates';
  quotaExceeded?: boolean;
}

const reverseCache = new Map<string, ReverseGeocodeResult>();

export async function reverseGeocodePune(point: GeoPoint): Promise<ReverseGeocodeResult> {
  const key = `${point.lat.toFixed(4)},${point.lng.toFixed(4)}`;
  if (reverseCache.has(key)) return reverseCache.get(key)!;

  let quotaExceeded = false;
  const googleKey = getGoogleMapsKey();

  // 1. Google Reverse Geocoding API for street-accurate current location
  if (googleKey) {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('latlng', `${point.lat},${point.lng}`);
      url.searchParams.set('key', googleKey);
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.status === 429) {
        quotaExceeded = true;
      } else if (res.ok) {
        const data = (await res.json()) as {
          status?: string;
          results?: Array<{
            formatted_address?: string;
            address_components?: Array<{ long_name?: string; types?: string[] }>;
          }>;
        };
        if (data.status === 'OVER_QUERY_LIMIT' || data.status === 'OVER_DAILY_LIMIT') {
          quotaExceeded = true;
        }
        const top = data.results?.[0];
        if (top) {
          const comps = top.address_components ?? [];
          const route = comps.find((c) => c.types?.includes('route'))?.long_name;
          const sublocality =
            comps.find((c) => c.types?.includes('sublocality_level_1'))?.long_name ||
            comps.find((c) => c.types?.includes('neighborhood'))?.long_name ||
            comps.find((c) => c.types?.includes('locality'))?.long_name;
          const streetLabel =
            route && sublocality
              ? `${route}, ${sublocality}`
              : top.formatted_address?.split(',').slice(0, 2).join(', ') ||
                sublocality ||
                `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`;
          const result: ReverseGeocodeResult = {
            streetLabel,
            areaLabel: sublocality || streetLabel,
            source: 'google',
            quotaExceeded,
          };
          reverseCache.set(key, result);
          return result;
        }
      }
    } catch {
      // Fall through to Nominatim
    }
  }

  // 2. Nominatim street-level reverse geocoding
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', String(point.lat));
    url.searchParams.set('lon', String(point.lng));
    url.searchParams.set('zoom', '18');

    const res = await fetch(url, {
      headers: { 'User-Agent': 'GharTak/1.0 (Pune transit assistant)' },
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        address?: {
          road?: string;
          neighbourhood?: string;
          suburb?: string;
          city_district?: string;
          city?: string;
        };
        display_name?: string;
      };
      const road = json.address?.road?.trim();
      const area =
        json.address?.neighbourhood?.trim() ||
        json.address?.suburb?.trim() ||
        json.address?.city_district?.trim() ||
        json.address?.city?.trim() ||
        '';
      const streetLabel =
        road && area
          ? `${road}, ${area}`
          : json.display_name?.split(',').slice(0, 2).join(', ') ||
            `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`;
      const result: ReverseGeocodeResult = {
        streetLabel,
        areaLabel: area || streetLabel,
        source: 'nominatim',
        quotaExceeded,
      };
      reverseCache.set(key, result);
      return result;
    }
  } catch {
    // Fall through to exact coordinates (never invent a nearby fake suburb name)
  }

  const fallback: ReverseGeocodeResult = {
    streetLabel: `${point.lat.toFixed(4)}°N, ${point.lng.toFixed(4)}°E`,
    areaLabel: `${point.lat.toFixed(4)}°N, ${point.lng.toFixed(4)}°E`,
    source: 'coordinates',
    quotaExceeded,
  };
  reverseCache.set(key, fallback);
  return fallback;
}
