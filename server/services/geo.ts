/**
 * Geocoding, Google Places (New) autocomplete/details, reverse-geocoding, and road-distance helpers.
 * Free-first (OpenStreetMap Photon / Nominatim / OSRM) with strict daily free-tier budget guards
 * before invoking Google Maps Platform Essentials APIs, and bounded 15-min ephemeral memory caches.
 */

import {
  BoundedTtlCache,
  consumeGoogleFreeTierSlot,
  haltGoogleFreeTierBucket,
} from './freeTierGuard';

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
  source: 'google_places' | 'photon' | 'nominatim';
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
  'phoenix mall of millennium': { lat: 18.6004, lng: 73.7587, label: 'Phoenix Mall of the Millennium, Wakad' },
  'phoenix mall of the millennium': { lat: 18.6004, lng: 73.7587, label: 'Phoenix Mall of the Millennium, Wakad' },
  'pune mall of millennium': { lat: 18.6004, lng: 73.7587, label: 'Phoenix Mall of the Millennium, Wakad' },
  'millennium mall': { lat: 18.6004, lng: 73.7587, label: 'Phoenix Mall of the Millennium, Wakad' },
  'phoenix mall wakad': { lat: 18.6004, lng: 73.7587, label: 'Phoenix Mall of the Millennium, Wakad' },
  'phoenix marketcity': { lat: 18.5621, lng: 73.9167, label: 'Phoenix Marketcity, Viman Nagar' },
  'amanora mall': { lat: 18.5186, lng: 73.9349, label: 'Amanora Mall, Hadapsar' },
  'seasons mall': { lat: 18.5197, lng: 73.9317, label: 'Seasons Mall, Magarpatta' },
  'pavillion mall': { lat: 18.5345, lng: 73.8301, label: 'The Pavillion Mall, SB Road' },
  'blue ridge': { lat: 18.5908, lng: 73.738, label: 'Blue Ridge Township, Hinjawadi' },
  'dange chowk': { lat: 18.6013, lng: 73.755, label: 'Dange Chowk, Thergaon' },
  'balewadi high street': { lat: 18.5698, lng: 73.7842, label: 'Balewadi High Street' },
  'pimple gurav': { lat: 18.5895, lng: 73.8265, label: 'Pimple Gurav' },
  'pimple saudagar': { lat: 18.5975, lng: 73.7985, label: 'Pimple Saudagar' },
  'karve nagar': { lat: 18.4904, lng: 73.8168, label: 'Karve Nagar, Pune' },
  'hingne khurd': { lat: 18.4818, lng: 73.8245, label: 'Hingne Khurd, Pune' },
  'paud phata': { lat: 18.5086, lng: 73.8241, label: 'Paud Phata, Kothrud' },
  'sndt college': { lat: 18.5079, lng: 73.8264, label: 'SNDT College, Karve Road' },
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

const geocodeCache = new BoundedTtlCache<GeocodeResult | null>(200, 15 * 60_000);

export async function placesAutocompletePune(
  query: string,
  userCoords?: GeoPoint | null,
  sessionToken?: string | null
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
  const center =
    userCoords && isWithinPune(userCoords.lat, userCoords.lng)
      ? userCoords
      : { lat: 18.528, lng: 73.856 };

  // Query free open-data sources (local Pune aliases + Photon OSM + Nominatim OSM) FIRST.
  // Only fall back to Google Places API (New) when free sources return fewer than 2 matches
  // AND our conservative daily free-tier budget guard allows it (without blending Google & OSM items).
  const fetchGooglePlaces = async (): Promise<PlaceSuggestionItem[]> => {
    if (!googleKey || !consumeGoogleFreeTierSlot('places_autocomplete_essentials')) return [];
    try {
      const bodyPayload: Record<string, unknown> = {
        input: clean,
        includedRegionCodes: ['in'],
        languageCode: 'en',
        locationBias: {
          circle: {
            center: { latitude: center.lat, longitude: center.lng },
            radius: 50000,
          },
        },
      };
      if (sessionToken && sessionToken.trim()) {
        bodyPayload.sessionToken = sessionToken.trim();
      }
      const res = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': googleKey,
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(2600),
      });

      if (res.status === 429 || res.status === 403) {
        quotaExceeded = true;
        haltGoogleFreeTierBucket('places_autocomplete_essentials');
        return [];
      }
      if (!res.ok) return [];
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
      return items;
    } catch {
      return [];
    }
  };

  const fetchPhotonPune = async (): Promise<PlaceSuggestionItem[]> => {
    try {
      const url = new URL('https://photon.komoot.io/api/');
      url.searchParams.set('q', /\bpune\b/i.test(clean) ? clean : `${clean}, Pune`);
      url.searchParams.set('lat', String(center.lat));
      url.searchParams.set('lon', String(center.lng));
      url.searchParams.set('bbox', `${PUNE_VIEWBOX.west},${PUNE_VIEWBOX.south},${PUNE_VIEWBOX.east},${PUNE_VIEWBOX.north}`);
      url.searchParams.set('limit', '8');
      const res = await fetch(url, {
        headers: { 'User-Agent': 'GharTak/1.0 (Pune transit assistant)' },
        signal: AbortSignal.timeout(2400),
      });
      if (!res.ok) return [];
      const json = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            name?: string;
            street?: string;
            housenumber?: string;
            district?: string;
            locality?: string;
            city?: string;
            town?: string;
            village?: string;
            osm_value?: string;
          };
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
        const primary = pr.name || [pr.housenumber, pr.street].filter(Boolean).join(' ') || clean;
        const secondary = [pr.street && pr.street !== primary ? pr.street : '', pr.locality, pr.town || pr.village || pr.city, pr.district]
          .filter(Boolean)
          .join(', ') || 'Pune, Maharashtra';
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
      return items;
    } catch {
      return [];
    }
  };

  const fetchNominatimPune = async (): Promise<PlaceSuggestionItem[]> => {
    try {
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.searchParams.set('q', /\bpune\b/i.test(clean) ? clean : `${clean}, Pune`);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('limit', '6');
      url.searchParams.set('countrycodes', 'in');
      url.searchParams.set(
        'viewbox',
        `${PUNE_VIEWBOX.west},${PUNE_VIEWBOX.north},${PUNE_VIEWBOX.east},${PUNE_VIEWBOX.south}`
      );
      url.searchParams.set('bounded', '1');
      const res = await fetch(url, {
        headers: { 'User-Agent': 'GharTak/1.0 (Pune transit assistant)' },
        signal: AbortSignal.timeout(2200),
      });
      if (!res.ok) return [];
      const rows = (await res.json()) as Array<{
        lat?: string;
        lon?: string;
        name?: string;
        display_name?: string;
        address?: {
          road?: string;
          neighbourhood?: string;
          suburb?: string;
          city_district?: string;
          town?: string;
          village?: string;
          city?: string;
        };
      }>;
      const items: PlaceSuggestionItem[] = [];
      for (const row of Array.isArray(rows) ? rows : []) {
        const lat = Number(row.lat);
        const lng = Number(row.lon);
        if (!isWithinPune(lat, lng)) continue;
        const parts = (row.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
        const primary = row.name || parts[0] || clean;
        const secondary =
          [
            row.address?.road && row.address.road !== primary ? row.address.road : '',
            row.address?.neighbourhood || row.address?.suburb || row.address?.town || row.address?.village,
            row.address?.city || 'Pune',
          ]
            .filter(Boolean)
            .join(', ') || parts.slice(1, 3).join(', ');
        items.push({
          placeId: `photon:${lat.toFixed(6)},${lng.toFixed(6)}`,
          primaryText: primary,
          secondaryText: secondary || 'Pune, Maharashtra',
          fullText: secondary ? `${primary}, ${secondary}` : primary,
          lat,
          lng,
          source: 'nominatim',
        });
      }
      return items;
    } catch {
      return [];
    }
  };

  const [photonItems, nominatimItems] = await Promise.all([
    fetchPhotonPune(),
    fetchNominatimPune(),
  ]);

  const mergedFree: PlaceSuggestionItem[] = [];
  const seen = new Set<string>();
  const pushUnique = (item: PlaceSuggestionItem) => {
    const key = `${item.primaryText.toLowerCase().trim()}|${item.secondaryText.toLowerCase().slice(0, 18)}`;
    if (seen.has(key)) return;
    seen.add(key);
    mergedFree.push(item);
  };

  for (const loc of localMatches) pushUnique(loc);
  for (const ph of photonItems) pushUnique(ph);
  for (const nm of nominatimItems) pushUnique(nm);

  if (mergedFree.length >= 2) {
    return { suggestions: mergedFree.slice(0, 10), quotaExceeded: false };
  }

  // Free open-data search found < 2 hits: fall back cleanly to Google Places API (New) without mixing
  const googleItems = await fetchGooglePlaces();
  if (googleItems.length > 0) {
    return { suggestions: googleItems.slice(0, 10), quotaExceeded };
  }

  return { suggestions: mergedFree.slice(0, 10), quotaExceeded };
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
  if (googleKey && consumeGoogleFreeTierSlot('places_details_essentials')) {
    try {
      const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
        headers: {
          'X-Goog-Api-Key': googleKey,
          'X-Goog-FieldMask': 'displayName,formattedAddress,location',
        },
        signal: AbortSignal.timeout(3000),
      });
      if (res.status === 429 || res.status === 403) {
        quotaExceeded = true;
        haltGoogleFreeTierBucket('places_details_essentials');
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

  // 1. Free Local Pune Alias Lookup
  const alias = findAlias(query);
  if (alias) {
    geocodeCache.set(q, alias);
    return alias;
  }

  // 2. Free Photon by Komoot (OSM)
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
        const result: GeocodeResult = { lat, lng, label, source: 'photon' };
        geocodeCache.set(q, result);
        return result;
      }
    }
  } catch {
    // Fall through to Nominatim
  }

  // 3. Free Nominatim (OSM)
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
        };
        geocodeCache.set(q, result);
        return result;
      }
    }
  } catch {
    // Fall through to Google Geocoding fallback
  }

  // 4. Budget-guarded Google Geocoding Essentials fallback (only when all free geocoders missed)
  let quotaExceeded = false;
  const googleKey = getGoogleMapsKey();
  if (googleKey && consumeGoogleFreeTierSlot('geocoding_essentials')) {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('address', /\bpune\b/i.test(query) ? query : `${query}, Pune, Maharashtra, India`);
      url.searchParams.set(
        'bounds',
        `${PUNE_VIEWBOX.south},${PUNE_VIEWBOX.west}|${PUNE_VIEWBOX.north},${PUNE_VIEWBOX.east}`
      );
      url.searchParams.set('key', googleKey);
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.status === 429 || res.status === 403) {
        quotaExceeded = true;
        haltGoogleFreeTierBucket('geocoding_essentials');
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
          haltGoogleFreeTierBucket('geocoding_essentials');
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
      // Final miss
    }
  }

  geocodeCache.set(q, null);
  return null;
}

const routeCache = new BoundedTtlCache<RoadRouteResult>(200, 15 * 60_000);

export async function roadRoute(from: GeoPoint, to: GeoPoint): Promise<RoadRouteResult> {
  const key = `${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  const cached = routeCache.get(key);
  if (cached) return cached;

  // 1. Free OSRM road routing FIRST (stays 100% free)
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
        };
        routeCache.set(key, result);
        return result;
      }
    }
  } catch {
    // Fall through to Google Routes Essentials fallback
  }

  // 2. Budget-guarded Google Routes Essentials fallback (only when OSRM is unavailable)
  let quotaExceeded = false;
  const googleKey = getGoogleMapsKey();
  if (googleKey && consumeGoogleFreeTierSlot('routes_essentials')) {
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
          routingPreference: 'TRAFFIC_UNAWARE',
        }),
        signal: AbortSignal.timeout(3000),
      });
      if (res.status === 429 || res.status === 403) {
        quotaExceeded = true;
        haltGoogleFreeTierBucket('routes_essentials');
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
  routeCache.set(key, fallback);
  return fallback;
}

export interface ReverseGeocodeResult {
  streetLabel: string;
  areaLabel: string;
  source: 'google' | 'nominatim' | 'coordinates';
  quotaExceeded?: boolean;
}

const reverseCache = new BoundedTtlCache<ReverseGeocodeResult>(200, 15 * 60_000);

export async function reverseGeocodePune(point: GeoPoint): Promise<ReverseGeocodeResult> {
  // 5 decimal places (~1.1 meter precision) so live GPS location never blurs nearby lanes
  const key = `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`;
  const cached = reverseCache.get(key);
  if (cached) return cached;

  // 1. Free Nominatim street-level reverse geocoding FIRST (zoom 18 + full addressdetails)
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('lat', String(point.lat));
    url.searchParams.set('lon', String(point.lng));
    url.searchParams.set('zoom', '18');

    const res = await fetch(url, {
      headers: { 'User-Agent': 'GharTak/1.0 (Pune transit assistant)' },
      signal: AbortSignal.timeout(2400),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        name?: string;
        address?: {
          amenity?: string;
          building?: string;
          road?: string;
          residential?: string;
          neighbourhood?: string;
          suburb?: string;
          city_district?: string;
          town?: string;
          village?: string;
          city?: string;
        };
        display_name?: string;
      };
      const spot =
        json.name?.trim() ||
        json.address?.amenity?.trim() ||
        json.address?.building?.trim() ||
        '';
      const road = json.address?.road?.trim() || json.address?.residential?.trim() || '';
      const area =
        json.address?.neighbourhood?.trim() ||
        json.address?.suburb?.trim() ||
        json.address?.town?.trim() ||
        json.address?.village?.trim() ||
        json.address?.city_district?.trim() ||
        json.address?.city?.trim() ||
        '';
      const primary = [spot, road].filter(Boolean).slice(0, 2).join(', ');
      const streetLabel =
        primary && area && !primary.toLowerCase().includes(area.toLowerCase())
          ? `${primary}, ${area}`
          : primary ||
            area ||
            json.display_name?.split(',').slice(0, 2).join(', ') ||
            `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
      const result: ReverseGeocodeResult = {
        streetLabel,
        areaLabel: area || streetLabel,
        source: 'nominatim',
      };
      reverseCache.set(key, result);
      return result;
    }
  } catch {
    // Fall through to budget-guarded Google Reverse Geocoding Essentials
  }

  // 2. Budget-guarded Google Reverse Geocoding Essentials fallback (only when Nominatim fails)
  let quotaExceeded = false;
  const googleKey = getGoogleMapsKey();
  if (googleKey && consumeGoogleFreeTierSlot('geocoding_essentials')) {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('latlng', `${point.lat},${point.lng}`);
      url.searchParams.set('result_type', 'street_address|route|premise|sublocality|neighborhood');
      url.searchParams.set('key', googleKey);
      const res = await fetch(url, { signal: AbortSignal.timeout(2600) });
      if (res.status === 429 || res.status === 403) {
        quotaExceeded = true;
        haltGoogleFreeTierBucket('geocoding_essentials');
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
          haltGoogleFreeTierBucket('geocoding_essentials');
        }
        const top = data.results?.[0];
        if (top) {
          const comps = top.address_components ?? [];
          const premise =
            comps.find((c) => c.types?.includes('premise'))?.long_name ||
            comps.find((c) => c.types?.includes('point_of_interest'))?.long_name;
          const route = comps.find((c) => c.types?.includes('route'))?.long_name;
          const sub2 = comps.find((c) => c.types?.includes('sublocality_level_2'))?.long_name;
          const sub1 =
            comps.find((c) => c.types?.includes('sublocality_level_1'))?.long_name ||
            comps.find((c) => c.types?.includes('neighborhood'))?.long_name ||
            comps.find((c) => c.types?.includes('locality'))?.long_name;
          const lead = [premise, route, sub2].filter(Boolean).slice(0, 2).join(', ');
          const streetLabel =
            lead && sub1 && !lead.toLowerCase().includes(sub1.toLowerCase())
              ? `${lead}, ${sub1}`
              : lead ||
                top.formatted_address?.split(',').slice(0, 2).join(', ') ||
                sub1 ||
                `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
          const result: ReverseGeocodeResult = {
            streetLabel,
            areaLabel: sub1 || streetLabel,
            source: 'google',
            quotaExceeded,
          };
          reverseCache.set(key, result);
          return result;
        }
      }
    } catch {
      // Fall through to exact coordinates
    }
  }

  const fallback: ReverseGeocodeResult = {
    streetLabel: `${point.lat.toFixed(5)}°N, ${point.lng.toFixed(5)}°E`,
    areaLabel: `${point.lat.toFixed(5)}°N, ${point.lng.toFixed(5)}°E`,
    source: 'coordinates',
    quotaExceeded,
  };
  reverseCache.set(key, fallback);
  return fallback;
}
